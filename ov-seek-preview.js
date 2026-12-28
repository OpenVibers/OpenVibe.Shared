/* openvibe-shared/ov-seek-preview — where the seek bar's hover pictures come from, in one place (plan-one-player §5.1).
 *
 *   const sp = OVSeekPreview.load('https://openvibe.media/v1/timelines/med_…', { onChange(r) { … } });
 *   sp.stop();
 *
 * One policy for every player, instead of one in Live's stream-player.js and another in openvibe.video's
 * video-timeline.js. The URL answers Media's timeline snapshot; whichever kind of picture it names is used:
 *   - `frames` (the frames index, frames-json-format-1217): sheets, recent frames and the 640 px template, made absolute;
 *   - `thumbs` (one sprite, ov-timeline's { url, cols, rows, cellW, cellH, stepSec, from }), its url made absolute;
 *   - `thumbnails.vtt_url` (a WebVTT storyboard of image#xywh cues): read into frames sheets, each sheet measured from
 *     the decoded image (a sheet that never decodes is left out, never drawn at a guessed size).
 * Retry: a failed answer or an index still `pending` is asked again after 2, 5, 15, 30 and 60 s, then left. Whatever
 * fails, onChange gets state 'time' and no pictures: the bar shows the time alone and still seeks.
 * onChange(r): r = { state: 'ready' | 'pending' | 'time', frames, thumbs, ranges, gaps, markers, broadcast } (elapsed ms).
 * Pure: fetch, the timers and Image are taken from the options or the page, so a test drives every path.
 */
