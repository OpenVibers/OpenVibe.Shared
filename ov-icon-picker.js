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
    const CSS_REV = { 'ov-icon-picker.css': 'f8cba2a3150e' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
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

    if (typeof window === 'undefined' || window.OVIconPicker) return;
    const css = () => { cssLink('ovip-css', 'ov-icon-picker.css', CSS_REV['ov-icon-picker.css']); };
    const names = () => (window.OVGlyphs && typeof window.OVGlyphs.names === 'function' ? window.OVGlyphs.names() : []);
    const glyph = (name) => (window.OVGlyphs ? window.OVGlyphs.icon(name) : document.createTextNode(name.slice(0, 2)));
    const narrow = () => window.matchMedia && window.matchMedia('(max-width: 640px)').matches;

    let current = null;
    const TOP_LAYER = typeof window.HTMLElement === 'function' && typeof window.HTMLElement.prototype.showPopover === 'function';
    /** Put the sheet/popover and its scrim in the browser's top layer (nothing can cover their buttons). */
    function topLayer(node, open) {
        if (!TOP_LAYER || !node) return;
        if (open) {
            if (!node.hasAttribute('popover')) node.setAttribute('popover', 'manual');
            try { if (!node.matches(':popover-open')) node.showPopover(); } catch { node.removeAttribute('popover'); }
        } else if (node.hasAttribute('popover')) {
            try { if (node.matches(':popover-open')) node.hidePopover(); } catch { /* closed */ }
            node.removeAttribute('popover');
        }
    }
    function close() {
        if (!current) return;
        const { panel, scrim, onKey, back } = current;
        current = null;
        topLayer(panel, false); if (scrim) topLayer(scrim, false);
        panel.remove(); if (scrim) scrim.remove();
        document.removeEventListener('keydown', onKey, true);
        if (back && back.focus) back.focus();
    }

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
        if (scrim) topLayer(scrim, true);
        topLayer(panel, true);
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
