'use strict';
// 12-29 (OpenVibe.Host's browser check): openvibe.community/pulse loaded /shared/items.js twice. The feed (ov-home.js,
// loadItems) looked only for its own script[data-ov-items], the navbar (OV.names → items()) only for its own promise, so a
// page with both, or a page that wrote the tag itself, got a second copy. Each now finds any items.js tag on the page and
// waits for it, and no order of the two, no failed load and no missing OpenVibeItems leaves either waiting for ever.
// The checks never hand a DOM node to assert: a failed deepEqual of linkedom nodes renders the whole document and its
// window, which took 20 GB before this file was written so.
//   node test/items-js-once.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const ROOT = path.join(__dirname, '..');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const itemsTags = (doc) => [...doc.querySelectorAll('script')].filter((s) => /\/items\.js(\?|$)/.test(s.getAttribute('src') || ''));
const fire = (doc, type) => itemsTags(doc)[0].dispatchEvent(new doc.defaultView.Event(type));
const settled = async (p) => { let done = false; p.then(() => { done = true; }); await tick(); return done; };

// ── the feed: ov-home.js loadItems ───────────────────────────────────────────────────────────────────────────────
const HOME = fs.readFileSync(path.join(ROOT, 'ov-home.js'), 'utf8').replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { _loadItems: loadItems,');
assert.ok(HOME.includes('_loadItems: loadItems'), 'the test reaches loadItems');
// A feed on `document` (a new page when none is given), its globals in `root` even after the navbar's part set a window;
// its timers wait in `later` until the test runs them.
function feed(head, root = {}, document = parseHTML(`<html><head>${head}</head><body></body></html>`).document) {
    const later = [];
    new Function('fetch', 'globalThis', 'window', 'document', 'location', 'navigator', 'matchMedia', 'setTimeout', 'clearTimeout', HOME)(
        async () => ({ ok: false }), root, undefined, document, { href: 'https://openvibe.community/pulse', origin: 'https://openvibe.community' }, {},
        () => ({ matches: false }), (fn, ms) => { later.push({ fn, ms }); return 0; }, () => {});
    const load = () => root.OpenVibeHome._loadItems({ sibling: (name) => `/shared/${name}?v=abc` });
    return { document, root, later, load };
}

// ── the navbar: OV.names(scope) ──────────────────────────────────────────────────────────────────────────────────
function navbar(head) {
    const { document, window } = parseHTML(`<html><head>${head}</head><body><b data-ov-subject="usr_01HZZZZZZZZZZZZZZZZZZZZZZZ">Ada</b></body></html>`);
    global.window = global; global.document = document;
    global.location = { hostname: 'openvibe.community', href: 'https://openvibe.community/pulse', pathname: '/pulse', protocol: 'https:', origin: 'https://openvibe.community' };
    try { Object.defineProperty(global, 'navigator', { value: { userAgent: 'test' }, configurable: true }); } catch { /* */ }
    global.CustomEvent = window.CustomEvent;
    global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete global.OV; delete global.OpenVibeItems; delete global.OpenVibeNavbar;
    delete require.cache[require.resolve(path.join(ROOT, 'navbar.js'))];
    return { document, nav: require(path.join(ROOT, 'navbar.js')) };
}
// What decorate was given, said in words (the page itself, the body, anything else).
const dressed = (n, seen) => seen.map((s) => (s === n.document ? 'page' : s === n.document.body ? 'body' : 'other'));
const wearing = (seen) => { global.OpenVibeItems = { decorate: (s) => { seen.push(s); return 1; } }; };

(async () => {
    for (const [what, head] of [
        ["the navbar's tag", '<script id="ov-items-loader" async src="/shared/items.js?v=abc"></script>'],
        ['a tag the page wrote itself', '<script src="/shared/items.js"></script>'],
    ]) {
        const f = feed(head);
        const p = f.load();
        assert.equal(itemsTags(f.document).length, 1, `the feed does not load items.js again beside ${what}`);
        assert.equal(await settled(p), false, `the feed waits for ${what}`);
        fire(f.document, 'load');
        assert.equal(await settled(p), true, `and goes on when ${what} has loaded`);
    }
    {
        const f = feed('');
        f.load();
        const tags = itemsTags(f.document);
        assert.equal(tags.length, 1, 'a page without items.js gets it from the feed, once');
        assert.ok(tags[0].hasAttribute('data-ov-items'), 'marked as the feed’s');
    }
    {
        const f = feed('<script src="/data/items.json"></script>');
        f.load();
        assert.equal(itemsTags(f.document).length, 1, 'a script that only looks like items.js (items.json) does not stand in for it');
    }
    {
        const f = feed('', { OpenVibeItems: { decorate() { return 0; } } });
        const p = f.load();
        assert.equal(itemsTags(f.document).length, 0, 'items.js already running: nothing is loaded');
        assert.equal(await settled(p), true, 'and the feed goes on at once');
    }
    {
        const f = feed('<script id="ov-items-loader" src="/shared/items.js?v=abc"></script>');
        const p = f.load();
        fire(f.document, 'error');
        assert.equal(await settled(p), true, 'a tag that failed to load lets the feed go on');
    }
    {
        // A tag that loaded (or failed) before the feed looked fires nothing more: the feed's own timer ends the wait.
        const f = feed('<script src="/shared/items.js"></script>');
        const p = f.load();
        assert.equal(await settled(p), false, 'the feed waits for a tag that says nothing');
        const timers = f.later.filter((t) => t.ms > 0 && t.ms <= 10000);
        assert.ok(timers.length >= 1, 'with a timer of at most 10 s');
        timers.forEach((t) => t.fn());
        assert.equal(await settled(p), true, 'and goes on when it runs out');
    }

    for (const [what, head] of [
        ["the feed's tag", '<script data-ov-items async src="/shared/items.js?v=abc"></script>'],
        ['a tag the page wrote itself', '<script src="/shared/items.js"></script>'],
    ]) {
        const n = navbar(head);
        const seen = [];
        n.nav.names(n.document.body);
        assert.equal(itemsTags(n.document).length, 1, `the navbar does not load items.js again beside ${what}`);
        wearing(seen);
        fire(n.document, 'load');
        await tick();
        const got = dressed(n, seen);
        assert.ok(got.includes('body'), `the names are dressed once ${what} has loaded: ${got.join(', ')}`);
        assert.ok(got.every((x) => x === 'page' || x === 'body'), `and only where names were asked for: ${got.join(', ')}`);
    }
    {
        const n = navbar('');
        n.nav.names(n.document.body);
        const tags = itemsTags(n.document);
        assert.equal(tags.length, 1, 'a page without items.js gets it from the navbar, once');
        assert.ok(tags[0].hasAttribute('data-ov-items'), 'with the mark the feed looks for');
        // The other order: the navbar first, then the feed on the same page.
        const f = feed('', {}, n.document);
        const p = f.load();
        assert.equal(itemsTags(n.document).length, 1, 'the feed after the navbar does not load items.js again');
        fire(n.document, 'load');
        assert.equal(await settled(p), true, 'and goes on when the navbar’s copy has loaded');
    }
    {
        const n = navbar('<script data-ov-items src="/shared/items.js?v=abc"></script>');
        const seen = [];
        n.nav.names(n.document.body);
        fire(n.document, 'load');   // loaded, but OpenVibeItems never came (the file failed inside)
        await tick();
        wearing(seen);
        n.nav.names(n.document.body);
        await tick();
        assert.ok(dressed(n, seen).includes('body'), 'a load without OpenVibeItems leaves the names plain and the next call dresses them');
    }
    {
        const n = navbar('<script src="/shared/items.js"></script>');
        const seen = [];
        n.nav.names(n.document.body);
        fire(n.document, 'error');
        await tick();
        assert.deepEqual(dressed(n, seen), [], 'a tag that failed leaves the names plain, and nothing waits');
    }
    {
        // A tag that never says anything: the navbar's own timer ends the wait.
        const real = global.setTimeout;
        const timers = [];
        let n;
        global.setTimeout = (fn, ms, ...a) => { if (ms >= 1000) { timers.push(fn); return 0; } return real(fn, ms, ...a); };
        try { n = navbar('<script src="/shared/items.js"></script>'); n.nav.names(n.document.body); } finally { global.setTimeout = real; }
        const seen = [];
        assert.ok(timers.length >= 1, 'the navbar keeps a timer on a tag that says nothing');
        wearing(seen);
        timers.forEach((fn) => fn());
        await tick();
        assert.ok(dressed(n, seen).includes('body'), 'and dresses the names when it runs out, if items.js came meanwhile');
    }
    console.log('items.js once: the feed and the navbar each find the other’s tag, or the page’s own, and never wait for ever');
    process.exit(0);
})().catch((e) => { console.error(e && e.message ? `${e.name}: ${e.message}` : e); process.exit(1); });
