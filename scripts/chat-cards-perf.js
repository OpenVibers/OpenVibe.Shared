#!/usr/bin/env node
'use strict';
/**
 * Chat list performance probe (plan-chat-overhaul §3: "virtualised list, batched DOM writes, no
 * layout thrash; measured (long tasks, FPS) before/after"). This is the measuring half: it
 * drives the shared card renderer (OVChatCards.of/render/fold — the path Chat's Global and
 * Live's stream chat append through) with a 500-message burst in headless Chrome, then scrolls
 * the list, recording frame times and long tasks throughout. The pure summarizer is exported
 * for tests; the CLI prints the numbers a before/after comparison needs.
 *
 *   node scripts/chat-cards-perf.js [--json] [--count 500] [--width 1280]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');

/** Pure: frame timestamps (ms) + long-task durations (ms) + burst append time → the report. */
function summarize({ frameTimes = [], longtasks = [], appendMs = 0 } = {}) {
    const diffs = [];
    for (let i = 1; i < frameTimes.length; i++) {
        const d = frameTimes[i] - frameTimes[i - 1];
        if (Number.isFinite(d) && d > 0) diffs.push(d);
    }
    diffs.sort((a, b) => a - b);
    const spanSec = frameTimes.length > 1 ? (frameTimes[frameTimes.length - 1] - frameTimes[0]) / 1000 : 0;
    const median = diffs.length ? diffs[Math.floor(diffs.length / 2)] : null;
    return {
        frames: frameTimes.length,
        fps: spanSec > 0 ? Math.round((frameTimes.length / spanSec) * 10) / 10 : 0,
        frameMedianMs: median == null ? null : Math.round(median * 10) / 10,
        longestFrameMs: diffs.length ? Math.round(diffs[diffs.length - 1] * 10) / 10 : null,
        longTasks: longtasks.length,
        longestTaskMs: longtasks.length ? Math.round(Math.max(...longtasks) * 10) / 10 : 0,
        appendMs: Math.round(appendMs),
    };
}

const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;font:14px system-ui}#list{max-height:600px;overflow-y:auto}</style>
<ul id="list"></ul><script src="/ov-chat-cards.js"></script>
<script>
window.__run = async (count) => {
    const C = window.OVChatCards, list = document.getElementById('list');
    const frames = [], tasks = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) tasks.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch {}
    let raf = 0, stop = false;
    const tick = (t) => { frames.push(t); if (!stop) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    const t0 = performance.now();
    let cards = 0;
    for (let i = 0; i < count; i++) {
        const m = i % 5 === 4
            ? { id: i, message_type: 'system', message: '\\u{1F680} ' + (i % 7 + 1) + ' updates shipped: probe ' + i, timestamp: '2026-12-20T04:00:00Z' }
            : { id: i, message_type: 'system', username: 'OpenVibe.Live', message: '\\u{1F534} Streamer' + i + ' is live. Share the stream: https://openvibe.live/@s' + i, metadata: JSON.stringify({ kind: 'live_link', url: 'https://openvibe.live/@s' + i, name: 'Streamer' + i, username: 's' + i, streamer_subject: 'usr_0123456789ABCDEFGHJKMNPQRS' }), timestamp: '2026-12-20T04:00:00Z' };
        const c = C.of(m);
        if (!c) continue;
        cards++;
        if (!C.fold(list.lastElementChild, c)) list.append(C.render(c));
    }
    const appendMs = performance.now() - t0;
    list.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 700));
    list.scrollTop = list.scrollHeight;
    await new Promise((r) => setTimeout(r, 700));
    stop = true; cancelAnimationFrame(raf);
    return { frames, longtasks: tasks, appendMs, cards };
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
        const raw = await p.evaluate(`window.__run(${Number(count) || 500})`);
        return { ...summarize({ frameTimes: raw.frames, longtasks: raw.longtasks, appendMs: raw.appendMs }), cards: raw.cards, count: Number(count) || 500 };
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
            else console.log(`chat-cards perf: ${r.cards} cards appended in ${r.appendMs}ms; ${r.fps} fps (median frame ${r.frameMedianMs}ms, longest ${r.longestFrameMs}ms); ${r.longTasks} long tasks (longest ${r.longestTaskMs}ms) over ${r.frames} frames`);
        })
        .catch((e) => { console.error(e); process.exit(1); });
} else {
    module.exports = { summarize, probe };
}
