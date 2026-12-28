/**
 * openvibe-shared/kit-web.js — the OpenVibe Kit's behaviour in the page, on its own: what a server-rendered site needs
 * (kit.js's builders already made its markup on the server). About 5 KB; it runs by itself when it loads and again for
 * markup added later through OpenVibeKitWeb.enhance(container) (kit.js's OpenVibeKit.enhance() calls it too).
 *
 *   copy buttons   [data-ovk-copy="#id"] are shown where the clipboard works and copy the target's text
 *   menus          details.ovk-more: one open at a time; a click elsewhere or Escape closes them
 *   the head       html.ovk-scrolled once the page scrolls (the sticky head's shadow)
 *   the composer   textarea[data-ovk-enter]: Enter sends (Shift+Enter, or a phone's own Enter, is a new line); it grows
 *   confirms       form[data-ovk-confirm]: asked first (OpenVibeUI.confirm when the page has it)
 *   sliders        input[type=range][data-ovk-unit] say their value
 *   sheets         [data-ovk-sheet="#id"] opens dialog.ovk-sheet; the backdrop, Close and Escape close it
 *   tabs           a sideways-scrolling tab strip keeps the open tab in view, and fades the edge that hides more
 *                  ([data-ovk-strip] on any other sideways strip: the same fade)
 *   rails          .ovk-rail: ‹ › scroll a page of cards on devices with a pointer, hidden at either end
 *   scrollbars     [data-ov-scroll] lists and .ov-scroll-x/.ov-rail/.ovk-tabs strips: ov-scroll.js loads itself
 *                  beside this file (once) and attaches, also to the first one drawn later; without it the native
 *                  bars stay. kit.rail()'s .ovk-rail keeps the rail controls above (‹ ›, edge fades, position bar)
 *   share          [data-ovk-share]: the network's Share sheet (ov-share.js, beside this file); without it, the system
 *                  share sheet, else the link copied (the menu item says "Link copied")
 *   sidebars       kit.sidebar on a phone: [data-ovk-sidebar-open] opens the drawer; the scrim, its close button, Escape
 *                  and a page move close it (document-level, so boost-swapped pages need no wiring)
 *   pages          a[data-ovk-next="#list"] (4.419.0): the list's next page loads in place as the link nears the screen:
 *                  the same list on that page (by its id) brings its items and its own next link. Without JavaScript,
 *                  or when a load fails, the link is the plain way on (same site only).
 *   card previews  .ovk-card video[data-src]: a muted loop while the card is hovered or focused (pointers only, never
 *                  under reduced motion or Data: Saver; the file loads only then). On a phone, holding the picture 350 ms
 *                  plays it, sliding moves through it, letting go ends it and opens nothing (Calm, Off, Saver: a still)
 *   hold           .ovk-btn[data-hold="1200"]: press and hold to confirm (the fill runs; letting go early cancels; Enter or
 *                  Space held works the same); the click goes through only after the hold
 *   busy(button, work)   shows the work on the button: busy (the words stay, the wait beside them, aria-busy), then a
 *                  check for a moment, or a shake and red when it failed; work is a promise or a function returning one
 *
 * Idempotent and safe on a page that uses none of it. docs/kit.md describes the pieces.
 */
