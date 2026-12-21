'use strict';
// Server-only discovery and representations of the site's own public render output.
const { parseHTML } = require('linkedom');
const http = require('node:http');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { isRead, mayHaveTwin, requestUrl, mcpPath, twinRequest, TWIN_LIMIT, allowTwin } = require('./agent-routing');
const esc = s => String(s).replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
const md = s => String(s || '').replace(/\\/g, '\\\\').replace(/([\[\]*_`])/g, '\\$1');
// Markdown v2 (plan-agent-web item 02): the content signal every twin declares — header, frontmatter and
// robots.txt (seo.js) all say the same words — and the token estimate both carry, so they always agree.
const SIGNAL = 'search=yes, ai-input=yes, ai-train=yes';
const estimateTokens = (text) => Math.ceil(String(text || '').length / 4);
// The body both token counts measure: frontmatter plus the blank separator line after it excluded.
const afterFrontmatter = (body) => String(body).replace(/^---\n[\s\S]*?\n---\n\n?/, '');

function twinUrl(value) {
    const url = new URL(value, 'https://agent.invalid');
    url.searchParams.delete('format');
    if (!url.pathname.endsWith('.md')) url.pathname = url.pathname === '/' ? '/index.md' : url.pathname.replace(/\/$/, '') + '.md';
    return /^[a-z]+:/i.test(value) ? url.href : url.pathname + url.search + url.hash;
}

function agentManifest(descriptor = {}, overrides = {}) {
    const d = { ...descriptor, ...overrides };
    const home = d.home || d.canonical;
    const abs = value => value && home ? new URL(value, home).href : value;
    const search = d.search === false ? null : (typeof d.search === 'string' && d.search.trim() ? d.search.trim() : '/.well-known/search');
    return {
        network: 'OpenVibe', site: d.site || (home ? new URL(home).hostname : undefined),
        id: d.id, name: d.name, purpose: d.purpose, home,
        api: abs(d.api), openapi: abs(d.openapi),
        mcp: d.mcp ? { transport: 'streamable-http', ...d.mcp, url: abs(d.mcp.url) } : undefined,
        docs: abs(d.docs), llms: abs(d.llms || (home && '/llms.txt')),
        llmsFull: abs(d.llmsFull || (home && '/llms-full.txt')), sitemap: abs(d.sitemap || (home && '/sitemap.xml')),
        ...(home && search ? { search: abs(search) } : {}),
        policy: { robots: 'https://openvibe.network/bot.json', ...d.policy },
    };
}

function linkHeaderTags(canonical, llms = '/llms.txt') {
    const twin = twinUrl(canonical);
    // URL encoding keeps arbitrary caller input out of HTTP header syntax.
    const headerUrl = s => String(s).replace(/[<>"\r\n]/g, c => encodeURIComponent(c));
    return {
        head: `<link rel="alternate" type="text/markdown" href="${esc(twin)}">\n<link rel="describedby" href="${esc(llms)}">`,
        header: `<${headerUrl(twin)}>; rel="alternate"; type="text/markdown", <${headerUrl(llms)}>; rel="describedby"`,
    };
}

function markdownTwin({ html, title, canonical, updated = null, agents = null }) {
    const { document } = parseHTML(html);
    title = title || document.querySelector('title')?.textContent || '';
    const walk = node => {
        if (node.nodeType === 3) return md(node.textContent.replace(/\s+/g, ' '));
        if (node.nodeType !== 1) return '';
        const tag = node.localName;
        // Controls are not content: buttons, inputs, icons, players, and a card's ⋯ menu (Save, Share) say nothing to a reader.
        if (['script', 'style', 'template', 'nav', 'footer', 'button', 'svg', 'select', 'input', 'textarea', 'video', 'audio', 'dialog'].includes(tag)
            || node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true' || (tag === 'details' && /\bovk-more\b/.test(node.getAttribute('class') || ''))) return '';
        // Pieces the page sets side by side with no space between them (a card's who · count · when, a tile's name and
        // line) keep a space between them, so "Maticus12 viewsTue" reads "Maticus 12 views Tue".
        const inside = () => Array.from(node.childNodes).reduce((out, child) => {
            const piece = walk(child);
            return out && piece && child.nodeType === 1 && !['sup', 'sub', 'mark', 'wbr', 'abbr'].includes(child.localName) && !/\s$/.test(out) && !/^\s/.test(piece) && !/[([]$/.test(out) ? `${out} ${piece}` : out + piece;
        }, '');
        if (/^h[1-6]$/.test(tag)) return `\n\n${'#'.repeat(Number(tag[1]))} ${inside().trim()}\n\n`;
        if (tag === 'a') return node.hasAttribute('href') ? `[${inside()}](${destination(node.getAttribute('href'))})` : inside();
        if (tag === 'img') return `![${md(node.getAttribute('alt') || '')}](${destination(node.getAttribute('src') || '')})`;
        if (tag === 'br') return '\n';
        if (tag === 'strong' || tag === 'b') return `**${inside()}**`;
        if (tag === 'em' || tag === 'i') return `*${inside()}*`;
        if (tag === 'pre') return `\n\n~~~~\n${node.textContent}\n~~~~\n\n`;
        if (tag === 'code') return '`' + node.textContent.replace(/`/g, '\\`') + '`';
        if (tag === 'ul' || tag === 'ol') {
            return '\n\n' + Array.from(node.children).filter(n => n.localName === 'li').map((n, i) => {
                const text = Array.from(n.childNodes).map(walk).join('').trim();
                const prefix = tag === 'ol' ? `${Number(node.getAttribute('start') || 1) + i}. ` : '- ';
                return prefix + text.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
            }).join('\n') + '\n\n';
        }
        if (tag === 'table') {
            const rows = Array.from(node.querySelectorAll('tr')).map(row => Array.from(row.children).filter(n => /^(th|td)$/.test(n.localName)).map(n => walk(n).trim().replace(/\|/g, '\\|').replace(/\n+/g, '<br>')));
            if (!rows.length) return '';
            const width = Math.max(...rows.map(r => r.length));
            const line = row => '| ' + Array.from({ length: width }, (_, i) => row[i] || '').join(' | ') + ' |';
            return '\n\n' + [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n') + '\n\n';
        }
        if (tag === 'dl') {
            // A strip of numbers (kit.stats) or a definition list: one "- label: value" line each.
            const pairs = [];
            for (const n of node.querySelectorAll('dt')) {
                let dd = n.nextElementSibling;
                while (dd && dd.localName !== 'dd') dd = dd.nextElementSibling;
                if (!dd) dd = n.previousElementSibling && n.previousElementSibling.localName === 'dd' ? n.previousElementSibling : null;
                const k = walk(n).trim(), v = dd ? walk(dd).trim() : '';
                if (k || v) pairs.push(`- ${k}${v ? `: ${v}` : ''}`);
            }
            return pairs.length ? `\n\n${pairs.join('\n')}\n\n` : '';
        }
        const content = inside();
        return /^(p|div|section|article|main|blockquote|dt|dd)$/.test(tag) ? `\n\n${content}\n\n` : content;
    };
    const destination = value => String(value).replace(/[\s()<>]/g, c => encodeURIComponent(c).replace(/\(/g, '%28').replace(/\)/g, '%29'));
    const content = walk(document.querySelector('main') || document.body).replace(/\n[ \t]+\n/g, '\n\n').replace(/\n{3,}/g, '\n\n').trim();
    const forAgents = agents ? '\n\n' + require('./agent-hospitality').forAgents({ descriptor: agents, canonical, title, updated }) + '\n' : '';
    const rest = `# ${md(title)}\n\nHTML: [${md(title || 'Original page')}](${destination(canonical)})\n\n${content}\n` + forAgents;
    return `---\ntitle: ${JSON.stringify(title)}\ncanonical: ${JSON.stringify(canonical)}\nupdated: ${JSON.stringify(updated)}\nsignal: ${SIGNAL}\ntokens: ${estimateTokens(rest)}\n---\n\n${rest}`;
}

// Where a page sends someone it wants to know first. It has no public page, so no twin: a crawler was sent on to /auth/login.md (4.370.1).
const SIGN_IN = /^\/(?:login|log-in|signin|sign-in|signup|sign-up|register)(?:\/|$)/i;
// Our own sites: every public page there has a twin too.
const OURS = /(?:^|\.)(?:openvibe\.[a-z]+|openre\.stream|open\.shoes)$/i;
const INDEXED = /<meta\s+name=["']robots["']\s+content=["']\s*index\b/i;
const AUTO_MAX_BYTES = 3 * 1024 * 1024;
const AUTO_TIMEOUT_MS = 15000;
const AUTO_AT_ONCE = 4;
const AUTO_WAITING = 60;
const AUTO_WAIT_MS = 12000;

/**
 * The page a twin was asked for, read from this same server as a visitor with no session would get it (4.368.0). Every public page
 * has a twin this way, not only the paths a site listed: openvibe.trade's pages named 21,000 twins in nine days that answered 404
 * to OpenAI, Bing and Apple (2026-12-06). Only a page that says it is public is turned into one: status 200, text/html, and a
 * Cache-Control that is neither private nor no-store. No cookie and no Authorization is ever passed on, the reader's own address is
 * (so rate limits and "only from this machine" rules see the reader, not the loopback), and NO_TWIN paths are never asked.
 * → { status, html?, location?, updated? } or null when there is nothing to make a twin of.
 */
function publicPage(req, path) {
    const port = req.socket && req.socket.localPort;
    if (!port || !mayHaveTwin(path) || req.headers['x-ov-twin']) return Promise.resolve(null);
    return new Promise((resolve) => {
        const from = String(req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || (req.socket && req.socket.remoteAddress) || '');
        const ask = http.request({
            host: '127.0.0.1', port, path, method: 'GET', timeout: AUTO_TIMEOUT_MS,
            headers: { host: req.headers.host || 'localhost', accept: 'text/html', 'user-agent': 'OpenVibe-Twin/1.0', 'x-ov-twin': '1', 'x-forwarded-proto': 'https', ...(from ? { 'x-forwarded-for': from } : {}) },
        }, (res) => {
            const status = res.statusCode || 0;
            const drop = (value) => { res.resume(); resolve(value); };
            if (status >= 300 && status < 400 && res.headers.location) return drop({ status, location: res.headers.location });
            if (status === 404 || status === 410) return drop({ status });
            if (status !== 200 || !/^text\/html\b/i.test(res.headers['content-type'] || '')) return drop(null);
            // Public: the page may be kept by anyone, or it tells search engines to index it (4.370.1: Community and Space send every page
            // "private, no-store" with "index, follow" in it). A page that says neither has no twin.
            const kept = !/\b(?:private|no-store)\b/i.test(res.headers['cache-control'] || 'private');
            if (!kept && /\bnoindex\b|\bnone\b/i.test(res.headers['x-robots-tag'] || '')) return drop(null);
            const parts = []; let size = 0;
            res.on('data', (c) => { size += c.length; if (size > AUTO_MAX_BYTES) { ask.destroy(); resolve(null); } else parts.push(c); });
            res.on('end', () => {
                const html = Buffer.concat(parts).toString('utf8');
                return resolve(!kept && !INDEXED.test(html) ? null : { status, html, kept, updated: res.headers['last-modified'] ? new Date(res.headers['last-modified']).toISOString() : null });
            });
            res.on('error', () => resolve(null));
        });
        ask.on('timeout', () => ask.destroy());
        ask.on('error', () => resolve(null));
        ask.end();
    });
}

/**
 * Does the site answer this address itself (4.370.1)? A site that mounts the layer without `render` (for agent.json alone) may have its own
 * .md files, twins or redirects for them behind it: OpenVibe.AI sends /index.md to Exchange's. Those win; only an address the site has
 * nothing for gets a twin made from its page. The question carries no cookie and no Authorization, as publicPage's does not.
 */
function answersItself(req, named) {
    const port = req.socket && req.socket.localPort;
    if (!port) return Promise.resolve(true);
    return new Promise((resolve) => {
        const from = String(req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || (req.socket && req.socket.remoteAddress) || '');
        const ask = http.request({
            host: '127.0.0.1', port, path: req.originalUrl || req.url, method: 'GET', timeout: AUTO_TIMEOUT_MS,
            headers: { host: req.headers.host || 'localhost', accept: String(req.headers.accept || '*/*'), 'user-agent': 'OpenVibe-Twin/1.0', 'x-ov-twin': '1', 'x-forwarded-proto': 'https', ...(from ? { 'x-forwarded-for': from } : {}) },
        }, (res) => {
            const html = /^text\/html\b/i.test(res.headers['content-type'] || '');
            const status = res.statusCode || 0;
            res.destroy();
            // A page in HTML for a .md address is a catch-all route, not an answer. By Accept alone, HTML is the page itself: a twin is made.
            resolve(status !== 404 && !(status === 200 && html) && !(!named && html));
        });
        ask.on('timeout', () => ask.destroy());
        ask.on('error', () => resolve(true));
        ask.end();
    });
}

// Search for agents (plan-agent-web item 04): the per-site /.well-known/search facade.
const MAX_SEARCH_BODY_BYTES = 65536;
// Captured decoded request bytes from a body parser mounted before this layer (Express strips padded JSON and
// chunked/gzip framing hides the decoded length, so the raw decoded byte count is checked at the 64 KiB boundary).
const SEARCH_RAW_BYTES = Symbol('ovSearchRawBodyBytes');
const SEARCH_PICS_TWIN_PATH = /^\/(?:exif|content-policy|ai-training|terms|privacy|dmca|updates)?$/;
// Paths that look like account, private or machine surfaces: a search hit there keeps its canonical URL.
const SEARCH_PRIVATE_PATH = /^\/(?:account|accounts|settings|preferences|my|me|dashboard|profile\/edit|notifications?|messages?|inbox|dms?|saved|bookmarks|library|history|billing|wallet|subscriptions?|checkout|console|manage|studio|moderation|reports?|sessions?|tokens?|keys?|integrations?|private|drafts?|signout|logout)(?:\/|$)/i;
const searchCharLength = (value) => Array.from(String(value == null ? '' : value)).length;
const searchSliceChars = (value, max) => Array.from(String(value == null ? '' : value)).slice(0, max).join('');
const searchHttpError = (status, message) => Object.assign(new Error(message), { status });

/** Normalise a search query string for the facade response heading (single line, bounded). */
function searchQueryText(value) {
    return searchSliceChars(String(value == null ? '' : value).replace(/\s+/g, ' ').trim(), 200);
}

function searchHostMatches(host, site) {
    const h = String(host || '').toLowerCase().replace(/^www\./, '');
    const s = String(site || '').toLowerCase().replace(/^www\./, '');
    return Boolean(h && s) && (h === s || h.endsWith(`.${s}`));
}

function resultHost(result) {
    if (result && result.site) return String(result.site).toLowerCase();
    try { return new URL(String(result && result.url || '')).hostname.toLowerCase(); } catch { return ''; }
}

function searchMarkersPrivate(result) {
    if (!result || typeof result !== 'object') return false;
    const lower = (v) => String(v == null ? '' : v).trim().toLowerCase();
    if (lower(result.scope) === 'mine' || result.mine === true) return true;
    if (result.visibility != null && lower(result.visibility) !== 'public') return true;
    if (result.private === true || result.isPrivate === true || result.is_private === true || result.confidential === true) return true;
    if (result.restricted === true || result.isRestricted === true || result.is_restricted === true) return true;
    if (result.public === false || result.isPublic === false || result.is_public === false) return true;
    if (result.indexable === false || result.indexable === 'false' || result.isIndexable === false || result.is_indexable === false) return true;
    if (result.requiresAuth === true || result.requires_auth === true || result.authRequired === true || result.auth_required === true) return true;
    if (result.ownerOnly === true || result.owner_only === true || result.personal === true || result.isPersonal === true) return true;
    if (result.acl != null || result.acl_subjects != null || result.aclSubjects != null
        || result.aclUsers != null || result.aclGroups != null
        || result.accessControl != null || result.access_control != null
        || result.allowed_subjects != null || result.allowedSubjects != null
        || result.allowed_users != null || result.allowedUsers != null
        || result.allowed_groups != null || result.allowedGroups != null) return true;
    if (result.access && typeof result.access === 'object'
        && (result.access.public === false || (result.access.visibility != null && lower(result.access.visibility) !== 'public'))) return true;
    return false;
}

/** A result's own markers (or its nested document's) say it is private/authorized rather than public. */
function searchResultPrivate(result) {
    if (searchMarkersPrivate(result)) return true;
    if (!result || typeof result !== 'object') return false;
    return [result.document, result.doc].some((nested) => nested && typeof nested === 'object' && searchMarkersPrivate(nested));
}

/** Positive public proof carried by a result (or its nested document); absence of visibility is not proof. */
function searchMarkersPublic(result) {
    if (!result || typeof result !== 'object') return false;
    const lower = (v) => String(v == null ? '' : v).trim().toLowerCase();
    if (result.visibility != null && lower(result.visibility) === 'public') return true;
    if (result.public === true || result.public === 'true' || result.isPublic === true || result.is_public === true) return true;
    if (result.indexable === true || result.indexable === 'true' || result.isIndexable === true || result.is_indexable === true) return true;
    if (result.access && typeof result.access === 'object') {
        if (result.access.public === true || result.access.public === 'true') return true;
        if (result.access.visibility != null && lower(result.access.visibility) === 'public') return true;
    }
    return false;
}

function searchResultPublic(result) {
    if (searchMarkersPublic(result)) return true;
    if (!result || typeof result !== 'object') return false;
    return [result.document, result.doc].some((nested) => nested && typeof nested === 'object' && searchMarkersPublic(nested));
}

/** Search fabric documents and vertical hits carry these fields; without an explicit public marker their visibility is unknown. */
function searchLooksLikeFabricResult(result) {
    if (!result || typeof result !== 'object') return false;
    const present = (value) => value != null && String(value).trim() !== '';
    if (['scope', 'kind', 'provider', 'vertical', 'owner', 'type', 'id', 'docId', 'doc_id', 'documentId', 'document_id', 'sourceId', 'source_id']
        .some((key) => Object.prototype.hasOwnProperty.call(result, key) && present(result[key]))) return true;
    return [result.document, result.doc].some((nested) => nested && typeof nested === 'object');
}

/** Whether a result URL is a public OpenVibe page with a Markdown twin; private/unknown hits, private paths, external URLs and Pics pictures are canonical. */
function searchTwinKnown(url, result = null) {
    if (searchResultPrivate(result)) return false;
    // Real Search results (main and #501) omit visibility on authorized Network and vertical document hits, so a
    // fabric/vertical result only gets a .md link when it explicitly proves public; unknown visibility stays canonical.
    if (searchLooksLikeFabricResult(result) && !searchResultPublic(result)) return false;
    let u;
    try { u = new URL(String(url)); } catch { return false; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (!OURS.test(host)) return false;
    const path = u.pathname.replace(/\/+$/, '') || '/';
    if (!mayHaveTwin(path) || SIGN_IN.test(path) || SEARCH_PRIVATE_PATH.test(path)) return false;
    if (host === 'openvibe.pics' || host.endsWith('.openvibe.pics')) return SEARCH_PICS_TWIN_PATH.test(path);
    return true;
}

/** Skipped and failed upstream rows, grouped by scope with their distinct reasons. */
function searchExplainNotes(answer) {
    const explain = answer && answer.route && Array.isArray(answer.route.explain) ? answer.route.explain : [];
    const rows = explain.filter((e) => e && typeof e === 'object');
    const byScope = new Map();
    for (const row of rows) {
        if (row.ok !== false) continue;
        let reason = row.skipped != null ? String(row.skipped).replace(/\s+/g, ' ').trim() : '';
        if (!reason) {
            for (const key of ['error', 'reason', 'message', 'detail']) {
                if (row[key] != null && String(row[key]).trim()) { reason = String(row[key]).replace(/\s+/g, ' ').trim(); break; }
            }
        }
        if (!reason) reason = 'failed';
        if (/^earlier steps answered$/i.test(reason)) continue;
        const scope = String(row.scope || row.provider || 'scope').trim() || 'scope';
        const reasons = byScope.get(scope);
        if (reasons) { if (!reasons.includes(reason)) reasons.push(reason); }
        else byScope.set(scope, [reason]);
    }
    return { rows, notes: [...byScope.entries()].map(([scope, reasons]) => ({ scope, reasons })) };
}

function searchExplainNoteLine(notes) {
    return `> Note: ${notes.map((n) => `${n.scope}: ${n.reasons.join('; ')}`).join('; ')}.`;
}

/**
 * Render the Search-for-agents Markdown facade: one heading per passage (canonical URL, or its Markdown twin when the
 * site has one, and its score when known) followed by the passage text and a separator. Never a generated answer; the
 * query is the only caller text echoed.
 */
function searchMarkdown(q, results, answer = null, context = {}) {
    const query = searchQueryText(q);
    const lines = [`# Search results for: "${query.replace(/"/g, '\\"')}"`, ''];
    const items = Array.isArray(results) ? results : [];
    const { rows, notes } = searchExplainNotes(answer);
    const ranRows = rows.filter((e) => e.ok === true);
    const ranScopes = [...new Set(ranRows.map((e) => String(e.scope || 'scope')))];
    const ctx = context && typeof context === 'object' ? context : {};
    const requestedScopes = Array.isArray(ctx.scopes) ? ctx.scopes.map((x) => String(x).trim()).filter(Boolean) : [];
    const emptyLines = () => {
        const hasNotes = notes.length > 0;
        const notesText = notes.map((n) => `${n.scope} ${n.reasons.join('; ')}`).join('; ');
        const needsSignIn = notes.some((n) => n.reasons.some((r) => /signed[- ]?in|sign[- ]?in|signin/i.test(r)));
        if (hasNotes && !ranRows.length) {
            const allUnindexed = notes.every((n) => n.reasons.every((r) => /not indexed/i.test(r)));
            if (allUnindexed) {
                return [`No results: ${notes.map((n) => n.scope).join(', ')} ${notes.length === 1 ? 'is' : 'are'} not indexed yet.`, '', 'Try the network or web scopes.', ''];
            }
            return [`No results: ${notesText}.`, '', needsSignIn ? 'Sign in to search scopes that need a signed-in person.' : 'Try the network or web scopes.', ''];
        }
        const mineRan = ranScopes.some((scope) => /^mine$/i.test(scope));
        const mineRequested = requestedScopes.some((scope) => /^mine$/i.test(scope));
        if (mineRan || (mineRequested && ctx.signedIn)) {
            const shown = [];
            const addScope = (scope) => { if (!shown.some((s) => s.toLowerCase() === scope.toLowerCase())) shown.push(scope); };
            for (const scope of (requestedScopes.length ? requestedScopes : ranScopes)) addScope(scope);
            for (const scope of [...ranScopes, ...requestedScopes]) addScope(scope);
            if (mineRan || mineRequested) addScope('mine');
            if (!shown.length) addScope('mine');
            if (shown.every((scope) => /^mine$/i.test(scope))) {
                return ['No results: mine matched nothing.', '', ...(hasNotes ? [searchExplainNoteLine(notes), ''] : []), 'Try fewer or different words in your own signed-in material.', ''];
            }
            return [`No results: the searched scopes (${shown.join(', ')}) matched nothing.`, '',
                ...(hasNotes ? [searchExplainNoteLine(notes), ''] : []),
                ...(needsSignIn ? ['Sign in to search scopes that need a signed-in person.', ''] : []),
                'Try fewer or different words, or search other scopes.', ''];
        }
        const out = ['No public passages matched this query.', ''];
        if (hasNotes) out.push(searchExplainNoteLine(notes), '');
        if (needsSignIn) out.push('Sign in to search scopes that need a signed-in person.', '');
        out.push('Try fewer or different words; only public, published pages are searchable.', '');
        return out;
    };
    const body = [];
    for (const r of items.slice(0, 10)) {
        const url = r && r.url ? String(r.url) : '';
        if (!url) continue;
        const target = searchTwinKnown(url, r) ? twinUrl(url) : url;
        const rawScore = r ? r.score : null;
        const n = rawScore === null || rawScore === undefined || rawScore === '' ? NaN : Number(rawScore);
        const score = Number.isFinite(n) ? ` (score: ${Math.max(0, n).toFixed(2)})` : '';
        const title = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        const passage = String(r.snippet || r.summary || '').replace(/\r\n?/g, '\n').trim().slice(0, 1000)
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        body.push(`## ${target}${score}`, '');
        if (title) body.push(`**${title.replace(/[*_`\[\]]/g, '\\$&')}**`, '');
        if (passage) body.push(passage, '');
        body.push('---', '');
    }
    if (!body.length) {
        lines.push(...emptyLines());
        return lines.join('\n');
    }
    if (notes.length) lines.push(searchExplainNoteLine(notes), '');
    lines.push(...body);
    return lines.join('\n');
}

function searchFields(obj, url) {
    if (Object.prototype.hasOwnProperty.call(obj, 'q') && typeof obj.q !== 'string') {
        throw searchHttpError(400, 'QUERY JSON q must be a string');
    }
    return { q: obj.q === undefined ? '' : obj.q, limit: obj.limit, site: obj.site, scopes: Array.isArray(obj.scopes) ? obj.scopes.join(',') : obj.scopes };
}

function searchQueryParams(url) {
    return {
        q: url.searchParams.get('q') == null ? '' : String(url.searchParams.get('q')),
        limit: url.searchParams.get('limit'), site: url.searchParams.get('site'), scopes: url.searchParams.get('scopes'),
    };
}

function isSearchJsonType(contentType) {
    const mediaType = String(contentType || '').split(';')[0].trim().toLowerCase();
    return mediaType === 'application/json' || /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+\+json$/.test(mediaType);
}

const searchEncodingTooLarge = (err) => Boolean(err && (err.code === 'ERR_BUFFER_TOO_LARGE' || /larger than|too large/i.test(String(err.message || ''))));
const searchEncodingUnsupported = () => Object.assign(new Error('QUERY content encoding is not supported'), { status: 400 });
const searchEncodingTooLargeError = () => Object.assign(new Error('search query body is too large'), { status: 413 });
const searchEncodingInvalid = () => Object.assign(new Error('QUERY body could not be decoded'), { status: 400 });

function decodeSearchEncoding(buffer, encodingHeader) {
    const encodings = String(encodingHeader || '').split(',')
        .map((part) => part.trim().toLowerCase())
        .filter((part) => part && part !== 'identity');
    let out = buffer;
    const opts = { maxOutputLength: MAX_SEARCH_BODY_BYTES + 1 };
    for (let i = encodings.length - 1; i >= 0; i--) {
        const encoding = encodings[i];
        try {
            if (encoding === 'gzip' || encoding === 'x-gzip') out = zlib.gunzipSync(out, opts);
            else if (encoding === 'deflate') {
                try { out = zlib.inflateSync(out, opts); } catch (err) {
                    if (searchEncodingTooLarge(err)) throw err;
                    out = zlib.inflateRawSync(out, opts);
                }
            } else if (encoding === 'br') out = zlib.brotliDecompressSync(out, opts);
            else throw searchEncodingUnsupported();
        } catch (err) {
            if (err && err.status) throw err;
            if (searchEncodingTooLarge(err)) throw searchEncodingTooLargeError();
            throw searchEncodingInvalid();
        }
        if (out.length > MAX_SEARCH_BODY_BYTES) throw searchEncodingTooLargeError();
    }
    return out;
}

/** Decoded byte length for a parser-captured body; a decompression over the cap reports max+1 (413 on read). */
function decodedSearchBodyBytes(buffer, encodingHeader) {
    try { return decodeSearchEncoding(buffer, encodingHeader).length; } catch { return MAX_SEARCH_BODY_BYTES + 1; }
}

const SEARCH_BODY_PARSERS = new Set(['jsonParser', 'textParser', 'rawParser', 'urlencodedParser']);
const MAX_SEARCH_ENCODED_BYTES = MAX_SEARCH_BODY_BYTES * 2;

/**
 * Wrap body-parser layers mounted before the agent layer so QUERY requests still expose their decoded raw byte
 * count (Express strips outer JSON whitespace and chunked/gzip framing hides the decoded length). The original parser
 * runs first; only when it is reading the body asynchronously do we observe the same stream in parallel. A parser that
 * skips this content type synchronously never touches the stream, leaving it for the next parser or the facade.
 */
function wrapSearchBodyParsers(app) {
    const stack = app && app._router && Array.isArray(app._router.stack) ? app._router.stack : null;
    if (!stack) return;
    const seen = new Set();
    const walk = (layers) => {
        if (!Array.isArray(layers) || seen.has(layers)) return;
        seen.add(layers);
        for (const layer of layers) {
            const original = layer && layer.handle;
            if (typeof original !== 'function' || original._ovSearchBodyCapture) continue;
            if (layer.route) continue;
            if (Array.isArray(original.stack)) { walk(original.stack); continue; }
            if (!SEARCH_BODY_PARSERS.has(original.name || '')) continue;
            const wrapped = function searchBodyCapture(req, res, next) {
                if (!req || req.method !== 'QUERY') return original.call(this, req, res, next);
                let pathname = '';
                try { pathname = new URL(req.url, 'http://agent.invalid').pathname; } catch { /* not our path */ }
                if (pathname !== '/.well-known/search' || req[SEARCH_RAW_BYTES] !== undefined) return original.call(this, req, res, next);
                const chunks = [];
                let rawBytes = 0;
                let overflow = false;
                let ended = false;
                let parserCalled = false;
                let parserError;
                let asyncParser = false;
                let finished = false;
                let forwarded = false;
                const cleanup = () => {
                    req.removeListener('data', onData);
                    req.removeListener('end', onEnd);
                    req.removeListener('error', onError);
                };
                const forward = (err) => {
                    if (forwarded) return;
                    forwarded = true;
                    finished = true;
                    cleanup();
                    if (err !== undefined && err !== null) return next(err);
                    return next();
                };
                const deliver = () => {
                    if (finished || forwarded || !parserCalled) return;
                    if (parserError !== undefined && parserError !== null) return forward(parserError);
                    if (!ended) return;
                    if (overflow) req[SEARCH_RAW_BYTES] = MAX_SEARCH_BODY_BYTES + 1;
                    else req[SEARCH_RAW_BYTES] = decodedSearchBodyBytes(Buffer.concat(chunks), req.headers && req.headers['content-encoding']);
                    return forward();
                };
                const onData = (chunk) => {
                    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
                    rawBytes += buf.length;
                    if (rawBytes > MAX_SEARCH_ENCODED_BYTES) { overflow = true; chunks.length = 0; return; }
                    if (!overflow) chunks.push(buf);
                };
                const onEnd = () => { ended = true; deliver(); };
                const onError = () => { ended = true; deliver(); };
                const parserNext = (err) => {
                    if (parserCalled) return;
                    parserCalled = true;
                    parserError = err;
                    if (asyncParser) deliver();
                };
                let ret;
                try { ret = original.call(this, req, res, parserNext); }
                catch (err) {
                    if (parserCalled && parserError !== undefined && parserError !== null) {
                        if (!forwarded) return forward(parserError);
                        return;
                    }
                    parserCalled = true; parserError = err;
                    return forward(err);
                }
                if (parserCalled) {
                    // Synchronous next: the parser skipped this content type or refused it before reading. The stream
                    // was never touched; forward success/error unchanged.
                    if (forwarded) return;
                    forwarded = true;
                    finished = true;
                    if (parserError !== undefined && parserError !== null) return next(parserError);
                    return next();
                }
                asyncParser = true;
                if (req.readableEnded) {
                    ended = true;
                    return ret;
                }
                req.on('data', onData);
                req.once('end', onEnd);
                req.once('error', onError);
                return ret;
            };
            wrapped._ovSearchBodyCapture = true;
            layer.handle = wrapped;
        }
    };
    walk(stack);
}

async function readSearchRequest(req, url) {
    if (req.method !== 'QUERY') return searchQueryParams(url);
    // Express strips outer whitespace when it re-serializes a parsed JSON body, and chunked/gzip framing hides the
    // decoded length: check the captured decoded byte count (from the parser wrapper), then the declared length and
    // serialized object size before trusting req.body.
    const captured = req[SEARCH_RAW_BYTES];
    if (typeof captured === 'number' && captured > MAX_SEARCH_BODY_BYTES) throw searchHttpError(413, 'search query body is too large');
    const encodingHeader = req.headers && req.headers['content-encoding'];
    const hasEncoding = String(encodingHeader || '').split(',').some((part) => part.trim() && part.trim().toLowerCase() !== 'identity');
    // A compressed transfer body can be slightly larger than its decoded bytes (incompressible payloads); its
    // declared length is bounded by the encoded cap, and the decoded 64 KiB boundary is enforced below.
    const declaredLimit = hasEncoding ? MAX_SEARCH_ENCODED_BYTES : MAX_SEARCH_BODY_BYTES;
    const declaredLength = req.headers && req.headers['content-length'];
    if (declaredLength != null && String(declaredLength).trim() !== '') {
        const length = Number(String(declaredLength).trim());
        if (Number.isFinite(length) && length > declaredLimit) throw searchHttpError(413, 'search query body is too large');
    }
    let raw = null;
    if (req.body !== undefined) {
        if (req.body === null) throw searchHttpError(400, 'QUERY JSON body must be an object');
        if (Buffer.isBuffer(req.body)) {
            if (req.body.length > MAX_SEARCH_BODY_BYTES) throw searchHttpError(413, 'search query body is too large');
            raw = req.body.toString('utf8');
        } else if (typeof req.body === 'string') {
            if (Buffer.byteLength(req.body, 'utf8') > MAX_SEARCH_BODY_BYTES) throw searchHttpError(413, 'search query body is too large');
            raw = req.body;
        } else if (typeof req.body === 'object') {
            if (Array.isArray(req.body)) throw searchHttpError(400, 'QUERY JSON body must be an object');
            const keys = Object.keys(req.body);
            if (keys.length || req._body) {
                let size = 0;
                try { size = Buffer.byteLength(JSON.stringify(req.body), 'utf8'); } catch { size = 0; }
                if (size > MAX_SEARCH_BODY_BYTES) throw searchHttpError(413, 'search query body is too large');
                return searchFields(req.body, url);
            }
            // A generic JSON middleware sets {} on a text/plain QUERY without consuming the raw stream.
        } else {
            throw searchHttpError(400, 'QUERY JSON body must be an object');
        }
    }
    if (raw === null) {
        const chunks = [];
        let total = 0;
        const rawLimit = hasEncoding ? MAX_SEARCH_ENCODED_BYTES : MAX_SEARCH_BODY_BYTES;
        for await (const chunk of req) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
            total += buf.length;
            if (total > rawLimit) throw searchHttpError(413, 'search query body is too large');
            chunks.push(buf);
        }
        let body = Buffer.concat(chunks, total);
        if (hasEncoding) {
            try { body = decodeSearchEncoding(body, encodingHeader); } catch (err) {
                if (err && err.status === 400) throw searchHttpError(400, 'QUERY body could not be decoded');
                throw searchHttpError(413, 'search query body is too large');
            }
            if (body.length > MAX_SEARCH_BODY_BYTES) throw searchHttpError(413, 'search query body is too large');
        }
        raw = body.toString('utf8');
    }
    const jsonType = isSearchJsonType(req.headers && req.headers['content-type']);
    if (!raw.trim()) {
        if (jsonType && raw.length > 0) throw searchHttpError(400, 'QUERY JSON body is not valid JSON');
        return searchQueryParams(url);
    }
    if (jsonType) {
        let parsed;
        try { parsed = JSON.parse(raw); } catch { throw searchHttpError(400, 'QUERY JSON body is not valid JSON'); }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw searchHttpError(400, 'QUERY JSON body must be an object');
        return searchFields(parsed, url);
    }
    return {
        q: raw.trim(), limit: url.searchParams.get('limit'), site: url.searchParams.get('site'), scopes: url.searchParams.get('scopes'),
    };
}

function createSearchLimiter({ now = () => Date.now() } = {}) {
    const hits = new Map();
    const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
    return function check(req) {
        const auth = req.headers && req.headers.authorization ? String(req.headers.authorization) : '';
        if (auth) return null;
        const key = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
        const t = now();
        const min = Math.floor(t / MINUTE), hr = Math.floor(t / HOUR);
        let hit = hits.get(key);
        if (!hit) {
            hit = { min, minCount: 0, hr, hrCount: 0 };
            hits.set(key, hit);
            if (hits.size > 50000) hits.delete(hits.keys().next().value);
        }
        if (hit.min !== min) { hit.min = min; hit.minCount = 0; }
        if (hit.hr !== hr) { hit.hr = hr; hit.hrCount = 0; }
        if (hit.minCount >= 30) return Math.max(1, Math.ceil(((min + 1) * MINUTE - t) / 1000));
        if (hit.hrCount >= 600) return Math.max(1, Math.ceil(((hr + 1) * HOUR - t) / 1000));
        hit.minCount++;
        hit.hrCount++;
        return null;
    };
}

const HTTP_DATE_RE = /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [ \d]\d \d{2}:\d{2}:\d{2} \d{4})$/;

async function upstreamSearchRetryAfter(upstream) {
    const header = upstream && upstream.headers && typeof upstream.headers.get === 'function' ? upstream.headers.get('retry-after') : null;
    const rawHeader = header == null ? '' : String(header).trim();
    if (/^\d+$/.test(rawHeader)) {
        const fromHeader = parseInt(rawHeader, 10);
        if (Number.isFinite(fromHeader)) return Math.min(86400, fromHeader);
    } else if (rawHeader && HTTP_DATE_RE.test(rawHeader) && Number.isFinite(Date.parse(rawHeader))) {
        return rawHeader;
    }
    try {
        let body = null;
        if (upstream && typeof upstream.json === 'function') body = await upstream.json();
        else if (upstream && typeof upstream.text === 'function') { try { body = JSON.parse(await upstream.text()); } catch { /* not json */ } }
        const raw = body && (body.retry_after_seconds != null ? body.retry_after_seconds : (body.retry_after != null ? body.retry_after : body.retryAfter));
        if (raw != null && String(raw).trim() !== '') {
            const n = Number(raw);
            if (Number.isFinite(n) && n >= 0) return Math.min(86400, Math.ceil(n));
        }
    } catch { /* no body */ }
    return null;
}

/**
 * Per-site Search for agents: GET|QUERY /.well-known/search?q= delegates to OpenVibe.Search's fabric (/api/v1/query)
 * scoped to this site unless the mount opts into cross-site search. Responds with Markdown passages only, each a
 * source's canonical URL (or Markdown twin when known) and score; anonymous callers get only what the fabric returns
 * anonymously (signed-in Authorization is forwarded so the fabric keeps the caller's rules). Answers are never publicly
 * cached (Search's no-store deletion policy); anonymous GET has a body-derived validator, while HEAD is answered locally
 * as metadata without calling Search or inventing an ETag. Preserves upstream auth/throttling statuses and Retry-After,
 * forwards the caller address so Search keeps per-caller budgets, answers 503 + Retry-After when the fabric is
 * unavailable, and takes plain text or JSON { q, limit? } as a QUERY body with strict 64 KiB UTF-8 handling.
 */
async function handleSearch(req, res, url, { manifest, descriptor = {}, cfg = {}, base, limiter = null }) {
    const methodHead = req.method === 'HEAD';
    const auth = req.headers && req.headers.authorization ? String(req.headers.authorization) : '';
    const cookie = req.headers && req.headers.cookie ? String(req.headers.cookie) : '';
    const credential = Boolean(auth || cookie);
    const markdown = (status, body, { retryAfter = null, extraHeaders = null } = {}) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Vary', 'Accept, Authorization, Cookie');
        res.setHeader('Cache-Control', 'no-store');
        if (retryAfter != null) res.setHeader('Retry-After', String(retryAfter));
        if (extraHeaders) for (const [k, v] of Object.entries(extraHeaders)) if (v != null) res.setHeader(k, String(v));
        if (status === 200 && req.method === 'GET' && !credential) {
            const tag = `W/"search-${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 22)}"`;
            res.setHeader('ETag', tag);
            if (String(req.headers['if-none-match'] || '').split(/,\s*/).some((t) => t === tag || t === '*')) {
                res.statusCode = 304;
                res.removeHeader('Content-Type');
                return res.end();
            }
        }
        return res.end(methodHead ? undefined : body);
    };
    if (limiter) {
        const limitedFor = limiter(req);
        if (limitedFor != null) return markdown(429, `# Search is busy\n\nToo many searches from this caller; ask again in ${limitedFor} seconds.\n`, { retryAfter: limitedFor });
    }
    let parsed;
    try { parsed = await readSearchRequest(req, url); }
    catch (err) {
        if (err && err.status === 413) return markdown(413, '# Search request too large\n\nA QUERY body is at most 64 KB of plain text or JSON.\n');
        if (err && err.status === 400) return markdown(400, '# Search request refused\n\nThe query body must be plain text or a JSON object.\n');
        throw err;
    }
    const q = String(parsed.q == null ? '' : parsed.q).trim();
    if (!q) return markdown(200, '# Search\n\nNo query was given. Ask with `?q=your question` (GET) or send the question in a QUERY request body.\n\nResults are Markdown passages from public pages, each naming its source URL and score.\n');
    if (searchCharLength(q) > 200) return markdown(400, '# Search query too long\n\nQueries are at most 200 characters.\n');
    const rawLimit = parseInt(parsed.limit, 10);
    const limit = Math.min(10, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 10));
    const crossSite = Boolean(cfg.crossSite || cfg.network);
    const host = (manifest.site ? String(manifest.site) : manifest.home ? new URL(manifest.home).hostname : '').toLowerCase().replace(/^www\./, '');
    const allowedSites = cfg.allowedSites || null;
    const site = crossSite ? (parsed.site ? String(parsed.site).trim().toLowerCase() : null) : (cfg.site || host || null);
    if (!crossSite && parsed.site && String(parsed.site).trim().toLowerCase() !== site) return markdown(400, '# Search site does not match\n\nThis endpoint searches only this site.\n');
    if (site && !/^[a-z0-9.-]{1,253}$/.test(site)) return markdown(400, '# Invalid site filter\n\nsite must be a host name.\n');
    if (site && Array.isArray(allowedSites) && !allowedSites.some((s) => searchHostMatches(site, s))) return markdown(400, '# Site not allowed\n\nThis search covers only OpenVibe sites.\n');
    const scopes = String(parsed.scopes || (crossSite ? 'network,web' : 'network')).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
    // HEAD is metadata only: answer locally without touching Search, so no path (anonymous, bearer, cookie,
    // cold or warm, per-site or web fallback) can start a billable embedding or provider.
    if (methodHead) return markdown(200, '');
    const searchUrl = new URL('/api/v1/query', base || process.env.SEARCH_INTERNAL_URL || process.env.OV_SEARCH_INTERNAL_URL || 'http://127.0.0.1:4710');
    searchUrl.searchParams.set('q', q);
    searchUrl.searchParams.set('scopes', scopes.join(','));
    searchUrl.searchParams.set('limit', String(limit));
    if (site) searchUrl.searchParams.set('site', site);
    const fetchImpl = (cfg && cfg.fetchImpl) || globalThis.fetch;
    const outHeaders = { Accept: 'application/json' };
    if (auth) outHeaders.Authorization = auth;
    const ip = req.ip || (req.socket && req.socket.remoteAddress);
    if (ip) outHeaders['X-Forwarded-For'] = String(ip);
    let upstream;
    try {
        upstream = await fetchImpl(searchUrl.href, {
            method: 'GET', redirect: 'error', headers: outHeaders,
            signal: AbortSignal.timeout(Math.max(250, Number(cfg.timeoutMs) || 8000)),
        });
    } catch {
        return markdown(503, '# Search is unavailable\n\nThe site index could not be read. Ask again in half a minute.\n', { retryAfter: 30 });
    }
    if (!upstream || !upstream.ok) {
        const status = upstream ? upstream.status : 503;
        const retry = upstream ? await upstreamSearchRetryAfter(upstream) : null;
        const extra = {};
        const wwwAuth = upstream && upstream.headers && typeof upstream.headers.get === 'function' ? upstream.headers.get('www-authenticate') : null;
        if (wwwAuth) extra['WWW-Authenticate'] = wwwAuth;
        if (status === 400) return markdown(400, '# Search request refused\n\nThe query is not valid.\n');
        if (status === 401) return markdown(401, '# Search needs sign-in\n\nThe site index needs a valid sign-in for this request.\n', { extraHeaders: extra });
        if (status === 403) return markdown(403, '# Search refused this caller\n\nThe site index refused this request.\n', { extraHeaders: extra });
        if (status === 413) return markdown(413, '# Search request too large\n\nThe query is too large.\n');
        if (status === 429) return markdown(429, '# Search is busy\n\nToo many searches; retry after the wait.\n', { retryAfter: retry != null ? retry : 30 });
        return markdown(503, '# Search is unavailable\n\nThe site index could not be read. Ask again in half a minute.\n', { retryAfter: retry != null ? retry : 30 });
    }
    const answer = await upstream.json().catch(() => null);
    if (!answer || !Array.isArray(answer.results)) return markdown(503, '# Search is unavailable\n\nThe site index answered unexpectedly.\n', { retryAfter: 30 });
    let results = answer.results.filter((r) => r && typeof r === 'object' && typeof r.url === 'string' && r.url);
    if (site) results = results.filter((r) => searchHostMatches(resultHost(r), site));
    return markdown(200, searchMarkdown(q, results.slice(0, limit), answer, { scopes, signedIn: credential }));
}

