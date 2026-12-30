/**
 * openvibe-shared/appbar.js — the phone app bar: a site's main places as a tab bar fixed at the bottom of the screen,
 * as in an app (the owner, 2026-10-28: "on a phone it should act like an app… one app ecosystem across all our
 * systems"). navbar.js loads this file only for a site that asks for it, and draws it again on every render, page move
 * and setActive(); it needs nothing else.
 *
 *   OpenVibeNavbar.init({ …, appBar: true })        the site's own links that carry an icon: the first four, and More
 *                                                   for the rest (it opens the navbar's drawer); five fit without More
 *   OpenVibeNavbar.init({ …, appBar: [{ label, short?, href, icon, id, page, active, dot }] })   five at most;
 *   short (4.409.0) is the tab's word on a phone when the label is long ("Yours" for "Your videos"); the label stays its name
 *   OpenVibeNavbar.setAppBar(spec | false)          change it later (a single-page app's sections)
 *
 * It shows under 760 px only. html.ov-has-appbar and --ovnav-appbar-h keep the page's last lines above it (kit.css's
 * dock and save bar sit on it), and it steps aside while the keyboard is up or a panel is open: all the way, without the
 * lift (4.234.0; with the lift still applied it stopped half on the screen above a keyboard or Android's toolbar gap). A link's icon is a
 * navbar icon name (fa-…), its dot a small red mark, the open page (its path, a path under it, or setActive's page)
 * a filled pill. Clicks go through the link's onClick and the site's onNavigate, as the navbar's own links do.
 *
 * Plan 279: the bar does not sit on the layout viewport's bottom edge. bottom.js measures the visible viewport
 * (--ovb-lift) and the bar moves up by it with `translate`, so the browser's toolbar sliding away or a keyboard
 * never leaves the bar behind; its height is measured back for whatever docks above it (--ovb-bar, --ovb-dock).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'appbar.css': '33c84a15bcd4' };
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

    let barEl = null;
    let resizeBound = false;
    let pillWatch = null;

    function spec(ctx) {
        const cfg = ctx.config.appBar;
        if (!cfg || (root.top && root.top !== root)) return null; // an embedded page has no phone bar
        const path = (typeof location !== 'undefined' && location.pathname) || '/';
        // A trailing slash on either side is the same place (4.427.0: a tab written /inventory/workshop/ never lit).
        const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
        const now = trim(path);
        const here = (l) => (l.active !== undefined ? !!l.active : ctx.activePage && l.page ? l.page === ctx.activePage
            : trim(l.href) === now || (l.href.length > 1 && l.href.startsWith('/') && now.startsWith(`${trim(l.href)}/`)));
        const usable = (l) => l && typeof l.href === 'string' && l.label && !l.hidden && !l.external;
        // 4.427.0 (Codex's note #712): one tab lit, the most specific. Every tab whose address starts the page's matched,
        // and the first won, so a section home (/inventory) stayed lit on /inventory/workshop. A tab that says (active)
        // or names its page keeps its own answer.
        const lightOne = (list) => {
            const lit = list.map((l) => Object.assign({}, l, { active: here(l) }));
            const guessed = lit.filter((l, i) => l.active && list[i].active === undefined && !(ctx.activePage && list[i].page));
            if (guessed.length > 1) {
                const keep = guessed.reduce((a, b) => (b.href.replace(/\/$/, '').length > a.href.replace(/\/$/, '').length ? b : a));
                guessed.forEach((l) => { if (l !== keep) l.active = false; });
            }
            return lit;
        };
        if (Array.isArray(cfg)) return { items: lightOne(cfg.filter(usable).slice(0, 5)), more: false };
        const all = ctx.links.filter(usable);
        const withIcon = all.filter((l) => l.icon);
        const items = withIcon.slice(0, withIcon.length > 5 || all.length > withIcon.length ? 4 : 5);
        return { items: lightOne(items), more: all.length > items.length };
    }

    function styles() { cssLink('openvibe-appbar-styles', 'appbar.css', CSS_REV['appbar.css']); }

    // html.ov-typing while a text field has the focus (the bar steps aside for the keyboard). A field removed while it
    // has the focus sends no focusout: the next press anywhere checks the one it holds.
    const TYPING_FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable="true"]';
    let typingBound = false, typingEl = null;
    const isTypingField = (t) => !!(t && t.nodeType === 1 && t.matches && t.matches(TYPING_FIELD));
    function setTyping(el) {
        typingEl = el || null;
        const de = document.documentElement;
        if (de && de.classList && de.classList.contains('ov-typing') !== !!typingEl) de.classList.toggle('ov-typing', !!typingEl);
    }
    // 4.423.0 (12-13; Send did nothing on Chat's Vibe and Actor's chat at phone size, Codex's traces send-events/-moves-1213):
    // pressing Send moves the focus off the box on the press, the bar came back at once and the page above it rose 58 px,
    // so the release (and so the click) landed on the page under the button and nothing was sent. A field left during a
    // press now keeps the page still until the press is over (its click has run); then the bar comes back.
    let pressing = false, leftDuringPress = false;
    function endPress() {
        if (!pressing) return;
        pressing = false;
        if (!leftDuringPress) return;
        leftDuringPress = false;
        const a = document.activeElement;
        setTyping(isTypingField(a) ? a : null);
    }
    function watchTyping() {
        if (typingBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        typingBound = true;
        document.addEventListener('focusin', (e) => {
            const field = isTypingField(e.target) ? e.target : null;
            if (!field && pressing && typingEl) { leftDuringPress = true; return; }
            setTyping(field);
        }, true);
        document.addEventListener('focusout', (e) => {
            const next = isTypingField(e.relatedTarget) ? e.relatedTarget : null;
            if (!next && pressing && typingEl) { leftDuringPress = true; return; }
            setTyping(next);
        }, true);
        document.addEventListener('pointerdown', () => {
            pressing = true; leftDuringPress = false;
            if (typingEl && (!typingEl.isConnected || document.activeElement !== typingEl)) setTyping(null);
        }, { capture: true, passive: true });
        // The press is over once its click has run (pointerup, mouseup and click come in one go; a timer runs after them).
        const later = () => setTimeout(endPress, 0);
        document.addEventListener('pointerup', later, { capture: true, passive: true });
        document.addEventListener('pointercancel', later, { capture: true, passive: true });
        if (isTypingField(document.activeElement)) setTyping(document.activeElement);
    }

    /** Slide the pill under the lit tab's icon (the bar is its offset parent), on the next frame and once a frame
     *  (4.322.0): placed at once, it forced a layout every time the navbar drew the bar while a page loaded. 12-29: in the
     *  Frame's read phase (OpenVibeFrame.measure, navbar.js) with the other parts' reads, its writes after them all. */
    let pillFrame = false, pillBar = null, pillInstant = false, fontsLater = false;
    const raf = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
    function placePill(bar, instant) {
        pillBar = bar; pillInstant = pillInstant || !!instant;
        if (pillFrame) return;
        pillFrame = true;
        const read = () => {
            pillFrame = false; const b = pillBar, i = pillInstant; pillBar = null; pillInstant = false;
            // The fonts' promise is asked for here, with the reads: asked for as the bar was drawn, it restyled the page at once.
            const f = fontsLater && document.fonts; fontsLater = false;
            if (f && f.ready && typeof f.ready.then === 'function') f.ready.then(() => placePill(barEl, true)).catch(() => {});
            return b && b.isConnected ? placePillNow(b, i) : null;
        };
        const frame = root.OpenVibeFrame;
        if (frame && typeof frame.measure === 'function') frame.measure('appbar-pill', read);
        else raf(() => { const w = read(); if (w) w(); });
    }
    /** Reads where the pill goes and answers the writes that put it there. */
    function placePillNow(bar, instant) {
        const pill = bar && bar.querySelector('.ovnav-ab-pill');
        const ic = bar && bar.querySelector('.ovnav-ab.is-here .ovnav-ab-ic');
        // From where the icon and the bar are now (not offsetTop: a positioned tab or a late icon made that stale, and
        // the pill sat above its icon), centred on the icon both ways.
        const b = pill && ic && bar.getBoundingClientRect(), r = b && ic.getBoundingClientRect();
        const x = r && r.width ? `${Math.round(r.left - b.left - bar.clientLeft + (r.width - 52) / 2)}px` : null;
        const y = x && `${Math.round(r.top - b.top - bar.clientTop + (r.height - 28) / 2)}px`;
        return () => {
            if (bar.classList.contains('ab-none') === !!ic) bar.classList.toggle('ab-none', !ic);   // no tab is this page: no pill (a class, not :has(): has-rules-cost)
            if (!x) return;
            if (instant) bar.classList.add('ab-still');
            if (bar.style.getPropertyValue('--ab-x') !== x) bar.style.setProperty('--ab-x', x);
            if (bar.style.getPropertyValue('--ab-y') !== y) bar.style.setProperty('--ab-y', y);
            if (instant) raf(() => raf(() => bar.classList.remove('ab-still')));
        };
    }
    /** Light one tab (and only it), as the page it opens. */
    function light(bar, a) {
        bar.querySelectorAll('.ovnav-ab').forEach((t) => { const on = t === a; t.classList.toggle('is-here', on); if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
        placePill(bar);
    }
    const keyOf = (s) => s.items.map((l) => `${l.href}|${l.label}|${l.icon || ''}|${l.dot ? 1 : 0}`).join(',') + (s.more ? '+more' : '');

    /** Draw (or take away) the bar for the navbar's current state: { config, links, activePage, nav, navIcon, escapeAttr, escapeHtml, flatLinks }. */
    function render(ctx) {
        if (typeof document === 'undefined' || !document.body) return;
        const s = spec(ctx);
        const de = document.documentElement;
        // The same tabs as before: keep the bar (no flash, no jump) and move only what is lit, so the pill slides.
        if (barEl && barEl.isConnected && s && s.items.length >= 2 && barEl.getAttribute('data-ab-key') === keyOf(s)) {
            const tabs = barEl.querySelectorAll('a.ovnav-ab');
            const lit = s.items.findIndex((l) => l.active);
            light(barEl, lit >= 0 ? tabs[lit] : null);
            return;
        }
        if (barEl) { barEl.remove(); barEl = null; }
        if (!s || s.items.length < 2) { if (de && de.classList) de.classList.remove('ov-has-appbar'); if (root.OpenVibeBottom) root.OpenVibeBottom.refresh(); return; }
        styles();
        const { navIcon, escapeAttr, escapeHtml } = ctx;
        const bar = document.createElement('nav');
        bar.className = 'ovnav-appbar' + (s.items.some((l) => l.active) ? '' : ' ab-none');
        bar.setAttribute('aria-label', 'App');
        bar.setAttribute('data-ab-key', keyOf(s));
        bar.innerHTML = '<span class="ovnav-ab-pill" aria-hidden="true"></span>' + s.items.map((l) => `<a href="${escapeAttr(l.href)}" class="ovnav-ab${l.active ? ' is-here' : ''}"${l.active ? ' aria-current="page"' : ''}${l.id ? ` data-link-id="${escapeAttr(l.id)}"` : ''}${l.page ? ` data-page="${escapeAttr(l.page)}"` : ''}${l.short ? ` aria-label="${escapeAttr(l.label)}"` : ''}><span class="ovnav-ab-ic">${navIcon(l.icon || 'fa-circle')}${l.dot ? '<span class="ovnav-ab-dot" aria-label="new"></span>' : ''}</span><span class="ovnav-ab-l">${escapeHtml(l.short || l.label)}</span></a>`).join('')
            + (s.more ? `<button type="button" class="ovnav-ab" data-ab-more aria-haspopup="true"><span class="ovnav-ab-ic">${navIcon('fa-bars')}</span><span class="ovnav-ab-l">More</span></button>` : '');
        bar.addEventListener('click', (e) => {
            if (e.target.closest && e.target.closest('[data-ab-more]')) {
                e.preventDefault(); e.stopPropagation();
                const b = ctx.nav && ctx.nav.querySelector('#openvibe-burger'); if (b) b.click();
                return;
            }
            const a = e.target.closest && e.target.closest('a.ovnav-ab');
            if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            light(bar, a);
            const id = a.getAttribute('data-link-id');
            const item = id ? ctx.flatLinks(ctx.links).concat(Array.isArray(ctx.config.appBar) ? ctx.config.appBar : []).find((l) => l && l.id === id) : null;
            if (item && typeof item.onClick === 'function' && item.onClick(e) === false) e.preventDefault();
            if (e.defaultPrevented) return;
            if (typeof ctx.config.onNavigate === 'function') {
                let same = false; try { same = new URL(a.href, location.href).origin === location.origin; } catch { /* */ }
                if (same && ctx.config.onNavigate((() => { try { const u = new URL(a.href, location.href); return `${u.pathname}${u.search}${u.hash}`; } catch { return a.getAttribute('href'); } })(), e) === false) e.preventDefault();
            }
        });
        document.body.appendChild(bar);
        barEl = bar;
        if (de && de.classList) de.classList.add('ov-has-appbar');
        watchTyping();
        if (root.OpenVibeBottom) root.OpenVibeBottom.refresh();
        placePill(bar, true);
        if (!resizeBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') { resizeBound = true; window.addEventListener('resize', () => placePill(barEl, true)); }
        // The icons and the brand font arrive after the bar is drawn, and a tab's label can wrap: place it again whenever
        // the bar or the lit icon changes size, and once the fonts are in.
        if (typeof ResizeObserver === 'function') {
            if (pillWatch) pillWatch.disconnect();
            pillWatch = new ResizeObserver(() => placePill(barEl, true));
            pillWatch.observe(bar); bar.querySelectorAll('.ovnav-ab-ic').forEach((el) => pillWatch.observe(el));
        }
        fontsLater = true;
    }

    const api = { render, spec };
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.OpenVibeAppBar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
