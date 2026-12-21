'use strict';
/**
 * The estate's own Agent Readiness checker (plan-agent-web-1220 item 01, the Shared test-helper half):
 * the host×item matrix the Network checker route will run per domain, mirroring the requests Cloudflare
 * Diagnostics makes — file presence, Markdown negotiation, the 404 probe, http→https, trailing slash,
 * utm tolerance, and MCP initialize/tools-list when (and only when) a host advertises MCP. Tools are
 * never invoked. Fetch is injected, so a site's own suite can run this against its stand-in host and
 * fail when a file goes missing, exactly as the estate checker will flag it per domain. Caller supplies
 * an explicitly authorized host and a redirect-manual transport. Separate trusted HTTPS origins
 * must be configured by the caller, never derived from advertised URLs. Only metadata is read.
 *
 *   const { checkHost } = require('openvibe-shared/agent-check');
 *   const report = await checkHost('example.com', { fetch: authorizedFetch, approvedOrigins: [] });
 *   // { host, rows: [{ item, ok, detail }], missing: [...items], score: { passed, total } }
 *
 * A row is ok only on positive evidence; a fetch that throws or answers unexpectedly is a failed row
 * with the reason in `detail`, never a crash — the matrix reports hosts as they are.
 */

// The same HTML parser the Shared Markdown producer uses; shell text (nav, scripts, dialogs)
// is not proof that an unauthenticated visitor saw the actual public page.
const { parseHTML } = require('linkedom');
const { SaxesParser } = require('saxes');

const FILES = [
    { item: 'robots', path: '/robots.txt' },
    { item: 'sitemap', path: '/sitemap.xml' },
    { item: 'llms', path: '/llms.txt' },
    { item: 'agent-json', path: '/.well-known/agent.json' },
];

const PROBE_PATH = '/agent-readiness-probe-404-not-a-page';

function headerOf(res, name) {
    const h = res && res.headers;
    if (!h) return '';
    if (typeof h.get === 'function') return String(h.get(name) || '');
    const key = Object.keys(h).find((k) => k.toLowerCase() === name);
    return key ? String(h[key] || '') : '';
}

function row(item, ok, detail) {
    return { item, ok: !!ok, detail: String(detail || '') };
}


const PROTOCOL = '2025-03-26';
const MAX_BODY = 1024 * 1024;
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;

function cancelBody(res) {
    res?.body?.cancel?.().catch(() => {});
}

function mediaType(res) {
    return headerOf(res, 'content-type').split(';', 1)[0].trim().toLowerCase();
}

function publicUrl(value, relativeTo, protocol = 'https:') {
    if (!nonempty(value)) return null;
    try {
        const url = new URL(value, relativeTo);
        return url.protocol === protocol && url.host && !url.username && !url.password && !url.hash ? url : null;
    } catch { return null; }
}

async function limited(work, timeoutMs) {
    const controller = new AbortController();
    let alarm;
    try {
        return await Promise.race([work(controller.signal), new Promise((_, reject) => {
            alarm = setTimeout(() => {
                const err = new Error('request or response body timed out');
                reject(err);
                controller.abort(err);
            }, timeoutMs);
        })]);
    } finally { clearTimeout(alarm); }
}

function sseParser(wantId) {
    let data = [], line = '', afterCR = false;
    return (text) => {
        for (const c of text) {
            if (c === '\n' && afterCR) { afterCR = false; continue; }
            afterCR = c === '\r';
            if (c !== '\r' && c !== '\n') { line += c; continue; }
            if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
            else if (line === 'data') data.push('');
            else if (line === '' && data.length) {
                const event = matchingReply(data.join('\n'), wantId, true);
                data = [];
                if (event) return event;
            }
            line = '';
        }
        return null;
    };
}

