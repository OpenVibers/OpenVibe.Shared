#!/usr/bin/env node
'use strict';
/**
 * Repository hygiene (Task SC): static checks every OpenVibers repository can run from the shared test workflow.
 *
 *   node scripts/repo-hygiene.js [dir] [--base <main ref or sha>] [--open-prs-json <file>] [--pr <number>] [--json]
 *
 * The shared test workflow runs the copy in the repository's pinned `openvibe-shared` package
 * (`node node_modules/openvibe-shared/scripts/repo-hygiene.js "$GITHUB_WORKSPACE" --base "$BASE_SHA"`), never a
 * mutable download. On a pull request the workflow fetches the base commit and fails if that fetch fails.
 *
 * Four rules, each naming file:line and what to do:
 *   1. tracked node_modules and absolute symlinks (git index; POSIX, drive-letter and Windows UNC targets). A
 *      dependency tree committed by accident breaks installs on every machine; an absolute symlink only works on
 *      the machine that made it.
 *   2. migrations/NNNN_*.sql numbered at or below main's highest, sharing a number with another open pull request
 *      in the repository, or used twice in the same change. The migration additions are detected before any
 *      network call; open pull requests come from --open-prs-json (tests/offline) or the GitHub API
 *      (GITHUB_REPOSITORY and GITHUB_TOKEN; private repositories need `pull-requests: read`). Requests are bounded
 *      by a count, per-request timeout and total budget. A PR number from --pr, HYGIENE_PR, GITHUB_REF or the
 *      event payload is skipped.
 *   3. CSS selectors under public/css whose classes/ids appear in no markup or JS in the repository. Reported
 *      only (exit stays 0), and framed against --base so existing debt in unchanged CSS is not re-reported. The
 *      repo-root allowlist file `repo-hygiene-allowlist.txt` takes one selector (or `.class` / `#id`) per line,
 *      optionally prefixed by the css file path; `# ` (hash + space) starts a comment, so `#id` is a selector.
 *   4. literal colours (#hex, rgb()/rgba()) used as the CSS `color` property outside token definitions (custom
 *      properties and `var()` are not literals). Only new findings compared with --base fail; use a shared theme
 *      token instead.
 *
 * Exit 0 = no errors (reports alone do not fail), 1 = errors, 2 = the check could not run.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', '.cache']);
const USED_EXT = new Set(['.html', '.htm', '.xhtml', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro', '.hbs', '.handlebars', '.ejs', '.njk', '.pug', '.php', '.erb', '.rb', '.py', '.go', '.rs', '.java', '.json']);
const ALLOW_FILE = 'repo-hygiene-allowlist.txt';
const API_TIMEOUT_MS = 5000;
const OPEN_PRS_BUDGET_MS = 20000;
const MAX_OPEN_PRS = 60;
const MAX_FILE_PAGES = 2;
const API_CONCURRENCY = 8;

function git(dir, args) {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function lineAt(source, index) {
    let line = 1;
    for (let i = 0; i < index && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
    return line;
}

function walk(dir, startRel, wantFile, out = []) {
    const abs = path.join(dir, startRel);
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return out; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const rel = path.posix.join(startRel.split(path.sep).join('/'), e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(dir, rel, wantFile, out); }
        else if (e.isFile() && wantFile(rel, e.name)) out.push(rel);
    }
    return out;
}

function lstatIsSymlink(dir, rel) {
    try { return fs.lstatSync(path.join(dir, rel)).isSymbolicLink(); } catch { return false; }
}

function scanTracked(dir, errors) {
    let tracked;
    try { tracked = git(dir, ['ls-files', '-s', '-z']); } catch { return; }
    for (const raw of tracked.split('\0')) {
        if (!raw) continue;
        const tab = raw.indexOf('\t');
        if (tab < 0) continue;
        const meta = raw.slice(0, tab).trim().split(/\s+/);
        const mode = meta[0];
        const hash = meta[1];
        const file = raw.slice(tab + 1);
        if (file.split('/').includes('node_modules')) {
            errors.push({
                rule: 1, file, line: 1,
                message: 'tracks node_modules (a dependency tree committed by accident breaks installs elsewhere)',
                fix: 'untrack it (git rm --cached ' + JSON.stringify(file) + ') and ignore node_modules without a trailing slash so symlinks are ignored too',
            });
        }
        if (mode === '120000') {
            let target = '';
            try { target = git(dir, ['cat-file', '-p', hash]).trim(); } catch { /* not readable */ }
            if (/^(?:\/|\\\\|[A-Za-z]:[\\/])/.test(target)) {
                errors.push({
                    rule: 1, file, line: 1,
                    message: `absolute symlink -> ${target} (it resolves only on this machine)`,
                    fix: 'replace it with a relative symlink or remove it',
                });
            }
        }
    }
}

