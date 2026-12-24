'use strict';

// The "AI at work" highlight follows the feed's state on every way out of a glimpse. A site's own (scoped) glimpse
// expands in place; when Network says there is no next page the expansion loads nothing, so the highlight must be
// re-checked by the expansion itself, not only by the next page's load (review of #920 at 943a7264).
// Actual widget in a local DOM (linkedom), every response an inert fixture; no Chrome, no timers waited on.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const time = new Date(2026, 2, 8, 12).toISOString();
const rows = [0, 1, 2].map((i) => ({ id: 'fixture:' + i, title: 'Public paper ' + i, text: 'paper', at: time, kind: 'video',
    site: 'video', actor: { name: 'Example' }, url: 'https://example.test/v' + i }));
const route = (u) => u.pathname.split('/').pop();

function fixture(opts, { next = null, search = null } = {}) {
    const { document, Event, HTMLElement } = parseHTML('<!doctype html><html><head></head><body><div id="feed"></div></body></html>').window;
    const el = document.getElementById('feed'), urls = [];
    HTMLElement.prototype.focus = function () {};
    HTMLElement.prototype.getBoundingClientRect = () => ({ top: 1200 });
    let held = null;
    const win = {
        document, URL, URLSearchParams, AbortController, Date, navigator: {}, clearTimeout, setTimeout,
        location: { href: 'http://127.0.0.1:49009/video' }, innerHeight: 900,
        IntersectionObserver: class { observe() {} unobserve() {} },
        fetch: async (url) => {
            const u = new URL(url);
            urls.push(u);
            if (route(u) === 'examples') return { ok: true, json: async () => ({ examples: [] }) };
            if (route(u) === 'search') {
                if (search === 'hold') return new Promise((resolve) => { held = () => resolve({ ok: true, json: async () => ({ items: [rows[0]] }) }); });
                return { ok: true, json: async () => ({ items: [rows[0]] }) };
            }
            const paged = u.searchParams.has('cursor');
            return { ok: true, json: async () => ({ items: paged ? [] : rows, next_cursor: paged ? null : next }) };
        },
    };
    win.window = win;
    vm.runInNewContext(source, win, { filename: 'ov-home.js' });
    const handle = win.OpenVibeHome.feed(el, { frameBase: 'http://127.0.0.1:49009/api/frame', siteLines: false, views: false,
        kinds: ['video'], sites: ['video'], glimpse: 1, ...opts });
    const card = () => el.querySelector('.ovfd-aiwork');
    const click = (b) => b.dispatchEvent(new Event('click', { bubbles: true }));
    return { el, handle, urls, card, click, release: () => held && held(),
        expand: () => click(el.querySelector('.ovfd-glimpse-more')) };
}

let failures = 0;
async function check(name, fn) {
    try { await fn(); console.log('  passed:', name); } catch (err) { failures++; console.error('  failed:', name, err.message); }
}

(async () => {
    await check('scoped glimpse with no next page: expanding shows the highlight', async () => {
        const x = fixture({});
        await settle();
        assert.equal(x.card().hidden, true, 'a glimpse has no highlight');
        x.expand();
        await settle();
        assert.equal(x.el.classList.contains('ovfd--glimpse'), false, 'the glimpse expanded in place');
        assert.equal(x.el.querySelector('.ovfd-more').textContent, "You're all caught up.", 'nothing more was loaded');
        assert.deepEqual(x.urls.filter((u) => route(u) === 'feed' && u.searchParams.has('cursor')), [], 'no next page was asked for');
        assert.equal(x.card().hidden, false, 'the expanded feed is For you: the highlight shows');
        assert.equal(x.el.querySelectorAll('.ovfd-aiwork').length, 1, 'still the one card');
    });
    await check('scoped glimpse with a next page: expanding shows the highlight (the path that already worked)', async () => {
        const x = fixture({}, { next: 'page-2' });
        await settle();
        assert.equal(x.card().hidden, true);
        x.expand();
        await settle();
        assert.ok(x.urls.some((u) => route(u) === 'feed' && u.searchParams.get('cursor') === 'page-2'), 'the next page was asked for');
        assert.equal(x.card().hidden, false);
    });
    await check('an opted-out feed stays without the highlight after expanding', async () => {
        const x = fixture({ aiHighlight: false });
        await settle();
        x.expand();
        await settle();
        assert.equal(x.card().hidden, true);
    });
    await check('a search running while the glimpse expands keeps the highlight hidden, its late reply too', async () => {
        const x = fixture({}, { search: 'hold' });
        await settle();
        const pending = x.handle.search('paper');
        await tick();
        x.expand();
        await settle();
        assert.equal(x.card().hidden, true, 'a search is on screen: no highlight');
        x.release();
        await pending; await settle();
        assert.equal(x.card().hidden, true, 'the late search reply does not bring it back');
        await x.handle.search(''); await settle();
        assert.equal(x.card().hidden, false, 'clearing the search restores it');
    });
    await check('the expand button pressed twice draws one card and one end note', async () => {
        const x = fixture({});
        await settle();
        const btn = x.el.querySelector('.ovfd-glimpse-more');
        x.click(btn); x.click(btn);
        await settle();
        assert.equal(x.el.querySelectorAll('.ovfd-aiwork').length, 1);
        assert.equal(x.card().hidden, false);
        assert.equal(x.el.querySelectorAll('.ovfd-more .ovfd-caught').length, 1);
    });
    if (failures) { console.error(`ai-feed-highlight-expand: ${failures} failed`); process.exit(1); }
    console.log('ai-feed-highlight-expand: the highlight follows a scoped glimpse into the full feed, with or without a next page');
    process.exit(0);   // the feed's own 30 s time refresh keeps re-arming
})().catch((e) => { console.error(e); process.exit(1); });
