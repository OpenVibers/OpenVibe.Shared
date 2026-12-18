'use strict';
// ov-stream-player.js in real Chrome (4.468.0): the built-in mp4 tech plays a real file from a streaming.offer list,
// a first offer that cannot load falls back to the next one, the controller says which tech it chose and that the file
// can seek, and stop() removes the video. A delayed load cannot win over a newer attempt.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('stream-player-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Stream</title></head><body><div id="box"></div>
<script src="/ov-stream-player.js"></script>
<script>
window.__log = [];
const base = location.origin;
const first = location.search ? '/held.mp4' : '/missing.mp4';
window.__start = (startTimeoutMs) => { window.__ctl = OVStreamPlayer.play(document.getElementById('box'), [
  { tech: 'mp4', url: base + first, latency_class: 'standard', path: 'passthrough' },
  { tech: 'mp4', url: base + '/clip.mp4', latency_class: 'standard', path: 'passthrough', dvr: true },
], { allowLoopback: true, startTimeoutMs, onTech: (t) => window.__log.push('tech ' + t.tech + ' ' + t.index), onError: (e) => window.__log.push('error ' + e.code) }); };
if (!location.search) window.__start();
</script></body></html>`;
const held = [];
const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'menu-playing.mp4'));
const video = (res) => { res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': clip.length, 'accept-ranges': 'bytes' }); res.end(clip); };
const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/?hold') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (req.url === '/ov-stream-player.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-stream-player.js'))); }
    if (req.url === '/clip.mp4') return video(res);
    if (req.url === '/held.mp4') { held.push(res); return; }
    res.writeHead(404); res.end();
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovsp-')) });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 640, height: 480 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate('!!(window.__ctl && window.__ctl.current)'), 'a tech is playing'), { timeout: 10000 });
        const st = JSON.parse(await p.evaluate(`JSON.stringify({ log: window.__log, tech: __ctl.current.tech, url: __ctl.current.offer.url.split('/').pop(), caps: __ctl.capabilities, videos: document.querySelectorAll('#box video').length, ready: document.querySelector('#box video').readyState })`));
        assert.deepStrictEqual(st.log, ['error tech_failed', 'tech mp4 1'], `the missing file fell back to the next offer (${JSON.stringify(st.log)})`);
        assert.strictEqual(st.url, 'clip.mp4');
        assert.deepStrictEqual(st.caps, { seek: true, volume: true, clock: 'media' }, 'a file with dvr on its offer can seek');
        assert.strictEqual(st.videos, 1, 'the failed attempt left no video behind');
        assert.ok(st.ready >= 2, 'the video has data');
        await p.evaluate('__ctl.stop()');
        assert.strictEqual(await p.evaluate("document.querySelectorAll('#box video').length"), 0, 'stop() removes the video');
        await ctx.dispose();

        // Hold the first real HTTP video open while the same controller advances. Releasing the
        // old response cannot add an orphan video or publish the stale path after the new one.
        const opened = () => 'http://127.0.0.1:' + server.address().port + '/?hold';
        const page = async (width, startTimeoutMs) => {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 844 });
            await page.goto(opened(), { maxMs: 8000 });
            await page.evaluate('window.__start(' + JSON.stringify(startTimeoutMs) + ')');
            return { context, page };
        };
        const state = (page) => page.evaluate(`JSON.stringify({log:__log, current:__ctl.current?.offer.url.split('/').pop() || null, videos:document.querySelectorAll('#box video').length, seek:__ctl.capabilities.seek})`).then(JSON.parse);
        const narrow = await page(390);
        await h.eventually(() => assert.ok(held[0]), { timeout: 5000 });
        await narrow.page.evaluate('__ctl.next().then(() => true)');
        await h.eventually(() => assert.equal(held[0].destroyed, true, 'the old network response is cancelled'), { timeout: 5000 });
        assert.equal(await narrow.page.evaluate('__ctl.ready.then(x => x === null)'), true);
        assert.deepStrictEqual(await state(narrow.page), { log: ['tech mp4 1'], current: 'clip.mp4', videos: 1, seek: true });
        await narrow.page.evaluate('__ctl.stop()');
        assert.deepStrictEqual(await state(narrow.page), { log: ['tech mp4 1'], current: null, videos: 0, seek: false });
        await narrow.context.dispose();

        // Stop before any media is ready, instead of leaving the initial element listening and fetching.
        const wide = await page(1280);
        await h.eventually(() => assert.ok(held[1]), { timeout: 5000 });
        await wide.page.evaluate('__ctl.stop()');
        await h.eventually(() => assert.equal(held[1].destroyed, true, 'stop cancels a still-opening video'), { timeout: 5000 });
        assert.equal(await wide.page.evaluate('__ctl.ready.then(x => x === null)'), true);
        assert.deepStrictEqual(await state(wide.page), { log: [], current: null, videos: 0, seek: false });
        await wide.context.dispose();
        // This valid media response does not finish or error. At both sizes, never call
        // next(): the startup deadline must cancel that socket and play the healthy file.
        for (const width of [390, 1280]) {
            const heldIndex = held.length;
            const automatic = await page(width, 1400);
            await h.eventually(() => assert.ok(held[heldIndex]), { timeout: 5000 });
            await h.eventually(async () => {
                assert.equal(held[heldIndex].destroyed, true, 'deadline closes the held request');
                assert.deepStrictEqual(await state(automatic.page), {
                    log: ['error tech_failed', 'tech mp4 1'], current: 'clip.mp4', videos: 1, seek: true,
                });
                assert.ok(await automatic.page.evaluate("document.querySelector('#box video').videoWidth > 0"), 'the fallback decoded video');
            }, { timeout: 10000 });
            assert.equal(await automatic.page.evaluate('__ctl.ready.then(x => x.offer.url.endsWith("/clip.mp4"))'), true);
            await automatic.page.evaluate('__ctl.stop()');
            assert.equal((await state(automatic.page)).videos, 0);
            await automatic.context.dispose();
        }
        console.log('stream-player-chrome: real MP4 automatic startup deadline fallback at 390 and 1280; manual next and stop cancel cleanly');
    } finally {
        await browser.close().catch(() => {});
        server.closeAllConnections();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
