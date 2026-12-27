/**
 * openvibe-shared/profile-panel.js — a person's stuff on any OpenVibe site, Steam-style: what they wear, their item
 * count, their Quest badges and their achievements in every game, with links to the full profile and inventory.
 * Browser global `OpenVibeProfilePanel`; draw with /shared/profile-panel.css.
 *
 *   <div data-ov-profile="ana"><a href="https://openvibe.network/@ana">Ana's profile</a></div>
 *   <script src="/shared/profile-panel.js" defer></script>
 *   OpenVibeProfilePanel.render(el, 'ana')      or every [data-ov-profile] on the page, by itself, once loaded
 *   <section data-ov-profile="me" hidden>…</section>   whoever is signed in on this site (its own /auth/me, the navbar's
 *                                                      session lookup), so a cached page can show "your stuff"; shown
 *                                                      only once drawn, left as it was for someone signed out;
 *                                                      a hidden [data-ov-profile-section] around it (a heading and
 *                                                      a line) is shown with it
 *
 * It reads OpenVibe.Network's public profile (GET https://openvibe.network/api/v1/profiles/:username: profile@1, CORS
 * open, no credentials, fresh at each render), which gathers Inventory, Quest and Play. The panel replaces the
 * element's content (a plain link is the no-JavaScript fallback). Every value is set as text, never markup; pictures
 * load only from openvibe.media and openvibe.network. A private profile shows its name and picture only; an answer
 * that does not come leaves the fallback as it was.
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
    const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    function ovNewSpelling(subject, version, next) {
        if (typeof subject !== 'string' || !/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(subject) || next?.subject_id !== subject || !Number.isSafeInteger(next.identity_version) ||
            next.identity_version <= (version || 0) || typeof next.username !== 'string' ||
            !/^[a-z0-9_]{3,24}$/.test(next.username) || typeof next.display_name !== 'string' ||
            ovAccountLabel(next) !== next.display_name) return null;
        const { username, display_name, identity_version } = next;
        return { username, display_name, identity_version };
    }
    // END username helpers
    const NAME = /^[A-Za-z0-9_]{3,24}$/;
    const MEDIA_ID = /^[A-Za-z0-9_-]{1,80}$/;
    const RARITY = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const SAFE_HOST = /^(?:[a-z0-9-]+\.)*(?:openvibe\.[a-z]+|openre\.stream)$/;
    const api = () => String((root.OpenVibeProfilePanelConfig && root.OpenVibeProfilePanelConfig.api) || 'https://openvibe.network').replace(/\/+$/, '');
    // Coalesce concurrent reads only. Never keep an alias → owner answer for the lifetime of a page.
    const seen = new Map();
    const panels = new WeakMap();

    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the profile carries is what is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data || typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    // The attribute a name wears, when the data carries a subject. Never invented.
    const setSubject = (node, data) => { const s = subjectOf(data); if (s && node && node.setAttribute) node.setAttribute('data-ov-subject', s); return node; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };

    // A profile fetch is coalesced only within one login generation: switching accounts clears the table and
    // starts a new generation, so a new account and an old in-flight response can never share a promise.
    let loginGeneration = 0;
    function load(username) {
        const key = `${loginGeneration}:${username.toLowerCase()}`;
        if (seen.has(key)) return seen.get(key);
        const generation = loginGeneration;
        const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
        const request = fetch(`${api()}/api/v1/profiles/${encodeURIComponent(username.toLowerCase())}`, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal })
            .then(r => (r.ok ? r.json() : null)).then(b => b?.profile || null).catch(() => null)
            .then((p) => generation === loginGeneration ? p : null)
            .finally(() => { if (seen.get(key) === request) seen.delete(key); });
        seen.set(key, request);
        return request;
    }

    function el(tag, cls, text) {
        const n = root.document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = String(text);
        return n;
    }
    /** Only https links on the network's own hosts (openvibe.* and its subdomains, openre.stream) become hrefs. */
    function safeHref(href) {
        try {
            const u = new URL(String(href || ''));
            return u.protocol === 'https:' && SAFE_HOST.test(u.hostname) ? u.href : null;
        } catch { return null; }
    }
    function link(href, cls, text) {
        const a = el('a', cls, text);
        const h = safeHref(href);
        if (h) a.href = h;
        return a;
    }
    function stat(n, label) {
        const li = el('li');
        li.appendChild(el('b', null, Number(n) || 0));
        li.appendChild(el('span', null, label));
        return li;
    }
    function section(title, cls) {
        const s = el('div', `ovpp-sec ${cls}`);
        s.appendChild(el('h3', 'ovpp-h', title));
        return s;
    }
    function itemArt(art) {
        const a = art || {};
        const box = el('span', 'ovpp-art');
        if (a.media_id && MEDIA_ID.test(String(a.media_id))) {
            const img = el('img');
            img.src = `https://openvibe.media/o/${a.media_id}?w=96`;   // the raster (4.410.0: the stored SVGs had xmlns twice)
            img.alt = '';
            img.loading = 'lazy';
            img.width = 28; img.height = 28;
            img.onerror = () => { img.remove(); box.textContent = String(a.emoji || '\u25c6').slice(0, 8); };
            box.appendChild(img);
        } else box.textContent = String(a.emoji || '\u25c6').slice(0, 8);
        box.setAttribute('aria-hidden', 'true');
        return box;
    }

    /** Show the drawn panel, and the section around it that waits for it ([data-ov-profile-section], hidden until then). */
    function reveal(target) {
        target.hidden = false;
        const section = target.closest && target.closest('[data-ov-profile-section]');
        if (section) section.hidden = false;
    }

    function draw(target, p) {
        const card = el('section', 'ovpp');
        card.setAttribute('aria-label', `${ovAccountLabel(p)} on OpenVibe`);
        const profile = subjectOf(p) ? 'https://openvibe.network/u/' + subjectOf(p) : p.profile_url;
        const head = link(profile, 'ovpp-head');
        const pic = el('img', 'ovpp-pic');
        const subject = subjectOf(p);
        pic.src = subject ? `${api()}/avatar/u/${subject}?s=96` : `${api()}/avatar/${encodeURIComponent(p.username)}?s=96`;
        pic.alt = ''; pic.width = 48; pic.height = 48;
        head.appendChild(pic);
        const who = el('span', 'ovpp-who');
        // §Z.3: the name wears its effect, hat and badge (the profile's subject, when it carries one).
        const nameEl = setSubject(el('b', null, ovAccountLabel(p)), p);
        who.appendChild(nameEl);
        who.appendChild(el('small', null, `@${p.username}`));
        head.appendChild(who);
        card.appendChild(head);
        // §Z.3: the name in the panel wears its effect, hat and badge.
        wearNames(card);
        if (p.private) {
            card.appendChild(el('p', 'ovpp-note', 'This profile is private.'));
            target.replaceChildren(card);
            reveal(target);
            return card;
        }
        const ach = p.achievements || { total: 0, games: [] };
        const stats = el('ul', 'ovpp-stats');
        stats.appendChild(stat((p.items && p.items.count) || 0, 'items'));
        stats.appendChild(stat((p.badges || []).length, 'badges'));
        stats.appendChild(stat(ach.total || 0, 'achievements'));
        stats.appendChild(stat((ach.games || []).length, 'games'));
        card.appendChild(stats);

        if ((p.showcase || []).length) {
            const s = section('Wearing', 'ovpp-wear');
            const ul = el('ul', 'ovpp-chips');
            p.showcase.slice(0, 6).forEach((i) => {
                const li = el('li', `ovpp-chip r-${RARITY.includes(i.rarity) ? i.rarity : 'common'}`);
                const a = link(i.url, null);
                a.title = `${i.kind_name || ''} \u00b7 ${i.name}`;
                a.appendChild(itemArt(i.art));
                a.appendChild(el('span', null, i.name));
                li.appendChild(a);
                ul.appendChild(li);
            });
            s.appendChild(ul);
            card.appendChild(s);
        }
        if ((ach.games || []).length) {
            const s = section('Achievements', 'ovpp-ach');
            const ul = el('ul', 'ovpp-list');
            ach.games.slice(0, 3).forEach((g) => {
                const li = el('li');
                const a = link(g.url, 'ovpp-game', g.name);
                li.appendChild(a);
                li.appendChild(el('small', null, ` \u00b7 ${g.count} unlocked`));
                const latest = (g.recent || [])[0];
                if (latest) li.appendChild(el('span', 'ovpp-latest', `\u{1F3C6} ${latest.name}`));
                ul.appendChild(li);
            });
            s.appendChild(ul);
            card.appendChild(s);
        }
        if ((p.badges || []).length) {
            const s = section('Badges', 'ovpp-badges');
            const ul = el('ul', 'ovpp-chips');
            p.badges.slice(0, 8).forEach((b) => ul.appendChild(el('li', 'ovpp-chip ovpp-badge', `\u{1F3C5} ${b.name}`)));
            s.appendChild(ul);
            card.appendChild(s);
        }
        const foot = el('p', 'ovpp-links');
        foot.appendChild(link(profile, null, 'Full profile'));
        if (p.inventory_url) { foot.appendChild(root.document.createTextNode(' \u00b7 ')); foot.appendChild(link(p.inventory_url, null, 'Inventory')); }
        card.appendChild(foot);
        target.replaceChildren(card);
        reveal(target);
        return card;
    }

    let mePromise = null, meGeneration = -1;
    function me() {
        if (mePromise && meGeneration === loginGeneration) return mePromise;
        const generation = loginGeneration;
        const request = fetch('/auth/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
            .then(r => r.ok ? r.json() : null).then(b => b?.user || null).catch(() => null)
            .then((u) => generation === loginGeneration ? u : null)
            .finally(() => { if (mePromise === request) { mePromise = null; meGeneration = -1; } });
        mePromise = request; meGeneration = generation;
        return request;
    }
    function authChanged() {
        loginGeneration++;
        mePromise = null; meGeneration = -1;
        seen.clear();
    }

    /** A delayed render, including an old /auth/me, cannot repaint a newer account or link an
     * old mention to the new owner. data-ov-subject makes that binding explicit for integrations. */
    async function render(target, username, next) {
        if (!target || typeof username !== 'string') return null;
        const old = panels.get(target);
        const current = { key: username, subject: null, version: 0 };
        panels.set(target, current);
        const generation = loginGeneration;
        const user = next || (username === 'me' ? await me() : null);
        if (panels.get(target) !== current || generation !== loginGeneration) return null;
        const name = next || username === 'me' ? user?.username : username;
        const pinned = target.getAttribute?.('data-ov-subject');
        if (pinned && !SUBJECT_RE.test(pinned)) return null;
        current.subject = pinned || subjectOf(user) || (old?.key === username && username !== 'me' ? old.subject : null);
        current.version = Math.max(current.subject && old?.subject === current.subject ? old.version : 0, user?.identity_version || 0);
        if (old?.subject && old.subject !== current.subject) target.replaceChildren();
        if (typeof name !== 'string' || !NAME.test(name)) return null;
        const p = await load(name);
        if (panels.get(target) !== current || generation !== loginGeneration || typeof p?.username !== 'string' || !NAME.test(p.username)) return null;
        if (current.subject && subjectOf(p) !== current.subject) return null;
        if (current.version && (!Number.isSafeInteger(p.identity_version) || p.identity_version < current.version)) return null;
        current.subject = subjectOf(p);
        current.version = p.identity_version || 0;
        return draw(target, p);
    }

    function renderAll(node) {
        const scope = node || root.document;
        scope.querySelectorAll('[data-ov-profile]').forEach((n) => {
            if (n.dataset.ovProfileDone) return;
            n.dataset.ovProfileDone = '1';
            render(n, n.getAttribute('data-ov-profile'));
        });
    }

    const out = { render, renderAll, _draw: draw };
    root.OpenVibeProfilePanel = out;
    if (typeof module !== 'undefined' && module.exports) module.exports = out;
    if (root.addEventListener) {
        root.addEventListener('openvibe-auth-changed', authChanged);
        root.addEventListener('openvibe-switch-account', authChanged);
    }
    if (root.document && root.document.addEventListener) {
        root.document.addEventListener('openvibe-auth-changed', authChanged);
        root.document.addEventListener('openvibe-switch-account', authChanged);
        root.document.addEventListener('ov:username-changed', ({ detail }) => {
            root.document.querySelectorAll('[data-ov-profile]').forEach(target => {
                const panel = panels.get(target);
                if (!panel || !ovNewSpelling(panel.subject, panel.version, detail)) return;
                // Invalidate the same normalized generation key load() uses: an in-flight read for the old spelling must
                // not be reused for the refresh (it would fail the newer version check and leave the old spelling drawn).
                const gen = `${loginGeneration}:${String(detail.username || '').toLowerCase()}`;
                seen.delete(gen);
                if (panel.key && typeof panel.key === 'string') seen.delete(`${loginGeneration}:${panel.key.toLowerCase()}`);
                render(target, panel.key, detail);
            });
        });
        if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', () => renderAll());
        else renderAll();
    }
})(typeof window !== 'undefined' ? window : globalThis);
