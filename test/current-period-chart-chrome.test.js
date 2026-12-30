'use strict';
// One fixed-clock, loopback-only Chrome fixture for every dated chart Shared renders.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const openStats = require('../open-stats');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('current-period-chart-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const day = '2026-12-18', previous = '2026-12-17', earlier = '2026-12-16';
const at = (time) => day + 'T' + time + '.000Z';
const fixture = {
    early: [at('05:59:59'), at('05:59:59')],
    quarter: [at('06:00:00'), at('06:00:00')],
    later: [at('15:00:00'), at('06:00:00')],
    stale: ['2026-12-19T00:00:00.000Z', at('06:00:00')],
    invalid: [at('15:00:00'), 'bad timestamp'],
    unknown: [at('15:00:00'), at('06:00:00')],
    legacy: [at('15:00:00'), at('06:00:00')],
};
const daily = (n) => [{ day: earlier, n: 8 }, { day: previous, n: 40 }, { day, n }];
const stats = (stamp) => ({
    generated_at: stamp, totals: { pageviews: 60 },
    sites: [
        { name: 'OpenVibe.Report', short: 'Report', host: 'openvibe.report', url: 'https://openvibe.report/', daily: daily(7) },
        { name: 'OpenVibe.Live', short: 'Live', host: 'openvibe.live', url: 'https://openvibe.live/' },
    ],
    pageviews_daily: daily(12), accounts: { daily: daily(3) }, coins: { daily: daily(20) },
});
const packet = (kind, stamp) => {
    if (kind === 'legacy') return { people: { today: 12, series: [8, 40, 12] } };
    const posts = kind === 'unknown' ? null : 20;
    return { day, updated_at: stamp, people_today: 12, streams_today: 3, posts_today: posts, new_videos_today: 0,
        series: [
            { day: earlier, people: 8, streams: 1, posts: 8, new_videos: 1 },
            { day: previous, people: 40, streams: 4, posts: 40, new_videos: 2 },
            { day, people: 12, streams: 3, posts, new_videos: 0 },
        ] };
};
const assets = new Map([
    ['/ov-home.js', ['text/javascript', fs.readFileSync(path.join(__dirname, '../ov-home.js'))]],
    ['/ov-home.css', ['text/css', fs.readFileSync(path.join(__dirname, '../ov-home.css'))]],
]);
const themes = '<style>:root{--bg-primary:#fafafa;--text-primary:#1f2937;--accent:#1d4ed8}'
    + '@media(prefers-color-scheme:dark){:root{--bg-primary:#0a0f1c;--text-primary:#e6edf7;--accent:#60a5fa}}</style>';
const doc = (kind, now, stamp) => openStats.page(stats(stamp), 30, {}, { now })
    // Leave Shared's actual SSR and chart CSS intact. Omit unrelated shell hydration in the fixture.
    .replace(/<script(?:\s[^>]*)?>[\s\S]*?<\/script>/g, '')
    .replace('</head>', themes + '</head>')
    .replace('</body>', '<aside id="today" aria-label="Today fixture"></aside><script src="/ov-home.js"></script>'
        + '<script>const NativeDate=Date;const frozen=' + Date.parse(now) + ';'
        + 'window.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:[frozen]))}static now(){return frozen}};'
        + 'OpenVibeHome.wallTop(document.getElementById("today"),{pulseReady:Promise.resolve(null),apiBase:location.origin+"/' + kind + '"});'
        + '</script></body>');
