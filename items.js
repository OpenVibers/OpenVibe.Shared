/**
 * openvibe-shared/items.js — what people wear, on any OpenVibe site (plan T21 "equip everywhere"). Browser global
 * `OpenVibeItems`; draw with /shared/items.css.
 *
 *   <a href="…" data-ov-subject="usr_01…">Ana</a>
 *   OpenVibeItems.decorate(document)            every [data-ov-subject] under the node, once per element
 *   OpenVibeItems.decorate(listEl)              again after new names are added (only the new ones are read)
 *   <b data-ov-user="alex">Alex</b>              4.457.0: a name a page knows only by its username works too: it is looked
 *                                                up once (Network's public people read) and then dressed the same way
 * navbar.js dresses every such name on every site, those drawn later included, with no call from the page (4.457.0).
 *
 * It reads OpenVibe.Inventory's public equipped sets (GET /api/v1/equipped?subjects=…, 100 people per request, no
 * credentials) and keeps each answer 60 s, so a page full of names costs one or two requests. Each name gets what its
 * items' renderers ask for:
 *   live.name_effect.css@1   `ov-fx` + the token (name-fx-rainbow, …) on the name: items.css draws it
 *   live.hat.glyph@1         the hat's emoji just before the name (`ov-hat`, with its float/pulse/warp animation)
 *   live.particle.css@1      a short burst of the item's characters when you point at or focus the name (`ov-px`)
 *   network.badge.image@1    a community badge (the Workshop): its reviewed image just before the name (`ov-badge`),
 *                            straight from the equipped read's media_id, served by OpenVibe.Media
 * Hats and particles need their definitions (emoji, animation, characters): one public read of Live's definitions per
 * page, only when someone on it wears one. Anything else is left alone. Inventory unreachable: names stay as they
 * are. Only tokens of the known shape become class names; emoji and characters are text, never markup. A burst never
 * runs by itself, and never under reduced motion or the network's Calm setting.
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
    const SUBJECT = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const NAME_FX = /^name-fx-[a-z]{2,24}$/;
    const PX = /^px-[a-z]{2,24}$/;
    const MEDIA_ID = /^med_[0-9A-HJKMNP-TV-Z]{26}$/;
    const HAT_MOTION = ['float', 'pulse', 'warp'];
    const BATCH = 100;
    const USERNAME = /^[A-Za-z0-9_.-]{1,40}$/;
    const USER_TTL_MS = 10 * 60 * 1000;
    const userCache = new Map();  // lower-case username → { at, subject | null }
    const TTL_MS = 60 * 1000;
    const cache = new Map();      // subject → { at, slots }
    const waiting = new Map();    // subject → Promise
    let defsPromise = null;       // Map(definition id → { art, attributes })
    // Where the public reads come from. By default through Network's frame relay (4.246.0): every site's CSP allows
    // openvibe.network, and almost none allows inventory.openvibe.network, so 4.244.0's names drew CSP refusals on 34
    // sites. A page that names Inventory itself (OpenVibeItemsConfig.api) reads it directly, as before.
    const own = () => root.OpenVibeItemsConfig && root.OpenVibeItemsConfig.api ? String(root.OpenVibeItemsConfig.api).replace(/\/+$/, '') : null;
    const network = () => String((root.OpenVibeItemsConfig && root.OpenVibeItemsConfig.network) || 'https://openvibe.network').replace(/\/+$/, '');
    const equippedUrl = (q) => (own() ? `${own()}/api/v1/equipped?${q}` : `${network()}/api/frame/items/equipped?${q}`);
    // A username's subject: always Network's public people read (Inventory knows subjects only).
    const subjectsUrl = (q) => `${network()}/api/frame/people/subjects?${q}`;
    const definitionsUrl = (q) => (own() ? `${own()}/api/v1/definitions?${q}` : `${network()}/api/frame/items/definitions?${q}`);
    const getJson = async (url) => {
        const r = await fetch(url, { credentials: 'omit', headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error(`inventory answered ${r.status}`);
        return r.json();
    };

    async function fetchSets(subjects) {
        const body = await getJson(equippedUrl(`subjects=${subjects.map(encodeURIComponent).join(',')}`));
        const now = Date.now();
        const got = new Map();
        for (const set of (body && body.equipped) || []) if (set && SUBJECT.test(set.subject)) got.set(set.subject, set.slots || {});
        for (const s of subjects) cache.set(s, { at: now, slots: got.get(s) || {} });
    }

    /** Equipped slots for each subject: Map(subject → { 'kind:slot': { token, definition_id, … } }). */
    async function equipped(subjects) {
        const want = [...new Set(subjects)].filter((s) => SUBJECT.test(s));
        const now = Date.now();
        const missing = want.filter((s) => { const h = cache.get(s); return (!h || now - h.at > TTL_MS) && !waiting.has(s); });
        for (let i = 0; i < missing.length; i += BATCH) {
            const chunk = missing.slice(i, i + BATCH);
            const p = fetchSets(chunk).catch(() => { for (const s of chunk) if (!cache.has(s)) cache.set(s, { at: Date.now(), slots: {} }); });
            for (const s of chunk) waiting.set(s, p);
            p.then(() => { for (const s of chunk) waiting.delete(s); });
        }
        await Promise.all(want.map((s) => waiting.get(s)).filter(Boolean));
        return new Map(want.map((s) => [s, (cache.get(s) || { slots: {} }).slots]));
    }

    /** Live's item definitions (hats and particles carry their emoji, animation and characters there), once a page. */
    function definitions() {
        if (!defsPromise) {
            defsPromise = getJson(definitionsUrl(`issuer=${encodeURIComponent('service:live')}&limit=500`))
                .then((b) => new Map(((b && b.definitions) || []).map((d) => [d.id, { art: d.art || {}, attributes: d.attributes || {} }])))
                .catch(() => { defsPromise = null; return new Map(); });
        }
        return defsPromise;
    }

    const slotOf = (slots, kind) => { for (const [key, v] of Object.entries(slots || {})) if (key.split(':')[0] === kind && v) return v; return null; };
    // How far things move: 1 in full, .35 under Calm, 0 with motion off (<html data-ov-motion>, theme-loader.js).
    const move = () => {
        const d = root.document && root.document.documentElement, m = d && d.getAttribute ? d.getAttribute('data-ov-motion') : '';
        if (m === 'off') return 0;
        return m === 'reduced' || (!m && root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0.35 : 1;
    };

    /** A short burst of characters out of the name (pointer or keyboard focus): six in full, three a shorter way under
     *  Calm, none with motion off. */
    function burst(el) {
        const k = move();
        if (!k || !el.isConnected || el.dataset.ovPxBusy) return;
        const chars = Array.from(el.dataset.ovPxChars || '').slice(0, 6);
        if (!chars.length) return;
        el.dataset.ovPxBusy = '1';
        const far = k < 1 ? 0.5 : 1;
        for (let i = 0; i < (k < 1 ? 3 : 6); i++) {
            const p = el.ownerDocument.createElement('span');
            p.className = 'ov-px-p';
            p.setAttribute('aria-hidden', 'true');
            p.textContent = chars[i % chars.length];
            const angle = (Math.PI * 2 * i) / 6 + Math.random() * 0.6;
            p.style.setProperty('--px-dx', `${Math.round(Math.cos(angle) * 22 * far)}px`);
            p.style.setProperty('--px-dy', `${Math.round((Math.sin(angle) * 16 - 10) * far)}px`);
            p.style.left = `${Math.round(30 + Math.random() * 40)}%`;
            el.appendChild(p);
            setTimeout(() => p.remove(), 1900);
        }
        setTimeout(() => { delete el.dataset.ovPxBusy; }, 1200);
    }
    function onBurst(e) { burst(e.currentTarget); }

    /** Give one element what a set of slots draws (removing what an earlier set drew). defs: Map from definitions(). */
    function apply(el, slots, defs) {
        for (const c of [...el.classList]) if (c === 'ov-fx' || NAME_FX.test(c) || c === 'ov-px' || PX.test(c)) el.classList.remove(c);
        for (let prev = el.previousElementSibling; prev && prev.classList && (prev.classList.contains('ov-hat') || prev.classList.contains('ov-badge')); prev = el.previousElementSibling) prev.remove();
        el.removeEventListener('mouseenter', onBurst);
        el.removeEventListener('focusin', onBurst);
        delete el.dataset.ovPxChars;

        const fx = slotOf(slots, 'live.name_effect');
        if (fx && NAME_FX.test(String(fx.token || ''))) el.classList.add('ov-fx', fx.token);

        const badge = slotOf(slots, 'network.badge');
        if (badge && MEDIA_ID.test(String(badge.media_id || '')) && el.parentNode) {
            const b = el.ownerDocument.createElement('img');
            b.className = 'ov-badge';
            b.src = `${String((root.OpenVibeItemsConfig && root.OpenVibeItemsConfig.media) || 'https://openvibe.media').replace(/\/+$/, '')}/o/${badge.media_id}?w=64&fmt=webp`;
            b.alt = '';
            b.width = 16; b.height = 16;
            b.setAttribute('loading', 'lazy');
            b.setAttribute('aria-hidden', 'true');
            b.onerror = () => b.remove();
            el.parentNode.insertBefore(b, el);
        }

        const hat = slotOf(slots, 'live.hat');
        const hatDef = hat && defs && defs.get(hat.definition_id);
        const glyph = hatDef && String(hatDef.art.emoji || hatDef.attributes.hat_char || '').slice(0, 8);
        // 4.289.0 (the owner: item icons drawn as emoji look cheap; Inventory carries each item's drawing, art.media_id,
        // since 11-16): the hat's drawing when it has one, its emoji only when it has not.
        const hatArt = hatDef && MEDIA_ID.test(String(hatDef.art.media_id || '')) ? String(hatDef.art.media_id) : null;
        if ((hatArt || glyph) && el.parentNode) {
            const motion = String(hatDef.attributes.animated || '');
            const cls = `ov-hat${HAT_MOTION.includes(motion) ? ` ov-hat-${motion}` : ''}`;
            let h;
            if (hatArt) {
                h = el.ownerDocument.createElement('img');
                h.className = `${cls} ov-hat-art`;
                // 4.439.0: Media's 64 px WebP of the drawing, never its own SVG: 120 of Live's item drawings name xmlns twice
                // on <svg>, which a browser refuses to draw (every hat fell back to its emoji); Media's copies are repaired.
                h.src = `${String((root.OpenVibeItemsConfig && root.OpenVibeItemsConfig.media) || 'https://openvibe.media').replace(/\/+$/, '')}/o/${hatArt}?w=64&fmt=webp`;
                h.alt = '';
                h.width = 16; h.height = 16;
                h.setAttribute('loading', 'lazy');
                h.setAttribute('decoding', 'async');
                // A drawing that does not load falls back to the emoji, or leaves the name alone.
                h.onerror = () => { if (!glyph) { h.remove(); return; } const s = el.ownerDocument.createElement('span'); s.className = cls; s.setAttribute('aria-hidden', 'true'); s.textContent = glyph; h.replaceWith(s); };
            } else {
                h = el.ownerDocument.createElement('span');
                h.className = cls;
                h.textContent = glyph;
            }
            h.setAttribute('aria-hidden', 'true');
            el.parentNode.insertBefore(h, el);
        }

        const px = slotOf(slots, 'live.particle');
        const pxDef = px && defs && defs.get(px.definition_id);
        const token = String((px && px.token) || (pxDef && pxDef.art.token) || '');
        const chars = pxDef && String(pxDef.attributes.chars || '').slice(0, 24);
        if (PX.test(token) && chars) {
            el.classList.add('ov-px', token);
            el.dataset.ovPxChars = chars;
            el.addEventListener('mouseenter', onBurst);
            el.addEventListener('focusin', onBurst);
        }
    }

    /**
     * 4.457.0 (the owner, 12-16: "users are still missing their hats/equips/name effects … that needs to applies to user's
     * names everywhere across all sites"): names marked only with a username get their subject, 100 a request, each kept
     * 10 minutes (an unknown name too, so it is not asked again at once). A name already carrying a subject is left alone.
     */
    async function resolveUsers(scope) {
        const els = [...scope.querySelectorAll('[data-ov-user]:not([data-ov-subject])')].filter((el) => USERNAME.test(el.dataset.ovUser || ''));
        if (!els.length) return;
        const now = Date.now();
        const missing = [...new Set(els.map((el) => el.dataset.ovUser.toLowerCase()))].filter((n) => { const h = userCache.get(n); return !h || now - h.at > USER_TTL_MS; });
        for (let i = 0; i < missing.length; i += BATCH) {
            const chunk = missing.slice(i, i + BATCH);
            let got = {};
            try { const body = await getJson(subjectsUrl(`usernames=${chunk.map(encodeURIComponent).join(',')}`)); got = (body && body.subjects) || {}; } catch { got = {}; }
            const lower = new Map(Object.keys(got).map((k) => [k.toLowerCase(), got[k]]));
            for (const n of chunk) { const s = lower.get(n); userCache.set(n, { at: now, subject: SUBJECT.test(String(s || '')) ? s : null }); }
        }
        for (const el of els) { const h = userCache.get(el.dataset.ovUser.toLowerCase()); if (h && h.subject && !el.dataset.ovSubject) el.dataset.ovSubject = h.subject; }
    }

    async function decorate(node) {
        const scope = node || (root.document && root.document);
        if (!scope || !scope.querySelectorAll) return 0;
        try { await resolveUsers(scope); } catch { /* a name known only by its username stays plain */ }
        const els = [...scope.querySelectorAll('[data-ov-subject]')].filter((el) => !el.dataset.ovItems && SUBJECT.test(el.dataset.ovSubject || ''));
        if (!els.length) return 0;
        for (const el of els) el.dataset.ovItems = '1';
        let sets;
        try { sets = await equipped(els.map((el) => el.dataset.ovSubject)); } catch { return 0; }
        const needsDefs = [...sets.values()].some((slots) => slotOf(slots, 'live.hat') || slotOf(slots, 'live.particle'));
        const defs = needsDefs ? await definitions() : new Map();
        for (const el of els) apply(el, sets.get(el.dataset.ovSubject), defs);
        return els.length;
    }

    root.OpenVibeItems = { decorate, equipped, definitions, apply, burst, _cache: cache };
})(typeof window !== 'undefined' ? window : globalThis);
