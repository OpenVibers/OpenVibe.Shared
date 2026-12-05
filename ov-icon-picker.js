/*
 * openvibe-shared/ov-icon-picker.js — pick an icon from OpenVibe's glyph set (4.366.0; the owner, 2026-12-05: "we need
 * more icons on the UI … a modular system for icons so people can set icons for stuff … customize it").
 *
 *   <input name="icon" data-ov-icon-picker value="horn">       a form field that holds a glyph name
 *   OVIconPicker.enhance(root?)                                 every such field under root becomes a button showing
 *                                                               its icon and name; pressing it opens the picker
 *   OVIconPicker.open({ value, onPick })                        the picker by itself
 *
 * The picker: a search that keeps its focus while you type, a grid of every glyph (OVGlyphs.names(), drawn with
 * OVGlyphs.icon), "No icon" first. A bottom sheet on a phone, a popover under the button on a computer. Arrow keys move
 * through the grid, Enter picks, Esc closes. A pick writes the name into the field and fires input and change. Needs
 * ov-glyphs.js on the page (every site's navbar loads it).
 */
(function () {
    'use strict';
    if (typeof window === 'undefined' || window.OVIconPicker) return;
    const CSS = `
.ovip-btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px 0 10px;border:1px solid var(--border,#2a3a55);border-radius:12px;background:var(--bg-card,#131c2e);color:var(--text-primary,#e6edf7);font:inherit;font-weight:600;cursor:pointer}
.ovip-btn:hover,.ovip-btn:focus-visible{border-color:var(--accent,#4f7cff);outline:0}
.ovip-btn .ovip-cur{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:7px;background:color-mix(in srgb,var(--accent,#4f7cff) 14%,transparent);color:var(--accent,#4f7cff)}
.ovip-btn .ovip-name{color:var(--text-secondary,#96a7c2);font-weight:500}
.ovip{position:fixed;z-index:2147483000;display:grid;grid-template-rows:auto minmax(0,1fr);gap:10px;width:min(420px,calc(100vw - 24px));max-height:min(460px,70vh);padding:12px;border:1px solid var(--border,#2a3a55);border-radius:16px;background:var(--bg-card,#131c2e);color:var(--text-primary,#e6edf7);box-shadow:0 24px 60px -20px rgba(0,0,0,.6);animation:ovip-in .18s cubic-bezier(.2,.8,.2,1)}
.ovip.is-sheet{left:0;right:0;bottom:0;width:auto;max-height:72vh;border-radius:20px 20px 0 0;padding-bottom:max(12px,env(safe-area-inset-bottom));animation:ovip-up .24s cubic-bezier(.2,.8,.2,1)}
@keyframes ovip-in{from{opacity:0;transform:translateY(calc(-6px * var(--ov-move,1)))}}
@keyframes ovip-up{from{transform:translateY(100%)}}
html[data-ov-motion="off"] .ovip{animation:none}
.ovip input{width:100%;box-sizing:border-box;min-height:44px;padding:0 12px;border:1px solid var(--border,#2a3a55);border-radius:12px;background:var(--bg-primary,#0b1220);color:inherit;font:inherit}
.ovip-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:6px;overflow-y:auto;overscroll-behavior:contain;padding:2px}
.ovip-grid button{display:grid;place-items:center;aspect-ratio:1;min-height:44px;border:1px solid transparent;border-radius:12px;background:color-mix(in srgb,var(--text-primary,#fff) 5%,transparent);color:inherit;cursor:pointer;font-size:22px}
.ovip-grid button:hover,.ovip-grid button:focus-visible{border-color:var(--accent,#4f7cff);background:color-mix(in srgb,var(--accent,#4f7cff) 14%,transparent);outline:0}
.ovip-grid button[aria-pressed="true"]{border-color:var(--accent,#4f7cff);color:var(--accent,#4f7cff)}
.ovip-grid .ovip-none{font-size:12px;font-weight:700;color:var(--text-secondary,#96a7c2)}
.ovip-empty{grid-column:1/-1;padding:18px 4px;text-align:center;color:var(--text-secondary,#96a7c2)}
.ovip-scrim{position:fixed;inset:0;z-index:2147482999;background:rgba(0,0,0,.35)}`;
    const css = () => { if (!document.getElementById('ovip-css')) { const s = document.createElement('style'); s.id = 'ovip-css'; s.textContent = CSS; document.head.appendChild(s); } };
    const names = () => (window.OVGlyphs && typeof window.OVGlyphs.names === 'function' ? window.OVGlyphs.names() : []);
    const glyph = (name) => (window.OVGlyphs ? window.OVGlyphs.icon(name) : document.createTextNode(name.slice(0, 2)));
    const narrow = () => window.matchMedia && window.matchMedia('(max-width: 640px)').matches;

    let current = null;
    function close() { if (current) { current.panel.remove(); if (current.scrim) current.scrim.remove(); document.removeEventListener('keydown', current.onKey, true); const back = current.back; current = null; if (back && back.focus) back.focus(); } }

    function open({ value = '', onPick, anchor = null } = {}) {
        close(); css();
        const sheet = narrow() || !anchor;
        const panel = document.createElement('div');
        panel.className = 'ovip' + (sheet ? ' is-sheet' : '');
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Choose an icon');
        const search = document.createElement('input');
        search.type = 'search'; search.placeholder = 'Search icons'; search.setAttribute('aria-label', 'Search icons');
        const grid = document.createElement('div'); grid.className = 'ovip-grid'; grid.setAttribute('role', 'listbox');
        panel.append(search, grid);
        const all = names();
        const pick = (name) => { close(); if (onPick) onPick(name); };
        const draw = () => {
            const q = search.value.trim().toLowerCase();
            const shown = q ? all.filter((n) => n.includes(q)) : all;
            grid.replaceChildren();
            if (!q) { const none = document.createElement('button'); none.type = 'button'; none.className = 'ovip-none'; none.textContent = 'None'; none.title = 'No icon'; none.setAttribute('aria-pressed', String(!value)); none.addEventListener('click', () => pick('')); grid.append(none); }
            for (const n of shown.slice(0, 400)) {
                const b = document.createElement('button'); b.type = 'button'; b.title = n; b.setAttribute('aria-label', n); b.setAttribute('aria-pressed', String(n === value));
                b.append(glyph(n)); b.addEventListener('click', () => pick(n)); grid.append(b);
            }
            if (!shown.length) { const e = document.createElement('p'); e.className = 'ovip-empty'; e.textContent = `No icon called "${q}"`; grid.append(e); }
        };
        search.addEventListener('input', draw);
        draw();
        let scrim = null;
        if (sheet) { scrim = document.createElement('div'); scrim.className = 'ovip-scrim'; scrim.addEventListener('click', close); document.body.append(scrim); }
        document.body.append(panel);
        if (!sheet && anchor) {
            const r = anchor.getBoundingClientRect();
            const w = panel.offsetWidth, h = panel.offsetHeight;
            panel.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - w - 12))}px`;
            panel.style.top = `${r.bottom + 6 + h > window.innerHeight ? Math.max(12, r.top - h - 6) : r.bottom + 6}px`;
        }
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); return; }
            const btns = [...grid.querySelectorAll('button')];
            const i = btns.indexOf(document.activeElement);
            if (e.key === 'ArrowDown' && document.activeElement === search && btns[0]) { e.preventDefault(); btns[0].focus(); return; }
            if (i < 0) return;
            const cols = Math.max(1, Math.round(grid.clientWidth / (btns[0].offsetWidth + 6)));
            const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
            if (step) { e.preventDefault(); const j = i + step; if (j < 0) search.focus(); else if (btns[j]) btns[j].focus(); }
        };
        document.addEventListener('keydown', onKey, true);
        if (!sheet) setTimeout(() => document.addEventListener('pointerdown', function out(ev) { if (current && !current.panel.contains(ev.target) && ev.target !== anchor) { document.removeEventListener('pointerdown', out, true); close(); } }, true), 0);
        current = { panel, scrim, onKey, back: anchor };
        search.focus();
        return panel;
    }

    function enhance(root) {
        css();
        for (const input of (root || document).querySelectorAll('input[data-ov-icon-picker]:not([data-ovip-done])')) {
            input.setAttribute('data-ovip-done', '1');
            const btn = document.createElement('button');
            btn.type = 'button'; btn.className = 'ovip-btn';
            const cur = document.createElement('span'); cur.className = 'ovip-cur';
            const label = document.createElement('span'); label.className = 'ovip-name';
            btn.append(cur, label);
            const paint = () => { const v = input.value.trim(); cur.replaceChildren(v ? glyph(v) : document.createTextNode('+')); label.textContent = v || 'Choose an icon'; btn.setAttribute('aria-label', v ? `Icon: ${v}. Change` : 'Choose an icon'); };
            btn.addEventListener('click', () => open({ value: input.value.trim(), anchor: btn, onPick: (n) => {
                input.value = n; paint();
                input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
            } }));
            input.type = 'hidden';
            input.after(btn);
            paint();
        }
    }

    window.OVIconPicker = { open, enhance, close };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhance()); else enhance();
})();
