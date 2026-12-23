/**
 * openvibe-shared/motion.js — the network's motion, small and opt-in (plan 2026-10-28 §3.11): a page marks what moves and
 * this makes it move, once, when it is seen. The server always renders the finished state (the real number, the whole
 * scene, the plain placeholder), so a page is complete without this file, with motion off (html[data-ov-motion=off])
 * and for crawlers. Calm (html[data-ov-motion=reduced]: the person's choice, or the device asking for less motion)
 * plays all of it, gentler: a reveal rises a third as far, a number counts up quicker, the ghost cursor glides slower
 * and waits longer.
 *
 *   [data-ov-reveal]          fades and rises in the first time it scrolls into view (html.ov-motion hides it until then)
 *   [data-ov-ticker="1204"]   counts up to its number when seen (the text the server wrote is the end state)
 *   input[data-ov-typed="a|b|c"]  types each hint into the placeholder in turn, erases it, moves on; stops for good
 *                             once the box is focused or has text
 *   [data-ov-ghost]           a scene's ghost cursor (4.106.0, MOTION-1): an arrow walks to each [data-ov-ghost-step="N"]
 *                             inside it in order, "clicks" (a ring that widens and fades) and marks that step
 *                             data-ov-ghost-on (the page draws what "chosen" looks like), dwells, moves on, and starts
 *                             over after the last. It plays only while the scene is in view and the tab is shown, and
 *                             pauses the moment either stops. Calm (the person's choice, or the device asking for less
 *                             motion) plays it once, slower, then the cursor rests: no endless loop. Off never shows
 *                             it, also when Motion turns Off while it plays. Gone for good the moment the reader
 *                             touches, clicks, types or focuses inside the scene, or the scene leaves the page. The
 *                             cursor is aria-hidden and takes no focus or pointer events.
 *
 * Runs by itself when it loads; OpenVibeMotion.enhance(container) again for markup added later. Idempotent.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'motion.css': '09b68f7f0b05' };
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

    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    // 'full' | 'calm' | 'off': <html data-ov-motion> is the signal (theme-loader.js); without the loader, ask the device.
    const motion = () => { const m = html.getAttribute('data-ov-motion'); return m === 'off' ? 'off' : m === 'reduced' || (!m && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'calm' : 'full'; };
    const still = () => motion() === 'off';
    const seen = typeof IntersectionObserver === 'function'
        ? (el, fn, margin) => { const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fn(e.target); } }), { rootMargin: margin || '0px 0px -8% 0px' }); io.observe(el); }
        : (el, fn) => fn(el);

    function tick(el) {
        const end = Number(el.getAttribute('data-ov-ticker'));
        const text = el.textContent;
        if (!Number.isFinite(end) || end <= 0 || still()) return;
        const t0 = performance.now(), dur = Math.min(1400, 500 + Math.log10(end + 1) * 220) * (motion() === 'calm' ? 0.6 : 1);
        const step = (t) => {
            const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
            el.textContent = k < 1 ? Math.round(end * e).toLocaleString('en-US') : text;
            if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    function typed(input) {
        const hints = String(input.getAttribute('data-ov-typed') || '').split('|').map((s) => s.trim()).filter(Boolean);
        const base = input.getAttribute('placeholder') || '';
        if (!hints.length || still()) return;
        let i = 0, n = 0, dir = 1, timer = 0, stopped = false;
        const stop = () => { stopped = true; clearTimeout(timer); input.setAttribute('placeholder', base); };
        input.addEventListener('focus', stop, { once: true });
        input.addEventListener('input', stop, { once: true });
        const run = () => {
            if (stopped || input.value) return stop();
            const h = hints[i];
            n += dir;
            input.setAttribute('placeholder', h.slice(0, n));
            let wait = dir > 0 ? 45 + Math.random() * 40 : 22;
            if (dir > 0 && n >= h.length) { dir = -1; wait = 1700; } else if (dir < 0 && n <= 0) { dir = 1; i = (i + 1) % hints.length; wait = 380; }
            timer = setTimeout(run, wait);
        };
        timer = setTimeout(run, 900);
    }

    const GHOST_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8.2-6.1 1.3 3.6 6.8-2.6 1.4-3.6-6.8L5 18.6z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="ov-ghost-ring"></span>';

    function ghost(scene) {
        if (still()) return;
        const steps = Array.prototype.slice.call(scene.querySelectorAll('[data-ov-ghost-step]'))
            .sort((a, b) => Number(a.getAttribute('data-ov-ghost-step')) - Number(b.getAttribute('data-ov-ghost-step')));
        if (!steps.length) return;
        cssLink('ov-ghost-css', 'motion.css', CSS_REV['motion.css']);
        if (getComputedStyle(scene).position === 'static') scene.classList.add('ov-ghost-host');
        const cur = document.createElement('span');
        cur.className = 'ov-ghost';
        cur.setAttribute('aria-hidden', 'true');
        cur.innerHTML = GHOST_SVG;
        scene.appendChild(cur);
        let i = 0, timer = 0, visible = false, gone = false, paused = true, done = false, placed = scene.isConnected;
        const slow = () => (motion() === 'calm' ? 1.5 : 1);
        // It moves only while someone can see it: in view, the tab shown, and Motion not Off.
        const live = () => !gone && visible && !document.hidden && !still();
        const mark = (el) => { steps.forEach((x) => x.removeAttribute('data-ov-ghost-on')); if (el) el.setAttribute('data-ov-ghost-on', ''); };
        const place = (el) => {
            const a = scene.getBoundingClientRect(), b = el.getBoundingClientRect();
            // Toward the left of the step (where a radio or an icon usually is), so the arrow does not cover its words.
            const x = b.left - a.left + Math.min(b.width * 0.18, 26), y = b.top - a.top + b.height * 0.6;
            cur.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        };
        const step = () => {
            if (!live()) return;
            const el = steps[i];
            place(el);
            cur.classList.add('is-on');
            timer = setTimeout(() => {
                if (!live()) return;
                cur.classList.remove('is-click'); void cur.offsetWidth; cur.classList.add('is-click');
                mark(el);
                i = (i + 1) % steps.length;
                // Calm shows the whole demo once, gentler, and rests: Calm reduces, only Off removes, and nothing loops.
                if (i === 0 && motion() === 'calm') { done = true; timer = setTimeout(rest, 1300 * slow()); return; }
                timer = setTimeout(step, (i === 0 ? 2600 : 1300) * slow());
            }, 650 * slow());
        };
        const rest = () => { cur.classList.remove('is-on'); mark(null); timer = setTimeout(stop, 400); };
        const sync = () => {
            if (gone) return;
            // A scene taken out of the page is finished: let go of the document's listener and the observers with it.
            if (scene.isConnected) placed = true; else if (placed) return stop();
            if (live()) {
                // Already playing: the same Motion written again (theme-loader re-applies it) changes nothing.
                if (!paused) return;
                if (done) return stop();
                paused = false; clearTimeout(timer); timer = setTimeout(step, 500);
                return;
            }
            paused = true; clearTimeout(timer); cur.classList.remove('is-on');
            if (still()) mark(null);
        };
        const io = typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((es) => es.forEach((e) => { visible = e.isIntersecting; sync(); }), { threshold: 0.4 }) : null;
        const mo = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
        // The tab and Motion are listened to only while the scene is near the view (200 px): a document listener or an
        // observer on <html> would hold a scene the page removed while it was away, and nothing would tell it to let go.
        // Off chosen while it is away still clears the chosen step before the scene comes back into view.
        let heard = false;
        const hear = (on) => {
            if (on === heard) return;
            heard = on;
            if (on) { document.addEventListener('visibilitychange', sync); if (mo) mo.observe(html, { attributes: true, attributeFilter: ['data-ov-motion'] }); }
            else { document.removeEventListener('visibilitychange', sync); if (mo) mo.disconnect(); }
        };
        const near = io ? new IntersectionObserver((es) => es.forEach((e) => { hear(e.isIntersecting); sync(); }), { rootMargin: '200px 0px' }) : null;
        const EVENTS = ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchstart'];
        function stop() {
            if (gone) return;
            gone = true; clearTimeout(timer); mark(null); cur.remove();
            if (io) io.disconnect();
            if (near) near.disconnect();
            hear(false);
            EVENTS.forEach((ev) => scene.removeEventListener(ev, stop, true));
        }
        EVENTS.forEach((ev) => scene.addEventListener(ev, stop, { capture: true, passive: true }));
        if (io) { io.observe(scene); near.observe(scene); } else { hear(true); visible = true; sync(); }
    }

    function enhance(scope) {
        const box = scope || document;
        const all = (sel) => Array.prototype.slice.call(box.querySelectorAll(sel));
        const once = (el, key) => { if (el.dataset[key]) return false; el.dataset[key] = '1'; return true; };
        all('[data-ov-reveal]').forEach((el) => { if (once(el, 'ovReveal')) { if (still()) el.classList.add('is-in'); else seen(el, (x) => x.classList.add('is-in')); } });
        all('[data-ov-ticker]').forEach((el) => { if (once(el, 'ovTicker')) seen(el, tick, '0px'); });
        all('input[data-ov-typed]').forEach((el) => { if (once(el, 'ovTyped')) typed(el); });
        all('[data-ov-ghost]').forEach((el) => { if (once(el, 'ovGhost')) ghost(el); });
    }

    html.classList.add('ov-motion');
    root.OpenVibeMotion = { enhance };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhance(document));
    else enhance(document);
})(typeof globalThis !== 'undefined' ? globalThis : this);
