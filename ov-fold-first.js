/* openvibe-shared/ov-fold-first.js (docs/fold.md), in <head> after the site's stylesheets: what is far below the first
   screen is drawn when it comes near. A page marks its blocks with data-ov-fold="name" inside a root it names
   (data-ov-fold-root: empty for this page, or the one path it folds on). On a fresh visit to that page only (never on a
   reload, an #anchor, back, or a browser without IntersectionObserver and ResizeObserver) this folds them: html gets
   data-ov-folding, a folded block's insides are display:none (never styled) and its place is the one it took open at the
   last visit at the width now: its height and margins (or --ov-fold-guess, 600px). The blocks on the first screen are opened
   as the page is read, before the first paint. ov-fold.js, loaded from here only when the page folds, opens the rest. OVFold is here on every
   visit, so a page's scripts call it the same way folded or not. Without scripts, printed, or when ov-fold.js never comes,
   nothing is folded. A page boost.js swaps in folds the same way (OVFold.page, called by boost): forward to it, not back
   or to an #anchor. Source of what is right: OpenVibe.Live's home (12-29, public/js/home-fold.js). */
(function () {
    'use strict';
    if (window.OVFold) return;
    var d = document.documentElement, path, R, B, waiting = new Map(), me = document.currentScript;
    // ov-fold.js by its content hash (scripts/sibling-revs.js).
    const FOLD_REV = { 'ov-fold.js': 'c09064497566' };
    // The roots and blocks of the path shown: a block is in a root or is its own (the footer). One in another block is part of that one.
    var at = function () {
        path = location.pathname;
        R = ':is([data-ov-fold-root=""],[data-ov-fold-root="' + path.replace(/["\\\n]/g, '\\$&') + '"])';
        B = ':is(' + R + ' [data-ov-fold],' + R + '[data-ov-fold]):not([data-ov-fold] *)';
        if (F) F.root = R;
    }, F;
    at();
    var on = function () { return d.hasAttribute('data-ov-folding'); };
    var blocks = function () { return Array.prototype.slice.call(document.querySelectorAll(B)); };
    var blockOf = function (el) { return el && el.closest ? el.closest(B) : null; };
    var folded = function (b) { return !!b && on() && !b.hasAttribute('data-ov-open'); };

    function open(b) {
        if (!folded(b)) return;
        b.setAttribute('data-ov-open', '');
        // A hidden block has no place of its own: it opens with the block after it.
        var all = blocks(), i, runs = waiting.get(b);
        for (i = all.indexOf(b) - 1; i >= 0 && all[i].hidden && folded(all[i]); i--) open(all[i]);
        waiting.delete(b);
        if (runs) runs.forEach(function (run) { try { run(); } catch (e) { console.error('[ov-fold]', e); } });
        b.dispatchEvent(new CustomEvent('ov-fold-open', { bubbles: true, detail: { name: b.getAttribute('data-ov-fold') } }));
    }
    function openAll() { blocks().forEach(open); }
    /** fn as it is while the block holding el is open. While it is folded the calls wait for it, the newest per key, and
     *  run as it opens in the order their keys were first asked (a list drawn before the count written into it). */
    function later(el, key, fn) {
        return function () {
            var args = arguments, self = this, b = blockOf(typeof el === 'string' ? document.getElementById(el) : el), runs;
            if (!folded(b)) return fn.apply(self, args);
            if (!(runs = waiting.get(b))) waiting.set(b, runs = new Map());
            runs.set(key, function () { fn.apply(self, args); });
        };
    }
    /** The width a place is kept under: the window's, or on a phone whose page is wider than its screen (the layout
     *  viewport grows to the page; media queries keep the screen's), the visual one. Never the scrollbar's coming and going. */
    function width() {
        var v = window.visualViewport, w = innerWidth;
        try { if (v && matchMedia('(max-width: ' + (w - 1) + 'px)').matches) return Math.round(v.width * v.scale); } catch (e) { /* as the window */ }
        return w;
    }
    F = window.OVFold = { later: later, opened: function (el) { return new Promise(function (ok) { later(el, {}, ok)(); }); },
        isOpen: function (el) { return !folded(blockOf(el)); }, open: function (el) { open(blockOf(el)); }, openAll: openAll,
        blocks: blocks, root: R, width: width, watching: false };
    function unfold() { openAll(); d.removeAttribute('data-ov-folding'); }
    var can = !!(window.IntersectionObserver && window.ResizeObserver), sheet = null, kept, H, now, s = null;

    // ov-fold.js loads once a block is read; with none once the page is read, the fold ends. Marked as the library's own
    // (data-ov-added): boost.js leaves it out when it compares this page's scripts with the next one's.
    var need = function () {
        if (s || !blocks().length) return;
        var dir = me && /^(https?:\/\/[^?#]*\/)/.exec(me.src || '');
        s = document.createElement('script');
        s.src = (dir ? dir[1] : '/shared/') + 'ov-fold.js' + (FOLD_REV['ov-fold.js'] ? '?v=' + FOLD_REV['ov-fold.js'] : '');
        s.setAttribute('data-ov-added', '');
        s.onerror = function () { s = null; unfold(); };
        (document.head || d).appendChild(s);
    };
    // The first screen: each folded block on it opens, in order (one that opens shorter than its place brings the next one up).
    var first = function () {
        need();
        for (var n = 0, hit = true; n < 24 && hit; n++) {
            hit = blocks().find(function (b) { var r; return folded(b) && (r = b.getBoundingClientRect()).height > 0 && r.top < innerHeight && r.bottom > 0; });
            if (hit) open(hit);
        }
    };
    // Resized while folded: what is still folded takes its place at the new width.
    var resized = function () {
        var w = width();
        if (w === now || !on()) return;
        try { sheet.replaceSync(rules(now = w)); } catch (e) { unfold(); }
    };
    var none = function () {
        removeEventListener('resize', resized);
        d.removeAttribute('data-ov-folding');
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (x) { return x !== sheet; });
        sheet = null;
    };
    // The rules for a width: each block's place open at it (height, margins; ov-fold.js), or the guess.
    var rules = function (w) {
        var css = '@media screen{' + H + ':not([data-ov-open])>*{display:none!important}' + H + ':not([data-ov-open]){box-sizing:border-box;min-height:var(--ov-fold-guess,600px)}', places = kept['w' + w] || {}, k, v;
        for (k in places) {
            v = places[k];
            if (/^[a-z0-9-]{1,32}$/.test(k) && Array.isArray(v) && v.length === 3 && v.every(function (n) { return typeof n === 'number' && n > -2000 && n < 30000; }))
                css += H + '[data-ov-fold="' + k + '"]:not([data-ov-open]){min-height:' + Math.max(0, v[0]) + 'px;margin-top:' + v[1] + 'px;margin-bottom:' + v[2] + 'px}';
        }
        return css + '}';
    };
    // Fold the path shown: its places kept, in a constructed sheet (no <style> element, so a strict style-src shows it too).
    function fold() {
        kept = {}; H = 'html[data-ov-folding] ' + B; now = width();
        try { kept = (JSON.parse(localStorage.getItem('ov_fold') || '{}') || {})[path] || {}; } catch (e) { /* none kept */ }
        if (!sheet) {
            sheet = new CSSStyleSheet();
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
            addEventListener('resize', resized);
        }
        sheet.replaceSync(rules(now));
        d.setAttribute('data-ov-folding', '');
    }
    // Keys that go to what is not drawn yet open everything: Tab, Ctrl+F, F3, End, Page Up/Down. Here, not in ov-fold.js,
    // which may come after the first press (a slow or late file): the browser moves focus after this runs.
    addEventListener('keydown', function (e) {
        if (on() && (e.key === 'Tab' || e.key === 'F3' || /^(End|PageUp|PageDown)$/.test(e.key) || ((e.ctrlKey || e.metaKey) && /^[fg]$/i.test(e.key)))) openAll();
    }, true);
    /** boost.js swapped a page in, at the top of it: the old page's watcher lets go (its observers, listeners and places
     *  kept), and the new page folds when o.fold (a move forward, not back nor to an #anchor), else nothing stays folded. */
    F.page = function (o) {
        if (F.stop) F.stop();
        waiting.forEach(function (runs, b) { if (!b.isConnected) waiting.delete(b); });
        at();
        if (!(o && o.fold && can && blocks().length)) { if (on()) unfold(); if (sheet) none(); return; }
        try { fold(); } catch (e) { return unfold(); }
        first();
        if (F.watch) F.watch();
    };

    try {
        var nav = performance.getEntriesByType('navigation')[0];
        if (location.hash || !nav || nav.type !== 'navigate' || !can) return;
        fold();
        // The first screen as the page is read: after each piece the parser adds a block in, first(). Before any paint: a
        // parser's piece ends before the browser draws. Not in a frame callback: frames asked for while the page is still
        // coming painted Live's hero in pieces.
        var mo = new MutationObserver(function (ms) {
            for (var i = 0; i < ms.length; i++) for (var j = 0, a = ms[i].addedNodes; j < a.length; j++) if (a[j].nodeType === 1 && a[j].hasAttribute('data-ov-fold')) return first();
        });
        mo.observe(d, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', function () { mo.disconnect(); if (blocks().length) first(); else none(); });

        // The load event waits for it: if it has not started by then, nothing stays folded.
        addEventListener('load', function () { if (!F.watching) unfold(); });
    } catch (e) { d.removeAttribute('data-ov-folding'); }
})();
