/*
 * openvibe-shared/ov-kinds.js — new kinds from a plain input (docs/forms.md, the owner's inputs plan of 2027-01-02).
 * ov-forms.js loads it, its look (ov-kinds.css) first, the first time a page has an input with a kind of its own:
 *
 *   <input name="price" data-ov="money" data-ov-currency="EUR" value="1234.5">
 *       shows "1.234,50 €" (or "€1,234.50": as the person's language writes it), grouped while it is typed
 *   <input name="length" data-ov="duration" value="90">   (data-ov-unit="min" by default, or "s" or "h")
 *       shows "1h 30m"; "1h 30", "1:30", "90 min" and "1.5h" are read as typed, ↑ and ↓ add and take a step
 *
 * The page's own input stays where it was and is typed into: no element is added and nothing on the page moves. What a
 * script reads and what the form sends stay a plain number (a dot, no grouping: input.value, valueAsNumber, FormData and
 * a plain submit); only the words the person sees are dressed. Setting input.value = "12.5" is drawn. min and max are
 * said as the field's own message. Without script it is the plain field with its plain number.
 * data-ov-native (on it or an ancestor) and <html data-ov-forms="off"> keep it as it is.
 *   OVKinds.enhance(root)   what ov-forms.js calls for new markup
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVKinds) return;
    const doc = root.document;
    const native = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
    const shown = (n) => native.get.call(n);
    const show = (n, t) => { if (shown(n) !== t) native.set.call(n, t); };
    const held = new WeakMap();   // input → its state
    // The person's language, as the browser gives it to Intl (the same as navigator.language, and what an override sets).
    const lang = () => new Intl.NumberFormat().resolvedOptions().locale || 'en';
    // "12.50" and "12." are 12.5 and 12 to a script.
    const tidy = (p) => (p.includes('.') ? p.replace(/0+$/, '').replace(/\.$/, '') : p);

    // ── Money: its sign and its grouping in the person's language, the number itself as typed ──
    function moneyOf(n) {
        const currency = (n.dataset.ovCurrency || '').toUpperCase();
        let nf;
        try { nf = new Intl.NumberFormat(lang(), currency ? { style: 'currency', currency } : { maximumFractionDigits: 20 }); } catch { nf = new Intl.NumberFormat('en'); }
        const mark = (type) => (nf.formatToParts(1234567.5).find((p) => p.type === type) || {}).value || '';
        const digits = currency ? nf.resolvedOptions().maximumFractionDigits : n.getAttribute('step') === 'any' ? 10 : Math.min(10, ((n.getAttribute('step') || '0.01').split('.')[1] || '').length);
        return { nf, digits, dec: mark('decimal') || '.', group: mark('group'), sign: mark('currency'), neg: +n.min < 0 };
    }
    /** The plain number in what the person typed or pasted: "1.234,5 €" is 1234.5 in German, "$1,234.5" in English. */
    function moneyPlain(k, text, paste) {
        let t = k.sign ? text.split(k.sign).join('') : text;
        const neg = k.neg && t.includes('-');
        t = t.replace(/[^\d.,]/g, '');
        // Pasted with both marks ("1.234,56"), the last is the decimal; typed, the first decimal mark is (a second one does nothing).
        let at = paste && /\./.test(t) && /,/.test(t) ? Math.max(t.lastIndexOf('.'), t.lastIndexOf(',')) : -1;
        if (at < 0) for (let i = 0; i < t.length; i++) if (t[i] === k.dec || (t[i] === '.' && k.group !== '.')) { at = i; break; }
        if (at < 0 && paste && /^\d+[.,]\d+$/.test(t) && t.length - t.search(/[.,]/) - 1 <= k.digits) at = t.search(/[.,]/);   // "12.50" pasted in German
        const int = (at < 0 ? t : t.slice(0, at)).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        const frac = at < 0 || !k.digits ? null : t.slice(at + 1).replace(/\D/g, '').slice(0, k.digits);
        if (!int && frac == null) return neg ? '-' : '';
        return (neg ? '-' : '') + (int || '0') + (frac == null ? '' : `.${frac}`);
    }
    /** The words for a plain number: grouped by the language, its sign where the language puts it. At rest the cents are all there. */
    function moneyWords(k, plain, typing) {
        const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(plain || '');
        if (!m || (!m[2] && m[3] == null)) return m && m[1] ? '-' : '';
        const frac = typing ? m[3] : k.digits ? (m[3] || '').padEnd(k.digits, '0') : null;
        const int = k.nf.formatToParts(BigInt(m[2] || '0')).filter((p) => p.type === 'integer' || p.type === 'group').map((p) => p.value).join('');
        return k.nf.formatToParts(m[1] ? -1n : 1n).map((p) => (p.type === 'integer' ? int + (frac == null ? '' : k.dec + frac)
            : p.type === 'decimal' || p.type === 'fraction' ? '' : p.value)).join('');
    }

    // ── A length: typed as people say it, kept in one unit ──
    const SECONDS = { s: 1, min: 60, h: 3600 };
    const WORDS = [[/^(d|days?|tage?n?|j|jours?)$/, 86400], [/^(h|hrs?|hours?|std|stunden?|heures?)$/, 3600], [/^(m|mins?|minut[eo]s?|minuten)$/, 60], [/^(s|secs?|seconds?|sek|sekunden|secondes?)$/, 1]];
    function durationPlain(n, text) {
        const unit = SECONDS[n.dataset.ovUnit] ? n.dataset.ovUnit : 'min';
        const t = text.trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
        if (!t) return '';
        let secs = 0, last = 0;
        const colon = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t);
        if (colon) secs = colon[3] != null ? colon[1] * 3600 + colon[2] * 60 + +colon[3] : unit === 's' ? colon[1] * 60 + +colon[2] : colon[1] * 3600 + colon[2] * 60;
        else {
            const rest = t.replace(/(\d+(?:\.\d+)?)\s*([a-zäöüé]*)\.?/g, (all, num, word) => {
                const by = word ? (WORDS.find(([re]) => re.test(word)) || [])[1] : last === 3600 ? 60 : last === 60 ? 1 : SECONDS[unit];
                if (!by) return all;
                secs += num * by; last = by;
                return ' ';
            });
            if (rest.replace(/[\s,+]|and|und|et/g, '')) return null;
        }
        return String(Math.round((secs / SECONDS[unit]) * 1000) / 1000);
    }
    function durationWords(n, plain) {
        if (plain === '' || !Number.isFinite(+plain)) return plain;
        const total = Math.round(+plain * (SECONDS[n.dataset.ovUnit] || 60));
        const d = { hours: Math.floor(total / 3600), minutes: Math.floor(total / 60) % 60, seconds: total % 60 };
        const unit = (u, v) => new Intl.NumberFormat(lang(), { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(v);
        if (!total) return unit(n.dataset.ovUnit === 's' ? 'second' : n.dataset.ovUnit === 'h' ? 'hour' : 'minute', 0);
        if (Intl.DurationFormat) return new Intl.DurationFormat(lang(), { style: 'narrow' }).format(d);
        return [['hour', d.hours], ['minute', d.minutes], ['second', d.seconds]].filter(([, v]) => v).map(([u, v]) => unit(u, v)).join(' ');
    }

    const KINDS = {
        money: {
            make: moneyOf,
            read: (st, text, e) => moneyPlain(st.k, text, e && e.inputType === 'insertFromPaste'),
            words: (st, plain, typing) => moneyWords(st.k, plain, typing),
            live: true, mode: (st) => (st.k.digits ? 'decimal' : 'numeric'),
        },
        duration: {
            make: () => null,
            read: (st, text) => durationPlain(st.n, text),
            words: (st, plain) => durationWords(st.n, plain),
            live: false, mode: () => 'text',
        },
    };

    // A number just typed keeps its place: the caret stands after as many digits as it did before the words were redrawn.
    function redraw(st, typing) {
        const n = st.n, before = shown(n), at = n.selectionStart == null ? before.length : n.selectionStart;
        const count = before.slice(0, at).replace(/\D/g, '').length, afterMark = st.k && /[.,]$/.test(before.slice(0, at));
        const words = st.kind.words(st, st.plain, typing);
        show(n, words); st.words = words;
        if (!typing || doc.activeElement !== n) return;
        let i = 0;
        for (let seen = 0; i < words.length && seen < count; i++) if (/\d/.test(words[i])) seen++;
        if (!count) i = Math.max(0, words.search(/\d/));
        if (afterMark && st.plain.includes('.') && count <= st.plain.split('.')[0].replace('-', '').length) i = words.indexOf(st.k.dec, Math.max(0, words.search(/\d/))) + 1 || i;
        try { n.setSelectionRange(i, i); } catch { /* */ }
    }
    function check(st) {
        const n = st.n, v = st.plain === '' || st.plain === '-' ? NaN : +st.plain;
        const say = (w, x) => `${w} ${st.kind.words(st, String(x), false)}`;
        const msg = st.plain !== '' && !Number.isFinite(v) && st.plain !== '-' ? 'Write it like 1h 30'
            : n.min !== '' && v < +n.min ? say('At least', n.min) : n.max !== '' && v > +n.max ? say('At most', n.max) : '';
        n.setCustomValidity(msg);
    }
    function attach(n) {
        const kind = KINDS[n.dataset.ov];
        if (!kind || held.has(n) || n.closest('[data-ov-native], .ov-native') || doc.documentElement.getAttribute('data-ov-forms') === 'off') return;
        const st = { n, kind, plain: '' };
        held.set(n, st);
        // A number field cannot hold "1.234,50 €": it becomes a text field of the same width, with the keyboard for numbers.
        if (n.type === 'number') {
            const w = n.offsetWidth;
            n.setAttribute('data-ov-type', 'number'); n.type = 'text';
            if (w && n.offsetWidth !== w) { n.style.boxSizing = 'border-box'; n.style.width = `${w}px`; }
        }
        st.k = kind.make(n);
        if (!n.hasAttribute('inputmode')) n.inputMode = kind.mode(st);
        if (!n.hasAttribute('autocomplete')) n.setAttribute('autocomplete', 'off');   // the browser's list would offer the words, not the number
        // A plain number is taken as it is (value="1234.5" is never read as German); anything else as if it were pasted.
        const take = (v) => {
            const t = v == null ? '' : String(v).trim();
            st.plain = /^-?\d*(\.\d*)?$/.test(t) ? t.replace(/^(-?)0+(?=\d)/, '$1') : (kind.read(st, t, { inputType: 'insertFromPaste' }) ?? 'x');
            check(st); redraw(st, false);
        };
        take(shown(n));
        try {
            Object.defineProperty(n, 'value', { configurable: true, get() { return st.plain === '-' || st.plain === 'x' ? '' : tidy(st.plain); }, set(v) { take(v); } });
            Object.defineProperty(n, 'valueAsNumber', { configurable: true, get() { return n.value === '' ? NaN : +n.value; }, set(v) { take(Number.isFinite(v) ? String(v) : ''); } });
        } catch { /* a frozen input keeps its own */ }
        n.addEventListener('input', (e) => {
            if (e.isComposing || shown(n) === st.words) return;   // a script said input after setting the value
            const p = kind.read(st, shown(n), e);
            st.plain = p == null ? 'x' : p;
            check(st);
            if (kind.live) redraw(st, true);
        });
        // A currency without cents (¥, ₩) takes no decimal mark: once redrawn away, the next digit would make it ten times more.
        n.addEventListener('beforeinput', (e) => { if (kind.live && !st.k.digits && /^[.,]$/.test(e.data || '') && e.data !== st.k.group) e.preventDefault(); });
        n.addEventListener('change', () => { if (st.plain !== 'x') redraw(st, false); });
        n.addEventListener('blur', () => { if (st.plain !== 'x') redraw(st, false); });
        // A press of Backspace just after a group mark takes the digit before it.
        n.addEventListener('keydown', (e) => {
            const at = n.selectionStart, t = shown(n);
            if (kind.live && e.key === 'Backspace' && at === n.selectionEnd && at > 1 && t[at - 1] !== st.k.dec && /\D/.test(t[at - 1]) && /\d/.test(t[at - 2])) n.setSelectionRange(at - 1, at - 1);
            if (!kind.live && /^Arrow(Up|Down)$/.test(e.key) && st.plain !== 'x' && !n.readOnly) {
                e.preventDefault();
                take(String(Math.max(0, Math.round(((+st.plain || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (+n.getAttribute('step') || 1)) * 1000) / 1000)));
                n.dispatchEvent(new root.Event('input', { bubbles: true })); n.dispatchEvent(new root.Event('change', { bubbles: true }));
            }
        });
        if (n.form) n.form.addEventListener('reset', () => setTimeout(() => take(n.getAttribute('value')), 0));
    }
    // What is sent is the plain number, by a plain submit as by new FormData(form).
    doc.addEventListener('formdata', (e) => {
        const f = e.target, fd = e.formData, swap = new Map();   // name → [words, number] of each field of ours, in order
        if (!f || !f.elements || !fd) return;
        for (const n of f.elements) if (held.has(n) && n.name && !n.disabled) (swap.get(n.name) || swap.set(n.name, []).get(n.name)).push([shown(n), n.value]);
        if (!swap.size) return;
        const all = [...fd.entries()];
        for (const k of new Set(all.map(([k]) => k))) fd.delete(k);
        for (const [k, v] of all) { const q = swap.get(k), i = q ? q.findIndex(([w]) => w === v) : -1; fd.append(k, i < 0 ? v : q.splice(i, 1)[0][1]); }
    }, true);

    function enhance(scope) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        if (base.matches && base.matches('input[data-ov]')) attach(base);
        for (const n of base.querySelectorAll('input[data-ov]')) attach(n);
    }
    root.OVKinds = { enhance, kinds: Object.keys(KINDS) };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => enhance(doc), { once: true });
    else enhance(doc);
})(typeof window !== 'undefined' ? window : undefined);
