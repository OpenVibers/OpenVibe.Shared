'use strict';
// Server-only discovery and representations of the site's own public render output.
const { parseHTML } = require('linkedom');
const http = require('node:http');
const crypto = require('node:crypto');
const esc = s => String(s).replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
const md = s => String(s || '').replace(/\\/g, '\\\\').replace(/([\[\]*_`])/g, '\\$1');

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
    return {
        network: 'OpenVibe', site: d.site || (home ? new URL(home).hostname : undefined),
        id: d.id, name: d.name, purpose: d.purpose, home,
        api: abs(d.api), openapi: abs(d.openapi),
        mcp: d.mcp ? { transport: 'streamable-http', ...d.mcp, url: abs(d.mcp.url) } : undefined,
        docs: abs(d.docs), llms: abs(d.llms || (home && '/llms.txt')),
        llmsFull: abs(d.llmsFull || (home && '/llms-full.txt')), sitemap: abs(d.sitemap || (home && '/sitemap.xml')),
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
    return `---\ntitle: ${JSON.stringify(title)}\ncanonical: ${JSON.stringify(canonical)}\nupdated: ${JSON.stringify(updated)}\n---\n\n# ${md(title)}\n\nHTML: [${md(title || 'Original page')}](${destination(canonical)})\n\n${content}\n` + forAgents;
}

// Paths that never have a twin, whatever they answer: sign-in, machine and private surfaces.
const NO_TWIN = /^\/(?:api|auth|oauth|internal|admin|metrics|release-metrics|realtime|ws|mcp|_openvibe|\.well-known|shared|assets|static)(?:\/|$|\.)/i;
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
    if (!port || NO_TWIN.test(path) || req.headers['x-ov-twin']) return Promise.resolve(null);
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

/** Normalise a search query string for the facade response heading (single line, bounded). */
function searchQueryText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 200);
}

