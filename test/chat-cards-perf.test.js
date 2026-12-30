'use strict';
/**
 * Chat list performance probe (plan-chat-overhaul §3): the summarizer math is pinned exactly
 * (frame median/longest, fps, moved frames, long-task roll-up) and the CLI takes whole counts
 * only. The browser half drives the real OVChatCards.of/render/fold append path three times:
 * a 500-message burst (the before/after numbers the virtualisation work will use); a hidden
 * list that cannot scroll (no paint, no active scroll may be reported); and a phone-width run
 * whose page sends traffic before navigation, during the run and after it, while a fixture
 * stalls the last scroll frame (the guard must refuse all of it until Chrome is gone, and the
 * stall must be in the long-task numbers).
 */
const assert = require('assert');
const http = require('http');
const { summarize, parseArgs, probe } = require('../scripts/chat-cards-perf');
const h = require('../browser-harness');

// Diffs [16,16,16,32,16]; fps counts intervals: 5 intervals / 0.096s = 52.1 (review round #942).
assert.deepStrictEqual(
    summarize({ frameTimes: [0, 16, 32, 48, 80, 96], longtasks: [60, 120.25] }),
    { frames: 6, fps: 52.1, frameMedianMs: 16, longestFrameMs: 32, longTasks: 2, longestTaskMs: 120.3 },
    'median/longest/fps/longtask math');
assert.deepStrictEqual(summarize({}), { frames: 0, fps: 0, frameMedianMs: null, longestFrameMs: null, longTasks: 0, longestTaskMs: 0 }, 'empty run reads as zeros, not NaN');
assert.strictEqual(summarize({ frameTimes: [100] }).fps, 0, 'a single frame has no fps');
// Even-count median is the mean of the two middle samples: diffs [10,100] -> 55.
assert.deepStrictEqual(summarize({ frameTimes: [0, 10, 110] }),
    { frames: 3, fps: 18.2, frameMedianMs: 55, longestFrameMs: 100, longTasks: 0, longestTaskMs: 0 },
    'even median averages the middle samples');
// Round 4 on #942: with scroll offsets, only frames where the list moved count. A stationary
// list at 60 Hz is 0 active fps, not 60.
assert.deepStrictEqual(summarize({ frameTimes: [0, 16.7, 33.4, 50.1], positions: [0, 0, 0, 0] }),
    { frames: 4, fps: 0, frameMedianMs: null, longestFrameMs: null, longTasks: 0, longestTaskMs: 0, movedFrames: 0, movedPx: 0 },
    'a stationary list has no active scroll frames');
// Moves 0→100 (16 ms) and 100→250 (16 ms); the two still intervals (16 ms, 40 ms) are left out: 2 / 0.032 s.
assert.deepStrictEqual(summarize({ frameTimes: [0, 16, 32, 48, 88], positions: [0, 100, 100, 250, 250] }),
    { frames: 5, fps: 62.5, frameMedianMs: 16, longestFrameMs: 16, longTasks: 0, longestTaskMs: 0, movedFrames: 2, movedPx: 250 },
    'only moved frames count toward scroll fps');

// Round 4 on #942: whole counts only; a bad value is an error, never a silent default.
assert.deepStrictEqual(parseArgs([]), { json: false, count: 500, width: 1280 }, 'defaults');
assert.deepStrictEqual(parseArgs(['--json', '--count', '300', '--width=390']), { json: true, count: 300, width: 390 }, 'both spellings');
for (const bad of [['--count', '5.5'], ['--count=5.5'], ['--count', '0'], ['--count', 'abc'], ['--count'], ['--count', '-3'], ['--count', '1e3'], ['--width', '390.5'], ['--width', '10'], ['--colour', 'red']]) {
    assert.throws(() => parseArgs(bad), RangeError, `rejected: ${bad.join(' ')}`);
}

const SKIP = process.env.OV_SKIP_BROWSER === '1' || !h.findChrome();

