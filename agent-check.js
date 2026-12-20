'use strict';
/**
 * The estate's own Agent Readiness checker (plan-agent-web-1220 item 01, the Shared test-helper half):
 * the host×item matrix the Network checker route will run per domain, mirroring the requests Cloudflare
 * Diagnostics makes — file presence, Markdown negotiation, the 404 probe, http→https, trailing slash,
 * utm tolerance, and MCP initialize/tools-list when (and only when) a host advertises MCP. Tools are
 * never invoked. Fetch is injected, so a site's own suite can run this against its stand-in host and
 * fail when a file goes missing, exactly as the estate checker will flag it per domain.
 *
 *   const { checkHost } = require('openvibe-shared/agent-check');
 *   const report = await checkHost('example.com', { fetch: globalThis.fetch });
 *   // { host, rows: [{ item, ok, detail }], missing: [...items], score: { passed, total } }
 *
 * A row is ok only on positive evidence; a fetch that throws or answers unexpectedly is a failed row
 * with the reason in `detail`, never a crash — the matrix reports hosts as they are.
 */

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

async function bodyText(res) {
    if (!res) return '';
    if (typeof res.text === 'function') return String(await res.text());
    return String(res.body || '');
}

function row(item, ok, detail) {
    return { item, ok: !!ok, detail: String(detail || '') };
}

