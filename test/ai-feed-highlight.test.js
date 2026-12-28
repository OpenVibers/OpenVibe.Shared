'use strict';
// plan-ai-activity-1217 build order 4: the shared feed's "AI at work" highlight. One card above the For you cards,
// linking to Network's live page, never in a glimpse, a search or a filtered feed (at most one per screen of feed).
// Real Chrome: the card renders, has one address, hides for a chip and a search, and comes back for For you.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ai-feed-highlight: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// quiet-snapshot-policy: mode 'quiet' is a local page (OV_LOCAL_QUIET) naming no Network, 'override' one naming this
// test server as its Network (data-ov-network). Every fetch is recorded in window.__asked; none reaches a real host.
const page = (mode = '', origin = '', latest = 'https://openvibe.live/v/public') => `<!doctype html><html lang="en"${mode === 'override' ? ` data-ov-network="${origin}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<script>${mode ? 'window.OV_LOCAL_QUIET = true;' : ''}
  window.__asked = [];
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const mk = (i, kind) => ({ id: 'f:' + kind + ':' + i, kind, url: 'https://openvibe.live/c/' + i, title: kind + ' ' + i, text: 'words', at: new Date(Date.now() - i * 60000).toISOString(), site: 'live', site_name: 'Live', actor: { name: 'ada' }, counts: { views: 2 } });
  window.fetch = (url) => { const u = new URL(String(url), location.href); window.__asked.push(u.href);
    if (u.pathname === '/api/v1/ai/work') return J({ as_of: '2026-12-26T21:00:00Z', total: 240, previous_total: 200, latest: { title: 'A new public moment', url: ${JSON.stringify(latest).replace(/</g, '\\u003c')} } });
    if (u.pathname === '/api/v1/feed/examples') return J({ examples: [] });
    if (u.pathname === '/api/v1/feed/search') { const q = u.searchParams.get('q') || ''; return J({ items: Array.from({ length: 2 }, (_, i) => mk(i, 'post')) }); }
    if (u.pathname === '/api/v1/feed') { const kind = u.searchParams.get('kind') || 'post'; return J({ items: Array.from({ length: 12 }, (_, i) => mk(i, kind)), next_cursor: null }); }
    return J({}, false, 404);
  };
</script>
<script src="/shared/ov-home.js"></script></head><body><div id="feed"></div><div id="gl"></div><div id="off"></div>
<script>
  window.__feed = OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1' });
  OpenVibeHome.feed(document.getElementById('gl'), { frameBase: '/api/v1', glimpse: 3 });
  OpenVibeHome.feed(document.getElementById('off'), { frameBase: '/api/v1', aiHighlight: false });
