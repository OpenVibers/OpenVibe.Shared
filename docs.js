'use strict';
/**
 * openvibe-shared/docs — one docs system for every OpenVibe site.
 *
 *   const docs = require('openvibe-shared/docs');
 *   docs.mount(app, { dir: path.join(__dirname, 'docs'), site: 'live', groups, repo: 'OpenVibers/OpenVibe.Live' });
 *
 * A site's existing folder of Markdown files works unchanged: README.md is `/docs` (the index), every other
 * `<name>.md` is `/docs/<name>` with GitHub-compatible heading anchors, and the Markdown twin is `/docs.md` or
 * `/docs/<name>.md` (also `Accept: text/markdown`). The pages are composed through `openvibe-shared/shell` (the
 * network's navbar, footer, themes and menu) and use Kit components for the shell pieces: a grouped left sidebar
 * with search, an in-page contents list that follows the scroll, breadcrumbs, previous/next, "Edit on GitHub",
 * and an updated date from git or the file.
 *
 * Everything else a site gets from one mount:
 *   GET /api/v1/docs          the site's docs: title, answer, path, updated, group (+ slug, url)
 *   GET /api/v1/docs/:slug    one doc: its Markdown and rendered HTML
 *   GET /docs.json            the manifest other sites (and OpenVibe.Help's hub) read
 *   GET /docs?q=…             search over this site's docs and the network's (OpenVibe.Search, else Help's articles)
 *
 * The Markdown renderer is deliberately small and safe: headings, paragraphs, lists, tables, fenced code (with a
 * Kit copy button), blockquotes, GitHub-style alerts (`> [!NOTE]`), horizontal rules, images (OpenVibe.Media
 * URLs are resized), inline code/emphasis/links/autolinks. Raw HTML in a document is always shown as text, never
 * emitted. A document may embed another site's doc by reference on a line of its own:
 *
 *     {{doc:tools/qr}}
 *
 * JSON-LD comes from `openvibe-shared/seo-types` (type `doc`) when that module is present (Shared 4.463.0);
 * before it lands, the same TechArticle node is built from `seo.jsonLd`/`headTags` inputs so this file works on
 * either release. The Markdown twin and its "For AI agents" block come from `agent-layer.markdownTwin`, and
 * related docs use `agent-hospitality.nextHops`'s topic graph (crawl-sites.json groups).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const seo = require('./seo');
const shell = require('./shell');
const kit = require('./kit');
const serve = require('./serve');
const cache = require('./cache-policy');
const agentLayer = require('./agent-layer');
const hospitality = require('./agent-hospitality');

const posix = path.posix;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanUrl = (u) => String(u == null ? '' : u).trim();

const NETWORK = {
    allDocs: 'https://openvibe.help/docs',
    developers: 'https://openvibe.services',
    help: 'https://openvibe.help',
    search: 'https://search.openvibe.network',
};

const DEFAULTS = {
    base: '/docs',
    apiBase: '/api/v1/docs',
    manifestPath: '/docs.json',
    network: process.env.NODE_ENV !== 'test',
    searchUrl: NETWORK.search,
    helpUrl: NETWORK.help,
    timeoutMs: 1800,
    cacheMs: 5 * 60 * 1000,
    fetch: null,
    log: null,
    repoBranch: 'main',
    repoDir: 'docs',
};

// ── Small text helpers ───────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function isoOf(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function displayDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** A search-result summary: the text when it fits, else its sentences up to the limit, else cut at a word. */
function summaryOf(text, max = 160) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.endsWith('.') ? max - 1 : -1);
    if (end >= Math.min(60, Math.floor(max * 0.5))) return cut.slice(0, end + 1).trim();
    const word = cut.lastIndexOf(' ');
    const body = word > 0 ? cut.slice(0, word) : cut.slice(0, max - 1);
    return `${body.trimEnd()}…`;
}

