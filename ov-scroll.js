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

   OpenVibeScroll.attach(el, { mode, end }) → handle { update(), detach() }; .scan(root, { strips }) attaches every
   [data-ov-scroll] (and the classes above with strips); .detach(el). Nothing attaches on its own without data-ov-scroll:
   the buttons are children of the row, and a page that counts a row's children must say so first. Each element says what happened with events: 'ovscroll:start' and
   'ovscroll:end' when it reaches either end. Motion follows html[data-ov-motion]: Calm keeps the fades, Off turns the
   smooth paging into jumps. Never throws: an element it cannot handle stays a plain scroller. */
(function (root) {
    'use strict';
    if (root.OpenVibeScroll) return;
    const doc = root.document;
    if (!doc) return;
    const STRIP_SELECTOR = '[data-ov-scroll~="strip"], .ov-scroll-x, .ov-rail, .ovk-tabs';
    const handles = new WeakMap();
    const motionOff = () => doc.documentElement.getAttribute('data-ov-motion') === 'off';
    const coarse = () => !!(root.matchMedia && root.matchMedia('(hover: none), (pointer: coarse)').matches);
    const raf = root.requestAnimationFrame ? root.requestAnimationFrame.bind(root) : (fn) => setTimeout(fn, 16);

    const CSS = `
.ovs-host{scrollbar-width:none}.ovs-host::-webkit-scrollbar{display:none}
.ovs-btn{position:sticky;z-index:3;flex:none;align-self:center;display:grid;place-items:center;width:34px;height:34px;margin:0;padding:0;border-radius:50%;border:1px solid color-mix(in srgb,var(--text-primary,#e6edf7) 16%,transparent);background:color-mix(in srgb,var(--bg-card,var(--bg-secondary,#111827)) 88%,transparent);color:var(--text-primary,#e6edf7);box-shadow:0 6px 18px rgba(0,0,0,.35);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .18s,transform .18s,background .15s;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.ovs-btn svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.ovs-btn:hover{background:color-mix(in srgb,var(--accent,#60a5fa) 22%,var(--bg-card,#111827));border-color:color-mix(in srgb,var(--accent,#60a5fa) 55%,transparent)}
.ovs-btn:active{transform:scale(.92)}
.ovs-btn:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:2px}
.ovs-prev{left:4px;order:-9999;margin-right:-34px}.ovs-next{right:4px;order:9999;margin-left:-34px}
.ovs-strip.ovs-can-prev>.ovs-prev,.ovs-strip.ovs-can-next>.ovs-next{opacity:1;pointer-events:auto}
.ovs-strip.ovs-touch>.ovs-btn{display:none}
.ovs-strip.ovs-touch.ovs-can-next:not(.ovs-can-prev){-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent)}
.ovs-strip.ovs-touch.ovs-can-prev:not(.ovs-can-next){-webkit-mask-image:linear-gradient(270deg,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(270deg,#000 calc(100% - 36px),transparent)}
.ovs-strip.ovs-touch.ovs-can-prev.ovs-can-next{-webkit-mask-image:linear-gradient(90deg,transparent,#000 36px,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(90deg,transparent,#000 36px,#000 calc(100% - 36px),transparent)}
.ovs-rail{position:sticky;top:0;z-index:4;width:0;height:0;margin:0;padding:0;overflow:visible;pointer-events:none;flex:none;align-self:flex-end;justify-self:end;margin-left:auto}
.ovs-track{position:absolute;top:2px;right:0;width:12px;pointer-events:auto;cursor:default;opacity:0;transition:opacity .25s}
.ovs-thumb{position:absolute;right:2px;top:0;width:6px;min-height:28px;border-radius:999px;background:color-mix(in srgb,var(--text-primary,#e6edf7) 34%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--bg-primary,#0b1220) 40%,transparent);transition:width .15s,right .15s,background .15s;will-change:transform;cursor:grab;touch-action:none}
.ovs-overlay:hover>.ovs-rail .ovs-track,.ovs-overlay.ovs-moving>.ovs-rail .ovs-track,.ovs-overlay.ovs-dragging>.ovs-rail .ovs-track{opacity:1}
.ovs-track:hover .ovs-thumb,.ovs-dragging .ovs-thumb{width:9px;right:1px;background:color-mix(in srgb,var(--accent,#60a5fa) 70%,var(--text-primary,#e6edf7))}
.ovs-dragging .ovs-thumb{cursor:grabbing}
.ovs-overlay.ovs-fits>.ovs-rail{display:none}
.ovs-end{position:sticky;bottom:12px;z-index:5;align-self:center;justify-self:center;display:inline-flex;align-items:center;gap:6px;margin:-40px auto 0;min-height:36px;padding:0 14px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent,#60a5fa) 45%,transparent);background:color-mix(in srgb,var(--accent,#60a5fa) 18%,var(--bg-card,#111827));color:var(--text-primary,#e6edf7);font:inherit;font-size:.82rem;font-weight:700;box-shadow:0 8px 22px rgba(0,0,0,.35);cursor:pointer;opacity:0;transform:scale(.92);pointer-events:none;transition:opacity .2s,transform .2s}
.ovs-end svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.ovs-away>.ovs-end{opacity:1;transform:none;pointer-events:auto}
html[data-ov-motion=off] .ovs-btn,html[data-ov-motion=off] .ovs-track,html[data-ov-motion=off] .ovs-thumb,html[data-ov-motion=off] .ovs-end{transition:none}
@media (forced-colors: active){.ovs-thumb{background:CanvasText}.ovs-btn,.ovs-end{border-color:ButtonText}}`;
    function styles() {
        if (doc.getElementById('ov-scroll-css')) return;
        const s = doc.createElement('style'); s.id = 'ov-scroll-css'; s.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(s);
    }
    const ICON = {
        prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
        next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
        end: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>',
    };
    const emit = (el, name) => { try { el.dispatchEvent(new CustomEvent(name, { bubbles: false })); } catch { /* old browser */ } };

    // ── strip: a row that scrolls sideways ───────────────────────────────────────
    function strip(el) {
        el.classList.add('ovs-strip');
        const mk = (dir) => {
            const b = doc.createElement('button');
            b.type = 'button';
            b.className = `ovs-btn ovs-${dir}`;
            b.tabIndex = -1;   // the row's own items are the way through for the keyboard; these are for the pointer
            b.setAttribute('aria-hidden', 'true');
            b.innerHTML = ICON[dir];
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
        if (gap && /flex|grid/.test(getComputedStyle(el).display)) { prev.style.marginRight = `${-(34 + gap)}px`; next.style.marginLeft = `${-(34 + gap)}px`; }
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
    function overlay(el, opts) {
        el.classList.add('ovs-overlay');
        if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
        const rail = doc.createElement('div'); rail.className = 'ovs-rail'; rail.setAttribute('aria-hidden', 'true');
        const track = doc.createElement('div'); track.className = 'ovs-track';
        const thumb = doc.createElement('div'); thumb.className = 'ovs-thumb';
        track.appendChild(thumb); rail.appendChild(track);
        el.insertBefore(rail, el.firstChild);
        // A gap in a flex or grid list would open above the first item for the rail: the rail takes it back.
        const cs = getComputedStyle(el);
        const gap = parseFloat(cs.rowGap) || 0;
        if (gap && /flex|grid/.test(cs.display)) rail.style.marginBottom = `${-gap}px`;
        let endBtn = null;
        if (opts.end) {
            endBtn = doc.createElement('button');
            endBtn.type = 'button'; endBtn.className = 'ovs-end';
            endBtn.innerHTML = `${ICON.end}<span>Jump to the end</span>`;
            endBtn.addEventListener('click', () => el.scrollTo({ top: el.scrollHeight, behavior: motionOff() ? 'auto' : 'smooth' }));
            el.appendChild(endBtn);
        }
        let idle = 0, thumbH = 0, wasStart = null, wasEnd = null;
        const place = () => {
            const h = el.clientHeight, sh = el.scrollHeight, max = sh - h;
            el.classList.toggle('ovs-fits', max <= 2);
            track.style.height = `${Math.max(0, h - 4)}px`;
            thumbH = Math.max(28, Math.round((h - 4) * (h / Math.max(sh, 1))));
            thumb.style.height = `${thumbH}px`;
            const y = max > 0 ? Math.round((h - 4 - thumbH) * (el.scrollTop / max)) : 0;
            thumb.style.transform = `translateY(${y}px)`;
            const atStart = el.scrollTop <= 2, atEnd = el.scrollTop >= max - 2;
            if (endBtn) el.classList.toggle('ovs-away', max > 2 && el.scrollTop < max - Math.max(160, h * 0.6));
            if (atStart && wasStart === false) emit(el, 'ovscroll:start');
            if (atEnd && wasEnd === false && max > 2) emit(el, 'ovscroll:end');
            wasStart = atStart; wasEnd = atEnd;
        };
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
        return { update: place, parts: [rail, endBtn].filter(Boolean), stop() { el.removeEventListener('scroll', moving); clearTimeout(idle); } };
    }

    function attach(el, options) {
        if (!el || el.nodeType !== 1) return null;
        if (handles.has(el)) return handles.get(el);
        const said = String(el.getAttribute('data-ov-scroll') || '');
        const opts = Object.assign({ mode: /overlay/.test(said) ? 'overlay' : 'strip', end: /\bend\b/.test(said) }, options || {});
        try {
            styles();
            el.classList.add('ovs-host');
            const part = opts.mode === 'overlay' ? overlay(el, opts) : strip(el);
            let queued = 0;
            const update = () => { if (queued) return; queued = raf(() => { queued = 0; part.update(); }); };
            el.addEventListener('scroll', update, { passive: true });
            let ro = null;
            if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(update); ro.observe(el); }
            let mo = null;
            if (typeof MutationObserver === 'function') { mo = new MutationObserver(update); mo.observe(el, { childList: true }); }
            part.update();
            const handle = {
                el, mode: opts.mode, update,
                detach() {
                    el.removeEventListener('scroll', update);
                    if (ro) ro.disconnect();
                    if (mo) mo.disconnect();
                    if (typeof part.stop === 'function') part.stop();
                    part.parts.forEach((p) => p && p.remove());
                    el.classList.remove('ovs-host', 'ovs-strip', 'ovs-overlay', 'ovs-can-prev', 'ovs-can-next', 'ovs-touch', 'ovs-fits', 'ovs-away', 'ovs-moving', 'ovs-dragging');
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
        let n = 0;
        r.querySelectorAll(o && o.strips ? `[data-ov-scroll], ${STRIP_SELECTOR}` : '[data-ov-scroll]').forEach((el) => {
            if (el.getAttribute('data-ov-scroll') === 'off' || handles.has(el)) return;
            if (attach(el)) n++;
        });
        return n;
    }
    root.OpenVibeScroll = { attach, scan, detach: (el) => { const h = handles.get(el); if (h) h.detach(); }, handleOf: (el) => handles.get(el) || null, version: 1 };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => scan(), { once: true }); else scan();
    // Markup drawn later (an SPA's route, a feed's page): new candidates attach as they come.
    if (typeof MutationObserver === 'function') {
        let soon = 0;
        new MutationObserver((records) => {
            if (soon) return;
            if (!records.some((r) => r.addedNodes && r.addedNodes.length)) return;
            soon = setTimeout(() => { soon = 0; scan(); }, 250);
        }).observe(doc.documentElement, { childList: true, subtree: true });
    }
})(typeof window !== 'undefined' ? window : globalThis);
