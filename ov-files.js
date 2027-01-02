/*!
 * ov-files.js (openvibe-shared): every file drawn the same way on every site (ask 166, layer 3 "Draw"). One model in,
 * HTML out, the same function in Node and in the browser; complete without script, better with it.
 *
 *   const OVFiles = require('openvibe-shared/ov-files');      // in a page: /shared/ov-files.js → window.OVFiles
 *   OVFiles.draw(model, options)   → HTML (a string). model is file-view@1 (the plan's contract; unknown fields are ignored)
 *   OVFiles.enhance(root)          → sort, search, column menus, filters, copy, folds, levels, cues, full size (browser)
 *   OVFiles.toCsv(columns, rows) · OVFiles.toMarkdown(columns, rows)   cells that start with = + - @ get a leading quote
 *   OVFiles.parseAt('R12' | 'L40-52' | 'P3' | '/a/b' | '1:23')
 *
 * options: size ('chip' in a sentence, 'line' in a list, 'card' (default), 'open' the whole view), title, caption,
 *   href (the file), view (the large viewer), at (lit on arrival), columns ('name,status'), where ('status=affected'),
 *   sort ('-amount'), rows (how many first, after where and sort; a press shows the rest), anchor (ids: <anchor>:R12), headingLevel (the name's h level, 3),
 *   markdown (source → HTML: openvibe-sdk/markdown's renderMarkdown or another safe renderer; without one the source
 *   is shown as text, never as HTML), actions ([{ label, href, icon, hint }], files/open-with's list), for (the id of a
 *   <video>/<audio> on the page that subtitle lines play).
 *
 * Everything in a model is data: text is escaped, a link or a picture must be https or a path on this site, and a PDF
 * frame is made only when pressed. The look is ov-files.css (linked beside this script in a page; a server links it).
 * In a page the script starts by itself on every [data-ovfv]; enhance(root) does it for markup added later.
 */
