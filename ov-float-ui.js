/**
 * ov-float-ui.js: the one look of every floating player (12-21, the owner, a screenshot of two floating players on one page:
 * "Why so different"). OVFloat (ov-float.js) moves a box; this draws what is on it, the same for the live card
 * (overlay.js), the video that comes along (mini.js), Live's live mini player and the PiPs:
 *
 *   const ui = OVFloat.ui(box, { title, avatar, state, time, sound, chat, open, close });
 *     title    the channel or the video          avatar  its picture (optional)
 *     state    'live' | 'offline' | 'replay' | 'vod' | ''   (the chip: LIVE, OFFLINE, REPLAY, or `time` for a VOD)
 *     sound    { muted, onToggle() }              chat   { pressed, onToggle() }
 *     open     { href } (back to the full page)   close  { onClose() }
 *   ui.update({ title, avatar, state, time, muted, chatPressed }) · ui.show() · ui.hide() · ui.destroy()
 *
 * - One header (avatar, title, the state chip, close) and one row (sound, chat, open), always in that order, each a
 *   44 px target, the same glyphs and the same gradient on every site.
 * - The state is what is shown: callers update it from the truth (an embed's state message, the video's own events),
 *   so a card never says LIVE over an offline picture.
 * - It fades like the players: shown on hover (a mouse) or a tap (touch, then 3 s), hidden while the picture plays.
 *   A press while it is hidden or still fading in only shows it: no button acts and the click that follows is dropped
 *   (the owner, 12-21: "you can accidentally tap … even tho you didn't even see the controls yet").
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const CSS_REV = { 'ov-float-ui.css': 'c8eeb1b4f96c' };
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
    const fine = () => { try { return matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; } };

    function ui(box, opts) {
        styles();
        const o = Object.assign({}, opts || {});
        const el = document.createElement('div');
        el.className = 'ovfu';
        const top = document.createElement('div'); top.className = 'ovfu-top';
        const av = document.createElement('img'); av.className = 'ovfu-avatar'; av.alt = ''; av.decoding = 'async';
        const name = document.createElement('span'); name.className = 'ovfu-title';
        const chip = document.createElement('span'); chip.className = 'ovfu-chip';
        const btn = (label, icon, fn, cls) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ovfu-btn' + (cls ? ' ' + cls : '');
            b.setAttribute('aria-label', label); b.title = label; b.innerHTML = icon;
            b.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
            return b;
        };
        const x = o.close ? btn('Close', ICON.close, () => o.close.onClose && o.close.onClose(), 'ovfu-close') : null;
        top.append(av, name, chip, ...(x ? [x] : []));
        const row = document.createElement('div'); row.className = 'ovfu-row';
        let snd = null, cht = null;
        if (o.sound) { snd = btn('Turn the sound on', ICON.muted, () => o.sound.onToggle && o.sound.onToggle()); snd.dataset.ovfu = 'sound'; row.append(snd); }
        if (o.chat) { cht = btn('Chat', ICON.chat, () => o.chat.onToggle && o.chat.onToggle()); cht.dataset.ovfu = 'chat'; row.append(cht); }
        if (o.open && o.open.href) { const a = btn('Open the full page', ICON.open, () => { root.location.href = o.open.href; }); a.dataset.ovfu = 'open'; row.append(a); }
        el.append(top, row);
        box.classList.add('has-ovfu');
        box.append(el);

        const st = { muted: o.sound ? o.sound.muted !== false : false, chatPressed: !!(o.chat && o.chat.pressed) };
        function paint() {
            name.textContent = o.title || '';
            av.hidden = !o.avatar; if (o.avatar && av.getAttribute('src') !== o.avatar) av.src = o.avatar;
            const s = o.state || '';
            chip.dataset.state = s;
            chip.textContent = s === 'vod' ? (o.time || '') : (CHIP[s] || '');
            chip.hidden = !chip.textContent;
            if (snd) {
                snd.innerHTML = st.muted ? ICON.muted : ICON.sound;
                const l = st.muted ? 'Turn the sound on' : 'Mute';
                snd.setAttribute('aria-label', l); snd.title = l;
            }
            if (cht) cht.setAttribute('aria-pressed', String(st.chatPressed));
            box.setAttribute('aria-label', [o.title || 'OpenVibe', CHIP[s] ? CHIP[s].toLowerCase() : '', 'floating'].filter(Boolean).join(', '));
        }
        paint();

        // shown / hidden, and the press that only shows it
        let shownAt = 0, hideT = 0, drop = 0, held = false;
        const visible = () => el.classList.contains('is-shown');
        function show(ms) {
            if (!visible()) { el.classList.add('is-shown'); shownAt = performance.now(); }
            clearTimeout(hideT);
            if (ms !== Infinity) hideT = setTimeout(hide, ms || 3000);
        }
        function hide() { clearTimeout(hideT); el.classList.remove('is-shown'); }
        const settling = () => !visible() || performance.now() - shownAt < 300;
        const guard = (e) => {
            const now = performance.now();
            if (held && /^(pointerup|pointercancel|touchend|mouseup)$/.test(e.type)) { held = false; drop = now + 350; return; }
            if (/^(pointerdown|touchstart|mousedown)$/.test(e.type) && now > drop) {
                if (settling()) { drop = Infinity; held = true; show(); } else show();
            }
            // the layer catches every press (a tap on hidden controls must not reach the picture or the embed under it); while a
            // press only shows it, no button acts (a drag still reaches OVFloat on the box: only button presses are dropped)
            if (now < drop && e.target.closest && e.target.closest('.ovfu-btn')) { e.preventDefault(); e.stopImmediatePropagation(); }
        };
        ['pointerdown', 'touchstart', 'mousedown', 'pointerup', 'pointercancel', 'touchend', 'mouseup', 'click']
            .forEach((t) => box.addEventListener(t, guard, { capture: true, passive: false }));
        const enter = () => { if (fine()) show(Infinity); };
        const leave = () => { if (fine()) hideT = setTimeout(hide, 600); };
        box.addEventListener('mouseenter', enter);
        box.addEventListener('mouseleave', leave);
        el.addEventListener('focusin', () => show(Infinity));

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
                ['pointerdown', 'touchstart', 'mousedown', 'pointerup', 'pointercancel', 'touchend', 'mouseup', 'click']
                    .forEach((t) => box.removeEventListener(t, guard, { capture: true }));
                box.removeEventListener('mouseenter', enter); box.removeEventListener('mouseleave', leave);
                box.classList.remove('has-ovfu');
                el.remove();
            },
        };
    }

    root.OVFloat = root.OVFloat || {};
    root.OVFloat.ui = ui;
})(typeof window !== 'undefined' ? window : globalThis);
