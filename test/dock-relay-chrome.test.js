'use strict';
const serveCss = require('./helpers/serve-css');
// The Dock's three agent modules on a site: with no explicit product base they ask Network's same-origin frame relay,
// never openvibe.codes or openvibe.actor (2026-11-09: every site's connect-src allows openvibe.network and refuses
// them). This runs the modules in a real headless Chrome against a stand-in for Network's relay paths:
//   • dock-agent.js: GET /api/frame/agent-view, POST /api/frame/agent-view/pause, the still at /api/frame/agent-view/frame;
//   • dock-timeline.js: GET /api/frame/agent/timeline with its mode filter, POST /api/frame/agent/approvals/…/decide;
//   • dock-actor.js: GET /api/frame/actor, POST /api/frame/actor/tell;
//   • with no token, nothing is asked at all (a signed-out page can never read them).
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-relay-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const AGENT = { id: 'ags_01JAB2C3D4E5F6G7H8J9K0MNPQ', state: 'ended', title: 'Ship it', task: null, last_frame_url: 'https://openvibe.codes/api/v1/me/agent-view/frame' };
let agentDoc = AGENT;
const AGENT_LIVE = { ...AGENT, state: 'live', mode: 'chatplays', last_frame_url: null, embed_url: null, page_url: null };
const AGENT_LIVE_B = { ...AGENT_LIVE, id: 'ags_01JAB2C3D4E5F6G7H8J9K0MNP' };
const ACTOR = { id: 'act_1', enabled: true, name: 'Juniper', status: 'resting', brain: 'Auto', caps: {}, now: { cost_today: 0 }, asks: [] };
const TIMELINE = { now: null, needs_you: [], entries: [], next_cursor: null, counts: {} };
const calls = [];

const page = (signedIn) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Dock relay</title>
<link rel="icon" href="data:,"></head><body style="margin:0;background:#111;color:#eee;font:14px system-ui">
<div id="a"></div><div id="t"></div><div id="c"></div>
<script src="/dock-agent.js"></script><script src="/dock-timeline.js"></script><script src="/dock-actor.js"></script>
<script>
const token = ${signedIn ? "async () => 'tok-1'" : 'null'};
window.__da = OpenVibeDockAgent.mount(document.getElementById('a'), { token, ...(new URLSearchParams(location.search).get('direct') ? { base: location.origin } : { frameBase: '/api/frame' }), wipeConfirmMs: Number(new URLSearchParams(location.search).get('wt') || 20000), wipeStallMs: Number(new URLSearchParams(location.search).get('ws') || 6000), active: () => true });
OpenVibeDockTimeline.mount(document.getElementById('t'), { token, frameBase: '/api/frame', active: () => true });
OpenVibeDockActor.mount(document.getElementById('c'), { token, frameBase: '/api/frame', active: () => true });
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('in') !== '0')); }
    for (const f of ['dock-agent.js', 'dock-timeline.js', 'dock-actor.js']) {
        if (u.pathname === '/' + f) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, f))); }
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', body: body ? JSON.parse(body) : null });
        if (u.pathname === '/api/frame/agent-view') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ agent: agentDoc }));
        }
        if (u.pathname === '/api/frame/agent-view/frame') {
            res.writeHead(200, { 'content-type': 'image/jpeg' });
            return res.end(JPEG);
        }
        if (/^\/api\/frame\/agent-view\/wipe$/.test(u.pathname)) {
            if (agentDoc.__rejectWipe) { res.writeHead(409, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: 'agent_view.stream_changed', detail: 'stream changed on server' })); }
            if (!agentDoc.__nostamp) agentDoc = { ...agentDoc, wiped_at: new Date().toISOString() };
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ agent: agentDoc }));
        }
        if (/^\/api\/frame\/agent-view\/(pause|curtain|mute|end)$/.test(u.pathname)) {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ agent: agentDoc }));
        }
        if (u.pathname === '/api/v1/me/agent-view') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ agent: agentDoc }));
        }
        if (u.pathname === '/api/v1/me/agent-view/wipe') {
            if (agentDoc.__rejectWipe) { res.writeHead(409, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: 'agent_view.stream_changed', detail: 'stream changed on server' })); }
            if (!agentDoc.__nostamp) agentDoc = { ...agentDoc, wiped_at: new Date().toISOString() };
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ agent: agentDoc }));
        }
        if (u.pathname === '/api/frame/agent/timeline') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify(TIMELINE));
        }
        if (u.pathname === '/api/frame/agent/approvals/actor/apr_1/decide') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ product: 'actor', id: 'apr_1', state: 'approved' }));
        }
        if (u.pathname === '/api/frame/actor') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify(ACTOR));
        }
        if (u.pathname === '/api/frame/actor/tell') {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end('{"ok":true}');
        }
        // Anything else, including a direct /api/v1/me/... call, is a miss this test remembers.
        res.writeHead(404, { 'content-type': 'application/json' });
        return res.end('{"error":"no route"}');
    });
});

