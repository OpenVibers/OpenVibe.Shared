/**
 * openvibe-shared/tooltip.js — rich tooltips for every OpenVibe property.
 *
 * Markup-driven, so a site never writes tooltip code:
 *
 *   <a data-ovtip="Plain text tip">…</a>
 *   <a data-ovtip-title="API docs"
 *      data-ovtip="<b>Vibe code it.</b> Point an AI at these docs…"
 *      data-ovtip-icon="fa-wand-magic-sparkles"
 *      data-ovtip-place="top"
 *      data-ovtip-accent="#f472b6">…</a>
 *
 * One floating element is reused for every tooltip, positioned with fixed coordinates so it is
 * never clipped by an overflow:hidden ancestor — the usual reason CSS-only tooltips get cut off
 * inside cards and scroll containers. It flips to stay on screen, follows the trigger while the
 * page scrolls, opens on hover, focus and long-press, and closes on Escape, scroll-away or tap
 * elsewhere. Touch devices get a tap-to-open behaviour instead of hover, which is what makes
 * these usable on a phone at all.
 */
(function () {
    'use strict';
    const CSS_REV = { 'tooltip.css': '7ff12a7af5da' };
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

    if (typeof window === 'undefined' || window.OpenVibeTooltip) return;


    let tip = null, arrow = null, current = null, raf = 0, hideTimer = 0;
    const isTouch = () => window.matchMedia('(hover: none)').matches;

    function ensure() {
        if (tip) return;
        cssLink('ovtip-css', 'tooltip.css', CSS_REV['tooltip.css']);
        tip = document.createElement('div'); tip.className = 'ovtip'; tip.setAttribute('role', 'tooltip');
        arrow = document.createElement('div'); arrow.className = 'ovtip-arrow';
        document.body.append(arrow, tip);
        tip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
        tip.addEventListener('pointerleave', () => hide());
    }

    function content(el) {
        const title = el.getAttribute('data-ovtip-title');
        const icon = el.getAttribute('data-ovtip-icon');
        const body = el.getAttribute('data-ovtip') || '';
        const foot = el.getAttribute('data-ovtip-foot');
        // On touch the first tap opens the tip and swallows the click, so without an explicit
        // action the visitor is left tapping a button that appears to do nothing. Give them the
        // destination as a real button inside the tip — and a way out that isn't "tap elsewhere".
        // 4.248.0 (the owner, 11-14, on Live's Build tip: "bring users to openvibe.codes and … use their agent … right in the
        // UI … start working on OpenVibe yourself … make that more prevalent"): data-ovtip-build (its words) and
        // data-ovtip-build-href (https) put the main action first, wide, on every device; the trigger's own place second.
        const buildHref = /^https:\/\//.test(el.getAttribute('data-ovtip-build-href') || '') ? el.getAttribute('data-ovtip-build-href') : '';
        const build = el.getAttribute('data-ovtip-build') && buildHref ? `<div class="ovtip-actions is-build">
                <a class="ovtip-go ovtip-build" href="${esc(buildHref)}"><i class="fa-solid fa-wand-magic-sparkles"></i>${esc(el.getAttribute('data-ovtip-build'))}</a>
                <div class="ovtip-actions"><button type="button" class="ovtip-dismiss" data-ovtip-dismiss>Got it</button>
                <button type="button" class="ovtip-dismiss ovtip-second" data-ovtip-go>${esc(el.getAttribute('data-ovtip-go') || 'Open')}</button></div>
            </div>` : '';
        const act = build || (isTouch() ? `<div class="ovtip-actions">
                <button type="button" class="ovtip-dismiss" data-ovtip-dismiss>Got it</button>
                <button type="button" class="ovtip-go" data-ovtip-go>${esc(el.getAttribute('data-ovtip-go') || 'Open')}<i class="fa-solid fa-arrow-right"></i></button>
            </div>` : '');
        return `${title ? `<div class="ovtip-head">${icon ? `<span class="ovtip-ico"><i class="fa-solid ${icon}"></i></span>` : ''}<span class="ovtip-title">${title}</span></div>` : ''}
            <div class="ovtip-body">${body}</div>
            ${foot ? `<div class="ovtip-foot">${foot}</div>` : ''}${act}`;
    }
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function place() {
        if (!current || !tip) return;
        if (!current.isConnected) return hide();
        // Docked to the bottom on touch — CSS owns the position, and following the trigger would
        // fight it (and hide the tip the moment the page scrolls a little).
        if (isTouch()) { arrow.classList.remove('is-on'); return; }
        const r = current.getBoundingClientRect();
        // Off-screen trigger: nothing to point at.
        if (r.bottom < -40 || r.top > window.innerHeight + 40) return hide();
        const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 12;
        const prefer = current.getAttribute('data-ovtip-place') || 'top';
        let top, from;
        const fitsAbove = r.top - th - gap > 8;
        const fitsBelow = r.bottom + th + gap < window.innerHeight - 8;
        if ((prefer === 'top' && fitsAbove) || (!fitsBelow && fitsAbove)) { top = r.top - th - gap; from = 'from-bottom'; }
        else { top = r.bottom + gap; from = 'from-top'; }
        let left = r.left + r.width / 2 - tw / 2;
        left = Math.max(12, Math.min(left, window.innerWidth - tw - 12));
        tip.style.top = `${Math.round(top)}px`;
        tip.style.left = `${Math.round(left)}px`;
        const ax = Math.max(left + 14, Math.min(r.left + r.width / 2 - 5, left + tw - 24));
        arrow.className = `ovtip-arrow is-on ${from}`;
        arrow.style.left = `${Math.round(ax)}px`;
        arrow.style.top = `${Math.round(from === 'from-top' ? top - 5 : top + th - 5)}px`;
        raf = requestAnimationFrame(place);
    }

    function show(el) {
        ensure();
        clearTimeout(hideTimer);
        if (current === el && tip.classList.contains('is-on')) return;
        current = el;
        tip.style.setProperty('--ovtip-accent', el.getAttribute('data-ovtip-accent') || '');
        arrow.style.setProperty('--ovtip-accent', el.getAttribute('data-ovtip-accent') || '');
        tip.innerHTML = content(el);
        tip.classList.toggle('is-interactive', el.hasAttribute('data-ovtip-interactive') || el.hasAttribute('data-ovtip-build') || isTouch());
        tip.classList.remove('is-on'); arrow.classList.remove('is-on');
        cancelAnimationFrame(raf);
        place();
        requestAnimationFrame(() => { tip.classList.add('is-on'); arrow.classList.add('is-on'); });
        el.setAttribute('aria-describedby', 'ovtip');
    }

    function hide() {
        if (!tip) return;
        cancelAnimationFrame(raf);
        tip.classList.remove('is-on'); arrow.classList.remove('is-on');
        if (current) current.removeAttribute('aria-describedby');
        current = null;
    }
    const hideSoon = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 120); };

    function trigger(e) { return e.target.closest && e.target.closest('[data-ovtip]'); }

    function bind() {
        const fromTouch = (e) => e.pointerType === 'touch' || (!e.pointerType && isTouch());
        document.addEventListener('pointerover', (e) => { if (fromTouch(e)) return; const t = trigger(e); if (t) show(t); });
        document.addEventListener('pointerout', (e) => { if (fromTouch(e)) return; if (trigger(e)) hideSoon(); });
        document.addEventListener('focusin', (e) => { const t = trigger(e); if (t) show(t); });
        document.addEventListener('focusout', (e) => { if (trigger(e)) hideSoon(); });
        // Touch: first tap opens the tip, a tap elsewhere closes it. The trigger still works —
        // we never swallow the click, so a tap on an already-open tip follows the link.
        document.addEventListener('click', (e) => {
            const t = trigger(e);
            if (!t) return hide();
            // On touch the first tap opens the tip; a second tap follows the link.
            if (isTouch() && current !== t) { e.preventDefault(); show(t); }
        }, true);
        // The touch action buttons.
        document.addEventListener('click', (e) => {
            const dismiss = e.target.closest && e.target.closest('[data-ovtip-dismiss]');
            if (dismiss) { e.preventDefault(); e.stopPropagation(); hide(); return; }
            const go = e.target.closest && e.target.closest('[data-ovtip-go]');
            if (go && current) {
                e.preventDefault(); e.stopPropagation();
                const target = current;
                hide();
                // Replay the trigger's own behaviour: its click handler, then its href.
                if (typeof target.click === 'function') target.click();
            }
        }, true);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
        window.addEventListener('scroll', () => { if (current && isTouch()) hide(); }, { passive: true });
        window.addEventListener('resize', hide, { passive: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
    window.OpenVibeTooltip = { show, hide, ensure };
})();
