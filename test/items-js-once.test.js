'use strict';
// 12-29 (OpenVibe.Host's browser check): openvibe.community/pulse loaded /shared/items.js twice. The feed (ov-home.js,
// loadItems) looked only for its own script[data-ov-items], the navbar (OV.names → items()) only for its own promise, so a
// page with both, or a page that wrote the tag itself, got a second copy. Each now finds any items.js tag on the page and
// waits for it.
//   node test/items-js-once.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const ROOT = path.join(__dirname, '..');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const itemsTags = (doc) => [...doc.querySelectorAll('script')].filter((s) => /\/items\.js/.test(s.getAttribute('src') || ''));

// ── the feed: ov-home.js loadItems ───────────────────────────────────────────────────────────────────────────────
const HOME = fs.readFileSync(path.join(ROOT, 'ov-home.js'), 'utf8').replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { _loadItems: loadItems,');
assert.ok(HOME.includes('_loadItems: loadItems'), 'the test reaches loadItems');
function feed(head, root = {}) {
    const { document, window } = parseHTML(`<html><head>${head}</head><body></body></html>`);
    const later = [];
    new Function('fetch', 'globalThis', 'document', 'location', 'navigator', 'matchMedia', 'setTimeout', 'clearTimeout', HOME)(
        async () => ({ ok: false }), root, document, { href: 'https://openvibe.community/pulse', origin: 'https://openvibe.community' }, {},
        () => ({ matches: false }), (fn) => { later.push(fn); return 0; }, () => {});
    const load = () => root.OpenVibeHome._loadItems({ sibling: (name) => `/shared/${name}?v=abc` });
    return { document, window, root, load };
}
const settled = async (p) => { let done = false; p.then(() => { done = true; }); await tick(); return done; };

(async () => { console.error('start');
    for (const [what, head] of [
        ["the navbar's tag", '<script id="ov-items-loader" async src="/shared/items.js?v=abc"></script>'],
        ['a tag the page wrote itself', '<script src="/shared/items.js"></script>'],
    ]) {
        const f = feed(head);
        const p = f.load();
        assert.equal(itemsTags(f.document).length, 1, `the feed does not load items.js again beside ${what}`);
        assert.equal(await settled(p), false, `the feed waits for ${what}`);
        itemsTags(f.document)[0].dispatchEvent(new f.window.Event('load'));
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
        const f = feed('', { OpenVibeItems: { decorate() { return 0; } } });
        const p = f.load();
        assert.equal(itemsTags(f.document).length, 0, 'items.js already running: nothing is loaded');
        assert.equal(await settled(p), true, 'and the feed goes on at once');
    }

    console.error('feed done');
    // ── the navbar: OV.names(scope) ─────────────────────────────────────────────────────────────────────────────────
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
        return { document, window, nav: require(path.join(ROOT, 'navbar.js')) };
    }
    for (const [what, head] of [
        ["the feed's tag", '<script data-ov-items async src="/shared/items.js?v=abc"></script>'],
        ['a tag the page wrote itself', '<script src="/shared/items.js"></script>'],
    ]) {
        const n = navbar(head);
        const seen = [];
        n.nav.names(n.document.body);
        assert.equal(itemsTags(n.document).length, 1, `the navbar does not load items.js again beside ${what}`);
        global.OpenVibeItems = { decorate: (s) => { seen.push(s); return 1; } };
        itemsTags(n.document)[0].dispatchEvent(new n.window.Event('load'));
        await tick();
        assert.deepEqual(seen, [n.document.body], `the names are dressed once ${what} has loaded`);
    }
    {
        const n = navbar('');
        n.nav.names(n.document.body);
        const tags = itemsTags(n.document);
        assert.equal(tags.length, 1, 'a page without items.js gets it from the navbar, once');
        assert.ok(tags[0].hasAttribute('data-ov-items'), 'with the mark the feed looks for');
    }
    console.log('items.js once: the feed and the navbar each find the other’s tag, or the page’s own');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
