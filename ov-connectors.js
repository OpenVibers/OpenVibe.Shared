/*!
 * ov-connectors.js (openvibe-shared, 12-20): the cards for a person's linked accounts and outside places, drawn the same
 * on every site: where a stream goes out to (Twitch, YouTube, Kick, any RTMP or SRT address), the
 * accounts an app acts as (Discord, GitHub, Google), storage, AI keys, payments, webhooks.
 *
 * The owner, 12-20 (Live's Restreams list: "show user name, live below … redesign, ugly, skinny"; then "make sure you
 * update openvibe.design so that these … can be reused and shared across all sites … openre.stream … a standardized
 * system and layout for … third-party accounts or connectors … modular and universal … for other platforms too").
 *
 *   OVConnectors.register(id, { name, kind, color, brand?, glyph?, hint? })   add or replace a connector
 *   OVConnectors.get(id)                     its descriptor (an unknown id gets the 'custom' one, named by the id)
 *   OVConnectors.list(kind?)                 the registered ids, optionally of one kind
 *   OVConnectors.card(item, { onToggle })    one card (an <article>)
 *   OVConnectors.addTile({ label, hint, connectors, run })   the "add one" tile (a <button>)
 *   OVConnectors.render(host, items, { add, empty, onToggle, asOf })   replaces host's cards; returns the count
 *     asOf     Date.now() when the poll behind `items` was sent: a poll older than a write that succeeded, or than one
 *              already drawn, does not undo it
 *   OVConnectors.tint(id)                   its colour for a line or a mark ('' for a near-black brand: take the accent)
 *   OVConnectors.KINDS, OVConnectors.TONES
 *
 *   item: { id, connector, title?, account?, state?: { tone, text } | tone, on?, chips?: [{ text, glyph?, title? }],
 *           actions?: [{ id?, label, glyph?, danger?, run }], note?: { tone?, text, action?: { label, run } } }
 *     title    the place's own name ("Main channel"); the connector's name when missing
 *     account  who it is linked as ("@OpenVibeLive", "Kick · key ••••IC2A"): the line under the name
 *     state    tone: live | busy | bad | off | ready | linked, and its words ("Live · 1h 12m · 40 watching")
 *     on       true or false draws the switch (onToggle(on, item) is called; a rejection puts it back), undefined none
 *     actions  the ⋯ menu (Edit, Remove …); none, no menu. An action's `id` keeps the focus on it through a redraw when
 *              two actions share their words; give the item an `id` too, or a redraw gives the focus to its ⋯ button
 *     note     a line across the card's foot (a problem and the way out: "YouTube has not enabled live … Retry")
 *
 * Everything is built as DOM nodes; text goes in as text. Marks are drawn by ov-glyphs.js (data-ov-brand for a brand's
 * logo from brands.js, data-ov-icon for a glyph); a page without it shows the connector's initial. Colours are the
 * page's tokens; a connector's colour tints its card (a near-black brand such as GitHub or X takes the accent instead).
 * The look is ov-connectors.css beside this script. Cards enter with a short rise and the menu opens with a scale, both
 * following html[data-ov-motion] (Calm shortens distances through --ov-move, Off stops them).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-connectors.css': 'f97529fe775e' };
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

    if (!root || root.OVConnectors) return;

    const KINDS = ['stream', 'social', 'chat', 'code', 'account', 'storage', 'ai', 'payment', 'webhook', 'device', 'custom'];
    const TONES = ['live', 'busy', 'bad', 'off', 'ready', 'linked'];
    const REG = Object.create(null);
    const HEX = /^#[0-9a-f]{6}$/i;

    function register(id, d) {
        const key = String(id || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
        if (!key || !d || typeof d !== 'object') return null;
        REG[key] = {
            id: key,
            name: String(d.name || key).slice(0, 60),
            kind: KINDS.includes(d.kind) ? d.kind : 'custom',
            color: HEX.test(String(d.color || '')) ? d.color : '',
            brand: d.brand ? String(d.brand) : '',
            glyph: d.glyph ? String(d.glyph) : '',
            hint: d.hint ? String(d.hint).slice(0, 120) : '',
        };
        return REG[key];
    }

    // The places OpenVibe links today; a site registers its own beside them (OVConnectors.register).
    [
        ['twitch', { name: 'Twitch', kind: 'stream', color: '#9146ff', brand: 'twitch', hint: 'Stream to your Twitch channel' }],
        ['youtube', { name: 'YouTube', kind: 'stream', color: '#ff0000', brand: 'youtube', hint: 'Go live on your YouTube channel' }],
        ['kick', { name: 'Kick', kind: 'stream', color: '#53fc18', brand: 'kick', hint: 'Stream to your Kick channel' }],
        ['tiktok', { name: 'TikTok', kind: 'stream', color: '#ff0050', brand: 'tiktok' }],
        ['facebook', { name: 'Facebook', kind: 'stream', color: '#0866ff', brand: 'facebook' }],
        ['x', { name: 'X', kind: 'social', color: '#000000', brand: 'x' }],
        ['instagram', { name: 'Instagram', kind: 'social', color: '#ff0069', brand: 'instagram' }],
        ['bluesky', { name: 'Bluesky', kind: 'social', color: '#1185fe', brand: 'bluesky' }],
        ['mastodon', { name: 'Mastodon', kind: 'social', color: '#6364ff', brand: 'mastodon' }],
        ['reddit', { name: 'Reddit', kind: 'social', color: '#ff4500', brand: 'reddit' }],
        ['discord', { name: 'Discord', kind: 'chat', color: '#5865f2', brand: 'discord' }],
        ['telegram', { name: 'Telegram', kind: 'chat', color: '#26a5e4', brand: 'telegram' }],
        ['github', { name: 'GitHub', kind: 'code', color: '#181717', brand: 'github' }],
        ['gitlab', { name: 'GitLab', kind: 'code', color: '#fc6d26', brand: 'gitlab' }],
        ['google', { name: 'Google', kind: 'account', color: '#4285f4', brand: 'google' }],
        ['steam', { name: 'Steam', kind: 'account', color: '#1b2838', brand: 'steam' }],
        ['spotify', { name: 'Spotify', kind: 'account', color: '#1ed760', brand: 'spotify' }],
        ['patreon', { name: 'Patreon', kind: 'payment', color: '#ff424d', brand: 'patreon' }],
        ['paypal', { name: 'PayPal', kind: 'payment', color: '#002991', brand: 'paypal' }],
        ['stripe', { name: 'Stripe', kind: 'payment', color: '#635bff', brand: 'stripe' }],
        ['storage', { name: 'Storage', kind: 'storage', glyph: 'cloud', hint: 'S3-compatible storage' }],
        ['ai-key', { name: 'AI key', kind: 'ai', glyph: 'key', hint: 'Your own AI provider key' }],
        ['webhook', { name: 'Webhook', kind: 'webhook', glyph: 'link', hint: 'Calls your address when something happens' }],
        ['rtmp', { name: 'RTMP', kind: 'stream', glyph: 'live', hint: 'Any RTMP or RTMPS address' }],
        ['srt', { name: 'SRT', kind: 'stream', glyph: 'live', hint: 'Any SRT address' }],
        ['custom', { name: 'Custom', kind: 'custom', glyph: 'plug' }],
    ].forEach(([id, d]) => register(id, d));

    function get(id) {
        const key = String(id || '').toLowerCase();
        if (REG[key]) return REG[key];
        return Object.assign({}, REG.custom, { id: key || 'custom', name: key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Custom' });
    }
    const list = (kind) => Object.keys(REG).filter((k) => !kind || REG[k].kind === kind);

    /** A near-black colour (GitHub, X, Steam) would vanish on a dark page: its card takes the accent instead. */
    function tintOf(c) {
        if (!HEX.test(c)) return '';
        const n = parseInt(c.slice(1), 16);
        const lum = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
        return lum < 0.16 ? '' : c;
    }

    function el(tag, cls, text) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null && text !== '') n.textContent = String(text);
        return n;
    }
    /** A glyph drawn by ov-glyphs.js; until it is (or on a page without it) the <i> is empty and the stylesheet shows
     *  `fallback` in its place (12-20 review: no runtime left marks and the ⋯ button blank). */
    function glyph(name, cls, fallback) {
        const i = el('i', cls || '');
        i.setAttribute('data-ov-icon', name);
        i.setAttribute('aria-hidden', 'true');
        if (fallback) i.setAttribute('data-ovcx-fb', fallback);
        return i;
    }
    function mark(c) {
        const m = el('span', 'ovcx-mark');
        m.setAttribute('aria-hidden', 'true');
        const initial = c.name.charAt(0).toUpperCase();
        if (c.brand) { const i = el('i'); i.setAttribute('data-ov-brand', c.brand); i.setAttribute('data-ovcx-fb', initial); m.append(i); }
        else if (c.glyph) m.append(glyph(c.glyph, '', initial));
        else m.append(el('b', 'ovcx-initial', initial));
        return m;
    }

    let openMenu = null;
    let watchFrame = 0;
    // 12-21 review: on <body> the open menu was inert under a modal dialog (everything outside it is) and clipped by a
    // Kit sheet (overflow hidden, a backdrop filter): it stays in its card and opens as a manual popover, in the top layer
    // above the dialog and still inside it. A browser without popovers moves it into the open dialog, else onto <body>.
    const POPOVER = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
    function closeMenu(focusBack) {
        if (!openMenu) return;
        const { menu, btn, onKey, onDoc, onMove, onFocus, home, seen } = openMenu;
        openMenu = null;
        cancelAnimationFrame(watchFrame);
        if (seen) seen.disconnect();
        try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch { /* not a popover */ }
        // focus never stays on a hidden item (the browser moves it only at its next frame: Enter in between ran it)
        const held = menu.contains(document.activeElement) ? document.activeElement : null;
        menu.hidden = true;
        if (held) held.blur();
        // back beside its button (the fallback had it on <body> or the dialog while open)
        if (home) {
            if (home.parent && home.parent.isConnected) home.parent.insertBefore(menu, home.next && home.next.parentNode === home.parent ? home.next : null);
            else menu.remove();
        }
        menu.style.position = ''; menu.style.top = ''; menu.style.left = ''; menu.style.right = ''; menu.style.bottom = ''; menu.style.maxHeight = '';
        btn.setAttribute('aria-expanded', 'false');
        window.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onDoc, true);
        document.removeEventListener('focusin', onFocus, true);
        window.removeEventListener('scroll', onMove, true);
        window.removeEventListener('resize', onMove);
        if (focusBack && btn.isConnected) btn.focus({ preventScroll: true });
    }
    /** The box the open menu can be seen in: the screen, cut by every element around it that clips (the open dialog a
     *  browser without popovers puts it in: a Kit sheet is overflow hidden, at most 85% of the screen tall). A popover is
     *  in the top layer, where nothing around it clips. */
    function viewBox(menu) {
        const b = { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
        let top = false;
        try { top = menu.matches(':popover-open'); } catch { /* no popovers */ }
        for (let n = top ? null : menu.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
                const r = n.getBoundingClientRect();
                b.top = Math.max(b.top, r.top + n.clientTop);
                b.left = Math.max(b.left, r.left + n.clientLeft);
                b.bottom = Math.min(b.bottom, r.top + n.clientTop + n.clientHeight);
                b.right = Math.min(b.right, r.left + n.clientLeft + n.clientWidth);
            }
            if (n.matches('dialog:modal')) break;   // the top layer: what is around a modal dialog does not clip it
        }
        return b;
    }
    /** Fixed beside its button (a scrolling panel never clips it): below it, else above it, else as tall as the box it can
     *  be seen in allows, with its own scroll. The menu is border-box, so its measured height is the height it takes
     *  (12-21 review: ten actions at 390×430 ran 14 px past the screen's foot). Without popovers it sits in a dialog that
     *  can be its fixed box (a Kit sheet's backdrop filter) and clips it: it is fitted to that box and moved by what the
     *  box's own offset added (12-21 review, round 4: the tenth action was cut off in a Kit sheet at 390×430). */
    function place(btn, menu) {
        const r = btn.getBoundingClientRect();
        const v = viewBox(menu);
        const room = Math.max(0, v.bottom - v.top - 16);
        menu.style.position = 'fixed';
        menu.style.bottom = 'auto';
        menu.style.left = 'auto';
        menu.style.maxHeight = room + 'px';
        const want = { right: Math.max(8, innerWidth - Math.min(r.right, v.right - 8)) };
        const h = Math.min(menu.offsetHeight || Math.min(menu.scrollHeight || 160, room), room);
        if (r.bottom + 4 + h <= v.bottom - 8) want.top = r.bottom + 4;
        else if (r.top - 4 - h >= v.top + 8) want.top = r.top - 4 - h;
        else want.top = Math.max(v.top + 8, v.bottom - 8 - h);
        // out of the top layer, a fixed box other than the screen (a transform, a filter or a backdrop filter around it)
        // offsets both: a still probe beside the menu finds that box's corner (the menu's own rect is moved by its
        // entrance animation); a popover's box is always the screen
        let dx = 0, dy = 0, top = false;
        try { top = menu.matches(':popover-open'); } catch { /* no popovers */ }
        if (!top && menu.parentNode && menu.parentNode !== document.body) {
            const probe = document.createElement('i');
            probe.style.cssText = 'position:fixed;top:0;right:0;width:0;height:0;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none';
            menu.parentNode.insertBefore(probe, menu);
            const pr = probe.getBoundingClientRect();
            probe.remove();
            dx = innerWidth - pr.right;
            dy = pr.top;
        }
        menu.style.right = (want.right - dx) + 'px';
        menu.style.top = (want.top - dy) + 'px';
    }
    /** The trigger is gone from sight: removed, display none, visibility hidden, or inert (a closed dialog, a hidden panel).
     *  12-21 review, round 5: a browser without checkVisibility (Safari before 17.4, older Firefox) kept the menu of a
     *  trigger hidden by visibility or content-visibility open, focused and clickable: the computed style says it there. */
    function triggerGone(btn) {
        if (!btn.isConnected || !btn.getClientRects().length) return true;
        if (typeof btn.checkVisibility === 'function') {
            if (!btn.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) return true;
        } else {
            if (getComputedStyle(btn).visibility !== 'visible') return true;
            for (let n = btn.parentElement; n; n = n.parentElement) if (getComputedStyle(n).contentVisibility === 'hidden') return true;
        }
        return !!(btn.closest && btn.closest('[inert]'));
    }
    function toggleMenu(btn, menu) {
        const was = openMenu && openMenu.menu === menu;
        closeMenu(false);
        if (was) return;
        openMenuAt(btn, menu, 0);
    }
    /** Opens `menu` beside `btn`; focus goes to item `at` (a number), or stays where it is (null). */
    function openMenuAt(btn, menu, at) {
        let home = null;
        menu.hidden = false;
        let shown = false;
        if (POPOVER && menu.hasAttribute('popover')) { try { menu.showPopover(); shown = true; } catch { /* fall back */ } }
        if (!shown) {
            home = { parent: menu.parentNode, next: menu.nextSibling };
            const dlg = btn.closest && btn.closest('dialog[open]');
            (dlg || document.body).appendChild(menu);
        }
        btn.setAttribute('aria-expanded', 'true');
        place(btn, menu);
        const items = () => [...menu.querySelectorAll('button')];
        if (at != null) { const list = items(); const f = list[Math.min(Math.max(0, at), list.length - 1)]; if (f) f.focus({ preventScroll: false }); }
        // keys on window in the capture phase while open, so a dialog around the card never sees the menu's Escape;
        // arrows only while focus is in the menu
        const onKey = (e) => {
            const inside = menu.contains(document.activeElement);
            // 12-21 review, round 4: a key before the next frame reached a menu whose button had just been hidden; it
            // closes instead, and the key (Enter, Space) does nothing in it
            if (triggerGone(btn)) { if (inside) e.preventDefault(); closeMenu(false); return; }
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(inside || document.activeElement === btn); return; }
            if (!inside) return;
            // Tab and Shift+Tab: the menu closes, focus goes back to its button and the browser's own Tab moves on from
            // there (12-21 review: a hand-made list landed on tabindex -1, hidden and inert controls, and left a dialog)
            if (e.key === 'Tab') { closeMenu(true); return; }
            const list = items();
            const i = list.indexOf(document.activeElement);
            let next = null;
            if (e.key === 'ArrowDown') next = list[(i + 1) % list.length];
            else if (e.key === 'ArrowUp') next = list[(i - 1 + list.length) % list.length];
            else if (e.key === 'Home') next = list[0];
            else if (e.key === 'End') next = list[list.length - 1];
            if (next) { e.preventDefault(); e.stopImmediatePropagation(); next.focus(); }
        };
        const onDoc = (e) => {
            if (menu.contains(e.target) || btn.contains(e.target)) return;
            closeMenu(false);
        };
        // focus gone elsewhere (a click, a script, a screen reader's move): the menu closes
        const onFocus = (e) => {
            if (menu.contains(e.target) || btn === e.target) return;
            closeMenu(false);
        };
        const onMove = () => place(btn, menu);
        window.addEventListener('keydown', onKey, true);
        document.addEventListener('focusin', onFocus, true);
        // the trigger removed, hidden or made inert (its card redrawn, a panel or dialog closed): the menu goes with it.
        // 12-21 review, round 4: watched by frames only, the menu stayed focused and clickable until the next one (and
        // for good in a tab that draws none); a change to the page closes it at once, the frames catch what a stylesheet
        // does, and an item checks its button before it runs.
        const seen = typeof MutationObserver === 'function' ? new MutationObserver(() => {
            if (openMenu && openMenu.menu === menu && triggerGone(btn)) closeMenu(false);
        }) : null;
        if (seen) seen.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'style', 'class', 'open', 'popover'] });
        openMenu = { menu, btn, onKey, onDoc, onMove, onFocus, home, seen };
        const watch = () => {
            if (!openMenu || openMenu.menu !== menu) return;
            if (triggerGone(btn)) { closeMenu(false); return; }
            watchFrame = requestAnimationFrame(watch);
        };
        watchFrame = requestAnimationFrame(watch);
        setTimeout(() => {
            if (!openMenu || openMenu.menu !== menu) return;
            document.addEventListener('pointerdown', onDoc, true);
            window.addEventListener('scroll', onMove, true);
            window.addEventListener('resize', onMove);
        }, 0);
    }

    // 12-21 review: a redraw while a switch's call was out drew a fresh, idle switch from the caller's old `on`: a second
    // tap wrote twice, and a call that succeeded left the new card saying Off. The call is kept here by the place (its
    // connector and id, else the item itself) until it settles; every card drawn for that place meanwhile shows the
    // asked-for state and stays busy, and the answer paints whichever is on the page.
    const PENDING = new Map();
    const placeKey = (c, item) => (item.id != null ? c.id + '\u0000' + String(item.id) : item);
    // 12-21 review, round 4: a status poll sent before a write succeeded and answered after it drew the old state again
    // (On went back to Off, and a tap wrote the same enable twice). Round 5: the hold ended when a newer poll agreed,
    // after ten seconds, or when a later write failed, and the older poll answered after that still drew Off. Each place
    // now keeps a fence: the newest thing known about it and when (a write that succeeded: the moment it did; a draw
    // stamped with render's `asOf`: when its poll was sent). A stamped draw older than the fence is superseded whatever
    // came between (an agreeing poll, any time, a refused write) and draws the fence's state; a newer one moves it. A
    // draw without `asOf` cannot be ordered: for HOLD_MS after a write it draws the written state, agreeing or not, and
    // after that what it says. A place without an id is known only by its item, so its fence lives as long as that item.
    const FENCE = new Map();
    const FENCE_OBJ = new WeakMap();
    const FENCE_MAX = 2000;
    const HOLD_MS = 10000;
    const fenceOf = (key) => (typeof key === 'string' ? FENCE.get(key) : FENCE_OBJ.get(key));
    function setFence(key, f) {
        if (typeof key !== 'string') { FENCE_OBJ.set(key, f); return; }
        FENCE.delete(key);
        FENCE.set(key, f);
        if (FENCE.size > FENCE_MAX) FENCE.delete(FENCE.keys().next().value);
    }
    function fencedOn(key, on, asOf) {
        let f = fenceOf(key);
        // a clock set back (more than a second behind the fence) would freeze the place: the fence starts again
        if (f && f.at > Date.now() + 1000) f = null;
        if (typeof asOf === 'number' && Number.isFinite(asOf)) {
            if (f && asOf < f.at) return f.on;
            setFence(key, { at: asOf, on, until: f ? f.until : 0 });
            return on;
        }
        if (f && on !== f.on && Date.now() <= f.until) return f.on;
        return on;
    }

    // 12-22 recheck: a double click on a note's way out (YouTube's Retry) or the add tile ran it twice, and a slow Retry
    // took a second tap, also on the card a poll redrew meanwhile. The second click of a double click runs nothing; while
    // a run's promise is out, its button and every one drawn for the same place (`key`) are busy and run nothing.
    // Round 2: the run is held before it starts, so a card the run itself redraws (Connecting… before its first await)
    // is busy too; the add tile is held by its list, so a poll's redraw does not draw a fresh one that runs again; and a
    // ⋯ menu's action is held by its place and its id (else its words) like the note's way out.
    const RUNNING = new Map();
    function once(b, key, run, may) {
        const busy = (on) => { if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); };
        const out = key != null && RUNNING.get(key);
        if (out) { busy(true); out.add(busy); }
        b.addEventListener('click', (e) => {
            if (e.detail > 1 || b.getAttribute('aria-busy') === 'true' || (key != null && RUNNING.has(key))) return;
            if (may && !may()) return;
            const views = new Set([busy]);
            const k = key != null ? key : b;
            RUNNING.set(k, views);
            busy(true);
            const done = () => { if (RUNNING.get(k) === views) RUNNING.delete(k); for (const v of views) v(false); };
            let r;
            try { r = run(); } catch (err) { done(); throw err; }
            if (!r || typeof r.then !== 'function') { done(); return; }
            Promise.resolve(r).then(done, done);
        });
    }

    function card(item, opts) {
        cssLink('ov-connectors-css', 'ov-connectors.css', CSS_REV['ov-connectors.css']);
        item = item || {};
        opts = opts || {};
        const c = get(item.connector);
        const title = String(item.title || c.name);
        const st = typeof item.state === 'string' ? { tone: item.state, text: '' } : (item.state || {});
        const tone = TONES.includes(st.tone) ? st.tone : (item.on === false ? 'off' : 'ready');
        const a = el('article', `ovcx-card ovcx-${tone}` + (item.on === false ? ' is-off' : ''));
        if (item.id != null) a.dataset.ovcxId = String(item.id);
        a.dataset.ovcxConnector = c.id;
        const tint = tintOf(c.color);
        if (tint) a.style.setProperty('--ovcx-c', tint);

        const body = el('div', 'ovcx-body');
        body.append(el('div', 'ovcx-name', title));
        if (item.account) body.append(el('div', 'ovcx-acct', item.account));
        const line = el('div', 'ovcx-state');
        const s = el('span', 'ovcx-st');
        const dot = el('span', 'ovcx-dot'); dot.setAttribute('aria-hidden', 'true');
        const stText = el('span', 'ovcx-st-text', String(st.text || { live: 'Live', busy: 'Connecting…', bad: 'Needs a look', off: 'Off', ready: 'Ready', linked: 'Linked' }[tone]));
        s.append(dot, stText);
        line.append(s);
        for (const ch of Array.isArray(item.chips) ? item.chips.slice(0, 6) : []) {
            if (!ch || !ch.text) continue;
            const chip = el('span', 'ovcx-chip');
            if (ch.title) chip.title = String(ch.title);
            if (ch.glyph) chip.append(glyph(ch.glyph));
            chip.append(document.createTextNode(String(ch.text).slice(0, 24)));
            line.append(chip);
        }
        body.append(line);

        const side = el('div', 'ovcx-side');
        if (typeof item.on === 'boolean') {
            const sw = el('button', 'ovcx-switch');
            sw.type = 'button';
            sw.setAttribute('role', 'switch');
            const live = typeof opts.onToggle === 'function';
            // 12-20 review: the name stays the place's (aria-checked says on or off), and the line under it follows the
            // switch: turning an Off place on says On, turning it off says Off, turning it back restores its own state
            sw.setAttribute('aria-label', title);
            const own = { tone, text: stText.textContent };
            const paint = (on) => {
                sw.setAttribute('aria-checked', on ? 'true' : 'false');
                a.classList.toggle('is-off', !on);
                const t = on ? (own.tone === 'off' ? { tone: 'ready', text: 'On' } : own) : { tone: 'off', text: 'Off' };
                TONES.forEach((x) => a.classList.toggle(`ovcx-${x}`, x === t.tone));
                stText.textContent = t.text;
            };
            sw.append(el('span'));
            // 12-20 review: with nothing to tell, the switch shows the state and does not pretend to change it
            if (!live) { sw.setAttribute('aria-disabled', 'true'); sw.classList.add('is-readonly'); }
            const key = placeKey(c, item);
            // busy, not disabled: a disabled button drops the keyboard focus to <body>
            const view = { paint, busy: (b) => { if (b) sw.setAttribute('aria-busy', 'true'); else sw.removeAttribute('aria-busy'); } };
            const pend = live ? PENDING.get(key) : null;
            if (pend) { paint(pend.next); view.busy(true); pend.views.add(view); }
            else paint(live ? fencedOn(key, item.on, opts.asOf) : item.on);
            sw.addEventListener('click', async () => {
                if (!live || sw.getAttribute('aria-busy') === 'true' || PENDING.has(key)) return;
                const next = sw.getAttribute('aria-checked') !== 'true';
                const call = { next, views: new Set([view]) };
                PENDING.set(key, call);
                paint(next);
                view.busy(true);
                let ok = false;
                try { await opts.onToggle(next, item); ok = true; }
                catch { ok = false; }
                finally {
                    if (PENDING.get(key) === call) {
                        PENDING.delete(key);
                        // a refused write changes nothing known: the fence before it still orders the polls
                        if (ok) { const t = Date.now(); setFence(key, { at: t, on: next, until: t + HOLD_MS }); }
                    }
                    for (const v of call.views) { v.paint(ok ? next : !next); v.busy(false); }
                }
            });
            side.append(sw);
        }
        const actions = Array.isArray(item.actions) ? item.actions.filter((x) => x && x.label && typeof x.run === 'function') : [];
        if (actions.length) {
            const more = el('button', 'ovcx-more');
            more.type = 'button';
            more.setAttribute('aria-label', `More for ${title}`);
            more.setAttribute('aria-haspopup', 'menu');
            more.setAttribute('aria-expanded', 'false');
            more.append(glyph('more', '', '⋯'));
            const menu = el('div', 'ovcx-menu');
            menu.setAttribute('role', 'menu');
            if (POPOVER) menu.setAttribute('popover', 'manual');
            menu.hidden = true;
            for (const act of actions) {
                const b = el('button', act.danger ? 'is-danger' : '');
                b.type = 'button';
                b.setAttribute('role', 'menuitem');
                if (act.id != null) b.dataset.ovcxAction = String(act.id);
                if (act.glyph) b.append(glyph(act.glyph));
                b.append(document.createTextNode(String(act.label)));
                const pk = placeKey(c, item);
                once(b, typeof pk === 'string' ? pk + '\u0000' + (act.id != null ? 'id:' + act.id : 'label:' + act.label) : null, () => act.run(item), () => {
                    // only from its open menu, its button still on screen (a hidden or removed trigger's menu runs nothing)
                    const mine = openMenu && openMenu.menu === menu;
                    if (!mine || triggerGone(more)) { if (mine) closeMenu(false); return false; }
                    closeMenu(true);
                    return true;
                });
                menu.append(b);
            }
            more.addEventListener('click', () => toggleMenu(more, menu));
            side.append(more, menu);
        }

        a.append(mark(c), body, side);
        if (item.note && item.note.text) {
            const n = el('div', 'ovcx-note' + (item.note.tone === 'bad' ? ' is-bad' : ''));
            n.append(el('span', '', item.note.text));
            if (item.note.action && item.note.action.label && typeof item.note.action.run === 'function') {
                const b = el('button', 'ovcx-note-act', item.note.action.label);
                b.type = 'button';
                once(b, placeKey(c, item), () => item.note.action.run(item));
                n.append(b);
            }
            a.append(n);
        }
        return a;
    }

    function addTile(o, key) {
        cssLink('ov-connectors-css', 'ov-connectors.css', CSS_REV['ov-connectors.css']);
        o = o || {};
        const b = el('button', 'ovcx-add');
        b.type = 'button';
        b.append(glyph('plus', 'ovcx-add-plus', '+'));
        const t = el('span', 'ovcx-add-text');
        t.append(el('b', '', o.label || 'Add a connection'));
        const marks = el('span', 'ovcx-add-marks');
        marks.setAttribute('aria-hidden', 'true');
        for (const id of (Array.isArray(o.connectors) ? o.connectors : []).slice(0, 6)) {
            const c = get(id);
            const m = mark(c);
            const tint = tintOf(c.color);
            if (tint) m.style.setProperty('--ovcx-c', tint);
            marks.append(m);
        }
        if (o.hint) marks.append(el('small', '', o.hint));
        if (marks.childNodes.length) t.append(marks);
        b.append(t);
        if (typeof o.run === 'function') once(b, key, () => o.run());
        return b;
    }

    /** What a card without an id looks like: its connector, name and account line. */
    const lookOf = (c) => [c.dataset.ovcxConnector, (c.querySelector('.ovcx-name') || {}).textContent || '', (c.querySelector('.ovcx-acct') || {}).textContent || ''].join('\u0000');
    const idless = (host, look) => [...host.querySelectorAll('.ovcx-card')].filter((c) => c.dataset.ovcxId == null && lookOf(c) === look);
    /** Which card of `host` an element is in: its connector and id, else how it looks and whether that is unique. */
    function cardRef(host, node) {
        const c = node && node.closest && node.closest('.ovcx-card');
        if (!c || !host.contains(c)) return null;
        if (c.dataset.ovcxId != null) return { id: c.dataset.ovcxId, connector: c.dataset.ovcxConnector };
        const look = lookOf(c);
        return { id: null, look, unique: idless(host, look).length === 1 };
    }
    /** The same card after a redraw: same connector and id (12-21 review, round 4: two connectors can share an id, and
     *  the first card with the id took the focus). Round 5: a card without an id was the same connector at the same
     *  place, so a reordered list gave another place's Remove the focus. It is now the one card that looks the same
     *  (connector, name, account), and only when it was the one before too; it is never `sure` (its actions and switch
     *  are not given the focus back, only its ⋯ button). */
    function findCard(host, ref) {
        if (ref.id != null) return [...host.querySelectorAll('.ovcx-card')].find((c) => c.dataset.ovcxId === ref.id && c.dataset.ovcxConnector === ref.connector) || null;
        if (!ref.unique) return null;
        const same = idless(host, ref.look);
        return same.length === 1 ? same[0] : null;
    }
    /** A control's identity among its kind: its id (an action's `id`), else its words, which must be the only such words
     *  (Retry is never Remove; round 5: of two Removes, the one left is not the one that had the focus). */
    function nameOf(node, among) {
        const id = node.dataset.ovcxAction != null ? node.dataset.ovcxAction : null;
        const label = node.textContent;
        return { id, label, unique: among.filter((x) => x.dataset.ovcxAction == null && x.textContent === label).length === 1 };
    }
    function byName(among, name) {
        const same = name.id != null ? among.filter((x) => x.dataset.ovcxAction === name.id)
            : name.unique ? among.filter((x) => x.dataset.ovcxAction == null && x.textContent === name.label) : [];
        return same.length === 1 ? same[0] : null;
    }
    /** Somewhere for focus that runs nothing on Enter: the card's ⋯ button, else the card itself, else the list. */
    function safeFocus(host, c) {
        const more = c && c.querySelector('.ovcx-more');
        const t = more || c || host;
        if (!more && !t.hasAttribute('tabindex')) t.tabIndex = -1;
        t.focus({ preventScroll: true });
    }

    function render(host, items, o) {
        if (!host) return 0;
        o = o || {};
        // 12-21 review: a redraw closed every menu on the page and dropped its focus. Only a menu of this list closes, and
        // it opens again on its redrawn card with focus on the same item; another list's redraw leaves it alone.
        // Round 4: the same item is the same card (connector and id) and the same action (its words), never the one now at
        // its place: Retry gone, Enter landed on Remove. Without it the menu stays shut and focus goes to its ⋯ button.
        // Round 5: an action is its `id`, else its words only when no other action has them; a card is its id (one
        // without is never sure: no menu reopens on it).
        let reopen = null;
        if (openMenu && host.contains(openMenu.btn)) {
            const { menu, btn } = openMenu;
            const list = [...menu.querySelectorAll('button')];
            const at = list.indexOf(document.activeElement);
            const ref = cardRef(host, btn);
            if (ref) reopen = Object.assign(ref, { item: at >= 0 ? nameOf(list[at], list) : null, onBtn: document.activeElement === btn });
            closeMenu(false);
        }
        // 12-20 review: a redraw (a status poll) kept focus nowhere: remember which control of which card had it
        const had = host.contains(document.activeElement) ? document.activeElement : null;
        const CLS = ['ovcx-switch', 'ovcx-more', 'ovcx-add', 'ovcx-note-act'];
        const keep = had ? { ref: cardRef(host, had), cls: CLS.find((c) => had.classList.contains(c)) } : null;
        if (keep && keep.cls) keep.name = nameOf(had, [...(keep.ref ? had.closest('.ovcx-card') : host).querySelectorAll('.' + keep.cls)]);
        host.classList.add('ovcx-list');
        const nodes = [];
        const all = Array.isArray(items) ? items : [];
        if (!all.length && o.empty) nodes.push(el('p', 'ovcx-empty', o.empty));
        for (const it of all) nodes.push(card(it, o));
        // the add tile is held by its list (12-22 recheck, round 2): a redraw while its run is out draws it busy
        if (o.add) nodes.push(addTile(o.add, host));
        host.replaceChildren(...nodes);
        if (reopen) {
            const c = findCard(host, reopen);
            // round 5: only a card with an id is surely the same place; one without opens no menu, its ⋯ button has focus
            const sure = !!c && reopen.id != null;
            const btn = c && c.querySelector('.ovcx-more');
            const menu = c && c.querySelector('.ovcx-menu');
            if (btn && menu && !triggerGone(btn)) {
                const list = [...menu.querySelectorAll('button')];
                const back = sure && reopen.item ? byName(list, reopen.item) : null;
                if (!sure || (reopen.item && !back)) { if (reopen.item || reopen.onBtn) btn.focus({ preventScroll: true }); }
                else {
                    if (reopen.onBtn) btn.focus({ preventScroll: true });
                    openMenuAt(btn, menu, back ? list.indexOf(back) : null);
                }
            } else if (reopen.item || reopen.onBtn) safeFocus(host, c);
        } else if (keep && keep.cls) {
            const c = keep.ref ? findCard(host, keep.ref) : null;
            const scope = keep.ref ? c : host;
            // a card without an id gives the focus back only to its ⋯ button (Enter on its switch or note would act)
            const sure = !keep.ref || keep.ref.id != null || keep.cls === 'ovcx-more';
            const back = scope && sure ? byName([...scope.querySelectorAll('.' + keep.cls)], keep.name) : null;
            if (back) back.focus({ preventScroll: true });
            else safeFocus(host, c);
        }
        return all.length;
    }

    // 2027-01-01: tint(id) gives ov-flow.js a connector's colour by the same near-black rule as its card ('' = the accent)
    root.OVConnectors = { register, get, list, card, addTile, render, tint: (id) => tintOf(get(id).color), KINDS, TONES };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
