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
    const CSS_REV = { 'ov-connectors.css': '3af75a505b85' };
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
    const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    /** Focus the next (dir 1) or previous (dir -1) focusable element after `from` in page order, skipping the menu. */
    function focusFrom(from, dir, skip) {
        const all = [...document.querySelectorAll(FOCUSABLE)].filter((e) => !skip.contains(e) && e.getClientRects().length);
        const at = all.indexOf(from);
        const next = at < 0 ? null : all[at + dir];
        (next || from).focus({ preventScroll: false });
    }
    function closeMenu(focusBack) {
        if (!openMenu) return;
        const { menu, btn, onKey, onDoc, onMove, home } = openMenu;
        openMenu = null;
        cancelAnimationFrame(watchFrame);
        menu.hidden = true;
        // back beside its button (it lived on <body> while open)
        if (home && home.parent && home.parent.isConnected) home.parent.insertBefore(menu, home.next && home.next.parentNode === home.parent ? home.next : null);
        else menu.remove();
        menu.style.position = ''; menu.style.top = ''; menu.style.left = ''; menu.style.right = ''; menu.style.bottom = ''; menu.style.maxHeight = '';
        btn.setAttribute('aria-expanded', 'false');
        window.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onDoc, true);
        window.removeEventListener('scroll', onMove, true);
        window.removeEventListener('resize', onMove);
        if (focusBack && btn.isConnected) btn.focus({ preventScroll: true });
    }
    /** Fixed to the viewport beside its button (a scrolling panel never clips it): below it, else above it, else as tall
     *  as the screen allows with its own scroll (a long menu never runs off the screen). */
    function place(btn, menu) {
        const r = btn.getBoundingClientRect();
        const room = innerHeight - 16;
        menu.style.position = 'fixed';
        menu.style.right = Math.max(8, innerWidth - r.right) + 'px';
        menu.style.left = 'auto';
        menu.style.maxHeight = room + 'px';
        const h = Math.min(menu.scrollHeight || 160, room);
        if (r.bottom + 4 + h <= innerHeight - 8) { menu.style.bottom = 'auto'; menu.style.top = (r.bottom + 4) + 'px'; }
        else if (r.top - 4 - h >= 8) { menu.style.top = 'auto'; menu.style.bottom = (innerHeight - r.top + 4) + 'px'; }
        else { menu.style.bottom = 'auto'; menu.style.top = Math.max(8, innerHeight - 8 - h) + 'px'; }
    }
    let watchFrame = 0;
    function toggleMenu(btn, menu) {
        const was = openMenu && openMenu.menu === menu;
        closeMenu(false);
        if (was) return;
        // 12-20 review: a card's own transform (its entry) or a scrolling panel around it clipped the menu: while open it
        // lives on <body>, fixed beside its button, and goes back on close
        const home = { parent: menu.parentNode, next: menu.nextSibling };
        document.body.appendChild(menu);
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        place(btn, menu);
        const items = () => [...menu.querySelectorAll('button')];
        const first = items()[0];
        if (first) first.focus({ preventScroll: true });
        // keys on window in the capture phase while open, so a dialog around the card never sees the menu's Escape;
        // arrows only while focus is in the menu; Tab and Shift+Tab move on from the menu's button, as if the menu were
        // still beside it
        const onKey = (e) => {
            const inside = menu.contains(document.activeElement);
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(true); return; }
            if (!inside) return;
            if (e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(false); focusFrom(btn, e.shiftKey ? -1 : 1, menu); return; }
            const list = items();
            const at = list.indexOf(document.activeElement);
            let next = null;
            if (e.key === 'ArrowDown') next = list[(at + 1) % list.length];
            else if (e.key === 'ArrowUp') next = list[(at - 1 + list.length) % list.length];
            else if (e.key === 'Home') next = list[0];
            else if (e.key === 'End') next = list[list.length - 1];
            if (next) { e.preventDefault(); e.stopImmediatePropagation(); next.focus(); }
        };
        const onDoc = (e) => {
            if (menu.contains(e.target) || btn.contains(e.target)) return;
            closeMenu(false);
        };
        const onMove = () => place(btn, menu);
        window.addEventListener('keydown', onKey, true);
        openMenu = { menu, btn, onKey, onDoc, onMove, home };
        // the trigger removed or hidden (its card redrawn, a panel closed): the menu goes with it
        const watch = () => {
            if (!openMenu || openMenu.menu !== menu) return;
            if (!btn.isConnected || !btn.getClientRects().length) { closeMenu(false); return; }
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
            paint(item.on);
            sw.append(el('span'));
            // 12-20 review: with nothing to tell, the switch shows the state and does not pretend to change it
            if (!live) { sw.setAttribute('aria-disabled', 'true'); sw.classList.add('is-readonly'); }
            sw.addEventListener('click', async () => {
                if (!live || sw.getAttribute('aria-busy') === 'true') return;
                const next = sw.getAttribute('aria-checked') !== 'true';
                paint(next);
                // busy, not disabled: a disabled button drops the keyboard focus to <body>
                sw.setAttribute('aria-busy', 'true');
                try { await opts.onToggle(next, item); }
                catch { paint(!next); }
                finally { sw.removeAttribute('aria-busy'); }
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

    function render(host, items, o) {
        if (!host) return 0;
        o = o || {};
        closeMenu();
        // 12-20 review: a redraw (a status poll) kept focus nowhere: remember which control of which card had it
        const had = host.contains(document.activeElement) ? document.activeElement : null;
        const hadCard = had && had.closest('.ovcx-card');
        const keep = had ? { id: hadCard ? hadCard.dataset.ovcxId : null, cls: ['ovcx-switch', 'ovcx-more', 'ovcx-add', 'ovcx-note-act'].find((c) => had.classList.contains(c)) } : null;
        host.classList.add('ovcx-list');
        const nodes = [];
        const all = Array.isArray(items) ? items : [];
        if (!all.length && o.empty) nodes.push(el('p', 'ovcx-empty', o.empty));
        for (const it of all) nodes.push(card(it, o));
        if (o.add) nodes.push(addTile(o.add));
        host.replaceChildren(...nodes);
        if (keep && keep.cls) {
            const scope = keep.id != null ? [...host.querySelectorAll('.ovcx-card')].find((c) => c.dataset.ovcxId === keep.id) : host;
            const back = scope && scope.querySelector('.' + keep.cls);
            if (back) back.focus({ preventScroll: true });
        }
        return all.length;
    }

    root.OVConnectors = { register, get, list, card, addTile, render, KINDS, TONES };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
