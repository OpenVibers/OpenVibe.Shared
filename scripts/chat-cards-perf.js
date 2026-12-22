#!/usr/bin/env node
'use strict';
/**
 * Chat list performance probe (plan-chat-overhaul §3: "virtualised list, batched DOM writes, no
 * layout thrash; measured (long tasks, FPS) before/after"). This is the measuring half: it
 * drives the shared card renderer (OVChatCards.of/render/fold — the path the Chat/Live lists
 * render through) with a message burst in headless Chrome, then scrolls the list, reporting
 * the burst and the scroll as separate phases.
 *
 * - Burst: the append loop is timed on its own (appendMs). Its first presented frame is
 *   measured separately, by Element Timing on the burst's first row: paintMs is the render
 *   time of the frame that actually painted a card, and null when no card painted (a hidden
 *   list, no rows). Animation frames alone do not prove a paint.
 * - Scroll: the list is stepped to its end; a frame counts only when the list moved since the
 *   frame before it, so a list that cannot scroll reports 0 moved frames and 0 fps. Long-task
 *   records are drained (a task after the last frame, then takeRecords) before reporting, so
 *   the last frame's task is not lost.
 * - Traffic: Fetch interception is enabled on the browser itself before the page exists and
 *   stays on until Chrome is closed. Only the probe's own loopback origin passes; production
 *   avatars get a local 1px PNG; every other request, any scheme, fails as blocked. If
 *   interception cannot be enabled the probe throws instead of running.
 *
 * Messages, cards, folds and appends are counted separately (folds merge into the previous
 * row, so appends are the DOM rows created). What this does not exercise: the Chat/Live
 * lists' own append batching loops around the renderer — change those and probe them in their
 * repos. The pure summarizer and argument parser are exported for tests; the CLI prints the
 * before/after numbers.
 *
 *   node scripts/chat-cards-perf.js [--json] [--count 500] [--width 1280]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const LIMITS = { count: [1, 100000], width: [200, 4000] };

/** A whole number within LIMITS[name], or a RangeError naming the switch (5.5 messages is not a burst). */
function whole(name, value) {
    const [lo, hi] = LIMITS[name];
    if (!Number.isInteger(value) || value < lo || value > hi) throw new RangeError(`--${name} needs a whole number from ${lo} to ${hi} (got ${value})`);
    return value;
}

/** Pure: CLI arguments → { json, count, width }; a bad or missing value throws instead of falling back. */
function parseArgs(argv = []) {
    const out = { json: false, count: 500, width: 1280 };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--json') { out.json = true; continue; }
        const m = /^--(count|width)(?:=(.*))?$/.exec(a);
        if (!m) throw new RangeError(`unknown argument ${a}`);
        const raw = m[2] !== undefined ? m[2] : argv[++i];
        if (raw === undefined || !/^\d+$/.test(String(raw).trim())) throw new RangeError(`--${m[1]} needs a whole number from ${LIMITS[m[1]][0]} to ${LIMITS[m[1]][1]} (got ${raw})`);
        out[m[1]] = whole(m[1], Number(raw));
    }
    return out;
}

/**
 * Pure: one phase's frame timestamps (ms) + long-task durations (ms) → phase stats.
 * With `positions` (the list's scroll offset at each frame) only intervals that end in a moved
 * frame count, and movedFrames/movedPx say how much the list actually moved. FPS is the counted
 * intervals over their total time; the median of an even sample count is the mean of the two
 * middle values.
 */
function summarize({ frameTimes = [], positions = null, longtasks = [] } = {}) {
    const diffs = [];
    let movedPx = 0;
    for (let i = 1; i < frameTimes.length; i++) {
        const d = frameTimes[i] - frameTimes[i - 1];
        if (!Number.isFinite(d) || d <= 0) continue;
        if (positions) {
            const dy = Math.abs(positions[i] - positions[i - 1]);
            if (!(dy > 0)) continue;
            movedPx += dy;
        }
        diffs.push(d);
    }
    const spanMs = diffs.reduce((s, d) => s + d, 0);
    diffs.sort((a, b) => a - b);
    const n = diffs.length;
    const median = !n ? null : n % 2 ? diffs[(n - 1) / 2] : (diffs[n / 2 - 1] + diffs[n / 2]) / 2;
    const out = {
        frames: frameTimes.length,
        fps: spanMs > 0 ? Math.round((n / (spanMs / 1000)) * 10) / 10 : 0,
        frameMedianMs: median == null ? null : Math.round(median * 10) / 10,
        longestFrameMs: n ? Math.round(diffs[n - 1] * 10) / 10 : null,
        longTasks: longtasks.length,
        longestTaskMs: longtasks.length ? Math.round(Math.max(...longtasks) * 10) / 10 : 0,
    };
    if (positions) { out.movedFrames = n; out.movedPx = Math.round(movedPx); }
    return out;
}

