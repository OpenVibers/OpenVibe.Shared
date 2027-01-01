/*!
 * ov-flow.js (openvibe-shared, 2027-01-01): the picture of where a stream goes and how much of a person's line it uses,
 * for Live's Restream tab, openre.stream, openvibe.link and the admin page (design: one system for every outside platform,
 * "Official nodes too, limits and the picture of it"). The owner: "configure the bandwidth limits and preview … easily
 * with nice visuals".
 *
 *   const flow = OVFlow.mount(host, data)   draws it; flow.update(data) redraws, flow.destroy() ends it
 *   OVFlow.plan(places, limit)              what would happen at a limit (pure): { fit, wait, used, over, words }
 *
 *   data: { source: { name, icon }, machine: { name, icon }, places: [{ id, name, icon, state, mbps, wants, why }],
 *           limit (Mbit/s, null = none), measured (the line's upload, Mbit/s), history ([Mbit/s …], oldest first) }
 *     icon    a connector id of ov-connectors.js ('twitch', 'kick' …) for a place: its mark and its colour; a glyph
 *             name for the source and the machine. The place with icon 'openvibe' is the OpenVibe feed: always first.
 *     state   live (sends) | retry | waits | off;  mbps what it uses now, wants what it needs to send, why its words
 *   Events on host (CustomEvent, detail): limit { limit, done } while dragging and at the end (also arrow keys and the
 *   number field); place { id } when a place is pressed; toggle { id, on } from a place's switch. Nothing is changed
 *   here and nothing is fetched: the page sends what it wants and calls update() with what is true.
 *
 * Drawn with SVG behind plain rows. A line is as thick as what it uses, moves while it sends (two steps a second,
 * never while the page is hidden or the picture is off screen; Calm slower, Off still), turns amber when it retries and
 * stops when off. From 8 places on, the ones that need a look come first and the rest are one group. A table says the
 * same for screen readers. The look is ov-flow.css beside this script.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-flow.css': '5bd3ac8bf0a9', 'ov-connectors.js': 'a73ab2d6acdc' };
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const beside = (file) => { const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF); return (at ? at[1] : '/shared/') + file + (CSS_REV[file] ? '?v=' + CSS_REV[file] : ''); };
    if (!root || root.OVFlow) return;

    const STATES = ['live', 'retry', 'waits', 'off'];
    const GROUP_AT = 8, SHOWN = 6, ROW = 52, SVGNS = 'http://www.w3.org/2000/svg';
    const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const fmt = (n) => String(Math.round(n * 10) / 10);
    const isFeed = (p) => p.icon === 'openvibe';
    const stateOf = (p) => (STATES.includes(p.state) ? p.state : 'off');
    const ordered = (places) => { const l = (places || []).filter((p) => p && p.id != null); return l.filter(isFeed).concat(l.filter((p) => !isFeed(p))); };
    function names(list) {
        const n = list.map((p) => String(p.name || p.id));
        if (n.length > 4) return `${n.slice(0, 3).join(', ')} and ${n.length - 3} more`;
        return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n.join('');
    }

    /** Places in the person's order, the OpenVibe feed first: the first ones that fit go, from the first that does not
     *  fit on every later one waits (the last in the order waits first). The feed goes even over the limit. */
    function plan(places, limit) {
        const cap = limit == null || limit === '' ? Infinity : Math.max(0, Number(limit) || 0);
        const fit = [], wait = [];
        let used = 0, full = false, feed = null;
        for (const p of ordered(places)) {
            if (stateOf(p) === 'off') continue;
            const need = num(p.wants != null ? p.wants : p.mbps);
            if (isFeed(p)) feed = p;
            if (isFeed(p) || (!full && used + need <= cap + 1e-9)) { fit.push(p); used += need; } else { full = true; wait.push(p); }
        }
        const others = fit.filter((p) => !isFeed(p)), parts = [];
        if (others.length) parts.push(`${names(others)} ${others.length === 1 ? 'fits' : 'fit'}`);
        else if (feed) parts.push(used > cap ? 'only the OpenVibe feed goes (over the limit)' : 'only the OpenVibe feed goes');
        if (wait.length) parts.push(`${names(wait)} ${wait.length === 1 ? 'waits' : 'wait'}`);
        if (!parts.length) parts.push('nothing to send');
        const head = cap === Infinity ? 'No limit' : `${fmt(cap)} Mbit/s`;
        return { fit: fit.map((p) => p.id), wait: wait.map((p) => p.id), used: Math.round(used * 10) / 10, over: used > cap + 1e-9, words: `${head}: ${parts.join(', ')}` };
    }

    function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; }
    function svg(tag, attrs) { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; }
    let wantConnectors = null;
    /** Marks and colours are ov-connectors.js's: loaded from beside this script once, then every picture redraws. */
    function connectors() {
        if (root.OVConnectors || wantConnectors || typeof document === 'undefined') return root.OVConnectors || null;
        wantConnectors = new Set();
        const sc = document.createElement('script'); sc.src = beside('ov-connectors.js'); sc.async = true;
        sc.onload = () => wantConnectors.forEach((f) => f());
        document.head.append(sc);
        return null;
    }
    function mark(icon, glyphOnly) {
        const m = el('span', 'ovfl-mark'), i = el('i'), C = root.OVConnectors;
        m.setAttribute('aria-hidden', 'true');
        const c = !glyphOnly && icon !== 'openvibe' && C ? C.get(icon) : null;
        if (c && c.brand) i.setAttribute('data-ov-brand', c.brand);
        else i.setAttribute('data-ov-icon', c ? c.glyph : (icon === 'openvibe' ? 'live' : icon || 'video'));
        i.setAttribute('data-ovfl-fb', String((c && c.name) || icon || '?').charAt(0).toUpperCase());
        m.append(i);
        return m;
    }
    const colour = (p) => (isFeed(p) || !root.OVConnectors || !root.OVConnectors.tint ? '' : root.OVConnectors.tint(p.icon));
    const width = (mbps) => Math.min(16, 3 + num(mbps) * 1.2);

    function mount(host, first) {
        const C = connectors();
        let data = {}, draft = null, open = false, still = false;
        const emit = (type, detail) => host.dispatchEvent(new CustomEvent(type, { detail }));
        const link = document.getElementById('ov-flow-css') || Object.assign(document.createElement('link'), { id: 'ov-flow-css', rel: 'stylesheet', href: beside('ov-flow.css') });
        if (!link.isConnected) document.head.append(link);
        host.classList.add('ovfl');
        const stage = el('div', 'ovfl-stage'), src = el('div', 'ovfl-node'), mac = el('div', 'ovfl-node ovfl-mac');
        const lineIn = svg('svg', { class: 'ovfl-in', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
        const lineOut = svg('svg', { class: 'ovfl-out', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
        const rows = el('ul', 'ovfl-rows'), more = el('ul', 'ovfl-rows ovfl-more');
        stage.append(src, lineIn, mac, lineOut, rows);
        const bar = el('div', 'ovfl-bar'), track = el('div', 'ovfl-track'), rail = el('span', 'ovfl-rail'), used = el('span', 'ovfl-used');
        const spark = svg('svg', { class: 'ovfl-spark', 'aria-hidden': 'true', preserveAspectRatio: 'none', viewBox: '0 0 100 20' });
        const range = el('input', 'ovfl-range'), field = el('input', 'ovfl-num'), unit = el('label', 'ovfl-unit');
        Object.assign(range, { type: 'range', min: '0', step: '0.5' }); range.setAttribute('aria-label', 'Upload at most, Mbit/s');
        Object.assign(field, { type: 'number', min: '0', step: '0.5', inputMode: 'decimal' }); field.setAttribute('aria-label', 'Upload at most, Mbit/s');
        track.append(spark, rail, used, range); unit.append(field, el('span', '', 'Mbit/s'));
        bar.append(el('span', 'ovfl-label', 'Upload at most'), track, unit);
        const words = el('p', 'ovfl-words'); words.setAttribute('aria-live', 'polite');
        const sr = el('div', 'ovfl-sr'), table = el('table');   // a table is never narrower than its words: its box hides it
        sr.append(table);
        host.replaceChildren(stage, bar, words, more, sr);

        function setLimit(v, done) {
            const limit = draft = Math.max(0, Math.round(Number(v) * 2) / 2 || 0);
            field.value = fmt(limit);   // the handle and the field always say the same
            // A finished limit is the picture's own until the sender's update() says otherwise: the next step starts from it.
            if (done) { data.limit = limit; draft = null; }
            draw();
            emit('limit', { limit, done });
        }
        range.addEventListener('input', () => setLimit(range.value, false));
        range.addEventListener('change', () => setLimit(range.value, true));
        field.addEventListener('change', () => { if (field.value !== '') setLimit(field.value, true); });

        function row(p, would) {
            const s = stateOf(p), li = el('li', `ovfl-row is-${s}${would ? ' is-would' : ''}`), btn = el('button', 'ovfl-place');
            btn.type = 'button'; li.dataset.id = String(p.id);
            const c = colour(p); if (c) li.style.setProperty('--ovfl-c', c);
            const txt = el('span', 'ovfl-txt');
            txt.append(el('span', 'ovfl-name', p.name || p.id), el('span', 'ovfl-rate', would ? (p.why || 'would wait') : s === 'retry' ? 'Retrying' : s === 'live' ? `${fmt(num(p.mbps))} Mbit/s` : (p.why || (s === 'off' ? 'Off' : 'Waits'))));
            btn.append(mark(p.icon), txt);
            btn.addEventListener('click', () => emit('place', { id: p.id }));
            const sw = el('button', 'ovfl-sw'); sw.type = 'button'; sw.setAttribute('role', 'switch');
            sw.setAttribute('aria-checked', String(s !== 'off')); sw.setAttribute('aria-label', `${p.name || p.id} on`);
            sw.append(el('span'));
            sw.addEventListener('click', () => emit('toggle', { id: p.id, on: s === 'off' }));
            li.append(btn, sw);
            return li;
        }
        function draw() {
            const list = ordered(data.places), limit = draft != null ? draft : data.limit;
            const p = plan(list, limit), waits = new Set(p.wait);
            const would = (x) => draft != null && waits.has(x.id) && stateOf(x) !== 'waits';
            src.replaceChildren(mark((data.source || {}).icon || 'video', true), el('span', 'ovfl-nm', (data.source || {}).name || 'Your stream'));
            const sending = list.filter((x) => ['live', 'retry'].includes(stateOf(x))).reduce((a, x) => a + num(x.mbps), 0);
            mac.replaceChildren(mark((data.machine || {}).icon || 'server', true), el('span', 'ovfl-nm', (data.machine || {}).name || 'OpenVibe'), el('span', 'ovfl-rate', `${fmt(sending)} Mbit/s`));
            // from 8 on: the feed, then the ones that need a look, then the rest in order; what is left is one group
            let shown = list, rest = [];
            if (list.length >= GROUP_AT) {
                const look = (x) => ['retry', 'waits'].includes(stateOf(x)) && !isFeed(x);
                const top = list.filter(isFeed).concat(list.filter(look), list.filter((x) => !isFeed(x) && !look(x)));
                shown = top.slice(0, SHOWN); rest = top.slice(SHOWN);
            }
            const items = shown.map((x) => row(x, would(x)));
            const lines = shown.map((x) => ({ s: would(x) ? 'waits' : stateOf(x), w: width(x.mbps), c: colour(x) }));
            if (rest.length) {
                const li = el('li', 'ovfl-row ovfl-group is-live'), g = el('button', 'ovfl-place');
                const mb = rest.reduce((a, x) => a + (['live', 'retry'].includes(stateOf(x)) ? num(x.mbps) : 0), 0), w = rest.filter(would).length;
                g.type = 'button'; g.setAttribute('aria-expanded', String(open)); li.dataset.id = '';
                const t = el('span', 'ovfl-txt'); t.append(el('span', 'ovfl-name', `${rest.length} more`), el('span', 'ovfl-rate', `${fmt(mb)} Mbit/s${w ? ` · ${w} would wait` : ''}`));
                g.append(el('span', 'ovfl-mark ovfl-count', `+${rest.length}`), t);
                g.addEventListener('click', () => { open = !open; draw(); });
                li.append(g); items.push(li); lines.push({ s: mb ? 'live' : 'off', w: width(mb), c: '' });
            }
            const had = document.activeElement, was = had && host.contains(had) && had.closest('.ovfl-row') ? [had.closest('.ovfl-row').dataset.id, had.className] : null;
            rows.replaceChildren(...items);
            more.hidden = !open || !rest.length;
            more.replaceChildren(...(open ? rest.map((x) => row(x, would(x))) : []));
            // the lines: rows are ROW px apart, centred in at least 96 px; the machine sits at the middle
            const H = Math.max(items.length * ROW, 96), mid = H / 2, top0 = (H - items.length * ROW) / 2;
            rows.style.height = `${H}px`;
            for (const s of [lineIn, lineOut]) { s.setAttribute('viewBox', `0 0 100 ${H}`); s.style.height = `${H}px`; }
            const path = (d, l, runs) => {
                const g = svg('g', { class: `ovfl-line is-${l.s}` });
                if (l.c) g.style.setProperty('--ovfl-c', l.c);
                g.append(svg('path', { d, 'stroke-width': l.s === 'live' || l.s === 'retry' ? l.w : 2, 'vector-effect': 'non-scaling-stroke' }));
                if (runs && (l.s === 'live' || l.s === 'retry')) g.append(svg('path', { d, class: 'ovfl-run', 'stroke-width': Math.max(3, l.w / 2), 'vector-effect': 'non-scaling-stroke' }));
                return g;
            };
            lineIn.replaceChildren(path(`M0 ${mid}H100`, { s: sending ? 'live' : 'off', w: width(sending), c: '' }, true));
            lineOut.replaceChildren(...lines.map((l, i) => { const y = top0 + i * ROW + ROW / 2; return path(`M0 ${mid}C50 ${mid} 50 ${y} 100 ${y}`, l, true); }));
            // the bar: what is in use, the line's measured upload, and the limit as the handle
            const max = Math.max(5, Math.ceil(Math.max(num(data.measured), num(data.limit), sending) * 1.1));
            range.max = String(max);
            if (draft == null) { range.value = String(limit == null ? max : num(limit)); if (document.activeElement !== field) field.value = limit == null ? '' : fmt(num(limit)); }
            track.style.setProperty('--ovfl-used', String(Math.min(1, sending / max)));
            track.style.setProperty('--ovfl-measured', String(data.measured ? Math.min(1, num(data.measured) / max) : 1));
            const h = (data.history || []).map(num).slice(-60);
            spark.replaceChildren(...(h.length > 1 ? [svg('polyline', { points: h.map((v, i) => `${(i / (h.length - 1)) * 100},${20 - Math.min(20, (v / max) * 20)}`).join(' '), 'vector-effect': 'non-scaling-stroke' })] : []));
            if (was) { const back = [...host.querySelectorAll('.ovfl-row')].find((r) => r.dataset.id === was[0]); const b = back && back.getElementsByClassName(was[1])[0]; if (b) b.focus({ preventScroll: true }); }
            words.textContent = p.words;
            const tr = (cells, th) => { const r = el('tr'); cells.forEach((c) => r.append(el(th ? 'th' : 'td', '', c))); return r; };
            table.replaceChildren(el('caption', '', p.words), tr(['Place', 'State', 'Mbit/s', 'Why'], true), ...list.map((x) => tr([x.name || x.id, would(x) ? 'would wait' : stateOf(x), fmt(num(x.mbps)), x.why || ''])));
        }
        // The beads move two steps a second from here, not by a CSS animation: Chrome restyles one of those every frame
        // even when it steps (177 restyles in 3 s, a fifth of a phone's main thread with 12 places). Nothing moves while
        // the page is hidden or the picture is off screen; Calm goes half as fast, Off holds them where they are.
        let timer = 0, step = 0;
        function tick() {
            timer = 0;
            if (still || document.hidden || !host.isConnected) return;
            const motion = document.documentElement.getAttribute('data-ov-motion');
            if (motion !== 'off') {
                step += 1;
                const o = String(-((step * 3.5) % 14));   // inherited by every bead: two writes a step, whatever the count
                lineIn.setAttribute('stroke-dashoffset', o); lineOut.setAttribute('stroke-dashoffset', o);
            }
            timer = setTimeout(tick, motion === 'reduced' ? 1000 : 500);
        }
        const pause = () => {
            host.toggleAttribute('data-ovfl-still', still || document.hidden);
            if (!still && !document.hidden && !timer) timer = setTimeout(tick, 500);
        };
        document.addEventListener('visibilitychange', pause);
        const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((e) => { still = !e[e.length - 1].isIntersecting; pause(); }) : null;
        if (io) io.observe(host);
        const redraw = () => draw();
        if (!C && wantConnectors) wantConnectors.add(redraw);
        const api = {
            update(next) { data = Object.assign({}, next || {}); draw(); return api; },
            destroy() { clearTimeout(timer); timer = 0; document.removeEventListener('visibilitychange', pause); if (io) io.disconnect(); if (wantConnectors) wantConnectors.delete(redraw); host.replaceChildren(); host.classList.remove('ovfl'); },
        };
        pause();
        return api.update(first);
    }

    root.OVFlow = { mount, plan, STATES };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