const wait = async (pg, expr, ms = 4000) => {
    const end = Date.now() + ms;
    for (;;) {
        if (await pg.evaluate(expr)) return true;
        if (Date.now() > end) return false;
        await new Promise((ok) => setTimeout(ok, 50));
    }
};

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dockrelay-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const pg = await h.openPage(browser, context, { width: 390, height: 800 });
        await pg.goto(`${base}/`, { maxMs: 8000 });
        await wait(pg, `document.querySelector('.ovda-still') && document.querySelector('.ovdac-tell input')`);
        await pg.evaluate(`document.querySelector('.ovdac-tell input').value = 'hello'`);
        await pg.evaluate(`document.querySelector('.ovdac-tell button').click()`);
        await wait(pg, `document.querySelector('.ovdac-tell input').value === ''`, 2000);
        await new Promise((ok) => setTimeout(ok, 400));

        const paths = calls.map((c) => `${c.method} ${c.url.split('?')[0]}`);
        assert.ok(paths.includes('GET /api/frame/agent-view'), 'the agent view is read through the relay');
        assert.ok(paths.includes('GET /api/frame/agent-view/frame'), 'the still comes through the relay too');
        assert.ok(paths.includes('GET /api/frame/agent/timeline'), 'the timeline is read through the relay');
        assert.ok(paths.includes('GET /api/frame/actor'), 'the Actor block is read through the relay');
        assert.ok(paths.includes('POST /api/frame/actor/tell'), 'telling the Actor goes through the relay');
        assert.ok(calls.every((c) => c.auth === 'Bearer tok-1'), 'every call carries the person\'s token');
        assert.ok(calls.every((c) => c.url.startsWith('/api/frame/')), 'no call leaves for another product: ' + paths.join(', '));
        const timeline = calls.find((c) => c.url.startsWith('/api/frame/agent/timeline'));
        assert.ok(timeline, 'the timeline was asked');
        assert.ok(await pg.evaluate(`document.querySelector('.ovda-still') && document.querySelector('.ovda-still').src.startsWith('blob:')`), 'the still shows as the person\'s own picture');

        // Wipe (item 31 parity, round 2): bound to the displayed stream; completion only on a stamp
        // bound to this request (newer than the one on screen, not stamped before the press); pending,
        // stalled, rejected, changed and timed-out are visibly distinct states.
        const OLD_STAMP = '2020-01-01T00:00:00.000Z';
        agentDoc = { ...AGENT_LIVE, wiped_at: OLD_STAMP };
        await pg.goto(`${base}/`, { maxMs: 8000 });
        assert.ok(await wait(pg, `document.querySelector('button[data-act="wipe"]')`, 8000), 'the Wipe button shows for a live chatplays stream');
        assert.strictEqual(await pg.evaluate(`document.querySelector('button[data-act="wipe"]').dataset.stream`), AGENT_LIVE.id, 'the button is bound to the displayed stream');
        const beforeWipe = calls.length;
        await pg.evaluate(`document.querySelector('button[data-act="wipe"]').click()`);
        assert.ok(await wait(pg, `document.querySelector('button[data-act="wipe"]') && document.querySelector('button[data-act="wipe"]').textContent.includes('Wiped')`, 8000),
            'through the Network relay the wipe completes on the new stamp (the old stamp alone never completes it)');
        assert.ok(await pg.evaluate(`[...document.querySelectorAll('.ovda-meta')].map((n) => n.textContent).join(' ').includes('Sandbox wiped')`), 'the meta line says the sandbox was wiped');
        const relayPost = calls.slice(beforeWipe).find((c) => c.method === 'POST' && c.url === '/api/frame/agent-view/wipe');
        assert.ok(relayPost && relayPost.body.stream_id === AGENT_LIVE.id, 'the relay wipe named the displayed stream');

        // Direct to Codes: same completion, with the small confirm windows.
        const direct = await h.openPage(browser, context, { width: 390, height: 800 });
        agentDoc = { ...AGENT_LIVE, wiped_at: OLD_STAMP };
        await direct.goto(`${base}/?direct=1&wt=4000&ws=900`, { maxMs: 8000 });
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]')`, 8000), 'the Wipe button shows on the direct path too');
        await direct.evaluate(`document.querySelector('button[data-act="wipe"]').click()`);
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]') && document.querySelector('button[data-act="wipe"]').textContent.includes('Wiped')`, 8000),
            'direct to Codes the wipe completes on the receipt stamp');
        const wipePost = calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/me/agent-view/wipe').pop();
        assert.ok(wipePost && wipePost.body.stream_id === AGENT_LIVE.id, 'the direct wipe named the displayed stream');

        // No stamp advance: requested -> stalled -> timed out, each visible; the old stamp never completes it.
        agentDoc = { ...AGENT_LIVE, wiped_at: OLD_STAMP, __nostamp: true };
        await direct.goto(`${base}/?direct=1&wt=3500&ws=800`, { maxMs: 8000 });
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]')`, 8000));
        await direct.evaluate(`document.querySelector('button[data-act="wipe"]').click()`);
        assert.ok(await wait(direct, `[...document.querySelectorAll('.ovda-meta')].map((n) => n.textContent).join(' ').includes('Wipe stalled')`, 8000),
            'a wipe with no confirmation turns stalled visibly');
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]') && document.querySelector('button[data-act="wipe"]').textContent.includes('retry')`, 8000),
            'then times out to a visible failure');
        assert.ok(await direct.evaluate(`document.querySelector('button[data-act="wipe"]').title.includes('timed out')`), 'the timeout reason is on the button');

        // Rejected by the server: the refusal is shown as rejected, with its reason.
        agentDoc = { ...AGENT_LIVE, wiped_at: OLD_STAMP, __rejectWipe: true };
        await direct.goto(`${base}/?direct=1&wt=4000&ws=900`, { maxMs: 8000 });
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]')`, 8000));
        await direct.evaluate(`document.querySelector('button[data-act="wipe"]').click()`);
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]') && document.querySelector('button[data-act="wipe"]').textContent.includes('retry')`, 8000),
            'a rejected wipe shows its failure');
        assert.ok(await direct.evaluate(`document.querySelector('button[data-act="wipe"]').title.includes('rejected')`), 'the rejection is named on the button');

        // Stream changes under the pending wipe: abort visibly, never confirm against the new stream.
        agentDoc = { ...AGENT_LIVE, wiped_at: OLD_STAMP, __nostamp: true };
        await direct.goto(`${base}/?direct=1&wt=20000&ws=900`, { maxMs: 8000 });
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]')`, 8000));
        await direct.evaluate(`document.querySelector('button[data-act="wipe"]').click()`);
        await new Promise((ok) => setTimeout(ok, 300));
        agentDoc = { ...AGENT_LIVE_B, wiped_at: new Date().toISOString() };
        assert.ok(await wait(direct, `[...document.querySelectorAll('.ovda-meta')].map((n) => n.textContent).join(' ').includes('Wipe not confirmed')`, 8000),
            'a stream change aborts the pending wipe visibly on the new stream meta line');

        // Binding: once the view moves to another run (or leaves chatplays), no wipe goes out for the old one.
        const beforeBind = calls.filter((c) => c.method === 'POST' && c.url.includes('wipe')).length;
        agentDoc = { ...AGENT_LIVE_B, wiped_at: null };
        await direct.evaluate(`window.__da.refresh()`);
        assert.ok(await wait(direct, `document.querySelector('button[data-act="wipe"]') && document.querySelector('button[data-act="wipe"]').dataset.stream === '${AGENT_LIVE_B.id}'`, 8000),
            'after the view moves, the button belongs to the new stream');
        agentDoc = { ...AGENT_LIVE_B, mode: 'watch', wiped_at: null };
        await direct.evaluate(`window.__da.refresh()`);
        assert.ok(await wait(direct, `document.querySelector('button[data-act="pause"]') && !document.querySelector('button[data-act="wipe"]')`, 8000),
            'leaving chatplays removes the Wipe button');
        assert.strictEqual(calls.filter((c) => c.method === 'POST' && c.url.includes('wipe')).length, beforeBind, 'no wipe was posted for a stream that was no longer displayed');

        agentDoc = { ...AGENT_LIVE, mode: 'watch' };
        await pg.goto(`${base}/`, { maxMs: 8000 });
        assert.ok(await wait(pg, `document.querySelector('button[data-act="pause"]')`, 8000), 'the watch stream paints its controls');
        assert.ok(!(await pg.evaluate(`!!document.querySelector('button[data-act="wipe"]')`)), 'no Wipe button outside chatplays');
        agentDoc = AGENT;

        // Signed out: the same three modules ask the relay nothing.
        const before = calls.length;
        const out = await h.openPage(browser, context, { width: 390, height: 800 });
        await out.goto(`${base}/?in=0`, { maxMs: 8000 });
        await new Promise((ok) => setTimeout(ok, 1200));
        assert.strictEqual(calls.length, before, 'a signed-out page asks nothing at all');
        assert.ok(!(await out.evaluate(`!!document.querySelector('.ovdac.on')`)), 'and shows no Actor');
    } finally {
        await browser.close();
        server.close();
    }
    console.log('dock relay chrome: the Dock\'s agent modules ask Network\'s /api/frame relay, and nothing without a token');
    console.log('all passed');
    process.exit(0);
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