/** Inline Markdown to plain text (for titles, answers, search snippets). Never returns markup. */
function stripInline(text) {
    return String(text == null ? '' : text)
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/<((?:https?:\/\/|mailto:)[^>]+)>/g, '$1')
        .replace(/<\/?[a-zA-Z][^>]*>/g, '')
        .replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
        .replace(/(^|[\s(])\*([^*]+?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
        .replace(/(^|[\s(])_([^_]+?)_(?=[\s).,;:!?]|$)/g, '$1$2')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ').trim();
}

/** Markdown to plain text for searching: no code blocks, no markup, links as their words. */
function plainMarkdown(markdown) {
    return String(markdown || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/~~~[\s\S]*?~~~/g, ' ')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')
        .replace(/^\s*[-*+]\s+/gm, '')
        .replace(/^\s*\d+\.\s+/gm, '')
        .replace(/^\s*>\s?/gm, '')
        .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ')
        .replace(/\|/g, ' ')
        .replace(/(\*\*|__|\*|_)(\S[^*_]*?)\1/g, '$2')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** GitHub-compatible heading anchor: lowercase, punctuation dropped, every space a hyphen, duplicates -1, -2… */
function slugify(text, used) {
    const base = String(text == null ? '' : text)
        .toLowerCase()
        .replace(/<[^>]+>/g, '')
        .replace(/&[a-z]+;|&#\d+;/g, '')
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .trim()
        .replace(/\s/g, '-');
    let slug = base || 'section';
    if (used && typeof used.has === 'function') {
        let n = 1;
        while (used.has(slug)) slug = `${base || 'section'}-${n++}`;
        used.add(slug);
    }
    return slug;
}

/** Optional YAML-ish front matter at the top of a doc: title, answer, group, updated, description, image. */
function parseFrontMatter(source) {
    const text = String(source == null ? '' : source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    if (!/^---\s*$/.test(lines[0] || '')) return { meta: {}, body: text, has: false };
    let end = -1;
    for (let i = 1; i < Math.min(lines.length, 80); i++) if (/^---\s*$/.test(lines[i])) { end = i; break; }
    if (end < 0) return { meta: {}, body: text, has: false };
    const meta = {};
    for (let i = 1; i < end; i++) {
        const m = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(lines[i]);
        if (!m) continue;
        let value = m[2].trim();
        if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
        if (/^\[.*\]$/.test(value)) value = value.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
        meta[m[1].toLowerCase()] = value;
    }
    return { meta, body: lines.slice(end + 1).join('\n'), has: true };
}

// ── Git/file timestamps ──────────────────────────────────────

const gitDirs = new Map();
const gitTimes = new Map();
function dirHasGit(dir) {
    if (gitDirs.has(dir)) return gitDirs.get(dir);
    let ok = false;
    try {
        const out = execFileSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
        ok = String(out).trim() === 'true';
    } catch { ok = false; }
    gitDirs.set(dir, ok);
    return ok;
}
function updatedOf(dir, full, meta, stat) {
    const fromMeta = meta && meta.updated ? isoOf(meta.updated) : null;
    if (fromMeta) return fromMeta;
    const key = `${full}:${stat.mtimeMs}:${stat.size}`;
    if (gitTimes.has(key)) return gitTimes.get(key);
    let iso = null;
    if (dirHasGit(dir)) {
        try {
            const out = execFileSync('git', ['-C', dir, 'log', '-1', '--format=%cI', '--', path.basename(full)], {
                encoding: 'utf8', timeout: 1200, stdio: ['ignore', 'pipe', 'ignore'],
            });
            iso = isoOf(String(out).trim());
        } catch { iso = null; }
    }
    if (!iso) iso = new Date(stat.mtimeMs).toISOString();
    gitTimes.set(key, iso);
    return iso;
}

// ── Repository links ─────────────────────────────────────────

function repoInfo(options) {
    const repo = options.repo;
    let url = '';
    let branch = options.repoBranch || DEFAULTS.repoBranch;
    let dir = options.repoDir || DEFAULTS.repoDir;
    if (typeof repo === 'string' && repo) url = /^https?:\/\//i.test(repo) ? repo : `https://github.com/${repo}`;
    else if (repo && typeof repo === 'object') {
        url = repo.url || (repo.owner && repo.name ? `https://github.com/${repo.owner}/${repo.name}` : '');
        branch = repo.branch || branch;
        dir = repo.dir || repo.path || dir;
    }
    url = String(url || '').replace(/\/+$/, '');
    dir = String(dir || '').replace(/^\/+|\/+$/g, '') || 'docs';
    const blobBase = url ? `${url}/blob/${branch}` : '';
    const editBase = options.edit || options.editBase
        ? String(options.edit || options.editBase).replace(/\/+$/, '')
        : (url ? `${url}/edit/${branch}/${dir}` : '');
    return { url, branch, dir, blobBase, editBase };
}

/** Rewrite a relative Markdown link for the site: another doc → /docs/<name>, ../public/x → /x, repo files → GitHub. */
function rewriteHref(href, ctx = {}) {
    const raw = cleanUrl(href).replace(/\\([()\[\]])/g, '$1');
    if (!raw) return '';
    if (/^(?:https?:|mailto:|tel:)/i.test(raw)) return raw;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return '#';
    if (raw.startsWith('#') || raw.startsWith('/')) return raw;
    if (/[\u0000-\u001f]/.test(raw)) return '#';
    const m = /^([^#?]*)(\?[^#]*)?(#.*)?$/.exec(raw) || [];
    const target = (m[1] || '').trim();
    const query = m[2] || '';
    const hash = m[3] || '';
    const base = ctx.docsBase || '/docs';
    const clean = target.replace(/^\.\//, '');
    const docMatch = /^([A-Za-z0-9_-]+)\.md$/i.exec(clean);
    if (docMatch) {
        if (docMatch[1].toLowerCase() === 'readme') return `${base}${query}${hash}`;
        return `${base}/${docMatch[1]}${query}${hash}`;
    }
    const publicMatch = /^\.\.\/public\/(.+)$/.exec(clean);
    if (publicMatch) return `/${publicMatch[1]}${query}${hash}`;
    if (ctx.repoUrl) {
        const joined = posix.normalize(posix.join(ctx.repoDir || 'docs', clean));
        const rel = joined.replace(/^(\.\.\/)+/, '').replace(/^\/+/, '');
        return `${ctx.blobBase}/${rel}${query || ''}${hash}`;
    }
    return `${query}${hash}` || '#';
}

// ── Markdown: inline pieces ──────────────────────────────────

function parseDestination(text, open) {
    // open is the index of '('
    let i = open + 1;
    while (i < text.length && /\s/.test(text[i])) i++;
    let href = '';
    if (text[i] === '<') {
        const end = text.indexOf('>', i + 1);
        if (end < 0) return null;
        href = text.slice(i + 1, end);
        i = end + 1;
    } else {
        let depth = 0;
        const start = i;
        while (i < text.length) {
            const c = text[i];
            if (c === '\\' && i + 1 < text.length) { i += 2; continue; }
            if (c === '(') depth++;
            else if (c === ')') { if (depth === 0) break; depth--; }
            else if (/\s/.test(c) && depth === 0) break;
            i++;
        }
        href = text.slice(start, i);
    }
    while (i < text.length && /\s/.test(text[i])) i++;
    let title = '';
    if (text[i] === '"' || text[i] === "'" || text[i] === '(') {
        const close = text[i] === '(' ? ')' : text[i];
        const start = ++i;
        while (i < text.length && text[i] !== close) {
            if (text[i] === '\\' && i + 1 < text.length) i += 2; else i++;
        }
        if (i >= text.length) return null;
        title = text.slice(start, i).replace(/\\([\s\S])/g, '$1');
        i++;
        while (i < text.length && /\s/.test(text[i])) i++;
    }
    if (text[i] !== ')') return null;
    return { href: href.replace(/\\([\s\S])/g, '$1'), title, end: i + 1 };
}

function findClosingBracket(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '\\') { i++; continue; }
        if (text[i] === '[') depth++;
        else if (text[i] === ']') { depth--; if (depth === 0) return i; }
    }
    return -1;
}

function renderImage(src, alt, title, ctx) {
    const safe = rewriteHref(src, ctx);
    if (!safe || safe === '#' || !/^(?:https?:\/\/|\/(?!\/))/i.test(safe)) return esc(alt || '');
    let url = safe;
    let srcset = '';
    const media = /^(https:\/\/openvibe\.media\/o\/med_[0-9A-Za-z]+)(?:\?.*)?$/.exec(safe);
    if (media) {
        const widths = [320, 480, 640, 960];
        srcset = ` srcset="${widths.map((w) => `${media[1]}?w=${w} ${w}w`).join(', ')}" sizes="(max-width: 760px) 100vw, 760px"`;
        url = `${media[1]}?w=960`;
    }
    return `<img src="${esc(url)}" alt="${esc(alt || '')}"${title ? ` title="${esc(title)}"` : ''}${srcset} loading="lazy" decoding="async">`;
}

function renderInline(raw, ctx = {}, depth = 0, refs = {}) {
    if (depth > 4) return esc(String(raw == null ? '' : raw));
    const text = String(raw == null ? '' : raw).replace(/\u0000/g, '');
    const store = [];
    const hold = (html) => {
        const id = store.length;
        store.push(html);
        return `\u0000${id}\u0000`;
    };
    let work = '';
    for (let i = 0; i < text.length;) {
        const ch = text[i];
        // Backslash escape of ASCII punctuation
        if (ch === '\\' && i + 1 < text.length && /[\\`*_[\]()#+\-.!>~]/.test(text[i + 1])) {
            work += hold(esc(text[i + 1]));
            i += 2;
            continue;
        }
        // Code span (one or more backticks)
        if (ch === '`') {
            let n = 0;
            while (text[i + n] === '`') n++;
            const fence = '`'.repeat(n);
            let end = text.indexOf(fence, i + n);
            while (end >= 0) {
                if (text[end - 1] !== '`' && text[end + n] !== '`') break;
                end = text.indexOf(fence, end + n);
            }
            if (end >= 0) {
                let code = text.slice(i + n, end).replace(/\n/g, ' ');
                if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1);
                work += hold(`<code>${esc(code)}</code>`);
                i = end + n;
                continue;
            }
            work += ch;
            i++;
            continue;
        }
        // Image ![alt](src "title") or reference
        if (ch === '!' && text[i + 1] === '[') {
            const close = findClosingBracket(text, i + 1);
            if (close > 0) {
                let href = null; let title = ''; let end = close + 1;
                if (text[close + 1] === '(') {
                    const dest = parseDestination(text, close + 1);
                    if (dest) { href = dest.href; title = dest.title; end = dest.end; }
                } else if (text[close + 1] === '[') {
                    const rclose = findClosingBracket(text, close + 1);
                    if (rclose > 0) {
                        const id = (text.slice(close + 2, rclose) || text.slice(i + 2, close)).toLowerCase().replace(/\s+/g, ' ');
                        if (refs[id]) { href = refs[id].href; title = refs[id].title; end = rclose + 1; }
                    }
                }
                if (href != null) {
                    const alt = stripInline(text.slice(i + 2, close));
                    work += hold(renderImage(href, alt, title, ctx));
                    i = end;
                    continue;
                }
            }
        }
        // Link [label](href "title") or reference
        if (ch === '[') {
            const close = findClosingBracket(text, i);
            if (close > 0) {
                let href = null; let title = ''; let end = close + 1;
                if (text[close + 1] === '(') {
                    const dest = parseDestination(text, close + 1);
                    if (dest) { href = dest.href; title = dest.title; end = dest.end; }
                } else if (text[close + 1] === '[') {
                    const rclose = findClosingBracket(text, close + 1);
                    if (rclose > 0) {
                        const id = (text.slice(close + 2, rclose) || text.slice(i + 1, close)).toLowerCase().replace(/\s+/g, ' ');
                        if (refs[id]) { href = refs[id].href; title = refs[id].title; end = rclose + 1; }
                    }
                }
                if (href != null) {
                    const label = renderInline(text.slice(i + 1, close), ctx, depth + 1, refs);
                    const target = rewriteHref(href, ctx);
                    if (!target) { work += hold(label); i = end; continue; }
                    const external = /^https?:\/\//i.test(target) && !(ctx.home && target.startsWith(`${ctx.home}/`));
                    work += hold(`<a href="${esc(target)}"${external ? ' rel="noopener"' : ''}${title ? ` title="${esc(title)}"` : ''}>${label}</a>`);
                    i = end;
                    continue;
                }
            }
        }
        // Autolink <https://…> or <mailto:…> or <name@example.com>
        if (ch === '<') {
            const close = text.indexOf('>', i + 1);
            if (close > 0) {
                const inside = text.slice(i + 1, close);
                if (/^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(inside)) {
                    const external = /^https?:\/\//i.test(inside) && !(ctx.home && inside.startsWith(`${ctx.home}/`));
                    work += hold(`<a href="${esc(inside)}"${external ? ' rel="noopener"' : ''}>${esc(inside.replace(/^mailto:/i, ''))}</a>`);
                    i = close + 1;
                    continue;
                }
                if (/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(inside)) {
                    work += hold(`<a href="mailto:${esc(inside)}">${esc(inside)}</a>`);
                    i = close + 1;
                    continue;
                }
            }
        }
        work += ch;
        i++;
    }
    let out = esc(work);
    out = out
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?=[^\w]|$)/g, '$1<strong>$2</strong>')
        .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
        .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?=[^\w*]|$)/g, '$1<em>$2</em>')
        .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?=[^\w]|$)/g, '$1<em>$2</em>');
    let guard = 0;
    while (/\u0000\d+\u0000/.test(out) && guard++ < 20) {
        out = out.replace(/\u0000(\d+)\u0000/g, (m, n) => (store[Number(n)] != null ? store[Number(n)] : ''));
    }
    return out;
}

// ── Markdown: blocks ─────────────────────────────────────────

function splitTableRow(line) {
    return line.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}
function isTableSeparator(line) {
    if (!/^\s*\|?\s*:?-{2,}/.test(line)) return false;
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')));
}
const listMarker = (line) => /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
const indentOf = (line) => (/^\s*/.exec(line) || [''])[0].replace(/\t/g, '    ').length;

function makeSnippet(code, lang, state) {
    const id = `ov-docs-code-${state.slug || 'doc'}-${state.codeIndex++}`;
    let snippet = kit.snippet({ code, id, label: 'Copy code' });
    // Kit's snippet is the copy-button code block; the language label is ours.
    snippet = snippet.replace('<div class="ovk-snip">', `<div class="ovk-snip ov-docs-code"${lang ? ` data-lang="${esc(lang)}"` : ''}>`);
    return snippet;
}