const PAGE = (pageScript) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;font:14px system-ui}#list{max-height:600px;overflow-y:auto}</style>
<ul id="list"></ul><script src="/ov-chat-cards.js"></script>
<script>
window.__run = async (count) => {
    const C = window.OVChatCards, list = document.getElementById('list');
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const frames = [], ys = [], tasks = [];
    const takeTasks = (entries) => { for (const e of entries) tasks.push({ start: e.startTime, duration: e.duration }); };
    let longtasks = null;
    try { longtasks = new PerformanceObserver((l) => takeTasks(l.getEntries())); longtasks.observe({ entryTypes: ['longtask'] }); } catch { longtasks = null; }
    let raf = 0, stop = false;
    const tick = (t) => { frames.push(t); ys.push(list.scrollTop); if (!stop) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    const t0 = performance.now();
    let messages = 0, cards = 0, folds = 0, appends = 0, first = null;
    for (let i = 0; i < count; i++) {
        const m = i % 5 === 4
            ? { id: i, message_type: 'system', message: '\\u{1F680} ' + (i % 7 + 1) + ' updates shipped: probe ' + i, timestamp: '2026-12-20T04:00:00Z' }
            : { id: i, message_type: 'system', username: 'OpenVibe.Live', message: '\\u{1F534} Streamer' + i + ' is live. Share the stream: https://openvibe.live/@s' + i, metadata: JSON.stringify({ kind: 'live_link', url: 'https://openvibe.live/@s' + i, name: 'Streamer' + i, username: 's' + i, streamer_subject: 'usr_0123456789ABCDEFGHJKMNPQRS' }), timestamp: '2026-12-20T04:00:00Z' };
        messages++;
        const c = C.of(m);
        if (!c) continue;
        cards++;
        if (C.fold(list.lastElementChild, c)) folds++;
        else { const row = C.render(c); list.append(row); appends++; if (!first) first = row; }
    }
    const appendMs = performance.now() - t0;
    // First presented frame with a card in it, measured apart from the append (round 4 on #942):
    // Element Timing reports the render time of the frame that painted the burst's first row
    // (its text; images are left out, a cross-origin image reports no render time). Nothing
    // painted (hidden list, no rows) → no entry → paintMs null, never a frame count. The first
    // row is the paint witness: Chrome does not report a paint made at opacity 0, which is
    // where the cards' entry animation starts, so that one row skips the animation; every
    // other row renders and animates as in production, in the same paint.
    let paintT = null;
    if (first) {
        const seen = [];
        let painted = null;
        try {
            painted = new PerformanceObserver((l) => seen.push(...l.getEntries()));
            painted.observe({ type: 'element', buffered: true });
            first.style.animation = 'none';
            for (const el of [first, ...first.querySelectorAll('*')]) if (el.tagName !== 'IMG') el.setAttribute('elementtiming', 'ovcc-burst');
        } catch { painted = null; }
        for (let i = 0; painted && i < 60; i++) {
            seen.push(...painted.takeRecords());
            const times = seen.filter((e) => e.identifier === 'ovcc-burst' && e.renderTime > 0).map((e) => e.renderTime);
            if (times.length) { paintT = Math.min(...times); break; }
            await frame();
        }
        if (painted) painted.disconnect();
    }
    const burstEnd = paintT == null ? performance.now() : paintT;
    // Active scroll only: settle idle frames unrecorded, then step through the list. A frame
    // counts as scrolling only when the list moved since the frame before (summarize), so a
    // list that cannot scroll reports no active frames rather than the display's refresh rate.
    await new Promise((r) => setTimeout(r, 300));
    frames.length = 0; ys.length = 0;
    await frame(); // the baseline frame, at the starting offset
    const jumpT = performance.now();
    const maxY = Math.max(0, list.scrollHeight - list.clientHeight);
    for (let i = 1; i <= 10; i++) {
        list.scrollTop = Math.round((maxY * i) / 10);
        await frame();
    }
    await frame();
    stop = true; cancelAnimationFrame(raf);
    // Drain (round 4 on #942): a long task is recorded when it ends, after the frame that ran
    // it; a task after the last frame lets it finish, takeRecords collects what the observer
    // has not delivered yet.
    await new Promise((r) => setTimeout(r, 0));
    if (longtasks) { takeTasks(longtasks.takeRecords()); longtasks.disconnect(); }
    const avatarsLoaded = [...list.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length;
    return { t0, burstEnd, paintT, scrollFrames: [...frames], scrollYs: [...ys], jumpT, tasks, appendMs, messages, cards, folds, appends, rows: list.children.length, avatarsLoaded };
};
</script>${pageScript ? `\n<script>${String(pageScript).replace(/<\//g, '<\\/')}</script>` : ''}`;

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const isAvatar = (u) => u.protocol === 'https:' && u.host === 'openvibe.network' && u.pathname.startsWith('/avatar/');

/**
 * Runs the probe. `pageScript` (off unless given) is fixture code the tests run in the probe
 * page after the probe's own script; the CLI never sets it.
 */
async function probe({ count = 500, width = 1280, pageScript = '' } = {}) {
    whole('count', count);
    whole('width', width);
    const serveCss = require('../test/helpers/serve-css');
    const h = require('../browser-harness');
    if (!h.findChrome()) throw new Error('no Chrome found (set CHROME_BIN)');
    const html = PAGE(pageScript);
    const server = http.createServer((req, res) => {
        if (serveCss(req, res)) return;
        const u = new URL(req.url, 'http://x');
        // connect-src 'self': WebSockets never reach Fetch interception, so the page may open
        // none beyond its own origin (which serves none).
        if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "connect-src 'self'" }); return res.end(html); }
        const name = u.pathname.slice(1);
        if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
        res.writeHead(404); return res.end();
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-perf-'));
    const traffic = { local: 0, avatars: 0, blocked: 0, blockedUrls: [] };
    let browser = null, raw;
    try {
        // External traffic fails closed for the browser's whole life (round 4 on #942): no host
        // name resolves (only the loopback address the page is served from is reachable), and
        // the browser-level Fetch guard is on before any page exists, sees every http(s) request
        // of every target, and is never disabled — it ends with the Chrome process in `finally`.
        // A request it does not answer stays paused, so nothing passes by default.
        browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const b = browser;
        b.on(undefined, 'Fetch.requestPaused', (ev) => {
            let u = null;
            try { u = new URL((ev.request && ev.request.url) || ''); } catch { /* unparsable → blocked */ }
            let answer;
            if (u && u.origin === origin) {
                traffic.local++;
                answer = b.send('Fetch.continueRequest', { requestId: ev.requestId });
            } else if (u && isAvatar(u)) {
                traffic.avatars++;
                answer = b.send('Fetch.fulfillRequest', { requestId: ev.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: PNG });
            } else {
                traffic.blocked++;
                if (traffic.blockedUrls.length < 10) traffic.blockedUrls.push(u ? u.origin + u.pathname : '(unparsable)');
                answer = b.send('Fetch.failRequest', { requestId: ev.requestId, errorReason: 'BlockedByClient' });
            }
            answer.catch(() => { /* the page or browser went away; an unanswered request never leaves */ });
        });
        await b.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); // throws = fail closed
        const p = await h.openPage(b, await b.newContext(), { width, height: 800 });
        await p.goto(`${origin}/`, { maxMs: 8000 });
        await p.send('Page.bringToFront').catch(() => {});
        await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
        await p.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
        raw = await p.evaluate(`window.__run(${count})`);
    } finally {
        if (browser) await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    const burst = summarize({
        frameTimes: raw.paintT == null ? [] : [raw.t0, raw.paintT],
        longtasks: raw.tasks.filter((t) => t.start < raw.burstEnd).map((t) => t.duration),
    });
    const scroll = summarize({ frameTimes: raw.scrollFrames, positions: raw.scrollYs, longtasks: raw.tasks.filter((t) => t.start >= raw.jumpT).map((t) => t.duration) });
    return {
        messages: raw.messages, cards: raw.cards, folds: raw.folds, appends: raw.appends, rows: raw.rows,
        avatars: traffic.avatars, avatarsLoaded: raw.avatarsLoaded, externalBlocked: traffic.blocked, blockedUrls: traffic.blockedUrls,
        appendMs: Math.round(raw.appendMs), paintMs: raw.paintT == null ? null : Math.round(raw.paintT - raw.t0),
        burst, scroll,
        // Top-level mirrors the scroll phase (the steady-state list) for quick reads.
        frames: scroll.movedFrames, fps: scroll.fps, frameMedianMs: scroll.frameMedianMs, longestFrameMs: scroll.longestFrameMs,
        longTasks: burst.longTasks + scroll.longTasks, longestTaskMs: Math.max(burst.longestTaskMs, scroll.longestTaskMs),
    };
}

function line(r) {
    const paint = r.paintMs == null ? 'no card painted' : `first card painted at ${r.paintMs}ms (burst longest frame ${r.burst.longestFrameMs}ms)`;
    const scroll = r.scroll.movedFrames ? `active scroll ${r.scroll.fps} fps over ${r.scroll.movedFrames} moved frames, ${r.scroll.movedPx}px (median ${r.scroll.frameMedianMs}ms, longest ${r.scroll.longestFrameMs}ms)` : 'the list did not move (no active scroll frames)';
    return `chat-cards perf: ${r.messages} messages -> ${r.cards} cards (${r.folds} folds, ${r.appends} appends = ${r.rows} rows); append ${r.appendMs}ms, ${paint}, ${r.burst.longTasks} burst long tasks longest ${r.burst.longestTaskMs}ms; ${scroll}, ${r.scroll.longTasks} long tasks longest ${r.scroll.longestTaskMs}ms; ${r.avatars} local avatars (${r.avatarsLoaded} loaded), ${r.externalBlocked} external blocked`;
}

if (require.main === module) {
    let opts;
    try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
    probe({ count: opts.count, width: opts.width })
        .then((r) => console.log(opts.json ? JSON.stringify(r, null, 1) : line(r)))
        .catch((e) => { console.error(e); process.exit(1); });
} else {
    module.exports = { summarize, parseArgs, probe };
}