function resolveBase(dir, explicit) {
    const wanted = explicit || process.env.HYGIENE_BASE || null;
    const candidates = wanted ? [String(wanted)] : ['origin/main', 'main', 'HEAD'];
    for (const ref of candidates) {
        if (!ref) continue;
        try { git(dir, ['rev-parse', '--verify', `${ref}^{commit}`]); return ref; } catch { /* try next */ }
    }
    if (wanted) throw new Error(`base ref ${JSON.stringify(String(wanted))} was not found; fetch it before running the check (the test workflow fetches the pull request base commit and fails if it cannot)`);
    return null;
}

function migrationsInTree(dir, ref) {
    const out = new Map();
    let listing;
    try { listing = git(dir, ['ls-tree', '-r', '--name-only', ref, '--', 'migrations']); } catch { return out; }
    for (const line of listing.split('\n')) {
        const p = line.trim();
        const m = /^migrations\/(\d+)_.*\.sql$/.exec(p);
        if (m) out.set(p, Number(m[1]));
    }
    return out;
}

function migrationsOnDisk(dir) {
    const out = [];
    let names;
    try { names = fs.readdirSync(path.join(dir, 'migrations')); } catch { return out; }
    for (const name of names.sort()) {
        if (!name.endsWith('.sql')) continue;
        const m = /^(\d+)_.*\.sql$/.exec(name);
        if (m) out.push({ file: `migrations/${name}`, number: Number(m[1]), line: 1 });
    }
    return out;
}

function normalizeOpenPrs(data) {
    const list = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.entries(data).map(([number, files]) => ({ number, files })) : [];
    return list.map((p) => ({
        number: p && p.number != null ? Number(p.number) : null,
        files: Array.isArray(p && p.files) ? p.files : [],
    }));
}

