/*
 * openvibe-shared/ov-audio.js: the network's one sound player, with its waveform drawn (OVAudio). Any site shows a sound
 * file with it: a 48 px play button, the wave (the part heard is lit), the time left, and the words under it, where
 * pressing a line plays from there and the line being said is lit.
 *
 * It is the same player as an OpenVibe.Publishing audio block (openvibe-publishing blocks-audio.js and blocks.css,
 * `.ov-audio`): the same markup, classes and behaviour, so a post's recording and a site's sound read as one player.
 * Whichever of the two scripts loads first drives every `[data-ov-audio]` figure; the other stands down
 * (window.__ovAudioBlocks), so a press never plays and pauses at once.
 *
 *   OVAudio.html({ src, peaks, seconds, by, title, when, lines: [{ at: 4, text: 'Hello' }], id })   → markup (a string)
 *   OVAudio.create(sameOptions)        → the figure, with its look linked; add it to the page
 *   OVAudio.create({ src, measure })   → measure: the sound as a Blob or ArrayBuffer (a file just picked), or true to
 *                                        fetch src once: its wave is measured on the device and drawn. Off by default.
 *   OVAudio.peaks(samples, bars = 48)  → a wave as a string, one character a bar, 0 (silent) to z (loudest)
 *   OVAudio.measure(blobOrBuffer, bars) → Promise of the same string, decoded on the device
 *   OVAudio.draw(figure, peaks)        → redraws a figure's wave
 *
 * Without peaks the wave is a flat row of bars. A source that is not http(s), blob: or a path on this site gets no
 * player: the words stay and say the recording is not available.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-audio.css': '4b8e54ea1e91' };
    // The look is a stylesheet beside this script, never an injected <style> (a strict style-src shows it).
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
    if (typeof document === 'undefined' || root.OVAudio) return;

    const PEAKS_RE = /^[0-9a-z]{8,240}$/;
    const FLAT = '4'.repeat(48);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
    const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    // A browser drops tabs and line breaks from a URL and reads `\` as `/`, so `/\host` and `/<tab>/host` are another
    // site, as `//host` is: those are checked as the browser will read them.
    const safeSrc = (s) => {
        const u = typeof s === 'string' ? s.replace(/[\t\n\r]/g, '') : '';
        return /^(https?:|blob:)/i.test(u) || /^\/(?![/\\])/.test(u) ? u : '';
    };
    const text = (v) => (typeof v === 'string' && v ? v : '');
    const headOf = (o) => [o.by, o.title, o.when].map(text).filter(Boolean).join(' · ');
    // A line's time is a number of seconds (or one written as a string); null, '' or true is no time.
    const atOf = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);

    /** The wave's path: one stroke a bar, centred, 1 to 30 units tall in a 32-unit box. */
    function wavePath(peaks) {
        return Array.from(peaks, (c, i) => { const v = 1 + parseInt(c, 36) * 29 / 35; return 'M' + (i * 3 + 1.5) + ' ' + (16 - v / 2).toFixed(1) + 'v' + v.toFixed(1); }).join('');
    }
    function waveSvg(cls, peaks) {
        return `<svg class="${cls}" viewBox="0 0 ${peaks.length * 3} 32" preserveAspectRatio="none" aria-hidden="true"><path d="${wavePath(peaks)}"/></svg>`;
    }

    function html(o) {
        o = o || {};
        const src = safeSrc(o.src), head = headOf(o), length = Number(o.seconds), seconds = Number.isFinite(length) && length > 0 ? length : 0;
        const wave = PEAKS_RE.test(String(o.peaks || '')) ? String(o.peaks) : FLAT;
        const lines = (Array.isArray(o.lines) ? o.lines : [])
            .filter((l) => l && Number.isFinite(atOf(l.at)) && atOf(l.at) >= 0 && typeof l.text === 'string' && l.text)
            .map((l) => ({ at: atOf(l.at), text: l.text }))
            .sort((a, b) => a.at - b.at);
        const words = lines.length
            ? lines.map((l) => `<p class="ov-audio-line" data-at="${l.at}"><button type="button" class="ov-audio-at" aria-label="Play from ${clock(l.at)}">${clock(l.at)}</button> <span>${esc(l.text)}</span></p>`).join('')
            : (typeof o.words === 'string' && o.words ? `<p>${esc(o.words)}</p>` : '');
        return `<figure class="ov-audio"${o.id ? ` data-media-id="${esc(o.id)}"` : ''} data-state="${src ? 'available' : 'broken'}"${src ? ' data-ov-audio' : ''}>`
            + (head ? '<figcaption class="ov-audio-by">' + [text(o.by) && `<b>${esc(o.by)}</b>`, text(o.title) && esc(o.title), text(o.when) && `<span>${esc(o.when)}</span>`].filter(Boolean).join(' · ') + '</figcaption>' : '')
            + (src
                ? `<div class="ov-audio-bar"><button type="button" class="ov-audio-play" aria-label="${esc('Play' + (head ? ': ' + head : ''))}"></button>`
                    + `<div class="ov-audio-wave">${waveSvg('ov-audio-all', wave)}${waveSvg('ov-audio-done', wave)}`
                    + `<input class="ov-audio-seek" type="range" min="0" max="${seconds || 1}" step="0.1" value="0" aria-label="Position in the recording"></div>`
                    + `<span class="ov-audio-time">${seconds ? clock(seconds) : ''}</span></div>`
                    + `<audio controls preload="none" src="${esc(src)}"></audio>`
                : '<div class="ov-audio-gone" role="note">This recording is not available.</div>')
            + (words ? `<blockquote class="ov-audio-words">${words}</blockquote>` : '')
            + '</figure>';
    }

    /** Samples (one channel, or a list of channels) → the loudest of each bar, scaled to the loudest bar. */
    function peaks(samples, bars) {
        const n = Math.max(8, Math.min(240, Math.round(Number(bars) || 48)));
        const channels = samples && typeof samples.length === 'number' && typeof samples[0] === 'number' ? [samples] : Array.from(samples || []);
        const length = channels.reduce((m, c) => Math.max(m, c.length || 0), 0);
        const top = new Array(n).fill(0);
        for (let b = 0; b < n; b++) {
            const from = Math.floor(b * length / n), to = Math.max(from + 1, Math.floor((b + 1) * length / n));
            for (const c of channels) for (let i = from; i < to && i < c.length; i++) { const v = Math.abs(c[i]); if (v > top[b] && Number.isFinite(v)) top[b] = v; }
        }
        const loudest = Math.max(...top);
        return top.map((v) => (loudest > 0 ? Math.round(v / loudest * 35) : 0).toString(36)).join('');
    }

    function measure(source, bars) {
        const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
        if (!Offline) return Promise.reject(new Error('This browser cannot measure a sound'));
        const bytes = Promise.resolve(source).then((b) => (b instanceof ArrayBuffer ? b : b.arrayBuffer()));
        // decodeAudioData takes the buffer over, so it gets a copy and the caller keeps theirs.
        return bytes.then((buf) => new Offline(1, 1, 44100).decodeAudioData(buf.slice(0)))
            .then((sound) => peaks(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)), bars));
    }

    function draw(fig, wave) {
        wave = String(wave || '');
        if (!fig || !PEAKS_RE.test(wave)) return;
        fig.querySelectorAll('.ov-audio-all, .ov-audio-done').forEach((svg) => {
            svg.setAttribute('viewBox', `0 0 ${wave.length * 3} 32`);
            svg.querySelector('path').setAttribute('d', wavePath(wave));
        });
        fig.dataset.peaks = wave;
    }

    function create(o) {
        o = o || {};
        cssLink('ov-audio-style', 'ov-audio.css', CSS_REV['ov-audio.css']);
        const t = document.createElement('template');
        t.innerHTML = html(o);
        const fig = t.content.firstElementChild;
        const src = safeSrc(o.src);
        if (o.measure && src && !PEAKS_RE.test(String(o.peaks || ''))) {
            const from = o.measure === true ? root.fetch(src).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }) : o.measure;
            fig.setAttribute('data-measuring', '');
            measure(from, o.bars).then((w) => draw(fig, w), () => {}).then(() => fig.removeAttribute('data-measuring'));
        }
        return fig;
    }

    root.OVAudio = { html, create, peaks, measure, draw };
    document.documentElement.classList.add('ov-audio-on');
    // Publishing's blocks-audio.js got here first: it drives the same markup the same way.
    if (root.__ovAudioBlocks) return;
    root.__ovAudioBlocks = true;

    const figureOf = (el) => (el && el.closest ? el.closest('[data-ov-audio]') : null);
    const soundOf = (fig) => fig.querySelector('audio');
    const lengthOf = (fig) => { const d = soundOf(fig).duration; return Number.isFinite(d) && d > 0 ? d : Number(fig.querySelector('.ov-audio-seek').max) || 0; };
    function show(fig) {
        const sound = soundOf(fig), seek = fig.querySelector('.ov-audio-seek'), total = lengthOf(fig), now = sound.currentTime;
        if (total && Number(seek.max) !== total) seek.max = String(total);
        seek.value = String(now);
        seek.setAttribute('aria-valuetext', `${clock(now)} of ${clock(total)}`);
        fig.style.setProperty('--ov-audio-at', `${total ? Math.min(100, now / total * 100) : 0}%`);
        fig.querySelector('.ov-audio-time').textContent = clock(sound.paused && !now ? total : Math.max(0, total - now));
        let lit = null;
        const lines = fig.querySelectorAll('.ov-audio-line');
        if (!sound.paused || now) lines.forEach((l) => { if (Number(l.dataset.at) <= now + 0.15) lit = l; });
        lines.forEach((l) => l.toggleAttribute('data-now', l === lit));
    }
    function frame(fig) {
        if (!fig.isConnected) { soundOf(fig).pause(); return; }
        show(fig);
        if (!soundOf(fig).paused) requestAnimationFrame(() => frame(fig));
    }
    function state(fig, playing) {
        const play = fig.querySelector('.ov-audio-play');
        fig.toggleAttribute('data-playing', playing);
        play.setAttribute('aria-label', play.getAttribute('aria-label').replace(/^(Play|Pause)/, playing ? 'Pause' : 'Play'));
    }
    function failed(fig) {
        state(fig, false);
        fig.setAttribute('data-failed', '');
        fig.querySelector('.ov-audio-time').textContent = 'Try again';
    }
    function start(fig, at) {
        const sound = soundOf(fig);
        fig.removeAttribute('data-failed');
        if (sound.error) sound.load();
        if (at != null) sound.currentTime = at;
        const p = sound.play();
        if (p) p.catch((e) => { if (e.name !== 'AbortError') failed(fig); });
    }

    document.addEventListener('click', (e) => {
        const fig = figureOf(e.target);
        if (!fig) return;
        if (e.target.closest('.ov-audio-play')) { if (soundOf(fig).paused) start(fig); else soundOf(fig).pause(); return; }
        const line = e.target.closest('.ov-audio-line');
        if (line && !e.target.closest('a') && (e.target.closest('.ov-audio-at') || !String(root.getSelection() || ''))) start(fig, Number(line.dataset.at));
    });
    document.addEventListener('input', (e) => {
        const fig = figureOf(e.target);
        if (fig && e.target.classList.contains('ov-audio-seek')) { soundOf(fig).currentTime = Number(e.target.value); show(fig); }
    });
    // Sound events do not bubble, but the document still hears them on the way down.
    const on = (type, fn) => document.addEventListener(type, (e) => { const fig = e.target.tagName === 'AUDIO' && figureOf(e.target); if (fig) fn(fig); }, true);
    on('play', (fig) => {
        document.querySelectorAll('[data-ov-audio] audio').forEach((other) => { if (other !== soundOf(fig)) other.pause(); });
        state(fig, true);
        frame(fig);
    });
    on('pause', (fig) => { state(fig, false); show(fig); });
    on('ended', (fig) => { soundOf(fig).currentTime = 0; show(fig); });
    on('loadedmetadata', show);
    on('error', failed);
})(typeof window !== 'undefined' ? window : globalThis);
