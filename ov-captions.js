/* openvibe-shared/ov-captions — captions drawn the same way in every player (M25 addition).
 *
 *   const cap = OVCaptions.attach(box, {
 *       video,                                   // optional <video>: time sync + native track adoption
 *       tracks: [{ lang: 'en', label: 'English', cues: [{ from, to, text, speaker?, sound? }] }],
 *       live: true,                              // push cues as they arrive: cap.push({ text, speaker?, sound?, durMs? })
 *       prefs,                                   // OVPlayerPrefs-like { get, set, on } (default: window.OVPlayerPrefs)
 *   });
 *   cap.setTracks(tracks); cap.setLanguage(lang); cap.push(cue); cap.destroy();
 *
 * Rendering: a two-line rolling pair (the cue before, dimmer, above the current one) over a
 * translucent card, never over the player's own controls (it sits above the controls zone;
 * hosts can move it with the --ovc-bottom custom property on the box). Speaker names get a
 * stable colour per person; a sound description renders bracketed and muted above the words.
 * Caption size and language come from player-prefs (small/medium/large, original or a
 * translation); the CC button stays visible even with captions off, and its menu turns them
 * back on. Motion follows the page's Calm/Off setting.
 *
 * With no tracks given and a <video> with a captions <track>, the track's cues are adopted
 * (read hidden, so nothing doubles up) — the VOD path. Live hosts push cues (the X7 engines).
 * Times are the video's own milliseconds (from/to in ms, like the frames index).
 */
