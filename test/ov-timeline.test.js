'use strict';
// ov-timeline's pure mapping (M22, plan-dvr §1/§4): wall-clock segments, gap/tail pinning, marker
// snapping, sprite cells, share links and labels. The DOM behaviour is ov-timeline-chrome.test.js.
const assert = require('assert');
const T = require('../ov-timeline');

const min = 60000;
const start = 1765938000000;
const tl = {
    start,
    ranges: [
        { from: start, to: start + 10 * min, source: 'disk' },
        { from: start + 12 * min, to: start + 30 * min, source: 'ram' },
    ],
    liveEdge: start + 30 * min,
    windowEnd: start + 32 * min,
    markers: [
        { at: start + 5 * min, label: 'Chat peak', kind: 'peak' },
        { at: start + 20 * min, label: 'Clip', kind: 'clip' },
    ],
    thumbs: { url: '/sprite.jpg', cols: 10, rows: 6, cellW: 160, cellH: 90, stepSec: 30, from: start },
};

const seg = T.segments(tl);
assert.strictEqual(seg.ranges.length, 2);
assert.deepStrictEqual(seg.gaps, [{ from: start + 10 * min, to: start + 12 * min }], 'the restart gap');
assert.deepStrictEqual(seg.tail, { from: start + 30 * min, to: start + 32 * min }, 'the not-yet-available tail');

assert.ok(T.seekable(seg, start + 11 * min) === false, 'a gap is not watchable');
assert.ok(T.seekable(seg, start + 31 * min) === false, 'the tail is not watchable');
assert.strictEqual(T.pinSeekable(seg, start + 11 * min + 30000), start + 12 * min, 'a seek past the middle of a gap pins forward');
assert.strictEqual(T.pinSeekable(seg, start + 11 * min), start + 10 * min, 'dead centre of a gap pins back (the nearer-or-earlier edge)');
assert.strictEqual(T.pinSeekable(seg, start + 10 * min + 30000), start + 10 * min, 'a seek just past a range pins back');
assert.strictEqual(T.pinSeekable(seg, start + 31 * min), seg.liveEdge, 'a seek into the tail lands on the live edge, never beyond');

assert.strictEqual(T.snapTo(start + 5 * min + 4000, tl.markers, 5000).label, 'Chat peak');
assert.strictEqual(T.snapTo(start + 5 * min + 9000, tl.markers, 5000), null, 'too far to snap');

// Stepping between moments (M40): next/prev land on the neighbouring marker; parking on one steps past it.
assert.strictEqual(T.stepMarker(tl.markers, start, 1).at, start + 5 * min, 'next from the start is the first moment');
assert.strictEqual(T.stepMarker(tl.markers, start + 5 * min - 1000, 1).at, start + 5 * min, 'just before a moment, next lands on it');
assert.strictEqual(T.stepMarker(tl.markers, start + 5 * min, 1).at, start + 20 * min, 'parked on a moment, next moves past it');
assert.strictEqual(T.stepMarker(tl.markers, start + 20 * min, 1), null, 'no moment after the last');
assert.strictEqual(T.stepMarker(tl.markers, start + 20 * min, -1).at, start + 5 * min, 'prev from the last moment');
assert.strictEqual(T.stepMarker(tl.markers, start + 5 * min, -1), null, 'no moment before the first');
assert.strictEqual(T.stepMarker([], start, 1), null, 'no markers, no step');
assert.strictEqual(T.stepMarker([null, {}, { at: 'x' }, { at: start + 60000 }], start, 1).at, start + 60000, 'malformed rows are skipped, never landed on');

