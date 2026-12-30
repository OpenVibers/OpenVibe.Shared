'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's head is one row of places (4.194.0) in a real headless Chrome. The owner, 2026-11-10, with the menu and the
// Dock side by side: "combine and consolidate these two menus into one unified menu … It just seems a little much with
// all the buttons on the first one". Where the bar can open the Dock for the person: this site, Feed, Messages, AI, You,
// in that order, in ONE row, with no second row under it; Messages and AI open the Dock on those places and are never
// the chosen tab here. For a visitor: this site, Feed, You, as before.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { eventually } = h;   // a check retries until the page is there (5 s ceiling), never a fixed sleep
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-places-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat</title><link rel="icon" href="data:,"></head>
<body style="margin:0;min-height:100vh;background:#0b1120"><script>window.fetch = async () => new Response('{}', { status: 404 });</script><script src="/search.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const f = path.join(root, u.slice(1));
    if (/^\/[a-z-]+\.js$/.test(u) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
});
const OPEN = (dock) => `OpenVibeSearch.open({ service: 'chat', scope: { label: 'Chat', page: '/search' }, links: [{ label: 'Rooms', href: '/rooms' }], frame: {}, token: ${dock ? "'t'" : 'null'}, from: document.body,
    user: ${dock ? "{ id: 7, username: 'maya', display_name: 'Maya' }" : 'null'}, dock: ${dock ? '(id) => { window.went = id; }' : 'null'},
    dockMore: (action) => { window.timerCalled = action; }, ask: (text) => { window.asked = text; }, section: 'notifications' })`;