async function githubOpenPrs(opts = {}, warnings = []) {
    const repo = process.env.GITHUB_REPOSITORY;
    if (!repo) return null;
    const token = process.env.GITHUB_TOKEN || '';
    const baseHeaders = { Accept: 'application/vnd.github+json', 'User-Agent': 'openvibe-repo-hygiene' };
    const authHeaders = token ? { ...baseHeaders, Authorization: `Bearer ${token}` } : baseHeaders;
    const timeoutMs = Number(opts.apiTimeoutMs) || API_TIMEOUT_MS;
    const budgetMs = Number(opts.openPrsBudgetMs) || OPEN_PRS_BUDGET_MS;
    const maxOpenPrs = Number(opts.maxOpenPrs) || MAX_OPEN_PRS;
    const maxFilePages = Number(opts.filePages) || MAX_FILE_PAGES;
    const started = Date.now();
    const remainingBudget = () => budgetMs - (Date.now() - started);
    const incomplete = (what) => warnings.push(`open pull request migration scan incomplete: ${what}`);

    async function requestOnce(url, headers) {
        const remain = remainingBudget();
        if (remain <= 0) throw new Error(`GitHub API request budget (${budgetMs} ms) ran out before ${url}`);
        const limit = Math.max(1, Math.min(timeoutMs, remain));
        const ctrl = new AbortController();
        let timer = null;
        // Race against our own timer: a transport that ignores AbortSignal cannot stall the check forever.
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => {
                try { ctrl.abort(); } catch { /* already aborted */ }
                reject(new Error(`GitHub API did not answer within ${limit} ms: ${url}`));
            }, limit);
        });
        try {
            return await Promise.race([
                (async () => {
                    const res = await fetch(url, { headers, signal: ctrl.signal });
                    if (!res || typeof res !== 'object') throw new Error(`GitHub API returned no response for ${url}`);
                    if (!res.ok) {
                        if ((res.status === 401 || res.status === 403) && headers.Authorization) return { retryWithoutToken: true };
                        throw new Error(`GitHub API answered ${res.status} for ${url}${res.status === 403 ? ' (private repositories need pull-requests: read on GITHUB_TOKEN)' : ''}`);
                    }
                    return { body: await res.json() };
                })(),
                timeout,
            ]);
        } finally {
            if (timer) clearTimeout(timer);
        }
    }
    async function get(url) {
        let r = await requestOnce(url, authHeaders);
        if (r && r.retryWithoutToken) r = await requestOnce(url, baseHeaders);
        if (!r || !('body' in r)) throw new Error(`GitHub API returned no body for ${url}`);
        return r.body;
    }

    let current = opts.pr;
    if (current == null && process.env.GITHUB_EVENT_PATH) {
        try {
            const ev = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
            if (ev && ev.pull_request && ev.pull_request.number != null) current = ev.pull_request.number;
        } catch { /* no event payload */ }
    }
    if (current == null) {
        const m = /^refs\/pull\/(\d+)\//.exec(process.env.GITHUB_REF || '');
        if (m) current = Number(m[1]);
    }
    const list = [];
    const listPages = 2;
    for (let page = 1; page <= listPages; page++) {
        const rows = await get(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100&page=${page}`);
        if (!Array.isArray(rows)) break;
        list.push(...rows);
        if (rows.length < 100) break;
        if (page === listPages) incomplete(`the open pull request list has more than ${page * 100} entries; later pull requests were not checked`);
    }
    let candidates = list.filter((p) => p && (current == null || Number(p.number) !== Number(current)));
    candidates.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || Number(a.number) - Number(b.number));
    if (candidates.length > maxOpenPrs) {
        incomplete(`only the oldest ${maxOpenPrs} of ${candidates.length} open pull requests were checked for migrations`);
        candidates = candidates.slice(0, maxOpenPrs);
    }
    const out = [];
    let next = 0;
    async function worker() {
        while (true) {
            const idx = next++;
            if (idx >= candidates.length) return;
            if (remainingBudget() <= 0) throw new Error(`GitHub API budget (${budgetMs} ms) ran out while reading open pull requests`);
            const p = candidates[idx];
            const files = [];
            for (let page = 1; page <= maxFilePages; page++) {
                const rows = await get(`https://api.github.com/repos/${repo}/pulls/${p.number}/files?per_page=100&page=${page}`);
                if (!Array.isArray(rows)) break;
                files.push(...rows.map((f) => ({ filename: f.filename, status: f.status })));
                if (rows.length < 100) break;
                if (page === maxFilePages) incomplete(`open pull request #${p.number} has more than ${page * 100} changed files; its later files were not checked for migrations`);
            }
            out.push({ number: p.number, files });
        }
    }
    await Promise.all(Array.from({ length: Math.min(API_CONCURRENCY, candidates.length) }, worker));
    warnings.push(`open pull requests checked for migrations: ${out.length}`);
    return out;
}

async function loadOpenPrs(opts, warnings) {
    if (opts.openPrsJson) return normalizeOpenPrs(JSON.parse(fs.readFileSync(opts.openPrsJson, 'utf8')));
    if (process.env.REPO_HYGIENE_OPEN_PRS_JSON) return normalizeOpenPrs(JSON.parse(process.env.REPO_HYGIENE_OPEN_PRS_JSON));
    if (!process.env.GITHUB_REPOSITORY) {
        warnings.push('open pull request migration scan incomplete: GITHUB_REPOSITORY is not set (pass --open-prs-json or run in GitHub Actions)');
        return null;
    }
    return await githubOpenPrs(opts, warnings);
}

