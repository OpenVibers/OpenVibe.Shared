'use strict';
// ov-seek-preview (plan-one-player §5.1): one place decides where the seek bar's hover pictures come from: the frames
// index, one sprite, or a WebVTT storyboard; a failure or a pending index is asked again on 2, 5, 15, 30, 60 s; and
// whatever fails, the bar falls back to the time alone. Fetch, timers and Image are fakes: every path, no network.
const assert = require('assert');
const SP = require('../ov-seek-preview');

const URL0 = 'https://openvibe.media/v1/timelines/med_1';
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => body });

/** A fake world: answers per URL (a list is used in turn, its last answer kept), timers by hand, images by size. */
function world(answers, images = {}) {
    const asked = [], timers = [];
    const fetch = async (u, init) => {
        asked.push([u, init && init.headers && init.headers.accept]);
        const a = answers[u];
        const next = Array.isArray(a) ? (a.length > 1 ? a.shift() : a[0]) : a;
        if (next instanceof Error) throw next;
        return next || res(404, {});
    };
    class Image {
        set src(u) {
            this._src = u;
            const im = images[u.split('?')[0]];
            setImmediate(() => {
                const got = typeof im === 'function' ? im(u) : im;
                if (got) { this.naturalWidth = got[0]; this.naturalHeight = got[1]; this.onload(); } else this.onerror();
            });
        }
        get src() { return this._src; }
    }
    const setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    const clearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].fn = null; };
    const fire = () => { const t = timers.find((x) => x.fn); const fn = t && t.fn; if (t) t.fn = null; if (fn) fn(); return t ? t.ms : null; };
    return { asked, timers, fetch, Image, setTimeout, clearTimeout, fire };
}
const start = (w, url = URL0) => {
    const seen = [];
    const h = SP.load(url, { fetch: w.fetch, setTimeout: w.setTimeout, clearTimeout: w.clearTimeout, Image: w.Image, onChange: (r) => seen.push(r) });
    return { h, seen };
};

