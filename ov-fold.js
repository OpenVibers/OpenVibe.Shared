/* openvibe-shared/ov-fold.js (docs/fold.md): loaded by ov-fold-first.js only when it folds a page. It opens the blocks
   still folded (OVFold.open), once each:
     - within about one screen of the viewport, and further ahead the way a fast scroll goes, so a swipe never meets an
       empty block;
     - one per idle moment, in order, once the page has been still for 10 s after load; a scroll, a touch, a wheel or a key
       stops that until the page is still again;
     - all at once: an #anchor inside the page (it is gone to again once open), Tab, Ctrl+F (or F3, End, Page Up/Down), the
       focus moving with no pointer (a screen reader), back to the page, printing.
   It keeps the height each block takes as it opens, per page and per width it was measured at (localStorage ov_fold),
   for the next visit's places. Source of what is right: OpenVibe.Live's home (12-29, public/js/home-fold.js); repaired
   here: a height measured before a resize is kept under its own width, focus with no pointer counts from the first
   moment, and the idle opening stops when the reader moves again. One watcher per page shown: a page boost.js swaps in gets
   its own (OVFold.page), and the one before lets go of all it watched and listened to (OVFold.stop). */
(function () {
    'use strict';
    const F = window.OVFold, root = document.documentElement, KEY = 'ov_fold', STILL_MS = 10000;
    if (!F || F.watch) return;
    F.watch = start;
    const folded = (b) => !F.isOpen(b);
    const width = () => (F.width ? F.width() : innerWidth);

    function start() {
        if (F.stop) F.stop();
        if (!root.hasAttribute('data-ov-folding')) return;   // the head piece found nothing to fold once the page was read
        F.watching = true;
        // Every listener goes with this page's watcher.
        const path = location.pathname, ac = new AbortController(), on = (t, type, fn, o) => t.addEventListener(type, fn, Object.assign({ signal: ac.signal }, o));
        const roots = [...document.querySelectorAll(F.root)], blocks = F.blocks, all = new Set(blocks());
        const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) F.open(e.target); }), { rootMargin: '100% 0px' });
        on(document, 'ov-fold-open', (e) => io.unobserve(e.target));

        // The place each block takes as it opens (not what it grows to later), kept with the width it was measured at: its
        // height, and the margins it meets its neighbours with. A heading's margin inside a block reaches out through the
        // block's edge once it is open (Live's OpenVibe part: 28 px at 1280); the folded block carries that margin itself,
        // so the gaps around it are the same folded and open, whatever its neighbours are. Read when the observer reports,
        // with layout and style done: nothing is forced.
        let showing = false;
        const atOpen = new Map(), px = (v) => parseFloat(v) || 0;
        const flows = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.float === 'none' && !/^(fixed|absolute)$/.test(cs.position); };
        // Does el let its last child's bottom margin out through its own edge: only with an automatic height and no minimum
        // (a fixed height keeps the margin inside). The computed value says auto; a browser without it is read by where the
        // edges are.
        function autoHeight(el, last) {
            try { const m = el.computedStyleMap(); return String(m.get('height')) === 'auto' && /^(auto|0(px)?)$/.test(String(m.get('min-height'))); } catch { /* no style map */ }
            return Math.abs(el.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) < 0.5;
        }
        // The margin a block meets the next box with on one side: its own collapsed with a first (last) child's that collapses
        // through it, as CSS adds them: the largest positive one plus the most negative one (a child's -24px pulls it in).
        // Only a margin that does collapse is counted: not one inside a flex or grid item, a box that is its own formatting
        // context, or (at the bottom) a parent with a height of its own.
        function margin(b, side) {
            let m = px(getComputedStyle(b)['margin' + side]), pos = Math.max(0, m), neg = Math.min(0, m);
            for (let el = b, n = 0; n < 8; n++) {
                const cs = getComputedStyle(el), up = el.parentElement && getComputedStyle(el.parentElement);
                if (!/^(block|list-item)$/.test(cs.display) || cs.overflow !== 'visible' || cs.contain !== 'none' || px(cs['border' + side + 'Width']) || px(cs['padding' + side])) break;
                if (!flows(el) || (up && /flex|grid/.test(up.display)) || cs.columnCount !== 'auto' || cs.columnWidth !== 'auto') break;
                let c = side === 'Top' ? el.firstElementChild : el.lastElementChild;
                while (c && !flows(c)) c = side === 'Top' ? c.nextElementSibling : c.previousElementSibling;
                if (!c || (side === 'Bottom' && !autoHeight(el, c))) break;
                m = px(getComputedStyle(c)['margin' + side]);
                pos = Math.max(pos, m); neg = Math.min(neg, m);
                el = c;
            }
            return Math.round(pos + neg);
        }
        const ro = new ResizeObserver((entries) => {
            showing = roots.some((r) => r.getBoundingClientRect().height > 0);
            if (!showing) return;
            for (const { target: b } of entries) {
                if (!all.has(b) || b.hidden || folded(b) || atOpen.has(b) || !b.getClientRects().length) continue;
                atOpen.set(b, { w: 'w' + width(), v: [Math.round(b.getBoundingClientRect().height), margin(b, 'Top'), margin(b, 'Bottom')] });
            }
        });
        function keep() {
            if (!showing) return;   // the root is not the page showing: its blocks have no size now
            try {
                const store = JSON.parse(localStorage.getItem(KEY) || '{}') || {}, mine = Object.assign({}, store[path]);
                atOpen.forEach(({ w, v }, b) => { (mine[w] = Object.assign({}, mine[w]))[b.dataset.ovFold] = v; });
                // The width showing now, then this page, go last: four widths per page and eight pages are kept.
                const now = 'w' + width(), page = {};
                Object.keys(mine).filter((k) => k !== now).concat(mine[now] ? [now] : []).slice(-4).forEach((k) => { page[k] = mine[k]; });
                delete store[path];
                store[path] = page;
                Object.keys(store).slice(0, -8).forEach((k) => delete store[k]);
                localStorage.setItem(KEY, JSON.stringify(store));
            } catch { /* storage full or off: the next visit guesses */ }
        }
        on(window, 'pagehide', keep);
        on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') keep(); });

        // A block that opens as tall as its place (the guess was right) changes no size: watched again from here, the
        // observer reports it once more as it is open, and its place is kept (Network's home, 12-29: guessed every visit).
        on(document, 'ov-fold-open', (e) => { if (all.has(e.target)) { ro.unobserve(e.target); ro.observe(e.target); } });
        roots.forEach((r) => ro.observe(r));
        all.forEach((b) => { ro.observe(b); if (folded(b)) io.observe(b); });

        // A fast scroll looks further ahead, the way it goes: as far as it travels in 400 ms, on top of the screen.
        let lastY = scrollY, lastT = -Infinity, queued = false, still = 0, step = 0, loaded = document.readyState === 'complete';
        function ahead(v, first) {
            const h = innerHeight;
            // Only a measured speed predicts the full 400 ms. One unmeasured jump opens at most one extra screen.
            const reach = Math.min(Math.abs(v) * 400, first ? h : Infinity);
            const hits = blocks().filter((b) => {
                if (!folded(b)) return false;
                const r = b.getBoundingClientRect();
                return r.height > 0 && (v > 0 ? r.top < h * 2 + reach && r.bottom > -h : r.bottom > -h - reach && r.top < h * 2);
            });
            return () => hits.forEach(F.open);
        }
        on(window, 'scroll', () => {
            // A new swipe's first event has no earlier sample in this swipe. Use one frame for it, not the time
            // spent waiting for the reader to move (the end tracker below uses the same 250 ms gap and 16 ms start).
            const now = performance.now(), elapsed = now - lastT, first = elapsed > 250;
            const v = (scrollY - lastY) / (first ? 16 : Math.max(1, elapsed));
            lastY = scrollY; lastT = now;
            moved();
            if (Math.abs(v) < 1.5 || queued) return;
            queued = true;
            const read = () => { queued = false; return ac.signal.aborted ? () => {} : ahead(v, first); };   // the page went before its frame
            if (window.OpenVibeFrame && window.OpenVibeFrame.measure) window.OpenVibeFrame.measure('ov-fold', read);
            else requestAnimationFrame(() => read()());
        }, { passive: true });

        // Still for STILL_MS after load: the rest opens in order, one block per idle moment, until the reader moves again.
        const idle = window.requestIdleCallback || ((f) => setTimeout(f, 50)), unidle = window.cancelIdleCallback || clearTimeout;
        function openNext() { step = 0; const b = blocks().find(folded); if (b) { F.open(b); step = idle(openNext, { timeout: 1000 }); } }
        function moved() {
            if (!loaded) return;
            clearTimeout(still);
            if (step) { unidle(step); step = 0; }
            if (blocks().some(folded)) still = setTimeout(openNext, STILL_MS);
        }
        if (loaded) moved(); else on(window, 'load', () => { loaded = true; moved(); }, { once: true });
        ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach((ev) => on(window, ev, moved, { passive: true, capture: true }));

        // All at once. An anchor inside the page: the browser scrolls after this, to the place it has once open.
        on(document, 'click', (e) => {
            const a = e.target.closest && e.target.closest('a[href*="#"]');
            if (a && a.hash && a.origin === location.origin && a.pathname === location.pathname) F.openAll();
        }, true);
        // A jump the browser made into a folded block found nothing there to go to: once open, it goes again.
        function jump() {
            if (location.pathname !== path || !blocks().some(folded)) return;   // a move to another page (boost) is not a jump
            F.openAll();
            let to = null;
            try { to = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { /* not an id */ }
            if (to && roots.some((r) => r.contains(to))) to.scrollIntoView();
        }
        on(window, 'hashchange', jump);
        on(window, 'popstate', jump);
        // A jump made after the head decided to fold and before this started (a link pressed early, a script's hash).
        if (location.hash) jump();
        // Back to this page from the back-forward cache: as on a back, nothing is left folded.
        on(window, 'pageshow', (e) => { if (e.persisted) F.openAll(); });
        // (Tab, Ctrl+F, F3, End, Page Up/Down open everything from ov-fold-first.js: this file may come after the first press.)
        // Focus that moves with no pointer just before it (a screen reader, a keyboard), from the very first moment. A field
        // the page itself focuses as it starts (autofocus) is not the reader moving, nor boost.js handing focus to the <main> it
        // swapped in (OVFold.handoff, set only while boost focuses it): a later focus there, or anywhere, is the reader's.
        let pointerAt = -Infinity;
        on(window, 'pointerdown', () => { pointerAt = performance.now(); }, { capture: true, passive: true });
        on(document, 'focusin', (e) => { const t = e.target; if (t !== F.handoff && performance.now() - pointerAt > 1000 && !(t.hasAttribute && t.hasAttribute('autofocus'))) F.openAll(); });
        on(window, 'beforeprint', F.openAll);

        // The end stays the end (12-30): after End, a fast scroll or drag or a one-step jump, the page is followed as it grows,
        // until the reader's move, a script's scroll a screen up, 3 s with no growth or 10 s from the jump. Our own scroll is no new jump.
        const se = document.scrollingElement || root, endY = () => se.scrollHeight - se.clientHeight, atEnd = () => se.scrollTop >= endY() - 2;
        let pinAt = 0, grewAt = 0, endKey = -1e9, own = -1e9, busy = 0, prevY = se.scrollTop, prevT = -1e9, runY = 0, runT = 0;
        const now = () => performance.now(), letGo = () => { pinAt = 0; endKey = -1e9; };
        const holding = () => pinAt && now() - pinAt < 10000 && now() - grewAt < 3000;
        const pin = () => { if (endY() > 0) { if (!holding()) pinAt = now(); grewAt = now(); } };
        const toEnd = () => { if (!atEnd()) se.scrollTo({ top: own = endY(), behavior: 'instant' }); };
        function settled() {   // a smooth jump ends short of the grown page: on to the new end
            clearTimeout(busy); busy = 0;
            if (now() - endKey < 1500) pin();
            if (holding()) toEnd();
        }
        on(window, 'scroll', () => {
            const t = now(), y = se.scrollTop, mine = Math.abs(y - own) < 3;
            own = -1e9;
            if (t - prevT > 250) { runY = prevY; runT = t - 16; }
            if (atEnd()) { if (!mine && (t - endKey < 1500 || (y - runY >= se.clientHeight && (y - runY) / (t - runT) >= 1.5))) pin(); } else if (y < prevY && endY() - y > se.clientHeight) letGo();
            prevY = y; prevT = t;
            clearTimeout(busy); busy = setTimeout(settled, 150);
        }, { passive: true });
        on(document, 'scrollend', () => { if (busy) settled(); });
        on(window, 'keydown', (e) => {
            const el = e.target;
            if (e.key === 'End' && !e.altKey && !e.defaultPrevented && !(el.isContentEditable || (el.closest && el.closest('input,textarea,select')))) { letGo(); endKey = now(); if (atEnd()) pin(); } else if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) letGo();
        });
        ['pointerdown', 'wheel', 'touchstart'].forEach((ev) => on(window, ev, letGo, { passive: true, capture: true }));
        const grew = new ResizeObserver(() => { if (holding()) { grewAt = now(); if (!busy) toEnd(); } });
        [root, document.body].concat(roots).forEach((el) => { if (el) grew.observe(el); });
        // The page goes (boost swapped another in): its places are kept, and nothing of it is watched or waited for.
        F.stop = () => {
            F.stop = null; F.watching = false;
            keep(); ac.abort(); io.disconnect(); ro.disconnect(); grew.disconnect();
            clearTimeout(still); clearTimeout(busy); if (step) unidle(step);
        };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