function searchScore(result) {
    const n = Number(result && result.score);
    return Number.isFinite(n) ? Math.max(0, n).toFixed(2) : '0.00';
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

/**
 * Render the Search-for-agents Markdown facade: one heading per passage (the source's Markdown twin URL and its score)
 * followed by the passage text and a separator. Never a generated answer; the query is the only caller text echoed.
 */
function searchMarkdown(q, results) {
    const query = searchQueryText(q);
    const lines = [`# Search results for: "${query.replace(/"/g, '\\"')}"`, ''];
    const items = Array.isArray(results) ? results : [];
    if (!items.length) {
        lines.push('No public passages matched this query.', '', 'Try fewer or different words; only public, published pages are searchable.', '');
        return lines.join('\n');
    }
    for (const r of items.slice(0, 10)) {
        const url = r && r.url ? String(r.url) : '';
        if (!url) continue;
        const twin = twinUrl(url);
        const title = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        const passage = String(r.snippet || r.summary || '').replace(/\r\n?/g, '\n').trim().slice(0, 1000)
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        lines.push(`## ${twin} (score: ${searchScore(r)})`, '');
        if (title) lines.push(`**${title.replace(/[*_`\[\]]/g, '\\$&')}**`, '');
        if (passage) lines.push(passage, '');
        lines.push('---', '');
    }
    if (lines.length <= 2) lines.push('No public passages matched this query.', '');
    return lines.join('\n');
}

async function readSearchRequest(req, url) {
    if (req.method !== 'QUERY') {
        return { q: url.searchParams.get('q') == null ? '' : String(url.searchParams.get('q')), limit: url.searchParams.get('limit'), site: url.searchParams.get('site'), scopes: url.searchParams.get('scopes') };
    }
    let raw = '';
    if (req.body !== undefined) {
        if (Buffer.isBuffer(req.body)) raw = req.body.toString('utf8');
        else if (typeof req.body === 'string') raw = req.body;
        else if (req.body && typeof req.body === 'object') {
            return { q: req.body.q == null ? '' : String(req.body.q), limit: req.body.limit, site: req.body.site, scopes: Array.isArray(req.body.scopes) ? req.body.scopes.join(',') : req.body.scopes };
        }
    } else {
        for await (const chunk of req) {
            raw += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
            if (raw.length > 65536) throw Object.assign(new Error('search query body is too large'), { status: 413 });
        }
    }
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (/application\/json|\+json/.test(contentType) || /^\s*[{[]/.test(raw)) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return { q: parsed.q == null ? '' : String(parsed.q), limit: parsed.limit, site: parsed.site, scopes: Array.isArray(parsed.scopes) ? parsed.scopes.join(',') : parsed.scopes };
            }
        } catch { /* plain text query that happens to start with a bracket */ }
    }
    const text = raw.trim();
    return { q: text || (url.searchParams.get('q') == null ? '' : String(url.searchParams.get('q'))), limit: url.searchParams.get('limit'), site: url.searchParams.get('site'), scopes: url.searchParams.get('scopes') };
}

/**
 * Per-site Search for agents: GET|QUERY /.well-known/search?q= delegates to OpenVibe.Search's fabric (/api/v1/query)
 * scoped to this site unless the mount opts into cross-site search. Responds with Markdown passages only, each a
 * source's Markdown twin URL and score; anonymous callers get only what the fabric returns anonymously (signed-in
 * Authorization is forwarded so the fabric keeps the caller's rules), caches 60 s with ETag for anonymous GET, and
 * answers 503 + Retry-After when the fabric is unavailable. QUERY takes plain text or JSON { q, limit? }.
 */
async function handleSearch(req, res, url, { manifest, descriptor = {}, cfg = {}, base }) {
    const methodHead = req.method === 'HEAD';
    const markdown = (status, body, { publicCache = false, retryAfter = null } = {}) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Vary', 'Accept, Authorization');
        res.setHeader('Cache-Control', publicCache ? 'public, max-age=60' : 'no-store');
        if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
        return res.end(methodHead ? undefined : body);
    };
    let parsed;
    try { parsed = await readSearchRequest(req, url); }
    catch (err) {
        if (err && err.status === 413) return markdown(413, '# Search request too large\n\nA QUERY body is at most 64 KB of plain text or JSON.\n');
        throw err;
    }
    const q = String(parsed.q == null ? '' : parsed.q).trim();
    if (!q) return markdown(200, '# Search\n\nNo query was given. Ask with `?q=your question` (GET) or send the question in a QUERY request body.\n\nResults are Markdown passages from public pages, each naming its source Markdown twin URL and score.\n', { publicCache: true });
    if (q.length > 200) return markdown(400, '# Search query too long\n\nQueries are at most 200 characters.\n');
    const rawLimit = parseInt(parsed.limit, 10);
    const limit = Math.min(10, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 10));
    const crossSite = Boolean(cfg.crossSite || cfg.network);
    const host = (manifest.site ? String(manifest.site) : manifest.home ? new URL(manifest.home).hostname : '').toLowerCase().replace(/^www\./, '');
    const allowedSites = cfg.allowedSites || null;
    let site = crossSite ? (parsed.site ? String(parsed.site).trim().toLowerCase() : null) : (cfg.site || host || null);
    if (!crossSite && parsed.site && String(parsed.site).trim().toLowerCase() !== site) return markdown(400, '# Search site does not match\n\nThis endpoint searches only this site.\n');
    if (site && !/^[a-z0-9.-]{1,253}$/.test(site)) return markdown(400, '# Invalid site filter\n\nsite must be a host name.\n');
    if (site && Array.isArray(allowedSites) && !allowedSites.some((s) => searchHostMatches(site, s))) return markdown(400, '# Site not allowed\n\nThis search covers only OpenVibe sites.\n');
    const scopes = String(parsed.scopes || (crossSite ? 'network,web' : 'network')).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
    const searchUrl = new URL('/api/v1/query', base || process.env.SEARCH_INTERNAL_URL || process.env.OV_SEARCH_INTERNAL_URL || 'http://127.0.0.1:4710');
    searchUrl.searchParams.set('q', q);
    searchUrl.searchParams.set('scopes', scopes.join(','));
    searchUrl.searchParams.set('limit', String(limit));
    if (site) searchUrl.searchParams.set('site', site);
    const auth = req.headers && req.headers.authorization ? String(req.headers.authorization) : '';
    const fetchImpl = (cfg && cfg.fetchImpl) || globalThis.fetch;
    let upstream;
    try {
        upstream = await fetchImpl(searchUrl.href, {
            method: 'GET', redirect: 'error',
            headers: { Accept: 'application/json', ...(auth ? { Authorization: auth } : {}) },
            signal: AbortSignal.timeout(Math.max(250, Number(cfg.timeoutMs) || 8000)),
        });
    } catch {
        return markdown(503, '# Search is unavailable\n\nThe site index could not be read. Ask again in half a minute.\n', { retryAfter: 30 });
    }
    if (!upstream || !upstream.ok) {
        if (upstream && upstream.status === 400) return markdown(400, '# Search request refused\n\nThe query is not valid.\n');
        return markdown(503, '# Search is unavailable\n\nThe site index could not be read. Ask again in half a minute.\n', { retryAfter: 30 });
    }
    const answer = await upstream.json().catch(() => null);
    if (!answer || !Array.isArray(answer.results)) return markdown(503, '# Search is unavailable\n\nThe site index answered unexpectedly.\n', { retryAfter: 30 });
    let results = answer.results.filter((r) => r && typeof r === 'object' && typeof r.url === 'string' && r.url);
    if (site) results = results.filter((r) => searchHostMatches(resultHost(r), site));
    const body = searchMarkdown(q, results.slice(0, limit));
    const publicCache = !auth && req.method === 'GET';
    if (!publicCache) return markdown(200, body, { publicCache: false });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Vary', 'Accept, Authorization');
    res.setHeader('Cache-Control', 'public, max-age=60');
    const tag = `W/"search-${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 22)}"`;
    res.setHeader('ETag', tag);
    if (String(req.headers['if-none-match'] || '').split(/,\s*/).some((t) => t === tag || t === '*')) {
        res.statusCode = 304;
        res.removeHeader('Content-Type');
        return res.end();
    }
    return res.end(methodHead ? undefined : body);
}

/**
 * Mount before public HTML routes. render(path, { query }) returns { html, title?, updated? } or null; it must use the same public
 * snapshot renderer as HTML and must never return personalised content. A path render does not know gets its twin from the page
 * itself (publicPage above); `auto: false` turns that off. Without `render`, what the site answers itself comes first (answersItself).
 * `search` configures the per-site /.well-known/search facade (defaults to SEARCH_INTERNAL_URL/OV_SEARCH_INTERNAL_URL, scoped to
 * this site's host; pass { crossSite: true } for Network/Search hosts or false to turn the route off).
 */
function mount(app, { descriptor = {}, render, auto = true, search = null } = {}) {
    const manifest = agentManifest(descriptor);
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
        res.setHeader('X-Markdown-Tokens', String(Math.ceil(body.length / 4)));
        res.setHeader('Content-Signal', 'search=yes, ai-input=yes, ai-train=yes');
        return tagged(req, res, 'md', body);
    };
    if (search !== false) {
        const searchCfg = search && typeof search === 'object' ? search : {};
        app.use((req, res, next) => {
            if (!['GET', 'HEAD', 'QUERY'].includes(req.method)) return next();
            let url;
            try { url = new URL(req.url, 'https://agent.invalid'); } catch { return next(); }
            if (url.pathname !== '/.well-known/search') return next();
            if (typeof search === 'function') return Promise.resolve(search(req, res, url, next)).catch(next);
            return handleSearch(req, res, url, { manifest, descriptor, cfg: searchCfg, base: searchCfg.url || searchCfg.searchUrl }).catch(next);
        });
    }
    app.use((req, res, next) => {
        if (!['GET', 'HEAD'].includes(req.method)) return next();
        const url = new URL(req.url, 'https://agent.invalid');
        if (url.pathname === '/.well-known/mcp.json' || url.pathname === '/.well-known/mcp') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            res.setHeader('Access-Control-Allow-Origin', '*');
            return res.end(req.method === 'HEAD' ? undefined : mcpCard);
        }
        if (url.pathname === '/.well-known/agent.json') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(manifest));
        }
        const named = url.pathname.endsWith('.md') || url.searchParams.get('format') === 'markdown';
        const isTwin = named || Boolean(req.headers.accept && req.accepts(['html', 'text/markdown']) === 'text/markdown');
        let path = url.pathname;
        if (path === '/index.md') path = '/';
        else if (path.endsWith('.md')) path = path.slice(0, -3);
        url.searchParams.delete('format');
        if (!render && (!(auto && isTwin) || req.headers['x-ov-twin'] || NO_TWIN.test(path))) return next();
        const notFound = (status = 404) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            return res.end(req.method === 'HEAD' ? undefined : status === 410 ? '# Gone\n' : '# Not found\n');
        };
        // No twin: a plain 404 for a .md address, the page itself for a reader who only prefers Markdown. Without `render` the site answers:
        // on a code host README.md is a page of its own.
        const none = (status) => (named && render ? notFound(status) : next());
        Promise.resolve().then(() => (render ? render(path, { query: url.searchParams }) : null)).then(async page => {
            if (!render && await answersItself(req, named)) return next();
            const canonical = new URL(path + url.search, manifest.home || 'https://agent.invalid').href;
            if (!page) {
                if (!isTwin) return next();
                let own = null;
                if (auto && !NO_TWIN.test(path)) {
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
                    if (ours && (NO_TWIN.test(to.pathname) || SIGN_IN.test(to.pathname))) return none();
                    // A moved page moves its twin, to another of our sites as well; an address that is a file already stays as it is.
                    const twin = /\.[a-z0-9]{2,5}$/i.test(to.pathname) ? to.pathname + to.search : twinUrl(to.pathname + to.search);
                    res.statusCode = own.status;
                    res.setHeader('Location', here ? twin : ours ? to.origin + twin : to.href);
                    return res.end();
                }
                if (!own.html) return none(own.status);
                return send(req, res, markdownTwin({ html: own.html, canonical, updated: own.updated, agents }), { negotiated: !named || !own.kept, canonical });
            }
            const links = linkHeaderTags(path + url.search, manifest.llms || '/llms.txt');
            res.setHeader('Link', [res.getHeader('Link'), links.header].filter(Boolean).join(', '));
            if (isTwin) return send(req, res, markdownTwin({ ...page, canonical, agents }), { negotiated: !named, canonical });
            res.setHeader('Vary', [res.getHeader('Vary'), 'Accept'].filter(Boolean).join(', '));
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            const body = page.html.replace(/<link\b(?=[^>]*\brel=["'](?:alternate|describedby)["'])(?=[^>]*(?:text\/markdown|rel=["']describedby["']))[^>]*>/gi, '').replace(/<\/head>/i, links.head + '\n</head>');
            return tagged(req, res, 'html', body);   // 4.371.0: without a tag a crawler fetched the whole page again on every visit
        }).catch(next);
    });
}

/** May this path have a Markdown twin at all? One list for the layer and for llms.txt (seo.js), which must not name one that is never made. */
const mayHaveTwin = (path) => !NO_TWIN.test(path);

module.exports = { mount, publicPage, answersItself, agentManifest, markdownTwin, searchMarkdown, linkHeaderTags, twinUrl, mayHaveTwin };