// stepKinds (plan-dvr §5 highlights track): prev/next can step only one kind of moment.
const mixed = [
    { at: start + 5 * min, label: 'Peak', kind: 'peak' },
    { at: start + 9 * min, label: 'Highlight A', kind: 'highlight' },
    { at: start + 20 * min, label: 'Clip', kind: 'clip' },
    { at: start + 25 * min, label: 'Highlight B', kind: 'highlight' },
];
assert.strictEqual(T.stepMarker(mixed, start, 1).at, start + 5 * min, 'no kinds: every moment steps (unchanged)');
assert.strictEqual(T.stepMarker(mixed, start, 1, ['highlight']).at, start + 9 * min, 'highlights only: next skips the peak');
assert.strictEqual(T.stepMarker(mixed, start + 9 * min, 1, ['highlight']).at, start + 25 * min, 'parked on a highlight, next moves to the next highlight');
assert.strictEqual(T.stepMarker(mixed, start + 25 * min, 1, ['highlight']), null, 'no highlight after the last');
assert.strictEqual(T.stepMarker(mixed, start + 25 * min, -1, ['highlight']).at, start + 9 * min, 'prev highlight skips the clip');
assert.strictEqual(T.stepMarker(mixed, start, 1, []).at, start + 5 * min, 'empty kinds means every kind');
assert.strictEqual(T.stepMarker(mixed, start, 1, ['topic']), null, 'a kind with no markers never steps');
assert.strictEqual(T.stepPlayable(seg, mixed, start, 1, ['highlight']), start + 9 * min, 'playable step honors the kind filter');
const gapMixed = [
    { at: start + 9 * min, label: 'Highlight A', kind: 'highlight' },
    { at: start + 11 * min, label: 'Highlight in the gap', kind: 'highlight' },
    { at: start + 25 * min, label: 'Highlight B', kind: 'highlight' },
];
assert.strictEqual(T.stepPlayable(seg, gapMixed, start + 9 * min, 1, ['highlight']), start + 12 * min, 'a highlight inside the gap pins to its far edge, still moving forward');
const pastEnd = [
    { at: start + 5 * min, label: 'Peak', kind: 'peak' },
    { at: start + 31 * min, label: 'Future highlight', kind: 'highlight' },
];
assert.strictEqual(T.stepPlayable(seg, pastEnd, start, 1, ['highlight']), null, 'a highlight past the playable end is skipped, never clamped to the last playable second');
assert.strictEqual(T.stepPlayable(seg, pastEnd, start, 1), start + 5 * min, 'legacy all-kinds stepping is unchanged');
const segLiveBeyond = { ...seg, liveEdge: start + 32 * min };
assert.strictEqual(T.stepPlayable(segLiveBeyond, pastEnd, start + 25 * min, 1, ['highlight']), null, 'a highlight past the last range end is skipped even when liveEdge extends beyond it');
assert.strictEqual(T.stepPlayable(segLiveBeyond, pastEnd, start + 25 * min, 1), start + 30 * min, 'legacy stepping still pins to the last playable second (unchanged)');
// Playable stepping (re-check): the target is the pinned position, and only when it differs.
assert.strictEqual(T.stepPlayable(seg, tl.markers, start, 1), start + 5 * min, 'next lands on the first playable moment');
assert.strictEqual(T.stepPlayable(seg, tl.markers, start + 5 * min, 1), start + 20 * min, 'parked on a moment, next moves past it (playable)');
assert.strictEqual(T.stepPlayable(T.segments({ start, ranges: [] }), tl.markers, start, 1), null, 'empty ranges: no step lands anywhere');
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 11 * min }, { at: start + 11.5 * min }], start + 10 * min, 1), start + 12 * min, 'markers pinning to the current gap edge are skipped to the next playable landing');

// Marker field validation (03:51): at:null is NOT a phantom marker at 0, a valid at_ms
// still lands when `at` is absent, and a real zero survives.
const messy = T.normMarkers({ start, markers: [
    { at: null, label: 'ghost' },
    { at: null, at_ms: 300000, label: 'real' },
    { at: 0, label: 'zero' },
    { at: '', label: 'empty' },
    { at: '   ', at_ms: 600000, label: 'whitespace' },
    { at: [], at_ms: 900000, label: 'array' },
    { at: ' 1200000 ', label: 'padded-number' },
] });
assert.deepStrictEqual(messy.map((m) => [m.at, m.label]), [[0, 'zero'], [1200000, 'padded-number'], [start + 300000, 'real'], [start + 600000, 'whitespace'], [start + 900000, 'array']], 'null/blank/array at never becomes 0; at_ms rescues; real zero and padded numeric strings kept');
assert.strictEqual(T.stepMarker([{ at: null, label: 'ghost' }, { at: start + 300000, label: 'real' }], 0, 1).label, 'real', 'stepping never lands on the phantom');
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 31 * min }], start + 29 * min, 1), start + 30 * min, 'a tail marker steps to the live edge');
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 31 * min }], start + 30 * min, 1), null, 'a tail marker at the live edge moves nowhere');
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 11 * min }], start + 12 * min, -1), start + 10 * min, 'prev into the gap lands on its near edge');
// Direction (re-check): a fallback pin landing opposite the step is skipped, never landed on.
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 31 * min + 30000 }], start + 31 * min, 1), null, 'a tail marker pinning back to the last range end is not a next step');
assert.strictEqual(T.stepPlayable(seg, [{ at: start - 60000 }], start - 30000, -1), null, 'a pre-range marker pinning forward to the first range is not a previous step');
assert.strictEqual(T.stepPlayable(seg, [{ at: start + 11.5 * min }], start + 11 * min, 1), start + 12 * min, 'from inside the gap, next lands on the far edge it pins to');

