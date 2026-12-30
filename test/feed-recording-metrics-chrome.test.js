'use strict';
// Real Chrome: recording metrics remain distinct, legible and touch sized with both, one or neither count.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-recording-metrics-chrome: skipped'); process.exit(0); }
const at = new Date(Date.now() - 8 * 3600_000).toISOString();
const item = (id, kind, counts) => ({ id: `f:live:${kind}:${id}`, kind: kind === 'recording' ? 'video' : 'clip',
    title: kind === 'recording' ? `Recording: ${id}` : `Clip: ${id}`, url: `https://openvibe.video/watch?v=${id}`,
    at, site: 'live', site_name: 'Live', actor: { name: 'Alex' }, counts });
const items = [
    item('both', 'recording', { views: 12, watchers: 1 }),
    item('live-only', 'recording', { watchers: 2 }),
    item('views-only', 'clip', { views: 8, watchers: 0 }),
    item('zero', 'clip', { views: 0, watchers: 0 }),
    item('unknown', 'recording', {}),
];
// Ended recordings that fold into one card of faces: the first has no count, a later one has a known zero (or none has any).
const ended = (id, minutes, counts, name) => ({ id: `f:live:stream:${id}`, kind: 'stream', title: `${name} went live`, url: `https://openvibe.live/${id}`,
    at: new Date(Date.now() - minutes * 60_000).toISOString(), site: 'live', site_name: 'Live', actor: { name }, counts });
