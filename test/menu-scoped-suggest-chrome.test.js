'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's suggestions and results belong to the site they are opened on (12-23, plan card 84: "search suggestions
// belong to the current site/filter/page, not generic network trending, and keep the focused line"). On Chat the
// network's first ten held no room of Chat's, so "On Chat" stayed empty; now the menu asks Chat's own (owner=chat)
// beside them, puts them first under "On Chat", drops a scoped answer's rows another site owns, ignores a late answer
// for words already replaced, keeps the box focused with its text, and says when Search failed instead of "nothing".
// Enter's results do the same through /api/frame/query. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-scoped-suggest-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const asked = [];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Rooms · OpenVibe.Chat</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main></main>
<script src="/navbar.js"></script>
<script>
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => {
    const url = new URL(String(u), location.href);
    if (url.hostname === 'openvibe.network' && url.pathname === '/api/frame/suggest') return window.__realFetch('/suggest' + url.search, init);
    if (url.hostname === 'openvibe.network' && url.pathname === '/api/frame/query') return window.__realFetch('/query' + url.search, init);
    if (url.hostname === 'openvibe.network') return new Response('{}', { status: 404 });
    return window.__realFetch(u, init);
  };
  OpenVibeNavbar.init({ service: 'chat', user: null, links: [{ label: 'Rooms', href: '/rooms', icon: 'fa-people-group' }], search: { label: 'OpenVibe.Chat', page: '/search' } });
</script></body></html>`;

// The network's ten: none of them Chat's.
const wide = (q) => Array.from({ length: 10 }, (_, i) => ({ owner: 'video', type: 'vod', id: `v${i}`, title: `${q} clip ${i}`, canonical_url: `https://openvibe.video/v/${i}` }));
const send = (res, status, body, ms) => setTimeout(() => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); }, ms || 0);
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const q = u.searchParams.get('q'), owner = u.searchParams.get('owner');
    if (u.pathname === '/suggest') {
        asked.push(`suggest:${q}:${owner || ''}`);
        if (q === 'zzqx') return send(res, 502, { error: 'bad_gateway' });
        if (!owner) return send(res, 200, { suggestions: wide(q) });
        return send(res, 200, { suggestions: [
            { owner: 'chat', type: 'room', id: 'r1', title: `${q} owls room`, canonical_url: 'https://openvibe.chat/r/night-owls' },
            { owner: 'live', type: 'stream', id: 's1', title: `${q} not Chat's`, canonical_url: 'https://openvibe.live/s/1' },
        ] }, q === 'slow' ? 700 : 0);
    }
    if (u.pathname === '/query') {
        asked.push(`query:${u.searchParams.get('scopes')}:${owner || ''}`);
        const doc = (o, i) => ({ scope: 'network', kind: 'document', owner: o, type: o === 'chat' ? 'room' : 'vod', title: `${q} ${o} ${i}`, url: `https://openvibe.${o}/x/${i}` });
        const results = owner ? [doc('chat', 1), doc('live', 2)] : u.searchParams.get('scopes') === 'web' ? [] : [doc('video', 1), doc('video', 2)];
        return send(res, 200, { results, groups: {}, answer: null, citations: [], route: { explain: [], cost_usd: 0 }, next_cursor: null });
    }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const LIST = `(() => { const out = []; let g = null;
    document.querySelectorAll('.ovs-list > li').forEach((li) => {
        if (li.classList.contains('ovs-group')) { g = { title: li.textContent.trim(), rows: [] }; out.push(g); }
        else if (li.classList.contains('ovs-item') && g) { const t = li.querySelector('.ovs-title'); if (t) g.rows.push(t.textContent); }
    });
    const i = document.querySelector('.ovs-input'), n = document.querySelector('.ovs-list .ovs-note');
    return { groups: out, focused: document.activeElement === i, value: i.value, caret: i.selectionStart, note: n ? n.textContent : '' }; })()`;
const type = (text) => `(() => { const i = document.querySelector('.ovs-input'); i.focus(); i.value = ${JSON.stringify(text)}; i.setSelectionRange(i.value.length, i.value.length); i.dispatchEvent(new Event('input')); return 1; })()`;
const group = (v, title) => (v.groups.find((g) => g.title === title) || { rows: [] }).rows;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-scoped-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await eventually(async () => assert.ok(await p.evaluate('!!document.getElementById("openvibe-search-btn")')));
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
        await eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-input")'), 'the menu opened'));
        await wait(200);

        // A slow scoped answer for "slow", then "night" before it lands: the late answer is never drawn.
        await p.evaluate(type('slow'));
        await wait(300);
        await p.evaluate(type('night'));
        await eventually(async () => assert.ok(group(await p.evaluate(LIST), 'On Chat').length > 0, 'On Chat has rows'));
        await wait(800);   // the slow scoped answer for "slow" would have landed by now
        let v = await p.evaluate(LIST);
        assert.ok(asked.includes('suggest:night:chat') && asked.includes('suggest:night:'), `this site's own and the network's were asked (${asked})`);
        assert.strictEqual(group(v, 'On Chat')[0], 'night owls room', 'this site\'s own room leads "On Chat", though the network\'s ten held none');
        assert.ok(!v.groups.some((g) => g.rows.includes('night not Chat\'s')), 'a scoped answer\'s row another site owns is not shown as this site\'s');
        assert.ok(!v.groups.some((g) => g.rows.some((r) => /^slow /.test(r))), 'the late answer for "slow" was not drawn');
        assert.strictEqual(group(v, 'Across OpenVibe').length, 10, 'the network\'s ten are still there, under Across OpenVibe');
        assert.deepStrictEqual([v.focused, v.value, v.caret], [true, 'night', 5], 'the box kept its focus, its words and the caret');

        // Search failing is said as failing, not as "nothing starts with that".
        await p.evaluate(type('zzqx'));
        await eventually(async () => assert.match((await p.evaluate(LIST)).note, /did not answer/, 'a failed question says so'));
        v = await p.evaluate(LIST);
        assert.ok(!/Nothing starts with that/.test(v.note), 'and never says there is nothing');
        assert.ok(v.focused, 'the box is still focused');

        // Enter: the results view asks this site's own too, and shows them under "On Chat".
        await p.evaluate(type('night'));
        await wait(400);
        await p.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); 1');
        await eventually(async () => assert.deepStrictEqual(group(await p.evaluate(LIST), 'On Chat'), ['night chat 1'], 'the results view shows this site\'s own result, and only its own'));
        assert.ok(asked.includes('query:network:chat'), `the results asked this site's own (${asked})`);
        v = await p.evaluate(LIST);
        assert.deepStrictEqual(group(v, 'Across OpenVibe'), ['night video 1', 'night video 2'], 'the network\'s results follow');
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth - innerWidth'), 0, 'nothing scrolls sideways at 390 px');
        console.log('menu-scoped-suggest-chrome: this site\'s own suggestions and results first, late answers dropped, focus kept, failure said');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
