/* openvibe-shared/docs — the browser behaviour of docs pages (loaded with kit-web.js).
 *
 *   Sidebar search   filters the grouped docs list as a person types; Enter still submits the form to the
 *                    site's /docs?q= search (local docs + the network's docs).
 *   On this page     the contents list follows the scroll and marks the section being read.
 *
 * Copy buttons come from kit-web.js (data-ovk-copy); the sidebar drawer is kit-web.js too. Idempotent.
 */
(function () {
    'use strict';
    if (typeof document === 'undefined') return;

    function wireSidebar(sb) {
        if (!sb || sb.dataset.ovDocsSearchWired) return;
        const input = sb.querySelector('.ovk-sidebar-find input');
        if (!input) return;
        sb.dataset.ovDocsSearchWired = '1';
        const items = Array.prototype.slice.call(sb.querySelectorAll('.ovk-sidebar-item'));
        const sections = Array.prototype.slice.call(sb.querySelectorAll('.ovk-sidebar-sec'));
        const apply = () => {
            const q = input.value.trim().toLowerCase();
            const terms = q.split(/\s+/).filter(Boolean);
            for (const item of items) {
                const hay = (item.getAttribute('data-ov-docs-search') || item.textContent || '').toLowerCase();
                const show = !terms.length || terms.every((t) => hay.indexOf(t) !== -1);
                if (item.hidden === show) item.hidden = !show;
            }
            for (const sec of sections) {
                const any = Array.prototype.some.call(sec.querySelectorAll('.ovk-sidebar-item'), (x) => !x.hidden);
                if (sec.hidden === any) sec.hidden = !any;
            }
        };
        input.addEventListener('input', apply);
        apply();
    }

    function wireToc() {
        const links = Array.prototype.slice.call(document.querySelectorAll('[data-ov-docs-toc-link]'));
        if (!links.length || document.documentElement.dataset.ovDocsTocWired) return;
        document.documentElement.dataset.ovDocsTocWired = '1';
        const entries = [];
        const byId = new Map();
        for (const a of links) {
            const href = a.getAttribute('href') || '';
            const id = href.charAt(0) === '#' ? decodeURIComponent(href.slice(1)) : '';
            if (!id) continue;
            if (!byId.has(id)) {
                const el = document.getElementById(id);
                if (!el) continue;
                const entry = { id, el, links: [] };
                byId.set(id, entry);
                entries.push(entry);
            }
            byId.get(id).links.push(a);
        }
        if (!entries.length) return;
        let active = '';
        const update = () => {
            if (!entries.length) return;
            const navH = (function () {
                const raw = getComputedStyle(document.documentElement).getPropertyValue('--ovnav-real-h');
                const n = parseFloat(raw);
                return Number.isFinite(n) && n > 0 ? n : 52;
            })();
            // A heading counts as "being read" once it reaches the upper part of the screen (the sticky bar plus a
            // little space, so a title scrolled to its anchor is already the active one).
            const offset = navH + Math.min(150, Math.max(80, window.innerHeight * 0.2));
            let current = entries[0].id;
            for (const e of entries) {
                const top = e.el.getBoundingClientRect().top;
                if (top <= offset) current = e.id;
                else break;
            }
            if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = entries[entries.length - 1].id;
            if (current === active) return;
            active = current;
            for (const e of entries) {
                for (const a of e.links) {
                    const on = e.id === active;
                    a.classList.toggle('is-here', on);
                    if (on) a.setAttribute('aria-current', 'location');
                    else a.removeAttribute('aria-current');
                }
            }
        };
        let pending = false;
        const onScroll = () => {
            if (pending) return;
            pending = true;
            const run = () => { pending = false; update(); };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 60);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll, { passive: true });
        window.addEventListener('hashchange', onScroll);
        update();
    }

    function init() {
        const sidebars = document.querySelectorAll('[data-ovk-sidebar]');
        for (let i = 0; i < sidebars.length; i++) wireSidebar(sidebars[i]);
        wireToc();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
    // A boost-swapped page (or another script adding a sidebar) gets the same wiring.
    document.addEventListener('ov:boost:after', init);
})();
