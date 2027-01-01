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
// The same words for a page whose person said no to AI training (seo.mayTrain: `train` given and not true).
const NO_TRAIN_SIGNAL = 'search=yes, ai-input=yes, ai-train=no';
const { noAi, mayTrain } = require('./seo');
// A site may set a page's own Content-Signal (render() → { signal }, a header a route set before the layer, or the header of
// the site's own page a copy is made from). Each use it names is kept, a "no" from any of them wins, and a page that says no
// to training says ai-train=no whatever the site wrote. A value that cannot be read (garbled, empty, or null from a lookup that
// failed) is not a yes: it counts as this one.
const UNREADABLE_SIGNAL = 'search=yes, ai-input=no, ai-train=no';
const hasSignal = (o) => Boolean(o) && Object.prototype.hasOwnProperty.call(o, 'signal');
function readSignal(value) {
    if (typeof value !== 'string' && !(Array.isArray(value) && value.length && value.every((v) => typeof v === 'string'))) return null;
    const uses = new Map();
    for (const part of [].concat(value).join(',').split(',')) {
        const m = /^\s*([a-z][a-z0-9-]{0,31})\s*=\s*(yes|no)\s*$/i.exec(part);
        if (!m) return null;
        const [key, said] = [m[1].toLowerCase(), m[2].toLowerCase()];
        if (uses.get(key) !== 'no') uses.set(key, said);
    }
    return uses;
}
/** The one Content-Signal for a page: the site's values (none: the default yes), merged so a "no" wins, ai-train=no unless it may train. */
function contentSignal(given, train) {
    const uses = given.length ? new Map() : readSignal(SIGNAL);
    for (const value of given) {
        for (const [key, said] of readSignal(value) || readSignal(UNREADABLE_SIGNAL)) if (uses.get(key) !== 'no') uses.set(key, said);
    }
    if (!train) uses.set('ai-train', 'no');
    return [...uses].map(([key, said]) => `${key}=${said}`).join(', ');
}
const signalFor = (page, train = mayTrain(page)) => contentSignal(hasSignal(page) ? [page.signal] : [], train);
/** X-Robots-Tag gets noai, noimageai as a value of its own, so a bot-scoped value the route set ("googlebot: noindex") stays scoped. */
function noTraining(res) {
    const had = [].concat(res.getHeader('X-Robots-Tag') ?? []).map(String).filter(Boolean);
    const unscoped = (v) => !/^\s*[a-z0-9_-]+\s*:/i.test(v) && noAi(v) === v.split(',').map((d) => d.trim()).filter(Boolean).join(', ');
    if (!had.some(unscoped)) res.setHeader('X-Robots-Tag', had.length ? [...had, noAi('')] : noAi(''));
}
/**
 * May the people who wrote a page be used for AI training? `aiTraining` is openvibe-sdk/ai-training's reader (anything with its
 * filter()); `authors` the page's OpenVibe.Network user ids (one id or a list). → true only when every author is on, or the page names
 * nobody ([]). False when anyone is off or unknown, an entry is not a string (a lookup that failed), there is no reader, or the reader
 * failed: a doubt is a no. The answer is read on every call, so a person who turned the switch off is a no on the next page.
 */