function renderCodeFence(lines, start, ctx, state) {
    const open = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)?.*$/.exec(lines[start]);
    const marker = open[1][0];
    const len = open[1].length;
    const lang = (open[2] || '').replace(/[^A-Za-z0-9_+#.-]/g, '').slice(0, 24);
    const code = [];
    let i = start + 1;
    while (i < lines.length) {
        const close = new RegExp(`^\\s{0,3}${marker}{${len},}\\s*$`).exec(lines[i]);
        if (close) { i++; break; }
        code.push(lines[i++]);
    }
    return { html: makeSnippet(code.join('\n'), lang, state), next: i };
}

function renderCallout(kind, quoteLines, ctx, state) {
    const tones = { note: ['info', 'Note'], tip: ['spark', 'Tip'], important: ['info', 'Important'], warning: ['alert', 'Warning'], caution: ['alert', 'Caution'] };
    const [icon, title] = tones[kind] || tones.note;
    const inner = renderMarkdownBlocks(quoteLines.join('\n'), ctx, state);
    return `<aside class="ov-docs-callout ov-docs-callout--${esc(kind)}" role="note"><p class="ov-docs-callout-h">${kit.icon(icon)}<span>${esc(title)}</span></p><div class="ov-docs-callout-b">${inner.html}</div></aside>`;
}

function renderList(lines, start, baseIndent, ctx, state) {
    const first = listMarker(lines[start]);
    if (!first) return { html: '', next: start };
    const ordered = /\d/.test(first[2]);
    const startNumber = ordered ? parseInt(first[2], 10) || 1 : 1;
    const items = [];
    let current = null;
    let i = start;
    const closer = (text, orderedType) => {
        const m = listMarker(text);
        if (!m) return false;
        return /\d/.test(m[2]) === orderedType && indentOf(text) <= baseIndent;
    };
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
            let j = i + 1;
            while (j < lines.length && !lines[j].trim()) j++;
            if (j >= lines.length) break;
            const next = lines[j];
            const nm = listMarker(next);
            const nind = indentOf(next);
            if (nm && nind === baseIndent && (/\d/.test(nm[2]) === ordered)) { i = j; continue; }
            if (nind > baseIndent && current) { current.lines.push(''); i = j; continue; }
            break;
        }
        const m = listMarker(line);
        const ind = indentOf(line);
        if (m && ind === baseIndent) {
            if (/\d/.test(m[2]) !== ordered) break;
            if (current) items.push(current);
            current = { lines: [m[3]], start: ordered ? parseInt(m[2], 10) || 1 : null };
            i++;
            continue;
        }
        if (m && ind < baseIndent) break;
        if (m && ind > baseIndent && current) {
            const strip = Math.min(ind, baseIndent + 2);
            current.lines.push(line.slice(strip));
            i++;
            continue;
        }
        if (current && ind > baseIndent) {
            const strip = Math.min(ind, baseIndent + 2);
            current.lines.push(line.slice(strip));
            i++;
            continue;
        }
        if (current) {
            // lazy continuation line
            current.lines.push(line.trim());
            i++;
            continue;
        }
        break;
    }
    if (current) items.push(current);
    if (!items.length) return { html: '', next: start + 1 };
    const renderItem = (item) => {
        const itemLines = item.lines.slice();
        let first = true;
        let task = null;
        const parts = [];
        let para = [];
        const flush = () => {
            if (!para.length) return;
            let text = para.join(' ');
            if (first) {
                const tm = /^\[([ xX])\]\s+(.*)$/.exec(text);
                if (tm) { task = tm[1].toLowerCase() === 'x'; text = tm[2]; }
                first = false;
            }
            parts.push(renderInline(text, ctx, 0, state.refs));
            para = [];
        };
        for (let j = 0; j < itemLines.length;) {
            const line = itemLines[j];
            if (!line.trim()) { flush(); j++; continue; }
            if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
                flush();
                const f = renderCodeFence(itemLines, j, ctx, state);
                parts.push(f.html);
                j = f.next;
                continue;
            }
            const lm = listMarker(line);
            if (lm) {
                flush();
                const nested = renderList(itemLines, j, indentOf(line), ctx, state);
                if (nested.html) { parts.push(nested.html); j = nested.next; continue; }
            }
            para.push(line.trim());
            j++;
        }
        flush();
        const box = task == null ? '' : `<input class="ov-docs-task" type="checkbox" disabled${task ? ' checked' : ''} aria-label="${task ? 'Done' : 'To do'}"> `;
        return `<li>${box}${parts.join('')}</li>`;
    };
    const tag = ordered ? 'ol' : 'ul';
    const startAttr = ordered && startNumber !== 1 ? ` start="${startNumber}"` : '';
    return { html: `<${tag}${startAttr}>${items.map(renderItem).join('')}</${tag}>`, next: i };
}

/** The block parser shared by the page renderer, callouts and list items. */
function renderMarkdownBlocks(markdown, ctx = {}, state = null) {
    const lines = String(markdown == null ? '' : markdown).replace(/\r\n?/g, '\n').split('\n');
    if (!state) {
        state = { slugs: new Set(), headings: [], title: null, titleId: null, slug: ctx.slug || 'doc', codeIndex: 0, refs: {}, embeds: [], inline: (t) => renderInline(t, ctx, 0, state.refs) };
    }
    const out = [];
    let i = 0;
    const para = [];
    const flush = () => {
        if (!para.length) return;
        out.push(`<p>${renderInline(para.join(' '), ctx, 0, state.refs)}</p>`);
        para.length = 0;
    };
    while (i < lines.length) {
        const line = lines[i];
        // Fenced code
        if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
            flush();
            const f = renderCodeFence(lines, i, ctx, state);
            out.push(f.html);
            i = f.next;
            continue;
        }
        // Embed reference: {{doc:site/slug}} or :::doc site/slug (with optional closing :::)
        const embed = /^\s*(?:\{\{\s*doc(?::|\s)\s*([a-z0-9-]+)\/([a-z0-9-]+)\s*\}\}|:::\s*doc\s+([a-z0-9-]+)\/([a-z0-9-]+))\s*$/i.exec(line);
        if (embed) {
            flush();
            const site = (embed[1] || embed[3]).toLowerCase();
            const slug = (embed[2] || embed[4]).toLowerCase();
            const id = state.embeds.length;
            const ph = `<section class="ov-docs-embed" data-ov-docs-embed="${esc(site)}/${esc(slug)}" data-ov-docs-embed-id="${id}"><p class="ov-docs-embed-src">${esc(site)} / ${esc(slug)}</p></section>`;
            state.embeds.push({ site, slug, id, placeholder: ph });
            out.push(ph);
            i++;
            if (/^\s*:::/.test(line) && /^\s*:::\s*$/.test(lines[i] || '')) i++;
            continue;
        }
        // ATX heading
        const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (heading) {
            flush();
            const level = heading[1].length;
            const raw = heading[2];
            const plain = stripInline(raw);
            const id = slugify(plain, state.slugs);
            const inner = renderInline(raw, ctx, 0, state.refs);
            if (level === 1 && state.title == null) { state.title = plain; state.titleId = id; }
            state.headings.push({ level, id, text: plain, html: inner });
            out.push(`<h${level} id="${esc(id)}">${inner}<a class="ov-docs-anchor" href="#${esc(id)}" aria-label="Link to this section" title="Link to this section">#</a></h${level}>`);
            i++;
            continue;
        }
        // Horizontal rule (also setext heading underline when directly after paragraph text)
        if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
            if (para.length) {
                // Setext heading: the collected paragraph becomes an H2
                const raw = para.join(' ').trim();
                para.length = 0;
                const plain = stripInline(raw);
                const id = slugify(plain, state.slugs);
                const inner = renderInline(raw, ctx, 0, state.refs);
                state.headings.push({ level: 2, id, text: plain, html: inner });
                out.push(`<h2 id="${esc(id)}">${inner}<a class="ov-docs-anchor" href="#${esc(id)}" aria-label="Link to this section" title="Link to this section">#</a></h2>`);
            } else {
                flush();
                out.push('<hr>');
            }
            i++;
            continue;
        }
        if (/^\s{0,3}(?:=+)\s*$/.test(line) && para.length) {
            const raw = para.join(' ').trim();
            para.length = 0;
            const plain = stripInline(raw);
            const id = slugify(plain, state.slugs);
            const inner = renderInline(raw, ctx, 0, state.refs);
            state.headings.push({ level: 1, id, text: plain, html: inner });
            out.push(`<h1 id="${esc(id)}">${inner}<a class="ov-docs-anchor" href="#${esc(id)}" aria-label="Link to this section" title="Link to this section">#</a></h1>`);
            i++;
            continue;
        }
        // Blockquote / GitHub alert
        if (/^\s*>/.test(line)) {
            flush();
            const quote = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
            const alert = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec((quote[0] || '').trim());
            if (alert) {
                out.push(renderCallout(alert[1].toLowerCase(), quote.slice(1), ctx, state));
            } else {
                const inner = renderMarkdownBlocks(quote.join('\n'), ctx, state);
                out.push(`<blockquote class="ov-docs-quote">${inner.html}</blockquote>`);
            }
            continue;
        }
        // Table: header row + |---| separator
        if (/^\s*\|/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
            flush();
            const header = splitTableRow(line);
            const align = splitTableRow(lines[i + 1]).map((c) => {
                const x = c.replace(/\s+/g, '');
                if (x.startsWith(':') && x.endsWith(':')) return 'center';
                if (x.endsWith(':')) return 'right';
                return '';
            });
            i += 2;
            const rows = [];
            while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitTableRow(lines[i++]));
            const cell = (tag, c, idx) => `<${tag}${align[idx] ? ` style="text-align:${align[idx]}"` : ''}>${renderInline(c, ctx, 0, state.refs)}</${tag}>`;
            out.push(`<div class="ov-docs-table-wrap" tabindex="0" role="region" aria-label="Table"><table class="ov-docs-table"><thead><tr>${header.map((c, x) => cell('th', c, x)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${header.map((_, x) => cell('td', r[x] == null ? '' : r[x], x)).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        // List
        const lm = listMarker(line);
        if (lm && indentOf(line) <= 3) {
            flush();
            const l = renderList(lines, i, indentOf(line), ctx, state);
            out.push(l.html);
            i = l.next;
            continue;
        }
        // Blank ends paragraph
        if (!line.trim()) {
            flush();
            i++;
            continue;
        }
        para.push(line.trim());
        i++;
    }
    flush();
    return { html: out.join('\n'), headings: state.headings, title: state.title, titleId: state.titleId, embeds: state.embeds };
}

/** Reference-style link definitions are pulled out before blocks render. */
function extractRefs(lines, state) {
    const kept = [];
    for (const line of lines) {
        const m = /^\s{0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(](.*?)["')])?\s*$/.exec(line);
        if (m) state.refs[m[1].toLowerCase().replace(/\s+/g, ' ')] = { href: m[2], title: m[3] || '' };
        else kept.push(line);
    }
    return kept.join('\n');
}

/**
 * Render one Markdown document (sync). Returns { html, title, titleId, answer, headings, embeds }.
 * options: { slug, docsBase, repoUrl, blobBase, repoDir, home, groups?, ...document context }
 */
function renderMarkdown(markdown, options = {}) {
    const parsed = options.meta ? { meta: options.meta, body: String(markdown) } : parseFrontMatter(markdown);
    const ctx = {
        docsBase: options.docsBase || '/docs',
        repoUrl: options.repoUrl || '',
        blobBase: options.blobBase || '',
        repoDir: options.repoDir || 'docs',
        home: options.home || '',
        site: options.site || '',
        ...options,
    };
    const state = { slugs: new Set(), headings: [], title: null, titleId: null, slug: options.slug || 'doc', codeIndex: 0, refs: {}, embeds: [] };
    const body = extractRefs(parsed.body.replace(/\r\n?/g, '\n').split('\n'), state);
    const rendered = renderMarkdownBlocks(body, { ...ctx, slug: state.slug }, state);
    const title = parsed.meta.title || rendered.title || humanizeSlug(options.slug || 'Documentation');
    const answer = parsed.meta.answer || parsed.meta.description || extractAnswer(parsed.body) || title;
    return {
        html: rendered.html,
        headings: rendered.headings,
        title,
        titleId: rendered.titleId || slugify(stripInline(title)),
        answer: summaryOf(stripInline(answer), 160),
        desc: parsed.meta.description || '',
        group: parsed.meta.group || '',
        updatedMeta: parsed.meta.updated || '',
        embeds: rendered.embeds,
        meta: parsed.meta,
        body: parsed.body.trim(),
    };
}

function humanizeSlug(slug) {
    return String(slug || 'Documentation').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The first plain prose paragraph after the title, skipping headings, fences, lists, tables and alerts. */
function extractAnswer(markdown) {
    const lines = String(markdown == null ? '' : markdown).replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    const startsBlock = (line) => /^\s*(?:#{1,6}\s|```|~~~|\||>|\{\{\s*doc|:::\s*doc)/.test(line)
        || /^\s*(?:[-*+]|\d+[.)])\s+/.test(line) || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i++; continue; }
        if (/^\s{0,3}(```+|~~~+)/.test(line)) {
            const marker = (/^\s{0,3}(```+|~~~+)/.exec(line) || [])[1] || '```';
            i++;
            while (i < lines.length && !new RegExp(`^\\s{0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[i])) i++;
            i++;
            continue;
        }
        if (/^\s{0,3}#{1,6}\s/.test(line)) { i++; continue; }
        if (/^\s*\|/.test(line)) { i++; continue; }
        if (/^\s*>/.test(line)) {
            const q = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
            const text = stripInline(q.filter((x) => !/^\s*\[!/.test(x)).join(' '));
            if (text) return summaryOf(text, 160);
            continue;
        }
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { i++; continue; }
        if (startsBlock(line)) {
            i++;
            while (i < lines.length && lines[i].trim() && !/^\s*(?:#{1,6}\s|```|~~~)/.test(lines[i])) i++;
            continue;
        }
        const para = [];
        while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) para.push(lines[i++].trim());
        if (para.length) {
            const text = stripInline(para.join(' '));
            if (text) return summaryOf(text, 160);
        }
        if (i < lines.length && lines[i].trim()) i++;
    }
    return '';
}

