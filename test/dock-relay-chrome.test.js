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
    if (process.env.OV_REQUIRE_CHROME === '1') throw new Error('dock-relay-chrome requires Chromium');
    console.log('dock-relay-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const AGENT = { id: 'ags_01JAB2C3D4E5F6G7H8J9K0MNPQ', state: 'ended', title: 'Ship it', task: null, last_frame_url: 'https://openvibe.codes/api/v1/me/agent-view/frame' };
let agentDoc = AGENT;
const AGENT_LIVE = { ...AGENT, state: 'live', mode: 'chatplays', last_frame_url: null, embed_url: null, page_url: null };
const AGENT_LIVE_B = { ...AGENT_LIVE, id: 'ags_01JAB2C3D4E5F6G7H8J9K0MNPR' };
const A = 'wrq_aaaaaaaaaaaa', B = 'wrq_bbbbbbbbbbbb', OTHER = 'wrq_cccccccccccc';
const OLD = '2020-01-01T00:00:00.000Z';
const completed = (receipt, a = AGENT_LIVE, time = OLD) => ({ ...a, wipe_request_id: receipt, wipe_requested_at: null, wiped_at: time });
const pending = (receipt, a = AGENT_LIVE) => ({ ...a, wipe_request_id: receipt, wipe_requested_at: OLD, wiped_at: OLD });
const accepted = (receipt, agent = AGENT_LIVE) => ({ outcome: 'accepted', stream_id: agent.id, wipe_request_id: receipt, agent });
const deferred = () => { let release; const promise = new Promise((resolve) => { release = resolve; }); return { promise, release }; };
let wipeQueue = [], readQueue = [], oldRelay = false;
let browserOrigin;
const answer = (res, status, doc) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'private, no-store' }); return res.end(JSON.stringify(doc)); };
const ACTOR = { id: 'act_1', enabled: true, name: 'Juniper', status: 'resting', brain: 'Auto', caps: {}, now: { cost_today: 0 }, asks: [] };
const TIMELINE = { now: null, needs_you: [], entries: [], next_cursor: null, counts: {} };
const calls = [];