(function (root) {
    'use strict';
    const BACKOFF = [2000, 5000, 15000, 30000, 60000];
    const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? +v : NaN);
    const span = (list, extra) => (Array.isArray(list) ? list : [])
        .map((r) => ({ from: Number.isFinite(num(r && r.from_ms)) ? num(r.from_ms) : num(r && r.from), to: Number.isFinite(num(r && r.to_ms)) ? num(r.to_ms) : num(r && r.to), ...(extra ? extra(r) : {}) }))
        .filter((r) => Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from);

    function absolute(u, base) {
        if (!u || /^(https?:|data:|blob:)/i.test(u)) return u;
        try { return new URL(u, base).toString(); } catch { return u; }
    }
    function absolutize(frames, base) {
        if (!frames || !base) return frames;
        for (const sh of frames.sheets || []) sh.url = absolute(sh.url, base);
        for (const fr of frames.recent || []) fr.url = absolute(fr.url, base);
        if (frames.frame_url_template) frames.frame_url_template = absolute(frames.frame_url_template, base);
        return frames;
    }

    /** A WebVTT storyboard (image#xywh cues) → frames sheets; null when it names no picture. */
    function parseStoryboard(text, vttUrl) {
        const ts = (v) => {
            const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(String(v).trim());
            return m ? (((+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+(m[4] || '0').padEnd(3, '0'))) : null;
        };
        const byUrl = new Map();
        for (const block of String(text || '').split(/\r?\n\r?\n/)) {
            const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            const tLine = lines.find((l) => l.includes('-->'));
            const m = /^(.*)#xywh=(\d+),(\d+),(\d+),(\d+)$/.exec(lines.find((l) => l.includes('#xywh=')) || '');
            const at = tLine ? ts(tLine.split('-->')[0]) : null;
            if (at == null || !m) continue;
            let url;
            try { url = new URL(m[1], vttUrl).toString(); } catch { continue; }
            if (!byUrl.has(url)) byUrl.set(url, []);
            byUrl.get(url).push({ at, x: +m[2], y: +m[3], w: +m[4], h: +m[5] });
        }
        const sheets = [];
        for (const [url, cues] of byUrl) {
            cues.sort((a, b) => a.at - b.at);
            const tile_w = cues[0].w || 160, tile_h = cues[0].h || 90;
            const cols = Math.max(...cues.map((c) => Math.round(c.x / tile_w))) + 1;
            const rows = Math.max(...cues.map((c) => Math.round(c.y / tile_h))) + 1;
            // A cue's slot is where its picture is on the sheet, not its order: a skipped tile keeps its hole.
            sheets.push({ url, tile_w, tile_h, cols, rows, tiles: cues.map((c) => ({ index: Math.round(c.y / tile_h) * cols + Math.round(c.x / tile_w), at_ms: c.at, x: c.x, y: c.y })) });
        }
        return sheets.length ? { status: 'ready', sheets, recent: [] } : null;
    }

    /** The address of a sheet's next try: a bare picture beside the snapshot gets ?mv=<n> past a cached failure; any other keeps its own. */
    function retryUrl(src, base, attempt) {
        if (!attempt) return src;
        try {
            const a = new URL(src), b = new URL(base);
            const dir = b.pathname.replace(/\/$/, '') + '/';
            if (a.origin !== b.origin || a.search || a.hash || a.username || !a.pathname.startsWith(dir) || !/^[a-z0-9_-]+\.(jpe?g|png|webp|avif)$/i.test(a.pathname.slice(dir.length))) return src;
            a.searchParams.set('mv', String(attempt));
            return a.href;
        } catch { return src; }
    }

    /** Each sheet's true grid from its decoded image (three tries; base is the snapshot's address); resolves with the sheets that decoded, or null. */
    function measureSheets(frames, base, Img) {
        const sheets = (frames && frames.sheets) || [];
        if (!sheets.length || !Img) return Promise.resolve(sheets.length ? frames : null);
        return Promise.all(sheets.map((sh) => new Promise((done) => {
            let attempt = 0;
            const tryLoad = () => {
                const im = new Img();
                const src = retryUrl(sh.url, base, attempt);
                im.onload = () => {
                    const cols = Math.round(im.naturalWidth / sh.tile_w), rows = Math.round(im.naturalHeight / sh.tile_h);
                    if (cols >= 1 && rows >= 1) {
                        Object.assign(sh, { cols, rows, url: src, verified: true });
                        for (const t of sh.tiles || []) if (Number.isFinite(t.x)) t.index = Math.round(t.y / sh.tile_h) * cols + Math.round(t.x / sh.tile_w);
                    }
                    done();
                };
                im.onerror = () => { if (++attempt < 3) tryLoad(); else done(); };
                im.src = src;
            };
            tryLoad();
        }))).then(() => { frames.sheets = sheets.filter((sh) => sh.verified); return frames.sheets.length ? frames : null; });
    }

    /** Media's timeline snapshot → what the bar draws, in elapsed ms. */
    function readIndex(body, url) {
        const b = body && typeof body === 'object' ? body : {};
        const out = {
            frames: b.frames && typeof b.frames === 'object' ? absolutize(b.frames, url) : null,
            thumbs: b.thumbs && b.thumbs.url ? { ...b.thumbs, url: absolute(b.thumbs.url, url) } : null,
            vttUrl: b.thumbnails && b.thumbnails.vtt_url ? absolute(String(b.thumbnails.vtt_url), url) : null,
        };
        if (Array.isArray(b.ranges)) out.ranges = span(b.ranges);
        if (Array.isArray(b.gaps)) out.gaps = span(b.gaps, (g) => (g && g.reason ? { reason: String(g.reason) } : {}));
        if (Array.isArray(b.markers)) out.markers = b.markers.filter((m) => m && Number.isFinite(num(m.at_ms))).map((m) => ({ at_ms: num(m.at_ms), ...(m.kind ? { kind: String(m.kind) } : {}), ...(m.label || m.title ? { label: String(m.label || m.title) } : {}) }));
        if (b.broadcast && typeof b.broadcast === 'object') out.broadcast = b.broadcast;
        return out;
    }

    function load(url, opts = {}) {
        const doFetch = opts.fetch || (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
        const later = opts.setTimeout || root.setTimeout, cancel = opts.clearTimeout || root.clearTimeout;
        const backoff = opts.backoff || BACKOFF;
        const Img = 'Image' in opts ? opts.Image : root.Image;
        const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
        let stopped = false, tries = 0, timer = null, last = null;
        const emit = (r) => { if (!stopped) { last = r; onChange(r); } };
        const retry = () => {
            if (stopped || tries >= backoff.length) return false;
            timer = later(() => { timer = null; look(); }, backoff[tries++]);
            return true;
        };
        const fail = () => { if (!last || last.state !== 'time') emit({ state: 'time', frames: null, thumbs: null }); retry(); };
        const get = (u, accept) => doFetch(u, { credentials: 'same-origin', headers: { accept } }).then((r) => {
            if (!r || !r.ok) throw new Error(`HTTP ${r && r.status}`);
            return accept === 'text/vtt' ? r.text() : r.json();
        });
        async function look() {
            if (stopped) return;
            try {
                const idx = readIndex(await get(url, 'application/json'), url);
                const extra = { ranges: idx.ranges, gaps: idx.gaps, markers: idx.markers, broadcast: idx.broadcast };
                let frames = idx.frames;
                if (!frames && !idx.thumbs && idx.vttUrl) frames = await measureSheets(parseStoryboard(await get(idx.vttUrl, 'text/vtt'), idx.vttUrl), url, Img);
                if (stopped) return;
                const pending = !!(frames && frames.status === 'pending');
                emit({ state: pending ? 'pending' : frames || idx.thumbs ? 'ready' : 'time', frames: frames || null, thumbs: idx.thumbs, ...extra });
                if (pending) retry(); else tries = 0;
            } catch { if (!stopped) fail(); }
        }
        if (!doFetch || !url) emit({ state: 'time', frames: null, thumbs: null });
        else look();
        return {
            stop() { stopped = true; if (timer != null && cancel) cancel(timer); timer = null; },
            state: () => (last ? last.state : 'loading'),
        };
    }

    const api = { load, readIndex, parseStoryboard, absolutize, retryUrl, measureSheets, BACKOFF };
    root.OVSeekPreview = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
