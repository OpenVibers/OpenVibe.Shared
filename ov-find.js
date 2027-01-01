/* openvibe-shared/ov-find.js — OpenVibe Find in any page (plan-find-1221 step 7): the one find box and the one result
   card every site uses. The box takes a link, a few words or a photo; the card says what the thing is, each fact with
   the pages that say it and "Confirmed" or "Reported", every value when pages differ, and our own pages for it.
   The answer is OpenVibe.AI's POST /v1/find (openvibe-sdk/find). The card draws whatever facts it carries: a label and
   a type come from answer.fields (or the site's own fields), else from the field's name and its value, so shoes, deals,
   AI models and events need no code here.

   Off until a site mounts it, and only with its own endpoint: a same-site path whose server holds the key and calls
   Find. Nothing is kept in the browser. A new find, Stop, leaving the page or another account (or none) drops the
   answer on its way, so one person's answer never lands in front of the next.

   OVFind.mount(el, { endpoint: '/api/find', profile?, fields?: [{ name, label?, type? }], timeoutMs? })
       → { find({ text, image }), stop(), clear(), destroy() }, or null without a same-site endpoint
   <div data-ov-find data-endpoint="/api/find" data-profile="shoe_release"></div> mounts itself.
   OVFind.card(answer, { fields }) → the result as an element; OVFind.valueText(value, type) → "JPY 39,600"
   Amounts are written by the SDK's factText (ov-find-core.js, generated from openvibe-sdk/find and loaded from beside
   this file); OVFind.ready() → a promise of that core, settled before a mounted box draws its card. */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else if (root) {
        if (!root.OVFind) { root.OVFind = api; api.boot(); }
        if (!root.OpenVibeFind) { root.OpenVibeFind = api.OpenVibeFind; api.OpenVibeFind.boot(); }
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';
    const CSS_REV = { 'ov-find.css': '56c3828a94f0', 'ov-find-core.js': 'b57931b165a2', 'ov-mark.js': 'd4b3bbb4b144', 'surfaces.js': 'd5d813ba99e9' };
    const SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const PHOTO_MAX = 5 * 1024 * 1024;
    const STATUS = { confirmed: 'Confirmed', reported: 'Reported', disputed: 'Pages differ' };
    const SURE = { high: 'Sure', medium: 'Likely', low: 'Unsure' };
    const TYPES = ['text', 'code', 'number', 'money', 'date', 'url'];
    const AUTH = ['openvibe-auth-changed', 'openvibe-switch-account'];

    const str = (v, max = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
    const webUrl = (v) => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
    const hostOf = (href) => { try { return new URL(href).hostname.replace(/^www\./, ''); } catch { return ''; } };
    /** Only a path on the page's own site: the photo and the words go to the site's server, never anywhere else. */
    const ownPath = (p) => typeof p === 'string' && /^\/(?![/\\])[^\s]*$/.test(p);
    const fieldOf = (name, fields) => (Array.isArray(fields) ? fields.find((f) => f && f.name === name) : null) || {};

    function labelOf(name, fields) {
        const own = str(fieldOf(name, fields).label, 60);
        if (own) return own;
        const s = String(name || '').replace(/_/g, ' ').trim();
        return s ? s[0].toUpperCase() + s.slice(1) : '';
    }
    function typeOf(name, value, fields) {
        const t = fieldOf(name, fields).type;
        if (TYPES.includes(t)) return t;
        if (value && typeof value === 'object' && typeof value.amount === 'number') return 'money';
        if (typeof value === 'number') return 'number';
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return 'date';
        if (typeof value === 'string' && /^https?:\/\//i.test(value) && webUrl(value)) return 'url';
        return 'text';
    }
    /** The SDK's way to read an answer (openvibe-sdk/find), as the generated sibling ov-find-core.js: the one factText
        a page, a server, a bot and an e-mail write an amount with. Read when a value is drawn, so a core that arrives
        late is used from then on. */
    const core = () => (root && root.OVFindCore && typeof root.OVFindCore.factText === 'function' ? root.OVFindCore : null);
    /** A value as short text, by its type: "JPY 39,600", "Dec 23, 2026", "Dec 21, 2026, 10:00 UTC+9", "timberland.co.jp". */
    function valueText(value, type, locale = 'en') {
        if (value == null) return '';
        if (type === 'money' || type === 'number') {
            const amount = value && typeof value === 'object' ? value.amount : value;
            if (typeof amount !== 'number' || !Number.isFinite(amount)) return str(value);
            const cur = value && typeof value === 'object' && /^[A-Z]{3}$/.test(value.currency || '') ? value.currency : '';
            // Every decimal kept and never rounded (SDK factText); without the core, the amount as JavaScript writes it,
            // still exact, never a second formatter's guess.
            const c = core();
            if (c) return c.factText(cur ? { amount, currency: cur } : amount, locale);
            return cur ? `${cur} ${amount}` : String(amount);
        }
        if (type === 'date') {
            const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(String(value));
            if (!m) return str(value);
            // The day as written, in no time zone of this device's: 2026-12-23 is Dec 23 wherever it is read.
            const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(+m[1], +m[2] - 1, +m[3]));
            if (!m[4]) return day;
            const z = m[6] === 'Z' ? ' UTC' : m[6] ? ` UTC${m[6][0]}${+m[6].slice(1, 3)}${/[1-9]/.test(m[6].slice(-2)) ? ':' + m[6].slice(-2) : ''}` : '';
            return `${day}, ${m[4]}:${m[5]}${z}`;
        }
        if (type === 'url') return hostOf(webUrl(value)) || str(value);
        return value && typeof value === 'object' ? '' : str(value);
    }
    /** What the box sends: a link alone is { url }, other words { q }, a photo { image: { data_url } }; null with none. */
    function inputOf({ text = '', image = '' } = {}, profile) {
        const t = String(text || '').trim(), body = {};
        if (/^https?:\/\/\S+$/i.test(t) && webUrl(t)) body.url = t.slice(0, 2000);
        else if (t) body.q = t.slice(0, 500);
        if (typeof image === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(image)) body.image = { data_url: image };
        if (!body.url && !body.q && !body.image) return null;
        if (typeof profile === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(profile)) body.profile = profile;
        return body;
    }
    /** An answer this card can draw; anything else is a failure, never "nothing found". */
    const isAnswer = (a) => Boolean(a && typeof a === 'object' && Array.isArray(a.things) && a.things.every((t) => t && typeof t === 'object' && Array.isArray(t.facts)));

    // The card ---------------------------------------------------------------------------------------------------------
    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text) e.textContent = text;
        return e;
    }
    function link(href, text, cls) {
        const a = el('a', cls, text);
        a.href = href; a.target = '_blank'; a.rel = 'noopener nofollow ugc';
        return a;
    }
    function pages(nums, sources) {
        const box = el('span', 'ovfn-src');
        for (const n of Array.isArray(nums) ? nums.slice(0, 6) : []) {
            const s = Number.isInteger(n) && sources[n - 1], href = s && webUrl(s.url);
            if (!href) continue;
            const a = link(href, hostOf(href), 'ovfn-page');
            if (str(s.title)) a.title = str(s.title);
            box.appendChild(a);
        }
        return box;
    }
    function value(f, type, sources) {
        const line = el('div', 'ovfn-val');
        line.setAttribute('data-status', STATUS[f.status] ? f.status : 'reported');
        const text = valueText(f.value, type), href = type === 'url' && webUrl(f.value);
        const v = href ? link(href, text, 'ovfn-v') : el('span', 'ovfn-v', text);
        if (type === 'code') v.classList.add('ovfn-code');
        line.append(v, el('span', 'ovfn-st', STATUS[f.status] || STATUS.reported), pages(f.sources, sources));
        return text ? line : null;
    }
    function thingCard(t, sources, fields) {
        const card = el('article', 'ovfn-card');
        const head = el('header', 'ovfn-head');
        head.appendChild(el('h3', 'ovfn-name', str(t.name, 200)));
        const meta = [str(t.kind, 60).replace(/_/g, ' '), str(t.maker, 120), SURE[t.confidence] || ''].filter(Boolean).join(' · ');
        if (meta) head.appendChild(el('p', 'ovfn-meta', meta));
        card.appendChild(head);
        const rows = new Map();
        for (const f of t.facts) {
            if (!f || typeof f.field !== 'string') continue;
            if (!rows.has(f.field)) rows.set(f.field, []);
            rows.get(f.field).push(f);
        }
        const dl = el('dl', 'ovfn-facts');
        for (const [name, facts] of rows) {
            const row = el('div', 'ovfn-fact'), dd = el('dd');
            for (const f of facts) {
                const type = typeOf(name, f.value, fields), first = value(f, type, sources);
                if (first) dd.appendChild(first);
                // Pages that differ: every value they give, with its pages; the card never picks one.
                const others = (Array.isArray(f.others) ? f.others : []).map((o) => value(o, type, sources)).filter(Boolean);
                if (others.length) {
                    const alt = el('div', 'ovfn-alt');
                    alt.append(el('span', 'ovfn-alt-l', 'Other pages say'), ...others);
                    dd.appendChild(alt);
                }
            }
            if (!dd.childNodes.length) continue;
            row.append(el('dt', null, labelOf(name, fields)), dd);
            dl.appendChild(row);
        }
        if (dl.childNodes.length) card.appendChild(dl);
        const ours = (Array.isArray(t.matches) ? t.matches : []).filter((m) => m && /^https:/.test(webUrl(m.url))).slice(0, 6);
        if (ours.length) {
            const sec = el('section', 'ovfn-ours'), ul = el('ul');
            sec.appendChild(el('h4', null, 'On OpenVibe'));
            for (const m of ours) {
                const li = el('li'), a = link(webUrl(m.url), str(m.title, 140) || hostOf(m.url), 'ovfn-our');
                a.appendChild(el('small', null, str(m.site, 60) || hostOf(m.url)));
                li.appendChild(a); ul.appendChild(li);
            }
            sec.appendChild(ul); card.appendChild(sec);
        }
        return card;
    }
    function card(answer, { fields } = {}) {
        const out = el('div', 'ovfn-result');
        const sources = Array.isArray(answer.sources) ? answer.sources : [];
        const own = (Array.isArray(answer.fields) ? answer.fields : []).concat(Array.isArray(fields) ? fields : []);
        const things = answer.things.filter((t) => str(t.name));
        for (const t of things) out.appendChild(thingCard(t, sources, own));
        if (!things.length) out.appendChild(el('p', 'ovfn-none', 'Nothing recognised.'));
        const gaps = (Array.isArray(answer.gaps) ? answer.gaps : []).map((g) => str(g, 240)).filter(Boolean).slice(0, 6);
        if (gaps.length) {
            const ul = el('ul', 'ovfn-gaps');
            for (const g of gaps) ul.appendChild(el('li', null, g));
            out.appendChild(ul);
        }
        return out;
    }

    // The box ----------------------------------------------------------------------------------------------------------
    function sibling(file) {
        const at = /^(https?:\/\/[^?#]*\/)/.exec(SELF);
        return (at ? at[1] : '/shared/') + file + (CSS_REV[file] ? '?v=' + CSS_REV[file] : '');
    }
    function styles() {
        if (!document.getElementById('ov-find-css')) {
            const l = el('link'); l.id = 'ov-find-css'; l.rel = 'stylesheet'; l.href = sibling('ov-find.css');
            (document.head || document.documentElement).appendChild(l);
        }
    }
    /** The SDK core beside this file, once per page: settled with the core, or null when it failed or took longer than
        CORE_WAIT_MS (the card then writes each amount exactly as JavaScript does, and a core that lands later is used).
        A load that failed (a 404 during a deploy, a dropped connection) is not kept: the next card asks for it again. */
    const CORE_WAIT_MS = 4000;
    let coreLoading = null;
    function loadCore() {
        if (core()) return Promise.resolve(core());
        if (coreLoading) return coreLoading;
        if (typeof document === 'undefined' || !document.createElement) return Promise.resolve(null);
        const loading = new Promise((ok) => {
            const s = el('script'); s.id = 'ov-find-core'; s.src = sibling('ov-find-core.js'); s.async = true;
            const done = () => { clearTimeout(wait); ok(core()); };
            const wait = setTimeout(done, CORE_WAIT_MS);
            s.onload = done;
            s.onerror = () => { s.remove(); if (coreLoading === loading) coreLoading = null; done(); };
            (document.head || document.documentElement).appendChild(s);
        });
        coreLoading = loading;
        return loading;
    }
    function assets() {
        styles();
        loadCore();
        if (!root.OVMark && !document.getElementById('ov-find-mark')) {
            const s = el('script'); s.id = 'ov-find-mark'; s.src = sibling('ov-mark.js');
            (document.head || document.documentElement).appendChild(s);
        }
    }
    function failText(status) {
        if (status === 401 || status === 403) return 'Sign in to use Find.';
        if (status === 429) return 'Too many finds just now. Try again in a minute.';
        return 'Find did not answer. Try again.';
    }

    function mount(host, opts = {}) {
        if (!host || !ownPath(opts.endpoint)) return null;
        if (host.__ovFind) return host.__ovFind;
        assets();
        const timeoutMs = Math.max(5000, Math.min(180000, Number(opts.timeoutMs) || 60000));
        host.classList.add('ovfn');
        const form = el('form', 'ovfn-box');
        form.setAttribute('role', 'search');
        const q = el('input', 'ovfn-q');
        Object.assign(q, { type: 'search', name: 'q', maxLength: 2000, autocomplete: 'off', placeholder: 'Paste a link or type a few words' });
        q.setAttribute('aria-label', 'Find'); q.setAttribute('enterkeyhint', 'search');
        const file = el('input');
        Object.assign(file, { type: 'file', accept: 'image/*', hidden: true });
        const photo = el('button', 'ovfn-btn ovfn-photo', 'Photo'); photo.type = 'button';
        const go = el('button', 'ovfn-btn ovfn-go', 'Find'); go.type = 'submit';
        form.append(q, photo, file, go);
        const picked = el('div', 'ovfn-picked'); picked.hidden = true;
        const pickedName = el('span'), unpick = el('button', 'ovfn-btn ovfn-unpick', 'Remove'); unpick.type = 'button';
        picked.append(pickedName, unpick);
        const out = el('div', 'ovfn-out');
        out.setAttribute('aria-live', 'polite');
        host.replaceChildren(form, picked, out);

        // Who is signed in now: the navbar may have said so before this box was mounted, and its next word (a token
        // refresh that found no session, or another account) must be heard as a change, not taken as the first word.
        const idOf = (u) => (u ? String(u.id || u.subject_id || u.sub || u.username || '') : '');
        const nav = root.OpenVibeNavbar && root.OpenVibeNavbar.session;
        let run = 0, ctrl = null, timer = 0, image = '', reading = 0, last = null, who = nav && nav.user ? idOf(nav.user) : undefined;
        const say = (cls, text) => { const p = el('p', cls, text); out.replaceChildren(p); return p; };
        function settle() { clearTimeout(timer); timer = 0; ctrl = null; host.removeAttribute('aria-busy'); go.removeAttribute('aria-disabled'); }
        function stop() { run++; if (ctrl) ctrl.abort(); settle(); out.replaceChildren(); }
        function unsetPhoto() { reading++; image = ''; file.value = ''; picked.hidden = true; }
        function clear() { stop(); unsetPhoto(); q.value = ''; last = null; }
        function failed(text, again) {
            const p = say('ovfn-fail', text);
            if (again) { const b = el('button', 'ovfn-btn', 'Try again'); b.type = 'button'; b.onclick = () => send(again); p.appendChild(b); }
        }
        async function send(body) {
            if (ctrl || !body) return;   // one find at a time: a second press or Enter sends nothing more
            const mine = ++run, c = new AbortController();
            ctrl = c; last = body;
            host.setAttribute('aria-busy', 'true'); go.setAttribute('aria-disabled', 'true');
            const wait = el('div', 'ovfn-wait'), mark = el('span', 'ov-mark');
            mark.setAttribute('data-size', '40'); mark.setAttribute('data-state', 'busy'); mark.setAttribute('aria-hidden', 'true');
            const halt = el('button', 'ovfn-btn', 'Stop'); halt.type = 'button'; halt.onclick = stop;
            wait.append(mark, el('span', null, 'Looking it up…'), halt);
            out.replaceChildren(wait);
            if (root.OVMark) root.OVMark.mount(wait);
            let late = false;
            const limit = setTimeout(() => { late = true; c.abort(); }, timeoutMs);
            timer = limit;
            let res = null, answer = null;
            try {
                res = await fetch(opts.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
                    body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', signal: c.signal });
                answer = res.ok ? await res.json().catch(() => null) : null;
            } catch { /* aborted or offline: said below */ }
            clearTimeout(limit);         // this request's own limit (the core has its own), never a newer find's
            if (res && res.ok && isAnswer(answer)) await loadCore();
            if (mine !== run) return;    // stopped, cleared, another account, or the page left: this answer is not shown
            settle();
            if (late) return failed('It took too long. Try again.', body);
            if (!res) return failed('Could not reach Find. Check your connection.', body);
            if (!res.ok) return failed(failText(res.status), res.status === 401 || res.status === 403 ? null : body);
            if (!isAnswer(answer)) return failed('Find sent an answer this page cannot read.', body);
            out.replaceChildren(card(answer, { fields: opts.fields }));
        }
        function find({ text, image: img } = {}) { return send(inputOf({ text, image: img }, opts.profile)); }

        form.addEventListener('submit', (e) => { e.preventDefault(); find({ text: q.value, image }); });
        photo.addEventListener('click', () => file.click());
        unpick.addEventListener('click', unsetPhoto);
        file.addEventListener('change', () => {
            const f = file.files && file.files[0], mine = ++reading;
            image = '';
            if (!f) { picked.hidden = true; return; }
            if (!/^image\//.test(f.type) || f.size > PHOTO_MAX) { unsetPhoto(); say('ovfn-fail', 'Pick a photo of 5 MB or less.'); return; }
            const r = new FileReader();
            r.onload = () => { if (mine !== reading) return; image = String(r.result || ''); pickedName.textContent = str(f.name, 60) || 'Photo'; picked.hidden = false; };
            r.readAsDataURL(f);
        });
        // Another account, or none: nothing of the last person's stays on the page or arrives later.
        const swap = () => clear();
        const authed = (e) => {
            const id = idOf(e && e.detail && e.detail.user);
            if (who !== undefined && who !== id) clear();
            who = id;
        };
        const left = () => stop();
        for (const t of AUTH) { document.addEventListener(t, swap); root.addEventListener(t, swap); }
        document.addEventListener('openvibe-navbar-auth', authed);
        root.addEventListener('pagehide', left);
        const api = { find, stop, clear, retry: () => send(last),
            destroy() {
                clear();
                for (const t of AUTH) { document.removeEventListener(t, swap); root.removeEventListener(t, swap); }
                document.removeEventListener('openvibe-navbar-auth', authed);
                root.removeEventListener('pagehide', left);
                host.replaceChildren(); host.classList.remove('ovfn'); delete host.__ovFind;
            } };
        host.__ovFind = api;
        return api;
    }
    function boot() {
        if (typeof document === 'undefined') return;
        const all = () => document.querySelectorAll('[data-ov-find][data-endpoint]').forEach((n) => mount(n, { endpoint: n.getAttribute('data-endpoint'), profile: n.getAttribute('data-profile') || undefined }));
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
    }
    // The list-filter component is deliberately separate from OVFind (AI link/photo/result cards above).
    // Its server form, address codec and controller all use the same descriptor. No network call, key or
    // result store belongs to this component; a consumer supplies onChange or leaves the GET form to navigate.
    const OpenVibeFind = (() => {
        const kinds = ['text', 'choice', 'many', 'range', 'max', 'min', 'switch', 'sort', 'date'];
        const numeric = ['range', 'max', 'min'];
        const validName = (v) => typeof v === 'string' && /^[a-z][a-z0-9_-]*$/i.test(v) && !['constructor', 'prototype', '__proto__'].includes(v);
        const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const paramNames = (f) => f.kind === 'range' ? [f.minName || f.id + '_min', f.maxName || f.id + '_max'] : [f.id];
        const queryName = (o) => validName(o.queryName) ? o.queryName : 'q';
        function fields(o = {}) {
            const used = new Set([queryName(o)]);
            const out = [];
            for (const raw of Array.isArray(o.fields) ? o.fields : []) {
                if (!raw || !validName(raw.id) || !kinds.includes(raw.kind)) continue;
                const f = { ...raw, label: String(raw.label || raw.id), group: String(raw.group || 'Filters') };
                const names = paramNames(f);
                if (used.has(f.id) || new Set(names).size !== names.length || names.some((n) => !validName(n) || used.has(n))) continue;
                used.add(f.id); names.forEach((n) => used.add(n));
                if (numeric.includes(f.kind)) {
                    f.min = Number.isFinite(f.min) ? f.min : 0;
                    f.max = Number.isFinite(f.max) && f.max > f.min ? f.max : f.min + 100;
                    f.step = Number.isFinite(f.step) && f.step > 0 ? f.step : (f.max - f.min) <= 10 ? .1 : 1;
                }
                const seen = new Set();
                f.options = (Array.isArray(f.options) ? f.options : []).map((a) => typeof a === 'string' ? { value: a, label: a } : a)
                    .filter((a) => a && typeof a.value === 'string' && a.value && !a.value.includes(',') && !seen.has(a.value) && seen.add(a.value))
                    .map((a) => ({ ...a, label: String(a.label || a.value) }));
                out.push(f);
            }
            return out;
        }
        const choice = (f, v) => typeof v === 'string' && f.options.some((a) => a.value === v);
        const words = (v) => typeof v === 'string' ? v.trim().slice(0, 2000) : '';
        function number(f, v) {
            if (typeof v !== 'number' || !Number.isFinite(v) || v < f.min || v > f.max) return undefined;
            const steps = (v - f.min) / f.step;
            return Math.abs(steps - Math.round(steps)) < 1e-7 ? v : undefined;
        }
        function date(v) {
            if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000-')) return false;
            const d = new Date(v + 'T00:00:00Z');
            return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
        }
        function cleanField(f, v) {
            if (f.kind === 'text') return words(v) || undefined;
            if (f.kind === 'date') return date(v) ? v : undefined;
            if (f.kind === 'switch') return v === true ? true : undefined;
            if (f.kind === 'many') {
                const selected = Array.isArray(v) ? [...new Set(v.filter((a) => choice(f, a)))] : [];
                return selected.length ? selected : undefined;
            }
            if (f.kind === 'choice' || f.kind === 'sort') return choice(f, v) ? v : undefined;
            if (f.kind === 'range') {
                if (!v || typeof v !== 'object') return undefined;
                const min = number(f, v.min), max = number(f, v.max);
                if (min != null && max != null && max < min) return undefined;
                return min != null || max != null ? { ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) } : undefined;
            }
            return number(f, v);
        }
        function normalize(opts = {}, raw = {}) {
            const out = {}, q = queryName(opts);
            raw = raw && typeof raw === 'object' ? raw : {};
            const text = words(raw[q]); if (text) out[q] = text;
            for (const f of fields(opts)) {
                const v = cleanField(f, raw[f.id]); if (v !== undefined) out[f.id] = v;
            }
            return out;
        }
        function fromNumber(v) {
            return typeof v === 'string' && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(v) ? Number(v) : undefined;
        }
        function read(opts = {}, address = '') {
            const p = new URLSearchParams(address), raw = { [queryName(opts)]: p.get(queryName(opts)) };
            for (const f of fields(opts)) {
                const [a, b] = paramNames(f), v = p.get(a);
                raw[f.id] = f.kind === 'range' ? { min: fromNumber(v), max: fromNumber(p.get(b)) }
                    : f.kind === 'many' ? p.getAll(a).flatMap((s) => s.split(','))
                    : numeric.includes(f.kind) ? fromNumber(v)
                    : f.kind === 'switch' ? v === '1' || v === 'true' : v;
            }
            return normalize(opts, raw);
        }
        function write(opts = {}, values, address = '') {
            const p = new URLSearchParams(address), clean = normalize(opts, values), q = queryName(opts);
            p.delete(q); if (clean[q]) p.set(q, clean[q]);
            for (const f of fields(opts)) {
                const [a, b] = paramNames(f); p.delete(a); if (b) p.delete(b);
                const v = clean[f.id]; if (v === undefined) continue;
                if (f.kind === 'range') { if (v.min != null) p.set(a, v.min); if (v.max != null) p.set(b, v.max); }
                else p.set(a, f.kind === 'many' ? v.join(',') : f.kind === 'switch' ? '1' : v);
            }
            return p;
        }
        // Real form from the same descriptor for server markup. No script, no hidden fake query values.
        function form(opts = {}) {
            const values = normalize(opts, opts.values), q = queryName(opts);
            const desc = JSON.stringify({ ...opts, values });
            const optionHtml = (f, v, many) => (many ? '' : '<option value="">Any</option>') + f.options.map((a) =>
                '<option value="' + esc(a.value) + '"' + ((many ? (v || []).includes(a.value) : v === a.value) ? ' selected' : '') + '>' + esc(a.label) + '</option>').join('');
            const input = (name, type, v, attr = '') => '<input' + (['checkbox', 'hidden'].includes(type) ? '' : ' class="ov-find-native-field"') + ' type="' + type + '" name="' + esc(name) + '" value="' + esc(v) + '"' + attr + '>';
            const groups = fields(opts).map((f) => {
                const v = values[f.id], [a, b] = paramNames(f);
                const limits = ' min="' + f.min + '" max="' + f.max + '" step="' + f.step + '"';
                let html;
                if (f.kind === 'range') html = '<fieldset><legend>' + esc(f.label) + '</legend><label>From ' + input(a, 'number', v && v.min, limits) + '</label><label>To ' + input(b, 'number', v && v.max, limits) + '</label></fieldset>';
                else if (['choice', 'many', 'sort'].includes(f.kind)) html = '<label>' + esc(f.label) + '<select class="ov-find-native-field" name="' + esc(a) + '"' + (f.kind === 'many' ? ' multiple' : '') + '>' + optionHtml(f, v, f.kind === 'many') + '</select></label>';
                else if (f.kind === 'switch') html = '<label>' + input(a, 'checkbox', '1', v === true ? ' checked' : '') + esc(f.label) + '</label>';
                else html = '<label>' + esc(f.label) + input(a, numeric.includes(f.kind) ? 'number' : f.kind === 'date' ? 'date' : 'text', v, numeric.includes(f.kind) ? limits : '') + '</label>';
                return html + (f.hint ? '<small>' + esc(f.hint) + '</small>' : '');
            }).join('');
            // Unrelated query parameters can be carried explicitly by a consumer for its native GET route.
            const owned = new Set([q, ...fields(opts).flatMap(paramNames)]);
            const hidden = Object.entries(opts.params || {}).filter(([n]) => validName(n) && !owned.has(n))
                .flatMap(([n, v]) => (Array.isArray(v) ? v : [v]).map((a) => input(n, 'hidden', a))).join('');
            return '<form method="get" action="' + esc(ownPath(opts.action) ? opts.action : '') + '" class="ov-find-native" data-ov-find="' + esc(desc) + '" role="search" aria-label="' + esc(opts.label || 'Search and filter') + '">' +
                hidden + '<label>' + esc(opts.label || 'Search') + input(q, 'search', values[q], ' data-ov-trending="off" placeholder="' + esc(opts.placeholder || 'Search') + '"') + '</label>' +
                '<details open><summary>Filters</summary>' + groups + '</details><button type="submit">Search</button></form>';
        }
        const glyph = (name) => {
            const i = el('i', 'ov-find-glyph'); if (name) i.setAttribute('data-ov-icon', name); i.setAttribute('aria-hidden', 'true'); return i;
        };
        function button(text, cls, icon) {
            const b = el('button', cls ? cls + ' ov-find-btn' : 'ov-find-btn'); b.type = 'button';
            if (icon) b.appendChild(glyph(icon)); b.appendChild(el('span', '', text)); return b;
        }
        const labelOfOption = (f, v) => (f.options.find((o) => o.value === v) || {}).label || v;
        const unit = (f, v) => f.unit === '$' ? '$' + v : String(v) + (f.unit ? ' ' + f.unit : '');
        function summary(f, v) {
            if (v === undefined) return f.label;
            if (f.kind === 'range') return v.min == null ? 'Under ' + unit(f, v.max) : v.max == null ? 'From ' + unit(f, v.min) : unit(f, v.min) + '–' + unit(f, v.max);
            if (f.kind === 'max' || f.kind === 'min') return (f.kind === 'max' ? 'Under ' : 'From ') + unit(f, v);
            if (f.kind === 'many') return v.map((a) => labelOfOption(f, a)).join(', ');
            if (f.kind === 'choice' || f.kind === 'sort') return labelOfOption(f, v);
            return f.kind === 'switch' ? f.label : String(v);
        }
        let next = 0, active = null, layerLoad;
        const anonymousBars = new Map(), runtimeOptions = new WeakMap();
        function layers() {
            if (root.OVSurfaces) return Promise.resolve(root.OVSurfaces);
            if (!layerLoad) layerLoad = new Promise((resolve) => {
                const s = el('script'); s.src = sibling('surfaces.js'); s.async = true;
                s.onload = () => resolve(root.OVSurfaces); s.onerror = () => { layerLoad = null; s.remove(); resolve(null); };
                (document.head || document.documentElement).appendChild(s);
            });
            return layerLoad;
        }
        function config(node) {
            try { const o = JSON.parse(node.getAttribute('data-ov-find') || 'null'); return o && Array.isArray(o.fields) ? o : null; }
            catch { return null; }
        }
        function mount(host, description = {}) {
            if (!host || host.__ovFind) return null;
            if (host.__ovFilter) { runtimeOptions.get(host)?.(description); return host.__ovFilter; }
            const opts = { ...(config(host) || {}), ...description }, ff = fields(opts), qName = queryName(opts);
            if (!Array.isArray(opts.fields)) return null;
            const asForm = host.tagName === 'FORM', box = asForm ? host : el('form');
            const url = new URL(root.location.href), action = new URL(opts.action || (asForm && host.getAttribute('action')) || url.pathname, url);
            // The descriptor is a same-page filter; no form destination is silently redirected to another origin.
            if (action.origin !== url.origin || !/^https?:$/.test(action.protocol)) return null;
            const prefix = 'ov-find-' + (++next), owned = new Set([qName, ...ff.flatMap(paramNames)]);
            const samePath = action.pathname === url.pathname;
            let history = opts.history !== false && samePath;
            const supplied = normalize(opts, opts.values);
            let values = history && [...url.searchParams.keys()].some((k) => owned.has(k)) ? read(opts, url.searchParams) : supplied;
            let committed = JSON.stringify(values), timer = 0, generation = 0, suggestionsRun = 0, panelRun = 0, destroyed = false;
            let count = Number.isSafeInteger(opts.count) && opts.count >= 0 ? opts.count : null;
            let committedCount = count, dispatching = null;
            let managed = null, opener = null, panelField = null;
            const baseKey = 'ov-find.views:' + (opts.storageKey || action.pathname + ':' + (host.id || ff.map(f => f.id).join(',')));
            // Keep the original key for the first anonymous bar (and its pre-upgrade views).
            // Other anonymous bars with the same field signature get independent slots.
            const anonymous = !opts.storageKey && !host.id;
            const slots = anonymous && (anonymousBars.get(baseKey) || new Set());
            let slot = 0;
            if (slots) { while (slots.has(slot)) slot++; slots.add(slot); anonymousBars.set(baseKey, slots); }
            const keepKey = slot ? 'ov-find.views.bar:' + JSON.stringify([baseKey, slot]) : baseKey;
            const originals = Array.isArray(opts.views) ? opts.views.filter((v) => v && words(v.label)).map((v) => ({ label: words(v.label), icon: v.icon, values: normalize(opts, v.values) })) : [];
            let kept = [], redrawSaved = null;
            function readKept() {
                const list = JSON.parse(root.localStorage.getItem(keepKey) || '[]');
                if (!Array.isArray(list)) throw new Error('Invalid saved views');
                return list.filter(v => v && words(v.label) && v.values).slice(0, 20)
                    .map((v, i) => ({ ...v, id: typeof v.id === 'string' && v.id || 'legacy-' + i }));
            }
            try { kept = readKept(); } catch { /* storage may be unavailable */ }
            function syncKept() {
                try { kept = readKept(); } catch { return; }
                drawPresets(); if (panelField === 'all') redrawSaved?.();
            }
            function storageChanged(e) {
                if (e.storageArea === root.localStorage && (e.key === keepKey || e.key === null)) syncKept();
            }
            function localChanged(e) { if (e.detail === keepKey) syncKept(); }
            function mutateViews(change, notice) {
                const run = () => {
                    if (destroyed) return;
                    const rows = readKept();
                    if (!change(rows)) return;
                    root.localStorage.setItem(keepKey, JSON.stringify(rows));
                    root.dispatchEvent(new CustomEvent('ov-find-views-updated', { detail: keepKey }));
                };
                // localStorage alone does not make a multi-tab read/modify/write atomic.
                return Promise.resolve().then(() => root.navigator?.locks
                    ? root.navigator.locks.request(keepKey, run) : run())
                    .catch(() => { notice.textContent = 'Saved views could not be updated on this device.'; });
            }
            const snapshot = () => normalize(opts, values);
            const visibleFields = ff.filter((f) => !f.more).slice(0, Number.isInteger(opts.visibleFields) ? Math.max(0, opts.visibleFields) : 4);
            const all = new Map(), bar = el('div', 'ov-find-bar'), rail = el('div', 'ov-find-rail'), chips = el('div', 'ov-find-chips');
            const presets = el('div', 'ov-find-presets'), suggest = el('div', 'ov-find-suggestions'), live = el('span', 'ov-find-live');
            live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
            // Reserve the count row when the caller gives a count (even if not measured yet).
            if (Object.hasOwn(opts, 'count')) live.setAttribute('data-count-space', '');
            chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Filters');
            const q = el('input', 'ov-find-query'); Object.assign(q, { type: 'search', name: qName, placeholder: opts.placeholder || 'Search', autocomplete: 'off', maxLength: 2000, value: values[qName] || '' });
            // This is the page’s own typed filter; Trending must not replace the caller’s words.
            q.setAttribute('data-ov-trending', 'off');
            q.setAttribute('aria-label', opts.label || 'Search'); q.setAttribute('enterkeyhint', 'search');
            const searchGlyph = glyph('search'); bar.append(searchGlyph, q);
            if (typeof opts.onMic === 'function') { const mic = button('', 'ov-find-icon', 'mic'); mic.setAttribute('aria-label', 'Use microphone'); mic.onclick = () => opts.onMic(q.value); bar.appendChild(mic); }
            if (opts.send) { const send = button(typeof opts.send === 'string' ? opts.send : 'Search', 'ov-find-send', 'arrow-right'); send.type = 'submit'; bar.appendChild(send); }
            const clear = button('Clear', 'ov-find-clear'), more = button('More filters', 'ov-find-chip', 'filter');
            const panel = el('section', 'ov-find-panel'); panel.hidden = true; panel.id = prefix + '-panel';
            panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', prefix + '-heading');
            const head = el('header', 'ov-find-panel-head'), h = el('h2', '', 'Filters'), done = button('Done', 'ov-find-done'), body = el('div', 'ov-find-panel-body');
            h.id = prefix + '-heading'; const handle = el('span', 'ov-find-handle'); handle.setAttribute('aria-hidden', 'true');
            head.append(handle, h, done); panel.append(head, body);
            const toolbar = el('div', 'ov-find-toolbar'); toolbar.append(chips, more, clear);
            chips.appendChild(presets); rail.append(toolbar, suggest);
            box.classList.remove('ov-find-native'); box.classList.add('ov-find'); box.dataset.layout = opts.layout === 'side' ? 'side' : 'bar';
            box.method = 'get'; box.action = action.href; box.noValidate = true; box.setAttribute('role', 'search'); box.setAttribute('aria-label', opts.label || 'Search and filter');
            box.replaceChildren(bar, rail, live, panel); if (!asForm) host.replaceChildren(box);
            styles(); // The site normally has OVSurfaces; otherwise load it from the same shared directory on first mount.
            layers();
            if (opts.icon !== false && root.OVGlyphs && typeof root.OVGlyphs.swap === 'function') root.OVGlyphs.swap(box);
            const resultText = () => count == null ? '' : count.toLocaleString() + ' ' + (opts.resultLabel || 'results');
            function setCount(n) {
                count = Number.isSafeInteger(n) && n >= 0 ? n : null;
                if (JSON.stringify(values) === committed) committedCount = count;
                renderCount();
            }
            function renderCount() {
                if (count != null) live.setAttribute('data-count-space', '');
                live.textContent = resultText();
                done.lastElementChild.textContent = count == null ? 'Done' : 'Show ' + resultText();
                done.setAttribute('aria-label', count == null ? 'Done' : 'Done, show ' + resultText());
            }
            function refresh() {
                for (const b of presets.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.values === JSON.stringify(values)));
                for (const [f, row] of all) {
                    const v = values[f.id], selected = v !== undefined;
                    row.trigger.lastElementChild.textContent = summary(f, v);
                    row.trigger.title = f.label + (selected ? ': ' + summary(f, v) : '');
                    row.trigger.setAttribute('aria-label', row.trigger.title);
                    row.wrap.dataset.set = String(selected); row.clear.hidden = !selected;
                }
                clear.hidden = !Object.keys(values).length;
                if (q.value !== (values[qName] || '')) q.value = values[qName] || '';
                renderCount();
            }
            function sendChange(fromBack = false, force = false) {
                clearTimeout(timer); timer = 0;
                if (destroyed) return;
                const clean = snapshot(), key = JSON.stringify(clean), changed = key !== committed;
                if ((!changed && !force) || key === dispatching) return;
                const mine = ++generation;
                let dest = new URL(action.href);
                const params = history ? new URLSearchParams(root.location.search) : new URLSearchParams(dest.search);
                for (const [name, v] of Object.entries(opts.params || {})) if (!owned.has(name) && !params.has(name)) for (const a of Array.isArray(v) ? v : [v]) params.append(name, String(a));
                dest.search = write(opts, clean, params).toString();
                if (history) dest.hash = root.location.hash;
                const event = new CustomEvent('ov-find-change', { detail: { values: clean }, bubbles: true, cancelable: true });
                // An event listener can synchronously replace this edit. Only the surviving edit commits;
                // do not write the older address or call the newer callback twice as the event unwinds.
                const previousDispatch = dispatching; dispatching = key;
                let unhandled;
                try { unhandled = box.dispatchEvent(event); } finally { dispatching = previousDispatch; }
                if (destroyed || mine !== generation) return;
                committed = key; committedCount = count;
                const navigate = unhandled && typeof opts.onChange !== 'function';
                if (navigate && !fromBack) { if (dest.href !== root.location.href) root.location.assign(dest.href); return; }
                // Canceling the native GET leaves same-route history in step unless the page opted out.
                if (history && !fromBack && changed && dest.href !== root.location.href) root.history.pushState(root.history.state, '', dest.href);
                const reported = typeof opts.onChange === 'function' ? opts.onChange(snapshot()) : undefined;
                Promise.resolve(reported).then((r) => { if (!destroyed && mine === generation && r != null) setCount(typeof r === 'number' ? r : r.count); }, () => {});
            }
            function askSuggestions() {
                const mine = ++suggestionsRun, text = words(q.value);
                suggest.replaceChildren(); if (!text || typeof opts.suggest !== 'function') return;
                Promise.resolve().then(() => opts.suggest(text)).then((items) => {
                    if (destroyed || mine !== suggestionsRun || words(q.value) !== text || !Array.isArray(items)) return;
                    for (const v of items.slice(0, 8)) if (v && words(v.label)) {
                        const b = button(words(v.label), 'ov-find-chip', v.icon); b.onclick = () => { apply({ ...values, ...v.values }); suggest.replaceChildren(); }; suggest.appendChild(b);
                    }
                }, () => {});
            }
            function changeValues(raw) {
                const before = JSON.stringify(values); values = normalize(opts, raw);
                const key = JSON.stringify(values);
                if (key !== before) { generation++; count = key === committed ? committedCount : null; }
            }
            function apply(raw, debounce = false, preserveQuery = false) {
                const typed = q.value; changeValues(raw);
                refresh(); if (preserveQuery) q.value = typed;
                if (panelField && !debounce) syncPanel();
                clearTimeout(timer);
                if (debounce) timer = setTimeout(() => sendChange(), 200); else sendChange();
            }
            function updateField(f, raw, debounce = false) { apply({ ...values, [f.id]: raw }, debounce); }
            function clearAll() { close(); apply({}); askSuggestions(); }
            q.addEventListener('input', () => { apply({ ...values, [qName]: q.value }, true, true); askSuggestions(); });
            q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); box.requestSubmit(); } });
            const submit = (e) => { e.preventDefault(); changeValues({ ...values, [qName]: q.value }); refresh(); sendChange(false, true); };
            box.addEventListener('submit', submit);
            clear.onclick = () => { clearAll(); q.focus(); };
            for (const f of visibleFields) {
                const wrap = el('span', 'ov-find-chip-set'), trigger = button(f.label, 'ov-find-chip', f.icon), remove = button('', 'ov-find-chip-x', 'close');
                trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', panel.id); trigger.setAttribute('aria-expanded', 'false');
                remove.setAttribute('aria-label', 'Clear ' + f.label); remove.onclick = () => { updateField(f, undefined); trigger.focus(); };
                trigger.onclick = () => open(trigger, f);
                wrap.append(trigger, remove); all.set(f, { wrap, trigger, clear: remove }); chips.appendChild(wrap);
            }
            more.setAttribute('aria-haspopup', 'dialog'); more.setAttribute('aria-controls', panel.id); more.setAttribute('aria-expanded', 'false');
            more.onclick = () => open(more, null);
            function drawPresets() {
                presets.replaceChildren();
                for (const v of [...originals, ...kept]) {
                    const b = button(v.label, 'ov-find-chip', v.icon || 'save');
                    b.dataset.values = JSON.stringify(v.values); b.setAttribute('aria-pressed', String(b.dataset.values === JSON.stringify(values)));
                    b.onclick = () => { close(); apply(v.values); askSuggestions(); }; presets.appendChild(b);
                }
            }
            function labelledInput(container, label, type, value, attrs = {}) {
                const l = el('label', 'ov-find-control'), i = el('input', 'ov-find-panel-input'); l.append(el('span', '', label), i);
                Object.assign(i, { type, value: value == null ? '' : String(value), ...attrs }); container.appendChild(l); return i;
            }
            const syncers = [];
            function syncPanel() { for (const fn of syncers) fn(); }
            function control(f, target) {
                const section = el('fieldset', 'ov-find-field'); section.appendChild(el('legend', '', f.label));
                if (f.hint) section.appendChild(el('p', 'ov-find-hint', String(f.hint)));
                const remove = button('Clear ' + f.label, 'ov-find-field-clear'); remove.onclick = () => { updateField(f, undefined); syncPanel(); };
                const syncRemove = () => { remove.hidden = values[f.id] === undefined; }; syncers.push(syncRemove);
                if (f.kind === 'many' || f.kind === 'choice' || f.kind === 'sort') {
                    const list = el('div', 'ov-find-options'), rows = [];
                    if (f.kind === 'many' && f.options.length > 8) { const lookup = labelledInput(section, 'Search ' + f.label, 'search', ''); lookup.oninput = () => { const term = lookup.value.trim().toLowerCase(); for (const r of rows) r.label.hidden = !r.text.toLowerCase().includes(term); }; }
                    const items = f.kind === 'many' ? f.options : [{ value: '', label: 'Any' }, ...f.options];
                    for (const a of items) {
                        const label = el('label', 'ov-find-option'), i = el('input', 'ov-find-panel-input'); i.type = f.kind === 'many' ? 'checkbox' : 'radio'; i.name = prefix + '-' + f.id; i.value = a.value;
                        label.appendChild(i); if (a.icon) label.appendChild(glyph(a.icon)); label.appendChild(el('span', '', a.label));
                        if (Number.isSafeInteger(a.count) && a.count >= 0) label.appendChild(el('small', '', String(a.count)));
                        list.appendChild(label); rows.push({ label, text: a.label });
                        const sync = () => { i.checked = f.kind === 'many' ? (values[f.id] || []).includes(a.value) : (values[f.id] || '') === a.value; }; syncers.push(sync);
                        i.onchange = () => { if (f.kind === 'many') { const current = new Set(values[f.id] || []); if (i.checked) current.add(a.value); else current.delete(a.value); updateField(f, [...current]); } else if (i.checked) updateField(f, a.value); syncPanel(); };
                    }
                    section.appendChild(list);
                } else if (f.kind === 'switch') {
                    const l = el('label', 'ov-find-option'), i = el('input', 'ov-find-panel-input'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); l.append(i, el('span', '', f.label)); section.appendChild(l);
                    syncers.push(() => { i.checked = values[f.id] === true; }); i.onchange = () => { updateField(f, i.checked); syncPanel(); };
                } else if (numeric.includes(f.kind)) {
                    const limits = { min: f.min, max: f.max, step: f.step };
                    const track = el('div', 'ov-find-track'), nums = el('div', 'ov-find-numbers'), ends = f.kind === 'range' ? ['min', 'max'] : [f.kind];
                    for (const end of ends) {
                        const inputLabel = (end === 'min' ? 'Minimum' : 'Maximum') + ' ' + f.label + (f.unit ? ' (' + f.unit + ')' : '');
                        const slider = el('input', 'ov-find-panel-input'); Object.assign(slider, { type: 'range', ...limits }); slider.setAttribute('aria-label', inputLabel + ' slider'); track.appendChild(slider);
                        const n = labelledInput(nums, inputLabel, 'number', '', limits);
                        const get = () => f.kind === 'range' ? (values[f.id] || {})[end] : values[f.id];
                        const sync = () => { const v = get(); slider.value = v == null ? f[end] : v; if (document.activeElement !== n) n.value = v == null ? '' : v; };
                        syncers.push(sync);
                        const set = (v, drag) => {
                            const previous = f.kind === 'range' ? (values[f.id] || {}) : {};
                            if (f.kind === 'range' && v != null && (end === 'min' && previous.max != null && v > previous.max || end === 'max' && previous.min != null && v < previous.min)) {
                                if (!drag) return;
                                v = end === 'min' ? previous.max : previous.min;
                            }
                            updateField(f, f.kind === 'range' ? { ...previous, [end]: v } : v, true); syncPanel();
                        };
                        slider.oninput = () => set(Number(slider.value), true);
                        n.oninput = () => { if (n.validity.valid) set(n.value === '' ? undefined : Number(n.value), false); };
                        n.onblur = () => { const v = get(); n.value = v == null ? '' : v; };
                    }
                    section.append(track, nums);
                } else {
                    const i = labelledInput(section, f.label, f.kind === 'date' ? 'date' : 'text', values[f.id], { maxLength: 2000 });
                    syncers.push(() => { if (document.activeElement !== i) i.value = values[f.id] || ''; }); i.oninput = () => updateField(f, i.value, true);
                }
                section.appendChild(remove); target.appendChild(section);
            }
            function savedViews() {
                const sec = el('section', 'ov-find-saved'), title = el('h3', '', 'Saved views'); sec.appendChild(title);
                const name = labelledInput(sec, 'View name', 'text', '', { maxLength: 60 }), save = button('Save current filters');
                const notice = el('p'); notice.setAttribute('role', 'status');
                const confirm = el('div'), replace = button('Replace oldest'), cancel = button('Cancel');
                confirm.hidden = true; confirm.append(replace, cancel);
                let offered = null;
                const store = (replaceId) => {
                    const label = words(name.value).slice(0, 60), values = snapshot();
                    if (!label) { notice.textContent = 'Enter a view name first.'; name.focus(); return; }
                    return mutateViews(rows => {
                        if (rows.length >= 20) {
                            if (!replaceId || rows[0].id !== replaceId) {
                                offered = rows[0].id;
                                notice.textContent = 'Your saved views are full (20). Replace the oldest view, “' + rows[0].label + '”?';
                                confirm.hidden = false; cancel.focus(); return false;
                            }
                            rows.shift();
                        }
                        const id = Array.from(root.crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
                        rows.push({ id, label, values }); offered = null; confirm.hidden = true;
                        name.value = ''; notice.textContent = ''; name.focus(); return true;
                    }, notice);
                };
                save.onclick = () => store(null);
                cancel.onclick = () => { offered = null; confirm.hidden = true; notice.textContent = ''; save.focus(); };
                replace.onclick = () => { if (!confirm.hidden) return store(offered); };
                sec.append(save, notice, confirm);
                const nodes = new Map();
                // Refresh the saved rows only. Keep an in-progress name/rename and its focus.
                redrawSaved = () => {
                    for (const [id, n] of nodes) if (!kept.some(v => v.id === id)) { n.row.remove(); nodes.delete(id); }
                    kept.forEach((v, idx) => {
                        let n = nodes.get(v.id);
                        if (!n) {
                            const row = el('div', 'ov-find-saved-row'), input = labelledInput(row, '', 'text', v.label, { maxLength: 60 });
                            const rename = button('Rename'), del = button('Delete');
                            rename.onclick = () => {
                                const label = words(input.value).slice(0, 60);
                                if (label) return mutateViews(rows => {
                                    const target = rows.find(x => x.id === v.id);
                                    if (!target) return false;
                                    target.label = label; return true;
                                }, notice);
                            };
                            del.onclick = () => mutateViews(rows => {
                                const at = rows.findIndex(x => x.id === v.id);
                                if (at < 0) return false;
                                rows.splice(at, 1); return true;
                            }, notice);
                            row.append(rename, del); sec.appendChild(row);
                            n = { row, input, label: v.label }; nodes.set(v.id, n);
                        }
                        n.row.querySelector('label span').textContent = 'Saved view ' + (idx + 1);
                        if (n.input.value === n.label) n.input.value = v.label;
                        n.label = v.label;
                    });
                };
                redrawSaved();
                body.appendChild(sec);
            }
            function render(f) {
                body.replaceChildren(); syncers.length = 0; h.textContent = f ? f.label : 'More filters';
                if (f) control(f, body);
                else {
                    const groups = new Map();
                    for (const field of ff) {
                        if (!groups.has(field.group)) { const g = el('section', 'ov-find-group'); g.appendChild(el('h3', '', field.group)); groups.set(field.group, g); body.appendChild(g); }
                        control(field, groups.get(field.group));
                    }
                    savedViews();
                }
                syncPanel();
            }
            function topInset() {
                if (typeof opts.topInset === 'function') return Number(opts.topInset()) || 0;
                if (Number.isFinite(opts.topInset)) return opts.topInset;
                const nav = document.querySelector('.openvibe-navbar, #navbar-mount, [data-ov-find-nav]');
                return nav ? Math.max(0, nav.getBoundingClientRect().bottom) : 0;
            }
            async function open(trigger, f) {
                if (opener === trigger) { close(); return; }
                close(false); if (active && active !== api) active.close();
                active = api; opener = trigger; panelField = f || 'all'; const mine = ++panelRun;
                render(f); panel.hidden = false; trigger.setAttribute('aria-expanded', 'true');
                const manager = root.OVSurfaces || await layers();
                if (destroyed || mine !== panelRun || opener !== trigger) return;
                if (manager) managed = manager.anchor(panel, trigger, { place: 'bottom-start', sheet: 'phone', topInset, strictFit: true, onLost: close });
                else { panel.classList.add('ov-find-panel-fallback'); panel.style.top = Math.max(8, topInset() + 8) + 'px'; } // no unbounded panel if the shared asset failed
                done.focus({ preventScroll: true });
            }
            function close(focus = true) {
                panelRun++; if (managed) { managed.release(); managed = null; }
                panel.hidden = true; panel.classList.remove('ov-find-panel-fallback'); panel.style.top = '';
                const before = opener; opener = null; panelField = null; syncers.length = 0; if (active === api) active = null;
                if (before) { before.setAttribute('aria-expanded', 'false'); if (focus && before.isConnected) before.focus({ preventScroll: true }); }
            }
            done.onclick = () => close();
            function key(e) {
                if (opener && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
                if (opener && panel.contains(e.target) && e.key === 'Tab') {
                    const a = [...panel.querySelectorAll('button,input,select,[tabindex]')].filter((v) => !v.disabled && v.getClientRects().length);
                    if (a.length && ((!e.shiftKey && e.target === a.at(-1)) || (e.shiftKey && e.target === a[0]))) { e.preventDefault(); (e.shiftKey ? a.at(-1) : a[0]).focus(); }
                    return;
                }
                if (!rail.contains(e.target) || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
                const a = [...rail.querySelectorAll('button')].filter((v) => !v.hidden && v.getClientRects().length);
                const i = a.indexOf(e.target); if (i < 0) return;
                e.preventDefault(); const at = e.key === 'Home' ? 0 : e.key === 'End' ? a.length - 1 : (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + a.length) % a.length;
                a[at].focus();
            }
            function outside(e) { if (opener && !panel.contains(e.target) && !opener.contains(e.target)) close(false); }
            function back() { if (!history) return; clearTimeout(timer); close(false); changeValues(read(opts, root.location.search)); refresh(); askSuggestions(); sendChange(true); }
            document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', outside, true); root.addEventListener('popstate', back);
            root.addEventListener('storage', storageChanged);
            root.addEventListener('ov-find-views-updated', localChanged);
            const api = { get values() { return snapshot(); }, set(v) { close(); apply(v); askSuggestions(); }, clear: clearAll, setCount, close,
                destroy() { destroyed = true; redrawSaved = null; runtimeOptions.delete(host);
                    root.removeEventListener('storage', storageChanged); root.removeEventListener('ov-find-views-updated', localChanged);
                    if (slots) { slots.delete(slot); if (!slots.size) anonymousBars.delete(baseKey); }
                    clearTimeout(timer); suggestionsRun++; generation++; close(false); document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', outside, true); root.removeEventListener('popstate', back); box.removeEventListener('submit', submit); delete host.__ovFilter;
                    const t = el('template'); t.innerHTML = form({ ...opts, values: snapshot() });
                    const native = t.content.firstElementChild;
                    if (asForm) { box.noValidate = false; box.classList.remove('ov-find'); box.classList.add('ov-find-native'); box.removeAttribute('data-layout'); box.setAttribute('data-ov-find', native.getAttribute('data-ov-find')); box.replaceChildren(...native.childNodes); }
                    else host.replaceChildren(native);
                } };
            // An SSR form may already be enhanced by boot when a page attaches its results loader.
            // Keep its controller, state and listeners; update only the runtime options in place.
            runtimeOptions.set(host, (description) => {
                if (Object.hasOwn(description, 'onChange') && opts.onChange !== description.onChange) { opts.onChange = description.onChange; generation++; }
                if (Object.hasOwn(description, 'history')) { opts.history = description.history; history = opts.history !== false && samePath; }
                if (Object.hasOwn(description, 'suggest') && opts.suggest !== description.suggest) { opts.suggest = description.suggest; askSuggestions(); }
            });
            host.__ovFilter = api; drawPresets(); refresh(); askSuggestions();
            // Initial SSR results are already correct; consumers that render on the client can opt into notification.
            if (opts.initialChange) sendChange(true, true);
            return api;
        }
        function boot(scope) {
            if (typeof document === 'undefined') return;
            const all = () => (scope || document).querySelectorAll('[data-ov-find]:not([data-endpoint])').forEach((n) => { const opts = config(n); if (opts && n.isConnected && !n.__ovFilter) mount(n, opts); });
            if (!scope && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all, { once: true }); else all();
        }
        return { mount, boot, normalize, read, write, form };
    })();
    return { mount, card, boot, ready: loadCore, valueText, labelOf, typeOf, inputOf, isAnswer, ownPath, CSS_REV, OpenVibeFind };
});
