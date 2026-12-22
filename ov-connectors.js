/*!
 * ov-connectors.js (openvibe-shared, 12-20): the cards for a person's linked accounts and outside places, drawn the same
 * on every site: where a stream goes out to (Twitch, YouTube, Kick, RobotStreamer, any RTMP or SRT address), the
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
 *   OVConnectors.render(host, items, { add, empty, onToggle })   replaces host's cards; returns the count
 *   OVConnectors.KINDS, OVConnectors.TONES
 *
 *   item: { id, connector, title?, account?, state?: { tone, text } | tone, on?, chips?: [{ text, glyph?, title? }],
 *           actions?: [{ label, glyph?, danger?, run }], note?: { tone?, text, action?: { label, run } } }
 *     title    the place's own name ("Main channel"); the connector's name when missing
 *     account  who it is linked as ("@OpenVibeLive", "Kick · key ••••IC2A"): the line under the name
 *     state    tone: live | busy | bad | off | ready | linked, and its words ("Live · 1h 12m · 40 watching")
 *     on       true or false draws the switch (onToggle(on, item) is called; a rejection puts it back), undefined none
 *     actions  the ⋯ menu (Edit, Remove …); none, no menu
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
    const CSS_REV = { 'ov-connectors.css': '70ea3130cbf3' };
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
        ['robotstreamer', { name: 'RobotStreamer', kind: 'stream', color: '#f97316', glyph: 'robot', hint: 'Your robots, signed in once' }],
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
        const { menu, btn, onKey, onDoc, onMove, onFocus, home } = openMenu;
        openMenu = null;
        cancelAnimationFrame(watchFrame);
        try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch { /* not a popover */ }
        menu.hidden = true;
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
    /** Fixed to the viewport beside its button (a scrolling panel never clips it): below it, else above it, else as tall
     *  as the screen allows with its own scroll. The menu is border-box, so its measured height is the height it takes
     *  (12-21 review: ten actions at 390×430 ran 14 px past the screen's foot). */
    function place(btn, menu) {
        const r = btn.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.right = Math.max(8, innerWidth - r.right) + 'px';
        menu.style.left = 'auto';
        menu.style.maxHeight = Math.max(0, innerHeight - 16) + 'px';
        const h = menu.offsetHeight || Math.min(menu.scrollHeight || 160, innerHeight - 16);
        if (r.bottom + 4 + h <= innerHeight - 8) { menu.style.bottom = 'auto'; menu.style.top = (r.bottom + 4) + 'px'; }
        else if (r.top - 4 - h >= 8) { menu.style.top = 'auto'; menu.style.bottom = (innerHeight - r.top + 4) + 'px'; }
        else { menu.style.bottom = 'auto'; menu.style.top = Math.max(8, innerHeight - 8 - h) + 'px'; }
    }
    /** The trigger is gone from sight: removed, display none, visibility hidden, or inert (a closed dialog, a hidden panel). */
    function triggerGone(btn) {
        if (!btn.isConnected || !btn.getClientRects().length) return true;
        if (typeof btn.checkVisibility === 'function' && !btn.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) return true;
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
        openMenu = { menu, btn, onKey, onDoc, onMove, onFocus, home };
        // the trigger removed, hidden or made inert (its card redrawn, a panel or dialog closed): the menu goes with it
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
            else paint(item.on);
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
                    if (PENDING.get(key) === call) PENDING.delete(key);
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
                if (act.glyph) b.append(glyph(act.glyph));
                b.append(document.createTextNode(String(act.label)));
                b.addEventListener('click', () => { closeMenu(true); act.run(item); });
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
                b.addEventListener('click', () => item.note.action.run(item));
                n.append(b);
            }
            a.append(n);
        }
        return a;
    }

    function addTile(o) {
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
        if (typeof o.run === 'function') b.addEventListener('click', () => o.run());
        return b;
    }

    /** Which card of `host` an element is in: its id, else its place in the list. */
    function cardRef(host, node) {
        const c = node && node.closest && node.closest('.ovcx-card');
        if (!c || !host.contains(c)) return null;
        return { id: c.dataset.ovcxId != null ? c.dataset.ovcxId : null, index: [...host.querySelectorAll('.ovcx-card')].indexOf(c) };
    }
    function findCard(host, ref) {
        const cards = [...host.querySelectorAll('.ovcx-card')];
        return (ref.id != null ? cards.find((c) => c.dataset.ovcxId === ref.id) : cards[ref.index]) || null;
    }

    function render(host, items, o) {
        if (!host) return 0;
        o = o || {};
        // 12-21 review: a redraw closed every menu on the page and dropped its focus. Only a menu of this list closes, and
        // it opens again on its redrawn card with focus on the same item; another list's redraw leaves it alone.
        let reopen = null;
        if (openMenu && host.contains(openMenu.btn)) {
            const { menu, btn } = openMenu;
            const at = [...menu.querySelectorAll('button')].indexOf(document.activeElement);
            const ref = cardRef(host, btn);
            if (ref) reopen = Object.assign(ref, { at: at >= 0 ? at : null, onBtn: document.activeElement === btn });
            closeMenu(false);
        }
        // 12-20 review: a redraw (a status poll) kept focus nowhere: remember which control of which card had it
        const had = host.contains(document.activeElement) ? document.activeElement : null;
        const keep = had ? Object.assign(cardRef(host, had) || { id: null, index: -1 }, { cls: ['ovcx-switch', 'ovcx-more', 'ovcx-add', 'ovcx-note-act'].find((c) => had.classList.contains(c)) }) : null;
        host.classList.add('ovcx-list');
        const nodes = [];
        const all = Array.isArray(items) ? items : [];
        if (!all.length && o.empty) nodes.push(el('p', 'ovcx-empty', o.empty));
        for (const it of all) nodes.push(card(it, o));
        if (o.add) nodes.push(addTile(o.add));
        host.replaceChildren(...nodes);
        if (reopen) {
            const c = findCard(host, reopen);
            const btn = c && c.querySelector('.ovcx-more');
            const menu = c && c.querySelector('.ovcx-menu');
            if (btn && menu && !triggerGone(btn)) {
                if (reopen.onBtn) btn.focus({ preventScroll: true });
                openMenuAt(btn, menu, reopen.at);
            } else if (reopen.at != null || reopen.onBtn) {
                // its card lost its menu or went: focus stays in the list, on that card if it is still there
                const back = (c && (c.querySelector('.ovcx-more') || c.querySelector('button'))) || host.querySelector('button');
                if (back) back.focus({ preventScroll: true });
            }
        } else if (keep && keep.cls) {
            const scope = keep.index >= 0 ? findCard(host, keep) : host;
            const back = scope && scope.querySelector('.' + keep.cls);
            if (back) back.focus({ preventScroll: true });
        }
        return all.length;
    }

    root.OVConnectors = { register, get, list, card, addTile, render, KINDS, TONES };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
