'use strict';
/**
 * Chat list performance probe (plan-chat-overhaul §3): the summarizer math is pinned exactly
 * (frame median/longest, fps, long-task roll-up); the browser half drives the real
 * OVChatCards.of/render/fold append path with a 500-message burst and asserts the probe
 * completes with frames recorded — the before/after numbers the virtualisation work will use.
 */
const assert = require('assert');
const { summarize, probe } = require('../scripts/chat-cards-perf');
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

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1' || process.env.OV_REQUIRE_CHROME === '1') { console.error('chat-cards-perf: Chrome required (OV_REQUIRE_BROWSER/OV_REQUIRE_CHROME=1) but none found — failing instead of skipping'); process.exit(1); }
    console.log('chat-cards-perf: skipped (no Chrome)');
    process.exit(0);
}

(async () => {
    const t0 = Date.now();
    const r = await probe({ count: 500, width: 1280 });
    assert.strictEqual(r.messages, 500, 'every fixture message counted');
    assert.ok(r.cards > 100, `cards rendered through the real path (${r.cards})`);
    assert.strictEqual(r.folds + r.appends, r.cards, `folds + appends account for every card (${r.folds}+${r.appends} vs ${r.cards})`);
    assert.strictEqual(r.appends, r.rows, `appends are the DOM rows (${r.appends} appends, ${r.rows} rows)`);
    assert.ok(r.burst.longestFrameMs >= Math.max(1, Math.round(r.appendMs * 0.5)), `burst stall is in the frame math (longest ${r.burst.longestFrameMs}ms vs append ${r.appendMs}ms)`);
    assert.ok(r.scroll.frames >= 3, `scroll frames recorded (${r.scroll.frames})`);
    assert.ok(r.scroll.fps > 0, `scroll fps derived (${r.scroll.fps})`);
    assert.ok(r.appendMs < 30000 && Date.now() - t0 < 60000, `probe completes promptly (append ${r.appendMs}ms)`);
    console.log(`chat-cards-perf: ${r.messages} messages -> ${r.cards} cards (${r.folds} folds + ${r.appends} appends = ${r.rows} rows) in ${r.appendMs}ms; burst longest ${r.burst.longestFrameMs}ms; scroll ${r.scroll.fps} fps, ${r.longTasks} long tasks (longest ${r.longestTaskMs}ms): passed`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