const grouped = {
    known: [ended('a', 70, {}, 'Alex'), ended('b', 80, { views: 0 }, 'Blake')],
    unknown: [ended('c', 70, {}, 'Casey'), ended('d', 80, {}, 'Drew')],
};
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:"><title>Recording metrics</title>
<style>:root{--accent:#3389e8;--text-primary:#e8ecf3;--bg-primary:#0b1220;--border:#ffffff22;color-scheme:dark}body{margin:0;background:#0b1220;color:#e8ecf3;font:15px/1.5 system-ui}#feed{width:calc(100% - 16px);margin:8px}
:root.light{--text-primary:#17212e;--bg-primary:#fff;--border:#17212e22;color-scheme:light}html.light body{background:#fff;color:#17212e}</style>
<script>if(location.search.includes('light'))document.documentElement.classList.add('light');
window.fetch=(url)=>Promise.resolve(String(url).startsWith('https://openvibe.network/api/frame/feed?')?{ok:true,json:async()=>({items:location.search.includes('group=known')?${JSON.stringify(grouped.known)}:location.search.includes('group=unknown')?${JSON.stringify(grouped.unknown)}:location.search.includes('impression')?${JSON.stringify(items)}.slice(3):${JSON.stringify(items)}})}:{ok:false,json:async()=>({})});</script>
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script></head><body><div id="feed"></div>
<script>OpenVibeHome.feed(document.getElementById('feed'),{glimpse:5,siteLines:false,views:location.search.includes('impression')||location.search.includes('group='),viewsUrl:'/views'});</script></body></html>`;
let reported = 0;
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (req.url === '/views') { reported += 1; res.writeHead(204); return res.end(); }
    if (serveCss(req, res)) return;
    const file = /^\/shared\/([a-z0-9-]+\.js)$/.exec(req.url);
    if (file) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, file[1]))); }
    res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page);
});
const wait = async (p, expr) => { for (let i = 0; i < 100; i++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-metrics-')) });
    try {
        for (const theme of ['dark', 'light']) for (const width of [320, 390, 700, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            try {
                await p.goto(`http://127.0.0.1:${server.address().port}/?${theme}`, { maxMs: 6000 });
                assert.ok(await wait(p, "document.querySelectorAll('.ovfd-list > .ovfd-post').length === 5"), `${theme} ${width}: cards render`);
                const state = await p.evaluate(`(() => {
                    const cards = [...document.querySelectorAll('.ovfd-list > .ovfd-post')];
                    return { overflow: document.documentElement.scrollWidth - innerWidth, rows: cards.map((card) => {
                        const row = card.querySelector(':scope > .ovfd-acts');
                        const cells = [...row.children].filter((el) => getComputedStyle(el).display !== 'none');
                        const metric = cells.filter((el) => el.classList.contains('ovfd-act-metric'));
                        const boxes = cells.map((el) => el.getBoundingClientRect());
                        const widths = boxes.map((box) => box.width);
                        return { id: card.dataset.feedId, labels: metric.map((el) => el.getAttribute('aria-label')),
                            titles: metric.map((el) => el.title), icons: metric.map((el) => el.querySelector('svg')?.getAttribute('data-ov-icon') || el.querySelector('[data-ov-icon]')?.getAttribute('data-ov-icon') || ''),
                            widths, heights: boxes.map((box) => box.height), gap: Math.max(...widths) - Math.min(...widths),
                            inside: boxes.every((box) => box.left >= row.getBoundingClientRect().left - 1 && box.right <= row.getBoundingClientRect().right + 1) };
                    }) };
                })()`);
                assert.ok(state.overflow <= 1, `${theme} ${width}: no sideways page overflow (${state.overflow})`);
                assert.deepStrictEqual(state.rows.map((r) => r.labels), [
                    ['12 views', '1 person watched it live'], ['2 people watched it live'], ['8 views'], [], [],
                ], `${theme} ${width}: only known positive metrics show`);
                for (const row of state.rows) {
                    assert.deepStrictEqual(row.titles, row.labels, `${theme} ${width}: plain titles and accessible names`);
                    assert.ok(row.widths.every((n) => n >= 44) && row.heights.every((n) => n >= (width < 700 ? 44 : 34)), `${theme} ${width}: touch targets (a mouse gets the quiet row of 34 px) ${JSON.stringify(row)}`);
                    assert.ok(row.gap <= 2 && row.inside, `${theme} ${width}: even cells within the row ${JSON.stringify(row)}`);
                }
                const pressed = await p.evaluate(`(() => { const b=document.querySelector('.ovfd-post .ovfd-act-metric'); b.click();
                    return { label:b.dataset.label, showing:b.classList.contains('is-showing'), tip:getComputedStyle(b,'::after').content, unclipped:getComputedStyle(b.closest('.ovfd-post')).overflow }; })()`);
                assert.deepStrictEqual(pressed, { label: '12 views', showing: true, tip: '"12 views"', unclipped: 'visible' }, `${theme} ${width}: press explains the metric`);
                if (width === 1280) {
                    const target = await p.evaluate(`(() => { const b=document.querySelector('.ovfd-post .ovfd-act-metric'); b.classList.remove('is-showing');
                        const r=b.getBoundingClientRect(); return { x:r.left+r.width/2, y:r.top+r.height/2 }; })()`);
                    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...target });
                    assert.strictEqual(await p.evaluate("getComputedStyle(document.querySelector('.ovfd-post .ovfd-act-metric'),'::after').content"), '"12 views"', `${theme}: hover explains the metric`);
                }
                assert.deepStrictEqual(p.state.errors, [], `${theme} ${width}: Chrome errors`);
                if (width === 390 && process.env.OV_FEED_METRICS_SHOT_DIR) {
                    fs.mkdirSync(process.env.OV_FEED_METRICS_SHOT_DIR, { recursive: true });
                    const shot = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
                    fs.writeFileSync(path.join(process.env.OV_FEED_METRICS_SHOT_DIR, `recording-${theme}.png`), Buffer.from(shot.data, 'base64'));
                }
            } finally { await p.close(); }
        }
        const impression = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        try {
            await impression.goto(`http://127.0.0.1:${server.address().port}/?impression`, { maxMs: 6000 });
            assert.ok(await wait(impression, `(() => { const c=document.querySelector('.ovfd-list > .ovfd-post');
                return c && [...c.querySelectorAll('.ovfd-act-metric')].some((b) => !b.hidden && b.getAttribute('aria-label') === '1 view'); })()`), 'a known zero appears after the first counted impression');
            assert.deepStrictEqual(await impression.evaluate("[...document.querySelectorAll('.ovfd-list > .ovfd-post')].map(c=>[...c.querySelectorAll('.ovfd-act-metric:not([hidden])')].map(b=>b.getAttribute('aria-label')))"), [['1 view'], []], 'unknown count stays omitted after impression');
        } finally { await impression.close(); }
        for (const group of ['known', 'unknown']) {
            const g = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
            try {
                await g.goto(`http://127.0.0.1:${server.address().port}/?group=${group}`, { maxMs: 6000 });
                const cell = `(() => { const c=document.querySelector('.ovfd-list > .ovfd-post.is-run'); return c ? [...c.querySelectorAll(':scope > .ovfd-acts .ovfd-act-metric')].map((b) => ({ label: b.getAttribute('aria-label'), hidden: b.hidden, n: b.dataset.n })) : null; })()`;
                assert.ok(await wait(g, `${cell} !== null`), `group ${group}: the folded card renders`);
                if (group === 'known') {
                    assert.ok(await wait(g, `${cell}.some((b) => b.label === '1 view' && !b.hidden)`), `group known zero: the first impression shows 1 view ${JSON.stringify(await g.evaluate(cell))}`);
                    assert.deepStrictEqual(await g.evaluate(cell), [{ label: '1 view', hidden: false, n: '1' }], 'group known zero: exactly one metric');
                } else {
                    // The impression is counted when the page reports it (a beacon after the card sat in view), not by a pause.
                    const before = reported;
                    for (let i = 0; i < 160 && reported === before; i++) await new Promise((ok) => setTimeout(ok, 50));
                    assert.ok(reported > before, 'group unknown: the impression was reported');
                    assert.deepStrictEqual(await g.evaluate(cell), [], 'group unknown: no metric, before or after the impression');
                }
                assert.deepStrictEqual(g.state.errors, [], `group ${group}: Chrome errors`);
            } finally { await g.close(); }
        }
        console.log('feed-recording-metrics-chrome: dark/light at 320, 390, 700, 1280; both, one, and no metrics');
    } finally { await browser.close(); server.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