async function readBody(res, signal, wantSseId) {
    const parse = wantSseId === undefined ? null : sseParser(wantSseId);
    if (!res.body || typeof res.body.getReader !== 'function') {
        const text = typeof res.text === 'function' ? String(await res.text()) : String(res.body || '');
        if (Buffer.byteLength(text) > MAX_BODY) throw new Error('response body is too large');
        return parse ? parse(text) : text;
    }
    const reader = res.body.getReader();
    const cancel = () => { reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    const decoder = new TextDecoder();
    let bytes = 0, text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                const last = decoder.decode();
                return parse ? parse(last) : text + last;
            }
            bytes += value.byteLength;
            if (bytes > MAX_BODY) throw new Error('response body is too large');
            const input = decoder.decode(value, { stream: true });
            if (parse) {
                const reply = parse(input);
                if (reply) return reply;
            } else text += input;
        }
    } finally {
        signal.removeEventListener('abort', cancel);
        cancel();
        reader.releaseLock();
    }
}

function matchingReply(text, id, batches = false) {
    try {
        const data = JSON.parse(text);
        const messages = batches && Array.isArray(data) ? data : [data];
        // A server request can reuse our numeric id; it is not the answer. This read-only
        // check does not issue any additional requests because of messages in the stream.
        return messages.find((message) => object(message) && message.jsonrpc === '2.0'
            && message.id === id && !Object.hasOwn(message, 'method')
            && (Object.hasOwn(message, 'result') !== Object.hasOwn(message, 'error'))) || null;
    } catch { return null; }
}

function validResult(reply) {
    return !!reply && reply.jsonrpc === '2.0' && !Object.hasOwn(reply, 'error') && object(reply.result);
}

function validInit(result) {
    if (!object(result) || result.protocolVersion !== PROTOCOL || !object(result.serverInfo)
        || !nonempty(result.serverInfo.name) || !nonempty(result.serverInfo.version) || !object(result.capabilities)) return false;
    return !Object.hasOwn(result.capabilities, 'tools') || (object(result.capabilities.tools)
        && (!Object.hasOwn(result.capabilities.tools, 'listChanged') || typeof result.capabilities.tools.listChanged === 'boolean'));
}

function validTool(tool) {
    return object(tool) && nonempty(tool.name) && (!Object.hasOwn(tool, 'description') || typeof tool.description === 'string')
        && object(tool.inputSchema) && tool.inputSchema.type === 'object'
        && (!Object.hasOwn(tool.inputSchema, 'properties') || object(tool.inputSchema.properties))
        && (!Object.hasOwn(tool.inputSchema, 'required') || (Array.isArray(tool.inputSchema.required)
            && tool.inputSchema.required.every(nonempty)));
}

const AUTH_PAGE = /^(?:(?:please )?(?:sign[ -]?in|log[ -]?in)(?=$|\s+to\b|\s*[.|·—–:])|authentication required\b|access denied\b)/i;
const STATUS_PAGE = /^(?:(?:(?:this|the|our) (?:site|service|page) is |we(?: are|'re|’re) )?(?:(?:under|scheduled|site)\s+)?maintenance\b|(?:we(?:'|’)ll be |be )right back\b|(?:(?:(?:this|the|our) )?(?:service|site|page)(?: is)? )?(?:temporarily )?unavailable\b|(?:page )?not found\b)/i;
const temporary = (text) => AUTH_PAGE.test(text) || STATUS_PAGE.test(text);
const NOINDEX = /(?:^|[\s,;:])(?:noindex|none)(?=$|[\s,;])/i;
const textOf = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const relIsCanonical = (value) => String(value || '').toLowerCase().split(/\s+/).includes('canonical');
const isRoot = (value, origin) => publicUrl(value, origin)?.href === origin + '/';

function headerCanonicals(res) {
    return Array.from(headerOf(res, 'link').matchAll(/<([^>]*)>((?:;[^,<]*)*)/g))
        .filter(([, , params]) => {
            const rel = /(?:^|;)\s*rel\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(params);
            return relIsCanonical(rel?.[1] ?? rel?.[2]);
        }).map(([, href]) => href);
}