function migrationPlan(dir, opts) {
    const disk = migrationsOnDisk(dir);
    const base = resolveBase(dir, opts.base);
    const baseTree = base ? migrationsInTree(dir, base) : new Map();
    let highest = 0;
    for (const n of baseTree.values()) if (n > highest) highest = n;
    const added = disk.filter((m) => !baseTree.has(m.file));
    const duplicates = [];
    const byNumber = new Map();
    for (const m of added) {
        if (!byNumber.has(m.number)) byNumber.set(m.number, []);
        byNumber.get(m.number).push(m);
    }
    for (const [number, list] of byNumber) {
        if (list.length > 1) duplicates.push({ number, files: list.map((m) => m.file) });
    }
    return { disk, base, baseTree, highest, added, duplicates };
}

function scanMigrations(dir, opts, openPrs, warnings, errors, plan) {
    if (!plan) plan = migrationPlan(dir, opts);
    const { base, highest, added, duplicates } = plan;
    if (!plan.disk.length) return;
    if (!base) warnings.push('main base ref not found; the above-main migration and CSS baseline checks were skipped');
    for (const m of added) {
        const num = String(m.number).padStart(4, '0');
        if (base && m.number <= highest) {
            errors.push({
                rule: 2, file: m.file, line: m.line,
                message: `migration ${num} is not above main's highest migration (${String(highest).padStart(4, '0')})`,
                fix: `renumber it to ${String(highest + 1).padStart(4, '0')} or later, above main and every other open pull request`,
            });
        }
    }
    for (const dup of duplicates) {
        const num = String(dup.number).padStart(4, '0');
        for (const file of dup.files) {
            const others = dup.files.filter((f) => f !== file).join(', ');
            errors.push({
                rule: 2, file, line: 1,
                message: `migration number ${num} is used by more than one migration in this change (also ${others})`,
                fix: `give each migration a unique number above main's highest (${String(highest).padStart(4, '0')})`,
            });
        }
    }
    if (!added.length || !Array.isArray(openPrs)) return;
    const own = new Map();
    for (const m of added) {
        if (!own.has(m.number)) own.set(m.number, []);
        own.get(m.number).push(m);
    }
    const seen = new Set();
    for (const pr of openPrs) {
        if (!pr || !Array.isArray(pr.files)) continue;
        if (opts.pr != null && pr.number != null && Number(pr.number) === Number(opts.pr)) continue;
        for (const f of pr.files) {
            const filename = typeof f === 'string' ? f : f && f.filename;
            const status = typeof f === 'string' ? 'added' : (f && f.status) || 'added';
            if (!filename || status === 'removed') continue;
            const mm = /^(?:\.\/)?migrations\/(\d+)_.*\.sql$/.exec(filename);
            if (!mm) continue;
            const n = Number(mm[1]);
            for (const mine of own.get(n) || []) {
                const key = `${mine.file}|${pr.number}|${filename}`;
                if (seen.has(key)) continue;
                seen.add(key);
                errors.push({
                    rule: 2, file: mine.file, line: mine.line,
                    message: `migration number ${String(n).padStart(4, '0')} is also added by open pull request #${pr.number} (${filename})`,
                    fix: `renumber it to a free number above main's highest (${String(highest).padStart(4, '0')}) and the other open pull requests`,
                });
            }
        }
    }
}

