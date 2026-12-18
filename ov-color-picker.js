/*
 * One colour picker for every OpenVibe site (S6).
 *
 * Attach it to a native <input type="color">: the native control stays in the
 * form and in the accessibility tree; the visible control is swatches from the
 * active theme, a hue/saturation area, a hue slider, a hex field, and recent
 * colours. Every change is written back to the native input and fires input +
 * change, so forms keep working unchanged.
 */
(function (root) {
    'use strict';
    const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
    const RECENT_KEY = 'ovcp.recent';
    const TOKENS = ['--accent', '--ok', '--warn', '--bad', '--text-primary', '--bg-card', '--border'];
    const FALLBACK = ['#3b82f6', '#22c55e', '#eab308', '#ef4444', '#a855f7', '#ec4899', '#14b8a6', '#f97316'];

    const norm = value => {
        const m = HEX.exec(String(value || '').trim());
        if (!m) return null;
        let h = m[1].toLowerCase();
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        return '#' + h;
    };
    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const hsv = hex => {
        const [r, g, b] = rgb(hex).map(v => v / 255);
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
    };
    const hexFromHsv = ({ h, s, v }) => {
        const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
        const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return '#' + [r, g, b].map(n => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join('');
    };
    const themeSwatches = () => {
        const css = getComputedStyle(document.documentElement), seen = new Set(), out = [];
        for (const token of TOKENS) {
            const c = norm(css.getPropertyValue(token).trim());
            if (c && !seen.has(c)) { seen.add(c); out.push(c); }
        }
        for (const c of FALLBACK) if (!seen.has(c)) out.push(c);
        return out.slice(0, 12);
    };
    const recents = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(norm).slice(0, 6); } catch { return []; } };
    const remember = color => {
        const next = [color, ...recents().filter(c => c !== color)].slice(0, 6);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
        return next;
    };

    function attach(input) {
        if (!input || input.dataset.ovcpAttached) return null;
        input.dataset.ovcpAttached = '1';
        const wrap = document.createElement('div');
        wrap.className = 'ovcp';
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);
        input.classList.add('ovcp-native');
        if (!input.getAttribute('aria-label') && !(input.labels && input.labels.length)) input.setAttribute('aria-label', 'Colour');

        const preview = document.createElement('button');
        preview.type = 'button'; preview.className = 'ovcp-preview'; preview.setAttribute('aria-label', 'Choose a colour');
        const swatches = document.createElement('div'); swatches.className = 'ovcp-swatches'; swatches.setAttribute('role', 'group'); swatches.setAttribute('aria-label', 'Theme colours');
        const area = document.createElement('div'); area.className = 'ovcp-area'; area.tabIndex = 0; area.setAttribute('role', 'slider'); area.setAttribute('aria-label', 'Saturation and brightness'); area.setAttribute('aria-valuemin', '0'); area.setAttribute('aria-valuemax', '100');
        const marker = document.createElement('span'); marker.className = 'ovcp-marker'; marker.setAttribute('aria-hidden', 'true'); area.appendChild(marker);
        const hue = document.createElement('input'); hue.type = 'range'; hue.className = 'ovcp-hue'; hue.min = '0'; hue.max = '359'; hue.setAttribute('aria-label', 'Hue');
        const hex = document.createElement('input'); hex.type = 'text'; hex.className = 'ovcp-hex'; hex.maxLength = 7; hex.spellcheck = false; hex.setAttribute('aria-label', 'Hex colour');
        const recent = document.createElement('div'); recent.className = 'ovcp-recent'; recent.setAttribute('role', 'group'); recent.setAttribute('aria-label', 'Recent colours');
        wrap.append(preview, swatches, area, hue, hex, recent);

        let hsvState = hsv(norm(input.value) || '#8b5cf6');
        const emit = () => {
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const paint = (color, commit = false) => {
            const c = norm(color); if (!c) return;
            const next = hsv(c);
            // Grey has no hue and black has no saturation: keep the hue the person chose so a
            // later saturation/brightness move stays on that hue instead of jumping to red.
            hsvState = { ...next, h: (next.s === 0 || next.v === 0) ? hsvState.h : next.h };
            wrap.style.setProperty('--ovcp-color', c);
            preview.style.background = c;
            hue.value = String(Math.round(hsvState.h));
            hex.value = c;
            marker.style.left = (hsvState.s * 100) + '%';
            marker.style.top = ((1 - hsvState.v) * 100) + '%';
            area.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hexFromHsv({ h: hsvState.h, s: 1, v: 1 })})`;
            area.setAttribute('aria-valuetext', c);
            if (input.value.toLowerCase() !== c) input.value = c;
            if (commit) emit();
        };
        const choose = (color, commit = true) => { if (input.matches(':disabled')) return; paint(color); if (commit) remember(color); paintRecent(); };
        const paintRecent = () => {
            recent.replaceChildren();
            for (const c of recents()) {
                const b = document.createElement('button'); b.type = 'button'; b.className = 'ovcp-dot'; b.style.background = c; b.title = c; b.setAttribute('aria-label', 'Use ' + c);
                b.addEventListener('click', () => choose(c)); recent.appendChild(b);
            }
            recent.hidden = !recent.childElementCount;
        };
        const addSwatch = c => {
            const b = document.createElement('button'); b.type = 'button'; b.className = 'ovcp-dot'; b.style.background = c; b.title = c; b.setAttribute('aria-label', 'Use ' + c);
            b.addEventListener('click', () => choose(c)); swatches.appendChild(b);
        };
        const syncDisabled = () => {
            const off = input.matches(':disabled');
            wrap.classList.toggle('is-disabled', off);
            wrap.setAttribute('aria-disabled', off ? 'true' : 'false');
            for (const control of wrap.querySelectorAll('button, input')) if (control !== input) control.disabled = off;
            area.tabIndex = off ? -1 : 0;
            area.setAttribute('aria-disabled', off ? 'true' : 'false');
        };
        try {
            const observer = new MutationObserver(syncDisabled);
            observer.observe(input, { attributes: true, attributeFilter: ['disabled'] });
            // A control can sit inside nested fieldsets; every disabled ancestor matters.
            let group = input.parentElement;
            while (group) {
                if (group.tagName === 'FIELDSET') observer.observe(group, { attributes: true, attributeFilter: ['disabled'] });
                group = group.parentElement;
            }
        } catch { /* */ }
        themeSwatches().forEach(addSwatch);
        paint(input.value || '#8b5cf6'); paintRecent(); syncDisabled();

        preview.addEventListener('click', () => { hex.focus(); hex.select(); });
        const setHue = (commit) => { hsvState = { ...hsvState, h: Number(hue.value) }; choose(hexFromHsv(hsvState), commit); };
        hue.addEventListener('input', () => setHue(false));
        hue.addEventListener('change', () => setHue(true));
        hex.addEventListener('change', () => { const c = norm(hex.value); if (c) choose(c); else hex.value = input.value; });
        area.addEventListener('pointerdown', event => {
            area.setPointerCapture(event.pointerId);
            const move = e => {
                const r = area.getBoundingClientRect();
                const s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                const v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
                choose(hexFromHsv({ ...hsvState, s, v }));
            };
            move(event); area.onpointermove = move;
            area.onpointerup = () => { area.onpointermove = area.onpointerup = null; };
        });
        area.addEventListener('keydown', event => {
            const step = event.shiftKey ? 0.1 : 0.02;
            let { s, v } = hsvState;
            if (event.key === 'ArrowLeft') s = Math.max(0, s - step);
            else if (event.key === 'ArrowRight') s = Math.min(1, s + step);
            else if (event.key === 'ArrowUp') v = Math.min(1, v + step);
            else if (event.key === 'ArrowDown') v = Math.max(0, v - step);
            else return;
            event.preventDefault(); choose(hexFromHsv({ ...hsvState, s, v }));
        });
        return { input, wrap, choose };
    }

    function init(rootNode = document) {
        return [...rootNode.querySelectorAll('input[type="color"]:not([data-ovcp-attached])')].map(attach).filter(Boolean);
    }
    const api = { attach, init };
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.OpenVibeColorPicker = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init(), { once: true });
    else init();
})(typeof window !== 'undefined' ? window : globalThis);