// ── Groups and documents ─────────────────────────────────────

function normalizeGroups(groupsOption) {
    const list = [];
    const add = (id, title, docs) => {
        const slugs = (Array.isArray(docs) ? docs : []).map((x) => String(x).replace(/\.md$/i, '').replace(/^.*\//, '')).filter(Boolean);
        list.push({ id: String(id || slugify(title || 'docs')), title: String(title || id || 'Docs'), docs: slugs });
    };
    if (Array.isArray(groupsOption)) {
        for (const g of groupsOption) {
            if (!g) continue;
            if (typeof g === 'string') { add(slugify(g), g, []); continue; }
            add(g.id || slugify(g.title || g.name || g.label || 'docs'), g.title || g.name || g.label || g.id || 'Docs', g.docs || g.slugs || g.items || []);
        }
    } else if (groupsOption && typeof groupsOption === 'object') {
        for (const [key, value] of Object.entries(groupsOption)) {
            if (Array.isArray(value)) add(slugify(key), key, value);
            else if (value && typeof value === 'object') add(value.id || slugify(value.title || value.name || key), value.title || value.name || key, value.docs || value.slugs || value.items || []);
        }
    }
    return list;
}

function assignGroups(docs, groupsOption) {
    const defs = normalizeGroups(groupsOption);
    const bySlug = new Map(docs.map((d) => [d.slug, d]));
    const used = new Set();
    const groups = defs.map((g) => {
        const items = [];
        for (const slug of g.docs) {
            const doc = bySlug.get(slug) || bySlug.get(slug.toLowerCase());
            if (doc && !used.has(doc.slug)) { used.add(doc.slug); items.push(doc); }
        }
        return { id: g.id, title: g.title, docs: items };
    });
    // Front-matter groups first: attach to an existing group with the same id/title, else add one.
    for (const doc of docs) {
        if (used.has(doc.slug) || !doc.groupMeta) continue;
        const key = doc.groupMeta.trim();
        const id = slugify(key);
        let group = groups.find((g) => g.id === id || g.title.toLowerCase() === key.toLowerCase());
        if (!group) { group = { id, title: key, docs: [] }; groups.push(group); }
        group.docs.push(doc);
        used.add(doc.slug);
    }
    const remaining = docs.filter((d) => !used.has(d.slug));
    if (!groups.length) {
        groups.push({ id: 'docs', title: 'Documentation', docs: remaining.slice() });
        for (const d of remaining) used.add(d.slug);
    } else {
        for (const doc of remaining.slice()) {
            if (doc.slug === 'README') {
                groups[0].docs.unshift(doc);
                used.add(doc.slug);
            }
        }
        const rest = remaining.filter((d) => !used.has(d.slug));
        if (rest.length) {
            let more = groups.find((g) => g.id === 'more');
            if (!more) { more = { id: 'more', title: 'More docs', docs: [] }; groups.push(more); }
            for (const doc of rest) { more.docs.push(doc); used.add(doc.slug); }
        }
    }
    for (const g of groups) for (const d of g.docs) { d.group = g.title; d.groupId = g.id; }
    // README is the index: it has the home group if it is not in any group yet.
    for (const doc of docs) if (!doc.group) { doc.group = groups[0] ? groups[0].title : 'Documentation'; doc.groupId = groups[0] ? groups[0].id : 'docs'; }
    const order = [];
    for (const g of groups) for (const d of g.docs) if (!order.includes(d)) order.push(d);
    for (const d of docs) if (!order.includes(d)) order.push(d);
    return { groups, order };
}

// ── Safe outbound fetches (fixed OpenVibe hosts / configured peers only) ──

function makeCache() {
    return { manifests: new Map(), docs: new Map(), search: new Map(), related: new Map() };
}

async function fetchJson(url, ctx) {
    const f = ctx.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!f) throw new Error('no fetch');
    const u = new URL(url);
    if (u.protocol !== 'https:' && !ctx.allowHttp) throw new Error('only https');
    const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ctx.timeoutMs || DEFAULTS.timeoutMs) : undefined;
    const res = await f(u.href, { headers: { accept: 'application/json', 'user-agent': 'OpenVibeDocs/1.0' }, ...(ctrl ? { signal: ctrl } : {}) });
    if (!res || !res.ok) throw new Error(`doc fetch answered ${res && res.status}`);
    const data = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
    return data;
}

async function fetchText(url, ctx) {
    const f = ctx.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!f) throw new Error('no fetch');
    const u = new URL(url);
    if (u.protocol !== 'https:' && !ctx.allowHttp) throw new Error('only https');
    const ctrl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ctx.timeoutMs || DEFAULTS.timeoutMs) : undefined;
    const res = await f(u.href, { headers: { accept: 'text/markdown, text/plain;q=0.8', 'user-agent': 'OpenVibeDocs/1.0' }, ...(ctrl ? { signal: ctrl } : {}) });
    if (!res || !res.ok) throw new Error(`doc fetch answered ${res && res.status}`);
    const text = typeof res.text === 'function' ? await res.text() : String(res.body || '');
    return text.slice(0, 600 * 1024);
}

async function cachedFetch(cacheMap, key, fn, cacheMs) {
    const now = Date.now();
    const hit = cacheMap.get(key);
    if (hit && now - hit.at < cacheMs) {
        if (hit.error) throw hit.error;
        return hit.value;
    }
    try {
        const value = await fn();
        cacheMap.set(key, { at: now, value });
        if (cacheMap.size > 200) cacheMap.delete(cacheMap.keys().next().value);
        return value;
    } catch (error) {
        // A failed network call is not retried on every page view; the caller falls back gracefully.
        cacheMap.set(key, { at: now, error });
        if (cacheMap.size > 200) cacheMap.delete(cacheMap.keys().next().value);
        throw error;
    }
}

// ── Search ───────────────────────────────────────────────────

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'on', 'and', 'or', 'is', 'it', 'for', 'with', 'my', 'your', 'you', 'do', 'does', 'can', 'i', 'we', 'at', 'by', 'from', 'that', 'this', 'be', 'as', 'if']);
function termsOf(q) {
    const text = String(q == null ? '' : q).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return [...new Set((text.match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2 && !STOP.has(t)))];
}
function snippetAround(text, terms, max = 200) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    const hay = s.toLowerCase();
    let at = -1;
    for (const t of terms) { const x = hay.indexOf(t); if (x >= 0 && (at < 0 || x < at)) at = x; }
    if (at < 0) return `${s.slice(0, max - 1).trimEnd()}…`;
    const start = Math.max(0, at - Math.floor(max / 3));
    const end = Math.min(s.length, start + max);
    return `${start ? '…' : ''}${s.slice(start, end).trim()}${end < s.length ? '…' : ''}`;
}
function searchLocal(docs, q, limit = 20) {
    const terms = termsOf(q);
    const phrase = String(q || '').toLowerCase().trim();
    if (!terms.length) return [];
    const out = [];
    for (const doc of docs) {
        const title = (doc.title || '').toLowerCase();
        const answer = (doc.answer || '').toLowerCase();
        const group = (doc.group || '').toLowerCase();
        const body = (doc.plain || '').toLowerCase();
        let score = 0;
        if (phrase.length >= 3) {
            if (title.includes(phrase)) score += 20;
            if (answer.includes(phrase)) score += 10;
            if (group.includes(phrase)) score += 3;
            if (body.includes(phrase)) score += 2;
        }
        for (const t of terms) {
            if (title.includes(t)) score += 5;
            if (answer.includes(t)) score += 3;
            if (group.includes(t)) score += 1;
            if (body.includes(t)) score += 1;
        }
        if (score <= 0) continue;
        out.push({ doc, score, snippet: snippetAround(doc.answer || doc.plain, terms) });
    }
    return out.sort((a, b) => (b.score - a.score) || String(a.doc.title).localeCompare(String(b.doc.title))).slice(0, limit);
}

