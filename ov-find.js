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
   OVFind.card(answer, { fields }) → the result as an element; OVFind.valueText(value, type) → "JPY 39,600" */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else if (root && !root.OVFind) { root.OVFind = api; api.boot(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';
    const CSS_REV = { 'ov-find.css': '6bc243ac3f97', 'ov-mark.js': 'edc0bdd156ac' };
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
    /** 39600 → "39,600", every decimal kept: an amount is never rounded. 1.5e-7 is written 1.5e-7, so its decimals
        are the mantissa's plus the exponent's (8); past the 20 every browser formats, it is written as it came. */
    function amountText(n, locale) {
        const m = /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/i.exec(String(n));
        const digits = m ? Math.max(0, (m[1] ? m[1].length : 0) - (m[2] ? Number(m[2]) : 0)) : 0;
        if (digits > 20) return String(n);
        return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
    }
    /** A value as short text, by its type: "JPY 39,600", "Dec 23, 2026", "Dec 21, 2026, 10:00 UTC+9", "timberland.co.jp". */
    function valueText(value, type, locale = 'en') {
        if (value == null) return '';
        if (type === 'money' || type === 'number') {
            const amount = value && typeof value === 'object' ? value.amount : value;
            if (typeof amount !== 'number' || !Number.isFinite(amount)) return str(value);
            const cur = value && typeof value === 'object' && /^[A-Z]{3}$/.test(value.currency || '') ? value.currency : '';
            return cur ? `${cur} ${amountText(amount, locale)}` : amountText(amount, locale);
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
    function assets() {
        if (!document.getElementById('ov-find-css')) {
            const l = el('link'); l.id = 'ov-find-css'; l.rel = 'stylesheet'; l.href = sibling('ov-find.css');
            (document.head || document.documentElement).appendChild(l);
        }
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
            timer = setTimeout(() => { late = true; c.abort(); }, timeoutMs);
            let res = null, answer = null;
            try {
                res = await fetch(opts.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
                    body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', signal: c.signal });
                answer = res.ok ? await res.json().catch(() => null) : null;
            } catch { /* aborted or offline: said below */ }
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
        const all = () => document.querySelectorAll('[data-ov-find]').forEach((n) => mount(n, { endpoint: n.getAttribute('data-endpoint'), profile: n.getAttribute('data-profile') || undefined }));
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
    }
    return { mount, card, boot, valueText, labelOf, typeOf, inputOf, isAnswer, ownPath, CSS_REV };
});
