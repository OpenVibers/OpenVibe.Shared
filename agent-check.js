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
    const get = async (path, headers) => {
        try { return await fetchImpl(`${base}${path}`, { method: 'GET', headers: headers || {} }); }
        catch (err) { return { __error: err }; }
    };
    const rows = [];

    for (const f of FILES) {
        const res = await get(f.path);
        rows.push(res.__error
            ? row(f.item, false, `${f.path} unreachable: ${res.__error.message}`)
            : row(f.item, res.status === 200, res.status === 200 ? `${f.path} answers 200` : `${f.path} answers ${res.status}`));
    }

    const md = await get('/', { accept: 'text/markdown' });
    const mdType = md.__error ? '' : headerOf(md, 'content-type');
    rows.push(md.__error
        ? row('markdown', false, `home unreachable: ${md.__error.message}`)
        : row('markdown', /text\/markdown/i.test(mdType),
            /text\/markdown/i.test(mdType) ? 'Accept: text/markdown negotiates a Markdown twin' : `Accept: text/markdown answered ${md.status} ${mdType || '(no content-type)'}`));

    const probe = await get(PROBE_PATH);
    rows.push(probe.__error
        ? row('not-found', false, `probe unreachable: ${probe.__error.message}`)
        : row('not-found', probe.status === 404, probe.status === 404 ? 'unknown paths 404' : `${PROBE_PATH} answers ${probe.status}, not 404`));

    try {
        const httpRes = await fetchImpl(`http://${host}/`, { method: 'GET', redirect: 'manual' });
        const location = headerOf(httpRes, 'location');
        const upgraded = httpRes.status >= 300 && httpRes.status < 400 && /^https:\/\//i.test(location);
        rows.push(row('https', upgraded, upgraded ? `http redirects to ${location}` : `http answers ${httpRes.status}${location ? ` toward ${location}` : ''}`));
    } catch (err) {
        rows.push(row('https', false, `http unreachable: ${err.message}`));
    }

    const slash = await get('/llms.txt/');
    const slashBase = rows.find((r) => r.item === 'llms');
    rows.push(slash.__error
        ? row('trailing-slash', false, `/llms.txt/ unreachable: ${slash.__error.message}`)
        : row('trailing-slash', slash.status === 200 || (slash.status >= 300 && slash.status < 400),
            `/llms.txt/ answers ${slash.status}${slashBase && !slashBase.ok ? ' (file itself missing)' : ''}`));

    const utm = await get('/?utm_source=agent-check');
    rows.push(utm.__error
        ? row('utm', false, `utm home unreachable: ${utm.__error.message}`)
        : row('utm', utm.status === 200, utm.status === 200 ? 'tracking parameters are tolerated' : `/?utm_source=agent-check answers ${utm.status}`));

    if (mcp) {
        const card = await get('/.well-known/mcp.json');
        if (card.__error || card.status !== 200) {
            rows.push(row('mcp', true, 'MCP not advertised; nothing to probe (no false advertising)'));
        } else {
            // The card names its endpoint when it can; otherwise the card URL itself is where MCP answers.
            let endpoint = `${base}/.well-known/mcp.json`;
            try {
                const cardBody = JSON.parse(await bodyText(card));
                const named = cardBody && (cardBody.url || cardBody.endpoint || (cardBody.mcp && cardBody.mcp.url));
                if (typeof named === 'string' && /^https?:\/\//i.test(named)) endpoint = named;
            } catch { /* an unparseable card still gets the initialize probe at its own path */ }
            const rpc = async (method, params) => {
                try {
                    const res = await fetchImpl(endpoint, {
                        method: 'POST',
                        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
                        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
                    });
                    return { res, text: await bodyText(res) };
                } catch (err) { return { error: err }; }
            };
            const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'openvibe-agent-check', version: '1' } });
            rows.push(init.error
                ? row('mcp', false, `initialize unreachable: ${init.error.message}`)
                : row('mcp', init.res.status === 200 && /"result"/.test(init.text),
                    init.res.status === 200 ? 'initialize answers' : `initialize answers ${init.res.status}`));
            const list = await rpc('tools/list', {});
            let tools = null;
            try { const parsed = JSON.parse(list.text); tools = parsed.result && Array.isArray(parsed.result.tools) ? parsed.result.tools : null; } catch { tools = null; }
            rows.push(list.error
                ? row('mcp-tools', false, `tools/list unreachable: ${list.error.message}`)
                : row('mcp-tools', list.res.status === 200 && tools !== null,
                    `tools/list answers ${list.res.status} (${tools ? tools.length : 0} tools listed, none invoked)`));
        }
    }

    const missing = rows.filter((r) => !r.ok).map((r) => r.item);
    return { host, rows, missing, score: { passed: rows.length - missing.length, total: rows.length } };
}

module.exports = { checkHost, FILES, PROBE_PATH };
