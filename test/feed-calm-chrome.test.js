'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-calm-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url.startsWith('/shared/ov-home.js')) { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(fs.readFileSync(path.join(root, 'ov-home.js'))); return; }
    // ?scoped: a site's own Feed, a glimpse that expands in place (its search keeps the drawn cards aside).
    const mount = req.url.includes('scoped') ? `{ views: false, aiHighlight: false, sites: ['network'], glimpse: 2 }` : `{ views: false, aiHighlight: false }`;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/shared/ov-home.js"></script></head><body style="margin:0;width:390px"><div id="feed"></div><script>
        const at = (n) => new Date(Date.now() - n * 60000).toISOString();
        const post = (n) => ({ id: 'p' + n, kind: 'post', url: 'https://openvibe.network/p/' + n, title: 'Post ' + n, text: 'A paragraph to make the card tall enough for scrolling. '.repeat(3), at: at(n), site: 'network', site_name: 'Network', actor: { name: 'Alex' }, counts: {} });
        window.__items = Array.from({ length: 12 }, (_, i) => post(i + 1));
        window.__stream = false;
        window.fetch = (url) => {
            const s = String(url);
            if (s.includes('/feed/examples')) return Promise.resolve({ ok: true, json: async () => ({ examples: [] }) });
            if (s.includes('/feed?')) {
                // __pages (when set): one answer per cursor, '' for page one, which points on to the next.
                const cursor = new URL(s, location.href).searchParams.get('cursor') || '';
                window.__asked = (window.__asked || []).concat(cursor);
                const answer = window.__pages ? { items: window.__pages[cursor] || [], next_cursor: cursor === '' ? 'c2' : null } : { items: window.__items, next_cursor: null };
                // __answered settles once the Feed has read this answer (a macrotask after every chained microtask).
                const json = Promise.resolve(answer);
                window.__answered = json.then(() => new Promise((resolve) => setTimeout(resolve, 0)));
                return Promise.resolve({ ok: true, json: () => json });
            }
            return Promise.resolve({ ok: false, json: async () => ({}) });
        };
        window.__view = OpenVibeHome.feed(document.getElementById('feed'), ${mount});
    </script></body></html>`);
});

(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await h.launch();
    const context = await browser.newContext();
    const page = await h.openPage(browser, context, { width: 390, height: 640, block: ['*openvibe.media*'] });
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const until = async (expr) => { for (let i = 0; i < 100; i++) { const v = await page.evaluate(expr); if (v) return v; await wait(30); } return null; };
    try {
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        assert.ok(await until(`document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length === 12`), 'first page loaded');
        const before = await page.evaluate(`(() => {
            window.scrollTo(0, 380);
            window.__kept = document.querySelector('[data-ovfd-id="p4"]');
            return { count: document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length, top: window.__kept.getBoundingClientRect().top, scroll: scrollY,
                contentVisibility: getComputedStyle(window.__kept).contentVisibility };
        })()`);
        assert.strictEqual(before.contentVisibility, 'auto', 'offscreen cards skip layout with a stated size');
        await page.evaluate(`(() => {
            window.__items.unshift({ id: 'new', kind: 'post', url: 'https://openvibe.network/p/new', title: 'Newest post', text: 'new', at: new Date().toISOString(), site: 'network', site_name: 'Network', actor: { name: 'Alex' }, counts: {} });
            const now = Date.now; Date.now = () => now() + 30000; window.__view.update(); Date.now = now;
        })()`);
        assert.ok(await until(`document.querySelector('.ovfd-new')?.textContent === '1 new' && !document.querySelector('.ovfd-new').hidden`), 'one new button appears');
        const queued = await page.evaluate(`({ same: document.querySelector('[data-ovfd-id="p4"]') === window.__kept,
            count: document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length,
            top: window.__kept.getBoundingClientRect().top, scroll: scrollY })`);
        assert.strictEqual(queued.same, true, 'an unchanged card keeps its node');
        assert.strictEqual(queued.count, before.count, 'new post waits behind the button');
        assert.ok(Math.abs(queued.top - before.top) <= 1 && Math.abs(queued.scroll - before.scroll) <= 1, 'reading position does not jump');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        const after = await page.evaluate(`({ ids: [...document.querySelectorAll('.ovfd-list>[data-ovfd-id]')].map((x) => x.dataset.ovfdId),
            same: document.querySelector('[data-ovfd-id="p4"]') === window.__kept,
            top: window.__kept.getBoundingClientRect().top })`);
        assert.deepStrictEqual(after.ids, ['new', ...Array.from({ length: 12 }, (_, i) => 'p' + (i + 1))], 'newest first, all older cards retained');
        assert.strictEqual(after.same, true, 'showing new cards preserves unchanged cards');
        assert.ok(Math.abs(after.top - before.top) <= 1, 'showing new cards preserves the reading position');
        await page.evaluate(`(() => {
            const base = { kind: 'stream', site: 'live', site_name: 'Live', actor: { name: 'Alex' }, counts: {} };
            window.__items = ['same.jpg', 'same.jpg?w=160', 'different.jpg', ''].map((thumb, i) => ({ ...base, id: 's' + i, url: 'https://openvibe.live/s/' + i,
                title: 'Alex went live', at: new Date(Date.now() - i * 60000).toISOString(), media: thumb ? { thumb: 'https://openvibe.media/t/' + thumb } : {} }));
            [...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'For you').click();
        })()`);
        // A tab change must be real; select another kind and return to the wall.
        await page.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'Live').click()`);
        await page.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'For you').click()`);
        assert.ok(await until(`!!document.querySelector('.ovfd-lives')`), 'ended streams fold into one card');
        // One person's streams: one picture, the newest stream's (feed-one-picture-chrome has the rest).
        const pictures = await page.evaluate(`[...document.querySelectorAll('.ovfd-lives img')].map((x) => x.dataset.ovfdSrc || x.getAttribute('src'))`);
        assert.deepStrictEqual(pictures.map((x) => x.split('?')[0]), ['https://openvibe.media/t/same.jpg'], `one picture, the newest stream's: ${JSON.stringify(pictures)}`);
        // latest-matching-row-cancels-pending: A changes, then the newest answer has A as drawn again.
        const ids = `[...document.querySelectorAll('.ovfd-list>[data-ovfd-id]')].map((x) => x.dataset.ovfdId)`;
        await page.evaluate(`(() => {
            const base = Date.now();
            const one = (id, title, n) => ({ id, kind: 'post', url: 'https://openvibe.network/p/' + id, title, text: title, at: new Date(base - n * 60000).toISOString(), site: 'network', site_name: 'Network', actor: { name: 'Alex' }, counts: {} });
            window.__row = one;
            window.__items = [one('B', 'B Original', 2), one('A', 'A Original', 3)];
            window.__skew = 0;
            window.__check = (items) => { window.__items = items; window.__skew += 30000; const now = Date.now; Date.now = () => now() + window.__skew; window.__answered = null; window.__view.update(); Date.now = now; if (!window.__answered) throw new Error('the Feed did not check'); return window.__answered; };
            [...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'Live').click();
            [...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'For you').click();
        })()`);
        assert.ok(await until(`${ids}.join() === 'B,A'`), 'A and B mounted');
        const keptA = `document.querySelector('[data-ovfd-id="A"]')`;
        await page.evaluate(`window.__keptA = ${keptA}`);
        await page.evaluate(`window.__check([__row('B', 'B Original', 2), __row('A', 'A Changed', 3)])`);
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), 'Updates', 'a changed card queues an update');
        await page.evaluate(`window.__check([__row('B', 'B Original', 2), __row('A', 'A Original', 3)])`);
        assert.strictEqual(await page.evaluate(`document.querySelector('.ovfd-new').hidden`), true, 'the newest answer matching what is drawn cancels the queued change');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.ok(await page.evaluate(`${keptA} === window.__keptA && ${keptA}.textContent.includes('A Original') && !${keptA}.textContent.includes('A Changed')`), 'the drawn card keeps its original text');
        // A real new post stays queued while A's change comes and goes, and is shown newest first.
        await page.evaluate(`window.__check([__row('C', 'C Original', 1), __row('B', 'B Original', 2), __row('A', 'A Changed', 3)])`);
        await page.evaluate(`window.__check([__row('B', 'B Original', 2), __row('A', 'A Original', 3)])`);
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), '1 new', 'an unrelated new post stays queued');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.deepStrictEqual(await page.evaluate(ids), ['C', 'B', 'A'], 'the new post leads, the others keep their order');
        assert.ok(await page.evaluate(`${keptA} === window.__keptA && ${keptA}.textContent.includes('A Original') && !${keptA}.textContent.includes('A Changed')`), 'the obsolete change is not applied');
        assert.strictEqual(await page.evaluate(`document.querySelector('.ovfd-new').hidden`), true, 'nothing left queued');
        // A post dated ahead of this clock (tomorrow) goes under Today, as the first page draws it, not under a second Today.
        const days = `[...document.querySelectorAll('.ovfd-list>.ovfd-day')].map((x) => x.textContent)`;
        const daysBefore = await page.evaluate(days);
        await page.evaluate(`(() => {
            const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(12, 0, 0, 0);
            return window.__check([{ ...__row('F', 'F Ahead', 0), at: d.toISOString() }, __row('C', 'C Original', 1), __row('B', 'B Original', 2), __row('A', 'A Original', 3)]);
        })()`);
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.deepStrictEqual(await page.evaluate(ids), ['F', 'C', 'B', 'A'], 'the post ahead of the clock leads');
        assert.deepStrictEqual(await page.evaluate(days), daysBefore, 'a future-dated card adds no day line of its own');
        assert.strictEqual(await page.evaluate(`document.querySelector('.ovfd-list').firstElementChild.className`), 'ovfd-day', 'the day line still heads the list');
        // Pending during a search: out of reach, and nothing is put among the results.
        await page.evaluate(`window.__check([__row('G', 'G Original', 0), __row('F', 'F Ahead', 0), __row('C', 'C Original', 1), __row('B', 'B Original', 2), __row('A', 'A Original', 3)])`);
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), '1 new', 'G queued');
        await page.evaluate(`window.__view.search('Original')`);
        assert.ok(await until(`!!document.querySelector('.ovfd-results [role=status]') && !/Searching/.test(document.querySelector('.ovfd-results').textContent)`), 'search answered');
        const results = await page.evaluate(`[...document.querySelectorAll('.ovfd-list>*')].map((x) => x.textContent)`);
        assert.strictEqual(await page.evaluate(`document.querySelector('.ovfd-new').hidden`), true, 'the button is hidden while a search shows');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.deepStrictEqual(await page.evaluate(`[...document.querySelectorAll('.ovfd-list>*')].map((x) => x.textContent)`), results, 'a click during a search adds nothing to the results');
        // Older pages: a change to a card on page two, in view, is queued; a page-two card not drawn yet is not news.
        const many = (prefix, from) => `Array.from({ length: 12 }, (_, i) => __row('${prefix}' + i, '${prefix}' + i + ' Original', ${from} + i))`;
        await page.evaluate(`(() => {
            window.__view.search('');
            window.__pages = { '': ${many('p', 10)}, c2: ${many('q', 40)} };
            [...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'Live').click();
            [...document.querySelectorAll('.ovfd-chip')].find((x) => x.textContent === 'For you').click();
        })()`);
        assert.ok(await until(`document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length >= 12`), 'page one drawn');
        await page.evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
        assert.ok(await until(`document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length === 24 || (window.scrollTo(0, document.body.scrollHeight), false)`), 'page two drawn');
        const keptQ = `document.querySelector('[data-ovfd-id="q5"]')`;
        await page.evaluate(`(() => { ${keptQ}.scrollIntoView({ block: 'center' }); window.__keptQ = ${keptQ}; })()`);
        const topQ = await page.evaluate(`${keptQ}.getBoundingClientRect().top`);
        await page.evaluate(`(() => {
            window.__pages.c2 = window.__pages.c2.map((x) => x.id === 'q5' ? { ...x, title: 'q5 Changed', text: 'q5 Changed' } : x).concat(__row('q99', 'q99 Older', 90));
            window.__asked = [];
            const now = Date.now; window.__skew += 30000; Date.now = () => now() + window.__skew; window.__answered = null; window.__view.update(); Date.now = now;
            return window.__answered;
        })()`);
        assert.deepStrictEqual(await page.evaluate(`window.__asked`), ['', 'c2'], 'page one and the page in view are read again');
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), 'Updates', 'a change on an older page in view is queued, and its undrawn card is not counted new');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.ok(await page.evaluate(`${keptQ} !== window.__keptQ && ${keptQ}.isConnected && ${keptQ}.textContent.includes('q5 Changed')`), 'the older card is drawn changed in place');
        assert.ok(Math.abs(await page.evaluate(`${keptQ}.getBoundingClientRect().top`) - topQ) <= 1, 'the reading position holds');
        assert.strictEqual(await page.evaluate(`!!document.querySelector('[data-ovfd-id="q99"]')`), false, 'an older card not drawn yet stays for its page');
        // A site's expanded Feed keeps its cards aside during a search: the queued change waits and lands on the card it was for.
        await page.goto(`http://127.0.0.1:${server.address().port}/?scoped=1`);
        await page.evaluate(`(() => {
            const base = Date.now();
            window.__row = (id, title, n) => ({ id, kind: 'post', url: 'https://openvibe.network/p/' + id, title, text: title, at: new Date(base - n * 60000).toISOString(), site: 'network', site_name: 'Network', actor: { name: 'Alex' }, counts: {} });
            window.__skew = 0;
        })()`);
        assert.ok(await until(`!!document.querySelector('.ovfd-glimpse-more')`), 'the glimpse drew');
        await page.evaluate(`document.querySelector('.ovfd-glimpse-more').click()`);
        assert.ok(await until(`document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length === 12`), 'the glimpse expanded in place');
        await page.evaluate(`(() => {
            window.__items = window.__items.map((x) => x.id === 'p2' ? { ...x, title: 'Post 2 Changed' } : x);
            const now = Date.now; window.__skew += 30000; Date.now = () => now() + window.__skew; window.__answered = null; window.__view.update(); Date.now = now;
            return window.__answered;
        })()`);
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), 'Updates', 'the change is queued');
        await page.evaluate(`window.__view.search('Post')`);
        assert.ok(await until(`!!document.querySelector('.ovfd-results [role=status]')`), 'the search answered');
        assert.strictEqual(await page.evaluate(`document.querySelector('.ovfd-new').hidden`), true, 'hidden while the search shows');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        await page.evaluate(`window.__view.search('')`);
        assert.strictEqual(await page.evaluate(`!document.querySelector('.ovfd-new').hidden && document.querySelector('.ovfd-new').textContent`), 'Updates', 'the button returns with the feed');
        await page.evaluate(`document.querySelector('.ovfd-new').click()`);
        assert.ok(await page.evaluate(`(() => { const c = document.querySelector('.ovfd-list>[data-ovfd-id="p2"]'); return !!c && c.isConnected && c.textContent.includes('Post 2 Changed'); })()`), 'the update lands on the drawn card');
        assert.strictEqual(await page.evaluate(`document.querySelectorAll('.ovfd-list>[data-ovfd-id]').length`), 12, 'no card lost or doubled');
        console.log('feed-calm-chrome: retained cards, quiet new button, stable scroll, full order, unique stream pictures, stale updates canceled, future days under Today, quiet during search, older pages refreshed ok');
    } finally { await page.close(); await context.dispose(); await browser.close(); server.close(); }
})().catch((err) => { console.error(err.stack); process.exitCode = 1; server.close(); });