async function checkHost(host, { fetch: fetchImpl = globalThis.fetch, mcp = true } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('agent-check: a fetch implementation is required');
    const base = `https://${host}`;
    const get = async (path, headers, opts = {}) => {
        try {
            return await fetchImpl(`${base}${path}`, {
                method: 'GET', headers: headers || {},
                ...(opts.manual ? { redirect: 'manual' } : {}),
            });
        } catch (err) { return { __error: err }; }
    };
    // An interrupted body fails its row; it never aborts the whole report.
    const safeBody = async (res) => {
        try { return { text: await bodyText(res) }; } catch (err) { return { error: err }; }
    };
    const rows = [];

    // A file row is ok on positive evidence about the file itself, not just a 200: a soft-404 HTML
    // placeholder answers 200 too, and scoring it as the file would wave a host through with nothing.
    const fileEvidence = async (item, res) => {
        if (res.__error) return { ok: false, detail: `unreachable: ${res.__error.message}` };
        if (res.status !== 200) {
            const loc = headerOf(res, 'location');
            return { ok: false, detail: `answers ${res.status}${loc ? ` toward ${loc}` : ''}` };
        }
        const type = headerOf(res, 'content-type');
        const read = await safeBody(res);
        if (read.error) return { ok: false, detail: `body unreadable: ${read.error.message}` };
        const body = read.text.trim();
        if (/text\/html/i.test(type) || /^<!doctype|^<html[\s>]/i.test(body)) {
            return { ok: false, detail: 'answers 200 with an HTML page, not the file (placeholder or soft 404)' };
        }
        if (!body) return { ok: false, detail: 'answers 200 with an empty body' };
        // Positive evidence the bytes are the file (maintenance text is none of these).
        if (item === 'robots' && !/(^|\n)\s*(user-agent|allow|disallow|sitemap|host|crawl-delay)\s*:/i.test(body)) {
            return { ok: false, detail: 'answers 200 but the body carries no robots directives' };
        }
        if (item === 'llms' && !/(^|\n)\s{0,3}#{1,6}\s/.test(body) && !/\[[^\]]*\]\([^)]*\)/.test(body)) {
            return { ok: false, detail: 'answers 200 but the body is no Markdown index (no heading or link)' };
        }
        if (item === 'sitemap' && !/<(urlset|sitemapindex)(?=[\s>/])/.test(body)) {
            return { ok: false, detail: 'answers 200 but the body is no sitemap XML' };
        }
        if (item === 'agent-json') {
            try {
                const parsed = JSON.parse(body);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.keys(parsed).length) throw new Error('not an object');
            } catch { return { ok: false, detail: 'answers 200 but the body is no JSON object' }; }
        }
        return { ok: true, detail: 'answers 200 with the file itself' };
    };
    for (const f of FILES) {
        const res = await get(f.path, null, { manual: true });
        const ev = await fileEvidence(f.item, res);
        rows.push(row(f.item, ev.ok, `${f.path} ${ev.detail}`));
    }

    const md = await get('/', { accept: 'text/markdown' }, { manual: true });
    const mdType = md.__error ? '' : headerOf(md, 'content-type');
    const mdRead = md.__error ? { text: '' } : await safeBody(md);
    const mdBody = mdRead.text ? mdRead.text.trim() : '';
    const mdCanonical = (() => {
        if (md.__error || typeof md.url !== 'string' || !md.url) return true;
        try {
            const finalUrl = new URL(md.url);
            return finalUrl.origin === new URL(base).origin && finalUrl.pathname === '/';
        } catch { return false; }
    })();
    const mdOk = !md.__error && !mdRead.error && md.status === 200 && /text\/markdown/i.test(mdType)
        && mdBody.length > 0 && !/^<!doctype|^<html[\s>]/i.test(mdBody) && mdCanonical;
    rows.push(md.__error
        ? row('markdown', false, `home unreachable: ${md.__error.message}`)
        : row('markdown', mdOk, mdOk
            ? 'Accept: text/markdown negotiates a Markdown twin (200, non-empty, this host)'
            : `Accept: text/markdown answered ${md.status} ${mdType || '(no content-type)'}${mdRead.error ? `, body unreadable: ${mdRead.error.message}` : ''}${md.status === 200 && /text\/markdown/i.test(mdType) && !mdBody && !mdRead.error ? ' with an empty body' : ''}${!mdCanonical ? ' away from the canonical home' : ''}`));

    const probe = await get(PROBE_PATH);
    rows.push(probe.__error
        ? row('not-found', false, `probe unreachable: ${probe.__error.message}`)
        : row('not-found', probe.status === 404, probe.status === 404 ? 'unknown paths 404' : `${PROBE_PATH} answers ${probe.status}, not 404`));

    try {
        const httpRes = await fetchImpl(`http://${host}/`, { method: 'GET', redirect: 'manual' });
        const location = headerOf(httpRes, 'location');
        let canonical = false;
        try {
            const target = new URL(location, base);
            canonical = target.protocol === 'https:' && target.hostname.toLowerCase() === String(host).toLowerCase().replace(/:\d+$/, '');
        } catch { /* an unparseable Location is not a canonical upgrade */ }
        const upgraded = httpRes.status >= 300 && httpRes.status < 400 && canonical;
        rows.push(row('https', upgraded, upgraded
            ? `http redirects to its https canonical ${location}`
            : `http answers ${httpRes.status}${location ? ` toward ${location} (not this host's https canonical)` : ''}`));
    } catch (err) {
        rows.push(row('https', false, `http unreachable: ${err.message}`));
    }

    const slash = await get('/llms.txt/', null, { manual: true });
    const slashBase = rows.find((r) => r.item === 'llms');
    let slashCanonical = false;
    if (!slash.__error && slash.status >= 300 && slash.status < 400) {
        try { slashCanonical = new URL(headerOf(slash, 'location'), base).pathname === '/llms.txt'; } catch { /* unparseable */ }
    }
    rows.push(slash.__error
        ? row('trailing-slash', false, `/llms.txt/ unreachable: ${slash.__error.message}`)
        : row('trailing-slash', slash.status === 200 || slashCanonical,
            slash.status === 200 || slashCanonical
                ? `/llms.txt/ answers ${slash.status}${slashBase && !slashBase.ok ? ' (file itself missing)' : ''}`
                : `/llms.txt/ answers ${slash.status} toward ${headerOf(slash, 'location') || '(no location)'} (not the canonical /llms.txt)`));

    const utm = await get('/?utm_source=agent-check', null, { manual: true });
    let utmOk = false;
    if (!utm.__error && utm.status === 200) utmOk = true;
    else if (!utm.__error && utm.status >= 300 && utm.status < 400) {
        try {
            const target = new URL(headerOf(utm, 'location'), base);
            utmOk = target.origin === new URL(base).origin && target.pathname === '/';
        } catch { utmOk = false; }
    }
    rows.push(utm.__error
        ? row('utm', false, `utm home unreachable: ${utm.__error.message}`)
        : row('utm', utmOk, utmOk
            ? 'tracking parameters are tolerated at the canonical home'
            : `/?utm_source=agent-check answers ${utm.status}${headerOf(utm, 'location') ? ` toward ${headerOf(utm, 'location')}` : ''} (not this host's canonical home)`));

    if (mcp) {
        const card = await get('/.well-known/mcp.json');
        if (card.__error) {
            rows.push(row('mcp', false, `discovery card unreachable: ${card.__error.message}`));
        } else if (card.status === 404) {
            rows.push(row('mcp', true, 'MCP not advertised; nothing to probe (no false advertising)'));
        } else if (card.status !== 200) {
            rows.push(row('mcp', false, `discovery card answers ${card.status}; whether MCP is advertised cannot be told`));
        } else {
            // The card is the estate's servers[] shape (agent-hospitality mcpCard): the first server's
            // url is the endpoint to probe. Only approved HTTPS destinations are ever posted to — an
            // advertised http (or hostless) endpoint is reported, never probed, and a card naming no
            // usable endpoint is never posted to at all (the discovery document is not an MCP server
            // until the card says where one is).
            let endpoint = null;
            let endpointBad = null;
            try {
                const cardBody = JSON.parse(await bodyText(card));
                const first = cardBody && Array.isArray(cardBody.servers) && cardBody.servers.length ? cardBody.servers[0] : null;
                const named = first && typeof first === 'object'
                    ? (first.url || first.endpoint)
                    : cardBody && (cardBody.url || cardBody.endpoint || (cardBody.mcp && cardBody.mcp.url));
                if (typeof named === 'string' && named) {
                    const resolved = new URL(named, base);
                    if (resolved.protocol === 'https:' && resolved.host) endpoint = resolved.href;
                    else endpointBad = named;
                } else {
                    endpointBad = '(the card names no endpoint)';
                }
            } catch { endpointBad = '(the card is not parseable JSON)'; }
            if (endpointBad) {
                rows.push(row('mcp', false, `the card advertises ${endpointBad}, not an approved HTTPS destination; not probed`));
            } else {
                // Approved origins: the checked host's own origin and the card-advertised endpoint's.
                // HTTPS alone is not approval — a redirect anywhere else is followed nowhere.
                const approvedOrigins = new Set([new URL(base).origin, new URL(endpoint).origin]);
                // A JSON-RPC reply is evidence only when it answers the request we sent: matching id,
                // a result, no error — in a JSON body or in complete SSE events (data lines joined
                // per event, as the SSE format defines) alike.
                const parseReply = (text, wantId, contentType) => {
                    const candidates = [];
                    if (/text\/event-stream/i.test(contentType || '')) {
                        let dataLines = [];
                        const flush = () => { if (dataLines.length) { candidates.push(dataLines.join('\n')); dataLines = []; } };
                        for (const line of String(text || '').split(/\r?\n/)) {
                            if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
                            else if (line === '') flush();
                        }
                        flush();
                    }
                    candidates.push(String(text || ''));
                    for (const candidate of candidates) {
                        if (!candidate) continue;
                        try {
                            const parsed = JSON.parse(candidate);
                            if (parsed && typeof parsed === 'object' && parsed.id === wantId) return parsed;
                        } catch { /* try the next candidate */ }
                    }
                    return null;
                };
                const validResult = (reply) => !!reply && reply.jsonrpc === '2.0' && !('error' in reply) && 'result' in reply;
                const rpc = async (id, method, params, sessionId) => {
                    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
                    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
                    const payload = JSON.stringify(id == null ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params });
                    let target = endpoint;
                    for (let hop = 0; hop <= 3; hop++) {
                        let res;
                        try {
                            res = await fetchImpl(target, { method: 'POST', headers, body: payload, redirect: 'manual' });
                        } catch (err) { return { error: err }; }
                        if (res.status >= 300 && res.status < 400) {
                            const loc = headerOf(res, 'location');
                            let next = null;
                            try { next = new URL(loc, target); } catch { next = null; }
                            if (!next || next.protocol !== 'https:' || !approvedOrigins.has(next.origin)) {
                                return { error: new Error(`redirect to ${loc || '(no location)'}, not an approved origin; not followed`) };
                            }
                            target = next.href;
                            continue;
                        }
                        const read = await safeBody(res);
                        if (read.error) return { error: read.error };
                        return { res, text: read.text };
                    }
                    return { error: new Error('too many redirects') };
                };
                const initParams = { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'openvibe-agent-check', version: '1' } };
                const init = await rpc(1, 'initialize', initParams, null);
                const initReply = !init.error && init.res.status === 200
                    ? parseReply(init.text, 1, headerOf(init.res, 'content-type')) : null;
                const initResult = validResult(initReply) ? initReply.result : null;
                const initValid = !!initResult && typeof initResult.protocolVersion === 'string'
                    && !!initResult.serverInfo && typeof initResult.serverInfo === 'object';
                let noteAccepted = false;
                let noteDetail = '';
                if (initValid) {
                    const sessionId = headerOf(init.res, 'mcp-session-id');
                    const note = await rpc(null, 'notifications/initialized', {}, sessionId || null);
                    noteAccepted = !note.error && note.res.status >= 200 && note.res.status < 300;
                    noteDetail = note.error ? note.error.message : `answered ${note.res.status}`;
                }
                rows.push(init.error
                    ? row('mcp', false, `initialize unreachable: ${init.error.message}`)
                    : row('mcp', initValid && noteAccepted, initValid && noteAccepted
                        ? 'initialize answers with a matching result and the initialized notification is accepted'
                        : initValid
                            ? `initialize answers but notifications/initialized was not accepted (${noteDetail})`
                            : `initialize answers ${init.res.status} without a matching result (bad envelope, error, mismatched id, or incomplete result)`));
                if (initValid && noteAccepted) {
                    const sessionId = headerOf(init.res, 'mcp-session-id');
                    const list = await rpc(2, 'tools/list', {}, sessionId || null);
                    const listReply = !list.error && list.res.status === 200
                        ? parseReply(list.text, 2, headerOf(list.res, 'content-type')) : null;
                    const tools = validResult(listReply) && listReply.result && Array.isArray(listReply.result.tools)
                        ? listReply.result.tools : null;
                    rows.push(list.error
                        ? row('mcp-tools', false, `tools/list unreachable: ${list.error.message}`)
                        : row('mcp-tools', tools !== null,
                            `tools/list answers ${list.res.status} (${tools ? tools.length : 0} tools listed, none invoked)`));
                } else {
                    rows.push(row('mcp-tools', false, 'tools/list not probed: initialize did not answer validly'));
                }
            }
        }
    }

    const missing = rows.filter((r) => !r.ok).map((r) => r.item);
    return { host, rows, missing, score: { passed: rows.length - missing.length, total: rows.length } };
}

module.exports = { checkHost, FILES, PROBE_PATH };
