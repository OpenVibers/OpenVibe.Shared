'use strict';
const serveCss = require('./helpers/serve-css');
// openvibe-shared/ov-views.js (12-16, the owner: "two viewer counts kinda like YouTube … Only show real view counts
// to the creators and admins"): in real Chrome with fetch stubbed in the page:
//   - an impression only after 1 continuous second at 50 %, once per element;
//   - previews at 1 s, 10 s and stop; batching at most 20 events a POST;
//   - player(): a start on play, a pause after a seek with no added seconds, a 15 s heartbeat with cumulative seconds;
//   - open(): 0 at once and 5 s of visible time; chat(): one how:'chat' event for the room's ref;
//   - a stable session id in sessionStorage; counts() with the person's token; none under Global Privacy Control;
//   - countEl draws 1.2k for 1234; with counts.real it is a button and opens the sheet with by_site rows;
//   - [data-ov-view-count] fills itself: from the card's own number with no request, else all of a page's in one read,
//     a card added later too; what could not be read stays empty, never 0 (12-25, "add the views feature to everything else");
//   - auto-attach of [data-ov-view] with data-ov-view-site / -creator; no page errors.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
const files = require('../files');
assert.ok(files.BROWSER.includes('ov-views.js'), 'every site serves ov-views.js');
const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
assert.match(navbar, /'ov-views\.js': '[0-9a-f]{12}'/, 'navbar.js knows its content hash');
assert.match(navbar, /\{ id: 'ov-views-loader', file: 'ov-views\.js', sel: '\[data-ov-view\],\[data-ov-view-count\],\[data-ov-view-open\]', has: \(\) => root\.OpenVibeViews \}/, 'navbar.js loads it for [data-ov-view] and [data-ov-view-count]');
assert.match(navbar, /attributeFilter: \[[^\]]*'data-ov-view'/, 'and watches for one added later');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
assert.strictEqual(pkg.exports['./ov-views'], './ov-views.js', 'exported like ov-emotes');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-views-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en" data-ov-motion="full"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Views</title><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--text-secondary:#a0a9b8;--bg-secondary:#101828;--border:#1f2d47;--accent:#2dd4bf;--shadow-lg:0 8px 32px rgba(0,0,0,.6)}
body{margin:0;background:#0b1220;color:#c3c8d4;font:15px/1.5 system-ui,sans-serif}
.spacer{height:1400px}.card{height:200px;margin:20px;background:#131c2e}
#later{position:fixed;left:20px;top:100px;z-index:5}</style>
<script>
window.__calls = [];
window.__fakeCounts = { views: 1234 };
window.fetch = function (url, init) {
    var u = String(url), o = init || {};
    var rec = { url: u, method: o.method || 'GET', body: o.body ? JSON.parse(o.body) : null, headers: o.headers || {}, credentials: o.credentials, keepalive: !!o.keepalive };
    window.__calls.push(rec);
    if (u.indexOf('/views/counts') !== -1) {
        return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ counts: { 'live:clip:99': window.__fakeCounts } }); } });
    }
    return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ results: [] }); } });
};
</script>
<script src="/shared/ov-views.js"></script></head>
<body>
<div class="spacer"></div>
<div id="imp" class="card">impression card</div>
<div class="spacer"></div>
<div id="later"></div>
<p><span id="c1"></span> <span id="c2"></span></p>
<video id="vid" width="320" height="180"></video>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const HEADERS_OK = (call) => {
    const hdr = call.headers || {};
    const auth = hdr.Authorization || hdr.authorization || '';
    return auth;
};

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-views-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1000, height: 600 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate('!!window.OpenVibeViews')), { timeout: 5000 });

        const calls = () => p.evaluate('window.__calls');
        const events = async () => {
            const cs = await calls();
            const out = [];
            for (const c of cs) if (c.method === 'POST' && c.body && Array.isArray(c.body.events)) for (const e of c.body.events) out.push(e);
            return out;
        };
        const eventsFor = async (kind, id, how) => (await events()).filter((e) => e.ref && e.ref.kind === kind && e.ref.id === id && (!how || e.how === how));

        // open(): 0 at once, then 5 s of visible time.
        await p.evaluate(`OpenVibeViews.open({ service: 'live', kind: 'stream', id: 'open1' })`);
        await h.eventually(async () => {
            const es = await eventsFor('stream', 'open1', 'open');
            assert.ok(es.some((e) => e.seconds === 0), 'open sends 0 at once');
        }, { timeout: 5000 });

        // An impression: 0.5 s on screen does not count; 1 continuous second at 50 % does, once per element.
        await p.evaluate(`(() => {
            const el = document.getElementById('imp');
            OpenVibeViews.track(el, { service: 'live', kind: 'clip', id: 'imp1' });
            el.scrollIntoView({ block: 'center' });
        })()`);
        await sleep(500);
        await p.evaluate(`window.scrollTo(0, 0)`);
        await sleep(2300);
        assert.strictEqual((await eventsFor('clip', 'imp1', 'impression')).length, 0, 'half a second on screen is not an impression');
        await p.evaluate(`document.getElementById('imp').scrollIntoView({ block: 'center' })`);
        await h.eventually(async () => {
            const es = await eventsFor('clip', 'imp1', 'impression');
            assert.strictEqual(es.length, 1, 'one impression after a continuous second at 50 %');
            assert.strictEqual(es[0].seconds, 1);
            assert.strictEqual(es[0].ref.site, 'web', 'the page\'s site fills ref.site');
            assert.strictEqual(es[0].how, 'impression');
        }, { timeout: 6000 });

        // player(): start, a seek adds nothing, a pause-then-resume sends no start, a waiting gap adds no seconds,
        // cumulative seconds and a 15 s heartbeat.
        await p.evaluate(`(() => {
            const v = document.getElementById('vid');
            OpenVibeViews.player(v, { service: 'live', kind: 'clip', id: 'play1' });
            v.dispatchEvent(new Event('play'));
        })()`);
        await h.eventually(async () => {
            const es = (await eventsFor('clip', 'play1')).filter((e) => e.start === true);
            assert.strictEqual(es.length, 1, 'a play sends a start');
            assert.strictEqual(es[0].how, 'watch');
            assert.strictEqual(es[0].seconds, 0);
        }, { timeout: 5000 });
        await p.evaluate(`document.getElementById('vid').dispatchEvent(new Event('playing'))`);
        await sleep(1100);
        await p.evaluate(`(() => {
            const v = document.getElementById('vid');
            try { v.currentTime = 45; } catch (e) {}
            v.dispatchEvent(new Event('pause'));
            v.dispatchEvent(new Event('play'));
            v.dispatchEvent(new Event('playing'));
        })()`);
        await sleep(150);
        await p.evaluate(`document.getElementById('vid').dispatchEvent(new Event('waiting'))`);
        await sleep(2500);
        await p.evaluate(`(() => {
            const v = document.getElementById('vid');
            v.dispatchEvent(new Event('playing'));
            setTimeout(function () { v.dispatchEvent(new Event('pause')); }, 150);
        })()`);
        let pausedAt = null;
        await h.eventually(async () => {
            const es = (await eventsFor('clip', 'play1')).filter((e) => e.start !== true);
            assert.ok(es.length >= 3, 'the pauses and the resume are normal events');
            pausedAt = es[0].seconds;
            assert.ok(es[0].seconds >= 1, `watched seconds count (${es[0].seconds})`);
            assert.ok(es[0].seconds <= 4, `a seek does not add seconds (${es[0].seconds})`);
            const last = es[es.length - 1].seconds;
            assert.ok(last <= 2, `a waiting gap adds no seconds (${last})`);
            const starts = (await eventsFor('clip', 'play1')).filter((e) => e.start === true);
            assert.strictEqual(starts.length, 1, 'a resume after a pause sends no start');
        }, { timeout: 6000 });
        await p.evaluate(`(() => {
            const v = document.getElementById('vid');
            v.dispatchEvent(new Event('play'));
            v.dispatchEvent(new Event('playing'));
        })()`);
        await h.eventually(async () => {
            const es = (await eventsFor('clip', 'play1')).filter((e) => e.start !== true);
            assert.ok(es.length >= 4, 'the next resume is a normal event');
            const starts = (await eventsFor('clip', 'play1')).filter((e) => e.start === true);
            assert.strictEqual(starts.length, 1, 'still no start on resume');
        }, { timeout: 5000 });

        // preview(): cumulative seconds at 1 s, 10 s and stop.
        await p.evaluate(`(() => {
            const pv = OpenVibeViews.preview({ service: 'media', kind: 'clip', id: 'prev1' }, 42);
            pv.tick(0.5);
            window.__noEmitYet = true;
            pv.tick(0.5);
            pv.tick(9);
            pv.stop();
        })()`);
        await h.eventually(async () => {
            const es = await eventsFor('clip', 'prev1', 'preview');
            assert.deepStrictEqual(es.map((e) => e.seconds), [1, 10, 10], 'preview at 1 s, 10 s and stop');
            assert.ok(es.every((e) => e.of_seconds === 42), 'of_seconds carried');
        }, { timeout: 6000 });

        // Batching: 25 events, at most 20 a POST, more than one POST.
        await p.evaluate(`(() => {
            for (let i = 0; i < 25; i++) OpenVibeViews.preview({ service: 'media', kind: 'clip', id: 'batch' + i }).tick(1);
        })()`);
        await h.eventually(async () => {
            const es = (await events()).filter((e) => /^batch\d+$/.test(e.ref.id));
            assert.strictEqual(es.length, 25, 'all 25 queued events sent');
        }, { timeout: 8000 });
        const posts = (await calls()).filter((c) => c.method === 'POST');
        for (const c of posts) {
            assert.ok(c.body && Array.isArray(c.body.events) && c.body.events.length <= 20, `at most 20 events a POST (${c.body && c.body.events && c.body.events.length})`);
            assert.strictEqual(c.url, 'https://openvibe.media/api/v1/views');
            assert.strictEqual(c.credentials, 'omit');
            assert.strictEqual(c.keepalive, true, 'keepalive for pagehide');
            assert.strictEqual(HEADERS_OK(c), '', 'signed out: no Authorization');
        }
        assert.ok(posts.filter((c) => c.body.events.some((e) => /^batch\d+$/.test(e.ref.id))).length >= 2, 'the 25 events took more than one POST');

        // open(): the 5 s dwell event.
        await h.eventually(async () => {
            const es = await eventsFor('stream', 'open1', 'open');
            assert.ok(es.some((e) => e.seconds === 5), 'open sends the 5 s dwell');
        }, { timeout: 12000 });

        // chat(): a post recorded once, marked how 'chat' on the room's ref.
        await p.evaluate(`OpenVibeViews.chat({ service: 'chat', kind: 'room', id: 'room1', creator: 'usr_creator1' })`);
        await h.eventually(async () => {
            const es = await eventsFor('room', 'room1', 'chat');
            assert.strictEqual(es.length, 1, 'chat sends one event');
            assert.strictEqual(es[0].seconds, 1);
            assert.strictEqual(es[0].ref.site, 'web', 'the page site fills ref.site');
            assert.strictEqual(es[0].ref.creator, 'usr_creator1');
        }, { timeout: 6000 });

        // Auto-attach, now and when added later, with data-ov-view-site and data-ov-view-creator.
        await p.evaluate(`(() => {
            document.getElementById('later').innerHTML = '<div id="auto2" data-ov-view="live:clip:auto2" data-ov-view-site="media" data-ov-view-creator="creator-7" style="width:120px;height:80px">auto</div>';
        })()`);
        await h.eventually(async () => {
            const es = await eventsFor('clip', 'auto2', 'impression');
            assert.strictEqual(es.length, 1, 'a data-ov-view element added later is tracked');
            assert.strictEqual(es[0].ref.site, 'media');
            assert.strictEqual(es[0].ref.creator, 'creator-7');
        }, { timeout: 6000 });

        // counts(): refs as JSON, real=1 and the person's token when real is true.
        await p.evaluate(`window.OpenVibeNavbar = { token: function () { return 'tok-abc-123'; } }`);
        const got = await p.evaluate(`OpenVibeViews.counts([{ service: 'live', kind: 'clip', id: '99' }], { real: true })`);
        assert.strictEqual(got['live:clip:99'].views, 1234, 'counts answers keyed by service:kind:id');
        const getCall = (await calls()).filter((c) => c.method === 'GET' && c.url.indexOf('/views/counts') !== -1).pop();
        assert.ok(getCall, 'a counts GET');
        const u = new URL(getCall.url);
        assert.strictEqual(u.origin + u.pathname, 'https://openvibe.media/api/v1/views/counts');
        assert.deepStrictEqual(JSON.parse(u.searchParams.get('refs')), [{ service: 'live', kind: 'clip', id: '99' }], 'refs as JSON');
        assert.strictEqual(u.searchParams.get('real'), '1', 'real=1 when real is asked');
        assert.strictEqual(getCall.credentials, 'omit');
        assert.strictEqual(HEADERS_OK(getCall), 'Bearer tok-abc-123', 'with the person\'s token');

        // Under Global Privacy Control: no Authorization on reads or posts, public events still count.
        await p.evaluate(`Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })`);
        await p.evaluate(`OpenVibeViews.counts([{ service: 'live', kind: 'clip', id: '99' }], { real: true })`);
        const privGet = (await calls()).filter((c) => c.method === 'GET' && c.url.indexOf('/views/counts') !== -1).pop();
        assert.strictEqual(HEADERS_OK(privGet), '', 'no Authorization under Global Privacy Control');
        await p.evaluate(`OpenVibeViews.preview({ service: 'media', kind: 'clip', id: 'priv1' }).tick(1)`);
        await h.eventually(async () => {
            const es = await eventsFor('clip', 'priv1', 'preview');
            assert.strictEqual(es.length, 1, 'public events still count');
        }, { timeout: 6000 });
        const privPost = (await calls()).filter((c) => c.method === 'POST' && c.body.events.some((e) => e.ref.id === 'priv1')).pop();
        assert.strictEqual(HEADERS_OK(privPost), '', 'no Authorization on the post either');
        await p.evaluate(`Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true })`);

        // countEl: the eye and 1.2k for 1234; with counts.real a button and the sheet.
        await p.evaluate(`(() => {
            const c1 = document.getElementById('c1');
            OpenVibeViews.countEl(c1, { service: 'live', kind: 'clip', id: '99' }, { views: 1234 });
            const c2 = document.getElementById('c2');
            OpenVibeViews.countEl(c2, { service: 'live', kind: 'clip', id: '99' }, {
                views: 1234,
                real: { people: 42, watched: 40, engaged: 21, completed: 12, watch_seconds: 1234, avg_watch_seconds: 31, click_through: 0.2, bot_share: 0.05,
                    by_site: [{ site: 'live', views: 900, watched: 30 }, { site: 'media', views: 334, watched: 10 }] },
            });
        })()`);
        const drawn = await p.evaluate(`(() => {
            const c1 = document.getElementById('c1'), c2 = document.getElementById('c2');
            return { t1: c1.textContent, svg1: !!c1.querySelector('svg'), role1: c1.getAttribute('role'), role2: c2.getAttribute('role'), tab2: c2.getAttribute('tabindex'), label2: c2.getAttribute('aria-label') };
        })()`);
        assert.ok(drawn.t1.indexOf('1.2k') !== -1, `1234 draws 1.2k (${drawn.t1})`);
        assert.ok(drawn.svg1, 'an eye glyph');
        assert.strictEqual(drawn.role1, null, 'a plain count is not a button');
        assert.strictEqual(drawn.role2, 'button', 'with counts.real it is a button');
        assert.strictEqual(drawn.tab2, '0');
        const opened = await p.evaluate(`(() => {
            document.getElementById('c2').click();
            const d = document.querySelector('[role="dialog"]');
            return d ? { label: d.getAttribute('aria-label'), text: d.textContent, sites: d.querySelectorAll('.ov-view-site').length, rows: d.querySelectorAll('.ov-view-row').length } : null;
        })()`);
        assert.ok(opened, 'the press opens the sheet');
        assert.ok(opened.label && opened.label.length > 5, 'the dialog has a label');
        for (const k of ['People', 'Watched', 'Engaged', 'Completed', 'Watch time', 'Average watch', 'Click-through', 'Bot share', 'Live', 'Media']) assert.ok(opened.text.indexOf(k) !== -1, `sheet shows ${k}`);
        assert.strictEqual(opened.rows, 8, 'eight real-number rows');
        assert.strictEqual(opened.sites, 2, 'two by_site rows');
        assert.ok(opened.text.indexOf('900 views / 30 watched') !== -1, 'by_site shows views / watched');
        assert.ok(opened.text.indexOf('334 views / 10 watched') !== -1);
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
        assert.strictEqual(await p.evaluate(`!!document.querySelector('[role="dialog"]')`), false, 'Escape closes it');
        await p.evaluate(`document.getElementById('c2').click()`);
        await sleep(80);
        await p.evaluate(`document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
        assert.strictEqual(await p.evaluate(`!!document.querySelector('[role="dialog"]')`), false, 'an outside click closes it');

        // The session id: stable within the page, 16–32 chars of [A-Za-z0-9_-].
        const sess = await p.evaluate(`sessionStorage.getItem('ov_view_session')`);
        assert.match(sess || '', /^[A-Za-z0-9_-]{16,32}$/, 'the session id in sessionStorage');
        const all = await events();
        assert.ok(all.length >= 25);
        assert.ok(all.every((e) => e.session === sess), 'every event carries the same session id');

        // The 15 s heartbeat with cumulative seconds.
        await h.eventually(async () => {
            const beats = (await eventsFor('clip', 'play1')).filter((e) => e.start !== true && e.seconds >= 15);
            assert.ok(beats.length >= 1, 'a 15 s heartbeat');
            assert.ok(beats[0].seconds >= pausedAt + 14, `cumulative seconds (${beats[0].seconds})`);
            const starts = (await eventsFor('clip', 'play1')).filter((e) => e.start === true);
            assert.strictEqual(starts.length, 1, 'one start for the whole video');
        }, { timeout: 22000 });

        // One impression per element even after leaving and coming back.
        assert.strictEqual((await eventsFor('clip', 'imp1', 'impression')).length, 1, 'still one impression for the element');

        assert.deepStrictEqual(errors, [], 'no page errors');
        // A card that asks for its number: given by the server, read with the others, standing alone, added later, unreadable.
        await p.evaluate(`(() => {
            window.__calls.length = 0; const real = window.fetch;
            window.fetch = (url, init) => { const u = String(url); if (!u.includes('/views/counts')) return real(url, init); window.__calls.push({ url: u, counts: true });
                const refs = JSON.parse(new URL(u).searchParams.get('refs')); if (refs.some((x) => x.id === 'broken')) return Promise.reject(new Error('away'));
                return Promise.resolve({ ok: true, status: 200, json: async () => ({ counts: Object.fromEntries(refs.map((x, i) => [x.service + ':' + x.kind + ':' + x.id, { views: x.id === 'none' ? 0 : x.id === 'unknown' ? null : 1500 + i }])) }) }); };
            const host = document.createElement('div'); host.id = 'cards'; document.body.appendChild(host);
            host.innerHTML = '<a data-ov-view="community:paste:given" data-ov-views="87"><span id="n1" data-ov-view-count></span></a><a data-ov-view="community:paste:read"><span id="n2" data-ov-view-count></span></a>'
                + '<a data-ov-view="blog:post:none"><span id="n3" data-ov-view-count></span></a><span id="n4" data-ov-view-count="wiki:page:alone"></span><span id="n5" data-ov-view-count></span>';
        })()`);
        await sleep(400);
        const said = async (ids) => p.evaluate(`${JSON.stringify(ids)}.map((i) => document.getElementById(i).textContent)`);
        assert.deepStrictEqual(await said(['n1', 'n2', 'n3', 'n4', 'n5']), ['87', '1.5k', '0', '1.5k', ''], 'each card says its number; one that names nothing says nothing');
        assert.strictEqual(await p.evaluate('window.__calls.filter((c) => c.counts).length'), 1, 'the page asked once for all of them, and not for the one it was given');
        assert.strictEqual(await p.evaluate(`document.getElementById('n1').getAttribute('aria-label')`), '87 views');
        await p.evaluate(`(() => { const a = document.createElement('a'); a.setAttribute('data-ov-view', 'news:brief:later'); a.innerHTML = '<span id="n6" data-ov-view-count></span>'; document.getElementById('cards').appendChild(a); })()`);
        await sleep(300);
        assert.deepStrictEqual(await said(['n6']), ['1.5k'], 'a card that comes later is filled as well');
        await p.evaluate(`(() => { const a = document.createElement('a'); a.setAttribute('data-ov-view', 'news:brief:broken'); a.innerHTML = '<span id="n7" data-ov-view-count></span>'; document.getElementById('cards').appendChild(a); })()`);
        await sleep(300);
        assert.deepStrictEqual(await said(['n7']), [''], 'a number that could not be read is left out, never a 0');
        // A place that names another item than its card takes that one's number, not the card's and not a 0; a name in capitals is the store's.
        await p.evaluate(`document.getElementById('cards').insertAdjacentHTML('beforeend', '<a data-ov-view="community:paste:given2" data-ov-views="87"><span id="n8" data-ov-view-count="wiki:page:other"></span></a><span id="n9" data-ov-view-count="Wiki:Page:Start"></span>')`);
        await sleep(300);
        assert.deepStrictEqual(await said(['n8', 'n9']), ['1.5k', '1.5k'], 'its own item, and the name as the store has it');
        // A place that is named later, and one used for another item (a row that is filled again): the old number never stays.
        await p.evaluate(`(() => { const a = document.createElement('span'); a.id = 'n10'; document.getElementById('cards').appendChild(a); setTimeout(() => a.setAttribute('data-ov-view-count', 'blog:post:late'), 50); })()`);
        await sleep(400);
        assert.deepStrictEqual(await said(['n10']), ['1.5k'], 'named after it was there');
        await p.evaluate(`document.getElementById('n1').closest('a').setAttribute('data-ov-views', '9')`);
        await p.evaluate(`document.getElementById('n10').setAttribute('data-ov-view-count', 'blog:post:broken')`);
        assert.deepStrictEqual(await said(['n1', 'n10']), ['9', ''], 'the new number at once; without one, no longer the old');
        await sleep(300);
        assert.deepStrictEqual(await said(['n10']), [''], 'and it stays out when it cannot be read');
        // The card's own number changes: a place in it that names another item keeps its number and asks nothing again.
        const asks = () => p.evaluate('window.__calls.filter((c) => c.counts).length');
        const before = await asks();
        await p.evaluate(`document.getElementById('n8').closest('a').setAttribute('data-ov-views', '88')`);
        await sleep(200);
        assert.deepStrictEqual([await said(['n8']), await asks()], [['1.5k'], before], 'the other item\'s number stays');
        // A place moved to another card says that one's; one that asks no longer says nothing.
        await p.evaluate(`(() => { const b = document.createElement('a'); b.id = 'b'; b.setAttribute('data-ov-view', 'community:paste:b'); b.setAttribute('data-ov-views', '12'); document.getElementById('cards').appendChild(b); b.appendChild(document.getElementById('n2')); document.getElementById('n4').removeAttribute('data-ov-view-count'); })()`);
        await sleep(200);
        assert.deepStrictEqual(await said(['n2', 'n4']), ['12', ''], 'moved to card b, and asked no longer');
        assert.strictEqual(await p.evaluate(`document.getElementById('n4').hasAttribute('aria-label')`), false);
        // A list that uses the place for a title now: the title and its label stay, whether a number was drawn there or still on its way.
        await p.evaluate(`(() => { const w = document.createElement('span'); w.id = 'n11'; w.setAttribute('data-ov-view-count', 'wiki:page:waits'); document.getElementById('cards').appendChild(w); })()`);
        await sleep(20);
        await p.evaluate(`for (const id of ['n9', 'n11']) { const e = document.getElementById(id); e.removeAttribute('data-ov-view-count'); e.textContent = 'A title'; e.setAttribute('aria-label', 'A title, by somebody'); }`);
        await sleep(300);
        assert.deepStrictEqual(await said(['n9', 'n11']), ['A title', 'A title'], 'the page\'s own words stay');
        assert.deepStrictEqual(await p.evaluate(`['n9', 'n11'].map((i) => document.getElementById(i).getAttribute('aria-label'))`), ['A title, by somebody', 'A title, by somebody']);
        // An answer that knows no number is no 0.
        await p.evaluate(`document.getElementById('cards').insertAdjacentHTML('beforeend', '<span id="n12" data-ov-view-count="wiki:page:unknown"></span>')`);
        await sleep(300);
        assert.deepStrictEqual(await said(['n12']), [''], 'not known: nothing');
        // A site gave a place the creator's own numbers, then uses it for another item that cannot be read: no old number, no old details on a click.
        await p.evaluate(`(() => { const e = document.createElement('span'); e.id = 'n13'; e.setAttribute('data-ov-view-count', 'wiki:page:mine'); document.getElementById('cards').appendChild(e); window.OpenVibeViews.countEl(e, { service: 'wiki', kind: 'page', id: 'mine' }, { views: 87, real: { views: 90 } }); })()`);
        await sleep(300);
        assert.deepStrictEqual(await p.evaluate(`(() => { const e = document.getElementById('n13'); return [e.textContent, e.getAttribute('role')]; })()`), ['87', 'button'], 'the site\'s own drawing stays when the public number comes');
        await p.evaluate(`document.getElementById('n13').setAttribute('data-ov-view-count', 'wiki:page:broken')`);
        await sleep(300);
        assert.deepStrictEqual(await p.evaluate(`(() => { const e = document.getElementById('n13'), n = document.querySelectorAll('[role=dialog]').length; e.click(); return [e.textContent, e.getAttribute('role'), e.getAttribute('aria-label'), document.querySelectorAll('[role=dialog]').length - n]; })()`), ['', null, null, 0]);
        // The site renames a place and draws the new item's own numbers in one go: they stay. A place drawn for one item that is marked for another says the marked one's.
        const own = `(id, item, views) => window.OpenVibeViews.countEl(document.getElementById(id), { service: 'wiki', kind: 'page', id: item }, { views, real: { views } })`;
        await p.evaluate(`(() => { const own = ${own}; document.getElementById('cards').insertAdjacentHTML('beforeend', '<span id="n14" data-ov-view-count="wiki:page:a"></span><span id="n15"></span>'); own('n14', 'a', 5); own('n15', 'a', 5); })()`);
        await sleep(300);
        await p.evaluate(`(() => { const own = ${own}; document.getElementById('n14').setAttribute('data-ov-view-count', 'wiki:page:broken'); own('n14', 'broken', 6); document.getElementById('n15').setAttribute('data-ov-view-count', 'wiki:page:b'); })()`);
        await sleep(300);
        assert.deepStrictEqual(await p.evaluate(`['n14', 'n15'].map((i) => { const e = document.getElementById(i); return [e.textContent, e.getAttribute('role')]; })`), [['6', 'button'], ['1.5k', null]]);
        // The site empties a place it drew itself and writes the new number on it: that one is drawn.
        await p.evaluate(`(() => { const own = ${own}; document.getElementById('cards').insertAdjacentHTML('beforeend', '<span id="n16"></span>'); own('n16', 'a', 5); })()`);
        await p.evaluate(`(() => { const e = document.getElementById('n16'); e.textContent = ''; e.setAttribute('data-ov-view-count', 'wiki:page:a'); e.setAttribute('data-ov-views', '9'); })()`);
        await sleep(100);
        assert.deepStrictEqual(await said(['n16']), ['9']);
        // A list that uses a card again for another item: that one's impression counts too, the first one's not twice.
        await p.evaluate(`(() => { const a = document.createElement('div'); a.id = 'again'; a.style.cssText = 'position:fixed;top:0;left:0;width:200px;height:80px'; a.setAttribute('data-ov-view', 'news:brief:rowone'); document.body.appendChild(a); })()`);
        await sleep(1400);
        await p.evaluate(`document.getElementById('again').setAttribute('data-ov-view', 'news:brief:rowtwo')`);
        await sleep(1400);
        await p.evaluate(`dispatchEvent(new Event('pagehide'))`);   // what waits to be sent goes now
        const seen = await p.evaluate(`window.__calls.filter((c) => !c.counts).map((c) => JSON.stringify(c)).join(' ')`);
        for (const id of ['rowone', 'rowtwo']) assert.strictEqual(seen.split(id).length - 1, 1, `news:brief:${id} is counted once: ${seen.slice(-600)}`);
        // A page says what it shows with data-ov-view-open: one open per item, also when Boost swaps the page in place, and the page before is stopped.
        await p.evaluate(`(() => { window.__calls.length = 0; const m = document.createElement('main'); m.id = 'page'; m.setAttribute('data-ov-view-open', 'news:brief:pageone'); m.innerHTML = '<h1>One</h1>'; document.body.appendChild(m); })()`);
        await sleep(300);
        await p.evaluate(`document.getElementById('page').replaceWith(document.getElementById('page').cloneNode(true))`);   // drawn again: the same page
        await sleep(1300);
        await p.evaluate(`(() => { const m = document.getElementById('page'); m.setAttribute('data-ov-view-open', 'news:brief:pagetwo'); m.innerHTML = '<h1>Two</h1>'; })()`);
        await sleep(300);
        await p.evaluate(`document.getElementById('page').remove()`);   // a page that counts nothing
        await sleep(300);
        await p.evaluate(`dispatchEvent(new Event('pagehide'))`);
        const pages = (await p.evaluate(`window.__calls.filter((c) => c.body).flatMap((c) => c.body.events || [])`)).filter((x) => x.how === 'open' && /^page/.test(x.ref.id)).map((x) => `${x.ref.id} ${x.seconds}`);
        assert.deepStrictEqual(pages, ['pageone 0', 'pageone 1', 'pagetwo 0', 'pagetwo 0'], 'each page once, with its time when it is left, and nothing after');
        console.log('ov-views-chrome: impressions, previews, player heartbeats, open dwell, counts, real sheet, auto-attach, session');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
