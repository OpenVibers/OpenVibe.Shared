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
 *   input[data-ov-typed="a|b|c"]  each hint takes the placeholder in turn, whole (never an empty box between two);
 *                             stops for good once the box is focused or has text, or ov-trending.js draws it
 *   [data-ov-ghost]           a scene's ghost cursor (4.106.0, MOTION-1): an arrow walks to each [data-ov-ghost-step="N"]
 *                             inside it in order, "clicks" (a ring that widens and fades) and marks that step
 *                             data-ov-ghost-on (the page draws what "chosen" looks like), dwells, moves on, and starts
 *                             over after the last. It plays only while the scene is in view and the tab is shown, and
 *                             pauses the moment either stops. Calm (the person's choice, or the device asking for less
 *                             motion) plays it once, slower, then the cursor rests: no endless loop. Off never shows
 *                             it, also when Motion turns Off while it plays. Gone for good the moment the reader
 *                             touches, clicks, types or focuses inside the scene, or the scene leaves the page. The
 *                             cursor is aria-hidden and takes no focus or pointer events.
 *   [data-ov-ghost][data-ov-ghost-show]  the same, opted in to "Show me": under Calm or Off it does not play by
 *                             itself; a line after the scene says why (Motion is off, Calm is on, or the device asks
 *                             for less motion) and its "Show me" plays the demo once, on request. Touching the scene
 *                             still ends a play; the setting itself is never changed.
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

    // A search box is never blank (the owner, 12-23: open.shoes' home showed an empty box at 390 px). The hints take
    // turns as whole words: the box shows the one in its HTML (the first hint, sc.room) at first paint, without script
    // and with motion Off, and the next replaces it outright, never erased letter by letter through an empty box.
    // ov-trending.js draws the same hints as its line once it holds the box (data-ovt-on): then this stands down.
    function typed(input) {
        const hints = String(input.getAttribute('data-ov-typed') || '').split('|').map((s) => s.trim()).filter(Boolean);
        const base = input.getAttribute('placeholder') || hints[0] || '';
        if (!input.getAttribute('placeholder') && base) input.setAttribute('placeholder', base);
        if (hints.length < 2 || still()) return;
        let i = hints.indexOf(base), timer = 0, stopped = false;   // words of its own show first, then the first hint
        const owned = () => input.hasAttribute('data-ovt-on');
        const stop = () => { stopped = true; clearTimeout(timer); if (!owned()) input.setAttribute('placeholder', base); };
        input.addEventListener('focus', stop, { once: true });
        input.addEventListener('input', stop, { once: true });
        const run = () => {
            if (stopped || input.value) return stop();
            if (owned()) { stopped = true; return; }
            if (!document.hidden) { i = (i + 1) % hints.length; input.setAttribute('placeholder', hints[i]); }
            timer = setTimeout(run, motion() === 'calm' ? 4200 : 2600);
        };
        timer = setTimeout(run, motion() === 'calm' ? 4200 : 2600);
    }

    const GHOST_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8.2-6.1 1.3 3.6 6.8-2.6 1.4-3.6-6.8L5 18.6z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="ov-ghost-ring"></span>';

    // data-ov-ghost-show: why it is still, and "Show me". Words for the line under a scene that does not play by itself.
    const WHY = { off: 'Motion is off, so this demo is still.', device: 'Your device asks for less motion, so this demo is still.', calm: 'Calm is on, so this demo is still.' };
    function stillWhy() {
        if (motion() === 'off') return WHY.off;
        let d = null;
        try { const tl = root.OpenVibeThemeLoader; d = tl && tl.display && typeof tl.display.get === 'function' ? tl.display.get() : null; } catch (e) { /* no loader: the device decides */ }
        const device = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        // The device counts only while the person has not chosen Calm themselves (theme-loader's Auto).
        return device && !(d && d.motion === 'reduced') ? WHY.device : WHY.calm;
    }

    // Each Show me line and the scene it belongs to: a scene taken out of the page leaves no dead line behind.
    const OWNER = typeof WeakMap === 'function' ? new WeakMap() : null;
    const sweep = () => { if (OWNER) document.querySelectorAll('.ov-ghost-show').forEach((b) => { const s = OWNER.get(b); if (s && !s.isConnected) b.remove(); }); };

    function ghost(scene) {
        // A scene marked data-ov-ghost-show (opt-in) never plays by itself under Calm or Off: a line under it says why and
        // its "Show me" plays the demo once, on request. Without the mark nothing changes: Calm plays it, Off never does.
        const ask = scene.hasAttribute('data-ov-ghost-show');
        if (still() && !ask) return;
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
        let asked = false, scoped = false, ending = false, touched = false;
        const slow = () => (motion() === 'calm' ? 1.5 : 1);
        // It may move: a play the person asked for, or by itself where it is allowed to (a plain scene unless Motion is
        // Off, a Show me scene only with motion on) and the person has not touched it.
        const may = () => !gone && (asked || (!touched && (ask ? motion() === 'full' : !still())));
        // It moves only while someone can see it: in view, the tab shown, and allowed to.
        const live = () => visible && !document.hidden && may();
        const mark = (el) => { steps.forEach((x) => x.removeAttribute('data-ov-ghost-on')); if (el) el.setAttribute('data-ov-ghost-on', ''); };
        const place = (el) => {
            const a = scene.getBoundingClientRect(), b = el.getBoundingClientRect();
            // Toward the left of the step (where a radio or an icon usually is), so the arrow does not cover its words.
            const x = b.left - a.left + Math.min(b.width * 0.18, 26), y = b.top - a.top + b.height * 0.6;
            cur.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        };
        let bar = null, words = null, btn = null;
        // A play asked for under Off glides inside the demo scope (theme-loader.css lets transitions run in [data-fx-demo]).
        const scope = (on) => {
            if (on && !scene.hasAttribute('data-fx-demo')) { scene.setAttribute('data-fx-demo', ''); scoped = true; }
            else if (!on && scoped) { scene.removeAttribute('data-fx-demo'); scoped = false; }
        };
        const rest = () => { clearTimeout(timer); cur.classList.remove('is-on'); mark(null); paused = true; };
        const unask = () => { asked = false; ending = false; scope(false); refresh(); };
        // The one round asked for is over: rest (or, where it may, play on by itself). Also when the scene leaves view or
        // the tab is hidden between the last step and this, so coming back never starts a second round nobody asked for.
        const finish = () => { clearTimeout(timer); unask(); if (!may()) rest(); else if (live()) timer = setTimeout(step, 2600 * slow()); else paused = true; };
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
                // A play on request is one round: it rests after the last step, and the button is back.
                if (i === 0 && asked) { ending = true; timer = setTimeout(finish, 1300 * slow()); return; }
                // Calm shows the whole demo once, gentler, and rests: Calm reduces, only Off removes, and nothing loops.
                if (i === 0 && motion() === 'calm') { done = true; timer = setTimeout(retire, 1300 * slow()); return; }
                timer = setTimeout(step, (i === 0 ? 2600 : 1300) * slow());
            }, 650 * slow());
        };
        const retire = () => { cur.classList.remove('is-on'); mark(null); timer = setTimeout(stop, 400); };
        const sync = () => {
            if (gone) return;
            if (ending && !live()) finish();
            if (bar) {
                // The scene taken out of the page takes its line with it (put back, the line comes back): a page that
                // swaps the scene and runs enhance() again shows one Show me, not a dead one beside the new.
                if (!scene.isConnected) bar.remove(); else if (!bar.isConnected) scene.after(bar);
                refresh();
            }
            // A plain scene taken out of the page is finished: let go of the document's listener and the observers with it.
            // A Show me scene keeps its button for when it is put back; away from the view it holds no listener either.
            if (scene.isConnected) placed = true; else if (placed && !ask) return stop();
            if (live()) {
                // Already playing: the same Motion written again (theme-loader re-applies it) changes nothing.
                if (!paused) return;
                if (done) return stop();
                paused = false; clearTimeout(timer); timer = setTimeout(step, 500);
                return;
            }
            paused = true; clearTimeout(timer); cur.classList.remove('is-on');
            // Off, or Calm on a Show me scene, while it plays by itself: still at once.
            if (still() || !may()) mark(null);
        };
        const io = typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((es) => es.forEach((e) => { visible = e.isIntersecting; sync(); }), { threshold: 0.4 }) : null;
        const mo = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
        // Calm or Off chosen on the device while a Show me scene plays by itself: it is still at once, and its line says so.
        const mq = ask && typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
        // The tab and Motion are listened to only while the scene is near the view (200 px): a document listener or an
        // observer on <html> would hold a scene the page removed while it was away, and nothing would tell it to let go.
        // Off chosen while it is away still clears the chosen step before the scene comes back into view.
        let heard = false;
        const hear = (on) => {
            if (on === heard) return;
            heard = on;
            if (on) {
                document.addEventListener('visibilitychange', sync);
                if (mo) mo.observe(html, { attributes: true, attributeFilter: ['data-ov-motion'] });
                if (mq && mq.addEventListener) mq.addEventListener('change', sync);
            } else {
                document.removeEventListener('visibilitychange', sync);
                if (mo) mo.disconnect();
                if (mq && mq.removeEventListener) mq.removeEventListener('change', sync);
            }
        };
        const near = io ? new IntersectionObserver((es) => es.forEach((e) => { hear(e.isIntersecting); sync(); }), { rootMargin: '200px 0px' }) : null;
        const EVENTS = ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchstart'];
        function stop() {
            if (gone) return;
            gone = true; clearTimeout(timer); mark(null); cur.remove();
            if (io) io.disconnect();
            if (near) near.disconnect();
            hear(false);
            EVENTS.forEach((ev) => scene.removeEventListener(ev, touch, true));
        }
        const touch = () => {
            if (!ask) return stop();
            // The person touched the scene: it never plays by itself again, and a play they asked for ends; Show me stays.
            touched = true;
            if (asked) unask();
            rest();
        };
        EVENTS.forEach((ev) => scene.addEventListener(ev, touch, { capture: true, passive: true }));
        function refresh() {
            if (!bar) return;
            bar.hidden = motion() === 'full';
            words.textContent = asked ? 'Showing it once.' : stillWhy();
            btn.setAttribute('aria-disabled', asked ? 'true' : 'false');
        }
        if (ask) {
            bar = document.createElement('div');
            bar.className = 'ov-ghost-show';
            words = document.createElement('p');
            words.setAttribute('aria-live', 'polite');
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ov-ghost-play';
            btn.textContent = 'Show me';
            bar.append(words, btn);
            if (OWNER) OWNER.set(bar, scene);
            sweep();
            scene.after(bar);
            btn.addEventListener('click', () => {
                // Pressed again while it plays (a double click, an impatient tap): the one play goes on, none is added.
                if (asked) return;
                asked = true; i = 0; mark(null); clearTimeout(timer); scope(true); refresh();
                // Brought into view if it is not (an instant jump: the person asked for less motion), then played.
                if (!visible && scene.scrollIntoView) scene.scrollIntoView({ block: 'nearest' });
                if (live()) { paused = false; timer = setTimeout(step, 200); } else paused = true;
            });
            refresh();
        }
        if (io) { io.observe(scene); near.observe(scene); } else { hear(true); visible = true; sync(); }
    }

    function enhance(scope) {
        const box = scope || document;
        const all = (sel) => Array.prototype.slice.call(box.querySelectorAll(sel));
        const once = (el, key) => { if (el.dataset[key]) return false; el.dataset[key] = '1'; return true; };
        all('[data-ov-reveal]').forEach((el) => { if (once(el, 'ovReveal')) { if (still()) el.classList.add('is-in'); else seen(el, (x) => x.classList.add('is-in')); } });
        all('[data-ov-ticker]').forEach((el) => { if (once(el, 'ovTicker')) seen(el, tick, '0px'); });
        // Its own mark (12-23): 'ovTyped' is data-ov-typed itself, so the hints read as done and never turned.
        all('input[data-ov-typed]').forEach((el) => { if (once(el, 'ovTypedOn')) typed(el); });
        all('[data-ov-ghost]').forEach((el) => { if (once(el, 'ovGhost')) ghost(el); });
    }

    html.classList.add('ov-motion');
    root.OpenVibeMotion = { enhance };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhance(document));
    else enhance(document);
})(typeof globalThis !== 'undefined' ? globalThis : this);