</script></body></html>`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.get('mode') || '', `http://${req.headers.host}`, u.searchParams.get('latest') || undefined)); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') });
        return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ai-highlight-'));
    const browser = await h.launch({ tmpDir: tmp });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // Resolves when expr holds, watched by a MutationObserver in the page (no timer).
    const seen = (p, expr) => p.evaluate(`new Promise((ok) => { const f = () => { if (${expr}) { o.disconnect(); ok(true); } }; const o = new MutationObserver(f); o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); f(); })`);
    const calls = (p) => p.evaluate(`(() => { const ai = window.__asked.filter((x) => new URL(x).pathname === '/api/v1/ai/work');
        return { publicCalls: ai.filter((x) => new URL(x).hostname === 'openvibe.network').length, localCalls: ai.filter((x) => new URL(x).origin === location.origin).length }; })()`);
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, block: ['https://*'] });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`${base}/`, { maxMs: 15000 });
        assert.ok(await until(p, `document.querySelectorAll('#feed .ovfd-list > *').length >= 12`), 'the For you cards come');
        assert.ok(await until(p, `!document.querySelector('#feed .ovfd-aiwork').hidden`), 'the highlight shows');
        assert.ok(await until(p, `!!document.querySelector('.ovfd-aiwork-result')`), 'the daily snapshot and public result load');
        const first = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const box = document.querySelector('#feed .ovfd-aiwork');
            const a = box && box.querySelector('a.ovfd-aiwork-more');
            const list = document.querySelector('#feed .ovfd-list');
            return {
                count: document.querySelectorAll('.ovfd-aiwork').length,
                inList: !!(box && box.closest('.ovfd-list')),
                beforeList: !!(box && (box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING)),
                href: a && a.getAttribute('href'),
                text: box ? box.textContent.replace(/\\s+/g, ' ').trim() : '',
                face: !!(box && box.querySelector('.ovfd-aiwork-face svg')),
                label: box && box.getAttribute('aria-label'),
                brand: (box && box.querySelector('.ovfd-aiwork-site') || {}).textContent || '',
                resultInside: !!box.querySelector('.ovfd-card .ovfd-aiwork-result'),
                listCards: list.querySelectorAll(':scope > .ovfd-card, :scope > .ovfd-post').length,
                glimpseHidden: document.querySelector('#gl .ovfd-aiwork') ? document.querySelector('#gl .ovfd-aiwork').hidden : true,
                offHidden: document.querySelector('#off .ovfd-aiwork') ? document.querySelector('#off .ovfd-aiwork').hidden : true,
            };
        })())`));
        assert.strictEqual(first.count, 3, 'one highlight per feed instance (For you, glimpse and opted-out), never repeated');
        assert.strictEqual(first.inList, false, 'it is the highlight above the cards, not a feed card');
        assert.ok(first.beforeList, 'it sits above the For you list');
        assert.strictEqual(first.href, 'https://openvibe.network/ai', 'it links to the AI at work page');
        assert.strictEqual(first.label, 'AI at work', 'it names the card');
        assert.match(first.text, /See all of it/, 'it says what pressing it does');
        assert.ok(first.face, 'it wears the spark face');
        assert.match(first.text, /AI finished 240 tasks in 24 hours/);
        assert.match(first.text, /20%/);
        assert.ok(first.resultInside, 'the result is inside the same card');
        assert.ok(!/UTC|vs the day before/.test(first.text));
        assert.ok(!/preview/i.test(first.text));
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovfd-aiwork-result').href`), 'https://openvibe.live/v/public');
        // no-text-arrows: the result's "opens elsewhere" mark is the registry's arrow drawn as a glyph, not a text arrow.
        assert.deepStrictEqual(JSON.parse(await p.evaluate(`JSON.stringify((() => { const r = document.querySelector('#feed .ovfd-aiwork-result'); const g = r.querySelector(':scope > svg.ovfd-gl'); return { text: r.querySelector('.ovfd-aiwork-resulttitle').textContent, glyph: !!(g && g.querySelector('path')), hidden: g && g.getAttribute('aria-hidden'), width: g ? g.getBoundingClientRect().width : 0 }; })())`)),
            { text: 'A new public moment', glyph: true, hidden: 'true', width: 14 }, 'the result ends in the drawn arrow glyph');
        assert.deepStrictEqual(await calls(p), { publicCalls: 1, localCalls: 0 }, 'quiet-snapshot-policy: an ordinary page asks Network once, shared by its feeds');
        assert.match(first.brand, /OpenVibe.Live|Live|live/, `it names the result\'s site (${first.brand})`);
        assert.ok(first.glimpseHidden, 'a glimpse never shows the highlight');
        assert.ok(first.offHidden, 'a feed can opt out');
        assert.strictEqual(first.listCards, 12, 'the cards themselves are untouched');

        // A filtered chip hides the highlight; For you brings it back.
        await p.evaluate(`[...document.querySelectorAll('#feed .ovfd-chip')].find((b) => b.textContent === 'Clips').click(), true`);
        assert.ok(await until(p, `document.querySelectorAll('#feed .ovfd-list .ovfd-k-clip').length >= 12`), 'the Clips cards come');
        const filtered = await p.evaluate(`({ hidden: document.querySelector('#feed .ovfd-aiwork').hidden, visible: !!document.querySelector('#feed .ovfd-aiwork').offsetParent })`);
        assert.deepStrictEqual(filtered, { hidden: true, visible: false }, 'a filtered feed has no highlight');
        await p.evaluate(`[...document.querySelectorAll('#feed .ovfd-chip')].find((b) => b.textContent === 'For you').click(), true`);
        assert.ok(await until(p, `!document.querySelector('#feed .ovfd-aiwork').hidden && document.querySelectorAll('#feed .ovfd-list .ovfd-k-clip').length === 0 && document.querySelectorAll('#feed .ovfd-list > *').length >= 12`), 'For you shows it again');

        // Search hides it; clearing the search restores it.
        await p.evaluate(`window.__feed.search('ada'), true`);
        assert.ok(await until(p, `document.querySelectorAll('#feed .ovfd-list > *').length === 2 && !document.querySelector('#feed .ovfd-results').hidden`), 'the search results come');
        assert.strictEqual(await p.evaluate(`document.querySelector('#feed .ovfd-aiwork').hidden`), true, 'a search has no highlight');
        await p.evaluate(`window.__feed.search(''), true`);
        assert.ok(await until(p, `!document.querySelector('#feed .ovfd-aiwork').hidden && document.querySelectorAll('#feed .ovfd-list > *').length >= 12`), 'clearing the search restores the highlight');
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#feed .ovfd-aiwork').length`), 1, 'still one in For you');
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovfd-aiwork').length`), 3, 'still one per feed');
        assert.deepStrictEqual(await calls(p), { publicCalls: 1, localCalls: 0 }, 'quiet-snapshot-policy: For you again reuses the one read');

        // quiet-snapshot-policy: a quiet local page asks no public Network for the snapshot; with an override, only that one.
        for (const mode of ['quiet', 'override']) {
            const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, block: ['https://*'] });
            q.on && q.on('pageerror', (e) => errors.push(String(e && e.message || e)));
            await q.goto(`${base}/?mode=${mode}`, { maxMs: 15000 });
            await seen(q, `document.querySelectorAll('#feed .ovfd-list > *').length >= 12 && !document.querySelector('#feed .ovfd-aiwork').hidden`);
            if (mode === 'quiet') {
                // The read would have been asked as the highlight showed: nothing was, and the card stays the plain page link.
                assert.deepStrictEqual(await calls(q), { publicCalls: 0, localCalls: 0 }, 'quiet-snapshot-policy: a quiet page without an override asks nothing');
                assert.strictEqual(await q.evaluate(`window.__asked.filter((x) => new URL(x).hostname === 'openvibe.network').length`), 0, 'no public Network request at all');
                const text = await q.evaluate(`document.querySelector('#feed .ovfd-aiwork').textContent`);
                assert.match(text, /Finished work across OpenVibe/, 'the quiet fallback names the page');
                assert.ok(!/AI finished \d+ tasks in 24 hours/.test(text), 'no figure is made up');
                assert.strictEqual(await q.evaluate(`document.querySelectorAll('.ovfd-aiwork-result').length`), 0, 'and no result link');
            } else {
                await seen(q, `!!document.querySelector('#feed .ovfd-aiwork-result')`);
                assert.deepStrictEqual(await calls(q), { publicCalls: 0, localCalls: 1 }, 'quiet-snapshot-policy: the named local Network is asked once, the public one never');
                assert.match(await q.evaluate(`document.querySelector('#feed .ovfd-aiwork').textContent`), /AI finished 240 tasks in 24 hours/, 'its figures show');
            }
        }
        // producer-clip-links: Network #1840 names a Live clip's canonical OpenVibe.Video page, /c/<id> or /watch?v=<watch id>;
        // the highlight links exactly that. Anything else outside the public site pages leaves no result link, the figures still paint.
        const latestOf = async (latest) => {
            const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, block: ['https://*'] });
            q.on && q.on('pageerror', (e) => errors.push(String(e && e.message || e)));
            await q.goto(`${base}/?latest=${encodeURIComponent(latest)}`, { maxMs: 15000 });
            await seen(q, `/AI finished 240 tasks in 24 hours/.test(document.querySelector('#feed .ovfd-aiwork').textContent)`);
            return q.evaluate(`(() => { const r = document.querySelectorAll('#feed .ovfd-aiwork-result'); return r.length ? [...r].map((a) => a.href) : null; })()`);
        };
        for (const latest of ['https://openvibe.video/c/7', 'https://openvibe.video/watch?v=Ab3_k9-ZxQ1', 'https://openvibe.live/rundown/t/a-topic', 'https://openvibe.food/recipes/library/soup']) {
            assert.deepStrictEqual(await latestOf(latest), [latest], `producer-clip-links: the newest result links exactly ${latest}`);
        }
        for (const latest of ['https://openvibe.video/c/7?x=1', 'https://openvibe.video/c/0', 'https://openvibe.video/watch?v=Ab3_k9-ZxQ1&t=3', 'https://openvibe.video/watch?v=short',
            'https://openvibe.video/watch', 'https://openvibe.video/c/7#t', 'http://openvibe.video/c/7', 'https://openvibe.video:8443/c/7', 'https://user@openvibe.video/c/7',
            'https://evil.example/c/7', 'https://openvibe.video.evil.example/c/7', 'https://openvibe.live/v/x?y=1', 'javascript:alert(1)']) {
            assert.strictEqual(await latestOf(latest), null, `producer-clip-links: no result link for ${latest}`);
        }

        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('ai-feed-highlight: one AI at work card above For you, hidden in glimpse, filters and search, linking to Network; quiet pages ask no public Network');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
