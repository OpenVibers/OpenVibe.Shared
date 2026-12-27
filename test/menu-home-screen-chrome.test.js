'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's You and Feed tabs, redone (plan 2026-11-09, ov-home.js), in a real headless Chrome:
//   You: the home grid of the most popular places until the person arranges it, the Tools and Build folders (open in place); a
//   long-press starts Edit and the same press drags an app to a new place; in Edit the arrow keys move the focused
//   app and − takes it off Home; All apps (N), every app from A to Z, puts it back with a long press (+ only
//   while arranging); the Tools folder shows tools with their own icons
//   and the count of all; your own groups (hold an app over another, name it; Shift and an arrow; − takes one out); the arrangement is kept on the device and sent to Network (PUT /api/v1/me/home-screen);
//   signed in, the Actor strip is on top (or the invitation) and Recent shows the last places opened.
//   Feed: today's numbers when Network answers, the wall from Community's pulse with back-to-back "went live" items in
//   one row of names, Show more when there is more, and the composer only when Community says the person can post.
//   Nothing runs off a 390 px screen. Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-home-screen-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const SITES = ['live', 'chat', 'community', 'video', 'pics', 'download', 'design', 'games', 'space', 'codes', 'news', 'tools', 'bot', 'fun']
    .map((id, i) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), url: `https://openvibe.${id}/`, icon: id, group: i < 10 ? 'play' : 'more' }))
    .concat([{ id: 'ai', name: 'AI', url: 'https://openvibe.exchange/', icon: 'ai', group: 'build' }, { id: 'run', name: 'Run', url: 'https://openvibe.run/', icon: 'run', group: 'build' }]);
const FRAME = { nav: SITES, groups: [{ id: 'play', name: 'Play' }, { id: 'more', name: 'More' }, { id: 'build', name: 'Build' }], soon: [], footer: {} };
const CATALOG = { families: [], tools: Array.from({ length: 30 }, (_, i) => ({ name: `Tool ${i + 1}`, icon: ['pdf', 'image', 'qr', 'audio'][i % 4], url: `https://openvibe.tools/t${i + 1}`, tagline: 'a tool' })) };
const PULSE = { items: [
    { title: 'ada went live: Coding at night', url: 'https://openvibe.live/ada', occurred_at: new Date(Date.now() - 60e3).toISOString(), ref: { service: 'live' } },
    { title: 'bo went live: Morning stream', url: 'https://openvibe.live/bo', occurred_at: new Date(Date.now() - 120e3).toISOString(), ref: { service: 'live' } },
    { title: 'A new clip: the jump', url: 'https://openvibe.video/c/1', occurred_at: new Date(Date.now() - 3600e3).toISOString(), ref: { service: 'video' } },
    { title: '<img src=x onerror="window.pwned=1"> a post', url: 'https://openvibe.community/p/1', occurred_at: new Date(Date.now() - 7200e3).toISOString(), ref: { service: 'community' } },
], next_cursor: 'c2' };
const FEED_V2 = { items: [
    { id: 'p:1', kind: 'pic', title: 'Ada shared a new photo', text: 'A sunny sky', actor: { name: 'Ada' }, site: 'community', site_name: 'Community', url: 'https://openvibe.community/p/1', at: new Date().toISOString(), counts: {} },
    { id: 'p:2', kind: 'clip', title: 'Bo shared a clip', text: 'A new trick', actor: { name: 'Bo' }, site: 'video', site_name: 'Video', url: 'https://openvibe.video/c/1', at: new Date().toISOString(), counts: {} },
], next_cursor: null };
const TODAY = { people: { today: 1204, series: [800, 900, 1000, 1204] }, streams: { today: 37, series: [20, 30, 37] }, posts: { today: 210 }, videos: { today: 12 } };

