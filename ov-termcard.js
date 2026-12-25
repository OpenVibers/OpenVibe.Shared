/* openvibe-shared/ov-termcard.js — the hover/focus card for the network's term links (plan-link-graph-1218 piece 1).
 *
 * A link the shared linker draws (<a class="ov-term" href="…" data-ov-tip="Term label" data-ov-tip-sub="one line">)
 * gets a card: the term's name, its one line, the site chip, Read more (the term's page) and Ask Vibe about this.
 * The navbar loads this lazily where a.ov-term is on the page (ON_MARKUP), or a page can call OVTermcard.scan(root).
 * Mouse hover and keyboard focus show it; a finger holds the link for a moment (a normal tap follows the link).
 * Escape closes; Tab moves from the link into its two actions. Text only; links are https or this site's own.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-termcard.css': '323c4e04d0b8' };
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const doc = typeof document !== 'undefined' ? document : null;
    const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

    let styleReady = false;
    function styleApplied() {
        if (!state.open || !state.anchor || !state.card) return;
        state.card.style.visibility = '';
        place(state.anchor);
    }
    function watchStyle(l, peers, wait) {
        if (!l || l.__ovTermcardWatched) return l;
        l.__ovTermcardWatched = true;
        const group = [l].concat(peers || []);
        const done = () => {
            for (const x of group) x.__ovStyleReady = true;
            styleReady = true;
            styleApplied();
        };
        if (l.sheet && !wait) { l.__ovStyleReady = true; styleReady = true; return l; }
        for (const x of group) {
            x.addEventListener('load', done, { once: true });
            x.addEventListener('error', done, { once: true });
        }
        return l;
    }
    function ownLink(d, file, rev, id) {
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }
    /** Do the card's styles apply (the sheet fixes it to the viewport)? null when there is no style engine to ask. */
    function cssApplies(card) {
        try {
            const cs = card && root.getComputedStyle ? root.getComputedStyle(card) : null;
            return cs ? cs.position === 'fixed' : null;
        } catch { return null; }
    }
    function cssLink(d, file, rev, card) {
        if (!d) return null;
        const have = d.getElementById('ov-termcard-css');
        if (!have) return watchStyle(ownLink(d, file, rev, 'ov-termcard-css'));
        if (have.__ovTermcardWatched) return have;
        if (have.sheet && cssApplies(card) !== false) return watchStyle(have);
        // A link the page put there that has no sheet yet, or one that failed before this script ran (its error event is
        // gone and its sheet, if any, is empty): nothing would ever say "ready" and the card would stay hidden or
        // unstyled. Ask for our own copy beside this script too; whichever loads or fails first ends the wait.
        return watchStyle(have, [ownLink(d, file, rev, 'ov-termcard-css-own')], true);
    }

    function baseOf(d) {
        if (!d) return undefined;
        if (d.baseURI && d.baseURI !== 'about:blank') return d.baseURI;
        return (root.location && root.location.href) || undefined;
    }

    function safeUrl(raw, base) {
        try {
            const u = new URL(String(raw || ''), base || undefined);
            if (u.protocol === 'https:') return u.href;
            if (u.protocol !== 'http:') return null;
            const here = base ? new URL(base) : null;
            return here && u.origin === here.origin ? u.href : null;
        } catch { return null; }
    }

    /** The site chip: openvibe.live → OpenVibe.Live; another host stays its hostname. */
    function siteOf(href) {
        try {
            const h = new URL(String(href)).hostname.toLowerCase().replace(/^www\./, '');
            const m = /(?:^|\.)(openvibe\.([a-z]+))$/.exec(h);
            if (m) return 'OpenVibe.' + m[2].charAt(0).toUpperCase() + m[2].slice(1);
            return h;
        } catch { return ''; }
    }

    function vibeUrl(label) {
        return 'https://openvibe.chat/vibe?ask=' + encodeURIComponent(`${String(label || '').trim()} on OpenVibe`);
    }

    /** What a term link names: { id, label, summary, url, site } or null when its address is unsafe. */
    function termOf(anchor, base) {
        if (!anchor || !anchor.getAttribute) return null;
        const url = safeUrl(anchor.getAttribute('href'), base || (doc ? baseOf(doc) : undefined));
        if (!url) return null;
        const label = clean(anchor.getAttribute('data-ov-term-name') || anchor.getAttribute('data-ov-tip') || anchor.textContent, 120);
        if (!label) return null;
        const summary = clean(anchor.getAttribute('data-ov-term-line') || anchor.getAttribute('data-ov-tip-sub'), 220);
        return { id: clean(anchor.getAttribute('data-ov-term'), 80), label, summary, url, site: siteOf(url) };
    }

    /** Take over one term link: its tooltip words move to the card's own attributes so ov-tip never races the card. */
    function enhance(anchor) {
        if (!anchor || !anchor.getAttribute || anchor.__ovTermcard) return false;
        if (!anchor.hasAttribute('data-ov-tip') && !anchor.hasAttribute('data-ov-tip-sub') && !anchor.hasAttribute('data-ov-term-name')) return false;
        if (anchor.hasAttribute('data-ov-tip')) {
            if (!anchor.hasAttribute('data-ov-term-name')) anchor.setAttribute('data-ov-term-name', anchor.getAttribute('data-ov-tip'));
            anchor.removeAttribute('data-ov-tip');
        }
        if (anchor.hasAttribute('data-ov-tip-sub')) {
            if (!anchor.hasAttribute('data-ov-term-line')) anchor.setAttribute('data-ov-term-line', anchor.getAttribute('data-ov-tip-sub'));
            anchor.removeAttribute('data-ov-tip-sub');
        }
        anchor.__ovTermcard = true;
        anchor.setAttribute('aria-haspopup', 'dialog');
        anchor.setAttribute('aria-expanded', 'false');
        return true;
    }

    const state = { anchor: null, term: null, card: null, parts: null, showTimer: 0, hideTimer: 0, holdTimer: 0, holdStart: null, suppressClick: null, skipFocus: null, open: false, touchAt: 0 };

    function ensureCard() {
        if (!doc || !doc.body) return null;
        if (state.card && state.card.isConnected) return state.card;
        const card = doc.createElement('div');
        card.id = 'ov-termcard';
        card.className = 'ovtc';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'false');
        card.hidden = true;
        const head = doc.createElement('div'); head.className = 'ovtc-head';
        const name = doc.createElement('b'); name.className = 'ovtc-name';
        const site = doc.createElement('span'); site.className = 'ovtc-site';
        head.append(name, site);
        const line = doc.createElement('p'); line.className = 'ovtc-line';
        const acts = doc.createElement('div'); acts.className = 'ovtc-acts';
        const more = doc.createElement('a'); more.className = 'ovtc-link ovtc-more'; more.textContent = 'Read more';
        const ask = doc.createElement('a'); ask.className = 'ovtc-link ovtc-ask'; ask.textContent = 'Ask Vibe about this';
        acts.append(more, ask);
        card.append(head, line, acts);
        doc.body.appendChild(card);
        state.card = card;
        state.parts = { card, name, site, line, more, ask };
        return card;
    }

    function fill(term) {
        const p = state.parts;
        if (!p) return;
        p.card.setAttribute('aria-label', `About ${term.label}`);
        p.name.textContent = term.label;
        p.site.textContent = term.site || '';
        p.site.hidden = !term.site;
        p.line.textContent = term.summary || '';
        p.line.hidden = !term.summary;
        p.more.href = term.url;
        p.more.rel = 'noopener';
        p.ask.href = vibeUrl(term.label);
        p.ask.rel = 'noopener';
    }

    function place(anchor) {
        const card = state.card;
        if (!card || !anchor || typeof anchor.getBoundingClientRect !== 'function') return;
        const r = anchor.getBoundingClientRect();
        if (!r || typeof r.top !== 'number') return;
        const view = root.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
        const vh = root.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0;
        if (!view || !vh) return;
        card.style.left = '0px'; card.style.top = '0px';
        const w = card.offsetWidth || 280, hgt = card.offsetHeight || 150, gap = 10;
        const above = r.bottom + gap + hgt > vh - 8 && r.top - gap - hgt >= 8;
        const cx = r.left + r.width / 2;
        const left = Math.max(8, Math.min(view - w - 8, cx - w / 2));
        let top = above ? r.top - gap - hgt : r.bottom + gap;
        if (top + hgt > vh - 8) top = vh - 8 - hgt;
        if (top < 8) top = 8;
        card.classList.toggle('is-above', above);
        card.style.left = `${Math.round(left)}px`;
        card.style.top = `${Math.round(top)}px`;
        card.style.setProperty('--ovtc-ax', `${Math.round(Math.max(12, Math.min(w - 12, cx - left)))}px`);
    }

    function show(anchor, term) {
        if (!doc || !anchor) return null;
        enhance(anchor);
        const base = baseOf(doc);
        const t = term || termOf(anchor, base);
        if (!t) return null;
        const card = ensureCard();
        if (!card) return null;
        const link = cssLink(doc, 'ov-termcard.css', CSS_REV['ov-termcard.css'], card);
        styleReady = !!(link && link.__ovStyleReady);
        fill(t);
        if (state.anchor && state.anchor !== anchor) {
            try { state.anchor.setAttribute('aria-expanded', 'false'); } catch { /* an old node */ }
        }
        state.anchor = anchor;
        state.term = t;
        state.open = true;
        anchor.setAttribute('aria-expanded', 'true');
        card.hidden = false;
        card.classList.add('is-on');
        if (styleReady) {
            card.style.visibility = '';
            place(anchor);
        } else {
            // A cold stylesheet has no box sizes or fixed positioning yet; wait for it before placing the card so
            // its actions cannot land below the viewport.
            card.style.visibility = 'hidden';
        }
        return card;
    }

    function hide() {
        clearTimeout(state.showTimer); state.showTimer = 0;
        clearTimeout(state.hideTimer); state.hideTimer = 0;
        state.open = false;
        state.term = null;
        if (state.anchor) {
            try { state.anchor.setAttribute('aria-expanded', 'false'); } catch { /* an old node */ }
            state.anchor = null;
        }
        if (state.card) { state.card.classList.remove('is-on'); state.card.hidden = true; }
    }

    function scan(scope) {
        if (!doc) return 0;
        const node = scope || doc;
        const list = node.querySelectorAll ? node.querySelectorAll('a.ov-term') : [];
        let n = 0;
        for (const a of list) if (enhance(a)) n++;
        return n;
    }

    /** An element that can really receive keyboard focus here: rendered (not inside a display:none/visibility:hidden ancestor). */
    function focusable(el) {
        if (!el || el.hidden || el.disabled || (typeof el.tabIndex === 'number' && el.tabIndex < 0)) return false;
        if (el.closest && el.closest('[hidden], [inert]')) return false;
        try {
            const cs = root.getComputedStyle ? root.getComputedStyle(el) : null;
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse')) return false;
            if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
        } catch { /* no style engine */ }
        return true;
    }

    function bindDoc() {
        if (!doc || !doc.addEventListener || doc.__ovTermcardBound) return;
        doc.__ovTermcardBound = true;
        const anchorFrom = (target) => (target && typeof target.closest === 'function' ? target.closest('a.ov-term') : null);
        const inCard = (target) => !!(state.card && target && (target === state.card || (typeof state.card.contains === 'function' && state.card.contains(target))));
        const cancelHold = () => { if (state.holdTimer) { clearTimeout(state.holdTimer); state.holdTimer = 0; } state.holdStart = null; };
        const clearHide = () => { clearTimeout(state.hideTimer); state.hideTimer = 0; };
        const focusOwned = () => {
            const active = doc.activeElement;
            return !!(active && state.anchor && (active === state.anchor || inCard(active)));
        };
        const nextPageFocus = (owner, backward) => {
            if (!owner || !doc.querySelectorAll) return null;
            const list = Array.from(doc.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')).filter((el) => {
                if (!el || el === owner || el === state.anchor || inCard(el)) return false;
                return focusable(el);
            });
            if (typeof owner.compareDocumentPosition !== 'function') return null;
            const after = list.filter((el) => owner.compareDocumentPosition(el) & 4);
            const before = list.filter((el) => owner.compareDocumentPosition(el) & 2);
            return backward ? before[before.length - 1] || null : after[0] || null;
        };
        const cardActionsReady = () => !!(state.open && state.card && state.parts
            && !state.card.hidden && state.card.style.visibility !== 'hidden'
            && focusable(state.parts.more) && focusable(state.parts.ask));
        const scheduleShow = (anchor) => {
            clearHide();
            clearTimeout(state.showTimer);
            if (state.open && state.anchor === anchor) return;
            // Keyboard focus owns the open card: hovering another term must not retarget the focused link/card.
            if (state.open && focusOwned()) return;
            state.showTimer = setTimeout(() => {
                state.showTimer = 0;
                if (!anchor.isConnected) return;
                if (state.open && focusOwned() && state.anchor !== anchor) return;
                show(anchor);
            }, 160);
        };
        const scheduleHide = () => {
            clearTimeout(state.showTimer); state.showTimer = 0;
            clearHide();
            state.hideTimer = setTimeout(() => {
                state.hideTimer = 0;
                const active = doc.activeElement;
                if (active && (active === state.anchor || inCard(active))) return;
                hide();
            }, 140);
        };

        doc.addEventListener('pointerover', (e) => {
            const anchor = anchorFrom(e.target);
            if (anchor) {
                enhance(anchor);
                if (!e.pointerType || e.pointerType === 'mouse') scheduleShow(anchor);
                return;
            }
            if (inCard(e.target)) { clearHide(); return; }
            if (state.open) scheduleHide();
        }, true);
        doc.addEventListener('pointerout', (e) => {
            const anchor = anchorFrom(e.target);
            if (anchor) {
                const to = e.relatedTarget;
                if (to && (anchor.contains(to) || inCard(to))) return;
                scheduleHide();
                return;
            }
            if (inCard(e.target)) {
                const to = e.relatedTarget;
                if (to && (inCard(to) || anchorFrom(to))) return;
                scheduleHide();
            }
        }, true);
        doc.addEventListener('focusin', (e) => {
            if (Date.now() - state.touchAt < 700) return;
            const anchor = anchorFrom(e.target);
            if (anchor) {
                if (state.skipFocus === anchor) { state.skipFocus = null; return; }
                clearTimeout(state.showTimer); state.showTimer = 0;
                enhance(anchor); show(anchor); return;
            }
            if (inCard(e.target)) { clearHide(); return; }
            if (state.open) scheduleHide();
        });
        doc.addEventListener('focusout', (e) => {
            if (!anchorFrom(e.target) && !inCard(e.target)) return;
            const to = e.relatedTarget;
            if (to && (anchorFrom(to) || inCard(to))) return;
            scheduleHide();
        });
        doc.addEventListener('keydown', (e) => {
            if (!state.open) return;
            if (e.key === 'Escape') {
                const owner = state.anchor;
                const fromCard = inCard(e.target);
                const owned = focusOwned();
                hide();
                if (fromCard && owner && typeof owner.focus === 'function') {
                    state.skipFocus = owner;
                    try { owner.focus({ preventScroll: true }); } catch { owner.focus(); }
                }
                // Only a key that was meant for the term or the card is taken: with focus elsewhere (a card a mouse
                // opened) the page's own Escape handlers still see it unprevented.
                if (owned) e.preventDefault();
                return;
            }
            const active = doc.activeElement;
            const parts = state.parts;
            if (e.key === 'Tab' && state.card && parts && (active === parts.more || active === parts.ask || cardActionsReady())) {
                const owner = state.anchor;
                if (!e.shiftKey && active === owner) {
                    if (cardActionsReady()) { e.preventDefault(); parts.more.focus(); }
                    return;
                }
                if (!e.shiftKey && active === parts.more) {
                    e.preventDefault(); parts.ask.focus(); return;
                }
                if (e.shiftKey && active === parts.more && owner) {
                    e.preventDefault(); owner.focus(); return;
                }
                if (e.shiftKey && active === parts.ask) {
                    e.preventDefault(); parts.more.focus(); return;
                }
                if (!e.shiftKey && active === parts.ask) {
                    const next = nextPageFocus(owner, false);
                    if (next) { e.preventDefault(); next.focus(); }
                }
            }
        });
        doc.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse') { clearHide(); return; }
            state.touchAt = Date.now();
            state.suppressClick = null;   // a new touch starts clean: a canceled hold must not swallow this tap
            const anchor = anchorFrom(e.target);
            if (!anchor) {
                if (!inCard(e.target) && state.open) scheduleHide();
                return;
            }
            enhance(anchor);
            cancelHold();
            state.holdStart = { x: Number(e.clientX) || 0, y: Number(e.clientY) || 0, anchor };
            state.holdTimer = setTimeout(() => {
                state.holdTimer = 0;
                state.holdStart = null;
                state.suppressClick = anchor;
                show(anchor);
                try { if (root.navigator && typeof root.navigator.vibrate === 'function') root.navigator.vibrate(8); } catch { /* no haptics */ }
            }, 480);
        }, true);
        doc.addEventListener('pointermove', (e) => {
            const s = state.holdStart;
            if (!s) return;
            if (Math.abs((Number(e.clientX) || 0) - s.x) > 8 || Math.abs((Number(e.clientY) || 0) - s.y) > 8) cancelHold();
        }, true);
        doc.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') cancelHold(); }, true);
        doc.addEventListener('pointercancel', () => { cancelHold(); state.suppressClick = null; }, true);
        doc.addEventListener('click', (e) => {
            const anchor = anchorFrom(e.target);
            if (anchor && state.suppressClick === anchor) {
                state.suppressClick = null;
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (state.suppressClick) state.suppressClick = null;
            if (!anchor && !inCard(e.target) && state.open) hide();
            else if (anchor && state.open && state.anchor === anchor) hide();
        }, true);
        // A card the keyboard owns (focus on its term or inside it) follows its term while the page scrolls or resizes:
        // focusing a link below the fold scrolls the page, and closing then would leave Tab with no card to enter.
        // A card opened by the mouse or a finger closes, as before.
        const dismiss = () => {
            if (!state.open) return;
            if (focusOwned()) place(state.anchor);
            else hide();
        };
        if (root.addEventListener) {
            root.addEventListener('scroll', dismiss, { passive: true, capture: true });
            root.addEventListener('resize', dismiss, { passive: true });
        }
    }

    function boot() {
        bindDoc();
        scan(doc);
        if (doc && doc.body && typeof root.MutationObserver === 'function') {
            const mo = new root.MutationObserver((muts) => {
                for (const m of muts) {
                    for (const n of m.addedNodes || []) {
                        if (!n || n.nodeType !== 1) continue;
                        if (n.matches && n.matches('a.ov-term')) enhance(n);
                        if (n.querySelectorAll) for (const a of n.querySelectorAll('a.ov-term')) enhance(a);
                    }
                }
            });
            mo.observe(doc.body, { childList: true, subtree: true });
        }
    }

    root.OVTermcard = { scan, show, hide, termOf, enhance, siteOf, vibeUrl };
    if (typeof module === 'object' && module && module.exports) module.exports = root.OVTermcard;
    if (doc) {
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
        else boot();
    }
})(typeof window !== 'undefined' ? window : globalThis);
