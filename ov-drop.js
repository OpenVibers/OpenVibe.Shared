/* ov-drop.js — the one dropdown (4.191.0). The owner, 2026-11-10: "clicking the actual name of the domain should have a
   sleek little minimalist drop down with nice animation effects that just shows the pages … a custom, animated system
   for these drop downs and positioning of them, used across all sites."

   A small list that opens out of the thing pressed: under it (above it when there is no room below), kept on screen,
   growing from where the press was, its rows arriving one after another. Arrow keys move, Enter chooses, Escape and a
   press outside close it and give the focus back. One is open at a time, and it closes with every other panel on the
   page (panels.js).

   OVDrop.open(anchor, items, opts)   items: [{ label, href?, onClick?, icon? (SVG text), sub?, current?, danger? }]
                                      or a function that returns them; a falsy item is a hairline between groups
                                      opts: { label (what the list is, said to a screen reader and shown small on top),
                                              align: 'start' | 'end', minWidth, onClose }
   OVDrop.attach(button, items, opts) the button opens and closes it, with aria-expanded kept true to what is shown
   OVDrop.pages(anchor, links, icon, more)  a site's pages from its bar links, Home first, the present page marked;
                                      more: { label, onClick } ends it with a way out (the navbar's: every OpenVibe site)
   OVDrop.close()                     close the one that is open */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-drop.css': '1f206021eb9e' };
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

    if (!root || !root.document || root.OVDrop) return;
    const doc = root.document;
    function style() { return cssLink('ovdrop-style', 'ov-drop.css', CSS_REV['ov-drop.css'], doc); }
    const safeHref = (u) => { const s = String(u || ''); return /^(https?:\/\/|\/(?!\/)|#|\?|mailto:)/i.test(s) ? s : ''; };
    let cur = null;   // { el, anchor, opts, off: [fns] }
    const TOP_LAYER = typeof root.HTMLElement === 'function' && typeof root.HTMLElement.prototype.showPopover === 'function';
    function topLayer(node, open) {
        if (!TOP_LAYER || !node) return;
        if (open) {
            if (!node.hasAttribute('popover')) node.setAttribute('popover', 'manual');
            try { if (!node.matches(':popover-open')) node.showPopover(); } catch { node.removeAttribute('popover'); }
        } else if (node.hasAttribute('popover')) {
            try { if (node.matches(':popover-open')) node.hidePopover(); } catch { /* closed */ }
            node.removeAttribute('popover');
        }
    }

    /** Where the list sits: under the anchor, or above it when there is more room there; never off the screen. */
    function place() {
        if (!cur) return;
        const { el, anchor, opts } = cur;
        const vw = root.innerWidth, vh = root.innerHeight, gap = 8;
        const minW = Number.parseFloat(root.getComputedStyle(el).minWidth) || 200;
        const a = anchor.getBoundingClientRect(), w = Math.max(el.offsetWidth, Math.min(minW, vw - 16)), h = el.offsetHeight;
        if (!a.width && !a.height) return close();
        let left = opts.align === 'end' ? a.right - w : a.left - 6;
        left = Math.max(8, Math.min(vw - w - 8, left));
        const below = vh - a.bottom - gap - 8, above = a.top - gap - 8, up = h > below && above > below;
        const top = up ? Math.max(8, a.top - gap - h) : a.bottom + gap;
        el.style.left = `${Math.round(left)}px`; el.style.top = `${Math.round(top)}px`;
        el.style.setProperty('--ovdrop-x', `${Math.round(Math.max(12, Math.min(w - 12, a.left + a.width / 2 - left)))}px`);
        el.style.setProperty('--ovdrop-y', up ? '100%' : '0');
        el.style.setProperty('--ovdrop-from', up ? '6px' : '-6px');
    }
    function close(refocus) {
        if (!cur) return;
        const { el, anchor, opts, off } = cur; cur = null;
        off.forEach((fn) => { try { fn(); } catch { /* already gone */ } });
        topLayer(el, false);
        el.classList.remove('is-open');
        if (anchor.setAttribute && anchor.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'false');
        setTimeout(() => el.remove(), 180);
        if (refocus && anchor.isConnected && anchor.focus) anchor.focus({ preventScroll: true });
        if (typeof opts.onClose === 'function') { try { opts.onClose(); } catch { /* the caller's */ } }
    }
    function open(anchor, items, opts) {
        if (!anchor || !anchor.getBoundingClientRect) return null;
        if (cur && cur.anchor === anchor) { close(); return null; }
        close(); const css = style();
        opts = opts || {};
        const list = (typeof items === 'function' ? items() : items) || [];
        const el = doc.createElement('div'); el.className = 'ovdrop'; el.setAttribute('role', 'menu');
        if (opts.label) { el.setAttribute('aria-label', opts.label); const l = doc.createElement('p'); l.className = 'ovdrop-label'; l.textContent = opts.label; el.appendChild(l); }
        if (opts.minWidth) el.style.minWidth = `${Number(opts.minWidth) || 200}px`;
        let i = 0;
        for (const it of list) {
            if (!it) { const s = doc.createElement('div'); s.className = 'ovdrop-sep'; s.setAttribute('role', 'separator'); el.appendChild(s); continue; }
            const href = safeHref(it.href), row = doc.createElement(href ? 'a' : 'button');
            row.className = `ovdrop-item${it.danger ? ' is-danger' : ''}`; row.setAttribute('role', 'menuitem'); row.style.setProperty('--i', String(i)); i += 1;
            if (href) row.href = href; else row.type = 'button';
            if (it.current) row.setAttribute('aria-current', 'page');
            if (it.icon) { const ic = doc.createElement('span'); ic.className = 'ovdrop-ic'; ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = String(it.icon); row.appendChild(ic); }
            const t = doc.createElement('span'); t.className = 'ovdrop-t'; const b = doc.createElement('b'); b.textContent = it.label || ''; t.appendChild(b);
            if (it.sub) { const sm = doc.createElement('small'); sm.textContent = it.sub; t.appendChild(sm); }
            row.appendChild(t);
            row.addEventListener('click', (e) => { if (typeof it.onClick === 'function') { if (!href) e.preventDefault(); try { it.onClick(e); } catch { /* the caller's */ } } close(); });
            el.appendChild(row);
        }
        doc.body.appendChild(el);
        topLayer(el, true);
        const rows = () => Array.from(el.querySelectorAll('.ovdrop-item'));
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(true); }
            // Tab leaves the list from its button (4.385.0, Codex 12-09: Tab moved focus onto the next row of the closing
            // list, removed a moment later, and focus fell to the page): back on the button, Tab goes on from there.
            if (e.key === 'Tab') return close(true);
            const r = rows(), at = r.indexOf(doc.activeElement);
            const go = (n) => { e.preventDefault(); if (r.length) r[(n + r.length) % r.length].focus(); };
            if (e.key === 'ArrowDown') go(at + 1); else if (e.key === 'ArrowUp') go(at < 0 ? r.length - 1 : at - 1);
            else if (e.key === 'Home') go(0); else if (e.key === 'End') go(r.length - 1);
        };
        const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
        const onMove = () => place();
        const onSize = () => close();
        doc.addEventListener('keydown', onKey, true); doc.addEventListener('pointerdown', onDown, true);
        root.addEventListener('scroll', onMove, { passive: true, capture: true }); root.addEventListener('resize', onSize);
        const off = [() => doc.removeEventListener('keydown', onKey, true), () => doc.removeEventListener('pointerdown', onDown, true),
            () => root.removeEventListener('scroll', onMove, { capture: true }), () => root.removeEventListener('resize', onSize)];
        // One panel at a time, with the bar's menus and every other registered panel.
        if (root.OpenVibePanels && root.OpenVibePanels.register) { try { root.OpenVibePanels.closeAll(); off.push(root.OpenVibePanels.register({ el, openClass: 'is-open', id: 'drop', close: () => close() })); } catch { /* optional */ } }
        cur = { el, anchor, opts, off };
        if (anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
        place();
        void el.offsetWidth; el.classList.add('is-open');
        // The first open links the stylesheet asynchronously: measure again once it lands (and next frame) so the menu
        // sits wholly on the screen with its real width and height.
        const remeasure = () => { if (cur && cur.el === el) place(); };
        if (css && !css.sheet && typeof css.addEventListener === 'function') css.addEventListener('load', remeasure, { once: true });
        if (root.requestAnimationFrame) root.requestAnimationFrame(remeasure);
        // The keyboard lands on the current row (or the first); a touch or a click leaves the focus where it was.
        if (opts.focus !== false && anchor.matches && anchor.matches(':focus-visible')) { const r = rows(); (r.find((x) => x.hasAttribute('aria-current')) || r[0] || el).focus({ preventScroll: true }); }
        return { el, close: () => close() };
    }
    function attach(button, items, opts) {
        if (!button || button.__ovdrop) return;
        button.__ovdrop = true;
        button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');
        button.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; e.preventDefault(); open(button, items, opts); });
    }
    /**
     * A site's pages, from the bar's links (the navbar calls this when the site's name is pressed): Home first, the
     * page you are on marked. links: [{ label, href, icon, hidden }]; icon(name) gives an icon's SVG text.
     */
    const GRID = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>';
    function pages(anchor, links, icon, more) {
        const path = (h) => String(h).split(/[?#]/)[0].replace(/\/+$/, '') || '/';
        const list = (links || []).filter((l) => l && l.label && l.href && !l.hidden && !/^https?:/i.test(l.href));
        const at = path(root.location.pathname);
        let best = -1, len = -1;
        list.forEach((l, i) => { const q = path(l.href); const n = q === at ? 1e4 : (q !== '/' && at.startsWith(`${q}/`) ? q.length : -1); if (n > len) { best = i; len = n; } });
        const draw = (name) => { try { return typeof icon === 'function' ? icon(name) : ''; } catch { return ''; } };
        const items = list.map((l, i) => ({ label: l.label, href: l.href, icon: draw(l.icon || 'fa-arrow-right'), current: i === best }));
        if (!list.some((l) => path(l.href) === '/')) items.unshift({ label: 'Home', href: anchor.getAttribute('href') || '/', icon: draw('fa-house'), current: at === '/' });
        // The way to every site (ask 338, the owner: "a button … to view all sites … past the list of pages … to the list
        // of actual domains"): one row under a hairline.
        if (more && typeof more.onClick === 'function') items.push(null, { label: more.label || 'All OpenVibe sites', icon: GRID, onClick: more.onClick });
        return open(anchor, items, { label: `Pages on ${anchor.textContent.trim()}` });
    }
    root.OVDrop = { open, close: () => close(), attach, pages, get isOpen() { return !!cur; } };
})(typeof window !== 'undefined' ? window : null);
