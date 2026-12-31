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
 * A run over many hosts asks each MCP server once (the shared Network server allows 60 requests a minute):
 *   const reports = await checkHosts(hosts, { fetch: authorizedFetch, approvedOrigins: [NETWORK] });
 *   // or, running hosts yourself: one `mcpProbes: new Map()` passed to every checkHost of the run
 *
 * A row is ok only on positive evidence; a fetch that throws or answers unexpectedly is a failed row
 * with the reason in `detail`, never a crash — the matrix reports hosts as they are.
 */

// The same HTML parser the Shared Markdown producer uses; shell text (nav, scripts, dialogs)
// is not proof that an unauthenticated visitor saw the actual public page.
const { parseHTML } = require('linkedom');
const { SaxesParser } = require('saxes');
// The very cut seo.headTags makes to a long <title>.
const { clip } = require('./seo');

const FILES = [
    { item: 'robots', path: '/robots.txt' },
    // The sitemap protocol allows 50 MB uncompressed; a large site's sitemap is not a failure.
    { item: 'sitemap', path: '/sitemap.xml', maxBody: 50 * 1024 * 1024 },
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

// Complete SSE events, in order; an event still open at EOF is dropped, as the SSE format says.
function sseParser() {
    let data = [], line = '', afterCR = false;
    return (text) => {
        const events = [];
        for (const c of text) {
            if (c === '\n' && afterCR) { afterCR = false; continue; }
            afterCR = c === '\r';
            if (c !== '\r' && c !== '\n') { line += c; continue; }
            if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
            else if (line === 'data') data.push('');
            else if (line === '' && data.length) {
                events.push(data.join('\n'));
                data = [];
            }
            line = '';
        }
        return events;
    };
}

// A server may ping while it works, and may hold its reply until the ping is answered (MCP basic/utilities/ping).
const MAX_PINGS = 16;
const isPing = (message) => object(message) && message.jsonrpc === '2.0' && message.method === 'ping'
    && (typeof message.id === 'string' || Number.isInteger(message.id))
    && !Object.hasOwn(message, 'result') && !Object.hasOwn(message, 'error');

// sse = { id, answerPing }: reads events until the response to `id`, answering each ping on the way.
async function readBody(res, signal, sse, maxBody = MAX_BODY) {
    const parse = sse ? sseParser() : null;
    let pings = 0;
    const take = async (events) => {
        for (const event of events) {
            let messages;
            try {
                const data = JSON.parse(event);
                messages = Array.isArray(data) ? data : [data];
            } catch { continue; }
            for (const message of messages) {
                if (isPing(message) && pings++ < MAX_PINGS) await sse.answerPing(message.id);
            }
            const reply = replyIn(messages, sse.id);
            if (reply) return reply;
        }
        return null;
    };
    if (!res.body || typeof res.body.getReader !== 'function') {
        const text = typeof res.text === 'function' ? String(await res.text()) : String(res.body || '');
        if (Buffer.byteLength(text) > maxBody) throw new Error('response body is too large');
        return parse ? take(parse(text)) : text;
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
                return parse ? take(parse(last)) : text + last;
            }
            bytes += value.byteLength;
            if (bytes > maxBody) throw new Error('response body is too large');
            const input = decoder.decode(value, { stream: true });
            if (parse) {
                const reply = await take(parse(input));
                if (reply) return reply;
            } else text += input;
        }
    } finally {
        signal.removeEventListener('abort', cancel);
        cancel();
        reader.releaseLock();
    }
}

// A server request can reuse our numeric id; it is not the answer. Pings are the only server
// requests answered (with an empty result); nothing else in the stream causes a request.
function replyIn(messages, id) {
    return messages.find((message) => object(message) && message.jsonrpc === '2.0'
        && message.id === id && !Object.hasOwn(message, 'method')
        && (Object.hasOwn(message, 'result') !== Object.hasOwn(message, 'error'))) || null;
}