const signedUser = (privateProfile) => `{ id: 'u1', subject: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ', username: 'ada', display_name: 'Ada', profile_public: ${privateProfile ? 0 : 1} }`;
const page = (signed, privateProfile = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Home</title><link rel="icon" href="data:,">
<script>
  window.__calls = [];
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u); window.__calls.push({ u: s, m: (o && o.method) || 'GET', body: o && o.body, auth: o && o.headers && (o.headers.Authorization || o.headers.authorization) || '' });
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s.startsWith('https://openvibe.network/api/catalog.json')) return J(${JSON.stringify(CATALOG)});
    if (s.startsWith('https://openvibe.network/api/v1/frame/today')) return J(${JSON.stringify(TODAY)});
    if (s.startsWith('https://openvibe.network/api/v1/changelog')) return J({ entries: [
      { service: 'live', subject: 'Go live from a phone: the Dock no longer covers the button (#711)', deployed_at: new Date(Date.now() - 3600e3).toISOString(), major: true },
      { service: 'live', subject: 'openvibe-shared v4.158.0 (was v4.157.0) (#712)', deployed_at: new Date(Date.now() - 600e3).toISOString() },
      { service: 'video', subject: 'Clips play from where you left off.', deployed_at: new Date(Date.now() - 7200e3).toISOString() } ] });
    if (s.startsWith('https://openvibe.network/api/history')) return J({ items: [{ title: 'A stream', url: 'https://openvibe.live/ada', service: 'live', updated_at: new Date().toISOString() }, { title: 'A pic', url: 'https://openvibe.pics/1', service: 'pics', updated_at: new Date(Date.now() - 1000).toISOString() }], services: [{ service: 'live', count: 5 }, { service: 'pics', count: 2 }] });
    if (s.startsWith('https://openvibe.network/api/v1/me/home-screen')) return (o && o.method === 'PUT') ? J({ ok: true }) : J({}, false, 404);
    if (s === 'https://openvibe.network/api/frame/attachments') return J({ attachment: { media_id: 'med_01ABCDEFGHJKMNPQRSTVWXYZ0' + (window.__calls.filter((c) => c.u === s).length) } }, true, 201);
    if (s === 'https://openvibe.media/api/v1/attachments') return J({ id: 'att_01ABCDEFGHJKMNPQRSTVWXYZ01' }, true, 201);
    if (s === 'https://openvibe.network/api/frame/posts') return J({ id: 7 }, true, 201);
    if (s === 'https://openvibe.chat/api/dm/conversations') return J({ conversations: [] });
    if (s === 'https://openvibe.chat/api/vibe/conversations') return J({ count: 4, conversations: [{ name: 'Read https://…', last_message_at: new Date().toISOString() }] });
    if (location.search.includes('feedv2=1') && s.startsWith('https://openvibe.network/api/frame/feed/examples')) return J({ examples: [{ text: 'New photos' }, { text: 'Clips from today' }, { text: 'Ada' }] });
    if (location.search.includes('feedv2=1') && s.startsWith('https://openvibe.network/api/frame/feed/search')) return J({ items: ${JSON.stringify(FEED_V2.items.slice(0, 1))}, next_cursor: null });
    if (location.search.includes('feedv2=1') && s.startsWith('https://openvibe.network/api/frame/feed?')) return J(${JSON.stringify(FEED_V2)});
    if (s.startsWith('https://openvibe.network/api/frame/wall')) return J(Object.assign({}, ${JSON.stringify(PULSE)}, s.includes('after=c2') ? { items: [{ title: 'An older post', url: 'https://openvibe.community/p/0', occurred_at: new Date(Date.now() - 86400e3).toISOString(), ref: { service: 'community' } }], next_cursor: null } : {}, {}));
    // 4.242.0: your Actor and your agents' faces come through the Frame (every site's connect-src allows openvibe.network).
    if (s === 'https://openvibe.network/api/frame/actor/faces') return J({ agents: [{ id: 'agt_jun', name: 'Juniper', avatar_url: null, hue: 258, glyph: 'spark', state: 'working', step: 'Reading job posts', asks: 0 }] });
    if (s.startsWith('https://openvibe.network/api/frame/actor')) return J({ id: 'act_1', name: 'Juniper', enabled: true, status: 'working', now: { current_step: 'Reading job posts' }, asks: [] });
    if (s === 'https://openvibe.network/api/frame/runs?limit=20') return J({ runs: [
      { id: 'run_1', ref: 'run_1', kind: 'code', title: 'Fix the navbar', status: 'running', doing: { text: 'Running the tests' }, agent: { id: 'agt_code', name: 'Codes' } },
      { id: 'run_2', ref: 'run_2', kind: 'task', title: 'Book the venue', status: 'waiting', waiting: { for: 'approval' }, agent: { id: 'agt_plan', name: 'Planner' } },
      { id: 'run_3', ref: 'run_3', kind: 'chat', title: 'An old chat', status: 'done' }] });
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: ${signed ? signedUser(privateProfile) : 'null'}, token: ${signed ? "'tok-1'" : 'null'}, links: [{ label: 'Rooms', href: '/rooms' }], countViews: false, notifications: false }); });</script>
</body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.has('signed'), u.searchParams.has('private')));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-home-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    // A slow runner (GitHub's macOS) may still be closing the menu when the test opens it again: wait for it to be shut,
    // and press the button once more if the first press landed while it was folding.
    const openTab = async (p, which) => {
        await until(p, `!document.querySelector('.ovs.is-closing')`, 3000);
        const press = `(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), true`;
        await p.evaluate(press);
        if (!await until(p, `!!document.querySelector('.ovs.is-open [data-tab="${which}"]')`, 3000)) {
            await until(p, `!document.querySelector('.ovs.is-closing')`, 3000);
            if (!await p.evaluate(`!!document.querySelector('.ovs.is-open')`)) await p.evaluate(press);
        }
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open [data-tab="${which}"]')`), 'the menu opened');
        await p.evaluate(`document.querySelector('.ovs [data-tab="${which}"]').click(), true`);
    };
    // A tile is measured once it stops moving (the menu's opening and the catalogue's repaint end later on a slow runner).
    const still = async (p, sel) => {
        let last = null;
        for (let i = 0; i < 40; i++) {
            const box = await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return Math.round(r.x) + ',' + Math.round(r.y); })()`);
            if (box === last) return;
            last = box;
            await wait(60);
        }
    };
    const order = (p) => p.evaluate(`[...document.querySelectorAll('.ovh-grid:not(.ovh-recent) .ovh-app')].map((a) => a.getAttribute('data-id'))`);
    const center = (p, sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    try {
        const context = await browser.newContext();
        const blocked = ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'];

        // ── Signed out: the most popular places, the folders, edit, drag, keys, remove and put back.
        const p = await h.openPage(browser, context, { width: 390, height: 844, block: blocked });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
        await openTab(p, 'here');   // 4.411.0: the Apps are the menu's first door (they were You's first tab)
        assert.ok(await until(p, `document.querySelectorAll('.ovh-grid .ovh-app').length >= 12`), 'the home grid painted');
        const first = await order(p);
        assert.strictEqual(first.length, 13, `thirteen on Home by default (${first})`);
        assert.deepStrictEqual(first.slice(-3), ['folder:g-play', 'folder:build', 'folder:tools'], 'the final group, Build and Quick tools folders stay at the end');
        assert.ok(!first.includes('ai') && !first.includes('run'), 'developer services wait in the Build folder');
        await eventually(async () => assert.strictEqual(await p.evaluate(`(document.querySelector('.ovh-sec span') || {}).textContent`), 'Popular on OpenVibe', 'until arranged, it says what it is'));
        await eventually(async () => assert.notStrictEqual(await p.evaluate(`document.querySelector('.ovs [data-tab="here"]').textContent`), 'Home', 'a page titled Home never names the first tab'));
        await eventually(async () => assert.ok(await p.evaluate(`!document.querySelector('[data-sec="recent"]') && ![...document.querySelectorAll('.ovs-group')].some((g) => /Recent searches/.test(g.textContent))`), 'no Recent searches'));
        await eventually(async () => assert.ok(await p.evaluate(`(() => { const b = document.querySelector('.ovh-headtools .ovh-allbtn'); return !!b && /All apps \\(\\d+\\)/.test(b.getAttribute('aria-label')) && /^Allapps\\d+$/.test(b.textContent.replace(/\\s/g, '')) && b.getBoundingClientRect().width < 150 && !!b.getAttribute('data-ov-tip'); })()`), 'All apps says what it is, with its count and a tooltip (2026-12-26: a bare "67" said nothing)'));
        await eventually(async () => assert.ok(await p.evaluate(`!document.querySelector('.ovh-actor')`), 'signed out: no Actor strip'));

        // A long-press starts Edit, and the same press drags the first app onto the third's place.
        await wait(400);   // the menu's opening animation and the catalogue's repaint are over before measuring
        await still(p, `.ovh-grid .ovh-app[data-id="${first[0]}"]`);
        const a0 = await center(p, `.ovh-grid .ovh-app[data-id="${first[0]}"]`);
        const a2 = await center(p, `.ovh-grid .ovh-app[data-id="${first[2]}"]`);
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a0.x, y: a0.y });
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: a0.x, y: a0.y, button: 'left', clickCount: 1 });
        await wait(650);
        await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ovh.is-edit')`), 'a long-press starts Edit'));
        for (let k = 1; k <= 6; k++) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a0.x + ((a2.x - a0.x) * k) / 6, y: a0.y + ((a2.y - a0.y) * k) / 6, button: 'left' }); await wait(40); }
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a2.x, y: a2.y, button: 'left', clickCount: 1 });
        await wait(450);   // a person's pause after a drop (a tap within 300 ms of it is taken as part of the drag)
        const dragged = await order(p);
        assert.strictEqual(dragged.indexOf(first[0]), 2, `the app moved to where it was dropped (${dragged})`);
        await eventually(async () => assert.ok(await p.evaluate(`location.pathname === '/'`), 'the long-press did not open the app'));
        const stored = await p.evaluate(`JSON.parse(localStorage.getItem('ovs-home')).home`);
        assert.deepStrictEqual(stored, dragged, 'the arrangement is kept on the device');
        await eventually(async () => assert.strictEqual(await p.evaluate(`(document.querySelector('.ovh-sec span') || {}).textContent`), 'Your apps', 'once arranged it is yours (the first door calls them Your apps, 4.411.0)'));

        // Keys: the focused app moves; Delete takes it off Home.
        await p.evaluate(`document.querySelector('.ovh-grid .ovh-app[data-id="${dragged[0]}"]').focus(), true`);
        await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })), true`);
        const keyed = await order(p);
        assert.strictEqual(keyed.indexOf(dragged[0]), 1, 'ArrowRight moves the focused app one later');
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.activeElement && document.activeElement.getAttribute('data-id')`), dragged[0], 'and it keeps the focus'));
        await p.evaluate(`document.querySelector('.ovh-grid .ovh-app[data-id="${keyed[0]}"] .ovh-badge').click(), true`);
        const removed = await order(p);
        assert.ok(!removed.includes(keyed[0]) && removed.length === 12, '− takes it off Home');
        // Done, then All apps puts it back.
        await p.evaluate(`document.querySelector('.ovh-edit.is-done[aria-label="Done arranging Home"]').click(), true`);
        await p.evaluate(`document.querySelector('.ovh-allbtn').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh-head-t b') && document.querySelector('.ovh-head-t b').textContent.startsWith('All apps')`), 'the drawer opened, named, with its count');
        // 4.229.0: one search. No second box: the menu's own pill finds an app in All apps.
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovh-filter').length`), 0, 'no second search box');
        assert.match(await p.evaluate(`document.querySelector('.ovs-input').placeholder`), /^Find among \d+ apps$/, `the pill says what it finds now (${await p.evaluate('document.querySelector(".ovs-input").placeholder + " | tab " + (document.querySelector(".ovs-starttabs [aria-selected=true]") || {}).textContent')})`);
        // 2026-12-26 (the owner: "all apps should just be like a-z apps simpler"): one grid of every app from A to Z, no
        // groups and no second bar; nothing wears + outside Edit, and a long press puts an app on Home.
        assert.ok(await until(p, `document.querySelectorAll('.ovh-lib .ovh-grid .ovh-app').length > 0`), 'every app in one grid');
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovh-lib .ovh-grid').length + document.querySelectorAll('.ovh-libbar, .ovh-lib-card').length`), 1, 'one grid, no groups, no switch');
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovh-badge.is-add').length`), 0, 'no + outside Edit');
        const az = await p.evaluate(`[...document.querySelectorAll('.ovh-lib .ovh-app .ovh-name')].map((x) => x.textContent.trim())`);
        assert.deepStrictEqual(az, [...az].sort((x, y) => x.localeCompare(y)), 'from A to Z');
        const allN = await p.evaluate(`document.querySelectorAll('.ovh-lib .ovh-grid .ovh-app').length`);
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'zzzz-no-such-app'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovh-lib .ovh-grid .ovh-app').length`), 0, 'typing in the pill filters the apps'));
        assert.ok(await p.evaluate(`!!document.querySelector('.ovh-head-t')`), 'and the apps stay in place (not search results)');
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovh-lib .ovh-grid .ovh-app').length`), allN, 'clearing it shows them all'));
        await p.evaluate(`document.querySelector('.ovh-lib .ovh-app[data-id="${keyed[0]}"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 20, clientY: 20, button: 0, pointerType: 'touch' })), true`);
        await new Promise((r) => setTimeout(r, 650));
        await p.evaluate(`document.querySelector('.ovh-lib .ovh-app[data-id="${keyed[0]}"]').dispatchEvent(new PointerEvent('pointerup', { bubbles: true })), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh-toast.is-on') && /is on Home/.test(document.querySelector('.ovh-toast').textContent)`), 'a long press puts it on Home and says so');
        await p.evaluate(`document.querySelector('.ovh-back').click(), true`);
        assert.ok((await order(p)).includes(keyed[0]), 'All apps put it back on Home');
        assert.doesNotMatch(await p.evaluate(`document.querySelector('.ovs-input').placeholder`), /^Find among/, 'back on Home, the pill searches OpenVibe again');

        // Your own groups (plan 214): in Edit, an app held over another's middle shows "New group"; dropped there the two
        // become a group in that place, which opens with its name ready to type. Shift and an arrow puts the focused app
        // in the group beside it; − in the group takes an app back out.
        await p.evaluate(`document.querySelector('.ovh-edit:not(.ovh-set)').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh.is-edit')`), 'Edit is on');
        await wait(300);
        const pre = (await order(p)).filter((id) => !id.startsWith('folder:'));
        const [gA, gB] = pre;
        await still(p, `.ovh-grid .ovh-app[data-id="${gA}"]`);
        const pA = await center(p, `.ovh-grid .ovh-app[data-id="${gA}"]`);
        const pB = await center(p, `.ovh-grid .ovh-app[data-id="${gB}"]`);
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pA.x, y: pA.y });
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pA.x, y: pA.y, button: 'left', clickCount: 1 });
        for (let k = 1; k <= 6; k++) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pA.x + ((pB.x - pA.x) * k) / 6, y: pA.y + ((pB.y - pA.y) * k) / 6, button: 'left' }); await wait(40); }
        assert.ok(await until(p, `!!document.querySelector('.ovh-app.is-merge[data-id="${gB}"]') && document.querySelector('.ovh-ghost').getAttribute('data-merge') === 'New group'`, 3000), 'held over an app, the preview: it is ringed and the held icon says New group');
        assert.deepStrictEqual((await order(p)).filter((id) => !id.startsWith('folder:')).slice(0, 2), [gA, gB], 'and nothing moved under it');
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pB.x, y: pB.y, button: 'left', clickCount: 1 });
        await wait(450);   // a person's pause after a drop (a tap within 300 ms of it is taken as part of the drag)
        assert.ok(await until(p, `document.activeElement && document.activeElement.classList.contains('ovh-gname') && document.activeElement.value === 'New group'`), 'the new group opens with its name ready to type');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ovh-grid .ovh-app')].map((a) => a.getAttribute('data-id'))`), [gB, gA], 'both apps are in it'));
        await p.evaluate(`(() => { const i = document.activeElement; i.value = 'Daily'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovh-head-t b').textContent`), 'Daily', 'the head takes the name as it is typed');
        const kept = await p.evaluate(`JSON.parse(localStorage.getItem('ovs-home'))`);
        const mine = kept.folders.find((f) => f.name === 'Daily');
        assert.ok(mine && /^my-[a-z0-9-]+$/.test(mine.id) && mine.apps.join() === [gB, gA].join(), `the named group is kept (${JSON.stringify(kept.folders.slice(-1))})`);
        assert.ok(kept.home.includes(`folder:${mine.id}`) && !kept.home.includes(gA) && !kept.home.includes(gB), 'it took their place on Home');
        await p.evaluate(`document.querySelector('.ovh-back').click(), true`);
        const fsel = `.ovh-grid .ovh-app[data-id="folder:${mine.id}"]`;
        assert.ok(await until(p, `!!document.querySelector('${fsel}') && document.querySelector('${fsel} .ovh-name').textContent === 'Daily'`), 'Home shows the group by its name');
        // The keys: Shift and ArrowLeft on the app after the group puts it in.
        const withG = await order(p);
        const gC = withG[withG.indexOf(`folder:${mine.id}`) + 1];
        assert.ok(gC && !gC.startsWith('folder:'), `an app follows the group (${withG})`);
        await p.evaluate(`(() => { const t = document.querySelector('.ovh-grid .ovh-app[data-id="${gC}"]'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true })); })()`);
        assert.ok(await until(p, `!document.querySelector('.ovh-grid .ovh-app[data-id="${gC}"]') && document.activeElement && document.activeElement.getAttribute('data-id') === 'folder:${mine.id}'`), 'Shift and an arrow put it in the group, and the group has the focus');
        assert.match(await p.evaluate(`document.querySelector('.ovh-toast').textContent`), /is in Daily$/, 'and says so');
        // − in the group takes an app back out, onto Home after the group.
        await p.evaluate(`document.querySelector('${fsel}').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh-gname')`), 'in Edit, a tap opens the group');
        await p.evaluate(`document.querySelector('.ovh-grid .ovh-app[data-id="${gA}"] .ovh-badge').click(), true`);
        assert.deepStrictEqual(await p.evaluate(`JSON.parse(localStorage.getItem('ovs-home')).folders.find((f) => f.id === '${mine.id}').apps`), [gB, gC], 'taken out of the group');
        await p.evaluate(`document.querySelector('.ovh-back').click(), true`);
        const after = await order(p);
        assert.strictEqual(after[after.indexOf(`folder:${mine.id}`) + 1], gA, 'and back on Home after it');
        await eventually(async () => assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= 390`), 'no sideways scroll while grouping'));
        // gesture-cancel (review of 12-22): a drag is the finger that took the app. Let go off the grid, or cancelled (the
        // browser takes the touch), Home is as it was and nothing is saved; another finger's moves and lifts do nothing.
        await p.evaluate(`window.addEventListener('pointerdown', (e) => { window.__pid = e.pointerId; }, true), true`);
        const kept0 = await p.evaluate(`localStorage.getItem('ovs-home')`);
        const order0 = await order(p);
        const gSrc = order0.find((id) => !id.startsWith('folder:'));
        const gDst = order0.find((id) => id.startsWith('folder:') && !id.startsWith('folder:my-') && order0.indexOf(id) > order0.indexOf(gSrc));
        const take = async () => {
            await wait(350);   // past the last drop's tap guard
            await still(p, `.ovh-grid .ovh-app[data-id="${gSrc}"]`);
            const s0 = await center(p, `.ovh-grid .ovh-app[data-id="${gSrc}"]`);
            const d0 = await center(p, `.ovh-grid .ovh-app[data-id="${gDst}"]`);
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s0.x, y: s0.y });
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: s0.x, y: s0.y, button: 'left', clickCount: 1 });
            for (let k = 1; k <= 6; k++) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s0.x + ((d0.x - s0.x) * k) / 6, y: s0.y + ((d0.y - s0.y) * k) / 6, button: 'left' }); await wait(40); }
            assert.ok(await until(p, `!!document.querySelector('.ovh-ghost') && [...document.querySelectorAll('.ovh-grid:not(.ovh-recent) .ovh-app')].findIndex((a) => a.getAttribute('data-id') === '${gSrc}') === ${order0.indexOf(gDst)}`, 3000), 'held over a place, the grid makes room');
            return d0;
        };
        const untouched = async (why) => {
            assert.ok(await until(p, `!document.querySelector('.ovh-ghost')`, 3000), `${why}: the drag is over`);
            assert.deepStrictEqual(await order(p), order0, `${why}: Home is as it was`);
            assert.strictEqual(await p.evaluate(`localStorage.getItem('ovs-home')`), kept0, `${why}: nothing is saved`);
        };
        // Let go off the grid.
        const d1 = await take();
        const off = await p.evaluate(`(() => { const r = document.querySelector('.ovh-grid:not(.ovh-recent)').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom + 24 < innerHeight - 4 ? r.bottom + 24 : r.top - 24) }; })()`);
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((d1.x + off.x) / 2), y: Math.round((d1.y + off.y) / 2), button: 'left' });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: off.x, y: off.y, button: 'left' });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: off.x, y: off.y, button: 'left', clickCount: 1 });
        await untouched('let go off the grid');
        // A second finger moves and lifts: the held app stays held, where it was.
        const d2 = await take();
        const ghostAt = `(() => { const g = document.querySelector('.ovh-ghost'); return g ? g.style.left + ',' + g.style.top : ''; })()`;
        const held = await p.evaluate(ghostAt);
        await p.evaluate(`(() => { const o = { bubbles: true, pointerId: window.__pid + 40, pointerType: 'touch', clientX: 12, clientY: ${d2.y} }; window.dispatchEvent(new PointerEvent('pointermove', o)); window.dispatchEvent(new PointerEvent('pointerup', o)); })()`);
        assert.strictEqual(await p.evaluate(ghostAt), held, "another finger's move does not move the held app");
        assert.ok(await p.evaluate(`!!document.querySelector('.ovh-ghost')`), "another finger's lift does not drop it");
        assert.strictEqual(await p.evaluate(`localStorage.getItem('ovs-home')`), kept0, 'and saves nothing');
        // Then the browser cancels the held one.
        await p.evaluate(`window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: window.__pid })), true`);
        await untouched('cancelled');
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: d2.x, y: d2.y, button: 'left', clickCount: 1 });
        await wait(350);   // deliberately let the tap guard expire after the cancelled lift
        await eventually(async () => assert.strictEqual(await p.evaluate(`localStorage.getItem('ovs-home')`), kept0, 'the lift after a cancel does nothing either'));
        await p.evaluate(`document.querySelector('.ovh-edit.is-done').click(), true`);
        assert.ok(await until(p, `!document.querySelector('.ovh.is-edit')`), 'Done');

        // The Tools folder opens where it stands (2026-12-26): its tools under its own row, in the same view, with their own
        // icons and the count of all; a second press closes it.
        const tools = `document.querySelector('.ovh-home > .ovh-app[data-id="folder:tools"]')`;
        const before = await order(p);
        await p.evaluate(`${tools}.click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh-home > .ovh-tray[aria-label="Quick tools"]')`), 'the folder opened in the grid');
        const folder = await p.evaluate(`(() => { const t = document.querySelector('.ovh-tray'), f = ${tools}; return { n: t.querySelectorAll('.ovh-app').length,
            icons: [...t.querySelectorAll('.ovh-app .ov-icon')].slice(0, 4).map((i) => i.getAttribute('data-icon')), more: (t.querySelector('a.ovh-link') || {}).textContent,
            open: f.getAttribute('aria-expanded'), under: t.offsetTop >= f.offsetTop + f.offsetHeight, head: document.querySelectorAll('.ovh-back').length }; })()`);
        assert.strictEqual(folder.n, 24, 'the folder shows two dozen tools');
        assert.deepStrictEqual(folder.icons, ['pdf', 'image', 'qr', 'audio'], 'each tool wears its own icon');
        assert.strictEqual(folder.more, 'All 30 tools', 'and says how many there are in all');
        assert.deepStrictEqual([folder.open, folder.under, folder.head], ['true', true, 0], 'under its own row, and nobody left the view');
        assert.deepStrictEqual((await order(p)).filter((id) => before.includes(id)), before, 'the apps around it kept their order');
        await p.evaluate(`${tools}.click(), true`);
        assert.ok(await until(p, `!document.querySelector('.ovh-tray') && ${tools}.getAttribute('aria-expanded') === 'false'`), 'a second press closes it');
        await eventually(async () => assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= 390`), 'no sideways scroll on You'));

        // ── Feed, signed out: today, the wall, went live in one row, text only, Show more; no composer.
        await p.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovh-wall .ovh-entry')`), 'the wall painted');
        const wall = await p.evaluate(`({ today: [...document.querySelectorAll('.ovh-stat b')].map((b) => b.textContent), lives: [...document.querySelectorAll('.ovh-lives a')].map((a) => a.textContent),
            entries: [...document.querySelectorAll('.ovh-wall .ovh-entry-txt b')].map((b) => b.textContent), imgs: document.querySelectorAll('.ovh-wall img').length, pwned: !!window.pwned,
            compose: !!document.querySelector('.ovh-compose'), more: !document.querySelector('.ovh-all[hidden]') && !!document.querySelector('[data-sec="wall"] .ovh-all') })`);
        assert.deepStrictEqual(wall.today, ['1,204', '37', '210', '12'], 'today on OpenVibe');
        assert.deepStrictEqual(wall.lives, ['ada', 'bo'], 'back-to-back went live is one row of names');
        assert.strictEqual(wall.entries[0], 'Went live recently');
        assert.ok(wall.entries.includes('<img src=x onerror="window.pwned=1"> a post') && wall.imgs === 0 && !wall.pwned, 'what people wrote is text');
        assert.strictEqual(wall.compose, false, 'signed out: no composer');
        // 4.260.0 (the owner, 11-15: "auto-load more as you scroll down"): Show more presses itself as it comes near, so
        // the next page arrives with no tap; the button is still there for a keyboard.
        assert.ok(await p.evaluate(`!!document.querySelector('[data-sec="wall"] .ovh-all.is-auto')`), 'Show more is there, and presses itself');
        assert.ok(await until(p, `[...document.querySelectorAll('.ovh-wall .ovh-entry-txt b')].some((b) => b.textContent === 'An older post')`), 'the next page comes by itself');
        const news = await p.evaluate(`({ head: ([...document.querySelectorAll('.ovs-group')].find((g) => /What's new/.test(g.textContent)) || {}).textContent || '',
            rows: [...document.querySelectorAll('.ovs-item[data-sec="news"]')].map((r) => [r.querySelector('.ovs-title').firstChild.textContent, (r.querySelector('.ovs-meta') || {}).textContent, (r.querySelector('.ovs-snip') || {}).textContent]) })`);
        assert.match(news.head, /What's new \(2 today\)/, 'the recently updated stay on the Feed, counted (library bumps left out)');
        assert.deepStrictEqual(news.rows[0], ['Live', 'Updated 1 h ago · Big update', 'Go live from a phone: the Dock no longer covers the button'], 'each says what changed, when, and a big one says so');
        assert.deepStrictEqual(news.rows[1], ['Video', 'Updated 2 h ago', 'Clips play from where you left off']);
        await eventually(async () => assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= 390`), 'no sideways scroll on Feed'));

        // 4.225.0, a phone's touch: a long press then a move keeps the app under the finger. Entering Edit repaints the
        // grid; the first move used to scroll the menu and cancel the press, so the app never moved.
        // GitHub's macOS runner: headless Chrome's emulated touches there never become a long press (it fails on main as
        // well, at any wait). The same press logic is checked with the mouse above on every system, and the touch path on
        // Linux and Windows.
        if (process.platform !== 'darwin') {
        await p.evaluate(`window.OpenVibeSearch && OpenVibeSearch.close(), true`); await wait(350);
        await openTab(p, 'here');
        assert.ok(await until(p, `document.querySelectorAll('.ovh-grid:not(.ovh-recent) .ovh-app').length >= 12`), 'Home again');
        if (await p.evaluate(`!!document.querySelector('.ovh.is-edit')`)) await p.evaluate(`document.querySelector('.ovh-edit').click(), true`);
        assert.ok(await until(p, `!document.querySelector('.ovh.is-edit')`, 3000), 'out of Edit before the touch');
        await wait(400);
        await still(p, '.ovh-grid:not(.ovh-recent) .ovh-app');
        const before = await order(p);
        const f0 = await center(p, `.ovh-grid:not(.ovh-recent) .ovh-app[data-id="${before[0]}"]`);
        const f2 = await center(p, `.ovh-grid:not(.ovh-recent) .ovh-app[data-id="${before[2]}"]`);
        const scrollOf = `(() => { const l = document.querySelector('.ovs-list'); return l ? l.scrollTop : 0; })()`;
        const top0 = await p.evaluate(scrollOf);
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: f0.x, y: f0.y }] });
        assert.ok(await until(p, `!!document.querySelector('.ovh.is-edit')`, 6000), 'a touch long-press starts Edit');
        await wait(120);   // the finger rests a moment after Edit starts, as a person's does
        // Mostly upward first, the way a thumb that means to drag still nudges the page.
        for (let k = 1; k <= 8; k++) { await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: f0.x + ((f2.x - f0.x) * k) / 8, y: f0.y - (k <= 2 ? 14 * k : 28) + ((f2.y - f0.y) * k) / 8 }] }); await wait(40); }
        await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: f2.x, y: f2.y }] }); await wait(40);
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        const moved = await until(p, `[...document.querySelectorAll('.ovh-grid:not(.ovh-recent) .ovh-app')].map((a) => a.getAttribute('data-id')).indexOf(${JSON.stringify(before[0])}) === 2`, 3000);
        assert.ok(moved, `the app moved under the finger to where it was dropped (${await order(p)})`);
        assert.strictEqual(await p.evaluate(scrollOf), top0, 'and the menu did not scroll under it');
        }
        await p.close();

        // ── Signed in: the Actor strip, Recent, the composer, and the arrangement goes to Network.
        const s = await h.openPage(browser, context, { width: 390, height: 844, block: blocked });
        await s.goto(`${base}/?signed=1`, { maxMs: 6000 });
        assert.ok(await until(s, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
        await openTab(s, 'you');
        // 4.238.0 (the owner, 11-13: "move the actor thing so that it's at the top … merge … this little online thing …
        // the colors and other settings"): you lead the pill (your picture, online) with your Actor's state on it; a tap
        // drops your sheet under the pill (your row: Display and your account's menu; your Actor's card); You starts at
        // its tabs. The pill is a composer: attach while empty, Ask Vibe once there are words.
        // What runs for you is stacked behind your picture (the owner, 11-13: "stacked … your agents … that are active
        // behind you, and there should be like status indicator"): what waits for you first, two faces on a phone, then
        // a count; nothing is drawn on your own picture but the online dot.
        // 4.411.0 (the owner, 12-12: "move [your active agents] into the U tab … too much reliance on the search bar"): the
        // pill is for searching (its lead is the search glyph); You opens on your card, Actor's state and each agent that
        // runs for you, then two tabs: Alerts and History (the Apps moved to the first door).
        assert.ok(await until(s, `!!document.querySelector('.ovh-youcard .ovh-actor')`), 'your card leads You');
        assert.ok(await s.evaluate(`!document.querySelector('.ovs-lead.is-you') && !document.querySelector('.ovs-stack')`), 'the pill leads with the search glyph, no faces');
        await eventually(async () => assert.match(await s.evaluate(`(document.querySelector('.ovh-youcard .ovh-actor') || {}).textContent || ''`), /^Actor.*Working.*Juniper/, 'Actor and what it does'));
        await eventually(async () => assert.ok(await s.evaluate(`document.querySelectorAll('.ovh-youcard .ovs-active-row').length >= 2`), 'what runs for you, as rows'));
        assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-tabrow .ovh-tab')].map((t) => t.dataset.tab)`), ['notifications', 'recent'], 'You is Alerts and History');
        // 4.223.0 (the owner, 11-12: "at the top … the goosely Online bar. Under that is tabs … move the notifications into a
        // tab … put the apps more front facing … the first tab"; "waste of space"; "compact"): your row holds every round
        // button (this site's own first, as icons), one AI notice, then one row of tabs with All and Edit at its end.
        await eventually(async () => assert.strictEqual(await s.evaluate(`document.querySelector('.ovh-me .ovh-who-txt b').textContent`), 'Ada', 'your name on top'));
        const meLink = await s.evaluate(`(() => { const a = document.querySelector('.ovh-me .ovh-who'); return { href: a.getAttribute('href'), text: a.textContent }; })()`);
        assert.strictEqual(meLink.href, 'https://openvibe.network/u/usr_01JAB2C3D4E5F6G7H8J9K0MNPQ', 'the profile link uses the subject when known');
        assert.match(meLink.text, /@ada/, 'the visible handle stays');
        {
            // A private profile has no /u/<subject> page: both Home "Your profile" links use its minimal /@handle page.
            const sp = await h.openPage(browser, context, { width: 390, height: 844, block: blocked });
            try {
                await sp.goto(`${base}/?signed=1&private=1`, { maxMs: 6000 });
                assert.ok(await until(sp, `!!document.getElementById('openvibe-burger')`), 'the private-profile navbar is up');
                await openTab(sp, 'you');
                await eventually(async () => assert.strictEqual(await sp.evaluate(`document.querySelector('.ovh-me .ovh-who').getAttribute('href')`), 'https://openvibe.network/@ada', 'a private self profile link stays on the minimal handle page'));
                const privateLink = await sp.evaluate(`(() => { const a = document.querySelector('.ovh-me .ovh-who'); return { href: a.getAttribute('href'), text: a.textContent }; })()`);
                assert.ok(!privateLink.href.includes('usr_'), 'the private link does not expose or target the stable subject route');
                assert.match(privateLink.text, /@ada/, 'the visible handle stays for a private profile');
                await sp.evaluate(`document.querySelector('.ovh-acct').click(), true`);
                await eventually(async () => assert.strictEqual(await sp.evaluate(`(() => { const a = [...document.querySelectorAll('.ovh-acct-menu:not([hidden]) a.ovh-acct-i')].find((x) => x.textContent === 'Your profile'); return a && a.getAttribute('href'); })()`), 'https://openvibe.network/@ada', 'the account menu Your profile link also stays usable for a private profile'));
            } finally { await sp.close(); }
        }
        await eventually(async () => assert.ok(await s.evaluate(`!document.querySelector('.ovs .ovh-account, .ovs .openvibe-navbar-dropdown, .ovs .ud-grid')`), 'the old account block and its grid of tiles are not in the menu'));
        // 4.237.0 (the owner, 11-13: "completely redesign this card … the buttons are below"): one slim row (you, Display,
        // your account's menu); the menu holds profile, settings, switch and Sign out; the site's own are apps in the grid.
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-mebox > .ovh-me > .ovh-ib')].map((b) => b.getAttribute('aria-label'))`), ['Display: theme, text size, motion', 'Your account'], 'one row: Display and your account'));
        await eventually(async () => assert.ok(await s.evaluate(`(() => { const r = document.querySelector('.ovh-mebox > .ovh-me').getBoundingClientRect(); return r.height <= 64 && r.right <= innerWidth; })()`), 'a slim row, inside the screen'));
        await s.evaluate(`document.querySelector('.ovh-acct').click(), true`);
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-acct-menu:not([hidden]) .ovh-acct-i')].map((i) => i.textContent)`), ['Your profile', 'Saved', 'Account and settings', 'Add or switch account', 'Sign out of @ada'], 'the account menu (Saved since 4.380.0; whose account Sign out ends since 4.469.0)'));
        assert.ok(/[?&]add_account=1/.test(await s.evaluate(`[...document.querySelectorAll('.ovh-acct-menu a.ovh-acct-i')].find((a) => a.textContent === 'Add or switch account').getAttribute('href')`)), 'switch carries add_account');
        await s.evaluate(`document.querySelector('.ovh-acct').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`document.querySelector('.ovh-acct-menu').hidden`), 'the button that opens it closes it'));
        await eventually(async () => assert.ok(await s.evaluate(`!document.querySelector('.ovs-displayrow') && [...document.querySelectorAll('.ovh-own-apps .ovh-own-app')].every((a) => !!a.getAttribute('data-ov-tip'))`), 'the site\'s own are apps with a tooltip'));
        if (process.env.OV_CAPTURE_YOU) {
            await s.evaluate(`document.querySelector('.ovh-acct').click(), true`);
            await new Promise((ok) => setTimeout(ok, 250));
            const m = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(process.env.OV_CAPTURE_YOU, 'you-menu-390.png'), Buffer.from(m.data, 'base64'));
            await s.evaluate(`document.querySelector('.ovh-acct').click(), true`);
        }

        assert.ok(await s.evaluate(`!document.querySelector('.ovs-attach').hidden && document.querySelector('.ovs-send').hidden`), 'empty: attach, no send');
        await s.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'what is live'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await eventually(async () => assert.ok(await s.evaluate(`!document.querySelector('.ovs-send').hidden && document.querySelector('.ovs-attach').hidden`), 'words: Ask Vibe'));
        await s.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        // The tab row (4.411.0): Alerts first and chosen, then History; the Apps are the first door's.
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-tabrow .ovh-tab')].map((t) => t.dataset.tab + (t.getAttribute('aria-selected') === 'true' ? '*' : ''))`), ['notifications*', 'recent'], 'Alerts and History; Alerts first'));
        // The chosen tab shows its name and the others only their glyphs, which are large (the owner, 11-13: "hide the
        // label of the inactive tabs … the icons aren't big enough, not even nearly").
        const named = `[...document.querySelectorAll('.ovh-tabrow .ovh-tab')].filter((t) => t.querySelector('.ovh-tab-t').getBoundingClientRect().width > 12).map((t) => t.dataset.tab).join()`;
        await eventually(async () => assert.strictEqual(await s.evaluate(named), 'notifications', 'only Alerts shows its name'));
        assert.ok(await s.evaluate(`[...document.querySelectorAll('.ovh-tabrow .ovh-tab svg')].every((g) => g.getBoundingClientRect().width >= 24)`), 'tab glyphs are at least 24 px');
        // The Apps, signed in, in the first door: All and Edit at the grid's head, the Tools folder's icons.
        await s.evaluate(`document.querySelector('.ovs [data-tab="here"]').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovs-appshome .ovh-allbtn') && !!document.querySelector('.ovs-appshome .ovh-edit')`), 'the first door has All and Edit'));
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovs-appshome .ovh-folder[data-id="folder:tools"] .ov-icon')].map((i) => i.getAttribute('data-icon'))`).then((x) => x.length > 0), true, 'the Tools folder shows its icons'));
        await s.evaluate(`document.querySelector('.ovs [data-tab="you"]').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovh-tab[data-tab="recent"]')`), 'back in You'));
        // Recent: what you use most, then where you were, in days, each a card with its whole title and its time.
        await s.evaluate(`document.querySelector('.ovh-tab[data-tab="recent"]').click(), true`);
        assert.ok(await until(s, `document.querySelectorAll('.ovh-hrow').length === 2`), 'Recent lists the places opened lately');
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-hrow')].map((a) => a.getAttribute('href'))`), ['https://openvibe.live/ada', 'https://openvibe.pics/1']));
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-sec > span')].map((x) => x.textContent)`), ['Most used', 'Where you were'], 'most used, then where you were'));
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-use .ovh-key')].map((k) => k.textContent)`), ['Live5', 'Pics2'], 'Most used: pages opened per site'));
        await eventually(async () => assert.strictEqual(await s.evaluate(`(document.querySelector('.ovh-sec a.ovh-link[href="https://openvibe.report/me"]') || {}).textContent`), 'Your stats', 'Most used links to your stats on Report'));
        assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-use .ovh-key')].map((k) => [k.getAttribute('href'), k.getAttribute('aria-label'), !!k.querySelector('.ovh-ic > *')].join('|'))`),
            ['https://openvibe.live/|Live, opened 5 times|true', 'https://openvibe.pics/|Pics, opened 2 times|true'], 'each most-used app is a link with its icon and says how often');
        await eventually(async () => assert.ok(await s.evaluate(`[...document.querySelectorAll('.ovh-use .ovh-key')].every((k) => { const r = k.getBoundingClientRect(); return r.height >= 44 && r.width >= 44; })`), 'each a full touch target'));
        await eventually(async () => assert.ok(await s.evaluate(`[...document.querySelectorAll('.ovh-hrow small span:last-child')].every((t) => /now|min ago|h ago|yesterday|days ago/.test(t.textContent))`), 'each place says when'));
        await eventually(async () => assert.strictEqual(await s.evaluate(`(document.querySelector('.ovh-hist .ovh-link') || {}).getAttribute && document.querySelector('.ovh-hist .ovh-link').getAttribute('href')`), 'https://openvibe.my/history', 'Full history opens the whole list'));
        // Settings, one tap from every part of You (11-30): the gear sits in the tab row on Recent, Alerts and Apps, and opens
        // the account's pages inside the menu; Back returns to where you were.
        await eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovh-tabrow .ovh-headtools .ovh-set[aria-label="Settings"]')`), 'the gear on Recent'));
        await s.evaluate(`document.querySelector('.ovh-tab[data-tab="notifications"]').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovh-tabrow .ovh-set')`), 'the gear on Alerts'));
        await s.evaluate(`document.querySelector('.ovh-tabrow .ovh-set').click(), true`);
        await eventually(async () => assert.deepStrictEqual(await s.evaluate(`[...document.querySelectorAll('.ovh-setlist .ovh-acct-i')].map((a) => a.getAttribute('href').replace('https://openvibe.network/my#', ''))`),
            ['profile', 'themes', 'notifications', 'history', 'security', 'accounts', 'linked', 'data'], 'Settings lists the account pages'));
        assert.ok(await s.evaluate(`[...document.querySelectorAll('.ovh-setlist .ovh-acct-i')].every((a) => a.getBoundingClientRect().height >= 44)`), 'each row a full touch target');
        await s.evaluate(`document.querySelector('.ovh-head .ovh-back').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`!document.querySelector('.ovh-setlist') && !!document.querySelector('.ovh-tabrow')`), 'Back returns to You'));
        await s.evaluate(`document.querySelector('.ovs [data-tab="here"]').click(), true`);
        await eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovs-appshome .ovh-grid:not(.ovh-recent) .ovh-app')`), 'the Apps in the first door'));
        await s.evaluate(`document.querySelector('.ovs-appshome .ovh-edit').click(), true`);
        await s.evaluate(`(() => { const t = document.querySelector('.ovh-grid:not(.ovh-recent) .ovh-app'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
        assert.ok(await until(s, `window.__calls.some((c) => c.m === 'PUT' && c.u.endsWith('/api/v1/me/home-screen') && c.auth === 'Bearer tok-1')`, 3000), 'the arrangement goes to Network with the bearer');
        await s.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
        assert.ok(await until(s, `!!document.querySelector('#ovh-feed-composer.__none, #ovh-feed-composer.ovc')`), 'the one composer joins the Feed form');
        await eventually(async () => assert.strictEqual(await s.evaluate(`document.querySelector('#ovh-feed-composer textarea').placeholder`), "What's new, Ada?"));
        await s.evaluate(`(async () => {
            const ta = document.querySelector('#ovh-feed-composer textarea'); ta.value = 'Golden hour'; ta.dispatchEvent(new Event('input', { bubbles: true }));
            const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30);
            const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
            const dt = new DataTransfer(); dt.items.add(new File([blob], 'a.png', { type: 'image/png' })); dt.items.add(new File(['PDF'], 'notes.pdf', { type: 'application/pdf' }));
            const input = document.querySelector('#ovh-feed-composer input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
        })(), true`);
        assert.ok(await until(s, `document.querySelectorAll('#ovh-feed-composer .ovc-file').length === 2`), 'the picture and PDF become chips');
        // 4.228.0 (the owner, 11-12: a picture alone, as on any social app): a description is optional, and ✨ can write it.
        await eventually(async () => assert.ok(await s.evaluate(`document.querySelector('#ovh-feed-composer').checkValidity()`), 'a picture without a description can still post'));
        assert.ok(await s.evaluate(`!!document.querySelector('#ovh-feed-composer .ovc-image [data-ovc-caption]')`), 'the picture offers Caption it with AI');
        await s.evaluate(`(() => { const a = document.querySelector('#ovh-feed-composer .ovc-image input'); a.value = 'A dark sky'; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await s.evaluate(`document.querySelector('#ovh-feed-composer .ovt-send').click(), true`);
        const posted = await until(s, `/Posted/.test(document.querySelector('#ovh-feed-composer .ovc-note').textContent)`);
        const postState = await s.evaluate(`({ note: document.querySelector('#ovh-feed-composer .ovc-note').textContent, valid: document.querySelector('#ovh-feed-composer').checkValidity(), disabled: document.querySelector('#ovh-feed-composer .ovt-send').disabled, calls: window.__calls.filter((c) => /attachments|posts/.test(c.u)).map((c) => c.u) })`);
        assert.ok(posted, `it posts: ${JSON.stringify(postState)}`);
        const sent = await s.evaluate(`window.__calls.filter((c) => c.u.endsWith('/api/frame/attachments') || c.u.endsWith('/api/v1/attachments') || c.u.endsWith('/api/frame/posts')).map((c) => ({ u: c.u, auth: c.auth, body: typeof c.body === 'string' ? c.body : '' }))`);
        assert.deepStrictEqual(sent.map((c) => c.u.replace(/^https:\/\/(?:openvibe.network\/api\/frame|openvibe.media\/api\/v1)\//, '')), ['attachments', 'attachments', 'posts'], 'picture and PDF upload before the post');
        assert.ok(sent.every((c) => c.auth === 'Bearer tok-1'), 'uploads and post use the person\'s token');
        const body = JSON.parse(sent[2].body);
        assert.strictEqual(body.pictures[0].alt, 'A dark sky');
        assert.deepStrictEqual(body.attachments, ['att_01ABCDEFGHJKMNPQRSTVWXYZ01']);
        assert.deepStrictEqual(await s.evaluate(`window.__calls.filter((c) => c.u.endsWith('/attachments') && c.body instanceof FormData).map((c) => c.body.get('file').name)`), ['a.png', 'notes.pdf'], 'the picture and PDF bytes use the two upload routes');
        await s.evaluate(`document.querySelector('.ovs [data-dock="chats"]').click()`);
        // 4.405.0 (the owner, 12-11: "Just use openvibe.chat"): the Chat tab is OpenVibe.Chat's own app in a frame (its
        // fallback, the segments, is dock-chat-app-chrome's); no Vibe row (4.263.0), Vibe is the menu's own tab.
        assert.ok(await until(s, `(() => { const f = document.querySelector('.ovs-door-host .ovdk-chatapp iframe'); return !!f && /^https:\\/\\/openvibe\\.chat\\/embed\\/app\\?path=/.test(f.src) && !document.querySelector('.ovs-door-host .ovdk-chat[aria-label="Open Vibe"]'); })()`), "the Chat tab opens OpenVibe.Chat's app, with no Vibe row");
        await s.evaluate(`document.querySelector('.ovs [data-dock="vibe"]').click()`);
        assert.ok(await until(s, `document.querySelector('.ovs [data-dock="vibe"]').getAttribute('aria-selected') === 'true'`), 'the menu\'s Vibe tab is its own place');
        // ── 4.220.0 (the owner, 11-12: "one unified UI"): the Dock's open() opens the menu on that place; there is no
        // floating Dock, no pill and no sheet of its own, and close() closes the menu. ──
        await s.evaluate(`(document.querySelector('.ovs.is-open [data-close], .ovs-orb') || { click() {} }).click(), true`);
        await new Promise((ok) => setTimeout(ok, 700));
        assert.ok(await until(s, `!!(window.OpenVibeDock && window.OpenVibeDock.open)`), 'the Dock\'s panels are loaded beside the navbar');
        await s.evaluate(`window.OpenVibeDock.open({ tab: 'chats' }), true`);
        assert.ok(await until(s, `!!document.querySelector('.ovs.is-open.ovs-in-door') && document.querySelector('.ovs [data-dock="chats"]').getAttribute('aria-selected') === 'true'`), 'open() opens the menu on Chat');
        assert.ok(await until(s, `!!document.querySelector('.ovs-door-host .ovdk')`), 'the panel is inside the menu');
        assert.strictEqual(await s.evaluate(`[...document.querySelectorAll('.ovdk')].every((d) => !!d.closest('.ovs-door-host')) && !document.querySelector('#ovdk-pill, .ovdk-pill')`), true, 'no floating Dock and no pill');
        await s.evaluate(`window.OpenVibeDock.open({ tab: 'agent' }), true`);
        // 4.266.0: Vibe is the one session surface (ov-session.js, loaded beside the navbar); an agent's place opens its sessions.
        assert.ok(await until(s, `document.querySelector('.ovs [data-dock="vibe"]').getAttribute('aria-selected') === 'true' && !!document.querySelector('.ovs-door-host .ovse.is-drawer')`), 'open({ tab: agent }) moves the open menu to Vibe, its sessions open');
        await s.evaluate(`window.OpenVibeDock.close(), true`);
        assert.ok(await until(s, `!document.querySelector('.ovs.is-open')`), 'close() closes the menu');
        await s.close();
        // OV_CAPTURE_YOU=<dir>: You at a phone's width (your card, the tabs, the grid; and Edit with its Done), for a look.
        if (process.env.OV_CAPTURE_YOU) {
            const shotPage = await h.openPage(browser, context, { width: 390, height: 844, block: blocked });
            await shotPage.goto(`${base}/?signed=1`, { maxMs: 6000 });
            await openTab(shotPage, 'you');
            assert.ok(await until(shotPage, `!!document.querySelector('.ovs-lead.is-you') && !!document.querySelector('.ovh-tabrow .ovh-tab')`));
            const you = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(process.env.OV_CAPTURE_YOU, 'you-390.png'), Buffer.from(you.data, 'base64'));
            await shotPage.evaluate(`document.querySelector('.ovh-edit').click(), true`);
            assert.ok(await until(shotPage, `!!document.querySelector('.ovh-tabrow .ovh-edit.is-done')`), 'Edit turns into the check');
            const ed = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(process.env.OV_CAPTURE_YOU, 'you-edit-390.png'), Buffer.from(ed.data, 'base64'));
            await shotPage.evaluate(`document.querySelector('.ovh-tabrow .ovh-edit').click(), document.querySelector('.ovh-tab[data-tab="notifications"]').click(), true`);
            await until(shotPage, `!!document.querySelector('.openvibe-nv-find')`, 4000);
            await shotPage.evaluate(`(() => { const N = window.OpenVibeNotifications; if (N) N.unread = () => 4; document.dispatchEvent(new CustomEvent('openvibe-notifications-count')); })()`);
            await until(shotPage, `!!document.querySelector('.ovh-tab[data-tab="notifications"] .ovh-tab-g .ovh-tab-n')`, 2000);
            await new Promise((ok) => setTimeout(ok, 400));
            const nv = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(process.env.OV_CAPTURE_YOU, 'you-notif-390.png'), Buffer.from(nv.data, 'base64'));
            await shotPage.evaluate(`document.querySelector('.ovs-lead.is-you') && document.querySelector('.ovs-lead').click(), true`);
            await new Promise((ok) => setTimeout(ok, 500));
            const ac = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(path.join(process.env.OV_CAPTURE_YOU, 'you-actor-390.png'), Buffer.from(ac.data, 'base64'));
            await shotPage.close();
        }
        if (process.env.OV_CAPTURE_MENU) {
            for (const width of [390, 1280]) {
                const shotPage = await h.openPage(browser, context, { width, height: width === 390 ? 844 : 900, block: blocked });
                await shotPage.goto(`${base}/?signed=1&feedv2=1`, { maxMs: 6000 });
                await openTab(shotPage, 'feed');
                assert.ok(await until(shotPage, `document.querySelectorAll('.ovfd-examples button').length >= 4 && document.querySelectorAll('.ovfd-list .ovfd-card').length === 2`));
                const feedShot = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
                fs.writeFileSync(path.join(ROOT, `docs/screenshots/360-feed-${width}.png`), Buffer.from(feedShot.data, 'base64'));
                await shotPage.evaluate(`document.querySelector('.ovs [data-dock="chats"]').click()`);
                assert.ok(await until(shotPage, `document.querySelector('.ovs').classList.contains('is-open')`), 'Chat opens inside the menu on every screen');
                assert.ok(await until(shotPage, `(() => { const b = document.querySelector('.ovdk-chat[aria-label="Open Vibe"]'), d = b && b.closest('.ovdk'), r = b && b.getBoundingClientRect(); return !!d && !d.hidden && d.getAnimations({ subtree: false }).every((a) => a.playState === 'finished') && r.width > 0 && r.left < innerWidth && r.top < innerHeight && b.contains(document.elementFromPoint((r.left+r.right)/2, (r.top+r.bottom)/2)); })()`), 'Chat is painted in the capture');
                const chatShot = await shotPage.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
                fs.writeFileSync(path.join(ROOT, `docs/screenshots/360-chat-${width}.png`), Buffer.from(chatShot.data, 'base64'));
                await shotPage.close();
            }
        }
        console.log('menu-home-screen-chrome: home grid, long-press and drag, keys, remove and put back, folders with tool icons, the wall, today, the composer with pictures, Network sync ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
