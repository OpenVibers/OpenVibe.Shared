/* openvibe-shared/ov-tv.js — TV mode (plan 178): lean-back use on a TV or kiosk screen driven by a remote, for every site.
   Off by default twice over: a site turns it on with OpenVibeNavbar.init({ tv: true }), and then a browser opts in with
   ?tv=1 (remembered in that browser; ?tv=0 ends it). Only then does navbar.js load this file, so phones and desktops
   load and show nothing new.
   The arrow keys move focus to the nearest control in that direction, Enter presses it (the browser's own; TV mode's
   for a checkbox, a radio or a custom role="button", never a disabled one), and a TV remote's Back button closes the
   open dialog, sheet or menu (focus goes back to what opened it), else leaves full screen, else goes back a page. A
   field keeps the arrows it uses (a text field's caret, a slider's own axis) and lets go of the rest, and Back in a
   field lets go of it, so the remote is never stuck in one. The look (larger text, a clear focus ring) is
   ov-tv.css beside this file, every rule scoped to :root.ov-tv.

   OVTv.sync() → true|false  reads ?tv=1 / ?tv=0 / the stored choice and sets :root.ov-tv (also run on Back and on an
                             in-app move, so a ?tv=0 link ends it without a reload)
   OVTv.pick(fromRect, [{ rect, item }], 'left'|'right'|'up'|'down') → the nearest item that way, or null */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else if (!root.OVTv) { root.OVTv = api; api.boot(root); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const CSS_REV = { 'ov-tv.css': 'eafdf5956e74' };
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const STORE = 'ov_tv';
    const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    // LG webOS (461) and Samsung Tizen (10009) send the remote's Back button with these codes; others name it GoBack.
    const BACK_CODES = [461, 10009];
    // Anything focusable; navigable() then drops the disabled ones and those taken out of the Tab order (tabindex -1).
    const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"], '
        + 'audio[controls], video[controls]';
    // Inputs whose arrows mean nothing to them (a radio's would cycle its group with no way out: Enter checks it here).
    const ARROW_FREE_INPUTS = /^(checkbox|radio|button|submit|reset|image|color|file)$/;
    // Inputs with a caret: an arrow at the caret's end of the text, or up and down on one line, leaves them.
    const CARET_INPUTS = /^(text|search|url|tel|email|password)$/;

    const vertical = (el) => (el.getAttribute && (el.getAttribute('aria-orientation') === 'vertical' || el.getAttribute('orient') === 'vertical'));

    // Elements the browser draws as their own lines: a line in an editable ends at their edges (Chrome's editing makes a
    // <div> per line). By tag, so a copied fragment (the text before the caret) reads the same as the live element.
    const BLOCKS = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DETAILS|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|TR|UL)$/;

    /**
     * An editable's text as the lines it shows, joined by '\n': a <br> ends a line, so does a block's edge, and a newline
     * in the text where white-space keeps it (`pre`). With `open` the last line break is kept, for the text before a
     * caret that sits at the start of a new line. textContent has none of these breaks, so every editable read as one
     * line and up or down left it from any line.
     */
    function linesOf(node, pre, open) {
        let out = '', line = false;
        const end = () => { out += '\n'; line = false; };
        const close = () => { if (line) end(); };
        (function walk(n) {
            for (let c = n.firstChild; c; c = c.nextSibling) {
                if (c.nodeType === 3) {
                    const parts = String(c.nodeValue || '').split('\n');
                    parts.forEach((p, i) => {
                        if (i) { if (pre) end(); else if (line) out += ' '; }
                        if (pre ? p : p.trim()) { out += p; line = true; }
                    });
                } else if (c.nodeType === 1 || c.nodeType === 11) {
                    const tag = String(c.tagName || '').toUpperCase();
                    if (tag === 'BR') { line = true; end(); continue; }
                    const block = BLOCKS.test(tag);
                    if (block) close();
                    walk(c);
                    if (block) close();
                }
            }
        })(node);
        return open ? out : out.replace(/\n$/, '');
    }

    /** Where the caret is in a text field or editable element: { at, len, text } with nothing selected, else null. */
    function caretOf(el) {
        if (el.isContentEditable) {
            const doc = el.ownerDocument, home = el.getRootNode ? el.getRootNode() : doc;
            // A selection inside a shadow root is read from that root where the browser offers it (Chrome).
            const sel = (home && home !== doc && typeof home.getSelection === 'function' ? home.getSelection() : null) || (doc && doc.getSelection && doc.getSelection());
            let pre = false;
            try { pre = /^(pre|break-spaces)/.test(doc.defaultView.getComputedStyle(el).whiteSpace); } catch { /* no layout: normal */ }
            const text = linesOf(el, pre, false), len = text.length;
            if (!sel || !sel.rangeCount) return len ? null : { at: 0, len: 0, text: '' };
            const r = sel.getRangeAt(0);
            if (!r.collapsed || !el.contains(r.startContainer)) return null;
            const before = r.cloneRange(); before.selectNodeContents(el); before.setEnd(r.startContainer, r.startOffset);
            return { at: Math.min(len, linesOf(before.cloneContents(), pre, true).length), len, text };
        }
        const text = String(el.value || '');
        let s = null, e = null;
        try { s = el.selectionStart; e = el.selectionEnd; } catch { /* email and number have no caret API */ }
        if (typeof s !== 'number' || typeof e !== 'number') return text ? null : { at: 0, len: 0, text };
        return s === e ? { at: s, len: text.length, text } : null;
    }

    /** True when the caret can go no further that way, so the arrow leaves the field instead of moving the caret. */
    function caretAtEdge(el, dir, multiline) {
        // One line: up and down have nowhere to go, whatever is selected and whether or not the field reports its caret
        // (an email field never does), so no single-line field keeps all four arrows.
        if (!multiline && (dir === 'up' || dir === 'down')) return true;
        const c = caretOf(el);
        if (!c) return !String(el.value || el.textContent || '');   // a selection, or no caret API: keep it unless empty
        if (dir === 'left') return c.at === 0;
        if (dir === 'right') return c.at === c.len;
        // At the very start the caret is on the first line, whatever follows (lastIndexOf from -1 still looks at
        // position 0, so a text that began with an empty line kept up there, and the remote could only leave with Back).
        if (dir === 'up') return c.at === 0 || c.text.lastIndexOf('\n', c.at - 1) === -1;
        return c.text.indexOf('\n', c.at) === -1;
    }

    /**
     * True when the focused element uses this arrow itself, so TV mode leaves it alone; false when the arrow moves focus.
     * Nothing keeps every arrow: a text field lets go at the caret's edge, a slider keeps only its own axis, a number
     * keeps up and down, a closed select lets the remote's Enter open its list. Back lets go of the rest.
     */
    function keepsArrow(el, dir) {
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toUpperCase(), across = dir === 'left' || dir === 'right';
        const role = (el.getAttribute && el.getAttribute('role')) || '';
        if (tag === 'TEXTAREA') return !caretAtEdge(el, dir, true);
        if (tag === 'SELECT') return (el.multiple || el.size > 1) && !across;
        if (tag === 'VIDEO' || tag === 'AUDIO') return !!el.controls && across;
        if (tag === 'INPUT') {
            const type = String(el.type || 'text').toLowerCase();
            if (ARROW_FREE_INPUTS.test(type)) return false;
            if (type === 'range') return vertical(el) ? !across : across;
            if (role === 'combobox' && el.getAttribute('aria-expanded') === 'true' && !across) return true;
            // Up and down step the number; left and right leave (a number field has no caret API to ask where the caret is).
            if (type === 'number') return !across;
            if (CARET_INPUTS.test(type)) return !caretAtEdge(el, dir, false);
            return true;   // date, time and the like step their parts with every arrow: Back lets go
        }
        if (el.isContentEditable) return !caretAtEdge(el, dir, true);
        if (role === 'slider') return vertical(el) ? !across : across;
        if (role === 'spinbutton') return !across;
        if (role === 'combobox') return el.getAttribute('aria-expanded') === 'true' && !across;
        return false;
    }

    /** True when the focused element keeps any arrow at all: Back then lets go of it instead of leaving the page. */
    function isEditor(el) {
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toUpperCase();
        if (tag === 'TEXTAREA' || el.isContentEditable) return true;
        if (tag === 'INPUT') return !ARROW_FREE_INPUTS.test(String(el.type || 'text').toLowerCase());
        return ['left', 'right', 'up', 'down'].some((d) => keepsArrow(el, d));
    }

    /** True for a TV remote's Back button (not the browser's own BrowserBack, which the browser already handles). */
    const isBackKey = (e) => !!e && (e.key === 'GoBack' || BACK_CODES.includes(e.keyCode));

    const gap = (a1, a2, b1, b2) => Math.max(0, a1 - b2, b1 - a2);
    const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

    /**
     * The nearest candidate in direction `dir` from the rect `from` ({ left, top, right, bottom }), or null. A candidate
     * counts when its centre lies beyond `from`'s centre that way; the score is the distance along that way plus twice
     * the sideways gap (so the control straight ahead beats a nearer one off to the side), the sideways centre offset
     * breaking ties.
     */
    function pick(from, cands, dir) {
        const fcx = (from.left + from.right) / 2, fcy = (from.top + from.bottom) / 2;
        let best = null, bestScore = Infinity;
        for (const c of cands) {
            const r = c.rect, cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
            let beyond, along, side, cross, shared, size;
            if (dir === 'right' || dir === 'left') {
                beyond = dir === 'right' ? cx > fcx && r.right > from.right : cx < fcx && r.left < from.left;
                along = dir === 'right' ? r.left - from.right : from.left - r.right;
                side = gap(r.top, r.bottom, from.top, from.bottom);
                cross = Math.abs(cy - fcy);
                shared = overlap(r.left, r.right, from.left, from.right);
                size = Math.min(r.right - r.left, from.right - from.left);
            } else {
                beyond = dir === 'down' ? cy > fcy && r.bottom > from.bottom : cy < fcy && r.top < from.top;
                along = dir === 'down' ? r.top - from.bottom : from.top - r.bottom;
                side = gap(r.left, r.right, from.left, from.right);
                cross = Math.abs(cx - fcx);
                shared = overlap(r.top, r.bottom, from.top, from.bottom);
                size = Math.min(r.bottom - r.top, from.bottom - from.top);
            }
            // Mostly level with `from` is beside it, not beyond: a tile its focus look lifts a pixel put its own row
            // "below" it (Down went sideways for ever), and a resize grip as tall as the chat was "above" the chat box.
            if (!beyond || shared * 2 > size) continue;
            const score = Math.max(0, along) + 2 * side + cross / 20;
            if (score < bestScore) { bestScore = score; best = c.item; }
        }
        return best;
    }

    // With nothing focused yet, any arrow starts from the top-left corner of the screen and goes down into it.
    const START = { left: 0, right: 0, top: -1, bottom: -1 };

    /** A control the remote can land on: shown, enabled, and in the Tab order (not tabindex -1, which is for script). */
    function navigable(el, win) {
        if (el.matches && el.matches(':disabled')) return false;            // also every control in a disabled fieldset
        if (el.getAttribute('aria-disabled') === 'true') return false;
        const ti = el.getAttribute('tabindex');
        if (ti !== null && parseInt(ti, 10) < 0) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        if (el.closest('[inert], [aria-hidden="true"]')) return false;
        // A closed <details> still lays out its content (Chrome gives it a box) but nothing in it takes focus: a More
        // menu took every Down and nothing moved. Its own summary stays.
        const shut = el.closest('details:not([open])');
        if (shut && !(String(el.tagName).toUpperCase() === 'SUMMARY' && el.parentElement === shut)) return false;
        if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return false;
        return win.getComputedStyle(el).visibility !== 'hidden';
    }

    // A <dialog> holds focus only when it is modal (showModal()); one opened with show() or the open attribute is part
    // of the page, as it is for Tab. A browser without :modal treats every open dialog as modal.
    function modal(d) {
        if (String(d.tagName || '').toUpperCase() !== 'DIALOG') return true;
        try { return d.matches(':modal'); } catch { return true; }
    }

    // An open modal dialog keeps focus inside it, as Tab does. With several open, the one that holds focus is the top one
    // (the browser makes those under it inert); the last in the page is only a guess, since a dialog opened later sits
    // on top wherever it is in the page. Guessing first put the remote in an inert dialog under the top one, where
    // every arrow went nowhere.
    // The player in full screen holds the remote too: the page lies hidden behind it, and the arrows went to the chat
    // and links there, out of sight. A layer counts over it when it is inside it or a modal in the top layer. A browser
    // without :modal (an older TV's) has every open <dialog> taken as modal (modal()), so over the player too: taking
    // that error as "behind" sent the arrows from a confirm dialog to the player under it, which the dialog makes inert.
    function scopeOf(doc, active) {
        const fs = fullscreenOf(doc);
        const isDialog = (d) => String(d.tagName || '').toUpperCase() === 'DIALOG';
        const over = (d) => !fs || fs.contains(d) || (() => { try { return d.matches(':modal'); } catch { return isDialog(d); } })();
        const open = [...doc.querySelectorAll('dialog[open], [aria-modal="true"]')].filter((d) => d.getBoundingClientRect().width > 0 && modal(d) && over(d));
        const holding = active ? open.filter((d) => d === active || (d.contains && d.contains(active))) : [];
        const from = holding.length ? holding : open;
        return from.length ? from[from.length - 1] : fs || doc;
    }

    /** The element shown full screen (the player), or null. */
    const fullscreenOf = (doc) => doc.fullscreenElement || doc.webkitFullscreenElement || null;

    /** Leaves full screen (focus stays on the player's control); a refusal is the browser's to report. */
    function exitFullscreen(doc) {
        const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
        try { const p = exit && exit.call(doc); if (p && p.catch) p.catch(() => {}); } catch { /* already out */ }
    }

    // The element that has focus, inside any open shadow roots: a field in a web component is the shadow root's
    // activeElement, while the document only sees its host.
    function deepActive(el) {
        for (let i = 0; el && el.shadowRoot && el.shadowRoot.activeElement && i < 32; i++) el = el.shadowRoot.activeElement;
        return el;
    }

    // Whether this tab has a page behind it. history.length counts pages ahead too, and a new tab starts at 2 in
    // Chrome, so the Navigation API's answer wins where there is one.
    function canGoBack(win) {
        const nav = win.navigation;
        if (nav && typeof nav.canGoBack === 'boolean') return nav.canGoBack;
        return win.history.length > 1;
    }

    /** The open layer Back closes first: a light-dismiss popover, else the modal that holds the remote. */
    function topDismissable(doc, active) {
        let pops = [];
        try { pops = [...doc.querySelectorAll('[popover]')].filter((p) => p.popover !== 'manual' && p.matches(':popover-open')); } catch { /* no popovers */ }
        if (pops.length) return pops[pops.length - 1];
        const scope = scopeOf(doc, active);
        return scope !== doc && scope !== fullscreenOf(doc) ? scope : null;
    }

    function layerOpen(layer) {
        try { if (layer.hasAttribute && layer.hasAttribute('popover')) return layer.matches(':popover-open'); } catch { /* */ }
        if (String(layer.tagName || '').toUpperCase() === 'DIALOG') return !!layer.open;
        return layer.getBoundingClientRect().width > 0 && !layer.hidden && layer.getAttribute('aria-modal') === 'true';
    }

    // Custom controls a remote's Enter presses with a click, as the browser does for a native button or link (it
    // presses nothing for a <span role="button">, and a remote has no Space bar for a checkbox or a switch).
    const ENTER_ROLES = /^(button|link|checkbox|switch|radio|menuitem|menuitemcheckbox|menuitemradio|tab|option)$/;
    const NATIVE_PRESS = /^(A|AREA|BUTTON|SUMMARY|SELECT|TEXTAREA|INPUT)$/;

    /** True when the control cannot be used now: :disabled (a disabled fieldset too), or aria-disabled on it or above. */
    function isDisabled(el) {
        if (el.matches && el.matches(':disabled')) return true;
        if (el.disabled === true) return true;
        return !!(el.closest && el.closest('[aria-disabled="true"]'));
    }

    /** The control Enter should click here, or null when the browser's own Enter (or nothing) is right. */
    function enterTarget(el) {
        if (!el || !el.tagName) return null;
        const tag = el.tagName.toUpperCase();
        if (tag === 'INPUT') {
            const type = String(el.type || '').toLowerCase();
            return (type === 'checkbox' || type === 'radio') && !isDisabled(el) ? el : null;
        }
        if (NATIVE_PRESS.test(tag) || el.isContentEditable) return null;
        const role = (el.getAttribute && el.getAttribute('role')) || '';
        return ENTER_ROLES.test(role) && !isDisabled(el) ? el : null;
    }

    // Controls and fields: an arrow on one of them leaves it. Anything else focusable (a player's box, a list) is a
    // region, which an arrow goes into when it holds controls.
    const CONTROL_TAGS = /^(A|AREA|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY|AUDIO|VIDEO)$/;
    const isRegion = (el) => !!el && !CONTROL_TAGS.test(String(el.tagName || '').toUpperCase()) && !el.isContentEditable
        && !ENTER_ROLES.test((el.getAttribute && el.getAttribute('role')) || '');

    /** The side of `r` that an arrow going `dir` comes in by, as a line: from there pick() finds the first inside. */
    function entry(r, dir) {
        if (dir === 'down') return { left: r.left, right: r.right, top: r.top - 1, bottom: r.top - 1 };
        if (dir === 'up') return { left: r.left, right: r.right, top: r.bottom + 1, bottom: r.bottom + 1 };
        if (dir === 'right') return { left: r.left - 1, right: r.left - 1, top: r.top, bottom: r.bottom };
        return { left: r.right + 1, right: r.right + 1, top: r.top, bottom: r.bottom };
    }

    // Where focus was before it went into each open layer, to put it back when Back closes that layer.
    const openers = new WeakMap();

    /**
     * Closes the layer as its own Escape would: a popover hides; a <dialog> gets its cancel event (it may refuse) and
     * closes; any other aria-modal one gets an Escape key, which is how its script closes it. Then focus goes back to
     * the control that opened it, when the layer has not already put it somewhere.
     */
    function dismiss(layer, doc, active) {
        const win = doc.defaultView || {};
        const opener = openers.get(layer);
        const tag = String(layer.tagName || '').toUpperCase();
        if (layer.hasAttribute && layer.hasAttribute('popover') && typeof layer.hidePopover === 'function') {
            layer.hidePopover();
        } else if (tag === 'DIALOG' && typeof layer.close === 'function') {
            if (typeof layer.requestClose === 'function') layer.requestClose();
            else if (layer.dispatchEvent(new win.Event('cancel', { cancelable: true }))) layer.close();
        } else {
            (active && layer.contains(active) ? active : layer).dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
        }
        const now = doc.activeElement;
        const lost = !now || now === doc.body || (layer.contains && layer.contains(now) && !layerOpen(layer));
        if (lost && opener && opener.isConnected !== false && typeof opener.focus === 'function') opener.focus({ focusVisible: true });
    }

    /** Remembers `from` (what had focus) as the opener of the layer `to` went into, when it came from outside it. */
    function track(doc, to, from) {
        if (!to || !to.closest || !from || from === doc.body) return;
        const layer = to.closest('dialog, [aria-modal="true"], [popover]');
        if (layer && !(layer.contains && layer.contains(from)) && !openers.has(layer)) openers.set(layer, from);
        // Forget the openers of layers that are closed now, so a reopened one takes its new opener.
        for (const l of doc.querySelectorAll('dialog, [aria-modal="true"], [popover]')) if (l !== layer && !layerOpen(l)) openers.delete(l);
    }

    // The field Back let go of: its arrows move focus until focus moves on or Enter goes back into it.
    let released = null;
    // The layer Back could not close (it refused its cancel, or has no Escape): the next Back goes back a page.
    let refused = null;

    function onKey(e, doc) {
        // ?tv=0 (on load or on an in-app move) removes .ov-tv: the handler stays installed but does nothing.
        if (!doc.documentElement || !doc.documentElement.classList.contains('ov-tv')) return;
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const win = doc.defaultView;
        const active = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        // The field itself, also inside a shadow root (its host is all the document sees): what keeps an arrow and what
        // Back lets go of. Only the host's box takes part in moving between controls.
        const field = deepActive(active);
        if (released && released !== field) released = null;
        if (refused && !layerOpen(refused)) refused = null;
        if (isBackKey(e)) {
            // Back in a field lets go of it (what was typed stays); Back again, or anywhere else, goes back a page.
            if (field && !released && isEditor(field)) { e.preventDefault(); released = field; return; }
            // An open dialog, sheet, menu or popover closes before the page changes, as Escape would close it (going back
            // with it open left the page and whatever was in it). One that will not close does not hold the remote:
            // Back again goes back a page.
            const layer = topDismissable(doc, active);
            if (layer && layer !== refused) {
                e.preventDefault(); released = null;
                dismiss(layer, doc, active);
                refused = layerOpen(layer) ? layer : null;
                return;
            }
            refused = null;
            // The player in full screen: Back leaves full screen and stays on the page. Going back a page left the
            // player full screen over the next page, which hid it: a black screen the remote could not leave.
            if (fullscreenOf(doc)) { e.preventDefault(); exitFullscreen(doc); return; }
            // Nothing behind: the TV's own Back (leave the browser, its menu) runs as usual.
            if (canGoBack(win)) { e.preventDefault(); win.history.back(); }
            return;
        }
        if (e.key === 'Enter') {
            if (released) { e.preventDefault(); released = null; return; }   // back into the field, nothing sent
            // A remote has no Space bar: Enter ticks a checkbox, picks a radio and presses a custom role="button" (the
            // browser presses none of them); a disabled one stays as it is, and so does its form.
            const target = enterTarget(field);
            if (target) { e.preventDefault(); target.click(); }
            else if (field && isDisabled(field)) e.preventDefault();
            return;
        }
        const dir = DIRS[e.key];
        if (!dir) return;
        if (field && field !== released && keepsArrow(field, dir)) return;
        const scope = scopeOf(doc, active);
        // Focus outside the scope (left behind a dialog or the full-screen player) starts afresh inside it.
        const here = active && active !== scope && (scope === doc || (scope.contains && scope.contains(active))) ? active : null;
        const cands = [], inner = [];
        for (const el of scope.querySelectorAll(FOCUSABLE)) {
            if (el === here || (here && el.contains(here)) || !navigable(el, win)) continue;
            (here && here.contains && here.contains(el) ? inner : cands).push({ rect: el.getBoundingClientRect(), item: el });
        }
        // A focused region goes into its own controls first: a player's box held its play, sound and full-screen
        // buttons, which no arrow reached from it (none lies beyond the box that holds them).
        const into = here && inner.length && isRegion(here) ? pick(entry(here.getBoundingClientRect(), dir), inner, dir) : null;
        const next = into || (here ? pick(here.getBoundingClientRect(), cands.concat(inner), dir) : pick(START, cands, 'down'));
        if (!next) return;   // nothing that way: the arrow scrolls the page (or moves the caret) as usual
        e.preventDefault();
        released = null;
        next.focus({ focusVisible: true });
    }

    /** Reads ?tv=1 / ?tv=0, else the stored choice, and sets :root.ov-tv to match. → whether TV mode is on. */
    function sync(win) {
        win = win || (typeof window !== 'undefined' ? window : null);
        if (!win || !win.document) return false;
        let q = null;
        try { q = new URLSearchParams(win.location.search || '').get('tv'); } catch { /* no address: the stored choice */ }
        let on = q === '1';
        try {
            if (q === '1') win.localStorage.setItem(STORE, '1');
            else if (q === '0') win.localStorage.removeItem(STORE);
            else on = win.localStorage.getItem(STORE) === '1';
        } catch { /* storage off: only this page's ?tv=1 turns it on */ }
        win.document.documentElement.classList.toggle('ov-tv', on);
        return on;
    }

    /**
     * A field Back let go of is TV mode's until focus moves on or Enter goes back into it, so its Enter and arrows are
     * taken before the field's own handlers hear them: a chat box sends on Enter and recalls its last message on Up from
     * its own listener, which runs before the bubble-phase handler below, so the message went after Back had let go.
     */
    function onReleasedKey(e, doc) {
        if (!released || e.defaultPrevented) return;
        const active = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        if (released !== deepActive(active)) return;
        if (e.key !== 'Enter' && !DIRS[e.key]) return;
        onKey(e, doc);
        if (e.defaultPrevented && typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    }

    function install(doc) {
        if (!doc || doc.__ovTv) return;
        doc.__ovTv = true;
        // The window's capture phase runs before every listener on the document and the field (onReleasedKey).
        (doc.defaultView || doc).addEventListener('keydown', (e) => onReleasedKey(e, doc), true);
        // Bubble phase: a widget's own arrow handler runs first and its preventDefault wins.
        doc.addEventListener('keydown', (e) => onKey(e, doc));
        // What had focus before it went into a layer (a dialog, sheet or menu), for Back to put it back.
        doc.addEventListener('focusin', (e) => track(doc, e.target, e.relatedTarget), true);
    }

    /** The look, beside this file by its content hash (a strict style-src allows it; no <style> is made). */
    function styles(doc) {
        if (!doc || doc.getElementById('ov-tv-css')) return;
        const l = doc.createElement('link'); l.id = 'ov-tv-css'; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + 'ov-tv.css?v=' + CSS_REV['ov-tv.css'];
        (doc.head || doc.documentElement).appendChild(l);
    }

    function boot(win) {
        const doc = win && win.document;
        if (!doc) return;
        sync(win);
        styles(doc);
        install(doc);
        // Back/Forward, and an in-app move where the browser reports it, follow ?tv=1 / ?tv=0 without a reload: boost.js
        // says so itself (ov:boost:load), since most TV browsers have no Navigation API.
        const again = () => sync(win);
        win.addEventListener('popstate', again);
        if (typeof doc.addEventListener === 'function') doc.addEventListener('ov:boost:load', again);
        if (win.navigation && typeof win.navigation.addEventListener === 'function') win.navigation.addEventListener('navigatesuccess', again);
    }

    return { pick, keepsArrow, isEditor, navigable, isBackKey, enterTarget, onKey, onReleasedKey, track, install, sync, boot };
});
