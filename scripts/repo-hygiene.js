#!/usr/bin/env node
'use strict';
/**
 * Repository hygiene (Task SC): static checks every OpenVibers repository can run from the shared test workflow.
 *
 *   node scripts/repo-hygiene.js [dir] [--base <main ref or sha>] [--open-prs-json <file>] [--pr <number>] [--json]
 *   curl -fsSL https://raw.githubusercontent.com/OpenVibers/OpenVibe.Shared/main/scripts/repo-hygiene.js \
 *     | node - "$GITHUB_WORKSPACE" --base "$BASE_SHA"
 *
 * Four rules, each naming file:line and what to do:
 *   1. tracked node_modules and absolute symlinks (git index). A dependency tree committed by accident breaks
 *      installs on every machine; an absolute symlink only works on the machine that made it.
 *   2. migrations/NNNN_*.sql numbered at or below main's highest, or sharing a number with another open pull
 *      request in the repository. Compare with --base (default origin/main, then main; HYGIENE_BASE is honoured)
 *      and open pull requests from --open-prs-json (tests/offline) or the GitHub API (GITHUB_REPOSITORY and
 *      GITHUB_TOKEN; a read-only token that cannot list pull requests retries without it). A PR number from
 *      --pr, HYGIENE_PR, GITHUB_REF or the event payload is skipped.
 *   3. CSS selectors under public/css whose classes/ids appear in no markup or JS in the repository. Reported
 *      only (exit stays 0), with a repo-root allowlist file `repo-hygiene-allowlist.txt`: one selector (or
 *      `.class` / `#id`) per line, optionally prefixed by the css file path; `#` comments. Use it for classes
 *      assembled by script.
 *   4. literal colours (#hex, rgb()/rgba()) used as the CSS `color` property outside token definitions (custom
 *      properties and `var()` are not literals). Use a shared theme token instead.
 *
 * Exit 0 = no errors (reports alone do not fail), 1 = errors, 2 = the check could not run.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', '.cache']);
const USED_EXT = new Set(['.html', '.htm', '.xhtml', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro', '.hbs', '.handlebars', '.ejs', '.njk', '.pug', '.php', '.erb', '.rb', '.py', '.go', '.rs', '.java', '.json']);
const ALLOW_FILE = 'repo-hygiene-allowlist.txt';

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
            if (/^(?:\/|[A-Za-z]:[\\/])/.test(target)) {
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
    const candidates = [];
    if (explicit) candidates.push(String(explicit));
    if (process.env.HYGIENE_BASE) candidates.push(String(process.env.HYGIENE_BASE));
    if (!explicit && !process.env.HYGIENE_BASE) candidates.push('origin/main', 'main');
    for (const ref of candidates) {
        if (!ref) continue;
        try { git(dir, ['rev-parse', '--verify', `${ref}^{commit}`]); return ref; } catch { /* try next */ }
    }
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

async function githubOpenPrs(opts, warnings) {
    const repo = process.env.GITHUB_REPOSITORY;
    if (!repo) return null;
    const token = process.env.GITHUB_TOKEN || '';
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'openvibe-repo-hygiene' };
    async function get(url) {
        let res = await fetch(url, { headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers });
        if (!res.ok && token && (res.status === 401 || res.status === 403)) res = await fetch(url, { headers });
        if (!res.ok) throw new Error(`GitHub API answered ${res.status}`);
        return res.json();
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
    for (let page = 1; page <= 5; page++) {
        const rows = await get(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100&page=${page}`);
        if (!Array.isArray(rows)) break;
        list.push(...rows);
        if (rows.length < 100) break;
    }
    const out = [];
    for (const p of list) {
        if (current != null && Number(p.number) === Number(current)) continue;
        const files = [];
        for (let page = 1; page <= 10; page++) {
            const rows = await get(`https://api.github.com/repos/${repo}/pulls/${p.number}/files?per_page=100&page=${page}`);
            if (!Array.isArray(rows)) break;
            files.push(...rows.map((f) => ({ filename: f.filename, status: f.status })));
            if (rows.length < 100) break;
        }
        out.push({ number: p.number, files });
    }
    warnings.push(`open pull requests checked: ${out.length}`);
    return out;
}

async function loadOpenPrs(opts, warnings) {
    if (opts.openPrsJson) {
        return normalizeOpenPrs(JSON.parse(fs.readFileSync(opts.openPrsJson, 'utf8')));
    }
    if (process.env.REPO_HYGIENE_OPEN_PRS_JSON) {
        return normalizeOpenPrs(JSON.parse(process.env.REPO_HYGIENE_OPEN_PRS_JSON));
    }
    try { return await githubOpenPrs(opts, warnings); }
    catch (err) { warnings.push(`open pull request migration check skipped: ${err.message}`); return null; }
}

function scanMigrations(dir, opts, openPrs, warnings, errors) {
    const disk = migrationsOnDisk(dir);
    if (!disk.length) return;
    const base = resolveBase(dir, opts.base);
    const baseTree = base ? migrationsInTree(dir, base) : new Map();
    let highest = 0;
    for (const n of baseTree.values()) if (n > highest) highest = n;
    if (!base) warnings.push('main base ref not found; the above-main migration check was skipped');
    const added = disk.filter((m) => !baseTree.has(m.file));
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

function readAllowlist(dir) {
    const selectors = new Set();
    const perFile = new Map();
    let text = '';
    try { text = fs.readFileSync(path.join(dir, ALLOW_FILE), 'utf8'); } catch { return { selectors, perFile }; }
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, '').trim();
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

function scanCss(dir, warnings, errors, reports) {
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
    for (const file of cssFiles) {
        let css;
        try { css = fs.readFileSync(path.join(dir, file), 'utf8'); } catch (err) { warnings.push(`could not read ${file}: ${err.message}`); continue; }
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
                reports.push({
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
            errors.push({
                rule: 4, file, line: lineAt(clean, at),
                message: `literal text colour ${value.slice(0, 48)} (use a theme token instead)`,
                fix: 'replace it with a token such as var(--text-primary) or var(--on-accent), or define a named token in :root',
            });
        }
    }
}

function inspect(dir, opts, openPrs) {
    const errors = [];
    const reports = [];
    const warnings = [];
    scanTracked(dir, errors);
    scanMigrations(dir, opts, openPrs, warnings, errors);
    scanCss(dir, warnings, errors, reports);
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
    const openPrs = await loadOpenPrs(opts, warnings);
    const res = inspect(opts.dir, opts, openPrs);
    res.warnings.push(...warnings);
    if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
    } else {
        for (const w of res.warnings) console.log(`repo hygiene: note: ${w}`);
        for (const r of res.reports) console.log(`${r.file}:${r.line}: warning [rule ${r.rule}] ${r.message} — fix: ${r.fix}`);
        for (const e of res.errors) console.log(`${e.file}:${e.line}: error [rule ${e.rule}] ${e.message} — fix: ${e.fix}`);
        console.log(`repo hygiene: ${res.errors.length} error${res.errors.length === 1 ? '' : 's'}, ${res.reports.length} report${res.reports.length === 1 ? '' : 's'}`);
    }
    return res.errors.length ? 1 : 0;
}

module.exports = { inspect, parseArgs, cssRules, selectorTokens, splitSelectors, migrationsOnDisk, migrationsInTree, scanTracked, scanCss };

if (require.main === module || !module.parent) {
    main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { console.error(`repo-hygiene: ${err && err.stack || err}`); process.exit(2); });
}
