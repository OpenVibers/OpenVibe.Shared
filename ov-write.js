/**
 * openvibe-shared/ov-write.js — a writing surface of our own over a plain <textarea> (ask 170, WRITE_EDIT, 2027-01-02): Markdown
 * looks like what it will be while it is written. The look is ov-write.css; docs/write.md. ov-forms.js loads both the first time a
 * page draws one:
 *
 *   <textarea name="body" data-ov="write" data-blocks="/api/v1/blocks"></textarea>
 *
 * The textarea stays in the form and holds exactly what was typed: the form sends it, textarea.value = x draws x, and without
 * script it is a text area. Headings are large, bold is bold, a link is a link, a fence is coloured by ov-code.js, a :::block is a
 * quiet frame, [[icon:name]] is drawn; the line with the caret shows its marks. A bar stands over a selection, / at a line's start
 * opens the blocks (the basic ones, and data-blocks' registry: openvibe-publishing describe()), paste puts a link over selected
 * words and a spreadsheet's cells as a table, Enter goes on with a list or a quote, and undo is one history for all of it.
 *
 *   OVWrite.enhance(root)              every textarea[data-ov="write"] under root
 *   OVWrite.use(textarea, { ask })     what the host can do: ask({ text, how: 'shorter' | 'correct' }) → Promise<string> puts
 *                                      "Shorter" and "Correct" on the bar. No function, no button.
 *   the textarea's 'ov-write-ready' event (detail: the editor) says when it is drawn.
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVWrite) return;
    const doc = root.document;
    const SELF = ((doc.currentScript || doc.querySelector('script[src*="ov-write"]') || {}).src) || '/shared/ov-write.js';
    // By content hash (scripts/sibling-revs.js writes this line at each release).
    const SIBLING_REV = { 'ov-code.js': '3698473cb3cb', 'ov-code.css': '06249fd40de8' };
    const sibling = (f) => SELF.replace(/ov-write(?:\.[0-9a-f]{6,})?\.js([?#].*)?$/, '') + f + (SIBLING_REV[f] ? '?v=' + SIBLING_REV[f] : '');
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const icon = (n) => `<i data-ov-icon="${esc(n)}" aria-hidden="true" contenteditable="false"></i>`;
    const mk = (s) => (s ? `<span class="ovwr-mk">${esc(s)}</span>` : '');
    const editors = new WeakMap();
    let uid = 0;

    // ── What a line looks like: its class and its inner HTML, whose words are exactly the line's ───────────────────────────────
    const INL = /(`+)([^`]+?)\1(?:\{([\w+#-]{1,20})\})?|\*\*(?=\S)(.+?\S?)\*\*|__(?=\S)(.+?)__|\*(?=[^\s*])([^*]*?[^\s*]|[^\s*])\*|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_(?![\p{L}\p{N}])|~~(?=\S)(.+?)~~|==(\{\w+\})?(?=\S)(.+?)==|(!?)\[([^\]\n]*)\]\(([^()\s]*)((?:\s+"[^"]*")?)\)|\[\[([\w-]+):([^\]|]*)(\|[^\]]*)?\]\]|https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_~]/gu;
    function inline(s, depth) {
        if (depth > 3 || s.length > 1500) return esc(s);
        let out = '', at = 0, m;
        const re = new RegExp(INL.source, 'gu');
        while ((m = re.exec(s))) {
            out += esc(s.slice(at, m.index)); at = re.lastIndex;
            const w = m[0];
            if (m[1]) {
                const lang = m[3] && root.OVCode && root.OVCode.langOf(m[3]);
                out += mk(m[1]) + `<code class="ovwr-code ovcd-in">${lang ? toks(m[2], lang, 0) : esc(m[2])}</code>` + mk(m[1]) + mk(m[3] ? `{${m[3]}}` : '');
            } else if (m[4] != null) out += mk('**') + `<strong>${inline(m[4], depth + 1)}</strong>` + mk('**');
            else if (m[5] != null) out += mk('__') + `<strong>${inline(m[5], depth + 1)}</strong>` + mk('__');
            else if (m[6] != null || m[7] != null) out += mk(w[0]) + `<em>${inline(m[6] != null ? m[6] : m[7], depth + 1)}</em>` + mk(w[0]);
            else if (m[8] != null) out += mk('~~') + `<s>${inline(m[8], depth + 1)}</s>` + mk('~~');
            else if (m[10] != null) out += mk('==' + (m[9] || '')) + `<mark class="ovwr-hl">${inline(m[10], depth + 1)}</mark>` + mk('==');
            else if (m[12] != null) {
                out += `<span class="ovwr-a${m[11] ? ' is-pic' : ''}">` + (m[11] ? icon('image') : '') + mk(m[11] + '[') + `<span class="ovwr-at">${inline(m[12], depth + 1)}</span>`
                    + mk('](') + `<span class="ovwr-url ovwr-mk">${esc(m[13] + m[14])}</span>` + mk(')') + '</span>';
            } else if (m[15]) {
                const words = m[17] ? m[17].slice(1) : '';
                out += (m[15] === 'icon' ? icon(m[16].split(/\s/)[0]) : '') + mk(`[[${m[15]}:`) + (m[15] === 'icon' ? mk(m[16]) : `<span class="ovwr-tag">${esc(m[16])}</span>`)
                    + (m[17] ? mk('|') + inline(words, depth + 1) : '') + mk(']]');
            } else out += `<span class="ovwr-a"><span class="ovwr-at">${esc(w)}</span></span>`;
        }
        return out + esc(s.slice(at));
    }
    const toks = (text, lang, k) => {
        try { return root.OVCode.tokens(text, lang).map((l) => l.map(([kind, t]) => (kind ? `<span class="tk-${kind}">${esc(t)}</span>` : esc(t))).join(''))[k] || ''; } catch { return esc(text); }
    };
    let codeAsked = false;
    function needCode() {
        if (codeAsked || root.OVCode) return; codeAsked = true;
        if (!doc.querySelector('link[href*="ov-code.css"]')) doc.head.appendChild(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: sibling('ov-code.css') }));
        const s = Object.assign(doc.createElement('script'), { src: sibling('ov-code.js'), async: true });
        s.addEventListener('load', () => all.forEach((ed) => { if (!ed.box.isConnected) { all.delete(ed); return; } ed.drawn = []; draw(ed); }));
        doc.head.appendChild(s);
    }
    const all = new Set();
    const FENCE = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;
    const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\](?=\s|$))?(.*)$/;
    function shape(text) {
        const L = text.split('\n'), out = [];
        let depth = 0;
        for (let i = 0; i < L.length; i += 1) {
            const s = L[i], f = FENCE.exec(s), inside = depth ? ' is-in' : '';
            if (f && !(f[2][0] === '`' && f[3].includes('`'))) {
                const close = new RegExp(`^\\s{0,3}\\${f[2][0]}{${f[2].length},}\\s*$`);
                let j = i + 1; while (j < L.length && !close.test(L[j])) j += 1;
                const lang = f[3].trim().split(/[\s{]/)[0], id = lang && root.OVCode ? root.OVCode.langOf(lang) : '';
                if (lang && !root.OVCode) needCode();
                const body = L.slice(i + 1, j).join('\n');
                let lines = null;
                if (id && body.length < 200000) { try { lines = root.OVCode.tokens(body, id); } catch { lines = null; } }
                out.push(['ovwr-fence is-start ovcd-in' + (j >= L.length ? ' is-open' : '') + inside, mk(f[1] + f[2]) + (f[3] ? `<span class="ovwr-info">${esc(f[3])}</span>` : '')]);
                for (let k = i + 1; k < Math.min(j, L.length); k += 1) {
                    const t = lines && lines[k - i - 1];
                    out.push(['ovwr-fence ovcd-in' + inside, t ? t.map(([kind, x]) => (kind ? `<span class="tk-${kind}">${esc(x)}</span>` : esc(x))).join('') : esc(L[k])]);
                }
                if (j < L.length) out.push(['ovwr-fence is-end ovcd-in' + inside, mk(L[j])]);
                i = j; continue;
            }
            let m;
            if ((m = /^(\s*:::+)([\w-]*)(.*)$/.exec(s))) {
                if (!m[2] && !m[3].trim()) { depth = Math.max(0, depth - 1); out.push(['ovwr-blk is-end' + (depth ? ' is-in' : ''), mk(s)]); continue; }
                out.push(['ovwr-blk is-start' + inside, mk(m[1]) + `<b class="ovwr-bname">${esc(m[2])}</b><span class="ovwr-info">${esc(m[3])}</span>`]); depth += 1; continue;
            }
            if ((m = /^(#{1,6})(\s+)(.*)$/.exec(s))) { out.push([`ovwr-h${m[1].length}${inside}`, mk(m[1] + m[2]) + inline(m[3], 0)]); continue; }
            if ((m = /^(\s*(?:>\s?)+)(.*)$/.exec(s))) { out.push(['ovwr-q' + inside, mk(m[1]) + inline(m[2], 0)]); continue; }
            if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(s)) { out.push(['ovwr-hr' + inside, mk(s)]); continue; }
            if ((m = ITEM.exec(s))) {
                const ol = /\d/.test(m[2]), on = m[4] && m[4] !== '[ ]';
                out.push([(ol ? 'ovwr-li is-ol' : 'ovwr-li') + (m[4] ? ' is-task' : '') + (on ? ' is-done' : '') + inside, esc(m[1]) + (m[4]
                    ? `<span class="ovwr-tmk">${esc(m[2] + m[3])}</span><span class="ovwr-task${on ? ' is-on' : ''}">${esc(m[4])}</span>${esc(/^\s*/.exec(m[5])[0])}<span class="ovwr-itext">${inline(m[5].replace(/^\s+/, ''), 0)}</span>`
                    : `<span class="ovwr-bul">${esc(m[2])}</span>${esc(m[3])}${inline(m[5], 0)}`)]);
                continue;
            }
            const row = (x) => /^\s*\|.*\|\s*$/.test(x || ''), sep = (x) => /^\s*\|[\s|:-]*-[\s|:-]*$/.test(x || '');
            if (row(s)) {
                const cls = 'ovwr-tr' + (sep(s) ? ' is-sep' : sep(L[i + 1]) ? ' is-head' : '') + (row(L[i - 1]) ? '' : ' is-first') + (row(L[i + 1]) ? '' : ' is-last');
                out.push([cls + inside, s.split('|').map((c) => (sep(s) ? esc(c) : inline(c, 0))).join('<span class="ovwr-pipe">|</span>')]);
                continue;
            }
            out.push(['ovwr-p' + inside, inline(s, 0)]);
        }
        return out;
    }

    // ── The surface: one div a line; only the lines that changed are drawn again ───────────────────────────────────────────────
    function draw(ed) {
        const rows = shape(ed.text), surf = ed.surf;
        // What the browser left between the lines (a bare text node, a div of its own) is already in ed.text: it is drawn again.
        for (const c of Array.from(surf.childNodes)) if (c.nodeType !== 1) c.remove();
        let n = surf.firstElementChild;
        rows.forEach(([cls, html], i) => {
            const h = html || '<br>', c = 'ovwr-l ' + cls;
            if (!n) { n = doc.createElement('div'); surf.appendChild(n); ed.drawn[i] = null; }
            if (ed.drawn[i] !== c + h || n.className.replace(' is-here', '') !== c || n.childNodes.length === 0) { n.className = c; n.innerHTML = h; ed.drawn[i] = c + h; }
            n = n.nextElementSibling;
        });
        while (n) { const next = n.nextElementSibling; n.remove(); n = next; }
        ed.drawn.length = rows.length;
        ed.box.classList.toggle('is-empty', ed.text === '');
        here(ed, true);
        count(ed);
    }
    const textOf = (n) => (n.nodeType === 3 ? n.data : n.nodeType !== 1 || n.contentEditable === 'false' || n.tagName === 'BR' ? '' : Array.prototype.map.call(n.childNodes, textOf).join(''));
    const readDom = (ed) => Array.prototype.map.call(ed.surf.childNodes, textOf).join('\n');
    /** The place in the text of a point in the page. */
    function offsetAt(ed, node, off) {
        const surf = ed.surf;
        if (node === surf) { let p = 0; for (let i = 0; i < Math.min(off, surf.childNodes.length); i += 1) p += textOf(surf.childNodes[i]).length + 1; return Math.min(p, ed.text.length); }
        for (let x = node; x && x !== surf; x = x.parentNode) if (x.nodeType === 1 && x.contentEditable === 'false') { off = Array.prototype.indexOf.call(x.parentNode.childNodes, x); node = x.parentNode; }
        let line = node; while (line && line.parentNode !== surf) line = line.parentNode;
        if (!line) return null;
        let p = 0;
        for (const c of surf.childNodes) { if (c === line) break; p += textOf(c).length + 1; }
        let col = 0, done = false;
        (function walk(x) {
            if (x === node) { if (x.nodeType === 3) col += off; else for (let k = 0; k < off && k < x.childNodes.length; k += 1) col += textOf(x.childNodes[k]).length; done = true; return; }
            if (x.nodeType === 3) { col += x.data.length; return; }
            if (x.nodeType !== 1 || x.contentEditable === 'false') return;
            for (const c of x.childNodes) { walk(c); if (done) return; }
        })(line);
        return p + col;
    }
    function pointAt(ed, pos) {
        const L = ed.text.split('\n');
        let i = 0, start = 0;
        while (i < L.length - 1 && pos > start + L[i].length) { start += L[i].length + 1; i += 1; }
        const line = ed.surf.children[i];
        if (!line) return [ed.surf, ed.surf.childNodes.length];
        let col = pos - start, last = null;
        const w = doc.createTreeWalker(line, 4, { acceptNode: (t) => (t.parentNode.closest('[contenteditable="false"]') ? 2 : 1) });
        for (let t = w.nextNode(); t; t = w.nextNode()) { if (col <= t.data.length) return [t, col]; col -= t.data.length; last = t; }
        return last ? [last, last.data.length] : [line, 0];
    }
    function getSel(ed) {
        const s = root.getSelection();
        if (!s || !s.rangeCount || !ed.surf.contains(s.anchorNode)) return ed.sel;
        const a = offsetAt(ed, s.anchorNode, s.anchorOffset), f = offsetAt(ed, s.focusNode, s.focusOffset);
        if (a == null || f == null) return ed.sel;
        return (ed.sel = [Math.min(a, f), Math.max(a, f)]);
    }
    function setSel(ed, a, b) {
        ed.sel = [a, b];
        here(ed, false, a);
        const s = root.getSelection(), p = pointAt(ed, a), q = pointAt(ed, b);
        try { s.setBaseAndExtent(p[0], p[1], q[0], q[1]); } catch { /* the line is gone */ }
    }
    /** The line with the caret shows its marks; a selection being made moves nothing. */
    function here(ed, keep, at) {
        const [a, b] = at != null ? [at, at] : keep ? ed.sel : getSel(ed);
        if (a !== b && !keep) return;
        const i = ed.text.slice(0, a).split('\n').length - 1, n = ed.surf.children[i];
        if (ed.hereEl && ed.hereEl !== n) ed.hereEl.classList.remove('is-here');
        if (n && doc.activeElement === ed.surf) { n.classList.add('is-here'); ed.hereEl = n; } else ed.hereEl = null;
    }

    // ── Changes: every one goes through here, so undo is one history ───────────────────────────────────────────────────────────
    function record(ed, kind) {
        const now = Date.now();
        if (!(kind === 'type' && ed.kind === 'type' && now - ed.at < 1200)) { ed.undo.push([ed.text, ed.sel.slice()]); if (ed.undo.length > 400) ed.undo.shift(); }
        ed.redo.length = 0; ed.kind = kind; ed.at = now;
    }
    function commit(ed, a, b) {
        ed.writing = true; ed.value.set.call(ed.ta, ed.text); ed.writing = false;
        draw(ed); setSel(ed, a, b == null ? a : b);
        ed.ta.dispatchEvent(new root.Event('input', { bubbles: true }));
        slash(ed);
    }
    function apply(ed, a, b, ins, kind, selA, selB) {
        record(ed, kind || 'edit');
        ed.text = ed.text.slice(0, a) + ins + ed.text.slice(b);
        commit(ed, selA != null ? selA : a + ins.length, selB);
    }
    function step(ed, back) {
        const from = back ? ed.undo : ed.redo, to = back ? ed.redo : ed.undo;
        if (!from.length) return;
        to.push([ed.text, ed.sel.slice()]);
        const [t, s] = from.pop();
        ed.text = t; ed.kind = ''; commit(ed, s[0], s[1]);
    }
    const lineStart = (t, p) => t.lastIndexOf('\n', p - 1) + 1;
    const lineEnd = (t, p) => { const e = t.indexOf('\n', p); return e < 0 ? t.length : e; };
    function wrap(ed, m) {
        let [a, b] = getSel(ed); const t = ed.text;
        while (a < b && /\s/.test(t[a])) a += 1;
        while (b > a && /\s/.test(t[b - 1])) b -= 1;
        const one = m.length > 1 || (t[a - 2] !== m && t[b + 1] !== m);
        if (t.slice(a - m.length, a) === m && t.slice(b, b + m.length) === m && one) { record(ed, 'edit'); ed.text = t.slice(0, a - m.length) + t.slice(a, b) + t.slice(b + m.length); commit(ed, a - m.length, b - m.length); return; }
        const part = t.slice(a, b).split('\n').map((x) => (x.trim() ? m + x + m : x)).join('\n');
        apply(ed, a, b, part, 'edit', a + m.length, a + part.length - m.length);
    }
    function lines(ed, mark) {
        const [a, b] = getSel(ed), t = ed.text, s = lineStart(t, a), e = lineEnd(t, b);
        const rows = t.slice(s, e).split('\n'), strip = (x) => x.replace(/^(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)/, '');
        const on = rows.every((x) => !x.trim() || x.startsWith(mark));
        const out = rows.map((x) => (!x.trim() ? x : on ? x.slice(mark.length) : mark + strip(x))).join('\n');
        apply(ed, s, e, out, 'edit', s, s + out.length);
    }
    function link(ed) {
        const [a, b] = getSel(ed), w = ed.text.slice(a, b);
        if (/^https?:\/\/\S+$/.test(w)) apply(ed, a, b, `[](${w})`, 'edit', a + 1);
        else apply(ed, a, b, `[${w}]()`, 'edit', a + w.length + 3);
    }
    function enter(ed) {
        const [a, b] = getSel(ed), t = ed.text, s = lineStart(t, a), line = t.slice(s, a), rest = t.slice(b, lineEnd(t, b));
        const el = ed.surf.children[t.slice(0, a).split('\n').length - 1];
        let m;
        if (el && el.classList.contains('is-start') && el.classList.contains('is-open') && !rest && /^\s{0,3}(`{3,}|~{3,})/.test(line)) { const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line)[1]; apply(ed, a, b, `\n\n${f}`, 'line', a + 1); return; }
        if (el && el.classList.contains('ovwr-fence')) { apply(ed, a, b, '\n' + /^\s*/.exec(line)[0], 'line'); return; }
        if ((m = ITEM.exec(line)) || (m = /^(\s*(?:>\s?)+)(.*)$/.exec(line))) {
            const item = m.length > 3;
            if (!(item ? m[5] : m[2]).trim() && !rest.trim()) { apply(ed, s, b, '', 'line'); return; }   // an empty one ends the list
            const num = item && /^\d+/.exec(m[2]);
            const next = item ? m[1] + (num ? (+num[0] + 1) + m[2].slice(num[0].length) : m[2]) + m[3] + (m[4] ? '[ ] ' : '') : m[1];
            apply(ed, a, b, '\n' + next, 'line'); return;
        }
        apply(ed, a, b, '\n', 'line');
    }

    // ── Paste: a link over selected words, a spreadsheet's cells as a table, else the words as they are ─────────────────────────
    function pasted(ed, data) {
        const text = (data.getData('text/plain') || '').replace(/\r\n?/g, '\n');
        const [a, b] = getSel(ed), over = ed.text.slice(a, b);
        if (!text) return;
        if (over && !over.includes('\n') && /^https?:\/\/[^\s]+$/.test(text.trim())) { apply(ed, a, b, `[${over}](${text.trim()})`, 'paste'); return; }
        const rows = text.replace(/\n$/, '').split('\n');
        if (rows.length > 1 && rows.every((r) => r.includes('\t')) && new Set(rows.map((r) => r.split('\t').length)).size === 1) {
            const cell = (c) => c.trim().replace(/\|/g, '\\|');
            const md = rows.map((r) => `| ${r.split('\t').map(cell).join(' | ')} |`);
            md.splice(1, 0, `| ${rows[0].split('\t').map(() => '---').join(' | ')} |`);
            const s = lineStart(ed.text, a), pre = a > s ? '\n\n' : '';
            apply(ed, a, b, pre + md.join('\n') + '\n', 'paste'); return;
        }
        apply(ed, a, b, text, 'paste');
    }

    // ── / : the blocks, with search ─────────────────────────────────────────────────────────────────────────────────────────────
    const BASIC = [
        ['h2', 'Heading', 'heading', 'A large title', '## \x01'], ['h3', 'Small heading', 'heading', 'A title inside a part', '### \x01'],
        ['list', 'List', 'list', 'Points, one a line', '- \x01'], ['numbers', 'Numbered list', 'list', 'Steps in order', '1. \x01'],
        ['tasks', 'Tasks', 'check', 'Boxes to tick', '- [ ] \x01'], ['quote', 'Quote', 'quote', 'Words someone said', '> \x01'],
        ['code', 'Code', 'code', 'In colour, with its language', '```js\n\x01\n```'], ['table', 'Table', 'table', 'Rows and columns', '| \x01 |  |\n| --- | --- |\n|  |  |'],
        ['line', 'Line', 'minus', 'A quiet break', '---\n\x01'],
    ].map(([name, title, ic, about, write]) => ({ name, title, icon: ic, about, write }));
    const registries = new Map();
    function blocksOf(ed) {
        const url = ed.ta.dataset.blocks;
        if (!url) return BASIC;
        if (!registries.has(url)) {
            registries.set(url, BASIC);
            root.fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).then((j) => {
                const more = (j && Array.isArray(j.blocks) ? j.blocks : []).filter((x) => x && x.name && typeof x.example === 'string').map((x) => ({
                    name: String(x.name), title: String(x.title || x.name), icon: String(x.icon || 'square'), about: String(x.about || '').split(/(?<=\.)\s/)[0].slice(0, 90), write: x.example,
                }));
                registries.set(url, BASIC.concat(more));
                if (ed.menu) slash(ed);
            }).catch(() => {});
        }
        return registries.get(url);
    }
    function slash(ed) {
        const [a, b] = ed.sel, t = ed.text, s = lineStart(t, a), m = a === b && lineEnd(t, a) === a && /^\/([\p{L}\p{N} -]{0,24})$/u.exec(t.slice(s, a));
        if (!m || ed.noSlash === s) { if (!m) ed.noSlash = -1; closeMenu(ed); return; }
        const q = m[1].trim().toLowerCase();
        const found = blocksOf(ed).map((x) => [x, !q ? 1 : x.title.toLowerCase().startsWith(q) || x.name.startsWith(q) ? 3 : (x.title + ' ' + x.name + ' ' + x.about).toLowerCase().includes(q) ? 2 : 0])
            .filter((x) => x[1]).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
        if (!ed.menu) {
            ed.menu = Object.assign(doc.createElement('div'), { className: 'ovwr-menu', id: `${ed.id}-menu` });
            ed.menu.setAttribute('role', 'listbox'); ed.menu.setAttribute('aria-label', 'Blocks');
            ed.menu.addEventListener('pointerdown', (e) => { e.preventDefault(); const o = e.target.closest('[data-i]'); if (o) choose(ed, +o.dataset.i); });
            doc.body.appendChild(ed.menu);
            ed.surf.setAttribute('aria-controls', ed.menu.id);
        }
        ed.found = found; ed.pick = Math.min(ed.pick || 0, Math.max(0, found.length - 1)); ed.from = s;
        ed.menu.innerHTML = found.length ? found.map((x, i) => `<div class="ovwr-opt" role="option" id="${ed.id}-o${i}" data-i="${i}" aria-selected="${i === ed.pick}">`
            + `<span class="ovwr-pic">${icon(x.icon)}</span><span class="ovwr-words"><b>${esc(x.title)}</b><small>${esc(x.about)}</small></span></div>`).join('') : '<p class="ovwr-none">No block by that name</p>';
        pickTo(ed, ed.pick); place(ed, ed.menu);
    }
    function pickTo(ed, i) {
        if (!ed.menu || !ed.found.length) return;
        ed.pick = (i + ed.found.length) % ed.found.length;
        ed.menu.querySelectorAll('[aria-selected]').forEach((o) => o.setAttribute('aria-selected', String(+o.dataset.i === ed.pick)));
        const o = ed.menu.querySelector(`[data-i="${ed.pick}"]`);
        if (o) { ed.surf.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); }
    }
    function choose(ed, i) {
        const x = ed.found[i]; if (!x) return;
        const [a] = ed.sel, at = x.write.indexOf('\x01'), w = x.write.replace('\x01', '');
        closeMenu(ed);
        if (at >= 0) { apply(ed, ed.from, a, w, 'block', ed.from + at); return; }
        const n1 = w.indexOf('\n'), n2 = n1 < 0 ? -1 : w.indexOf('\n', n1 + 1);   // a registry example: its first words are chosen, to be written over
        apply(ed, ed.from, a, w, 'block', n1 < 0 ? ed.from + w.length : ed.from + n1 + 1, n1 < 0 ? null : ed.from + (n2 < 0 ? w.length : n2));
    }
    function closeMenu(ed) {
        if (!ed.menu) return;
        ed.menu.remove(); ed.menu = null;
        ['aria-controls', 'aria-activedescendant'].forEach((k) => ed.surf.removeAttribute(k));
    }
    /** Under the words (or over them where the keyboard or the window's end leaves no room), inside the window. */
    function place(ed, box, over) {
        const s = root.getSelection(); if (!s.rangeCount) return;
        const range = s.getRangeAt(0), list = range.getClientRects();
        let r = over ? range.getBoundingClientRect() : list[list.length - 1] || range.getBoundingClientRect();
        if (!r.height) { const l = ed.surf.children[ed.text.slice(0, ed.sel[0]).split('\n').length - 1]; if (l) r = l.getBoundingClientRect(); }
        const vv = root.visualViewport, top = vv ? vv.offsetTop : 0, bottom = vv ? vv.offsetTop + vv.height : root.innerHeight, vw = doc.documentElement.clientWidth;
        const w = box.offsetWidth, h = box.offsetHeight, gap = 8;
        const touch = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
        let y = over && !touch ? r.top - h - gap : r.bottom + gap;   // on a phone the bar goes under the words: the phone's own menu is over them
        if (y + h > bottom - gap) y = r.top - h - gap;
        if (y < top + gap) y = over ? r.bottom + gap : top + gap;
        box.style.left = `${Math.round(Math.max(gap, Math.min(vw - w - gap, (over ? r.left + r.width / 2 - w / 2 : r.left))))}px`;
        box.style.top = `${Math.round(y)}px`;
    }

    // ── The bar over a selection ────────────────────────────────────────────────────────────────────────────────────────────────
    const BAR = [['bold', '<b class="ovwr-glyph">B</b>', 'Bold', (ed) => wrap(ed, '**')], ['italic', '<i class="ovwr-glyph ovwr-it">I</i>', 'Italic', (ed) => wrap(ed, '*')],
        ['code', icon('code'), 'Code', (ed) => wrap(ed, '`')], ['link', icon('link'), 'Link', link], ['mark', '<span class="ovwr-glyph ovwr-hlg">ab</span>', 'Highlight', (ed) => wrap(ed, '==')],
        ['heading', icon('heading'), 'Heading', (ed) => lines(ed, '## ')], ['quote', icon('quote'), 'Quote', (ed) => lines(ed, '> ')], ['list', icon('list'), 'List', (ed) => lines(ed, '- ')],
        ['shorter', icon('compress'), 'Ask Vibe to shorten', (ed) => ask(ed, 'shorter'), 'ask'], ['correct', icon('check'), 'Ask Vibe to correct', (ed) => ask(ed, 'correct'), 'ask']];
    function bar(ed) {
        const [a, b] = ed.sel;
        if (a === b || doc.activeElement !== ed.surf || ed.menu) { if (ed.bar) ed.bar.hidden = true; return; }
        if (!ed.bar) {
            ed.bar = Object.assign(doc.createElement('div'), { className: 'ovwr-bar' });
            ed.bar.setAttribute('role', 'toolbar'); ed.bar.setAttribute('aria-label', 'Format');
            ed.bar.addEventListener('pointerdown', (e) => e.preventDefault());
            ed.bar.addEventListener('click', (e) => { const k = e.target.closest('[data-do]'); if (k) { const x = BAR.find((y) => y[0] === k.dataset.do); ed.surf.focus({ preventScroll: true }); setSel(ed, ed.sel[0], ed.sel[1]); x[3](ed); } });
            doc.body.appendChild(ed.bar);
        }
        const can = typeof ed.host.ask === 'function';
        ed.bar.innerHTML = BAR.filter((x) => !x[4] || can).map((x, i, l) => (x[4] && !l[i - 1][4] ? '<span class="ovwr-sep"></span>' : '')
            + `<button type="button" class="ovwr-btn" data-do="${x[0]}" aria-label="${esc(x[2])}" title="${esc(x[2])}">${x[1]}</button>`).join('');
        ed.bar.hidden = false; place(ed, ed.bar, true);
    }
    async function ask(ed, how) {
        const [a, b] = ed.sel, text = ed.text.slice(a, b), btn = ed.bar && ed.bar.querySelector(`[data-do="${how}"]`);
        if (btn) btn.setAttribute('aria-busy', 'true');
        try {
            const was = ed.text, out = await ed.host.ask({ text, how });
            // Written on while it waited: the answer goes only where those words still stand, once; else it is dropped.
            const at = ed.text === was ? a : ed.text.indexOf(text) === ed.text.lastIndexOf(text) ? ed.text.indexOf(text) : -1;
            if (typeof out === 'string' && out && at >= 0) apply(ed, at, at + text.length, out, 'ask', at, at + out.length);
        } catch { if (btn) btn.classList.add('is-bad'); } finally { if (btn) btn.removeAttribute('aria-busy'); }
    }

    // ── Words and reading time ──────────────────────────────────────────────────────────────────────────────────────────────────
    function count(ed) {
        const t = ed.text.replace(/^\s{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\s{0,3}\1[^\n]*|(?![\s\S]))/gm, ' ').replace(/\]\([^)]*\)|\[\[[^\]]*\]\]|^\s*:::[^\n]*/gm, ' ').replace(/https?:\/\/\S+/g, ' ');
        const n = (t.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) || []).length;
        ed.count.textContent = `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}` + (n ? ` · ${Math.max(1, Math.round(n / 230))} min to read` : '');
    }

    // ── A textarea becomes one ──────────────────────────────────────────────────────────────────────────────────────────────────
    const KEEP = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'flex', 'align-self', 'grid-column', 'grid-row', 'order', 'max-width'];
    function attach(ta) {
        if (editors.has(ta) || ta.closest('[data-ov-native]') || doc.documentElement.getAttribute('data-ov-forms') === 'off') return editors.get(ta);
        const cs = root.getComputedStyle(ta), id = `ovwr-${++uid}`;
        const box = Object.assign(doc.createElement('div'), { className: 'ovwr' });
        for (const p of KEEP) { const v = cs.getPropertyValue(p); if (v && v !== 'auto' && v !== 'none' && v !== '0px' && v !== 'normal') box.style.setProperty(p, v); }
        box.style.setProperty('--ovwr-h', `${Math.max(120, ta.offsetHeight || 0)}px`);
        box.innerHTML = '<div class="ovwr-surf" role="textbox" aria-multiline="true" spellcheck="true"></div><div class="ovwr-foot"><span class="ovwr-hint">Type / for blocks</span><span class="ovwr-count"></span></div>';
        const surf = box.firstChild;
        const ed = { ta, box, surf, id, count: box.querySelector('.ovwr-count'), text: ta.value, sel: [0, 0], drawn: [], undo: [], redo: [], kind: '', at: 0, host: {}, menu: null, bar: null, noSlash: -1,
            value: Object.getOwnPropertyDescriptor(root.HTMLTextAreaElement.prototype, 'value') };
        editors.set(ta, ed); all.add(ed);
        const ro = ta.disabled || ta.readOnly;
        try { surf.contentEditable = ro ? 'false' : 'plaintext-only'; } catch { surf.contentEditable = ro ? 'false' : 'true'; }
        if (!ro && surf.contentEditable !== 'plaintext-only') surf.contentEditable = 'true';
        surf.id = id; surf.tabIndex = ro && ta.disabled ? -1 : 0;
        if (ta.placeholder) surf.dataset.ph = ta.placeholder;
        const labels = ta.labels ? Array.prototype.map.call(ta.labels, (l) => (l.id || (l.id = `${id}-l${l.htmlFor ? '' : Math.random().toString(36).slice(2, 6)}`))) : [];
        if (labels.length) surf.setAttribute('aria-labelledby', labels.join(' ')); else if (ta.getAttribute('aria-label')) surf.setAttribute('aria-label', ta.getAttribute('aria-label'));
        if (ta.required) surf.setAttribute('aria-required', 'true');
        if (ro) surf.setAttribute('aria-readonly', 'true');
        ta.insertAdjacentElement('afterend', box);
        ta.classList.add('ovwr-ta'); ta.tabIndex = -1; ta.setAttribute('aria-hidden', 'true');
        // textarea.value = x draws x, and is a step of the history.
        Object.defineProperty(ta, 'value', { configurable: true, get() { return ed.value.get.call(ta); },
            set(v) { ed.value.set.call(ta, v); if (!ed.writing) { record(ed, 'set'); ed.text = ed.value.get.call(ta); draw(ed); } } });
        ta.addEventListener('focus', () => surf.focus());
        ta.addEventListener('invalid', () => { box.classList.add('is-invalid'); surf.focus(); });
        if (ta.form) ta.form.addEventListener('reset', () => setTimeout(() => { record(ed, 'set'); ed.text = ed.value.get.call(ta); draw(ed); }, 0));
        let was = ed.text;
        surf.addEventListener('focus', () => { was = ed.text; here(ed, true); });
        surf.addEventListener('blur', () => {
            if (ed.hereEl) { ed.hereEl.classList.remove('is-here'); ed.hereEl = null; }
            closeMenu(ed); if (ed.bar) ed.bar.hidden = true;
            if (ed.text !== was) { was = ed.text; ta.dispatchEvent(new root.Event('change', { bubbles: true })); }
        });
        surf.addEventListener('beforeinput', (e) => {
            const t = e.inputType;
            if (t === 'historyUndo' || t === 'historyRedo') { e.preventDefault(); step(ed, t === 'historyUndo'); return; }
            if (e.isComposing || ed.composing || !e.cancelable) return;   // the keyboard writes; input reads it back
            if (t === 'insertParagraph' || t === 'insertLineBreak') { e.preventDefault(); enter(ed); return; }
            if (t === 'formatBold' || t === 'formatItalic') { e.preventDefault(); wrap(ed, t === 'formatBold' ? '**' : '*'); return; }
            if (t === 'insertFromPaste') return;   // the paste event does it
            const [a, b] = getSel(ed);
            let from = a, to = b, ins;
            if (t === 'insertText' || t === 'insertReplacementText' || t === 'insertFromDrop') {
                ins = e.data != null ? e.data : e.dataTransfer ? e.dataTransfer.getData('text/plain') : '';
                const r = e.getTargetRanges && e.getTargetRanges()[0];
                if (r && t !== 'insertText') { from = offsetAt(ed, r.startContainer, r.startOffset); to = offsetAt(ed, r.endContainer, r.endOffset); }
            } else if (t.startsWith('delete')) {
                ins = '';
                if (a === b) {
                    const r = e.getTargetRanges && e.getTargetRanges()[0], back = /Backward/.test(t);
                    const x = r ? offsetAt(ed, r.startContainer, r.startOffset) : null, y = r ? offsetAt(ed, r.endContainer, r.endOffset) : null;
                    const same = x != null && y != null && lineStart(ed.text, x) === lineStart(ed.text, y) && (back ? y === a : x === a);
                    if (same && x < y) { from = x; to = y; } else if (back) { from = a - grapheme(ed.text.slice(Math.max(0, a - 16), a), true); } else { to = a + grapheme(ed.text.slice(a, a + 16), false); }
                }
            } else return;
            e.preventDefault();
            if (from == null || to == null) return;
            apply(ed, Math.max(0, from), Math.min(ed.text.length, to), ins, ins ? 'type' : 'del');
        });
        surf.addEventListener('input', (e) => {
            e.stopPropagation();
            const t = readDom(ed);
            if (t === ed.text) return;
            const s = getSel(ed);
            record(ed, 'type'); ed.text = t;
            ed.writing = true; ed.value.set.call(ta, t); ed.writing = false;
            ta.dispatchEvent(new root.Event('input', { bubbles: true }));
            if (!ed.composing) { draw(ed); setSel(ed, s[0], s[1]); slash(ed); }
        });
        surf.addEventListener('compositionstart', () => { ed.composing = true; });
        surf.addEventListener('compositionend', () => { ed.composing = false; const s = getSel(ed); draw(ed); setSel(ed, s[0], s[1]); slash(ed); });
        surf.addEventListener('paste', (e) => { if (!e.clipboardData) return; e.preventDefault(); pasted(ed, e.clipboardData); });
        surf.addEventListener('cut', (e) => { const [a, b] = getSel(ed); if (a === b || !e.clipboardData) return; e.preventDefault(); e.clipboardData.setData('text/plain', ed.text.slice(a, b)); apply(ed, a, b, '', 'del'); });
        surf.addEventListener('copy', (e) => { const [a, b] = getSel(ed); if (a === b || !e.clipboardData) return; e.preventDefault(); e.clipboardData.setData('text/plain', ed.text.slice(a, b)); });
        surf.addEventListener('keydown', (e) => {
            if (e.isComposing || e.keyCode === 229) return;   // the keyboard's own Enter ends a word, it does not choose a block
            const mod = e.metaKey || e.ctrlKey, k = (e.key || '').toLowerCase();
            if (ed.menu && ed.found.length && !mod) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pickTo(ed, ed.pick + (e.key === 'ArrowDown' ? 1 : -1)); return; }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(ed, ed.pick); return; }
            }
            if (ed.menu && e.key === 'Escape') { e.preventDefault(); ed.noSlash = ed.from; closeMenu(ed); return; }
            if (mod && !e.altKey && (k === 'z' || k === 'y')) { e.preventDefault(); step(ed, k === 'z' && !e.shiftKey); return; }
            if (mod && !e.altKey && !e.shiftKey && 'bike'.includes(k) && k.length === 1) { e.preventDefault(); if (k === 'k') link(ed); else wrap(ed, { b: '**', i: '*', e: '`' }[k]); return; }
            if (e.key === 'Tab' && !mod && !e.altKey) {
                const [a, b] = getSel(ed), t = ed.text, s = lineStart(t, a);
                if (!ITEM.test(t.slice(s, lineEnd(t, a)))) return;
                e.preventDefault();
                const rows = t.slice(s, lineEnd(t, b)).split('\n'), out = rows.map((x) => (e.shiftKey ? x.replace(/^ {1,2}/, '') : '  ' + x)).join('\n');
                const d = out.split('\n')[0].length - rows[0].length;
                apply(ed, s, lineEnd(t, b), out, 'edit', Math.max(s, a + d), b + out.length - (lineEnd(t, b) - s));
            }
        });
        surf.addEventListener('pointerdown', (e) => {
            const box2 = e.target.closest && e.target.closest('.ovwr-task');
            if (box2 && !ro) { e.preventDefault(); const p = offsetAt(ed, box2.firstChild, 1); if (p != null) { const on = ed.text[p] !== ' '; apply(ed, p, p + 1, on ? ' ' : 'x', 'edit', ed.sel[0], ed.sel[1]); } return; }
            ed.down = true;
        });
        root.addEventListener('pointerup', () => { if (ed.down) { ed.down = false; setTimeout(() => { here(ed); bar(ed); }, 0); } });
        doc.addEventListener('selectionchange', () => {
            if (doc.activeElement !== surf) return;
            getSel(ed);
            if (!ed.down) { here(ed); clearTimeout(ed.soon); ed.soon = setTimeout(() => bar(ed), 120); }
            if (ed.menu && ed.sel[0] !== ed.sel[1]) closeMenu(ed);
        });
        root.addEventListener('scroll', () => { if (ed.bar && !ed.bar.hidden) place(ed, ed.bar, true); if (ed.menu) place(ed, ed.menu); }, { passive: true, capture: true });
        draw(ed);
        if (root.OVGlyphs && root.OVGlyphs.swap) root.OVGlyphs.swap(box);
        ta.dispatchEvent(new root.CustomEvent('ov-write-ready', { detail: api(ed) }));
        return ed;
    }
    let seg = null;
    function grapheme(s, last) {
        if (!s) return 0;
        if (!seg && root.Intl && Intl.Segmenter) seg = new Intl.Segmenter();
        if (!seg) return last && /[\udc00-\udfff]/.test(s[s.length - 1]) ? 2 : !last && /[\ud800-\udbff]/.test(s[0]) ? 2 : 1;
        const parts = Array.from(seg.segment(s));
        return (last ? parts[parts.length - 1] : parts[0]).segment.length;
    }
    const api = (ed) => ({ textarea: ed.ta, focus: () => ed.surf.focus(), use: (h) => { Object.assign(ed.host, h || {}); }, get value() { return ed.text; } });

    root.OVWrite = {
        enhance(scope) {
            const base = scope && scope.querySelectorAll ? scope : doc;
            const list = base.matches && base.matches('textarea[data-ov="write"]') ? [base] : Array.from(base.querySelectorAll('textarea[data-ov="write"]'));
            list.forEach(attach);
        },
        use(ta, host) { const ed = attach(ta); if (ed) Object.assign(ed.host, host || {}); return ed ? api(ed) : null; },
        get(ta) { const ed = editors.get(ta); return ed ? api(ed) : null; },
    };
    const start = () => root.OVWrite.enhance(doc);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : undefined);
