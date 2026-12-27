/*
 * openvibe-shared/route-transition.js — what a page move looks like (roadmap WS-P): web-runtime.js's rt.enter() fetches
 * this on the first in-site move. A thin progress bar at the top of the window; after 150 ms a centred line in the
 * page, "Loading Content…" with the current phase under it ("applying styles", "starting up", or the site's own
 * rt.status("Loading clips…")); then the page fades in (opacity only: a transform would make the page the containing
 * block of its position:fixed children, and a bottom sheet or a floating button would jump while it ran). Theme tokens colour it (--accent, --accent-light,
 * --text-muted); reduced motion gets no animation.
 *
 *   const h = OVRouteFx.start(section, { label, prefix })  → { status(text), done() }; follows <prefix>:phase events
 *   OVRouteFx.bar('run' | 'done')                  → the top bar alone (a site's own loads)
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'route-transition.css': '9974b9909626' };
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

    if (typeof document === 'undefined' || root.OVRouteFx) return;
    cssLink('ovrt-css', 'route-transition.css', CSS_REV['route-transition.css']);

    let barEl = null, barTimer = 0;
    function bar(state) {
        if (!barEl) { barEl = document.createElement('div'); barEl.className = 'ovrt-bar'; barEl.setAttribute('aria-hidden', 'true'); document.body.appendChild(barEl); }
        root.clearTimeout(barTimer);
        if (state === 'run') { barEl.classList.remove('is-done', 'is-run'); void barEl.offsetWidth; barEl.classList.add('is-run'); }
        else { barEl.classList.add('is-done'); barTimer = root.setTimeout(() => barEl.classList.remove('is-run', 'is-done'), 600); }
    }
    // Motion off (html[data-ov-motion=off], theme-loader.js) is the only setting that skips an effect; Calm plays it.
    const reduced = () => document.documentElement.getAttribute('data-ov-motion') === 'off';

    const PHASES = { styles: 'applying styles', code: 'starting up' };
    const enterTimers = new WeakMap();
    function start(section, { label, prefix = 'ov' } = {}) {
        bar('run');
        let wait = null, open = true;
        const onPhase = (e) => { if (wait && e.detail && PHASES[e.detail.phase]) wait.querySelector('small').textContent = PHASES[e.detail.phase]; };
        document.addEventListener(`${prefix}:phase`, onPhase);
        const t = root.setTimeout(() => {
            if (!open) return;
            wait = document.createElement('div');
            wait.className = 'ovrt-wait';
            wait.setAttribute('role', 'status');
            wait.innerHTML = '<i></i><span></span><small></small>';
            wait.querySelector('span').textContent = `Loading ${label || 'page'}…`;
            // Over the page's visible area, but outside it: a page script that re-renders its section while the
            // route loads cannot take the line away.
            const r = section.getBoundingClientRect(), top = Math.max(r.top, 0);
            Object.assign(wait.style, { left: `${r.left}px`, width: `${r.width}px`, top: `${top}px`, height: `${Math.max(160, Math.min(r.bottom, root.innerHeight) - top)}px` });
            document.body.appendChild(wait);
        }, 150);
        return {
            status(text) { if (wait) wait.querySelector('small').textContent = String(text || ''); },
            done() {
                open = false;
                root.clearTimeout(t);
                document.removeEventListener(`${prefix}:phase`, onPhase);
                if (wait) wait.remove();
                bar('done');
                if (reduced()) return;
                section.classList.remove('ovrt-enter');
                void section.offsetWidth;
                section.classList.add('ovrt-enter');
                root.clearTimeout(enterTimers.get(section));
                enterTimers.set(section, root.setTimeout(() => { enterTimers.delete(section); section.classList.remove('ovrt-enter'); }, 400));
            },
        };
    }

    root.OVRouteFx = { start, bar };
})(typeof window !== 'undefined' ? window : globalThis);