assert.deepStrictEqual(T.thumbCell(tl.thumbs, start + 61 * 1000), { url: '/sprite.jpg', x: 320, y: 0, w: 160, h: 90 }, 'two steps in: third cell');
assert.deepStrictEqual(T.thumbCell(tl.thumbs, start + 310 * 1000), { url: '/sprite.jpg', x: 0, y: 90, w: 160, h: 90 }, 'ten steps in: wraps to the second row');
assert.strictEqual(T.thumbCell(null, start), null);
assert.strictEqual(T.thumbCell({}, start), null);

assert.strictEqual(T.shareUrlFor(start, 'https://openvibe.live/@alex?x=1#frag'), `https://openvibe.live/@alex?x=1&t=${new Date(start).toISOString()}`, 'share replaces t, keeps the rest, drops the hash, unencoded like the plan');
assert.strictEqual(T.shareUrlFor(start, 'https://openvibe.live/@alex?t=old'), `https://openvibe.live/@alex?t=${new Date(start).toISOString()}`, 'an old t is replaced, not doubled');

assert.match(T.clock(start), /^\d{2}:\d{2}:\d{2}$/);
assert.strictEqual(T.elapsed(0), '0:00');
assert.strictEqual(T.elapsed(12 * min + 34000), '12:34');
assert.strictEqual(T.elapsed(3723000), '1:02:03');
assert.strictEqual(T.behindLabel(start, start), 'live');
assert.strictEqual(T.behindLabel(start, start + 45000), '45 s behind');
assert.strictEqual(T.behindLabel(start, start + 12 * min), '12 min behind');
assert.strictEqual(T.behindLabel(start, start + 125 * min), '2 h 5 min behind');

// Merging and degenerate timelines stay sane.
const merged = T.segments({ start, ranges: [{ from: start, to: start + 5 * min }, { from: start + 3 * min, to: start + 9 * min }], liveEdge: start + 9 * min });
assert.strictEqual(merged.ranges.length, 1, 'overlapping ranges merge');
assert.strictEqual(merged.gaps.length, 0);
const empty = T.segments({});
assert.ok(empty.end > empty.start && Number.isFinite(empty.liveEdge), 'an empty timeline still has a window');
assert.strictEqual(T.pinSeekable(empty, 123), empty.start, 'nowhere to land pins to the start');

const fx = T.fixture(start + 47 * min);
assert.strictEqual(fx.ranges.length, 3, 'the fixture has disk, earlier and ram ranges');
assert.ok(T.segments(fx).gaps.length >= 1 && T.segments(fx).tail, 'the fixture shows a gap and a tail');

// The frames index (M24, frames-json-format-1217): elapsed ms, nearest tile/frame in the same
// available range within max_distance_ms, ties to the earlier frame; the 640 px template still
// is taken at the resolved frame's own moment.
const framesIx = {
    status: 'ready',
    max_distance_ms: 10000,
    sheets: [
        {
            url: '/f/s0.webp', from_ms: 0, to_ms: 10 * min, cols: 2, rows: 2, tile_w: 160, tile_h: 90,
            tiles: [
                { index: 0, at_ms: 0 },
                { index: 1, at_ms: 4800 },
                { index: 2, at_ms: 6100 },
                { index: 3, at_ms: 590000 },
            ],
        },
        {
            url: '/f/s1.webp', from_ms: 12 * min, to_ms: 30 * min, cols: 4, rows: 1, tile_w: 160, tile_h: 90,
            tiles: [
                { index: 0, at_ms: 12 * min },
                { index: 5, at_ms: 20 * min },
            ],
        },
    ],
    recent: [{ at_ms: 30 * min - 5000, url: '/f/r-late.webp' }],
    frame_url_template: '/f/image?at_ms={at_ms}',
};
const rangesEl = [{ from: 0, to: 10 * min }, { from: 12 * min, to: 30 * min }];
const near = T.frameFor(framesIx, 5000, rangesEl);
assert.deepStrictEqual({ kind: near.kind, at: near.at, x: near.x, y: near.y, w: near.w, h: near.h, cols: near.cols, rows: near.rows },
    { kind: 'sheet', at: 4800, x: 160, y: 0, w: 160, h: 90, cols: 2, rows: 2 }, 'the nearest tile wins, row-major cell');
