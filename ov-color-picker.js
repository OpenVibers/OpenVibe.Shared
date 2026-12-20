/*
 * openvibe-shared/ov-color-picker.js: OpenVibe's own colour field, on every site (S6; the owner, 12-17: "custom colour
 * picker … no native"). The look is ov-color-picker.css; docs/forms.md describes it.
 *
 * Every <input type="color"> becomes a field (its colour, its hex, a chevron) that opens OpenVibe's colour panel: a
 * pop-over under the field on a computer, a sheet from the bottom on a phone (the same rule as the select's list). The
 * panel has a saturation/brightness area, a hue slider, the hex (paste "#abc", "abcdef" or "rgb(1, 2, 3)"), the
 * colour you had beside the new one (press it to go back), the theme's colours and a palette, your recent colours, and
 * on a browser that has one, a screen eyedropper.
 *
 * The native input stays in the form and holds the value: a form posts what it posted before, `input.value = …` is
 * drawn, and dragging fires `input` (a live preview) while a choice fires `change`. Its label, its name and its
 * disabled state (its own or a fieldset's) keep working. With no script the page has the browser's own control.
 *
 *   On the input:  data-ov-native        keep the browser's own control (also on any ancestor, or <html data-ov-forms="off">)
 *                  data-ov-contrast      say when the colour is hard to read as text on this theme ("text" is the default)
 *                  data-ov-title="…"     the panel's title (else the input's label)
 *   OpenVibeColorPicker.init(root)      every colour input under root (it also watches for new ones)
 *   OpenVibeColorPicker.attach(input)   one input; returns { input, field, open, close, choose }
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OpenVibeColorPicker) return;
    const doc = root.document;
    const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
    const RGB = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i;
    const RECENT_KEY = 'ovcp.recent';
    const PHONE = '(max-width: 640px), (pointer: coarse) and (max-width: 900px)';
    const TOKENS = ['--accent', '--accent-light', '--success', '--warning', '--danger', '--info', '--live-red', '--text-primary'];
    const PALETTE = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6', '#06b6d4',
        '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#fb7185', '#a16207',
        '#78716c', '#64748b', '#94a3b8', '#ffffff', '#111827'];
    const SWATCHES = { popover: 18, sheet: 21 };   // full rows: 2 of 9 on a computer, 3 of 7 on a phone
    const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    const DROP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5l4 4M17 3l4 4-3 3-4-4zM13.5 7.5l-8 8V19h3.5l8-8"/></svg>';

    // ── colour arithmetic ──
    const norm = (value) => {
        const s = String(value == null ? '' : value).trim();
        const m = HEX.exec(s);
        if (m) {
            let h = m[1].toLowerCase();
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            return '#' + h;
        }
        const r = RGB.exec(s);
        if (r && [r[1], r[2], r[3]].every((n) => Number(n) <= 255)) return '#' + [r[1], r[2], r[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
        return null;
    };
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const hsv = (hex) => {
        const [r, g, b] = rgb(hex).map((v) => v / 255);
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
    };
    const fromHsv = ({ h, s, v }) => {
        const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
        const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return '#' + [r, g, b].map((n) => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join('');
    };
    const lum = (hex) => {
        const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const ink = (hex) => (ratio(hex, '#ffffff') >= ratio(hex, '#000000') ? '#ffffff' : '#000000');
    const upper = (hex) => hex.toUpperCase();
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

    /** A theme token as a hex colour (a token may be any CSS colour: the browser resolves it). */
    let probe = null;
    function tokenHex(css, name) {
        const raw = css.getPropertyValue(name).trim();
        if (!raw) return null;
        const direct = norm(raw);
        if (direct) return direct;
        if (!probe) { probe = doc.createElement('span'); probe.style.display = 'none'; }
        if (!probe.isConnected) doc.body.appendChild(probe);
        probe.style.color = ''; probe.style.color = raw;
        return probe.style.color ? norm(getComputedStyle(probe).color) : null;
    }
    function swatchList(count) {
        const css = getComputedStyle(doc.documentElement), seen = new Set(), theme = [], rest = [];
        for (const t of TOKENS) { const c = tokenHex(css, t); if (c && !seen.has(c)) { seen.add(c); theme.push(c); } }
        for (const c of PALETTE) if (!seen.has(c)) { seen.add(c); rest.push(c); }
        return { theme, all: theme.concat(rest).slice(0, count) };
    }
    const pageBg = () => tokenHex(getComputedStyle(doc.documentElement), '--bg-primary') || norm(getComputedStyle(doc.body).backgroundColor) || '#0b0f16';

    const recents = () => { try { return JSON.parse(root.localStorage.getItem(RECENT_KEY) || '[]').map(norm).filter(Boolean).slice(0, 9); } catch { return []; } };
    const remember = (c) => {
        const next = [c, ...recents().filter((x) => x !== c)].slice(0, 9);
        try { root.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    };

    const el = (tag, cls, attrs) => {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (attrs) for (const k of Object.keys(attrs)) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
        return n;
    };
    const phone = () => !!(root.matchMedia && root.matchMedia(PHONE).matches);
    const skip = (input) => doc.documentElement.getAttribute('data-ov-forms') === 'off' || !!input.closest('[data-ov-native]');
    const POPOVER = typeof root.HTMLElement === 'function' && typeof root.HTMLElement.prototype.showPopover === 'function';
    const nativeValue = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
    let openOne = null;

    function labelOf(input) {
        if (input.dataset.ovTitle) return input.dataset.ovTitle;
        const l = input.labels && input.labels[0];
        const t = (l && l.textContent.trim()) || input.getAttribute('aria-label') || input.title || '';
        return t.replace(/\s+/g, ' ').slice(0, 60) || 'Colour';
    }

    function attach(input) {
        if (!input || input.type !== 'color' || input.dataset.ovcpAttached || skip(input)) return null;
        input.dataset.ovcpAttached = '1';
        const name = labelOf(input);
        const contrast = input.hasAttribute('data-ov-contrast');

        // ── the field, where the input was ──
        const wrap = el('span', 'ovcp');
        input.parentNode.insertBefore(wrap, input);
        const field = el('button', 'ovcp-field', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
        const chip = el('span', 'ovcp-chip', { 'aria-hidden': 'true' });
        const value = el('span', 'ovcp-value');
        const chev = el('span', 'ovcp-chev', { 'aria-hidden': 'true' });
        chev.innerHTML = CHEV;
        field.append(chip, value, chev);
        wrap.append(input, field);
        input.classList.add('ovcp-native');
        input.tabIndex = -1;
        input.setAttribute('aria-hidden', 'true');

        // ── the panel, built once and put on the page while it is open ──
        const id = `ovcp-${Math.random().toString(36).slice(2, 8)}`;
        const panel = el('div', 'ovcp-panel', { id, role: 'dialog', 'aria-label': name });
        field.setAttribute('aria-controls', id);
        const head = el('div', 'ovcp-head', { 'data-ov-sheet-head': '' });
        head.innerHTML = '<span class="ovcp-grip" aria-hidden="true"></span>';
        const title = el('span', 'ovcp-title'); title.textContent = name;
        const done = el('button', 'ovcp-done', { type: 'button' }); done.textContent = 'Done';
        head.append(title, done);
        const area = el('div', 'ovcp-area', { role: 'slider', tabindex: '0', 'aria-label': 'Saturation and brightness', 'aria-valuemin': '0', 'aria-valuemax': '100' });
        const marker = el('span', 'ovcp-marker', { 'aria-hidden': 'true' });
        area.appendChild(marker);
        const hue = el('div', 'ovcp-hue', { role: 'slider', tabindex: '0', 'aria-label': 'Hue', 'aria-valuemin': '0', 'aria-valuemax': '359' });
        const thumb = el('span', 'ovcp-thumb', { 'aria-hidden': 'true' });
        hue.appendChild(thumb);
        const row = el('div', 'ovcp-row');
        const was = el('button', 'ovcp-was', { type: 'button' });
        const wasOld = el('span', 'ovcp-was-old'), wasNew = el('span', 'ovcp-was-new');
        was.append(wasOld, wasNew);
        const hexBox = el('label', 'ovcp-hexbox');
        const hash = el('span', 'ovcp-hash', { 'aria-hidden': 'true' }); hash.textContent = '#';
        const hex = el('input', 'ovcp-hex', { type: 'text', inputmode: 'text', maxlength: '24', spellcheck: 'false', autocomplete: 'off', 'aria-label': `${name}, hex` });
        hexBox.append(hash, hex);
        row.append(was, hexBox);
        let drop = null;
        if (typeof root.EyeDropper === 'function') {
            drop = el('button', 'ovcp-drop', { type: 'button', 'aria-label': 'Pick a colour from the screen', title: 'Pick from the screen' });
            drop.innerHTML = DROP;
            row.appendChild(drop);
        }
        const note = el('p', 'ovcp-note', { role: 'status' }); note.hidden = true;
        const swatches = el('div', 'ovcp-swatches', { role: 'group', 'aria-label': 'Theme and palette colours' });
        const recentBox = el('div', 'ovcp-group');
        const recentLabel = el('span', 'ovcp-label'); recentLabel.textContent = 'Recent';
        const recent = el('div', 'ovcp-recent', { role: 'group', 'aria-label': 'Recent colours' });
        recentBox.append(recentLabel, recent);
        panel.append(head, area, hue, row, note, swatches, recentBox);

        // ── state ──
        let state = hsv(norm(nativeValue.get.call(input)) || '#000000');
        let start = null;            // the colour when the panel opened
        let surface = null, anchored = null, scrim = null, sheet = false;

        function paintField(c) {
            chip.style.background = c;
            value.textContent = upper(c);
            field.setAttribute('aria-label', `${name}: ${upper(c)}`);
        }
        function paintPanel(c) {
            panel.style.setProperty('--ovcp-c', c);
            panel.style.setProperty('--ovcp-hue', fromHsv({ h: state.h, s: 1, v: 1 }));
            marker.style.left = `${state.s * 100}%`;
            marker.style.top = `${(1 - state.v) * 100}%`;
            thumb.style.left = `${(state.h / 359) * 100}%`;
            area.setAttribute('aria-valuenow', String(Math.round(state.s * 100)));
            area.setAttribute('aria-valuetext', `${upper(c)}: saturation ${Math.round(state.s * 100)}%, brightness ${Math.round(state.v * 100)}%`);
            hue.setAttribute('aria-valuenow', String(Math.round(state.h)));
            hue.setAttribute('aria-valuetext', `${Math.round(state.h)} degrees`);
            if (doc.activeElement !== hex) hex.value = c.slice(1).toUpperCase();
            hexBox.classList.remove('is-bad');
            wasNew.style.background = c;
            for (const d of panel.querySelectorAll('.ovcp-dot')) d.setAttribute('aria-pressed', d.dataset.c === c ? 'true' : 'false');
            if (contrast) {
                const r = ratio(c, pageBg());
                note.hidden = r >= 3;
                note.textContent = r >= 3 ? '' : `Hard to read as text on this theme (${r.toFixed(1)}:1)`;
            }
        }
        /** Draw a colour everywhere; fire input (live) or input + change (a choice). */
        function set(c, how) {
            c = norm(c);
            if (!c || input.matches(':disabled')) return;
            const before = nativeValue.get.call(input).toLowerCase();
            nativeValue.set.call(input, c);
            paintField(c);
            if (panel.isConnected) paintPanel(c);
            if (how && before !== c) input.dispatchEvent(new Event('input', { bubbles: true }));
            if (how === 'commit') { input.dispatchEvent(new Event('change', { bubbles: true })); remember(c); drawRecent(); }
        }
        const fromState = (how) => set(fromHsv(state), how);
        /** A colour from outside the area and slider: its hue is kept where a grey or black has none. */
        function take(c, how) {
            c = norm(c); if (!c) return;
            const next = hsv(c);
            state = { ...next, h: (next.s === 0 || next.v === 0) ? state.h : next.h };
            set(c, how);
        }

        // The page may set input.value itself: it is drawn.
        try {
            Object.defineProperty(input, 'value', {
                configurable: true,
                get() { return nativeValue.get.call(this); },
                set(v) { nativeValue.set.call(this, v); const c = norm(nativeValue.get.call(this)); if (c) { const n = hsv(c); state = { ...n, h: (n.s === 0 || n.v === 0) ? state.h : n.h }; paintField(c); if (panel.isConnected) paintPanel(c); } },
            });
        } catch { /* a frozen input keeps the plain property */ }

        function dot(c, label) {
            const b = el('button', 'ovcp-dot', { type: 'button', 'aria-label': `${label} ${upper(c)}`, 'aria-pressed': 'false', 'data-c': c });
            b.style.setProperty('--ovcp-dot', c);
            b.style.setProperty('--ovcp-ink', ink(c));
            b.innerHTML = CHECK;
            return b;
        }
        function drawSwatches() {
            const { theme, all } = swatchList(sheet ? SWATCHES.sheet : SWATCHES.popover);
            swatches.replaceChildren(...all.map((c) => dot(c, theme.includes(c) ? 'Theme colour' : 'Colour')));
        }
        function drawRecent() {
            const list = recents();
            recent.replaceChildren(...list.map((c) => dot(c, 'Recent colour')));
            recentBox.hidden = !list.length;
        }

        // ── open and close ──
        function open() {
            if (input.matches(':disabled') || panel.isConnected) return;
            if (openOne && openOne !== api) openOne.close();
            openOne = api;
            sheet = phone();
            start = norm(nativeValue.get.call(input)) || fromHsv(state);
            drawSwatches(); drawRecent();
            panel.classList.toggle('is-sheet', sheet);
            panel.setAttribute('aria-modal', sheet ? 'true' : 'false');
            wasOld.style.background = start;
            was.setAttribute('aria-label', `Back to ${upper(start)}`);
            was.title = `Back to ${upper(start)}`;
            const host = field.closest('dialog[open]') || (doc.fullscreenElement && doc.fullscreenElement.contains(field) ? doc.fullscreenElement : null) || doc.body;
            if (sheet) {
                scrim = el('div', 'ovcp-scrim', { 'aria-hidden': 'true' });
                scrim.addEventListener('click', () => close(true));
                host.appendChild(scrim);
                if (POPOVER) { scrim.setAttribute('popover', 'manual'); try { scrim.showPopover(); } catch { scrim.removeAttribute('popover'); } }
            }
            host.appendChild(panel);
            paintPanel(start);
            const S = root.OVSurfaces;
            if (S) {
                anchored = S.anchor(panel, field, { place: 'bottom-start', gap: 6, margin: 8, sheet, onLost: () => close(false) });
                surface = sheet ? S.sheet({ el: panel, opener: field, header: head, close: () => close(true) })
                    : S.popover({ el: panel, trigger: field, close: () => close(false) });
                if (surface) surface.open();
            } else place();
            field.setAttribute('aria-expanded', 'true');
            requestAnimationFrame(() => {
                panel.classList.add('is-open');
                if (scrim) scrim.classList.add('is-open');
                (sheet ? panel : area).focus({ preventScroll: true });
            });
        }
        function close(focusField) {
            if (!panel.isConnected) return;
            if (openOne === api) openOne = null;
            const s = surface, a = anchored; surface = null; anchored = null;
            if (a) a.release();
            if (s && s.close) try { s.close(); } catch { /* closed */ }
            if (s && s.destroy) try { s.destroy(); } catch { /* gone */ }
            panel.classList.remove('is-open');
            if (POPOVER && panel.hasAttribute('popover')) { try { panel.hidePopover(); } catch { /* closed */ } panel.removeAttribute('popover'); }
            panel.remove();
            for (const k of ['left', 'top', 'position', 'maxHeight', 'maxWidth']) panel.style[k] = '';
            if (scrim) { const sc = scrim; scrim = null; try { if (sc.hasAttribute('popover')) sc.hidePopover(); } catch { /* closed */ } sc.remove(); }
            field.setAttribute('aria-expanded', 'false');
            const c = norm(nativeValue.get.call(input));
            if (c && start && c !== start) { remember(c); }
            if (focusField !== false) try { field.focus({ preventScroll: true }); } catch { /* gone */ }
        }
        /** Without the shared surfaces (a page with no navbar): under the field, or above it when there is more room there. */
        function place() {
            panel.style.position = 'fixed';
            const r = field.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
            const vw = root.innerWidth, vh = root.innerHeight;
            const below = vh - r.bottom, up = below < h + 12 && r.top > below;
            panel.style.left = `${Math.round(clamp(r.left, 8, Math.max(8, vw - w - 8)))}px`;
            panel.style.top = `${Math.round(up ? Math.max(8, r.top - h - 6) : Math.min(r.bottom + 6, vh - h - 8))}px`;
        }

        // ── the field ──
        field.addEventListener('click', () => (panel.isConnected ? close() : open()));
        field.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } });
        // The label (and a script) still reach the input: its own dialog never opens, ours does.
        input.addEventListener('click', (e) => { e.preventDefault(); open(); });
        input.addEventListener('focus', () => { try { field.focus({ preventScroll: true }); } catch { /* */ } });

        // ── the panel ──
        done.addEventListener('click', () => close(true));
        panel.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
            else if (e.key === 'Tab' && !sheet) {
                // A pop-over is part of the page's order: Tab past its last control closes it and moves on.
                const all = [...panel.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex="0"]')].filter((n) => n.offsetParent !== null);
                if (!all.length) return;
                const first = all[0], last = all[all.length - 1];
                if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); close(true); }
                else if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); close(true); }
            }
        });
        const drag = (node, onMove) => {
            node.addEventListener('pointerdown', (e) => {
                if (e.button > 0 || input.matches(':disabled')) return;
                e.preventDefault();
                node.focus({ preventScroll: true });
                try { node.setPointerCapture(e.pointerId); } catch { /* */ }
                node.classList.add('is-dragging');
                onMove(e);
                const move = (ev) => { if (ev.pointerId === e.pointerId) onMove(ev); };
                const up = (ev) => {
                    if (ev.pointerId !== e.pointerId) return;
                    node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up);
                    node.classList.remove('is-dragging');
                    fromState('commit');
                };
                node.addEventListener('pointermove', move); node.addEventListener('pointerup', up); node.addEventListener('pointercancel', up);
            });
        };
        drag(area, (e) => {
            const r = area.getBoundingClientRect();
            state = { ...state, s: clamp((e.clientX - r.left) / r.width, 0, 1), v: clamp(1 - (e.clientY - r.top) / r.height, 0, 1) };
            fromState('live');
        });
        drag(hue, (e) => {
            const r = hue.getBoundingClientRect();
            state = { ...state, h: clamp(((e.clientX - r.left) / r.width) * 359, 0, 359) };
            fromState('live');
        });
        area.addEventListener('keydown', (e) => {
            const step = e.shiftKey ? 0.1 : 0.02;
            let { s, v } = state;
            if (e.key === 'ArrowLeft') s -= step; else if (e.key === 'ArrowRight') s += step;
            else if (e.key === 'ArrowUp') v += step; else if (e.key === 'ArrowDown') v -= step;
            else if (e.key === 'Home') s = 0; else if (e.key === 'End') s = 1;
            else if (e.key === 'PageUp') v = 1; else if (e.key === 'PageDown') v = 0;
            else return;
            e.preventDefault();
            state = { ...state, s: clamp(s, 0, 1), v: clamp(v, 0, 1) };
            fromState('commit');
        });
        hue.addEventListener('keydown', (e) => {
            const step = e.shiftKey ? 15 : 1;
            let h = state.h;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') h -= step; else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') h += step;
            else if (e.key === 'Home') h = 0; else if (e.key === 'End') h = 359;
            else if (e.key === 'PageUp') h += 30; else if (e.key === 'PageDown') h -= 30;
            else return;
            e.preventDefault();
            state = { ...state, h: clamp(h, 0, 359) };
            fromState('commit');
        });
        hex.addEventListener('input', () => {
            const c = norm(hex.value) || norm('#' + hex.value.replace(/^#/, ''));
            hexBox.classList.toggle('is-bad', !c && hex.value.trim().length >= 3);
            if (c) take(c, 'live');
        });
        const commitHex = () => {
            const c = norm(hex.value) || norm('#' + hex.value.replace(/^#/, ''));
            if (c) take(c, 'commit');
            hex.value = nativeValue.get.call(input).slice(1).toUpperCase();
            hexBox.classList.remove('is-bad');
        };
        hex.addEventListener('change', commitHex);
        hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitHex(); } });
        hex.addEventListener('focus', () => hex.select());
        was.addEventListener('click', () => { if (start) take(start, 'commit'); });
        panel.addEventListener('click', (e) => {
            const d = e.target.closest && e.target.closest('.ovcp-dot');
            if (d && panel.contains(d)) take(d.dataset.c, 'commit');
        });
        if (drop) drop.addEventListener('click', async () => {
            try { const r = await new root.EyeDropper().open(); if (r && r.sRGBHex) take(r.sRGBHex, 'commit'); } catch { /* the person cancelled */ }
        });

        // ── disabled, its own or a fieldset's ──
        function syncDisabled() {
            const off = input.matches(':disabled');
            field.disabled = off;
            wrap.classList.toggle('is-disabled', off);
            if (off) close(false);
        }
        try {
            const mo = new MutationObserver(syncDisabled);
            mo.observe(input, { attributes: true, attributeFilter: ['disabled'] });
            for (let g = input.parentElement; g; g = g.parentElement) if (g.tagName === 'FIELDSET') mo.observe(g, { attributes: true, attributeFilter: ['disabled'] });
        } catch { /* */ }
        const form = input.form;
        if (form) form.addEventListener('reset', () => setTimeout(() => take(nativeValue.get.call(input), null), 0));

        const api = { input, field, panel, open, close, choose: (c) => take(c, 'commit') };
        paintField(norm(nativeValue.get.call(input)) || '#000000');
        syncDisabled();
        return api;
    }

    function init(scope) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        const list = base.matches && base.matches('input[type="color"]') ? [base] : [...base.querySelectorAll('input[type="color"]:not([data-ovcp-attached])')];
        return list.map(attach).filter(Boolean);
    }

    // Closing on a press elsewhere and on Escape, when the shared surfaces are not on the page.
    doc.addEventListener('pointerdown', (e) => {
        if (!openOne || root.OVSurfaces) return;
        if (!openOne.panel.contains(e.target) && !openOne.field.contains(e.target)) openOne.close(false);
    }, true);
    root.addEventListener('resize', () => { if (openOne && !root.OVSurfaces) openOne.close(false); });

    // New markup (a dialog, a route a script drew): its colour inputs are looked at once the page is quiet again.
    let soon = 0;
    function watch() {
        if (typeof root.MutationObserver !== 'function' || !doc.body) return;
        new root.MutationObserver((records) => {
            for (const r of records) for (const n of r.addedNodes) {
                if (n.nodeType === 1 && (n.tagName === 'INPUT' || (n.firstElementChild && n.querySelector('input[type="color"]')))) {
                    if (!soon) soon = setTimeout(() => { soon = 0; init(doc); }, 60);
                    return;
                }
            }
        }).observe(doc.body, { childList: true, subtree: true });
    }

    const api = { attach, init, _test: { norm, hsv, fromHsv, ratio } };
    root.OpenVibeColorPicker = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
    const start = () => { init(doc); watch(); };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})(typeof window !== 'undefined' ? window : globalThis);