function mapNetworkResult(x, source, baseUrl = '') {
    if (!x || typeof x !== 'object') return null;
    const title = String(x.title || x.question || '').trim().slice(0, 200);
    let url = x.url || x.canonical_url || x.href || '';
    try {
        const u = new URL(String(url), baseUrl || undefined);
        if (!/^https?:$/.test(u.protocol)) return null;
        url = u.href;
    } catch { return null; }
    if (!title) return null;
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* */ }
    return {
        title,
        url,
        answer: String(x.summary || x.answer || x.snippet || '').trim().slice(0, 300),
        site: String(x.site || x.owner || host || '').slice(0, 80),
        siteName: String(x.site_name || x.siteName || '').slice(0, 120),
        source,
    };
}

/** Search the network: OpenVibe.Search's index of doc documents, else Help's article aggregate. */
async function searchNetwork(q, ctx) {
    if (!ctx.networkEnabled) return { ok: false, disabled: true, source: null, results: [] };
    const query = String(q || '').trim().slice(0, 200);
    if (!query) return { ok: true, source: null, results: [] };
    const key = `${ctx.searchUrl}|${ctx.helpUrl}|${query.toLowerCase()}`;
    return cachedFetch(ctx.cache.search, key, async () => {
        const searchBase = String(ctx.searchUrl || NETWORK.search).replace(/\/+$/, '');
        let searchOk = false;
        try {
            const data = await fetchJson(`${searchBase}/api/v1/search?q=${encodeURIComponent(query)}&type=doc&limit=6`, ctx);
            if (data && Array.isArray(data.results)) {
                searchOk = true;
                const results = data.results.map((x) => mapNetworkResult(x, 'search', searchBase)).filter(Boolean);
                if (results.length) return { ok: true, source: 'search', results };
            }
        } catch { /* try the Help aggregate */ }
        const helpBase = String(ctx.helpUrl || NETWORK.help).replace(/\/+$/, '');
        for (const p of ['/api/v1/docs', '/api/v1/articles']) {
            try {
                const data = await fetchJson(`${helpBase}${p}?q=${encodeURIComponent(query)}&limit=6`, ctx);
                const list = data && (Array.isArray(data.docs) ? data.docs : Array.isArray(data.articles) ? data.articles : Array.isArray(data.results) ? data.results : null);
                if (list) {
                    const results = list.map((x) => mapNetworkResult(x, 'help', helpBase)).filter(Boolean);
                    if (results.length) return { ok: true, source: p === '/api/v1/docs' ? 'help-docs' : 'help', results };
                    if (p === '/api/v1/docs' && data && Array.isArray(data.docs)) return { ok: true, source: 'help-docs', results: [] };
                }
            } catch { /* try the next aggregate */ }
        }
        return searchOk ? { ok: true, source: 'search', results: [] } : { ok: false, source: null, results: [] };
    }, ctx.cacheMs);
}

// ── Document loading ─────────────────────────────────────────

function normalizeSite(options) {
    const raw = options.site;
    const obj = raw && typeof raw === 'object' ? raw : {};
    const id = String(obj.id || (typeof raw === 'string' ? raw : '') || options.siteId || 'site').toLowerCase();
    const cat = hospitality.siteFor(id) || (typeof raw === 'string' ? hospitality.siteFor(raw) : null) || hospitality.siteFor(obj.home || obj.url || '');
    const name = String(options.name || obj.name || (cat ? (/^Open/.test(cat.name) ? cat.name : `OpenVibe.${cat.name}`) : (id === 'site' ? 'OpenVibe' : id)));
    const rawHome = options.home || obj.home || obj.url || (cat && cat.url) || options.siteUrl || '';
    const home = String(rawHome).replace(/\/+$/, '') || 'https://openvibe.live';
    const desc = { ...(cat ? { id, name, home, description: cat.description, group: cat.group } : {}), ...obj, ...(options.descriptor || {}) };
    desc.id = id;
    desc.name = name;
    desc.home = home;
    if (!desc.docs) desc.docs = `${home}${options.base === '/docs' || !options.base ? '/docs' : options.base}`;
    return { id, name, home, descriptor: desc, catalog: cat };
}

function loadDocs(dir, options, site) {
    const repo = repoInfo(options);
    const base = String(options.base || DEFAULTS.base).replace(/\/+$/, '') || '/docs';
    let files = [];
    try { files = fs.readdirSync(dir); } catch { files = []; }
    const docs = [];
    for (const file of files.sort()) {
        if (!/\.md$/i.test(file) || file.startsWith('.')) continue;
        const slug = file.replace(/\.md$/i, '');
        if (!/^[A-Za-z0-9_-]+$/.test(slug)) continue;
        const full = path.join(dir, file);
        let stat;
        try { stat = fs.statSync(full); } catch { continue; }
        if (!stat.isFile()) continue;
        let raw = '';
        try { raw = fs.readFileSync(full, 'utf8'); } catch { continue; }
        const { meta, body } = parseFrontMatter(raw);
        const source = body.replace(/\r\n?/g, '\n');
        const analysis = renderMarkdown(raw, { ...repoCtx(repo, base, site.home), slug, meta, docsBase: base });
        const title = String(meta.title || analysis.title || humanizeSlug(slug));
        const answer = summaryOf(stripInline(String(meta.answer || meta.description || extractAnswer(body) || title)), 160);
        const pathNow = slug === 'README' ? base : `${base}/${slug}`;
        docs.push({
            slug, file, full, raw, body: source, meta, title, answer,
            desc: String(meta.description || ''),
            groupMeta: String(meta.group || ''),
            group: '', groupId: '',
            updated: meta.updated ? isoOf(meta.updated) || updatedOf(dir, full, meta, stat) : updatedOf(dir, full, meta, stat),
            path: pathNow,
            url: `${site.home}${pathNow}`,
            markdownPath: slug === 'README' ? `${base}.md` : `${base}/${slug}.md`,
            plain: plainMarkdown(source),
            headings: analysis.headings.map((h) => h.text).join(' '),
            analysis,
        });
    }
    docs.sort((a, b) => {
        if (a.slug === 'README') return -1;
        if (b.slug === 'README') return 1;
        return a.slug.localeCompare(b.slug);
    });
    const grouped = assignGroups(docs, options.groups);
    return { docs, groups: grouped.groups, order: grouped.order, repo, base, site };
}

function repoCtx(repo, docsBase, home) {
    return {
        docsBase,
        repoUrl: repo.url,
        blobBase: repo.blobBase,
        repoDir: repo.dir,
        editBase: repo.editBase,
        home,
        slug: '',
    };
}

// ── SEO (openvibe-shared/seo-types type doc, with a compatible fallback) ──

let _seoTypes;
function seoTypes() {
    if (_seoTypes !== undefined) return _seoTypes;
    try { _seoTypes = require('./seo-types'); } catch { _seoTypes = null; }
    return _seoTypes;
}

function describeDoc({ site, path: docPath, canonical, title, answer, updated }) {
    const st = seoTypes();
    if (st && typeof st.describe === 'function') {
        return st.describe({ type: 'doc', site: site.id, siteUrl: site.home, siteName: site.name, path: docPath, url: canonical, title, answer, updated });
    }
    const ld = [{
        '@context': 'https://schema.org', '@type': 'TechArticle', headline: title, url: canonical, description: answer,
        ...(updated ? { dateModified: isoOf(updated) } : {}), publisher: { '@id': 'https://openvibe.network/#org' },
    }];
    return { type: 'doc', url: canonical, title, answer, jsonLd: ld };
}

// ── Page composition (shell + Kit) ───────────────────────────

const escAttr = esc;

function metadataFor(doc, site, repo, base, apiBase = '/api/v1/docs') {
    const edit = repo.editBase ? `${repo.editBase}/${encodeURIComponent(doc.file)}` : '';
    return {
        slug: doc.slug,
        title: doc.title,
        answer: doc.answer,
        path: doc.path,
        url: doc.url,
        markdownPath: doc.markdownPath,
        markdownUrl: `${site.home}${doc.markdownPath}`,
        api: `${site.home}${apiBase}/${encodeURIComponent(doc.slug)}`,
        updated: doc.updated,
        group: doc.group,
        groupId: doc.groupId,
        edit,
    };
}

function renderSidebar(ctx, current, options) {
    const { site, base, groups, repo } = ctx;
    const sections = groups.map((g) => ({
        title: g.title,
        items: g.docs.filter((d) => d.slug !== 'README').map((d) => ({
            href: d.path, label: d.title, here: Boolean(current && current.slug === d.slug),
            attrs: { 'data-ov-docs-nav': d.slug, 'data-ov-docs-search': `${d.title} ${d.answer} ${d.group} ${d.headings || ''}`.toLowerCase() },
        })),
    })).filter((g) => g.items.length);
    const links = `<div class="ov-docs-links">${kit.button({ href: NETWORK.allDocs, label: 'All OpenVibe docs', icon: 'book', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}${kit.button({ href: NETWORK.developers, label: 'Developer docs', icon: 'code', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}</div>`;
    return kit.sidebar({
        id: 'ov-docs-sidebar',
        label: `${site.name} documentation`,
        action: { href: base, label: 'Docs home', icon: 'book' },
        find: { action: base, name: 'q', placeholder: 'Search docs', label: 'Search docs' },
        sections,
        foot: links,
    });
}

function pageHeadExtras(ctx, options, doc) {
    const parts = [
        `<link rel="stylesheet" href="${esc(serve.url('kit.css'))}">`,
        `<link rel="stylesheet" href="${esc(serve.url('kit-layout.css'))}">`,
        `<link rel="stylesheet" href="${esc(serve.url('docs.css'))}">`,
        `<script src="${esc(serve.url('kit-web.js'))}" defer></script>`,
        `<script src="${esc(serve.url('ov-docs.js'))}" defer></script>`,
    ];
    if (doc) {
        const links = agentLayer.linkHeaderTags(doc.path, '/llms.txt');
        parts.push(links.head);
    }
    if (options.head) parts.push(String(options.head));
    return parts.join('\n');
}