function matchingReply(text, id) {
    try { return replyIn([JSON.parse(text)], id); } catch { return null; }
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

// A prompt to sign in ("Sign in to write") may open a public home beside its content; a refusal never does.
const SIGN_IN_PROMPT = /^(?:please )?(?:sign[ -]?in|log[ -]?in)(?=$|\s+to\b|\s*[.|·—–:])/i;
const DENIED = /^(?:authentication required|access denied)\b/i;
const STATUS_PAGE = /^(?:(?:(?:this|the|our) (?:site|service|page) is |we(?: are|'re|’re) )?(?:(?:under|scheduled|site)\s+)?maintenance\b|(?:we(?:'|’)ll be |be )right back\b|(?:(?:(?:this|the|our) )?(?:service|site|page)(?: is)? )?(?:temporarily )?unavailable\b|(?:page )?not found\b)/i;
const temporary = (text) => SIGN_IN_PROMPT.test(text) || DENIED.test(text) || STATUS_PAGE.test(text);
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

// A home whose main content asks for a password or a code is a sign-in page, however it is branded. A form that
// posts to sign-in or is labelled so is one only when little else is there (homeEvidence); a link or a
// button-only form ("Sign in with ...") leads to sign-in and is ordinary navigation.
const CREDENTIAL = /(?:^|\s)(?:username|current-password|new-password|one-time-code|webauthn)(?=$|\s)/i;
const SIGN_IN_ACTION = /(?:^|\/)(?:log[-_]?in|sign[-_]?in|auth|authenticate|session|sso|oauth2?)(?=$|[/.])/i;
const SIGN_IN_LABEL = /^(?:(?:sign|log)[ -]?in|continue with)\b/i;
const NOT_ENTRY = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'file', 'range', 'color']);
const typeOf = (input) => String(input.getAttribute('type') || 'text').trim().toLowerCase();

function asksCredentials(main) {
    return Array.from(main.querySelectorAll('input')).some((input) => typeOf(input) === 'password' || CREDENTIAL.test(input.getAttribute('autocomplete') || ''));
}

function signInForms(main, origin) {
    return Array.from(main.querySelectorAll('form')).filter((form) => {
        if (!Array.from(form.querySelectorAll('input,textarea')).some((input) => !NOT_ENTRY.has(typeOf(input)))) return false;
        let action = '';
        try { action = new URL(form.getAttribute('action') || '', origin + '/').pathname; } catch { /* no action path */ }
        return SIGN_IN_ACTION.test(action) || Array.from(form.querySelectorAll('button,input')).some((control) =>
            (control.localName === 'button' || ['submit', 'image'].includes(typeOf(control)))
            && SIGN_IN_LABEL.test(textOf(control.textContent || control.getAttribute('value') || control.getAttribute('aria-label'))));
    });
}

// Letters and digits only, so Markdown syntax, escapes and spacing do not decide whether two texts say the same.
const plain = (value) => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const LEAD = 120;
// What the Shared Markdown producer leaves out of a page; the lead is compared without it.
const CONTROLS = 'button,svg,select,input,textarea,video,audio,details.ovk-more';
const SIGN_IN_MARK = 'data-agent-check-sign-in';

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
        if (asksCredentials(main)) return null;
        const title = textOf(document.title);
        const heading = textOf(main.querySelector('h1')?.textContent);
        const body = textOf(main.textContent);
        const first = main.querySelector('p');
        const opening = textOf(first?.textContent);
        if (!title || !body || temporary(title) || temporary(heading) || STATUS_PAGE.test(opening) || DENIED.test(opening)) return null;
        // A signed-out home often opens with "Sign in to write" or offers a box that posts to sign-in. That is a
        // sign-in page only when it is all there is: less public text than a lead beside it.
        const prompt = SIGN_IN_PROMPT.test(opening);
        const toSignIn = [...signInForms(main, origin), ...(prompt ? [first] : [])];
        for (const node of toSignIn) node.setAttribute(SIGN_IN_MARK, '');
        // The public content after the heading: a Markdown twin has to carry it too.
        const rest = main.cloneNode(true);
        for (const node of rest.querySelectorAll(CONTROLS)) node.remove();
        rest.querySelector('h1')?.remove();
        if (toSignIn.length) {
            const beside = rest.cloneNode(true);
            for (const node of beside.querySelectorAll('[' + SIGN_IN_MARK + ']')) node.remove();
            if (plain(beside.textContent).length < LEAD) return null;
        }
        // Actual page content first: list numbers the lead adds are not evidence on their own (a list of Play buttons
        // would leave a lead of "1", found in any twin that mentions a year).
        if (!plain(rest.textContent)) return { title, heading, body, lead: '', prompt: prompt ? plain(opening) : '' };
        // The Shared producer writes each ordered-list item with its number ("1. ") and keeps a paragraph's own
        // digits, so the lead carries the very numbers the twin does.
        for (const list of rest.querySelectorAll('ol')) {
            Array.from(list.children).filter((item) => item.localName === 'li').forEach((item, i) =>
                item.prepend(document.createTextNode(`${Number(list.getAttribute('start') || 1) + i}. `)));
        }
        return { title, heading, body, lead: plain(rest.textContent).slice(0, LEAD), prompt: prompt ? plain(opening) : '' };
    } catch { return null; }
}