function parseAllowlist(text) {
    const selectors = new Set();
    const perFile = new Map();
    for (const rawLine of String(text || '').split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || /^#(\s|$)/.test(trimmed) || trimmed.startsWith('//')) continue; // "# comment" only, never "#id"
        const line = trimmed.replace(/\s+\/\/.*$/, '').trim();
        if (!line) continue;
        const parts = line.split(/\s+/);
        if (parts.length > 1 && /\.css$/i.test(parts[0])) {
            const file = parts[0].replace(/^\.\//, '');
            const selector = parts.slice(1).join(' ');
            if (!perFile.has(file)) perFile.set(file, new Set());
            perFile.get(file).add(selector);
        } else {
            selectors.add(line);
        }
    }
    return { selectors, perFile };
}

function readAllowlist(dir) {
    let text = '';
    try { text = fs.readFileSync(path.join(dir, ALLOW_FILE), 'utf8'); } catch { return parseAllowlist(''); }
    return parseAllowlist(text);
}

function readAllowlistTree(dir, ref) {
    let text = '';
    try { text = git(dir, ['show', `${ref}:${ALLOW_FILE}`]); } catch { return parseAllowlist(''); }
    return parseAllowlist(text);
}

function stripComments(css) {
    // Blank comments and quoted strings (preserving newlines) so braces and colons inside content/URLs never
    // look like CSS syntax; selectors and declarations elsewhere keep their exact offsets and line numbers.
    let out = '';
    let i = 0;
    while (i < css.length) {
        const c = css[i];
        if (c === '/' && css[i + 1] === '*') {
            const j = css.indexOf('*/', i + 2);
            const end = j < 0 ? css.length : j + 2;
            out += css.slice(i, end).replace(/[^\n]/g, ' ');
            i = end;
            continue;
        }
        if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < css.length) {
                if (css[j] === '\\') { j += 2; continue; }
                if (css[j] === c) { j++; break; }
                j++;
            }
            out += css.slice(i, j).replace(/[^\n]/g, ' ');
            i = j;
            continue;
        }
        out += c;
        i++;
    }
    return out;
}