function renderDocument(ctx, options, doc, rendered, extras = {}) {
    const { site, base, repo } = ctx;
    const canonical = doc.url;
    const described = describeDoc({ site, path: doc.path, canonical, title: doc.title, answer: doc.answer, updated: doc.updated });
    const sidebar = renderSidebar(ctx, doc, options);
    const bins = ctx.order.filter((d) => d.slug !== 'README');
    const at = bins.findIndex((d) => d.slug === doc.slug);
    const prev = at > 0 ? bins[at - 1] : null;
    const next = doc.slug === 'README' ? (bins[0] || null) : (at >= 0 && at < bins.length - 1 ? bins[at + 1] : null);
    const crumbs = [
        `<li><a href="${esc(site.home)}">${esc(site.name)}</a></li>`,
        `<li><a href="${esc(base)}">Docs</a></li>`,
        ...(doc.group ? [`<li>${esc(doc.group)}</li>`] : []),
        `<li aria-current="page">${esc(doc.title)}</li>`,
    ].join('');
    const editLink = extras.edit || (repo.editBase ? `${repo.editBase}/${encodeURIComponent(doc.file)}` : '');
    const updatedDisplay = displayDate(doc.updated);
    const tocItems = rendered.headings.filter((h) => h.level >= 2 && h.level <= 4);
    const tocList = tocItems.length ? `<ul>${tocItems.map((h) => `<li class="ov-docs-toc-l${h.level}"><a href="#${esc(h.id)}" data-ov-docs-toc-link>${esc(h.text)}</a></li>`).join('')}</ul>` : '';
    const toc = tocList ? `<aside class="ov-docs-toc ov-docs-toc--side" aria-label="On this page"><h2>On this page</h2><nav>${tocList}</nav></aside>` : '';
    const tocFold = tocList ? `<details class="ov-docs-toc ov-docs-toc--fold"><summary>On this page</summary><nav>${tocList}</nav></details>` : '';
    const articleHtml = extras.html || rendered.html;
    const answer = rendered.answer || doc.answer;
    const netLinks = `<div class="ov-docs-network">${kit.button({ href: NETWORK.allDocs, label: 'All OpenVibe docs', icon: 'book', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}${kit.button({ href: NETWORK.developers, label: 'Developer docs', icon: 'code', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}</div>`;
    const metaLine = [
        updatedDisplay ? `<span class="ov-docs-updated">Updated <time datetime="${esc(doc.updated || '')}">${esc(updatedDisplay)}</time></span>` : '',
        editLink ? kit.button({ href: editLink, label: 'Edit on GitHub', icon: 'pencil', kind: 'quiet', small: true, attrs: { rel: 'noopener' } }) : '',
    ].filter(Boolean).join('');
    const pager = prev || next
        ? `<nav class="ov-docs-pager" aria-label="Docs pages">${prev ? `<a class="ov-docs-pager-link ov-docs-pager-prev" href="${esc(prev.path)}">${kit.icon('back')}<span><small>Previous</small><strong>${esc(prev.title)}</strong></span></a>` : '<span></span>'}${next ? `<a class="ov-docs-pager-link ov-docs-pager-next" href="${esc(next.path)}"><span><small>Next</small><strong>${esc(next.title)}</strong></span>${kit.icon('forward')}</a>` : ''}</nav>`
        : '';
    const relatedHtml = extras.related && extras.related.length
        ? kit.list(extras.related.map((r) => kit.row({ href: r.href, rel: r.external ? 'noopener' : '', title: r.title, sub: r.sub || '', meta: r.meta || '' })), { title: 'Related docs' })
        : '';
    const mainBody = `<main id="main" class="ov-docs-main">
<div class="ov-docs-main-inner">
<header class="ov-docs-head">
<nav class="ov-docs-crumbs" aria-label="Breadcrumb"><ol>${crumbs}</ol></nav>
<div class="ov-docs-head-top">${kit.sidebarButton({ id: 'ov-docs-sidebar', label: 'Docs menu' })}${netLinks}</div>
<h1 class="ov-docs-title" id="${esc(rendered.titleId || slugify(doc.title))}">${esc(doc.title)}</h1>
${answer ? `<p class="ov-docs-answer">${esc(answer)}</p>` : ''}
${metaLine ? `<div class="ov-docs-meta">${metaLine}</div>` : ''}
</header>
${tocFold}
<div class="ov-docs-grid">
<article class="ov-base ov-docs-article" id="ov-docs-article">${articleHtml}</article>
${toc}
</div>
${relatedHtml}
${pager}
<p class="ov-docs-source">This page is rendered from <code>${esc(repo.dir || 'docs')}/${esc(doc.file)}</code> in the <a href="${esc(repo.url || site.home)}" rel="noopener">${esc(site.name)} repository</a>.${editLink ? ` Found a mistake? <a href="${esc(editLink)}" rel="noopener">Edit it on GitHub</a>.` : ''}</p>
</div>
</main>`;
    const body = `<a class="ov-docs-skip" href="#main">Skip to content</a>
<div id="navbar-mount"></div>
${kit.withSidebar({ sidebar, body: mainBody })}`;
    const titleSuffix = ` — ${site.name} Docs`;
    const html = shell.page({
        name: site.name,
        service: site.id,
        bodyClass: 'ov-docs-body',
        lang: 'en',
        title: doc.title,
        siteName: site.name,
        titleSuffix,
        description: answer,
        canonical,
        type: 'article',
        jsonLd: described.jsonLd,
        head: pageHeadExtras(ctx, options, doc),
        navbar: { service: site.id, ...(options.navbar || {}) },
        footer: options.footer || { service: site.id, variant: 'compact' },
        body,
    });
    return {
        html,
        jsonLd: described.jsonLd,
        linkHeader: agentLayer.linkHeaderTags(doc.path, '/llms.txt').header,
        title: doc.title,
        answer,
    };
}

/** The first H1 in a rendered doc is the page header's H1; remove the duplicate from the article body. */
function stripFirstH1(html) {
    return String(html || '').replace(/<h1\b[^>]*>[\s\S]*?<\/h1>\s*/i, '');
}

// ── Async page pieces: embeds, related docs ──────────────────

function peerUrl(siteRef, ctx) {
    const ref = String(siteRef || '').toLowerCase();
    if (ctx.peers && ctx.peers[ref]) return String(ctx.peers[ref]).replace(/\/+$/, '');
    const cat = hospitality.siteFor(ref);
    return cat ? String(cat.url).replace(/\/+$/, '') : '';
}

async function resolveEmbed(embed, ctx, depth = 0) {
    const remote = peerUrl(embed.site, ctx);
    const cat = hospitality.siteFor(embed.site);
    const siteName = cat ? (/^Open/.test(cat.name) ? cat.name : `OpenVibe.${cat.name}`) : embed.site;
    const fallbackUrl = remote ? `${remote}${ctx.base}/${embed.slug}` : '';
    const fallback = `<section class="ov-docs-embed" data-ov-docs-embed="${esc(embed.site)}/${esc(embed.slug)}"><p class="ov-docs-embed-src">Embedded doc <strong>${esc(siteName)} / ${esc(embed.slug)}</strong>${fallbackUrl ? ` — <a href="${esc(fallbackUrl)}" rel="noopener">read it on ${esc(siteName)}</a>` : ''}</p></section>`;
    if (depth > 1) return fallback;
    if (!ctx.networkEnabled && !ctx.fetchImpl) return fallback;
    if (!remote) return fallback;
    try {
        let markdown = '';
        let title = '';
        const apiKey = `${remote}/api/v1/docs/${embed.slug}`;
        let meta = null;
        try {
            meta = await cachedFetch(ctx.cache.docs, apiKey, () => fetchJson(apiKey, ctx), ctx.cacheMs);
            if (meta && typeof meta.markdown === 'string') { markdown = meta.markdown; title = meta.title || ''; }
        } catch { /* fall back to the twin */ }
        if (!markdown) {
            const manifest = await cachedFetch(ctx.cache.manifests, `${remote}/docs.json`, () => fetchJson(`${remote}/docs.json`, ctx), ctx.cacheMs);
            const entry = manifest && Array.isArray(manifest.docs) ? manifest.docs.find((d) => d && d.slug === embed.slug) : null;
            const mdUrl = entry && entry.markdown ? entry.markdown : `${remote}${ctx.base}/${embed.slug}.md`;
            markdown = await cachedFetch(ctx.cache.docs, mdUrl, () => fetchText(mdUrl, ctx), ctx.cacheMs);
            title = (entry && entry.title) || title;
        }
        if (!markdown) return fallback;
        const parsed = renderMarkdown(markdown, { ...repoCtx(ctx.repo, ctx.base, ctx.site.home), slug: `${embed.site}-${embed.slug}`, docsBase: `${remote}${ctx.base}`, home: remote });
        title = title || parsed.title;
        const body = stripFirstH1(parsed.html);
        const sourceHref = fallbackUrl || `${remote}${ctx.base}/${embed.slug}`;
        return `<section class="ov-docs-embed" data-ov-docs-embed="${esc(embed.site)}/${esc(embed.slug)}"><header class="ov-docs-embed-head"><span class="ov-docs-embed-from">From ${esc(siteName)}</span><h2><a href="${esc(sourceHref)}" rel="noopener">${esc(title)}</a></h2></header><div class="ov-docs-embed-body ov-base">${body}</div><p class="ov-docs-embed-src"><a href="${esc(sourceHref)}" rel="noopener">Read ${esc(title)} on ${esc(siteName)}</a></p></section>`;
    } catch {
        return fallback;
    }
}

function keywordScore(doc, other) {
    const a = new Set(termsOf(`${doc.title} ${doc.answer} ${doc.group}`));
    const b = new Set(termsOf(`${other.title} ${other.answer} ${other.group || ''}`));
    let n = 0;
    for (const t of a) if (b.has(t)) n++;
    return n;
}

function relatedLocal(doc, ctx, limit = 3) {
    const pool = ctx.order.filter((d) => d.slug !== doc.slug && d.slug !== 'README');
    return pool
        .map((d) => ({ d, score: keywordScore(doc, d) + (d.group === doc.group ? 2 : 0) }))
        .sort((a, b) => (b.score - a.score) || ctx.order.indexOf(a.d) - ctx.order.indexOf(b.d))
        .slice(0, limit)
        .map(({ d }) => ({ href: d.path, title: d.title, sub: d.answer, meta: d.group, external: false }));
}