// `opening` tests the first text: a home's twin may open with the very sign-in prompt the home check already weighed.
function markdownDocument(text, opening = temporary) {
    if (!nonempty(text)) return null;
    let body = text.trim(), metadata = '';
    const front = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n/.exec(body);
    if (front) { metadata = front[1]; body = body.slice(front[0].length).trimStart(); }
    const heading = /^ {0,3}#(?!#)[ \t]+(\S[^\r\n]*)/.exec(body);
    if (!heading) return null;
    const title = heading[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
    if (!title || temporary(title)) return null;
    const content = body.slice(heading[0].length).trim();
    // The Shared producer's "HTML: [title](address)" line is not the page; the first heading and the first
    // text after it are (a twin of a maintenance page repeats the page title and then says so).
    const lines = content.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^HTML: \[.*\]\(.*\)$/.test(line));
    const firstHeading = lines.find((line) => /^#{1,6}[ \t]/.test(line));
    const firstText = lines.find((line) => !/^#{1,6}[ \t]/.test(line));
    const words = (line) => textOf(String(line || '').replace(/^#{1,6}[ \t]+/, '').replace(/^>\s*/, ''));
    if (temporary(words(firstHeading)) || opening(words(firstText))) return null;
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
    // Only the home's own sign-in prompt may open its twin; any other denial or sign-in text is not the home.
    const doc = markdownDocument(found.text, (text) => temporary(text)
        && !(home.prompt && plain(text.replace(/\]\([^)]*\)/g, ']')) === home.prompt));
    if (!doc?.content) return false;
    const canonicals = headerCanonicals(found.res);
    for (const match of doc.metadata.matchAll(/^canonical:[ \t]*(.*?)\r?$/gmi)) {
        const value = match[1];
        if (value.startsWith('"')) {
            try { canonicals.push(JSON.parse(value)); } catch { return false; }
        } else canonicals.push(value.replace(/^'([^']*)'$/, '$1'));
    }
    if (!canonicals.every((url) => isRoot(url, origin))) return false;
    const unescaped = (value) => value.replace(/\\([!-/:-@[-\x60{-~])/g, '$1');
    const normal = (value) => textOf(unescaped(value)).normalize('NFKC').toLowerCase();
    const titles = [home.title, home.heading, ...home.title.split(/\s+[|·—–]\s+/)].map(normal);
    // seo.headTags shortens a long <title> to 60 characters and an ellipsis; the twin keeps it whole. Only that very
    // cut counts: a short title that happens to end in an ellipsis is not the start of every longer one.
    if (!titles.includes(normal(doc.title)) && normal(clip(unescaped(doc.title), 60)) !== normal(home.title)) return false;
    // Actual public content: the home's own text after its heading, before the Shared "For AI agents" notes
    // (a stub or a maintenance twin under the right title carries none of it).
    // The lead leaves out the page's h1, so the twin's copy of that heading goes too.
    const h1 = plain(home.heading);
    let dropped = false;
    const page = doc.content.split(/^ {0,3}## For AI agents[ \t]*$/m, 1)[0]
        .replace(/!\[(?:\\.|[^\\\]])*\]\([^)]*\)/g, '').replace(/\]\([^)]*\)/g, ']').replace(/<br\s*\/?>/gi, ' ')
        .split('\n').filter((line) => {
            const heading = /^ {0,3}#{1,6}[ \t]+(.*)$/.exec(line);
            if (dropped || !h1 || !heading || plain(heading[1]) !== h1) return true;
            dropped = true;
            return false;
        }).join('\n');
    return !!home.lead && plain(page).includes(home.lead);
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


function hostBase(host) {
    const base = publicUrl('https://' + host + '/');
    if (typeof host !== 'string' || !base || base.pathname !== '/' || base.search || /[/?#\\\s]/.test(String(host))) throw new TypeError('agent-check: expected a host with optional port');
    return base;
}

async function checkHost(host, { fetch: fetchImpl, mcp = true, approvedOrigins = [], timeoutMs = 8000, mcpProbes } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('agent-check: an explicit fetch implementation is required');
    if (mcpProbes !== undefined && !(mcpProbes instanceof Map)) throw new TypeError('agent-check: mcpProbes must be a Map made for one run');
    const base = hostBase(host);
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

    const request = (first, { method = 'GET', headers = {}, body, redirects = false, httpUpgrade = false, wantId, pinnedOrigin, maxBody, seen } = {}) =>
        limited(async (signal) => {
            let url = first;
            for (let hop = 0; hop <= 3; hop++) {
                const allowed = url.protocol === 'https:' && trusted.has(url.origin) && (!pinnedOrigin || pinnedOrigin === url.origin);
                const upgrade = httpUpgrade && hop === 0 && url.protocol === 'http:' && url.hostname === base.hostname;
                seen?.set(url.origin, trusted.has(url.origin));
                if (!allowed && !upgrade) throw new Error('destination is not independently approved; not contacted');
                const res = await fetchImpl(url.href, { method, headers, body, signal, redirect: 'manual', credentials: 'omit' });
                if (!res || !Number.isInteger(res.status) || res.redirected || (res.url && res.url !== url.href)) {
                    cancelBody(res);
                    throw new Error('transport did not return the requested response without redirects');
                }
                if (REDIRECT.has(res.status) && redirects) {
                    cancelBody(res);
                    const next = publicUrl(headerOf(res, 'location'), url);
                    if (next) seen?.set(next.origin, trusted.has(next.origin));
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
                    if (mime === 'text/event-stream') {
                        // The answer goes to the endpoint already approved for this exchange, never a redirect,
                        // with the session the server issued (initialize returns it with the stream's headers).
                        const session = headerOf(res, 'mcp-session-id') || headers['Mcp-Session-Id'];
                        const answerPing = (id) => Promise.resolve().then(() => fetchImpl(url.href, {
                            method: 'POST', signal, redirect: 'manual', credentials: 'omit',
                            headers: { ...headers, ...(session ? { 'Mcp-Session-Id': session } : {}) },
                            body: JSON.stringify({ jsonrpc: '2.0', id, result: {} }),
                        })).then(cancelBody, () => {});
                        return { res, url, reply: await readBody(res, signal, { id: wantId, answerPing }) };
                    }
                    cancelBody(res);
                    return { res, url, reply: null };
                }
                const readsText = (res.status === 200 && method === 'GET') || (method === 'POST' && wantId === undefined && res.status === 202);
                if (!readsText) cancelBody(res);
                return { res, url, text: readsText ? await readBody(res, signal, null, maxBody) : '' };
            }
        }, timeoutMs).catch((error) => ({ error }));

    const get = (path, headers, redirects, maxBody) => request(new URL(path, base), { headers, redirects, maxBody });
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
        const found = await get(f.path, undefined, false, f.maxBody);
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
                // One server answers for many hosts (the shared Network MCP server, behind a per-minute limit): a run
                // that passes one mcpProbes Map asks it once per endpoint, two hosts at once share the one in flight,
                // and a host reuses the answer only when every origin that exchange met is trusted, or not, for it alike.
                const seen = new Map();
                const probe = async () => {
                    const out = [];
                    const failed = (detail) => {
                        out.push(row('mcp', false, detail));
                        out.push(row('mcp-tools', false, 'tools/list not probed: MCP handshake incomplete'));
                    };
                    const rpc = (url, id, method, params, session, pinnedOrigin) => request(url, {
                        method: 'POST', redirects: true, wantId: id, pinnedOrigin, seen,
                        body: JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, params }),
                        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
                            ...(pinnedOrigin ? { 'MCP-Protocol-Version': PROTOCOL } : {}), ...(session ? { 'Mcp-Session-Id': session } : {}) },
                    });
                    const init = await rpc(endpoint, 1, 'initialize', {
                        protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'openvibe-agent-check', version: '1' },
                    });
                    if (init.error) failed('initialize unavailable: ' + init.error.message);
                    else if (!validResult(init.reply) || !validInit(init.reply.result)) {
                        failed('initialize lacks a matching, supported result with valid serverInfo and capabilities (HTTP ' + init.res.status + ')');
                    } else {
                        const session = headerOf(init.res, 'mcp-session-id');
                        const note = await rpc(init.url, undefined, 'notifications/initialized', {}, session, init.url.origin);
                        if (note.error || note.res.status !== 202 || note.text !== '' || ['text/html', 'application/xhtml+xml'].includes(mediaType(note.res))) {
                            failed('initialized notification requires an empty HTTP 202 acknowledgment' +
                                (note.error ? ': ' + note.error.message : ' (HTTP ' + note.res.status + ')'));
                        } else {
                            out.push(row('mcp', true, 'initialize negotiated a supported result and its notification was accepted'));
                            if (!Object.hasOwn(init.reply.result.capabilities, 'tools')) {
                                out.push(row('mcp-tools', false, 'tools not advertised in negotiated capabilities; nothing invoked'));
                            } else {
                                const list = await rpc(init.url, 2, 'tools/list', {}, session, init.url.origin);
                                const result = validResult(list.reply) ? list.reply.result : null;
                                const ok = !!result && Array.isArray(result.tools) && result.tools.every(validTool)
                                    && (!Object.hasOwn(result, 'nextCursor') || nonempty(result.nextCursor));
                                out.push(row('mcp-tools', ok, ok ? result.tools.length + ' valid tools listed, none invoked' :
                                    ('tools/list did not return valid tool descriptors' + (list.error ? ': ' + list.error.message : ' (HTTP ' + list.res.status + ')'))));
                            }
                        }
                    }
                    return out;
                };
                // The answer is this host's only when it was made through the same transport and timeout, too. Every
                // distinct variant of an endpoint is kept, in flight or done, so a later host of any variant already
                // asked reuses it; the list is re-read after each wait, so a variant added meanwhile is seen as well.
                let variants = mcpProbes?.get(endpoint.href);
                if (!variants) {
                    variants = [];
                    mcpProbes?.set(endpoint.href, variants);
                }
                let found;
                for (let i = 0; !found && i < variants.length; i++) {
                    const entry = variants[i];
                    if (entry.fetch !== fetchImpl || entry.timeoutMs !== timeoutMs) continue;
                    const done = await entry.done;
                    if ([...done.seen].every(([origin, was]) => trusted.has(origin) === was)) found = done;
                }
                if (!found) {
                    const done = probe().catch((error) => [row('mcp', false, 'MCP probe failed: ' + (error?.message || error)),
                        row('mcp-tools', false, 'tools/list not probed: MCP handshake incomplete')]).then((out) => ({ rows: out, seen }));
                    variants.push({ fetch: fetchImpl, timeoutMs, done });
                    found = await done;
                }
                for (const item of found.rows) rows.push({ ...item });
            }
        }
    }

    const missing = rows.filter((item) => !item.ok).map((item) => item.item);
    return { host, rows, missing, score: { passed: rows.length - missing.length, total: rows.length } };
}

/** Every host of one run, one after another, with one MCP probe per server for the whole run. */
async function checkHosts(hosts, options = {}) {
    if (!Array.isArray(hosts)) throw new TypeError('agent-check: expected a list of hosts');
    // A bad host is refused before anything is sent, not after the run has spent its requests.
    hosts.forEach(hostBase);
    const mcpProbes = new Map();
    const reports = [];
    for (const host of hosts) reports.push(await checkHost(host, { ...options, mcpProbes }));
    return reports;
}

module.exports = { checkHost, checkHosts, FILES, PROBE_PATH };
