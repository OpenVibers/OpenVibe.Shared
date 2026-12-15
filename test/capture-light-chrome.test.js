'use strict';
// OVCapture.light (12-12): a phone streamed five minutes of black (VOD 6908: brightness 0 to 1.3 out of 255 the whole
// time, the server, the recording and the player all fine) and nobody was told. In a real headless Chrome, from a
// canvas's stream painted black, then dim, then bright: light() says 'black', 'dark' and 'ok', each only once it has held
// holdMs, with the luma; it works from a playing <video> too, emits 'light', and stop() ends it. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('capture-light-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<canvas id="cam" width="320" height="180"></canvas><video id="v" muted playsinline></video>
<script src="/ov-capture.js"></script>
<script>
  const c = document.getElementById('cam'), g = c.getContext('2d');
  window.paint = (grey) => { g.fillStyle = 'rgb(' + grey + ',' + grey + ',' + grey + ')'; g.fillRect(0, 0, c.width, c.height); };
  window.paint(0);
  setInterval(() => { const d = g.getImageData(0, 0, 1, 1).data[0]; window.paint(d); }, 50);   // keep frames coming
  window.stream = c.captureStream(20);
  window.said = []; window.events = 0;
  OVCapture.on('light', () => { window.events++; });
  window.stopLight = OVCapture.light(window.stream, (d) => { const last = window.said[window.said.length - 1]; if (!last || last.state !== d.state) window.said.push({ state: d.state, luma: d.luma }); }, { everyMs: 250, holdMs: 600 });
</script></body></html>`;
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (u === '/ov-capture.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-capture.js'))); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-light-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    let failed = 0;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 600, height: 400 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, "window.said.length >= 1 && window.said[0].state === 'black'"), 'black first');
        await p.evaluate('window.paint(16), true');
        assert.ok(await until(p, "window.said.some((s) => s.state === 'dark')"), 'then dark');
        await p.evaluate('window.paint(140), true');
        assert.ok(await until(p, "window.said.some((s) => s.state === 'ok')"), 'then ok');
        const said = await p.evaluate('window.said');
        assert.deepStrictEqual(said.map((s) => s.state), ['black', 'dark', 'ok'], `each said once it held (${JSON.stringify(said)})`);
        assert.ok(said[0].luma < 6 && said[1].luma >= 6 && said[1].luma < 28 && said[2].luma > 100, `the luma with it (${JSON.stringify(said)})`);
        assert.ok(await p.evaluate('window.events > 0'), "'light' events");
        // From a playing <video>, the page's own preview.
        const fromVideo = await p.evaluate(`new Promise((ok) => { const v = document.getElementById('v'); v.srcObject = window.stream; v.play().catch(() => {});
            const stop = OVCapture.light(v, (d) => { stop(); ok(d.state); }, { everyMs: 250, holdMs: 0 }); setTimeout(() => ok('none'), 4000); })`);
        assert.strictEqual(fromVideo, 'ok', 'from a <video> too');
        // 4.426.0: nothing is read while the page is hidden (a background tab may stop painting: a frame never drawn reads
        // black), and black is said only once it has held again after the page is back.
        await p.evaluate(`window.__hidden = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden }); window.paint(0); window.n1 = window.said.length; true`);
        // Longer than the 3 s hold: a reading while hidden would have said black by then.
        assert.ok(!(await until(p, 'window.said.length > window.n1', 4000)), 'hidden: nothing said, though the picture went black');
        await p.evaluate('window.__hidden = false, true');
        assert.ok(await until(p, "window.said.length > window.n1 && window.said[window.said.length - 1].state === 'black'"), 'back: black is said once it holds');
        // 4.435.0 (12-14, Live: "black" after a camera flip): a switch swaps the track inside the same stream and stops
        // the old one. light() follows the new track and says what it sees.
        await p.evaluate(`(() => { const c2 = document.createElement('canvas'); c2.width = 320; c2.height = 180; const g2 = c2.getContext('2d');
            const fill = () => { g2.fillStyle = 'rgb(170,170,170)'; g2.fillRect(0, 0, c2.width, c2.height); }; fill(); setInterval(fill, 50);
            const old = window.stream.getVideoTracks()[0], fresh = c2.captureStream(20).getVideoTracks()[0];
            window.stream.removeTrack(old); window.stream.addTrack(fresh); old.stop(); window.n2 = window.said.length; return true; })()`);
        assert.ok(await until(p, "window.said.length > window.n2 && window.said[window.said.length - 1].state === 'ok'"), 'after a switch: the new track is read (ok), not the stopped one');
        // An ended track sends nothing to judge: no black from it.
        await p.evaluate('window.stream.getVideoTracks()[0].stop(), window.n3 = window.said.length, true');
        assert.ok(!(await until(p, "window.said.length > window.n3 && window.said[window.said.length - 1].state !== 'ok'", 4000)), 'an ended track: nothing said');
        // stop() ends it.
        await p.evaluate('window.stopLight(), window.n0 = window.events, true');
        await wait(800);
        const after = await p.evaluate('window.events - window.n0');
        assert.ok(after <= 1, `stop() ends it (${after} more)`);
        console.log("  ok  black, dark and ok, each once it held; from a stream or a <video>; 'light' events; stop()");
    } catch (e) { failed++; console.log(`  FAIL ${e && e.stack}`); }
    await browser.close();
    server.close();
    if (failed) process.exit(1);
    console.log('capture-light-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