async function relatedNetwork(doc, ctx, limit = 3) {
    if (!ctx.networkEnabled) return [];
    const key = `${ctx.site.id}|${doc.slug}`;
    try {
        return await cachedFetch(ctx.cache.related, key, async () => {
            const hops = hospitality.nextHops(ctx.site.id, { seed: doc.url || doc.path, count: 3 });
            const found = await Promise.all(hops.map(async (hop) => {
                try {
                    const base = String(hop.url).replace(/\/+$/, '');
                    const manifest = await cachedFetch(ctx.cache.manifests, `${base}/docs.json`, () => fetchJson(`${base}/docs.json`, ctx), ctx.cacheMs);
                    const list = manifest && Array.isArray(manifest.docs) ? manifest.docs.filter((d) => d && d.title && d.url) : [];
                    if (!list.length) return null;
                    const pick = list.map((d) => ({ d, score: keywordScore(doc, d) })).sort((a, b) => b.score - a.score)[0].d;
                    return { href: pick.url, title: pick.title, sub: `${hop.name}${pick.answer ? ` · ${pick.answer}` : ''}`, meta: hop.name, external: true };
                } catch { return null; }
            }));
            return found.filter(Boolean).slice(0, limit);
        }, ctx.cacheMs);
    } catch {
        return [];
    }
}

// ── The public mount ─────────────────────────────────────────

