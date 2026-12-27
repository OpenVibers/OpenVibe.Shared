/**
 * openvibe-shared/ov-chat-cards.js — chat messages that are events, drawn as cards, the same in every chat (4.284.0; the
 * owner, 11-16: Global in the menu "is missing all the styles that exist when you're out … compared to how it is on .live",
 * and "these chats … should have like a custom system for these type of styles, and you can make custom widgets or custom
 * HTML or AI vibe coded … interconnected … shared, smart and always updating").
 *
 *   OVChatCards.of(message)            → a card ({ kind, … }) or null: what this message is, if it is an event
 *   OVChatCards.render(card, opts)     → an element: the card (opts: { time: 'text', here: bool })
 *   OVChatCards.fold(prevEl, card)     → true when the card joined the card above (a run of deploys, the same person
 *                                        going live again within 15 minutes)
 *   OVChatCards.register(kind, { match(message) → card|null, render(card, h) → element })   a site's or an agent's own
 *
 * Built in, as Live draws them (public/js/chat.js, its first home):
 *   live      "🔴 <name> is live. Share the stream: <url>" or metadata.kind 'live_link' → the face with a live ring,
 *             "<name> is live", Watch
 *   rundown   "📰 <name>: “<title>” at <url>" or metadata.rundown_episode → "<name> on The Rundown", the title, Read
 *   shipped   "🚀 N updates shipped: a · b · c" → "N updates shipped", the subjects folded under it; a run of them is one
 *   widget    metadata.widget = { html, height?, title? }: a page of its own, in a sandboxed frame (scripts only: no
 *             same origin, no forms, no pop-ups, no top navigation), its height asked for by postMessage, labelled with
 *             who made it. What an agent or a person builds into a chat goes here.
 * Links are only ever https OpenVibe addresses; text is set as text. Motion follows html[data-ov-motion].
 */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers

    const CSS_REV = { 'ov-chat-cards.css': '6d5fd552ed1c' };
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

    if (typeof document === 'undefined' || root.OVChatCards) return;
    const LIVE_RE = /^\s*\u{1F534}\s*(.+?) is live\. Share the stream:\s*(https?:\/\/\S+)\s*$/u;
    const RUNDOWN_RE = /^\s*\u{1F4F0}\s*(.+?):\s*[“"](.+)[”"]\s+(?:→|at)\s+(https?:\/\/\S+)\s*$/u;
    const SHIPPED_RE = /^\s*\u{1F680}\s*(\d+)\s+updates?\s+shipped:?\s*(.*)$/su;
    const FOLD_MS = 15 * 60 * 1000;
    const kinds = new Map();   // kind → { match, render }

    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const safe = (u) => {
        try {
            const x = new URL(String(u || ''), location.href);
            if (x.protocol !== 'https:') return null;
            const host = x.hostname.toLowerCase();
            if (!/(^|\.)openvibe\.[a-z]{2,12}$|(^|\.)open\.[a-z]{2,12}$/.test(host)) return null;
            if (/^\/@[A-Za-z0-9_]{2,32}/.test(x.pathname)) { x.hash = ''; x.searchParams.delete('section'); }
            return x.href;
        } catch { return null; }
    };
    const metaOf = (m) => { try { return typeof m.metadata === 'string' ? JSON.parse(m.metadata) : (m.metadata || null); } catch { return null; } };
    const atOf = (m) => m.timestamp || m.created_at || m.at || null;
    const timeText = (at) => { const d = new Date(at || Date.now()); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };

    function of(m) {
        if (!m) return null;
        for (const [kind, k] of kinds) { try { const c = k.match(m); if (c) return { kind, ...c, id: m.id, at: atOf(m) }; } catch { /* a site's own */ } }
        const meta = metaOf(m);
        const text = String(m.message || m.text || '');
        const at = atOf(m);
        if (meta && meta.widget && typeof meta.widget.html === 'string' && meta.widget.html.length <= 65536) {
            return { kind: 'widget', id: m.id, at, html: meta.widget.html, height: Math.max(80, Math.min(640, Number(meta.widget.height) || 240)),
                title: String(meta.widget.title || 'A widget').slice(0, 80), by: String(ovAccountLabel(m) || 'Someone').slice(0, 40) };
        }
        if (m.message_type && m.message_type !== 'system' && !(meta && (meta.kind === 'live_link' || meta.rundown_episode))) return null;
        const live = text.match(LIVE_RE);
        if ((meta && meta.kind === 'live_link') || live) {
            const url = safe((meta && meta.url) || (live && live[2]));
            if (!url) return null;
            // The streamer, never the sender (02:37): Live posts as OpenVibe.Live and stamps
            // the streamer's name, username and subject in the metadata. Folding keys on
            // that verified identity; an ambiguous legacy row never folds with another.
            const subject = meta && typeof meta.streamer_subject === 'string' && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(meta.streamer_subject) ? meta.streamer_subject : null;
            const streamerUsername = meta && typeof meta.username === 'string' && meta.username ? meta.username : null;
            const name = (live && live[1]) || (meta && meta.name) || streamerUsername || 'Someone';
            // No verified subject: the row stands alone (03:27). Folding by the mutable
            // handle would join a renamed-away stranger's announcements to this card.
            const key = subject ? `live-subj:${subject}` : `live-row:${m.id}`;
            return { kind: 'live', id: m.id, at, name, username: streamerUsername, url, subject, key };
        }
        const rd = text.match(RUNDOWN_RE);
        if ((meta && meta.rundown_episode) || rd) {
            const url = safe((meta && meta.url) || (rd && rd[3]));
            if (!url) return null;
            return { kind: 'rundown', id: m.id, at, name: rd ? rd[1] : 'A streamer', title: rd ? rd[2] : 'A new episode', url, key: `rundown:${url}` };
        }
        const sh = text.match(SHIPPED_RE);
        if (sh) {
            const items = sh[2].split(/\s+·\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
            return { kind: 'shipped', id: m.id, at, count: Number(sh[1]) || items.length, items, key: 'shipped' };
        }
        return null;
    }

    let styled = false;
    function styles() { cssLink('ovcc-styles', 'ov-chat-cards.css', CSS_REV['ov-chat-cards.css']); }
    const SVG = {
        play: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13l10.5-6.5Z"/></svg>',
        read: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h6a2 2 0 0 1 2 2V19a1.5 1.5 0 0 0-1.5-1.5H4ZM20 5.5h-6a2 2 0 0 0-2 2V19a1.5 1.5 0 0 1 1.5-1.5H20Z"/></svg>',
        news: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg>',
        rocket: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4.5c3 0 5.5 2.5 5.5 5.5L13 16.5 7.5 11Z"/><path d="M7.5 11 5 10.5 3.5 13l3 1M13 16.5l.5 2.5-2.5 1.5-1-3M9.5 17.5 6.5 20.5"/></svg>',
    };

    function render(c, opts = {}) {
        styles();
        const k = kinds.get(c.kind);
        if (k && typeof k.render === 'function') { try { const el = k.render(c, h); if (el) return el; } catch { /* falls back below */ } }
        const card = h('li', `ovcc ovcc--${c.kind}`);
        card.setAttribute('role', 'article');
        if (c.id != null) card.dataset.msgId = String(c.id);
        if (c.key) card.dataset.ovccKey = c.key;
        card.dataset.ovccAt = String(new Date(c.at || Date.now()).getTime() || Date.now());
        const time = opts.time === false ? '' : timeText(c.at);
        if (c.kind === 'widget') {
            const head = h('p', 'ovcc-wh'); head.append(h('b', '', c.title), document.createTextNode(`· by ${c.by}`));
            const f = document.createElement('iframe');
            f.setAttribute('sandbox', 'allow-scripts');
            f.setAttribute('referrerpolicy', 'no-referrer');
            f.title = c.title; f.loading = 'lazy'; f.style.height = `${c.height}px`;
            f.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https:; font-src data:"><style>html,body{margin:0;font:14px system-ui,sans-serif;color:#e6edf7;background:transparent}</style>${c.html}<script>new ResizeObserver(()=>parent.postMessage({ovccHeight:document.documentElement.scrollHeight},'*')).observe(document.documentElement)<\/script>`;
            window.addEventListener('message', (e) => { if (e.source === f.contentWindow && e.data && Number(e.data.ovccHeight)) f.style.height = `${Math.max(60, Math.min(640, Number(e.data.ovccHeight)))}px`; });
            card.append(head, f);
            return card;
        }
        const ic = h('span', 'ovcc-ic'); ic.setAttribute('aria-hidden', 'true');
        const body = h('div', 'ovcc-b');
        const line = h('div', 'ovcc-l');
        if (c.kind === 'live') {
            if (c.subject) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; const src = ovNetworkUrl(`https://openvibe.network/avatar/u/${c.subject}?s=64`); if (src) img.src = src; img.onerror = () => img.remove(); ic.append(img); }
            else if (c.username && /^[A-Za-z0-9_]{2,32}$/.test(String(c.username))) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; const src = ovNetworkUrl(`https://openvibe.network/avatar/${encodeURIComponent(c.username)}?s=64`); if (src) img.src = src; img.onerror = () => img.remove(); ic.append(img); }
            line.append(h('b', '', c.name), h('span', '', opts.here ? 'went live' : 'is live'));
        } else if (c.kind === 'rundown') {
            ic.innerHTML = SVG.news;
            line.append(h('b', '', c.name), h('span', '', 'on The Rundown'));
        } else if (c.kind === 'shipped') {
            ic.innerHTML = SVG.rocket;
            const d = h('details'); const sum = h('summary');
            sum.append(h('span', 'ovcc-n', `${c.count} update${c.count === 1 ? '' : 's'} shipped`)); if (time) sum.append(h('span', 'ovcc-t', time));
            // 4.312.0 (the owner's phone, 11-18: an empty "3 updates shipped" bar, "improve"): what shipped, in one line, before
            // it opens; open, every one and the changelog.
            const pv = h('span', 'ovcc-pv', c.items.slice(0, 3).join(' · ')); sum.append(pv);
            const ul = h('ul'); c.items.forEach((x) => ul.append(h('li', '', x)));
            const all = h('a', 'ovcc-more', 'Everything that shipped'); all.href = 'https://openvibe.blog/changelog'; all.target = '_blank'; all.rel = 'noopener';
            d.append(sum, ul, all); body.append(d);
            card.append(ic, body);
            card.__ovcc = c;
            return card;
        }
        if (time) line.append(h('span', 'ovcc-t', time));
        body.append(line);
        if (c.kind === 'rundown') body.append(h('span', 'ovcc-s', `“${c.title}”`));
        card.append(ic, body);
        if (c.url && !opts.here) {
            const go = h('a', 'ovcc-go'); go.href = c.url; go.rel = 'noopener';
            go.innerHTML = c.kind === 'live' ? SVG.play : SVG.read;
            go.append(document.createTextNode(c.kind === 'live' ? 'Watch' : 'Read'));
            go.setAttribute('aria-label', c.kind === 'live' ? `Watch ${c.name}` : `Read ${c.name} on The Rundown`);
            card.append(go);
        }
        card.__ovcc = c;
        return card;
    }

    /** The card joins the one above: a run of deploys becomes one, and the same person live again within 15 minutes. */
    function fold(prev, c) {
        if (!prev || !prev.__ovcc || !c) return false;
        const p = prev.__ovcc;
        const t = new Date(c.at || Date.now()).getTime(), pt = Number(prev.dataset.ovccAt) || 0;
        if (c.kind === 'shipped' && p.kind === 'shipped' && Math.abs(t - pt) < 6 * 3600e3) {
            p.count += c.count; p.items = p.items.concat(c.items).slice(0, 80);
            const n = prev.querySelector('.ovcc-n'); if (n) n.textContent = `${p.count} update${p.count === 1 ? '' : 's'} shipped`;
            const ul = prev.querySelector('ul'); if (ul) c.items.forEach((x) => ul.append(h('li', '', x)));
            const pv = prev.querySelector('.ovcc-pv'); if (pv) pv.textContent = p.items.slice(0, 3).join(' · ');
            prev.dataset.ovccAt = String(t);
            return true;
        }
        if (c.kind === 'live' && p.kind === 'live' && p.key === c.key && Math.abs(t - pt) < FOLD_MS) {
            // A rename between announcements: the folded card takes the new identity's
            // name, Watch address and face (02:37).
            const who = prev.querySelector('.ovcc-l b'); if (who) who.textContent = c.name;
            const go = prev.querySelector('.ovcc-go'); if (go) { go.href = c.url; go.setAttribute('aria-label', `Watch ${c.name}`); }
            const face = prev.querySelector('.ovcc-ic img');
            if (face && (c.subject || c.username)) { const src = ovNetworkUrl(c.subject ? `https://openvibe.network/avatar/u/${c.subject}?s=64` : `https://openvibe.network/avatar/${encodeURIComponent(c.username)}?s=64`); if (src) face.src = src; else face.removeAttribute('src'); }
            p.name = c.name; p.url = c.url; p.username = c.username; p.subject = c.subject;
            prev.dataset.ovccAt = String(t); return true;
        }
        return false;
    }

    function register(kind, spec) {
        if (!/^[a-z][a-z0-9-]{1,30}$/.test(String(kind || '')) || !spec || typeof spec.match !== 'function') return false;
        kinds.set(kind, { match: spec.match, render: typeof spec.render === 'function' ? spec.render : null });
        return true;
    }

    root.OVChatCards = { of, render, fold, register };
})(typeof window !== 'undefined' ? window : globalThis);