function homeEvidence(res, text, origin) {
    if (res.status !== 200 || !['text/html', 'application/xhtml+xml'].includes(mediaType(res))) return null;
    try {
        const { document } = parseHTML(text);
        const canonicals = [...headerCanonicals(res), ...Array.from(document.head.querySelectorAll('link[rel]'))
            .filter((link) => relIsCanonical(link.getAttribute('rel'))).map((link) => link.getAttribute('href'))];
        if (!canonicals.length || !canonicals.every((url) => isRoot(url, origin))) return null;
        const robots = [headerOf(res, 'x-robots-tag'), ...Array.from(document.head.querySelectorAll('meta[name]'))
            .filter((meta) => /^(robots|googlebot|bingbot)$/i.test(meta.getAttribute('name'))).map((meta) => meta.getAttribute('content'))];
        if (robots.some((v) => NOINDEX.test(v))) return null;
        for (const node of document.body.querySelectorAll('nav,footer,script,style,template,dialog,[hidden],[aria-hidden="true"]')) node.remove();
        const main = document.body.querySelector('main,[role="main"]') || document.body;
        const title = textOf(document.title);
        const heading = textOf(main.querySelector('h1')?.textContent);
        const body = textOf(main.textContent);
        if (!title || !body || temporary(title) || temporary(heading)
            || temporary(textOf(main.querySelector('p')?.textContent))) return null;
        return { title, heading, body };
    } catch { return null; }
}

function markdownDocument(text) {
    if (!nonempty(text)) return null;
    let body = text.trim(), metadata = '';
    const front = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n/.exec(body);
    if (front) { metadata = front[1]; body = body.slice(front[0].length).trimStart(); }
    const heading = /^ {0,3}#(?!#)[ \t]+(\S[^\r\n]*)/.exec(body);
    if (!heading) return null;
    const title = heading[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
    if (!title || temporary(title)) return null;
    const content = body.slice(heading[0].length).trim();
    const intro = content.split(/\r?\n/, 1)[0].replace(/^>\s*/, '');
    if (temporary(intro)) return null;
    return { title, metadata, content };
}

function llmsEvidence(body) {
    const doc = markdownDocument(body);
    if (!doc) return false;
    // The published map contains a site description or a real list of resources, not just a heading.
    return /^ {0,3}>[ \t]*\S/m.test(doc.content) ||
        /^ {0,3}[-*+][ \t]+\[[^\]\r\n]+\]\([^)\s][^)\r\n]*\)/m.test(doc.content);
}

