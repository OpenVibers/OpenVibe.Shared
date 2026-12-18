'use strict';
// M29 player side of one broadcast, in real headless Chrome:
//   • VOD: playing into a gap skips smoothly to the next part (paused playback never skips);
//   • live: an interrupted broadcast holds a calm "Back soon" card ("Dropped … ago · reason"),
//     cleared by setLiveGap(null), forced by setLiveGap({...}); VOD mode never shows it;
//   • resume persists under the BROADCAST id (not the part): a recreated bar for the same
//     broadcast restores the position; finishing clears it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-gap-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const NOW = Date.now();
const MIN = 60000;
const S = NOW - 60 * MIN;
const RANGE1 = [S, S + 10 * MIN], GAP = [S + 10 * MIN, S + 12 * MIN], RANGE2 = [S + 12 * MIN, S + 20 * MIN];
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="vod" style="position:relative"></div><div id="live" style="position:relative;margin-top:20px"></div>
<script src="/ov-timeline.js"></script>
<script>
window.__skips = [];
function fakeVideo() {
    const ls = {};
    return { currentTime: 0, paused: true,
        addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); },
        removeEventListener: (t, f) => { ls[t] = (ls[t] || []).filter((x) => x !== f); },
        fire: (t) => { (ls[t] || []).slice().forEach((f) => f()); } };
}
const vodTimeline = {
    start: ${S}, liveEdge: ${RANGE2[1]},
    ranges: [{ from: ${RANGE1[0]}, to: ${RANGE1[1]} }, { from: ${RANGE2[0]}, to: ${RANGE2[1]} }],
    gaps: [{ from: ${GAP[0]}, to: ${GAP[1]}, reason: 'restart' }],
};
const mkVod = () => OpenVibeTimeline.create(document.getElementById('vod'), {
    mode: 'vod', broadcastId: 'obj_test1', timeline: vodTimeline,
    onGapSkip: (g, landed) => { window.__skips.push([g.from, g.to, landed]); },
});
window.tl = mkVod();
window.fv = fakeVideo();
window.detach = window.tl.bindVideo(window.fv, { startMs: ${S} });
window.liveTl = OpenVibeTimeline.create(document.getElementById('live'), {
    timeline: {
        start: ${S}, liveEdge: ${S} + 13 * ${MIN},
        ranges: [{ from: ${S}, to: ${S} + 10 * ${MIN} }],
        broadcast: { object_id: 'obj_down', lifecycle: { state: 'interrupted', interrupted_at: new Date(${S} + 10 * ${MIN}).toISOString() }, gaps: [{ from_ms: 10 * ${MIN}, to_ms: 13 * ${MIN}, reason: 'network' }] },
    },
});
</script>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ov-timeline.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.js'))); }
    if (u.pathname === '/ov-timeline.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.css'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovt-gap-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await p.evaluate("new Promise((r) => { const t = setInterval(() => { if (window.tl && window.liveTl) { clearInterval(t); r(true); } }, 50); setTimeout(() => { clearInterval(t); r(false); }, 5000); })");

        // Paused inside the gap: no skip (the playhead just sits where it was put).
        const paused = await p.evaluate(`(() => { const v = window.fv; v.paused = true; v.currentTime = 660; v.fire('timeupdate');
            return [v.currentTime, window.__skips.length]; })()`);
        assert.deepEqual(paused, [660, 0], 'paused playback does not skip the gap');
        // Playing into the gap: smooth skip to the next part, host told.
        const played = await p.evaluate(`(() => { const v = window.fv; v.paused = false; v.currentTime = 660; v.fire('timeupdate');
            return [v.currentTime, window.__skips]; })()`);
        assert.deepEqual(played, [720, [[GAP[0], GAP[1], RANGE2[0]]]], `playing across the gap lands on the next part: ${JSON.stringify(played)}`);

        // Broadcast-keyed resume: a seek persists under the broadcast id; a fresh bar for the same
        // broadcast (the next part!) restores it; reaching the end clears it.
        const stored = await p.evaluate(`(() => { window.tl.seek(${S} + 5 * ${MIN}); return localStorage.getItem('ovt-pos:obj_test1'); })()`);
        assert.equal(Number(stored), S + 5 * MIN, 'position persisted under the broadcast id');
        const restored = await p.evaluate(`(() => { window.tl.destroy(); window.tl = mkVod(); return window.tl.position(); })()`);
        assert.equal(restored, S + 5 * MIN, 'the same broadcast restores its place');
        const cleared = await p.evaluate(`(() => { window.tl.seek(${RANGE2[1]}); return localStorage.getItem('ovt-pos:obj_test1'); })()`);
        assert.equal(cleared, null, 'finishing the broadcast clears the saved place');

        // The live gap card: interrupted broadcast holds "Back soon" with how long ago it dropped.
        const card = await p.evaluate(`(() => { const c = document.querySelector('#live .ovtl-gapcard');
            return [c.hidden, c.textContent.replace(/\\s+/g, ' ').trim(), window.liveTl.liveGapState()]; })()`);
        assert.equal(card[0], false, 'the gap card shows while interrupted');
        assert.match(card[1], /Back soon.*Dropped .* ago.*connection dropped/, `calm card words: ${card[1]}`);
        const cardLinks = await p.evaluate("document.querySelectorAll('#live .ovtl-gapcard a').length");
        assert.equal(cardLinks, 0, 'the card offers no other stream or link');
        const clearedCard = await p.evaluate(`(() => { window.liveTl.setLiveGap(null);
            const c = document.querySelector('#live .ovtl-gapcard'); return [c.hidden, window.liveTl.liveGapState()]; })()`);
        assert.deepEqual(clearedCard, [true, null], 'recovery hides the card');
        const forced = await p.evaluate(`(() => { window.liveTl.setLiveGap({ at: Date.now() - 120000, reason: 'restart' });
            const c = document.querySelector('#live .ovtl-gapcard'); return [c.hidden, c.textContent, window.liveTl.liveGapState().reason]; })()`);
        assert.equal(forced[0], false);
        assert.match(forced[1], /restarted/);
        assert.equal(forced[2], 'restart');
        // VOD never shows the card, even when forced.
        const vodForced = await p.evaluate(`(() => { window.tl.setLiveGap({ at: Date.now() - 60000, reason: 'network' });
            return [document.querySelector('#vod .ovtl-gapcard').hidden, window.tl.liveGapState()]; })()`);
        assert.deepEqual(vodForced, [true, null], 'VOD mode has no live gap card');

        // No valid ranges: seeking dispatches nothing at all (empty and all-invalid snapshots alike).
        const noSeek = await p.evaluate(`(() => {
            const seen = [];
            const host = document.createElement('div');
            document.body.append(host);
            const tl = OpenVibeTimeline.create(host, {
                mode: 'vod',
                timeline: { start: ${S}, liveEdge: ${S} + 20 * ${MIN}, ranges: [] },
                onSeek: (at, how) => seen.push([at, how]),
            });
            const before = tl.position();
            tl.seek(${S} + 5 * ${MIN});
            const afterEmpty = [before, tl.position(), seen.length];
            tl.setTimeline({ start: ${S}, liveEdge: ${S} + 20 * ${MIN}, ranges: [{ from: ${S} + 1000, to: ${S} + 1000 }, { from: ${S} + 5000, to: ${S} + 4000 }] });
            tl.seek(${S} + 5 * ${MIN});
            const afterInvalid = [tl.position(), seen.length];
            tl.destroy();
            host.remove();
            return [afterEmpty, afterInvalid];
        })()`);
        assert.deepEqual(noSeek, [[S + 20 * MIN, S + 20 * MIN, 0], [S + 20 * MIN, 0]], `no seek callback without valid ranges: ${JSON.stringify(noSeek)}`);

        // Malformed rows (null, blank/null/boolean endpoints) are rejected
        // before conversion: no throw, no seek; a valid row still works.
        const malformed = await p.evaluate(`(() => {
            const run = (ranges, gaps) => {
                const host = document.createElement('div'); document.body.appendChild(host);
                let seeked = 0; let threw = false;
                try {
                    const tl = OpenVibeTimeline.create(host, {
                        mode: 'vod', broadcastId: 'obj_mal',
                        timeline: { start: ${S}, liveEdge: ${S} + 20 * ${MIN}, ranges, gaps },
                        onSeek: () => { seeked++; },
                    });
                    tl.seek(${S} + 5 * ${MIN});
                    tl.destroy();
                } catch (e) { threw = true; }
                host.remove();
                return [threw, seeked];
            };
            const bad = run([null, { from: null, to: ${S} + 10 * ${MIN} }, { from: '', to: ${S} + 10 * ${MIN} }, { from: '   ', to: ${S} + 10 * ${MIN} }, { from: ${S}, to: null }, 'junk', { from: true, to: ${S} + ${MIN} }, { from: [${S}], to: ${S} + ${MIN} }, { from: '12x', to: ${S} + ${MIN} }, { from: Infinity, to: ${S} + ${MIN} }], [null, { from: null, to: ${S} + ${MIN} }]);
            const mixed = run([null, { from: ${S}, to: ${S} + 10 * ${MIN} }], []);
            const strings = run([{ from: '${S}', to: '${S + 10 * MIN}' }], []);
            return [bad, mixed, strings];
        })()`);
        assert.deepEqual(malformed, [[false, 0], [false, 1], [false, 1]], `malformed rows (incl. whitespace/array/Infinity endpoints) neither throw nor seek; valid number and numeric-string rows still seek: ${JSON.stringify(malformed)}`);

        console.log('ov-timeline-gap-chrome: play-across skip, paused no-skip, broadcast resume+clear, live Back-soon card lifecycle');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
