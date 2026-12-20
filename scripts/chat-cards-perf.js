#!/usr/bin/env node
'use strict';
/**
 * Chat list performance probe (plan-chat-overhaul §3: "virtualised list, batched DOM writes, no
 * layout thrash; measured (long tasks, FPS) before/after"). This is the measuring half: it
 * drives the shared card renderer (OVChatCards.of/render/fold — the path the Chat/Live lists
 * render through) with a message burst in headless Chrome, then scrolls the list, reporting
 * the burst and the scroll as separate phases. The burst is synchronous, so no animation
 * frame can land inside it: burst start and its first presented frame are recorded as frame
 * markers (append time alone understates it — layout/paint follow), which puts the whole
 * stall into the longest-frame math instead of omitting it; the scroll sample steps through
 * the list so its frames are active scrolling, not idle settle. Card avatars are served
 * from a local 1px PNG via Fetch interception and all other https is refused — if
 * interception cannot be enabled the probe fails closed. Messages, cards, folds
 * and appends are counted separately (folds merge into the previous row, so appends are
 * the DOM rows created). What this does not exercise: the Chat/Live lists' own append
 * batching loops around the renderer — change those and probe them in their repos. The
 * pure summarizer is exported for tests; the CLI prints the before/after numbers.
 *
 *   node scripts/chat-cards-perf.js [--json] [--count 500] [--width 1280]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');

/**
 * Pure: one phase's frame timestamps (ms) + long-task durations (ms) → phase stats.
 * FPS counts intervals (frames − 1) over the span; the median of an even sample count is
 * the mean of the two middle values.
 */
function summarize({ frameTimes = [], longtasks = [] } = {}) {
    const diffs = [];
    for (let i = 1; i < frameTimes.length; i++) {
        const d = frameTimes[i] - frameTimes[i - 1];
        if (Number.isFinite(d) && d > 0) diffs.push(d);
    }
    diffs.sort((a, b) => a - b);
    const spanSec = frameTimes.length > 1 ? (frameTimes[frameTimes.length - 1] - frameTimes[0]) / 1000 : 0;
    const n = diffs.length;
    const median = !n ? null : n % 2 ? diffs[(n - 1) / 2] : (diffs[n / 2 - 1] + diffs[n / 2]) / 2;
    return {
        frames: frameTimes.length,
        fps: spanSec > 0 ? Math.round(((frameTimes.length - 1) / spanSec) * 10) / 10 : 0,
        frameMedianMs: median == null ? null : Math.round(median * 10) / 10,
        longestFrameMs: n ? Math.round(diffs[n - 1] * 10) / 10 : null,
        longTasks: longtasks.length,
        longestTaskMs: longtasks.length ? Math.round(Math.max(...longtasks) * 10) / 10 : 0,
    };
}

