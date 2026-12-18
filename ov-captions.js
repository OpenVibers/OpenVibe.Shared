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

    const CSS = `
.ovc { position: absolute; inset: auto 0 0 0; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 0 12px; pointer-events: none; z-index: 5; font: inherit; }
.ovc-row { align-self: flex-end; display: flex; }
.ovc-cc { pointer-events: auto; appearance: none; border: 1px solid color-mix(in srgb, var(--border, #26344d) 70%, transparent); background: color-mix(in srgb, var(--bg-card, #131c2e) 82%, transparent); color: var(--text-primary, #e6edf7); border-radius: 9px; min-width: 40px; height: 32px; padding: 0 9px; font: 700 12px/1 inherit; letter-spacing: .04em; cursor: pointer; backdrop-filter: blur(6px); }
.ovc-cc[aria-expanded="true"], .ovc-cc:hover { background: var(--bg-hover, #1b2740); }
.ovc-cc:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovc-menu { pointer-events: auto; position: absolute; right: 12px; bottom: 44px; min-width: 190px; padding: 6px; border-radius: 14px; background: var(--bg-card, #131c2e); border: 1px solid color-mix(in srgb, var(--border, #26344d) 80%, transparent); box-shadow: 0 18px 50px rgba(0,0,0,.45); display: flex; flex-direction: column; gap: 2px; }
.ovc-menu[hidden] { display: none; }
.ovc-mi { appearance: none; border: 0; background: none; color: var(--text-primary, #e6edf7); font: inherit; font-size: 14px; text-align: left; padding: 9px 10px; border-radius: 9px; cursor: pointer; display: flex; justify-content: space-between; gap: 12px; align-items: center; min-height: 40px; }
.ovc-mi:hover { background: var(--bg-hover, #1b2740); }
.ovc-mi .ovc-on { color: var(--accent, #3b82f6); font-weight: 700; }
.ovc-lines { display: flex; flex-direction: column; align-items: center; gap: 3px; width: 100%; padding-bottom: var(--ovc-bottom, 58px); }
.ovc-lines.is-off { display: none; }
.ovc-card { max-width: min(82%, 640px); background: rgba(0,0,0,.74); color: #fff; border-radius: 9px; padding: .38em .65em .45em; font-size: calc(17px * var(--ov-text-scale, 1) * var(--ovc-scale, 1)); line-height: 1.32; text-align: center; overflow-wrap: anywhere; transition: opacity var(--ov-dur-2, .16s) ease, transform var(--ov-dur-2, .16s) var(--ov-ease-out, cubic-bezier(.2,.9,.3,1)); }
.ovc-card.is-prev { opacity: .62; font-size: calc(15px * var(--ov-text-scale, 1) * var(--ovc-scale, 1)); }
.ovc[data-size="small"] { --ovc-scale: .85; }
.ovc[data-size="large"] { --ovc-scale: 1.3; }
.ovc-sound { display: block; color: #c9d4e6; font-style: italic; font-size: .82em; margin-bottom: .15em; }
.ovc-who { font-weight: 700; }
html[data-ov-motion="off"] .ovc-card { transition: none; }
@media (max-width: 520px) { .ovc-card { max-width: 92%; } .ovc-lines { padding-bottom: var(--ovc-bottom, 50px); } }
`;
    let stylesDone = false;
    function styles() {
        if (stylesDone || typeof document === 'undefined') return;
        stylesDone = true;
        const st = document.createElement('style');
        st.id = 'ov-captions-css';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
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
        function closeMenu() { menu.hidden = true; ccBtn.setAttribute('aria-expanded', 'false'); if (playerCc) playerCc.setAttribute('aria-expanded', 'false'); }
        ccBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (menu.hidden) { buildMenu(); menu.hidden = false; ccBtn.setAttribute('aria-expanded', 'true'); }
            else closeMenu();
        });
        // Inside OpenVibe's player (4.466.0; the owner, 12-17: "why have twice"): the player's own CC button opens this
        // menu (Captions off, then each language) and this overlay draws no second CC of its own.
        // 4.466.0, after the dot's review (12-18): the overlay only stands its CC down while the player's own CC is
        // showing (the player hides it when the video has no <track>, and captions fetched by this overlay alone must
        // keep a button), and the hook on the player's button goes when this overlay is destroyed (a remount).
        let playerCc = null, onPlayerCc = null, ccSync = null;
        const syncCc = () => {
            if (!playerCc) return;
            const shown = !playerCc.hidden;
            ccBtn.hidden = shown;
            el.classList.toggle('is-in-player', shown);
        };
        const adoptPlayerCc = () => {
            const b = !playerCc && !destroyed && box.querySelector ? box.querySelector('.ov-player-cc') : null;
            if (!b) return;
            playerCc = b;
            b.setAttribute('aria-haspopup', 'menu');
            b.setAttribute('aria-expanded', 'false');
            onPlayerCc = (e) => {
                e.stopImmediatePropagation(); e.preventDefault();
                if (menu.hidden) { buildMenu(); menu.hidden = false; b.setAttribute('aria-expanded', 'true'); }
                else closeMenu();
            };
            b.addEventListener('click', onPlayerCc, true);
            syncCc();
            if (typeof root.MutationObserver === 'function') {
                ccSync = new root.MutationObserver(syncCc);
                ccSync.observe(b, { attributes: true, attributeFilter: ['hidden'] });
            }
        };
        adoptPlayerCc();
        if (!playerCc) { setTimeout(adoptPlayerCc, 0); if (video) video.addEventListener('loadedmetadata', adoptPlayerCc, { once: true }); }
        const onDocClick = (e) => { if (!menu.hidden && !el.contains(e.target) && !(playerCc && playerCc.contains(e.target))) closeMenu(); };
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
                if (video) video.removeEventListener('loadedmetadata', adoptPlayerCc);
                if (ccSync) { ccSync.disconnect(); ccSync = null; }
                if (playerCc) {
                    if (onPlayerCc) playerCc.removeEventListener('click', onPlayerCc, true);
                    playerCc.removeAttribute('aria-haspopup');
                    playerCc.removeAttribute('aria-expanded');
                    playerCc = null; onPlayerCc = null;
                }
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