(async () => {
    // readIndex: the snapshot made absolute and in elapsed ms.
    const idx = SP.readIndex({
        frames: { status: 'ready', sheets: [{ url: 'sheets/s0.webp' }], recent: [{ at_ms: 1, url: '/f/1.webp' }], frame_url_template: 'image?at_ms={at_ms}' },
        ranges: [{ from_ms: 0, to_ms: 5000 }, { from_ms: 'x', to_ms: 1 }, { from: 6000, to: 9000 }],
        gaps: [{ from_ms: 5000, to_ms: 6000, reason: 'restart' }],
        markers: [{ at_ms: 300, kind: 'chapter', title: 'Hello' }, { at_ms: null }],
    }, URL0);
    assert.strictEqual(idx.frames.sheets[0].url, 'https://openvibe.media/v1/timelines/sheets/s0.webp', 'a sheet beside the snapshot');
    assert.strictEqual(idx.frames.recent[0].url, 'https://openvibe.media/f/1.webp');
    assert.strictEqual(idx.frames.frame_url_template, 'https://openvibe.media/v1/timelines/image?at_ms={at_ms}', 'the template keeps its {at_ms}');
    assert.deepStrictEqual(idx.ranges, [{ from: 0, to: 5000 }, { from: 6000, to: 9000 }], 'a malformed range is dropped');
    assert.deepStrictEqual(idx.gaps, [{ from: 5000, to: 6000, reason: 'restart' }]);
    assert.deepStrictEqual(idx.markers, [{ at_ms: 300, kind: 'chapter', label: 'Hello' }]);
    assert.deepStrictEqual(SP.readIndex(null, URL0), { frames: null, thumbs: null, vttUrl: null }, 'no answer names nothing');

    // parseStoryboard: each cue's slot is where its picture is; a skipped tile keeps its hole.
    const vtt = 'WEBVTT\n\n00:00.000 --> 00:10.000\nsprite.jpg#xywh=0,0,160,90\n\n00:10.000 --> 00:20.000\nsprite.jpg#xywh=320,0,160,90\n\n'
        + '01:00:00.500 --> 01:00:10.000\nhttps://cdn.example/b.jpg#xywh=0,90,160,90\n\nnot a cue\n';
    const sb = SP.parseStoryboard(vtt, `${URL0}/storyboard.vtt`);
    assert.strictEqual(sb.sheets.length, 2);
    assert.strictEqual(sb.sheets[0].url, `${URL0}/sprite.jpg`);
    assert.deepStrictEqual(sb.sheets[0].tiles.map((t) => [t.index, t.at_ms]), [[0, 0], [2, 10000]], 'the hole at slot 1 stays');
    assert.deepStrictEqual(sb.sheets[1].tiles.map((t) => [t.index, t.at_ms]), [[1, 3600500]], 'hours and milliseconds');
    assert.strictEqual(SP.parseStoryboard('WEBVTT\n', URL0), null, 'no cue, no pictures');

    // retryUrl: only a bare picture beside the snapshot gets a fresh address.
    assert.strictEqual(SP.retryUrl(`${URL0}/sprite.jpg`, `${URL0}/storyboard.vtt`, 0), `${URL0}/sprite.jpg`, 'the first try is the address itself');
    assert.strictEqual(SP.retryUrl(`${URL0}/sprite.jpg`, URL0, 1), `${URL0}/sprite.jpg?mv=1`, 'a bare picture beside the snapshot gets a fresh address');
    assert.strictEqual(SP.retryUrl(`${URL0}/sub/sprite.jpg`, URL0, 1), `${URL0}/sub/sprite.jpg`, 'deeper is kept');
    assert.strictEqual(SP.retryUrl(`${URL0}/sprite.jpg?sig=a`, URL0, 2), `${URL0}/sprite.jpg?sig=a`, 'a signed address is kept');
    assert.strictEqual(SP.retryUrl('https://cdn.example/sprite.jpg', URL0, 2), 'https://cdn.example/sprite.jpg', 'another origin is kept');

    // The frames index answers ready: pictures, no retry.
    let w = world({ [URL0]: res(200, { frames: { status: 'ready', sheets: [{ url: 's.webp', tiles: [] }], recent: [] }, ranges: [{ from_ms: 0, to_ms: 10 }] }) });
    let r = start(w);
    await settle();
    assert.strictEqual(r.seen.length, 1);
    assert.strictEqual(r.seen[0].state, 'ready');
    assert.strictEqual(r.seen[0].frames.sheets[0].url, 'https://openvibe.media/v1/timelines/s.webp');
    assert.deepStrictEqual(r.seen[0].ranges, [{ from: 0, to: 10 }]);
    assert.strictEqual(w.asked[0][1], 'application/json');
    assert.strictEqual(w.timers.length, 0, 'a ready index is not asked again');
    assert.strictEqual(r.h.state(), 'ready');

    // Not found (the 12-28 measurement: every public timeline answered 404): the time alone, then 2, 5, 15, 30, 60 s, then left.
    w = world({ [URL0]: res(404, { error: 'resource.not_found' }) });
    r = start(w);
    await settle();
    assert.deepStrictEqual(r.seen.map((x) => x.state), ['time'], 'a missing timeline falls back to the time at once');
    assert.strictEqual(r.seen[0].frames, null);
    const delays = [];
    for (let ms = w.fire(); ms != null; ms = w.fire()) { delays.push(ms); await settle(); }
    assert.deepStrictEqual(delays, SP.BACKOFF, 'asked again on the backoff, then left');
    assert.deepStrictEqual(delays, [2000, 5000, 15000, 30000, 60000]);
    assert.strictEqual(w.asked.length, 6);
    assert.strictEqual(r.seen.length, 1, 'the fallback is said once, not on every try');

    // A network error, then the index: the pictures arrive on the retry.
    w = world({ [URL0]: [new Error('offline'), res(200, { frames: { status: 'ready', sheets: [], recent: [{ at_ms: 0, url: '/a.webp' }] } })] });
    r = start(w);
    await settle();
    assert.strictEqual(w.fire(), 2000);
    await settle();
    assert.deepStrictEqual(r.seen.map((x) => x.state), ['time', 'ready'], 'a failed look is asked again and then shows pictures');

    // Pending: asked again until ready; the counter starts over once it is.
    w = world({ [URL0]: [res(200, { frames: { status: 'pending', sheets: [], recent: [] } }), res(200, { frames: { status: 'ready', sheets: [], recent: [] } })] });
    r = start(w);
    await settle();
    assert.strictEqual(r.seen[0].state, 'pending');
    assert.strictEqual(w.fire(), 2000);
    await settle();
    assert.strictEqual(r.seen[1].state, 'ready');
    assert.strictEqual(w.fire(), null, 'nothing more to ask');

    // One sprite (thumbs): its url made absolute.
    w = world({ [URL0]: res(200, { thumbs: { url: 'sprite.jpg', cols: 10, rows: 10, cellW: 160, cellH: 90, stepSec: 10 } }) });
    r = start(w);
    await settle();
    assert.strictEqual(r.seen[0].state, 'ready');
    assert.strictEqual(r.seen[0].thumbs.url, 'https://openvibe.media/v1/timelines/sprite.jpg');
    assert.strictEqual(r.seen[0].thumbs.cols, 10);

    // A storyboard: each sheet measured from its decoded image; a sheet that never decodes (three tries) is left out.
    const vttUrl = `${URL0}/storyboard.vtt`;
    const twoSheets = 'WEBVTT\n\n00:00.000 --> 00:10.000\na.jpg#xywh=0,0,160,90\n\n00:10.000 --> 00:20.000\nb.jpg#xywh=0,0,160,90\n';
    let bTries = 0;
    const seenB = [];
    w = world({ [URL0]: res(200, { thumbnails: { vtt_url: '/v1/timelines/med_1/storyboard.vtt' } }), [vttUrl]: res(200, twoSheets) },
        { [`${URL0}/a.jpg`]: [1600, 900], [`${URL0}/b.jpg`]: (u) => { bTries++; seenB.push(u); return null; } });
    r = start(w);
    await settle();
    assert.deepStrictEqual(w.asked.map((a) => a[0]), [URL0, vttUrl], 'the snapshot, then its storyboard');
    assert.strictEqual(w.asked[1][1], 'text/vtt');
    assert.strictEqual(r.seen[0].state, 'ready');
    assert.deepStrictEqual(r.seen[0].frames.sheets.map((s) => [s.url, s.cols, s.rows, s.verified]), [[`${URL0}/a.jpg`, 10, 10, true]], 'only the measured sheet');
    assert.strictEqual(bTries, 3, 'a sheet is tried three times');
    assert.deepStrictEqual(seenB, [`${URL0}/b.jpg`, `${URL0}/b.jpg?mv=1`, `${URL0}/b.jpg?mv=2`], 'past a cached failure');
    w = world({ [URL0]: res(200, { thumbnails: { vtt_url: vttUrl } }), [vttUrl]: res(200, 'WEBVTT\n') });
    r = start(w);
    await settle();
    assert.strictEqual(r.seen[0].state, 'time', 'an empty storyboard: the time alone');
    assert.strictEqual(w.timers.length, 0, 'and it is not an error to retry');

    // No sheet decodes: the time alone.
    w = world({ [URL0]: res(200, { thumbnails: { vtt_url: vttUrl } }), [vttUrl]: res(200, twoSheets) }, {});
    r = start(w);
    await settle();
    assert.strictEqual(r.seen[0].state, 'time', 'no picture decodes, so the time alone');

    // No pictures named at all: the time alone, and not asked again.
    w = world({ [URL0]: res(200, { ranges: [] }) });
    r = start(w);
    await settle();
    assert.strictEqual(r.seen[0].state, 'time');
    assert.strictEqual(w.timers.length, 0);

    // stop(): a pending retry is cancelled and a late answer is not said.
    w = world({ [URL0]: res(500, {}) });
    r = start(w);
    await settle();
    r.h.stop();
    assert.strictEqual(w.fire(), null, 'the retry is cancelled');
    let late;
    w = world({ [URL0]: new Promise((ok) => { late = ok; }) });
    r = start(w);
    r.h.stop();
    late(res(200, { frames: { status: 'ready', sheets: [], recent: [] } }));
    await settle();
    assert.deepStrictEqual(r.seen, [], 'nothing is said after stop');

    // No fetch or no address: the time alone at once.
    r = start({ fetch: null }, '');
    assert.strictEqual(r.seen[0].state, 'time');

    console.log('ov-seek-preview: frames, sprite and storyboard read, sheets measured, retried on 2/5/15/30/60 s, the time alone whenever it fails');
})().catch((e) => { console.error(e); process.exit(1); });
