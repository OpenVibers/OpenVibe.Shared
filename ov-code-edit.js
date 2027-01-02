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
 *   copies them · Shift+Alt+F formats JSON, CSS, SQL and HTML · a press on a line's number selects it · Ctrl/Cmd+F finds
 *   and replaces (regular expressions, whole words) · Ctrl/Cmd+D selects the next same word (one text area has one caret:
 *   said so) · words complete from the text and the language (↑ ↓, Enter or Tab) · Ctrl/Cmd+Z goes on back past a reload
 *   for 30 minutes (sessionStorage, per person; never for data-private, a password, a key or a text holding one) · Wrap,
 *   text size and full size in the head; a map of the code from 1100 px; on a phone a row of keys over its keyboard (Tab,
 *   undo, arrows, brackets, quotes), where visualViewport ends.
 *
 *   OVCodeEdit.of(textarea)   → { value, lang, lint(), format(), insert(text), focus() }, or null
 *   OVCodeEdit.enhance(root)  every textarea[data-ov="code"] under root (ov-forms.js calls it)
 *   'ov-code-lint' on the textarea: detail.marks, [{ line, col, end, level, message }], after each look for mistakes
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVCodeEdit) return;
    const doc = root.document;
    const SIBLING_REV = { 'ov-code.js': '3698473cb3cb', 'ov-code.css': '06249fd40de8', 'ov-code-edit.css': 'c9d80314637c' };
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
            + `${FORMATS[lang] ? '<button type="button" class="ovcd-btn" data-ovce-format title="Format (Shift+Alt+F)"><i data-ov-icon="wand" aria-hidden="true"></i><span>Format</span></button>' : ''}`
            + `${btn('find', 'search', 'Find and replace (Ctrl+F)')}${btn('wrap', 'align-left', 'Wrap long lines', 1)}${btn('size', 'text', 'Text size')}${btn('full', 'expand', 'Full size', 1)}</span></div>`
            + '<div class="ovce-find" role="search" data-ov-native hidden><div class="ovce-frow"><i data-ov-icon="search" aria-hidden="true"></i><input type="text" data-ovce-q aria-label="Find" placeholder="Find" autocomplete="off" spellcheck="false" enterkeyhint="next">'
            + `<span class="ovce-fbtn"><span class="ovce-count"></span>${btn('prev', 'arrow-up', 'Previous (Shift+Enter)')}${btn('next', 'arrow-down', 'Next (Enter)')}${btn('shut', 'close', 'Close (Escape)')}</span></div>`
            + '<div class="ovce-frow"><i data-ov-icon="swap" aria-hidden="true"></i><input type="text" data-ovce-r aria-label="Replace with" placeholder="Replace" autocomplete="off" spellcheck="false" enterkeyhint="done">'
            + '<span class="ovce-fbtn"><button type="button" class="ovcd-btn ovce-tog" data-ovce-re aria-pressed="false" aria-label="Regular expression" title="Regular expression">.*</button><button type="button" class="ovcd-btn ovce-tog" data-ovce-word aria-pressed="false" aria-label="Whole words" title="Whole words">W</button>'
            + '<button type="button" class="ovcd-btn" data-ovce-one>Replace</button><button type="button" class="ovcd-btn" data-ovce-all>All</button></span></div></div>'
            + '<div class="ovce-main"><div class="ovce-body"><div class="ovce-in"><div class="ovce-gut" aria-hidden="true"><div class="ovce-nums"></div><div class="ovce-gcur"></div></div>'
            + `<div class="ovce-code"><div class="ovce-cur"></div><div class="ovce-lines" aria-hidden="true"></div><div class="ovce-tip" role="tooltip" hidden></div><ul class="ovce-hint" role="listbox" id="${id}-words" aria-label="Words" hidden></ul></div></div></div>`
            + '<div class="ovce-map" aria-hidden="true" hidden><canvas></canvas><div class="ovce-view"></div></div></div>'
            + `<ol class="ovce-list" hidden></ol><span class="ovcd-sr" id="${id}-hint">Code, ${esc(C.LANGS[lang] || 'Text')}. Tab indents; press Escape, then Tab, to leave.</span><span class="ovcd-sr" aria-live="polite"></span>`;
        // The editor takes the text area's own place: its margin, its width, its part of a flex or grid row.
        for (const k of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'flex', 'alignSelf', 'gridArea', 'order']) box.style[k] = cs[k];
        if (wide && parentW && Math.abs(wide - parentW) > 1) box.style.width = `${wide}px`;
        ta.before(box);
        const $ = (s) => box.querySelector(s);
        const E = { ta, box, lang, C, id, secret: secretField(ta, lang), body: $('.ovce-body'), bar: $('.ovce-find'), q: $('[data-ovce-q]'), r: $('[data-ovce-r]'), count: $('.ovce-count'), hint: $('.ovce-hint'), map: $('.ovce-map'), view: $('.ovce-view'),
            f: { q: '', re: false, word: false, hits: [], now: -1, lines: new Map(), v: null }, wrap: false, size: -1, words: null, nums: $('.ovce-nums'), gcur: $('.ovce-gcur'), code: $('.ovce-code'), cur: $('.ovce-cur'), linesEl: $('.ovce-lines'), tip: $('.ovce-tip'),
            list: $('.ovce-list'), bad: $('[data-ovce-bad]'), pos: $('.ovce-pos'), live: box.lastElementChild, v: null, lines: [], rows: [], els: [], starts: [0], marks: new Map(), found: [], br: null, leave: false, said: '', n: -1 };
        E.code.appendChild(ta);
        E.io = typeof root.IntersectionObserver === 'function' ? new root.IntersectionObserver((es) => { for (const x of es) x.target.classList.toggle('is-far', !x.isIntersecting); }, { root: E.body, rootMargin: '100% 0px' }) : null;
        ta.classList.add('ovce-ta');
        for (const [k, v] of [['spellcheck', 'false'], ['autocapitalize', 'off'], ['autocomplete', 'off'], ['autocorrect', 'off'], ['wrap', 'off'], ['translate', 'no']]) ta.setAttribute(k, v);
        ta.setAttribute('aria-describedby', `${ta.getAttribute('aria-describedby') || ''} ${id}-hint`.trim());
        ta.setAttribute('aria-autocomplete', 'list'); ta.setAttribute('aria-controls', `${id}-words`);
        const head = box.firstElementChild.offsetHeight;
        // Nothing on the page moves: the whole editor is as tall as the text area was, with at least six lines to write in.
        E.body.style.height = `${Math.max(tall - head - 2, 6 * parseFloat(root.getComputedStyle(E.linesEl).lineHeight) + 20)}px`;
        setUnit(E);
        // A page that sets textarea.value sees it drawn, as with any field.
        Object.defineProperty(ta, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(x) { VALUE.set.call(this, x); setUnit(E); update(E); lintSoon(E, 0); measureSoon(E); mapSoon(E, 60); if (E.f.q) findSoon(E); } });
        ta.addEventListener('input', (e) => {
            update(E); lintSoon(E, 350); caretSoon(E); measureSoon(E); mapSoon(E, 300);
            if (E.f.q) findSoon(E);
            if (/^history/.test(e.inputType || '')) E.undid = true;
            if (!E.applying) { E.ours = false; keepSoon(E); }
            E.typed = e.inputType === 'insertText' && /^[\w$]$/.test(e.data || '');
        });
        ta.addEventListener('keydown', (e) => onKey(E, e));
        ta.addEventListener('beforeinput', (e) => onType(E, e));
        ta.addEventListener('scroll', () => { if (ta.scrollTop || ta.scrollLeft) ta.scrollTop = ta.scrollLeft = 0; });
        for (const t of ['select', 'selectionchange', 'pointerup', 'focus', 'keydown', 'keyup']) ta.addEventListener(t, () => caretSoon(E));
        ta.addEventListener('blur', () => { E.leave = false; E.note = null; showTip(E, null); closeHint(E); keep(E); setTimeout(() => { if (!all.has(doc.activeElement)) keysHide(); }, 0); });
        ta.addEventListener('focus', () => keysShow(E));
        ta.addEventListener('pointermove', (e) => hover(E, e));
        ta.addEventListener('pointerleave', () => hover(E, null));
        root.addEventListener('pagehide', () => keep(E));
        if (ta.form) ta.form.addEventListener('reset', () => setTimeout(() => { update(E); lintSoon(E, 0); }));
        $('.ovce-gut').addEventListener('pointerdown', (e) => {
            const i = lineAtY(E, e.clientY - E.nums.getBoundingClientRect().top + (parseFloat(root.getComputedStyle(E.linesEl).paddingTop) || 0));
            e.preventDefault(); ta.focus({ preventScroll: true }); ta.setSelectionRange(E.starts[i], i + 1 < E.lines.length ? E.starts[i + 1] : ta.value.length); caretSoon(E);
        });
        box.addEventListener('click', (e) => {
            const at = e.target.closest('[data-at]');
            if (at) { const [l, a, b] = at.dataset.at.split(',').map(Number); goTo(E, l, a, b); return; }
            if (e.target.closest('[data-ovce-bad]') && E.found[0]) { const f = E.found[0]; goTo(E, f.line - 1, f.col - 1, f.end - 1); return; }
            if (e.target.closest('[data-ovce-format]')) format(E);
            const b = e.target.closest('button'), k = b && Object.keys(b.dataset).find((x) => /^ovce[A-Z]/.test(x));
            const act = { ovceFind: () => openFind(E), ovceWrap: () => setLook(E, { wrap: !E.wrap }), ovceSize: () => setLook(E, { size: E.size + 1 }), ovceFull: () => full(E, !E.box.classList.contains('is-full')),
                ovcePrev: () => step(E, -1), ovceNext: () => step(E, 1), ovceShut: () => closeFind(E, true), ovceOne: () => replace(E, false), ovceAll: () => replace(E, true),
                ovceRe: () => { E.f.re = !E.f.re; b.setAttribute('aria-pressed', E.f.re); search(E); }, ovceWord: () => { E.f.word = !E.f.word; b.setAttribute('aria-pressed', E.f.word); search(E); } };
            if (act[k]) act[k]();
        });
        E.q.addEventListener('input', () => { E.f.q = E.q.value; search(E); });
        // Enter in the bar's fields goes to the next match (Shift: the one before), never sends the form.
        E.bar.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); closeFind(E, true); } else if (e.key === 'Enter') { e.preventDefault(); if (e.target === E.r) replace(E, e.ctrlKey || e.metaKey); else step(E, e.shiftKey ? -1 : 1); }
            else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); E.q.select(); }
        });
        E.hint.addEventListener('pointerdown', (e) => e.preventDefault());
        E.hint.addEventListener('click', (e) => { const o = e.target.closest('[role="option"]'); if (o) take(E, +o.dataset.i); });
        E.body.addEventListener('scroll', () => view(E), { passive: true });
        E.map.addEventListener('pointerdown', (e) => { e.preventDefault(); try { E.map.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ } jump(E, e); });
        E.map.addEventListener('pointermove', (e) => { if (E.map.hasPointerCapture(e.pointerId)) jump(E, e); });
        if (typeof root.ResizeObserver === 'function') { E.ro = new root.ResizeObserver(() => { measureSoon(E); mapSoon(E, 60); }); E.ro.observe(E.linesEl); E.ro.observe(E.body); }
        all.set(ta, E); live.add(E);
        update(E); lint(E); setLook(E, LOOK.get()); history(E); caret(E);
        return E;
    }
    const btn = (k, icon, label, pressed) => `<button type="button" class="ovcd-btn" data-ovce-${k} aria-label="${label.replace(/ \(.*/, '')}" title="${label}"${pressed ? ' aria-pressed="false"' : ''}><i data-ov-icon="${icon}" aria-hidden="true"></i></button>`;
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
        const moved = (m) => { if (!m.size) return m; const o = new Map(); for (const [l, x] of m) { if (l < s) o.set(l, x); else if (l >= eOld) o.set(l + shift, x); } return o; };
        E.marks = moved(E.marks); E.f.lines = moved(E.f.lines);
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
        if (!E.wrap) numbers(E);
        if (E.br && (E.br[0] >= lines.length || E.br[2] >= lines.length)) E.br = null;
    }
    function numbers(E) {
        const n = E.lines.length; if (E.n === n) return;
        const from = Math.max(0, Math.floor((Math.min(E.n, n) - 1) / BLOCK)), want = Math.ceil(n / BLOCK), kids = E.nums.children;
        while (kids.length > want) E.nums.lastElementChild.remove();
        for (let k = from; k < want; k++) { let t = ''; for (let i = k * BLOCK + 1; i <= Math.min(n, (k + 1) * BLOCK); i++) t += i + '\n'; if (!kids[k]) E.nums.appendChild(doc.createElement('div')); kids[k].textContent = t.slice(0, -1); }
        E.n = n;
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
        for (const h of E.f.lines.get(i) || []) marks.push([h[0], h[1], h[2], -1]);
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
        if (E.wrap && E.els[l]) for (const b of [E.cur, E.gcur]) { b.style.setProperty('--ovce-y', `${E.els[l].offsetTop}px`); b.style.setProperty('--ovce-h', `${E.els[l].offsetHeight}px`); }
        if (E.note && (E.note.s !== s || E.note.e !== e)) E.note = null;
        if (E.typed && s === e) hintNow(E); else if (!E.hint.hidden && s !== E.hintAt) closeHint(E);
        E.typed = false;
        E.gcur.textContent = l + 1;
        E.pos.textContent = s !== e ? `${e - s} selected` : `Ln ${l + 1}, Col ${cols(E.lines[l].slice(0, col)) + 1}`;
        const was = E.br; E.br = s === e ? match(E, l, col) : null;
        if (String(was) !== String(E.br)) for (const i of new Set([...(was ? [was[0], was[2]] : []), ...(E.br ? [E.br[0], E.br[2]] : [])])) draw(E, i);
        const here = (E.marks.get(l) || []).find((m) => col >= m.from && col <= m.to);
        if (doc.activeElement === ta) reveal(E, l, col);
        if (doc.activeElement === ta) { showTip(E, here || E.note || null); if (here && E.said !== here.message) say(E, `${here.level === 'error' ? 'Mistake' : 'Careful'}: ${here.message}`); E.said = here ? here.message : ''; }
    }
    // The caret stays in sight, also when a script or the list of mistakes moves it: its line, then its column.
    function reveal(E, l, col) {
        const b = E.body, pad = parseFloat(root.getComputedStyle(E.linesEl).paddingTop) || 0, top = yOf(E, l), lh = lineH(E);
        if (top < b.scrollTop) b.scrollTop = top - pad; else if (top + lh > b.scrollTop + b.clientHeight) b.scrollTop = top + lh + pad - b.clientHeight;
        const r = spot(E, l, col); if (!r || !r.left) return;
        const x = r.left, box = b.getBoundingClientRect(), g = E.nums.parentElement.getBoundingClientRect().right;
        if (x < g + 8) b.scrollLeft -= g + 8 - x; else if (x > box.left + b.clientWidth - 24) b.scrollLeft += x - (box.left + b.clientWidth - 24);
        // The phone's row of keys lies over the page: the caret's line stays above it.
        if (KEYS && !KEYS.hidden && KEYS.E === E) { const under = r.bottom + 8 - KEYS.getBoundingClientRect().top; if (under > 0) root.scrollBy(0, under); }
    }
    // Where a line starts, from the top of the lines' own box: whole lines of one height, or each as tall as it wraps.
    const yOf = (E, l) => (E.wrap && E.els[l] ? E.els[l].offsetTop : (parseFloat(root.getComputedStyle(E.linesEl).paddingTop) || 0) + l * lineH(E));
    function lineAtY(E, y) {
        const n = E.lines.length; if (!E.wrap) return Math.max(0, Math.min(n - 1, Math.floor((y - yOf(E, 0)) / lineH(E))));
        let lo = 0, hi = n - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (yOf(E, mid) <= y) lo = mid; else hi = mid - 1; } return lo;
    }
    // The box of one column of a line, on the screen.
    function spot(E, l, col) {
        const d = E.els[l]; if (!d) return null;
        const walk = doc.createTreeWalker(d, 4); let n, left = col;
        while ((n = walk.nextNode()) && left > n.length) left -= n.length;
        const r = doc.createRange(); if (n) { r.setStart(n, left); r.setEnd(n, Math.min(n.length, left + 1)); } else r.setStart(d, 0);
        const rs = r.getClientRects(), box = rs[0] || r.getBoundingClientRect(); return box.height ? box : d.getBoundingClientRect();
    }
    const kindAt = (E, i, c) => { let at = 0; for (const [k, t] of E.rows[i] || []) { if (c < at + t.length) return k; at += t.length; } return ''; };
    // The bracket before or after the caret, and its partner: only signs count, never one inside a text or a comment.
    function match(E, l, col) {
        const text = E.lines[l], OPEN = '([{', SHUT = ')]}';
        for (const c of [col - 1, col]) {
            const ch = text[c]; if (!ch || (!OPEN.includes(ch) && !SHUT.includes(ch)) || kindAt(E, l, c) !== 'p') continue;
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
        const sq = m.k == null ? null : E.linesEl.querySelector(`[data-m="${m.k}"]`), r = sq ? sq.getBoundingClientRect() : m.k == null && spot(E, m.l, m.c);
        if (!r) { tip.hidden = true; return; }
        tip.className = `ovce-tip is-${m.level}`; tip.textContent = m.message; tip.hidden = false;
        const c = E.code.getBoundingClientRect(), b = E.body.getBoundingClientRect(), g = E.nums.parentElement.getBoundingClientRect().right;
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
        // The word list takes the keys it shows while it is open.
        if (!E.hint.hidden && !mod && !e.altKey) {
            const n = E.hint.children.length;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick(E, (E.pick + (e.key === 'ArrowUp' ? n - 1 : 1)) % n); return; }
            if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); take(E, E.pick); return; }
            if (e.key === 'Escape') { e.preventDefault(); closeHint(E); return; }
        }
        if (e.key === 'Escape' && E.box.classList.contains('is-full')) { e.preventDefault(); full(E, false); return; }
        if (e.key === 'Escape' && !E.bar.hidden) { e.preventDefault(); closeFind(E, false); return; }
        if (e.key === 'Escape') { if (!E.leave) { E.leave = true; say(E, 'Tab now leaves the editor'); } return; }
        if (mod && !e.altKey && e.code === 'KeyF') { e.preventDefault(); openFind(E); return; }
        if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyD') { e.preventDefault(); nextSame(E); return; }
        if (mod && !e.altKey && (e.code === 'KeyZ' || (e.code === 'KeyY' && !e.metaKey))) { if (undo(E, e.code === 'KeyY' || e.shiftKey)) e.preventDefault(); return; }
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
        if (e.inputType !== 'insertText' || !e.data || e.data.length !== 1 || e.isComposing) return;
        if (typed(E, e.data)) e.preventDefault();
    }
    // What one sign typed does here; true when it was done (the browser must not type it too). The phone's keys use it as well.
    function typed(E, c) {
        if (E.lang === 'text') return false;
        const ta = E.ta, s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
        if (s === en && CLOSERS.includes(c) && v[s] === c && (PAIR[c] !== c || (s > 0 && !/[\s([{,=:]/.test(v[s - 1])))) { ta.setSelectionRange(s + 1, s + 1); caretSoon(E); return true; }
        const shut = PAIR[c]; if (!shut) return false;
        const quote = c === shut;
        if (s !== en) { edit(E, s, en, c + v.slice(s, en) + shut, s + 1, en + 1); return true; }
        if (v[s] && !/[\s)\]},;:]/.test(v[s])) return false;
        if (quote && (/[\w\\]/.test(v[s - 1] || '') || (c === "'" && /^(markdown|text)$/.test(E.lang)))) return false;
        edit(E, s, s, c + shut, s + 1); return true;
    }

    // ── Format: JSON, CSS, SQL and HTML, by our own small printers, only when lint finds nothing. Texts stay as written. ──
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
    // CSS: a rule's body one declaration a line, "name: value"; comments and texts as written; a selector's colon untouched.
    function printCSS(s, U) {
        let o = '', d = 0, i = 0; const n = s.length, nl = () => { o = o.replace(/[ \t]+$/, '') + '\n' + U.repeat(d); };
        while (i < n) {
            const c = s[i];
            if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2), e = j < 0 ? n : j + 2; o += s.slice(i, e); i = e; continue; }
            if (c === '"' || c === "'") { let j = i + 1; while (j < n && s[j] !== c) j += s[j] === '\\' ? 2 : 1; o += s.slice(i, j + 1); i = j + 1; continue; }
            if (/\s/.test(c)) { const j = i; while (i < n && /\s/.test(s[i])) i++; if (o.endsWith('*/') && s.slice(j, i).includes('\n')) nl(); else if (o && !/[\s(]$/.test(o) && !/^[;:,){}]/.test(s[i] || '')) o += ' '; continue; }
            if (c === '{') { o = `${o.trimEnd()} {`; d++; nl(); } else if (c === ';') { o = `${o.trimEnd()};`; nl(); }
            else if (c === '}') { d = Math.max(0, d - 1); o = o.trimEnd(); if (o.endsWith('{')) o += '}'; else { if (!/[;}]$|\*\/$/.test(o)) o += ';'; nl(); o += '}'; } nl(); if (!d) o += '\n'; }
            else if (c === ',' && !d) { o = `${o.trimEnd()}, `; }
            else if (c === ':' && d && /^[^{};]*[;}]/.test(s.slice(i + 1, i + 400) + ';')) { o = `${o.trimEnd()}: `; i++; while (i < n && /[ \t]/.test(s[i])) i++; continue; }
            else o += c;
            i++;
        }
        return o.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    }
    // SQL: each clause starts a line, AND and OR under it a step in; words, case, texts and comments stay as written.
    const CLAUSE = /^(select|from|where|group|order|having|limit|offset|union|except|intersect|insert|values|update|set|delete|returning|with)$/i, JOIN = /^(join|inner|left|right|full|cross|outer|natural)$/i;
    function printSQL(s, U, C) {
        const atoms = []; for (const row of C.tokens(s, 'sql')) { for (const [k, t] of row) if (k === 's' || k === 'c') atoms.push([k, t]); else for (const x of t.split(/(\s+|[(),;])/)) if (x) atoms.push([k, x]); atoms.push(['', '\n']); }
        let o = '', d = 0, prev = '', space = false, gap = false; const step = [0], line = (extra) => { o = o.replace(/[ \t]+$/, ''); if (o && !o.endsWith('\n')) o += '\n'; o += U.repeat(d + (extra || 0)); space = false; };
        const depth = () => { const last = o.slice(o.lastIndexOf('\n') + 1); return Math.floor((last.length - last.trimStart().length) / Math.max(1, U.length)); };
        for (const [k, t] of atoms) {
            if (/^\s+$/.test(t)) { space = true; if (prev === 'c') line(); continue; }
            if (gap) { o = `${o.trimEnd()}\n\n`; gap = false; space = false; }
            const w = t.toLowerCase();
            if (t === '(') { o += (space && !/[\s(]$/.test(o) ? ' ' : '') + '('; step.push(d); space = false; prev = t; continue; }
            if (t === ')') { d = step.length > 1 ? step.pop() : d; o = `${o.trimEnd()})`; prev = t; continue; }
            if (k !== 's' && k !== 'c' && CLAUSE.test(w)) { if (prev === '(') { d = depth() + 1; line(); } else if (o) line(); }
            else if (k !== 's' && k !== 'c' && JOIN.test(w) && !JOIN.test(prev)) line();
            else if (k !== 's' && k !== 'c' && (w === 'and' || w === 'or') && !/\bbetween\s+\S+$/i.test(o)) line(1);
            else if (space && o && !/[\s(]$/.test(o) && t !== ',' && t !== ';') o += ' ';
            o += t; space = false; prev = k === 'c' ? 'c' : t;
            if (t === ';') { d = 0; step.length = 1; gap = true; }
        }
        return o.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    }
    // HTML: a block's tags on lines of their own, one step in for each; what stands inline, inline (its spaces made one);
    // pre, textarea, script and style exactly as written.
    const HBLOCK = /^(html|head|body|header|footer|main|nav|section|article|aside|div|p|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|caption|colgroup|form|fieldset|legend|figure|figcaption|h[1-6]|blockquote|dl|dt|dd|title|meta|link|base|script|style|template|select|optgroup|option|details|summary|dialog|hr|br|noscript|pre|textarea|video|audio|source|track|picture|iframe|svg|address|menu)$/i;
    const HVOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i, HRAW = /^(pre|textarea|script|style)$/i;
    function printHTML(s, U) {
        const out = [], kind = [], re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|[^<]+|</g;
        let d = 0, line = '', m;
        const put = (k, t) => { out.push(U.repeat(d) + t); kind.push(k); };
        const flush = () => { const t = line.replace(/\s+/g, ' ').trim(); if (t) put('text', t); line = ''; };
        while ((m = re.exec(s))) {
            const [all, shut, name, , self] = m;
            if (all.startsWith('<!')) { flush(); put('', all.trim()); continue; }
            if (!name || !HBLOCK.test(name)) { line += all; continue; }
            flush();
            if (shut) {
                d = Math.max(0, d - 1); const k = kind.length, open = `<${name.toLowerCase()}`;
                // A block that holds a few words inline, or nothing, stays on one line.
                if (kind[k - 1] === 'text' && kind[k - 2] === 'open' && out[k - 2].trim().toLowerCase().startsWith(open) && out[k - 2].length + out[k - 1].trim().length + all.length <= 100) { out[k - 2] += out.pop().trim() + all; kind.pop(); kind[k - 2] = ''; continue; }
                if (kind[k - 1] === 'open' && out[k - 1].trim().toLowerCase().startsWith(open)) { out[k - 1] += all; kind[k - 1] = ''; continue; }
                put('', all); continue;
            }
            if (HRAW.test(name)) { const end = s.toLowerCase().indexOf(`</${name.toLowerCase()}`, re.lastIndex), close = end < 0 ? s.length : s.indexOf('>', end) + 1 || s.length; put('', s.slice(m.index, close)); re.lastIndex = close; continue; }
            const opens = !self && !HVOID.test(name); put(opens ? 'open' : '', all); if (opens) d++;
        }
        flush();
        return out.join('\n');
    }
    const FORMATS = { json: (v, U) => printJSON(v, U), css: printCSS, sql: printSQL, html: printHTML };
    function format(E) {
        const v = E.ta.value, how = FORMATS[E.lang];
        if (!how || !v.trim() || E.C.lint(v, E.lang).length) return false;
        const out = how(v, E.unit === '\t' ? '\t' : E.unit, E.C) + (v.endsWith('\n') ? '\n' : '');
        if (out !== v) edit(E, 0, v.length, out, 0);
        say(E, 'Formatted');
        return true;
    }

    // ── Find and replace (Ctrl/Cmd+F): every match lit under the text, the one it stands on brighter ─────────────────────
    const wordAt = (v, p) => { let a = p, b = p; while (a > 0 && /[\w$]/.test(v[a - 1])) a--; while (b < v.length && /[\w$]/.test(v[b])) b++; return a < b ? [a, b] : null; };
    function openFind(E) {
        const v = E.ta.value, s = E.ta.selectionStart, e = E.ta.selectionEnd, w = s === e && wordAt(v, s);
        const pick = s !== e ? (e - s < 200 && !v.slice(s, e).includes('\n') ? v.slice(s, e) : '') : w ? v.slice(w[0], w[1]) : '';
        if (pick) E.q.value = pick;
        E.bar.hidden = false; E.f.q = E.q.value; E.q.focus(); E.q.select(); search(E);
    }
    function closeFind(E, back) {
        E.bar.hidden = true; E.f.q = ''; E.f.hits = []; E.f.now = -1; paint(E);
        if (back) E.ta.focus({ preventScroll: true });
    }
    const findSoon = (E) => { clearTimeout(E.findT); E.findT = setTimeout(() => search(E), 120); };
    // Capitals in what is sought make it match them; otherwise either case. A pattern that does not parse is said, not thrown.
    function search(E) {
        clearTimeout(E.findT);
        const f = E.f, v = E.ta.value; f.v = v; f.hits = []; f.rx = null;
        if (f.q) {
            let src = f.re ? f.q : f.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (f.word) src = `(?<![\\w$])(?:${src})(?![\\w$])`;
            try { f.rx = new RegExp(src, `gm${/[A-Z]/.test(f.q) ? '' : 'i'}`); } catch { f.rx = false; }
        }
        if (f.rx) for (let m, n = 0; n++ < 50000 && f.hits.length < 5000 && (m = f.rx.exec(v));) { if (!m[0].length) { f.rx.lastIndex++; continue; } f.hits.push([m.index, m.index + m[0].length]); }
        const at = E.ta.selectionStart; f.now = f.hits.findIndex((h) => h[0] >= at); if (f.now < 0) f.now = f.hits.length ? 0 : -1;
        paint(E); counted(E);
    }
    function counted(E) {
        const f = E.f, n = f.hits.length, none = !!f.q && !n;
        const t = f.said || (f.rx === false ? 'Not a pattern' : !f.q ? '' : !n ? 'None' : `${f.now + 1} of ${n}${n >= 5000 ? '+' : ''}`); f.said = '';
        if (t !== E.count.textContent && t && E.bar.contains(doc.activeElement)) say(E, t);
        E.count.textContent = t;
        E.q.classList.toggle('is-bad', f.rx === false || none);
        for (const k of ['prev', 'next', 'one', 'all']) E.bar.querySelector(`[data-ovce-${k}]`).disabled = !n || ((k === 'one' || k === 'all') && (E.ta.readOnly || E.ta.disabled));
    }
    // The matches, split over the lines they stand on; only the lines whose matches changed are drawn again.
    function paint(E) {
        const f = E.f, was = f.lines, next = new Map();
        f.hits.forEach(([a, b], k) => {
            for (let l = lineAt(E, a); a < b && l < E.lines.length; l++) {
                const st = E.starts[l], end = st + E.lines[l].length, to = Math.min(b, end);
                if (to > a) { if (!next.has(l)) next.set(l, []); next.get(l).push([a - st, to - st, k === f.now ? 'ovce-hit is-now' : 'ovce-hit']); }
                a = end + 1;
            }
        });
        f.lines = next;
        const key = (x) => (x ? x.map((h) => h.join()).join('|') : '');
        for (const l of new Set([...was.keys(), ...next.keys()])) if (l < E.lines.length && key(was.get(l)) !== key(next.get(l))) draw(E, l);
    }
    // Enter goes to the one it stands on first (selected, also while the bar keeps the focus), then on.
    function step(E, d) {
        const f = E.f, ta = E.ta; if (f.v !== ta.value) search(E);
        const n = f.hits.length; if (!n) return;
        const h = f.hits[f.now], on = h && ta.selectionStart === h[0] && ta.selectionEnd === h[1];
        if (on || d < 0) f.now = (f.now + (on ? d : -1) + n) % n;
        const [a, b] = f.hits[f.now]; ta.setSelectionRange(a, b);
        paint(E); counted(E); const l = lineAt(E, b); reveal(E, l, b - E.starts[l]); caret(E);
    }
    const expand = (r, m) => r.replace(/\\([nt\\])/g, (x, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : '\\')).replace(/\$(\$|&|\d{1,2}|<([^>]*)>)/g, (all, x, name) => (x === '$' ? '$' : x === '&' ? m[0] : name != null ? (m.groups && m.groups[name]) || '' : m[+x] != null ? m[+x] : all));
    // Replace takes the one selected and selects the next; All is one step for Ctrl/Cmd+Z.
    function replace(E, every) {
        const f = E.f, ta = E.ta, back = doc.activeElement; if (f.v !== ta.value) search(E);
        if (!f.hits.length || ta.readOnly || ta.disabled) return;
        const v = ta.value, one = (h) => { if (!f.re) return E.r.value; f.rx.lastIndex = h[0]; const m = f.rx.exec(v); return m && m.index === h[0] ? expand(E.r.value, m) : E.r.value; };
        if (every) {
            const a = f.hits[0][0], n = f.hits.length; let out = '', at = a;
            for (const h of f.hits) { out += v.slice(at, h[0]) + one(h); at = h[1]; }
            edit(E, a, at, out, a + out.length); search(E); f.said = `Replaced ${n}`; counted(E); say(E, `Replaced ${n}`);
        } else {
            const h = f.hits[f.now];
            if (!(ta.selectionStart === h[0] && ta.selectionEnd === h[1])) { step(E, 1); return; }
            const t = one(h); edit(E, h[0], h[1], t, h[0] + t.length); search(E); step(E, 1);
        }
        if (back && E.bar.contains(back)) back.focus({ preventScroll: true });
    }
    // Ctrl/Cmd+D: the word at the caret, then the next one like it. A text area has one caret, so it moves, and says so.
    function nextSame(E) {
        const ta = E.ta, v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
        if (s === e) { const w = wordAt(v, s); if (w) { ta.setSelectionRange(w[0], w[1]); caretSoon(E); } return; }
        const w = v.slice(s, e); if (w.includes('\n')) return;
        const whole = /^[\w$]+$/.test(w), at = [];
        for (let i = v.indexOf(w); i >= 0 && at.length < 10000; i = v.indexOf(w, i + 1)) if (!whole || (!/[\w$]/.test(v[i - 1] || '') && !/[\w$]/.test(v[i + w.length] || ''))) at.push(i);
        let k = at.findIndex((i) => i >= e); if (k < 0) k = 0;
        const a = at.length ? at[k] : s; ta.setSelectionRange(a, a + w.length);
        const l = lineAt(E, a), shown = w.length > 24 ? `${w.slice(0, 22)}…` : w;
        E.note = { s: a, e: a + w.length, l, c: a - E.starts[l], level: 'info', message: at.length < 2 ? `"${shown}" is the only one.` : `${k + 1} of ${at.length}. A text area has one caret, so it moved to the next "${shown}". To change them all: Find (Ctrl+F), then All.` };
        say(E, E.note.message); caret(E);
    }

    // ── Undo that lasts past a reload: the text at each pause, in sessionStorage for 30 minutes, never for a secret ───────
    const TTL = 30 * 60 * 1000, KEEP = 50;
    const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk|rk|pk)_(?:live|test)_\w{8,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[\w-]{10,}|\beyJ[\w-]{10,}\.[\w-]{10,}\./;
    const secretField = (ta, lang) => !!ta.closest('[data-private]') || lang === 'env' || /^\.env/.test(ta.dataset.title || '')
        || /pass|secret|token|credential|otp|(^|[^a-z])(api|private|ssh|access)?[-_]?keys?([^a-z]|$)/i.test(`${ta.name} ${ta.id} ${ta.getAttribute('autocomplete') || ''} ${ta.dataset.title || ''}`);
    const store = () => { try { return root.sessionStorage; } catch { return null; } };
    // Whose texts: the signed-in person (as ov-composer.js keys its drafts), or nobody. Another person or a sign-out drops them all.
    const UNDO = 'ov-code-undo:';
    const who = () => { try { const n = root.OpenVibeNavbar, v = n && typeof n.viewer === 'function' ? n.viewer() : null; return v && v.signedIn ? String(v.id || v.username || '') : ''; } catch { return ''; } };
    function dropKept(but) {
        const S = store(); if (!S) return;
        try { for (let i = S.length - 1; i >= 0; i--) { const k = S.key(i); if (k && k.startsWith(UNDO) && (but == null || !k.startsWith(`${UNDO}${but}:`))) S.removeItem(k); } } catch { /* storage off */ }
    }
    let keptFor = null;
    const someoneElse = (drop) => { const w = who(); if (!drop && w === keptFor) return; if (drop || keptFor) dropKept(); keptFor = w; for (const E of live) history(E); };
    if (root.addEventListener) root.addEventListener('openvibe-viewer', () => someoneElse(false));
    if (doc.addEventListener) doc.addEventListener('openvibe-switch-account', () => someoneElse(true));
    function history(E) {
        const S = store(), ta = E.ta, w = who();
        if (keptFor === null) keptFor = w;
        if (w) dropKept(encodeURIComponent(w));
        E.hkey = `${UNDO}${encodeURIComponent(w)}:${root.location.pathname}:${ta.id || ta.name || Array.from(doc.querySelectorAll('textarea[data-ov="code"]')).indexOf(ta)}`;
        E.h = null; if (!S) return;
        if (E.secret) { forget(E); return; }
        let h = null; try { h = JSON.parse(S.getItem(E.hkey) || 'null'); } catch { h = null; }
        if (!h || !Array.isArray(h.list) || !(Date.now() - h.t < TTL) || !(h.pos >= 0 && h.pos < h.list.length) || h.list.some((x) => typeof x !== 'string' || SECRET.test(x))) h = { list: [ta.value], pos: 0 };
        else if (h.list[h.pos] !== ta.value) { h.list.length = h.pos + 1; h.list.push(ta.value); h.pos++; }
        E.h = h;
    }
    function keepSoon(E) { clearTimeout(E.keepT); E.keepT = setTimeout(() => keep(E), 600); }
    function keep(E) {
        clearTimeout(E.keepT); const H = E.h; if (!H) return; const v = E.ta.value;
        if (v === H.list[H.pos]) return;
        if (v.length > 100000) { E.h = null; forget(E); return; }
        if (v === H.list[H.pos - 1]) H.pos--; else if (v === H.list[H.pos + 1]) H.pos++; else { H.list.length = H.pos + 1; H.list.push(v); H.pos++; }
        let size = H.list.reduce((n, x) => n + x.length, 0);
        while (H.list.length > 2 && (H.list.length > KEEP || size > 400000)) { size -= H.list.shift().length; H.pos--; }
        save(E);
    }
    function save(E) {
        const S = store(); if (!S || !E.h) return;
        if (E.h.list.some((x) => SECRET.test(x))) { E.h = null; forget(E); return; }
        try { S.setItem(E.hkey, JSON.stringify({ t: Date.now(), list: E.h.list, pos: E.h.pos })); } catch { forget(E); }
    }
    function forget(E) { const S = store(); try { if (S) S.removeItem(E.hkey); } catch { /* storage off */ } }
    // The browser's own undo goes first; where it has nothing left (a page loaded again), the kept texts take over. true: done here.
    function undo(E, redo) {
        const H = E.h, ta = E.ta; if (!H || ta.readOnly || ta.disabled) return false;
        keep(E); if (!E.h) return false;
        if (E.ours && ta.value === H.list[H.pos]) { back(E, redo ? 1 : -1); return true; }
        const before = ta.value; E.undid = false;
        setTimeout(() => { if (!E.undid && ta.value === before && E.h) back(E, redo ? 1 : -1); }, 0);
        return false;
    }
    function back(E, d) {
        const H = E.h, to = H.list[H.pos + d]; if (to == null) return;
        const v = E.ta.value; let a = 0, t = 0;
        while (a < v.length && a < to.length && v[a] === to[a]) a++;
        while (t < v.length - a && t < to.length - a && v[v.length - 1 - t] === to[to.length - 1 - t]) t++;
        H.pos += d; E.applying = true; edit(E, a, v.length - t, to.slice(a, to.length - t), to.length - t); E.applying = false; E.ours = true; save(E);
    }

    // ── Words as they are typed: from the text itself and the language's own, most used first ────────────────────────────
    function hintNow(E) {
        const ta = E.ta, v = ta.value, p = ta.selectionStart;
        if (doc.activeElement !== ta || E.lang === 'text' || ta.readOnly) return closeHint(E);
        let a = p; while (a > 0 && /[\w$]/.test(v[a - 1])) a--;
        const pre = v.slice(a, p), l = lineAt(E, p), k = kindAt(E, l, Math.max(0, a - E.starts[l]));
        if (pre.length < 2 || /^\d/.test(pre) || /[\w$]/.test(v[p] || '') || k === 'c' || k === 's') return closeHint(E);
        if (!E.words || (E.words.v !== E.v && Date.now() - E.words.t > 1500)) {
            const n = new Map(); let seen = 0;
            for (const m of E.v.matchAll(/[A-Za-z_$][\w$]{2,40}/g)) { n.set(m[0], (n.get(m[0]) || 0) + 1); if (++seen > 60000) break; }
            for (const w of E.C.words ? E.C.words(E.lang) : []) if (!n.has(w)) n.set(w, 0.5);
            E.words = { v: E.v, t: Date.now(), n };
        }
        const lo = pre.toLowerCase(), caps = /[A-Z]/.test(pre) && pre === pre.toUpperCase(), got = [];
        for (const [w, c] of E.words.n) if (w.length > pre.length && w.toLowerCase().startsWith(lo)) got.push([caps && c === 0.5 ? w.toUpperCase() : w, c + (w.startsWith(pre) ? 100 : 0)]);
        got.sort((x, y) => y[1] - x[1] || x[0].length - y[0].length || (x[0] < y[0] ? -1 : 1));
        const list = got.slice(0, 8).map((x) => x[0]); if (!list.length) return closeHint(E);
        const opened = E.hint.hidden;
        E.hintAt = p; E.hintFrom = a; E.hintList = list; E.pick = 0;
        E.hint.innerHTML = list.map((w, i) => `<li role="option" id="${E.id}-w${i}" data-i="${i}" aria-selected="${!i}"><b>${esc(w.slice(0, pre.length))}</b>${esc(w.slice(pre.length))}</li>`).join('');
        E.hint.hidden = false; ta.setAttribute('aria-activedescendant', `${E.id}-w0`);
        const r = spot(E, lineAt(E, a), a - E.starts[lineAt(E, a)]), c = E.code.getBoundingClientRect(), b = E.body.getBoundingClientRect();
        if (!r) return closeHint(E);
        const below = r.bottom + E.hint.offsetHeight + 4 < Math.min(b.bottom, KEYS && !KEYS.hidden ? KEYS.getBoundingClientRect().top : Infinity);
        E.hint.style.left = `${Math.max(0, Math.min(r.left - c.left - 14, b.right - c.left - E.hint.offsetWidth - 8))}px`;
        E.hint.style.top = `${below ? r.bottom - c.top + 2 : r.top - c.top - E.hint.offsetHeight - 2}px`;
        if (opened) say(E, `${list.length === 1 ? 'One word' : `${list.length} words`}: ${list[0]}. Enter or Tab takes it.`);
    }
    function pick(E, i) {
        E.pick = i; Array.from(E.hint.children).forEach((o, k) => o.setAttribute('aria-selected', k === i));
        E.ta.setAttribute('aria-activedescendant', `${E.id}-w${i}`); const o = E.hint.children[i]; if (o) { o.scrollIntoView({ block: 'nearest' }); say(E, E.hintList[i]); }
    }
    function take(E, i) { const w = E.hintList && E.hintList[i]; if (w == null) return; const a = E.hintFrom, b = E.hintAt; closeHint(E); edit(E, a, b, w, a + w.length); }
    function closeHint(E) { if (E.hint.hidden) return; E.hint.hidden = true; E.hintList = null; E.hintAt = -1; E.ta.removeAttribute('aria-activedescendant'); }

    // ── Wrap, text size, full size (the head's buttons; wrap and size are kept for the next page) ─────────────────────────
    const COARSE = root.matchMedia ? root.matchMedia('(pointer: coarse)') : null, WIDE = root.matchMedia ? root.matchMedia('(min-width: 1100px)') : null;
    const LOOK = { get() { try { return JSON.parse(root.localStorage.getItem('ov-code-edit') || '{}') || {}; } catch { return {}; } }, set(o) { try { root.localStorage.setItem('ov-code-edit', JSON.stringify(o)); } catch { /* storage off */ } } };
    const SIZES = [[12, 18], [14, 22], [16, 24], [18, 28]];
    const live = new Set();
    function setLook(E, o) {
        const first = E.size < 0, fine = !(COARSE && COARSE.matches), box = E.box;
        E.wrap = 'wrap' in o ? !!o.wrap : E.ta.hasAttribute('data-wrap');
        box.classList.toggle('is-wrap', E.wrap); E.ta.setAttribute('wrap', E.wrap ? 'soft' : 'off');
        box.querySelector('[data-ovce-wrap]').setAttribute('aria-pressed', E.wrap);
        // A phone keeps 16 px (a smaller field makes the page zoom in) and its fingers: no size button there.
        const sz = box.querySelector('[data-ovce-size]'); sz.hidden = !fine;
        E.size = fine ? ((Number.isInteger(o.size) ? o.size : 1) % SIZES.length) : 1;
        if (fine) { const [fs, lh] = SIZES[E.size]; box.style.setProperty('--ovce-fs', `${fs}px`); box.style.setProperty('--ovce-lh', `${lh}px`); sz.setAttribute('aria-label', `Text size, ${fs} px`); sz.title = `Text size: ${fs} px`; }
        if (!first) LOOK.set({ wrap: E.wrap, size: fine ? E.size : (LOOK.get().size || 1) });
        E.n = -1; E.cl = -1; if (E.wrap) measure(E); else numbers(E);
        for (const b of [E.cur, E.gcur]) if (!E.wrap) { b.style.removeProperty('--ovce-y'); b.style.removeProperty('--ovce-h'); }
        caret(E); mapSoon(E, 0);
    }
    function full(E, on) {
        const box = E.box, b = box.querySelector('[data-ovce-full]');
        if (on) { E.spacer = doc.createElement('div'); E.spacer.style.cssText = box.style.cssText; E.spacer.style.height = `${box.offsetHeight}px`; box.before(E.spacer); } else if (E.spacer) { E.spacer.remove(); E.spacer = null; }
        box.classList.toggle('is-full', on); doc.documentElement.classList.toggle('ovce-lock', on);
        b.setAttribute('aria-pressed', on); b.title = on ? 'Back to its place (Escape)' : 'Full size'; b.firstElementChild.setAttribute('data-ov-icon', on ? 'compress' : 'expand');
        fit(E); E.ta.focus({ preventScroll: true }); measureSoon(E); mapSoon(E, 30); caretSoon(E);
    }
    // Full size on a phone is the part of the screen above its keyboard and the row of keys.
    function fit(E) {
        const vv = root.visualViewport, st = E.box.style;
        if (!vv || !E.box.classList.contains('is-full')) { st.top = st.height = ''; return; }
        const keys = KEYS && !KEYS.hidden && KEYS.E === E ? KEYS.offsetHeight / (vv.scale || 1) : 0;
        st.top = `${vv.offsetTop}px`; st.height = `${vv.height - keys}px`;
    }
    // Wrapped, each number stands beside the first row of its line, and as many empty rows follow it as the line wraps.
    function measureSoon(E) { if (E.wrap && !E.mraf) E.mraf = root.requestAnimationFrame(() => { E.mraf = 0; measure(E); }); }
    function measure(E) {
        if (!E.wrap) return;
        const lh = lineH(E), n = E.lines.length, kids = E.nums.children, want = Math.ceil(n / BLOCK);
        while (kids.length > want) E.nums.lastElementChild.remove();
        for (let k = 0; k < want; k++) {
            const out = [];
            for (let i = k * BLOCK; i < Math.min(n, (k + 1) * BLOCK); i++) { out.push(i + 1); for (let r = E.els[i] ? Math.round(E.els[i].offsetHeight / lh) : 1; r > 1; r--) out.push(''); }
            if (out[out.length - 1] === '') out[out.length - 1] = ' ';
            const t = out.join('\n'); if (!kids[k]) E.nums.appendChild(doc.createElement('div')); if (kids[k].textContent !== t) kids[k].textContent = t;
        }
        E.n = -1; if (doc.activeElement === E.ta) caretSoon(E);
    }

    // ── The map: every line in a few pixels, in its colours, from 1100 px; a press or a drag goes there ───────────────────
    function mapSoon(E, ms) { clearTimeout(E.mapT); E.mapT = setTimeout(() => drawMap(E), ms); }
    function drawMap(E) {
        const on = !!(WIDE && WIDE.matches) && E.box.offsetWidth >= 640; E.map.hidden = !on; if (!on) return;
        const cv = E.map.firstElementChild, w = E.map.clientWidth, h = E.map.clientHeight, dpr = root.devicePixelRatio || 1, g = w && h && cv.getContext('2d');
        if (!g) return;
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const ink = {}, probe = doc.createElement('span'); E.map.appendChild(probe);
        for (const k of ['', 'k', 't', 'f', 's', 'e', 'n', 'c', 'b', 'a', 'g', 'v', 'r', 'm', 'p', 'i', 'd']) { probe.className = k ? `tk-${k}` : 'ovce-ink'; ink[k] = root.getComputedStyle(probe).color; }
        probe.remove();
        const n = E.lines.length, row = Math.min(3, h / n), cw = Math.min(1.1, (w - 12) / 90), tall = Math.max(1, row * 0.7), every = Math.max(1, Math.floor(1 / row));
        for (let i = 0; i < n; i += every) {
            let col = 0; const y = i * row;
            for (const [k, t] of E.rows[i] || []) {
                g.fillStyle = ink[k] || ink['']; g.globalAlpha = k === 'c' ? 0.5 : 0.85;
                for (const m of t.matchAll(/\t|[^\S\t]+|\S+/g)) { const x = m[0]; if (x === '\t') col += 4 - (col % 4); else { if (/\S/.test(x)) g.fillRect(6 + col * cw, y, x.length * cw, tall); col += x.length; } }
                if (col > 90) break;
            }
        }
        E.mapH = Math.min(h, n * row); view(E);
    }
    function view(E) {
        if (E.map.hidden || !E.mapH) return;
        const b = E.body; E.view.style.top = `${(b.scrollTop / b.scrollHeight) * E.mapH}px`; E.view.style.height = `${Math.max(10, (b.clientHeight / b.scrollHeight) * E.mapH)}px`;
    }
    function jump(E, e) { const r = E.map.getBoundingClientRect(), b = E.body; if (E.mapH) b.scrollTop = ((e.clientY - r.top) / E.mapH) * b.scrollHeight - b.clientHeight / 2; }
    if (WIDE && WIDE.addEventListener) WIDE.addEventListener('change', () => { for (const E of live) mapSoon(E, 0); });
    if (typeof root.MutationObserver === 'function') new root.MutationObserver(() => { for (const E of live) mapSoon(E, 30); }).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme-mode', 'data-theme', 'class'] });

    // ── A phone: a row of keys over its keyboard, where the visible part of the page ends (visualViewport) ────────────────
    const KEYSET = [['tab', 'Tab'], ['undo', 'undo', 'Undo'], ['left', 'arrow-left', 'Left'], ['up', 'arrow-up', 'Up'], ['down', 'arrow-down', 'Down'], ['right', 'arrow-right', 'Right'], ...'(){}[]"\'`<>/=;:'];
    let KEYS = null;
    function keysShow(E) {
        if (!COARSE || !COARSE.matches || E.ta.readOnly || E.ta.disabled) return;
        if (!KEYS) {
            KEYS = doc.createElement('div'); KEYS.className = 'ovcd ovce-keys'; KEYS.hidden = true; KEYS.dataset.ovNative = '';
            KEYS.setAttribute('role', 'toolbar'); KEYS.setAttribute('aria-label', 'Keys for code');
            KEYS.innerHTML = KEYSET.map((k, i) => (typeof k === 'string' ? `<button type="button" tabindex="-1" data-k="${i}">${esc(k)}</button>`
                : k[2] ? `<button type="button" tabindex="-1" data-k="${i}" aria-label="${k[2]}"><i data-ov-icon="${k[1]}" aria-hidden="true"></i></button>` : `<button type="button" tabindex="-1" data-k="${i}" class="is-word">${k[1]}</button>`)).join('');
            // A press keeps the caret and the keyboard where they are.
            for (const t of ['pointerdown', 'mousedown']) KEYS.addEventListener(t, (e) => e.preventDefault());
            KEYS.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && KEYS.E) tapKey(KEYS.E, KEYSET[+b.dataset.k]); });
            doc.body.appendChild(KEYS);
            for (const t of ['resize', 'scroll']) (root.visualViewport || root).addEventListener(t, placeSoon, { passive: true });
            if (COARSE.addEventListener) COARSE.addEventListener('change', () => { if (!COARSE.matches) keysHide(); });
        }
        KEYS.E = E; KEYS.hidden = false; place();
    }
    function keysHide() { if (!KEYS || KEYS.hidden) return; const E = KEYS.E; KEYS.hidden = true; KEYS.E = null; if (E) fit(E); }
    function placeSoon() { if (KEYS && !KEYS.hidden && !KEYS.raf) KEYS.raf = root.requestAnimationFrame(() => { KEYS.raf = 0; place(); }); }
    function place() {
        if (!KEYS || KEYS.hidden) return;
        const vv = root.visualViewport, s = (vv && vv.scale) || 1;
        KEYS.style.width = `${(vv ? vv.width : root.innerWidth) * s}px`;
        const y = (vv ? vv.offsetTop + vv.height : root.innerHeight) - KEYS.offsetHeight / s;
        KEYS.style.transform = `translate(${vv ? vv.offsetLeft : 0}px, ${y}px) scale(${1 / s})`;
        if (KEYS.E) fit(KEYS.E);
    }
    function tapKey(E, k) {
        const ta = E.ta, key = typeof k === 'string' ? k : k[0];
        if (doc.activeElement !== ta) ta.focus({ preventScroll: true });
        if (key === 'tab') indent(E, false);
        else if (key === 'undo') { if (!undo(E, false)) doc.execCommand('undo'); }
        else if (/^(left|right|up|down)$/.test(key)) arrow(E, key);
        else if (!typed(E, key)) { const s = ta.selectionStart; edit(E, s, ta.selectionEnd, key, s + 1); }
        if (key !== 'up' && key !== 'down') E.want = null;
    }
    // Up and down keep the column they started from, as the keyboard's own arrows do.
    function arrow(E, k) {
        const ta = E.ta, s = ta.selectionStart, e = ta.selectionEnd; let p;
        if (k === 'left') p = s !== e ? s : Math.max(0, s - 1);
        else if (k === 'right') p = s !== e ? e : Math.min(ta.value.length, e + 1);
        else {
            const l = lineAt(E, e), to = l + (k === 'up' ? -1 : 1), col = E.want != null && E.wantAt === e ? E.want : e - E.starts[l];
            p = to < 0 ? 0 : to >= E.lines.length ? ta.value.length : E.starts[to] + Math.min(col, E.lines[to].length); E.want = col; E.wantAt = p;
        }
        ta.setSelectionRange(p, p); caretSoon(E);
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