async function authorsMayTrain(aiTraining, authors) {
    if (authors == null) return false;
    const list = [...new Set([].concat(authors))];
    if (!list.length) return true;
    if (!list.every((a) => typeof a === 'string' && a) || !aiTraining || typeof aiTraining.filter !== 'function') return false;
    try {
        const on = await aiTraining.filter(list);
        return Array.isArray(on) && list.every((a) => on.includes(a));
    } catch {
        return false;
    }
}
/** An attribute's text as a browser reads it: content="index,&#32;noai" is "index, noai". */
function attrText(raw) {
    raw = String(raw ?? '');
    if (!raw.includes('&')) return raw;
    const doc = parseHTML(`<html><head><meta content="${raw.replace(/"/g, '&quot;')}"></head></html>`).document;
    return doc.querySelector('meta').getAttribute('content') ?? raw;
}
/** Which of noai, noimageai a robots value (decoded) does not have yet. */
const missingAi = (value) => noAi('').split(', ').filter((d) => !String(value).split(',').some((v) => v.trim().toLowerCase() === d));
// An attribute name starts after a space, a quote or a slash, so data-name="robots" or data-content="…" is not read as one.
const ROBOTS_META = /<meta\b(?=[^>]*(?<=[\s"'/])name\s*=\s*["']?robots(?=["'\s/>]))[^>]*>/gi;
const CONTENT_ATTR = /(?<=[\s"'/])content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
// Where a new robots meta goes when the page has none: inside <head>, even when the page leaves out </head> or <head> (HTML allows
// both). In front of <!doctype html> it would put the page in quirks mode.
const HEAD_SPOTS = [[/<\/head\s*>/i, 'before'], [/<head\b[^>]*>/i, 'after'], [/<html\b[^>]*>/i, 'after'], [/<!doctype\b[^>]*>/i, 'after']];
/** The page's robots meta with noai, noimageai in it: each robots meta gets them, or one is added in <head>. */
function noTrainingMeta(html) {
    let found = false;
    const out = String(html).replace(ROBOTS_META, (tag) => {
        const m = tag.match(CONTENT_ATTR);
        if (!m) return tag;
        found = true;
        // The value is HTML as the page wrote it (&amp; stays &amp;), kept in its own quotes; an unquoted one is put in double quotes.
        // Only what the decoded value lacks is added: content="index,&#32;noai" already says noai.
        const add = (raw) => { const miss = missingAi(attrText(raw)); return miss.length ? [String(raw).trim(), ...miss].filter(Boolean).join(', ') : raw; };
        return tag.replace(CONTENT_ATTR, () => (m[2] != null ? `content='${add(m[2])}'` : `content="${add(m[1] ?? m[3])}"`));
    });
    if (found) return out;
    const meta = `<meta name="robots" content="${noAi('')}">`;
    for (const [spot, side] of HEAD_SPOTS) {
        const at = out.match(spot);
        if (at) return side === 'before' ? out.slice(0, at.index) + `${meta}\n` + out.slice(at.index)
            : out.slice(0, at.index + at[0].length) + meta + out.slice(at.index + at[0].length);
    }
    return meta + out;
}
/** Did the page say no to AI training itself, by its X-Robots-Tag or its robots meta (noai or noimageai)? */
function saysNoAi(html, header) {
    const no = (v) => /(?:^|[\s,:])no(?:image)?ai(?=$|[\s,])/i.test(String(v || ''));
    if ([].concat(header ?? []).some(no)) return true;
    return (String(html || '').match(ROBOTS_META) || []).some((tag) => { const m = tag.match(CONTENT_ATTR); return m && no(attrText(m[1] ?? m[2] ?? m[3])); });
}
// A robots meta for every crawler or for one (googlebot, bingbot): each one's noindex keeps the page out of an index.
const ROBOTS_NAME = /^(?:robots|[a-z0-9_-]*bot)$/i;
const NOINDEX = /(?:^|[\s,;:])(?:noindex|none)(?=$|[\s,;])/i;
/** Does the page keep itself out of search indexes, by its X-Robots-Tag (for every crawler or one) or a robots meta (noindex or none)?
 *  The meta is read from the parsed page, as a crawler reads it: one in a comment, a script, a style, a textarea, a <template> or an
 *  <svg>/<math> is text or inert markup, not the page's robots meta. */
function saysNoIndex(html, header) {
    if ([].concat(header ?? []).some((v) => NOINDEX.test(String(v || '')))) return true;
    html = String(html || '');
    // No word that could say it anywhere (entities included): nothing to parse.
    if (!/noindex|none|&/i.test(html)) return false;
    const { document } = parseHTML(html);
    return [...document.querySelectorAll('meta[name][content]')].some((m) => !m.closest('template, svg, math')
        && ROBOTS_NAME.test(String(m.getAttribute('name')).trim()) && NOINDEX.test(m.getAttribute('content')));
}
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
        // A site that has no full-text file of its own says so (`llmsFull: false`): nothing is advertised that 404s.
        llmsFull: d.llmsFull === false ? undefined : abs(d.llmsFull || (home && '/llms-full.txt')), sitemap: abs(d.sitemap || (home && '/sitemap.xml')),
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

function markdownTwin(input) {
    let { html, title } = input;
    const { canonical, updated = null, agents = null } = input;
    const { document } = parseHTML(html);
    title = title || document.querySelector('title')?.textContent || '';
    const walk = node => {
        if (node.nodeType === 3) return md(node.textContent.replace(/\s+/g, ' '));
        if (node.nodeType !== 1) return '';
        const tag = node.localName;
        // A breadcrumb trail is where the page sits, not a menu: it is kept, as one line below.
        const isTrail = tag === 'nav' && (/breadcrumb/i.test(node.getAttribute('aria-label') || '') || /\b(?:ov-breadcrumbs|oc-crumbs)\b/.test(node.getAttribute('class') || ''));
        // What the page hides is hidden here too, a trail included.
        if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return '';
        // Controls are not content: buttons, inputs, icons, players, and a card's ⋯ menu (Save, Share) say nothing to a reader.
        if (!isTrail && (['script', 'style', 'template', 'nav', 'footer', 'button', 'svg', 'select', 'input', 'textarea', 'video', 'audio', 'dialog'].includes(tag)
            || (tag === 'details' && /\bovk-more\b/.test(node.getAttribute('class') || '')))) return '';
        // Pieces the page sets side by side with no space between them (a card's who · count · when, a tile's name and
        // line) keep a space between them, so "Maticus12 viewsTue" reads "Maticus 12 views Tue".
        const inside = () => Array.from(node.childNodes).reduce((out, child) => {
            const piece = walk(child);
            return out && piece && child.nodeType === 1 && !['sup', 'sub', 'mark', 'wbr', 'abbr'].includes(child.localName) && !/\s$/.test(out) && !/^\s/.test(piece) && !/[([]$/.test(out) ? `${out} ${piece}` : out + piece;
        }, '');
        // The trail as one line, links and all, so a twin says where the page sits too.
        if (isTrail) {
            // Each item by its own words: a trail written as nested lists names every step once, not once per level.
            const own = (li) => { const c = li.cloneNode(true); for (const sub of Array.from(c.children)) if (sub.localName === 'ul' || sub.localName === 'ol') sub.remove(); return walk(c).trim(); };
            const items = Array.from(node.querySelectorAll('li')).map(own).filter(Boolean);
            const line = items.length ? items.join(' / ') : inside().trim();
            return line ? `\n\n${line}\n\n` : '';
        }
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
    const signal = signalFor(input, mayTrain(input) && !saysNoAi(html));
    // The block says what the frontmatter says: a copy that is not for AI training (or AI answers, or search) does not invite it in words either.
    const train = !/(?:^|,)\s*ai-train=no\s*(?:,|$)/.test(signal);
    const forAgents = agents ? '\n\n' + require('./agent-hospitality').forAgents({ descriptor: agents, canonical, title, updated, train, signal }) + '\n' : '';
    const rest = `# ${md(title)}\n\nHTML: [${md(title || 'Original page')}](${destination(canonical)})\n\n${content}\n` + forAgents;
    return `---\ntitle: ${JSON.stringify(title)}\ncanonical: ${JSON.stringify(canonical)}\nupdated: ${JSON.stringify(updated)}\nsignal: ${signal}\ntokens: ${estimateTokens(rest)}\n---\n\n${rest}`;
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
            // A page that refuses a visitor refuses its twin the same way (Ask 39): 401 stays 401, not a 404.
            if (status === 401 || status === 403) return drop({ status, refused: true });
            if (status !== 200 || !/^text\/html\b/i.test(res.headers['content-type'] || '')) return drop(null);
            // Public: the page may be kept by anyone, or it tells search engines to index it (4.370.1: Community and Space send every page
            // "private, no-store" with "index, follow" in it). A page that says neither has no twin.
            const kept = !/\b(?:private|no-store)\b/i.test(res.headers['cache-control'] || 'private');
            // A page kept out of search indexes has no copy for them either, however it is cached.
            if (saysNoIndex('', res.headers['x-robots-tag'])) return drop(null);
            const parts = []; let size = 0;
            res.on('data', (c) => { size += c.length; if (size > AUTO_MAX_BYTES) { ask.destroy(); resolve(null); } else parts.push(c); });
            res.on('end', () => {
                const html = Buffer.concat(parts).toString('utf8');
                if (saysNoIndex(html)) return resolve(null);
                if (!kept && !INDEXED.test(html)) return resolve(null);
                // A page that says no to AI training (its header or its robots meta) has a twin that says no too.
                return resolve({ status, html, kept, updated: res.headers['last-modified'] ? new Date(res.headers['last-modified']).toISOString() : null,
                    ...(saysNoAi(html, res.headers['x-robots-tag']) ? { train: false } : {}),
                    // The page's own Content-Signal goes on its copy too.
                    ...(res.headers['content-signal'] !== undefined ? { signal: res.headers['content-signal'] } : {}) });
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

/**
 * The Markdown twin a result itself names for its canonical URL, or null. A twin is never guessed from the URL: a public
 * download, a feed or a picture has no twin, and `<url>.md` would send an agent to a 404. Only a twin the result states
 * (markdown_url, same origin, a .md or ?format=markdown address) of a public OpenVibe page is used; anything else keeps
 * its canonical URL.
 */
function searchTwinFor(url, result = null) {
    if (!result || typeof result !== 'object' || searchResultPrivate(result)) return null;
    // Real Search results (main and #501) omit visibility on authorized Network and vertical document hits, so a
    // fabric/vertical result only gets a .md link when it explicitly proves public; unknown visibility stays canonical.
    if (searchLooksLikeFabricResult(result) && !searchResultPublic(result)) return null;
    const declared = [result.markdown_url, result.markdownUrl].find((v) => typeof v === 'string' && v.trim());
    if (!declared) return null;
    let u, twin;
    try { u = new URL(String(url)); twin = new URL(declared.trim(), u); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!OURS.test(u.hostname) || twin.origin !== u.origin) return null;
    const path = u.pathname.replace(/\/+$/, '') || '/';
    if (!mayHaveTwin(path) || SIGN_IN.test(path) || SEARCH_PRIVATE_PATH.test(path)) return null;
    if (!twin.pathname.endsWith('.md') && twin.searchParams.get('format') !== 'markdown') return null;
    return twin.href;
}

/** A hit whose page (or its nested document) passes `train` and anything but true: its person said no to AI training. */
function searchResultNoTrain(result) {
    if (!result || typeof result !== 'object') return false;
    return [result, result.document, result.doc].some((r) => r && typeof r === 'object' && !mayTrain(r));
}

/** Explain rows by scope: searched (ok, even with no hits), skipped (with Search's reason), failed, and asked-for scopes never reported. */
function searchExplainNotes(answer, requested = []) {
    const explain = answer && answer.route && Array.isArray(answer.route.explain) ? answer.route.explain : [];
    const rows = explain.filter((e) => e && typeof e === 'object');
    const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const ran = [];
    const skipped = new Map();
    const failed = new Map();
    const seen = new Set();
    const add = (map, scope, reason) => {
        const reasons = map.get(scope) || [];
        if (reason && !reasons.includes(reason)) reasons.push(reason);
        map.set(scope, reasons);
    };
    for (const row of rows) {
        const scope = clean(row.scope || row.provider);
        if (!scope || (row.ok !== true && row.ok !== false)) continue;
        seen.add(scope.toLowerCase());
        // Searched: the scope ran, whatever it found (a count of 0 is an empty scope, not a skipped one).
        if (row.ok === true) { if (!ran.some((s) => s.toLowerCase() === scope.toLowerCase())) ran.push(scope); continue; }
        // Skipped: Search chose not to run it and said why. Failed: it ran and broke, with or without a reason.
        const why = clean(row.skipped);
        if (why) { if (!/^earlier steps answered$/i.test(why)) add(skipped, scope, why); continue; }
        const error = ['error', 'reason', 'message', 'detail'].map((k) => clean(row[k])).find(Boolean) || '';
        add(failed, scope, error);
    }
    // Asked for but never reported: nothing is claimed about it, least of all that it was searched.
    const unreported = (Array.isArray(requested) ? requested : []).map(clean).filter(Boolean)
        .filter((s, i, all) => all.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i)
        .filter((s) => !seen.has(s.toLowerCase()));
    const list = (map) => [...map.entries()].map(([scope, reasons]) => ({ scope, reasons }));
    return { rows, ran, skipped: list(skipped), failed: list(failed), unreported };
}

function searchExplainNoteLines({ skipped, failed, unreported }) {
    const out = [];
    const item = (n) => n.reasons.length ? `${n.scope} (${n.reasons.join('; ')})` : n.scope;
    if (skipped.length) out.push(`> Skipped: ${skipped.map(item).join('; ')}.`, '');
    if (failed.length) out.push(`> Failed: ${failed.map(item).join('; ')}.`, '');
    if (unreported.length) out.push(`> Not reported by Search: ${unreported.join(', ')}.`, '');
    return out;
}

/**
 * Render the Search-for-agents Markdown facade: one heading per passage (canonical URL, or the Markdown twin the result
 * names, and its score when known) followed by the passage text and a separator. Never a generated answer; the query is
 * the only caller text echoed. Scopes are reported as Search reported them: searched (empty or not), skipped with its
 * reason, failed, or not reported; a scope is never said to have been searched on the strength of the caller's headers.
 */
function searchMarkdown(q, results, answer = null, context = {}) {
    const query = searchQueryText(q);
    const lines = [`# Search results for: "${query.replace(/"/g, '\\"')}"`, ''];
    const items = Array.isArray(results) ? results : [];
    const ctx = context && typeof context === 'object' ? context : {};
    const requestedScopes = Array.isArray(ctx.scopes) ? ctx.scopes.map((x) => String(x).trim()).filter(Boolean) : [];
    const status = searchExplainNotes(answer, requestedScopes);
    const { ran, skipped, failed } = status;
    const noteLines = searchExplainNoteLines(status);
    const needsSignIn = skipped.some((n) => n.reasons.some((r) => /signed[- ]?in|sign[- ]?in|signin/i.test(r)));
    const signInLine = needsSignIn ? ['Sign in to search scopes that need a signed-in person.', ''] : [];
    const emptyLines = () => {
        if (!ran.length && !skipped.length && !failed.length) {
            return ['No passages were returned. Search did not confirm which scopes ran.', '', ...noteLines];
        }
        if (!ran.length && (skipped.length || failed.length)) {
            const parts = [
                ...skipped.map((n) => `${n.scope} ${n.reasons.join('; ')}`),
                ...failed.map((n) => `${n.scope} failed${n.reasons.length ? ` (${n.reasons.join('; ')})` : ''}`),
            ];
            const allUnindexed = !failed.length && skipped.every((n) => n.reasons.every((r) => /not indexed/i.test(r)));
            const head = allUnindexed
                ? `No results: ${skipped.map((n) => n.scope).join(', ')} ${skipped.length === 1 ? 'is' : 'are'} not indexed yet.`
                : `No results: ${parts.join('; ')}.`;
            const unreported = status.unreported.length ? searchExplainNoteLines({ skipped: [], failed: [], unreported: status.unreported }) : [];
            return [head, '', ...unreported, ...(needsSignIn ? signInLine : ['Try the network or web scopes.', ''])];
        }
        const order = (requestedScopes.length ? requestedScopes : ran)
            .filter((s) => ran.some((r) => r.toLowerCase() === s.toLowerCase()))
            .concat(ran.filter((r) => !requestedScopes.some((s) => s.toLowerCase() === r.toLowerCase())));
        const mineRan = order.some((scope) => /^mine$/i.test(scope));
        if (mineRan && order.every((scope) => /^mine$/i.test(scope))) {
            return ['No results: mine matched nothing.', '', ...noteLines, 'Try fewer or different words in your own signed-in material.', ''];
        }
        if (mineRan) {
            return [`No results: the searched scopes (${order.join(', ')}) matched nothing.`, '', ...noteLines, ...signInLine,
                'Try fewer or different words, or search other scopes.', ''];
        }
        return ['No public passages matched this query.', '', ...noteLines, ...signInLine,
            'Try fewer or different words.', ''];
    };
    const body = [];
    for (const r of items.slice(0, 10)) {
        const url = r && r.url ? String(r.url) : '';
        if (!url) continue;
        const target = searchTwinFor(url, r) || url;
        const rawScore = r ? r.score : null;
        const n = rawScore === null || rawScore === undefined || rawScore === '' ? NaN : Number(rawScore);
        const score = Number.isFinite(n) ? ` (score: ${Math.max(0, n).toFixed(2)})` : '';
        const title = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        const passage = String(r.snippet || r.summary || '').replace(/\r\n?/g, '\n').trim().slice(0, 1000)
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        body.push(`## ${target}${score}`, '');
        if (title) body.push(`**${title.replace(/[*_`\[\]]/g, '\\$&')}**`, '');
        if (searchResultNoTrain(r)) body.push(`> Content-Signal: ${NO_TRAIN_SIGNAL}`, '');
        if (passage) body.push(passage, '');
        body.push('---', '');
    }
    if (!body.length) {
        lines.push(...emptyLines());
        return lines.join('\n');
    }
    lines.push(...noteLines, ...body);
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

const MAX_SEARCH_ENCODED_BYTES = MAX_SEARCH_BODY_BYTES * 2;
const SEARCH_PATH_END = /\/\.well-known\/search\/?$/;
// Marks a handle that is ours (already a capture, or the facade itself): never wrapped again.
const SEARCH_CAPTURE = Symbol('ovSearchBodyCapture');

/** The middleware stack of an Express 4/5 app or Router, or null. */
function searchStackOf(target) {
    if (!target) return null;
    if (Array.isArray(target.stack)) return target.stack;
    if (target._router && Array.isArray(target._router.stack)) return target._router.stack;
    try { const router = target.router; if (router && Array.isArray(router.stack)) return router.stack; } catch { /* Express 4: app.router throws */ }
    return null;
}

/** How many readers the request stream has: data/readable listeners and pipes. */
const searchStreamTaps = (req) => req.listenerCount('data') + req.listenerCount('readable')
    + ((req._readableState && Array.isArray(req._readableState.pipes)) ? req._readableState.pipes.length : 0);

/**
 * Wrap the middleware in a stack (and the routers nested in it) so a QUERY to the search path keeps its decoded byte
 * count whichever reader consumes the body first: express.json/text/raw/urlencoded, a bound or renamed parser, or a
 * parser called from inside another middleware. A reader is recognised by what it does, not by its name: it starts
 * reading the stream (a data/readable listener, a pipe, or flowing mode) before it returns. Only then are the same
 * bytes counted alongside it and its next() held until the body has ended; a middleware that does not read is left
 * exactly as it was. Error handlers (four arguments) and route handlers are never wrapped.
 */
function wrapSearchBodyParsers(stack, seen = new Set()) {
    if (!Array.isArray(stack) || seen.has(stack)) return;
    seen.add(stack);
    for (const layer of stack) {
        const original = layer && layer.handle;
        if (typeof original !== 'function' || original[SEARCH_CAPTURE] || layer.route) continue;
        if (Array.isArray(original.stack)) { wrapSearchBodyParsers(original.stack, seen); continue; }
        if (original.length > 3) continue;
        const wrapped = function searchBodyCapture(req, res, next) {
            if (!req || req.method !== 'QUERY' || req[SEARCH_RAW_BYTES] !== undefined || typeof req.listenerCount !== 'function') {
                return original.call(this, req, res, next);
            }
            let pathname = '';
            try { pathname = new URL(req.originalUrl || req.url, 'http://agent.invalid').pathname; } catch { /* not our path */ }
            if (!SEARCH_PATH_END.test(pathname)) return original.call(this, req, res, next);
            const tapsBefore = searchStreamTaps(req);
            const flowingBefore = req.readableFlowing;
            const endedBefore = req.readableEnded;
            const chunks = [];
            let rawBytes = 0;
            let overflow = false;
            let ended = false;
            let reading = false;
            let passThrough = false;
            let parserCalled = false;
            let parserError;
            let forwarded = false;
            const cleanup = () => {
                req.removeListener('data', onData);
                req.removeListener('end', onEnd);
                req.removeListener('error', onError);
            };
            const forward = (err) => {
                if (forwarded) return;
                forwarded = true;
                cleanup();
                if (err !== undefined && err !== null) return next(err);
                return next();
            };
            const deliver = () => {
                if (forwarded || !parserCalled) return;
                if (parserError !== undefined && parserError !== null) return forward(parserError);
                if (!ended) return;
                req[SEARCH_RAW_BYTES] = overflow ? MAX_SEARCH_BODY_BYTES + 1
                    : decodedSearchBodyBytes(Buffer.concat(chunks), req.headers && req.headers['content-encoding']);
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
                // Not a reader, or it answered before reading: its next() passes straight on.
                if (passThrough) return forward(err);
                if (reading) deliver();
            };
            let ret;
            try { ret = original.call(this, req, res, parserNext); }
            catch (err) {
                cleanup();
                throw err;
            }
            if (parserCalled) return forward(parserError);
            reading = !endedBefore && !req.readableEnded
                && (searchStreamTaps(req) > tapsBefore || (flowingBefore !== true && req.readableFlowing === true));
            if (!reading) { passThrough = true; return ret; }
            req.on('data', onData);
            req.once('end', onEnd);
            req.once('error', onError);
            return ret;
        };
        wrapped[SEARCH_CAPTURE] = true;
        layer.handle = wrapped;
    }
}

/**
 * Does the host's own app answer this path and method with a route of its own (a literal path, in this stack or a
 * router nested in it)? Then the route is the host's: the facade steps aside for GET, HEAD and QUERY alike. A wildcard
 * or parameter route (an SPA fallback, `/.well-known/:file`) is not a claim on the search path.
 */
function searchRouteOwned(stack, path, method, skip = null, seen = new Map()) {
    if (!Array.isArray(stack)) return false;
    const want = String(path).replace(/\/+$/, '').toLowerCase() || '/';
    const paths = seen.get(stack) || new Set();
    if (paths.has(want)) return false;
    paths.add(want);
    seen.set(stack, paths);
    for (const layer of stack) {
        if (!layer || layer.handle === skip) continue;
        const route = layer.route;
        if (route) {
            const literal = [].concat(route.path).filter((p) => typeof p === 'string')
                .some((p) => (p.replace(/\/+$/, '').toLowerCase() || '/') === want);
            if (!literal) continue;
            const handles = typeof route._handles_method === 'function' ? route._handles_method(method)
                : typeof route._handlesMethod === 'function' ? route._handlesMethod(method) : false;
            if (handles) return true;
            continue;
        }
        const inner = layer.handle && Array.isArray(layer.handle.stack) ? layer.handle.stack : null;
        if (!inner || typeof layer.match !== 'function') continue;
        let matched = false;
        try { matched = layer.match(want); } catch { matched = false; }
        if (!matched) continue;
        const prefix = typeof layer.path === 'string' ? layer.path.replace(/\/+$/, '') : '';
        let rest = want.slice(prefix.length) || '/';
        if (!rest.startsWith('/')) rest = '/' + rest;
        if (searchRouteOwned(inner, rest, method, skip, seen)) return true;
    }
    return false;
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
                // A parser before this layer turned the body into an object, so its own bytes are gone. Its size is
                // known only from the capture above, or exactly from a Content-Length without Content-Encoding (or
                // when there was no body at all). Anything else (chunked or compressed, read by a parser this layer
                // never saw) cannot be held to 64 KiB, so it is refused rather than trusted.
                const framed = req.headers && (req.headers['transfer-encoding'] != null || (declaredLength != null && String(declaredLength).trim() !== '' && String(declaredLength).trim() !== '0'));
                const exact = !hasEncoding && declaredLength != null && String(declaredLength).trim() !== '';
                if (typeof captured !== 'number' && framed && !exact) throw searchHttpError(411, 'search query body length cannot be checked');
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

/** The subject the host's own auth middleware verified (as agent-limits reads it), or null: a header is only a claim. */
function searchVerifiedSubject(req) {
    const subject = (req.viewer && req.viewer.subject) || (req.actor && (req.actor.subject || req.actor.sub));
    return subject ? String(subject) : null;
}

/**
 * The person's own Network access token to pass on to Search, which verifies it (Bearer or the `ov_token` session
 * cookie, the two ways Search itself accepts a person). Nothing else from the caller's cookies is ever passed on.
 */
function searchPersonAuthorization(req) {
    const h = req.headers || {};
    if (h.authorization) return String(h.authorization);
    for (const part of String(h.cookie || '').split(';')) {
        const at = part.indexOf('=');
        if (at < 0 || part.slice(0, at).trim() !== 'ov_token') continue;
        let value = part.slice(at + 1).trim();
        try { value = decodeURIComponent(value); } catch { /* the raw value */ }
        if (value && !/[\s\r\n]/.test(value)) return `Bearer ${value}`;
    }
    return null;
}

function createSearchLimiter({ now = () => Date.now() } = {}) {
    const hits = new Map();
    const MINUTE = 60 * 1000, HOUR = 60 * MINUTE;
    return function check(req) {
        // Only an identity the host verified leaves the anonymous budget; an Authorization or Cookie header
        // alone is a claim anyone can send, so it is metered like any other anonymous caller.
        if (searchVerifiedSubject(req)) return null;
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
 * source's canonical URL (or the Markdown twin the result names) and score; anonymous callers get only what the fabric
 * returns anonymously (the person's own token, Bearer or the ov_token session cookie, is forwarded so the fabric verifies
 * it and keeps that person's rules; until the host has verified an identity the anonymous rate budget applies). Answers are never publicly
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
        if (err && err.status === 411) return markdown(411, '# Search request length unknown\n\nThe QUERY body was read before search could check its size. Send it with a Content-Length and no Content-Encoding.\n');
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
    // The caller's own person token (Bearer, or the ov_token session cookie a cookie-signed-in visitor carries) goes on
    // to Search, which verifies it and applies that person's rules; without one the request is anonymous upstream.
    const personAuth = searchPersonAuthorization(req);
    if (personAuth) outHeaders.Authorization = personAuth;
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
    const shown = results.slice(0, limit);
    // One passage whose person said no to AI training makes the whole answer say no, in its header too. noTraining adds
    // noai, noimageai beside an X-Robots-Tag the site set before (a noindex stays), as the twins do.
    if (shown.some(searchResultNoTrain)) {
        res.setHeader('Content-Signal', NO_TRAIN_SIGNAL);
        noTraining(res);
    }
    return markdown(200, searchMarkdown(q, shown, answer, { scopes }));
}

/**
 * One address with two answers says so to every cache (Ask 39): Vary gets Accept when the headers go out, so a page the
 * site's own route answers (Tools, Video and Help sent their HTML without it on 12-23) carries it too, whatever that route
 * set or passed to writeHead. `Vary: *` is left alone.
 */
const VARY_ACCEPT = Symbol('ovVaryAccept');
function varyAccept(res) {
    if (res.headersSent || res[VARY_ACCEPT]) return;
    res[VARY_ACCEPT] = true;
    const join = (value) => {
        const parts = String(value == null ? '' : value).split(',').map((v) => v.trim()).filter(Boolean);
        return parts.includes('*') || parts.some((v) => v.toLowerCase() === 'accept') ? parts.join(', ') : [...parts, 'Accept'].join(', ');
    };
    const isVary = (name) => String(name).toLowerCase() === 'vary';
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
        const at = args.findIndex((a, i) => i > 0 && a && typeof a === 'object');
        const given = at > 0 ? args[at] : null;
        // The route's headers are its own: a frozen or shared object, or an array it reuses, is copied, never changed.
        if (Array.isArray(given) && given.length && Array.isArray(given[0])) {
            // [[name, value], …]: Node takes these as they are only while nothing was set before, so Vary goes in here
            // (a setHeader would make that same writeHead throw; it did, a 500, with x-powered-by off).
            const last = given.map((p) => isVary(p && p[0])).lastIndexOf(true);
            args[at] = last < 0 ? [...given, ['Vary', join(this.getHeader('Vary'))]]
                : given.map((p, i) => (i === last ? [p[0], join(given.filter((q) => isVary(q && q[0])).map((q) => q[1]).join(', '))] : p));
        } else if (Array.isArray(given) && given.some((v, i) => i % 2 === 0 && isVary(v))) {
            // [name, value, …]: Node drops what was set before for each name it lists, so a Vary here is the whole Vary.
            const names = given.map((v, i) => i % 2 === 0 && isVary(v));
            const last = names.lastIndexOf(true);
            const all = join(given.filter((_, i) => names[i - 1]).join(', '));
            args[at] = given.map((v, i) => (i === last + 1 ? all : v));
        } else if (given && !Array.isArray(given) && Object.keys(given).some(isVary)) {
            const key = Object.keys(given).find(isVary);
            args[at] = { ...given, [key]: join(given[key]) };
        } else if (!this.headersSent) this.setHeader('Vary', join(this.getHeader('Vary')));
        return writeHead.apply(this, args);
    };
}

/** The /docs/agents page as a whole Frame page (Kit rows), or null for a site with no API. */
function agentDocsPage(manifest, descriptor) {
    const doc = require('./agent-hospitality').agentDocs(manifest);
    if (!doc) return null;
    const kit = require('./kit');
    const body = `<main class="ovk-page">${kit.pageHead({ icon: 'robot', title: doc.title, lede: doc.lede })}`
        + doc.sections.map((s) => kit.section({ title: s.title, body: kit.list(s.rows.map((r) => kit.row(r))) })).join('') + '</main>';
    const html = require('./shell').page({
        name: manifest.name || 'OpenVibe', service: descriptor.id, title: `${doc.title} · ${manifest.name || 'OpenVibe'}`, description: doc.lede,
        canonical: new URL(require('./agent-hospitality').DOCS_PATH, manifest.home).href,
        head: `<link rel="stylesheet" href="${esc(require('./serve').url('kit.css'))}">`, body,
    });
    return { html, title: `${doc.title} · ${manifest.name || 'OpenVibe'}` };
}

/**
 * Mount before public HTML routes. render(path, { query }) returns { html, title?, updated? }, { status: 401 | 403 } or null; it must use the same public
 * snapshot renderer as HTML and must never return personalised content. A path render does not know gets its twin from the page
 * itself (publicPage above); `auto: false` turns that off. Without `render`, what the site answers itself comes first (answersItself).
 * `search` configures the per-site /.well-known/search facade (defaults to SEARCH_INTERNAL_URL/OV_SEARCH_INTERNAL_URL, scoped to
 * this site's host; pass { crossSite: true } for Network/Search hosts or false to turn the route off). A site's own route for
 * /.well-known/search (a literal path, before or after this mount) keeps the methods it declares; the facade answers the rest.
 * `aiTraining` is openvibe-sdk/ai-training's reader: a page that render() returns with `authors` (Network user ids) says no to AI training
 * when any author turned it off or cannot be read (authorsMayTrain). A page that names no `authors` is not asked about.
 */
function mount(app, { descriptor = {}, render, auto = true, search = null, classifyTwin, aiTraining = null } = {}) {
    if (aiTraining != null && typeof aiTraining.filter !== 'function') throw new TypeError('agentLayer.mount: aiTraining must be an openvibe-sdk/ai-training reader');
    const manifest = agentManifest(descriptor, search === false ? { search: false } : {});
    const searchLimiter = createSearchLimiter();
    // Every twin ends with what an agent can do here and where to go next (4.462.0); `forAgents: false` leaves it off.
    const agents = descriptor.forAgents === false ? null : { ...descriptor, home: manifest.home };
    const mcpCard = JSON.stringify(require('./agent-hospitality').mcpCard({ ...descriptor, home: manifest.home }));
    // /docs/agents on a site with an API (Ask 39); the site's own literal route for it wins, as for /.well-known/search.
    const DOCS = require('./agent-hospitality').DOCS_PATH;
    let docsPage;
    const docsFor = (req, path) => {
        if (path.replace(/\/+$/, '') !== DOCS || descriptor.forAgents === false) return null;
        if (docsPage === undefined) docsPage = agentDocsPage(manifest, descriptor);
        if (!docsPage) return null;
        const owned = (stack, at) => searchRouteOwned(stack, at, req.method, layer);
        if (owned(searchStackOf(app), DOCS)) return null;
        const top = req.app && !req.app.parent ? searchStackOf(req.app) : null;
        let full = DOCS;
        try { full = new URL(req.originalUrl || req.url, 'https://agent.invalid').pathname.replace(/\.md$/, ''); } catch { /* the local path */ }
        return top && top !== searchStackOf(app) && owned(top, full) ? null : docsPage;
    };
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
    // The body with its tag, or a 304 for a reader who has this one already. `also` is what the answer says beside its body (an
    // HTML page's own Content-Signal): a page whose signal changed is not confirmed with a 304 for the copy read before.
    const tagged = (req, res, kind, body, also = '') => {
        const tag = `W/"${kind}-${crypto.createHash('sha1').update(body).update(also ? `\n${also}` : '').digest('base64url').slice(0, 22)}"`;
        res.setHeader('ETag', tag);
        if (String(req.headers['if-none-match'] || '').split(/,\s*/).some((t) => t === tag || t === '*')) { res.statusCode = 304; res.removeHeader('Content-Type'); return res.end(); }
        return res.end(req.method === 'HEAD' ? undefined : body);
    };
    const send = (req, res, body, { negotiated, canonical, page }) => {
        // The page itself is the one to index: a twin says so, or search engines count it as a duplicate.
        if (canonical) res.setHeader('Link', [res.getHeader('Link'), `<${canonical.replace(/[<>"\r\n]/g, encodeURIComponent)}>; rel="canonical"`].filter(Boolean).join(', '));
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Vary', [...new Set(String(res.getHeader('Vary') || '').split(/,\s*/).concat('Accept').filter(Boolean))].join(', '));
        // One address with two answers is kept out of shared caches: Cloudflare does not key on Accept.
        res.setHeader('Cache-Control', negotiated ? 'private, max-age=300' : 'public, max-age=300');
        res.setHeader('X-Markdown-Tokens', String(estimateTokens(afterFrontmatter(body))));
        res.setHeader('Content-Signal', signalFor(page));
        // A page that keeps itself out of search indexes keeps its copy out too (render() pages; publicPage makes no copy of one).
        if (page && saysNoIndex(page.html)) {
            const had = [].concat(res.getHeader('X-Robots-Tag') ?? []).map(String).filter(Boolean);
            // A value scoped to one crawler ("googlebot: noindex") stays, and every other crawler is told too.
            if (!had.some((v) => !/^\s*[a-z0-9_-]+\s*:/i.test(v) && NOINDEX.test(v))) res.setHeader('X-Robots-Tag', had.length ? [...had, 'noindex'] : 'noindex');
        }
        if (!mayTrain(page)) noTraining(res);
        return tagged(req, res, 'md', body);
    };
    if (search !== false) {
        const searchCfg = search && typeof search === 'object' ? search : {};
        // Body parsers can sit in this stack, in a router nested in it, or in the app this router is mounted on
        // (which is only known once a request comes through): each stack is walked again whenever it has grown.
        const walked = new WeakMap();
        const capture = (stack) => {
            if (!stack || walked.get(stack) === stack.length) return;
            walked.set(stack, stack.length);
            wrapSearchBodyParsers(stack);
        };
        capture(searchStackOf(app));
        const facade = (req, res, next) => {
            capture(searchStackOf(app));
            for (let at = req.app, hops = 0; at && hops < 8; at = at.parent, hops += 1) capture(searchStackOf(at));
            if (!['GET', 'HEAD', 'QUERY'].includes(req.method)) return next();
            let url;
            try { url = new URL(req.url, 'https://agent.invalid'); } catch { return next(); }
            if (url.pathname !== '/.well-known/search') return next();
            if (typeof search === 'function') return Promise.resolve(search(req, res, url, next)).catch(next);
            // The host's own /.well-known/search route (here or on the app above) owns the path for this method.
            if (searchRouteOwned(searchStackOf(app), url.pathname, req.method, facade)) return next();
            const top = req.app && !req.app.parent ? searchStackOf(req.app) : null;
            if (top && top !== searchStackOf(app)) {
                let full = url.pathname;
                try { full = new URL(req.originalUrl || req.url, 'https://agent.invalid').pathname; } catch { /* the local path */ }
                if (searchRouteOwned(top, full, req.method, facade)) return next();
            }
            return handleSearch(req, res, url, { manifest, descriptor, cfg: searchCfg, base: searchCfg.url || searchCfg.searchUrl, limiter: searchLimiter }).catch(next);
        };
        facade[SEARCH_CAPTURE] = true;
        app.use(facade);
    }
    const layer = (req, res, next) => {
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
        const docs = read ? docsFor(req, path) : null;
        // Whatever answers a page that has a Markdown form, its HTML says the answer depends on Accept.
        if (read && !named && mayHaveTwin(path) && (render || auto || docs)) varyAccept(res);
        if (!docs && !render && (!(auto && isTwin) || req.headers['x-ov-twin'] || !mayHaveTwin(path))) return next();
        const notFound = (status = 404) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            return res.end(req.method === 'HEAD' ? undefined : status === 410 ? '# Gone\n' : '# Not found\n');
        };
        const refused = (status) => {
            if (!named) return next();   // by Accept alone the site's own refusal is the answer
            res.statusCode = status;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            return res.end(req.method === 'HEAD' ? undefined : status === 401 ? '# Sign-in needed\n\nThis page is not public.\n' : '# Not allowed\n\nThis page is not public.\n');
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
            // `host` is the name the reader asked for: a service that answers for more than one site (openvibe.chat and
            // openvibe.party) renders the twin of the site that was asked for.
            let page = docs || (render ? await render(path, { query: url.searchParams, host: String(req.headers.host || req.hostname || '').toLowerCase() }) : null);
            // The renderer can report a refusal directly, even with auto off. Never convert its error page.
            if (page && (page.status === 401 || page.status === 403)) return refused(page.status);
            // A page that names its authors (render() → { authors: ['usr_…'] }) says no when any of them turned AI training off.
            // Named is named also when it comes from the page's class (a getter) or prototype, not only from its own fields.
            if (page && typeof page === 'object' && 'authors' in page) {
                const may = await authorsMayTrain(aiTraining, page.authors);
                if (closed()) return;
                if (!may) page = { ...page, train: false };
            }
            // HTML that says noai already (shell.page({ train: false })) makes the twin and the header say no too.
            // So does a route that called noTraining(res) before it rendered: the header it set is the person's word too.
            if (page && mayTrain(page) && saysNoAi(page.html, res.getHeader('X-Robots-Tag'))) page = { ...page, train: false };
            // The site's own Content-Signal for this page: render()'s `signal` and a header a route set before the layer, read
            // now (after render), merged into one value the header and the frontmatter both say.
            const sited = (p) => {
                const given = [];
                if (hasSignal(p)) given.push(p.signal);
                const preset = res.getHeader('Content-Signal');
                if (preset !== undefined) given.push(preset);
                return given.length ? { ...p, signal: contentSignal(given, mayTrain(p)) } : p;
            };
            if (page) page = sited(page);
            if (!docs && !render && await answersItself(req, named)) return next();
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
                if (own.refused) return refused(own.status);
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
                const ownPage = sited({ html: own.html, canonical, updated: own.updated, agents, ...(own.train === false ? { train: false } : {}),
                    ...(hasSignal(own) ? { signal: own.signal } : {}) });
                return send(req, res, markdownTwin(ownPage), { negotiated: !named || !own.kept, canonical, page: ownPage });
            }
            if (isTwin && !allowTwin(res, path)) return;
            const links = linkHeaderTags(path + url.search, manifest.llms || '/llms.txt');
            res.setHeader('Link', [res.getHeader('Link'), links.header].filter(Boolean).join(', '));
            if (isTwin) return send(req, res, markdownTwin({ ...page, canonical, agents }), { negotiated: !named, canonical, page });
            res.setHeader('Vary', [res.getHeader('Vary'), 'Accept'].filter(Boolean).join(', '));
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            if (!mayTrain(page)) noTraining(res);
            const signal = hasSignal(page) ? signalFor(page) : '';
            if (signal) res.setHeader('Content-Signal', signal);
            const html = mayTrain(page) ? page.html : noTrainingMeta(page.html);
            const body = html.replace(/<link\b(?=[^>]*\brel=["'](?:alternate|describedby)["'])(?=[^>]*(?:text\/markdown|rel=["']describedby["']))[^>]*>/gi, '').replace(/<\/head>/i, links.head + '\n</head>');
            return tagged(req, res, 'html', body, signal);   // 4.371.0: without a tag a crawler fetched the whole page again on every visit
        }).catch(error => { if (!closed()) next(error); });
    };
    app.use(layer);
}

module.exports = { mount, publicPage, answersItself, agentManifest, markdownTwin, searchMarkdown, linkHeaderTags, twinUrl, mayHaveTwin, estimateTokens, SIGNAL, NO_TRAIN_SIGNAL, UNREADABLE_SIGNAL, contentSignal, noTraining, noTrainingMeta, saysNoAi, saysNoIndex, authorsMayTrain };
