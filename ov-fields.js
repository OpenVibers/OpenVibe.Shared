/**
 * openvibe-shared/ov-fields.js — passwords, one-time codes and long texts, OpenVibe's own (INPUTS_TEXT, 2027-01-02; the owner:
 * "a completely custom system and design for inputs … across mobile and desktop in a seamless and smooth way"). ov-forms.js
 * loads it, with ov-fields.css, the first time a page has one; docs/forms.md describes them.
 *
 * The input stays the page's own element in its own place: nothing replaces or wraps it, so its name, id, autocomplete, form,
 * labels and validation mean what they meant, and Bitwarden or the browser keep filling it. What is drawn lies over the field,
 * pinned to it (CSS anchor positioning), out of the page's flow, and its room comes out of the field's own padding.
 *
 *   input[type=password]          an eye shows and hides it; it hides itself when its form is sent or reset, when the page is
 *                                 left, and 30 s after the field is; caps lock is said. No copy of the words is kept, logged
 *                                 or sent, and while they are shown no spell checker reads them. A page with its own Show
 *                                 beside the field keeps that one.
 *   autocomplete="one-time-code"  with a maxlength of 4 to 10: a cell for each sign; a paste or a code from a message keeps
 *                                 only the code ("G-123 456" is 123456 when its pattern is digits)
 *   textarea                      grows with its words once someone types, up to half the screen; a page's own height, a
 *                                 resize by hand and an app that sets heights or rows win.
 *   Kept as they are: data-ov-native (on it or an ancestor), <html data-ov-forms="off">, the composer (.ov-composer,
 *                                 .ovt-composer: it sizes its own box), an editor's text area (data-ov="code", "write") and
 *                                 anything inside contenteditable.
 *   OVFields.enhance(root)        what ov-forms.js calls for the page and for new markup
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVFields) return;
    const doc = root.document;
    const st = new WeakMap();        // field → { over: [frames], pad, ... }
    const shown = new Set();         // passwords shown now
    const ANCHOR = !!(root.CSS && root.CSS.supports && root.CSS.supports('anchor-name', '--a'));
    const HIDE_AFTER = 30000;
    let uid = 0;
    const el = (tag, cls, attrs) => {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (attrs) for (const k of Object.keys(attrs)) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
        return n;
    };
    const glyph = (name) => { const i = root.OVGlyphs ? root.OVGlyphs.icon(name) : el('i', null, { 'data-ov-icon': name }); i.setAttribute('aria-hidden', 'true'); return i; };
    const skip = (n) => doc.documentElement.getAttribute('data-ov-forms') === 'off' || !!n.closest('textarea[data-ov], [data-ov-native], .ov-native, .ov-composer, .ovt-composer, [data-ovt-composer], [contenteditable]');
    const px = (v) => parseFloat(v) || 0;

    // ── A frame over the field: its box, on every scroll and resize; pointer-events pass through all but its buttons ──
    function over(n, cls) {
        const s = st.get(n);
        const f = el('span', `ovfi-over ${cls}`);
        if (!s.anchor) {
            s.anchor = `--ovfi-${++uid}`;
            const own = root.getComputedStyle(n).getPropertyValue('anchor-name');
            n.style.setProperty('anchor-name', own && own !== 'none' ? `${own}, ${s.anchor}` : s.anchor);
        }
        f.style.setProperty('position-anchor', s.anchor);
        const c = root.getComputedStyle(n);
        f.style.padding = `${c.borderTopWidth} ${c.borderRightWidth} ${c.borderBottomWidth} ${c.borderLeftWidth}`;
        (s.over[s.over.length - 1] || n).insertAdjacentElement('afterend', f);
        s.over.push(f);
        return f;
    }
    // Without anchor positioning the frame is put where the field is, in the same containing box.
    function place(n, s, w) {
        for (const f of s.over) {
            f.hidden = !w;
            if (!ANCHOR && w) Object.assign(f.style, { top: `${n.offsetTop}px`, left: `${n.offsetLeft}px`, width: `${n.offsetWidth}px`, height: `${n.offsetHeight}px` });
        }
    }
    // The field gives what lies over its end the room it takes, from its own padding: it never grows.
    function room(n, s, w) {
        if (s.pad == null) {
            const c = root.getComputedStyle(n);
            s.pad = px(c.paddingInlineEnd);
            if (c.boxSizing !== 'border-box') { const w0 = n.offsetWidth, h0 = n.offsetHeight, fixed = c.height !== 'auto'; n.style.boxSizing = 'border-box'; n.style.width = `${w0}px`; n.style.maxWidth = '100%'; if (fixed) n.style.height = `${h0}px`; }
        }
        n.style.setProperty('padding-inline-end', `${Math.ceil(s.pad + w)}px`, 'important');
    }
    const sizes = typeof root.ResizeObserver === 'function' ? new root.ResizeObserver((es) => {
        for (const e of es) {
            const n = e.target, s = st.get(n);
            if (!s) continue;
            if (!n.isConnected) { sizes.unobserve(n); s.over.forEach((f) => f.remove()); continue; }
            const w = e.borderBoxSize && e.borderBoxSize[0] ? e.borderBoxSize[0].inlineSize : e.contentRect.width;
            if (s.drawn) s.drawn(w);
            place(n, s, w);
        }
    }) : null;

    // ── A password: the eye and caps lock ──
    // A page that has its own Show beside the field keeps it: never two eyes on one password (the sign-in page, a stream key).
    const SHOWS = /\b(show|hide|reveal|unhide)\b/i;
    const ownEye = (n) => {
        for (let box = n.parentElement, i = 0; box && i < 2; box = box.parentElement, i++) {
            if (box.querySelectorAll('input').length > 1) break;
            for (const b of box.querySelectorAll('button, [role="button"], a[onclick]')) if (!b.closest('.ovfi-over') && SHOWS.test(`${b.getAttribute('aria-label') || ''} ${b.title || ''} ${b.textContent || ''}`)) return true;
        }
        return false;
    };
    function password(n) {
        const s = st.get(n);
        const f = over(n, 'ovfi-pw');
        const end = el('span', 'ovfi-end');
        const caps = el('span', 'ovfi-caps', { hidden: '', title: 'Caps lock is on' });
        caps.append(glyph('arrow-up'));
        const eye = el('button', 'ovfi-eye', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Show password', title: 'Show password' });
        eye.append(glyph('eye'));
        const say = el('span', 'ovfi-say', { 'aria-live': 'polite' });
        end.append(caps, eye, say);
        f.append(end);
        s.room = () => room(n, s, end.offsetWidth + 4);
        s.drawn = (w) => { if (w) s.room(); };
        s.show = (on) => {
            if (on === (n.type === 'text')) return;
            const a = n.selectionStart, b = n.selectionEnd, focused = doc.activeElement === n;
            if (on) {
                s.was = ['spellcheck', 'autocorrect', 'autocapitalize'].map((k) => [k, n.getAttribute(k)]);
                n.setAttribute('spellcheck', 'false'); n.setAttribute('autocorrect', 'off'); n.setAttribute('autocapitalize', 'off');
                n.type = 'text'; shown.add(n);
            } else {
                n.type = 'password'; shown.delete(n);
                for (const [k, v] of s.was || []) if (v == null) n.removeAttribute(k); else n.setAttribute(k, v);
            }
            if (focused && a != null) try { n.setSelectionRange(a, b); } catch { /* not a text field now */ }
            const label = on ? 'Hide password' : 'Show password';
            eye.setAttribute('aria-pressed', String(on)); eye.setAttribute('aria-label', label); eye.title = label;
            eye.firstChild.setAttribute('data-ov-icon', on ? 'eye-off' : 'eye');
            clearTimeout(s.timer);
        };
        // A press keeps the caret where it was: the field keeps the focus.
        eye.addEventListener('mousedown', (e) => e.preventDefault());
        eye.addEventListener('click', () => { if (n.disabled) return; s.show(n.type !== 'text'); if (doc.activeElement !== eye) n.focus({ preventScroll: true }); });
        const later = () => { clearTimeout(s.timer); if (n.type === 'text') s.timer = setTimeout(() => s.show(false), HIDE_AFTER); };
        const back = () => clearTimeout(s.timer);
        n.addEventListener('blur', later); eye.addEventListener('blur', later);
        n.addEventListener('focus', back); eye.addEventListener('focus', back);
        const capsIs = (e) => {
            const on = !!(e.getModifierState && e.getModifierState('CapsLock'));
            if (on === !caps.hidden) return;
            caps.hidden = !on; s.room();
            say.textContent = on ? 'Caps lock is on' : '';
        };
        n.addEventListener('keydown', capsIs); n.addEventListener('keyup', capsIs);
        n.addEventListener('blur', () => { if (!caps.hidden) { caps.hidden = true; say.textContent = ''; s.room(); } });
    }
    doc.addEventListener('submit', (e) => { for (const n of [...shown]) if (n.form === e.target) st.get(n).show(false); }, true);
    doc.addEventListener('reset', (e) => { for (const n of [...shown]) if (n.form === e.target) st.get(n).show(false); }, true);
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') for (const n of [...shown]) st.get(n).show(false); });
    root.addEventListener('pagehide', () => { for (const n of [...shown]) st.get(n).show(false); });

    // ── A one-time code: a cell for each sign, drawn over the field; the field itself still takes the keys and the paste ──
    function code(n) {
        const s = st.get(n);
        const many = n.maxLength;
        const digits = /^\^?(\\d|\[0-9\])/.test(n.getAttribute('pattern') || '') || n.inputMode === 'numeric' || n.type === 'tel';
        const f = over(n, 'ovfi-cells');
        f.setAttribute('aria-hidden', 'true');
        const cells = Array.from({ length: many }, () => f.appendChild(el('span', 'ovfi-cell')));
        // The cells wear the field's own border, ground and corners, read before the field itself stops showing them.
        const c = root.getComputedStyle(n);
        if (px(c.borderTopWidth)) { f.style.setProperty('--ovfi-line', c.borderTopColor); f.style.setProperty('--ovfi-bw', c.borderTopWidth); }
        if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c.backgroundColor)) f.style.setProperty('--ovfi-bg', c.backgroundColor);
        f.style.setProperty('--ovfi-r', c.borderTopLeftRadius);
        n.setAttribute('data-ovfi-code', String(many));
        if (c.textAlign === 'center') f.classList.add('is-centre');
        const clean = (t) => String(t || '').replace(digits ? /\D+/g : /[^\p{L}\p{N}]+/gu, '').slice(0, many);
        const draw = () => {
            const v = n.value, at = Math.min(doc.activeElement === n ? n.selectionStart || 0 : -1, many - 1);
            cells.forEach((cell, i) => { cell.textContent = v[i] || ''; cell.classList.toggle('is-at', i === at); });
            f.classList.toggle('is-off', n.disabled);
        };
        // The caret lives at the end, so a sign is never typed into the middle of the others; a selection stays one.
        const toEnd = () => { const l = n.value.length; if (n.selectionStart === n.selectionEnd && n.selectionStart !== l) try { n.setSelectionRange(l, l); } catch { /* */ } draw(); };
        n.addEventListener('paste', (e) => {
            const t = clean(e.clipboardData && e.clipboardData.getData('text'));
            if (!t) return;
            e.preventDefault();
            n.select();
            if (!doc.execCommand('insertText', false, t)) { n.value = t; n.dispatchEvent(new root.Event('input', { bubbles: true })); }
        });
        n.addEventListener('input', () => { const t = clean(n.value); if (t !== n.value) n.value = t; toEnd(); });
        // A script that sets the value, or a reset, says nothing: the cells are drawn again (as ov-forms.js does for a select).
        const d = Object.getOwnPropertyDescriptor(n, 'value') || Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
        try { Object.defineProperty(n, 'value', { configurable: true, enumerable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); draw(); } }); } catch { /* a frozen element: events still draw */ }
        if (n.form) n.form.addEventListener('reset', () => setTimeout(draw, 0));
        for (const t of ['focus', 'blur', 'keyup', 'pointerup', 'select']) n.addEventListener(t, t === 'blur' ? draw : toEnd);
        s.drawn = draw;
        draw();
    }

    // ── A long text: it grows as it is written (field-sizing) ──
    function text(n) {
        const s = st.get(n);
        const grow = root.CSS && root.CSS.supports && root.CSS.supports('field-sizing', 'content') && !n.style.height && !n.style.maxHeight;
        s.drawn = (w) => {
            if (!w || s.grown != null || !grow) return;
            // As tall and as wide as the page drew it, until someone writes: nothing moves when this file arrives.
            const h = n.offsetHeight, wide = n.offsetWidth;
            s.grown = false;
            n.style.minHeight = `${h}px`; n.style.maxHeight = `${h}px`;
            n.setAttribute('data-ovfi-grow', '');
            if (Math.abs(n.offsetWidth - wide) > 0.5) n.style.width = `${wide}px`;
            n.style.setProperty('--ovfi-min', `${h}px`);
            n.addEventListener('input', () => { if (!s.grown && n.hasAttribute('data-ovfi-grow')) { s.grown = true; n.style.removeProperty('max-height'); } });
            // A height set by anyone else (a drag of its corner, an app of its own), or rows it changes: theirs from then on.
            if (typeof root.MutationObserver === 'function') new root.MutationObserver((rs, mo) => {
                if (!n.style.height && !rs.some((r) => r.attributeName === 'rows')) return;
                mo.disconnect(); n.removeAttribute('data-ovfi-grow'); n.style.removeProperty('min-height'); n.style.removeProperty('max-height');
            }).observe(n, { attributes: true, attributeFilter: ['style', 'rows'] });
        };
    }

    function enhance(scope) {
        if (!sizes || doc.documentElement.getAttribute('data-ov-forms') === 'off') return;
        const base = scope && scope.querySelectorAll ? scope : doc;
        const sel = 'input[type="password"], input[autocomplete="one-time-code"], textarea';
        const all = base.matches && base.matches(sel) ? [base] : Array.prototype.slice.call(base.querySelectorAll(sel));
        for (const n of all) {
            if (st.has(n) || skip(n)) continue;
            const kind = n.tagName === 'TEXTAREA' ? text : n.type === 'password' ? (ownEye(n) ? null : password)
                : n.maxLength >= 4 && n.maxLength <= 10 && /^(text|tel|)$/.test(n.getAttribute('type') || '') ? code : null;
            if (!kind) continue;
            st.set(n, { over: [] });
            kind(n);
            sizes.observe(n);
        }
    }
    root.addEventListener('resize', () => { if (ANCHOR) return; for (const n of doc.querySelectorAll('[data-ovfi-code], [data-ovfi-grow], input[type="password"], textarea')) { const s = st.get(n); if (s) place(n, s, n.offsetWidth); } });
    root.OVFields = { enhance };
    if (root.OVForms) enhance(doc);
})(typeof window !== 'undefined' ? window : undefined);
