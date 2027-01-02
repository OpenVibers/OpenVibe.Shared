// ═══════════════════════════════════════════════════════════════
// OpenVibe — User Card & Context Menu
// Right-click any username to see profile card, quick actions,
// linked services, name effects, and moderator tools.
// Usage: OpenVibeUserCard.init({ apiBase, token, currentUserId })
//        OpenVibeUserCard.attach(element, userId)
// ═══════════════════════════════════════════════════════════════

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
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers

    const CSS_REV = { 'user-card.css': 'd17e570eef99', 'ov-user.js': '429940059dc3', 'name-motion.js': '9eb74f17be10' };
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


    // A standalone legacy name card may have neither navbar nor items.js (or an inlined items.js).
    // Its paused CSS run still signals animationstart; names drawn earlier are found once on ready.
    // Share the other loaders' page-wide flag and keep the script beside this one (the usual shared path if inlined).
    const LEGACY_FX = /^(openvibe-rainbow|openvibe-glitch)$/;
    function nameMotion(e) {
        if (e && !LEGACY_FX.test(e.animationName || '')) return;
        document.removeEventListener('animationstart', nameMotion, true);
        if (root.__ovNameMotionAsked || root.__ovNameMotion) return;
        root.__ovNameMotionAsked = true;
        try {
            const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
            const sc = document.createElement('script');
            sc.src = (at ? at[1] : '/shared/') + 'name-motion.js?v=' + CSS_REV['name-motion.js'];
            sc.async = true;
            (document.head || document.documentElement).appendChild(sc);
        } catch { /* names stand still */ }
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('animationstart', nameMotion, true);
        const drawn = () => { try { if (document.querySelector('.openvibe-name-fx-rainbow, .openvibe-name-fx-glitch')) nameMotion(); } catch { /* names stand still */ } };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', drawn, { once: true }); else drawn();
    }

    let _config = { apiBase: 'https://openvibe.network', token: null, currentUserId: null, currentRole: 'user' };
    let _cardEl = null;
    const _cache = new Map();
    let _generation = 0;
    const _menuItems = new Map();
    const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the card carries is what is used.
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
    const subjectAttr = (data) => { const s = subjectOf(data); return s ? ` data-ov-subject="${s}"` : ''; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };

    // 01-01: the profiles a person proved with a code, the "Checked" badges /@name shows: the same source, look and rules
    // as the one card's (proof-badges.js), drawn from the card read's user.linked_services entries marked proof 'code'.
    // BEGIN proof badges (scripts/build-proof-badges.js)
    function ovProofsOf(person) {
        // A place Shared knows wears Shared's mark; an unknown one keeps a valid mark Network sent, else the link glyph.
        const PLACES = { gitlab: ['GitLab', 'brand', 'gitlab'], forgejo: ['', 'icon', 'branch'], mastodon: ['Mastodon', 'brand', 'mastodon'],
            bluesky: ['Bluesky', 'brand', 'bluesky'], lichess: ['Lichess', 'icon', 'game'], website: ['', 'icon', 'globe'], lemmy: ['Lemmy', 'icon', 'group'],
            peertube: ['PeerTube', 'brand', 'peertube'], huggingface: ['Hugging Face', 'icon', 'robot'], nostr: ['Nostr', 'icon', 'key'] };
        const SLUG = /^[a-z][a-z0-9-]{1,40}$/;
        const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
        const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; } };
        const out = [], seen = new Set(), p = person && typeof person === 'object' ? person : {};
        for (const l of [...(Array.isArray(p.code_links) ? p.code_links : []), ...(Array.isArray(p.linked_services) ? p.linked_services : [])]) {
            if (!l || l.proof !== 'code' || out.length >= 12) continue;
            const url = https(l.url), place = String(l.place || l.service || '').toLowerCase().replace(/^code:/, '');
            if (!url || !SLUG.test(place) || seen.has(place)) continue;
            seen.add(place);
            const known = PLACES[place], name = clip(l.service_username, 80).replace(/^@/, '');
            const handle = typeof l.handle === 'string' ? clip(l.handle, 80) : !name || place === 'website' ? ''
                : ['mastodon', 'lemmy', 'peertube'].includes(place) ? `@${name}@${url.hostname}` : place === 'nostr' ? name : `@${name}`;
            const m = l.mark && typeof l.mark === 'object' ? l.mark : {};
            const carried = SLUG.test(m.brand || '') ? ['brand', m.brand] : SLUG.test(m.icon || '') ? ['icon', m.icon] : null;
            out.push({ label: clip(l.label, 60) || (known && known[0]) || url.hostname, handle, url: url.href, mark: known ? known.slice(1) : carried || ['icon', 'link'] });
        }
        return out;
    }
    function ovProofsRow(doc, person) {
        const proofs = ovProofsOf(person);
        if (!proofs.length) return null;
        const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
        const nav = el('nav', 'ovu-proofs');
        nav.setAttribute('aria-label', `@${String(person.username || '')} elsewhere`);
        const list = el('ul');
        for (const p of proofs) {
            const a = el('a'); a.href = p.url; a.rel = 'ugc nofollow noopener noreferrer';
            a.title = 'Linked with a code put on this profile';
            const m = el('span', 'ovu-proof-i'); m.setAttribute('aria-hidden', 'true');
            const i = el('i'); i.setAttribute(p.mark[0] === 'brand' ? 'data-ov-brand' : 'data-ov-icon', p.mark[1]);
            i.setAttribute('data-fb', p.label.charAt(0).toUpperCase()); m.appendChild(i);
            const t = el('span', 'ovu-proof-t', p.label);
            if (p.handle) { t.append(' '); t.appendChild(el('small', '', p.handle)); }
            a.append(m, t, ' ', el('span', 'ovu-proof-ok', 'Checked'));
            const li = el('li'); li.appendChild(a); list.appendChild(li);
        }
        nav.appendChild(list);
        return nav;
    }
    // END proof badges

    function injectStyles() { cssLink('openvibe-usercard-styles', 'user-card.css', CSS_REV['user-card.css']); }

    // ── The one person card ──────────────────────────────────
    // 4.476.0 (the owner, 12-19, on Chat's name pop cut off inside its room and missing the staff tools: "Make sure this is
    // the same universal shared menu across all sites … shows network, live, other info, chats, lets you DM them, voice
    // call"): this file's API opens the one person card (ov-user.js: Network's card with what this viewer can do — Message,
    // Call, Follow, Add friend, Tip, Watch, Mute, Block, Report, staff tools — and the site's own items), in the one window:
    // beside the name on a computer, a sheet on a phone, never cut off by a frame or a scrolling box. The old card below is
    // kept only for a page where ov-user.js cannot load.
    let _ovUser = null, _bridgeClose = null;
    const _bridged = new Map();
    const _bridgedTo = new Map();   // item id -> the OVUser it is registered with
    const syncItems = (U) => { for (const item of _menuItems.values()) if (_bridgedTo.get(item.id) !== U) bridgeItem(U, item); };
    function needOVUser() {
        if (root.OVUser && typeof root.OVUser.show === 'function') {
            // review 2 of #904: a page that loaded ov-user.js itself still gets the items registered before it did
            syncItems(root.OVUser);
            return Promise.resolve(root.OVUser);
        }
        if (_ovUser) return _ovUser;
        _ovUser = new Promise((ok) => {
            if (typeof document === 'undefined') return ok(null);
            const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
            const sc = document.createElement('script');
            sc.src = (at ? at[1] : '/shared/') + 'ov-user.js' + (CSS_REV['ov-user.js'] ? '?v=' + CSS_REV['ov-user.js'] : '');
            sc.onload = () => ok(root.OVUser && typeof root.OVUser.show === 'function' ? root.OVUser : null);
            sc.onerror = () => ok(null);
            (document.head || document.documentElement).appendChild(sc);
        }).then((U) => {
            if (!U) { _ovUser = null; return null; }
            syncItems(U);
            return U;
        });
        return _ovUser;
    }
    function bridgeItem(U, item) {
        if (!U || typeof U.register !== 'function') return;
        const old = _bridged.get(item.id); if (old) old();
        const icon = /^[a-z][a-z0-9-]{1,40}$/.test(item.icon || '') ? item.icon : (EMOJI_ICON[String(item.icon || '').replace(/\uFE0F/g, '')] || '');
        try { _bridged.set(item.id, U.register({ id: item.id, label: item.label, icon, legacy: true, onSelect: (person) => item.onSelect(person) })); _bridgedTo.set(item.id, U); } catch { /* the old card still lists it */ }
    }
    const EMOJI_ICON = { '💬': 'chat', '＋': 'plus', '➕': 'plus', '+': 'plus', '👤': 'user', '⚙': 'gear', '🔇': 'mute', '🔊': 'volume', '🚫': 'slash', '⚠': 'alert',
        '🔄': 'swap', '🔔': 'bell', '⭐': 'star', '🔒': 'lock', '📞': 'phone', '🎤': 'mic', '🚩': 'flag', '🤝': 'handshake', '@': 'at' };
    const NAME_RE = /^@?[A-Za-z0-9_]{3,24}$/;
    // A name opens the card at once; a subject or Network id is turned into the name by the card read this file has
    // always used (it answers to a name, @name, subject or id).
    async function personFor(userId) {
        const key = String(userId == null ? '' : userId).trim();
        if (NAME_RE.test(key) && !/^\d+$/.test(key)) return { username: key.replace(/^@/, '') };
        const data = await fetchUser(key);
        const u = data && data.user;
        return u && typeof u.username === 'string' ? { username: u.username, subject_id: subjectOf(u) || undefined } : null;
    }
    // The account the card is bound to (review 2 of #904: a point open dropped it, and the fallback read the name again):
    // the caller's subject, the person object's, or the one the site rendered on (or around) the name.
    const SUBJECT = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    function subjectFor(userId, at, opts) {
        const fromOpts = opts && typeof opts.subject === 'string' ? opts.subject : null;
        const fromUser = userId && typeof userId === 'object' ? subjectOf(userId) : null;
        const el = at && at.nodeType === 1 && typeof at.getAttribute === 'function' ? at : null;
        const fromEl = el ? (el.getAttribute('data-ov-subject') || (el.closest && el.closest('[data-ov-subject]') ? el.closest('[data-ov-subject]').getAttribute('data-ov-subject') : null)) : null;
        return [fromOpts, fromUser, fromEl].find((s) => typeof s === 'string' && SUBJECT.test(s)) || null;
    }
    const keyOf = (userId) => userId && typeof userId === 'object' ? (userId.username || userId.handle || '') : userId;
    // Review 4 of #904: the click takes the page's open number at once (ov-user.js shares it), so a lookup that resolves
    // after a newer card opened by any path opens nothing.
    const takeOpen = () => (root.OVUserOpenSeq = (Number(root.OVUserOpenSeq) || 0) + 1);
    async function openOne(userId, at, ticket, where, subject, mark) {
        const person = await personFor(keyOf(userId)).catch(() => null);
        // Review of #904: the subject a site rendered on the name (data-ov-subject) binds the card to that person, so a
        // handle that changed owner never opens someone else's card.
        const rendered = at && at.nodeType === 1 && typeof at.getAttribute === 'function'
            ? (at.getAttribute('data-ov-subject') || (at.closest && at.closest('[data-ov-subject]') ? at.closest('[data-ov-subject]').getAttribute('data-ov-subject') : null)) : null;
        if (person && rendered && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(rendered)) person.subject_id = rendered;
        if (person && subject) person.subject_id = subject;
        if (!person || ticket !== _generation) return false;
        const U = await needOVUser();
        if (!U || ticket !== _generation) return false;
        const base = /^https:\/\/[^/]+$/.test(String(_config.apiBase || '').replace(/\/+$/, '')) ? String(_config.apiBase).replace(/\/+$/, '') : undefined;
        if (root.OVUserOpenSeq !== mark) return true;   // a newer card opened meanwhile: nothing to open, nothing to fall back to
        const close = await U.show(person.username, at, { openSeq: mark, subject_id: person.subject_id, token: _config.token || undefined, networkUrl: base,
            where: typeof where === 'string' ? where : undefined }).catch(() => null);
        if (!close) return false;
        if (ticket !== _generation) { close(); return true; }
        _bridgeClose = close;
        return true;
    }

    // ── Fetch User Data ──────────────────────────────────────
    async function fetchUser(userId) {
        if (_cache.has(userId)) return _cache.get(userId);
        try {
            const headers = {};
            if (_config.token) headers['Authorization'] = `Bearer ${_config.token}`;
            // At most eight seconds: a click never waits on a service that is restarting (11-03).
            const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
            const request = ovFetch(`${_config.apiBase}/api/users/${userId}/card`, { headers, credentials: 'include', cache: 'no-store', signal })
                .then(res => res.ok ? res.json() : null).catch(() => null)
                .finally(() => { if (_cache.get(userId) === request) _cache.delete(userId); });
            _cache.set(userId, request);
            return request;
        } catch { return null; }
    }

    // ── Render Card ──────────────────────────────────────────
    function renderCard(data, x, y) {
        closeCard();
        const user = { ...data.user, display_name: ovAccountLabel(data.user) };
        const linked = data.linked_accounts || [];

        const roleBadge = user.role !== 'user'
            ? `<span class="role-badge role-${user.role}">${user.role.replace('_', ' ')}</span>` : '';

        const nameClass = data.name_effect ? `openvibe-name-fx-${data.name_effect}` : '';
        const nameColor = user.profile_color ? `color:${user.profile_color}` : '';

        const services = linked.map(l => {
            const icons = { openvibelive: '📡', openvibegames: '⚔️', openvibemaps: '🗺️' };
            return `<span class="svc"><span class="dot"></span>${icons[l.service] || '🔗'} ${escapeHtml(l.service_username || l.service)}</span>`;
        }).join('');

        const isSelf = _config.currentUserId && String(_config.currentUserId) === String(user.id);
        const isMod = ['admin', 'global_mod'].includes(_config.currentRole);

        // A site's action names its glyph ('chat'); an emoji it still sends is drawn as the glyph that stands for it.
        const EMOJI_GLYPH = { '💬': 'chat', '＋': 'plus', '➕': 'plus', '+': 'plus', '👤': 'user', '⚙️': 'gear', '🔇': 'mute', '🔊': 'volume',
            '🚫': 'slash', '⚠️': 'alert', '🔄': 'swap', '🔔': 'bell', '⭐': 'star', '🔒': 'lock', '📞': 'phone', '🎤': 'mic', '🚩': 'flag', '🤝': 'handshake' };
        const siteIcon = (icon) => {
            const t = String(icon).trim();
            const name = /^[a-z][a-z0-9-]{1,40}$/.test(t) ? t : EMOJI_GLYPH[t] || EMOJI_GLYPH[t.replace(/\uFE0F/g, '')] || null;
            return name ? `<i data-ov-icon="${name}" aria-hidden="true"></i>` : escapeHtml(t);
        };
        let actions = '';
        // 4.287.0 (the owner, 11-16: buttons drawn with emoji look cheap): the card's actions draw OpenVibe's glyphs
        // (ov-glyphs.js fills <i data-ov-icon>, loaded by the bar the first time one shows).
        const g = (name) => `<span class="icon"><i data-ov-icon="${name}" aria-hidden="true"></i></span>`;
        if (!isSelf) {
            actions += `<button data-act="profile">${g('user')} View Profile</button>`;
            actions += `<button data-act="message">${g('chat')} Send Message</button>`;
            actions += `<button data-act="follow">${g('plus')} Follow</button>`;
            if (isMod) {
                actions += `<div class="openvibe-usercard-divider"></div>`;
                actions += `<button data-act="warn">${g('alert')} Warn User</button>`;
                actions += `<button data-act="mute">${g('mute')} Mute</button>`;
                actions += `<button data-act="ban" class="danger">${g('slash')} Ban User</button>`;
            }
        } else {
            actions += `<button data-act="profile">${g('user-pen')} Edit Profile</button>`;
            actions += `<button data-act="accounts">${g('swap')} Switch Account</button>`;
        }
        const shownItems = new Map();   // the site items as this card shows them (the #904 recheck, 12-23)
        for (const item of _menuItems.values()) {
            shownItems.set(item.id, item);
            actions += `<button data-act="site" data-site-id="${escapeHtml(item.id)}"><span class="icon">${item.icon ? siteIcon(item.icon) : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14"><path d="M14 3.8h6.3v6.3M20.2 3.8l-9.4 9.4M18.2 14.2v4.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4.2"/></svg>'}</span> ${escapeHtml(item.label)}</button>`;
        }

        const card = document.createElement('div');
        card.className = 'openvibe-usercard';

        const avatarUrl = user.avatar_url || `${_config.apiBase}/data/avatars/default.png`;
        card.innerHTML = `
            <div class="openvibe-usercard-banner" style="${user.profile_color ? `background: linear-gradient(135deg, ${user.profile_color}88, ${user.profile_color})` : ''}"></div>
            <img class="openvibe-usercard-avatar" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(user.username)}" width="56" height="56" decoding="async" onerror="this.style.display='none'">
            <div class="openvibe-usercard-body">
                <div class="openvibe-usercard-name">
                    <span class="${nameClass}" style="${nameColor}"${subjectAttr(user)}>${escapeHtml(ovAccountLabel(user))}</span>
                    ${roleBadge}
                </div>
                <div class="openvibe-usercard-username">@${escapeHtml(user.username)}${data.anon_number ? ` · Anon #${data.anon_number}` : ''}</div>
                ${user.bio ? `<div class="openvibe-usercard-bio">${user.bio}</div>` : ''}
                ${services ? `<div class="openvibe-usercard-services">${services}</div>` : ''}
                <div class="openvibe-usercard-divider"></div>
                <div class="openvibe-usercard-actions">${actions}</div>
            </div>
        `;
        const proofs = ovProofsRow(document, user);
        if (proofs) card.querySelector('.openvibe-usercard-body').insertBefore(proofs, card.querySelector('.openvibe-usercard-divider'));

        // Position
        // Review 6 of #904: the classic card (only when the one card cannot load) fits the window it is in, a 260 px chat
        // frame included: as wide as fits, clamped inside, and scrolling when taller than the window.
        const vw = window.innerWidth, vh = window.innerHeight;
        const w = Math.max(200, Math.min(300, vw - 16));
        card.style.width = w + 'px';
        card.style.maxHeight = Math.max(160, vh - 16) + 'px';
        card.style.overflowY = 'auto';
        card.style.left = Math.max(8, Math.min(x, vw - w - 8)) + 'px';
        card.style.top = Math.max(8, Math.min(y, vh - 408)) + 'px';

        // Overlay to close on click-outside
        const overlay = document.createElement('div');
        overlay.className = 'openvibe-usercard-overlay';
        overlay.addEventListener('click', closeCard);
        overlay.addEventListener('contextmenu', e => { e.preventDefault(); closeCard(); });

        document.body.appendChild(overlay);
        document.body.appendChild(card);
        _cardEl = { card, overlay };
        // measured: lift a card that runs off the bottom so all of it is in view
        try { const r = card.getBoundingClientRect(); if (r.bottom > vh - 8) card.style.top = Math.max(8, vh - 8 - r.height) + 'px'; } catch { /* no layout */ }
        // §Z.3: the name in the card wears its effect, hat and badge.
        wearNames(card);

        // Action handlers
        card.querySelectorAll('[data-act]').forEach(btn => {
            btn.addEventListener('click', () => {
                const act = btn.dataset.act;
                // only the item this button shows runs: one taken back, or replaced under the same id while the card was
                // open (the #904 recheck, 12-23: a press on "Add here" ran the "Remove here" put in its place), runs nothing
                const shown = act === 'site' ? shownItems.get(btn.dataset.siteId) : null;
                const siteItem = shown && _menuItems.get(shown.id) === shown ? shown : null;
                closeCard();
                if (act === 'site') {
                    if (siteItem) { try { siteItem.onSelect(user); } catch (err) { console.error('[OpenVibeUserMenu] item failed:', err); } }
                } else if (act === 'profile') {
                    const url = isSelf ? `${_config.apiBase}/my`
                        : subjectOf(user) ? 'https://openvibe.network/u/' + subjectOf(user) : `${_config.apiBase}/user/${encodeURIComponent(user.username)}`;
                    window.open(url, '_blank');
                } else if (act === 'message') {
                    // Dispatch custom event for the host app to handle
                    document.dispatchEvent(new CustomEvent('openvibe-user-action', {
                        detail: { action: act, user }
                    }));
                } else {
                    document.dispatchEvent(new CustomEvent('openvibe-user-action', {
                        detail: { action: act, user }
                    }));
                }
            });
        });
    }

    function closeCard() {
        if (_cardEl) {
            _cardEl.card.remove();
            _cardEl.overlay.remove();
            _cardEl = null;
        }
        if (root.OVUserCardSlot && root.OVUserCardSlot.close === closeCard) root.OVUserCardSlot = null;
    }
    // Review 5 of #904: the classic card is painted only by the newest open, and takes the page's one card slot (closing
    // a newer-looking modern card or dialog that is no longer the newest is the slot owner's job, never a late paint).
    function paintClassic(data, x, y, mark) {
        if (mark !== root.OVUserOpenSeq || Number(root.OVUserClosing) > 0) return;
        const prev = root.OVUserCardSlot;
        root.OVUserCardSlot = null;
        if (prev && prev.close !== closeCard) { try { prev.close(); } catch { /* already gone */ } }
        // review 8 of #904: the old card's focus restoration may have closed or opened: paint only if still the newest
        if (mark !== root.OVUserOpenSeq || root.OVUserCardSlot) return;
        renderCard(data, x, y);
        root.OVUserCardSlot = { seq: mark, close: closeCard };
    }

    // ── Public API ───────────────────────────────────────────
    const OpenVibeUserCard = {
        init(opts = {}) {
            _generation++; _cache.clear();
            Object.assign(_config, opts);
            injectStyles();
        },

        /** Attach right-click card to an element. */
        attach(el, userId) {
            el.style.cursor = 'pointer';
            el.addEventListener('contextmenu', async e => {
                e.preventDefault();
                const ticket = ++_generation, subject = subjectFor(userId, el), mark = takeOpen();
                if (await openOne(userId, el, ticket, undefined, subject, mark)) return;
                const data = await fetchUser(subject || keyOf(userId));
                if (data && ticket === _generation) paintClassic(data, e.clientX, e.clientY, mark);
            });
            // Also support click on mobile
            el.addEventListener('click', async e => {
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    const ticket = ++_generation, subject = subjectFor(userId, el), mark = takeOpen();
                    if (await openOne(userId, el, ticket, undefined, subject, mark)) return;
                    const data = await fetchUser(subject || keyOf(userId));
                    if (data && ticket === _generation) paintClassic(data, e.clientX, e.clientY, mark);
                }
            });
        },

        /** Show the card beside an element (show(user, element, { where, subject })) or at a point (show(user, x, y, { where, subject })).
         *  `user` is a name, @name, subject or Network id, or { username, subject }. */
        async show(userId, x, y, more) {
            const ticket = ++_generation;
            const anchor = x && x.nodeType === 1 ? x : { x: Number(x) || 0, y: Number(y) || 0 };
            const opts = (anchor.nodeType === 1 ? y : more) || {};
            const where = typeof opts.where === 'string' ? opts.where : undefined;
            const subject = subjectFor(userId, anchor, opts), mark = takeOpen();
            if (await openOne(userId, anchor, ticket, where, subject, mark)) return;
            const data = await fetchUser(subject || keyOf(userId));
            if (data && ticket === _generation) {
                const box = anchor.nodeType === 1 ? anchor.getBoundingClientRect() : null;
                paintClassic(data, box ? box.left : anchor.x, box ? box.bottom + 6 : anchor.y, mark);
            }
        },

        close() {
            root.OVUserClosing = (Number(root.OVUserClosing) || 0) + 1;   // review 11 of #904: nothing opens while this runs
            try {
            _generation++;
            if (_bridgeClose) { const c = _bridgeClose; _bridgeClose = null; c(); }
            closeCard();
            const slot = root.OVUserCardSlot;   // whatever path holds the one card slot (review 5 of #904)
            if (slot) { root.OVUserCardSlot = null; try { slot.close(); } catch { /* already gone */ } }
            takeOpen();   // reviews 6-7 of #904: after closing, so nothing still on its way, nor set off by focus restoration, opens
            // review 10 of #904: and whatever a synchronous open claimed during that closing (older number) is closed too
            const late = root.OVUserCardSlot;
            if (late && late.seq < root.OVUserOpenSeq) { root.OVUserCardSlot = null; try { late.close(); } catch { /* already gone */ } }
            } finally { root.OVUserClosing = Math.max(0, (Number(root.OVUserClosing) || 1) - 1); }
        },
        clearCache() { _generation++; _cache.clear(); },

        /** Apply name effect CSS class to an element. */
        applyNameEffect(el, effectName) {
            if (!effectName) return;
            el.classList.add(`openvibe-name-fx-${effectName}`);
        },
    };

    const OpenVibeUserMenu = {
        /** Add a host site's safe action to the shared user card. Returns an unregister function. */
        register({ id, label, icon, onSelect } = {}) {
            const key = String(id || '');
            if (!/^[a-zA-Z0-9_-]{1,48}$/.test(key) || typeof label !== 'string' || !label.trim() || typeof onSelect !== 'function') {
                throw new TypeError('register requires an id, label and onSelect function');
            }
            const item = { id: key, label: label.trim().slice(0, 80), icon: typeof icon === 'string' ? icon.slice(0, 8) : '', onSelect };
            _menuItems.set(key, item);
            if (root.OVUser) bridgeItem(root.OVUser, item);
            return () => {
                if (_menuItems.get(key) !== item) return;
                _menuItems.delete(key);
                const b = _bridged.get(key); if (b) { b(); _bridged.delete(key); } _bridgedTo.delete(key);
            };
        },
        /** The registered items (ov-user.js shows them on every card, however it opened). */
        items() { return [..._menuItems.values()].map((it) => ({ id: it.id, label: it.label, icon: /^[a-z][a-z0-9-]{1,40}$/.test(it.icon || '') ? it.icon : (EMOJI_ICON[String(it.icon || '').replace(/\uFE0F/g, '')] || ''), onSelect: it.onSelect })); },
        unregister(id) {
            const key = String(id || '');
            const b = _bridged.get(key); if (b) { b(); _bridged.delete(key); } _bridgedTo.delete(key);
            return _menuItems.delete(key);
        },
        attach: (...args) => OpenVibeUserCard.attach(...args),
        show: (...args) => OpenVibeUserCard.show(...args),
        close: () => OpenVibeUserCard.close(),
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = OpenVibeUserCard;
    if (typeof module !== 'undefined' && module.exports) module.exports.OpenVibeUserMenu = OpenVibeUserMenu;
    root.OpenVibeUserCard = OpenVibeUserCard;
    root.OpenVibeUserMenu = OpenVibeUserMenu;

})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