const page = (signedIn, fixture) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Dock relay</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<script>
const query = new URLSearchParams(location.search);
if (query.has('theme')) {
    localStorage.setItem('ov_display', JSON.stringify({ seasonal: 'off', scheme: 'manual' }));
    localStorage.setItem('ov_theme', JSON.stringify({ id: query.get('theme') }));
}
</script><script src="/theme-loader.js"></script></head>
<body style="margin:0;background:var(--bg-primary,#111);color:var(--text-primary,#eee);font:14px system-ui">
<div id="a"></div><button id="outside" type="button">Outside</button><div id="t"></div><div id="c"></div>
<script src="/dock-agent.js${fixture ? '?fixture-state=1' : ''}"></script><script src="/dock-timeline.js"></script><script src="/dock-actor.js"></script>
<script>
const token = ${signedIn ? "async () => 'tok-1'" : 'null'};
const mount = () => OpenVibeDockAgent.mount(document.getElementById('a'), { token, meSubject: 'usr_' + String(Number(query.get('case') || '1')).padStart(26, '0'), ...(query.get('direct') ? { base: location.origin } : { frameBase: '/api/frame' }), wipeConfirmMs: Number(query.get('wt') || 20000), wipeStallMs: Number(query.get('ws') || 6000), active: () => true });
window.__da = mount();
window.closeAgent = () => { window.__da.destroy(); };
window.openAgent = () => { window.__da = mount(); };
window.remountDock = () => { window.closeAgent(); window.openAgent(); };
OpenVibeDockTimeline.mount(document.getElementById('t'), { token, frameBase: '/api/frame', active: () => true });
OpenVibeDockActor.mount(document.getElementById('c'), { token, frameBase: '/api/frame', active: () => true });
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/away') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>Other area</title>'); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html',
        'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; frame-src 'none'" }); return res.end(page(u.searchParams.get('in') !== '0', u.searchParams.get('fixture-state') === '1')); }
    for (const f of ['dock-agent.js', 'dock-timeline.js', 'dock-actor.js', 'theme-loader.js']) {
        if (u.pathname !== '/' + f) continue;
        res.writeHead(200, { 'content-type': 'text/javascript' });
        const source = fs.readFileSync(path.join(ROOT, f), 'utf8');
        if (f === 'dock-agent.js' && u.searchParams.get('fixture-state') === '1') {
            // Test the future state machine only on our synthetic HTTP server. No built copy can opt in.
            assert.ok(source.includes('const WIPE_ENABLED = false;'));
            return res.end(source.replace('const WIPE_ENABLED = false;', 'const WIPE_ENABLED = true;'));
        }
        return res.end(source);
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
        const via = req.headers['x-fixture-frame'] === 'true';
        if (!via) calls.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', body: body ? JSON.parse(body) : null });
        // Match Network #1560: relay one POST to the pinned Codes route, preserving JSON body/status;
        // explicit refusal passes through, 5xx/transport failure becomes an ambiguous 202.
        if (u.pathname === '/api/frame/agent-view/wipe' && req.method === 'POST') {
            if (oldRelay) return answer(res, 404, { error: 'not found' });
            const unknown = () => answer(res, 202, { outcome: 'unknown', stream_id: JSON.parse(body).stream_id, error: 'wipe outcome unknown' });
            try {
                const r = await fetch(browserOrigin + '/api/v1/me/agent-view/wipe', { method: 'POST', body, redirect: 'manual',
                    headers: { 'content-type': 'application/json', authorization: req.headers.authorization, 'x-fixture-frame': 'true' } });
                if (r.status >= 500) return unknown();
                return answer(res, r.status, await r.json());
            } catch { return unknown(); }
        }
        if ((u.pathname === '/api/frame/agent-view' || u.pathname === '/api/v1/me/agent-view') && req.method === 'GET') {
            const next = readQueue.shift();
            if (next) {
                const resolved = await next.promise;
                if (Array.isArray(resolved)) return answer(res, ...resolved);
                return answer(res, 200, { agent: resolved });
            }
            return answer(res, 200, { agent: agentDoc });
        }
        if (u.pathname === '/api/v1/me/agent-view/wipe' && req.method === 'POST') {
            const next = wipeQueue.shift();
            if (!next) return answer(res, 500, { error: 'unexpected fixture write' });
            const resolved = await next;
            if (resolved === 'disconnect') {
                // Acceptance may have happened. Interrupt the response body, not an idle keep-alive socket:
                // Chrome can itself reconnect an idle socket before receiving any response headers.
                res.writeHead(200, { 'content-type': 'application/json', 'content-length': '64' });
                res.write('{');
                return setTimeout(() => res.destroy(), 15);
            }
            if (resolved === 'redirect') { res.writeHead(307, { location: '/api/v1/me/agent-view/wipe?duplicate=1' }); return res.end(); }
            const [status, doc] = resolved;
            return answer(res, status, doc);
        }
        if (u.pathname === '/api/frame/agent-view/frame') {
            res.writeHead(200, { 'content-type': 'image/jpeg' });
            return res.end(JPEG);
        }
        if (/^\/api\/frame\/agent-view\/(pause|curtain|mute|end)$/.test(u.pathname)) {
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
    const base = browserOrigin = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dockrelay-'));
    const browser = await h.launch({ tmpDir, args: ['--disable-gpu', '--disable-dev-shm-usage', '--renderer-process-limit=3'] });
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

        await pg.close(); // Stop signed-in background polls before the separate Wipe and signed-out cases.

        const WIPE = 'button[data-act="wipe"]';
        const getButton = `document.querySelector('${WIPE}')`;
        const getStatus = `(document.querySelector('.ovda-wipe-status')?.textContent || '')`;
        const status = async (p, text) => {
            if (await wait(p, `${getStatus}.includes(${JSON.stringify(text)})`, 4000)) return;
            assert.fail(`${text}; actual: ${await p.evaluate(getStatus)}; button: ${await p.evaluate(getButton + '?.outerHTML')}; calls: ${JSON.stringify(calls.slice(-5))}; errors: ${JSON.stringify(p.state.errors.slice(-3))}`);
        };
        const visibleNoSuccess = async (p, why) => assert.ok(await p.evaluate(`
            !(${getButton}?.textContent.includes('Wiped')) && !${getStatus}.includes('Sandbox wiped')
        `), why);
        const posts = () => calls.filter((c) => c.method === 'POST' && c.url.split('?')[0].endsWith('/agent-view/wipe'));
        const reads = () => calls.filter((c) => c.method === 'GET' && c.url.endsWith('/agent-view')).length;
        const press = async (p) => {
            await p.send('Page.bringToFront');
            assert.ok(await p.evaluate(`${getButton}.focus(),document.activeElement === ${getButton}`), 'keyboard starts on the Wipe control');
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
        };
        const show = async (p, next, extra = 'true') => {
            agentDoc = next;
            const before = reads();
            for (let i = 0; i < 50 && reads() === before; ++i) {
                await p.evaluate('void window.__da.refresh(); true');
                await new Promise((r) => setTimeout(r, 30));
            }
            assert.ok(reads() > before, 'the browser read the new scoped view');
            assert.ok(await wait(p, extra, 4000));
            await p.settle({ quietMs: 80, minMs: 80, maxMs: 600 });
        };
        let fixtureCase = 1;
        const open = async (width, theme, direct, waitMs = 16000, stallMs = 3500) => {
            agentDoc = completed(A);
            wipeQueue = []; readQueue = []; oldRelay = false;
            const p = await h.openPage(browser, context, { width, height: 844, block: ['https://*'] });
            await p.goto(`${base}/?theme=${theme}${direct ? '&direct=1' : ''}&wt=${waitMs}&ws=${stallMs}&fixture-state=1&case=${++fixtureCase}`, { quietMs: 100, minMs: 100, maxMs: 4500 });
            assert.ok(await wait(p, `${getButton} && document.documentElement.dataset.theme === '${theme}'`, 5000),
                `the actual Wipe control is visible at ${width} in ${theme}`);
            assert.equal(await p.evaluate(`${getButton}.dataset.stream`), AGENT_LIVE.id);
            return p;
        };

        // Legacy timestamp-only “success” must not pass, even when its timestamp is after the press.
        // This is an intentional old-red check against the previous timestamp heuristic.
        // A release build cannot show Wipe even when the read claims full receipt capability.
        agentDoc = { ...pending(B), wipe_supported: true };
        const offPosts = posts().length;
        for (const [width, theme] of [[390, 'paper'], [390, 'vibe'], [1280, 'paper'], [1280, 'vibe']]) {
            const off = await h.openPage(browser, context, { width, height: 844, block: ['https://*'] });
            await off.goto(`${base}/?theme=${theme}`);
            assert.ok(await wait(off, `document.querySelector('button[data-act="pause"]')`), 'ordinary controls still mount');
            assert.ok(await off.evaluate(`!${getButton}`), 'release copy hides Wipe');
            await off.close();
        }
        assert.equal(posts().length, offPosts);

        let p = await open(390, 'paper', true);
        let legacyView = { ...AGENT_LIVE, wiped_at: new Date(Date.now() + 1000).toISOString() };
        agentDoc = legacyView;
        wipeQueue.push([200, { agent: legacyView }]);
        await p.evaluate(`${getButton}.click()`);
        await status(p, 'this server cannot confirm it');
        await visibleNoSuccess(p, 'a legacy fresh timestamp cannot claim a confirmed reset');
        await p.close();
        console.log('dock-relay-chrome: legacy timestamp cannot confirm');

        // Prove the same wire rule and the live, keyboard-operable surface in all eight cells.
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) for (const direct of [false, true]) {
            p = await open(width, theme, direct);
            const pre = posts().length;
            agentDoc = pending(B);
            wipeQueue.push([200, accepted(B, completed(OTHER, AGENT_LIVE, new Date(Date.now() + 1000).toISOString()))]);
            await press(p);
            await status(p, 'Wipe requested');
            assert.deepEqual(posts().slice(pre).map((x) => [x.url, x.body.stream_id]), [
                [direct ? '/api/v1/me/agent-view/wipe' : '/api/frame/agent-view/wipe', AGENT_LIVE.id],
            ], 'one keyed POST used the current transport and the displayed stream');
            assert.ok(await p.evaluate(`document.activeElement === ${getButton} && ${getButton}.getAttribute('aria-disabled') === 'true'`),
                'pending preserves keyboard focus and exposes the disabled state: ' + await p.evaluate('document.activeElement.outerHTML.slice(0,360)'));
            await p.evaluate(`${getButton}.click()`);
            assert.equal(posts().length, pre + 1, 'duplicate activation is not a second destructive request');
            await visibleNoSuccess(p, 'same ID plus pending stamp cannot complete, even with an old wiped_at');
            await show(p, completed(OTHER));
            await visibleNoSuccess(p, 'a different ID cannot borrow a completed stamp');
            await show(p, { ...completed(B), wipe_requested_at: undefined });
            await visibleNoSuccess(p, 'omitted pending field is not explicit null');
            await show(p, { ...completed(B), wiped_at: 'not a timestamp' });
            await visibleNoSuccess(p, 'invalid timestamp is not confirmation');
            if (direct) await p.evaluate("document.getElementById('outside').focus()");
            await show(p, completed(B));
            await status(p, 'Sandbox wiped.');
            assert.equal(await p.evaluate(`document.activeElement === ${direct ? "document.getElementById('outside')" : getButton}`), true,
                'completion keeps the existing focus, not an older pressed control');
            assert.ok(await p.evaluate(`(() => {
                const b=${getButton}, r=b.getBoundingClientRect();
                return r.width > 0 && r.height >= ${width < 600 ? 44 : 30} && r.right <= innerWidth
                     && document.documentElement.scrollWidth <= innerWidth;
            })()`), 'Wipe remains reachable with no side scroll');
            assert.ok(await p.evaluate(`document.querySelector('.ovda-wipe-status').getAttribute('role') === 'status'`), 'status announces asynchronously');
            await p.close();
            console.log(`dock-relay-chrome: ${direct ? 'direct' : 'Frame'} ${width} ${theme} confirmed and focus retained`);
        }

        // Canonical legacy, uncertainty, explicit refusal, unsupported Frame, and mismatched/malformed acknowledgments.
        for (const [direct, result, notice, unsupported] of [
            [true, [200, accepted(null)], 'this server cannot confirm it'],
            [false, [202, { outcome: 'unknown', stream_id: AGENT_LIVE.id }], 'Wipe outcome unknown'],
            [true, 'disconnect', 'Wipe outcome unknown'],
            [true, 'redirect', 'Wipe outcome unknown'],
            [false, [503, { error: 'did not answer' }], 'Wipe outcome unknown'],
            [true, [409, { code: 'agent_view.stream_changed', detail: 'stream changed on server' }], 'Wipe rejected: stream changed on server'],
            [false, [409, { code: 'agent_view.stream_changed', detail: 'stream changed on server' }], 'Wipe rejected: stream changed on server'],
            [false, null, 'Wipe is not available through this site', true],
            [true, [200, accepted('wrq_AAAAAAAAAAAA')], 'Wipe outcome unknown'],
            [true, [200, accepted(B, AGENT_LIVE_B)], 'Wipe outcome unknown'],
        ]) {
            p = await open(390, 'vibe', direct);
            const pre = posts().length;
            oldRelay = !!unsupported;
            if (!unsupported) wipeQueue.push(result);
            agentDoc = completed(B);
            await press(p);
            await status(p, notice);
            await visibleNoSuccess(p, 'unproven outcomes never announce success');
            const definite = unsupported || notice.startsWith('Wipe rejected');
            assert.equal(await p.evaluate(`${getButton}.textContent.trim()`), definite ? 'Wipe retry' : 'Wipe unconfirmed');
            assert.equal(await p.evaluate(`${getButton}.getAttribute('aria-disabled')`), definite ? null : 'true');
            assert.equal(posts().length, pre + 1, `no second POST on ${unsupported ? 'old Frame' : JSON.stringify(result)}: ${JSON.stringify(posts().slice(pre))}`);
            await p.close();
        }

        // A real accepted-but-pending request stalls and times out without submitting again.
        p = await open(390, 'paper', false, 2400, 350);
        const preStall = posts().length;
        wipeQueue.push([200, accepted(B)]);
        agentDoc = pending(B);
        const brokenView = deferred();
        brokenView.release([503, { error: 'fixture read interrupted' }]);
        readQueue.push(brokenView);
        await press(p);
        await status(p, 'Wipe requested');
        await status(p, 'Wipe stalled');
        await visibleNoSuccess(p, 'the pending ID and temporary read failure cannot confirm');
        await status(p, 'timed out');
        assert.equal(posts().length, preStall + 1, 'no background retry after a pending timeout');
        await p.close();

        // A late acceptance after timeout can still identify its request. It never enables another POST.
        for (const direct of [true, false]) {
            p = await open(1280, 'vibe', direct, 1800, 400);
            const late = deferred();
            wipeQueue.push(late.promise);
            const before = posts().length;
            await press(p);
            await status(p, 'Still waiting for the wipe request to be accepted');
            await status(p, 'timed out');
            await p.evaluate('window.remountDock()');
            await status(p, 'timed out');
            assert.equal(await p.evaluate(`${getButton}.getAttribute('aria-disabled')`), 'true');
            await p.evaluate(`${getButton}.click()`);
            late.release([200, accepted(A)]);
            await show(p, completed(OTHER));
            await visibleNoSuccess(p, 'an unrelated completion cannot confirm the pending request');
            await show(p, completed(A));
            await status(p, 'Sandbox wiped.');
            assert.equal(posts().length, before + 1, 'only the original synthetic POST was sent');
            await p.close();
        }

        // Tab change/reopen and real Back must not adopt another stream's ack or lose ours.
        for (const direct of [true, false]) {
            p = await open(390, 'paper', direct);
            const late = deferred();
            wipeQueue.push(late.promise);
            const before = posts().length;
            await press(p);
            await status(p, 'Sending wipe request');
            await p.evaluate('window.closeAgent()');
            assert.ok(await p.evaluate(`!${getButton}`));
            late.release([200, accepted(B)]);
            agentDoc = pending(B);
            await p.evaluate('window.openAgent()');
            await status(p, 'waiting for the reset');
            assert.equal(await p.evaluate(`${getButton}.getAttribute('aria-disabled')`), 'true');

            await show(p, completed(B, AGENT_LIVE_B), `${getButton}?.dataset.stream === '${AGENT_LIVE_B.id}'`);
            await visibleNoSuccess(p, 'the same-looking receipt on a different stream cannot complete it');
            await show(p, pending(B));
            await status(p, 'waiting for the reset');

            const history = await p.send('Page.getNavigationHistory');
            const original = history.entries[history.currentIndex].id;
            await p.goto(`${base}/away`);
            await p.send('Page.navigateToHistoryEntry', { entryId: original });
            assert.ok(await wait(p, `location.pathname === '/' && ${getButton}?.getAttribute('aria-disabled') === 'true'`, 7000),
                'Back restores the same pending receipt with no Wipe retry');
            await show(p, completed(OTHER));
            await visibleNoSuccess(p, 'wrong receipt after Back');
            await show(p, completed(B));
            await status(p, 'Sandbox wiped.');
            assert.equal(posts().length, before + 1, 'tab changes, reopen and Back never resend');
            await show(p, { ...AGENT_LIVE, mode: 'watch' }, `!${getButton}`);
            await show(p, { ...AGENT_LIVE, state: 'ended' }, `!${getButton}`);
            await p.close();
        }
        agentDoc = AGENT;

        // Signed out: the same three modules ask the relay nothing.
        const before = calls.length;
        const out = await h.openPage(browser, context, { width: 390, height: 800 });
        await out.goto(`${base}/?in=0`, { maxMs: 8000 });
        await new Promise((ok) => setTimeout(ok, 1200));
        assert.strictEqual(calls.length, before, 'a signed-out page asks nothing at all: ' + JSON.stringify(calls.slice(before)));
        assert.ok(!(await out.evaluate(`!!document.querySelector('.ovdac.on')`)), 'and shows no Actor');
    } finally {
        await browser.close();
        server.close();
    }
    console.log('dock relay chrome: the Dock\'s agent modules ask Network\'s /api/frame relay, and nothing without a token');
    console.log('all passed');
    process.exit(0);
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
