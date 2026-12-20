'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('feed-time-chrome: skipped (no Chrome)');
    process.exit(0);
}

const now = Date.parse('2026-12-18T19:05:00Z');
const newest = '2026-12-18T19:04:50.000Z';
const oldest = '2026-12-18T19:04:11.000Z';
const wallAt = '2026-12-18T19:04:10.000Z';
const futureAt = '2026-12-18T19:05:40.000Z';
const row = (id, kind, title, at, site, extra = {}) => ({ id, kind, title, at, site, url: 'https://example.test/' + id, ...extra });
const stream = (id, name, at) => row(id, 'stream', name + ' went live: Test stream', at, 'live', { actor: { name } });
const releases = [3, 2, 1].map(i => row('release-' + i, 'update', `Design v1.0.${i}: Release ${i}`, `2026-12-18T19:03:0${i}Z`, 'design'));
const items = [stream('newest', 'Ada', newest), stream('oldest', 'Bea', oldest),
    row('wiki', 'wiki', 'Ada edited a page', '2026-12-18T19:04:04Z', 'wiki', { counts: { views: 3 } }), ...releases,
    row('deal', 'deal', '34 new deals this hour', '2026-12-18T19:02:00Z', 'deals', { label: 'OpenVibe.Deals', site_name: 'OpenVibe.Deals' })];
