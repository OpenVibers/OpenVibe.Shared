'use strict';
// ov-stream-player.js in real Chrome (4.468.0): the built-in mp4 tech plays a real file from a streaming.offer list,
// a first offer that cannot load falls back to the next one, the controller says which tech it chose and that the file
// can seek, and stop() removes the video.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('stream-player-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Stream</title></head><body><div id="box"></div>
<script src="/ov-stream-player.js"></script>
<script>
window.__log = [];
const base = location.origin;
window.__ctl = OVStreamPlayer.play(document.getElementById('box'), [
  { tech: 'mp4', url: base + '/missing.mp4', latency_class: 'standard', path: 'passthrough' },
  { tech: 'mp4', url: base + '/clip.mp4', latency_class: 'standard', path: 'passthrough', dvr: true },
], { onTech: (t) => window.__log.push('tech ' + t.tech + ' ' + t.index), onError: (e) => window.__log.push('error ' + e.code) });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (req.url === '/ov-stream-player.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-stream-player.js'))); }
    if (req.url === '/clip.mp4') { const b = fs.readFileSync(path.join(__dirname, 'fixtures', 'menu-playing.mp4')); res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': b.length, 'accept-ranges': 'bytes' }); return res.end(b); }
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
        console.log('stream-player-chrome: mp4 plays from an offer list, a missing file falls back, seek follows dvr, stop cleans up');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
