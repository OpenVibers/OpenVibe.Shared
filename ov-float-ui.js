/**
 * ov-float-ui.js: the one look of every floating player (12-21, the owner, a screenshot of two floating players on one page:
 * "Why so different"). OVFloat (ov-float.js) moves a box; this draws what is on it, the same for the live card
 * (overlay.js), the video that comes along (mini.js), Live's live mini player and the PiPs:
 *
 *   const ui = OVFloatUI(box, { title, avatar, state, time, sound, chat, open, close });
 *     title    the channel or the video          avatar  its picture (optional)
 *     state    'live' | 'offline' | 'replay' | 'vod' | ''   (the chip: LIVE, OFFLINE, REPLAY, or `time` for a VOD)
 *     sound    { muted, onToggle() }              chat   { pressed, onToggle() }
 *     open     { href } (back to the full page)   close  { onClose() }
 *   ui.update({ title, avatar, state, time, muted, chatPressed }) · ui.show() · ui.hide() · ui.destroy()
 *
 * Its own global (OVFloatUI), never OVFloat: ov-float.js sets that up itself, and a page that loaded this file first
 * would have stopped the move engine from loading (the review of #966).
 *
 * - One header (avatar, title, the state chip, close) and one row (sound, chat, open), always in that order, each a
 *   44 px target, the same glyphs and the same gradient on every site. A small card (under 260 x 140) puts the buttons in
 *   one bottom row and keeps the chip; a tiny one (under 200 wide) keeps sound and close only. Targets stay 44 px.
 * - It draws over the box without moving it: the box keeps its own position (fixed, docked, floating), and the layer
 *   takes no presses itself, so the box's own resize grip and drag still work; only its buttons do.
 * - The state is what is shown: callers update it from the truth (an embed's state message, the video's own events),
 *   so a card never says LIVE over an offline picture.
 * - It fades like the players: shown on hover (a mouse), focus (the keyboard) or a tap (touch, then 3 s). A press on a
 *   button while the controls are hidden or still fading in only shows them: that one press, through its release and
 *   the click it makes, does nothing; the next press works, and the keyboard always does (the owner, 12-21: "you can
 *   accidentally tap … even tho you didn't even see the controls yet").
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const CSS_REV = { 'ov-float-ui.css': '8303115ff2ca' };
    const SELF = (document.currentScript && document.currentScript.src) || '';
    function styles() {
        if (document.getElementById('ov-float-ui-style')) return;
        const l = document.createElement('link'); l.id = 'ov-float-ui-style'; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(SELF);
        l.href = (at ? at[1] : '/shared/') + 'ov-float-ui.css' + (CSS_REV['ov-float-ui.css'] ? '?v=' + CSS_REV['ov-float-ui.css'] : '');
        (document.head || document.documentElement).appendChild(l);
    }
    const ICON = {
        chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
        open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    };
    const CHIP = { live: 'LIVE', offline: 'OFFLINE', replay: 'REPLAY' };

    function ui(box, opts) {
        styles();
        const o = Object.assign({}, opts || {});
        const el = document.createElement('div');
        el.className = 'ovfu';
        const top = document.createElement('div'); top.className = 'ovfu-top';
        const av = document.createElement('img'); av.className = 'ovfu-avatar'; av.alt = ''; av.decoding = 'async';
        const name = document.createElement('span'); name.className = 'ovfu-title';
        const chip = document.createElement('span'); chip.className = 'ovfu-chip';
        const btn = (label, icon, fn, key) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ovfu-btn';
            b.dataset.ovfu = key;
            b.setAttribute('aria-label', label); b.title = label; b.innerHTML = icon;
            b.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
            return b;
        };
        const x = o.close ? btn('Close', ICON.close, () => o.close.onClose && o.close.onClose(), 'close') : null;
        top.append(av, name, chip, ...(x ? [x] : []));
        const row = document.createElement('div'); row.className = 'ovfu-row';
        const snd = o.sound ? btn('Turn the sound on', ICON.muted, () => o.sound.onToggle && o.sound.onToggle(), 'sound') : null;
        const cht = o.chat ? btn('Chat', ICON.chat, () => o.chat.onToggle && o.chat.onToggle(), 'chat') : null;
        const opn = o.open && o.open.href ? btn('Open the full page', ICON.open, () => { root.location.href = o.open.href; }, 'open') : null;
        row.append(...[snd, cht, opn].filter(Boolean));
        el.append(top, row);
        // The box keeps its own positioning: no inline style is ever set (the review of #966: an inline relative froze the
        // mover's later dock and float modes, and teardown wiped a newer fixed position). .has-ovfu only makes a box that
        // nothing positions a containing block, at zero specificity, and never a box the mover owns (ov-float.css).
        box.classList.add('has-ovfu');
        const hostLabel = box.getAttribute('aria-label');   // given back on destroy (the review of #966)
        box.append(el);

        const st = { muted: o.sound ? o.sound.muted !== false : false, chatPressed: !!(o.chat && o.chat.pressed) };
        let mutedDrawn = null;
        function paint() {
            name.textContent = o.title || '';
            av.hidden = !o.avatar; if (o.avatar && av.getAttribute('src') !== o.avatar) av.src = o.avatar;
            const s = o.state || '';
            chip.dataset.state = s;
            chip.textContent = s === 'vod' ? (o.time || '') : (CHIP[s] || '');
            chip.hidden = !chip.textContent;
            if (snd) {
                // Leave the glyph node alone unless the sound state changed: updating the time every second otherwise
                // replaces the pressed button's SVG between pointerdown and pointerup and the click never fires.
                if (mutedDrawn !== st.muted) {
                    mutedDrawn = st.muted;
                    snd.innerHTML = st.muted ? ICON.muted : ICON.sound;
                }
                const l = st.muted ? 'Turn the sound on' : 'Mute';
                snd.setAttribute('aria-label', l); snd.title = l;
            }
            if (cht) cht.setAttribute('aria-pressed', String(st.chatPressed));
            box.setAttribute('aria-label', [o.title || 'OpenVibe', CHIP[s] ? CHIP[s].toLowerCase() : '', 'floating'].filter(Boolean).join(', '));
        }
        paint();

        // Its size. The buttons sit at the left, so the box's resize grip (bottom right, 30 px on touch) never takes part
        // of one. A small card (under 260 x 140) puts them in one bottom row, close first, and keeps as many full 44 px
        // targets as fit beside the grip, dropping the least needed first (open, then chat, then sound; close stays).
        const keep = [x, snd, cht, opn].filter(Boolean);
        const size = () => {
            const w = box.clientWidth, h = box.clientHeight;
            const one = !!w && (w < 260 || (!!h && h < 140));
            el.dataset.size = one ? 's' : '';
            const fit = one ? Math.max(1, Math.floor((w - 34) / 48)) : keep.length;   // 4 px + n x (44 + 4) px, then 30 px for the grip
            keep.forEach((b, i) => b.classList.toggle('is-dropped', i >= fit));
        };
        size();
        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
        if (ro) ro.observe(box);

        // shown / hidden
        // hover: a mouse is over the box. While it is, nothing hides them by time (a rejected press, a blur, a touch timer);
        // only the mouse leaving, or the host's hide(), does, and the next move inside brings them back.
        let shownAt = 0, hideT = 0, hover = false;
        const visible = () => el.classList.contains('is-shown');
        function show(ms) {
            if (!visible()) { el.classList.add('is-shown'); shownAt = performance.now(); }
            clearTimeout(hideT);
            if (ms !== Infinity && !hover) hideT = setTimeout(autoHide, ms || 3000);
        }
        // the keyboard in the controls keeps them shown (a tap's focus does not: it would never hide again)
        const keyed = () => { try { return !!el.querySelector(':focus-visible'); } catch { return el.matches(':focus-within'); } };
        function autoHide() { clearTimeout(hideT); if (!keyed() && !hover) el.classList.remove('is-shown'); }
        function hide() { clearTimeout(hideT); el.classList.remove('is-shown'); }
        // still fading in: as long as its own fade takes (0 with motion Off, short with Calm), never a fixed time
        const fadeMs = () => {
            const d = getComputedStyle(el).transitionDuration || '0s';
            return Math.max(0, ...d.split(',').map((v) => (parseFloat(v) || 0) * (/ms$/.test(v.trim()) ? 1 : 1000)));
        };
        const settling = () => !visible() || performance.now() - shownAt < fadeMs();

        // A press on a button while the controls are hidden or fading in shows them, and that one press does nothing:
        // its down, its release or cancel (the box captures it) and its own click, nothing else. A release that makes no
        // click leaves nothing behind (the next press clears it), so the next tap works; the keyboard (a click with
        // detail 0) always does; anything not on a button goes through, so the box's drag and grip still work.
        let held = null, ownClick = null;
        const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
        const onDown = (e) => {
            ownClick = null;
            const onBtn = !!(e.target.closest && e.target.closest('.ovfu-btn'));
            if (settling() && onBtn) {
                held = e.pointerId;
                if (box.setPointerCapture && e.pointerId != null) { try { box.setPointerCapture(e.pointerId); } catch { /* */ } }
                show();
                stop(e);
                return;
            }
            if (e.pointerType !== 'mouse') show();   // a mouse is held by hover below; touch and pen get the timer
        };
        const onUp = (e) => {
            if (held === null || e.pointerId !== held) return;
            held = null;
            ownClick = e.type === 'pointerup' ? { id: e.pointerId, t: performance.now() } : null;
            stop(e);
        };
        const onClick = (e) => {
            const own = ownClick;
            ownClick = null;
            if (!own || e.detail === 0) return;
            // its own click follows its release at once, from the same pointer
            if ((e.pointerId == null || e.pointerId < 0 || e.pointerId === own.id) && performance.now() - own.t < 250) stop(e);
        };
        // 12-21 (the review of f9140b9e: a real mouse on a device whose primary pointer is touch was ignored): the event's own
        // input type decides, never the device's media query; a touch's compatibility events are not pointerType mouse
        const mouse = (e) => e.pointerType === 'mouse';
        const enter = (e) => { if (mouse(e)) { hover = true; show(Infinity); } };
        const move = (e) => { if (mouse(e) && (!hover || !visible())) { hover = true; show(Infinity); } };
        const leave = (e) => { if (e.pointerType === 'mouse' && hover) { hover = false; clearTimeout(hideT); hideT = setTimeout(autoHide, 600); } };
        const focusIn = () => { if (keyed()) show(Infinity); };
        const focusOut = (e) => { if (!el.contains(e.relatedTarget)) { clearTimeout(hideT); hideT = setTimeout(autoHide, 1500); } };
        box.addEventListener('pointerdown', onDown, true);
        box.addEventListener('pointerup', onUp, true);
        box.addEventListener('pointercancel', onUp, true);
        box.addEventListener('click', onClick, true);
        box.addEventListener('pointerenter', enter);
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerleave', leave);
        el.addEventListener('focusin', focusIn);
        el.addEventListener('focusout', focusOut);

        return {
            el,
            update(p) {
                if (!p) return;
                for (const k of ['title', 'avatar', 'state', 'time']) if (k in p) o[k] = p[k];
                if ('muted' in p) st.muted = !!p.muted;
                if ('chatPressed' in p) st.chatPressed = !!p.chatPressed;
                paint();
            },
            show, hide,
            destroy() {
                clearTimeout(hideT);
                if (ro) ro.disconnect();
                box.removeEventListener('pointerdown', onDown, true);
                box.removeEventListener('pointerup', onUp, true);
                box.removeEventListener('pointercancel', onUp, true);
                box.removeEventListener('click', onClick, true);
                box.removeEventListener('pointerenter', enter);
                box.removeEventListener('pointermove', move);
                box.removeEventListener('pointerleave', leave);
                box.classList.remove('has-ovfu');   // never touches the box's own position
                if (hostLabel === null) box.removeAttribute('aria-label'); else box.setAttribute('aria-label', hostLabel);
                el.remove();
            },
        };
    }

    root.OVFloatUI = ui;
})(typeof window !== 'undefined' ? window : globalThis);
