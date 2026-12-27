/*
 * ov-picker.js — OpenVibePicker: one animated picker for every choice on OpenVibe (plan §AD.8 step 4; the owner, 11-15:
 * "the drop downs … not custom animations"). A sheet from the bottom on a phone, a popover anchored to its chip on a
 * computer; sections, search, an icon and a line per row, a check on the chosen one (or several), keyboard and swipe.
 *
 *   OpenVibePicker.open({ anchor, title, intro?, rows | sections, value, multi, search, onPick, onClose }) → { close }
 *     intro: a sentence under the title saying what the choices are (4.311.0).
 *     rows: [{ id, name, line?, icon? (an OpenVibe glyph name), svg? (markup), badge?, disabled?, group? }]
 *     sections: [{ title, rows }]           value: an id, or ids when multi
 *     onPick(row) for one; onPick(rows) for several, when Done is pressed. search: true, false or 'auto' (more than 8).
 *   OpenVibePicker.enhance(select, opts?) → the pill that stands for a native <select>; the select stays (hidden,
 *     data-ov-native) so forms, labels and screen readers keep working; a pick sets its value and fires change.
 *   OpenVibePicker.enhanceAll(root) — every select[data-ov-picker] under root.
 *   4.266.0: a <select> is OVForms' (ov-forms.js: every select on every site, since 4.109): where OVForms is on the
 *   page, enhance() hands the select to it and draws nothing of its own, so a select never has two systems. The picker
 *   is for choices that are not a select (the composer's chips, a session's context chip and its menu).
 *
 * Motion follows html[data-ov-motion]: Calm moves less (--ov-move), Off does not move. Colours are theme tokens only.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-picker.css': '49a556619e84' };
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

    if (root.OpenVibePicker) return;
    const doc = root.document;
    const STYLE_ID = 'ov-picker-style';
    const SVG = {
        x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        find: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.4-4.4"/></svg>',
        check: '<svg class="ovp-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    };
    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    function styles() { cssLink(STYLE_ID, 'ov-picker.css', CSS_REV['ov-picker.css'], doc); }
    const phone = () => (root.matchMedia ? root.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 900px)').matches : root.innerWidth <= 640);
    const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    let current = null;
    const TOP_LAYER = typeof root.HTMLElement === 'function' && typeof root.HTMLElement.prototype.showPopover === 'function';
    /** Put a veil/sheet/popover in the browser's top layer (nothing can cover its buttons); no support keeps z-index. */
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

    function open(opts = {}) {
        if (current) current.close();
        styles();
        const multi = !!opts.multi;
        const sectionsOf = (o) => (Array.isArray(o && o.sections) ? o.sections.filter((x) => x && Array.isArray(x.rows))
            : Array.isArray(o) ? o.filter((x) => x && Array.isArray(x.rows)) : [{ title: '', rows: Array.isArray(o && o.rows) ? o.rows : [] }]);
        let sections = typeof opts.load === 'function' ? [] : sectionsOf(opts);
        let all = sections.flatMap((x) => x.rows);
        const chosen = new Set((multi ? (Array.isArray(opts.value) ? opts.value : []) : (opts.value != null ? [opts.value] : [])).map(String));
        const asSheet = opts.sheet != null ? !!opts.sheet : phone();
        const anchor = opts.anchor || null;
        const session = anchor && anchor.closest ? anchor.closest('.ovse') : null;
        const before = doc.activeElement;
        const veil = el('div', `ovp-veil${asSheet ? '' : ' is-pop'}`);
        const box = el('div', `ovp ${asSheet ? 'is-sheet' : 'is-pop'}`);
        if (session) box.classList.add('is-session');
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.tabIndex = -1;
        const titleId = `ovp-t-${Math.random().toString(36).slice(2, 8)}`;
        box.setAttribute('aria-labelledby', titleId);
        const head = el('div', 'ovp-head');
        const title = el('h2', 'ovp-title', opts.title || 'Choose'); title.id = titleId;
        const x = el('button', 'ovp-x'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.innerHTML = SVG.x;
        head.append(title);
        let done = null;
        if (multi) { done = el('button', 'ovp-done', opts.doneLabel || 'Done'); done.type = 'button'; head.append(done); }
        head.append(x);
        box.append(el('div', 'ovp-grab'), head);
        // 4.311.0: a sentence under the title that says what the choices are (the owner, 11-18: "explain this better").
        if (opts.intro) box.append(el('p', 'ovp-intro', String(opts.intro)));
        // A sheet that explains (it has an intro) lets each row's line take two lines instead of cutting it.
        if (opts.intro || opts.wrap) box.classList.add('is-wrap');
        const wantSearch = opts.search === true || (opts.search !== false && (all.length > 8 || typeof opts.load === 'function'));
        let input = null;
        if (wantSearch) {
            const find = el('div', 'ovp-find'); find.innerHTML = SVG.find;
            input = el('input'); input.type = 'search'; input.placeholder = opts.searchLabel || 'Search'; input.setAttribute('aria-label', opts.searchLabel || 'Search'); input.autocomplete = 'off'; input.spellcheck = false;
            find.append(input); box.append(find);
        }
        let closed = false;
        const list = el('div', 'ovp-list'); list.setAttribute('role', 'listbox'); if (multi) list.setAttribute('aria-multiselectable', 'true');
        list.setAttribute('aria-label', opts.title || 'Choices');
        box.append(list);
        // 4.305.0 (the owner, 11-17: "Picker is very unoptimized … lazy loading, asynchronous, dynamic loading … search …
        // less intensive"): every row's search text is made once; a query is the rows that hold every word, the name's
        // own matches first; rows are made 40 at a time as the end of the list comes near (an IntersectionObserver), so a
        // catalog of hundreds opens as fast as a list of ten; one listener on the list serves every row; typing redraws
        // at most once a frame; and the list can come later (opts.load), the sheet opening at once with the mark busy.
        const CHUNK = 40;
        let index = [];          // { row, si, name, hay } for every row, in section order
        let matches = [];        // what the query keeps, in the order it is shown
        let shown = 0;           // how many of matches are drawn
        let rowsEls = [];        // the drawn rows, matches[0..shown)
        let lastSec = -1;
        let query = '';
        let active = -1;
        let loaded = typeof opts.load !== 'function';   // until then, typing only remembers the words
        const sentinel = el('div', 'ovp-more'); sentinel.setAttribute('aria-hidden', 'true');
        const build = () => {
            index = [];
            sections.forEach((sec, si) => sec.rows.forEach((row) => index.push({ row, si, name: norm(row.name || row.id),
                hay: norm(`${row.name || ''} ${row.id || ''} ${row.line || ''} ${row.badge || ''} ${(row.keywords || []).join(' ')}`) })));
        };
        const filter = () => {
            const terms = query.split(/\s+/).filter(Boolean);
            if (!terms.length) return index;
            const hit = [];
            for (const e of index) {
                if (!terms.every((t) => e.hay.includes(t))) continue;
                // The whole phrase at the start of the name first, then in it, then the first word, then anywhere.
                hit.push([e.name.startsWith(query) ? 0 : e.name.includes(query) ? 1 : e.name.startsWith(terms[0]) ? 2 : e.name.includes(terms[0]) ? 3 : 4, e]);
            }
            hit.sort((x, y) => x[0] - y[0]);   // stable: section order within each rank
            return hit.map((x) => x[1]);
        };
        const iconOf = (row) => {
            const ic = el('span', 'ovp-ic');
            if (row.svg) ic.innerHTML = String(row.svg);
            else if (row.icon) { const i = el('i'); i.setAttribute('data-ov-icon', String(row.icon)); i.setAttribute('aria-hidden', 'true'); ic.append(i); }
            else ic.textContent = String(row.name || '?').trim().charAt(0).toUpperCase();
            return ic;
        };
        const rowEl = (row, i) => {
            const b = el('button', `ovp-row${i >= 14 ? ' is-late' : ''}`); b.type = 'button'; b.setAttribute('role', 'option');
            b.dataset.id = String(row.id); b.dataset.i = String(i); b.id = `${titleId}-${i}`;
            if (i < 14) b.style.setProperty('--i', String(i));
            b.setAttribute('aria-selected', String(chosen.has(String(row.id))));
            if (row.disabled) b.setAttribute('aria-disabled', 'true');
            const t = el('span', 'ovp-t'); t.append(el('b', '', String(row.name || row.id))); if (row.line) t.append(el('small', '', String(row.line)));
            const end = el('span', 'ovp-end'); if (row.badge) end.append(el('span', 'ovp-badge', String(row.badge))); end.insertAdjacentHTML('beforeend', SVG.check);
            b.append(iconOf(row), t, end);
            return b;
        };
        const glyphs = (made) => {
            if (!made.some((b) => b.querySelector('.ovp-ic > i[data-ov-icon]'))) return;
            if (root.OVGlyphs && typeof root.OVGlyphs.swap === 'function') { made.forEach((b) => { try { root.OVGlyphs.swap(b); } catch { /* glyphs optional */ } }); }
            // A glyph name the set does not draw (or no glyph script on the page) shows the row's initial, never an empty box.
            requestAnimationFrame(() => made.forEach((b) => b.querySelectorAll('.ovp-ic > i[data-ov-icon]').forEach((i) => {
                if (i.querySelector('svg') || i.getBoundingClientRect().width > 4 && getComputedStyle(i, '::before').content !== 'none') return;
                i.parentNode.textContent = ((b.querySelector('.ovp-t b') || {}).textContent || '').trim().charAt(0).toUpperCase();
            })));
        };
        const more = () => {
            if (shown >= matches.length) return;
            const frag = doc.createDocumentFragment();
            const made = [];
            const stop = Math.min(matches.length, shown + CHUNK);
            for (let i = shown; i < stop; i++) {
                const e = matches[i];
                if (!query && e.si !== lastSec) { lastSec = e.si; const t = sections[e.si].title; if (t) frag.append(el('p', 'ovp-sec', t)); }
                const b = rowEl(e.row, i); frag.append(b); made.push(b);
            }
            rowsEls = rowsEls.concat(made);
            shown = stop;
            list.insertBefore(frag, sentinel);
            if (shown >= matches.length) sentinel.remove();
            glyphs(made);
        };
        const seen = typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { root: list, rootMargin: '0px 0px 480px 0px' }) : null;
        const upTo = (i) => { while (i >= shown && shown < matches.length) more(); };
        const setActive = (i, still) => {
            if (i < 0 || i >= matches.length) return;
            upTo(i);
            if (rowsEls[active]) rowsEls[active].classList.remove('is-active');
            active = i;
            const b = rowsEls[i];
            if (!b) return;
            b.classList.add('is-active');
            if (!still) b.scrollIntoView({ block: 'nearest' });
            if (input) input.setAttribute('aria-activedescendant', b.id);
        };
        const paint = () => {
            matches = filter();
            shown = 0; rowsEls = []; lastSec = -1; active = -1;
            list.textContent = '';
            if (!matches.length) {
                list.append(el('div', 'ovp-none', query ? `Nothing matches “${input ? input.value : query}”` : (opts.empty || 'Nothing to choose yet')));
                return;
            }
            list.append(sentinel);
            more();
            if (shown < matches.length) { if (seen) { seen.disconnect(); seen.observe(sentinel); } else upTo(matches.length - 1); }
            list.scrollTop = 0;
        };
        const pickOne = (row) => {
            if (closed || !row || row.disabled) return;
            const k = String(row.id);
            if (multi) {
                if (chosen.has(k)) chosen.delete(k); else chosen.add(k);
                rowsEls.forEach((r) => { if (r.dataset.id === k) r.setAttribute('aria-selected', String(chosen.has(k))); });
                return;
            }
            rowsEls.forEach((r) => { if (r.getAttribute('aria-selected') === 'true' || r.dataset.id === k) r.setAttribute('aria-selected', String(r.dataset.id === k)); });
            chosen.clear(); chosen.add(k);
            close(true);
            try { if (typeof opts.onPick === 'function') opts.onPick(row); } catch (e) { setTimeout(() => { throw e; }); }
        };
        // One listener for every row: a tap picks, a pointer over a row makes it the active one.
        const rowAt = (t) => { const b = t && t.closest ? t.closest('.ovp-row') : null; return b && list.contains(b) ? b : null; };
        list.addEventListener('click', (ev) => { const b = rowAt(ev.target); const e = b ? matches[Number(b.dataset.i)] : null; if (e) pickOne(e.row); });
        list.addEventListener('pointermove', (ev) => { const b = rowAt(ev.target); if (b && Number(b.dataset.i) !== active) setActive(Number(b.dataset.i), true); });
        const fill = (data) => {
            sections = sectionsOf(data); all = sections.flatMap((x) => x.rows);
            loaded = true;
            build(); paint();
        };
        if (typeof opts.load === 'function') {
            const wait = el('div', 'ovp-wait'); wait.setAttribute('role', 'status'); wait.setAttribute('aria-label', 'Loading');
            const mark = el('span', 'ov-mark'); mark.dataset.size = '36'; mark.dataset.state = 'busy'; wait.append(mark);
            list.append(wait);
            if (root.OVMark && typeof root.OVMark.mount === 'function') { try { root.OVMark.mount(mark); } catch { /* the mark is optional */ } }
            Promise.resolve().then(() => opts.load()).then((data) => { if (!closed) fill(data); },
                () => { if (!closed) { list.textContent = ''; list.append(el('div', 'ovp-none', opts.loadError || 'These could not be loaded just now')); } });
        } else {
            build(); paint();
        }
        if (input) {
            // Typing redraws at most once a frame, and not at all when the words did not change.
            let frame = 0;
            input.addEventListener('input', () => {
                if (frame) return;
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    const q = norm(input.value).trim();
                    if (q === query) return;
                    query = q;
                    if (!loaded) return;
                    paint();
                    if (matches.length) setActive(0, true);
                });
            });
        }
        // Where it sits: a sheet from the bottom, or a popover under (or over) its chip, inside the window.
        const place = () => {
            if (session && session.isConnected) {
                const v = root.visualViewport, b = session.getBoundingClientRect(), r = anchor.getBoundingClientRect();
                const vl = v ? v.offsetLeft : 0, vt = v ? v.offsetTop : 0, vw = v ? v.width : root.innerWidth, vh = v ? v.height : root.innerHeight;
                const leftEdge = Math.max(vl, b.left), rightEdge = Math.min(vl + vw, b.right);
                const topEdge = Math.max(vt, b.top), bottomEdge = Math.min(vt + vh, b.bottom);
                const width = Math.max(0, rightEdge - leftEdge), height = Math.max(0, bottomEdge - topEdge);
                const cap = Math.max(0, Math.floor(height * .6)), gap = 8;
                box.style.maxHeight = `${cap}px`;
                if (asSheet) {
                    box.style.width = box.style.maxWidth = `${Math.floor(width)}px`;
                    box.style.left = `${leftEdge}px`; box.style.right = 'auto'; box.style.bottom = `${Math.max(0, root.innerHeight - bottomEdge)}px`; box.style.top = 'auto';
                    return;
                }
                const w = Math.max(0, Math.min(360, width - gap * 2));
                box.style.width = box.style.maxWidth = `${w}px`;
                const above = r.top - gap - topEdge - gap, below = bottomEdge - gap - r.bottom - gap;
                const under = below >= above;
                const room = Math.max(0, under ? below : above);
                // If neither side fits the header plus some choices, keep it in the panel, with the list scrolling.
                if (room >= 120) box.style.maxHeight = `${Math.floor(Math.min(cap, room))}px`;
                const h = box.offsetHeight, left = Math.max(leftEdge + gap, Math.min(r.left, rightEdge - w - gap));
                const top = Math.max(topEdge + gap, Math.min(under ? r.bottom + gap : r.top - gap - h, bottomEdge - h - gap));
                box.style.left = `${Math.round(left)}px`; box.style.top = `${Math.round(top)}px`;
                box.style.transformOrigin = `${Math.round(r.left + r.width / 2 - left)}px ${under ? '0' : '100%'}`;
                return;
            }
            if (asSheet || !anchor || !anchor.getBoundingClientRect) { if (!asSheet) { box.style.left = '50%'; box.style.top = '15vh'; box.style.translate = '-50% 0'; } return; }
            const r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, vw = root.innerWidth, vh = root.innerHeight;
            const left = Math.max(12, Math.min(r.left, vw - w - 12));
            const below = r.bottom + 8 + h <= vh - 12 || r.top < vh / 2;
            const top = Math.max(12, below ? Math.min(r.bottom + 8, vh - h - 12) : r.top - 8 - h);
            box.style.left = `${Math.round(left)}px`; box.style.top = `${Math.round(top)}px`;
            box.style.transformOrigin = `${Math.round(r.left + r.width / 2 - left)}px ${below ? '0' : '100%'}`;
        };
        doc.body.append(veil, box);
        topLayer(veil, true); topLayer(box, true);
        if (anchor && anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
        place();
        // Its stylesheet can arrive after the first measurement. Keep the menu by its
        // button when styles or loaded rows change its size, including that first open.
        const placement = !asSheet && typeof root.ResizeObserver === 'function' ? new root.ResizeObserver(place) : null;
        if (placement) placement.observe(box);
        requestAnimationFrame(() => { veil.classList.add('is-in'); box.classList.add('is-in'); });
        const firstOn = matches.findIndex((e) => chosen.has(String(e.row.id)));
        if (firstOn >= 0) upTo(firstOn);
        if (input && !phone()) input.focus(); else (rowsEls[firstOn >= 0 ? firstOn : 0] || box).focus();
        // Keys: arrows move, Enter picks, Escape closes, Tab stays inside; typing finds.
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!matches.length) return;
                const from = active >= 0 ? active : rowsEls.indexOf(doc.activeElement);
                const next = Math.max(0, Math.min(matches.length - 1, from + (e.key === 'ArrowDown' ? 1 : -1)));
                setActive(next); if (doc.activeElement !== input) rowsEls[next] && rowsEls[next].focus();
                return;
            }
            if (e.key === 'Enter' && doc.activeElement === input && active >= 0 && matches[active]) { e.preventDefault(); pickOne(matches[active].row); return; }
            if (e.key === 'Tab') {
                const f = [...box.querySelectorAll('button, input')].filter((n) => !n.disabled && n.offsetParent !== null);
                if (!f.length) return;
                const i = f.indexOf(doc.activeElement);
                if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
                return;
            }
            if (input && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && doc.activeElement !== input) { input.focus(); }
        };
        box.addEventListener('keydown', onKey);
        // The session can be inside another modal. Escape belongs to this visible picker before the menu;
        // even a zero-row picker or a lost input focus has the same close/restore path.
        const escapeFirst = (e) => { if (!closed && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
        if (session) {
            doc.addEventListener('keydown', escapeFirst, true);
            requestAnimationFrame(() => { if (!closed && !box.contains(doc.activeElement)) (input && !phone() ? input : rowsEls[firstOn >= 0 ? firstOn : 0] || x).focus({ preventScroll: true }); });
        }
        // A sheet follows a finger down and closes past a third of its height.
        let drag = null;
        if (asSheet) {
            box.addEventListener('pointerdown', (e) => { if (list.scrollTop > 0 && list.contains(e.target)) return; if (e.target.closest('input')) return; drag = { y: e.clientY, h: box.offsetHeight, dy: 0 }; });
            box.addEventListener('pointermove', (e) => { if (!drag) return; drag.dy = Math.max(0, e.clientY - drag.y); if (drag.dy > 6) { box.style.transition = 'none'; box.style.transform = `translateY(${drag.dy}px)`; } });
            const end = () => { if (!drag) return; const d = drag; drag = null; box.style.transition = ''; box.style.transform = ''; if (d.dy > d.h / 3) close(); };
            box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
        }
        veil.addEventListener('click', () => close());
        x.addEventListener('click', () => close());
        if (done) done.addEventListener('click', () => { if (closed) return; const rows = all.filter((r) => chosen.has(String(r.id))); close(true); try { if (typeof opts.onPick === 'function') opts.onPick(rows); } catch (e) { setTimeout(() => { throw e; }); } });
        let geometryFrame = 0, geometryObserver = null;
        const onResize = () => {
            if (!session) { if (!asSheet) place(); return; }
            if (!geometryFrame) geometryFrame = requestAnimationFrame(() => {
                geometryFrame = 0;
                if (!closed) { if (!session.isConnected) close(); else place(); }
            });
        };
        root.addEventListener('resize', onResize);
        if (session) {
            root.addEventListener('scroll', onResize, { capture: true, passive: true });
            if (root.visualViewport) { root.visualViewport.addEventListener('resize', onResize); root.visualViewport.addEventListener('scroll', onResize); }
            if (typeof ResizeObserver === 'function') { geometryObserver = new ResizeObserver(onResize); geometryObserver.observe(box); geometryObserver.observe(session); geometryObserver.observe(anchor); }
        }
        function close(picked) {
            if (closed) return; closed = true;
            topLayer(veil, false); topLayer(box, false);
            // Inert from the first instant (04:28): the 260 ms exit animation must not
            // leave a clickable stale row behind -- picks are rejected once closed.
            box.setAttribute('inert', ''); veil.setAttribute('inert', ''); box.style.pointerEvents = 'none'; veil.style.pointerEvents = 'none';
            if (seen) seen.disconnect();
            if (placement) placement.disconnect();
            current = current && current.box === box ? null : current;
            root.removeEventListener('resize', onResize);
            if (geometryFrame) cancelAnimationFrame(geometryFrame);
            if (geometryObserver) geometryObserver.disconnect();
            if (session) {
                doc.removeEventListener('keydown', escapeFirst, true);
                root.removeEventListener('scroll', onResize, true);
                if (root.visualViewport) { root.visualViewport.removeEventListener('resize', onResize); root.visualViewport.removeEventListener('scroll', onResize); }
            }
            if (anchor && anchor.setAttribute) anchor.setAttribute('aria-expanded', 'false');
            const off = doc.documentElement.getAttribute('data-ov-motion') === 'off';
            veil.classList.remove('is-in'); box.classList.remove('is-in');
            const gone = () => { veil.remove(); box.remove(); };
            if (off) gone(); else setTimeout(gone, 260);
            const back = anchor && anchor.focus ? anchor : before;
            try { if (back && back.focus) back.focus({ preventScroll: true }); } catch { /* gone */ }
            if (!picked && typeof opts.onClose === 'function') { try { opts.onClose(); } catch { /* the caller's */ } }
        }
        current = { box, close: () => close() };
        return current;
    }

    /** A native <select> drawn as a pill that opens the picker; the select keeps the value, its label and its form. */
    function enhance(select, opts = {}) {
        if (root.OVForms && typeof root.OVForms.enhance === 'function') { select.removeAttribute('data-ov-picker'); try { root.OVForms.enhance(select.parentNode || doc); } catch { /* the select stays */ } return null; }
        if (!select || select.tagName !== 'SELECT' || select.__ovPicker) return select && select.__ovPicker;
        styles();
        const pill = el('button', 'ovp-pill'); pill.type = 'button'; pill.setAttribute('aria-haspopup', 'listbox'); pill.setAttribute('aria-expanded', 'false');
        const v = el('span', 'ovp-pill-v');
        pill.append(v); pill.insertAdjacentHTML('beforeend', SVG.down);
        const labelOf = () => {
            const lab = select.id && doc.querySelector(`label[for="${CSS.escape ? CSS.escape(select.id) : select.id}"]`);
            return opts.title || select.getAttribute('aria-label') || (lab && lab.textContent.trim()) || 'Choose';
        };
        const paintPill = () => {
            const shown = select.multiple ? [...select.selectedOptions].map((o) => o.textContent.trim()).join(', ') : (select.selectedOptions[0] ? select.selectedOptions[0].textContent.trim() : '');
            v.textContent = shown || opts.placeholder || 'Choose';
            pill.setAttribute('aria-label', `${labelOf()}: ${shown || 'none'}. Change it`);
            pill.disabled = select.disabled;
        };
        const sections = () => {
            const out = [];
            let cur = { title: '', rows: [] };
            for (const node of select.children) {
                if (node.tagName === 'OPTGROUP') {
                    if (cur.rows.length) out.push(cur);
                    cur = { title: node.label, rows: [...node.children].map(optRow) }; out.push(cur); cur = { title: '', rows: [] };
                } else if (node.tagName === 'OPTION') cur.rows.push(optRow(node));
            }
            if (cur.rows.length) out.push(cur);
            return out;
        };
        function optRow(o) { return { id: o.value, name: o.textContent.trim(), line: o.dataset.line || '', icon: o.dataset.icon || '', badge: o.dataset.badge || '', disabled: o.disabled }; }
        pill.addEventListener('click', () => {
            open({
                anchor: pill, title: labelOf(), sections: sections(), multi: select.multiple, search: opts.search != null ? opts.search : 'auto',
                value: select.multiple ? [...select.selectedOptions].map((o) => o.value) : select.value,
                onPick: (pick) => {
                    if (select.multiple) { const ids = new Set((pick || []).map((r) => String(r.id))); [...select.options].forEach((o) => { o.selected = ids.has(o.value); }); }
                    else select.value = pick.id;
                    paintPill();
                    select.dispatchEvent(new Event('input', { bubbles: true }));
                    select.dispatchEvent(new Event('change', { bubbles: true }));
                },
            });
        });
        select.setAttribute('data-ov-native', '');
        select.tabIndex = -1;
        select.insertAdjacentElement('afterend', pill);
        select.addEventListener('change', paintPill);
        // A label for the select now opens the pill.
        if (select.id) doc.querySelectorAll(`label[for="${select.id}"]`).forEach((l) => l.addEventListener('click', (e) => { e.preventDefault(); pill.focus(); }));
        paintPill();
        select.__ovPicker = { pill, refresh: paintPill };
        return select.__ovPicker;
    }
    function enhanceAll(scope) { (scope || doc).querySelectorAll('select[data-ov-picker]').forEach((s) => enhance(s)); }

    root.OpenVibePicker = { open, enhance, enhanceAll, close: () => { if (current) current.close(); } };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => enhanceAll(doc), { once: true }); else enhanceAll(doc);
})(typeof window !== 'undefined' ? window : this);