(function (root) {
    'use strict';
    const SIBLING_REV = { 'ov-files.css': '2fea91a70533', 'ov-audio.js': 'ae0da63bd870', 'player.js': '2f8f3b8b1913', 'player.css': 'b12d6609aa8b' };
    const doc = typeof document !== 'undefined' ? document : null;
    const SELF = (doc && doc.currentScript && doc.currentScript.src) || '';
    const sibling = (file) => { const at = /^(https?:\/\/[^?#]*\/)/.exec(SELF); return (at ? at[1] : '/shared/') + file + (SIBLING_REV[file] ? '?v=' + SIBLING_REV[file] : ''); };

    // ── Small, strict helpers: a model is read as data, whatever it holds ──────────────────────────────────────────
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
    const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : '');
    const arr = (v) => (Array.isArray(v) ? v : []);
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
    const int = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.round(v)) : null);
    const num = (n) => (typeof n === 'number' && isFinite(n) ? n.toLocaleString('en-US') : '');
    const icon = (name) => `<i data-ov-icon="${name}" aria-hidden="true"></i>`;
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    const idOf = (s) => String(s || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
    // A browser drops tabs and line breaks from an address and reads \ as /, so those are checked as it will read them.
    const safeUrl = (u) => { const s = typeof u === 'string' ? u.replace(/[\t\n\r]/g, '') : ''; return /^https:\/\//i.test(s) || /^\/(?![/\\])/.test(s) ? s : ''; };
    function size(n) {
        if (typeof n !== 'number' || !isFinite(n) || n < 0) return '';
        if (n < 1024) return plural(n, 'byte', 'bytes');
        const u = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0;
        while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
        return `${v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${u[i]}`;
    }
    const clock = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
    const seconds = (v) => {
        if (typeof v === 'number' && isFinite(v)) return Math.max(0, v);
        const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(str(v).trim());
        return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +('0.' + m[4]) : 0) : null;
    };

    // The glyph and the word of each kind.
    const KINDS = {
        table: ['table', 'Table'], tree: ['folder-tree', 'Data'], markdown: ['text', 'Document'], code: ['code', 'Code'], log: ['terminal', 'Log'],
        text: ['align-left', 'Text'], diff: ['swap', 'Changes'], archive: ['archive', 'Archive'], pdf: ['book-open', 'PDF'], image: ['image', 'Picture'],
        video: ['film', 'Video'], audio: ['music', 'Sound'], subtitles: ['cc', 'Subtitles'], calendar: ['calendar', 'Calendar'], notebook: ['book', 'Notebook'],
        geo: ['map', 'Map'], font: ['heading', 'Font'], model3d: ['cubes', '3D model'], binary: ['file', 'File'],
    };
    const kindOf = (m) => (Object.prototype.hasOwnProperty.call(KINDS, m.kind) ? m.kind : 'binary');

    /** Where a link points inside a file: a row, a line range, a page, a JSON path or a time. null when it is none. */
    function parseAt(at) {
        const s = str(at).trim(); let m;
        if ((m = /^R(\d{1,6})(?:-(\d{1,6}))?$/i.exec(s))) return { rows: [+m[1], Math.max(+m[1], +(m[2] || m[1]))] };
        if ((m = /^L(\d{1,7})(?:-(\d{1,7}))?$/i.exec(s))) return { lines: [+m[1], Math.max(+m[1], +(m[2] || m[1]))] };
        if ((m = /^P(\d{1,5})$/i.exec(s))) return { page: +m[1] };
        if (s[0] === '/' && s.length < 2000) return { path: s };
        const t = seconds(s);
        return t == null ? null : { time: t };
    }

    // ── Tables: cells as data, copied safely ────────────────────────────────────────────────────────────────────────
    const NUMERIC = /^[-+]?\d[\d,]*(\.\d+)?$/;
    /** A spreadsheet program runs a cell that starts with = + - @ (or a tab or return): it is copied with a quote first. */
    const harmless = (s) => { s = str(s); return /^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s) ? '\'' + s : s; };
    const csvCell = (s) => { s = harmless(s); return /[",\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const mdCell = (s) => harmless(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
    const toCsv = (columns, rows) => [columns, ...rows].map((r) => arr(r).map(csvCell).join(',')).join('\r\n') + '\r\n';
    const toMarkdown = (columns, rows) => [`| ${columns.map(mdCell).join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${columns.map((c, i) => mdCell(arr(r)[i])).join(' | ')} |`)].join('\n') + '\n';
    const numberOf = (s) => { const t = str(s).replace(/[,\s_]/g, '').replace(/^[$€£¥]/, '').replace(/%$/, ''); return t !== '' && isFinite(+t) ? +t : NaN; };
    const valueOf = (type, s) => (type === 'number' ? numberOf(s) : type === 'date' ? Date.parse(str(s)) : NaN);
    function compare(type, a, b) {
        const x = valueOf(type, a), y = valueOf(type, b);
        if (!isNaN(x) || !isNaN(y)) return isNaN(x) ? 1 : isNaN(y) ? -1 : x - y;
        if (a === '' || b === '') return a === '' ? (b === '' ? 0 : 1) : -1;
        return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
    }
    /** 'status=affected, amount>100' → [{ col, op, v }]; = != > < on a column's name. */
    function parseWhere(where, names) {
        return str(where).split(',').map((part) => {
            const m = /^\s*([^=!<>]+?)\s*(!=|=|>|<)\s*(.*?)\s*$/.exec(part);
            const col = m ? names.indexOf(m[1]) : -1;
            return col < 0 ? null : { col, op: m[2], v: m[3] };
        }).filter(Boolean);
    }
    function passes(f, type, cell) {
        cell = str(cell);
        if (f.op === '=') return cell.toLowerCase() === String(f.v).toLowerCase();
        if (f.op === '!=') return cell.toLowerCase() !== String(f.v).toLowerCase();
        const x = valueOf(type === 'date' ? 'date' : 'number', cell);
        if (f.op === 'range') return x >= f.lo && (f.last ? x <= f.hi : x < f.hi);
        const y = valueOf(type === 'date' ? 'date' : 'number', f.v);
        return !isNaN(x) && !isNaN(y) && (f.op === '>' ? x > y : x < y);
    }
    const TYPES = { text: 'Text', number: 'Number', date: 'Date', yesno: 'Yes/no', link: 'Link' };

    function drawSheet(sheet, si, many, o, ctx) {
        const cols = arr(sheet.columns).map((c, i) => { c = obj(c) || {}; return { i, name: str(c.name) || `Column ${i + 1}`, type: TYPES[c.type] ? c.type : 'text', c }; });
        const rows = arr(sheet.rows).filter(Array.isArray).map((r, n) => ({ r: r.map(str), n: n + 1 }));
        const names = cols.map((c) => c.name);
        const wanted = str(o.columns).split(',').map((s) => s.trim()).filter(Boolean);
        const show = wanted.length ? wanted.map((w) => cols[names.indexOf(w)]).filter(Boolean) : cols;
        // A filter on a column that is shown can be taken off in the page; one on a column left out leaves its rows out too.
        const all = parseWhere(o.where, names), inShow = new Set(show.map((c) => c.i));
        const where = all.filter((f) => inShow.has(f.col)), fixed = all.filter((f) => !inShow.has(f.col));
        let list = fixed.length ? rows.filter((x) => fixed.every((f) => passes(f, cols[f.col].type, x.r[f.col]))) : rows;
        const sm = /^(-?)(.+)$/.exec(str(o.sort).trim());
        const sortCol = sm ? names.indexOf(sm[2]) : -1;
        if (sortCol >= 0) { const t = cols[sortCol].type; list = list.slice().sort((a, b) => compare(t, a.r[sortCol], b.r[sortCol]) * (sm[1] ? -1 : 1)); }
        // First the filter, then the order, then how many: "12 of 23 rows where status=affected"; the rest waits for a press.
        const fits = list.filter((x) => where.every((f) => passes(f, cols[f.col].type, x.r[f.col])));
        const limit = int(o.rows) && fits.length > int(o.rows) ? int(o.rows) : 0;
        const first = new Set(limit ? fits.slice(0, limit) : fits);
        // The number columns' spread, for the bars in their cells: the model's, else the rows'.
        for (const c of show) {
            if (c.type !== 'number') continue;
            const vs = rows.map((x) => numberOf(x.r[c.i])).filter((v) => !isNaN(v));
            c.lo = typeof c.c.min === 'number' ? c.c.min : Math.min(...vs); c.hi = typeof c.c.max === 'number' ? c.c.max : Math.max(...vs);
        }
        const lit = si === 0 && ctx.at && ctx.at.rows;
        const anchor = ctx.anchor;
        const head = show.map((c) => {
            const bins = arr(c.c.bins).filter((b) => typeof b === 'number' && b >= 0).slice(0, 64);
            const top = arr(c.c.top).filter((t) => Array.isArray(t) && typeof t[1] === 'number').slice(0, 10).map((t) => [str(t[0]), t[1]]);
            let shape = '';
            if (bins.length) { const most = Math.max(1, ...bins); shape = `<span class="ovfv-shape" aria-hidden="true">${bins.slice(0, 16).map((b) => `<span data-h="${Math.round(b / most * 8)}"></span>`).join('')}</span>`; }
            else if (top.length) { const all = Math.max(1, rows.length, top.reduce((s, t) => s + t[1], 0)); shape = `<span class="ovfv-shape ovfv-shape-top" aria-hidden="true">${top.slice(0, 3).map((t) => `<span data-w="${Math.max(1, Math.round(t[1] / all * 10))}"></span>`).join('')}</span>`; }
            const data = [['col', c.i], ['type', c.type], ['empty', int(c.c.empty)], ['distinct', int(c.c.distinct)], ['min', str(c.c.min)], ['max', str(c.c.max)],
                ['bins', bins.length ? bins.join(',') : ''], ['top', top.length ? JSON.stringify(top) : '']].filter((d) => d[1] !== '' && d[1] != null).map((d) => ` data-${d[0]}="${esc(d[1])}"`).join('');
            return `<th scope="col"${data}><button type="button" class="ovfv-colhead" aria-haspopup="dialog"><span class="ovfv-colname">${esc(c.name)}</span><span class="ovfv-coltype">${TYPES[c.type]}</span>${shape}</button></th>`;
        }).join('');
        const body = list.map((x) => {
            const hidden = !first.has(x) && !(lit && x.n >= lit[0] && x.n <= lit[1]);
            const on = lit && x.n >= lit[0] && x.n <= lit[1];
            const far = lit && (x.n < lit[0] - 1 || x.n > lit[1] + 1);
            const cells = show.map((c) => {
                const v = x.r[c.i] || '';
                const bar = c.type === 'number' && c.hi > c.lo && !isNaN(numberOf(v)) ? ` data-bar="${Math.round((numberOf(v) - c.lo) / (c.hi - c.lo) * 10)}"` : '';
                const safe = c.type === 'link' && safeUrl(v);
                return `<td data-label="${esc(c.name)}"${bar}${v ? '' : ' class="ovfv-empty"'}>${safe ? `<a href="${esc(safe)}" rel="nofollow ugc noopener">${esc(v)}</a>` : esc(v)}</td>`;
            }).join('');
            return `<tr id="${esc(anchor)}:R${x.n}" data-row="${x.n}"${hidden ? ' hidden' : ''}${on ? ' data-lit=""' : ''}${far ? ' data-far=""' : ''}><th scope="row" class="ovfv-rn"><a href="#${esc(anchor)}:R${x.n}" aria-label="Row ${x.n}">${x.n}</a></th>${cells}</tr>`;
        }).join('');
        const total = int(sheet.total);
        const label = many ? str(sheet.name) || `Sheet ${si + 1}` : '';
        const counted = all.length ? fits.length : total != null ? total : rows.length;
        const words = `${limit ? `${num(limit)} of ` : ''}${plural(counted, 'row', 'rows')}${all.length ? ` where ${esc(o.where)}` : ''}`;
        return `<section class="ovfv-sheet" data-sheet="${si}"${where.length ? ` data-where="${esc(where.map((f) => names[f.col] + f.op + f.v).join(','))}"` : ''}${limit ? ` data-limit="${limit}"` : ''}${sortCol >= 0 ? ` data-sort="${esc(o.sort)}"` : ''}>`
            + (label ? `<h4 class="ovfv-sheetname">${esc(label)}</h4>` : '')
            + `<div class="ovfv-tools" data-ovfv-js hidden><label class="ovfv-find">${icon('search')}<span class="ovfv-sr">Search the rows</span><input type="search" class="ovfv-search" placeholder="Search rows" autocomplete="off" spellcheck="false"></label>`
            + `<button type="button" class="ovfv-btn" data-copy="md">${icon('copy')}<span>Markdown</span></button><button type="button" class="ovfv-btn" data-copy="csv">${icon('copy')}<span>CSV</span></button></div>`
            + `<div class="ovfv-filters" data-ovfv-js hidden></div><div class="ovfv-colmenu" hidden></div>`
            + `<div class="ovfv-countrow"><p class="ovfv-count">${words}</p>${limit ? `<button type="button" class="ovfv-btn ovfv-all" data-all data-ovfv-js hidden>Show all ${num(fits.length)}</button>` : ''}</div>`
            + `<div class="ovfv-scroll" tabindex="0" role="region" aria-label="${esc(label || ctx.name)}"><table class="ovfv-table"><thead><tr><th scope="col" class="ovfv-rn"><span class="ovfv-sr">Row</span></th>${head}</tr></thead><tbody>${body}</tbody></table></div></section>`;
    }

    // ── A tree of keys: JSON, YAML, TOML, XML ───────────────────────────────────────────────────────────────────────
    const pointer = (path, key) => `${path}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;
    function drawTree(m, ctx) {
        const t = obj(m.tree) || {};
        let value;
        try { value = JSON.parse(str(t.json)); } catch (e) { return t.json ? `<pre class="ovfv-pre">${esc(t.json)}</pre>` : ''; }
        const want = ctx.at && ctx.at.path;
        let budget = 4000;
        const node = (key, v, path, depth) => {
            if (--budget < 0) return '';
            const k = key == null ? '' : `<span class="ovfv-key">${esc(key)}</span>`;
            const on = want === path ? ' data-lit=""' : '';
            if (v && typeof v === 'object') {
                const keys = Object.keys(v); const list = Array.isArray(v);
                const open = depth < 2 || (want && (want === path || want.startsWith(path + '/')));
                const inner = keys.map((x) => node(x, v[x], pointer(path, x), depth + 1)).join('');
                return `<li><details class="ovfv-node" data-path="${esc(path || '/')}"${open ? ' open' : ''}${on}><summary>${k}<span class="ovfv-count">${list ? `${num(keys.length)} ${keys.length === 1 ? 'item' : 'items'}` : plural(keys.length, 'key', 'keys')}</span></summary><ul>${inner}</ul></details></li>`;
            }
            const type = v === null ? 'null' : typeof v;
            return `<li class="ovfv-leaf" data-path="${esc(path)}"${on}>${k}<span class="ovfv-v" data-t="${type}">${esc(type === 'string' ? JSON.stringify(v) : String(v))}</span></li>`;
        };
        return `<div class="ovfv-tools" data-ovfv-js hidden><label class="ovfv-find">${icon('search')}<span class="ovfv-sr">Search keys and values</span><input type="search" class="ovfv-search" placeholder="Search keys and values" autocomplete="off" spellcheck="false"></label><span class="ovfv-hits" aria-live="polite"></span></div>`
            + `<div class="ovfv-pathbar" data-ovfv-js hidden><code class="ovfv-path">/</code><button type="button" class="ovfv-btn" data-copy="path">${icon('copy')}<span>Copy path</span></button></div>`
            + `<ul class="ovfv-tree">${node(null, value, '', 0)}</ul>`;
    }

    // ── Lines: code, logs and text ──────────────────────────────────────────────────────────────────────────────────
    const levelOf = (s) => (/\b(fatal|error|err|crit(ical)?|panic|exception)\b/i.test(s) ? 'error' : /\bwarn(ing)?\b/i.test(s) ? 'warn' : /\b(info|notice)\b/i.test(s) ? 'info' : '');
    function drawLines(m, kind, ctx) {
        const c = obj(m.code) || {};
        const lines = str(c.source).split(/\r?\n/).slice(0, 20000);
        if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
        const lit = ctx.at && ctx.at.lines;
        const counts = { error: 0, warn: 0, info: 0 };
        const rows = lines.map((line, i) => {
            const n = i + 1; const lv = kind === 'log' ? levelOf(line) : '';
            if (lv) counts[lv]++;
            return `<li id="${esc(ctx.anchor)}:L${n}"${lv ? ` data-level="${lv}"` : ''}${lit && n >= lit[0] && n <= lit[1] ? ' data-lit=""' : ''}${lit && (n < lit[0] - 2 || n > lit[1] + 2) ? ' data-far=""' : ''}><a class="ovfv-ln" href="#${esc(ctx.anchor)}:L${n}" aria-label="Line ${n}">${n}</a><code>${esc(line) || ' '}</code></li>`;
        }).join('');
        const given = obj(c.levels) || {};
        const chips = kind === 'log' ? [['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Info']].map(([k, w]) => { const n = int(given[k]) != null ? int(given[k]) : counts[k]; return n ? `<button type="button" class="ovfv-btn ovfv-level" data-level="${k}" aria-pressed="false">${w} <b>${num(n)}</b></button>` : ''; }).join('') : '';
        return `<div class="ovfv-tools" data-ovfv-js hidden><button type="button" class="ovfv-btn" data-wrap aria-pressed="false">${icon('align-left')}<span>Wrap</span></button>${chips}</div>`
            + `<div class="ovfv-code"${c.lang ? ` data-lang="${esc(c.lang)}"` : ''}><ol class="ovfv-lines">${rows}</ol></div>`;
    }

    function drawDiff(m) {
        const files = arr(obj(m.diff) && m.diff.files).filter(obj).slice(0, 300);
        return `<div class="ovfv-diff">${files.map((f, i) => {
            const add = int(f.added) || 0, del = int(f.removed) || 0, all = Math.max(1, add + del), plus = Math.round(add / all * 5);
            const hunks = arr(f.hunks).filter(obj).map((h) => `<li class="ovfv-hunk">${esc(h.head)}</li>${arr(h.lines).map((l) => { l = str(l); const t = l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''; return `<li${t ? ` data-t="${t}"` : ''}><code>${esc(l) || ' '}</code></li>`; }).join('')}`).join('');
            return `<details class="ovfv-dfile"${files.length === 1 || i === 0 ? ' open' : ''}><summary><span class="ovfv-dpath">${esc(f.path)}</span><span class="ovfv-dnum"><b class="ovfv-add">+${num(add)}</b> <b class="ovfv-del">−${num(del)}</b></span><span class="ovfv-dbar" aria-hidden="true">${[0, 1, 2, 3, 4].map((k) => `<span data-t="${add + del === 0 ? '' : k < plus ? 'add' : 'del'}"></span>`).join('')}</span></summary><ol class="ovfv-dlines">${hunks}</ol></details>`;
        }).join('')}</div>`;
    }

    function drawArchive(m) {
        const a = obj(m.archive) || {};
        const folder = () => ({ dirs: Object.create(null), files: [], bytes: 0, count: 0 });   // a folder may be called __proto__
        const top = folder();
        for (const e of arr(a.entries).filter(obj).slice(0, 2000)) {
            const parts = str(e.path).split('/').filter(Boolean); if (!parts.length) continue;
            const b = int(e.bytes) || 0; let at = top; top.bytes += b; top.count++;
            const dir = str(e.path).endsWith('/');
            for (const p of parts.slice(0, dir ? parts.length : -1)) { at = at.dirs[p] = at.dirs[p] || folder(); at.bytes += b; at.count++; }
            if (!dir) at.files.push([parts[parts.length - 1], b]);
        }
        const list = (d, depth) => Object.keys(d.dirs).sort().map((k) => { const x = d.dirs[k]; return `<li><details class="ovfv-node"${depth < 1 ? ' open' : ''}><summary>${icon('folder')}<span class="ovfv-key">${esc(k)}</span><span class="ovfv-count">${plural(x.count, 'file', 'files')} · ${size(x.bytes)}</span></summary><ul>${list(x, depth + 1)}</ul></details></li>`; }).join('')
            + d.files.map(([n, b]) => `<li class="ovfv-leaf">${icon('file')}<span class="ovfv-key">${esc(n)}</span><span class="ovfv-v">${size(b)}</span></li>`).join('');
        return `<ul class="ovfv-tree ovfv-archive">${list(top, 0)}</ul>`;
    }

    // Subtitle lines under a sound or a picture: a press plays from there, the line being said is lit.
    function drawCues(m, ctx) {
        const lines = arr(obj(m.subtitles) && m.subtitles.lines).filter(obj).slice(0, 5000);
        if (!lines.length) return '';
        const t = ctx.at && ctx.at.time;
        let lit = -1; if (t != null) lines.forEach((l, i) => { if (seconds(l.at) != null && seconds(l.at) <= t) lit = i; });
        return `<ol class="ovfv-cues"${ctx.o.for ? ` data-for="${esc(ctx.o.for)}"` : ''}>${lines.map((l, i) => { const at = seconds(l.at) || 0; return `<li${i === lit ? ' data-lit=""' : ''}><button type="button" class="ovfv-cue" data-at="${at}"><span class="ovfv-at">${clock(at)}</span><span class="ovfv-cuetext">${esc(l.text)}</span></button></li>`; }).join('')}</ol>`;
    }

    function drawMarkdown(m, ctx) {
        const md = obj(m.markdown) || {};
        const heads = arr(md.headings).filter(obj);
        const id = (h) => `${ctx.anchor}-${slug(h.id || h.text) || 'part'}`;
        let html;
        if (typeof ctx.o.markdown === 'function') {
            let i = 0;
            html = String(ctx.o.markdown(str(md.source)) || '').replace(/<h([1-6])>/g, (x, l) => { const h = heads[i++]; return h ? `<h${l} id="${esc(id(h))}">` : x; });
        } else html = `<pre class="ovfv-pre">${esc(md.source)}</pre>`;
        const toc = heads.filter((h) => (int(h.level) || 1) <= 3).slice(0, 40);
        return (toc.length > 1 ? `<nav class="ovfv-toc" aria-label="On this page"><p>On this page</p><ol>${toc.map((h) => `<li data-level="${int(h.level) || 1}"><a href="#${esc(id(h))}">${esc(h.text)}</a></li>`).join('')}</ol></nav>` : '')
            + `<div class="ovfv-md">${html}</div>`;
    }

    function drawMedia(m, kind, ctx) {
        const md = obj(m.media) || {};
        const src = safeUrl(md.url), poster = safeUrl(md.poster);
        const w = int(md.width), h = int(md.height);
        const dims = w && h ? ` width="${w}" height="${h}"` : '';
        const alt = esc(str(m.title) || str(m.name));
        if (kind === 'image') return src ? `<a class="ovfv-pic" href="${esc(src)}" data-ovfv-full><img src="${esc(src)}" alt="${alt}"${dims} loading="lazy" decoding="async"></a>` : '';
        if (kind === 'pdf') {
            const page = ctx.at && ctx.at.page;
            const pages = int(obj(m.pages) && m.pages.count);
            const link = src || safeUrl(ctx.o.href);
            return link ? `<div class="ovfv-pdf"><span class="ovfv-pages">${icon('book-open')}${pages ? plural(pages, 'page', 'pages') : 'PDF'}</span><a class="ovfv-btn ovfv-primary" href="${esc(link)}${page ? `#page=${page}` : ''}" data-ovfv-pdf>${icon('eye')}<span>Show the pages</span></a></div>` : '';
        }
        const cues = drawCues(m, ctx);
        if (!src || md.playable === false) return cues;
        if (kind === 'video') return `<div class="ovfv-video"><video data-ov-player controls playsinline preload="none" src="${esc(src)}"${poster ? ` poster="${esc(poster)}"` : ''}${dims}></video></div>${cues}`;
        return `<audio class="ovfv-audio" controls preload="none" src="${esc(src)}"${md.seconds ? ` data-seconds="${Number(md.seconds) || 0}"` : ''}></audio>${cues}`;
    }

    function drawEvents(m) {
        const ev = arr(obj(m.calendar) && m.calendar.events).filter(obj).slice(0, 500);
        const when = (s) => { const x = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(str(s)); return x ? `${+x[3]} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+x[2] - 1] || ''} ${x[1]}${x[4] ? `, ${x[4]}:${x[5]}` : ''}` : str(s); };
        return `<ol class="ovfv-events">${ev.map((e) => `<li><time datetime="${esc(e.at)}">${esc(when(e.at))}</time><b>${esc(e.title)}</b>${e.place ? `<span>${esc(e.place)}</span>` : ''}</li>`).join('')}</ol>`;
    }

    function drawNotebook(m, ctx) {
        return `<div class="ovfv-cells">${arr(obj(m.notebook) && m.notebook.cells).filter(obj).slice(0, 400).map((c) => {
            if (c.type === 'markdown') return `<div class="ovfv-cell ovfv-md">${typeof ctx.o.markdown === 'function' ? String(ctx.o.markdown(str(c.source)) || '') : `<p>${esc(c.source)}</p>`}</div>`;
            return `<pre class="ovfv-cell ovfv-pre" data-t="${c.type === 'output' ? 'output' : 'code'}">${esc(c.source)}</pre>`;
        }).join('')}</div>`;
    }

    function drawGeo(m) {
        const g = obj(m.geo) || {};
        const pts = arr(g.points).filter((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).slice(0, 2000);
        if (!pts.length) return '';
        const xs = pts.map((p) => +p[0]), ys = pts.map((p) => +p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const sx = (x) => (x1 > x0 ? 4 + (x - x0) / (x1 - x0) * 312 : 160), sy = (y) => (y1 > y0 ? 156 - (y - y0) / (y1 - y0) * 152 : 80);
        return `<svg class="ovfv-geo" viewBox="0 0 320 160" role="img" aria-label="${plural(pts.length, 'place', 'places')}">${pts.map((p) => `<circle cx="${sx(+p[0]).toFixed(1)}" cy="${sy(+p[1]).toFixed(1)}" r="5"></circle>`).join('')}</svg>`;
    }

    function drawBody(m, kind, ctx) {
        if (kind === 'table') { const sh = arr(obj(m.table) && m.table.sheets).filter(obj); return sh.map((s, i) => drawSheet(s, i, sh.length > 1, ctx.o, ctx)).join(''); }
        if (kind === 'tree') return drawTree(m, ctx);
        if (kind === 'markdown') return drawMarkdown(m, ctx);
        if (kind === 'code' || kind === 'log' || kind === 'text') return drawLines(m, kind, ctx);
        if (kind === 'diff') return drawDiff(m);
        if (kind === 'archive') return drawArchive(m);
        if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf' || kind === 'subtitles') return drawMedia(m, kind, ctx);
        if (kind === 'calendar') return drawEvents(m);
        if (kind === 'notebook') return drawNotebook(m, ctx);
        if (kind === 'geo') return drawGeo(m);
        return '';
    }
    const CAN_OPEN = new Set(['table', 'tree', 'markdown', 'code', 'log', 'text', 'diff', 'archive', 'notebook', 'calendar', 'subtitles']);

    /** file-view@1 → HTML. Never throws on a model it does not understand: it draws what it knows. */
    function draw(model, options) {
        const m = obj(model) || {}; const o = obj(options) || {};
        const kind = kindOf(m); const [glyph, word] = KINDS[kind];
        const name = str(m.name) || 'File';
        const title = str(o.title) || str(m.title) || name;
        const href = safeUrl(o.href); const view = safeUrl(o.view);
        const sz = ['chip', 'line', 'card', 'open'].includes(o.size) ? o.size : 'card';
        const anchor = idOf(o.anchor) || idOf(m.id) || slug(name) || 'file';
        const meta = [word, size(m.bytes)].filter(Boolean).join(' · ');
        const facts = arr(m.facts).filter(obj).slice(0, 6).filter((f) => str(f.label) && str(f.value));
        const link = view || href;
        if (sz === 'chip') {
            const inner = `${icon(glyph)}<span class="ovfv-chipname">${esc(title)}</span>${m.bytes != null ? `<small>${esc(size(m.bytes))}</small>` : ''}`;
            return link ? `<a class="ovfv-chip" data-kind="${kind}" href="${esc(link)}${o.at && parseAt(o.at) ? `#${esc(anchor)}:${esc(o.at)}` : ''}">${inner}</a>` : `<span class="ovfv-chip" data-kind="${kind}">${inner}</span>`;
        }
        const h = Math.min(6, Math.max(2, int(o.headingLevel) || 3));
        const nameHtml = link ? `<a href="${esc(link)}">${esc(title)}</a>` : esc(title);
        const download = href ? `<a class="ovfv-btn" href="${esc(href)}" download="${esc(name)}">${icon('download')}<span>Download</span></a>` : '';
        if (sz === 'line') {
            const first = facts[0] ? ` · ${esc(facts[0].label)} ${esc(facts[0].value)}` : '';
            return `<div class="ovfv-line" data-kind="${kind}"><span class="ovfv-glyph">${icon(glyph)}</span><span class="ovfv-titles"><span class="ovfv-name">${nameHtml}</span><span class="ovfv-meta">${esc(meta)}${first}</span></span>${download}</div>`;
        }
        const ctx = { o, anchor, name: title, at: parseAt(o.at) };
        const body = m.problem ? '' : drawBody(m, kind, ctx);
        const cut = obj(m.cut);
        const cutText = cut && int(cut.shown) != null && int(cut.total) ? `Showing ${num(int(cut.shown))} of ${num(int(cut.total))} ${esc(str(cut.of) || 'parts')}.${link ? ` <a href="${esc(link)}">Open the whole file</a>` : ''}` : '';
        const findings = arr(m.findings).filter(obj).filter((f) => int(f.count));
        const FIND = { email: 'e-mail addresses', ip: 'IP addresses', phone: 'phone numbers', card: 'card numbers', key: 'keys' };
        const actions = arr(o.actions).filter(obj).map((a) => ({ label: str(a.label), href: safeUrl(a.href), icon: /^[a-z0-9-]{1,32}$/.test(str(a.icon)) ? a.icon : 'open', hint: str(a.hint) })).filter((a) => a.label && a.href).slice(0, 8);
        const buttons = download + (view ? `<a class="ovfv-btn" href="${esc(view)}">${icon('open')}<span>Open</span></a>` : '')
            + actions.map((a) => `<a class="ovfv-btn" href="${esc(a.href)}"${a.hint ? ` title="${esc(a.hint)}"` : ''}>${icon(a.icon)}<span>${esc(a.label)}</span></a>`).join('');
        const full = CAN_OPEN.has(kind) && body ? `<button type="button" class="ovfv-btn ovfv-icon ovfv-full" data-ovfv-js hidden aria-label="Full size">${icon('expand')}</button>` : '';
        return `<figure class="ovfv ovfv-${sz}" data-ovfv data-kind="${kind}" data-anchor="${esc(anchor)}" id="${esc(anchor)}">`
            + `<header class="ovfv-head"><span class="ovfv-glyph">${icon(glyph)}</span><span class="ovfv-titles"><h${h} class="ovfv-name">${nameHtml}</h${h}><span class="ovfv-meta">${esc(meta)}${title !== name ? ` · ${esc(name)}` : ''}</span></span>${full}</header>`
            + (facts.length ? `<dl class="ovfv-facts">${facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>` : '')
            + (m.problem ? `<p class="ovfv-problem" role="note">${icon('alert')}<span>${esc(str(m.problem))}</span></p>` : '')
            + (findings.length ? `<p class="ovfv-findings" role="note">${icon('shield')}<span>Only you see this: ${findings.map((f) => `${plural(int(f.count), (FIND[f.what] || 'private values').replace(/es$|s$/, ''), FIND[f.what] || 'private values')}${arr(f.where).length ? ` in ${arr(f.where).map(str).slice(0, 4).map(esc).join(', ')}` : ''}`).join('; ')}.</span></p>` : '')
            + (body ? `<div class="ovfv-body">${body}</div>` : '')
            + (cutText ? `<p class="ovfv-cut">${cutText}</p>` : '')
            + (o.caption ? `<figcaption class="ovfv-caption">${esc(o.caption)}</figcaption>` : '')
            + (buttons ? `<div class="ovfv-actions">${buttons}</div>` : '')
            + '<p class="ovfv-status ovfv-sr" role="status" aria-live="polite"></p></figure>';
    }

    const api = { draw, enhance: () => 0, parseAt, toCsv, toMarkdown, harmless, KINDS: Object.freeze(Object.keys(KINDS)) };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (!doc || !root || root.OVFiles) { if (root && !root.OVFiles) root.OVFiles = api; return; }
    root.OVFiles = api;

    // ── In a page ───────────────────────────────────────────────────────────────────────────────────────────────────
    const PRISTINE = new WeakMap();
    const loaded = {};
    function load(file) {
        if (loaded[file]) return loaded[file];
        return (loaded[file] = new Promise((ok, no) => {
            const css = file.endsWith('.css'); const el = doc.createElement(css ? 'link' : 'script');
            if (css) { el.rel = 'stylesheet'; el.href = sibling(file); } else { el.src = sibling(file); el.async = true; }
            el.onload = ok; el.onerror = no; (doc.head || doc.documentElement).appendChild(el);
        }));
    }
    const say = (card, words) => { const s = card.querySelector('.ovfv-status'); if (s) { s.textContent = ''; setTimeout(() => { s.textContent = words; }, 30); } };
    const copy = (card, text, words) => {
        const done = () => say(card, words); const nav = root.navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(text).then(done, () => say(card, 'Copying is not allowed here.'));
        else say(card, 'Copying is not allowed here.');
    };
    const hashNow = () => { const h = (root.location.hash || '').slice(1); try { return decodeURIComponent(h); } catch (e) { return h; } };   // a % alone is no reason to stop
    const anchorOf = (card) => card.getAttribute('data-anchor') || '';
    const lightOnly = (card, els) => { card.querySelectorAll('[data-lit]').forEach((e) => e.removeAttribute('data-lit')); els.forEach((e) => e.setAttribute('data-lit', '')); if (els[0]) els[0].scrollIntoView({ block: 'nearest' }); };
    function goTo(card, at) {
        const a = parseAt(at); if (!a) return;
        const pick = (sel, lo, hi) => [...card.querySelectorAll(sel)].filter((e) => { const n = +e.getAttribute(sel === 'tr[data-row]' ? 'data-row' : 'data-n'); return n >= lo && n <= hi; });
        // A card keeps the cited part and its neighbours in sight (data-far folds the rest until full size).
        const near = (els, at, lo, hi, by) => els.forEach((e, i) => { const n = at(e, i); e.toggleAttribute('data-far', n < lo - by || n > hi + by); });
        if (a.rows) { near([...card.querySelectorAll('tr[data-row]')], (e) => +e.dataset.row, a.rows[0], a.rows[1], 1); lightOnly(card, pick('tr[data-row]', a.rows[0], a.rows[1]).map((tr) => { tr.hidden = false; return tr; })); }
        if (a.lines) { const lis = [...card.querySelectorAll('.ovfv-lines > li')]; near(lis, (e, i) => i + 1, a.lines[0], a.lines[1], 2); lightOnly(card, lis.filter((li, i) => i + 1 >= a.lines[0] && i + 1 <= a.lines[1])); }
        if (a.path) { const hit = [...card.querySelectorAll('[data-path]')].find((e) => e.getAttribute('data-path') === a.path); if (hit) { openWay(hit); lightOnly(card, [hit]); setPath(card, a.path); } }
        if (a.time != null) { const cue = [...card.querySelectorAll('.ovfv-cue')].filter((c) => +c.dataset.at <= a.time).pop(); if (cue) lightOnly(card, [cue.parentNode]); }
    }
    const openWay = (el) => { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; };
    const setPath = (card, p) => { const bar = card.querySelector('.ovfv-path'); if (bar) bar.textContent = p || '/'; };

    // A sheet's state lives on its section: the search, the filters, the sort.
    function sheetState(sec) {
        if (sec.__ovfv) return sec.__ovfv;
        const heads = [...sec.querySelectorAll('thead th[data-col]')];
        const names = heads.map((th) => th.querySelector('.ovfv-colname').textContent);
        const types = heads.map((th) => th.dataset.type);
        const rows = [...sec.querySelectorAll('tbody tr')];
        const st = { heads, names, types, rows, order: rows.slice(), q: '', filters: [], sort: null, limit: +sec.dataset.limit || 0 };
        parseWhere(sec.dataset.where, names).forEach((f) => st.filters.push({ ...f, label: `${names[f.col]} ${f.op === '!=' ? '≠' : f.op} ${f.v}` }));
        const sm = /^(-?)(.+)$/.exec(sec.dataset.sort || ''); if (sm && names.indexOf(sm[2]) >= 0) st.sort = { col: names.indexOf(sm[2]), dir: sm[1] ? -1 : 1 };
        return (sec.__ovfv = st);
    }
    const cellsOf = (tr) => [...tr.children].slice(1).map((td) => td.textContent);
    function applySheet(card, sec) {
        const st = sheetState(sec); const q = st.q.trim().toLowerCase();
        let list = st.order.slice();
        if (st.sort) list.sort((a, b) => compare(st.types[st.sort.col], cellsOf(a)[st.sort.col], cellsOf(b)[st.sort.col]) * st.sort.dir);
        const body = sec.querySelector('tbody'); let shown = 0, match = 0;
        list.forEach((tr) => {
            const cells = cellsOf(tr);
            const ok = st.filters.every((f) => passes(f, st.types[f.col], cells[f.col])) && (!q || cells.some((c) => c.toLowerCase().includes(q)));
            if (ok) match++;
            tr.hidden = !ok || (st.limit > 0 && match > st.limit); if (!tr.hidden) shown++; body.appendChild(tr);
        });
        st.heads.forEach((th, i) => th.setAttribute('aria-sort', st.sort && st.sort.col === i ? (st.sort.dir > 0 ? 'ascending' : 'descending') : 'none'));
        const fl = sec.querySelector('.ovfv-filters');
        fl.hidden = !st.filters.length;
        fl.innerHTML = st.filters.map((f, i) => `<button type="button" class="ovfv-btn ovfv-pill" data-unfilter="${i}" aria-label="Remove filter ${esc(f.label)}">${esc(f.label)}${icon('close')}</button>`).join('');
        const of = shown < match ? match : st.rows.length;
        sec.querySelector('.ovfv-count').textContent = shown === of ? plural(shown, 'row', 'rows') : `${num(shown)} of ${plural(of, 'row', 'rows')}`;
        const all = sec.querySelector('[data-all]'); if (all) { all.hidden = shown === match; all.textContent = `Show all ${num(match)}`; }
    }
    function columnMenu(card, sec, th) {
        const st = sheetState(sec); const col = +th.dataset.col; const i = st.heads.indexOf(th);
        const menu = sec.querySelector('.ovfv-colmenu');
        if (!menu.hidden && menu.dataset.col === String(i)) { menu.hidden = true; return; }
        const d = th.dataset; let bins = (d.bins || '').split(',').filter(Boolean).map(Number);
        const lo = valueOf(d.type === 'date' ? 'date' : 'number', d.min), hi = valueOf(d.type === 'date' ? 'date' : 'number', d.max);
        // At most seven bars, so each is a finger wide on a phone.
        while (bins.length > 7) { const next = []; for (let k = 0; k < bins.length; k += 2) next.push(bins[k] + (bins[k + 1] || 0)); bins = next; }
        const step = bins.length && hi > lo ? (hi - lo) / bins.length : 0;
        const most = Math.max(1, ...bins);
        const fmt = (v) => (d.type === 'date' ? new Date(v).toISOString().slice(0, 10) : num(Math.round(v * 100) / 100));
        let top = []; try { top = d.top ? JSON.parse(d.top) : []; } catch (e) { top = []; }
        const topMost = Math.max(1, ...top.map((t) => t[1]));
        const facts = [['Empty', d.empty], ['Different', d.distinct], ['Lowest', d.min], ['Highest', d.max]].filter((f) => f[1] != null && f[1] !== '');
        menu.dataset.col = String(i);
        menu.innerHTML = `<div class="ovfv-menuhead"><b>${esc(st.names[i])}</b><span>${TYPES[d.type] || 'Text'}</span><button type="button" class="ovfv-btn ovfv-icon" data-close aria-label="Close">${icon('close')}</button></div>`
            + `<div class="ovfv-menurow"><button type="button" class="ovfv-btn" data-sort="1">${icon('sort-asc')}<span>Sort up</span></button><button type="button" class="ovfv-btn" data-sort="-1">${icon('sort')}<span>Sort down</span></button></div>`
            + (facts.length ? `<dl class="ovfv-facts">${facts.map((f) => `<div><dt>${f[0]}</dt><dd>${esc(f[0] === 'Empty' || f[0] === 'Different' ? num(+f[1]) : f[1])}</dd></div>`).join('')}</dl>` : '')
            + (step ? `<p class="ovfv-menuhint">Press a bar to show only those rows.</p><div class="ovfv-bins">${bins.map((b, k) => `<button type="button" data-bin="${k}" data-lo="${lo + k * step}" data-hi="${lo + (k + 1) * step}" aria-label="${plural(b, 'row', 'rows')} from ${fmt(lo + k * step)} to ${fmt(lo + (k + 1) * step)}"><span data-h="${Math.round(b / most * 8)}"></span></button>`).join('')}</div><div class="ovfv-binends"><span>${esc(fmt(lo))}</span><span>${esc(fmt(hi))}</span></div>` : '')
            + (top.length ? `<ul class="ovfv-top">${top.map((t) => `<li><button type="button" data-top="${esc(t[0])}"><span class="ovfv-topv">${esc(t[0]) || '(empty)'}</span><span class="ovfv-topn">${num(t[1])}</span><span class="ovfv-topbar" data-w="${Math.max(1, Math.round(t[1] / topMost * 10))}"></span></button></li>`).join('')}</ul>` : '');
        menu.hidden = false;
        menu.__col = col;
        const first = menu.querySelector('[data-sort]'); if (first) first.focus({ preventScroll: true });
    }
    function searchTree(card, q) {
        q = q.trim().toLowerCase();
        card.querySelectorAll('[data-hit]').forEach((e) => e.removeAttribute('data-hit'));
        const hits = q ? [...card.querySelectorAll('.ovfv-tree .ovfv-leaf, .ovfv-tree summary')].filter((e) => e.textContent.toLowerCase().includes(q) && !(e.tagName === 'SUMMARY' && !e.querySelector('.ovfv-key'))) : [];
        hits.forEach((e) => { e.setAttribute('data-hit', ''); openWay(e.tagName === 'SUMMARY' ? e.parentNode : e); });
        card.__hits = hits; card.__hit = 0;
        const out = card.querySelector('.ovfv-hits'); if (out) out.textContent = q ? (hits.length ? plural(hits.length, 'match', 'matches') : 'Nothing found') : '';
        if (hits[0]) hits[0].scrollIntoView({ block: 'nearest' });
    }
    function seek(card, cue) {
        const list = cue.closest('.ovfv-cues'); const id = list && list.dataset.for;
        const media = (id && doc.getElementById(id)) || card.querySelector('video, audio');
        lightOnly(card, [cue.parentNode]);
        if (!media || !/^(VIDEO|AUDIO)$/.test(media.tagName)) return;
        media.currentTime = +cue.dataset.at || 0;
        const p = media.play(); if (p && p.catch) p.catch(() => {});
    }
    function follow(card) {
        // The line being said is lit while it plays.
        const list = card.querySelector('.ovfv-cues'); if (!list) return;
        const id = list.dataset.for; const media = (id && doc.getElementById(id)) || card.querySelector('video, audio');
        if (!media) return;
        media.addEventListener('timeupdate', () => {
            const cues = [...list.querySelectorAll('.ovfv-cue')]; let now = null;
            cues.forEach((c) => { if (+c.dataset.at <= media.currentTime + 0.15) now = c; });
            cues.forEach((c) => c.parentNode.toggleAttribute('data-now', c === now));
        });
    }

    // The full size view: a dialog of our own. Esc, a press outside and the back button close it.
    let dialog = null;
    function fullSize(card, img) {
        if (dialog) dialog.close();
        const d = doc.createElement('dialog'); d.className = 'ovfv-dialog';
        const nameEl = card.querySelector('.ovfv-name');
        d.setAttribute('aria-label', nameEl ? nameEl.textContent : 'File');
        d.innerHTML = `<div class="ovfv-dialogbar"><b>${esc(nameEl ? nameEl.textContent : '')}</b><button type="button" class="ovfv-btn ovfv-icon" data-close aria-label="Close">${icon('close')}</button></div><div class="ovfv-dialogbody"></div>`;
        const box = d.querySelector('.ovfv-dialogbody');
        if (img) { const big = doc.createElement('img'); big.src = img.src; big.alt = img.alt; big.className = 'ovfv-bigpic'; box.appendChild(big); d.classList.add('ovfv-dialog-pic'); }
        else {
            const copyOf = (PRISTINE.get(card) || card).cloneNode(true);
            copyOf.classList.remove('ovfv-card'); copyOf.classList.add('ovfv-open', 'ovfv-infull');
            copyOf.querySelectorAll('[id]').forEach((e) => { e.id = 'full:' + e.id; });
            copyOf.querySelectorAll('[data-far]').forEach((e) => e.removeAttribute('data-far'));
            copyOf.querySelectorAll('.ovfv-sheet[data-limit]').forEach((e) => { e.dataset.limit = '0'; });   // all of them here
            copyOf.querySelectorAll('a[href^="#"]').forEach((a) => a.setAttribute('href', '#full:' + a.getAttribute('href').slice(1)));
            copyOf.id = ''; copyOf.querySelector('.ovfv-full') && copyOf.querySelector('.ovfv-full').remove();
            box.appendChild(copyOf);
        }
        doc.body.appendChild(d); dialog = d;
        const onPop = () => { if (dialog === d) { d.__popped = true; d.close(); } };
        d.addEventListener('close', () => {
            root.removeEventListener('popstate', onPop);
            if (!d.__popped && root.history.state && root.history.state.ovfvFull) root.history.back();
            d.remove(); if (dialog === d) dialog = null;
            const back = card.querySelector('.ovfv-full') || card.querySelector('.ovfv-pic'); if (back) back.focus({ preventScroll: true });
        });
        d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]') && e.target.closest('.ovfv-dialogbar')) d.close(); });
        try { root.history.pushState({ ovfvFull: 1 }, ''); root.addEventListener('popstate', onPop); } catch (e) { /* a sandboxed frame: Esc and a press still close */ }
        d.showModal();
        const inner = box.querySelector('[data-ovfv]'); if (inner) enhance(inner);
        const close = d.querySelector('[data-close]'); if (close) close.focus({ preventScroll: true });
    }

    function onClick(e) {
        const card = this; const t = e.target;
        const link = t.closest('a.ovfv-ln, .ovfv-rn > a');
        if (link) {
            e.preventDefault();
            const tr = link.closest('tr'), li = link.closest('li');
            let at = tr ? `R${tr.dataset.row}` : `L${[...li.parentNode.children].indexOf(li) + 1}`;
            if (li && e.shiftKey && card.__lastLine) { const n = +at.slice(1); at = `L${Math.min(n, card.__lastLine)}-${Math.max(n, card.__lastLine)}`; }
            else if (li) card.__lastLine = +at.slice(1);
            goTo(card, at);
            const hash = `#${anchorOf(card)}:${at}`;
            if (!card.classList.contains('ovfv-infull')) try { root.history.replaceState(root.history.state, '', hash); } catch (x) { /* fine */ }
            copy(card, root.location.href.split('#')[0] + hash, `Link to ${tr ? 'row' : 'line'} ${at.slice(1)} copied.`);
            return;
        }
        const full = t.closest('.ovfv-full'); if (full) { fullSize(card); return; }
        const pic = t.closest('.ovfv-pic'); if (pic) { e.preventDefault(); fullSize(card, pic.querySelector('img')); return; }
        const pdf = t.closest('[data-ovfv-pdf]');
        if (pdf) {
            e.preventDefault();
            const f = doc.createElement('iframe'); f.className = 'ovfv-pdfframe'; f.src = pdf.getAttribute('href'); f.title = card.querySelector('.ovfv-name').textContent; f.setAttribute('referrerpolicy', 'no-referrer');
            pdf.closest('.ovfv-pdf').replaceWith(f); return;
        }
        const cue = t.closest('.ovfv-cue'); if (cue) { seek(card, cue); return; }
        const sec = t.closest('.ovfv-sheet');
        const head = t.closest('.ovfv-colhead'); if (head && sec) { columnMenu(card, sec, head.closest('th')); return; }
        const menu = t.closest('.ovfv-colmenu');
        if (menu && sec) {
            const st = sheetState(sec); const i = +menu.dataset.col; const name = st.names[i];
            const b = t.closest('[data-sort], [data-bin], [data-top], [data-close]'); if (!b) return;
            if (b.hasAttribute('data-sort')) st.sort = { col: i, dir: +b.dataset.sort };
            if (b.hasAttribute('data-bin')) { const last = !b.nextElementSibling; st.filters.push({ col: i, op: 'range', lo: +b.dataset.lo, hi: +b.dataset.hi, last, label: `${name}: ${b.getAttribute('aria-label').replace(/^[\d,]+ rows? /, '')}` }); }
            if (b.hasAttribute('data-top')) st.filters.push({ col: i, op: '=', v: b.dataset.top, label: `${name} = ${b.dataset.top || '(empty)'}` });
            menu.hidden = true; applySheet(card, sec);
            const th = st.heads[i]; if (th) th.querySelector('button').focus({ preventScroll: true });
            return;
        }
        const every = t.closest('[data-all]'); if (every && sec) { if (card.classList.contains('ovfv-card')) { fullSize(card); return; } sheetState(sec).limit = 0; applySheet(card, sec); const s = sec.querySelector('.ovfv-scroll'); if (s) s.focus({ preventScroll: true }); return; }
        const un = t.closest('[data-unfilter]'); if (un && sec) { sheetState(sec).filters.splice(+un.dataset.unfilter, 1); applySheet(card, sec); return; }
        const cp = t.closest('[data-copy]');
        if (cp) {
            if (cp.dataset.copy === 'path') { copy(card, card.querySelector('.ovfv-path').textContent, 'Path copied.'); return; }
            const st = sheetState(sec); const heads = [...sec.querySelectorAll('thead th[data-col]')].map((th) => th.querySelector('.ovfv-colname').textContent);
            const rows = [...sec.querySelectorAll('tbody tr:not([hidden])')].map(cellsOf);
            copy(card, cp.dataset.copy === 'csv' ? toCsv(heads, rows) : toMarkdown(heads, rows), `${plural(rows.length, 'row', 'rows')} copied as ${cp.dataset.copy === 'csv' ? 'CSV' : 'Markdown'}.`);
            void st; return;
        }
        const wrap = t.closest('[data-wrap]');
        if (wrap) { const on = wrap.getAttribute('aria-pressed') !== 'true'; wrap.setAttribute('aria-pressed', String(on)); card.querySelector('.ovfv-code').dataset.wrap = on ? 'on' : 'off'; return; }
        const lv = t.closest('.ovfv-level');
        if (lv) {
            lv.setAttribute('aria-pressed', String(lv.getAttribute('aria-pressed') !== 'true'));
            const on = [...card.querySelectorAll('.ovfv-level[aria-pressed="true"]')].map((x) => x.dataset.level);
            card.querySelectorAll('.ovfv-lines > li').forEach((li) => { li.hidden = on.length > 0 && !on.includes(li.dataset.level); });
            return;
        }
        const node = t.closest('.ovfv-tree [data-path]');
        if (node && !t.closest('a')) { const p = node.getAttribute('data-path'); setPath(card, p); card.querySelectorAll('[data-picked]').forEach((x) => x.removeAttribute('data-picked')); node.setAttribute('data-picked', ''); }
    }
    function onInput(e) {
        const t = e.target; if (!t.classList.contains('ovfv-search')) return;
        const sec = t.closest('.ovfv-sheet');
        if (sec) { sheetState(sec).q = t.value; applySheet(this, sec); } else searchTree(this, t.value);
    }
    function onKey(e) {
        const card = this;
        if (e.key === 'Escape') { const open = card.querySelector('.ovfv-colmenu:not([hidden])'); if (open) { open.hidden = true; e.stopPropagation(); e.preventDefault(); } return; }
        if (e.key === 'Enter' && e.target.classList.contains('ovfv-search') && card.__hits && card.__hits.length) {
            e.preventDefault(); card.__hit = (card.__hit + (e.shiftKey ? -1 : 1) + card.__hits.length) % card.__hits.length;
            const h = card.__hits[card.__hit]; h.scrollIntoView({ block: 'nearest' }); lightOnly(card, [h]);
            return;
        }
        if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { const s = card.querySelector('.ovfv-search'); if (s) { e.preventDefault(); s.focus(); } }
    }

    function enhance(where) {
        const scope = where || doc;
        const cards = scope.matches && scope.matches('[data-ovfv]') ? [scope] : [...scope.querySelectorAll('[data-ovfv]')];
        if (cards.length) load('ov-files.css').catch(() => {});
        cards.forEach((card) => {
            if (card.__ovfvOn) return; card.__ovfvOn = true;
            if (!card.closest('.ovfv-dialog')) PRISTINE.set(card, card.cloneNode(true));
            card.querySelectorAll('[data-ovfv-js]').forEach((el) => { if (!el.classList.contains('ovfv-filters')) el.hidden = false; });
            card.addEventListener('click', onClick); card.addEventListener('input', onInput); card.addEventListener('keydown', onKey);
            card.querySelectorAll('.ovfv-sheet').forEach((sec) => { if (sec.dataset.where || sec.dataset.sort || sec.dataset.limit) applySheet(card, sec); });
            const hash = hashNow();
            if (hash.startsWith(anchorOf(card) + ':')) goTo(card, hash.slice(anchorOf(card).length + 1));
            follow(card);
            // Wrapping is on by default on a phone (and wherever the card is narrow), off elsewhere; the button says which.
            const wrap = card.querySelector('[data-wrap]');
            if (wrap) { const on = card.clientWidth < 560; wrap.setAttribute('aria-pressed', String(on)); card.querySelector('.ovfv-code').dataset.wrap = on ? 'on' : 'off'; }
            if (card.querySelector('video[data-ov-player]')) {
                if (root.OpenVibePlayer) root.OpenVibePlayer.enhanceAll(card);
                else { load('player.css').catch(() => {}); load('player.js').catch(() => {}); }
            }
            const audio = card.querySelector('audio.ovfv-audio');
            if (audio) {
                // The network's one sound player (ov-audio.js) takes the place of the browser's, with the same lines.
                const swap = () => {
                    if (!root.OVAudio || !audio.isConnected) return;
                    const cues = card.querySelector('.ovfv-cues');
                    const lines = cues ? [...cues.querySelectorAll('.ovfv-cue')].map((c) => ({ at: +c.dataset.at, text: c.querySelector('.ovfv-cuetext').textContent })) : [];
                    const fig = root.OVAudio.create({ src: audio.getAttribute('src'), seconds: +audio.dataset.seconds || undefined, title: card.querySelector('.ovfv-name').textContent, lines });
                    if (!fig) return;
                    audio.replaceWith(fig); if (cues) cues.remove();
                };
                if (root.OVAudio) swap(); else load('ov-audio.js').then(swap, () => {});
            }
        });
        return cards.length;
    }
    api.enhance = enhance;
    root.addEventListener('hashchange', () => {
        const hash = hashNow(); const i = hash.indexOf(':');
        const card = i > 0 && doc.getElementById(hash.slice(0, i));
        if (card && card.hasAttribute('data-ovfv')) goTo(card, hash.slice(i + 1));
    });
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => enhance(doc));
    else enhance(doc);
})(typeof window !== 'undefined' ? window : null);
