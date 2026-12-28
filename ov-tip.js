/*
 * openvibe-shared/ov-tip.js — the network's one small tooltip (the owner, 2026-11-10, on the bar's Sign In button:
 * "Doesn't need the label really, and could have a tooltip … that looks really nice and custom animations"; and on the
 * footer's count: "if you put your mouse over it, it says 'last 30 minutes' … little tidbits, extra info").
 *
 *   <button aria-label="Sign in" data-ov-tip="Sign in" data-ov-tip-sub="Chat, follow, keep your things">…</button>
 *
 * Anything with data-ov-tip gets it: a small card that grows out of the thing it names, under it (above when there is
 * no room), kept on the screen, with an optional quiet second line. It shows for a mouse after a short rest and for
 * the keyboard's focus at once; a press, a scroll, Escape or leaving hides it. A finger never sees it (a touch goes
 * straight to the action), so nothing may be said ONLY in a tooltip: the element keeps its own name (aria-label or
 * text). Moving from one to the next within a moment shows the next at once. Calm fades; Off does not move.
 *
 *   OVTip.show(el)   OVTip.hide()
 *   OVTip.refresh(selector) updates only an already-open matching tooltip, without another hover.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-tip.css': 'aa55cc4c4a07' };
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

    if (typeof document === 'undefined' || root.OVTip) return;
    let tip = null, on = null, timer = 0, warmUntil = 0;
    const rich = new WeakMap();

    function style() {
        const l = cssLink('ov-tip-style', 'ov-tip.css', CSS_REV['ov-tip.css']);
        // The first one of a page is measured before it is dressed (a box as wide as the page): it takes its place again once its look is here.
        if (l && !l.sheet && !l.__ovTip && l.addEventListener) { l.__ovTip = 1; l.addEventListener('load', () => { if (on && tip && on.isConnected) place(on); }, { once: true }); }
    }

    function place(el) {
        const r = el.getBoundingClientRect(), vw = root.innerWidth, vh = root.innerHeight;
        // Measured from the corner: a fixed box takes its width from the room to its right, and where the last one stood
        // (near the right edge) there is little.
        tip.style.left = '0px'; tip.style.top = '0px';
        const w = tip.offsetWidth, h = tip.offsetHeight, gap = 9;
        const above = r.bottom + gap + h > vh - 8 && r.top - gap - h >= 8;
        const cx = r.left + r.width / 2;
        const left = Math.max(8, Math.min(vw - w - 8, cx - w / 2));
        const top = above ? r.top - gap - h : r.bottom + gap;
        const ax = Math.max(12, Math.min(w - 12, cx - left));
        tip.classList.toggle('is-above', above);
        tip.style.left = `${Math.round(left)}px`; tip.style.top = `${Math.round(top)}px`;
        tip.style.setProperty('--ovtip-ax', `${Math.round(ax)}px`); tip.style.setProperty('--ovtip-ox', `${Math.round(ax)}px`);
        tip.style.setProperty('--ovtip-oy', above ? '100%' : '0'); tip.style.setProperty('--ovtip-from', above ? '5px' : '-5px');
    }

    function show(el) {
        if (!el || !el.getAttribute) return;
        const text = el.getAttribute('data-ov-tip');
        if (!text || el.getAttribute('aria-expanded') === 'true') return;
        style();
        if (!tip) { tip = document.createElement('div'); tip.className = 'ovtip'; tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip); }
        tip.classList.remove('is-on');
        content(text, el.getAttribute('data-ov-tip-sub'), el);
        on = el;
        place(el);
        // The next frame, so the card is seen to grow out of what it names.
        (root.requestAnimationFrame || setTimeout)(() => { if (on === el && tip) tip.classList.add('is-on'); });
    }

    function content(text, sub, el) {
        tip.textContent = text;
        const draw = rich.get(el);
        tip.classList.toggle('ovtip-preview', !!draw);
        // A rich drawing that throws leaves the plain tip (its text and second line), never an empty or a stale card.
        if (draw) {
            try { tip.textContent = ''; draw(tip); return; } catch (err) {
                tip.classList.remove('ovtip-preview'); tip.textContent = text;
                if (typeof root.reportError === 'function') root.reportError(err);
            }
        }
        if (sub) { const s = document.createElement('span'); s.className = 'ovtip-sub'; s.textContent = sub; tip.appendChild(s); }
    }

    function refresh(selector) {
        if (!on || !tip || !on.matches(selector)) return;
        const text = on.getAttribute('data-ov-tip');
        if (!on.isConnected || !text || on.getAttribute('aria-expanded') === 'true') return hide();
        const sub = on.getAttribute('data-ov-tip-sub') || '';
        if (!rich.has(on) && tip.firstChild?.nodeValue === text && (tip.querySelector('.ovtip-sub')?.textContent || '') === sub) return;
        content(text, sub, on);
        place(on);
    }

    function hide() {
        clearTimeout(timer); timer = 0;
        if (on) warmUntil = Date.now() + 500;
        on = null;
        if (tip) tip.classList.remove('is-on');
    }

    const named = (t) => (t && t.closest ? t.closest('[data-ov-tip]') : null);
    document.addEventListener('pointerover', (e) => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const el = named(e.target);
        if (!el || el === on) return;
        clearTimeout(timer);
        if (Date.now() < warmUntil) show(el); else timer = setTimeout(() => show(el), 320);
    }, true);
    document.addEventListener('pointerout', (e) => { const el = named(e.target); if (el && !el.contains(e.relatedTarget)) hide(); }, true);
    document.addEventListener('focusin', (e) => { const el = named(e.target); if (el && el.matches && el.matches(':focus-visible')) show(el); });
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    root.addEventListener('scroll', hide, { passive: true, capture: true });
    root.addEventListener('resize', hide, { passive: true });

    // A rich caller supplies DOM nodes inside this same tooltip. It remains mouse/focus only.
    function register(el, draw) {
        if (!el || typeof draw !== 'function') return;
        rich.set(el, draw);
        if (on === el) refresh('[data-ov-tip]');
    }
    root.OVTip = { show, hide, refresh, register };
    // Fetched by the first pointer over the bar: what that pointer is resting on gets its tooltip.
    try { const now = document.querySelector('[data-ov-tip]:hover'); if (now) timer = setTimeout(() => show(now), 240); } catch { /* an old engine without :hover here */ }
}(typeof window !== 'undefined' ? window : globalThis));
