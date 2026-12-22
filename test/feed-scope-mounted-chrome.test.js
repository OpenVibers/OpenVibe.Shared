'use strict';
const serveCss = require('./helpers/serve-css');
// A site's own feed, mounted (the review of #936, 12-21: "preserve scope across initial load, tabs, Following, paging,
// reload, search/clear, fallback, timeout and retry"; "empty or all-invalid filters must fail closed"; "sites-only ignores
// allLabel and stream scope loses its Streams tab"). In a real headless Chrome, OpenVibeHome.feed(el, { kinds, sites,
// allLabel }) against a Network that IGNORES the filters (an older one) and answers every kind:
//   - every request asks with the scope: first page, a tab, Following, the next page, search, clear, retry;
//   - nothing outside the scope is drawn, from the feed or from search;
//   - a failed feed never falls back to the wider wall or the host's fallback: it says so, and Retry asks with the scope;
//   - an empty or all-invalid filter asks nothing and shows nothing, even beside a valid one;
//   - sites only: the first chip takes allLabel; a stream scope has its Streams chip.
//   node test/feed-scope-mounted-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-scope-mounted-chrome: skipped'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const kinds = ['video', 'clip', 'stream', 'pic', 'deal'];
const sites = ['video', 'video', 'video', 'pics', 'deals'];
const items = Array.from({ length: 15 }, (_, i) => ({ id: `f:${sites[i % 5]}:${kinds[i % 5]}:${i}`, kind: kinds[i % 5], url: `https://example.test/${i}`,
    title: `Thing ${i}`, text: 'cats', at: at(i === 1 ? 2880 : i * 30), site: sites[i % 5], site_name: sites[i % 5], actor: { name: `P${i}` }, media: null }));