function create(options = {}) {
    const opts = { ...DEFAULTS, ...options };
    const dir = path.resolve(opts.dir || path.join(process.cwd(), 'docs'));
    const base = String(opts.base || DEFAULTS.base).replace(/\/+$/, '') || '/docs';
    const apiBase = String(opts.apiBase || DEFAULTS.apiBase).replace(/\/+$/, '') || '/api/v1/docs';
    const manifestPath = String(opts.manifestPath || DEFAULTS.manifestPath);
    const site = normalizeSite({ ...opts, base });
    const cacheMap = makeCache();
    const ctx = {
        opts, dir, base, apiBase, manifestPath, site,
        fetchImpl: opts.fetch || null,
        networkEnabled: opts.network !== false,
        searchUrl: opts.searchUrl || NETWORK.search,
        helpUrl: opts.helpUrl || NETWORK.help,
        timeoutMs: Number(opts.timeoutMs) || DEFAULTS.timeoutMs,
        cacheMs: Number(opts.cacheMs) || DEFAULTS.cacheMs,
        allowHttp: Boolean(opts.allowHttp),
        cache: cacheMap,
        peers: opts.peers || {},
        repo: repoInfo(opts),
    };

    function loading() {
        const loaded = loadDocs(dir, opts, site);
        Object.assign(ctx, loaded, { repo: loaded.repo });
        return loaded;
    }

    function docs() {
        const loaded = loading();
        return loaded.docs;
    }
    function docBySlug(slug) {
        if (!slug || !/^[A-Za-z0-9_-]+$/.test(String(slug))) return null;
        const key = String(slug);
        return docs().find((d) => d.slug === key) || docs().find((d) => d.slug.toLowerCase() === key.toLowerCase()) || null;
    }

    function metadata(doc) {
        return metadataFor(doc, site, ctx.repo, base, apiBase);
    }

    function apiList() {
        const list = docs().map(metadata);
        return {
            site: site.id,
            name: site.name,
            url: `${site.home}${base}`,
            manifest: `${site.home}${manifestPath}`,
            count: list.length,
            docs: list.map(({ slug, title, answer, path: p, url, updated, group }) => ({ slug, title, answer, path: p, url, updated, group })),
        };
    }

    function manifest() {
        const list = docs().map(metadata);
        const latest = list.reduce((m, d) => (!m || (d.updated && d.updated > m) ? d.updated : m), '') || '';
        return {
            version: 1,
            network: 'OpenVibe',
            id: site.id,
            name: site.name,
            site: { id: site.id, name: site.name, url: site.home },
            home: site.home,
            docs_url: `${site.home}${base}`,
            api: `${site.home}${apiBase}`,
            manifest: `${site.home}${manifestPath}`,
            updated: latest,
            count: list.length,
            docs: list.map((d) => ({ slug: d.slug, title: d.title, answer: d.answer, path: d.path, url: d.url, markdown: d.markdownUrl, api: d.api, updated: d.updated, group: d.group })),
        };
    }

    async function renderApiDoc(doc) {
        const rendered = renderMarkdown(doc.raw, { ...repoCtx(ctx.repo, base, site.home), slug: doc.slug, meta: doc.meta });
        const embeds = await resolveEmbeds(rendered.embeds, ctx, 0);
        let html = rendered.html;
        for (const e of embeds) html = html.split(e.placeholder).join(e.html);
        const meta = metadata(doc);
        return {
            site: site.id,
            slug: doc.slug,
            title: doc.title,
            answer: doc.answer,
            path: doc.path,
            url: doc.url,
            updated: doc.updated,
            group: doc.group,
            markdown: doc.body,
            html,
            headings: rendered.headings.map((h) => ({ id: h.id, text: h.text, level: h.level })),
            manifest: `${site.home}${manifestPath}`,
        };
    }

    async function resolveEmbeds(embeds, c, depth) {
        const out = [];
        for (const e of embeds || []) out.push({ ...e, html: await resolveEmbed(e, c, depth) });
        return out;
    }

    async function renderDocPage(doc, query = {}) {
        const rendered = renderMarkdown(doc.raw, { ...repoCtx(ctx.repo, base, site.home), slug: doc.slug, meta: doc.meta });
        const embeds = await resolveEmbeds(rendered.embeds, ctx, 0);
        let html = rendered.html;
        for (const e of embeds) html = html.split(e.placeholder).join(e.html);
        const local = relatedLocal(doc, ctx, 3);
        const network = await relatedNetwork(doc, ctx, 3);
        const related = [...local, ...network].slice(0, 6);
        return renderDocument(ctx, opts, doc, { ...rendered, html: stripFirstH1(html) }, { related });
    }

    async function renderTwin(doc) {
        const rendered = renderMarkdown(doc.raw, { ...repoCtx(ctx.repo, base, site.home), slug: doc.slug, meta: doc.meta });
        const embeds = await resolveEmbeds(rendered.embeds, ctx, 0);
        let html = rendered.html;
        for (const e of embeds) html = html.split(e.placeholder).join(e.html);
        const agents = opts.descriptor === false || opts.forAgents === false ? null : { ...site.descriptor, home: site.home, docs: `${site.home}${base}` };
        const twin = agentLayer.markdownTwin({
            html: `<main>${stripFirstH1(html)}</main>`,
            title: doc.title,
            canonical: doc.url,
            updated: doc.updated,
            agents,
        });
        return twin;
    }

    async function renderSearchPage(q) {
        const query = String(q || '').trim().slice(0, 200);
        const lc = loading();
        const localHits = searchLocal(lc.docs, query, 20);
        let network = { ok: false, source: null, results: [] };
        if (query && ctx.networkEnabled) {
            try { network = await searchNetwork(query, ctx); } catch { network = { ok: false, source: null, results: [] }; }
        }
        const ownHome = site.home.toLowerCase();
        const netHits = (network.results || []).filter((r) => !r.url.toLowerCase().startsWith(`${ownHome}/`) && r.url.toLowerCase() !== ownHome);
        const localRows = localHits.map((h) => kit.row({
            href: h.doc.path, title: h.doc.title, sub: h.snippet || h.doc.answer, meta: h.doc.group,
            badge: kit.badge('Doc', 'accent'),
        }));
        const netRows = netHits.map((r) => kit.row({
            href: r.url, rel: 'noopener', title: r.title, sub: r.answer || r.site, meta: r.source === 'search' ? 'OpenVibe.Search' : 'OpenVibe.Help',
        }));
        const searchForm = kit.find({ action: base, name: 'q', value: query, placeholder: 'Search this site and the network', label: 'Search docs' });
        const results = !query
            ? kit.empty({ icon: 'search', title: 'Search the docs', text: 'Type a word or question to search this site, OpenVibe.Search and OpenVibe.Help.' })
            : `<section class="ov-docs-search" aria-labelledby="ov-docs-search-h"><h2 id="ov-docs-search-h">Results for “${esc(query)}”</h2>
${localRows.length ? kit.list(localRows, { title: `On ${site.name}`, flush: false }) : kit.notice({ kind: 'info', text: `No ${site.name} docs match “${query}”.` })}
${network.ok && netRows.length ? kit.list(netRows, { title: 'Across the OpenVibe network' }) : network.ok ? kit.notice({ kind: 'info', text: 'No network docs matched this search.' }) : ctx.networkEnabled ? kit.notice({ kind: 'warn', text: `Network docs search is unavailable right now. Try <a href="${esc(NETWORK.allDocs)}" rel="noopener">All OpenVibe docs</a> on OpenVibe.Help.`, html: `Network docs search is unavailable right now. Try <a href="${esc(NETWORK.allDocs)}" rel="noopener">All OpenVibe docs</a> on OpenVibe.Help.` }) : ''}
<p class="ov-docs-search-links"><a href="${esc(NETWORK.allDocs)}" rel="noopener">All OpenVibe docs</a> · <a href="${esc(NETWORK.developers)}" rel="noopener">Developer docs</a></p>
</section>`;
        const sidebar = renderSidebar(ctx, null, opts);
        const mainBody = `<main id="main" class="ov-docs-main"><div class="ov-docs-main-inner">
<header class="ov-docs-head"><nav class="ov-docs-crumbs" aria-label="Breadcrumb"><ol><li><a href="${esc(site.home)}">${esc(site.name)}</a></li><li><a href="${esc(base)}">Docs</a></li><li aria-current="page">Search</li></ol></nav>
<div class="ov-docs-head-top">${kit.sidebarButton({ id: 'ov-docs-sidebar', label: 'Docs menu' })}<div class="ov-docs-network">${kit.button({ href: NETWORK.allDocs, label: 'All OpenVibe docs', icon: 'book', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}${kit.button({ href: NETWORK.developers, label: 'Developer docs', icon: 'code', kind: 'quiet', small: true, attrs: { rel: 'noopener' } })}</div></div>
<h1 class="ov-docs-title">Search docs</h1>
<p class="ov-docs-answer">Search ${esc(site.name)}'s docs and the OpenVibe network.</p>
${searchForm}</header>
${results}
</div></main>`;
        const body = `<a class="ov-docs-skip" href="#main">Skip to content</a>
<div id="navbar-mount"></div>
${kit.withSidebar({ sidebar, body: mainBody })}`;
        const canonical = `${site.home}${base}`;
        const html = shell.page({
            name: site.name, service: site.id, bodyClass: 'ov-docs-body', lang: 'en', title: `Search docs`, siteName: site.name,
            titleSuffix: ` — ${site.name} Docs`, description: `Search ${site.name} documentation.`, canonical,
            robots: 'noindex, follow', type: 'website',
            head: pageHeadExtras(ctx, opts, null),
            navbar: { service: site.id, ...(opts.navbar || {}) },
            footer: opts.footer || { service: site.id, variant: 'compact' },
            body,
        });
        return html;
    }

    async function renderIndexForNoReadme() {
        const lc = loading();
        const rows = [];
        for (const g of lc.groups) {
            for (const d of g.docs) rows.push(d);
        }
        const sidebar = renderSidebar(ctx, null, opts);
        const bodyList = lc.groups.map((g) => {
            const list = g.docs.map((d) => kit.row({ href: d.path, title: d.title, sub: d.answer, meta: '' }));
            return list.length ? kit.list(list, { title: g.title }) : '';
        }).join('');
        const mainBody = `<main id="main" class="ov-docs-main"><div class="ov-docs-main-inner"><header class="ov-docs-head"><nav class="ov-docs-crumbs" aria-label="Breadcrumb"><ol><li><a href="${esc(site.home)}">${esc(site.name)}</a></li><li aria-current="page">Docs</li></ol></nav><div class="ov-docs-head-top">${kit.sidebarButton({ id: 'ov-docs-sidebar', label: 'Docs menu' })}</div><h1 class="ov-docs-title">${esc(site.name)} documentation</h1><p class="ov-docs-answer">Guides, API references and notes for ${esc(site.name)}.</p></header>${bodyList}<p class="ov-docs-search-links"><a href="${esc(NETWORK.allDocs)}" rel="noopener">All OpenVibe docs</a> · <a href="${esc(NETWORK.developers)}" rel="noopener">Developer docs</a></p></div></main>`;
        const page = `<a class="ov-docs-skip" href="#main">Skip to content</a>\n<div id="navbar-mount"></div>\n${kit.withSidebar({ sidebar, body: mainBody })}`;
        return shell.page({
            name: site.name, service: site.id, bodyClass: 'ov-docs-body', lang: 'en', title: 'Documentation', siteName: site.name,
            titleSuffix: ` — ${site.name} Docs`, description: `Documentation for ${site.name}.`, canonical: `${site.home}${base}`,
            type: 'website', head: pageHeadExtras(ctx, opts, null),
            navbar: { service: site.id, ...(opts.navbar || {}) },
            footer: opts.footer || { service: site.id, variant: 'compact' }, body: page,
        });
    }

    function notFoundPage() {
        const sidebar = renderSidebar(ctx, null, opts);
        const mainBody = `<main id="main" class="ov-docs-main"><div class="ov-docs-main-inner"><header class="ov-docs-crumbs"><ol><li><a href="${esc(site.home)}">${esc(site.name)}</a></li><li><a href="${esc(base)}">Docs</a></li></ol></header>${kit.empty({ icon: 'file', title: 'No such doc', text: 'That documentation page does not exist. Search the docs or go back to the index.', action: { href: base, label: 'All docs', icon: 'book' } })}</div></main>`;
        return shell.page({
            name: site.name, service: site.id, bodyClass: 'ov-docs-body', lang: 'en', title: 'Doc not found', siteName: site.name,
            titleSuffix: ` — ${site.name} Docs`, robots: 'noindex, follow', canonical: `${site.home}${base}`,
            head: pageHeadExtras(ctx, opts, null), navbar: { service: site.id, ...(opts.navbar || {}) },
            footer: opts.footer || { service: site.id, variant: 'compact' },
            body: `<div id="navbar-mount"></div>\n${kit.withSidebar({ sidebar, body: mainBody })}`,
        });
    }

    async function sendHtml(req, res, doc, query) {
        const page = await renderDocPage(doc, query);
        res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
        res.set('Link', [page.linkHeader, `<${doc.url}>; rel="canonical"`].filter(Boolean).join(', '));
        res.set('Vary', 'Accept');
        res.type('html').send(page.html);
    }

    async function sendTwin(req, res, doc) {
        if (!doc) return res.status(404).type('text/markdown; charset=utf-8').send('# Not found\n');
        const twin = await renderTwin(doc);
        res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
        res.set('Link', `<${doc.url}>; rel="canonical", </llms.txt>; rel="describedby"`);
        res.type('text/markdown; charset=utf-8').send(twin);
    }

    function wantsMarkdown(req) {
        if (req.query && String(req.query.format || '').toLowerCase() === 'markdown') return true;
        const accept = String(req.headers.accept || '');
        if (!accept || /text\/html/i.test(accept)) return false;
        try { return typeof req.accepts === 'function' && req.accepts(['html', 'text/markdown']) === 'text/markdown'; } catch { return /text\/markdown/i.test(accept); }
    }

    function mount(app) {
        const get = (paths, fn) => {
            const wrapped = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
            app.get(paths, wrapped);
        };
        const safeBase = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Markdown twins first, before the HTML routes can catch a `.md` slug.
        get(`${base}.md`, (req, res) => sendTwin(req, res, docBySlug('README')));
        get(`${base}/:slug.md`, (req, res) => sendTwin(req, res, docBySlug(req.params.slug)));
        // The manifest other sites read.
        get(manifestPath, (req, res) => {
            res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
            res.set('Access-Control-Allow-Origin', '*');
            res.set('Content-Type', 'application/json; charset=utf-8');
            res.send(JSON.stringify(manifest()));
        });
        // API: list, search then one doc (so "search" is never read as a slug).
        get(`${apiBase}/search`, async (req, res) => {
            const q = String(req.query.q || '').slice(0, 200);
            const local = searchLocal(docs(), q, 20).map((h) => metadata(h.doc));
            let network = { ok: false, source: null, results: [] };
            if (q && ctx.networkEnabled) { try { network = await searchNetwork(q, ctx); } catch { /* empty */ } }
            res.set('Cache-Control', cache.htmlHeaders({ maxAge: 60 }));
            res.set('Access-Control-Allow-Origin', '*');
            res.json({ q, local, network });
        });
        get(apiBase, (req, res) => {
            if (req.query && req.query.q) {
                const q = String(req.query.q).slice(0, 200);
                res.set('Cache-Control', cache.htmlHeaders({ maxAge: 60 }));
                res.set('Access-Control-Allow-Origin', '*');
                return res.json({ q, ...apiList(), docs: searchLocal(docs(), q, 20).map((h) => metadata(h.doc)) });
            }
            res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
            res.set('Access-Control-Allow-Origin', '*');
            res.json(apiList());
        });
        get(`${apiBase}/:slug`, async (req, res) => {
            const doc = docBySlug(req.params.slug);
            res.set('Access-Control-Allow-Origin', '*');
            if (!doc) return res.status(404).json({ error: 'not_found', message: 'No such doc' });
            const out = await renderApiDoc(doc);
            res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
            res.json(out);
        });
        // HTML index and search.
        get(base, async (req, res) => {
            const q = req.query && req.query.q != null ? String(req.query.q).trim() : '';
            if (q) {
                const html = await renderSearchPage(q);
                res.set('Cache-Control', cache.htmlHeaders({ maxAge: 60 }));
                res.set('Vary', 'Accept');
                return res.type('html').send(html);
            }
            const doc = docBySlug('README');
            if (doc) {
                if (wantsMarkdown(req)) return sendTwin(req, res, doc);
                return sendHtml(req, res, doc, req.query || {});
            }
            if (wantsMarkdown(req)) return res.status(404).type('text/markdown; charset=utf-8').send('# Not found\n');
            const html = await renderIndexForNoReadme();
            res.set('Cache-Control', cache.htmlHeaders({ maxAge: 300 }));
            res.type('html').send(html);
        });
        get(`${base}/:slug`, async (req, res) => {
            const doc = docBySlug(req.params.slug);
            if (!doc) {
                res.set('Cache-Control', cache.htmlHeaders({ maxAge: 60 }));
                return res.status(404).type('html').send(notFoundPage());
            }
            if (wantsMarkdown(req)) return sendTwin(req, res, doc);
            return sendHtml(req, res, doc, req.query || {});
        });
        return app;
    }

    return {
        options: opts, base, apiBase, manifestPath, site, dir, ctx,
        mount,
        docs, docBySlug, metadata, apiList, manifest,
        renderMarkdown: (markdown, o = {}) => renderMarkdown(markdown, { ...repoCtx(ctx.repo, base, site.home), ...o }),
        renderPage: async (slug) => { const doc = docBySlug(slug); return doc ? renderDocPage(doc) : null; },
        renderTwin: async (slug) => { const doc = docBySlug(slug); return doc ? renderTwin(doc) : null; },
        renderApiDoc: async (slug) => { const doc = docBySlug(slug); return doc ? renderApiDoc(doc) : null; },
        search: async (q) => {
            const local = searchLocal(docs(), q, 20).map((h) => metadata(h.doc));
            let network = { ok: false, source: null, results: [] };
            if (String(q || '').trim() && ctx.networkEnabled) { try { network = await searchNetwork(String(q), ctx); } catch { /* empty */ } }
            return { q: String(q || ''), local, network };
        },
        searchLocal: (q) => searchLocal(docs(), q, 20),
        relatedLocal: (slug) => { const doc = docBySlug(slug); return doc ? relatedLocal(doc, Object.assign(ctx, loading())) : []; },
        describeDoc,
    };
}

function mount(app, options) {
    return create(options).mount(app);
}

module.exports = {
    mount,
    create,
    renderMarkdown,
    parseFrontMatter,
    stripInline,
    plainMarkdown,
    slugify,
    rewriteHref,
    summaryOf,
    extractAnswer,
    searchLocal,
    describeDoc,
    NETWORK,
    // internal helpers kept for tests and early consumers
    _loadDocs: loadDocs,
    _pagePath: (slug, base = '/docs') => (slug === 'README' ? base : `${base}/${slug}`),
};
