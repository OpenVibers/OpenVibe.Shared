/**
 * openvibe-shared/ov-date.js — dates and times of our own (INPUTS_DATE, 2027-01-02; the owner: "a completely custom system
 * and design for inputs … across mobile and desktop in a seamless and smooth way"). The look is ov-date.css; ov-forms.js
 * loads both the first time a date, time, datetime-local or month input is drawn; docs/forms.md describes them.
 *
 * The input stays the browser's own element, where it was, and holds the value: value is ISO, valueAsDate, min, max,
 * step, required, the form and its label keep their meaning, and digits are typed into it as before. What changes:
 *   - the browser's picker button is kept in its place but unseen, and our glyph is drawn in the field's own ground;
 *   - a press on the glyph (a tap anywhere on a phone, Alt+↓ or F4) opens our panel: a menu under the field on a
 *     computer, the select's sheet from the bottom on a phone; a month you move by keys, arrows or a swipe, "Today",
 *     the times of a day as a list, and what min, max and step rule out dimmed;
 *   - words can be typed: a letter in the field, or the panel's box ("fri 8pm", "in 2 weeks", "31.12.", "morgen"),
 *     and pasted text is read the same way. OVDateWords.parse is that reading, a pure function (test/ov-date-words.test.js).
 * 12 or 24 hours and the first day of the week are the person's language's (the nearest lang attribute, else the browser's).
 * A choice fires input and change on the input, as the browser's own picker did. data-ov-native (on it or an ancestor) and
 * <html data-ov-forms="off"> keep the browser's own; so does a browser without the picker button's pseudo-element (Firefox).
 *
 *   OVDate.init(root)   every such input under root (ov-forms.js calls it, also for markup added later)
 *   OVDate.open(input)  open its panel
 */
