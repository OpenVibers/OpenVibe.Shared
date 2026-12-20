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

assert.deepStrictEqual(
    summarize({ frameTimes: [0, 16, 32, 48, 80, 96], longtasks: [60, 120.25], appendMs: 42.6 }),
    { frames: 6, fps: 62.5, frameMedianMs: 16, longestFrameMs: 32, longTasks: 2, longestTaskMs: 120.3, appendMs: 43 },
    'median/longest/fps/longtask math');
assert.deepStrictEqual(summarize({}), { frames: 0, fps: 0, frameMedianMs: null, longestFrameMs: null, longTasks: 0, longestTaskMs: 0, appendMs: 0 }, 'empty run reads as zeros, not NaN');
assert.strictEqual(summarize({ frameTimes: [100] }).fps, 0, 'a single frame has no fps');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') { console.error('chat-cards-perf: OV_REQUIRE_BROWSER=1 but no Chrome — failing instead of skipping'); process.exit(1); }
    console.log('chat-cards-perf: summarizer passed; browser probe skipped (no Chrome)');
    process.exit(0);
}

(async () => {
    const t0 = Date.now();
    const r = await probe({ count: 500, width: 1280 });
    assert.ok(r.cards > 100, `cards rendered through the real path (${r.cards})`);
    assert.ok(r.frames >= 3, `frames recorded during burst+scroll (${r.frames})`);
    assert.ok(r.fps > 0, `fps derived (${r.fps})`);
    assert.ok(r.appendMs < 30000 && Date.now() - t0 < 60000, `probe completes promptly (append ${r.appendMs}ms)`);
    console.log(`chat-cards-perf: ${r.cards} cards in ${r.appendMs}ms; ${r.fps} fps; ${r.longTasks} long tasks (longest ${r.longestTaskMs}ms): passed`);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
