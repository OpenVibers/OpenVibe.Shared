'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const h = require('../browser-harness');
const frame = require('../frame');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('finished-nav-hydrates-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const root = path.join(__dirname, '..');
const links = [
    { id: 'videos', label: 'Videos', href: '/', icon: 'fa-play' },
    { id: 'search', label: 'Search', href: '/search', icon: 'fa-magnifying-glass' },
    { id: 'upload', label: 'Upload', href: '/upload', icon: 'fa-upload' },
];
const user = { id: 'usr_firstpaint', username: 'firstpaint', role: 'member' };
const parts = `(() => {
    const nav = document.querySelector('#navbar-mount > nav');
    const rect = nav.getBoundingClientRect();
    const links = [...nav.querySelectorAll('.openvibe-navbar-links a')].map(a =>
        [a.textContent.trim(), a.getAttribute('href'), a.classList.contains('active'), !!a.querySelector('svg')]);
    const right = nav.querySelector('.openvibe-navbar-right');
    const account = right.querySelector('.openvibe-navbar-avatar,.openvibe-navbar-login');
    const accountRect = account.getBoundingClientRect();
    return { node: nav, text: nav.querySelector('.name').textContent.trim(), links,
        mark: !!nav.querySelector('.openvibe-navbar-brand .ov-mark svg'),
        menu: !!nav.querySelector('#openvibe-burger svg'),
        account: account.className, accountSize: [accountRect.width,accountRect.height],
        box: [rect.x,rect.y,rect.width,rect.height],
        empty: nav.querySelectorAll('i[data-ov-icon]:not(:has(svg)),i[data-ov-brand]:not(:has(svg))').length };
})()`;

// The same options on both sides: what the server printed and what the page's own init passes.
const options = (extra = {}) => ({ service: 'video', brandName: 'OpenVibe.Video', links, user: null, auth: 'external',
    networkLinks: false, notifications: false, wallet: false, messages: false, ...extra });
const client = (extra = {}) => JSON.stringify({ ...options(extra), countViews: false, appBar: false, releaseWatch: false, speculate: false });
const studio = [links[0], { id: 'studio', label: 'Studio', href: '/studio', children: [
    { id: 'record', label: 'Record', href: '/record' }, { id: 'yours', label: 'Your videos', href: '/mine' }] }];
const fixtures = {
    guest: { navbar: options() },
    member: { navbar: options({ user }) },
    chips: { navbar: options({ user, chips: [{ id: 'stars', label: 'Stars', value: '1' }] }) },
    nested: { links: studio, navbar: options({ links: studio }) },
    'navbar-links': { navbar: options({ links: [{ id: 'only', label: 'Fixture only', href: '/fixture-only' }] }) },
    legacy: { legacy: true, links: studio },
    glyphs: { navbar: options(), body: '<i data-ov-icon="mute" id="glyph-a"></i><i data-ov-icon="mute" id="glyph-b"></i><i class="fa-solid fa-volume-xmark" id="glyph-c"></i><i class="fa-solid fa-arrow-right" id="glyph-d"></i><i class="fa-solid fa-arrow-right" id="glyph-e"></i><i class="fa-solid fa-arrow-right" id="glyph-f" data-fa-transform="rotate-90"></i>' },
    'drawer-legacy': { navbar: options({ drawer: 'legacy' }) },
    'drawer-search-off': { navbar: options({ search: false }) },
};
const visibleLinks = '[...document.querySelectorAll("a[href]")].filter(a => a.getClientRects().length).map(a => a.getAttribute("href"))';
const navState = `(() => { const nav = document.querySelector('#navbar-mount > nav'); const r = nav.getBoundingClientRect();
    return { same: nav === window.firstNav, navs: document.querySelectorAll('#navbar-mount > nav').length,
        avatar: !!nav.querySelector('#openvibe-avatar-btn'), login: !!nav.querySelector('#openvibe-login-btn'),
        stale: document.querySelectorAll('#navbar-mount .openvibe-navbar-avatar').length,
        chip: [...nav.querySelectorAll('.ovnav-chip[data-chip-id="stars"] .ovnav-chip-v')].map(v => v.textContent),
        box: [r.x, r.y, r.width, r.height], errors: window.__errors }; })()`;

async function until(page, condition) {
    for (let i = 0; i < 100; i++) {
        if (await page.evaluate(condition)) return;
        await new Promise(r => setTimeout(r, 30));
    }
    throw new Error('fixture did not become ready: ' + condition);
}

async function main() {
    let base;
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, base || 'http://127.0.0.1');
        const fixture = /^\/f\/([a-z-]+)$/.exec(url.pathname);
        if (fixture && fixtures[fixture[1]]) {
            const f = fixtures[fixture[1]];
            const nav = f.legacy ? frame.serverNav({ name: 'OpenVibe.Video', service: 'video', links: f.links })
                : frame.finishedNav({ name: 'OpenVibe.Video', service: 'video', url: base + url.pathname, links: f.links, navbar: f.navbar });
            res.setHeader('content-type', 'text/html; charset=utf-8');
            return res.end(`<!doctype html><html data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style><script>window.__errors=[];addEventListener('error',e=>__errors.push(String(e.message)))</script><script src="/shared/navbar.js" defer></script></head><body>${nav}<main>${frame.inlineIcons(f.body || '')}</main></body></html>`);
        }
        if (url.pathname === '/search') {
            const signedIn = url.searchParams.has('signed-in');
            const person = signedIn ? user : null;
            const nav = frame.finishedNav({ name: 'OpenVibe.Video', service: 'video', url: base + '/search',
                navbar: { service: 'video', brandName: 'OpenVibe.Video', links, user: person,
                    auth: 'external', networkLinks: false, notifications: false, wallet: false, messages: false } });
            res.setHeader('content-type', 'text/html; charset=utf-8');
            return res.end(`<!doctype html><html data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style><script src="/shared/navbar.js" defer></script></head><body>${nav}<main>Page content</main></body></html>`);
        }
        const match = /^\/shared\/([a-z0-9.-]+\.(?:js|css|woff2))$/.exec(url.pathname);
        if (!match || !fs.existsSync(path.join(root, match[1]))) return res.writeHead(404).end();
        const file = match[1];
        res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript');
        return res.end(fs.readFileSync(path.join(root, file)));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-finished-nav-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) for (const signedIn of [false, true]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await page.goto(base + '/search' + (signedIn ? '?signed-in' : ''), { maxMs: 12000 });
            await until(page, '!!window.OpenVibeNavbar && !!document.querySelector("[data-ov-hydrate]")');
            const before = await page.evaluate(parts.replace('return { node: nav,', 'window.firstNav = nav; return { node: true,'));
            // Before the library's sheet is there: one menu button, never the search one beside it as an unstyled box.
            assert.equal(await page.evaluate(`(() => { const nav = document.querySelector('[data-ov-hydrate]'); const h = (q) => { const e = nav.querySelector(q); return e ? e.getBoundingClientRect().height : 0; }; return h('.ovnav-burger') > 0 && h('.ovnav-search') > 0; })()`), false, 'the printed bar shows the menu button once');
            assert.equal(before.empty, 0, `${width}px ${signedIn}: no empty icons in response`);
            assert.equal(before.mark, true, `${width}px ${signedIn}: mark is inline`);
            assert.equal(before.menu, true, `${width}px ${signedIn}: menu drawing is inline`);
            await page.evaluate(`OpenVibeNavbar.init(${JSON.stringify({ service: 'video', brandName: 'OpenVibe.Video', links,
                user: signedIn ? user : null, auth: 'external', networkLinks: false, notifications: false,
                wallet: false, messages: false, countViews: false, appBar: false, releaseWatch: false,
                speculate: false })})`);
            const after = await page.evaluate(parts.replace('return { node: nav,', 'return { node: nav === window.firstNav,'));
            assert.equal(after.node, true, `${width}px ${signedIn}: hydration retains server nav`);
            for (const key of ['text', 'links', 'mark', 'menu', 'account', 'empty'])
                assert.deepEqual(after[key], before[key], `${width}px ${signedIn}: ${key} unchanged`);
            assert.deepEqual(after.accountSize, before.accountSize, `${width}px ${signedIn}: account slot does not resize`);
            assert.deepEqual(after.box, before.box, `${width}px ${signedIn}: navbar does not shift`);
            await until(page, '!!document.getElementById("openvibe-navbar-styles")?.sheet');
            const styled = await page.evaluate(parts.replace('return { node: nav,', 'return { node: nav === window.firstNav,'));
            assert.deepEqual(styled.box, before.box, `${width}px ${signedIn}: full stylesheet keeps navbar geometry`);
            assert.deepEqual(styled.accountSize, before.accountSize, `${width}px ${signedIn}: full stylesheet keeps account slot`);
            // Everything in the bar can be pressed where it stands (12-28: the first-paint style took the logo button's
            // `position` away, so its enlarged hit area lay over the whole bar and a press on any link opened the site menu).
            const covered = await page.evaluate(`[...document.querySelectorAll('#navbar-mount > nav a, #navbar-mount > nav button')].map((e) => {
                const r = e.getBoundingClientRect(), s = getComputedStyle(e);
                if (!r.width || !r.height || r.left < 0 || r.right > innerWidth || s.visibility === 'hidden' || s.pointerEvents === 'none') return null;
                const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return at && at.closest('a,button') === e ? null : (e.className || e.tagName) + ' under ' + (at && (at.className || at.tagName)); }).filter(Boolean)`);
            assert.deepEqual(covered, [], `${width}px ${signedIn}: nothing in the bar lies over a link or a button`);
            // And nothing enlarges a hit area without its button as the anchor.
            const loose = await page.evaluate(`[...document.querySelectorAll('#navbar-mount > nav a, #navbar-mount > nav button')].filter((e) => getComputedStyle(e).position === 'static'
                && ['::before', '::after'].some((x) => { const s = getComputedStyle(e, x); return s.content !== 'none' && s.position === 'absolute'; })).map((e) => e.className || e.tagName)`);
            assert.deepEqual(loose, [], `${width}px ${signedIn}: every enlarged hit area belongs to its button`);
            await page.close();
        }
        const open = async (name, js = true) => {
            const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 844, js });
            await page.goto(base + '/f/' + name, { maxMs: 12000 });
            if (js) {
                await until(page, '!!window.OpenVibeNavbar && !!document.querySelector("[data-ov-hydrate]")');
                await page.evaluate('window.firstNav = document.querySelector("#navbar-mount > nav"); const r = firstNav.getBoundingClientRect(); window.firstBox = [r.x, r.y, r.width, r.height]');
            }
            return page;
        };
        const init = (page, extra) => page.evaluate(`(() => { try { OpenVibeNavbar.init(${client(extra)}); return null; } catch (e) { return String(e && e.message); } })()`);

        // (1) Printed for a guest, the page knows a member (and the other way round): the bar is drawn for who is here,
        // with its listeners, in place of the printed one, at the same size.
        for (const [printed, extra, want] of [['guest', { user }, 'member'], ['member', {}, 'guest'], ['guest', {}, 'guest'], ['member', { user }, 'member']]) {
            const page = await open(printed);
            const box = await page.evaluate('firstBox');
            assert.equal(await init(page, extra), null, `${printed} printed, ${want} here: init does not throw`);
            const after = await page.evaluate(navState);
            assert.equal(after.navs, 1, `${printed} printed, ${want} here: one bar`);
            assert.equal(after.avatar, want === 'member', `${printed} printed, ${want} here: avatar only for a member`);
            assert.equal(after.login, want === 'guest', `${printed} printed, ${want} here: sign-in only for a guest`);
            if (want === 'guest') assert.equal(after.stale, 0, `${printed} printed, guest here: no stale avatar`);
            assert.equal(after.same, printed === want, `${printed} printed, ${want} here: the printed node is kept only when it matches`);
            assert.deepEqual(after.box, box, `${printed} printed, ${want} here: the bar keeps its place and size`);
            assert.deepEqual(after.errors, [], `${printed} printed, ${want} here: no page errors`);
            if (want === 'member') await page.evaluate('document.querySelector("#openvibe-avatar-btn").click()');
            assert.deepEqual((await page.evaluate(navState)).errors, [], `${printed} printed, ${want} here: the avatar's listener runs`);
            await page.close();
        }

        // (2) A chip that changes after the printed bar was taken over is drawn again; an unchanged one keeps the node.
        {
            const page = await open('chips');
            const chips = (value) => ({ user, chips: [{ id: 'stars', label: 'Stars', value }] });
            assert.equal(await init(page, chips('1')), null, 'chips: init');
            let now = await page.evaluate(navState);
            assert.equal(now.same, true, 'chips: same chips keep the printed node');
            assert.deepEqual(now.chip, ['1'], 'chips: printed value');
            assert.equal(await init(page, chips('2')), null, 'chips: second init');
            now = await page.evaluate(navState);
            assert.deepEqual(now.chip, ['2'], 'chips: the new value is shown, not the printed one');
            assert.equal(now.navs, 1, 'chips: one bar');
            assert.deepEqual(now.errors, [], 'chips: no page errors');
            await page.close();
        }

        // (3) JavaScript off: every place the bar was given is reachable, a dropdown's too, and links given only as
        // navbar.links; the legacy server nav already was.
        for (const [name, hrefs] of [['nested', ['/', '/studio', '/record', '/mine']], ['navbar-links', ['/fixture-only']], ['legacy', ['/', '/studio', '/record', '/mine']]]) {
            const page = await open(name, false);
            const reachable = await page.evaluate(visibleLinks);
            for (const href of hrefs) assert.ok(reachable.includes(href), `${name}, JavaScript off: ${href} is reachable (${reachable.join(' ')})`);
            await page.close();
        }

        // (4) The printed mark shows every state once ov-mark.js has it, at the size it was printed.
        {
            const page = await open('guest');
            assert.equal(await init(page, {}), null, 'mark: init');
            await until(page, '!!window.__ovMark && !!document.querySelector(".openvibe-navbar-brand .ov-mark").__ovm');
            const brandMark = 'document.querySelector(".openvibe-navbar-brand .ov-mark")';
            const out = [];
            for (const state of ['ok', 'no', 'error', '']) {
                await page.evaluate(`${brandMark}.${state ? `setAttribute('data-state', '${state}')` : "removeAttribute('data-state')"}`);
                // The V moves to its shape over a few frames; a page error ends the wait too.
                await until(page, `${brandMark}.__ovm.raf === 0 || window.__errors.length > 0`);
                out.push(await page.evaluate(`${brandMark}.querySelector('.va')?.getAttribute('d') || null`));
            }
            const mark = await page.evaluate(`(() => { const m = ${brandMark}, va = m.querySelector('.va'), r = m.getBoundingClientRect();
                return { out: ${JSON.stringify(out)}, stroke: va ? getComputedStyle(va).stroke : 'none', size: [r.width, r.height], errors: window.__errors }; })()`);
            assert.deepEqual(mark.errors, [], 'mark: states raise no page errors');
            assert.ok(mark.out.every(Boolean), 'mark: the V is drawn for every state');
            assert.equal(new Set(mark.out.slice(0, 3)).size, 3, 'mark: ok, no and error draw three shapes');
            assert.notEqual(mark.stroke, 'none', 'mark: the V has its stroke');
            assert.equal(mark.size[0], 42, 'mark: printed width kept');
            await page.close();
        }

        // (5) A drawing the server made is replaced when the element asks for another one; one that still asks for the
        // same drawing keeps its node.
        {
            const page = await open('glyphs');
            assert.equal(await init(page, {}), null, 'glyphs: init');
            await until(page, '!!window.OVGlyphs');
            const g = await page.evaluate(`(async () => {
                const a = document.getElementById('glyph-a'), b = document.getElementById('glyph-b'), c = document.getElementById('glyph-c');
                const before = a.innerHTML, bSvg = b.querySelector('svg'), cBefore = c.innerHTML;
                a.setAttribute('data-ov-icon', 'volume'); b.setAttribute('data-ov-icon', 'mute');
                c.classList.replace('fa-volume-xmark', 'fa-volume-high');
                const fresh = document.createElement('i'); fresh.setAttribute('data-ov-icon', 'volume'); document.body.append(fresh);
                // The server drew arrow-right with no transform; the same name now asks for one (and one already did).
                const d = document.getElementById('glyph-d'), e = document.getElementById('glyph-e'), f = document.getElementById('glyph-f');
                const dBefore = d.querySelector('svg'), eSvg = e.querySelector('svg');
                d.setAttribute('data-fa-transform', 'rotate-90');
                const turned = document.createElement('i'); turned.className = 'fa-solid fa-arrow-right'; turned.setAttribute('data-fa-transform', 'rotate-90'); document.body.append(turned);
                await null;
                const style = (el) => { const v = el.querySelector('svg'); return v && v.getAttribute('style'); };
                const inner = (el) => el.querySelector('svg') && el.querySelector('svg').innerHTML;
                return { changed: a.innerHTML !== before, a: inner(a), volume: inner(fresh), bSame: b.querySelector('svg') === bSvg,
                    cChanged: c.innerHTML !== cBefore, c: inner(c), errors: window.__errors,
                    dNew: d.querySelector('svg') !== dBefore, dStyle: style(d), turnedStyle: style(turned), fStyle: style(f), eSame: e.querySelector('svg') === eSvg, eStyle: style(e) };
            })()`);
            assert.equal(g.changed, true, 'glyphs: mute to volume is drawn again');
            assert.equal(g.a, g.volume, 'glyphs: the new drawing is volume');
            assert.equal(g.cChanged, true, 'glyphs: a Font Awesome class change is drawn again');
            assert.equal(g.c, g.volume, 'glyphs: the class change draws volume');
            assert.equal(g.bSame, true, 'glyphs: an unchanged mute keeps its drawing');
            assert.equal(g.dNew, true, 'glyphs: the same name with a new transform is drawn again');
            assert.match(g.turnedStyle || '', /transform/, 'glyphs: a fresh transformed icon is rotated');
            assert.equal(g.dStyle, g.turnedStyle, 'glyphs: the redrawn icon matches a fresh draw');
            assert.equal(g.fStyle, g.turnedStyle, 'glyphs: an icon printed with a transform is drawn rotated');
            assert.equal(g.eSame, true, 'glyphs: an unchanged plain arrow keeps its drawing');
            assert.equal(g.eStyle, null, 'glyphs: an unchanged plain arrow is not rotated');
            assert.deepEqual(g.errors, [], 'glyphs: no page errors');
            await page.close();
        }

        // (6) The old drawer (drawer: 'legacy', or a site with search: false) opens on a printed bar: the first-paint rule
        // that hides it closed must not outrank the stylesheet's open rule.
        for (const [name, extra] of [['drawer-legacy', { drawer: 'legacy' }], ['drawer-search-off', { search: false }]]) {
            const page = await open(name);
            assert.equal(await init(page, extra), null, `drawer ${JSON.stringify(extra)}: init`);
            await until(page, '!!document.getElementById("openvibe-navbar-styles")?.sheet');
            const closed = await page.evaluate('getComputedStyle(document.getElementById("openvibe-drawer")).display');
            assert.equal(closed, 'none', `drawer ${JSON.stringify(extra)}: closed drawer is hidden`);
            await page.evaluate('document.getElementById("openvibe-burger").click()');
            const now = await page.evaluate(`(() => { const d = document.getElementById('openvibe-drawer'), r = d.getBoundingClientRect();
                return { same: document.querySelector('#navbar-mount > nav') === window.firstNav, expanded: document.getElementById('openvibe-burger').getAttribute('aria-expanded'),
                    open: d.classList.contains('open'), display: getComputedStyle(d).display, size: [r.width, r.height], errors: window.__errors }; })()`);
            assert.equal(now.same, true, `drawer ${JSON.stringify(extra)}: the printed bar is kept`);
            assert.equal(now.expanded, 'true', `drawer ${JSON.stringify(extra)}: the burger says open`);
            assert.equal(now.display, 'flex', `drawer ${JSON.stringify(extra)}: the open drawer is shown`);
            assert.ok(now.size[0] > 0 && now.size[1] > 0, `drawer ${JSON.stringify(extra)}: the open drawer has a size`);
            assert.deepEqual(now.errors, [], `drawer ${JSON.stringify(extra)}: no page errors`);
            await page.evaluate('document.getElementById("openvibe-burger").click()');
            assert.equal(await page.evaluate('getComputedStyle(document.getElementById("openvibe-drawer")).display'), 'none', `drawer ${JSON.stringify(extra)}: pressed again it closes`);
            await page.close();
        }

        const response = frame.finishedNav({ name: 'OpenVibe.Video', service: 'video', url: base + '/search',
            navbar: { service: 'video', brandName: 'OpenVibe.Video', links } });
        assert.ok(gzipSync(response).length < 6144, 'finished nav adds less than 6 KB compressed');
        console.log('finished-nav-hydrates-chrome: printed and hydrated parts match at 390 and 1280px, signed out and in; a printed bar for someone else, a changed chip, links without JavaScript, the mark\'s states and a changed icon are drawn again');
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