const request = (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const asset = assets.get(pathname);
    if (asset) { res.writeHead(200, { 'Content-Type': asset[0] }); return res.end(asset[1]); }
    const [, key, ...tail] = pathname.split('/');
    const times = fixture[key];
    if (!times) { res.writeHead(204); return res.end(); }
    if (tail.join('/') === 'api/v1/frame/today') {
        res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(packet(key, times[1])));
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(doc(key, ...times));
};

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'current-period-chart-'));
    const server = http.createServer(request);
    let browser;
    try {
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await h.launch({ tmpDir: tmp });
        for (const [width, mode, kinds] of [
            [390, 'light', ['early', 'quarter', 'later', 'stale', 'unknown', 'invalid', 'legacy']],
            [390, 'dark', ['quarter']],
            [1280, 'light', ['quarter']],
            [1280, 'dark', ['quarter']],
        ]) {
            const tab = await h.openPage(browser, await browser.newContext(), { width, height: 900, block: ['https://*'] });
            try {
                await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
                for (const kind of kinds) {
                    await tab.goto(base + '/' + kind, { quietMs: 60, minMs: 60, maxMs: 5000 });
                    await h.eventually(async () => assert.ok(await tab.evaluate('Boolean(document.querySelector(".ovh-today .ovh-stat") && document.getElementById("ovh-styles")?.sheet)'), 'Today fixture and stylesheet loaded'));
                    const got = await tab.evaluate('(' + (function () {
                        const q = (selector) => Array.from(document.querySelectorAll(selector));
                        const title = (el) => el.querySelector('title')?.textContent || '';
                        const drawn = (el) => {
                            const r = el.getBoundingClientRect(), svg = el.closest('svg').getBoundingClientRect();
                            return (r.width > 0 || r.height > 0) && svg.width > 0 && svg.height > 0 && r.left >= svg.left - 1 && r.right <= svg.right + 1 && r.top >= svg.top - 1 && r.bottom <= svg.bottom + 1;
                        };
                        const selector = '.ovst-bar-pace,.ovst-spark-pace line,.ovh-today-pace line';
                        return {
                            dark: matchMedia('(prefers-color-scheme:dark)').matches, width: innerWidth,
                            overflow: document.documentElement.scrollWidth - innerWidth,
                            bars: q('.ovst-bar-current').map(title),
                            sparks: q('.ovst-spark-pace').map(title),
                            today: q('.ovh-today-pace').map(title),
                            dashed: q(selector).every((e) => drawn(e) && getComputedStyle(e).strokeDasharray !== 'none'),
                            draws: q(selector).length, actualRects: q('.ovst-bar-actual').length,
                            currentDayRect: q('.ovst-chart rect[data-day="2026-12-18"]').length,
                            counts: q('.ovh-stat b').map((e) => e.textContent),
                            heading: document.querySelector('#today .ovh-sec')?.textContent,
                            firstRows: q('.ovst-table tbody tr:first-child td:last-child').map((e) => e.textContent),
                            csv: !!document.querySelector('a[href*="pageviews.csv"]'),
                            ownVisits: !!document.querySelector('.ovst-site-own'),
                        };
                    }).toString() + ')()');
                    const where = width + 'px ' + mode + ' ' + kind;
                    assert.equal(got.width, width, where + ' uses fixed viewport');
                    assert.equal(got.dark, mode === 'dark', where + ' uses fixed theme');
                    assert.ok(got.overflow <= 1, where + ' no horizontal overflow');
                    assert.deepEqual(got.firstRows, ['12', '3', '20'], where + ' tables are measured totals');
                    assert.ok(got.csv && got.ownVisits, where + ' leaves exports and self-counted sites alone');
                    const pace = !['early', 'stale', 'invalid'].includes(kind);
                    const labels = (values) => values.map((n) => 'Today so far: ' + n + '; on pace for ' + n * 4);
                    assert.deepEqual(got.bars, pace ? labels([12, 3, 20]) : [], where + ' bar titles');
                    assert.deepEqual(got.sparks.slice().sort(), pace ? labels([7, 12]).sort() : [], where + ' open stats spark titles');
                    const counts = kind === 'unknown' ? [12, 3] : kind === 'legacy' ? [12] : [12, 3, 20];   // a zero is no news and has no tile (2026-12-26)
                    assert.deepEqual(got.counts, counts.map(String), where + ' Today tiles remain actual and hide unknowns and zeros');
                    assert.deepEqual(got.today, pace && kind !== 'legacy' ? labels(counts) : [], where + ' Today forecast only with dated proof');
                    assert.equal(got.heading, kind === 'stale' ? 'OpenVibe on 2026-12-18' : 'Today on OpenVibe', where + ' correct day label');
                    assert.equal(got.currentDayRect, kind === 'stale' ? 3 : 0, where + ' yesterday still plots actuals after rollover');
                    assert.equal(got.actualRects, pace ? 3 : 0, where + ' current actuals retained only with the outline');
                    assert.ok(got.dashed, where + ' actual visible dashed geometry stays inside each chart');
                    assert.equal(got.draws, pace ? 5 + (kind === 'legacy' ? 0 : counts.length) : 0, where + ' exactly the eligible points are dashed');
                }
            } finally { await tab.close(); }
        }
        console.log('current-period-chart-chrome: 390/1280 light/dark; cutoff, snapshot clock, rollover, unknowns, legacy and actuals');
    } finally {
        if (browser) await browser.close();
        if (server.listening) await new Promise((resolve) => server.close(resolve));
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
