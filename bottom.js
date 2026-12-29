/**
 * openvibe-shared/bottom.js — the bottom of the screen, measured once for everything docked there.
 *
 * The owner, 2026-11-10 (plan 279): "That fixed bottom position is kind of buggy … as you scroll up and down,
 * so let's make that nice and smooth and perfect across all sites." A phone's visible viewport is not its layout
 * viewport: the browser's toolbar slides away, a keyboard opens, an orientation turns. A bar placed at bottom: 0
 * of the layout viewport is then somewhere behind the thing the person is looking at. This file measures the one
 * number every bottom-docked part needs and writes it where CSS can use it:
 *
 *   --ovb-lift    px between the bottom of the layout viewport and the bottom of the visible (visual) viewport;
 *                 the bar, the small player and the composer move up by it with `translate`
 *                 (a paint, never layout).
 *   --ovb-vh      the visible viewport's height in px (for a surface that must fit it), measured, never 100dvh.
 *   --ovb-bar     the app bar's height while it is on screen, measured from the bar itself (0 when it is away).
 *   --ovb-page-clearance (also --ovnav-appbar-h): the measured bar's page-end clearance; the scrollport adds only
 *                 what its own trailing space lacks. The CSS fallback reserves the natural height before measuring.
 *   --ovb-mini    the small player's height plus its 8 px gap, while it is the full-width bar on a phone.
 *   --ovb-base    max(--ovb-bar, safe-area-inset-bottom): where the first docked part starts.
 *   --ovb-dock    --ovb-base + --ovb-mini: how far anything above all of them sits from the bottom edge.
 *
 * One stacking order, written here only (the bottom of the screen, low to high):
 *   1. the app bar            --ovb-z-bar    9990
 *   2. the small player       --ovb-z-mini   9991
 *   Above them belong sheets (10060), the notification panel (99999), toasts and notices (2147483000+).
 *
 * navbar.js loads this before the bar, the Dock and the player draw. It is safe without it: every rule that uses
 * these variables has its old value as the fallback, so a page whose bottom.js did not arrive keeps the bar it had.
 *
 *   OpenVibeBottom.measure()   measure now (a page that changed its own bottom calls it)
 *   OpenVibeBottom.lift()      the current lift in px
 *   OpenVibeBottom.height()    the visible viewport's height in px
 *   OpenVibeBottom.floor()     footer.js: the footer (OpenVibeFrame.footer) or the page changed; look whether its floor moved
 *
 * The page's end (12-29): footer.js's floor, a top margin that brings the footer of a short page down, and the room kept
 * here for the bar were worked out apart and undid each other (a short page with 45 px of empty scroll and the footer
 * under the bar, or the footer floating over 149 px of it, by which file came first). Once this file is on the page, both
 * are worked out here, in one read, and written together: a page shorter than the room above the bar does not scroll and
 * its footer ends at the bar's top (at the window's end without a bar); a longer one has no floor, and its last line
 * clears the bar, no more.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'bottom.css': '3f34bff93cec' };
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

    if (typeof document === 'undefined' || !document.documentElement || root.OpenVibeBottom) return;
    const html = document.documentElement;
    let raf = 0;
    let observer = null;
    let resize = null;
    let watched = [];
    let pageDirty = true, pageCheck = false, pageSize = '', pageObserver = null, pageWatched = new Set(), visibilityObserver = null;
    const pageStyles = new Map();
    // Each scrollport the last full measurement gave room to, and the room below its content it was left with (read on the
    // next look, never right after writing it).
    const pageRest = new Map();
    let anchorSeen = '', activePagePorts = [], pageChecks = null;
    // The footer whose floor is worked out here (footer.js names it OpenVibeFrame.footer), as the last full look found it:
    // its stylesheet's margin and what the page itself keeps under it.
    let floorAt = { el: null };

    function styles() { cssLink('ovb-styles', 'bottom.css', CSS_REV['bottom.css']); }

    const px = (n) => `${Math.round(n * 100) / 100}px`;
    // A page's own composer docked at the bottom moves up with the toolbar like the bar does.
    const COMPOSERS = 'form[data-ovt-composer], [data-ov-bottom-dock]';

    /** The height of an element that is actually on screen (a bar hidden under the page is not). */
    function onScreen(el) {
        if (!el) return 0;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
        const r = el.getBoundingClientRect();
        if (!r.height || r.bottom <= 0 || r.top >= root.innerHeight) return 0;
        return r.height;
    }

    // Two kinds of news (12-28, openvibe.live: a clock in <main> re-measured the whole page every second, 192 restyles of its
    // <b> each time, because the padding was let go and written again to measure). pageLater: the window, the bar, a class
    // on <html> or <body>, or the page itself changed; measure from scratch. pageSeen: something the bars make room for
    // changed its size; only read, and measure from scratch only when the room below the content is not what it was.
    function pageLater() { pageDirty = true; later(); }
    function pageSeen() { pageCheck = true; later(); }

    // CSS can already leave room (body padding, a footer, or an independently scrolling main).
    // Restore only our own declarations before measuring; do not replace the page's responsive
    // rules or an inline declaration it has changed since our last measurement.
    function releasePageStyles() {
        for (const [el, props] of pageStyles) for (const [name, p] of props) {
            if (el.style.getPropertyValue(name) !== p.set || el.style.getPropertyPriority(name) !== 'important') continue;
            if (p.value) el.style.setProperty(name, p.value, p.priority);
            else el.style.removeProperty(name);
        }
        pageStyles.clear();
        pageRest.clear();
    }
    function reserve(el, name, value) {
        if (!pageStyles.has(el)) pageStyles.set(el, new Map());
        // A second write in the same pass (the absorbed-padding correction) keeps the page's own original.
        const had = pageStyles.get(el).get(name);
        const saved = had ? { value: had.value, priority: had.priority, set: px(value) }
            : { value: el.style.getPropertyValue(name), priority: el.style.getPropertyPriority(name), set: px(value) };
        pageStyles.get(el).set(name, saved);
        el.style.setProperty(name, saved.set, 'important');
    }
    const number = value => parseFloat(value) || 0;
    const pageLandmarks = 'main, [role="main"], [data-ov-page-scroll]';
    function pagePorts() {
        const ports = new Set();
        // Main landmarks (including one wrapped in a scrolling app shell), not every scrollable
        // dropdown, dialog, drawer or list. Pages with no main landmark may name their own scrollport.
        for (const m of document.querySelectorAll(pageLandmarks)) {
            if (m.closest('dialog, [role="dialog"], .ovnav-appbar, .ovmini')) continue;
            for (let el = m; el && el !== html && el !== document.body; el = el.parentElement) {
                const cs = getComputedStyle(el), rect = el.getBoundingClientRect();
                if (/^(auto|scroll|overlay)$/.test(cs.overflowY) && el.clientHeight > 0 &&
                    rect.bottom > 0 && rect.width > 0) { ports.add(el); break; }
            }
        }
        // A body with its own scroll viewport is handled as a port as well.
        const body = document.body;
        if (body && body !== document.scrollingElement && /^(auto|scroll|overlay)$/.test(getComputedStyle(body).overflowY) &&
                body.clientHeight > 0 && body.getBoundingClientRect().height <= root.innerHeight + 1) ports.add(body);
        if (ports.size) {
            const outer = [...ports].filter(el => ![...ports].some(other => other !== el && other.contains(el)));
            return outer.map(el => ({ padding: el, scroll: el, viewport: false }));
        }
        return body ? [{ padding: body, scroll: document.scrollingElement || html, viewport: true }] : [];
    }

    // The bottom of the flowing content, not its footer/card's surrounding padding. Fixed
    // controls and overlays do not count as page content. Existing tail space is usable room.
    function tail(el, port) {
        if (!el) return null;
        const cs = getComputedStyle(el), rect = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || cs.position === 'absolute' ||
                el.matches('.ovnav-appbar, .ovmini, dialog, script, style, link, template') || !rect.width || !rect.height) return null;
        // What a closed <details> holds is laid out but not shown (12-29: the compact footer's "More from OpenVibe", 862 px
        // of it, made a short page's end 904 px under the bar).
        if (el.checkVisibility && !el.checkVisibility()) return null;
        if (el.matches('button, input, textarea, select, img, video, canvas, iframe, svg, [role="button"]')) return rect.bottom;
        let bottom = null;
        // Descend only into children at the trailing edge. A busy list need not
        // walk every descendant to establish its last visible line.
        const children = [...el.children].map(child => ({ child, bottom: child.getBoundingClientRect().bottom }))
            .sort((a, b) => b.bottom - a.bottom);
        for (const entry of children) {
            if (bottom != null && entry.bottom <= bottom) break;
            const t = tail(entry.child);
            if (t != null && (bottom == null || t > bottom)) bottom = t;
        }
        // A direct text node can be the last line even after an inline/icon child.
        const directText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        if (bottom == null || directText) {
            const contentBottom = rect.bottom - number(cs.paddingBottom) - number(cs.borderBottomWidth);
            if (bottom == null || contentBottom > bottom) bottom = contentBottom;
        }
        // What a box cuts off is not seen: a folded part of the footer (its words laid out, its height 0) made the page end
        // a whole screen later (2026-12-27, the owner on a phone: "why so much empty space at the end after the page").
        return !port && /^(hidden|clip|auto|scroll|overlay)$/.test(cs.overflowY) ? Math.min(bottom, rect.bottom) : bottom;   // (the page's own scroller shows its end when scrolled)
    }

    // Room between the content's end and the end of what its scrollport can scroll to.
    function room(p, contentEnd) {
        const port = p.scroll;
        const end = p.viewport ? port.scrollHeight - port.scrollTop
            : port.getBoundingClientRect().top + port.clientTop + port.scrollHeight - port.scrollTop;
        return end - contentEnd;
    }

    // What the bars make room for: each scrollport, each main landmark and the last of its own children, and every own child
    // of a scrollport that scrolls by itself. Such a scrollport keeps its size while what is in it grows, so a line that grows
    // anywhere in it, the first as much as the last, has to move one of them (12-28 review: the first of 30 lines in a
    // fixed-height <main> grew and the end went under the bar unseen). A change deeper inside reaches one of them when it
    // moves anything. Only what came or went is observed or let go: re-observing all of a long list would report each again.
    function watchPages(ports) {
        const marks = [...document.querySelectorAll(pageLandmarks)];
        const kids = marks.flatMap(m => [...m.children].slice(-24));
        const inPorts = ports.filter(p => !p.viewport).flatMap(p => [...p.scroll.children]);
        const next = new Set(ports.flatMap(p => [p.padding, p.scroll]).concat(marks, kids, inPorts).filter(el => el !== html));
        if (!pageObserver) {
            if (typeof ResizeObserver !== 'function') return;
            pageObserver = new ResizeObserver(pageSeen);
        }
        for (const el of pageWatched) if (!next.has(el)) pageObserver.unobserve(el);
        for (const el of next) if (!pageWatched.has(el)) pageObserver.observe(el);
        pageWatched = next;
    }

    const samePorts = (a, b) => a.length === b.length && a.every((p, i) => p.padding === b[i].padding && p.scroll === b[i].scroll);
    // Where the end of each scrollport would be under the bar (contentEnd), and how much of the bar it must clear (needed).
    function ends(p, barHeight) {
        const port = p.scroll, rect = p.padding.getBoundingClientRect(), top = root.innerHeight - barHeight;
        const floor = p.viewport ? root.innerHeight : Math.min(root.innerHeight, rect.bottom);
        const needed = Math.max(0, Math.min(barHeight, floor - top));
        if (!needed) return { rect, top, needed };   // the page already sizes its scroll viewport above the bar
        const maxScroll = Math.max(0, port.scrollHeight - port.clientHeight);
        // Nothing ends later than what can be scrolled to.
        const last = p.viewport && maxScroll ? port.scrollHeight - port.scrollTop : Infinity;
        let contentEnd = tail(p.padding, true); if (contentEnd > last) contentEnd = last;
        return { rect, top, maxScroll, contentEnd, needed };
    }
    // The footer's floor: how far its natural end (the stylesheet's margin, nothing added) can come down so that it ends at
    // the bar's top (the window's end without a bar), the page's own room under it counted; 0 when it cannot.
    function footerOf() {
        const f = root.OpenVibeFrame && root.OpenVibeFrame.footer;
        return f && f.isConnected && f.getBoundingClientRect ? f : null;
    }
    function floorGap(f, added, under, barHeight) {
        // What the footer's own content reaches past its box counts too (a link's 44 px touch ring on a touch screen: 1 px).
        const end = f.getBoundingClientRect().bottom + Math.max(0, f.scrollHeight - f.clientHeight) - added + root.scrollY;
        const gap = Math.floor(root.innerHeight - Math.max(barHeight, under) - end);
        return gap > 0 ? gap : 0;
    }
    // In the read phase of a full look, after our padding is let go: the footer's own margin and the page's own room, read
    // as they are; the floor is then written with the room (writePage), never apart from it.
    function floorRead(barHeight) {
        const f = footerOf();
        floorAt = { el: f };
        if (!f) return null;
        if (f.style.marginTop) f.style.marginTop = '';   // footer.js's own floor, or ours: the stylesheet's margin under it
        const bs = getComputedStyle(document.body);
        const base = number(getComputedStyle(f).marginTop), under = number(bs.paddingBottom) + number(bs.marginBottom);
        floorAt = { el: f, base, under };
        const gap = floorGap(f, 0, under, barHeight);
        return { el: f, want: gap > 0 ? px(base + gap) : '' };
    }
    // Only reads: the footer came, went, or its floor is no longer the answer (the page or the footer grew or shrank).
    function floorMoved(barHeight) {
        const f = footerOf();
        if (f !== floorAt.el) return true;
        if (!f) return false;
        const set = parseFloat(f.style.marginTop), added = Number.isFinite(set) ? set - floorAt.base : 0;
        return Math.abs(floorGap(f, added, floorAt.under, barHeight) - added) > 0.5;
    }

    // Only reads: true when the room the last full measurement left no longer holds (the content's end went under the bar,
    // the room below it grew or shrank, a scrollport came or went). A page that only gets longer, or a change that moves
    // nothing, keeps what it has and nothing is written.
    function roomMoved(barHeight, barEl) {
        if (floorMoved(barHeight)) return true;
        if (!barHeight || !barEl) return false;
        const ports = pagePorts();
        watchPages(ports);
        if (!samePorts(ports, activePagePorts)) return true;
        for (const p of ports) {
            const e = ends(p, barHeight), mine = pageRest.get(p.padding);
            if (!e.needed) { if (mine) return true; continue; }
            if (e.contentEnd == null) continue;
            const now = room(p, e.contentEnd);
            if (now < e.needed - 0.25) return true;
            if (!mine) {
                if (number(getComputedStyle(p.scroll).scrollPaddingBottom) < e.needed - 0.25) return true;
                continue;
            }
            if (mine.room == null) mine.room = now;                   // the first look after writing it
            else if (Math.abs(now - mine.room) > 0.5) return true;
        }
        return false;
    }

    // Only reads (12-29: in the read phase, before anything is written): true when the page's room is to be measured again.
    function pageDue(barHeight, barEl) {
        if (!document.body) return false;
        const size = [root.innerWidth, root.innerHeight, barHeight].join(':');
        const fresh = pageDirty || size !== pageSize;
        if (!fresh && !pageCheck) return false;
        pageCheck = false;
        if (!fresh && !roomMoved(barHeight, barEl)) return false;
        pageDirty = false; pageSize = size;
        return true;
    }
    // Read original padding and the content end together, then write once per affected
    // scrollport. At rest the viewport's visible floor is the bar's top, not its bottom.
    // 12-29: readPage() runs in the Frame's read phase, writePage() in its write phase. Letting our own padding and the CSS
    // fallback go (ovb-page-ready, read by appbar.css's two rules on <html> and <body> alone) restyles those two only, so it
    // is done here before reading; in the write phase, after the parts' writes on <html>, it restyled the whole page.
    function readPage(barHeight, barEl) {
        // Reading the natural padding can briefly shrink the scroll range. Keep
        // the person's old position when our final geometry can still hold it.
        const positions = activePagePorts.map(p => [p.scroll, p.scroll.scrollTop]);
        releasePageStyles();
        if (!html.classList.contains('ovb-page-ready')) html.classList.add('ovb-page-ready');
        // The footer's floor first, from the page as it is without it: a page it brings down to the bar's top already ends
        // above the bar, and is given no room below; a page it leaves alone is given the room it needs.
        const floor = floorRead(barHeight && barEl ? barHeight : 0);
        if (!barHeight || !barEl) { activePagePorts = []; watchPages([]); return { positions, writes: [], checks: [], floor }; }
        const ports = pagePorts(); activePagePorts = ports;
        watchPages(ports);
        // Reserve the final bar footprint while its entrance transition runs too.
        const top = root.innerHeight - barHeight, writes = [], checks = [];
        for (const p of ports) {
            const port = p.scroll, pad = p.padding;
            const { rect, needed, maxScroll, contentEnd } = ends(p, barHeight);
            if (!needed) continue;
            const oldPad = number(getComputedStyle(pad).paddingBottom);
            const oldScrollPad = number(getComputedStyle(port).scrollPaddingBottom);
            // On a short page that already ends above the bar there is nothing to scroll.
            // Otherwise use the real extent, not viewport slack on a short page that ends under it.
            const alreadyVisible = !maxScroll && contentEnd != null && contentEnd <= top;
            const extent = p.viewport
                ? (maxScroll ? port.scrollHeight - port.scrollTop : rect.bottom)
                : (maxScroll ? rect.top + port.scrollHeight - port.scrollTop : (contentEnd == null ? rect.bottom : contentEnd + oldPad));
            const existing = contentEnd == null ? oldPad : Math.max(oldPad, extent - contentEnd);
            const missing = alreadyVisible ? 0 : Math.max(0, needed - existing);
            // A scroll position is rounded to a CSS pixel; do not lose the last
            // fractional pixel of a text line at the bottom.
            if (missing > 0.25) {
                const add = Math.ceil(missing + 0.75);
                writes.push([pad, 'padding-bottom', oldPad + add]);
                pageRest.set(pad, { room: null });
                // The room below the content is the scroll height less this: what the padding adds shows in the scroll height.
                if (contentEnd != null) { const before = room(p, contentEnd); checks.push({ p, needed, oldPad, add, before, rel: port.scrollHeight - before }); }
            }
            if (oldScrollPad < needed) writes.push([port, 'scroll-padding-bottom', needed]);
        }
        return { positions, writes, checks, top, floor };
    }
    function writePage(plan) {
        if (plan.floor && plan.floor.el.style.marginTop !== plan.floor.want) plan.floor.el.style.marginTop = plan.floor.want;
        for (const [el, prop, value] of plan.writes) reserve(el, prop, value);
        // The slack below the content may not be scroll room the padding adds to: a border-box body with min-height: 100vh
        // (or any min-height) absorbs the new padding and the end stays under the bar with nothing to scroll. The next read
        // phase reads the result once (readFixes) and adds what was absorbed.
        if (plan.checks.length) { pageChecks = plan.checks; later(); }
        for (const [port, y] of plan.positions) if (port.isConnected && activePagePorts.some(p => p.scroll === port) &&
                port.scrollTop < y) port.scrollTop = y;
        // A hash restored before the bar arrived may have landed underneath it. Once per
        // hash, correct that initial position; ordinary navigation uses scroll-padding.
        const hash = root.location && root.location.hash;
        if (plan.top != null && hash && hash !== anchorSeen) {
            anchorSeen = hash;
            let target; try { target = document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* malformed */ }
            if (target) {
                const rect = target.getBoundingClientRect();
                if (rect.top >= 0 && rect.top <= root.innerHeight && rect.bottom > plan.top) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        }
    }
    function readFixes() {
        const fixes = [];
        for (const c of pageChecks) {
            if (!c.p.scroll.isConnected) continue;
            const after = c.p.scroll.scrollHeight - c.rel, lack = c.needed - after;
            if (lack <= 0.25) continue;
            // Some of it took (the min-height ran out): add the rest. None took: the absorbed
            // slack is at most the trailing room counted, so the full clearance is enough.
            const add = after - c.before > 0.25 ? c.add + Math.ceil(lack + 0.75) : Math.ceil(c.needed + 0.75);
            fixes.push([c.p.padding, 'padding-bottom', c.oldPad + Math.max(add, c.add)]);
        }
        pageChecks = null;
        return fixes;
    }

    // 4.322.0: every size is read before anything is written, and a property is written only when it changes. Each write
    // on <html> invalidated the whole page's style and the next read forced it again, several times a frame while a page
    // loaded (Live's home on a throttled phone, 2026-11-19: measure() was the largest single cost, 656 ms).
    const written = new Map();
    function put(name, value) {
        if (written.get(name) === value) return;
        written.set(name, value);
        html.style.setProperty(name, value);
    }
    // 12-29: look() only reads, in the Frame's read phase with the other parts' reads (OpenVibeFrame.measure, navbar.js),
    // and answers its writes; the page's room is measured again only when pageDue() says so.
    function look() {
        raf = 0;
        const vv = root.visualViewport;
        const vh = vv ? vv.height : root.innerHeight;
        const top = vv ? vv.offsetTop : 0;
        // Lift only for a keyboard (4.249.0; the owner, 11-14: "when scrolling … the bottom … becomes real buggy and broken, and
        // the offset from the bottom improperly, especially on mobile"): while a phone's toolbar slides or a fling settles, the
        // visual viewport's offset twitches and the bar jumped with it. Typing in a field, more than 80 px, not zoomed: lift.
        const ae = document.activeElement;
        const typing = !!(ae && ae.matches && ae.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]'));
        const raw = Math.max(0, root.innerHeight - (top + vh));
        const lift = typing && raw > 80 && !(vv && Math.abs((vv.scale || 1) - 1) > 0.01) ? raw : 0;
        const barEl = document.querySelector('.ovnav-appbar');
        const fullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
        const away = fullscreen || !!(document.body && document.body.classList.contains('ov-panel-open'));
        const barStyle = barEl && getComputedStyle(barEl);
        const bar = away || html.classList.contains('ov-typing') || !barStyle || barStyle.display === 'none' ||
            barStyle.visibility === 'hidden' ? 0 : barEl.getBoundingClientRect().height;
        let mini = 0;
        try {
            if (root.matchMedia && root.matchMedia('(max-width: 640px)').matches) {
                const m = onScreen(document.querySelector('.ovmini:not(.is-leaving)'));
                if (m) mini = m + 8;      // its 8 px above the bar
            }
        } catch { /* no matchMedia: no full-width small player to stack */ }
        // A page's own CSS may make room with these: while one of them changes, the page is measured on the next frame.
        const vars = [['--ovb-lift', px(lift)], ['--ovb-vh', vh > 0 && px(vh)], ['--ovb-bar', px(bar)], ['--ovb-page-measured', bar > 0 && px(bar)], ['--ovb-mini', px(mini)]];
        const moving = vars.some(([k, v]) => v && written.get(k) !== v);
        // The padding written last frame is checked first (readFixes); a page measured anew needs no check.
        const fixes = pageChecks && !pageDirty ? readFixes() : (pageChecks = null);
        const page = !fixes && !moving && pageDue(bar, barEl) && readPage(bar, barEl);
        return () => {
            if (html.classList.contains('ovb-fullscreen') !== fullscreen) html.classList.toggle('ovb-fullscreen', fullscreen);
            if (html.classList.contains('ovb-page-away') !== away) html.classList.toggle('ovb-page-away', away);
            // A visible height of 0 happens between two documents; keep the last real one.
            for (const [k, v] of vars) if (v) put(k, v);
            if (moving) later();
            if (page) writePage(page);
            if (fixes) for (const [el, prop, value] of fixes) { reserve(el, prop, value); pageRest.set(el, { room: null }); }
        };
    }
    function measure() { const write = look(); write(); }

    const later = () => {
        if (raf) return;
        raf = 1;
        const frame = root.OpenVibeFrame;
        if (frame && typeof frame.measure === 'function') frame.measure('bottom', look);
        else raf = requestAnimationFrame(measure);
    };

    /** Watch the parts that are added to the page after this file, and their size changes. A change inside a part only
     *  measures again (next frame); the observer is re-armed only when the parts themselves change (4.322.0). */
    function watch(now) {
        const parts = [...document.querySelectorAll(`.ovnav-appbar, .ovmini, ${COMPOSERS}`)];
        const same = resize && parts.length === watched.length && parts.every((el, i) => el === watched[i]);
        if (!same) {
            if (resize) { resize.disconnect(); watched = []; }
            else if (typeof ResizeObserver === 'function') resize = new ResizeObserver(later);
            if (resize) for (const el of parts) { try { resize.observe(el); watched.push(el); } catch { /* */ } }
        }
        if (now) measure(); else later();
    }

    function start() {
        styles();
        const vv = root.visualViewport;
        if (vv && vv.addEventListener) { vv.addEventListener('resize', later); vv.addEventListener('scroll', later); }
        root.addEventListener('resize', pageLater);
        root.addEventListener('orientationchange', pageLater);
        document.addEventListener('fullscreenchange', pageLater);
        document.addEventListener('webkitfullscreenchange', pageLater);
        // The bar's entrance, the load event and a class on <html> or <body> only look whether the room moved (12-29: each
        // let the padding go, measured and wrote the same 58 px back, four to five times a visit); a new size measures anew.
        document.addEventListener('transitionend', e => { if (e.target.matches?.('.ovnav-appbar')) pageSeen(); });
        root.addEventListener('hashchange', () => { anchorSeen = ''; pageLater(); });
        document.addEventListener('focusin', later); document.addEventListener('focusout', () => setTimeout(later, 60));
        root.addEventListener('load', pageSeen);
        document.addEventListener('visibilitychange', later);
        if (typeof MutationObserver === 'function' && document.body) {
            // Only elements coming and going matter here: a bar, the small player or a composer arriving or leaving, and a
            // page swapped in (Boost keeps <main> and replaces its children). A text that changes (a clock, a count, a chat
            // line's time) is passed over at once; what it moves, the size observers see (12-28).
            const sel = `.ovnav-appbar, .ovmini, ${COMPOSERS}`;
            observer = new MutationObserver((records) => {
                let parts = false, swap = false, grew = false;
                for (const r of records) {
                    let added = false, removed = false;
                    for (const n of r.addedNodes) if (n.nodeType === 1) { added = true; if (!parts && (n.matches(sel) || n.querySelector(sel))) parts = true; }
                    for (const n of r.removedNodes) if (n.nodeType === 1) { removed = true; if (!parts && (n.matches(sel) || n.querySelector(sel))) parts = true; }
                    if (!added && !removed) continue;
                    if (r.target === document.body || (removed && added && r.target.matches(pageLandmarks))) swap = true;
                    // A child of a landmark, or of a scrollport that scrolls by itself (an app shell around <main>), came or
                    // went: look, and watch the new one.
                    else if (r.target.matches(pageLandmarks) || activePagePorts.some(p => !p.viewport && p.scroll === r.target)) grew = true;
                }
                if (parts) watch();
                if (swap) pageLater(); else if (grew) pageSeen();
            });
            observer.observe(document.body, { childList: true, subtree: true });
            visibilityObserver = new MutationObserver(pageSeen);
            visibilityObserver.observe(html, { attributes: true, attributeFilter: ['class'] });
            visibilityObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
        watch();
        setTimeout(later, 300);      // fonts, a late app bar, a small player opened by the page
    }

    root.OpenVibeBottom = {
        measure,
        refresh: pageLater,
        floor: pageSeen,
        lift: () => { const n = parseFloat(html.style.getPropertyValue('--ovb-lift')); return Number.isFinite(n) ? n : 0; },
        height: () => { const vv = root.visualViewport; return vv ? vv.height : root.innerHeight; },
        _stop: () => { if (observer) observer.disconnect(); if (resize) resize.disconnect(); if (pageObserver) { pageObserver.disconnect(); pageWatched = new Set(); } if (visibilityObserver) visibilityObserver.disconnect(); releasePageStyles(); },
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
    if (typeof module === 'object' && module.exports) module.exports = root.OpenVibeBottom;
})(typeof globalThis !== 'undefined' ? globalThis : this);
