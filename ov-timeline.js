'use strict';
/**
 * openvibe-shared/ov-timeline — the one seek control for a live stream (plan-dvr §4, M22, 12-17).
 *
 * One coordinate system (plan §1): every moment is a UTC wall-clock time in epoch milliseconds.
 * The host feeds the control a timeline and a position; the control never guesses media time.
 *
 *   const tl = OpenVibeTimeline.create(el, {
 *       timeline: {
 *           start: 1765938000000,                       // the stream's first moment
 *           ranges: [{ from, to, source? }, ...],       // what can be watched (ram | disk | earlier)
 *           liveEdge: 1765941600000,                    // the newest watchable moment
 *           windowEnd: 1765941900000,                   // optional: where the bar's scale ends (the tail past it is drawn apart)
 *           markers: [{ at, label, kind? }, ...],       // D17 kinds: restart | chapter | highlight (+ clip | peak | topic | game | switch | mine)
 *           chapters: [{ at, title }, ...],             // chapter starts (also drawn as chapter markers)
 *           gaps: [{ from, to, reason? }, ...],         // optional: reasons for the gaps between ranges (restart | network | away | unavailable)
 *           thumbs: { url, cols, rows, cellW, cellH, stepSec, from },  // hover sprite, one cell per stepSec
 *           frames: { status, max_distance_ms, sheets, recent, frame_url_template },
 *               // the frames index (frames-json-format-1217): times are ELAPSED ms on the
 *               // media object, so the timeline's start must be the object's first moment.
 *               // sheets are sprite tiles with per-tile at_ms (instant hover, preloaded near
 *               // the pointer); recent holds individual frames near the live edge; the 640 px
 *               // template still serves a paused hover. No frame within max_distance_ms in the
 *               // same available range shows the time on the quiet glyph. thumbs/VTT parsing
 *               // stays the fallback for external sources.
 *       },
 *       position: 1765940000000,
 *       broadcastId: 'obj_…',             // the broadcast (Media object) id: resume position persists under it, not the part
 *       skipGaps: true,                   // default: playing into a gap skips smoothly to the next part (onGapSkip fires)
 *       gapCard: true,                    // default: the calm live "Back soon" card while the broadcast is interrupted
 *       broadcast: { object_id, lifecycle: { state: 'live' | 'interrupted', interrupted_at }, gaps: [{ from_ms, to_ms, reason }] },
 *       //   the D17 broadcast shape (Contracts 0.472.0), elapsed-ms gaps like frames; merged with gaps above
 *       onGapSkip(gap, landedMs),         // optional
 *       onSeek(atMs, how),                // 'scrub' | 'key' | 'button' | 'gap-skip'
 *       onAction(action, atMs, extra),    // 'golive' | 'back10' | 'start' | 'share' (extra = url) | 'catchup' (extra = on)
 *       shareUrl(atMs),                   // optional; default adds ?t=<ISO> to the page URL (plan §1)
 *       thumbAt(atMs),                    // optional override: { url, x, y, w, h } in sprite px
 *       framesAt(atMs),                   // optional: the frames index of the recording part holding atMs, as { frames, offset }
 *                                       // (offset: where that part's elapsed 0 is on the bar); null falls back to frames
 *       framesUrl: 'https://…/v1/timelines/<id>',  // optional: Media's snapshot, read by OVSeekPreview (ov-seek-preview.js) when
 *                                       // the page has it; frames, sprite or VTT storyboard, with its retry (tl.preview())
 *       mode: 'vod',                     // a finished recording: elapsed clocks, no Go live/Catch up
 *       snapMs: 5000,                     // touch scrub snaps to a marker within this many ms
 *       stepKinds: ['highlight'],         // optional: Prev/Next moment steps only these marker kinds
 *                                       // (the highlights track); absent/empty steps every kind
 *       emptyPicture: 'time',             // optional: a moment with no picture shows the time (and its chapter) with no box;
 *                                       // 'box' keeps the quiet glyph box. Unset: 'box' when the host gives any picture
 *                                       // source (frames, thumbs, thumbAt, framesAt, framesUrl), else 'time'
 *   });
 *   tl.setTimeline(next); tl.setPosition(ms); tl.seek(ms); tl.destroy();
 *   tl.repaintPreview();               // the open preview drawn again in place, its picture asked for again: one that
 *                                       // failed after it was drawn goes without the pointer moving; false when none is open
 *   const detach = tl.bindVideo(video, { startMs });   // a <video> adapter: currentTime <-> wall clock
 *   tl.bindVideo(video, { startMs, onLanded(r) {} });  // optional (off by default): each seek's first shown frame,
 *                                                       // measured on the wall clock (measureLanding); tl.landing()
 *
 * The bar draws the available ranges; gaps (restarts) are hatched and cannot be landed in — a seek into a
 * gap pins to the nearest available edge (a forward seek lands on the next part); the not-yet-available
 * tail past the newest range is dashed apart and never landable. Markers and chapters draw as ticks; the
 * hover preview badges the nearest marker (kind + label) and names a gap it hovers in. `gapAt` and
 * `onGapChange` tell the host when the playhead sits in a gap, for its reconnecting overlay. Hover (or a touch drag) shows the thumbnail and the wall-clock time; touch scrubbing
 * snaps to markers. Controls: Start from the beginning, −10 s, previous/next moment (stepping marker
 * to marker, the highlights track), catch-up at 1.1× until live, Go live, and share at this moment
 * (the plan's ?t= form). Pure helpers (segments, snapping, stepping, labels) are exported for
 * tests and for hosts that draw their own bar.
 *
 * Cost: pointer work is rAF-throttled to one paint; the playhead and the played fill move by transform/
 * width on a handful of nodes (ranges and markers are rebuilt only when the timeline itself changes).
 */