(async () => {
    // probe() checks its own input before it starts anything (the CLI is not its only caller).
    await assert.rejects(probe({ count: 5.5 }), /--count needs a whole number/, '5.5 messages is not a burst');
    await assert.rejects(probe({ width: 390.5 }), /--width needs a whole number/, 'a fractional width is refused');
    if (SKIP) {
        if (process.env.OV_REQUIRE_BROWSER === '1' || process.env.OV_REQUIRE_CHROME === '1') { console.error('chat-cards-perf: Chrome required (OV_REQUIRE_BROWSER/OV_REQUIRE_CHROME=1) but none found — failing instead of skipping'); process.exit(1); }
        console.log('chat-cards-perf: skipped (browser half; no Chrome)');
        process.exit(0);
    }
    const t0 = Date.now();

    // 1. The real burst at desktop width.
    const r = await probe({ count: 500, width: 1280 });
    assert.strictEqual(r.messages, 500, 'every fixture message counted');
    assert.ok(r.cards > 100, `cards rendered through the real path (${r.cards})`);
    assert.strictEqual(r.folds + r.appends, r.cards, `folds + appends account for every card (${r.folds}+${r.appends} vs ${r.cards})`);
    assert.strictEqual(r.appends, r.rows, `appends are the DOM rows (${r.appends} appends, ${r.rows} rows)`);
    assert.ok(Number.isFinite(r.paintMs), `a presented frame with a card in it was measured (${r.paintMs})`);
    assert.ok(r.paintMs >= r.appendMs, `burst measured through first paint, not just synchronous append (paint ${r.paintMs}ms vs append ${r.appendMs}ms)`);
    assert.ok(r.burst.longestFrameMs >= Math.round(r.paintMs * 0.9), `burst stall incl. paint is in the frame math (longest ${r.burst.longestFrameMs}ms vs paint ${r.paintMs}ms)`);
    assert.ok(r.scroll.movedFrames >= 3 && r.scroll.movedPx > 0, `active-scroll frames are frames that moved (${r.scroll.movedFrames} frames, ${r.scroll.movedPx}px)`);
    assert.ok(r.scroll.fps > 0, `scroll fps derived (${r.scroll.fps})`);
    assert.ok(r.avatars > 0 && r.avatarsLoaded > 0, `avatars answered locally and drawn (${r.avatars} requests, ${r.avatarsLoaded} loaded)`);
    assert.strictEqual(r.externalBlocked, 0, `the probe page itself sends no other external traffic (${r.blockedUrls.join(', ')})`);

    // 2. Round 4 on #942: a list that paints no card and cannot move. Rows are appended, but
    // nothing is visible and nothing scrolls: no first paint, no active scroll fps.
    const still = await probe({ count: 50, width: 1280, pageScript: "document.head.append(Object.assign(document.createElement('style'), { textContent: '#list{visibility:hidden;max-height:none}' }));" });
    assert.ok(still.appends > 0, `rows were appended (${still.appends})`);
    assert.strictEqual(still.paintMs, null, `no card painted, so no first paint (${still.paintMs})`);
    assert.strictEqual(still.burst.longestFrameMs, null, 'no painted frame, no burst frame');
    assert.strictEqual(still.scroll.movedFrames, 0, `a stationary list has no moved frames (${still.scroll.movedFrames})`);
    assert.strictEqual(still.scroll.fps, 0, `a stationary list reports 0 active fps (${still.scroll.fps})`);
    assert.strictEqual(still.fps, 0, 'the top-level mirror too');

    // 3. Round 4 on #942: traffic before navigation, during and after the run, at phone width.
    // A loopback sentinel on another origin stands in for the outside world; it must see no
    // connection at all. A fixture also stalls the frame after the list reached its end (the
    // frame the old probe returned in), and that long task must be reported.
    const seen = [];
    const sentinel = http.createServer((req, res) => { seen.push(req.url); res.end(); });
    sentinel.on('connection', () => seen.push('connection'));
    sentinel.on('upgrade', (req, sock) => { seen.push(`upgrade ${req.url}`); sock.destroy(); });
    await new Promise((ok) => sentinel.listen(0, '127.0.0.1', ok));
    const out = `localhost:${sentinel.address().port}`;
    let t;
    try {
        t = await probe({ count: 100, width: 390, pageScript: `
            new Image().src = 'http://${out}/early-http.png';
            new Image().src = 'https://${out}/early-https.png';
            try { new WebSocket('ws://${out}/early-ws'); } catch {}
            const run = window.__run;
            window.__run = async (n) => {
                const r = await run(n);
                const late = () => { new Image().src = 'http://${out}/late.png?' + Math.random(); };
                late(); setInterval(late, 1);
                return r;
            };
            let atEnd = 0;
            const stall = () => {
                const l = document.getElementById('list');
                if (l.scrollTop > 0 && l.scrollTop >= l.scrollHeight - l.clientHeight - 1 && ++atEnd === 2) { const end = performance.now() + 120; while (performance.now() < end); }
                requestAnimationFrame(stall);
            };
            requestAnimationFrame(stall);` });
    } finally {
        sentinel.close();
    }
    assert.deepStrictEqual(seen, [], `nothing reached the outside before navigation, during the run or in teardown (${seen.join(', ')})`);
    for (const u of [`http://${out}/early-http.png`, `https://${out}/early-https.png`]) {
        assert.ok(t.blockedUrls.includes(u), `${u} was refused by the guard (${t.blockedUrls.join(', ')})`);
    }
    assert.ok(t.avatars > 0 && t.avatarsLoaded > 0, `avatars still answered locally beside the refusals (${t.avatars} requests, ${t.avatarsLoaded} loaded)`);
    assert.ok(t.scroll.movedFrames >= 3, `the phone list scrolled (${t.scroll.movedFrames} moved frames)`);
    assert.ok(t.scroll.longestTaskMs >= 100, `the final scroll frame's 120 ms task is drained into the report (${t.scroll.longTasks} long tasks, longest ${t.scroll.longestTaskMs}ms)`);

    assert.ok(Date.now() - t0 < 80000, 'probe runs complete promptly');
    console.log(`chat-cards-perf: ${r.messages} messages -> ${r.cards} cards (${r.folds} folds + ${r.appends} appends = ${r.rows} rows); append ${r.appendMs}ms, first card painted ${r.paintMs}ms; active scroll ${r.scroll.fps} fps over ${r.scroll.movedFrames} moved frames, ${r.longTasks} long tasks (longest ${r.longestTaskMs}ms); ${r.avatars} local avatars; hidden list: no paint, 0 fps; guard: ${t.externalBlocked} refused, sentinel untouched, final task ${t.scroll.longestTaskMs}ms: passed`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