const page = (opts, mode) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed"></div><div style="height:3000px"></div><script>
    window.__asked = []; window.__missing = 0; window.__more = 0; window.__fail = ${mode === 'down' ? 'true' : 'false'};
    const J = (data, ok = true) => Promise.resolve({ ok, json: async () => data });
    window.fetch = (url) => { const u = String(url); window.__asked.push(u);
      if (/\\/api\\/frame\\/feed\\/search\\?/.test(u)) return J({ items: ${JSON.stringify(items)} });
      if (/\\/api\\/frame\\/feed\\?/.test(u)) return window.__fail ? Promise.reject(new Error('offline')) : J({ items: ${JSON.stringify(items)}, next_cursor: /cursor=/.test(u) ? null : 'c2' });
      return J({}, false);
    };
    </script><script src="/ov-home.js"></script><script>
    window.__ui = OpenVibeHome.feed(document.getElementById('feed'), Object.assign({ siteLines: false, token: 't', user: { id: 1, username: 'alex' },
      feedMissing: () => { window.__missing++; }, onMore: () => { window.__more++; }, onSearch: (q) => window.__ui.search(q) }, ${JSON.stringify(opts)}));
    </script>`;
let current = { opts: {}, mode: '' };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-home.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'))); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page(current.opts, current.mode));
});
const q = (u) => Object.fromEntries(new URL(u).searchParams);
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-scope-')) });
    let p;
    const wait = expr => p.evaluate(`new Promise(resolve => {
        const deadline = performance.now() + 5000;
        function check() {
            if (${expr}) resolve(true);
            else if (performance.now() >= deadline) resolve(false);
            else requestAnimationFrame(check);
        }
        check();
    })`);
    const open = async (opts, mode = '') => { current = { opts, mode }; await p.goto(`${base}?${Date.now()}`, { maxMs: 6000 }); };
    // feed pages and searches (the example searches are not the feed)
    const asked = async () => (await p.evaluate('window.__asked')).filter((u) => /\/api\/frame\/feed(\?|\/search\?)/.test(u));
    const drawn = () => p.evaluate("[...document.querySelectorAll('.ovfd-list [href]')].map((a) => a.getAttribute('href')).filter((x) => /example\\.test/.test(x))");
    const idx = (href) => parseInt(href.split('/').pop(), 10);   // a card's other links (#comments) share its number
    const kindOf = (href) => kinds[idx(href) % 5];
    const siteOf = (href) => sites[idx(href) % 5];
    async function key(name) {
        const event = { key: name, code: name, windowsVirtualKeyCode: name === 'Enter' ? 13 : 9 };
        await p.send('Input.dispatchKeyEvent', { ...event, type: 'keyDown', ...(name === 'Enter' ? { text: '\r' } : {}) });
        await p.send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
    }
    async function shortcutKeyboard() {
        await open({ kinds: ['video', 'clip'], sites: ['video'] });
        await p.evaluate(`window.launcher = [...document.querySelectorAll('.ovfd-ex')].find(b => b.textContent === 'Clip');
            launcher.focus();
            const originalFetch = window.fetch;
            window.fetch = (url, init) => new URL(url).searchParams.get('kind') === 'clip'
                ? new Promise(resolve => { window.reply = (data) => resolve({ ok: !!data, json: async () => data }); })
                : originalFetch(url, init);`);
        const clearFocused = () => p.evaluate(`document.activeElement.getAttribute('aria-label') === 'Clear feed search'`);
        const status = () => p.evaluate(`document.querySelector('.ovfd-results [role="status"]')?.textContent`);
        const activate = async () => {
            await key('Enter');
            assert.ok(await clearFocused(), 'the loading view keeps focus on Clear');
            assert.equal(await status(), 'Searching…');
        };
        const answer = async (data, message) => {
            await p.evaluate(`window.liveStatus = document.querySelector('.ovfd-results [role="status"]');
                window.reply(${JSON.stringify(data)})`);
            assert.ok(await p.evaluate('liveStatus.isConnected'), 'the live region stays mounted for the response');
            assert.equal(await status(), message);
        };
        const action = async label => {
            await key('Tab');
            assert.equal(await p.evaluate('document.activeElement.textContent'), label);
            await activate();
        };
        const clear = async () => {
            assert.ok(await clearFocused(), 'the response preserves focus on Clear');
            await key('Enter');
            assert.ok(await p.evaluate('document.activeElement === launcher && launcher.getClientRects().length > 0'),
                'Clear restores focus to the visible shortcut that started this search');
        };

        await activate();
        await answer(null, 'That did not load.');
        await action('Retry');
        await answer({ items: [items[1]], next_cursor: 'c2' }, '1 result');
        await action('Show more');
        await answer({ items: [items[6]] }, '2 results');
        await clear();
        await activate();
        await answer({ items: [] }, '0 results');
        await clear();
    }
    try {
        for (const width of [390, 1280]) {
            p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            await open({ kinds: ['video', 'clip'], sites: ['video'] });
            for (const label of ['Video', 'Clip', 'From today']) {
                const visible = await p.evaluate(`(() => {
                    const b = [...document.querySelectorAll('.ovfd-ex')].find(x => x.textContent === ${JSON.stringify(label)});
                    const r = b.getBoundingClientRect();
                    const fits = r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= ${width};
                    b.click();
                    return fits;
                })()`);
                assert.ok(visible, label + ' fits at ' + width);
                assert.ok(await wait("document.querySelector('.ovfd-results').textContent.includes('result')"));
                const today = await p.evaluate('new Date().toDateString()');
                const expected = items.filter(x => x.site === 'video' && ['clip', 'video'].includes(x.kind)
                    && (label === 'From today' ? new Date(x.at).toDateString() === today : x.kind === label.toLowerCase()));
                assert.deepStrictEqual([...new Set((await drawn()).map(idx))].sort((a, b) => a - b),
                    expected.map(x => idx(x.url)), label + ' shows matching cards at ' + width);
                await p.evaluate(`document.querySelector('[aria-label="Clear feed search"]').click()`);
            }
            await shortcutKeyboard();
            if (width === 390) await p.close();
        }
        // ── a video site's feed: kinds live, video, clip, stream ──
        await open({ kinds: ['live', 'video', 'clip', 'stream'], allLabel: 'All videos' });
        assert.ok(await wait("document.querySelectorAll('.ovfd-list [href]').length > 0"), 'the first page draws');
        let urls = await asked();
        assert.strictEqual(q(urls[0]).kinds, 'live,video,clip,stream', 'the first page asks with the scope');
        const first = await drawn();
        assert.ok(first.length && first.every((x) => ['video', 'clip', 'stream'].includes(kindOf(x))), `only its kinds are drawn though Network sent every kind: ${first.map(kindOf)}`);
        const chipNames = await p.evaluate("[...document.querySelectorAll('.ovfd-chip')].map((b) => b.textContent.trim())");
        assert.strictEqual(chipNames[0], 'All videos');
        assert.ok(chipNames.includes('Streams'), `a stream scope has its Streams chip: ${chipNames}`);
        // the next page keeps the scope
        await p.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        assert.ok(await wait("window.__asked.some((u) => /cursor=c2/.test(u))"), 'the next page is asked for');
        urls = await asked();
        assert.strictEqual(q(urls.find((u) => /cursor=c2/.test(u))).kinds, 'live,video,clip,stream', 'paging keeps the scope');
        // a tab, then Following
        await p.evaluate("[...document.querySelectorAll('.ovfd-chip')].find((b) => /Streams/.test(b.textContent)).click()");
        assert.ok(await wait("window.__asked.some((u) => /kind=stream/.test(u))"), 'the Streams tab asks for streams');
        assert.ok(await wait(`Boolean(document.querySelector('.ovfd-list a[href^="https://example.test/"]'))`), 'the Streams tab draws actual cards');
        const streams = await drawn();
        assert.ok(streams.length && streams.every((x) => kindOf(x) === 'stream'), 'the Streams tab draws streams only');
        await p.evaluate("[...document.querySelectorAll('.ovfd-chip')].find((b) => /Following/.test(b.textContent)).click()");
        assert.ok(await wait("window.__asked.some((u) => /following=1/.test(u))"), 'Following is asked for');
        urls = await asked();
        assert.strictEqual(q(urls.find((u) => /following=1/.test(u))).kinds, 'live,video,clip,stream', 'Following keeps the scope');
        // search and clear
        await p.evaluate("window.__ui.search('cats')");
        assert.ok(await wait("window.__asked.some((u) => /\\/search\\?/.test(u))"), 'search asks');
        urls = await asked();
        assert.strictEqual(q(urls.find((u) => /\/search\?/.test(u))).kinds, 'live,video,clip,stream', 'search asks with the scope');
        assert.ok(await wait("/result/.test(document.querySelector('.ovfd-results').textContent)"), 'search answers');
        const found = await drawn();
        assert.ok(found.length && found.every((x) => ['video', 'clip', 'stream'].includes(kindOf(x))), `search never widens: ${found.map(kindOf)}`);
        const before = (await asked()).length;
        await p.evaluate("window.__ui.search('')");
        assert.ok(await wait(`window.__asked.filter((u) => /api\\/frame\\/feed(\\?|\\/search\\?)/.test(u)).length > ${before}`), 'clear asks again');
        urls = await asked();
        assert.strictEqual(q(urls[urls.length - 1]).kinds, 'live,video,clip,stream', 'clear reloads the scoped feed');
        assert.ok(!/\/search\?/.test(urls[urls.length - 1]));
        assert.ok(await wait(`Boolean(document.querySelector('.ovfd-list a[href^="https://example.test/"]'))`), 'the cleared feed draws');
        const cleared = await drawn();
        assert.ok(cleared.length && cleared.every((x) => ['video', 'clip', 'stream'].includes(kindOf(x))), 'after clear: still only its kinds');

        // ── a failed feed: no wider wall, no host fallback, Retry keeps the scope ──
        await open({ sites: ['deals'], allLabel: 'All deals' }, 'down');
        assert.ok(await wait("/did not load/.test(document.querySelector('.ovfd-more').textContent)"), 'it says the feed did not load');
        const fell = await p.evaluate('({ missing: window.__missing, wall: window.__asked.some((u) => /\\/wall|\\/pulse/.test(u)) })');
        assert.deepStrictEqual(fell, { missing: 0, wall: false }, 'a site\'s own feed never falls back to the wider wall');
        await p.evaluate("window.__fail = false; [...document.querySelectorAll('.ovfd-more button')].find((b) => /Retry/.test(b.textContent)).click()");
        assert.ok(await wait("document.querySelectorAll('.ovfd-list [href]').length > 0"), 'Retry loads');
        urls = await asked();
        assert.strictEqual(q(urls[urls.length - 1]).sites, 'deals', 'Retry asks with the scope');
        assert.ok((await drawn()).every((x) => siteOf(x) === 'deals'), 'only the deals site is drawn');
        assert.strictEqual(await p.evaluate("document.querySelector('.ovfd-chip').textContent.trim()"), 'All deals', 'sites only: the first chip takes allLabel');

        // ── an empty or all-invalid filter: nothing asked, nothing shown, even beside a valid one ──
        for (const opts of [{ kinds: [], sites: ['video'] }, { kinds: ['Not A Kind'], sites: ['video'] }, { kinds: ['video'], sites: ['../x'] }, { sites: 'video' }]) {
            await open(opts);
            assert.ok(await wait("/Nothing here yet/.test(document.querySelector('.ovfd-more').textContent)"), `closed: ${JSON.stringify(opts)}`);
            await p.evaluate("window.__ui.search('cats')");
            assert.deepStrictEqual([await p.evaluate('window.__asked.length'), (await drawn()).length], [0, 0], `nothing asked or drawn: ${JSON.stringify(opts)}`);
        }

        // A scoped glimpse never invokes a broader host action. It opens the existing feed
        // in place and transfers keyboard focus to the now-visible selected tab.
        await open({ kinds: ['video', 'clip', 'stream'], sites: ['video'], allLabel: 'All videos', glimpse: 1 });
        assert.ok(await wait("Boolean(document.querySelector('.ovfd-glimpse-more'))"), 'scoped glimpse has a Show more control');
        await p.evaluate("document.querySelector('.ovfd-glimpse-more').click()");
        assert.ok(await wait("document.activeElement.classList.contains('ovfd-chip') && !document.getElementById('feed').classList.contains('ovfd--glimpse')"), 'Show more expands and focuses a visible tab');
        assert.strictEqual(await p.evaluate('window.__more'), 0, 'the host callback cannot open a wider feed');
        await p.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        assert.ok(await wait("window.__asked.some((u) => /cursor=c2/.test(u))"), 'the expanded feed can page');
        urls = await asked();
        assert.ok(urls.every((u) => q(u).kinds === 'video,clip,stream' && q(u).sites === 'video'), 'expansion and paging carry both filters');

        // ── unscoped, as before: no scope asked, every kind drawn ──
        await open({});
        assert.ok(await wait("document.querySelectorAll('.ovfd-list [href]').length > 0"), 'the unscoped feed draws');
        urls = await asked();
        assert.ok(!q(urls[0]).kinds && !q(urls[0]).sites, 'unscoped asks for no scope');
        assert.strictEqual(await p.evaluate("document.querySelector('.ovfd-chip').textContent.trim()"), 'For you');
        console.log('feed-scope-mounted-chrome: first load, next page, a tab, Following, search and clear keep the scope; nothing outside it is drawn; a failure never widens and Retry keeps it; empty or invalid filters show nothing; allLabel and Streams');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); process.exit(1); });
