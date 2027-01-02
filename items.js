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
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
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
    const cache = new Map();      // subject → { at, slots, username, display_name }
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
        const r = await ovFetch(url, { credentials: 'omit', headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error(`inventory answered ${r.status}`);
        return r.json();
    };

    async function fetchSets(subjects) {
        const body = await getJson(equippedUrl(`subjects=${subjects.map(encodeURIComponent).join(',')}`));
        const now = Date.now();
        const got = new Map();
        for (const set of (body && body.equipped) || []) if (set && SUBJECT.test(set.subject)) got.set(set.subject, set);
        for (const s of subjects) {
            const set = got.get(s) || {};
            cache.set(s, { at: now, slots: set.slots || {}, username: set.username, display_name: set.display_name });
        }
    }

    /** Equipped slots for each subject: Map(subject → { 'kind:slot': { token, definition_id, … } }). */
    async function equipped(subjects) {
        const want = [...new Set(subjects)].filter((s) => SUBJECT.test(s));
        const now = Date.now();
        const missing = want.filter((s) => { const h = cache.get(s); return (!h || now - h.at > TTL_MS) && !waiting.has(s); });
        for (let i = 0; i < missing.length; i += BATCH) {
            const chunk = missing.slice(i, i + BATCH);
            // A failed read keeps whatever slots were there (or none) but never a spelling: an expired entry's old
            // display name must not overwrite the page's current text, exactly as with no cache at all.
            const p = fetchSets(chunk).catch(() => {
                for (const s of chunk) { const h = cache.get(s); cache.set(s, h ? { at: h.at, slots: h.slots } : { at: Date.now(), slots: {} }); }
            });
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

    // The equipped answer carries the public spelling too. Only case may change: a different display name,
    // extra words or a length-changing Unicode fold never replaces the page's text. Keep its text nodes,
    // markup, whitespace and attributes (especially href) intact. Typed/copyable handles opt out explicitly,
    // on the name, an ancestor or a descendant: a protected child is never read or written, only the rest is.
    const KEEP_SPELLING = '[data-ov-handle], input, textarea, select, code, pre, [contenteditable]:not([contenteditable="false"]), [data-clipboard-text], [data-copy]';
    function spellName(el, person) {
        if (!person || typeof person.display_name !== 'string' || !person.display_name) return;
        if (el.closest(KEEP_SPELLING)) return;
        const nodes = [];
        (function collect(node) {
            for (const child of node.childNodes) {
                if (child.nodeType === 3) nodes.push(child);
                else if (child.nodeType === 1 && !child.matches(KEEP_SPELLING)) collect(child);
            }
        })(el);
        const text = nodes.map((node) => node.nodeValue).join('');
        const match = /^(\s*)(@?)(.*?)(\s*)$/.exec(text);
        if (!match || match[3].length !== person.display_name.length || match[3].toLowerCase() !== person.display_name.toLowerCase()) return;
        const next = match[1] + match[2] + person.display_name + match[4];
        if (next === text) return;
        let offset = 0;
        for (const node of nodes) {
            const length = node.nodeValue.length;
            const value = next.slice(offset, offset + length);
            if (value !== node.nodeValue) node.nodeValue = value;
            offset += length;
        }
    }

    // A mention (usernames.js ovMentionText: <a data-ov-mention="usr_…">, no address) opens its person's profile at the
    // handle they have now, which the equipped answer names for every subject, public or private (Network's relay).
    // Never the handle the words were written with: after a rename it can belong to someone else. No answer (Inventory
    // read directly, a failed read, a banned, deleted or merged person): no address, the mention stays words.
    // An address given is only as good as the read behind it (60 s): a row that stays on the page is pointed again,
    // by its subject, whenever the page is decorated again and before it is followed, never left at a handle that may
    // have passed to someone else since. A mention a page drew with its own href is not ours and is left alone.
    const HANDLE = /^[A-Za-z0-9_]{3,24}$/;
    const MENTION = 'a[data-ov-mention]';
    const ours = (el) => SUBJECT.test(el.dataset.ovMention || '') && (!el.hasAttribute('href') || el.dataset.ovMentionRead === '1');
    function point(el) {
        const name = (cache.get(el.dataset.ovMention) || {}).username;
        if (typeof name === 'string' && HANDLE.test(name)) el.setAttribute('href', 'https://openvibe.network/@' + name.toLowerCase());
        else el.removeAttribute('href');
    }
    // Every mention of these subjects in the scope and in the page it sits in takes the answer just read.
    function pointAll(scope, subjects) {
        const doc = scope.nodeType === 9 ? scope : scope.ownerDocument;
        const els = new Set([...scope.querySelectorAll(MENTION)].filter(ours));
        if (doc && doc !== scope && doc.querySelectorAll) for (const el of doc.querySelectorAll(MENTION)) if (ours(el)) els.add(el);
        for (const el of els) if (subjects.has(el.dataset.ovMention)) { el.dataset.ovMentionRead = '1'; point(el); }
    }
    async function linkMentions(scope) {
        const els = [...scope.querySelectorAll(MENTION)].filter(ours);
        if (!els.length) return;
        for (const el of els) el.dataset.ovMentionRead = '1';
        const subjects = new Set(els.map((el) => el.dataset.ovMention));
        await equipped([...subjects]);
        pointAll(scope, subjects);
    }
    // Followed (a click, Enter, a tap, a middle click): a fresh read is used as it is; an old one is read again first
    // and the mention goes where its person is now, or nowhere. A plain click then opens it; a new-tab click leaves the
    // new address for the next press rather than open a window the browser would block.
    function onMentionFollow(e) {
        const el = e.target && e.target.closest ? e.target.closest(MENTION) : null;
        if (!el || e.defaultPrevented || !el.hasAttribute('href') || !ours(el)) return;
        const s = el.dataset.ovMention, h = cache.get(s);
        if (h && Date.now() - h.at <= TTL_MS && !waiting.has(s)) { point(el); if (!el.hasAttribute('href')) e.preventDefault(); return; }
        e.preventDefault();
        const plain = e.type === 'click' && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
        equipped([s]).then(() => {
            if (el.ownerDocument) pointAll(el.ownerDocument, new Set([s]));
            point(el);
            const href = el.getAttribute('href');
            if (plain && href && el.isConnected && root.location && typeof root.location.assign === 'function') root.location.assign(href);
        }, () => { el.removeAttribute('href'); });
    }
    if (root.document && root.document.addEventListener) for (const type of ['click', 'auxclick']) root.document.addEventListener(type, onMentionFollow, true);

    async function decorate(node) {
        const scope = node || (root.document && root.document);
        if (!scope || !scope.querySelectorAll) return 0;
        try { await resolveUsers(scope); } catch { /* a name known only by its username stays plain */ }
        const mentions = linkMentions(scope).catch(() => { /* a mention stays words */ });
        const els = [...scope.querySelectorAll('[data-ov-subject]')].filter((el) => !el.dataset.ovItems && SUBJECT.test(el.dataset.ovSubject || ''));
        if (!els.length) { await mentions; return 0; }
        const subjects = new Map(els.map((el) => [el, el.dataset.ovSubject]));
        for (const el of els) el.dataset.ovItems = '1';
        let sets;
        try { sets = await equipped(els.map((el) => el.dataset.ovSubject)); } catch { await mentions; return 0; }
        const needsDefs = [...sets.values()].some((slots) => slotOf(slots, 'live.hat') || slotOf(slots, 'live.particle'));
        const defs = needsDefs ? await definitions() : new Map();
        for (const el of els) {
            if (el.dataset.ovSubject !== subjects.get(el)) { delete el.dataset.ovItems; continue; }
            spellName(el, cache.get(el.dataset.ovSubject));
            apply(el, sets.get(el.dataset.ovSubject), defs);
        }
        await mentions;
        return els.length;
    }

    root.OpenVibeItems = { decorate, equipped, definitions, apply, burst, _cache: cache };

    // 12-28: a name effect stands still until name-motion.js plays it (items.css). navbar.js loads it; a page with no
    // navbar that draws its names with this file (Live's OBS chat, Chat's room embed) gets it from here, beside this file,
    // the first time a name effect's run starts or for one drawn before. Once a page, whichever of the two asks first.
    const doc = root.document;
    const self = (doc && doc.currentScript && doc.currentScript.src) || '';
    const FX_RUN = /^(nameFx|ovHatWarp$|openvibe-rainbow$|openvibe-glitch$)/;
    const MOTION_REV = { 'name-motion.js': '9eb74f17be10' };
    function nameMotion(e) {
        if (e && !FX_RUN.test(e.animationName || '')) return;
        doc.removeEventListener('animationstart', nameMotion, true);
        if (root.__ovNameMotionAsked) return;
        root.__ovNameMotionAsked = true;
        try { const sc = doc.createElement('script'); sc.src = new URL('name-motion.js?v=' + MOTION_REV['name-motion.js'], self).href; sc.async = true; doc.head.appendChild(sc); } catch { /* they stand still */ }
    }
    if (self && doc && doc.addEventListener) {
        doc.addEventListener('animationstart', nameMotion, true);
        const drawn = () => { try { if (doc.querySelector('.ov-fx, .ov-hat-warp, .openvibe-name-fx-rainbow, .openvibe-name-fx-glitch')) nameMotion(); } catch { /* they stand still */ } };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', drawn, { once: true }); else drawn();
    }
})(typeof window !== 'undefined' ? window : globalThis);