function splitSelectors(prelude) {
    const out = [];
    let depth = 0, from = 0, quote = null;
    for (let i = 0; i < prelude.length; i++) {
        const c = prelude[i];
        if (quote) { if (c === quote && prelude[i - 1] !== '\\') quote = null; continue; }
        if (c === '"' || c === "'") { quote = c; continue; }
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
        else if (c === ',' && depth === 0) { out.push(prelude.slice(from, i)); from = i + 1; }
    }
    out.push(prelude.slice(from));
    return out.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Style-rule preludes with their line and source offset (comments blanked, @-rules tracked; keyframe stops skipped). */
function cssRules(css) {
    const clean = stripComments(css);
    const rules = [];
    const stack = [];
    let start = 0;
    for (let i = 0; i < clean.length; i++) {
        const c = clean[i];
        if (c === ';') { start = i + 1; continue; }
        if (c === '{') {
            const raw = clean.slice(start, i);
            const prelude = raw.trim();
            const isAt = prelude.startsWith('@');
            const keyframes = /^@(?:-webkit-)?keyframes\b/i.test(prelude);
            const insideKeyframes = keyframes || stack.some((s) => s.keyframes);
            if (!isAt && prelude && !insideKeyframes) {
                const lead = raw.length - raw.trimStart().length;
                rules.push({ prelude, line: lineAt(clean, start + lead) });
            }
            stack.push({ isAt, keyframes: insideKeyframes });
            start = i + 1;
            continue;
        }
        if (c === '}') { stack.pop(); start = i + 1; continue; }
    }
    return rules;
}

function selectorTokens(selector) {
    const bare = selector.replace(/\[[^\]]*\]/g, ' ').replace(/"[^"]*"|'[^']*'/g, ' ');
    const tokens = [];
    const re = /([.#])(-?[_a-zA-Z][\w-]*)/g;
    let m;
    while ((m = re.exec(bare))) tokens.push({ kind: m[1] === '.' ? 'class' : 'id', name: m[2], raw: m[1] + m[2] });
    return tokens;
}

function isAllowed(allow, cssFile, selector, tokens) {
    if (allow.selectors.has(selector)) return true;
    const byFile = allow.perFile.get(cssFile);
    if (byFile && byFile.has(selector)) return true;
    for (const t of tokens) {
        if (allow.selectors.has(t.raw)) return true;
        if (byFile && byFile.has(t.raw)) return true;
    }
    return false;
}

function scanCssFile(file, css, used, allow, outErrors, outReports) {
    const clean = stripComments(css);
    // 3: selectors matching no class/id in markup or JS (report only, allowlist file).
    const seen = new Set();
    for (const rule of cssRules(css)) {
        for (const selector of splitSelectors(rule.prelude)) {
            const tokens = selectorTokens(selector);
            if (!tokens.length) continue;
            if (tokens.some((t) => used.has(t.name))) continue;
            if (isAllowed(allow, file, selector, tokens)) continue;
            const key = `${rule.line}|${selector}`;
            if (seen.has(key)) continue;
            seen.add(key);
            outReports.push({
                rule: 3, file, line: rule.line,
                message: `selector ${selector} matches no class or id in the repository's markup or JS`,
                fix: `add it to ${ALLOW_FILE} (one selector or .class/#id per line) if it is built by script, or remove it`,
            });
        }
    }
    // 4: literal #hex / rgb() colours used as the text `color` property (custom properties are token definitions).
    const colorRe = /(?:^|[;{}])(\s*)color\s*:\s*([^;{}]+)/g;
    let m;
    while ((m = colorRe.exec(clean))) {
        const value = m[2].trim();
        if (/\bvar\s*\(/i.test(value)) continue;
        if (!/#[0-9a-f]{3,8}\b|\brgba?\s*\(/i.test(value)) continue;
        const at = m.index + m[0].indexOf('color');
        outErrors.push({
            rule: 4, file, line: lineAt(clean, at),
            message: `literal text colour ${value} (use a theme token instead)`,
            fix: 'replace it with a token such as var(--text-primary) or var(--on-accent), or define a named token in :root',
        });
    }
}

function findingKey(f) { return `${f.rule}\0${f.file}\0${f.message}`; }

function subtractBaseline(current, baseline) {
    const remaining = new Map();
    for (const f of baseline) remaining.set(findingKey(f), (remaining.get(findingKey(f)) || 0) + 1);
    const out = [];
    for (const f of current) {
        const key = findingKey(f);
        const left = remaining.get(key) || 0;
        if (left > 0) { remaining.set(key, left - 1); continue; }
        out.push(f);
    }
    return out;
}

function cssFilesInTree(dir, ref) {
    try {
        return git(dir, ['ls-tree', '-r', '--name-only', ref, '--', 'public/css']).split('\n').map((x) => x.trim()).filter((x) => x.endsWith('.css'));
    } catch { return []; }
}

/** Words in the base commit's markup and JS (same file filter as the working tree), for the base CSS comparison. */
function baseUsedTokens(dir, ref, warnings) {
    const used = new Set();
    const globs = [...USED_EXT].map((ext) => `*${ext}`).concat([
        ':(glob,exclude)**/node_modules/**', ':(glob,exclude)node_modules/**',
        ':(glob,exclude)**/dist/**', ':(glob,exclude)dist/**',
        ':(glob,exclude)**/build/**', ':(glob,exclude)build/**',
        ':(glob,exclude)**/coverage/**', ':(glob,exclude)coverage/**',
        ':(glob,exclude)**/vendor/**', ':(glob,exclude)vendor/**',
        ':(glob,exclude)**/public/css/**', ':(glob,exclude)public/css/**',
        ':(glob,exclude)**/package-lock.json', ':(glob,exclude)package-lock.json',
    ]);
    let out = '';
    try {
        out = execFileSync('git', ['-C', dir, 'grep', '-I', '-h', '-o', '-E', '[A-Za-z_][A-Za-z0-9_-]*', ref, '--', ...globs], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    } catch (err) {
        if (err && err.status === 1) return used;
        warnings.push(`could not read base markup/JS at ${ref}: ${err && err.message ? err.message : err}`);
        return used;
    }
    const re = /[A-Za-z_][A-Za-z0-9_-]*/g;
    let m;
    while ((m = re.exec(out))) used.add(m[0]);
    return used;
}

function scanCss(dir, warnings, errors, reports, baseRef) {
    const cssFiles = walk(dir, 'public/css', (rel, name) => name.endsWith('.css'));
    if (!cssFiles.length) return;
    const used = new Set();
    for (const file of walk(dir, '.', (rel, name) => USED_EXT.has(path.extname(name).toLowerCase()) && !rel.startsWith('public/css/') && !/package-lock\.json$/.test(name))) {
        let text;
        try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
        const re = /[A-Za-z_][A-Za-z0-9_-]*/g;
        let m;
        while ((m = re.exec(text))) used.add(m[0]);
    }
    const allow = readAllowlist(dir);
    const curErrors = [], curReports = [];
    for (const file of cssFiles) {
        let css;
        try { css = fs.readFileSync(path.join(dir, file), 'utf8'); } catch (err) { warnings.push(`could not read ${file}: ${err.message}`); continue; }
        scanCssFile(file, css, used, allow, curErrors, curReports);
    }
    // Compare with the base tree: old CSS is judged against the base markup and base allowlist, so a selector whose
    // last use this PR removes is newly dead and reported, while unchanged debt stays quiet.
    const baseErrors = [], baseReports = [];
    if (baseRef) {
        const baseUsed = baseUsedTokens(dir, baseRef, warnings);
        const baseAllow = readAllowlistTree(dir, baseRef);
        for (const file of cssFilesInTree(dir, baseRef)) {
            let css;
            try { css = git(dir, ['show', `${baseRef}:${file}`]); } catch { continue; }
            scanCssFile(file, css, baseUsed, baseAllow, baseErrors, baseReports);
        }
    }
    errors.push(...subtractBaseline(curErrors, baseErrors));
    reports.push(...subtractBaseline(curReports, baseReports));
}

function inspect(dir, opts, openPrs, plan) {
    const errors = [];
    const reports = [];
    const warnings = [];
    if (!plan) plan = migrationPlan(dir, opts);
    scanTracked(dir, errors);
    scanMigrations(dir, opts, openPrs, warnings, errors, plan);
    scanCss(dir, warnings, errors, reports, plan.base);
    errors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule - b.rule);
    reports.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.message.localeCompare(b.message));
    return { errors, reports, warnings };
}

function parseArgs(argv) {
    const opts = { dir: '.', base: null, openPrsJson: null, pr: null, json: false };
    const args = argv.filter((a) => a !== '-');
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--json') { opts.json = true; continue; }
        if (a === '--base') { opts.base = args[++i] || null; continue; }
        if (a === '--open-prs-json') { opts.openPrsJson = args[++i] || null; continue; }
        if (a === '--pr') { const v = args[++i]; opts.pr = v != null && v !== '' ? Number(v) : null; continue; }
        if (a.startsWith('--')) continue;
        opts.dir = a;
    }
    return opts;
}

async function main(argv) {
    const opts = parseArgs(argv);
    const warnings = [];
    const plan = migrationPlan(opts.dir, opts);
    // Only ask GitHub about open pull requests when this change actually adds a migration.
    const openPrs = plan.added.length ? await loadOpenPrs(opts, warnings) : null;
    const res = inspect(opts.dir, opts, openPrs, plan);
    res.warnings.push(...warnings);
    if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
    } else {
        for (const w of res.warnings) console.log(`repo hygiene: note: ${w}`);
        for (const r of res.reports) console.log(`${r.file}:${r.line}: warning [rule ${r.rule}] ${r.message} — fix: ${r.fix}`);
        for (const e of res.errors) console.log(`${e.file}:${e.line}: error [rule ${e.rule}] ${e.message} — fix: ${e.fix}`);
        console.log(`repo hygiene: ${res.errors.length} error${res.errors.length === 1 ? '' : 's'}, ${res.reports.length} report${res.reports.length === 1 ? '' : 's'}, ${res.warnings.length} note${res.warnings.length === 1 ? '' : 's'}`);
    }
    return res.errors.length ? 1 : 0;
}

module.exports = { inspect, parseArgs, cssRules, selectorTokens, splitSelectors, migrationsOnDisk, migrationsInTree, migrationPlan, githubOpenPrs, scanTracked, scanCss, subtractBaseline };

if (require.main === module || !module.parent) {
    main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { console.error(`repo-hygiene: ${err && err.message || err}`); process.exit(2); });
}
