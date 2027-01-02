'use strict';
// ov-timeline in real Chrome at 390 px with touch (M22, plan-dvr §4): the bar draws ranges, a gap and the
// not-yet tail apart; hover shows the thumbnail and wall-clock time; a drag seeks where aimed (a gap pins
// to its nearer edge, the tail lands on the live edge); touch scrubbing snaps to a marker (with a vibrate);
// Go live / −10 s / Start / catch-up / Share all fire; the slider answers the keyboard; targets are 44 px.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('http') && require('path');
const http = require('http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-chrome: skipped (no Chrome)'); process.exit(0); }

const NOW = Date.now();
const MIN = 60000;
const START = NOW - 47 * MIN;
const LIVE = START + 42 * MIN;
const END = START + 44 * MIN;
const CLIP_AT = START + 30 * MIN;
// A 10x6 sprite of flat colour cells (160x90 each), served from the test server.
let sprite = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="540">';
for (let r = 0; r < 6; r++) for (let c = 0; c < 10; c++) sprite += `<rect x="${c * 160}" y="${r * 90}" width="160" height="90" fill="hsl(${c * 36 + r * 7} 55% ${38 + ((c + r) % 3) * 9}%)"/>`;
sprite += '</svg>';

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:120px 14px 20px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="a"></div>
<script src="/ov-timeline.js"></script>
<script>
window.__events = []; window.__vib = 0; window.__clip = null;
Object.defineProperty(navigator, 'vibrate', { value: () => { window.__vib++; return true; } });
if (navigator.clipboard) Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__clip = t; } } });
window.__cfg = { start: ${START}, live: ${LIVE}, end: ${END}, clipAt: ${CLIP_AT} };
window.tl = OpenVibeTimeline.create(document.getElementById('a'), {
    timeline: {
        start: ${START},
        ranges: [
            { from: ${START}, to: ${START} + 18 * ${MIN}, source: 'disk' },
            { from: ${START} + 21 * ${MIN}, to: ${LIVE}, source: 'ram' },
        ],
        liveEdge: ${LIVE}, windowEnd: ${END},
        markers: [
            { at: ${START} + 9 * ${MIN}, label: 'Chat peak', kind: 'peak' },
            { at: ${CLIP_AT}, label: 'Clip: the comeback', kind: 'clip' },
        ],
        thumbs: { url: '/sprite.svg', cols: 10, rows: 6, cellW: 160, cellH: 90, stepSec: 30, from: ${START} },
    },
    position: ${LIVE} - 2 * ${MIN},
    snapMs: 5000,
    onSeek: (at, how) => window.__events.push(['seek', at, how]),
    onAction: (a, at, extra) => window.__events.push(['action', a, at, extra === undefined ? null : extra]),
});
</script>`;
const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/sprite.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(sprite); }
    if (p === '/ov-timeline.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.js'))); }
    if (p === '/ov-timeline.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.css'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const KEY = { ArrowLeft: 37, ArrowRight: 39, End: 35 };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovtl-')), args: ['--no-proxy-server', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900, block: ['https://*', 'http://openvibe.*'] });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const until = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await wait(40); } return false; };
        assert.ok(await until(`!!window.tl`), 'the timeline mounts');

        const drawn = await p.evaluate(`(() => { const t = document.querySelector('.ovtl-track');
            return { ranges: t.querySelectorAll('.ovtl-seg.is-range').length, tail: t.querySelectorAll('.ovtl-seg.is-tail').length,
                markers: t.querySelectorAll('.ovtl-marker').length,
                gaps: [...t.querySelectorAll('.ovtl-seg.is-gap')].filter((d) => d.style.width !== '100%').length,
                behind: document.querySelector('.ovtl-behind').textContent,
                t0: document.querySelector('.ovtl-t0').textContent,
                compact: document.querySelector('.ovtl').classList.contains('is-compact'),
                goliveText: getComputedStyle(document.querySelector('.ovtl-btn.is-golive .ovtl-btn-t')).display,
                shareText: getComputedStyle(document.querySelector('[aria-label="Share at this moment"] .ovtl-btn-t')).display,
                liveDisabled: document.querySelector('.ovtl-btn.is-golive').disabled,
                valuetext: t.getAttribute('aria-valuetext') }; })()`);
        assert.strictEqual(drawn.ranges, 2, 'two watchable ranges drawn');
        const fill = await p.evaluate(`(() => { const f = document.querySelectorAll('.ovtl-fill')[1]; const seg = f.parentElement;
            const t = f.style.transform || ''; const open = t.indexOf('('), close = t.indexOf(')');
            return { scale: open >= 0 && close > open ? +t.slice(open + 1, close) : -1, fillW: f.getBoundingClientRect().width, segW: seg.getBoundingClientRect().width }; })()`);
        assert.ok(fill.scale > 0.85 && fill.fillW / fill.segW > 0.85, `the watched fill covers the watched part (scaleX ${fill.scale}, ${Math.round(fill.fillW)}/${Math.round(fill.segW)})`);
        assert.ok(fill.fillW > fill.segW * 0.8, 'the fill is as wide as its range (not a zero-width sliver)');
        assert.strictEqual(drawn.tail, 1, 'the not-yet tail drawn apart');
        assert.strictEqual(drawn.markers, 2, 'markers on the track');
        assert.ok(drawn.gaps >= 1, 'the restart gap drawn hatched');
        assert.match(drawn.behind, /2 min behind/, 'the behind-live label agrees with the position');
        assert.strictEqual(drawn.liveDisabled, false, 'Go live is liveable while behind');
        assert.match(drawn.valuetext, /behind/, 'the slider speaks its position');
        assert.strictEqual(drawn.t0, '0:00', 'the start label is elapsed time, not an ambiguous wall clock');
        assert.ok(drawn.compact, 'player controls are compact by default');
        assert.notStrictEqual(drawn.goliveText, 'none', 'Go live keeps its word in compact form');
        assert.strictEqual(drawn.shareText, 'none', 'the other buttons are icons with tooltips in a player');

        const trackBox = await p.evaluate(`(() => { const r = document.querySelector('.ovtl-track').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; })()`);
        const xAt = (at) => trackBox.x + ((at - START) / (END - START)) * trackBox.w;
        const mouseEvents = [];
        const mouse = async (type, x, held = false) => {
            const event = { type, x, y: trackBox.y, button: type === 'mouseMoved' && !held ? 'none' : 'left', buttons: type === 'mousePressed' || held ? 1 : 0, clickCount: type === 'mousePressed' ? 1 : 0 };
            mouseEvents.push([type, event.button, event.buttons]);
            await p.send('Input.dispatchMouseEvent', event);
        };
        const drag = async (x1, x2) => { await mouse('mousePressed', x1); for (let i = 1; i <= 4; i++) await mouse('mouseMoved', x1 + (x2 - x1) * (i / 4), true); await mouse('mouseReleased', x2); await wait(250); };
        const lastSeek = () => p.evaluate(`(() => { const s = window.__events.filter((e) => e[0] === 'seek'); return s.length ? s[s.length - 1] : null; })()`);

        // Hover shows thumbnail + wall-clock time.
        await mouse('mouseMoved', xAt(START + 30 * MIN));
        assert.ok(await until(`document.querySelector('.ovtl-preview').classList.contains('is-show')`), 'hover opens the preview');
        const preview = await p.evaluate(`(() => { const b = document.querySelector('.ovtl-preview-t b'); const s = document.querySelector('.ovtl-preview-t span');
            const at = window.__cfg.start + (30 * 60000); return { title: b.textContent, sub: s.textContent, expect: OpenVibeTimeline.clock(at), bg: getComputedStyle(document.querySelector('.ovtl-thumb')).backgroundImage }; })()`);
        assert.strictEqual(preview.title, preview.expect, 'the preview shows the wall-clock time at the pointer');
        assert.match(preview.bg, /sprite\.svg/, 'the preview shows the thumbnail sprite');
        assert.strictEqual(await p.evaluate(`window.__vib`), 0, 'hover never vibrates');

        // A drag seeks where aimed, within a second.
        await drag(xAt(START + 30 * MIN), xAt(START + 33 * MIN));
        assert.deepStrictEqual(mouseEvents.splice(0), [
            ['mouseMoved', 'none', 0], ['mousePressed', 'left', 1],
            ...Array.from({ length: 4 }, () => ['mouseMoved', 'left', 1]),
            ['mouseReleased', 'left', 0],
        ], 'hover is unpressed, four drag moves keep the left button held, then release');
        let seek = await lastSeek();
        assert.ok(Math.abs(seek[1] - (START + 33 * MIN)) <= 1500, `the drag landed where aimed (${new Date(seek[1]).toISOString()} vs +33min)`);
        assert.strictEqual(seek[2], 'scrub');

        // Into the gap: pinned to the nearer edge. Into the tail: the live edge.
        await drag(xAt(START + 33 * MIN), xAt(START + 19.5 * MIN));
        seek = await lastSeek();
        assert.ok(seek[1] === START + 21 * MIN || seek[1] === START + 18 * MIN, `a gap seek pins to an edge (${new Date(seek[1]).toISOString()})`);
        await drag(xAt(START + 21 * MIN), xAt(START + 43.5 * MIN));
        seek = await lastSeek();
        assert.strictEqual(seek[1], LIVE, 'a seek into the not-yet tail lands on the live edge');

        // Touch scrub snaps to the clip marker and vibrates.
        const touch = async (type, x) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: trackBox.y, id: 1 }] });
        await touch('touchStart', xAt(CLIP_AT));
        for (let i = 1; i <= 4; i++) { await touch('touchMove', xAt(CLIP_AT) + i * 3); await wait(40); }
        await touch('touchEnd', xAt(CLIP_AT) + 12);
        await wait(300);
        seek = await lastSeek();
        assert.strictEqual(seek[1], CLIP_AT, 'touch scrubbing snapped to the marker');
        assert.ok((await p.evaluate(`window.__vib`)) >= 1, 'the snap answered with a haptic tick');

        // Buttons: Go live, −10 s, Start, catch-up (auto-off at the edge), Share.
        await p.evaluate(`window.tl.setPosition(window.__cfg.live - 12 * 60000); 1`);
        await wait(120);
        const click = (sel) => p.evaluate(`document.querySelector('${sel}').click(); 1`);
        await click('.ovtl-btn.is-golive'); await wait(150);
        seek = await lastSeek();
        assert.strictEqual(seek[1], LIVE, 'Go live seeks to the live edge');
        assert.ok(await p.evaluate(`window.__events.some((e) => e[0] === 'action' && e[1] === 'golive')`), 'Go live reported');
        await click('[aria-label="Back 10 seconds"]'); await wait(150);
        seek = await lastSeek();
        assert.strictEqual(seek[1], LIVE - 10000, '−10 s goes back ten seconds');
        await click('[aria-label="Start from the beginning"]'); await wait(150);
        seek = await lastSeek();
        assert.strictEqual(seek[1], START, 'Start goes to the beginning of the first range');
        await p.evaluate(`window.tl.setPosition(window.__cfg.live - 30000); 1`);
        await click('[aria-label="Catch up at 1.1× until live"]');
        assert.strictEqual(await p.evaluate(`document.querySelector('[aria-label="Catch up at 1.1× until live"]').getAttribute('aria-pressed')`), 'true', 'catch-up toggles on');
        await p.evaluate(`window.tl.setPosition(window.__cfg.live); 1`);
       
        assert.strictEqual(await p.evaluate(`document.querySelector('[aria-label="Catch up at 1.1× until live"]').getAttribute('aria-pressed')`), 'false', 'reaching live turns catch-up off');
        await p.evaluate(`window.tl.setPosition(window.__cfg.start + 20 * 60000); 1`);
        await click('[aria-label="Share at this moment"]'); await wait(200);
        const shared = await p.evaluate(`(() => ({ clip: window.__clip, act: window.__events.filter((e) => e[1] === 'share').pop() }))()`);
        assert.ok(shared.clip && shared.clip.includes('?t=' + new Date(START + 20 * MIN).toISOString()), `share copied the moment link (${shared.clip})`);
        assert.ok(shared.act, 'share reported as an action');

        // Moments: next/prev step marker to marker and disable at the ends (M40).
        await p.evaluate(`window.tl.setPosition(window.__cfg.start + 20 * 60000); 1`);
        assert.ok(await until(`!document.querySelector('[aria-label="Next moment"]').disabled`), 'next moment enabled');
        assert.strictEqual(await p.evaluate(`document.querySelector('[aria-label="Next moment"]').disabled`), false, 'next moment is available mid-stream');
        await click('[aria-label="Next moment"]');
        assert.ok(await until(`window.__events.filter((e) => e[0] === 'seek').pop()?.[1] === ${CLIP_AT}`), 'next moment seek lands');
        seek = await lastSeek();
        assert.strictEqual(seek[1], CLIP_AT, 'next moment lands on the clip marker');
        assert.ok(await p.evaluate(`window.__events.some((e) => e[0] === 'action' && e[1] === 'nextMoment')`), 'next moment reported');
        assert.strictEqual(await p.evaluate(`document.querySelector('[aria-label="Next moment"]').disabled`), true, 'no moment after the last one');
        await click('[aria-label="Previous moment"]');
        assert.ok(await until(`window.__events.filter((e) => e[0] === 'seek').pop()?.[1] === ${START + 9 * MIN}`), 'previous moment seek lands');
        seek = await lastSeek();
        assert.strictEqual(seek[1], START + 9 * MIN, 'previous moment lands on the chat peak');
        assert.ok(await p.evaluate(`window.__events.some((e) => e[0] === 'action' && e[1] === 'prevMoment')`), 'previous moment reported');

        // Playable stepping (re-check): in-gap markers pin to the gap edges, so Next from the near
        // edge skips the marker that would land where we already are; empty ranges disable both.
        await p.evaluate(`window.tl.setTimeline({ start: window.__cfg.start, ranges: [{ from: window.__cfg.start, to: window.__cfg.start + 18 * 60000, source: 'disk' }, { from: window.__cfg.start + 21 * 60000, to: window.__cfg.live, source: 'ram' }], liveEdge: window.__cfg.live, windowEnd: window.__cfg.end, markers: [{ at: window.__cfg.start + 19 * 60000, label: 'In the gap', kind: 'peak' }, { at: window.__cfg.start + 20 * 60000, label: 'Also in the gap', kind: 'peak' }, { at: window.__cfg.clipAt, label: 'Clip: the comeback', kind: 'clip' }] }); window.tl.setPosition(window.__cfg.start + 18 * 60000); 1`);
        assert.ok(await until(`!document.querySelector('[aria-label="Next moment"]').disabled`), 'next enabled after in-gap markers');
        assert.strictEqual(await p.evaluate(`document.querySelector('[aria-label="Next moment"]').disabled`), false, 'next is enabled when a later marker lands elsewhere');
        await click('[aria-label="Next moment"]');
        assert.ok(await until(`window.__events.filter((e) => e[0] === 'seek').pop()?.[1] === ${START + 21 * MIN}`), 'next seek past the in-gap marker');
        seek = await lastSeek();
        assert.strictEqual(seek[1], START + 21 * MIN, 'next skips the in-gap marker pinning to the current edge and lands on the next range');
        const emptyState = await p.evaluate(`(() => { const d = document.createElement('div'); document.body.appendChild(d);
            const before = window.__events.filter((e) => e[0] === 'action').length;
            window.__tl2 = OpenVibeTimeline.create(d, { timeline: { start: window.__cfg.start, ranges: [], liveEdge: window.__cfg.live, markers: [{ at: window.__cfg.start + 5 * 60000, label: 'Nowhere', kind: 'peak' }] }, onAction: (a) => window.__events.push(['action', a]) });
            const next = d.querySelector('[aria-label="Next moment"]'); const prev = d.querySelector('[aria-label="Previous moment"]');
            const res = { nextDisabled: next.disabled, prevDisabled: prev.disabled };
            next.click(); prev.click();
            res.actions = window.__events.filter((e) => e[0] === 'action').length - before;
            return res; })()`);
        assert.deepStrictEqual([emptyState.nextDisabled, emptyState.prevDisabled, emptyState.actions], [true, true, 0], 'empty ranges: moment buttons disabled and silent');

        // Keyboard: arrows step, End goes live.
        await p.evaluate(`window.tl.setPosition(window.__cfg.live - 60000); document.querySelector('.ovtl-track').focus(); 1`);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
        await wait(200);
        seek = await lastSeek();
        assert.strictEqual(seek[1], LIVE - 70000, 'ArrowLeft steps back ten seconds');
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
        await wait(200);
        seek = await lastSeek();
        assert.strictEqual(seek[1], LIVE, 'End goes to the live edge');

        // Targets and width.
        const sizes = await p.evaluate(`(() => ({ btn: Math.min(...[...document.querySelectorAll('.ovtl-btn')].map((b) => b.getBoundingClientRect().height)), w: document.documentElement.scrollWidth }))()`);
        assert.ok(sizes.btn >= 44, `every button is a 44px target (${sizes.btn}px)`);
        assert.strictEqual(sizes.w, 390, 'no sideways scroll at 390');

        // No thumbnail sprite: the preview shows the quiet glyph with the time, never an empty black box.
        const empty = await p.evaluate(`(() => {
            const host = document.createElement('div'); host.id = 'b'; host.style.marginTop = '60px'; document.body.appendChild(host);
            const tl2 = OpenVibeTimeline.create(host, { timeline: { start: window.__cfg.start, ranges: [{ from: window.__cfg.start, to: window.__cfg.live }], liveEdge: window.__cfg.live }, position: window.__cfg.live - 60000 });
            const tr = host.querySelector('.ovtl-track'); const r = tr.getBoundingClientRect();
            tr.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: r.x + r.width / 2, clientY: r.y + 4, bubbles: true }));
            return new Promise((res) => setTimeout(() => {
                const th = host.querySelector('.ovtl-thumb');
                res({ empty: th.classList.contains('is-empty'), glyph: !!th.querySelector('svg'), shown: host.querySelector('.ovtl-preview').classList.contains('is-show'), title: host.querySelector('.ovtl-preview-t b').textContent, tl2: !!tl2 });
            }, 300));
        })()`);
        assert.ok(empty.empty && empty.glyph && empty.shown, 'a thumb-less preview shows the glyph, not a black box');
        assert.match(empty.title, /^\d{2}:\d{2}:\d{2}$/, '…with the wall-clock time');

        console.log('ov-timeline-chrome: ranges/gaps/tail drawn, hover preview, drag/pin/snap, buttons, keyboard, 44px targets at 390');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