/**
 * Mount before public HTML routes. render(path, { query }) returns { html, title?, updated? } or null; it must use the same public
 * snapshot renderer as HTML and must never return personalised content. A path render does not know gets its twin from the page
 * itself (publicPage above); `auto: false` turns that off. Without `render`, what the site answers itself comes first (answersItself).
 * `search` configures the per-site /.well-known/search facade (defaults to SEARCH_INTERNAL_URL/OV_SEARCH_INTERNAL_URL, scoped to
 * this site's host; pass { crossSite: true } for Network/Search hosts or false to turn the route off).
 */
function mount(app, { descriptor = {}, render, auto = true, search = null, classifyTwin } = {}) {
    const manifest = agentManifest(descriptor, search === false ? { search: false } : {});
    const searchLimiter = createSearchLimiter();
    // Every twin ends with what an agent can do here and where to go next (4.462.0); `forAgents: false` leaves it off.
    const agents = descriptor.forAgents === false ? null : { ...descriptor, home: manifest.home };
    const mcpCard = JSON.stringify(require('./agent-hospitality').mcpCard({ ...descriptor, home: manifest.home }));
    let running = 0;
    const line = [];
    // Four pages are read at once; the rest wait their turn (4.370.0). Until then the fifth was answered 404, which tells a crawler
    // that the page does not exist. → true with a turn, false when the line is full or the wait too long (a 503, come back later).
    const turn = () => {
        if (running < AUTO_AT_ONCE) { running += 1; return Promise.resolve(true); }
        if (line.length >= AUTO_WAITING) return Promise.resolve(false);
        return new Promise((resolve) => {
            const entry = { go: () => { clearTimeout(entry.timer); resolve(true); } };
            entry.timer = setTimeout(() => { const at = line.indexOf(entry); if (at >= 0) line.splice(at, 1); resolve(false); }, AUTO_WAIT_MS);
            if (entry.timer.unref) entry.timer.unref();
            line.push(entry);
        });
    };
    const done = () => { const next = line.shift(); if (next) next.go(); else running -= 1; };
    // The body with its tag, or a 304 for a reader who has this one already.
    const tagged = (req, res, kind, body) => {
        const tag = `W/"${kind}-${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 22)}"`;
        res.setHeader('ETag', tag);
        if (String(req.headers['if-none-match'] || '').split(/,\s*/).some((t) => t === tag || t === '*')) { res.statusCode = 304; res.removeHeader('Content-Type'); return res.end(); }
        return res.end(req.method === 'HEAD' ? undefined : body);
    };
    const send = (req, res, body, { negotiated, canonical }) => {
        // The page itself is the one to index: a twin says so, or search engines count it as a duplicate.
        if (canonical) res.setHeader('Link', [res.getHeader('Link'), `<${canonical.replace(/[<>"\r\n]/g, encodeURIComponent)}>; rel="canonical"`].filter(Boolean).join(', '));
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Vary', [...new Set(String(res.getHeader('Vary') || '').split(/,\s*/).concat('Accept').filter(Boolean))].join(', '));
        // One address with two answers is kept out of shared caches: Cloudflare does not key on Accept.
        res.setHeader('Cache-Control', negotiated ? 'private, max-age=300' : 'public, max-age=300');
        res.setHeader('X-Markdown-Tokens', String(estimateTokens(afterFrontmatter(body))));
        res.setHeader('Content-Signal', SIGNAL);
        return tagged(req, res, 'md', body);
    };
    if (search !== false) {
        wrapSearchBodyParsers(app);
        const searchCfg = search && typeof search === 'object' ? search : {};
        app.use((req, res, next) => {
            if (!['GET', 'HEAD', 'QUERY'].includes(req.method)) return next();
            let url;
            try { url = new URL(req.url, 'https://agent.invalid'); } catch { return next(); }
            if (url.pathname !== '/.well-known/search') return next();
            if (typeof search === 'function') return Promise.resolve(search(req, res, url, next)).catch(next);
            return handleSearch(req, res, url, { manifest, descriptor, cfg: searchCfg, base: searchCfg.url || searchCfg.searchUrl, limiter: searchLimiter }).catch(next);
        });
    }
    app.use((req, res, next) => {
        const read = isRead(req.method);
        if (!read && !res[TWIN_LIMIT]) return next();
        const url = requestUrl(req);
        if (read && mcpPath(url.pathname)) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.setHeader('Access-Control-Allow-Origin', '*');
            return res.end(req.method === 'HEAD' ? undefined : mcpCard);
        }
        if (read && url.pathname === '/.well-known/agent.json') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(manifest));
        }
        const preflight = Boolean(res[TWIN_LIMIT]) && typeof classifyTwin === 'function';
        const { named, isTwin, path } = twinRequest(req, url, preflight);
        if (!read && (!isTwin || !preflight)) return next();
        url.searchParams.delete('format');
        if (!render && (!(auto && isTwin) || req.headers['x-ov-twin'] || !mayHaveTwin(path))) return next();
        const notFound = (status = 404) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            return res.end(req.method === 'HEAD' ? undefined : status === 410 ? '# Gone\n' : '# Not found\n');
        };
        // No twin: a plain 404 for a .md address, the page itself for a reader who only prefers Markdown. Without `render` the site answers:
        // on a code host README.md is a page of its own.
        const none = (status) => (read && named && render ? notFound(status) : next());
        // Preserve the named-twin 404 and the negotiated HTML fallback on excluded routes.
        if (isTwin && !mayHaveTwin(path)) return none();
        const closed = () => res.destroyed || res.writableEnded;
        Promise.resolve().then(async () => {
            if (closed()) return;
            if (isTwin && preflight) {
                let decision;
                try {
                    decision = await classifyTwin(path, {
                        query: new URLSearchParams(url.searchParams), requestedPath: url.pathname, named, method: req.method,
                    });
                } catch (error) {
                    if (read) throw error;
                    // An unavailable classifier cannot decide the fate of a native write.
                }
                if (closed()) return;
                if (decision === false) return next();
                if (decision === true && !allowTwin(res, path, true)) return;
            }
            // Rendering is for reads only. A Markdown selector is not authority to replace a native write.
            if (!read) return next();
            const page = render ? await render(path, { query: url.searchParams }) : null;
            if (!render && await answersItself(req, named)) return next();
            const canonical = new URL(path + url.search, manifest.home || 'https://agent.invalid').href;
            if (!page) {
                if (!isTwin) return next();
                let own = null;
                if (auto && mayHaveTwin(path)) {
                    if (!(await turn())) {
                        if (!named) return next();
                        res.statusCode = 503;
                        res.setHeader('Retry-After', '30');
                        res.setHeader('Cache-Control', 'no-store');
                        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
                        return res.end(req.method === 'HEAD' ? undefined : '# Busy\n\nAsk again in half a minute.\n');
                    }
                    try { own = await publicPage(req, path + url.search); } finally { done(); }
                }
                // A named twin that is not there is a plain 404; a page asked for by Accept alone stays the page.
                if (!own) return none();
                if (own.location) {
                    const to = new URL(own.location, canonical);
                    const here = to.origin === new URL(canonical).origin;
                    const ours = here || (to.protocol === 'https:' && OURS.test(to.hostname));
                    if (ours && (!mayHaveTwin(to.pathname) || SIGN_IN.test(to.pathname))) return none();
                    // A moved page moves its twin, to another of our sites as well; an address that is a file already stays as it is.
                    const twin = /\.[a-z0-9]{2,5}$/i.test(to.pathname) ? to.pathname + to.search : twinUrl(to.pathname + to.search);
                    res.statusCode = own.status;
                    res.setHeader('Location', here ? twin : ours ? to.origin + twin : to.href);
                    return res.end();
                }
                if (!own.html) return none(own.status);
                if (!allowTwin(res, path)) return;
                return send(req, res, markdownTwin({ html: own.html, canonical, updated: own.updated, agents }), { negotiated: !named || !own.kept, canonical });
            }
            if (isTwin && !allowTwin(res, path)) return;
            const links = linkHeaderTags(path + url.search, manifest.llms || '/llms.txt');
            res.setHeader('Link', [res.getHeader('Link'), links.header].filter(Boolean).join(', '));
            if (isTwin) return send(req, res, markdownTwin({ ...page, canonical, agents }), { negotiated: !named, canonical });
            res.setHeader('Vary', [res.getHeader('Vary'), 'Accept'].filter(Boolean).join(', '));
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            const body = page.html.replace(/<link\b(?=[^>]*\brel=["'](?:alternate|describedby)["'])(?=[^>]*(?:text\/markdown|rel=["']describedby["']))[^>]*>/gi, '').replace(/<\/head>/i, links.head + '\n</head>');
            return tagged(req, res, 'html', body);   // 4.371.0: without a tag a crawler fetched the whole page again on every visit
        }).catch(error => { if (!closed()) next(error); });
    });
}

module.exports = { mount, publicPage, answersItself, agentManifest, markdownTwin, searchMarkdown, linkHeaderTags, twinUrl, mayHaveTwin, estimateTokens, SIGNAL };