(function (root) {
    'use strict';
    // Loaded twice (a site's own tag and navbar.js's, 4.382.0): the first one does the work.
    if (root.OpenVibeKitWeb) return;
    // ov-share.js beside this file (its query, so a release's copy goes with this one's), for [data-ovk-share].
    const SHARE_SRC = (() => { try { const me = document.currentScript; return me && me.src ? me.src.replace(/kit-web\.js(\?[^#]*)?.*$/, 'ov-share.js$1') : ''; } catch (_) { return ''; } })();
    // ov-scroll.js beside this file, the same way: the kit loads it itself when a page has a scroller (below).
    // The scroll asset's own revision (review #918 (1), r3): kit-injected copies carry ov-scroll.js's
    // content hash (KITWEB_REV, kept current by scripts/sibling-revs.js), never kit-web's — stamping
    // this file's revision on it lied to caches. A site's pinned /shared/ copy ignores the query.
    const KITWEB_REV = { 'ov-scroll.js': '2a69b251fdf9' };
    const SCROLL_SRC = (SHARE_SRC ? SHARE_SRC.replace(/ov-share\.js(\?.*)?$/, 'ov-scroll.js') : '/shared/ov-scroll.js') + '?v=' + KITWEB_REV['ov-scroll.js'];
    let scrollLoadTried = false;
    let scrollWatch = null;
    // A classed strip that opted out ([data-ov-scroll="off"]) must not trigger the load either (review #918 r3).
    const WANTED_SCROLL = '[data-ov-scroll]:not([data-ov-scroll="off"]), .ov-scroll-x:not([data-ov-scroll="off"]), .ov-rail:not([data-ov-scroll="off"]), .ovk-tabs:not([data-ov-scroll="off"])';
    // The scope a late scan must use (review #918 r3): a captured enhance() root an SPA swap detached is
    // dead — scanning it enhances nothing on screen. Fall back to the live document.
    function activeScope(s) {
        try { return !s || s === document || document.contains(s) ? (s || document) : document; } catch (_) { return document; }
    }
    function hasWanted(s) {
        try { return !!((s !== document && s.matches && s.matches(WANTED_SCROLL)) || (s.querySelector && s.querySelector(WANTED_SCROLL))); } catch (_) { return false; }
    }
    // No scroller at enhance time (an empty startup page, rails generated later): watch for one arriving
    // instead of never loading (review #918 r3). Stops the moment the one load is spoken for. The watch
    // listens on the document, never on the scope itself: an SPA that swaps its enhanced root out would
    // otherwise leave the watch on a dead element, and every later enhance() of the new root finds the
    // watch already armed (review #918 (2)). Each empty scope is remembered and read as it is now.
    const watchScopes = new Set();
    function watchForScroll(scope) {
        try {
            if (scrollLoadTried || root.OpenVibeScroll || typeof MutationObserver === 'undefined') return;
            watchScopes.forEach((w) => { if (activeScope(w) !== w) watchScopes.delete(w); });
            watchScopes.add(activeScope(scope));
            if (scrollWatch) return;
            scrollWatch = new MutationObserver(() => {
                let hit = null;
                watchScopes.forEach((w) => { const a = activeScope(w); if (!hit && hasWanted(a)) hit = a; });
                if (!hit) return;
                if (scrollWatch) { scrollWatch.disconnect(); scrollWatch = null; }
                watchScopes.clear();
                loadScroll(hit);
            });
            scrollWatch.observe(document.documentElement, { childList: true, subtree: true });
        } catch { /* late strips stay native */ }
    }
    function loadScroll(scope) {
        try {
            const s = activeScope(scope || document);
            if (root.OpenVibeScroll) { root.OpenVibeScroll.scan(s, { strips: true }); return; }
            if (scrollLoadTried) return;
            if (!hasWanted(s)) { watchForScroll(s); return; }
            if (scrollWatch) { scrollWatch.disconnect(); scrollWatch = null; }
            watchScopes.clear();
            scrollLoadTried = true;
            const pending = document.getElementById('ov-scroll-loader') || document.querySelector('script[src*="ov-scroll.js"]');
            if (pending) {
                // The one load is already in flight (navbar's or a page's own tag): when it lands, scan
                // strips from here too — ov-scroll's own arrival scan only takes [data-ov-scroll] — from
                // the scope that is alive then, not the one captured now (review #918 (1), r3).
                pending.addEventListener('load', () => { if (root.OpenVibeScroll) root.OpenVibeScroll.scan(activeScope(s), { strips: true }); });
                return;
            }
            const sc = document.createElement('script'); sc.id = 'ov-scroll-loader'; sc.src = SCROLL_SRC; sc.async = true;
            sc.onload = () => { if (root.OpenVibeScroll) root.OpenVibeScroll.scan(activeScope(s), { strips: true }); };
            document.head.appendChild(sc);
        } catch { /* scrollers stay native */ }
    }
    const CHECK = '<svg class="ovk-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

    /**
     * The strips' measures, together (4.326.0): every sideways strip and rail read its size and then changed its fades,
     * bar and arrows on its own, at setup and on each resize, so every one after the first made the browser recompute
     * the page's style (Live's home on a throttled phone, 2026-11-19: 26 recalcs, 279 ms). frame(measure) runs every
     * waiting measure (reads only) in one frame, then all the writes each returned; a write touches only what changed.
     */
    const waiting = new Set();
    let raf = 0;
    function frame(measure) {
        waiting.add(measure);
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            const all = Array.from(waiting);
            waiting.clear();
            const writes = all.map((f) => { try { return f(); } catch (_) { return null; } });
            for (const w of writes) if (typeof w === 'function') { try { w(); } catch (_) { /* one strip gone */ } }
        });
    }
    /**
     * A strip measured once it comes near the screen (4.327.0): one inside a section that skips its rendering off screen
     * (content-visibility: auto) made the browser render that whole section to answer its first size read (Live's home
     * on a slow laptop, 2026-11-20: 1,160 elements, 250 ms, once a strip). The first measure waits for the strip to be
     * within 400 px; a resize after that measures again. → the function a resize calls.
     */
    function whenNear(el, measure) {
        if (typeof IntersectionObserver !== 'function') { frame(measure); return () => frame(measure); }
        let near = false;
        const io = new IntersectionObserver((entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            near = true;
            io.disconnect();
            frame(measure);
        }, { rootMargin: '400px 0px' });
        io.observe(el);
        return () => { if (near) frame(measure); };
    }
    const setHidden = (el, on) => { if (el.hidden !== on) el.hidden = on; };
    const setStyle = (el, prop, v) => { if (el.style[prop] !== v) el.style[prop] = v; };

    /** Opens or closes a sidebar drawer: its scrim, its buttons' aria-expanded, and the focus into it. */
    function setSidebar(sb, on) {
        if (!sb) return;
        sb.classList.toggle('is-open', on);
        // The page behind a phone's drawer stays put (11-09, the owner: a swipe on the drawer "scrolls the actual page").
        document.documentElement.classList.toggle('ovk-drawer-open', !!on);
        const wrap = sb.closest('.ovk-with-sidebar') || document;
        const scrim = wrap.querySelector('[data-ovk-sidebar-scrim]');
        if (scrim) scrim.hidden = !on;
        Array.prototype.forEach.call(document.querySelectorAll('[data-ovk-sidebar-open]'), (b) => { if (!b.getAttribute('aria-controls') || b.getAttribute('aria-controls') === sb.id) b.setAttribute('aria-expanded', on ? 'true' : 'false'); });
        if (on) { const first = sb.querySelector('.ovk-sidebar-link.is-here, .ovk-sidebar-action, a, input'); if (first && first.focus) first.focus({ preventScroll: true }); }
    }

    // 12-12 (the owner's phone on openvibe.actor/chat/settings: "use navbar based left panel on sites that don't yet but
    // have a left sidebar"): every kit sidebar's button goes into the navbar, before the brand, on a phone, as a thread's
    // and a Codes session's already did (ov-thread.js, ov-session.js own those two and are left alone). The navbar may
    // draw after this file: try for a few seconds. The slot goes when a page without a sidebar is swapped in.
    let leadOn = false;
    function sidebarLead(n) {
        const nav = root.OpenVibeNavbar;
        const btn = Array.prototype.find.call(document.querySelectorAll('[data-ovk-sidebar-open]'),
            (b) => !b.closest('.openvibe-navbar, .ovnav-slot, [data-ovt] .ovt-head, .ovse'));
        if (!btn) {
            if (leadOn && nav && typeof nav.lead === 'function') nav.lead(null);
            leadOn = false;
            document.documentElement.classList.remove('ovk-nav-lead');
            return;
        }
        if (!nav || typeof nav.lead !== 'function' || !nav.getElement || !nav.getElement()) { if ((n || 0) < 40) setTimeout(() => sidebarLead((n || 0) + 1), 125); return; }
        nav.lead({ icon: 'sidebar', label: btn.getAttribute('aria-label') || 'Menu', sidebar: btn.getAttribute('aria-controls') || '', phoneOnly: true });
        leadOn = true;
        document.documentElement.classList.add('ovk-nav-lead');
        loadScroll(document);   // the lead may be this page's first scroller, drawn after enhance ran (review #918 (2))
    }

    // A row's "12 min ago" stays true while the page is open, and on a page a cache kept (kit.when's last-day words).
    function agoNow(iso) {
        const t = Date.parse(iso); if (!Number.isFinite(t)) return null;
        const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
        if (sec >= 86400) return 'Yesterday';
        return sec < 60 ? 'just now' : sec < 3600 ? `${Math.floor(sec / 60)} min ago` : `${Math.floor(sec / 3600)} h ago`;
    }
    let agoTimer = 0;
    function refreshAgo(scope) {
        for (const el of (scope || document).querySelectorAll('time[data-ovk-ago][datetime]')) {
            const words = agoNow(el.getAttribute('datetime'));
            if (words && el.textContent !== words) el.textContent = words;
            if (words === 'Yesterday') el.removeAttribute('data-ovk-ago');
        }
        if (!agoTimer && typeof setInterval === 'function') agoTimer = setInterval(() => refreshAgo(document), 60000);
    }
    // Data (html[data-ov-data], theme-loader.js) for the card previews: Saver, or Auto under the browser's Save-Data or 2G.
    function dataSaver() {
        const d = document.documentElement.getAttribute('data-ov-data');
        if (d === 'saver') return true;
        if (d === 'full') return false;
        try { const n = typeof navigator !== 'undefined' && navigator.connection; return !!(n && (n.saveData || /^(slow-2g|2g)$/.test(String(n.effectiveType || '')))); } catch (e) { return false; }
    }
    // A Saver pick made while a card's preview plays (the Look panel, another tab: ov:display) stops it there: the card
    // goes back to its still art and the file stops loading (its src is dropped; a later hover under Full sets it again).
    // A touch hold that already shows Saver's still from the middle (touchPeek.still) is what Saver asks for: left alone.
    let peekWatch = false;
    function watchPeekData() {
        if (peekWatch || typeof window === 'undefined' || !window.addEventListener) return;
        peekWatch = true;
        window.addEventListener('ov:display', () => {
            if (!dataSaver()) return;
            Array.prototype.forEach.call(document.querySelectorAll('.ovk-card.is-playing'), (c) => {
                if (c === touchPeek.still) return;
                c.classList.remove('is-playing');
                const v = c.querySelector('video.ovk-card-video[data-src]');
                if (!v) return;
                try { v.pause(); } catch (e) { /* not started */ }
                try { v.removeAttribute('src'); if (v.load) v.load(); } catch (e) { /* nothing loading */ }
            });
        });
    }
    // The touch previews' shared state: the card previewed last (its next hold is the browser's), and whether the click
    // a lift may still send is the preview's to eat. Any next press, from a finger, a mouse or a key, clears that. still:
    // the card a hold shows as a still (Calm, Off, Saver) until it is let go.
    const touchPeek = { last: null, eat: false, still: null };
    function enhance(rootEl) {
        try { refreshAgo(rootEl); } catch { /* times stay as drawn */ }
        if (typeof document === 'undefined') return;
        const scope = rootEl || document;
        const all = (sel) => Array.prototype.slice.call(scope.querySelectorAll ? scope.querySelectorAll(sel) : []);
        if (scope.querySelector && scope.querySelector('dialog.ovk-sheet, details.ovk-more') && !root.OVSurfaces && !document.getElementById('ov-surfaces-loader')) {
            const sc = document.createElement('script'); sc.id = 'ov-surfaces-loader'; sc.src = SHARE_SRC ? SHARE_SRC.replace('ov-share.js', 'surfaces.js') : '/shared/surfaces.js'; sc.async = true; document.head.appendChild(sc);
        }
        // Scrollbars by default (the owner's chat-overhaul ask, 12-16, §4: "Applied by default through
        // kit.css/kit-web.js so every site gets it with the next pin round"): loadScroll() fetches
        // ov-scroll once (or scans with it) when this pass sees a scroller; a failed load leaves the
        // native bars.
        loadScroll(scope);
        // Marks an element as wired. The mark has its own name (…Wired): `data-ovk-copy="#id"` is dataset.ovkCopy, so a mark
        // under that same name was already set by the markup, and copy, sheets, confirms and titled shares never wired.
        const once = (el, key) => { const k = `${key}Wired`; if (el.dataset[k]) return false; el.dataset[k] = '1'; return true; };
        // Copy buttons: shown only where the clipboard works; the icon turns into a check for a moment.
        all('[data-ovk-copy]').forEach((b) => {
            if (!once(b, 'ovkCopy') || !navigator.clipboard) return;
            b.hidden = false;
            b.addEventListener('click', () => {
                const t = document.querySelector(b.getAttribute('data-ovk-copy'));
                if (!t) return;
                navigator.clipboard.writeText(t.value != null && t.tagName !== 'PRE' ? t.value : t.textContent).then(() => {
                    const was = b.innerHTML; b.innerHTML = CHECK; b.classList.add('is-done');
                    setTimeout(() => { b.innerHTML = was; b.classList.remove('is-done'); }, 1400);
                }, () => {});
            });
        });
        // Pages (4.419.0; the owner's shot of openvibe.video, 12-12: "not all VODs and clips visible"): a server-drawn
        // list goes on as the person scrolls, newest first, page after page, never a "Load more" to press.
        all('a[data-ovk-next]').forEach((link) => {
            if (!once(link, 'ovkNext') || typeof IntersectionObserver !== 'function' || typeof fetch !== 'function' || typeof DOMParser !== 'function') return;
            const sel = link.getAttribute('data-ovk-next');
            const list = sel && /^#[A-Za-z][\w-]*$/.test(sel) ? document.querySelector(sel) : null;
            if (!list) return;
            let busy = false;
            const io = new IntersectionObserver((entries) => {
                if (busy || !entries.some((e) => e.isIntersecting)) return;
                let url;
                try { url = new URL(link.getAttribute('href'), location.href); } catch (_) { return; }
                if (url.origin !== location.origin) return;
                busy = true;
                link.setAttribute('aria-busy', 'true');
                link.classList.add('is-loading');
                fetch(url.href, { credentials: 'same-origin', headers: { Accept: 'text/html' } })
                    .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
                    .then((text) => {
                        const next = new DOMParser().parseFromString(text, 'text/html');
                        const more = next.querySelector(sel);
                        if (!more) throw new Error('no list');
                        const had = new Set(Array.prototype.map.call(list.querySelectorAll('a[href]'), (x) => x.getAttribute('href')));
                        const added = [];
                        Array.prototype.slice.call(more.children).forEach((child) => {
                            const href = child.querySelector && (child.matches('a[href]') ? child : child.querySelector('a[href]'));
                            if (href && had.has(href.getAttribute('href'))) return;   // a card the list already shows (a new item moved the pages)
                            const node = document.importNode(child, true);
                            list.appendChild(node);
                            added.push(node);
                        });
                        const nextLink = next.querySelector(`a[data-ovk-next="${sel}"]`);
                        if (nextLink && nextLink.getAttribute('href') && nextLink.getAttribute('href') !== link.getAttribute('href')) {
                            link.setAttribute('href', nextLink.getAttribute('href'));
                            // Still in view after a short page: observing again reports it at once, so the next one comes.
                            setTimeout(() => { io.unobserve(link); io.observe(link); }, 0);
                        } else { io.disconnect(); link.remove(); }
                        added.forEach((node) => { try { enhance(node); } catch (_) { /* the card shows as drawn */ } });
                        list.dispatchEvent(new CustomEvent('ovk:page', { bubbles: true, detail: { added: added.length, href: url.href } }));
                    })
                    .catch(() => { io.disconnect(); })   // the link stays: a press goes to the page itself
                    .then(() => { busy = false; link.removeAttribute('aria-busy'); link.classList.remove('is-loading'); });
            }, { rootMargin: '800px 0px' });
            io.observe(link);
        });
        // Menus: one open at a time; a click elsewhere or Escape closes them.
        all('details.ovk-more').forEach((d) => {
            if (!once(d, 'ovkMore')) return;
            d.addEventListener('toggle', () => {
                if (d.open) all('details.ovk-more[open]').forEach((o) => { if (o !== d) o.open = false; });
                // The layer (surfaces.js 4.235.0): the menu is anchored to its button, in the top layer, placed on the screen,
                // flipped above it when there is no room below, everywhere (a phone's clipped live layout, a rail, a sheet).
                if (root.OVSurfaces) {
                    if (!d.__ovSurface) d.__ovSurface = root.OVSurfaces.popover({ el: d, trigger: d.querySelector('summary'), pop: d.querySelector('.ovk-pop'), close: () => { d.open = false; } });
                    if (d.open) d.__ovSurface.open(); else d.__ovSurface.close();
                    if (typeof root.OVSurfaces.anchor === 'function') return;
                }
                // Until surfaces.js has loaded: inside a rail (a sideways scroller clips anything that hangs out of it, and its edge fade is a mask that hides
                // even a fixed menu outside its box: Community's paste cards, 11-11) the menu opens in the top layer, placed on
                // the screen. Without the Popover API it stays fixed, as before.
                const pop = d.querySelector('.ovk-pop');
                if (!pop || !d.closest('.ovk-rail-track, [data-ovk-scroll]')) return;
                const topLayer = typeof pop.showPopover === 'function';
                pop.classList.toggle('is-fixed', d.open);
                if (!d.open) {
                    if (topLayer && pop.hasAttribute('popover')) { try { pop.hidePopover(); } catch { /* already closed */ } pop.removeAttribute('popover'); }
                    pop.style.left = pop.style.top = '';
                    return;
                }
                if (topLayer) { pop.setAttribute('popover', 'manual'); try { pop.showPopover(); } catch { /* stays fixed */ } }
                const r = d.getBoundingClientRect();
                const w = pop.offsetWidth, h = pop.offsetHeight;
                pop.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
                pop.style.top = `${r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
                const shut = () => { d.open = false; };
                const track = d.closest('.ovk-rail-track');
                track.addEventListener('scroll', shut, { once: true, passive: true });
                window.addEventListener('scroll', shut, { once: true, passive: true });
            });
        });
        if (!document.documentElement.dataset.ovkDoc) {
            document.documentElement.dataset.ovkDoc = '1';
            document.addEventListener('pointerdown', (e) => {
                Array.prototype.forEach.call(document.querySelectorAll('details.ovk-more[open]'), (d) => { if (!d.contains(e.target)) d.open = false; });
            }, true);
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                Array.prototype.forEach.call(document.querySelectorAll('details.ovk-more[open]'), (d) => { d.open = false; const s = d.querySelector('summary'); if (s) s.focus(); });
                Array.prototype.forEach.call(document.querySelectorAll('.ovk-sidebar.is-open'), (sb) => setSidebar(sb, false));
            });
            // The left sidebar on a phone (kit.sidebar): its button opens it; the scrim, its close button, Escape and a page
            // move close it. Handled on the document, so a page boost swapped in works without being wired again.
            document.addEventListener('click', (e) => {
                const t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                const open = t.closest('[data-ovk-sidebar-open]');
                if (open) { setSidebar(document.getElementById(open.getAttribute('aria-controls') || '') || document.querySelector('[data-ovk-sidebar]'), true); return; }
                if (t.closest('[data-ovk-sidebar-close], [data-ovk-sidebar-scrim]')) Array.prototype.forEach.call(document.querySelectorAll('.ovk-sidebar.is-open'), (sb) => setSidebar(sb, false));
            });
            document.addEventListener('ov:boost:before', () => Array.prototype.forEach.call(document.querySelectorAll('.ovk-sidebar.is-open'), (sb) => setSidebar(sb, false)));
            // The head casts a shadow once the page has scrolled under it. A marker at the page's top, watched by an
            // IntersectionObserver, says so without reading scrollY: the first read, at start, forced a layout of the
            // page while it was still building (11-20: ~170 ms of main thread at 4x CPU on openvibe.live's home), and every
            // scroll frame read it again.
            const scrolled = (on) => { if (document.documentElement.classList.contains('ovk-scrolled') !== on) document.documentElement.classList.toggle('ovk-scrolled', on); };
            if (typeof IntersectionObserver === 'function' && document.body) {
                const top = document.createElement('div');
                top.setAttribute('aria-hidden', 'true');
                top.setAttribute('data-ovk-top', '');
                top.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:5px;opacity:0;pointer-events:none';
                document.body.prepend(top);
                new IntersectionObserver((entries) => { const e = entries[entries.length - 1]; scrolled(!e.isIntersecting); }).observe(top);
            } else {
                let ticking = false;
                const mark = () => { ticking = false; scrolled((window.scrollY || 0) > 4); };
                window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(mark); } }, { passive: true });
                requestAnimationFrame(mark);
            }
        }
        // The composer: Enter sends (Shift+Enter, or a phone's own Enter key, is a new line); the box grows with the text.
        const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        all('textarea[data-ovk-enter]').forEach((ta) => {
            if (!once(ta, 'ovkEnter')) return;
            const grow = () => { if (CSS && CSS.supports && CSS.supports('field-sizing', 'content')) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, Math.round(innerHeight * 0.4))}px`; };
            ta.addEventListener('input', grow);
            ta.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.isComposing || coarse) return;
                e.preventDefault();
                const f = ta.form; if (f) { if (f.requestSubmit) f.requestSubmit(); else f.submit(); }
            });
        });
        // A form that asks first (delete, leave): the network's confirm dialog when the page has it.
        all('form[data-ovk-confirm]').forEach((f) => {
            if (!once(f, 'ovkConfirm')) return;
            f.addEventListener('submit', (e) => {
                if (f.dataset.ovkConfirmed) { delete f.dataset.ovkConfirmed; return; }
                e.preventDefault();
                const msg = f.getAttribute('data-ovk-confirm');
                const ask = window.OpenVibeUI && window.OpenVibeUI.confirm ? window.OpenVibeUI.confirm({ title: msg, danger: true }) : Promise.resolve(window.confirm(msg));
                ask.then((ok) => { if (ok) { f.dataset.ovkConfirmed = '1'; if (f.requestSubmit) f.requestSubmit(e.submitter || undefined); else f.submit(); } });
            });
        });
        // Sliders say their value.
        all('input[type=range][data-ovk-unit]').forEach((r) => {
            if (!once(r, 'ovkRange')) return;
            const u = r.getAttribute('data-ovk-unit');
            r.addEventListener('input', () => r.setAttribute('aria-valuetext', `${r.value}${u === '%' ? ' percent' : ` ${u}`}`));
        });
        // Sheets: a button opens its dialog; the backdrop, Close and Escape close it.
        all('[data-ovk-sheet]').forEach((b) => {
            if (!once(b, 'ovkSheet')) return;
            b.addEventListener('click', () => {
                const d = document.querySelector(b.getAttribute('data-ovk-sheet'));
                if (d && d.showModal && !d.open) d.showModal();
            });
        });
        all('dialog.ovk-sheet').forEach((d) => {
            if (!once(d, 'ovkDialog')) return;
            d.addEventListener('click', (e) => { if (e.target === d || (e.target.closest && e.target.closest('[data-ovk-close]'))) d.close(); });
        });
        // Tabs that scroll sideways keep the open one in view.
        // Only the strip moves, sideways: scrollIntoView would also scroll the page to a strip below the fold.
        all('.ovk-tabs [aria-current="page"]').forEach((a) => {
            if (!once(a, 'ovkTab')) return;
            const strip = a.closest('.ovk-tabs');
            if (!strip || strip.scrollWidth <= strip.clientWidth) return;
            const ar = a.getBoundingClientRect(), sr = strip.getBoundingClientRect();
            strip.scrollLeft += (ar.left + ar.width / 2) - (sr.left + sr.width / 2);
        });
        // Strips that scroll sideways say there is more (12-09, UI notes #276 #283 #275 #293: tabs and chips cut at the
        // edge, nothing saying more were there): the edge that hides more fades (kit.css [data-ovk-more]), and follows
        // the strip as it scrolls or resizes. The kit's tab strip, and any strip a site marks with data-ovk-strip.
        all('.ovk-tabs, [data-ovk-strip]').forEach((strip) => {
            if (!once(strip, 'ovkCue')) return;
            const cue = () => {
                const max = strip.scrollWidth - strip.clientWidth;
                const more = max <= 1 ? '' : strip.scrollLeft <= 1 ? 'end' : strip.scrollLeft >= max - 1 ? 'start' : 'both';
                if (more) strip.setAttribute('data-ovk-more', more); else strip.removeAttribute('data-ovk-more');
            };
            cue();
            strip.addEventListener('scroll', cue, { passive: true });
            if (typeof ResizeObserver === 'function') new ResizeObserver(cue).observe(strip);
            // On a touch screen the strip also nudges once when it first comes into view, as a data-ovk-scroll strip does
            // (4.446.0, UI note #1391: Design's format tabs ended at Flutter behind a faint fade, Figma and JSON out of
            // sight). 48 px along and back (24 under Calm), never with motion off, never once someone touched it.
            // A touch screen is a coarse pointer; a machine with no pointer at all (a CI runner) is not one.
            const touchScreen = typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches;
            const motionAttr = document.documentElement.getAttribute('data-ov-motion');
            if (touchScreen && motionAttr !== 'off' && typeof IntersectionObserver === 'function') {
                let touched = false;
                ['pointerdown', 'wheel', 'focusin', 'touchstart'].forEach((ev) => strip.addEventListener(ev, () => { touched = true; }, { passive: true, once: true }));
                const io = new IntersectionObserver((entries) => {
                    if (!entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6)) return;
                    io.disconnect();
                    if (touched || strip.scrollLeft > 4 || strip.scrollWidth - strip.clientWidth <= 4) return;
                    const calm = motionAttr === 'reduced' || (!motionAttr && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
                    const far = calm ? 24 : 48;
                    setTimeout(() => { if (touched) return; strip.scrollBy({ left: far, behavior: 'smooth' }); setTimeout(() => { if (!touched) strip.scrollBy({ left: -far, behavior: 'smooth' }); }, 420); }, 350);
                }, { threshold: [0, 0.6] });
                io.observe(strip);
            }
        });
        // Rails: ‹ › move a page of cards where there is a pointer to click them; each hides at its end.
        const fine = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
        // Motion (4.183.0): only Off keeps a strip still. Calm glides, nudges half as far and drifts at half the speed
        // (<html data-ov-motion>, theme-loader.js; a page without the loader asks the device).
        const motionAttr = () => document.documentElement.getAttribute('data-ov-motion');
        const still = () => motionAttr() === 'off';
        const gentle = () => { const m = motionAttr(); return m === 'reduced' || (!m && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0.5 : 1; };
        all('.ovk-rail').forEach((r) => {
            if (!once(r, 'ovkRail')) return;
            const track = r.querySelector('.ovk-rail-track');
            const prev = r.querySelector('.ovk-rail-prev');
            const next = r.querySelector('.ovk-rail-next');
            if (!track || !prev || !next || !fine) return;
            const update = () => {
                const max = track.scrollWidth - track.clientWidth;
                const left = track.scrollLeft;
                return () => { setHidden(prev, left <= 4); setHidden(next, left >= max - 4); };
            };
            const go = (dir) => track.scrollBy({ left: dir * Math.max(track.clientWidth * 0.85, 200), behavior: still() ? 'auto' : 'smooth' });
            prev.addEventListener('click', () => go(-1));
            next.addEventListener('click', () => go(1));
            track.addEventListener('scroll', () => frame(update), { passive: true });   // a strip being scrolled is on screen
            const again = whenNear(track, update);
            if (typeof ResizeObserver === 'function') new ResizeObserver(again).observe(track); else window.addEventListener('resize', again);
        });
        // Every sideways strip says it scrolls (11-09, the owner: "it's not very apparent you can horizontal scroll… a little
        // bounce… or auto scroll until you tap"): a kit rail's track, or any element marked data-ovk-scroll. Its edges fade
        // where more is hidden (is-more-start / is-more-end); on a touch screen it nudges once when it first comes into view;
        // data-ovk-scroll="drift" drifts slowly while in view (back and forth) and stops for good at the first touch,
        // wheel or keyboard focus. Reduced motion: fades only.
        all('.ovk-rail-track, [data-ovk-scroll]').forEach((track) => {
            if (!once(track, 'ovkScroll')) return;
            // A thin position bar under the strip (a thumb as wide as the share in view), shown while there is more.
            let bar = null, thumb = null;
            if (track.getAttribute('data-ovk-scroll-bar') !== 'off') {
                bar = document.createElement('span'); bar.className = 'ovk-scroll-bar'; bar.setAttribute('aria-hidden', 'true'); bar.hidden = true;
                thumb = document.createElement('i'); bar.appendChild(thumb);
                track.insertAdjacentElement('afterend', bar);
            }
            const edges = () => {
                const max = track.scrollWidth - track.clientWidth;
                const left = track.scrollLeft, width = track.clientWidth, whole = track.scrollWidth;
                return () => {
                    track.classList.toggle('is-more-start', max > 4 && left > 4);
                    track.classList.toggle('is-more-end', max > 4 && left < max - 4);
                    if (bar) {
                        setHidden(bar, max <= 4);
                        if (max > 4) {
                            const share = width / whole;
                            setStyle(thumb, 'width', `${Math.max(14, share * 100)}%`);
                            setStyle(thumb, 'transform', `translateX(${(left / max) * ((1 / Math.max(share, 0.14)) - 1) * 100}%)`);
                        }
                    }
                };
            };
            track.addEventListener('scroll', () => frame(edges), { passive: true });
            const againEdges = whenNear(track, edges);
            if (typeof ResizeObserver === 'function') new ResizeObserver(againEdges).observe(track);
            if (still() || typeof IntersectionObserver !== 'function') return;
            // data-ovk-scroll="drift" says the strip scrolls on its own; every other strip only nudges on a phone.
            // Either way it is one short peek, the first time the strip is mostly in view, then still for good
            // (heroes-hold-still): the endless per-frame scroller restyled idle pages every frame. A touch, wheel,
            // focus or pointer press stops the peek at once, where it is, even mid-glide; so does the strip leaving the
            // view (a glide nobody sees is not run on, nor its way back). Off never peeks (the return above, and again
            // when the peek is due: motion can be turned off in between).
            const drift = track.getAttribute('data-ovk-scroll') === 'drift';
            let touched = false, peeked = false, inView = false, due = 0, raf = 0, snap = null;
            // The glide is the kit's own few frames, not the browser's smooth scroll: that one runs a frame ahead off the
            // page's thread, so a stop from the view's observer landed where the glide already was (3 px seen, 21 px kept)
            // and could not be undone without a second jump. A frame not yet drawn is simply not drawn. Snapping is off
            // while the strip glides (a snapping strip would pull every step back to its card) and back on at the end or
            // at the first touch; a strip stopped out of view keeps it off until then, so it does not jump unseen.
            const halt = () => { cancelAnimationFrame(raf); raf = 0; };
            const resnap = () => { if (snap === null) return; track.style.scrollSnapType = snap; snap = null; };
            const glide = (to, ms, then) => {
                const from = track.scrollLeft;
                let t0 = 0;
                const step = (t) => {
                    raf = 0;
                    if (!t0) t0 = t;
                    const k = Math.min(1, (t - t0) / ms);
                    track.scrollLeft = from + (to - from) * (k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k));
                    if (k < 1) raf = requestAnimationFrame(step); else then();
                };
                raf = requestAnimationFrame(step);
            };
            // The document hears about this strip only while its peek waits for a hidden tab to be shown (seen, due, and
            // the tab hidden): a listener made for every strip outlived a Boost swap, which keeps the document, and held
            // each detached strip and its cards, more with every page (review of e2a470e8). It goes when it is heard,
            // when the strip leaves the view, is touched or has peeked.
            let waiting = false;
            const unwait = () => { if (!waiting) return; waiting = false; document.removeEventListener('visibilitychange', shown); };
            const shown = () => { if (document.hidden) return; unwait(); arm(); };
            const stop = () => { touched = true; clearTimeout(due); due = 0; unwait(); halt(); resnap(); };
            ['pointerdown', 'wheel', 'focusin', 'touchstart'].forEach((ev) => track.addEventListener(ev, stop, { passive: true, once: true }));
            // Whether the peek may run now: read again when it is due, since the strip can leave the view, the tab can be
            // hidden, the strip can be removed or motion turned off in the 350 ms between. A peek nobody saw is not spent.
            const kind = () => drift || (!fine && typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches);
            const may = () => {
                if (!inView || peeked || touched || still() || document.hidden || !track.isConnected) return false;
                const max = track.scrollWidth - track.clientWidth;
                if (max <= 4 || track.scrollLeft >= 4) return false;
                return kind();
            };
            const peek = () => {
                due = 0;
                if (!may()) { arm(); return; }
                peeked = true; unwait();
                // The peek: out along the strip and back, 48 px on a phone, 96 where a strip drifts by itself
                // (half as far under Calm), then never again. A hidden tab draws no frames, so it waits there too.
                const far = (drift ? 96 : 48) * gentle();
                snap = track.style.scrollSnapType; track.style.scrollSnapType = 'none';
                glide(far, 500, () => {
                    if (!still()) { glide(0, 700, resnap); return; }
                    track.scrollLeft = 0; resnap();
                });
            };
            const arm = () => {
                if (due) return;
                if (may()) { due = setTimeout(peek, 350); return; }
                if (document.hidden && inView && !peeked && !touched && track.isConnected && !waiting && kind()) { waiting = true; document.addEventListener('visibilitychange', shown); }
            };
            new IntersectionObserver((entries) => {
                for (const e of entries) {
                    inView = e.isIntersecting && e.intersectionRatio >= 0.6;
                    if (inView) arm(); else { clearTimeout(due); due = 0; unwait(); if (!e.isIntersecting) halt(); }
                }
            }, { threshold: [0, 0.6] }).observe(track);
        });
        // Share: the system sheet where there is one, else the link copied, said in the item itself.
        all('[data-ovk-share]').forEach((a) => {
            if (!once(a, 'ovkShare')) return;
            a.addEventListener('click', (e) => {
                e.preventDefault();
                const link = new URL(a.getAttribute('href'), location.href).href;
                const title = a.getAttribute('data-ovk-share') || document.title;
                const done = () => { const d = a.closest('details'); if (d) d.open = false; };
                // The network's one Share sheet (ov-share.js, 4.114.0) when it can load; the device's own sheet, or the
                // link copied, when it cannot.
                const sheet = () => { done(); root.OVShare.open(Object.assign(root.OVShare.fromButton(a), { url: link, title })); };
                if (root.OVShare) { sheet(); return; }
                if (SHARE_SRC && !a.dataset.ovkShareTried) {
                    a.dataset.ovkShareTried = '1';
                    if (!document.querySelector('link[rel="stylesheet"][href*="ov-share.css"]')) { const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = SHARE_SRC.replace('ov-share.js', 'ov-share.css'); document.head.appendChild(ln); }
                    const sc = document.createElement('script'); sc.src = SHARE_SRC; sc.async = true;
                    sc.onload = () => { if (root.OVShare) sheet(); else a.click(); };
                    sc.onerror = () => a.click();
                    document.head.appendChild(sc);
                    return;
                }
                if (navigator.share) { navigator.share({ title, url: link }).then(done, () => {}); return; }
                if (!navigator.clipboard) { location.href = link; return; }
                navigator.clipboard.writeText(link).then(() => {
                    const span = a.querySelector('span');
                    const was = span ? span.textContent : '';
                    if (span) span.textContent = 'Link copied';
                    setTimeout(() => { if (span) span.textContent = was; done(); }, 1200);
                }, () => {});
            });
        });
        // Card previews: a muted loop while hovered or focused, on computers only, never under reduced motion. Data
        // (html[data-ov-data], theme-loader.js), as Menu Home's cards (ov-home.js): Saver loads no preview, Full plays it
        // under the browser's Save-Data, Auto follows the browser. Asked at each hover, so a later pick counts; a card
        // already playing when Saver is picked stops at once (watchPeekData).
        if (fine) watchPeekData();
        if (fine) all('.ovk-card').forEach((c) => {
            const v = c.querySelector('video.ovk-card-video[data-src]');
            if (!v || !once(c, 'ovkPeek')) return;
            // A hover that plays a card a touch hold showed as a still (a touch laptop, Data changed meanwhile) makes it
            // moving pictures again: the Saver watcher stops it like any other playing card.
            const on = () => { if (still() || dataSaver()) return; if (touchPeek.still === c) touchPeek.still = null; if (!v.src) v.src = v.getAttribute('data-src'); c.classList.add('is-playing'); const p = v.play(); if (p && p.catch) p.catch(() => {}); };
            const off = () => { c.classList.remove('is-playing'); try { v.pause(); } catch (e) { /* not started */ } };
            c.addEventListener('mouseenter', on); c.addEventListener('mouseleave', off);
            c.addEventListener('focusin', on); c.addEventListener('focusout', off);
        });
        // Card previews by touch (the owner, ask 57: on a phone "they never seem to work properly"). Holding the card's
        // picture for 350 ms plays the same muted preview in it; sliding the finger moves through a recording; letting go
        // ends it and opens nothing. A short tap opens the card as before, and a finger that moves first is a scroll that
        // never starts one. The browser's own menu for the link stays: a hold on the title, or the next hold on the same
        // card. Nothing loads before the hold. Calm, Off and Data: Saver (or the browser's data saver) get a still from
        // the middle instead of moving pictures.
        all('.ovk-card').forEach((c) => {
            const v = c.querySelector('video.ovk-card-video[data-src]');
            const pic = c.querySelector('.ovk-card-media');
            if (!v || !pic || !once(c, 'ovkHold')) return;
            bindTouchPeek();
            // spent: the hold ran its 350 ms on a card the page had removed by then; its lift is still the hold's.
            let timer = 0, x0 = 0, y0 = 0, on = false, calm = false, spent = false;
            const quiet = () => {
                const m = motionAttr(), d = document.documentElement.getAttribute('data-ov-data');
                if (m === 'off' || m === 'reduced' || d === 'saver') return true;
                if (!m && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
                try { const n = navigator.connection; return d !== 'full' && !!(n && (n.saveData || /^(slow-2g|2g)$/.test(String(n.effectiveType || '')))); } catch (e) { return false; }
            };
            const middle = () => { if (on && calm && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration / 2; };
            v.addEventListener('loadedmetadata', middle);
            const start = () => {
                timer = 0;
                // Read again when it is due: the page can replace the card in the 350 ms (a boosted swap, a list
                // redrawn). A card that left the page plays, loads and marks nothing.
                if (!c.isConnected) { c.classList.remove('is-pressing'); spent = true; return; }
                on = true; calm = quiet(); touchPeek.last = c; touchPeek.still = calm ? c : null;
                c.classList.add('is-playing');
                if (calm) v.preload = 'metadata';
                if (!v.getAttribute('src')) v.src = v.getAttribute('data-src');
                if (calm) { if (v.readyState >= 1) middle(); else v.load(); return; }
                const p = v.play(); if (p && p.catch) p.catch(() => {});
            };
            const end = (e) => {
                clearTimeout(timer); timer = 0;
                c.classList.remove('is-pressing');
                const held = on || spent;
                spent = false;
                if (!held) return;
                if (on) {
                    on = false; c.classList.remove('is-playing');
                    if (touchPeek.still === c) touchPeek.still = null;
                    try { v.pause(); } catch (err) { /* not started */ }
                }
                // The lift is the preview's, never a tap: on this card, or on whatever slid under the finger (Live #2078),
                // as when the card was replaced during the hold and a new one lies under it.
                if (e) { touchPeek.eat = true; if (e.cancelable) e.preventDefault(); }
            };
            c.addEventListener('touchstart', (e) => {
                end();
                const t = e.touches[0], r = pic.getBoundingClientRect();
                if (e.touches.length !== 1 || !t || t.clientX < r.left || t.clientX > r.right || t.clientY < r.top || t.clientY > r.bottom) return;
                if (e.target.closest('button, summary, input, select, textarea, .ovk-more')) return;
                // The next hold on a card just previewed is the browser's (its menu for the link).
                if (touchPeek.last === c) { touchPeek.last = null; return; }
                touchPeek.last = null;
                x0 = t.clientX; y0 = t.clientY;
                c.classList.add('is-pressing');
                timer = setTimeout(start, 350);
            }, { passive: true });
            c.addEventListener('touchmove', (e) => {
                const t = e.touches[0];
                if (!t) return;
                if (timer && Math.hypot(t.clientX - x0, t.clientY - y0) > 10) { end(); return; }
                if (!on) return;
                if (e.cancelable) e.preventDefault();
                if (calm || !Number.isFinite(v.duration) || !(v.duration > 0)) return;
                const r = pic.getBoundingClientRect();
                if (!v.paused) v.pause();
                v.currentTime = Math.max(0, Math.min(1, (t.clientX - r.left) / (r.width || 1))) * v.duration;
            }, { passive: false });
            c.addEventListener('touchend', end);
            c.addEventListener('touchcancel', end);
            c.addEventListener('contextmenu', (e) => { if (on || timer) e.preventDefault(); });
        });
    }
    function bindTouchPeek() {
        if (root.__ovkTouchPeek) return;
        root.__ovkTouchPeek = true;
        const fresh = () => { touchPeek.eat = false; };
        ['touchstart', 'pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, fresh, { capture: true, passive: true }));
        document.addEventListener('click', (e) => {
            if (!touchPeek.eat) return;
            touchPeek.eat = false; e.preventDefault(); e.stopImmediatePropagation();
        }, true);
    }


    /** The work a button started, shown on the button. Resolves with the work's value; rethrows its error. */
    async function busy(btn, work) {
        if (!btn) return typeof work === 'function' ? work() : work;
        const wait = document.createElement('span');
        wait.className = 'ovk-btn-wait'; wait.setAttribute('aria-hidden', 'true'); wait.innerHTML = '<i></i><i></i><i></i>';
        const wasDisabled = btn.disabled;
        btn.dataset.state = 'busy'; btn.setAttribute('aria-busy', 'true'); btn.appendChild(wait);
        if ('disabled' in btn) btn.disabled = true;
        const settle = (state) => {
            wait.remove(); btn.removeAttribute('aria-busy');
            if ('disabled' in btn) btn.disabled = wasDisabled;
            btn.dataset.state = state;
            setTimeout(() => { if (btn.dataset.state === state) delete btn.dataset.state; }, state === 'done' ? 1200 : 1600);
        };
        try {
            const out = await (typeof work === 'function' ? work() : work);
            settle('done');
            return out;
        } catch (e) { settle('error'); throw e; }
    }

    // Hold to confirm: document-level, so buttons added later need no wiring.
    function bindHold() {
        if (typeof document === 'undefined' || root.__ovkHoldBound) return;
        root.__ovkHoldBound = true;
        let held = null;
        const stop = (fire) => {
            if (!held) return;
            const { btn, raf, ok } = held; held = null;
            cancelAnimationFrame(raf); btn.classList.remove('is-holding'); btn.style.removeProperty('--ovk-hold');
            if (fire && ok) { btn.dataset.ovkHeld = '1'; btn.click(); }
        };
        const start = (btn) => {
            const ms = Math.max(400, Math.min(4000, Number(btn.getAttribute('data-hold')) || 1200));
            const t0 = performance.now();
            held = { btn, raf: 0, ok: false };
            btn.classList.add('is-holding');
            const tick = (t) => {
                if (!held || held.btn !== btn) return;
                const f = Math.min(1, (t - t0) / ms);
                btn.style.setProperty('--ovk-hold', `${Math.round(f * 100)}%`);
                if (f >= 1) { held.ok = true; stop(true); return; }
                held.raf = requestAnimationFrame(tick);
            };
            held.raf = requestAnimationFrame(tick);
        };
        document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('.ovk-btn[data-hold]'); if (b && !b.disabled && e.button === 0) start(b); });
        document.addEventListener('pointerup', () => stop(false));
        document.addEventListener('pointercancel', () => stop(false));
        document.addEventListener('keydown', (e) => { const b = e.target.closest && e.target.closest('.ovk-btn[data-hold]'); if (b && !e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); start(b); } });
        document.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') stop(false); });
        // A plain click on a hold button does nothing until the hold has run.
        document.addEventListener('click', (e) => {
            const b = e.target.closest && e.target.closest('.ovk-btn[data-hold]');
            if (!b) return;
            if (b.dataset.ovkHeld === '1') { delete b.dataset.ovkHeld; return; }
            e.preventDefault(); e.stopImmediatePropagation();
        }, true);
    }
    bindHold();

    const api = { enhance, busy };
    root.OpenVibeKitWeb = api;
    if (typeof module === 'object' && module.exports) { module.exports = api; return; }
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { enhance(document); sidebarLead(0); });
        else { enhance(document); sidebarLead(0); }
        // A boosted page swap (boost.js) brings new markup without a load: enhance it too (enhance is idempotent).
        document.addEventListener('ov:boost:load', () => { enhance(document); sidebarLead(0); });
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