(function (root) {
    'use strict';
    // ── Words: what a person may type, read with the month and day names Intl has for their language, and English ──
    const fold = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, "'").replace(/\.(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
    const pad = (n, l = 2) => String(n).padStart(l, '0');
    const ymd = (x) => `${pad(x.getFullYear(), 4)}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const known = new Map();
    function words(locale) {
        let lang = String(locale || 'en');
        try { lang = new Intl.Locale(lang).toString(); } catch { lang = 'en'; }
        if (known.has(lang)) return known.get(lang);
        const months = Array.from({ length: 12 }, () => new Set()), days = Array.from({ length: 7 }, () => new Set());
        const rel = new Map([['tod', 0], ['tmr', 1], ['tmrw', 1], ['tomorow', 1], ['yday', -1]]), am = new Set(['am', 'a']), pm = new Set(['pm', 'p']);
        for (const l of new Set([lang, 'en'])) {
            const f = (o) => new Intl.DateTimeFormat(l, Object.assign({ timeZone: 'UTC' }, o));
            for (let m = 0; m < 12; m++) for (const o of [{ month: 'long' }, { month: 'short' }, { month: 'long', day: 'numeric' }]) {
                const p = f(o).formatToParts(Date.UTC(2021, m, 15)).find((x) => x.type === 'month');
                if (p) months[m].add(fold(p.value));
            }
            for (let w = 0; w < 7; w++) for (const weekday of ['long', 'short']) days[w].add(fold(f({ weekday }).format(Date.UTC(2021, 0, 3 + w))));
            try { const r = new Intl.RelativeTimeFormat(l, { numeric: 'auto' }); for (let n = -2; n <= 2; n++) { const s = fold(r.format(n, 'day')); if (!/\d/.test(s)) rel.set(s, n); } } catch { /* no relative words */ }
            for (const [h, set] of [[9, am], [21, pm]]) { const p = f({ hour: 'numeric', hour12: true }).formatToParts(Date.UTC(2021, 0, 1, h)).find((x) => x.type === 'dayPeriod'); if (p) set.add(fold(p.value).replace(/[.\s]/g, '')); }
        }
        let first = 1;
        try { const loc = new Intl.Locale(lang), wi = (loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo) || {}; first = wi.firstDay ? wi.firstDay % 7 : 1; } catch { /* Monday */ }
        const order = new Intl.DateTimeFormat(lang).formatToParts(Date.UTC(2021, 11, 24)).map((p) => p.type[0]).filter((c) => 'dmy'.includes(c)).join('');
        const h12 = !!new Intl.DateTimeFormat(lang, { hour: 'numeric' }).resolvedOptions().hour12;
        const w = { lang, months, days, rel: [...rel].sort((a, b) => b[0].length - a[0].length), am, pm, first, order, h12 };
        known.set(lang, w);
        return w;
    }

    const UNIT = { d: 'd', day: 'd', days: 'd', w: 'w', wk: 'w', wks: 'w', week: 'w', weeks: 'w', mo: 'm', mos: 'm', month: 'm', months: 'm', y: 'y', yr: 'y', yrs: 'y', year: 'y', years: 'y' };
    const FILL = new Set(['on', 'at', 'the', 'of', 'next', 'this', 'coming', 'by', 'in', 'am', 'um', 'le', 'de', 'el', 'der', 'den', 'a']);
    function shift(x, n, u) {
        const d = new Date(x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes());
        if (u === 'd' || u === 'w') d.setDate(d.getDate() + n * (u === 'w' ? 7 : 1));
        else { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n * (u === 'y' ? 12 : 1)); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
        return d;
    }
    /**
     * What was typed, as the value an input of this kind holds, or '' when it says no date or time.
     *   parse('fri 8pm', { kind: 'datetime-local', now, locale: 'en' })  →  '2027-01-08T20:00'
     * o.kind: date | time | datetime-local | month; o.now: the moment to read "tomorrow" from; o.locale: the person's
     * language; o.after: a date a date without a year must not fall before (the input's min); o.time: the time a
     * datetime keeps when only a day is typed (else 12:00).
     */
    function parse(text, o = {}) {
        const kind = o.kind || 'date', W = words(o.locale), now = o.now ? new Date(o.now) : new Date();
        let t = ` ${fold(text).replace(/,/g, ' ').replace(/(^| )([ap])\.? ?m(?= |$)/g, '$1$2m')} `, day = null, hm = null;
        const cut = (re, f) => { const m = re.exec(t); if (!m) return false; const r = f(m); if (r !== false) t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); return r !== false; };
        const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const clock = (h, m, p) => { h = +h; m = +(m || 0); if (m > 59) return false; if (p && h <= 12) { if (h < 1) return false; h = h % 12 + (W.pm.has(p) ? 12 : 0); } else if (h > 23) return false; hm = [h, m]; return true; };
        const per = [...W.am, ...W.pm].sort((a, b) => b.length - a.length).map(esc).join('|');
        // A time: words, "in 2 hours", "20:30" / "8h30", "8pm" / "8.30 pm"; a time field also takes "8", "830" and "8.30".
        cut(/ (noon|midday) /, () => { hm = [12, 0]; });
        cut(/ midnight /, () => { hm = [0, 0]; });
        cut(/ now /, () => { hm = [now.getHours(), now.getMinutes()]; day = base; });
        cut(/ (?:in |\+)(\d+) ?(h|hrs?|hours?|m|mins?|minutes?) /, (m) => { const x = new Date(now.getTime() + m[1] * (m[2][0] === 'h' ? 3600e3 : 60e3)); hm = [x.getHours(), x.getMinutes()]; day = new Date(x.getFullYear(), x.getMonth(), x.getDate()); });
        cut(new RegExp(` (?:at |@ ?)?(\\d{1,2})(?:[:h](\\d{2})|h(?= ))(?: ?(${per}))?(?= )`), (m) => clock(m[1], m[2], m[3] && m[3].replace(/\./g, '')));
        cut(new RegExp(` (?:at |@ ?)?(\\d{1,2})(?:[.:](\\d{2}))? ?(${per})(?= )`), (m) => clock(m[1], m[2], m[3]));
        if (kind === 'time' && !hm) cut(/ (\d{1,2})(?:[.]?(\d{2}))? /, (m) => clock(m[1], m[2]));
        // A day: "today", "morgen", "in 2 weeks", "next month", "2027-12-31", "31.12.", "12/31" (as the language orders it).
        for (const [w, n] of W.rel) if (!day && cut(new RegExp(` ${esc(w)} `), () => { day = shift(base, n, 'd'); })) break;
        cut(/ (?:(in) |\+|(-))?(\d+) ?([a-z]+)( ago)? /, (m) => { const u = UNIT[m[4]]; if (!u || day) return false; day = shift(base, +m[3] * (m[2] || m[5] ? -1 : 1), u); });
        cut(/ (next|last) (week|month|year) /, (m) => { day = shift(base, m[1] === 'next' ? 1 : -1, m[2][0]); });
        let y = null, mo = null, d = null;
        cut(/ (\d{1,2})[./-](\d{4}) /, (m) => { mo = m[1] - 1; y = +m[2]; });
        if (mo == null) cut(/ (\d{1,4})([./-])(\d{1,2})(?:\2(\d{2,4})?)?\.? /, (m) => {
            const a = +m[1], b = +m[3], c = m[4] ? +m[4] : null;
            if (m[1].length === 4) { y = a; mo = b - 1; d = c; return; }
            [d, mo] = m[2] === '.' || W.order[0] === 'd' ? [a, b - 1] : [b, a - 1];
            if (c != null) y = c < 100 ? 2000 + c : c;
        });
        // The words left: month names, day names, a day's number and a year; anything else means it was not a date.
        let weekday = null;
        const name = (w, sets) => { for (const exact of [true, false]) for (let i = 0; i < sets.length; i++) for (const s of sets[i]) if (s === w || (!exact && w.length >= 3 && s.startsWith(w))) return i; return -1; };
        for (const w of t.split(' ').filter(Boolean)) {
            let k;
            if (/^\d{4}$/.test(w) && y == null) y = +w;
            else if ((k = /^(\d{1,2})(?:st|nd|rd|th|er|e|\.)?$/.exec(w)) && d == null) d = +k[1];
            else if (mo == null && (k = name(w, W.months)) >= 0) mo = k;
            else if (weekday == null && (k = name(w, W.days)) >= 0) weekday = k;
            else if (!FILL.has(w)) return '';
        }
        const yearSaid = y != null;
        if (mo != null) {
            if (d == null) { if (kind !== 'month') return ''; d = 1; }
            const yy = y != null ? y : now.getFullYear(), x = new Date(yy, mo, d);
            if (x.getMonth() !== mo || x.getDate() !== d) return '';
            if (!yearSaid && o.after && ymd(x).slice(0, kind === 'month' ? 7 : 10) < String(o.after).slice(0, kind === 'month' ? 7 : 10)) x.setFullYear(yy + 1);
            day = x;
        } else if (weekday != null) day = shift(base, ((weekday - base.getDay() + 7) % 7) || 7, 'd');
        else if (d != null && y == null) { day = new Date(base.getFullYear(), base.getMonth() + (d < base.getDate() ? 1 : 0), d); if (day.getDate() !== d) return ''; }   // "15": the next 15th
        else if (y != null) return '';
        if (kind === 'time') return hm ? `${pad(hm[0])}:${pad(hm[1])}` : '';
        if (kind === 'month') return day ? ymd(day).slice(0, 7) : '';
        if (kind === 'date') return day ? ymd(day) : '';
        if (!day && !hm) return '';
        const time = hm ? `${pad(hm[0])}:${pad(hm[1])}` : (o.time || '12:00');
        return `${ymd(day || base)}T${time}`;
    }
    const OVDateWords = { parse, words };
    if (typeof module === 'object' && module.exports) module.exports = OVDateWords;
    if (!root || !root.document || root.OVDate) return;
    root.OVDateWords = OVDateWords;

    // ── The field: the browser's own input, opened by our glyph, a tap, Alt+↓ or a letter ──
    const doc = root.document;
    const KINDS = { date: 'date', time: 'time', 'datetime-local': 'date and time', month: 'month' };
    const HINT = { date: 'Type: fri, in 2 weeks, 31.12.', time: 'Type: 8pm, 20:30, noon', 'datetime-local': 'Type: fri 8pm, tomorrow 9:30', month: 'Type: jan 2028, next month' };
    const OURS = !(root.CSS && root.CSS.supports) || root.CSS.supports('selector(::-webkit-calendar-picker-indicator)');
    const ARROW = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d > 0 ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'}"/></svg>`;
    const parts = () => (root.OVForms && root.OVForms.parts) || {};
    const phone = () => (parts().phone ? parts().phone() : !!(root.matchMedia && root.matchMedia('(max-width: 640px)').matches));
    const el = (tag, cls, attrs, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const k in attrs || {}) if (attrs[k] != null) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; return n; };
    const langOf = (n) => { const l = n.closest('[lang]'); return (l && l.lang) || (root.navigator && root.navigator.language) || 'en'; };
    const nameOf = (n) => { const l = n.labels && n.labels[0]; return ((l && l.textContent) || n.getAttribute('aria-label') || n.title || '').replace(/\s+/g, ' ').trim().slice(0, 60) || `Choose a ${KINDS[n.type]}`; };
    const at = (v) => { const [y, m, d, h, mi] = v.split(/[-T:]/).map(Number); return new Date(y, m - 1, d || 1, h || 0, mi || 0); };
    // A time reads as the language has it: 20:00 or 8:00 PM (and 09:30, never 9:30, beside 24-hour neighbours).
    const spell = (W, o, x) => new Intl.DateTimeFormat(W.lang, o.minute ? Object.assign({}, o, { hour: W.h12 ? 'numeric' : '2-digit' }) : o).format(x);
    const seen = new WeakSet(), probe = doc.createElement('input');
    let cur = null;

    /** Could the input hold v? The browser answers, by the input's own min, max and step (a datetime's days by their date). */
    function ok(n, v, kind) {
        kind = kind || n.type;
        const same = kind === n.type, cut = (s) => (s && !same ? s.slice(0, kind === 'date' ? 10 : 5) : s);
        probe.type = kind;
        for (const a of ['min', 'max', 'step', 'value']) { const x = same || a === 'min' || a === 'max' ? cut(n.getAttribute(a)) : null; if (x) probe.setAttribute(a, x); else probe.removeAttribute(a); }
        probe.value = v;
        const s = probe.validity;
        return probe.value === v && !s.rangeUnderflow && !s.rangeOverflow && !s.stepMismatch;
    }
    function put(n, v) {
        if (n.value === v) return;
        n.value = v;
        n.dispatchEvent(new root.Event('input', { bubbles: true }));
        n.dispatchEvent(new root.Event('change', { bubbles: true }));
    }
    const read = (n, text) => parse(text, { kind: n.type, locale: langOf(n), after: n.min, time: n.value.slice(11, 16) });
    const empty = (n) => { if (n.value) n.removeAttribute('data-ov-empty'); else n.setAttribute('data-ov-empty', ''); };
    /** On the glyph: the end of the field, where the browser's own button was. */
    function zone(n, e) {
        const r = n.getBoundingClientRect(), c = root.getComputedStyle(n), rtl = c.direction === 'rtl';
        const x = rtl ? e.clientX - r.left - parseFloat(c.borderLeftWidth) : r.right - parseFloat(c.borderRightWidth) - e.clientX;
        return x >= -1 && x <= parseFloat(rtl ? c.paddingLeft : c.paddingRight) + Math.max(28, parseFloat(c.fontSize) * 1.7);
    }

    function attach(n) {
        if (seen.has(n) || !KINDS[n.type] || !OURS || n.closest('[data-ov-native]') || doc.documentElement.getAttribute('data-ov-forms') === 'off') return;
        seen.add(n);
        n.setAttribute('data-ov-date', n.type);
        empty(n);
        // A script's value, valueAsDate or valueAsNumber is seen too: the field's words are quiet only while it is empty.
        for (const p of ['value', 'valueAsDate', 'valueAsNumber']) {
            const d = Object.getOwnPropertyDescriptor(n, p) || Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, p);   // a framework's own tracker stays in the chain
            try { Object.defineProperty(n, p, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); empty(this); } }); } catch { /* frozen */ }
        }
        for (const t of ['input', 'change', 'blur']) n.addEventListener(t, () => empty(n));
        // Digits typed into the field while its panel is open move the panel with them.
        n.addEventListener('input', () => { if (cur && cur.n === n && n.value && n.type !== 'time') { cur.focus = n.value.slice(0, n.type === 'month' ? 7 : 10); draw(cur); tell(cur); } });
        if (n.form) n.form.addEventListener('reset', () => setTimeout(() => empty(n), 0));
        n.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') n.toggleAttribute('data-ov-date-hot', zone(n, e)); });
        n.addEventListener('pointerleave', () => n.removeAttribute('data-ov-date-hot'));
        n.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'mouse' || e.button || !zone(n, e)) return;
            e.preventDefault();
            if (cur && cur.n === n) close(true); else open(n);
        });
        // A tap opens ours where the browser would open its own (and never puts the keyboard up); a scroll does not.
        let y0 = null;
        n.addEventListener('touchstart', (e) => { y0 = e.touches[0] ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
        n.addEventListener('touchend', (e) => {
            const t = e.changedTouches[0];
            if (!y0 || !t || !e.cancelable || Math.hypot(t.clientX - y0[0], t.clientY - y0[1]) > 10 || n.disabled || n.readOnly) return;
            e.preventDefault(); open(n, { touch: true });
        }, { passive: false });
        n.addEventListener('keydown', (e) => {
            if ((e.altKey && e.key === 'ArrowDown') || e.key === 'F4') { e.preventDefault(); open(n); }
            else if (e.key.length === 1 && /\p{L}/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); open(n, { typed: e.key }); }
        });
        n.addEventListener('paste', (e) => { const v = read(n, e.clipboardData ? e.clipboardData.getData('text') : ''); if (v) { e.preventDefault(); put(n, v); } });
    }

    // ── The panel ──
    function open(n, how = {}) {
        close(false);
        if (n.matches(':disabled') || n.readOnly || !seen.has(n)) return;
        const kind = n.type, W = words(langOf(n)), sheet = phone(), P = parts();
        const st = cur = { n, kind, W, sheet, touch: !!how.touch };
        // The month shown: the value's, else today's, else the nearest end of what can be chosen.
        const len = kind === 'month' ? 7 : 10, today = parse('today', { locale: 'en' }).slice(0, len);
        st.focus = kind === 'time' ? today : (n.value || (n.min && today < n.min.slice(0, len) ? n.min : n.max && today > n.max.slice(0, len) ? n.max : today)).slice(0, len);
        const wrap = st.wrap = el('div', `${sheet ? 'ov-sel-sheet' : 'ov-sel-pop'} ovd is-${kind}`, { role: 'dialog', 'aria-label': nameOf(n), 'aria-modal': sheet ? 'true' : null });
        if (sheet) {
            const head = el('div', 'ov-sel-sheet-head');
            head.append(el('span', 'ov-sel-grip', { 'aria-hidden': 'true' }), el('span', 'ov-sel-sheet-title', null, nameOf(n)));
            const done = el('button', 'ov-sel-done', { type: 'button' }, 'Done');
            done.addEventListener('click', () => close(true));
            head.appendChild(done);
            wrap.appendChild(head);
            if (P.drag) P.drag(head, wrap, () => close(true));
        }
        const type = st.type = el('input', 'ovd-type', { type: 'text', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: HINT[kind], 'aria-label': `Type a ${KINDS[kind]}` });
        const say = st.say = el('p', 'ovd-say', { 'aria-live': 'polite' });
        const body = st.body = el('div', 'ovd-body');
        const foot = el('div', 'ovd-foot');
        const now = el('button', 'ovd-now', { type: 'button' }, kind === 'time' || kind === 'datetime-local' ? 'Now' : kind === 'month' ? 'This month' : 'Today');
        now.addEventListener('click', () => { const v = parse('now', { kind, locale: 'en' }); if (ok(n, v)) { put(n, v); close(true); } else if (kind !== 'time') go(st, v.slice(0, len)); });
        foot.appendChild(now);
        if (!n.required) { const clear = el('button', 'ovd-clear', { type: 'button' }, 'Clear'); clear.addEventListener('click', () => { put(n, ''); close(true); }); foot.appendChild(clear); }
        wrap.append(type, say, body, foot);
        // The box's own input and change are ours: a page listening on its document hears only the field's.
        type.addEventListener('input', (e) => { e.stopPropagation(); tell(st); });
        type.addEventListener('change', (e) => e.stopPropagation());
        type.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); const v = read(n, type.value); if (v && ok(n, v)) { put(n, v); close(true); } }
            else if (e.key === 'ArrowDown') { e.preventDefault(); const f = body.querySelector('[tabindex="0"]'); if (f) f.focus(); }
        });
        wrap.addEventListener('keydown', (e) => keys(st, e));
        wrap.addEventListener('focusout', (e) => { if (cur === st && e.relatedTarget && !wrap.contains(e.relatedTarget) && e.relatedTarget !== n) close(false); });
        draw(st);
        tell(st);
        const raise = P.raise || ((x) => doc.body.appendChild(x));
        if (sheet) {
            st.scrim = el('div', 'ov-sel-scrim');
            st.scrim.addEventListener('click', () => close(true));
            raise(st.scrim, n);
            raise(wrap, n);
            doc.documentElement.classList.add('ov-sel-locked');
        } else { raise(wrap, n); if (P.under) P.under(n, wrap, true); }
        n.setAttribute('data-ov-date-open', '');
        // The focus moves now, so what is typed next lands in the box; the panel slides in on the next frame.
        const f = how.typed != null ? type : body.querySelector('[aria-selected="true"]') || body.querySelector('[tabindex="0"]');
        if (how.typed != null) { type.value = how.typed; tell(st); }
        if (f) f.focus({ preventScroll: true });
        centre(body.querySelector('.ovd-times [aria-selected="true"]') || body.querySelector('.ovd-times .is-near'));
        root.requestAnimationFrame(() => { wrap.classList.add('is-open'); if (st.scrim) st.scrim.classList.add('is-open'); });
    }

    /** What the box says: the typed words read back, or the value chosen. */
    function tell(st) {
        const { n, type, say, W, kind } = st, v = type.value.trim() ? read(n, type.value) : n.value;
        const fmt = kind === 'time' ? { hour: 'numeric', minute: '2-digit' } : kind === 'month' ? { month: 'long', year: 'numeric' } : Object.assign({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, kind === 'date' ? {} : { hour: 'numeric', minute: '2-digit' });
        const words = v ? spell(W, fmt, kind === 'time' ? at(`2000-01-01T${v}`) : at(v)) : '';
        say.classList.toggle('is-off', !!(v && !ok(n, v)));
        say.textContent = !type.value.trim() ? words || 'Nothing chosen' : !v ? 'Try “fri”, “in 2 weeks” or “31.12.”' : ok(n, v) ? `${words} · Enter` : `${words} can't be chosen here`;
        if (v && kind !== 'time' && type.value.trim()) { const f = v.slice(0, kind === 'month' ? 7 : 10); if (f.slice(0, 7) !== st.focus.slice(0, 7)) { st.focus = f; draw(st); } }
    }

    function draw(st) {
        const { n, kind, W, body } = st;
        body.textContent = '';
        const value = n.value, fmt = (o, x) => spell(W, o, x);
        if (kind !== 'time') {
            const view = at(st.focus), year = kind === 'month';
            const head = el('div', 'ovd-head');
            const title = el('span', 'ovd-title', { 'aria-live': 'polite' }, fmt(year ? { year: 'numeric' } : { month: 'long', year: 'numeric' }, view));
            const step = (d) => { const b = el('button', 'ovd-step', { type: 'button', 'aria-label': d > 0 ? (year ? 'Next year' : 'Next month') : (year ? 'Last year' : 'Last month') }); b.innerHTML = ARROW(d); b.addEventListener('click', () => go(st, plus(st.focus, d * (year ? 12 : 1), 'm'), true)); return b; };
            head.append(step(-1), title, step(1));
            const grid = el('div', `ovd-grid${year ? ' is-months' : ''}`, { role: 'grid', 'aria-label': title.textContent });
            const today = parse('today', { locale: 'en' }), chosen = value.slice(0, year ? 7 : 10);
            const cells = [];
            if (year) for (let m = 0; m < 12; m++) cells.push([`${st.focus.slice(0, 4)}-${pad(m + 1)}`, fmt({ month: 'short' }, new Date(view.getFullYear(), m, 1)), fmt({ month: 'long', year: 'numeric' }, new Date(view.getFullYear(), m, 1)), false]);
            else {
                const names = el('div', 'ovd-row ovd-days', { role: 'row' });
                for (let i = 0; i < 7; i++) { const x = new Date(2021, 0, 3 + (W.first + i) % 7); names.appendChild(el('span', 'ovd-wd', { role: 'columnheader', 'aria-label': fmt({ weekday: 'long' }, x) }, fmt({ weekday: 'short' }, x).replace(/\.$/, ''))); }
                grid.appendChild(names);
                const first = new Date(view.getFullYear(), view.getMonth(), 1), lead = (first.getDay() - W.first + 7) % 7;
                for (let i = 0; i < 42; i++) { const x = new Date(first.getFullYear(), first.getMonth(), 1 - lead + i); cells.push([ymd(x), String(x.getDate()), fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, x), x.getMonth() !== view.getMonth()]); }
            }
            const per = year ? 3 : 7;
            let row = null;
            cells.forEach(([v, label, full, out], i) => {
                if (i % per === 0) { row = el('div', 'ovd-row', { role: 'row' }); grid.appendChild(row); }
                const can = ok(n, v, year ? 'month' : 'date');
                const b = el('button', `ovd-cell${out ? ' is-out' : ''}${v === (year ? today.slice(0, 7) : today) ? ' is-today' : ''}`, { type: 'button', role: 'gridcell', 'data-v': v, 'aria-label': full, 'aria-selected': v === chosen ? 'true' : 'false', 'aria-disabled': can ? null : 'true', 'aria-current': v === (year ? today.slice(0, 7) : today) ? 'date' : null, tabindex: v === st.focus ? '0' : '-1' }, label);
                b.addEventListener('click', () => { if (can) pick(st, v); });
                row.appendChild(b);
            });
            // A swipe across the month turns it, on a phone as with the arrows.
            let x0 = null, x1 = null;
            grid.addEventListener('touchstart', (e) => { const t = e.touches[0]; x0 = t && e.touches.length === 1 ? [t.clientX, t.clientY] : null; x1 = x0; }, { passive: true });
            grid.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (x0 && t) x1 = [t.clientX, t.clientY]; }, { passive: true });
            grid.addEventListener('touchend', (e) => {
                const t = e.changedTouches[0]; if (!x0 || !t) return;
                const dx = (Math.abs(t.clientX - x0[0]) > Math.abs(x1[0] - x0[0]) ? t.clientX : x1[0]) - x0[0], dy = t.clientY - x0[1]; x0 = null;
                if (Math.abs(dx) > 48 && Math.abs(dy) < 40) { if (e.cancelable) e.preventDefault(); go(st, plus(st.focus, (dx < 0 ? 1 : -1) * (year ? 12 : 1), 'm'), true); }
            });
            const cal = el('div', 'ovd-cal');
            cal.append(head, grid);
            body.appendChild(cal);
        }
        if (kind === 'time' || kind === 'datetime-local') {
            const list = el('div', 'ovd-times', { role: 'listbox', 'aria-label': 'Time' });
            const s = Number(n.step) || 60, every = s >= 900 ? s / 60 : 1800 % s === 0 ? 30 : Math.max(1, Math.round(s / 60));
            const day = kind === 'time' ? '' : (value.slice(0, 10) || st.focus), chosen = value.slice(kind === 'time' ? 0 : 11, (kind === 'time' ? 0 : 11) + 5);
            const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
            let near = null;
            for (let m = 0; m < 1440; m += every) {
                const t = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, v = day ? `${day}T${t}` : t, can = ok(n, v);
                const b = el('button', 'ovd-time', { type: 'button', role: 'option', 'data-v': t, 'aria-selected': t === chosen ? 'true' : 'false', 'aria-disabled': can ? null : 'true', tabindex: '-1' }, fmt({ hour: 'numeric', minute: '2-digit' }, at(`2000-01-01T${t}`)));
                if (!near && can && m + every > nowMin) { near = b; b.classList.add('is-near'); }
                b.addEventListener('click', () => { if (can) { put(n, v); close(true); } });
                list.appendChild(b);
            }
            const f = list.querySelector('[aria-selected="true"]') || near || list.firstChild;
            if (f) f.tabIndex = 0;
            body.appendChild(list);
        }
    }
    /** A time in the middle of its list (a row on a phone), without moving the page. */
    function centre(b) {
        if (!b) return;
        const l = b.parentNode;
        l.scrollTop = b.offsetTop - l.offsetTop - (l.clientHeight - b.offsetHeight) / 2;
        l.scrollLeft = b.offsetLeft - l.offsetLeft - (l.clientWidth - b.offsetWidth) / 2;
    }
    const plus = (v, by, u) => { const x = shift(at(v), by, u); return v.length === 7 ? ymd(x).slice(0, 7) : ymd(x); };
    /** Move the focus to v (a day or a month), drawing its month when it is another. */
    function go(st, v, keep) {
        const other = v.slice(0, 7) !== st.focus.slice(0, 7) || (st.kind === 'month' && v.slice(0, 4) !== st.focus.slice(0, 4));
        st.focus = v;
        if (other) draw(st);
        const c = st.body.querySelector(`.ovd-cell[data-v="${v}"]`);
        st.body.querySelectorAll('.ovd-cell[tabindex="0"]').forEach((x) => { x.tabIndex = -1; });
        if (c) { c.tabIndex = 0; if (!keep || st.wrap.contains(doc.activeElement) && doc.activeElement.classList.contains('ovd-cell')) c.focus({ preventScroll: true }); }
    }
    function pick(st, v) {
        const { n, kind } = st;
        if (kind !== 'datetime-local') { put(n, v); close(true); return; }
        // A day of a datetime keeps its time (else the first that can be chosen from noon on), and the times are next.
        const keep = n.value.slice(11, 16) || '12:00';
        const times = [keep, ...Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`)];
        const t = times.find((x) => ok(n, `${v}T${x}`));
        if (t) put(n, `${v}T${t}`);
        st.focus = v; draw(st); tell(st);
        const s = st.body.querySelector('.ovd-times [aria-selected="true"]');
        centre(s);
        if (s && !st.sheet) s.focus({ preventScroll: true });
    }
    function keys(st, e) {
        const k = e.key, t = e.target, rtl = root.getComputedStyle(st.n).direction === 'rtl';
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
        if (t === st.type) return;
        if ((k === 'Enter' || k === ' ') && t.matches('.ovd-cell, .ovd-time')) { e.preventDefault(); t.click(); return; }
        if (t.classList.contains('ovd-time')) {
            const all = [...st.body.querySelectorAll('.ovd-time')], i = all.indexOf(t), j = k === 'ArrowDown' ? i + 1 : k === 'ArrowUp' ? i - 1 : k === 'Home' ? 0 : k === 'End' ? all.length - 1 : -2;
            if (j !== -2) { e.preventDefault(); const x = all[Math.max(0, Math.min(all.length - 1, j))]; all.forEach((b) => { b.tabIndex = -1; }); x.tabIndex = 0; x.focus(); x.scrollIntoView({ block: 'nearest' }); }
        } else if (t.classList.contains('ovd-cell')) {
            const month = st.kind === 'month', across = rtl ? -1 : 1;
            const by = { ArrowLeft: -across, ArrowRight: across, ArrowUp: month ? -3 : -7, ArrowDown: month ? 3 : 7 }[k];
            if (by) { e.preventDefault(); go(st, plus(st.focus, by, month ? 'm' : 'd')); return; }
            if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); go(st, plus(st.focus, (k === 'PageUp' ? -1 : 1) * (e.shiftKey || month ? 12 : 1), 'm')); return; }
            if ((k === 'Home' || k === 'End') && !month) { e.preventDefault(); const wd = (at(st.focus).getDay() - st.W.first + 7) % 7; go(st, plus(st.focus, k === 'Home' ? -wd : 6 - wd, 'd')); return; }
        }
        // Words typed on the month go to the box above it.
        if (k.length === 1 && /\S/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); st.type.value += k; st.type.focus(); tell(st); }
    }

    function close(refocus) {
        const st = cur;
        if (!st) return;
        cur = null;
        const { wrap, scrim, n } = st;
        n.removeAttribute('data-ov-date-open');
        doc.documentElement.classList.remove('ov-sel-locked');
        const drop = (x) => { if (!x) return; try { if (x.matches(':popover-open')) x.hidePopover(); } catch { /* not a popover */ } x.remove(); };
        wrap.classList.remove('is-open');
        if (scrim) scrim.classList.remove('is-open');
        if (st.sheet && doc.documentElement.getAttribute('data-ov-motion') !== 'off') setTimeout(() => { drop(wrap); drop(scrim); }, 220); else { drop(wrap); drop(scrim); }
        // Never the field's focus after a tap: on a phone it would put the browser's own wheel up.
        if (refocus && !st.touch) n.focus({ preventScroll: true });
    }
    doc.addEventListener('pointerdown', (e) => { if (cur && !cur.sheet && !cur.wrap.contains(e.target) && e.target !== cur.n) close(false); }, true);
    root.addEventListener('resize', () => { if (cur && !cur.sheet && parts().under) parts().under(cur.n, cur.wrap, true); if (cur && cur.sheet !== phone()) close(false); });
    doc.addEventListener('scroll', (e) => { if (cur && !cur.sheet && !cur.wrap.contains(e.target) && parts().under) parts().under(cur.n, cur.wrap, true); }, true);

    const SEL = 'input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"]';
    function init(scope) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        if (base.matches && base.matches(SEL)) attach(base);
        base.querySelectorAll(SEL).forEach(attach);
    }
    root.OVDate = { init, open: (n) => open(n), close: () => close(true) };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => init(doc), { once: true }); else init(doc);
})(typeof window !== 'undefined' ? window : undefined);
