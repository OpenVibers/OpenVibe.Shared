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
                // __answered settles once the Feed has read this answer (a macrotask after every chained microtask).
                const json = Promise.resolve({ items: window.__items, next_cursor: null });
                window.__answered = json.then(() => new Promise((resolve) => setTimeout(resolve, 0)));
                return Promise.resolve({ ok: true, json: () => json });
            }
            return Promise.resolve({ ok: false, json: async () => ({}) });
        };
        window.__view = OpenVibeHome.feed(document.getElementById('feed'), { views: false, aiHighlight: false });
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
        const pictures = await page.evaluate(`[...document.querySelectorAll('.ovfd-lives-pics img')].map((x) => x.dataset.ovfdSrc || x.getAttribute('src'))`);
        assert.strictEqual(pictures.length, 2, `one tile per distinct stream picture: ${JSON.stringify(pictures)}`);
        assert.strictEqual(new Set(pictures).size, pictures.length, 'no equal pictures in one card');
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
        console.log('feed-calm-chrome: retained cards, quiet new button, stable scroll, full order, unique stream pictures, stale updates canceled ok');
    } finally { await page.close(); await context.dispose(); await browser.close(); server.close(); }
})().catch((err) => { console.error(err.stack); process.exitCode = 1; server.close(); });
