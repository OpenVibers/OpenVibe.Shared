'use strict';

// 12-22 (the recheck of #936): a feed search that failed or timed out said "0 results" (or counted the loaded cards
// that matched), as if the search had answered. It now says it did not load and offers Retry, which asks again.
// The real widget in a local DOM; every answer is an inert fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const at = new Date().toISOString();
const rows = [1, 2, 3].map((i) => ({ id: 'fixture:' + i, title: 'Harbour paper ' + i, text: 'paper', at, kind: 'post',
    site: 'community', actor: { name: 'Example' }, url: 'https://example.test/' + i }));

function fixture(opts) {
    const { document, Event, HTMLElement } = parseHTML('<!doctype html><html><head></head><body><div id="feed"></div></body></html>').window;
    HTMLElement.prototype.getBoundingClientRect = () => ({ top: 1200 });
    let search = 'down';
    const asked = [];
    const win = {
        document, URL, URLSearchParams, AbortController, Date, navigator: {}, setTimeout, clearTimeout, innerHeight: 900,
        location: { href: 'http://127.0.0.1:49009/' },
        IntersectionObserver: class { observe() {} unobserve() {} },
        fetch: async (url) => {
            const u = new URL(url);
            if (u.pathname.endsWith('/examples')) return { ok: false };
            if (u.pathname.endsWith('/search')) {
                asked.push(u.searchParams.get('q'));
                if (search === 'down') throw new Error('fixture: search is down');
                if (search === 'error') return { ok: false, json: async () => ({}) };
                return { ok: true, json: async () => ({ items: rows.slice(0, 1) }) };
            }
            return { ok: true, json: async () => ({ items: rows, next_cursor: null }) };
        },
    };
    win.window = win;
    vm.runInNewContext(source, win, { filename: 'ov-home.js' });
    const el = document.getElementById('feed');
    const handle = win.OpenVibeHome.feed(el, { frameBase: 'http://127.0.0.1:49009/api/frame', siteLines: false, views: false,
        onSearch: (q) => handle.search(q), ...opts });
    const head = () => el.querySelector('.ovfd-results');
    return {
        el, handle, asked, head, mode: (m) => { search = m; },
        status: () => head().querySelector('[role="status"]')?.textContent,
        button: (label) => [...head().querySelectorAll('button')].find((b) => b.textContent === label),
        click: (b) => b.dispatchEvent(new Event('click', { bubbles: true })),
        cards: () => el.querySelectorAll('.ovfd-list .ovfd-card').length,
    };
}

let failures = 0;
async function check(name, fn) {
    try { await fn(); console.log('  passed:', name); } catch (err) { failures++; console.error('  failed:', name, err.message); }
}

(async () => {
    for (const opts of [{}, { kinds: ['post'] }]) {
        for (const mode of ['down', 'error']) {
            await check(`a failed search says so (${mode}, ${JSON.stringify(opts)})`, async () => {
                const x = fixture(opts);
                await tick();
                x.mode(mode);
                await x.handle.search('nothing like this');
                assert.equal(x.status(), 'Search did not load.', 'never "0 results" for a search that did not answer');
                assert.ok(x.button('Retry'), 'Retry is offered');
                assert.ok(x.head().querySelector('[aria-label="Clear feed search"]'), 'Clear stays');
                await x.handle.search('harbour');
                assert.equal(x.status(), 'Search did not load. 3 from the loaded feed.', 'loaded matches are named as such');
                assert.equal(x.cards(), 3, 'the loaded cards that match still show');
            });
        }
        await check(`Retry asks once more and shows the answer (${JSON.stringify(opts)})`, async () => {
            const x = fixture(opts);
            await tick();
            await x.handle.search('harbour');
            const retry = x.button('Retry');
            x.mode('up');
            x.click(retry);
            assert.equal(retry.isConnected, false, 'a second tap finds no Retry to ask again');
            assert.match(x.head().textContent, /^Searching/, 'the head says Searching while it asks');
            await tick();
            assert.deepEqual(x.asked, ['harbour', 'harbour'], 'one more request');
            assert.equal(x.status(), '1 result');
            assert.equal(x.button('Retry'), undefined);
            assert.equal(x.handle.query, 'harbour');
        });
    }
    await check('an answered search shows its count and no Retry', async () => {
        const x = fixture({});
        await tick();
        x.mode('up');
        await x.handle.search('anything');
        assert.equal(x.status(), '1 result');
        assert.equal(x.button('Retry'), undefined);
    });
    process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
