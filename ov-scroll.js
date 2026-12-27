/* ov-scroll.js — OpenVibe's scrollbars (openvibe-shared 4.454.0; the owner, 12-16: "a custom shared system for modular
   multi purpose versatile completely customized scrollbars with anims and effects and cross platform/browser support that
   float on top and dont disturb shit … fully use the themes system … built in nav scroll buttons for horizontal or
   vertical scrolls or mobile device support … sdk/api enabled").

   The element stays the scroller: native scrolling, keyboard, wheel, touch and screen readers are untouched. This adds,
   per element, in its theme's colours:

     strip    a row that scrolls sideways (data-ov-scroll="strip"; scan(root, { strips: true }) takes .ov-scroll-x, .ov-rail
              and .ovk-tabs too, for a page that knows its rows can take two more children):
              round ‹ › buttons that float over its ends with a pointer (a screen's width per press, gone at each end),
              and soft edge fades on touch, where a swipe is the way.
     overlay  a list that scrolls down (data-ov-scroll="overlay"): the native bar goes and a thin thumb floats over the
              content's edge, taking no width; it shows while scrolling or hovered, fades after, grows under the pointer,
              and drags; a press on its rail pages.
     end      (with overlay, data-ov-scroll="overlay end"): a "Jump to the end" button once the list is away from its end.
     thin     the native bar, themed thin in the page's colours (data-ov-scroll="thin"): no children added, no
              buttons; the element stays exactly as it was, only its bar wears the theme.
     hidden   no bar at all (data-ov-scroll="hidden"): the same plain element with the native bar gone, for a
              rail or list a page scrolls some other way. An unknown mode never attaches - the element stays a
              plain scroller: the attribute is read as whole words, so a typo ("thni") or another word ("not-thin")
              adds nothing, and attach(el, { mode }) with any other mode returns null.

   OpenVibeScroll.attach(el, { mode, end }) → handle { update(), detach() }; .scan(root, { strips }) attaches every
   [data-ov-scroll] (and the classes above with strips); .detach(el). Nothing attaches on its own without data-ov-scroll:
   the buttons are children of the row, and a page that counts a row's children must say so first. Each element says what happened with events: 'ovscroll:start' and
   'ovscroll:end' when it reaches either end. Motion follows html[data-ov-motion]: Calm keeps the fades, Off turns the
   smooth paging into jumps. Never throws: an element it cannot handle stays a plain scroller. */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-scroll.css': '762b47cb4956' };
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

    if (root.OpenVibeScroll) return;
    const doc = root.document;
    if (!doc) return;
    const STRIP_SELECTOR = '[data-ov-scroll~="strip"], .ov-scroll-x, .ov-rail, .ovk-tabs';
    const handles = new WeakMap();
    const detached = new WeakSet();   // detach() is final: the page-wide observer must not resurrect it (review #918 (3))
    let stripsWanted = false;         // a scan with strips was asked for: late implicit scrollers attach too
    const motionOff = () => doc.documentElement.getAttribute('data-ov-motion') === 'off';
    const coarse = () => !!(root.matchMedia && root.matchMedia('(hover: none), (pointer: coarse)').matches);
    const raf = root.requestAnimationFrame ? root.requestAnimationFrame.bind(root) : (fn) => setTimeout(fn, 16);
    const caf = root.cancelAnimationFrame ? root.cancelAnimationFrame.bind(root) : (id) => clearTimeout(id);

    function styles() { return cssLink('ov-scroll-css', 'ov-scroll.css', CSS_REV['ov-scroll.css'], doc); }
    const ICON = {
        prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
        next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
        end: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>',
    };
    const emit = (el, name) => { try { el.dispatchEvent(new CustomEvent(name, { bubbles: false })); } catch { /* old browser */ } };

    // ── strip: a row that scrolls sideways ───────────────────────────────────────
    function strip(el) {
        el.classList.add('ovs-host', 'ovs-strip');
        const mk = (dir) => {
            const b = doc.createElement('button');
            b.type = 'button';
            b.className = `ovs-btn ovs-${dir}`;
            b.tabIndex = -1;   // the row's own items are the way through for the keyboard; these are for the pointer
            b.setAttribute('aria-hidden', 'true');
            b.innerHTML = ICON[dir];
            // A pointer press must never focus this aria-hidden button (review #918 (4)); the click still fires.
            b.addEventListener('mousedown', (e) => e.preventDefault());
            b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                const by = Math.max(80, el.clientWidth * 0.8) * (dir === 'next' ? 1 : -1) * (getComputedStyle(el).direction === 'rtl' ? -1 : 1);
                el.scrollBy({ left: by, behavior: motionOff() ? 'auto' : 'smooth' });
            });
            return b;
        };
        const prev = mk('prev'), next = mk('next');
        el.insertBefore(prev, el.firstChild);
        el.appendChild(next);
        // The buttons float over the ends: each takes back its own width and the row's gap, so no item moves.
        const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
        if (/flex|grid/.test(getComputedStyle(el).display)) {
            if (gap) { prev.style.marginRight = `${-(34 + gap)}px`; next.style.marginLeft = `${-(34 + gap)}px`; }
        } else {
            // A plain block scroller (review #918 (2), r3): the buttons stay in flow but take back their
            // own 34px (their CSS size), so the scroller grows by nothing — and they are sticky on both
            // axes, so each rides the scroll position instead of scrolling away with the content
            // (absolute buttons vanished mid-scroll).
            prev.style.position = 'sticky'; next.style.position = 'sticky';
            prev.style.left = '0'; next.style.right = '0';
            prev.style.top = '0'; next.style.bottom = '0';
            // next is a block box on its own line, at that line's left: margin-left:auto puts it at the
            // content's far end, where sticky right:0 can pin it (margin-left:-34px left it stranded).
            prev.style.marginRight = '-34px'; next.style.marginLeft = 'auto';
            prev.style.marginBottom = '-34px'; next.style.marginTop = '-34px';
        }
        let wasStart = null, wasEnd = null;
        const update = () => {
            const max = el.scrollWidth - el.clientWidth;
            const x = Math.abs(el.scrollLeft);
            const atStart = x <= 2, atEnd = x >= max - 2;
            el.classList.toggle('ovs-touch', coarse());
            el.classList.toggle('ovs-can-prev', max > 2 && !atStart);
            el.classList.toggle('ovs-can-next', max > 2 && !atEnd);
            if (atStart && wasStart === false) emit(el, 'ovscroll:start');
            if (atEnd && wasEnd === false && max > 2) emit(el, 'ovscroll:end');
            wasStart = atStart; wasEnd = atEnd;
        };
        return { update, parts: [prev, next] };
    }

    // ── overlay: a thin thumb over a list's edge ──────────────────────────────────
    function overlay(el, opts, css) {
        el.classList.add('ovs-host', 'ovs-overlay');
        // A static list is made the rail's containing block; detach takes back only what this set (review #918 (3)).
        const setPosition = getComputedStyle(el).position === 'static';
        if (setPosition) el.style.position = 'relative';
        const rail = doc.createElement('div'); rail.className = 'ovs-rail'; rail.setAttribute('aria-hidden', 'true');
        rail.style.display = 'none'; // until styled, the thumb's height would become real content
        const track = doc.createElement('div'); track.className = 'ovs-track';
        const thumb = doc.createElement('div'); thumb.className = 'ovs-thumb';
        track.appendChild(thumb); rail.appendChild(track);
        el.insertBefore(rail, el.firstChild);
        // A gap in a flex or grid list would open above the first item for the rail: the rail takes it back.
        const cs = getComputedStyle(el);
        const gap = parseFloat(cs.rowGap) || 0;
        if (gap && /flex|grid/.test(cs.display)) rail.style.marginBottom = `${-gap}px`;
        let endBtn = null, endHadFocus = false;
        const focusList = () => {
            if (!el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '-1'); el._ovsAddedTabindex = '-1'; }
            try { el.focus({ preventScroll: true }); } catch { /* */ }
        };
        if (opts.end) {
            endBtn = doc.createElement('button');
            endBtn.type = 'button'; endBtn.className = 'ovs-end';
            // The naked button (and its unstyled SVG) must neither paint nor make a fitting list scroll.
            // Keep it out of layout and focus until the stylesheet and the first real away state agree.
            endBtn.style.display = 'none'; endBtn.disabled = true; endBtn.tabIndex = -1;
            endBtn.setAttribute('aria-hidden', 'true');
            endBtn.innerHTML = `${ICON.end}<span>Jump to the end</span>`;
            endBtn.addEventListener('focus', () => { endHadFocus = true; });
            endBtn.addEventListener('blur', (e) => {
                if (e.relatedTarget) { endHadFocus = false; return; }
                // Chrome can blur on removal before the observer runs; forget ordinary blur after delivery.
                queueMicrotask(() => queueMicrotask(() => {
                    if (doc.activeElement !== endBtn) endHadFocus = false;
                }));
            });
            endBtn.addEventListener('click', () => {
                el.scrollTo({ top: el.scrollHeight, behavior: motionOff() ? 'auto' : 'smooth' });
                focusList();
            });
            el.appendChild(endBtn);
        }
        let idle = 0, thumbH = 0, wasStart = null, wasEnd = null;
        let rafId = 0, stopped = false;
        const place = (restoreEndFocus = false) => {
            if (stopped) return;
            if (css?.sheet && rail.style.display === 'none') rail.style.display = '';
            const h = el.clientHeight, sh = el.scrollHeight, max = sh - h;
            el.classList.toggle('ovs-fits', max <= 2);
            track.style.height = `${Math.max(0, h - 4)}px`;
            thumbH = Math.max(28, Math.round((h - 4) * (h / Math.max(sh, 1))));
            thumb.style.height = `${thumbH}px`;
            const y = max > 0 ? Math.round((h - 4 - thumbH) * (el.scrollTop / max)) : 0;
            thumb.style.transform = `translateY(${y}px)`;
            const atStart = el.scrollTop <= 2, atEnd = el.scrollTop >= max - 2;
            if (endBtn) {
                const canJump = !!css?.sheet && max > 2 && el.scrollTop < max - Math.max(160, h * 0.6);
                if (canJump && endBtn.style.display === 'none') endBtn.style.display = ''; // after first show, CSS owns fades
                if (!canJump && (restoreEndFocus || doc.activeElement === endBtn)) focusList();
                el.classList.toggle('ovs-away', canJump);
                if (endBtn.disabled === canJump) {
                    endBtn.disabled = !canJump;
                    endBtn.tabIndex = canJump ? 0 : -1;
                    if (canJump) endBtn.removeAttribute('aria-hidden');
                    else endBtn.setAttribute('aria-hidden', 'true');
                }
                if (canJump && restoreEndFocus) {
                    try { endBtn.focus({ preventScroll: true }); } catch { /* */ }
                }
            }
            if (atStart && wasStart === false) emit(el, 'ovscroll:start');
            if (atEnd && wasEnd === false && max > 2) emit(el, 'ovscroll:end');
            wasStart = atStart; wasEnd = atEnd;
        };
        const dressed = () => place();
        if (css && !css.sheet) css.addEventListener('load', dressed, { once: true });
        const moving = () => {
            el.classList.add('ovs-moving');
            clearTimeout(idle);
            idle = setTimeout(() => el.classList.remove('ovs-moving'), 900);
        };
        // Drag the thumb; press the rail to page.
        let drag = null;
        thumb.addEventListener('pointerdown', (e) => {
            e.preventDefault(); e.stopPropagation();
            drag = { y: e.clientY, top: el.scrollTop, id: e.pointerId };
            try { thumb.setPointerCapture(e.pointerId); } catch { /* */ }
            el.classList.add('ovs-dragging');
        });
        thumb.addEventListener('pointermove', (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const h = el.clientHeight, max = el.scrollHeight - h, room = Math.max(1, h - 4 - thumbH);
            el.scrollTop = drag.top + (e.clientY - drag.y) * (max / room);
        });
        const stop = (e) => { if (!drag || (e && e.pointerId !== drag.id)) return; drag = null; el.classList.remove('ovs-dragging'); };
        thumb.addEventListener('pointerup', stop);
        thumb.addEventListener('pointercancel', stop);
        track.addEventListener('pointerdown', (e) => {
            if (e.target !== track) return;
            e.preventDefault();
            const r = thumb.getBoundingClientRect();
            el.scrollBy({ top: (e.clientY < r.top ? -1 : 1) * el.clientHeight * 0.9, behavior: motionOff() ? 'auto' : 'smooth' });
        });
        el.addEventListener('scroll', moving, { passive: true });
        let mo = null;
        if (typeof MutationObserver === 'function') {
            mo = new MutationObserver((records) => {
                if (stopped) return;
                const active = doc.activeElement;
                const moveEnd = endBtn && endBtn !== el.lastChild;
                const removedEnd = endBtn && endHadFocus && (!active || active === doc.body || active === doc.documentElement)
                    && records.some(r => Array.from(r.removedNodes).includes(endBtn));
                const restoreEndFocus = !!(removedEnd || (moveEnd && active === endBtn));
                if (rail && rail !== el.firstChild) el.insertBefore(rail, el.firstChild);
                // Keep Jump last after appends so it cannot scroll out of view.
                if (moveEnd) el.appendChild(endBtn);
                if (rafId) caf(rafId);
                if (restoreEndFocus) { rafId = 0; place(true); }
                else rafId = raf(() => { rafId = 0; if (!stopped) { try { place(); } catch { /* */ } } });
            });
            mo.observe(el, { childList: true });
        }
        return { update: place, parts: [rail, endBtn].filter(Boolean), setPosition, stop() { stopped = true; if (css) css.removeEventListener('load', dressed); el.removeEventListener('scroll', moving); clearTimeout(idle); if (rafId) { try { caf(rafId); } catch { /* */ } rafId = 0; } if (drag) { drag = null; el.classList.remove('ovs-dragging'); } if (mo) mo.disconnect(); } };
    }

    // ── thin / hidden: the plain element, styled only ───────────────────────────
    function thin(el) { el.classList.add('ovs-thin'); return { update() {}, parts: [] }; }
    function hidden(el) { el.classList.add('ovs-hidden'); return { update() {}, parts: [] }; }

    // data-ov-scroll is a list of whole words: one mode and, with overlay, "end". A word it does not know ("thni",
    // "not-thin", "hiden") is not read as the nearest mode: nothing attaches and the element stays a plain native
    // scroller, with no buttons or rail added. No attribute (a strip class found by scan with strips) is a strip.
    const MODES = ['strip', 'overlay', 'thin', 'hidden'];
    function modeOf(value) {
        const words = String(value || '').trim().split(/\s+/).filter(Boolean);
        if (words.some((w) => w !== 'end' && !MODES.includes(w))) return { mode: null, end: false };
        return { mode: ['overlay', 'thin', 'hidden'].find((m) => words.includes(m)) || 'strip', end: words.includes('end') };
    }

    function attach(el, options) {
        if (!el || el.nodeType !== 1) return null;
        if (handles.has(el)) return handles.get(el);
        const said = modeOf(el.getAttribute('data-ov-scroll'));
        const opts = Object.assign({ mode: said.mode, end: said.end }, options || {});
        if (!MODES.includes(opts.mode)) return null;
        detached.delete(el);
        try {
            const css = styles();
            const part = opts.mode === 'overlay' ? overlay(el, opts, css) : opts.mode === 'thin' ? thin(el) : opts.mode === 'hidden' ? hidden(el) : strip(el);
            let queued = 0, live = true;
            const update = () => { if (!live || queued) return; queued = raf(() => { queued = 0; if (live) part.update(); }); };
            el.addEventListener('scroll', update, { passive: true });
            let ro = null;
            if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(update); ro.observe(el); }
            let mo = null;
            if (opts.mode === 'strip' && typeof MutationObserver === 'function') { mo = new MutationObserver(update); mo.observe(el, { childList: true }); }
            part.update();
            const handle = {
                el, mode: opts.mode, update,
                detach() {
                    live = false;
                    if (queued) { try { caf(queued); } catch { /* */ } queued = 0; }
                    el.removeEventListener('scroll', update);
                    if (ro) ro.disconnect();
                    if (mo) mo.disconnect();
                    if (typeof part.stop === 'function') part.stop();
                    detached.add(el);
                    part.parts.forEach((p) => p && p.remove());
                    if (part.setPosition && el.style.position === 'relative') el.style.position = '';
                    if (el._ovsAddedTabindex !== undefined) {
                        if (el.getAttribute('tabindex') === el._ovsAddedTabindex) el.removeAttribute('tabindex');
                        delete el._ovsAddedTabindex;
                    }
                    el.classList.remove('ovs-host', 'ovs-strip', 'ovs-overlay', 'ovs-thin', 'ovs-hidden', 'ovs-can-prev', 'ovs-can-next', 'ovs-touch', 'ovs-fits', 'ovs-away', 'ovs-moving', 'ovs-dragging');
                    handles.delete(el);
                },
            };
            handles.set(el, handle);
            return handle;
        } catch {
            return null;
        }
    }
    function scan(scope, o) {
        const r = scope || doc;
        if (!r.querySelectorAll) return 0;
        if (o && o.strips) stripsWanted = true;
        const sel = o && o.strips ? `[data-ov-scroll], ${STRIP_SELECTOR}` : '[data-ov-scroll]';
        const found = [];
        // Direct-root enhancement (review #918 (3)): the scope itself may be the scroller.
        if (r !== doc && typeof r.matches === 'function' && r.matches(sel)) found.push(r);
        r.querySelectorAll(sel).forEach((el) => { if (!found.includes(el)) found.push(el); });
        let n = 0;
        for (const el of found) {
            if (el.getAttribute('data-ov-scroll') === 'off' || handles.has(el) || detached.has(el)) continue;
            // Implicit strips only (review #918 (2)): a class-matched wrapper that cannot scroll sideways
            // (computed overflow-x visible — Live's rail wrapper) is not a scroller; buttons would only
            // grow it in flow. An explicit data-ov-scroll always attaches.
            if (!el.hasAttribute('data-ov-scroll')) {
                try { if (getComputedStyle(el).overflowX === 'visible') continue; } catch { /* attach anyway */ }
            }
            if (attach(el)) n++;
        }
        return n;
    }
    root.OpenVibeScroll = { attach, scan, detach: (el) => { const h = handles.get(el); if (h) h.detach(); }, handleOf: (el) => handles.get(el) || null, version: 1 };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => scan(), { once: true }); else scan();
    // Markup drawn later (an SPA's route, a feed's page): new candidates attach as they come. Only the parts that changed are
    // looked at (2026-12-26): the whole page, with a computed style for every strip in it, after each change anywhere was a
    // good part of what made the menu open slowly.
    if (typeof MutationObserver === 'function') {
        let soon = 0, parts = new Set();
        const MANY = 40;
        new MutationObserver((records) => {
            // New nodes, or an unhandled element gaining a scroller class / data-ov-scroll (review #918
            // (3): late implicit scrollers). Scroll-driven class toggles on handled elements and
            // detach's own removals never retrigger a scan.
            const sel = `[data-ov-scroll], ${STRIP_SELECTOR}`;
            for (const r of records) {
                if (r.type === 'attributes') {
                    const el = r.target;
                    if (el.nodeType === 1 && !handles.has(el) && !detached.has(el) && typeof el.matches === 'function' && el.matches(sel)) parts.add(el);
                } else if (r.addedNodes) for (const n of r.addedNodes) if (n.nodeType === 1) parts.add(n);
            }
            if (soon || !parts.size) return;
            soon = setTimeout(() => {
                soon = 0;
                const now = [...parts], o = stripsWanted ? { strips: true } : undefined;
                parts = new Set();
                if (now.length > MANY) { scan(doc, o); return; }
                for (const el of now) if (el.isConnected) scan(el, o);
            }, 250);
        }).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-ov-scroll'] });
    }
})(typeof window !== 'undefined' ? window : globalThis);