function markdownEvidence(found, home, origin) {
    if (!home || found.error || found.res.status !== 200 || mediaType(found.res) !== 'text/markdown') return false;
    const doc = markdownDocument(found.text);
    if (!doc?.content) return false;
    const canonicals = headerCanonicals(found.res);
    for (const match of doc.metadata.matchAll(/^canonical:[ \t]*(.*?)\r?$/gmi)) {
        const value = match[1];
        if (value.startsWith('"')) {
            try { canonicals.push(JSON.parse(value)); } catch { return false; }
        } else canonicals.push(value.replace(/^'([^']*)'$/, '$1'));
    }
    if (!canonicals.every((url) => isRoot(url, origin))) return false;
    const normal = (value) => textOf(value.replace(/\\([!-/:-@[-\x60{-~])/g, '$1')).normalize('NFKC').toLowerCase();
    const titles = [home.title, home.heading, ...home.title.split(/\s+[|·—–]\s+/)].map(normal);
    return titles.includes(normal(doc.title));
}

const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

function sitemapEvidence(text) {
    let depth = 0, entry, inLocation = false, locations = 0, location = '';
    const parser = new SaxesParser({ xmlns: true });
    const invalid = () => { throw new Error('not a complete sitemap'); };
    parser.on('doctype', invalid); // Sitemap protocol needs no DTD; do not interpret custom definitions.
    parser.on('opentag', (tag) => {
        ++depth;
        if (depth === 1) {
            entry = tag.local === 'urlset' ? 'url' : tag.local === 'sitemapindex' ? 'sitemap' : null;
            if (!entry || tag.uri !== SITEMAP_NS) invalid();
        } else if (depth === 2) {
            if (tag.local !== entry || tag.uri !== SITEMAP_NS) invalid();
            locations = 0;
        } else if (depth === 3 && tag.local === 'loc' && tag.uri === SITEMAP_NS) {
            if (++locations !== 1) invalid();
            inLocation = true;
            location = '';
        } else if (inLocation) invalid();
    });
    const readText = (chars) => {
        if (inLocation) location += chars;
        else if (depth < 3 && chars.trim()) invalid();
    };
    parser.on('text', readText);
    parser.on('cdata', readText);
    parser.on('closetag', () => {
        if (inLocation) {
            const url = location.trim();
            if (!/^https?:\/\//i.test(url) || (!publicUrl(url) && !publicUrl(url, undefined, 'http:'))) invalid();
            inLocation = false;
        }
        if (depth === 2 && locations !== 1) invalid();
        --depth;
    });
    try { parser.write(text).close(); return !!entry; } catch { return false; }
}

function agentEvidence(res, body, origin) {
    const mime = mediaType(res);
    if (mime !== 'application/json' && !mime.endsWith('+json')) return false;
    try {
        const data = JSON.parse(body);
        if (!object(data) || !nonempty(data.name)) return false;
        const hasHome = Object.hasOwn(data, 'home');
        if (hasHome && !isRoot(data.home, origin)) return false;
        // Some first-party cards omit home, but still name an on-site entry point.
        return [data.api, data.openapi, data.docs, data.llms, data.sitemap, data.mcp?.url].some((value) => {
            const url = publicUrl(value, origin);
            return !!url && (hasHome || url.origin === origin);
        });
    } catch { return false; }
}


async function checkHost(host, { fetch: fetchImpl, mcp = true, approvedOrigins = [], timeoutMs = 8000 } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('agent-check: an explicit fetch implementation is required');
    const base = publicUrl('https://' + host + '/');
    if (typeof host !== 'string' || !base || base.pathname !== '/' || base.search || /[/?#\\\s]/.test(String(host))) throw new TypeError('agent-check: expected a host with optional port');
    if (!Array.isArray(approvedOrigins) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
        throw new TypeError('agent-check: expected approved HTTPS origins and a bounded timeout');
    }
    const own = base.origin;
    const trusted = new Set([own]);
    for (const approved of approvedOrigins) {
        const item = publicUrl(approved);
        if (!item || item.pathname !== '/' || item.search) throw new TypeError('agent-check: approvedOrigins must contain HTTPS origins (no path or query)');
        trusted.add(item.origin);
    }

    const request = (first, { method = 'GET', headers = {}, body, redirects = false, httpUpgrade = false, wantId, pinnedOrigin } = {}) =>
        limited(async (signal) => {
            let url = first;
            for (let hop = 0; hop <= 3; hop++) {
                const allowed = url.protocol === 'https:' && trusted.has(url.origin) && (!pinnedOrigin || pinnedOrigin === url.origin);
                const upgrade = httpUpgrade && hop === 0 && url.protocol === 'http:' && url.hostname === base.hostname;
                if (!allowed && !upgrade) throw new Error('destination is not independently approved; not contacted');
                const res = await fetchImpl(url.href, { method, headers, body, signal, redirect: 'manual', credentials: 'omit' });
                if (!res || !Number.isInteger(res.status) || res.redirected || (res.url && res.url !== url.href)) {
                    cancelBody(res);
                    throw new Error('transport did not return the requested response without redirects');
                }
                if (REDIRECT.has(res.status) && redirects) {
                    cancelBody(res);
                    const next = publicUrl(headerOf(res, 'location'), url);
                    if (method === 'POST' && res.status !== 307 && res.status !== 308) throw new Error('MCP redirect did not preserve POST');
                    if (!next || !trusted.has(next.origin) || (pinnedOrigin && pinnedOrigin !== next.origin)) {
                        throw new Error('redirect is not an independently approved HTTPS destination; not followed');
                    }
                    if (hop === 3) throw new Error('too many redirects');
                    url = next;
                    continue;
                }
                const mime = mediaType(res);
                if (wantId !== undefined && res.status === 200) {
                    if (mime === 'application/json') return { res, url, reply: matchingReply(await readBody(res, signal), wantId) };
                    if (mime === 'text/event-stream') return { res, url, reply: await readBody(res, signal, wantId) };
                    cancelBody(res);
                    return { res, url, reply: null };
                }
                const readsText = (res.status === 200 && method === 'GET') || (method === 'POST' && wantId === undefined && res.status === 202);
                if (!readsText) cancelBody(res);
                return { res, url, text: readsText ? await readBody(res, signal) : '' };
            }
        }, timeoutMs).catch((error) => ({ error }));

    const get = (path, headers, redirects) => request(new URL(path, base), { headers, redirects });
    const rows = [];
    const fileEvidence = (item, { error, res, text }) => {
        if (error) return { ok: false, detail: 'unreachable or unreadable: ' + error.message };
        if (res.status !== 200) return { ok: false, detail: 'answers ' + res.status };
        const body = text.trim();
        if (!body || mediaType(res) === 'text/html' || /^<!doctype|^<html[\s>]/i.test(body)) {
            return { ok: false, detail: 'answers 200 without the file itself' };
        }
        const valid = item === 'robots' ? /(^|\n)\s*(user-agent|allow|disallow|sitemap|host|crawl-delay)\s*:/i.test(body)
            : item === 'llms' ? llmsEvidence(body)
            : item === 'sitemap' ? sitemapEvidence(body)
            : agentEvidence(res, body, own);
        return valid ? { ok: true, detail: 'answers 200 with the file itself' } : { ok: false, detail: 'answers 200 with unexpected content' };
    };
    let llms;
    for (const f of FILES) {
        const found = await get(f.path);
        const ev = fileEvidence(f.item, found);
        if (f.item === 'llms' && ev.ok) llms = found.text.trim().replace(/\r\n/g, '\n');
        rows.push(row(f.item, ev.ok, f.path + ' ' + ev.detail));
    }

    const html = { accept: 'text/html' };
    const home = await get('/', html);
    const homePage = !home.error && homeEvidence(home.res, home.text, own);
    const md = await get('/', { accept: 'text/markdown' });
    const mdOk = markdownEvidence(md, homePage, own);
    rows.push(row('markdown', mdOk, mdOk ? 'home negotiates a non-empty Markdown twin' :
        'expected a non-empty Markdown twin from the canonical home' + (md.error ? ': ' + md.error.message : ' (HTTP ' + md.res.status + ')')));

    const probe = await get(PROBE_PATH);
    const notFound = !probe.error && probe.res.status === 404;
    rows.push(row('not-found', notFound, notFound ? 'unknown path answers 404' :
        'unknown path did not answer 404' + (probe.error ? ': ' + probe.error.message : ' (HTTP ' + probe.res.status + ')')));

    const http = new URL('http://' + host + '/');
    const upgrade = await request(http, { httpUpgrade: true });
    const redirectsTo = (found, canonical) => !found.error && REDIRECT.has(found.res.status)
        && publicUrl(headerOf(found.res, 'location'), found.url)?.href === canonical;
    const upgraded = !!homePage && redirectsTo(upgrade, base.href);
    rows.push(row('https', upgraded, upgraded ? 'HTTP redirects to the verified HTTPS home' : 'HTTP did not redirect to the verified HTTPS home'));

    const slash = await get('/llms.txt/');
    const slashOk = !!llms && (redirectsTo(slash, new URL('/llms.txt', base).href)
        || (fileEvidence('llms', slash).ok && slash.text.trim().replace(/\r\n/g, '\n') === llms));
    rows.push(row('trailing-slash', slashOk, slashOk ? 'slash variant reaches the verified llms.txt'
        : 'slash variant does not represent the verified canonical llms.txt'));

    const utm = await get('/?utm_source=agent-check', html);
    const utmPage = !utm.error && homeEvidence(utm.res, utm.text, own);
    const utmOk = !!homePage && (redirectsTo(utm, base.href) || (utmPage && utmPage.title === homePage.title
        && (utmPage.body === homePage.body || (homePage.heading && utmPage.heading === homePage.heading))));
    rows.push(row('utm', utmOk, utmOk ? 'tracking parameters represent the canonical home' :
        'tracking parameters do not represent the verified canonical home'));

    if (mcp) {
        const card = await get('/.well-known/mcp.json', { accept: 'application/json' }, true);
        const failedMcp = (detail) => {
            rows.push(row('mcp', false, detail));
            rows.push(row('mcp-tools', false, 'tools/list not probed: MCP handshake incomplete'));
        };
        if (card.error) failedMcp('discovery card unavailable: ' + card.error.message);
        else if (card.res.status === 404 && card.url.href === new URL('/.well-known/mcp.json', base).href) {
            rows.push(row('mcp', true, 'MCP not advertised; nothing to probe'));
        } else if (card.res.status !== 200) failedMcp('discovery card answered HTTP ' + card.res.status);
        else {
            let endpoint;
            try {
                const mime = mediaType(card.res);
                if (mime !== 'application/json' && !mime.endsWith('+json')) throw new Error('wrong discovery type');
                const data = JSON.parse(card.text);
                const first = Array.isArray(data?.servers) ? data.servers[0] : data;
                endpoint = publicUrl(first?.url || first?.endpoint || (!Array.isArray(data?.servers) && data?.mcp?.url), card.url);
            } catch { /* report an invalid endpoint */ }
            if (!endpoint || !trusted.has(endpoint.origin)) failedMcp('discovery names no independently approved HTTPS endpoint; not probed');
            else {
                const rpc = (url, id, method, params, session, pinnedOrigin) => request(url, {
                    method: 'POST', redirects: true, wantId: id, pinnedOrigin,
                    body: JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, params }),
                    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
                        ...(pinnedOrigin ? { 'MCP-Protocol-Version': PROTOCOL } : {}), ...(session ? { 'Mcp-Session-Id': session } : {}) },
                });
                const init = await rpc(endpoint, 1, 'initialize', {
                    protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'openvibe-agent-check', version: '1' },
                });
                if (init.error) failedMcp('initialize unavailable: ' + init.error.message);
                else if (!validResult(init.reply) || !validInit(init.reply.result)) {
                    failedMcp('initialize lacks a matching, supported result with valid serverInfo and capabilities (HTTP ' + init.res.status + ')');
                } else {
                    const session = headerOf(init.res, 'mcp-session-id');
                    const note = await rpc(init.url, undefined, 'notifications/initialized', {}, session, init.url.origin);
                    if (note.error || note.res.status !== 202 || note.text !== '' || ['text/html', 'application/xhtml+xml'].includes(mediaType(note.res))) {
                        failedMcp('initialized notification requires an empty HTTP 202 acknowledgment' +
                            (note.error ? ': ' + note.error.message : ' (HTTP ' + note.res.status + ')'));
                    } else {
                        rows.push(row('mcp', true, 'initialize negotiated a supported result and its notification was accepted'));
                        if (!Object.hasOwn(init.reply.result.capabilities, 'tools')) {
                            rows.push(row('mcp-tools', false, 'tools not advertised in negotiated capabilities; nothing invoked'));
                        } else {
                            const list = await rpc(init.url, 2, 'tools/list', {}, session, init.url.origin);
                            const result = validResult(list.reply) ? list.reply.result : null;
                            const ok = !!result && Array.isArray(result.tools) && result.tools.every(validTool)
                                && (!Object.hasOwn(result, 'nextCursor') || nonempty(result.nextCursor));
                            rows.push(row('mcp-tools', ok, ok ? result.tools.length + ' valid tools listed, none invoked' :
                                ('tools/list did not return valid tool descriptors' + (list.error ? ': ' + list.error.message : ' (HTTP ' + list.res.status + ')'))));
                        }
                    }
                }
            }
        }
    }

    const missing = rows.filter((item) => !item.ok).map((item) => item.item);
    return { host, rows, missing, score: { passed: rows.length - missing.length, total: rows.length } };
}

module.exports = { checkHost, FILES, PROBE_PATH };