(function (root) {
    'use strict';
    if (root.OVCaptions) return;

    const CSS_REV = { 'ov-captions.css': 'ebf4a9855786' };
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
    let stylesDone = false;
    function styles() {
        if (stylesDone || typeof document === 'undefined') return;
        stylesDone = true;
        cssLink('ov-captions-css', 'ov-captions.css', CSS_REV['ov-captions.css']);
    }

    const SPEAKER_COLORS = ['#7dd3fc', '#f9a8d4', '#86efac', '#fcd34d', '#c4b5fd', '#fdba74', '#5eead4', '#fca5a5'];
    function speakerColor(name) {
        const s = String(name || '');
        let h = 0;
        for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
        return SPEAKER_COLORS[h % SPEAKER_COLORS.length];
    }

    /** The rolling pair at a moment: the current cue and the one just before it (still warm). */
    function cueAt(cues, tMs, warmMs = 2500) {
        let cur = null, prev = null;
        for (const c of cues || []) {
            if (tMs >= c.from && tMs < c.to) cur = c;
            else if (c.to <= tMs && tMs - c.to <= warmMs && (!prev || prev.to <= c.to)) prev = c;
        }
        return { prev: prev === cur ? null : prev, cur };
    }

    const normCue = (c, base) => ({
        from: Number.isFinite(+c.from) ? +c.from : base,
        to: Number.isFinite(+c.to) ? +c.to : base + (Number.isFinite(+c.durMs) ? +c.durMs : 4000),
        text: String(c.text || ''),
        speaker: c.speaker ? String(c.speaker) : '',
        sound: c.sound ? String(c.sound) : '',
    });

    function attach(box, opts = {}) {
        styles();
        if (!box) return null;
        const doc = box.ownerDocument || document;
        const prefs = opts.prefs || root.OVPlayerPrefs || null;
        const video = opts.video || (box.querySelector ? box.querySelector('video') : null);
        const live = !!opts.live;
        const t0 = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
        const nowMs = () => {
            if (video && Number.isFinite(video.currentTime)) return video.currentTime * 1000;
            return ((root.performance && root.performance.now) ? root.performance.now() : Date.now()) - t0;
        };

        const el = doc.createElement('div');
        el.className = 'ovc';
        el.setAttribute('aria-label', 'Captions');
        const row = doc.createElement('div');
        row.className = 'ovc-row';
        const ccBtn = doc.createElement('button');
        ccBtn.type = 'button';
        ccBtn.className = 'ovc-cc';
        ccBtn.textContent = 'CC';
        ccBtn.setAttribute('aria-label', 'Captions settings');
        ccBtn.setAttribute('aria-expanded', 'false');
        ccBtn.title = 'Captions';
        row.appendChild(ccBtn);
        const menu = doc.createElement('div');
        menu.className = 'ovc-menu';
        menu.hidden = true;
        const lines = doc.createElement('div');
        lines.className = 'ovc-lines';
        lines.setAttribute('aria-live', 'polite');
        el.append(row, menu, lines);
        box.appendChild(el);

        let tracks = [];
        let lang = '';
        let liveCues = [];
        let raf = 0;
        let destroyed = false;
        let lastKey = '';
        let offMenu = null;

        const prefGet = (k, dflt) => { try { return prefs && typeof prefs.get === 'function' ? prefs.get(k) : dflt; } catch { return dflt; } };

        function normTracks(list) {
            return (list || []).filter((t) => t && t.lang).map((t) => ({
                lang: String(t.lang).toLowerCase(),
                label: t.label || String(t.lang),
                cues: (t.cues || []).map((c) => normCue(c, 0)).filter((c) => c.text || c.sound).sort((a, b) => a.from - b.from),
            })).filter((t) => t.cues.length);
        }
        function pickLang(want) {
            if (!tracks.length) return '';
            const w = String(want || '').toLowerCase();
            if (tracks.some((t) => t.lang === w)) return w;
            const base = w.split('-')[0];
            const hit = tracks.find((t) => t.lang.split('-')[0] === base);
            return hit ? hit.lang : tracks[0].lang;
        }
        function cuesNow() {
            if (live) return liveCues;
            const t = tracks.find((x) => x.lang === lang);
            return t ? t.cues : [];
        }
        function cardFor(cue, cls) {
            const card = doc.createElement('div');
            card.className = `ovc-card ${cls}`;
            if (cue.sound) {
                const s = doc.createElement('span');
                s.className = 'ovc-sound';
                s.textContent = cue.sound.startsWith('[') ? cue.sound : `[${cue.sound}]`;
                card.appendChild(s);
            }
            if (cue.speaker) {
                const w = doc.createElement('span');
                w.className = 'ovc-who';
                w.style.color = speakerColor(cue.speaker);
                w.textContent = `${cue.speaker}: `;
                card.appendChild(w);
            }
            card.appendChild(doc.createTextNode(cue.text));
            return card;
        }
        function paint() {
            if (destroyed) return;
            const off = prefGet('captions', true) === false;
            const key = `${off}|${lang}|${prefGet('captionSize', 'medium')}|${live ? lines.childNodes.length : ''}`;
            const t = nowMs();
            const { prev, cur } = cueAt(cuesNow(), t);
            const sig = `${off}|${lang}|${prev ? prev.from : '-'}|${cur ? cur.from : '-'}|${prefGet('captionSize', 'medium')}`;
            if (sig === lastKey && key === lastKey) return;
            lastKey = sig;
            el.dataset.size = prefGet('captionSize', 'medium') || 'medium';
            lines.classList.toggle('is-off', off);
            lines.textContent = '';
            if (!off) {
                if (prev) lines.appendChild(cardFor(prev, 'is-prev'));
                if (cur) lines.appendChild(cardFor(cur, 'is-cur'));
            }
        }
        function loop() {
            if (destroyed) return;
            paint();
            raf = root.requestAnimationFrame(loop);
        }

        function buildMenu() {
            menu.textContent = '';
            const mkItem = (label, active, fn) => {
                const b = doc.createElement('button');
                b.type = 'button';
                b.className = 'ovc-mi';
                const s = doc.createElement('span');
                s.textContent = label;
                b.appendChild(s);
                if (active) { const on = doc.createElement('span'); on.className = 'ovc-on'; on.textContent = 'On'; b.appendChild(on); }
                b.addEventListener('click', (e) => { e.stopPropagation(); fn(); closeMenu(); });
                menu.appendChild(b);
                return b;
            };
            mkItem('Captions off', prefGet('captions', true) === false, () => { if (prefs) prefs.set('captions', false); else paint(); });
            for (const t of tracks) {
                mkItem(t.label, prefGet('captions', true) !== false && lang === t.lang, () => {
                    if (prefs) { prefs.set('captionLang', t.lang); prefs.set('captions', true); }
                    lang = t.lang;
                    lastKey = '';
                    paint();
                });
            }
        }
        function closeMenu() { menu.hidden = true; ccBtn.setAttribute('aria-expanded', 'false'); }
        ccBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (menu.hidden) { buildMenu(); menu.hidden = false; ccBtn.setAttribute('aria-expanded', 'true'); }
            else closeMenu();
        });
        const onDocClick = (e) => { if (!menu.hidden && !el.contains(e.target)) closeMenu(); };
        const onKey = (e) => { if (e.key === 'Escape') closeMenu(); };
        doc.addEventListener('click', onDocClick);
        doc.addEventListener('keydown', onKey);

        function adoptNativeTracks() {
            if (!video || !video.textTracks) return;
            const list = [];
            for (const tr of video.textTracks) {
                if (tr.kind !== 'captions' && tr.kind !== 'subtitles') continue;
                const cues = [];
                try {
                    for (const c of tr.cues || []) {
                        const text = String(c.text || '').replace(/<[^>]+>/g, '').trim();
                        if (text) cues.push({ from: c.startTime * 1000, to: c.endTime * 1000, text });
                    }
                } catch { /* not loaded yet */ }
                if (cues.length) list.push({ lang: tr.language || 'und', label: tr.label || tr.language || 'Captions', cues });
                try { tr.mode = 'hidden'; } catch { /* */ }
            }
            if (list.length && !tracks.length) tracks = normTracks(list);
        }

        const handle = {
            element: el,
            setTracks(list) {
                tracks = normTracks(list);
                lang = pickLang(prefGet('captionLang', 'auto'));
                lastKey = '';
                paint();
            },
            setLanguage(want) {
                lang = pickLang(want);
                lastKey = '';
                paint();
            },
            push(cue) {
                const now = nowMs();
                liveCues.push(normCue(cue || {}, now));
                if (liveCues.length > 50) liveCues = liveCues.slice(-50);
                lastKey = '';
                paint();
            },
            cues: cuesNow,
            destroy() {
                destroyed = true;
                if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
                doc.removeEventListener('click', onDocClick);
                doc.removeEventListener('keydown', onKey);
                if (offMenu) offMenu();
                el.remove();
            },
        };

        if (!live) {
            if (opts.tracks) handle.setTracks(opts.tracks);
            else {
                adoptNativeTracks();
                if (video) {
                    const onLoad = () => { adoptNativeTracks(); lang = pickLang(prefGet('captionLang', 'auto')); lastKey = ''; paint(); };
                    video.addEventListener('loadedmetadata', onLoad);
                    const prevDestroy = handle.destroy;
                    handle.destroy = () => { video.removeEventListener('loadedmetadata', onLoad); prevDestroy(); };
                }
                lang = pickLang(prefGet('captionLang', 'auto'));
            }
            if (opts.tracks) lang = pickLang(prefGet('captionLang', 'auto'));
        }
        if (prefs && typeof prefs.on === 'function') {
            offMenu = prefs.on((k) => {
                if (k === 'captions' || k === 'captionSize') { lastKey = ''; paint(); }
                if (k === 'captionLang') handle.setLanguage(prefs.get('captionLang'));
            });
        }
        if (typeof root.requestAnimationFrame === 'function') raf = root.requestAnimationFrame(loop);
        else paint();
        return handle;
    }

    const api = { attach, cueAt, speakerColor };
    root.OVCaptions = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
