'use strict';
const serveCss = require('./helpers/serve-css');
// search.js and loading.js in a real headless Chrome (4.21.0). Search: the navbar's magnifier (and "/") loads search.js
// on first use and opens the panel; with nothing typed it shows this site's pages; typing asks OpenVibe.Search's
// suggest (here a local stand-in) with the older request cancelled, puts this site's results first, and always offers
// "all of OpenVibe" and "Ask Vibe"; arrows and Escape work; titles are text, never markup. Loading: a poster-backed
// overlay that steps, slows with actions, fails with Retry and fades out; skeleton rows. Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('search-loading-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const asked = [];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Rooms · OpenVibe.Chat</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main><div id="player" style="position:relative;width:360px;height:202px"></div><div id="list"></div></main>
<script src="/navbar.js"></script><script src="/loading.js"></script>
<script>
  // search.js asks Search through Network's /api/frame/suggest (every site's connect-src allows openvibe.network); this
  // page answers instead (same shape), slowly for "slow". Asking search.openvibe.network itself is a failure here.
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => {
    const url = new URL(String(u), location.href);
    if (url.hostname === 'openvibe.network' && url.pathname === '/api/frame/suggest') return window.__realFetch('/suggest' + url.search, init);
    if (url.hostname === 'openvibe.network' && url.pathname === '/api/frame/query') return window.__realFetch('/query' + url.search, init);
    if (url.hostname === 'search.openvibe.network') throw new TypeError('refused by connect-src');
    if (url.hostname === 'openvibe.network') return new Response('{}', { status: 404 });   // the Frame and the catalog: offline here
    return window.__realFetch(u, init);
  };
  OpenVibeNavbar.init({ service: 'chat', user: null, links: [{ label: 'Rooms', href: '/rooms', icon: 'fa-people-group' }, { label: 'Servers', href: '/servers', icon: 'fa-server' }],
    search: { label: 'OpenVibe.Chat', page: '/search' } });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/suggest') {
        const q = u.searchParams.get('q');
        asked.push(q);
        const body = JSON.stringify({ suggestions: [
            { owner: 'live', type: 'vod', id: '1', title: `${q} stream <b>bold</b>`, canonical_url: 'https://openvibe.video/v/1' },
            { owner: 'chat', type: 'room', id: 'r', title: `${q} room`, canonical_url: 'https://openvibe.chat/r/night-owls' },
            { owner: 'evil', type: 'x', id: 'e', title: 'bad link', canonical_url: 'javascript:alert(1)' },
        ] });
        const send = () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(body); };
        return q === 'slow' ? setTimeout(send, 600) : send();
    }
    if (u.pathname === '/query') {
        // The fabric through Network (4.29.0): OpenVibe's documents at once, the web a moment later.
        const scopes = u.searchParams.get('scopes');
        asked.push(`query:${scopes}`);
        const web = scopes === 'web';
        const body = JSON.stringify(web
            ? { results: [{ scope: 'web', kind: 'page', title: 'Night owls <i>forum</i>', url: 'https://example.org/owls', snippet: 'People who stay up.', site: 'example.org', provider: 'wikipedia' }, { scope: 'web', kind: 'page', title: 'bad', url: 'javascript:alert(1)', provider: 'deepseek' }],
                groups: { web: 2 }, answer: null, citations: [], route: { explain: [{ scope: 'web', step: 'wikipedia', ok: true, count: 1, ms: 300 }], cost_usd: 0 }, next_cursor: null }
            : { results: [{ scope: 'network', kind: 'document', title: 'night room', url: 'https://openvibe.chat/r/night-owls', owner: 'chat', type: 'room', snippet: 'Late chats.' }, { scope: 'network', kind: 'document', title: 'night stream', url: 'https://openvibe.video/v/1', owner: 'live', type: 'vod' }],
                groups: { network: 2 }, answer: null, citations: [], route: { explain: [{ scope: 'network', step: 'index', ok: true, count: 2 }], cost_usd: 0 }, next_cursor: null });
        const send = () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(body); };
        return web ? setTimeout(send, 300) : send();
    }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-search-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await wait(200);
        // ── Search ──
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.getElementById("openvibe-search-btn")'), true, 'the magnifier is in the bar'));
        await eventually(async () => assert.strictEqual(await p.evaluate('typeof window.OpenVibeSearch'), 'undefined', 'search.js is not loaded until asked'));
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
        // search.js loads on first use: wait for its box, not a fixed time (macOS runners took longer than 400 ms, 4.28.0's CI).
        for (let i = 0; i < 50 && !(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-input")')); i++) await wait(100);
        await wait(150);
        let v = await p.evaluate(`({ open: !!document.querySelector('.ovs.is-open'), focused: document.activeElement && document.activeElement.className,
            tabs: document.querySelectorAll('.ovs-tab[data-tab]').length,
            groups: [...document.querySelectorAll('.ovs-group')].map((g) => g.firstChild.textContent), links: [...document.querySelectorAll('.ovs-link span')].map((t) => t.textContent),
            // 4.411.0: every site is in the first door's Apps (their folders too) once ov-home.js is in, the small tiles before.
            sites: [...document.querySelectorAll('.ovs-grid.is-mini .ovs-tile b, .ovs-appshome .ovh-app b, .ovs-appshome .ovh-app .ovh-name')].map((t) => t.textContent.trim()),
            // While the box shows its own suggestions (4.283.0) the placeholder gives way and stays its name.
            placeholder: document.querySelector('.ovs-input').placeholder || document.querySelector('.ovs-input').getAttribute('aria-label') })`);
        assert.ok(v.open && v.focused === 'ovs-input', '"/" opened the panel and focused the box');
        // 4.149.0 (the owner, 11-08: "tabs at the top … the main tab should just show links that exist on that site, and
        // under that the full list of sites"): this site's tab, Feed and You; nothing typed opens on this site's tab.
        assert.strictEqual(v.tabs, 3, 'three tabs at the top');
        assert.deepStrictEqual([v.groups[0], v.links], ['Pages on Chat', ['Home', 'Rooms', 'Servers']], 'nothing typed: this site\'s own pages first, Home leading them (no link names the home)');
        assert.ok(v.sites.includes('Live') && v.sites.includes('Tools'), 'then every site, even before the Frame answers');
        assert.strictEqual(v.placeholder, 'Search Chat, or ask Vibe', 'the site by its short name (4.48.0)');
        // The suggestion alone, no word before it (4.283.0; the owner, 11-16: "remove the text try").
        const ghostLine = await p.evaluate(`(() => { const l = document.querySelector('.ovs-input + .ovt-ghost .ovt-line:last-child'); return l ? l.textContent : ''; })()`);
        // 4.419.0 (the owner's shot on openvibe.actor, 12-12: the box said "Live" alone): the line says what Tab does,
        // Open / Search / Ask <name>:, never the old "Try".
        assert.ok(!/^(Try|Find|Again:) /.test(ghostLine), `no "Try" before it (${JSON.stringify(ghostLine)})`);
        assert.ok(!ghostLine || /^(Open|Search|Ask [^:]+:) /.test(ghostLine), `it says what Tab does (${JSON.stringify(ghostLine)})`);
        // The box completes from this site's pages (and the person's searches, history and sites); Tab takes it.
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'Roo'; i.dispatchEvent(new Event('input')); return 1; })()`);
        await eventually(async () => assert.strictEqual(await p.evaluate('document.querySelector(".ovs-ghost").textContent'), 'Rooms', 'the completion shows behind the text'));
        await p.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); 1');
        await eventually(async () => assert.strictEqual(await p.evaluate('document.querySelector(".ovs-input").value'), 'Rooms', 'Tab takes it'));
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = ''; i.dispatchEvent(new Event('input')); return 1; })()`);
        await wait(100);
        await eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".ovs-grid.is-mini .ovs-tile, .ovs-appshome .ovh-grid .ovh-app") && !document.querySelector("[data-ovs-fold=all]")'), 'every site is in the tab itself (the Apps, 4.411.0), with no fold'));
        // Typing: one request for the latest text (the earlier one cancelled), this site's results first.
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'slow'; i.dispatchEvent(new Event('input')); setTimeout(() => { i.value = 'night'; i.dispatchEvent(new Event('input')); }, 250); })(); 1`);
        await wait(1200);
        v = await p.evaluate(`({ groups: [...document.querySelectorAll('.ovs-group')].map((g) => g.firstChild.textContent), rows: [...document.querySelectorAll('.ovs-item a')].map((a) => [a.querySelector('.ovs-title').textContent, a.getAttribute('href')]),
            bold: !!document.querySelector('.ovs-list .ovs-title b'), active: document.querySelector('.ovs-opt.is-active .ovs-title').textContent })`);
        assert.deepStrictEqual(v.groups, ['On Chat', 'Across OpenVibe', 'Search']);
        assert.deepStrictEqual(v.rows[0], ['night room', 'https://openvibe.chat/r/night-owls'], 'the room on this site comes first');
        assert.ok(v.rows.some(([t, u]) => t === 'night stream <b>bold</b>' && u === 'https://openvibe.video/v/1'), 'a title is text, never markup');
        assert.ok(!v.bold, 'no markup from a title reached the page');
        assert.ok(!v.rows.some(([, u]) => /^javascript:/.test(u)), 'a script link is dropped');
        assert.ok(v.rows.some(([t, u]) => t === 'Search “night” on Chat' && u.endsWith('/search?q=night')), 'this site\'s own search page');
        assert.ok(v.rows.some(([t, u]) => t === 'All results for “night”' && u === 'https://search.openvibe.network/?q=night'), 'every result, in this panel (the link for a new tab)');
        // 4.328.0: a guest's Ask Vibe answers in the menu (menu-guest-ask-chrome), it does not go to openvibe.chat.
        assert.ok(v.rows.some(([t, u]) => t === 'Ask Vibe: “night”' && /#$/.test(u)), 'a guest asks here');
        assert.strictEqual(v.active, 'night room', 'the first row is ready for Enter');
        assert.ok(asked.includes('night'), 'Search was asked');
        // Enter (no row picked, not a place's exact name): every result here, OpenVibe's first, the web as it answers.
        await p.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); 1');
        await wait(150);
        v = await p.evaluate(`({ rtabs: !document.querySelector('.ovs-rtabs').hidden, tabs: [...document.querySelectorAll('.ovs-rtabs .ovs-tab:not([hidden])')].map((t) => t.textContent + (t.getAttribute('aria-selected') === 'true' ? '*' : '')),
            groups: [...document.querySelectorAll('.ovs-group')].map((g) => g.firstChild.textContent), loading: !!document.querySelector('.ovs-skel'), open: !!document.querySelector('.ovs.is-open') })`);
        assert.ok(v.open && v.rtabs, 'Enter shows the results view in the panel');
        assert.deepStrictEqual(v.tabs, ['All*', 'OpenVibe', 'Web', 'Video', 'News', 'Products'], 'scope tabs; Yours only for a signed-in person');
        assert.deepStrictEqual(v.groups.slice(0, 2), ['On Chat', 'Across OpenVibe'], 'this site first');
        assert.ok(v.loading && v.groups.includes('From the web'), 'the web is still coming: skeleton rows, OpenVibe already shown');
        await wait(500);
        v = await p.evaluate(`({ rows: [...document.querySelectorAll('.ovs-item a')].map((a) => [a.querySelector('.ovs-title').textContent, a.getAttribute('href'), (a.querySelector('.ovs-meta') || {}).textContent || '']),
            route: (document.querySelector('.ovs-route') || {}).textContent, markup: !!document.querySelector('.ovs-list i') })`);
        assert.ok(v.rows.some(([t, u, m]) => t === 'Night owls <i>forum</i>' && u === 'https://example.org/owls' && m === 'example.org · via Wikipedia'), 'a web result says where it came from');
        assert.ok(!v.markup && !v.rows.some(([, u]) => /^javascript:/.test(u)), 'titles are text and script links are dropped');
        assert.ok(/^Searched OpenVibe in \d+ ms · the web through Wikipedia in /.test(v.route), `the route in words: ${v.route}`);
        assert.ok(asked.includes('query:network') && asked.includes('query:web'), 'two questions: OpenVibe quickly, the web on its own');
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'nigh'; i.dispatchEvent(new Event('input')); return 1; })()`);
        await eventually(async () => assert.strictEqual(await p.evaluate('document.querySelector(".ovs-rtabs").hidden'), true, 'typing goes back to suggestions'));
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'night'; i.dispatchEvent(new Event('input')); return 1; })()`);
        await wait(400);
        await p.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); 1');
        await eventually(async () => assert.notStrictEqual(await p.evaluate('document.querySelector(".ovs-opt.is-active .ovs-title").textContent'), 'night room', 'arrows move'));
        await p.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 1');
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.querySelector(".ovs.is-open")'), false, 'Escape closes'));
        // Back closes the menu and stays on the page (4.128.0, the owner 11-07: Back on a phone left the page).
        const before = await p.evaluate('location.href');
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
        for (let i = 0; i < 30 && !(await p.evaluate('!!document.querySelector(".ovs.is-open")')); i++) await wait(100);
        await eventually(async () => assert.strictEqual(await p.evaluate('!!(history.state && history.state.ovsMenu)'), true, 'opening adds one history entry'));
        await p.evaluate('history.back(); 1');
        await wait(400);
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.querySelector(".ovs.is-open")'), false, 'Back closes the menu'));
        await eventually(async () => assert.strictEqual(await p.evaluate('location.href'), before, 'and stays on the page'));

        // ── The network's cards: a picture before the title, exactly as the entry sent it (Contracts 0.320.0) ──
        // The cards are the Feed tab's (4.149.0).
        await p.evaluate(`OpenVibeSearch.open({ service: 'chat', tab: 'feed', scope: { label: 'Chat', page: '/search' }, links: [], frame: { cards: [
            { id: 'trending', site: 'media-hub', title: 'Trending', kind: 'rows', items: [
                { title: 'A walk', meta: '9 views this week', url: 'https://openvibe.video/v/1', image: { src: 'https://openvibe.media/t/1.jpg?w=640', w: 640, h: 360 } },
                { title: 'No picture', url: 'https://openvibe.video/v/2', image: { src: 'javascript:alert(1)' } },
            ], more: { label: 'Watch more', url: 'https://openvibe.video/' } },
        ] } }); 1`);
        await wait(300);
        v = await p.evaluate(`(() => { const imgs = [...document.querySelectorAll('img.ovs-thumb')]; const tiles = document.querySelectorAll('.ovs-thumb--ico').length; const row = imgs[0] && imgs[0].closest('.ovs-item');
            return { count: imgs.length, tiles, attrs: imgs[0] && ['src', 'width', 'height', 'loading', 'decoding', 'alt'].map((k) => imgs[0].getAttribute(k)),
                href: row && row.querySelector('a').getAttribute('href'), title: row && row.querySelector('.ovs-title').textContent,
                beforeTitle: !!(imgs[0] && imgs[0].nextElementSibling && imgs[0].nextElementSibling.classList.contains('ovs-main')) }; })()`);
        assert.strictEqual(v.count, 1, 'only the https picture is drawn');
        assert.ok(v.tiles >= 1, 'the rows without a picture in that group keep their icon in a picture-sized tile (4.139.0)');
        assert.deepStrictEqual(v.attrs, ['https://openvibe.media/t/1.jpg?w=640', '72', '40', 'lazy', 'async', ''], 'a 72x40 lazy thumbnail with empty alt (4.139.0)');
        assert.deepStrictEqual([v.href, v.title, v.beforeTitle], ['https://openvibe.video/v/1', 'A walk', true], 'the same row, picture before its title');
        await p.evaluate('OpenVibeSearch.close(); 1');

        // ── Loading ──
        v = await p.evaluate(`new Promise((done) => {
            const l = OpenVibeLoading.mount(document.getElementById('player'), { label: 'Connecting', sub: 'Getting your viewer ready', steps: 4,
                poster: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="purple"/></svg>') });
            const box = document.querySelector('.ovld');
            const r = { role: box.getAttribute('role'), unknown: box.classList.contains('is-unknown'), label: box.querySelector('.ovld-label').textContent };
            l.update({ step: 1, label: 'Opening secure link', sub: 'Almost there' });
            setTimeout(() => {
                r.p = box.style.getPropertyValue('--ovld-p'); r.unknown2 = box.classList.contains('is-unknown'); r.label2 = box.querySelector('.ovld-label').textContent;
                r.poster = box.querySelector('.ovld-poster').classList.contains('is-in');
                let tapped = 0;
                l.slow({ hint: 'Taking longer than usual.', actions: [{ label: 'Copy details', onClick: () => { tapped++; } }] });
                r.slow = box.classList.contains('is-slow'); box.querySelector('.ovld-acts button').click(); r.tapped = tapped;
                l.fail({ title: 'Could not connect', detail: 'The stream stopped answering.', actions: [{ label: 'Retry', onClick: () => {} }] });
                setTimeout(() => {
                    r.failed = box.classList.contains('is-failed'); r.alert = box.getAttribute('role'); r.title = box.querySelector('.ovld-label').textContent; r.retry = box.querySelector('.ovld-acts button').textContent;
                    l.done(); setTimeout(() => { r.gone = !document.querySelector('.ovld');
                        const s = OpenVibeLoading.skeleton(document.getElementById('list'), { rows: 3 }); r.skel = document.querySelectorAll('.ovld-skel-row').length; s.done(); r.skelGone = !document.querySelector('.ovld-skel'); done(r); }, 1100);   // the tick shows (420 ms), then the fade (400 ms)
                }, 400);
            }, 400);
        })`);
        assert.deepStrictEqual([v.role, v.unknown, v.label], ['status', true, 'Connecting'], 'it starts as an unknown progress, announced politely');
        assert.deepStrictEqual([v.p, v.unknown2, v.label2], ['40%', false, 'Opening secure link'], 'step 2 of 4 fills the line');
        assert.strictEqual(v.poster, true, 'the poster faded in behind');
        assert.deepStrictEqual([v.slow, v.tapped], [true, 1], 'slow: a hint and its action');
        assert.deepStrictEqual([v.failed, v.alert, v.title, v.retry], [true, 'alert', 'Could not connect', 'Retry'], 'failed: said, with Retry');
        assert.strictEqual(v.gone, true, 'done: it fades and leaves');
        assert.deepStrictEqual([v.skel, v.skelGone], [3, true], 'skeleton rows');
        const sideways = await p.evaluate('document.documentElement.scrollWidth - innerWidth');
        assert.strictEqual(sideways, 0, 'nothing scrolls sideways at 390 px');
        console.log('search-loading-chrome: search (lazy, scoped, cancelled, safe, keyboard) and loading (steps, slow, fail, done, skeleton) ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