(function (root) {
    const CSS_REV = { 'ov-timeline.css': '84985b9ff4f8' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }
    function styles() {
        if (typeof document === 'undefined') return;
        cssLink('ovt-timeline-css', 'ov-timeline.css', CSS_REV['ov-timeline.css']);
    }

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const pad2 = (n) => String(n).padStart(2, '0');

    /** Wall-clock label: 07:40:12 in the viewer's own timezone. */
    function clock(ms, withSeconds = true) {
        const d = new Date(ms);
        const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
        return withSeconds ? `${hm}:${pad2(d.getSeconds())}` : hm;
    }

    /** Elapsed since the window opened: 0:00, 12:34, 1:02:03. */
    function elapsed(ms) {
        const s = Math.max(0, Math.round(ms / 1000));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        return h ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
    }

    /** How far behind the live edge a moment is: 0 → 'live'; else '12 min behind' / '45 s behind' / '2 h 5 min behind'. */
    function behindLabel(posMs, liveEdgeMs) {
        const s = Math.round((liveEdgeMs - posMs) / 1000);
        if (s <= 1) return 'live';
        if (s < 90) return `${s} s behind`;
        const m = Math.round(s / 60);
        if (m < 60) return `${m} min behind`;
        const h = Math.floor(m / 60);
        return `${h} h ${m % 60} min behind`;
    }

    // Endpoints must be real numbers: null/blank/boolean rows are malformed
    // input, not zero (a null row used to throw, +null coerced to 0).
    function numOrNull(v) {
        if (typeof v === 'number') return Number.isFinite(v) ? v : null;
        if (typeof v === 'string') {
            const t = v.trim();
            if (!t || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
            const n = +t;
            return Number.isFinite(n) ? n : null;
        }
        return null;
    }

    function normRanges(timeline) {
        const rows = Array.isArray(timeline.ranges) ? timeline.ranges : [];
        const ranges = rows.filter((r) => r && typeof r === 'object')
            .map((r) => ({ from: numOrNull(r.from), to: numOrNull(r.to), source: r.source || '' }))
            .filter((r) => r.from !== null && r.to !== null && r.to > r.from)
            .sort((a, b) => a.from - b.from);
        const merged = [];
        for (const r of ranges) {
            const last = merged[merged.length - 1];
            if (last && r.from <= last.to) { if (r.to > last.to) last.to = r.to; }
            else merged.push({ ...r });
        }
        return merged;
    }

    /**
     * The bar's geometry from a timeline: the window, the watchable ranges, the gaps between them, and the
     * not-yet-available tail (past the newest range, to windowEnd when the host draws the scale beyond the
     * live edge). Pure: hosts and tests can draw the same bar elsewhere.
     */
    function segments(timeline) {
        const t = timeline || {};
        const ranges = normRanges(t);
        const start = Number.isFinite(+t.start) ? +t.start : (ranges[0] ? ranges[0].from : 0);
        const lastTo = ranges.length ? ranges[ranges.length - 1].to : start;
        const liveEdge = Number.isFinite(+t.liveEdge) ? +t.liveEdge : lastTo;
        const end = Math.max(lastTo, liveEdge, Number.isFinite(+t.windowEnd) ? +t.windowEnd : 0, start + 1);
        const bc = (t.broadcast && typeof t.broadcast === 'object') ? t.broadcast : null;
        const givenGaps = [...(Array.isArray(t.gaps) ? t.gaps : []), ...((bc && Array.isArray(bc.gaps)) ? bc.gaps : [])]
            .filter((g) => g && typeof g === 'object')
            .map((g) => {
                const fromMs = numOrNull(g.from_ms);
                const toMs = numOrNull(g.to_ms);
                return {
                    from: numOrNull(g.from) ?? (fromMs !== null ? start + fromMs : null),
                    to: numOrNull(g.to) ?? (toMs !== null ? start + toMs : null),
                    reason: g.reason || null,
                };
            })
            .filter((g) => g.from !== null && g.to !== null && g.to > g.from);
        const gaps = [];
        let cursor = start;
        for (const r of ranges) {
            if (r.from > cursor) {
                const hit = givenGaps.find((g) => g.from <= r.from && g.to >= r.from && g.from >= cursor - 1) || givenGaps.find((g) => Math.abs(g.from - cursor) <= 1);
                gaps.push({ from: cursor, to: r.from, ...(hit && hit.reason ? { reason: hit.reason } : {}) });
            }
            cursor = Math.max(cursor, r.to);
        }
        // Authoritative gaps past the last range (a broadcast interrupted after its newest part):
        // they are real gaps on the bar, not tail — the live edge sits inside one while down.
        for (const g of givenGaps) {
            if (g.from >= cursor - 1 && g.to > cursor) gaps.push({ from: Math.max(g.from, cursor), to: g.to, ...(g.reason ? { reason: g.reason } : {}) });
        }
        const tail = end > lastTo ? { from: lastTo, to: end } : null;
        let interrupted = null;
        if (bc && bc.lifecycle && bc.lifecycle.state === 'interrupted') {
            const atMs = Date.parse(bc.lifecycle.interrupted_at || '');
            interrupted = { at: Number.isFinite(atMs) ? atMs : lastTo, reason: (gaps.length && gaps[gaps.length - 1].reason) || 'unknown' };
        }
        return { start, end, liveEdge, ranges, gaps, tail, broadcastId: bc && bc.object_id != null ? String(bc.object_id) : null, interrupted };
    }

    /** Is this moment watchable in the segments? The tail and the gaps are not. */
    function seekable(seg, at) {
        return seg.ranges.some((r) => at >= r.from && at <= r.to);
    }

    /**
     * Pin a moment to where it can actually be watched: inside a gap → the nearer edge (or, with a
     * direction, the edge the seek came from — forward across a gap lands on the next part, back
     * lands on the part before it); in the tail → the live edge.
     */
    function pinSeekable(seg, at, dir = 0) {
        // No ranges at all (missing, invalid, or a snapshot confirming nothing watchable yet):
        // nowhere to land but the start — never a moment invented inside the tail (batch 7).
        if (!seg.ranges.length) return seg.start;
        if (seekable(seg, at)) return at;
        if (dir > 0) { const n = seg.ranges.find((r) => r.from >= at); if (n) return n.from; }
        if (dir < 0) { const prev = [...seg.ranges].reverse().find((r) => r.to <= at); if (prev) return prev.to; }
        let best = null, bestD = Infinity;
        for (const r of seg.ranges) for (const edge of [r.from, r.to]) {
            const d = Math.abs(edge - at);
            if (d < bestD) { bestD = d; best = edge; }
        }
        return clamp(best, seg.start, Math.max(seg.liveEdge, best));
    }

    /** The gap a moment sits in ({from, to, reason}), or null when it is watchable. */
    function gapAt(seg, at) {
        if (!seg || !Number.isFinite(+at)) return null;
        return (seg.gaps || []).find((g) => +at >= g.from && +at < g.to) || null;
    }

    /**
     * Where a seek really landed (MEDIA-04): a seek bar that moved proves nothing until the media shows a frame. Armed
     * before the host sets currentTime, it waits for the first frame the video presents once the seek is done
     * (requestVideoFrameCallback's mediaTime; currentTime at 'seeked' when there is no such frame, e.g. a hidden tab)
     * and reports it once, on the wall clock (base + media seconds):
     *   { target, landed, errorMs, within, status, how: 'frame' | 'seeked' | null, tookMs, gap }
     * status: 'ok' inside toleranceMs of the target; 'off' outside it; 'gap' the frame is in no available range (an
     * unmatched interval; an explicit empty `seg.ranges` has none, so every frame is in one; only a `seg` that gives no
     * ranges array at all means "geometry unknown" and is never judged); 'none' the seek never finished within
     * timeoutMs. Returns cancel(): a cancelled (superseded) measurement reports nothing.
     * Seek-specific: armed before the host sets currentTime, it ignores every frame (and 'seeked') until it has seen
     * this seek start (video.seeking, or the 'seeking' event), so a frame the video was playing at the old position is
     * never taken for the landing and the real one is not dropped.
     */
    function measureLanding(video, { target, base = 0, seg = null, toleranceMs = 500, timeoutMs = 8000, now, onResult } = {}) {
        if (!video || typeof video.addEventListener !== 'function' || !Number.isFinite(+target)) return () => {};
        const clockNow = typeof now === 'function' ? now
            : () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
        const t0 = clockNow();
        const tolerance = Number.isFinite(+toleranceMs) && +toleranceMs >= 0 ? +toleranceMs : 500;
        const canFrame = typeof video.requestVideoFrameCallback === 'function';
        let done = false, frameId = null, seekedAt = null, timer = null, started = false;
        function cleanup() {
            done = true;
            clearTimeout(timer);
            video.removeEventListener('seeking', onSeeking);
            video.removeEventListener('seeked', onSeeked);
            if (frameId != null && typeof video.cancelVideoFrameCallback === 'function') {
                try { video.cancelVideoFrameCallback(frameId); } catch { /* already fired */ }
            }
            frameId = null;
        }
        function report(mediaSec, how) {
            if (done) return;
            cleanup();
            const landed = Number.isFinite(mediaSec) ? base + mediaSec * 1000 : null;
            const errorMs = landed == null ? null : Math.round(landed - +target);
            const within = errorMs != null && Math.abs(errorMs) <= tolerance;
            const inRange = landed != null && (!seg || !Array.isArray(seg.ranges) || seekable(seg, landed));
            const status = landed == null ? 'none' : !inRange ? 'gap' : within ? 'ok' : 'off';
            const result = { target: +target, landed, errorMs, within, status, how: landed == null ? null : how, tookMs: Math.round(clockNow() - t0), gap: landed == null ? null : gapAt(seg, landed) };
            if (typeof onResult === 'function') { try { onResult(result); } catch { /* a host hook must not break playback */ } }
        }
        function onFrame(_t, meta) {
            frameId = null;
            if (done) return;
            // A frame presented before this seek started, or while it still runs, belongs to the old position: wait.
            if (video.seeking) started = true;
            if (!started || video.seeking) { frameId = video.requestVideoFrameCallback(onFrame); return; }
            report(meta && Number.isFinite(meta.mediaTime) ? meta.mediaTime : Number(video.currentTime), 'frame');
        }
        function onSeeking() { started = true; }
        function onSeeked() {
            // A 'seeked' from a seek this measurement never saw start, or with a newer seek running, is not ours.
            if (!started || video.seeking) return;
            seekedAt = Number(video.currentTime);
            if (!canFrame) report(seekedAt, 'seeked');
        }
        timer = setTimeout(() => report(seekedAt == null ? NaN : seekedAt, 'seeked'), Math.max(0, +timeoutMs || 0));
        video.addEventListener('seeking', onSeeking);
        video.addEventListener('seeked', onSeeked);
        if (canFrame) { try { frameId = video.requestVideoFrameCallback(onFrame); } catch { frameId = null; } }
        return () => { if (!done) cleanup(); };
    }

    /**
     * The live interruption a viewer is sitting in, if any ({ at, reason }): the broadcast's own
     * interrupted state when the snapshot carries it, else a gap that runs to the live edge with
     * nothing watchable after it. Null while the stream is up (or in a sealed VOD gap mid-recording,
     * which the host's mode decides — this helper only reads geometry + lifecycle).
     */
    function liveGap(seg) {
        if (!seg) return null;
        if (seg.interrupted) return { at: seg.interrupted.at, reason: seg.interrupted.reason || 'unknown' };
        const g = gapAt(seg, seg.liveEdge - 1) || gapAt(seg, seg.liveEdge);
        if (g && g.to >= seg.liveEdge - 1 && !seekable(seg, seg.liveEdge)) return { at: g.from, reason: g.reason || 'unknown' };
        return null;
    }

    const GAP_REASONS = { restart: 'Stream restarted', network: 'Network lost', away: 'Unreachable', unavailable: 'No recording there' };
    const LIVE_GAP_REASONS = { restart: 'the stream restarted', network: 'the connection dropped', away: 'the streamer stepped away', unknown: 'the stream was interrupted' };
    function agoText(ms) {
        const s = Math.max(0, Math.round(ms / 1000));
        if (s < 60) return `${s} s`;
        const m = Math.floor(s / 60);
        return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    }
    const MARKER_BADGES = {
        restart: 'Restart', chapter: 'Chapter', highlight: 'Highlight', gap: 'Gap', topic: 'Topic',
        game: 'Game', switch: 'Device switch', device: 'Device switch', clip: 'Clip', peak: 'Peak', mine: 'Marker',
    };
    /** The badge word for a marker kind (unknown kinds pass through, capitalised). */
    function markerBadge(kind) {
        const k = String(kind || '').toLowerCase();
        return MARKER_BADGES[k] || (k ? `${k[0].toUpperCase()}${k.slice(1)}` : '');
    }

    /**
     * Host markers + chapters as one sorted marker list (M27, D17): markers are wall-clock `at`
     * (or elapsed `at_ms` against the timeline start, as Media's snapshot hands them); chapters
     * ({at|at_ms|from_ms, title|label}) become chapter markers. Duplicates (same moment, kind and
     * label) collapse; everything unreadable is dropped.
     */
    // A marker timestamp field, validated BEFORE conversion (03:51): +null and +'' are
    // both 0, which used to invent a phantom marker at 0 and mask a valid at_ms. Real
    // zero is a real moment and survives.
    function markerAtField(v) {
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        if (typeof v === 'string') {
            const t = v.trim();
            if (!t) return NaN;
            const n = +t;
            return Number.isFinite(n) ? n : NaN;
        }
        return NaN;
    }

    function normMarkers(timeline) {
        const t = timeline || {};
        const start = segments(t).start;
        const one = (m, kindDflt) => {
            if (!m || typeof m !== 'object') return null;
            let at = markerAtField(m.at);
            if (!Number.isFinite(at)) {
                let elv = markerAtField(m.at_ms);
                if (!Number.isFinite(elv)) elv = markerAtField(m.from_ms);
                if (Number.isFinite(elv)) at = start + elv;
            }
            if (!Number.isFinite(at)) return null;
            const label = String(m.label || m.title || '').trim();
            const kind = String(m.kind || kindDflt || '').toLowerCase();
            return { at, ...(label ? { label } : {}), ...(kind ? { kind } : {}), ...(m.id ? { id: String(m.id) } : {}) };
        };
        const out = [];
        const seen = new Set();
        const push = (m) => { if (!m) return; const k = `${m.at}|${m.kind || ''}|${m.label || ''}`; if (seen.has(k)) return; seen.add(k); out.push(m); };
        for (const m of t.markers || []) push(one(m));
        for (const c of t.chapters || []) push(one(c, 'chapter'));
        return out.sort((a, b) => a.at - b.at);
    }

    /**
     * The small timeline card for a chat/replay event (M27): quiet words for the moment, or null
     * when the event is ordinary chat (messages, reactions and deletions never become cards).
     * Grouping and hiding are the host's (Chat replay); this only names the moment.
     */
    function cardFor(ev) {
        if (!ev || typeof ev !== 'object') return null;
        const kind = String(ev.kind || '').toLowerCase();
        const text = String(ev.title || ev.label || ev.text || '').trim();
        if (kind === 'quiet_resume') {
            const ms = Number(ev.gap_ms ?? ev.duration_ms);
            return { kind, title: 'Back', body: Number.isFinite(ms) && ms > 0 ? `Back after ${elapsed(ms)}` : 'Back' };
        }
        if (kind === 'restart') return { kind, title: 'Stream restarted', body: text || undefined };
        if (kind === 'chapter') return { kind, title: 'Chapter', body: text || undefined };
        if (kind === 'highlight') return { kind, title: 'Highlight', body: text || undefined };
        if (kind === 'gap') return { kind, title: 'Gap', body: (ev.reason && GAP_REASONS[ev.reason]) || text || undefined };
        if (kind === 'switch' || kind === 'device') return { kind, title: 'Switched device', body: text || 'Switched to phone' };
        if (kind === 'topic') return { kind, title: 'Topic', body: text || undefined };
        if (kind === 'game') return { kind, title: 'Game', body: text || undefined };
        return null;
    }

    /** The marker a scrub is within radius of, or null. Touch scrubbing snaps to it (haptic-style). */
    /** The marker a step lands on (M40): the first moment past the playhead, or the last before it,
     *  with a 250 ms tolerance so parking on a moment steps past it. Null at the ends or with no markers. */
    // The sorted marker index, computed once per markers array (dot review): a repaint
    // asks stepPlayable for both directions, and sorting the list twice per repaint (on
    // every timeupdate) is wasted work. Hosts hand a fresh array on setMarkers, so the
    // WeakMap identity key stays correct.
    const _sortedMarkers = new WeakMap();
    function sortedMarkers(markers) {
        if (!Array.isArray(markers)) return [];
        let rows = _sortedMarkers.get(markers);
        if (!rows) {
            rows = markers.filter((m) => m && Number.isFinite(markerAtField(m.at))).sort((a, b) => +a.at - +b.at);
            _sortedMarkers.set(markers, rows);
        }
        return rows;
    }

    function stepMarker(markers, position, dir, kinds) {
        const rows = kinds && kinds.length ? sortedMarkers(markers).filter((m) => kinds.includes(m.kind)) : sortedMarkers(markers);
        const pos = Number(position);
        if (!Number.isFinite(pos) || !rows.length) return null;
        if (dir >= 0) return rows.find((m) => +m.at > pos + 250) || null;
        return [...rows].reverse().find((m) => +m.at < pos - 250) || null;
    }

    /**
     * Where a moment step would actually land (M40 re-check): scan markers in the step direction and
     * return the first whose pinned, playable position moves in the requested direction. A marker
     * inside a gap or the tail may pin back to (or behind) where we already are — pinSeekable's
     * nearest-edge fallback can even land opposite the step — and empty ranges land nowhere. Null
     * when no step moves; buttons enable and handlers fire only then.
     */
    function stepPlayable(seg, markers, position, dir, kinds) {
        if (!seg || !seg.ranges || !seg.ranges.length) return null;
        const pos = Number(position);
        if (!Number.isFinite(pos)) return null;
        const rows = kinds && kinds.length ? sortedMarkers(markers).filter((m) => kinds.includes(m.kind)) : sortedMarkers(markers);
        const lastPlayableEnd = seg.ranges.reduce((end, r) => Math.max(end, +r.to), Number.NEGATIVE_INFINITY);
        const ordered = dir >= 0 ? rows : [...rows].reverse();
        for (const m of ordered) {
            const ahead = dir >= 0 ? +m.at > pos + 250 : +m.at < pos - 250;
            if (!ahead) continue;
            // Kind-filtered stepping never lands on a marker past the playable end: pinning
            // it would clamp to the last playable second and fire a moment that is not
            // there yet. (Legacy all-kinds stepping keeps its established pinning.) The
            // bound is the last playable range's end, NOT liveEdge: the live window can
            // extend past the last watchable range into the tail.
            if (kinds && kinds.length && +m.at > lastPlayableEnd) continue;
            const pinned = pinSeekable(seg, +m.at, dir >= 0 ? 1 : -1);
            if (dir >= 0 ? pinned > pos : pinned < pos) return pinned;
        }
        return null;
    }

    function snapTo(at, markers, radiusMs) {
        let best = null, bestD = Infinity;
        for (const m of markers || []) {
            const d = Math.abs(m.at - at);
            if (d <= radiusMs && d < bestD) { bestD = d; best = m; }
        }
        return best;
    }

    /** The box a node may paint in, in client px: the window cut by every ancestor that clips (a player's overflow). */
    function clipBox(node) {
        const de = document.documentElement;
        const box = { left: 0, top: 0, right: de.clientWidth || window.innerWidth, bottom: window.innerHeight || de.clientHeight };
        for (let n = node.parentElement; n && n !== document.body && n !== de; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
            const r = n.getBoundingClientRect();
            if (cs.overflowX !== 'visible') { box.left = Math.max(box.left, r.left); box.right = Math.min(box.right, r.right); }
            if (cs.overflowY !== 'visible') { box.top = Math.max(box.top, r.top); box.bottom = Math.min(box.bottom, r.bottom); }
        }
        return box;
    }
    /** Sprite cell for a moment: index by stepSec from thumbs.from, row-major over cols×rows. */
    function thumbCell(thumbs, at) {
        if (!thumbs || !thumbs.url) return null;
        const step = (thumbs.stepSec || 10) * 1000;
        const from = Number.isFinite(+thumbs.from) ? +thumbs.from : at;
        const i = Math.max(0, Math.floor((at - from) / step));
        const cols = thumbs.cols || 1;
        const cx = i % cols, cy = Math.floor(i / cols);
        return { url: thumbs.url, x: cx * (thumbs.cellW || 160), y: cy * (thumbs.cellH || 90), w: thumbs.cellW || 160, h: thumbs.cellH || 90 };
    }

    /**
     * The nearest frame in a frames index for an elapsed moment (frames-json-format-1217).
     * Candidates are every sheet tile and every recent frame; the winner is the closest in
     * time, ties go to the earlier frame, and it must lie within max_distance_ms AND in the
     * same available range as the moment (a frame across a gap never illustrates it).
     * rangesElapsed is [{ from, to }] in elapsed ms; omit it to allow any candidate.
     * Returns { at, kind: 'sheet', url, x, y, w, h, cols, rows } or { at, kind: 'frame', url } or null.
     */
    function frameFor(frames, atMs, rangesElapsed) {
        if (!frames || !Number.isFinite(+atMs)) return null;
        const t = +atMs;
        const ranges = (rangesElapsed || [])
            .filter((r) => r && Number.isFinite(+r.from) && Number.isFinite(+r.to))
            .map((r) => ({ from: +r.from, to: +r.to }));
        const home = ranges.find((r) => t >= r.from && t <= r.to) || null;
        if (ranges.length && !home) return null;
        const maxD = Number.isFinite(+frames.max_distance_ms) && +frames.max_distance_ms >= 0 ? +frames.max_distance_ms : 10000;
        let best = null;
        const consider = (cand) => {
            if (!Number.isFinite(cand.at)) return;
            if (home && (cand.at < home.from || cand.at > home.to)) return;
            const d = Math.abs(cand.at - t);
            if (!best || d < best.d || (d === best.d && cand.at < best.at)) best = { ...cand, d };
        };
        for (const sh of frames.sheets || []) {
            if (!sh || !sh.url) continue;
            const cols = +sh.cols > 0 ? +sh.cols : 1;
            const tw = +sh.tile_w > 0 ? +sh.tile_w : 160;
            const th = +sh.tile_h > 0 ? +sh.tile_h : 90;
            for (const tile of sh.tiles || []) {
                const idx = Number.isFinite(+tile.index) ? +tile.index : 0;
                consider({ at: +tile.at_ms, kind: 'sheet', url: sh.url, x: (idx % cols) * tw, y: Math.floor(idx / cols) * th, w: tw, h: th, cols, rows: +sh.rows > 0 ? +sh.rows : 1 });
            }
        }
        for (const fr of frames.recent || []) {
            if (fr && fr.url) consider({ at: +fr.at_ms, kind: 'frame', url: fr.url });
        }
        return best && best.d <= maxD ? best : null;
    }

    /** The 640 px still URL for a paused/large preview: the template at the nearest frame's own moment. */
    function frameUrlFor(frames, atMs, rangesElapsed) {
        if (!frames || !frames.frame_url_template) return null;
        const f = frameFor(frames, atMs, rangesElapsed);
        if (!f) return null;
        return String(frames.frame_url_template).replace(/\{at_ms\}/g, String(Math.round(f.at)));
    }

    /** The share-at-this-moment link (plan §1): the page URL with ?t=<ISO instant>, an existing t replaced. */
    function shareUrlFor(atMs, base) {
        const url = new URL(base || (typeof location !== 'undefined' ? location.href : 'https://openvibe.live/'));
        const iso = new Date(atMs).toISOString();
        url.searchParams.set('t', iso);
        url.hash = '';
        return url.toString().replace(encodeURIComponent(iso), iso);
    }

    const ICONS = {
        start: '<path d="M3.8 12.1a8.3 8.3 0 1 0 2.5-5.9L3.8 8.5M3.8 4.2v4.2h4.2M12 7.9v4.3l3.1 1.9"/>',
        back: '<path d="M11 5.5 5.5 12 11 18.5M19 5.5 13.5 12 19 18.5"/>',
        fast: '<path d="M4 6.4v11.2L11.6 12ZM13.1 6.4v11.2L20.7 12Z"/>',
        prev: '<path d="M17.8 5.8v12.4L9.2 12ZM6.3 5.8v12.4"/>',
        next: '<path d="M6.2 5.8v12.4L14.8 12ZM17.7 5.8v12.4"/>',
        share: '<path d="M20 4 3.5 10.8l6.6 3.1 3.1 6.6Z"/><path d="M10.1 13.9l9.9-9.9"/>',
    };
    const svg = (paths, size = 19) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

    function fixture(now = Date.now()) {
        const start = now - 47 * 60 * 1000;
        const gapFrom = start + 18 * 60 * 1000, gapTo = gapFrom + 3 * 60 * 1000;
        const liveEdge = now - 4000;
        return {
            start,
            ranges: [
                { from: start, to: gapFrom, source: 'disk' },
                { from: gapTo, to: liveEdge - 5 * 60 * 1000, source: 'earlier' },
                { from: liveEdge - 4 * 60 * 1000, to: liveEdge, source: 'ram' },
            ],
            liveEdge,
            windowEnd: liveEdge + 90 * 1000,
            markers: [
                { at: start + 6 * 60 * 1000, label: 'Welcome back intro', kind: 'topic' },
                { at: start + 12 * 60 * 1000, label: 'Chat peak', kind: 'peak' },
                { at: gapTo, label: 'Back after the restart', kind: 'restart' },
                { at: gapTo + 4 * 60 * 1000, label: 'Clip: the comeback', kind: 'clip' },
                { at: liveEdge - 2 * 60 * 1000, label: 'My marker', kind: 'mine' },
            ],
            chapters: [
                { at: start + 6 * 60 * 1000, title: 'Welcome back' },
                { at: gapTo + 4 * 60 * 1000, title: 'The comeback' },
                { at: liveEdge - 9 * 60 * 1000, title: 'Q and A' },
            ],
            gaps: [{ from: gapFrom, to: gapTo, reason: 'restart' }],
            thumbs: { url: '', cols: 12, rows: 8, cellW: 160, cellH: 90, stepSec: 30, from: start },
            frames: {
                status: 'ready',
                max_distance_ms: 45000,
                sheets: [{
                    url: '/frames/demo-s000.webp', from_ms: 0, to_ms: liveEdge - start,
                    cols: 12, rows: 8, tile_w: 160, tile_h: 90,
                    tiles: Array.from({ length: 96 }, (_, i) => ({ index: i, at_ms: i * 30000 })),
                }],
                recent: [
                    { at_ms: liveEdge - start - 30000, url: '/frames/demo-recent-1.webp' },
                    { at_ms: liveEdge - start - 5000, url: '/frames/demo-recent-2.webp' },
                ],
                frame_url_template: '/frames/demo-image?at_ms={at_ms}',
            },
        };
    }

    function create(host, opts = {}) {
        styles();
        const labels = {
            start: 'Start from the beginning', back10: 'Back 10 seconds', prevMoment: 'Previous moment', nextMoment: 'Next moment', catchup: 'Catch up', golive: 'Go live',
            share: 'Share at this moment', seek: 'Seek', live: 'Live', behind: null,
            ...(opts.labels || {}),
        };
        let seg = segments(opts.timeline || {});
        let markers = normMarkers(opts.timeline || {});
        const stepKinds = Array.isArray(opts.stepKinds) && opts.stepKinds.length ? opts.stepKinds : null;
        let lastGapKey = null;
        let thumbs = (opts.timeline && opts.timeline.thumbs) || null;
        let frames = (opts.timeline && opts.timeline.frames) || opts.frames || null;
        let boundVideo = null;
        const preloaded = new Set();
        let broadcastId = opts.broadcastId != null ? String(opts.broadcastId) : (seg.broadcastId || null);
        const storedPos = (() => {
            if (!broadcastId) return null;
            try { const v = +localStorage.getItem(`ovt-pos:${broadcastId}`); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; }
        })();
        let position = clamp(Number.isFinite(+opts.position) ? +opts.position : (storedPos != null && seekable(seg, storedPos) ? storedPos : seg.liveEdge), seg.start, Math.max(seg.liveEdge, seg.start));
        let saveAt = 0;
        function savePosition(force = false) {
            if (!broadcastId) return;
            try {
                if (position >= seg.liveEdge - 2000) { localStorage.removeItem(`ovt-pos:${broadcastId}`); return; }
                const now = Date.now();
                if (force || now - saveAt >= 5000) { saveAt = now; localStorage.setItem(`ovt-pos:${broadcastId}`, String(Math.round(position))); }
            } catch { /* private mode: resume is a courtesy, never a fault */ }
        }
        let scrubbing = false, scrubAt = null, snappedTo = null, catchUp = false, destroyed = false, landing = null;
        // framesUrl (plan-one-player §5.1): the pictures come from OVSeekPreview (ov-seek-preview, loaded by the page or by
        // OVPlayer); without it, or until it answers, the hover shows the time alone. Pictures given in the timeline win:
        // while the last timeline named frames or thumbs (explicit), a late answer is kept for later but never painted.
        let fetched = null;
        let explicit = !!(frames || thumbs);
        const previewLoad = opts.framesUrl && !explicit && globalThis.OVSeekPreview ? globalThis.OVSeekPreview.load(String(opts.framesUrl), {
            onChange(r) {
                if (destroyed) return;
                fetched = r;
                if (explicit) return;
                frames = r.frames || null; thumbs = r.thumbs || null; preloaded.clear();
            },
        }) : null;
        const seekHooks = [];
        const landingCancels = new Set();   // pending seek measurements: destroy() cancels them all

        const root = el('div', 'ovtl' + (opts.compact === false ? '' : ' is-compact'));
        const wrap = el('div', 'ovtl-trackwrap');
        const track = el('div', 'ovtl-track');
        track.setAttribute('role', 'slider');
        track.setAttribute('tabindex', '0');
        track.setAttribute('aria-label', labels.seek);
        const preview = el('div', 'ovtl-preview');
        preview.setAttribute('aria-hidden', 'true');
        const thumbEl = el('div', 'ovtl-thumb is-empty', '');
        thumbEl.innerHTML = svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9.5h18M3 14.5h18M7.5 5v14M16.5 5v14"/>', 34);
        const pTitle = el('b');
        const pBadge = el('span', 'ovtl-preview-badge');
        const pSub = el('span');
        const pChap = el('span', 'ovtl-preview-c');
        const pText = el('div', 'ovtl-preview-t');
        pBadge.style.display = '';
        pText.append(pBadge, pTitle, pSub, pChap);
        preview.append(thumbEl, pText);
        const times = el('div', 'ovtl-times');
        const tStart = el('span', 'ovtl-t0');
        const tBehind = el('span', 'ovtl-behind');
        const tEnd = el('span', 'ovtl-t1');
        times.append(tStart, tBehind, tEnd);
        const controls = el('div', 'ovtl-controls');
        const mkBtn = (cls, icon, text, title) => {
            const b = el('button', `ovtl-btn ${cls}`);
            b.type = 'button';
            b.setAttribute('aria-label', title);
            b.title = text;
            if (icon) b.insertAdjacentHTML('beforeend', svg(ICONS[icon]));
            const s = el('span', 'ovtl-btn-t', text);
            b.appendChild(s);
            return b;
        };
        // Each button says what it is in its class (ovtl-start … ovtl-share, Go live is-golive), so a host's row finds it
        // wherever it is kept (ov-player-row.js), whatever the words.
        const btnStart = mkBtn('ovtl-start', 'start', labels.start, labels.start);
        const btnBack = mkBtn('ovtl-back', 'back', '−10s', labels.back10);
        const btnPrev = mkBtn('ovtl-prev', 'prev', labels.prevMoment, labels.prevMoment);
        const btnNext = mkBtn('ovtl-next', 'next', labels.nextMoment, labels.nextMoment);
        const btnCatch = mkBtn('ovtl-catchup', 'fast', `${labels.catchup} 1.1×`, `${labels.catchup} at 1.1× until live`);
        btnCatch.setAttribute('aria-pressed', 'false');
        const btnLive = mkBtn('is-golive', null, labels.golive, labels.golive);
        btnLive.querySelector('.ovtl-btn-t').before(el('span', 'ovtl-dot'));
        const btnShare = mkBtn('ovtl-share', 'share', 'Share', labels.share);
        controls.append(btnStart, btnBack, btnPrev, btnNext, btnCatch, btnLive, btnShare);
        const vod = opts.mode === 'vod';
        if (vod) { btnCatch.style.display = 'none'; btnLive.style.display = 'none'; }
        wrap.append(preview, track, times);
        root.append(wrap, controls);
        host.appendChild(root);

        // The live "Back soon" card (M29): calm, in place, offering nothing else — the broadcast is
        // held, never ended, while its next part is missing. Hidden unless the stream is down.
        const gapCard = el('div', 'ovtl-gapcard');
        gapCard.hidden = true;
        gapCard.setAttribute('aria-live', 'polite');
        const gcText = el('span', 'ovtl-gapcard-t');
        gapCard.append(el('b', '', 'Back soon'), gcText, el('span', 'ovtl-gapcard-s', 'This stream will continue right here when it returns.'));
        root.insertBefore(gapCard, wrap);
        let liveOverride;   // undefined: derive from the timeline; null: forced up; {at, reason}: forced down
        let gapTimer = null;
        function paintGapCard() {
            const st = (opts.gapCard === false || opts.mode === 'vod') ? null : (liveOverride !== undefined ? liveOverride : liveGap(seg));
            if (!st) {
                gapCard.hidden = true;
                root.classList.remove('is-live-gap');
                if (gapTimer) { clearInterval(gapTimer); gapTimer = null; }
                return;
            }
            gcText.textContent = `Dropped ${agoText(Date.now() - st.at)} ago \u00b7 ${LIVE_GAP_REASONS[st.reason] || LIVE_GAP_REASONS.unknown}`;
            gapCard.hidden = false;
            root.classList.add('is-live-gap');
            if (!gapTimer) gapTimer = setInterval(paintGapCard, 15000);
        }

        const pct = (at) => ((clamp(at, seg.start, seg.end) - seg.start) / Math.max(1, seg.end - seg.start)) * 100;
        const atForPct = (p) => seg.start + (clamp(p, 0, 100) / 100) * (seg.end - seg.start);

        let segEls = [], fillEls = [], head = null;
        function drawSegments() {
            for (const n of track.querySelectorAll('.ovtl-seg,.ovtl-marker,.ovtl-head')) n.remove();
            segEls = []; fillEls = [];
            const put = (cls, from, to, attrs = {}) => {
                const d = el('div', `ovtl-seg ${cls}`);
                d.style.left = `${pct(from)}%`;
                d.style.width = `${Math.max(0, pct(to) - pct(from))}%`;
                for (const [k, v] of Object.entries(attrs)) d.dataset[k] = v;
                track.appendChild(d);
                segEls.push({ el: d, from, to });
                return d;
            };
            const base = el('div', 'ovtl-seg is-gap');
            base.style.left = '0%'; base.style.width = '100%';
            track.appendChild(base);
            for (const r of seg.ranges) {
                const d = put('is-range', r.from, r.to, r.source ? { source: r.source } : {});
                const fill = el('div', 'ovtl-fill');
                d.appendChild(fill);
                fillEls.push({ el: fill, from: r.from, to: r.to });
            }
            for (const g of seg.gaps) put('is-gap', g.from, g.to);
            if (seg.tail) put('is-tail', seg.tail.from, seg.tail.to);
            for (const m of markers) {
                const tick = el('span', 'ovtl-marker');
                tick.style.left = `${pct(m.at)}%`;
                if (m.kind) tick.dataset.kind = m.kind;
                if (m.label) tick.title = m.label;
                track.appendChild(tick);
            }
            head = el('div', 'ovtl-head');
            track.appendChild(head);
            tStart.textContent = '0:00';
            tEnd.textContent = vod ? elapsed(seg.liveEdge - seg.start) : labels.live;
        }

        function paintPosition() {
            const at = scrubbing && scrubAt != null ? scrubAt : position;
            if (head) head.style.left = `${pct(at)}%`;
            for (const f of fillEls) {
                const k = clamp((at - f.from) / Math.max(1, f.to - f.from), 0, 1);
                f.el.style.transform = `scaleX(${k})`;
            }
            const behind = seg.liveEdge - at;
            tBehind.textContent = vod
                ? (behind <= 1000 ? '' : `${elapsed(behind)} left`)
                : (behind <= 1000 ? labels.live : behindLabel(at, seg.liveEdge));
            tBehind.classList.toggle('is-live', !vod && behind <= 1000);
            track.setAttribute('aria-valuemin', String(seg.start));
            track.setAttribute('aria-valuemax', String(seg.liveEdge));
            track.setAttribute('aria-valuenow', String(Math.round(at)));
            track.setAttribute('aria-valuetext', vod
                ? `${elapsed(at - seg.start)} of ${elapsed(seg.liveEdge - seg.start)}`
                : `${clock(at)}, ${behindLabel(at, seg.liveEdge)}`);
            btnLive.disabled = behind <= 1000;
            btnCatch.disabled = behind <= 1000;
            if (catchUp && behind <= 1000) setCatchUp(false);
            const first = seg.ranges[0];
            btnStart.disabled = !first || at <= first.from + 250;
            btnNext.disabled = stepPlayable(seg, markers, at, 1, stepKinds) == null;
            btnPrev.disabled = stepPlayable(seg, markers, at, -1, stepKinds) == null;
            paintGapCard();
            if (boundVideo && !boundVideo.paused && !scrubbing) savePosition();
            const gap = gapAt(seg, at);
            const gapKey = gap ? `${gap.from}:${gap.to}:${gap.reason || ''}` : '';
            root.classList.toggle('is-in-gap', !!gap);
            if (gapKey !== lastGapKey) {
                lastGapKey = gapKey;
                if (opts.onGapChange) { try { opts.onGapChange(gap); } catch { /* a host hook must not break the paint */ } }
            }
        }

        function emitSeek(at, how) {
            // No watchable range (empty or all-invalid snapshot): seeking has nowhere to land —
            // suppress the callback entirely instead of dispatching one at seg.start (M28 re-check).
            if (!seg.ranges.length) return position;
            const dir = at > position ? 1 : at < position ? -1 : 0;
            const pinned = pinSeekable(seg, at, dir);
            position = pinned;
            savePosition(true);
            if (opts.onSeek) opts.onSeek(pinned, how);
            for (const h of seekHooks.slice()) { try { h(pinned, how); } catch { /* a host hook must not break the seek */ } }
            paintPosition();
            return pinned;
        }

        function onSeek(listener) {
            if (typeof listener !== 'function') return () => {};
            const hook = (at, how) => { try { listener(at, how); } catch { /* a listener must not break a seek */ } };
            seekHooks.push(hook);
            return () => { const i = seekHooks.indexOf(hook); if (i >= 0) seekHooks.splice(i, 1); };
        }

        function setCatchUp(on) {
            catchUp = !!on;
            btnCatch.setAttribute('aria-pressed', catchUp ? 'true' : 'false');
            if (opts.onAction) opts.onAction('catchup', position, catchUp);
        }

        btnLive.addEventListener('click', () => { emitSeek(seg.liveEdge, 'button'); if (opts.onAction) opts.onAction('golive', position); });
        btnBack.addEventListener('click', () => { emitSeek(position - 10000, 'button'); if (opts.onAction) opts.onAction('back10', position); });
        btnStart.addEventListener('click', () => { const f = seg.ranges[0]; if (f) emitSeek(f.from, 'button'); if (opts.onAction) opts.onAction('start', position); });
        btnNext.addEventListener('click', () => { const to = stepPlayable(seg, markers, position, 1, stepKinds); if (to == null) return; emitSeek(to, 'button'); if (opts.onAction) opts.onAction('nextMoment', position); });
        btnPrev.addEventListener('click', () => { const to = stepPlayable(seg, markers, position, -1, stepKinds); if (to == null) return; emitSeek(to, 'button'); if (opts.onAction) opts.onAction('prevMoment', position); });
        btnCatch.addEventListener('click', () => { if (!btnCatch.disabled) setCatchUp(!catchUp); });
        btnShare.addEventListener('click', async () => {
            const url = opts.shareUrl ? opts.shareUrl(position) : shareUrlFor(position);
            if (opts.onShare) opts.onShare(url, position);
            else if (navigator.clipboard && navigator.clipboard.writeText) {
                try {
                    await navigator.clipboard.writeText(url);
                    const s = btnShare.querySelector('.ovtl-btn-t');
                    const was = s.textContent;
                    s.textContent = 'Link copied';
                    setTimeout(() => { s.textContent = was; }, 1600);
                } catch { /* the host owns failures; the action still reports */ }
            }
            if (opts.onAction) opts.onAction('share', position, url);
        });

        function rangesElapsed(zero) {
            return seg.ranges.map((r) => ({ from: r.from - zero, to: r.to - zero }));
        }
        // The pictures of the moment last asked for: the host's index for its recording part (framesAt) with that part's
        // zero, else the one index from the start.
        let pics = [];
        function previewCell(at, large) {
            const r = opts.framesAt && opts.framesAt(at);
            const [fr, zero] = pics = r && r.frames ? [r.frames, +r.offset] : [frames, seg.start];
            if (opts.thumbAt) return opts.thumbAt(at);
            if (fr) {
                const rs = rangesElapsed(zero);
                if (large) {
                    const u = frameUrlFor(fr, at - zero, rs);
                    if (u) return { url: u, cover: true };
                }
                return frameFor(fr, at - zero, rs);
            }
            return thumbCell(thumbs, at);
        }
        // Sheets near the pointer preload once each, so hovering never waits and never storms:
        // the sheet holding the moment and its two neighbours, plus recent frames within reach.
        function preloadAround(frames, zero, at) {
            if (!frames || destroyed) return;
            const elapsedMs = at - zero;
            const sheets = (frames.sheets || []).filter((sh) => sh && sh.url);
            if (sheets.length) {
                let idx = sheets.findIndex((sh) => elapsedMs >= +sh.from_ms && elapsedMs <= +sh.to_ms);
                if (idx < 0) {
                    let bd = Infinity; idx = 0;
                    sheets.forEach((sh, i) => {
                        const d = Math.abs((+sh.from_ms + +sh.to_ms) / 2 - elapsedMs);
                        if (d < bd) { bd = d; idx = i; }
                    });
                }
                for (const j of [idx - 1, idx, idx + 1]) {
                    const sh = sheets[j];
                    if (sh && !preloaded.has(sh.url)) { preloaded.add(sh.url); const im = new Image(); im.src = sh.url; }
                }
            }
            const maxD = Number.isFinite(+frames.max_distance_ms) ? +frames.max_distance_ms : 10000;
            for (const fr of frames.recent || []) {
                if (fr && fr.url && Math.abs(+fr.at_ms - elapsedMs) <= maxD && !preloaded.has(fr.url)) {
                    preloaded.add(fr.url); const im = new Image(); im.src = fr.url;
                }
            }
        }
        function paintThumb(cell, at) {
            if (cell && cell.url) {
                thumbEl.classList.remove('is-empty');
                const dispW = thumbEl.clientWidth || 168;
                if (cell.cover || cell.kind === 'frame') {
                    thumbEl.style.backgroundImage = `url("${cell.url}")`;
                    thumbEl.style.backgroundSize = 'cover';
                    thumbEl.style.backgroundPosition = '50% 50%';
                    thumbEl.style.backgroundPositionX = '';
                    thumbEl.style.backgroundPositionY = '';
                } else {
                    const scale = dispW / (cell.w || 160);
                    const cols = cell.cols || (thumbs ? thumbs.cols : 1), rows = cell.rows || (thumbs ? thumbs.rows : 1);
                    thumbEl.style.backgroundImage = `url("${cell.url}")`;
                    thumbEl.style.backgroundSize = `${Math.round(cols * dispW)}px ${Math.round(rows * scale * (cell.h || 90))}px`;
                    thumbEl.style.backgroundPosition = '';
                    thumbEl.style.backgroundPositionX = `${-cell.x * scale}px`;
                    thumbEl.style.backgroundPositionY = `${-cell.y * scale}px`;
                }
                thumbEl.style.display = '';
                preloadAround(...pics, at);
            } else {
                thumbEl.style.backgroundImage = '';
                thumbEl.style.backgroundSize = '';
                thumbEl.style.backgroundPosition = '';
                thumbEl.style.backgroundPositionX = '';
                thumbEl.style.backgroundPositionY = '';
                thumbEl.classList.add('is-empty');
                thumbEl.style.display = 'grid';
            }
        }
        // A moment with no picture: 'box' keeps the picture's place with the quiet glyph, 'time' shows the words alone (and
        // the chapter the moment is in). Unset, a host that gives any picture source keeps the box, as before; one that
        // gives none never had a picture to show, so the box is left out.
        const emptyBox = () => (opts.emptyPicture ? opts.emptyPicture === 'box'
            : !!(opts.thumbAt || opts.framesAt || opts.framesUrl || frames || thumbs));
        let shown = null;   // the open preview's arguments, for repaintPreview()
        function showPreview(at, xPx, large, fingerY) {
            shown = [at, xPx, large, fingerY];
            const inTail = seg.tail && at > seg.tail.from;
            const cell = inTail ? null : previewCell(at, large);
            const textOnly = !(cell && cell.url) && !emptyBox();
            preview.classList.toggle('is-text', textOnly);
            preview.classList.toggle('is-finger', fingerY != null);
            const nearMarker = snapTo(at, markers, opts.snapMs || 5000);
            const hoverGap = gapAt(seg, at);
            // The marker label the second line names, if any: the chapter line is left out only when it is that same name.
            const named = !hoverGap && (vod || !inTail) && nearMarker && nearMarker.label ? nearMarker.label : null;
            if (hoverGap) {
                pBadge.textContent = markerBadge('gap');
                pTitle.textContent = vod ? elapsed(at - seg.start) : clock(at);
                pSub.textContent = `${(hoverGap.reason && GAP_REASONS[hoverGap.reason]) || 'Gap in the stream'} · ${elapsed(hoverGap.to - hoverGap.from)}`;
            } else {
                const badge = nearMarker ? markerBadge(nearMarker.kind || (nearMarker.label ? '' : 'highlight')) : '';
                pBadge.textContent = badge;
                if (vod) {
                    pTitle.textContent = elapsed(at - seg.start);
                    pSub.textContent = nearMarker && nearMarker.label ? nearMarker.label : `${elapsed(at - seg.start)} of ${elapsed(seg.liveEdge - seg.start)}`;
                } else {
                    pTitle.textContent = clock(at);
                    pSub.textContent = `${elapsed(at - seg.start)} · ${inTail ? 'Not recorded yet' : nearMarker && nearMarker.label ? nearMarker.label : behindLabel(at, seg.liveEdge)}`;
                }
            }
            const chapter = textOnly ? markers.filter((m) => m.kind === 'chapter' && m.label && m.at <= at).pop() : null;
            pChap.textContent = chapter && chapter.label !== named ? chapter.label : '';
            fitPreview(xPx, fingerY, textOnly);
            paintThumb(cell, at);
            preview.classList.add('is-show');
            root.classList.add('is-previewing');
        }
        // The preview never leaves what clips the bar (a player's box, else the window): above the bar when there is
        // room; else the picture beside the time, then a smaller picture, then the time alone. On touch it ends 24 px
        // above the finger (a fingertip is about 44 px): every smaller size is tried first, and only when not even the time
        // alone fits that far up does it come down, never out of the box. Sideways it keeps 4 px inside the bar and that box.
        function fitPreview(xPx, fingerY, textOnly) {
            const r = wrap.getBoundingClientRect();
            const box = clipBox(wrap);
            preview.classList.remove('is-side', 'is-small', 'is-tight');
            preview.style.bottom = '';
            const raise = fingerY == null ? 0 : Math.max(0, Math.ceil((r.top - 8) - (fingerY - 24)));
            const room = r.top - 8 - raise - box.top - 2;
            for (const step of textOnly ? ['is-tight'] : ['is-side', 'is-small', 'is-tight']) {
                if (preview.offsetHeight <= room) break;
                preview.classList.add(step);
            }
            const over = Math.max(0, preview.offsetHeight - room);
            if (raise || over) preview.style.bottom = `calc(100% + ${8 + raise - Math.ceil(over)}px)`;
            const half = (preview.offsetWidth || 168) / 2;
            const lo = Math.max(box.left, r.left) - r.left + half + 4;
            const hi = Math.min(box.right, r.right) - r.left - half - 4;
            preview.style.marginLeft = `${-half}px`;
            preview.style.left = `${hi < lo ? (lo + hi) / 2 : clamp(xPx, lo, hi)}px`;
        }
        function hidePreview() { shown = null; preview.classList.remove('is-show'); root.classList.remove('is-previewing'); }

        let raf = 0, pendingX = null, pendingPointer = null, pendingY = null;
        /** The time under a pointer at xPx; while scrubbing it is also where letting go will land. Null without a width. */
        function pointTo(xPx, pointerType) {
            const r = track.getBoundingClientRect();
            if (!r.width) return null;
            let at = atForPct(((xPx - r.left) / r.width) * 100);
            if (scrubbing) {
                // A snap you have to hit within a second of time is no snap on a phone (5 s is under a
                // pixel of track): the radius is the wider of snapMs and 14 px of the track.
                const radius = Math.max(opts.snapMs || 5000, ((seg.end - seg.start) * 14) / Math.max(1, r.width));
                const snapped = snapTo(at, markers, radius);
                if (snapped) at = snapped.at;
                if (pointerType === 'touch' && snapped !== snappedTo && navigator.vibrate) navigator.vibrate(6);
                snappedTo = snapped;
                scrubAt = clamp(at, seg.start, seg.end);
            }
            return at;
        }
        function schedulePaint(xPx, pointer, yPx) {
            pendingX = xPx; pendingPointer = pointer; pendingY = yPx;
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                if (destroyed) return;
                const x = pendingX, pointerType = pendingPointer;
                const at = pointTo(x, pointerType);
                if (at == null) return;
                if (scrubbing) paintPosition();
                showPreview(at, x - wrap.getBoundingClientRect().left, !!(boundVideo && boundVideo.paused), pointerType === 'touch' && Number.isFinite(pendingY) ? pendingY : null);
            });
        }

        track.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button > 0) return;
            scrubbing = true; snappedTo = null;
            root.classList.add('is-scrubbing');
            try { track.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
            schedulePaint(e.clientX, e.pointerType, e.clientY);
            e.preventDefault();
        });
        track.addEventListener('pointermove', (e) => {
            if (scrubbing) schedulePaint(e.clientX, e.pointerType, e.clientY);
            else if (e.pointerType === 'mouse') schedulePaint(e.clientX, e.pointerType, e.clientY);
        });
        const endScrub = (commit, e) => {
            if (!scrubbing) return;
            // A quick tap is over before the next frame (12-28: a trackpad's press and release within one frame sought nothing,
            // as only the frame read the pointer): what a frame still owes is read here, where the pointer was let go.
            if (raf) { cancelAnimationFrame(raf); raf = 0; if (commit) pointTo(e && Number.isFinite(e.clientX) ? e.clientX : pendingX, pendingPointer); }
            const at = scrubAt;
            scrubbing = false; scrubAt = null; snappedTo = null;
            root.classList.remove('is-scrubbing');
            hidePreview();
            if (commit && at != null) emitSeek(at, 'scrub');
            else paintPosition();
        };
        track.addEventListener('pointerup', (e) => endScrub(true, e));
        track.addEventListener('pointercancel', () => endScrub(false));
        track.addEventListener('pointerleave', () => { if (!scrubbing) hidePreview(); });
        track.addEventListener('keydown', (e) => {
            const step = e.shiftKey ? 60000 : 10000;
            let target = null;
            if (e.key === 'ArrowLeft') target = position - step;
            else if (e.key === 'ArrowRight') target = position + step;
            else if (e.key === 'Home') target = seg.ranges[0] ? seg.ranges[0].from : seg.start;
            else if (e.key === 'End') target = seg.liveEdge;
            else if (e.key === 'PageDown') target = position - (seg.end - seg.start) / 10;
            else if (e.key === 'PageUp') target = position + (seg.end - seg.start) / 10;
            if (target == null) return;
            e.preventDefault();
            emitSeek(target, 'key');
        });

        drawSegments();
        paintPosition();

        return {
            setTimeline(timeline) {
                seg = segments(timeline || {});
                if (!broadcastId && seg.broadcastId) broadcastId = seg.broadcastId;
                markers = normMarkers(timeline || {});
                explicit = !!(timeline && (timeline.frames || timeline.thumbs));
                const from = explicit ? timeline : fetched;
                thumbs = (from && from.thumbs) || null;
                const nextFrames = (from && from.frames) || null;
                if (nextFrames !== frames) { frames = nextFrames; preloaded.clear(); }
                position = clamp(position, seg.start, Math.max(seg.liveEdge, seg.start));
                drawSegments();
                paintPosition();
            },
            setPosition(ms) {
                position = clamp(Number.isFinite(+ms) ? +ms : position, seg.start, Math.max(seg.liveEdge, seg.start));
                if (!scrubbing) paintPosition();
            },
            seek(ms, how = 'api') { return emitSeek(+ms, how); },
            onSeek(listener) { return onSeek(listener); },
            position: () => position,
            segments: () => seg,
            /** The chapter starts on this timeline, for a host-drawn chapter list ([] when none). */
            chapters() {
                return markers.filter((m) => m.kind === 'chapter').map((m) => ({ at: m.at, label: m.label || '', ...(m.id ? { id: m.id } : {}) }));
            },
            /** The gap the playhead sits in right now, or null (for a reconnecting overlay). */
            inGap() { return gapAt(seg, position); },
            /**
             * Force the live gap card's state ({ at|atMs, reason } down, null up); omit to derive it
             * from the timeline's broadcast lifecycle again. Live mode only (never in VOD).
             */
            setLiveGap(state) {
                liveOverride = state == null ? null : { at: Number.isFinite(+state.at) ? +state.at : Date.parse(state.atMs || ''), reason: state.reason || 'unknown' };
                if (state != null && !Number.isFinite(liveOverride.at)) liveOverride = { at: Date.now(), reason: state.reason || 'unknown' };
                paintGapCard();
            },
            /** The live interruption currently shown ({ at, reason }), or null while the stream is up. */
            liveGapState() { return (opts.gapCard === false || opts.mode === 'vod') ? null : (liveOverride !== undefined ? liveOverride : liveGap(seg)); },
            /** The last measured seek landing (see measureLanding), or null before one; bindVideo's onLanded arms it. */
            landing: () => landing,
            bindVideo(video, { startMs, onLanded = opts.onLanded, landingToleranceMs = opts.landingToleranceMs } = {}) {
                const base = Number.isFinite(+startMs) ? +startMs : seg.start;
                let cancelLanding = null, pending = null;
                const api = this;
                // A seek before the media knows its length (no metadata yet: preload=none, a slow line) is kept and done
                // once it does; set at once it lands at 0. Until then the bar stays where it was sent, not at the media's 0.
                const settle = () => { if (pending == null || video.readyState < 1) return; const s = pending; pending = null; try { video.currentTime = s; } catch { /* still settling */ } };
                const onTime = () => {
                    if (scrubbing || pending != null) return;
                    api.setPosition(base + video.currentTime * 1000);
                    // Playing across a gap (M29): skip it smoothly to the next part instead of
                    // landing the playhead in dead air. Scrubbing and paused playback never skip.
                    if (opts.skipGaps === false || video.paused) return;
                    const g = gapAt(seg, position);
                    if (g && seekable(seg, g.to)) {
                        const landed = emitSeek(g.to, 'gap-skip');
                        if (opts.onGapSkip) { try { opts.onGapSkip(g, landed); } catch { /* a host hook must not break the skip */ } }
                    }
                };
                const onPause = () => savePosition(true);
                const hook = (at) => {
                    // Off unless the host asks: a newer seek supersedes the one still being measured.
                    if (typeof onLanded === 'function' && !destroyed) {
                        if (cancelLanding) cancelLanding();
                        const cancel = measureLanding(video, {
                            target: at, base, seg, toleranceMs: landingToleranceMs,
                            onResult: (r) => {
                                landingCancels.delete(cancel);
                                if (cancelLanding === cancel) cancelLanding = null;
                                if (destroyed) return;
                                landing = r; root.dataset.landing = r.status; onLanded(r);
                            },
                        });
                        cancelLanding = cancel;
                        landingCancels.add(cancel);
                    }
                    pending = Math.max(0, (at - base) / 1000);
                    settle();
                };
                seekHooks.push(hook);
                boundVideo = video;
                video.addEventListener('timeupdate', onTime);
                video.addEventListener('pause', onPause);
                video.addEventListener('loadedmetadata', settle);
                video.addEventListener('durationchange', settle);
                return () => {
                    if (cancelLanding) { cancelLanding(); landingCancels.delete(cancelLanding); cancelLanding = null; }
                    if (boundVideo === video) boundVideo = null;
                    video.removeEventListener('timeupdate', onTime);
                    video.removeEventListener('pause', onPause);
                    video.removeEventListener('loadedmetadata', settle);
                    video.removeEventListener('durationchange', settle);
                    const i = seekHooks.indexOf(hook);
                    if (i >= 0) seekHooks.splice(i, 1);
                };
            },
            /**
             * Draw the open preview again where it is, asking for its picture again (a host's thumbAt that has since seen
             * the picture fail returns null, and the picture goes). True when a preview was open; nothing is drawn otherwise.
             */
            repaintPreview() {
                if (!shown || destroyed) return false;
                showPreview(...shown);
                return true;
            },
            /** The hover pictures' source: 'loading' | 'ready' | 'pending' | 'time' with framesUrl, else null. */
            preview: () => (previewLoad ? previewLoad.state() : null),
            destroy() {
                destroyed = true;
                if (previewLoad) previewLoad.stop();
                for (const cancel of [...landingCancels]) cancel();
                landingCancels.clear();
                if (raf) cancelAnimationFrame(raf);
                if (gapTimer) clearInterval(gapTimer);
                savePosition(true);
                root.remove();
            },
        };
    }

    /**
     * Multi-view by wall clock: timelines of co-streamers follow one shared UTC position.
     * Seeking any member aligns the others; destroy() removes every subscription and media listener.
     */
    function syncGroup(controllers, opts = {}) {
        const rawControllers = Array.isArray(controllers) ? controllers : [];
        const rawVideos = Array.isArray(opts.videos) ? opts.videos : [];
        const pairs = [];
        for (let i = 0; i < rawControllers.length; i += 1) {
            const ctrl = rawControllers[i];
            if (ctrl && typeof ctrl.onSeek === 'function' && typeof ctrl.seek === 'function' && typeof ctrl.position === 'function') {
                pairs.push({ ctrl, video: rawVideos[i] || null });
            }
        }
        const members = pairs.map((p) => p.ctrl);
        const videos = pairs.map((p) => p.video);
        const toleranceMs = Number.isFinite(Number(opts.toleranceMs)) ? Math.max(0, Number(opts.toleranceMs)) : 350;
        const report = typeof opts.onSync === 'function' ? opts.onSync : null;
        let syncing = false;
        let desiredPlaying = false;
        let leaderIndex = -1;
        const offs = [];
        const videoOffs = [];
        const expected = new Map();
        const failedAlign = new Map();
        const expectRequest = (video, kind) => {
            if (!video) return null;
            let e = expected.get(video);
            if (!e) { e = { play: new Set(), pause: new Set() }; expected.set(video, e); }
            const token = { kind, live: true };
            e[kind].add(token);
            return token;
        };
        const settle = (video, token) => {
            if (!token || !token.live) return;
            token.live = false;
            const e = expected.get(video);
            if (e) e[token.kind].delete(token);
        };
        const take = (video, kind) => {
            const e = expected.get(video);
            if (!e || !e[kind].size) return false;
            const token = e[kind].values().next().value;
            e[kind].delete(token);
            token.live = false;
            return true;
        };
        const requestPlay = (video) => {
            if (!video || typeof video.play !== 'function' || video.paused === false) return;
            const token = expectRequest(video, 'play');
            try { const p = video.play(); if (p && p.catch) p.catch(() => { settle(video, token); }); }
            catch { settle(video, token); }
        };
        const requestPause = (video) => {
            if (!video || typeof video.pause !== 'function' || video.paused === true) return;
            const token = expectRequest(video, 'pause');
            try { video.pause(); } catch { settle(video, token); }
        };
        function within(ctrl, at, landed) {
            const pos = Number.isFinite(Number(landed)) ? Number(landed) : Number(ctrl.position());
            return Number.isFinite(pos) && Math.abs(pos - at) <= toleranceMs;
        }
        function apply(source, at, how) {
            const target = Number(at);
            if (syncing || !Number.isFinite(target)) return;
            const sourceIndex = members.indexOf(source);
            if (sourceIndex >= 0) leaderIndex = sourceIndex;
            syncing = true;
            let aligned = true;
            try {
                for (const m of members) {
                    if (m === source) continue;
                    const landed = m.seek(target, 'group');
                    if (!within(m, target, landed)) aligned = false;
                }
                if (report) { try { report(target, how, source, aligned); } catch { /* host hook must not break alignment */ } }
            } finally { syncing = false; }
        }
        function syncSeek(at, how = 'group') {
            const target = Number(at);
            if (syncing || !Number.isFinite(target)) return false;
            syncing = true;
            let aligned = true;
            try {
                for (const m of members) {
                    const landed = m.seek(target, how);
                    if (!within(m, target, landed)) aligned = false;
                }
                if (report) { try { report(target, how, null, aligned); } catch { /* host hook */ } }
            } finally { syncing = false; }
            return aligned;
        }
        function bindVideo(video, ctrl, index) {
            if (!video || typeof video.addEventListener !== 'function') return;
            const onPlay = () => {
                if (take(video, 'play')) {
                    // Our own play request arrived late (possibly after the group paused). Never elect it leader.
                    if (!desiredPlaying) requestPause(video);
                    return;
                }
                if (syncing) return;
                if (!desiredPlaying) {
                    desiredPlaying = true;
                    leaderIndex = index;
                    const at = Number(ctrl.position());
                    syncing = true;
                    try {
                        if (Number.isFinite(at)) {
                            for (let j = 0; j < members.length; j += 1) {
                                if (j === index) continue;
                                members[j].seek(at, 'group');
                            }
                        }
                        for (let j = 0; j < members.length; j += 1) {
                            if (j !== index) requestPlay(videos[j]);
                        }
                    } finally { syncing = false; }
                    return;
                }
                if (leaderIndex === index) return;
                const leaderCtrl = leaderIndex >= 0 ? members[leaderIndex] : null;
                if (!leaderCtrl) { leaderIndex = index; return; }
                const at = Number(leaderCtrl.position());
                if (Number.isFinite(at) && Math.abs(Number(ctrl.position()) - at) > toleranceMs) {
                    syncing = true;
                    try { ctrl.seek(at, 'group'); } finally { syncing = false; }
                }
            };
            const onPause = () => {
                if (take(video, 'pause')) {
                    // A stale pause request arrived after the group resumed: restore this panel.
                    if (desiredPlaying) requestPlay(video);
                    return;
                }
                if (syncing || !desiredPlaying) return;
                desiredPlaying = false;
                syncing = true;
                try {
                    for (let j = 0; j < members.length; j += 1) {
                        if (j !== index) requestPause(videos[j]);
                    }
                } finally { syncing = false; }
            };
            video.addEventListener('play', onPlay);
            video.addEventListener('pause', onPause);
            videoOffs.push(() => { video.removeEventListener('play', onPlay); video.removeEventListener('pause', onPause); });
        }
        for (let i = 0; i < pairs.length; i += 1) {
            bindVideo(videos[i], members[i], i);
            if (videos[i] && videos[i].paused === false && !desiredPlaying) { desiredPlaying = true; leaderIndex = i; }
        }
        for (const c of members) offs.push(c.onSeek((at, how) => apply(c, at, how)));
        const leaderAt = () => (leaderIndex >= 0 && leaderIndex < members.length ? leaderIndex : 0);
        const rangeKey = (ctrl) => {
            try {
                const seg = typeof ctrl.segments === 'function' ? ctrl.segments() : null;
                return JSON.stringify(seg && Array.isArray(seg.ranges) ? seg.ranges : seg || null);
            } catch { return ''; }
        };
        function align() {
            if (!members.length) return false;
            const baseIndex = leaderAt();
            const base = Number(members[baseIndex].position());
            if (!Number.isFinite(base)) return false;
            let aligned = true;
            for (let i = 0; i < members.length; i += 1) {
                if (i === baseIndex) continue;
                const m = members[i];
                const pos = Number(m.position());
                if (Number.isFinite(pos) && Math.abs(pos - base) <= toleranceMs) { failedAlign.delete(m); continue; }
                const key = rangeKey(m);
                const prev = failedAlign.get(m);
                if (prev && prev.base === base && prev.range === key) { aligned = false; continue; }
                let landed;
                syncing = true;
                try { landed = m.seek(base, 'drift'); } catch { landed = NaN; } finally { syncing = false; }
                if (within(m, base, landed)) failedAlign.delete(m);
                else { failedAlign.set(m, { base, range: key }); aligned = false; }
            }
            return aligned;
        }
        return {
            members,
            position: () => (members.length ? members[leaderAt()].position() : null),
            seek: syncSeek,
            align,
            destroy() {
                for (const off of offs) { try { off(); } catch { /* */ } }
                for (const off of videoOffs) { try { off(); } catch { /* */ } }
                offs.length = 0; videoOffs.length = 0; failedAlign.clear(); expected.clear();
            },
        };
    }

    const api = {
        create, syncGroup, segments, normRanges, seekable, pinSeekable, gapAt, liveGap, measureLanding, normMarkers, markerBadge, cardFor, snapTo, stepMarker, stepPlayable, thumbCell, frameFor, frameUrlFor, shareUrlFor,
        clock, behindLabel, elapsed, fixture,
    };
    root.OpenVibeTimeline = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