const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;font:14px system-ui}#list{max-height:600px;overflow-y:auto}</style>
<ul id="list"></ul><script src="/ov-chat-cards.js"></script>
<script>
window.__run = async (count) => {
    const C = window.OVChatCards, list = document.getElementById('list');
    const frames = [], tasks = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) tasks.push({ start: e.startTime, duration: e.duration }); }).observe({ entryTypes: ['longtask'] }); } catch {}
    let raf = 0, stop = false;
    const tick = (t) => { frames.push(t); if (!stop) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    // Burst markers: the burst below is synchronous, so no rAF can land inside it — without
    // explicit markers the stall would be missing from the frame series entirely.
    const t0 = performance.now();
    let cards = 0, folds = 0, appends = 0;
    for (let i = 0; i < count; i++) {
        const m = i % 5 === 4
            ? { id: i, message_type: 'system', message: '\\u{1F680} ' + (i % 7 + 1) + ' updates shipped: probe ' + i, timestamp: '2026-12-20T04:00:00Z' }
            : { id: i, message_type: 'system', username: 'OpenVibe.Live', message: '\\u{1F534} Streamer' + i + ' is live. Share the stream: https://openvibe.live/@s' + i, metadata: JSON.stringify({ kind: 'live_link', url: 'https://openvibe.live/@s' + i, name: 'Streamer' + i, username: 's' + i, streamer_subject: 'usr_0123456789ABCDEFGHJKMNPQRS' }), timestamp: '2026-12-20T04:00:00Z' };
        const c = C.of(m);
        if (!c) continue;
        cards++;
        if (C.fold(list.lastElementChild, c)) folds++;
        else { list.append(C.render(c)); appends++; }
    }
    const appendMs = performance.now() - t0;
    // Through first paint (round on #942): the synchronous append time alone understates the
    // burst — layout and paint of the new rows land in the next frames. The second rAF's
    // timestamp is the first frame presented with the burst's rows in it.
    const paintT = await new Promise((res) => requestAnimationFrame((t1) => requestAnimationFrame((t2) => res(t2))));
    const paintMs = paintT - t0;
    // Active scroll only (round on #942): settle idle frames unrecorded, then step through
    // the list so the recorded frames are frames spent scrolling, not waiting.
    await new Promise((r) => setTimeout(r, 300));
    frames.length = 0;
    const jumpT = performance.now();
    const maxY = Math.max(0, list.scrollHeight - list.clientHeight);
    for (let i = 1; i <= 10; i++) {
        list.scrollTop = Math.round((maxY * i) / 10);
        await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => requestAnimationFrame(r));
    stop = true; cancelAnimationFrame(raf);
    return { burstFrames: [t0, paintT], scrollFrames: [...frames], jumpT, tasks, appendMs, paintMs, messages: count, cards, folds, appends, rows: list.children.length };
};
</script>`;

async function probe({ count = 500, width = 1280 } = {}) {
    const serveCss = require('../test/helpers/serve-css');
    const h = require('../browser-harness');
    if (!h.findChrome()) throw new Error('no Chrome found (set CHROME_BIN)');
    const server = http.createServer((req, res) => {
        if (serveCss(req, res)) return;
        const u = new URL(req.url, 'http://x');
        if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
        const name = u.pathname.slice(1);
        if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
        res.writeHead(404); return res.end();
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-perf-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await p.send('Page.bringToFront').catch(() => {});
        await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
        await p.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
        // Avatars are served locally and external traffic fails closed (round on #942): every
        // https request is intercepted at Fetch — production avatars get a local 1px PNG, any
        // other https gets a 404 — and if interception cannot be enabled the probe throws
        // instead of continuing against production. (The page itself is loopback http.)
        let avatars = 0, externalBlocked = 0;
        const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        const onPaused = async (ev) => {
            const url = (ev.request && ev.request.url) || '';
            try {
                if (url.startsWith('https://openvibe.network/avatar/')) {
                    avatars++;
                    await p.send('Fetch.fulfillRequest', { requestId: ev.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: PNG });
                } else {
                    externalBlocked++;
                    await p.send('Fetch.fulfillRequest', { requestId: ev.requestId, responseCode: 404, body: '' });
                }
            } catch { /* the request was already answered or the page moved on */ }
        };
        p.on('Fetch.requestPaused', onPaused);
        await p.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }); // throws = fail closed
        let raw;
        try {
            raw = await p.evaluate(`window.__run(${Number(count) || 500})`);
        } finally {
            await p.send('Fetch.disable').catch(() => {});
            if (typeof p.off === 'function') p.off('Fetch.requestPaused', onPaused);
        }
        const paintT = raw.burstFrames[raw.burstFrames.length - 1];
        const burst = summarize({ frameTimes: raw.burstFrames, longtasks: raw.tasks.filter((t) => t.start < paintT).map((t) => t.duration) });
        const scroll = summarize({ frameTimes: raw.scrollFrames, longtasks: raw.tasks.filter((t) => t.start >= raw.jumpT).map((t) => t.duration) });
        return {
            messages: raw.messages, cards: raw.cards, folds: raw.folds, appends: raw.appends, rows: raw.rows,
            avatars, externalBlocked,
            appendMs: Math.round(raw.appendMs), paintMs: Math.round(raw.paintMs),
            burst, scroll,
            // Top-level mirrors the scroll phase (the steady-state list) for quick reads.
            frames: scroll.frames, fps: scroll.fps, frameMedianMs: scroll.frameMedianMs, longestFrameMs: scroll.longestFrameMs,
            longTasks: burst.longTasks + scroll.longTasks, longestTaskMs: Math.max(burst.longestTaskMs, scroll.longestTaskMs),
        };
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const at = (flag) => { const i = args.indexOf(flag); return i >= 0 ? Number(args[i + 1]) : null; };
    probe({ count: at('--count') || 500, width: at('--width') || 1280 })
        .then((r) => {
            if (args.includes('--json')) console.log(JSON.stringify(r, null, 1));
            else console.log(`chat-cards perf: ${r.messages} messages -> ${r.cards} cards (${r.folds} folds, ${r.appends} appends = ${r.rows} rows); append ${r.appendMs}ms, through first paint ${r.paintMs}ms (burst longest frame ${r.burst.longestFrameMs}ms, ${r.burst.longTasks} long tasks longest ${r.burst.longestTaskMs}ms); active scroll ${r.scroll.fps} fps (median ${r.scroll.frameMedianMs}ms, longest ${r.scroll.longestFrameMs}ms), ${r.scroll.longTasks} long tasks longest ${r.scroll.longestTaskMs}ms; ${r.avatars} local avatars, ${r.externalBlocked} external blocked`);
        })
        .catch((e) => { console.error(e); process.exit(1); });
} else {
    module.exports = { summarize, probe };
}