assert.strictEqual(T.frameFor(framesIx, 5450, rangesEl).at, 4800, 'a tie goes to the earlier frame');
assert.strictEqual(T.frameFor(framesIx, 11 * min, rangesEl), null, 'a moment in the gap shows no frame');
assert.strictEqual(T.frameFor(framesIx, 10 * min + 3000, rangesEl), null, 'past max_distance_ms in range shows no frame (590000 is 13 s away)');
const late = T.frameFor(framesIx, 30 * min - 1000, rangesEl);
assert.deepStrictEqual({ kind: late.kind, url: late.url }, { kind: 'frame', url: '/f/r-late.webp' }, 'a recent frame near the live edge wins');
const across = T.frameFor(framesIx, 12 * min + 4000, rangesEl);
assert.strictEqual(across.at, 12 * min, 'a tile across the gap is never chosen over the same-range one');
assert.strictEqual(T.frameFor(null, 5000, rangesEl), null);
assert.strictEqual(T.frameFor(framesIx, NaN, rangesEl), null);
assert.strictEqual(T.frameUrlFor(framesIx, 5000, rangesEl), '/f/image?at_ms=4800', 'the 640 px still is at the resolved frame');
assert.strictEqual(T.frameUrlFor(framesIx, 11 * min, rangesEl), null, 'no still for a gap moment');
assert.strictEqual(T.frameUrlFor({ ...framesIx, frame_url_template: '' }, 5000, rangesEl), null, 'no template, no still');
assert.ok(fx.frames && fx.frames.sheets.length >= 1 && fx.frames.recent.length >= 1, 'the fixture carries a frames index');

// M27 (D17): directional pinning across a gap, gap reasons + gapAt, marker/chapter normalization
// (wall-clock and elapsed forms), badge words, and the chat-replay card naming.
assert.strictEqual(T.pinSeekable(seg, start + 10 * min + 1000, 1), start + 12 * min, 'a forward seek across a gap lands on the next part');
assert.strictEqual(T.pinSeekable(seg, start + 12 * min - 1000, -1), start + 10 * min, 'a back seek across a gap lands on the part before it');
assert.deepStrictEqual(T.gapAt(seg, start + 11 * min), { from: start + 10 * min, to: start + 12 * min });
assert.strictEqual(T.gapAt(seg, start + 12 * min), null, 'the next part starts watchable');
assert.strictEqual(T.gapAt(seg, start + 5 * min), null);
const segR = T.segments({ ...tl, gaps: [{ from_ms: 10 * min, to_ms: 12 * min, reason: 'restart' }] });
assert.deepStrictEqual(segR.gaps, [{ from: start + 10 * min, to: start + 12 * min, reason: 'restart' }], 'elapsed gap reasons from a Media snapshot ride through');

const nm = T.normMarkers({
    start,
    ranges: tl.ranges, liveEdge: tl.liveEdge,
    markers: [
        { at_ms: 5 * min, label: 'Chat peak', kind: 'peak' },
        { at: start + 12 * min, label: 'Back after the restart', kind: 'restart' },
        { at: 'junk', label: 'dropped' },
        { at_ms: 5 * min, label: 'Chat peak', kind: 'peak' },
    ],
    chapters: [
        { at_ms: 12 * min, title: 'The comeback' },
        { from_ms: 20 * min, title: 'Q and A' },
        { at: start + 12 * min, title: 'The comeback' },
    ],
});
assert.deepStrictEqual(nm, [
    { at: start + 5 * min, label: 'Chat peak', kind: 'peak' },
    { at: start + 12 * min, label: 'Back after the restart', kind: 'restart' },
    { at: start + 12 * min, label: 'The comeback', kind: 'chapter' },
    { at: start + 20 * min, label: 'Q and A', kind: 'chapter' },
], 'elapsed and wall-clock forms merge, chapters become markers, duplicates collapse');

assert.strictEqual(T.markerBadge('restart'), 'Restart');
assert.strictEqual(T.markerBadge('chapter'), 'Chapter');
assert.strictEqual(T.markerBadge('switch'), 'Device switch');
assert.strictEqual(T.markerBadge('highlight'), 'Highlight');
assert.strictEqual(T.markerBadge('highlight'), 'Highlight');
assert.strictEqual(T.markerBadge(''), '');

