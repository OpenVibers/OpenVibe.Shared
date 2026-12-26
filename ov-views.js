/* openvibe-shared/ov-views.js: views on every site (2026-12-16; the owner: "two viewer counts kinda like YouTube …
 * Only show real view counts to the creators and admins", and "people scrolling past the feed … seeing or hovering one
 * or bots counts as a view").
 *
 * OpenVibe.Media's view store (https://openvibe.media/api/v1/views) counts one public number and one real number.
 * Every event carries a random per-tab session id (sessionStorage ov_view_session) and credentials are omitted.
 * Under Global Privacy Control or Do Not Track, public events still count and no Authorization header is ever sent.
 *
 *   OpenVibeViews.track(el, ref)             an impression: at least half on screen for 1 continuous second, once per element per page
 *   OpenVibeViews.open(ref)                  a page or room opened: at once (0 s), at 5 s and 60 s of visible time, and on pagehide
 *                                            of a hidden or closed page; returns stop(), for a page that is left without a load
 *   <main data-ov-view-open="service:kind:id">  the same by itself, also when the next page comes without a load (Boost, a
 *                                            page that draws itself): one open per item, stopped when its element is gone
 *   OpenVibeViews.chat(ref)                  a message posted in a chat room: the poster is a chatter, not a lurker
 *   OpenVibeViews.preview(ref, ofSeconds)    a hover or muted preview: { tick(seconds), stop() }; tick adds seconds, sent at 1 s, 10 s and stop
 *   OpenVibeViews.player(videoEl, ref)       a <video>: start on the first play or a replay, 15 s heartbeats of played time only, once more on pause, ended and pagehide
 *   OpenVibeViews.counts(refs, { real })     counts for up to 50 refs a call → { "service:kind:id": counts }
 *   OpenVibeViews.countEl(el, ref, counts)   the eye and compact number; with counts.real the element is a button that opens the real numbers
 *
 *   ref = { service, kind, id, site?, creator? }; site defaults to this page's site (openvibe.live → live,
 *   search.openvibe.network → search, openre.stream → openre). Elements with data-ov-view="service:kind:id" (and optional
 *   data-ov-view-site / data-ov-view-creator) attach on their own, now and when added later; the navbar loads this file
 *   for a page that has one (like ov-emotes.js).
 *
 *   <span data-ov-view-count></span> inside such a card is filled with the eye and the public number (12-25, the owner:
 *   "add the views feature to everything else, like pastes and posts"): the card's own data-ov-views="N" when the server
 *   wrote it, else Media's count, up to 50 cards a call. data-ov-view-count="service:kind:id" stands on its own. A number that could not
 *   be read is left out, never shown as 0.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-views.css': 'ab9414ad473a' };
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

    if (root.OpenVibeViews) return;
    const doc = root.document;
    if (!doc) return;

    const ENDPOINT = 'https://openvibe.media/api/v1/views';
    const COUNTS_ENDPOINT = ENDPOINT + '/counts';
    const SESSION_KEY = 'ov_view_session';
    const MAX_BATCH = 20;
    const FLUSH_MS = 2000;
    const SEL = '[data-ov-view]';

    // ── the page's site and its refs ──────────────────────────────────────────────────────────────

    function siteOf() {
        let host = '';
        try { host = String(root.location && root.location.hostname || '').toLowerCase().replace(/^www\./, ''); } catch { /* */ }
        if (!host) return 'web';
        if (host === 'search.openvibe.network') return 'search';
        if (host === 'openvibe.network') return 'network';
        if (/\.openvibe\.network$/.test(host)) return host.split('.')[0];
        if (host === 'openvibe.live' || /\.openvibe\.live$/.test(host)) return 'live';
        if (host === 'openre.stream' || /\.openre\.stream$/.test(host)) return 'openre';
        const m = /^(?:www\.)?openvibe\.([a-z0-9-]+)$/.exec(host);
        if (m) return m[1];
        const first = host.split('.')[0].replace(/[^a-z0-9-]/g, '');
        return /^[a-z][a-z0-9-]*$/.test(first) ? first : 'web';
    }

    function normRef(ref) {
        if (!ref || typeof ref !== 'object') return null;
        const service = String(ref.service || '').trim().toLowerCase();
        const kind = String(ref.kind || '').trim().toLowerCase();
        const id = ref.id == null ? '' : String(ref.id);
        if (!/^[a-z][a-z0-9-]{1,39}$/.test(service) || !/^[a-z][a-z0-9_]{1,39}$/.test(kind) || !id || id.length > 200) return null;
        const out = { service, kind, id, site: ref.site ? String(ref.site) : siteOf() };
        if (ref.creator != null && ref.creator !== '') out.creator = String(ref.creator);
        return out;
    }

    // ── session, privacy and the token ─────────────────────────────────────────────────────────────

    let memSession = null;
    function newSession() {
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
        let out = '';
        try {
            const buf = new Uint8Array(24);
            if (root.crypto && typeof root.crypto.getRandomValues === 'function') root.crypto.getRandomValues(buf);
            else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
            for (let i = 0; i < buf.length; i++) out += alphabet[buf[i] % 64];
        } catch {
            for (let i = 0; i < 24; i++) out += alphabet[Math.floor(Math.random() * 64)];
        }
        return out;
    }
    function sessionId() {
        if (memSession) return memSession;
        let kept = '';
        try { kept = root.sessionStorage.getItem(SESSION_KEY) || ''; } catch { /* private mode */ }
        if (!/^[A-Za-z0-9_-]{16,32}$/.test(kept)) {
            kept = newSession();
            try { root.sessionStorage.setItem(SESSION_KEY, kept); } catch { /* */ }
        }
        memSession = kept;
        return kept;
    }
    function privateMode() {
        try {
            const nav = root.navigator || {};
            return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
        } catch { return false; }
    }
    function token() {
        if (privateMode()) return null;
        try {
            const nav = root.OpenVibeNavbar;
            if (nav && typeof nav.token === 'function') {
                const t = nav.token();
                return typeof t === 'string' && t ? t : null;
            }
        } catch { /* */ }
        return null;
    }
    function headersFor(json) {
        const headers = {};
        if (json) headers['Content-Type'] = 'application/json';
        const t = token();
        if (t) headers.Authorization = 'Bearer ' + t;
        return headers;
    }

    // ── batching: at most 20 a POST, flushed every 2 s and on pagehide, one normal POST in flight ─────────

    const queue = [];
    let inFlight = 0;
    let flushTimer = 0;

    function flush(leaving = false) {
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
        if ((!leaving && inFlight) || !queue.length || typeof root.fetch !== 'function') return;
        const events = queue.splice(0, MAX_BATCH);
        inFlight++;
        const done = () => {
            inFlight--;
            if (queue.length) flush();
        };
        try {
            const p = root.fetch(ENDPOINT, {
                method: 'POST',
                credentials: 'omit',
                keepalive: true,
                headers: headersFor(true),
                body: JSON.stringify({ events }),
            });
            if (p && typeof p.then === 'function') p.then(done, done);
            else done();
        } catch { done(); }
    }
    function send(event) {
        if (!event || !event.ref) return;
        event.session = sessionId();
        queue.push(event);
        if (!flushTimer && typeof setTimeout === 'function') {
            flushTimer = setTimeout(() => { flushTimer = 0; flush(); }, FLUSH_MS);
        }
    }
    // Collect final open/player samples before dispatch. A page being discarded
    // cannot wait for the timer or for the preceding POST to resolve.
    const finalizers = new Set();
    function flushOnHide(event) {
        for (const finish of finalizers) finish(event);
        if (typeof root.fetch === 'function') while (queue.length) flush(true);
    }
    if (typeof root.addEventListener === 'function') root.addEventListener('pagehide', flushOnHide);

    // ── impressions ────────────────────────────────────────────────────────────────────────────────

    const seen = new WeakSet();
    // Track only cards currently above the threshold, including ones that
    // intersected while hidden. Don't restart from the last known geometry.
    const pending = new Set();
    function resetDwell(event) {
        for (const restart of pending) restart(event.type === 'pagehide');
    }
    if (typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', resetDwell);
    if (typeof root.addEventListener === 'function') {
        root.addEventListener('pagehide', resetDwell);
        root.addEventListener('pageshow', (e) => { if (e.persisted) resetDwell(e); });
    }
    function track(el, ref) {
        if (!el || el.nodeType !== 1 || seen.has(el)) return;
        const r = normRef(ref);
        if (!r) return;
        seen.add(el);
        if (typeof root.IntersectionObserver !== 'function') return;
        let timer = 0;
        let sent = false;
        function restart(suspend) {
            clearTimeout(timer);
            timer = 0;
            if (!suspend && !doc.hidden) {
                pending.delete(restart);
                io.disconnect();
                io.takeRecords();
                io.observe(el);
            }
        }
        const io = new root.IntersectionObserver((entries) => {
            if (sent) return;
            for (const en of entries) {
                if (en.isIntersecting && en.intersectionRatio >= 0.5) {
                    pending.add(restart);
                    if (!timer && !doc.hidden) {
                        timer = setTimeout(() => {
                            timer = 0;
                            if (doc.hidden) return;
                            pending.delete(restart);
                            sent = true;
                            io.disconnect();
                            send({ ref: r, how: 'impression', seconds: 1 });
                        }, 1000);
                    }
                } else {
                    pending.delete(restart);
                    clearTimeout(timer);
                    timer = 0;
                }
            }
        }, { threshold: 0.5 });
        io.observe(el);
        letGo.set(el, () => { sent = true; clearTimeout(timer); timer = 0; pending.delete(restart); io.disconnect(); });
    }
    const letGo = new WeakMap();
    /** The card stands for another item from now on (or for none): its old one counts no further, the next may be tracked. */
    function untrack(el) {
        const stop = letGo.get(el);
        if (stop) stop();
        letGo.delete(el); seen.delete(el);
    }

    // ── a page or room opened: visible time, at 5 s, 60 s and pagehide ─────────────────────────────

    function open(ref) {
        const r = normRef(ref);
        if (!r) return () => {};
        send({ ref: r, how: 'open', seconds: 0 });
        let acc = 0;
        let mark = doc.hidden ? 0 : Date.now();
        let five = false;
        let sixty = false;
        let timer = 0;
        const visible = () => (acc + (mark ? Date.now() - mark : 0)) / 1000;
        const arm = () => {
            if (timer || doc.hidden || (five && sixty)) return;
            const next = !five ? 5 : 60;
            timer = setTimeout(fire, Math.max(0, next - visible()) * 1000);
        };
        const fire = () => {
            timer = 0;
            const v = visible();
            if (!five && v >= 5) { five = true; send({ ref: r, how: 'open', seconds: 5 }); }
            if (!sixty && v >= 60) { sixty = true; send({ ref: r, how: 'open', seconds: 60 }); }
            arm();
        };
        const onVis = () => {
            if (doc.hidden) {
                if (mark) { acc += Date.now() - mark; mark = 0; }
                if (timer) { clearTimeout(timer); timer = 0; }
            } else if (!mark) {
                mark = Date.now();
                arm();
            }
        };
        const onHide = (event) => {
            if (timer) { clearTimeout(timer); timer = 0; }
            if (mark) { acc += Date.now() - mark; mark = 0; }
            send({ ref: r, how: 'open', seconds: Math.max(0, Math.floor(visible())) });
            if (event && event.persisted) {
                root.addEventListener('pageshow', onVis, { once: true });
                return;
            }
            if (typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVis);
            finalizers.delete(onHide);
        };
        if (typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVis);
        finalizers.add(onHide);
        arm();
        return () => {
            if (!finalizers.has(onHide)) return;   // stopped, or its page is gone
            onHide();
            if (typeof root.removeEventListener === 'function') root.removeEventListener('pageshow', onVis);
        };
    }

    // ── a message posted in a chat room: this visit's poster is a chatter, not a lurker (12-16, views in
    // Chat). Seconds is a plain 1: Media counts no public view and no watch time for it, it only marks the
    // actor as having posted in the room. Callers guard on OpenVibeViews.chat existing (older pins skip it).
    function chat(ref) {
        const r = normRef(ref);
        if (!r) return;
        send({ ref: r, how: 'chat', seconds: 1 });
    }

    // ── a hover or muted preview: cumulative seconds at 1 s, 10 s and stop ─────────────────────────

    function preview(ref, ofSeconds) {
        const r = normRef(ref);
        const of = Number(ofSeconds);
        const hasOf = Number.isFinite(of) && of > 0;
        let total = 0;
        let at1 = false;
        let at10 = false;
        let stopped = false;
        const emit = () => {
            if (!r) return;
            const ev = { ref: r, how: 'preview', seconds: Math.round(total) };
            if (hasOf) ev.of_seconds = of;
            send(ev);
        };
        return {
            tick(seconds) {
                if (stopped) return total;
                const d = Number(seconds);
                if (Number.isFinite(d) && d > 0) total += d;
                if (!at1 && total >= 1) { at1 = true; emit(); }
                if (!at10 && total >= 10) { at10 = true; emit(); }
                return total;
            },
            stop() {
                if (stopped) return total;
                stopped = true;
                emit();
                return total;
            },
        };
    }

    // ── a <video>: play/replay, 15 s heartbeats of played time, pause, ended and pagehide ──────────

    function player(video, ref) {
        if (!video || typeof video.addEventListener !== 'function') return null;
        const r = normRef(ref);
        if (!r) return null;
        const isLive = () => ref.live === true || video.duration === Infinity;
        const nowMs = () => (root.performance && typeof root.performance.now === 'function' ? root.performance.now() : Date.now());
        let base = 0;
        let mark = 0;
        let beat = 0;
        let armed = false;
        let frozen = false;
        let started = false;
        let everPlayed = false;
        let endedSeen = false;
        let wasPaused = false;
        const total = () => Math.max(0, base + (mark ? nowMs() - mark : 0)) / 1000;
        const makeEvent = (start) => {
            const ev = { ref: r, how: isLive() ? 'live' : 'watch', seconds: Math.round(total()) };
            if (start) ev.start = true;
            if (Number.isFinite(video.duration) && video.duration > 0) ev.of_seconds = video.duration;
            return ev;
        };
        const pauseClock = () => { if (mark) { base += nowMs() - mark; mark = 0; } };
        const resumeClock = () => { if (armed && !frozen && !mark) mark = nowMs(); };
        const startBeat = () => {
            if (!beat && !frozen) beat = setInterval(() => { if (armed && mark) send(makeEvent(false)); }, 15000);
        };
        const stopBeat = () => { if (beat) { clearInterval(beat); beat = 0; } };
        // 12-16 review: start: true only for a real start or replay — the first play, a play after 'ended', or a play
        // with video.currentTime < 1 — never a resume after a pause. Played time counts only while frames play:
        // the clock stops on waiting, stalled, seeking and pause, and resumes on playing.
        const onPlay = () => {
            if (armed) return;
            armed = true;
            started = true;
            const realStart = !everPlayed || endedSeen || (!wasPaused && Number(video.currentTime || 0) < 1);
            everPlayed = true;
            endedSeen = false;
            wasPaused = false;
            send(makeEvent(realStart));
            startBeat();
            if (video.paused === false && !video.seeking && video.readyState >= 3) resumeClock();
        };
        const onPlaying = () => { if (armed) resumeClock(); };
        const onStop = () => {
            if (!started) return;
            pauseClock();
            stopBeat();
            armed = false;
            wasPaused = true;
            send(makeEvent(false));
        };
        const onEnded = () => {
            if (!started) return;
            pauseClock();
            stopBeat();
            armed = false;
            endedSeen = true;
            wasPaused = false;
            send(makeEvent(false));
        };
        const onSeeked = () => {
            if (armed && video.paused === false && !video.ended && !video.seeking && video.readyState >= 3) resumeClock();
        };
        const onRestore = () => {
            frozen = false;
            if (!armed) return;
            if (video.paused || video.ended) {
                armed = false;
                wasPaused = !video.ended;
                endedSeen = !!video.ended;
                return;
            }
            // No new start or replay. A paused frame waiting for data or a seek
            // re-arms its beat, but time resumes only when frames can advance.
            startBeat();
            onSeeked();
        };
        const onHide = (event) => {
            if (!started) return;
            pauseClock();
            stopBeat();
            if (event && event.persisted) {
                frozen = true;
                root.addEventListener('pageshow', onRestore, { once: true });
            } else {
                armed = false;
                finalizers.delete(onHide);
            }
            send(makeEvent(false));
        };
        video.addEventListener('play', onPlay);
        video.addEventListener('playing', onPlaying);
        video.addEventListener('waiting', pauseClock);
        video.addEventListener('stalled', pauseClock);
        video.addEventListener('seeking', pauseClock);
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('pause', onStop);
        video.addEventListener('ended', onEnded);
        finalizers.add(onHide);
        if (video.paused === false && video.ended !== true) onPlay();
        return { stop: onStop };
    }

    // ── the counts API ─────────────────────────────────────────────────────────────────────────────

    async function counts(refs, opts) {
        const real = !!(opts && opts.real);
        const list = (Array.isArray(refs) ? refs : []).map((x) => {
            const r = normRef(x);
            return r ? { service: r.service, kind: r.kind, id: r.id } : null;
        }).filter(Boolean);
        const out = {};
        if (!list.length || typeof root.fetch !== 'function') return out;
        for (let i = 0; i < list.length; i += 50) {
            const chunk = list.slice(i, i + 50);
            const url = COUNTS_ENDPOINT + '?refs=' + encodeURIComponent(JSON.stringify(chunk)) + (real ? '&real=1' : '');
            const headers = { Accept: 'application/json' };
            if (real) {
                const t = token();
                if (t) headers.Authorization = 'Bearer ' + t;
            }
            try {
                const res = await root.fetch(url, { credentials: 'omit', headers });
                if (!res || !res.ok) continue;
                const data = await res.json();
                if (data && data.counts && typeof data.counts === 'object') Object.assign(out, data.counts);
            } catch { /* silent: a count never breaks a page */ }
        }
        return out;
    }

    // ── drawing: the eye, the compact number and the real-numbers sheet ────────────────────────────

    function styles() { cssLink('ov-views-css', 'ov-views.css', CSS_REV['ov-views.css'], doc); }

    function trim1(x) {
        const s = (Math.round(x * 10) / 10).toFixed(1);
        return s.endsWith('.0') ? s.slice(0, -2) : s;
    }
    function fmtCount(n) {
        const v = Number(n);
        if (!Number.isFinite(v) || v <= 0) return '0';
        if (v < 1000) return String(Math.round(v));
        if (v < 1e6) return trim1(v / 1000) + 'k';
        if (v < 1e9) return trim1(v / 1e6) + 'm';
        return trim1(v / 1e9) + 'b';
    }
    function fmtDuration(sec) {
        const v = Number(sec);
        if (!Number.isFinite(v) || v <= 0) return '0 s';
        const s = Math.round(v);
        if (s < 60) return s + ' s';
        const m = Math.floor(s / 60);
        const r = s % 60;
        if (m < 60) return r ? `${m} m ${r} s` : `${m} m`;
        const h = Math.floor(m / 60);
        const mm = m % 60;
        return mm ? `${h} h ${mm} m` : `${h} h`;
    }
    function fmtPercent(ratio) {
        const v = Number(ratio);
        if (!Number.isFinite(v)) return '—';
        return trim1(v * 100) + '%';
    }

    const SITE_NAMES = {
        live: 'Live', media: 'Media', network: 'Network', chat: 'Chat', community: 'Community', search: 'Search',
        openre: 'OpenRe.Stream', video: 'Video', codes: 'Codes', tools: 'Tools', wiki: 'Wiki', help: 'Help', blog: 'Blog',
        report: 'Report', trade: 'Trade', today: 'Today', games: 'Games', quest: 'Quest', studio: 'Studio', work: 'Work',
        shop: 'Shop', shoes: 'Shoes', reviews: 'Reviews', play: 'Play', watch: 'Watch', space: 'Space', zone: 'Zone',
        cam: 'Cam', bot: 'Bot', count: 'Count', news: 'News', mail: 'Mail', sites: 'Sites', services: 'Services',
    };
    function siteName(id) {
        const k = String(id || '').toLowerCase();
        if (SITE_NAMES[k]) return SITE_NAMES[k];
        return k ? k.charAt(0).toUpperCase() + k.slice(1) : '—';
    }

    function eyeIcon() {
        const NS = 'http://www.w3.org/2000/svg';
        const svg = doc.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'ov-view-eye');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '1em');
        svg.setAttribute('height', '1em');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const p = doc.createElementNS(NS, 'path');
        p.setAttribute('d', 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z');
        const c = doc.createElementNS(NS, 'circle');
        c.setAttribute('cx', '12');
        c.setAttribute('cy', '12');
        c.setAttribute('r', '3');
        svg.appendChild(p);
        svg.appendChild(c);
        return svg;
    }

    let openSheet = null;
    function closeSheet() {
        if (openSheet) openSheet.close();
    }
    function showSheet(anchor, c, key) {
        closeSheet();
        styles();
        const real = c && c.real && typeof c.real === 'object' ? c.real : {};
        const sheet = doc.createElement('div');
        sheet.className = 'ov-view-sheet';
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-label', 'Real views' + (key ? ' for ' + key : ''));
        sheet.setAttribute('tabindex', '-1');

        const title = doc.createElement('h2');
        title.textContent = 'Real views';
        sheet.appendChild(title);

        const addRow = (k, v) => {
            const row = doc.createElement('div');
            row.className = 'ov-view-row';
            const kk = doc.createElement('span');
            kk.className = 'ov-view-k';
            kk.textContent = k;
            const vv = doc.createElement('span');
            vv.className = 'ov-view-v';
            vv.textContent = v;
            row.appendChild(kk);
            row.appendChild(vv);
            sheet.appendChild(row);
        };
        addRow('People', fmtCount(real.people));
        addRow('Watched', fmtCount(real.watched));
        addRow('Engaged', fmtCount(real.engaged));
        addRow('Completed', fmtCount(real.completed));
        addRow('Watch time', fmtDuration(real.watch_seconds));
        addRow('Average watch', real.avg_watch_seconds == null ? '—' : fmtDuration(real.avg_watch_seconds));
        addRow('Click-through', fmtPercent(real.click_through));
        addRow('Bot share', fmtPercent(real.bot_share));

        const sites = Array.isArray(real.by_site) ? real.by_site : [];
        if (sites.length) {
            const box = doc.createElement('div');
            box.className = 'ov-view-sites';
            const h3 = doc.createElement('h3');
            h3.textContent = 'By site';
            box.appendChild(h3);
            for (const s of sites) {
                const line = doc.createElement('div');
                line.className = 'ov-view-site';
                const name = doc.createElement('span');
                name.className = 'ov-view-k';
                name.textContent = siteName(s && s.site);
                const val = doc.createElement('span');
                val.className = 'ov-view-v';
                val.textContent = `${fmtCount(s && s.views)} views / ${fmtCount(s && s.watched)} watched`;
                line.appendChild(name);
                line.appendChild(val);
                box.appendChild(line);
            }
            sheet.appendChild(box);
        }

        doc.body.appendChild(sheet);
        try {
            const rect = anchor.getBoundingClientRect();
            const w = sheet.offsetWidth || 240;
            const h = sheet.offsetHeight || 200;
            const left = Math.max(8, Math.min(rect.left, (root.innerWidth || 0) - w - 8));
            let top = rect.bottom + 6;
            if (top + h > (root.innerHeight || 0) - 8) top = Math.max(8, rect.top - h - 6);
            sheet.style.left = Math.round(left) + 'px';
            sheet.style.top = Math.round(top) + 'px';
        } catch { /* keeps its place at the top-left */ }

        let timer = 0;
        const handle = { sheet, close };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
        };
        const onDocClick = (e) => {
            if (!sheet.contains(e.target)) close();
        };
        function close() {
            if (timer) { clearTimeout(timer); timer = 0; }
            if (typeof doc.removeEventListener === 'function') {
                doc.removeEventListener('keydown', onKey, true);
                doc.removeEventListener('click', onDocClick, true);
            }
            if (sheet.parentNode) sheet.parentNode.removeChild(sheet);
            if (openSheet === handle) openSheet = null;
        }
        openSheet = handle;
        if (typeof doc.addEventListener === 'function') {
            doc.addEventListener('keydown', onKey, true);
            timer = setTimeout(() => {
                timer = 0;
                if (openSheet === handle) doc.addEventListener('click', onDocClick, true);
            }, 0);
        }
        try { sheet.focus({ preventScroll: true }); } catch { /* */ }
        return close;
    }

    const cleanups = new WeakMap();
    function countEl(el, ref, c) {
        if (!el) return null;
        styles();
        const obj = c || {};
        const r = normRef(ref) || {};
        const key = r.service && r.kind ? `${r.service}:${r.kind}:${r.id}` : '';
        const real = obj.real && typeof obj.real === 'object' ? obj.real : null;
        wipe(el);
        el.textContent = '';
        if (el.classList) el.classList.add('ov-view-count');
        el.appendChild(eyeIcon());
        const num = doc.createElement('span');
        num.className = 'ov-view-num';
        num.textContent = fmtCount(obj.views);
        el.appendChild(num);
        const wrote = { 'aria-label': `${fmtCount(obj.views)} views` };
        el.setAttribute('aria-label', wrote['aria-label']);
        const nodes = [...el.childNodes];
        let off = () => {};
        if (real) {
            if (!el.getAttribute('role')) wrote.role = 'button';
            if (!el.getAttribute('tabindex')) wrote.tabindex = '0';
            wrote['aria-haspopup'] = 'dialog';
            for (const name of Object.keys(wrote)) el.setAttribute(name, wrote[name]);
            const onClick = (e) => {
                if (e && e.preventDefault) e.preventDefault();
                showSheet(el, obj, key);
            };
            const onKey = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    showSheet(el, obj, key);
                }
            };
            el.addEventListener('click', onClick);
            el.addEventListener('keydown', onKey);
            off = () => {
                el.removeEventListener('click', onClick);
                el.removeEventListener('keydown', onKey);
            };
        }
        cleanups.set(el, { key, nodes, clean() {
            off();
            for (const n of nodes) if (n.parentNode === el) el.removeChild(n);
            for (const name of Object.keys(wrote)) if (el.getAttribute(name) === wrote[name]) el.removeAttribute(name);
        } });
        return el;
    }
    /** Takes out what countEl drew here (the number, its label, its click) and nothing else: the page may have written its own words in the same place already. */
    function wipe(el) {
        const was = cleanups.get(el);
        if (!was) return;
        cleanups.delete(el);
        was.clean();
    }

    // ── auto-attach: [data-ov-view="service:kind:id"], now and when added later ────────────────────

    const SHOW = '[data-ov-view-count]', SHOW_WAIT_MS = 60;
    const said = new WeakMap(), waiting = new Map();   // said: place → what it stands for now (wanted()); waiting: service:kind:id → { ref, els }
    let showTimer = 0;
    const keyOf = (ref) => `${ref.service}:${ref.kind}:${ref.id}`;
    /** What a place asks for: its own item or its card's, named as the store names it, and the number if the page has it. */
    function wanted(el) {
        if (!el.matches(SHOW)) return null;
        const card = el.closest(SEL), own = refOfEl(el, 'data-ov-view-count');
        const ref = normRef(own || (card && refOfEl(card)));
        if (!ref) return null;
        let given = el.getAttribute('data-ov-views');
        if (given == null && !own) given = card.getAttribute('data-ov-views');   // the card's number is its own item's, not that of a place naming another
        given = /^\d+$/.test(given || '') ? given : '';
        return { ref, given, key: keyOf(ref), state: `${keyOf(ref)}=${given}` };
    }
    /** Drawn by this file and not by the site: only such a number is drawn again when the card's number changes. */
    function draw(el, ref, views) { countEl(el, ref, { views }); cleanups.get(el).auto = true; }
    /** The site drew this item's number here itself (the creator's own, say) and it still stands: it is left alone. */
    function siteDrew(el, key) {
        const there = cleanups.get(el);
        return !!there && !there.auto && there.key === key && there.nodes.some((n) => n.parentNode === el);
    }
    /** One place: nothing when it stands for what it stood for; else the old number goes, and the new one is drawn or asked for. */
    function place(el) {
        const w = wanted(el), before = said.get(el), there = cleanups.get(el);
        if ((w ? w.state : undefined) === (before && before.state)) return;
        if (w ? !siteDrew(el, w.key) : there && (there.auto || there.key === before.key)) wipe(el);
        if (!w) { said.delete(el); return; }
        said.set(el, w);
        if (cleanups.has(el)) return;   // the site's own
        if (w.given) { draw(el, w.ref, Number(w.given)); return; }
        if (!waiting.has(w.key)) waiting.set(w.key, { ref: w.ref, els: [] });
        waiting.get(w.key).els.push(el);
        if (!showTimer) showTimer = setTimeout(readShown, SHOW_WAIT_MS);
    }
    /** Every place in this part of the page that asks for its item's number. */
    function show(scope) {
        if (scope.nodeType === 1 && (scope.matches(SHOW) || said.has(scope))) place(scope);
        for (const el of scope.querySelectorAll(SHOW)) place(el);
    }
    async function readShown() {
        showTimer = 0;
        const asked = new Map(waiting); waiting.clear();
        const got = await counts([...asked.values()].map((x) => x.ref));
        for (const [key, x] of asked) {
            const views = got[key] ? got[key].views : null;
            if (views == null || views === '' || !Number.isFinite(Number(views))) continue;   // not known: nothing, never a 0
            for (const el of x.els) {
                const now = said.get(el);
                if (now && now.state === `${key}=` && !siteDrew(el, key)) draw(el, x.ref, Number(views));   // it still stands for this item
            }
        }
    }

    const OPEN = '[data-ov-view-open]', opens = new Map();   // opens: service:kind:id → its stop()
    let openTimer = 0;
    /** What the page shows now is open, once each; what it no longer shows is stopped. Boost swaps the page in place, so no load event says it. */
    function syncOpens() {
        openTimer = 0;
        if (typeof doc.querySelectorAll !== 'function') return;
        const now = new Map();
        for (const el of doc.querySelectorAll(OPEN)) { const ref = normRef(refOfEl(el, 'data-ov-view-open')); if (ref) now.set(keyOf(ref), ref); }
        for (const [key, stop] of opens) if (!now.has(key)) { opens.delete(key); stop(); }
        for (const [key, ref] of now) if (!opens.has(key)) opens.set(key, open(ref));
    }
    const holdsOpen = (n) => n.nodeType === 1 && (n.matches(OPEN) || !!n.querySelector(OPEN));
    const opensChanged = () => { if (!openTimer) openTimer = setTimeout(syncOpens, 0); };   // after the whole swap, so a page drawn again is no second open

    const attached = new WeakMap();   // card → the item it counts for
    function refOfEl(el, name = 'data-ov-view') {
        const raw = el.getAttribute && el.getAttribute(name);
        if (!raw) return null;
        const s = String(raw);
        const a = s.indexOf(':');
        const b = a < 0 ? -1 : s.indexOf(':', a + 1);
        if (a <= 0 || b <= a + 1 || b >= s.length - 1) return null;
        const ref = { service: s.slice(0, a), kind: s.slice(a + 1, b), id: s.slice(b + 1) };
        const site = el.getAttribute('data-ov-view-site');
        if (site) ref.site = site;
        const creator = el.getAttribute('data-ov-view-creator');
        if (creator) ref.creator = creator;
        return ref;
    }
    function attach(scope) {
        if (!scope || !scope.querySelectorAll) return;
        const list = [];
        if (scope.nodeType === 1 && scope.matches && (scope.matches(SEL) || attached.has(scope))) list.push(scope);
        const found = scope.querySelectorAll(SEL);
        for (let i = 0; i < found.length; i++) list.push(found[i]);
        for (const el of list) {
            const ref = refOfEl(el), n = normRef(ref), now = n ? keyOf(n) : '';
            if ((attached.get(el) || '') === now) continue;
            if (attached.has(el)) { untrack(el); attached.delete(el); }   // a list uses the card for another item now
            if (!now) continue;
            attached.set(el, now);
            track(el, ref);
        }
        show(scope);
    }
    function watch() {
        attach(doc);
        syncOpens();
        if (typeof root.MutationObserver !== 'function' || !doc.body) return;
        new root.MutationObserver((records) => {
            for (const rec of records) {
                if (rec.type === 'attributes') { if (rec.attributeName === 'data-ov-view-open') opensChanged(); else attach(rec.target); continue; }
                for (const n of rec.removedNodes || []) if (opens.size && holdsOpen(n)) opensChanged();
                for (const n of rec.addedNodes || []) if (n.nodeType === 1) { attach(n); if (holdsOpen(n)) opensChanged(); }
            }
        }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-view', 'data-ov-view-count', 'data-ov-views', 'data-ov-view-open'] });
    }
    root.OpenVibeViews = { track, open, chat, preview, player, counts, countEl };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', watch, { once: true });
    else watch();
}(typeof window !== 'undefined' ? window : globalThis));
