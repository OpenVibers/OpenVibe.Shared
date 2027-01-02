/**
 * openvibe-shared/ov-code-edit.js — a code editor of our own on a plain text area (ask 170, CODE_EDIT, 2027-01-02). No library:
 * the colours, the languages and the mistakes are ov-code.js's; the look is ov-code.css and ov-code-edit.css; docs/code.md.
 *
 *   <textarea data-ov="code" data-lang="js" data-title="server.js"></textarea>
 *
 * The textarea stays in the form, holds the value, fires input and change, and keeps its own caret, selection and undo: it
 * lies on top with clear ink, and the coloured lines lie under it pixel for pixel (one font, size, line height and tab size,
 * in one scroll box, so they scroll as one). Only the lines that changed are read again. Without script it is a text area in
 * a fixed-width face. ov-forms.js loads this file the first time one is drawn; data-ov-native or <html data-ov-forms="off">
 * keep the browser's own.
 *
 *   Tab / Shift+Tab indent and outdent (Escape, then Tab, leaves the field) · Enter keeps the indent and opens a pair ·
 *   brackets and quotes close themselves and are typed over · Ctrl/Cmd+/ comments · Alt+↑/↓ moves lines, Shift+Alt+↑/↓
 *   copies them · Shift+Alt+F formats JSON · a press on a line's number selects it.
 *
 *   OVCodeEdit.of(textarea)   → { value, lang, lint(), format(), insert(text), focus() }, or null
 *   OVCodeEdit.enhance(root)  every textarea[data-ov="code"] under root (ov-forms.js calls it)
 *   'ov-code-lint' on the textarea: detail.marks, [{ line, col, end, level, message }], after each look for mistakes
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVCodeEdit) return;
    const doc = root.document;
    const SIBLING_REV = { 'ov-code.js': 'fbcd44fab007', 'ov-code.css': '826378d4ba5b', 'ov-code-edit.css': 'd6df6c2a15e1' };
    const SELF = (doc.currentScript && doc.currentScript.src) || '';
    const beside = (f) => (SELF ? SELF.replace(/ov-code-edit(?:\.[0-9a-f]{6,})?\.js([?#].*)?$/, f) : '/shared/' + f) + (SIBLING_REV[f] ? `?v=${SIBLING_REV[f]}` : '');
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    const sheet = (f) => new Promise((ok) => {
        if (doc.querySelector(`link[rel="stylesheet"][href*="/${f}"], link[rel="stylesheet"][href^="${f}"]`)) return ok();
        const l = doc.createElement('link'); l.rel = 'stylesheet'; l.href = beside(f); l.onload = l.onerror = () => ok(); doc.head.appendChild(l);
    });
    const lib = () => new Promise((ok) => {
        if (root.OVCode) return ok();
        const s = doc.createElement('script'); s.src = beside('ov-code.js'); s.onload = s.onerror = () => ok(); doc.head.appendChild(s);
    });
    const ready = Promise.race([Promise.all([lib(), sheet('ov-code.css'), sheet('ov-code-edit.css')]), new Promise((ok) => setTimeout(ok, 4000))]);

    const all = new WeakMap();          // textarea → its editor
    const PAIR = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
    const CLOSERS = ')]}"\'`';
    const VALUE = Object.getOwnPropertyDescriptor(root.HTMLTextAreaElement.prototype, 'value');
    const rowsEq = (a, b) => { if (a === b) return true; if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false; return true; };
    const lead = (s) => /^[ \t]*/.exec(s)[0];
    const cols = (s) => { let c = 0; for (const ch of s) c = ch === '\t' ? c + 4 - (c % 4) : c + 1; return c; };
    // The indent a text already uses: a tab, or the step between a line and the one under it that is most often 2 or 4 spaces.
    function unitOf(v, lang) {
        let tabs = 0, two = 0, four = 0, was = 0, seen = 0;
        for (const m of v.matchAll(/^([ \t]*)\S/gm)) {
            if (++seen > 2000) break;
            if (m[1][0] === '\t') { tabs++; continue; }
            const d = Math.abs(m[1].length - was); was = m[1].length;
            if (d === 2 || d === 6) two++; else if (d === 4 || d === 8) four++;
        }
        if (tabs > two + four) return '\t';
        return two > four || (!four && /^(json|yaml|html|markdown)$/.test(lang)) ? '  ' : '    ';
    }
    const setUnit = (E) => { E.unit = unitOf(VALUE.get.call(E.ta), E.lang); E.box.style.setProperty('--ovce-step', E.unit === '\t' ? 4 : E.unit.length); };

    function make(ta) {
        const C = root.OVCode, lang = C.langOf(ta.dataset.lang || ta.dataset.title || '') || 'text';
        const cs = root.getComputedStyle(ta), tall = ta.offsetHeight, wide = ta.offsetWidth, parentW = ta.parentElement ? ta.parentElement.clientWidth : 0;
        const box = doc.createElement('div'), id = `ovce-${Math.random().toString(36).slice(2, 8)}`, title = ta.dataset.title || '';
        box.className = 'ovcd ovce'; box.dataset.lang = lang;
        box.innerHTML = `<div class="ovcd-head"><span class="ovcd-title">${title ? `<i data-ov-icon="file-code" aria-hidden="true"></i><b>${esc(title)}</b>` : ''}<small>${esc(C.LANGS[lang] || 'Text')}</small></span>`
            + '<span class="ovce-pos" aria-hidden="true"></span><span class="ovcd-tools"><button type="button" class="ovcd-btn ovce-bad" data-ovce-bad hidden></button>'
            + `${lang === 'json' ? '<button type="button" class="ovcd-btn" data-ovce-format title="Format (Shift+Alt+F)"><i data-ov-icon="wand" aria-hidden="true"></i><span>Format</span></button>' : ''}</span></div>`
            + '<div class="ovce-body"><div class="ovce-in"><div class="ovce-gut" aria-hidden="true"><div class="ovce-nums"></div><div class="ovce-gcur"></div></div>'
            + '<div class="ovce-code"><div class="ovce-cur"></div><div class="ovce-lines" aria-hidden="true"></div><div class="ovce-tip" role="tooltip" hidden></div></div></div></div>'
            + `<ol class="ovce-list" hidden></ol><span class="ovcd-sr" id="${id}-hint">Code, ${esc(C.LANGS[lang] || 'Text')}. Tab indents; press Escape, then Tab, to leave.</span><span class="ovcd-sr" aria-live="polite"></span>`;
        // The editor takes the text area's own place: its margin, its width, its part of a flex or grid row.
        for (const k of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'flex', 'alignSelf', 'gridArea', 'order']) box.style[k] = cs[k];
        if (wide && parentW && Math.abs(wide - parentW) > 1) box.style.width = `${wide}px`;
        ta.before(box);
        const $ = (s) => box.querySelector(s);
        const E = { ta, box, lang, C, body: $('.ovce-body'), nums: $('.ovce-nums'), gcur: $('.ovce-gcur'), code: $('.ovce-code'), cur: $('.ovce-cur'), linesEl: $('.ovce-lines'), tip: $('.ovce-tip'),
            list: $('.ovce-list'), bad: $('[data-ovce-bad]'), pos: $('.ovce-pos'), live: box.lastElementChild, v: null, lines: [], rows: [], els: [], starts: [0], marks: new Map(), found: [], br: null, leave: false, said: '', n: -1 };
        E.code.appendChild(ta);
        E.io = typeof root.IntersectionObserver === 'function' ? new root.IntersectionObserver((es) => { for (const x of es) x.target.classList.toggle('is-far', !x.isIntersecting); }, { root: E.body, rootMargin: '100% 0px' }) : null;
        ta.classList.add('ovce-ta');
        for (const [k, v] of [['spellcheck', 'false'], ['autocapitalize', 'off'], ['autocomplete', 'off'], ['autocorrect', 'off'], ['wrap', 'off'], ['translate', 'no']]) ta.setAttribute(k, v);
        ta.setAttribute('aria-describedby', `${ta.getAttribute('aria-describedby') || ''} ${id}-hint`.trim());
        const head = box.firstElementChild.offsetHeight;
        // Nothing on the page moves: the whole editor is as tall as the text area was, with at least six lines to write in.
        E.body.style.height = `${Math.max(tall - head - 2, 6 * parseFloat(root.getComputedStyle(E.linesEl).lineHeight) + 20)}px`;
        setUnit(E);
        // A page that sets textarea.value sees it drawn, as with any field.
        Object.defineProperty(ta, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(x) { VALUE.set.call(this, x); setUnit(E); update(E); lintSoon(E, 0); } });
        ta.addEventListener('input', () => { update(E); lintSoon(E, 350); caretSoon(E); });
        ta.addEventListener('keydown', (e) => onKey(E, e));
        ta.addEventListener('beforeinput', (e) => onType(E, e));
        ta.addEventListener('scroll', () => { if (ta.scrollTop || ta.scrollLeft) ta.scrollTop = ta.scrollLeft = 0; });
        for (const t of ['select', 'selectionchange', 'pointerup', 'focus', 'keydown', 'keyup']) ta.addEventListener(t, () => caretSoon(E));
        ta.addEventListener('blur', () => { E.leave = false; showTip(E, null); });
        ta.addEventListener('pointermove', (e) => hover(E, e));
        ta.addEventListener('pointerleave', () => hover(E, null));
        if (ta.form) ta.form.addEventListener('reset', () => setTimeout(() => { update(E); lintSoon(E, 0); }));
        $('.ovce-gut').addEventListener('pointerdown', (e) => {
            const i = Math.max(0, Math.min(E.lines.length - 1, Math.floor((e.clientY - E.nums.getBoundingClientRect().top) / lineH(E))));
            e.preventDefault(); ta.focus({ preventScroll: true }); ta.setSelectionRange(E.starts[i], i + 1 < E.lines.length ? E.starts[i + 1] : ta.value.length); caretSoon(E);
        });
        box.addEventListener('click', (e) => {
            const at = e.target.closest('[data-at]');
            if (at) { const [l, a, b] = at.dataset.at.split(',').map(Number); goTo(E, l, a, b); return; }
            if (e.target.closest('[data-ovce-bad]') && E.found[0]) { const f = E.found[0]; goTo(E, f.line - 1, f.col - 1, f.end - 1); return; }
            if (e.target.closest('[data-ovce-format]')) format(E);
        });
        all.set(ta, E);
        update(E); lint(E); caret(E);
        return E;
    }
    const lineH = (E) => parseFloat(root.getComputedStyle(E.linesEl).lineHeight) || 22;

    // ── Drawing: the value is split into lines, and only the lines that differ from the last drawing are read again ──────
    function update(E) {
        const v = E.ta.value; if (v === E.v) return;
        const lines = v.split('\n'), old = E.lines, oldRows = E.rows, m = Math.min(lines.length, old.length);
        let s = 0; while (s < m && lines[s] === old[s]) s++;
        let t = 0; while (t < m - s && lines[lines.length - 1 - t] === old[old.length - 1 - t]) t++;
        const eNew = lines.length - t, eOld = old.length - t;
        // What was drawn on a line that moves stays with it: the matched brackets are taken off, the mistakes move along.
        if (E.br) { const br = E.br; E.br = null; draw(E, br[0]); draw(E, br[2]); }
        const shift = eNew - eOld;
        if (E.marks.size) { const moved = new Map(); for (const [l, x] of E.marks) { if (l < s) moved.set(l, x); else if (l >= eOld) moved.set(l + shift, x); } E.marks = moved; }
        E.v = v; E.lines = lines;
        E.starts = new Array(lines.length); for (let i = 0, at = 0; i < lines.length; i++) { E.starts[i] = at; at += lines[i].length + 1; }
        // As wide as the longest line, also while the blocks it stands in are not drawn (off screen).
        let w = 0; for (const l of lines) { const c = l.includes('\t') ? cols(l) : l.length; if (c > w) w = c; }
        if (w !== E.cols) { E.cols = w; E.linesEl.style.setProperty('--ovce-cols', w); }
        if (v.length > 200 * 1024) { E.rows = lines.map((l) => [['', l]]); rebuild(E); } else if (!old.length || eNew - s > 400) { E.rows = E.C.tokens(v, E.lang); rebuild(E); } else {
            const [a, b] = retok(E, oldRows, s, eNew, eOld);
            // The lines that came and went, in the block they stand in, then the ones whose colours changed around them.
            const fresh = []; for (let i = s; i < eNew; i++) { const d = doc.createElement('div'); d.className = 'ovce-l'; fresh.push(d); }
            const gone = E.els.splice(s, eOld - s, ...fresh), next = E.els[s + fresh.length], prev = E.els[s - 1], touched = new Set();
            for (const d of gone) { touched.add(d.parentNode); d.remove(); }
            if (fresh.length) {
                let k = next ? next.parentNode : prev ? prev.parentNode : null;
                if (!k) { k = doc.createElement('div'); k.className = 'ovce-k'; E.linesEl.appendChild(k); if (E.io) E.io.observe(k); }
                for (const d of fresh) k.insertBefore(d, next && next.parentNode === k ? next : null);
                touched.add(k);
            }
            for (const k of touched) {
                if (!k || !k.isConnected) continue;
                const n = k.childElementCount; if (!n) { if (E.io) E.io.unobserve(k); k.remove(); continue; }
                if (n > 4 * BLOCK) { const k2 = doc.createElement('div'); k2.className = 'ovce-k'; k2.append(...Array.from(k.children).slice(n >> 1)); k.after(k2); k2.style.setProperty('--ovce-n', k2.childElementCount); if (E.io) E.io.observe(k2); }
                k.style.setProperty('--ovce-n', k.childElementCount);
            }
            for (let i = a; i < b; i++) if ((i >= s && i < eNew) || !rowsEq(E.rows[i], oldRows[i < s ? i : i - shift])) draw(E, i);
        }
        // The numbers, in blocks of 64 as well: a new line rewrites the last block, not all of them.
        if (E.n !== lines.length) {
            const from = Math.max(0, Math.floor((Math.min(E.n, lines.length) - 1) / BLOCK)), want = Math.ceil(lines.length / BLOCK), kids = E.nums.children;
            while (kids.length > want) E.nums.lastElementChild.remove();
            for (let k = from; k < want; k++) { let t = ''; for (let i = k * BLOCK + 1; i <= Math.min(lines.length, (k + 1) * BLOCK); i++) t += i + '\n'; if (!kids[k]) E.nums.appendChild(doc.createElement('div')); kids[k].textContent = t.slice(0, -1); }
            E.n = lines.length;
        }
        if (E.br && (E.br[0] >= lines.length || E.br[2] >= lines.length)) E.br = null;
    }
    // Colours by state (a comment or a text that runs over lines): read again from a few lines before the change until the
    // lines after it come out as they were. A start that does not give the lines before it as they were goes further back.
    function retok(E, old, s, eNew, eOld) {
        const n = E.lines.length, shift = eNew - eOld; let back = 6, ahead = 12;
        for (;;) {
            const a = Math.max(0, s - back), b = Math.min(n, eNew + ahead);
            const part = E.C.tokens(E.lines.slice(a, b).join('\n'), E.lang);
            let ok = true, seen = 0;
            for (let i = a; i < s && ok; i++) { ok = rowsEq(part[i - a], old[i]); if (old[i].length) seen++; }
            if (a > 0 && (!ok || !seen)) { back *= 4; continue; }
            for (let i = Math.max(eNew, b - 2); i < b && b < n && ok; i++) ok = rowsEq(part[i - a], old[i - shift]);
            if (!ok) { ahead *= 4; continue; }
            E.rows = old.slice(0, a).concat(part, old.slice(b - shift));
            return [a, b];
        }
    }
    // One line: its coloured pieces, the room its indent takes (the guides), its mistakes and a matched bracket.
    // Lines stand in blocks of 64. One more than a screen away is skipped (content-visibility: hidden): the browser neither
    // lays it out nor paints it (5,000 lines: 35 ms, not 600). Near ones are drawn whole, never contained, as contained
    // ones are put on whole pixels and would stand up to 0.4 px off the text area's ink.
    const BLOCK = 64;
    function rebuild(E) {
        let html = '';
        const lh = lineH(E), top = E.body.scrollTop - E.body.clientHeight, end = E.body.scrollTop + 2 * E.body.clientHeight;
        if (E.io) E.io.disconnect();
        for (let i = 0; i < E.lines.length; i += BLOCK) {
            const e = Math.min(E.lines.length, i + BLOCK), far = E.io && (e * lh < top || i * lh > end);
            html += `<div class="ovce-k${far ? ' is-far' : ''}" style="--ovce-n:${e - i}">`;
            for (let j = i; j < e; j++) { const n = leadOf(E, j); html += `<div class="ovce-l"${n ? ` style="--ovce-lead:${n}"` : ''}>${lineHTML(E, j)}</div>`; }
            html += '</div>';
        }
        E.linesEl.innerHTML = html;
        E.els = Array.from(E.linesEl.querySelectorAll('.ovce-l'));
        if (E.io) for (const k of E.linesEl.children) E.io.observe(k);
    }
    const leadOf = (E, i) => { const t = E.lines[i], ind = lead(t); return ind && ind.length < t.length ? cols(ind) : 0; };
    function draw(E, i) {
        const d = E.els[i]; if (!d) return;
        d.innerHTML = lineHTML(E, i);
        const n = leadOf(E, i); if (n) d.style.setProperty('--ovce-lead', n); else d.style.removeProperty('--ovce-lead');
    }
    function lineHTML(E, i) {
        const row = E.rows[i] || [], marks = [];
        for (const m of E.marks.get(i) || []) marks.push([m.from, m.to, `ovcd-sq is-${m.level}`, m.k]);
        if (E.br) for (const j of [0, 2]) if (E.br[j] === i) marks.push([E.br[j + 1], E.br[j + 1] + 1, 'ovce-br', -1]);
        const cuts = [...new Set(marks.flatMap((m) => [m[0], m[1]]))].sort((x, y) => x - y);
        let at = 0, html = '';
        const piece = (k, s, p) => {
            if (!s) return;
            const c = k ? [`tk-${k}`] : []; let mk = -1;
            for (const m of marks) if (p >= m[0] && p < m[1]) { c.push(m[2]); if (m[3] >= 0) mk = m[3]; }
            html += c.length ? `<span class="${c.join(' ')}"${mk >= 0 ? ` data-m="${mk}"` : ''}>${esc(s)}</span>` : esc(s);
        };
        for (const [k, t] of row) {
            let p = at; const end = at + t.length;
            for (const c of cuts) if (c > p && c < end) { piece(k, t.slice(p - at, c - at), p); p = c; }
            piece(k, t.slice(p - at), p); at = end;
        }
        return html;
    }

    // ── Where the caret is: its line, its column, the bracket it stands by, the mistake it stands on ──────────────────────
    function caretSoon(E) { if (!E.raf) E.raf = root.requestAnimationFrame(() => { E.raf = 0; caret(E); }); }
    const lineAt = (E, p) => { let lo = 0, hi = E.starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (E.starts[mid] <= p) lo = mid; else hi = mid - 1; } return lo; };
    function caret(E) {
        const ta = E.ta, s = ta.selectionStart, e = ta.selectionEnd, l = lineAt(E, e), col = e - E.starts[l];
        // On the two bands alone: a variable set on the editor would restyle every line under it at each key.
        if (l !== E.cl) { E.cl = l; E.cur.style.setProperty('--ovce-cl', l); E.gcur.style.setProperty('--ovce-cl', l); }
        E.gcur.textContent = l + 1;
        E.pos.textContent = s !== e ? `${e - s} selected` : `Ln ${l + 1}, Col ${cols(E.lines[l].slice(0, col)) + 1}`;
        const was = E.br; E.br = s === e ? match(E, l, col) : null;
        if (String(was) !== String(E.br)) for (const i of new Set([...(was ? [was[0], was[2]] : []), ...(E.br ? [E.br[0], E.br[2]] : [])])) draw(E, i);
        const here = (E.marks.get(l) || []).find((m) => col >= m.from && col <= m.to);
        if (doc.activeElement === ta) reveal(E, l, col);
        if (doc.activeElement === ta) { showTip(E, here || null); if (here && E.said !== here.message) say(E, `${here.level === 'error' ? 'Mistake' : 'Careful'}: ${here.message}`); E.said = here ? here.message : ''; }
    }
    // The caret stays in sight, also when a script or the list of mistakes moves it: its line, then its column.
    function reveal(E, l, col) {
        const b = E.body, lh = lineH(E), pad = parseFloat(root.getComputedStyle(E.linesEl).paddingTop) || 0, top = pad + l * lh;
        if (top < b.scrollTop) b.scrollTop = top - pad; else if (top + lh > b.scrollTop + b.clientHeight) b.scrollTop = top + lh + pad - b.clientHeight;
        const d = E.els[l]; if (!d) return;
        const walk = doc.createTreeWalker(d, 4); let n, left = col;
        while ((n = walk.nextNode()) && left > n.length) left -= n.length;
        const r = doc.createRange(); if (n) r.setStart(n, left); else r.setStart(d, 0);
        const x = r.getBoundingClientRect().left, box = b.getBoundingClientRect(), g = E.nums.parentElement.getBoundingClientRect().right;
        if (!x) return;
        if (x < g + 8) b.scrollLeft -= g + 8 - x; else if (x > box.left + b.clientWidth - 24) b.scrollLeft += x - (box.left + b.clientWidth - 24);
    }
    // The bracket before or after the caret, and its partner: only signs count, never one inside a text or a comment.
    function match(E, l, col) {
        const text = E.lines[l], OPEN = '([{', SHUT = ')]}';
        const kindAt = (i, c) => { let at = 0; for (const [k, t] of E.rows[i] || []) { if (c < at + t.length) return k; at += t.length; } return ''; };
        for (const c of [col - 1, col]) {
            const ch = text[c]; if (!ch || (!OPEN.includes(ch) && !SHUT.includes(ch)) || kindAt(l, c) !== 'p') continue;
            const fwd = OPEN.includes(ch), want = fwd ? SHUT[OPEN.indexOf(ch)] : OPEN[SHUT.indexOf(ch)];
            let depth = 0, steps = 0;
            for (let i = l; i >= 0 && i < E.lines.length && steps < 20000; i += fwd ? 1 : -1) {
                const row = E.rows[i] || [], pieces = []; let at = 0;
                for (const [k, t] of row) { if (k === 'p') pieces.push([at, t]); at += t.length; }
                if (!fwd) pieces.reverse();
                for (const [p0, t] of pieces) for (let j = fwd ? 0 : t.length - 1; fwd ? j < t.length : j >= 0; j += fwd ? 1 : -1) {
                    const x = p0 + j; steps++;
                    if (i === l && (fwd ? x <= c : x >= c)) continue;
                    if (t[j] === ch) depth++; else if (t[j] === want) { if (!depth) return [l, c, i, x]; depth--; }
                }
            }
        }
        return null;
    }
    function say(E, words) { E.live.textContent = ''; setTimeout(() => { E.live.textContent = words; }, 30); }
    function showTip(E, m) {
        const tip = E.tip; if (!m) { tip.hidden = true; return; }
        const sq = E.linesEl.querySelector(`[data-m="${m.k}"]`); if (!sq) { tip.hidden = true; return; }
        tip.className = `ovce-tip is-${m.level}`; tip.textContent = m.message; tip.hidden = false;
        const c = E.code.getBoundingClientRect(), r = sq.getBoundingClientRect(), b = E.body.getBoundingClientRect(), g = E.nums.parentElement.getBoundingClientRect().right;
        const below = r.bottom + tip.offsetHeight + 8 < b.bottom;
        tip.style.left = `${Math.max(g - c.left + 8, Math.min(r.left - c.left - 6, b.right - c.left - tip.offsetWidth - 8))}px`;
        tip.style.top = `${below ? r.bottom - c.top + 4 : r.top - c.top - tip.offsetHeight - 4}px`; tip.classList.toggle('is-above', !below);
    }
    function hover(E, e) {
        if (!e) { if (doc.activeElement !== E.ta) showTip(E, null); return; }
        if (!E.found.length) return;
        let on = null;
        for (const sq of E.linesEl.querySelectorAll('[data-m]')) { const r = sq.getBoundingClientRect(); if (e.clientX >= r.left - 2 && e.clientX <= r.right + 2 && e.clientY >= r.top - 3 && e.clientY <= r.bottom + 3) { on = E.found[+sq.dataset.m]; break; } }
        if (on || doc.activeElement !== E.ta) showTip(E, on);
    }
    function goTo(E, l, a, b) {
        const ta = E.ta, at = E.starts[l] || 0;
        ta.focus({ preventScroll: true }); ta.setSelectionRange(at + a, at + Math.max(a, b));
        caret(E);
    }

    // ── Mistakes: ov-code's lint, marked with wavy lines, said on hover and focus, listed under the code ──────────────────
    function lintSoon(E, ms) { clearTimeout(E.lintT); E.lintT = setTimeout(() => lint(E), ms); }
    function lint(E) {
        const found = E.C.lint(E.ta.value, E.lang), before = new Set(E.marks.keys());
        E.found = found.map((f, k) => ({ ...f, k, from: f.col - 1, to: Math.max(f.col, f.end - 1) }));
        E.marks = new Map(); for (const f of E.found) { const l = f.line - 1; if (!E.marks.has(l)) E.marks.set(l, []); E.marks.get(l).push(f); before.add(l); }
        for (const l of before) if (l < E.lines.length) draw(E, l);
        const errors = found.filter((f) => f.level === 'error').length;
        E.bad.hidden = !found.length;
        E.bad.innerHTML = found.length ? `<i data-ov-icon="alert" aria-hidden="true"></i><span>${found.length} ${found.length === 1 ? 'mistake' : 'mistakes'}</span>` : '';
        E.bad.classList.toggle('is-error', errors > 0);
        E.list.hidden = !found.length;
        E.list.innerHTML = E.found.map((f) => `<li><button type="button" data-at="${f.line - 1},${f.from},${f.to}" class="is-${f.level}"><i data-ov-icon="${f.level === 'error' ? 'close' : 'alert'}" aria-hidden="true"></i><b>Line ${f.line}</b><span>${esc(f.message)}</span></button></li>`).join('');
        E.box.classList.toggle('has-bad', !!found.length);
        const fmt = E.box.querySelector('[data-ovce-format]'); if (fmt) fmt.disabled = errors > 0;
        E.ta.dispatchEvent(new root.CustomEvent('ov-code-lint', { bubbles: true, detail: { marks: found } }));
        if (doc.activeElement === E.ta) caret(E);
        return found;
    }

    // ── Keys ─────────────────────────────────────────────────────────────────────────────────────────────────────
    // Every change goes through the browser's own typing, so Ctrl/Cmd+Z takes it back as one step.
    function edit(E, from, to, text, a, b) {
        const ta = E.ta; if (ta.readOnly || ta.disabled) return;
        if (doc.activeElement !== ta) ta.focus({ preventScroll: true });
        ta.setSelectionRange(from, to);
        let ok = false; try { ok = from === to && !text ? true : doc.execCommand(text ? 'insertText' : 'delete', false, text); } catch { ok = false; }
        if (!ok) { ta.setRangeText(text, from, to, 'end'); ta.dispatchEvent(new root.InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); }
        if (a != null) ta.setSelectionRange(a, b == null ? a : b);
        caretSoon(E);
    }
    // The whole lines the selection touches: [start, end] without the last line's \n.
    function block(E) {
        const v = E.ta.value, s = E.ta.selectionStart, e = E.ta.selectionEnd, end = e > s && v[e - 1] === '\n' ? e - 1 : e;
        const a = v.lastIndexOf('\n', s - 1) + 1, b = v.indexOf('\n', end); return [a, b < 0 ? v.length : b, s, e];
    }
    function indent(E, out) {
        const ta = E.ta, v = ta.value, [a, b, s, e] = block(E), U = E.unit;
        if (!out && !v.slice(s, e).includes('\n')) { const n = U === '\t' ? 1 : U.length - (cols(v.slice(a, s)) % U.length); const ins = U === '\t' ? '\t' : ' '.repeat(n); edit(E, s, e, ins, s + ins.length); return; }
        const lines = v.slice(a, b).split('\n'); let first = 0, total = 0;
        const next = lines.map((l, i) => {
            let d;
            if (out) { const m = /^(\t| {1,4})/.exec(l); d = m ? -Math.min(m[1].length, U === '\t' ? 1 : U.length) : 0; l = l.slice(-d); } else { d = l.trim() ? U.length : 0; l = (d ? U : '') + l; }
            if (!i) first = d; total += d; return l;
        });
        edit(E, a, b, next.join('\n'), Math.max(a, s + first), Math.max(a, e + total));
    }
    function enter(E) {
        const ta = E.ta, v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, a = v.lastIndexOf('\n', s - 1) + 1;
        const line = v.slice(a, s), ind = lead(line), U = E.unit, prev = line.trimEnd().slice(-1), next = v[e];
        const tag = E.lang === 'html' && /<([a-z][\w-]*)[^<>]*>\s*$/i.exec(line);
        const openTag = !!tag && !/\/>\s*$/.test(line) && !/^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i.test(tag[1]);
        const opens = '([{'.includes(prev) || (prev === ':' && /^(python|yaml)$/.test(E.lang)) || openTag;
        const pair = (PAIR[prev] === next && '([{'.includes(prev)) || (openTag && v.startsWith('</', e));
        const ins = pair ? `\n${ind}${U}\n${ind}` : `\n${ind}${opens ? U : ''}`;
        edit(E, s, e, ins, s + 1 + ind.length + (opens || pair ? U.length : 0));
    }
    function comment(E) {
        const mark = E.C.comment(E.lang); if (!mark) return;
        const [open, shut] = mark.split(' '), v = E.ta.value, [a, b, s, e] = block(E), lines = v.slice(a, b).split('\n');
        const full = lines.filter((l) => l.trim()), pad = Math.min(...full.map((l) => lead(l).length));
        const off = full.length && full.every((l) => l.trimStart().startsWith(open));
        const next = lines.map((l) => {
            if (!l.trim()) return l;
            if (off) { const i = l.indexOf(open); let r = l.slice(0, i) + l.slice(i + open.length).replace(/^ /, ''); if (shut) r = r.replace(new RegExp(` ?${shut.replace(/[*]/g, '\\*')}\\s*$`), ''); return r; }
            return `${l.slice(0, pad)}${open} ${l.slice(pad)}${shut ? ` ${shut}` : ''}`;
        }).join('\n');
        const d = off ? -(open.length + (lines[0].trimStart().startsWith(open + ' ') ? 1 : 0)) : lines[0].trim() ? open.length + 1 : 0;
        edit(E, a, b, next, s === e ? Math.max(a, s + d) : a, s === e ? Math.max(a, s + d) : a + next.length);
    }
    function move(E, up, copy) {
        const v = E.ta.value, [a, b, s, e] = block(E), text = v.slice(a, b);
        if (copy) { if (up) edit(E, a, a, text + '\n', s, e); else edit(E, b, b, '\n' + text, s + text.length + 1, e + text.length + 1); return; }
        if (up) { if (!a) return; const p = v.lastIndexOf('\n', a - 2) + 1, prev = v.slice(p, a - 1); edit(E, p, b, `${text}\n${prev}`, s - prev.length - 1, e - prev.length - 1); return; }
        if (b >= v.length) return; let q = v.indexOf('\n', b + 1); if (q < 0) q = v.length; const nxt = v.slice(b + 1, q);
        edit(E, a, q, `${nxt}\n${text}`, s + nxt.length + 1, e + nxt.length + 1);
    }
    function onKey(E, e) {
        if (e.isComposing || e.keyCode === 229 || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
        const mod = e.ctrlKey || e.metaKey, ta = E.ta, edits = !ta.readOnly && !ta.disabled;
        if (e.key === 'Escape') { if (!E.leave) { E.leave = true; say(E, 'Tab now leaves the editor'); } return; }
        if (e.key === 'Tab' && !mod && !e.altKey) { if (E.leave || !edits) { E.leave = false; return; } e.preventDefault(); indent(E, e.shiftKey); return; }
        E.leave = false;
        if (!edits) return;
        const v = ta.value, s = ta.selectionStart;
        if (mod && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); comment(E); return; }
        if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(E, e.key === 'ArrowUp', e.shiftKey); return; }
        if (e.altKey && e.shiftKey && !mod && e.code === 'KeyF') { e.preventDefault(); format(E); return; }
        if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) { e.preventDefault(); enter(E); return; }
        if (e.key === 'Backspace' && !mod && !e.altKey && s === ta.selectionEnd && s > 0 && PAIR[v[s - 1]] === v[s] && v[s]) { e.preventDefault(); edit(E, s - 1, s + 1, '', s - 1); }
    }
    // A bracket or a quote typed: its partner comes too, around a selection or where nothing stands after it; a closer typed
    // before the same closer steps over it. beforeinput, so a phone's keyboard does the same.
    function onType(E, e) {
        if (e.inputType !== 'insertText' || !e.data || e.data.length !== 1 || e.isComposing || E.lang === 'text') return;
        const ta = E.ta, c = e.data, s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
        if (s === en && CLOSERS.includes(c) && v[s] === c && (PAIR[c] !== c || (s > 0 && !/[\s([{,=:]/.test(v[s - 1])))) { e.preventDefault(); ta.setSelectionRange(s + 1, s + 1); caretSoon(E); return; }
        const shut = PAIR[c]; if (!shut) return;
        const quote = c === shut;
        if (s !== en) { e.preventDefault(); edit(E, s, en, c + v.slice(s, en) + shut, s + 1, en + 1); return; }
        if (v[s] && !/[\s)\]},;:]/.test(v[s])) return;
        if (quote && (/[\w\\]/.test(v[s - 1] || '') || (c === "'" && /^(markdown|text)$/.test(E.lang)))) return;
        e.preventDefault(); edit(E, s, s, c + shut, s + 1);
    }

    // ── Format: JSON, by our own small printer, only when nothing in it is broken. Numbers and texts stay as written. ────
    function printJSON(s, U) {
        let o = '', d = 0, i = 0; const n = s.length, nl = () => '\n' + U.repeat(d);
        while (i < n) {
            const c = s[i];
            if (c === '"') { let j = i + 1; while (j < n && s[j] !== '"') j += s[j] === '\\' ? 2 : 1; o += s.slice(i, j + 1); i = j + 1; continue; }
            if (c === '{' || c === '[') { let j = i + 1; while (j < n && /\s/.test(s[j])) j++; if (s[j] === (c === '{' ? '}' : ']')) { o += c + s[j]; i = j + 1; continue; } d++; o += c + nl(); i++; continue; }
            if (c === '}' || c === ']') { d--; o += nl() + c; i++; continue; }
            if (c === ',') { o += ',' + nl(); i++; continue; }
            if (c === ':') { o += ': '; i++; continue; }
            if (/\s/.test(c)) { i++; continue; }
            let j = i; while (j < n && !/[\s,:\]}[{"]/.test(s[j])) j++; o += s.slice(i, j); i = j;
        }
        return o;
    }
    function format(E) {
        const v = E.ta.value;
        if (E.lang !== 'json' || !v.trim() || E.C.lint(v, 'json').length) return false;
        const out = printJSON(v, E.unit === '\t' ? '\t' : E.unit) + (v.endsWith('\n') ? '\n' : '');
        if (out !== v) edit(E, 0, v.length, out, 0);
        say(E, 'Formatted');
        return true;
    }

    function skip(ta) { return !ta || ta.tagName !== 'TEXTAREA' || ta.closest('[data-ov-native]') || doc.documentElement.getAttribute('data-ov-forms') === 'off'; }
    function enhance(scope) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        const list = base.matches && base.matches('textarea[data-ov="code"]') ? [base] : base.querySelectorAll('textarea[data-ov="code"]');
        return ready.then(() => { let n = 0; if (!root.OVCode) return 0; for (const ta of list) if (!all.has(ta) && !skip(ta) && ta.isConnected) { make(ta); n++; } return n; });
    }
    function api(E) {
        return {
            get value() { return E.ta.value; }, set value(x) { E.ta.value = x; },
            get lang() { return E.lang; },
            lint: () => lint(E), format: () => format(E), focus: () => E.ta.focus(),
            insert: (text) => { const s = E.ta.selectionStart, e = E.ta.selectionEnd; edit(E, s, e, String(text), s + String(text).length); },
        };
    }
    doc.addEventListener('selectionchange', () => { const E = all.get(doc.activeElement); if (E) caretSoon(E); });
    root.OVCodeEdit = { enhance, of: (ta) => (all.has(ta) ? api(all.get(ta)) : null) };
    const start = () => enhance(doc);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : undefined);