const ROW = `Array.from(document.querySelectorAll('.ovs-starttabs .ovs-tab')).map((t) => { const r = t.getBoundingClientRect(); return { label: (t.querySelector(':scope > span:not(.ovs-tab-ic)') || t).textContent.trim(), chosen: t.getAttribute('aria-selected') === 'true', door: t.getAttribute('data-dock') || '', role: t.getAttribute('role'), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) }; })`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-places-'));
    const browser = await h.launch({ tmpDir });
    try {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (const [width, height, name] of [[390, 780, 'a phone'], [1280, 800, 'a computer']]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height });
            await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { if (await page.evaluate(expr)) return true; await wait(60); } return false; };
            await page.evaluate(`window.OpenVibeNotifications = { unread: () => 7, renderMenuNotifications(host, count) { host.innerHTML = '<div data-role="list">five newest</div>'; count(12); return { showAll() { window.notificationsExpanded = true; } }; } };
                window.OpenVibeDock = { mountInto(host) { host.innerHTML = '<div class="stub"></div>'; return { show() {}, destroy() { host.innerHTML = ''; } }; } };`);
            // Signed in, with the Dock: five places in one row.
            await page.evaluate(OPEN(true));
            assert.ok(await until(`document.querySelectorAll('.ovs.is-open .ovs-starttabs .ovs-tab').length === 5`), `${name}: five places`);
            await wait(350);
            const row = await page.evaluate(ROW);
            // You wears the red unread count (437), so the count is stripped before comparing places.
            assert.deepEqual(row.map((t) => t.label.replace(/\d+$/, '') + (t.chosen ? '*' : '') + (t.door ? `>${t.door}` : '')), ['Rooms*', 'Feed', 'Chat>chats', 'Vibe>vibe', 'My'], `${name}: this site, Feed, Messages (Chat's own site keeps the word: its tab is Chat), Vibe, You, in that order`);
            if (width <= 640) {
                // On another site the door is called Chat (ask 336).
                await page.evaluate('OpenVibeSearch.close()'); await wait(300);
                await page.evaluate(OPEN(true).replace("service: 'chat'", "service: 'design'"));
                assert.ok(await until(`document.querySelectorAll('.ovs.is-open .ovs-starttabs .ovs-tab').length === 5`), `${name}: five places on another site`);
                await eventually(async () => assert.deepEqual((await page.evaluate(ROW)).slice(2, 4).map((t) => t.label), ['Chat', 'Vibe'], `${name}: on another site, Chat and Vibe`));
                await page.evaluate('OpenVibeSearch.close()'); await wait(300);
                await page.evaluate(OPEN(true)); await wait(350);
            }
            assert.ok(row.every((t) => t.top === row[0].top), `${name}: one row (${row.map((t) => t.top).join(',')})`);
            assert.ok(row.every((t) => Math.abs(t.w - row[0].w) <= 1 && t.h >= 42), `${name}: the same width each, and tall enough to press (${row.map((t) => `${t.w}x${t.h}`).join(' ')})`);
            assert.ok(row.every((t) => t.role === 'tab') && row[row.length - 1].right <= width, `${name}: all on the screen`);
            await eventually(async () => assert.deepEqual(await page.evaluate(`Array.from(document.querySelectorAll('.ovs-starttabs .ovs-tab')).map((t) => t.dataset.tab)`), ['here', 'feed', 'chats', 'vibe', 'you'], `${name}: stable place ids`));
            await eventually(async () => assert.equal(await page.evaluate('OpenVibeSearch._state().from === document.body'), true, `${name}: opening source retained`));
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelectorAll('.ovs-bridge, .ovs-bridge-b').length`), 0, `${name}: no second row of buttons under the tabs`));
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelectorAll('.ovs-starttabs .ovs-tab svg, .ovs-starttabs .ovs-tab .ovs-tab-ic').length >= 4`), true, `${name}: each place has its icon`));
            await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="you"]').click()`);
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="you"] .ovs-tabnew-red').textContent`), '7', `${name}: You has the red unread badge`));
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelector('.ovs-list [data-sec="notifications"] .ovs-notifications-host [data-role="list"]')?.textContent`), 'five newest', `${name}: You starts with the notifications preview`));
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelector('.ovs-list [data-sec="notifications"] .ovs-nhead-more')?.textContent`), 'Show all 12', `${name}: notification expansion count, in the section's head`));
            await eventually(async () => assert.equal(await page.evaluate(`document.querySelector('.ovs-list [data-sec="notifications"] .ovs-nhead b')?.textContent`), 'Notifications', `${name}: the section is named`));
            await page.evaluate(`document.querySelector('.ovs-list [data-sec="notifications"] .ovs-nhead-more').click()`);
            await eventually(async () => assert.equal(await page.evaluate('window.notificationsExpanded'), true, `${name}: notifications expand in place`));
            await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="you"]').click()`);
            // 4.220.0: no "The Dock" row in You (the floating Dock is gone; the timer has its button on the Vibe tab).
            await eventually(async () => assert.equal(await page.evaluate(`!!document.querySelector('.ovs-dockyou-b, .ovs-dock-you')`), false, `${name}: no Dock row in You`));
            await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="here"]').click()`);
            await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="feed"]').click()`);
            assert.ok(await until(`(document.querySelector('.ovs-starttabs [aria-selected="true"]') || {}).textContent.trim().startsWith('Feed')`), `${name}: Feed is chosen in place`);
            await page.evaluate('OpenVibeSearch.close()'); await wait(300);
            // With the Dock able to lend its panels (OpenVibeDock.mountInto): Messages and AI open INSIDE the menu, under its
            // own head, and become the chosen place; Feed and closing hand the panel back.
            // 4.220.0: on every screen (a computer opened a floating Dock; the owner, 11-12: "one unified UI").
            // 4.224.0: Vibe is one list of runs (ov-run.js) with its own filters: no Chat · Code · Agents switch.
            // 4.266.0: Vibe is the one session surface (ov-session.js), your Actor on top: no Actor | Codes switch.
            await page.evaluate(`window.went = null; window.log = []; window.OpenVibeDock = { filterChats(q) { window.filtered = q; }, mountInto(host, o) { window.log.push('mount:' + o.tab); host.innerHTML = '<div class="stub"></div>';
                return { show(t) { window.log.push('show:' + t); }, destroy() { window.log.push('destroy'); host.innerHTML = ''; } }; } };
                window.OpenVibeSession = { mount(host, o) { window.log.push('session' + (o.base.endsWith('/api/frame') ? '' : ' wrong base') + (o.actor && o.actions ? ':actor' : '')); host.innerHTML = '<div class="ovse runstub"></div>';
                    return { list() { window.log.push('list'); }, start(t) { window.asked = t; return Promise.resolve({}); }, prefill(t) { window.asked = t; }, destroy() { window.log.push('runs-destroy'); host.innerHTML = ''; } }; } }`);
            await page.evaluate(OPEN(true)); await wait(350);
            const inside = async () => page.evaluate(`({ door: !!document.querySelector('.ovs.ovs-in-door'), list: !document.querySelector('.ovs-list').hidden, stub: !!document.querySelector('.ovs-door-host .stub'),
                runs: !!document.querySelector('.ovs-door-host .runstub'), sw: !!document.querySelector('.ovs-door-sw, .ovs-door-top, [data-part]'),
                chosen: Array.from(document.querySelectorAll('.ovs-starttabs .ovs-tab[aria-selected="true"]')).map((t) => t.textContent.trim()).join(' ') })`);
            await page.evaluate(`document.querySelector('.ovs-starttabs [data-dock="vibe"]').click()`); await wait(120);
            {
                await eventually(async () => assert.deepEqual(await inside(), { door: true, list: false, stub: false, runs: true, sw: false, chosen: 'Vibe' }, `${name}: Vibe opens inside the menu, on its runs, with no switch`));
                await eventually(async () => assert.equal(await page.evaluate('window.went'), null, `${name}: no floating Dock`));
                // 4.223.0: the timer is in every box's + (the owner: "the timer should be in the plus thing"), not in a row.
                assert.equal(await page.evaluate(`!!document.querySelector('.ovs-ai-timer')`), false, `${name}: no timer button in Vibe`);
                await page.evaluate(`document.querySelector('.ovs-input').value = 'find this'; document.querySelector('.ovs-input').dispatchEvent(new Event('input', { bubbles: true }));`); await wait(170);
                await page.evaluate(`document.querySelector('.ovs-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));`);
                await eventually(async () => assert.equal(await page.evaluate('window.asked'), 'find this', `${name}: Enter in Vibe starts a run with the words`));
                await page.evaluate(`document.querySelector('.ovs-input').value = ''; document.querySelector('.ovs-input').dispatchEvent(new Event('input', { bubbles: true }));`);
                await page.evaluate(`document.querySelector('.ovs-starttabs [data-dock="chats"]').click()`); await wait(80);
                await eventually(async () => assert.deepEqual(await inside(), { door: true, list: false, stub: true, runs: false, sw: false, chosen: 'Chat' }, `${name}: Chat inside the menu, the runs handed back`));
                await page.evaluate(`document.querySelector('.ovs-input').value = 'sara'; document.querySelector('.ovs-input').dispatchEvent(new Event('input', { bubbles: true }));`); await wait(180);
                await eventually(async () => assert.equal(await page.evaluate('window.filtered'), 'sara', `${name}: Messages search filters conversations in place`));
                await page.evaluate(`document.querySelector('.ovs-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));`);
                await eventually(async () => assert.equal(await page.evaluate(`!!(document.querySelector('.ovs-input').value === '' && document.querySelector('.ovs.is-open'))`), true, `${name}: Escape clears before closing`));
                await page.evaluate(`document.querySelector('.ovs-starttabs [data-tab="feed"]').click()`); await wait(80);
                await eventually(async () => assert.deepEqual(await inside(), { door: false, list: true, stub: false, runs: false, sw: false, chosen: 'Feed' }, `${name}: Feed hands the panel back`));
                await page.evaluate(`document.querySelector('.ovs-starttabs [data-dock="vibe"]').click()`); await wait(80);
                await page.evaluate('OpenVibeSearch.close()'); await wait(300);
                await eventually(async () => assert.deepEqual(await page.evaluate('window.log'), ['session:actor', 'runs-destroy', 'mount:chats', 'destroy', 'session:actor', 'runs-destroy'], `${name}: one mount at a time, handed back on Messages, on Feed and on close`));
                // 4.266.0 (plan §AD.8): no Actor | Codes switch over the Vibe door; who works on it is the session's. The
                // field's ↗ opens Actor's own site.
                await page.evaluate(OPEN(true));
                await until(`!!document.querySelector('.ovs-starttabs [data-dock="vibe"]')`);
                await page.evaluate(`window.log = []; document.querySelector('.ovs-starttabs [data-dock="vibe"]').click()`);
                await eventually(async () => assert.deepEqual(await page.evaluate(`({ sw: !!document.querySelector('.ovs-vibe-switch, .ovs-vibe-sw'), session: !!document.querySelector('.ovs-door-host .runstub'), open: (document.querySelector('.ovs-field a.ovs-ctx[href]') || {}).href || null })`), { sw: false, session: true, open: 'https://openvibe.actor/chat' }, `${name}: one surface, no switch; its sign links to openvibe.actor`));
                await page.evaluate('OpenVibeSearch.close()');
                await until(`!document.querySelector('.ovs.is-open')`);
                // A place asked for by name (the Dock's open({ tab: 'code' }), the composer's timer): Vibe with its sessions open.
                await page.evaluate(OPEN(true)); await wait(300);
                await page.evaluate(`window.log = []; OpenVibeSearch.door('code')`); await wait(80);
                await eventually(async () => assert.deepEqual(await page.evaluate('window.log'), ['session:actor', 'list'], `${name}: door('code') opens Vibe on its sessions`));
                await page.evaluate(`OpenVibeSearch.door('agent')`); await wait(80);
                await eventually(async () => assert.deepEqual(await page.evaluate('window.log'), ['session:actor', 'list', 'list'], `${name}: door('agent') opens the sessions of the open Vibe`));
                await page.evaluate('OpenVibeSearch.close()'); await wait(300);
            }
            await page.evaluate('delete window.OpenVibeDock; delete window.OpenVibeSession');
            // Opened from a button: the sheet grows out of that button's centre, wherever the sheet itself was placed.
            if (width > 900) {
                await page.evaluate(OPEN(true).replace("frame: {},", `frame: {}, anchor: { top: 52, left: ${width - 150}, cx: ${width - 130}, cy: 26 },`));
                assert.ok(await until(`!!document.querySelector('.ovs.is-open.ovs-anchored .ovs-panel')`), 'opened from a button');
                // Measured once the sheet has stopped growing: a fixed wait read it mid-motion on a busy machine (2026-11-10).
                await wait(120);
                await until(`document.querySelector('.ovs-panel').getAnimations().every((a) => a.playState !== 'running')`);
                const o = await page.evaluate(`(() => { const p = document.querySelector('.ovs-panel'), r = p.getBoundingClientRect(); return { origin: parseFloat(getComputedStyle(p).transformOrigin), left: r.left, right: r.right }; })()`);
                assert.ok(Math.abs(o.origin - (width - 130 - o.left)) <= 2, `the sheet's origin is the pressed button's centre (${JSON.stringify(o)})`);
                assert.ok(o.right <= width && o.left >= 0, `and the sheet is wholly on the screen (${JSON.stringify(o)})`);
                await page.evaluate('OpenVibeSearch.close()'); await wait(300);
            }
            // A visitor: three places, as before.
            await page.evaluate(OPEN(false));
            assert.ok(await until(`document.querySelectorAll('.ovs.is-open .ovs-starttabs .ovs-tab').length === 3`), `${name}: a visitor has this site, Feed and You`);
            await eventually(async () => assert.deepEqual((await page.evaluate(ROW)).map((t) => t.label), ['Chat', 'Feed', 'My'].map((x, i) => x), `${name}: in that order`));
            await page.close();
        }
        for (const width of [390, 1280]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await page.goto('http://127.0.0.1:' + server.address().port + '/', { maxMs: 6000 });
            await page.evaluate(`window.OpenVibeNotifications = { init() {}, unread: () => 7 };
                new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/navbar.js'; document.head.appendChild(s); s.onload = () => { OpenVibeNavbar.init({ service: 'chat', auth: 'external', user: { id: 7, username: 'maya', display_name: 'Maya' }, token: 't', search: true, dock: true, links: [{ id: 'rooms', label: 'Rooms', href: '/rooms' }] }); ok(); }; s.onerror = no; })`);
            await page.evaluate(`window.fetch = async (url) => String(url).includes('/api/v1/changelog')
                ? new Response(JSON.stringify({ entries: [{ service: 'live', subject: 'A shipped change', deployed_at: new Date(Date.now() - 10000).toISOString() }] }), { status: 200 })
                : new Response('{}', { status: 404 }); localStorage.setItem('ovs-feed-seen', '1');`);
            const endBadge = Date.now() + 7000;
            while (!await page.evaluate("!!document.querySelector('.ovnav-avatar-count:not([hidden])')") && Date.now() < endBadge) await wait(80);
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.openvibe-bell, #openvibe-bell-mount')"), false, `${width}px: no bar bell or bell mount`));
            await eventually(async () => assert.equal(await page.evaluate("document.querySelector('.ovnav-avatar-count')?.textContent"), '7', `${width}px: avatar carries the unread count`));
            await page.evaluate("document.querySelector('#openvibe-avatar-btn').click()"); await wait(500);
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovs.is-open .ovs-starttabs [data-tab=you][aria-selected=true]')"), true, `${width}px avatar opens You`));
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovs.is-open [data-sec=notifications], .ovs.is-open .ovh-tab[data-tab=notifications][aria-selected=true]')"), true, `${width}px avatar opens at Notifications`));
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.openvibe-navbar .ovs-feed-dot:not([hidden])')"), true, `${width}px menu button carries the calm Feed dot`));
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovdk.is-open')"), false, `${width}px avatar does not open the floating Dock`));
            await page.close();
        }
        // Two pages in one browser context share the Feed seen time; the receiving open menu redraws its badge at once.
        // Both read the same changelog, as from Network: a look marks the newest change the Feed showed (#1000), so a change
        // stamped at each page's own read would be newer in tab 2 than anything tab 1 showed, and rightly still count there.
        const shipped = new Date(Date.now() - 10000).toISOString();
        const sharedContext = await browser.newContext();
        const pages = await Promise.all([390, 390].map((width) => h.openPage(browser, sharedContext, { width, height: 780 })));
        for (const p of pages) {
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await p.evaluate(`window.fetch = async () => new Response(JSON.stringify({ entries: [{ service: 'live', subject: 'A shipped change', deployed_at: '${shipped}' }] }), { status: 200 });
                localStorage.setItem('ovs-feed-seen', '1');`);
            await p.evaluate(OPEN(false)); await wait(250);
        }
        const waitBadge = async (p) => { const until = Date.now() + 5000; while (Date.now() < until) { if (await p.evaluate("!!document.querySelector('.ovs-starttabs [data-tab=feed] .ovs-tabnew')")) return true; await wait(60); } return false; };
        assert.ok(await waitBadge(pages[1]), 'tab 2 starts with a Feed count');
        await pages[0].evaluate("document.querySelector('.ovs-starttabs [data-tab=feed]').click()");
        // The look travels tab 1 → localStorage → tab 2's storage event; a slow runner can take longer than a fixed sleep.
        // Waited for with eventually(), then sampled for 400 ms: it stays clear once the tabs' last messages have arrived
        // (a change stamped newer in tab 2 would bring the count back).
        const noBadge = "!document.querySelector('.ovs-starttabs [data-tab=feed] .ovs-tabnew')";
        await eventually(async () => assert.equal(await pages[1].evaluate(noBadge), true, 'seeing Feed in tab 1 clears its count in tab 2'));
        for (const end = Date.now() + 400; Date.now() < end;) {
            assert.equal(await pages[1].evaluate(noBadge), true, 'the Feed count in tab 2 stays clear');
            await wait(60);
        }
        for (const p of pages) await p.close();
        await sharedContext.dispose();
        // Two copies of the changelog: tab 2 read a change newer than anything tab 1 showed. A look in tab 1 marks only
        // what it showed, so that change still counts in tab 2 whichever tab's message lands last, and tab 1's open Feed
        // wears no count from tab 2's copy.
        const older = new Date(Date.now() - 20000).toISOString(), newer = new Date(Date.now() - 5000).toISOString();
        const copyContext = await browser.newContext();
        const copies = await Promise.all([390, 390].map((width) => h.openPage(browser, copyContext, { width, height: 780 })));
        for (const [i, p] of copies.entries()) {
            const entries = [{ service: 'live', subject: 'A shipped change', deployed_at: older }].concat(i ? [{ service: 'live', subject: 'A later change', deployed_at: newer }] : []);
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await p.evaluate(`window.fetch = async () => new Response(${JSON.stringify(JSON.stringify({ entries }))}, { status: 200 });
                localStorage.setItem('ovs-feed-seen', '1');`);
            await p.evaluate(OPEN(false));
            await eventually(async () => assert.equal(await p.evaluate(`!!document.querySelector('.ovs-starttabs [data-tab=feed] .ovs-tabnew')`), true, `tab ${i + 1} starts with a Feed count`));
        }
        await copies[0].evaluate("document.querySelector('.ovs-starttabs [data-tab=feed]').click()");
        const badge = "(document.querySelector('.ovs-starttabs [data-tab=feed] .ovs-tabnew') || {}).textContent || ''";
        await eventually(async () => assert.equal(await copies[0].evaluate("localStorage.getItem('ovs-feed-seen')"), String(Date.parse(older)), 'the look in tab 1 marks the newest change it showed'));
        await eventually(async () => assert.deepEqual([await copies[0].evaluate(badge), await copies[1].evaluate(badge)], ['', '1'], 'tab 1\'s open Feed has no count; tab 2 still counts its later change'));
        for (const end = Date.now() + 400; Date.now() < end;) {
            assert.deepEqual([await copies[0].evaluate(badge), await copies[1].evaluate(badge)], ['', '1'], 'and both stay so once the tabs\' messages have landed');
            await wait(60);
        }
        for (const p of copies) await p.close();
        await copyContext.dispose();
        console.log('menu-places-chrome: avatar notifications at 390/1280 with no bar bell; Feed seen syncs across tabs; one menu; phone Messages and AI search stay in place');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