assert.deepStrictEqual(T.cardFor({ kind: 'quiet_resume', gap_ms: 25000 }), { kind: 'quiet_resume', title: 'Back', body: 'Back after 0:25' });
assert.deepStrictEqual(T.cardFor({ kind: 'restart' }), { kind: 'restart', title: 'Stream restarted', body: undefined });
assert.deepStrictEqual(T.cardFor({ kind: 'chapter', text: 'The comeback' }), { kind: 'chapter', title: 'Chapter', body: 'The comeback' });
assert.deepStrictEqual(T.cardFor({ kind: 'highlight', text: 'Big play' }), { kind: 'highlight', title: 'Highlight', body: 'Big play' });
assert.deepStrictEqual(T.cardFor({ kind: 'switch' }), { kind: 'switch', title: 'Switched device', body: 'Switched to phone' });
assert.strictEqual(T.cardFor({ kind: 'message', text: 'hello' }), null, 'ordinary chat never becomes a card');
assert.strictEqual(T.cardFor({ kind: 'deleted' }), null);
assert.strictEqual(T.cardFor(null), null);

// Batch 7: no ranges at all is never seekable — not into a tail the host sized with liveEdge.
const noRanges = T.segments({ start: 5000, ranges: [], liveEdge: 65000, windowEnd: 65000 });
assert.deepStrictEqual(noRanges.ranges, [], 'a confirmed-empty ranges list stays empty');
assert.strictEqual(T.pinSeekable(noRanges, 30000), 5000, 'with nothing watchable a seek pins to the start, never into the tail');
assert.strictEqual(T.pinSeekable(noRanges, 30000, 1), 5000);
assert.strictEqual(T.seekable(noRanges, 30000), false);
const invalidOnly = T.segments({ start: 5000, ranges: [{ from: 'x', to: 'y' }, { from: 9000, to: 8000 }], liveEdge: 65000 });
assert.deepStrictEqual(invalidOnly.ranges, [], 'invalid ranges are dropped, not rescued into a span');
assert.strictEqual(T.pinSeekable(invalidOnly, 20000), 5000);

// M29: the D17 broadcast shape — elapsed broadcast gaps merge into wall-clock segments, the
// interrupted lifecycle surfaces as the live gap, and a trailing authoritative gap reaches the edge.
const bcStart = 1700000000000;
const bcSeg = T.segments({
    start: bcStart,
    ranges: [{ from: bcStart, to: bcStart + 20 * min }, { from: bcStart + 25 * min, to: bcStart + 40 * min }],
    liveEdge: bcStart + 40 * min,
    broadcast: { object_id: 'obj_b1', lifecycle: { state: 'live' }, gaps: [{ from_ms: 20 * min, to_ms: 25 * min, reason: 'network' }] },
});
assert.strictEqual(bcSeg.broadcastId, 'obj_b1');
assert.deepStrictEqual(bcSeg.gaps, [{ from: bcStart + 20 * min, to: bcStart + 25 * min, reason: 'network' }], 'elapsed broadcast gaps land on the wall-clock bar');
assert.strictEqual(T.liveGap(bcSeg), null, 'a live broadcast has no live gap');
const downSeg = T.segments({
    start: bcStart,
    ranges: [{ from: bcStart, to: bcStart + 20 * min }],
    liveEdge: bcStart + 31 * min,
    broadcast: { object_id: 'obj_b1', lifecycle: { state: 'interrupted', interrupted_at: new Date(bcStart + 20 * min).toISOString() }, gaps: [{ from_ms: 20 * min, to_ms: 31 * min, reason: 'network' }] },
});
assert.deepStrictEqual(downSeg.gaps, [{ from: bcStart + 20 * min, to: bcStart + 31 * min, reason: 'network' }], 'a trailing authoritative gap is kept, reaching the live edge');
assert.deepStrictEqual(T.liveGap(downSeg), { at: bcStart + 20 * min, reason: 'network' }, 'interrupted reads as the live gap since the drop');
assert.strictEqual(T.liveGap(T.segments({ start: bcStart, ranges: [{ from: bcStart, to: bcStart + 20 * min }], liveEdge: bcStart + 20 * min })), null, 'an ordinary live edge is not a gap');

console.log('ov-timeline: segments, gaps, tail pinning, snapping, sprite cells, share links, labels, frames, M27 markers/chapters/gaps/cards, batch-7 empty ranges, M29 broadcast gaps/liveGap');