const wall = [
    { title: 'Ada went live: Test stream', occurred_at: newest, url: 'https://example.test/newest' },
    { title: 'Bea went live: Test stream', occurred_at: oldest, url: 'https://example.test/oldest' },
    { title: 'Fictional activity', occurred_at: wallAt, service: 'design', via: 'a helper', origin: 'ai', url: 'https://example.test/wall' },
    { title: 'No valid date', at: 'invalid', via: 'a person', url: 'https://example.test/missing' },
    { title: 'Slightly fast clock', at: futureAt, url: 'https://example.test/future' },
];
const scripts = new Set(['ov-home.js', 'theme-loader.js', 'ov-tip.js']);
function page(theme) {
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <main><section id="feed"></section><section id="wall"></section><section id="history"></section><section id="rail"></section></main>
        <script>
        window.fixtureNow = ${now}; Date.now = () => window.fixtureNow;
        navigator.sendBeacon = () => true;
        const nativeFetch = window.fetch;
        window.fetch = (url, o) => {
            const u = new URL(url, location.href);
            if (u.origin === location.origin) return nativeFetch(url, o);
            return Promise.resolve(new Response('{}', { status: 404 }));
        };
        </script><script src="/theme-loader.js"></script><script src="/ov-home.js"></script><script src="/ov-tip.js"></script><script>
        OpenVibeThemeLoader.display.set({ scheme: 'manual', clock: '24', tz: 'UTC', seasonal: 'off' }, { local: true });
        OpenVibeThemeLoader.apply(${JSON.stringify(theme === 'light' ? 'daylight' : 'vibe')});
        OpenVibeHome.feed(document.querySelector('#feed'), { frameBase: '/api', siteLines: false });
        OpenVibeHome.timeline(document.querySelector('#wall'), { pulseReady: Promise.resolve({ items: ${JSON.stringify(wall)} }) });
        const back = [{ title: 'Where you were', site: 'design', metaPre: 'Design', at: '2026-12-18 19:04:10', url: 'https://example.test/visit' }];
        OpenVibeHome.home(document.querySelector('#history'), { tabs: ['recent'], startTab: 'recent', back });
        OpenVibeHome.home(document.querySelector('#rail'), { only: 'apps', back });
        </script>`;
}

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    const name = u.pathname.slice(1);
    if (scripts.has(name)) {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        return res.end(fs.readFileSync(path.join(__dirname, '..', name)));
    }
    if (u.pathname.startsWith('/api/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(u.pathname === '/api/feed' ? { items, next_cursor: null } : {}));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page(u.searchParams.get('theme')));
});

const waitFor = async (p, expression) => {
    const deadline = Date.now() + 8500;
    do {
        if (await p.evaluate(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 35));
    } while (Date.now() < deadline);
    assert.fail('Fixture did not render: ' + expression);
};

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-time-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: tmp, args: ['--disable-dev-shm-usage'] });
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
            const label = `${width}px ${theme}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 980, block: ['https://*'] });
            try {
                await p.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' });
                await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`, { quietMs: 120, maxMs: 7500 });
                await waitFor(p, '!!document.querySelector(".ovfd-lives") && !!document.querySelector("#wall a.ovh-entry") && !!document.querySelector(".ovfd-ups")');
                const before = await p.evaluate(`(() => {
                    const dates = selector => [...document.querySelectorAll(selector)].map(t => [t.getAttribute('datetime'), t.textContent]);
                    return { theme: document.documentElement.dataset.themeMode, widths: [innerWidth, document.documentElement.clientWidth, document.documentElement.scrollWidth],
                        groupVisible: [...document.querySelectorAll('.ovfd-lives .ovfd-who time')].every(t => {
                            const r = t.getBoundingClientRect(), wrap = t.parentElement.getBoundingClientRect();
                            return r.width > 0 && r.left >= wrap.left - 1 && r.right <= wrap.right + 1;
                        }),
                        group: dates('.ovfd-lives .ovfd-who time'), wallGroup: dates('#wall .ovh-lives + small time'), wall: dates('#wall a.ovh-entry time'),
                        tips: [...document.querySelectorAll('#wall a.ovh-entry time')].map(t => t.dataset.ovTip),
                        missing: document.querySelector('#wall [href="https://example.test/missing"]').textContent,
                        meta: document.querySelector('#wall [href="https://example.test/wall"]').textContent,
                        releaseCount: dates('.ovfd-up-at time').length, activityCount: dates('.ovfd-act-when').length,
                        history: dates('#history .ovh-hrow time'), rail: dates('#rail .ovh-rail time'),
                        staleSearchHook: !!document.querySelector('#history [data-at], #rail [data-at]'),
                        deal: document.querySelector('.ovfd-k-deal .ovfd-who > b')?.textContent };
                })()`);
                const after = await p.evaluate(`(() => {
                    OpenVibeThemeLoader.display.set({ tz: 'Asia/Tokyo', clock: '24' }, { local: true });
                    const targets = [...document.querySelectorAll('time.ovh-ago[datetime]')];
                    const sameZone = targets.every(t => t.dataset.ovTip === OpenVibeThemeLoader.time.format(t.getAttribute('datetime'), 'full'));
                    const target = document.querySelector('#wall [href="https://example.test/wall"] time');
                    target?.dispatchEvent(new PointerEvent('pointerover', { pointerType: 'mouse', bubbles: true }));
                    return { sameZone, wallTip: target?.dataset.ovTip || '', count: targets.length };
                })()`);
                assert.deepEqual(before.group, [[oldest, 'now'], [newest, 'now']], label + ' equal words are different instants');
                assert.deepEqual(before.wallGroup, before.group, label + ' same bounds on the fallback wall');
                assert.deepEqual(before.wall, [[wallAt, 'now'], [futureAt, 'now']], label + ' semantic wall rows; malformed time omitted');
                assert.match(before.tips[0], /19:04.*UTC/);
                assert.match(before.meta, /via a helper.*made by AI/);
                assert.match(before.missing, /via a person/);
                assert.equal(before.theme, theme);
                assert.equal(before.widths[0], width);
                assert.equal(before.widths[1], before.widths[2], label + ' no horizontal overflow excluding the vertical scrollbar');
                assert.ok(before.groupVisible, label + ' both time labels fit inside the card');
                assert.equal(before.releaseCount, 3, label + ' all grouped releases have their own time');
                assert.equal(before.activityCount, 1);
                assert.deepEqual(before.history, [[wallAt, 'now']], 'history UTC normalization');
                assert.deepEqual(before.rail, before.history);
                assert.equal(before.staleSearchHook, false, 'legacy search tick does not replace the time element');
                assert.equal(before.deal, '34 new deals this hour', '#886 headline stays first');
                assert.ok(after.sameZone && after.count >= 12, label + ' mounted tooltips refresh immediately');
                assert.match(after.wallTip, /Dec(?:ember)? 19, 2026.*04:04.*GMT\+9/);
                await waitFor(p, 'document.querySelector(".ovtip.is-on")?.textContent.includes("GMT+9")');
                const labels = await p.evaluate(`(() => {
                    window.fixtureNow += 30000;
                    document.dispatchEvent(new Event('visibilitychange'));
                    return [...document.querySelectorAll('.ovfd-lives .ovfd-who time')].map(t => t.textContent);
                })()`);
                assert.deepEqual(labels, ['1 min ago', 'now'], label + ' the existing endpoints age separately');
                assert.deepEqual(p.state.errors.filter(e => e.source === 'exception'), [], label + ' no browser exceptions');
                console.log(`feed-time-chrome: ${label}, grouped instants, wall, activity, releases, history, UTC → Tokyo tooltip, no overflow`);
            } finally { await p.close(); }
        }
    } finally {
        await browser?.close();
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
