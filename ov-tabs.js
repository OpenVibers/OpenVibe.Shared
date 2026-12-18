/**
 * openvibe-shared/ov-tabs.js — one tab bar for every site (4.284.0; the owner, 11-16: "the tabs … Messages, Friends, Global
 * … should have like a nice animation effect … reusable, and update openvibe.design for this type of tab system, so it's
 * nice and animated and considers theme").
 *
 *   OVTabs.ink(list, { selector, kind, key }) → { update(), destroy() }
 *     list       the element holding the tabs (role="tablist" or any row)
 *     selector   which children are tabs (default [role="tab"]); the chosen one has aria-selected="true"
 *     kind       'pill' (default: a raised pill behind the chosen tab) or 'line' (an accent line under it)
 *     key        a name for the bar: a page that draws its bar again (a panel that rebuilds on every switch) gets the ink
 *                gliding from where it last was, not jumping
 *
 * The list keeps its markup, its clicks and its keys; this adds one ink element behind the tabs and moves it when
 * aria-selected changes (a MutationObserver) or the row resizes. The ink is drawn in the theme's tokens (--bg-elevated,
 * --accent); a site can name its own with --ovtb-ink and --ovtb-edge. It glides with a little overshoot, shorter under
 * Calm, and jumps under Off (html[data-ov-motion]).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-tabs.css': 'c7e1dffe8d96' };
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

    if (typeof document === 'undefined' || root.OVTabs) return;
    let styled = false;
    function styles() { cssLink('ovtb-styles', 'ov-tabs.css', CSS_REV['ov-tabs.css']); }
    const memo = new Map();   // key → where the ink last was { x, y, w, h }

    function ink(list, o = {}) {
        if (!list || !list.isConnected && !list.parentNode) return null;
        styles();
        const sel = o.selector || '[role="tab"]';
        const line = o.kind === 'line';
        list.classList.add('ovtb', line ? 'ovtb-line' : 'ovtb-pill');
        let bar = list.querySelector(':scope > .ovtb-ink');
        if (!bar) { bar = document.createElement('span'); bar.className = 'ovtb-ink'; bar.setAttribute('aria-hidden', 'true'); list.prepend(bar); }
        const key = o.key ? String(o.key) : '';
        const put = (b, animate) => {
            if (!animate) bar.style.transition = 'none';
            bar.style.width = `${b.w}px`; bar.style.height = `${b.h}px`;
            bar.style.transform = `translate(${b.x}px, ${b.y}px)`; bar.style.opacity = '1';
            if (!animate) { void bar.offsetWidth; bar.style.transition = ''; }
        };
        const where = () => {
            const on = list.querySelector(`${sel}[aria-selected="true"]`);
            if (!on || !on.offsetParent) return null;
            const lr = list.getBoundingClientRect(), r = on.getBoundingClientRect();
            const x = r.left - lr.left - list.clientLeft + list.scrollLeft;
            const y = r.top - lr.top - list.clientTop + list.scrollTop;
            return line ? { x: x + 10, y: y + r.height - 3, w: Math.max(12, r.width - 20), h: 3 } : { x, y, w: r.width, h: r.height };
        };
        const place = (animate) => {
            const b = where();
            if (!b) { bar.style.opacity = '0'; return; }
            put(b, animate);
            if (key) memo.set(key, b);
        };
        // Drawn again: start where the ink last was, then glide to the chosen tab.
        const was = key ? memo.get(key) : null;
        if (was) { put(was, false); requestAnimationFrame(() => requestAnimationFrame(() => place(true))); }
        else requestAnimationFrame(() => place(false));
        let tick = 0;
        const soon = () => { if (!tick) tick = requestAnimationFrame(() => { tick = 0; place(true); }); };
        const mo = typeof MutationObserver === 'function' ? new MutationObserver(soon) : null;
        if (mo) mo.observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place(false)) : null;
        if (ro) ro.observe(list);
        list.addEventListener('scroll', soon, { passive: true });
        return { update: () => place(true), destroy() { if (mo) mo.disconnect(); if (ro) ro.disconnect(); bar.remove(); list.classList.remove('ovtb', 'ovtb-line', 'ovtb-pill'); } };
    }

    root.OVTabs = { ink };
})(typeof window !== 'undefined' ? window : globalThis);
