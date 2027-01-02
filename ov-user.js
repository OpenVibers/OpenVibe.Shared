/* The public user card (ask 287, the owner: "one user card … across all sites … level … live streams … like Discord, but
 * way better"). Its look, 4.202.0: a banner from the person's own picture (blurred, tinted by their name's hue), the face
 * with its ring (red while live), the name and @handle, Live now as the first action when they are, level / streak /
 * badges / followers as chips, the sites they used this week, and the way to their profile and channel. Opened from a
 * mention or a face (OVUser.bind), it sits in the one window (ov-window.js, a panel beside what was pressed; a sheet on
 * a phone), loaded from beside this file.
 * OVUser.card(host, { username }) -> { ready, refresh(), destroy() }
 * Nothing mounts or intercepts clicks merely by loading this file. */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OVUser = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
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
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers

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

    const NETWORK = 'https://openvibe.network';
    const USER_REV = { 'ov-window.js': '2bdef0b671fe', 'ov-user.css': '93a11869a5ec' };
    const selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function styles(doc) { cssLink('ovu-styles', 'ov-user.css', USER_REV['ov-user.css'], doc); }
    // The banner's hue: from the name, so a person's card always wears the same colour.
    const hueOf = (name) => { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
    const compact = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
    let windowLoad = null;
    function needWindow() {
        // 4.476.0 (review of #904: two quick cold opens made two windows): one load, shared by every open waiting on it.
        if (root.OVWindow) return Promise.resolve(root.OVWindow);
        if (windowLoad) return windowLoad;
        return (windowLoad = new Promise((ok) => {
            if (root.OVWindow) return ok(root.OVWindow);
            const m = /^(https?:\/\/[^?#]*\/)ov-user(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m || typeof document === 'undefined') return ok(null);
            const sc = document.createElement('script');
            sc.src = m[1] + 'ov-window.js' + (USER_REV['ov-window.js'] ? '?v=' + USER_REV['ov-window.js'] : '');
            sc.onload = () => ok(root.OVWindow || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        }).then((W) => { if (!W) windowLoad = null; return W; }));   // a failed load is tried again next time
    }
    const mounts = new WeakMap();
    // Review 4 of #904: one open counter for the page, shared with user-card.js (which counts a click before this file may
    // have loaded): whatever opened last wins, and an older open that resolves late opens nothing.
    const nextOpen = () => (root.OVUserOpenSeq = (Number(root.OVUserOpenSeq) || 0) + 1);
    // Review 5 of #904 ("one latest-open token and one cleanup owner"): one card slot for the page, whatever paints the
    // card (this file's window or dialog, user-card.js's classic card). A path takes it only with the newest open number
    // and closes whatever held it; its own close gives it back.
    // Review 11 of #904: while a close() runs (either API), nothing may claim the slot: dismissing a card restores focus,
    // and a modal that focus starts synchronously would restore focus again and start the next one.
    const closingNow = () => Number(root.OVUserClosing) > 0;
    const takeSlot = (seq, close) => {
        if (closingNow() || seq !== root.OVUserOpenSeq) return false;
        const prev = root.OVUserCardSlot;
        root.OVUserCardSlot = null;
        if (prev && prev.close !== close) { try { prev.close(); } catch { /* already gone */ } }
        // review 8 of #904: closing the old card restores focus, which can fire a close() or a newer open: claim the slot
        // only if this open is still the newest after that, so nothing paints without owning it
        if (seq !== root.OVUserOpenSeq || root.OVUserCardSlot) return false;
        root.OVUserCardSlot = { seq, close };
        return true;
    };
    const giveSlot = (close) => { if (root.OVUserCardSlot && root.OVUserCardSlot.close === close) root.OVUserCardSlot = null; };
    // Review 3 of #904: the account a site rendered on (or around) a name, so every open path binds the card to it.
    const renderedSubject = (el) => { if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return null; const v = el.getAttribute('data-ov-subject') || (el.closest && el.closest('[data-ov-subject]') ? el.closest('[data-ov-subject]').getAttribute('data-ov-subject') : null); return v && SUBJECT_RE.test(v) ? v : null; };
    // 4.476.0 (the owner, 12-19, on Chat's clipped name pop: "the same universal shared menu across all sites … lets you DM
    // them, voice call … all the cool features interconnected"): a site adds its own actions to the one card (Chat:
    // Mention; a room's moderation for its moderators), shown under Network's as "On this site". OpenVibeUserMenu.register
    // (user-card.js) feeds the same list. onSelect gets the person as the card read them; `when(person)` may hide an item.
    const ITEMS = new Map();
    function register({ id, label, icon, onSelect, when, legacy } = {}) {
        const key = String(id || '');
        if (!/^[a-zA-Z0-9_-]{1,48}$/.test(key) || typeof label !== 'string' || !label.trim() || typeof onSelect !== 'function') {
            throw new TypeError('OVUser.register: pass an id, a label and an onSelect function');
        }
        const item = { id: key, label: label.trim().slice(0, 80), icon: typeof icon === 'string' && /^[a-z][a-z0-9-]{1,40}$/.test(icon) ? icon : '',
            onSelect, when: typeof when === 'function' ? when : null, legacy: !!legacy };
        // review 4 of #904: an item bridged from the old API never replaces a site's own item with the same id
        const have = ITEMS.get(key);
        if (item.legacy && have && !have.legacy) return () => {};
        ITEMS.set(key, item);
        return () => { if (ITEMS.get(key) === item) ITEMS.delete(key); };
    }
    // Review 3 of #904: items a page registered through the old API (OpenVibeUserMenu) before this file loaded count on every
    // card, however it opened; this file's own registration wins for the same id.
    function registered() {
        const legacy = (() => { try { const M = root.OpenVibeUserMenu; return M && typeof M.items === 'function' ? M.items() : []; } catch { return []; } })();
        const all = new Map();
        for (const it of legacy) if (it && /^[a-zA-Z0-9_-]{1,48}$/.test(String(it.id || '')) && typeof it.label === 'string' && typeof it.onSelect === 'function') all.set(it.id, { id: it.id, label: it.label.slice(0, 80), icon: /^[a-z][a-z0-9-]{1,40}$/.test(it.icon || '') ? it.icon : '', onSelect: it.onSelect, when: null });
        for (const it of ITEMS.values()) all.set(it.id, it);
        return all;
    }
    function siteItems(section, person) {
        const doc = section.ownerDocument;
        // A site item never repeats an action Network already put on the card (review of #904: Chat's own Message and
        // Add friend showed twice): the same id or the same words is the same action.
        const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const taken = new Set(['profile', 'channel', 'send message', 'view profile']);
        for (const x of Array.isArray(person.actions) ? person.actions : []) { if (x && x.id) taken.add(norm(x.id)); if (x && x.label) taken.add(norm(x.label)); }
        // Review 2 of #904 (a pending or accepted friendship showed Chat's Add friend beside Requested / Unfriend): one of a
        // family on the card stands for the whole family.
        const FAMILIES = [['message', 'send message', 'dm', 'direct message', 'chat dm', 'chat message'],
            ['add friend', 'friend', 'unfriend', 'requested', 'cancel request', 'accept', 'befriend'],
            ['follow', 'unfollow', 'following'], ['mute', 'unmute'], ['block', 'unblock'], ['report', 'reported'],
            ['profile', 'view profile', 'open profile'], ['call', 'voice call', 'ring']];
        for (const fam of FAMILIES) if (fam.some((w) => taken.has(w))) for (const w of fam) taken.add(w);
        const all = registered();
        const shows = (it) => { try { return !it.when || it.when({ ...person }) !== false; } catch { return false; } };
        const here = [...all.values()].filter((it) => !(taken.has(norm(it.id)) || taken.has(norm(it.label))) && shows(it));
        if (!here.length) return;
        const row = element(doc, 'div', undefined, 'ovu-here'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'On this site');
        for (const it of here) {
            const b = element(doc, 'button', undefined, ''); b.type = 'button';
            if (it.icon) { const i = element(doc, 'i'); i.setAttribute('data-ov-icon', it.icon); i.setAttribute('aria-hidden', 'true'); b.appendChild(i); }
            b.appendChild(element(doc, 'span', it.label));
            // the card closes before the item runs (as the classic card's does): its window gives the focus back to the name
            // that opened it, so an item that moves the focus (a Mention into the composer) keeps it. The item is the one
            // registered now (as the classic card looks it up at the press): one the site took back while the card was open
            // (it signed out, left the room its moderation was for) runs nothing, and so does one it replaced under the same id
            // (the #904 recheck, 12-23: "Add here" taken back and "Remove here" registered in its place made a press on the
            // still-shown "Add here" run "Remove here"): only the item this button shows runs.
            b.addEventListener('click', () => {
                if (typeof section.__ovuDone === 'function') section.__ovuDone();
                const now = registered().get(it.id);
                if (!now || !(now === it || (now.label === it.label && now.onSelect === it.onSelect)) || !shows(now)) return;
                try { now.onSelect({ ...person }); } catch (err) { console.error('[OVUser] a site item failed:', err); }
            });
            row.appendChild(b);
        }
        section.appendChild(row);
    }
    const bindings = new WeakMap();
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
    // The attribute a name wears, when the data carries a subject. Never invented.
    const setSubject = (node, data) => { const s = subjectOf(data); if (s && node && node.setAttribute) node.setAttribute('data-ov-subject', s); return node; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };
    const usernameOf = value => typeof value === 'string' && /^[A-Za-z0-9_]{3,24}$/.test(value.replace(/^@/, '')) ? value.replace(/^@/, '') : null;
    function safeUrl(value) {
        try {
            const u = new URL(value);
            return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
        } catch { return null; }
    }
    function element(doc, tag, text, className) {
        const el = doc.createElement(tag);
        if (text !== undefined) el.textContent = String(text);
        if (className) el.className = className;
        return el;
    }
    // Plan new 194 (Live#332's offer, on every site): a Follow made on this card offers alerts on this device, only where
    // push is supported, not already on and not blocked, and never within 30 days of "Not now". The browser's prompt opens
    // only from the button; the bar's notification layer (OpenVibeNotifications) subscribes, the same path as the bell's
    // switch. No layer on the page, no offer.
    // An offer the person closed (Not now, Close) never comes back on a re-render; one still unanswered does.
    const ALERTS_DECLINED_KEY = 'ov_live_alerts_declined_at', ALERTS_QUIET_MS = 30 * 24 * 3600 * 1000, offersClosed = new WeakSet();
    async function offerAlerts(doc, name, alive) {
        const N = root.OpenVibeNotifications;
        if (!N || typeof N.pushStatus !== 'function' || typeof N.enablePush !== 'function') return null;
        try { if (Date.now() - (Number(root.localStorage.getItem(ALERTS_DECLINED_KEY)) || 0) < ALERTS_QUIET_MS) return null; } catch { /* no storage: offer it */ }
        let st;
        try { st = await N.pushStatus(); } catch { return null; }
        if (!st || !st.supported || st.subscribed || st.permission === 'denied') return null;
        if (!alive()) return null;
        const box = element(doc, 'div', undefined, 'ovu-offer'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Alerts on this device');
        // The answer is read out where it appears, and a pressed button that goes away hands focus on inside the card,
        // never to the page's <body> (a keyboard or screen reader user was left outside the card's window).
        const text = element(doc, 'p', `Turn on alerts on this device? You'll get one when ${name} goes live, even with this site closed.`);
        text.setAttribute('aria-live', 'polite'); text.tabIndex = -1;
        const acts = element(doc, 'div', undefined, 'ovu-offer-acts');
        const later = element(doc, 'button', 'Not now', 'is-quiet'); later.type = 'button';
        const on = element(doc, 'button', 'Turn on alerts', 'is-main'); on.type = 'button';
        acts.append(later, on); box.append(text, acts);
        // Focus is still ours when it sits in the box, or fell to <body> when the pressed button was disabled or removed.
        const focusedHere = () => { const a = doc.activeElement; return !a || a === doc.body || box.contains(a); };
        later.addEventListener('click', () => {
            try { root.localStorage.setItem(ALERTS_DECLINED_KEY, String(Date.now())); } catch { /* nothing to remember it in */ }
            const card = box.closest('.ovu'), mine = focusedHere();
            offersClosed.add(box); box.remove();
            if (!mine || !card) return;
            let next = card.querySelector('.ovu-more button:not(:disabled)');
            if (!next) { next = card; if (!card.hasAttribute('tabindex')) card.tabIndex = -1; }
            next.focus();
        });
        on.addEventListener('click', async () => {
            const pressed = box.contains(doc.activeElement);
            on.disabled = true; later.disabled = true;
            try {
                await N.enablePush();
                const mine = pressed && focusedHere();
                text.textContent = `Alerts are on for this device. You'll hear when ${name} or anyone else you follow goes live.`;
                acts.remove();
                if (mine && box.isConnected) text.focus();
            } catch (err) {
                const mine = pressed && focusedHere();
                text.textContent = (err && err.message) || 'Alerts could not be turned on in this browser.';
                on.remove(); later.disabled = false; later.textContent = 'Close';
                if (mine && box.isConnected) later.focus();
            }
        });
        return box;
    }
    function link(doc, label, url) {
        const safe = safeUrl(url);
        if (!safe) return null;
        const a = element(doc, 'a', label, 'ovk-btn ovk-btn--quiet');
        a.href = safe;
        return a;
    }
    // 01-01 (the owner, 12-31: "account links for everything like github and tiktok"): the profiles a person proved with a
    // code (Network's server/identity/code-links.js) are a badge and a link on their card, with the place's mark. Network
    // decides who sees them: the card draws what its read carried, either the card list's `linked_services` entries marked
    // `proof: 'code'` ({ service: 'code:gitlab', service_username, url }) or the page's `code_links` ({ place, label, handle,
    // url, mark }). It never reads them from anywhere else. A badge is never a way to sign in. The card sits on other
    // people's pages, so a badge is not rel="me" there (only /@name, the person's own page, says that).
    const PROOF_PLACES = { gitlab: ['GitLab', 'brand', 'gitlab'], forgejo: ['', 'icon', 'branch'], mastodon: ['Mastodon', 'brand', 'mastodon'],
        bluesky: ['Bluesky', 'brand', 'bluesky'], lichess: ['Lichess', 'icon', 'game'], website: ['', 'icon', 'globe'], lemmy: ['Lemmy', 'icon', 'group'],
        peertube: ['PeerTube', 'brand', 'peertube'], huggingface: ['Hugging Face', 'icon', 'robot'], nostr: ['Nostr', 'icon', 'key'] };
    const MARK_SLUG = /^[a-z][a-z0-9-]{1,40}$/;
    const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
    function proofsOf(person) {
        const out = [], seen = new Set();
        const listed = [...(Array.isArray(person.code_links) ? person.code_links : []), ...(Array.isArray(person.linked_services) ? person.linked_services : [])];
        for (const l of listed) {
            if (!l || l.proof !== 'code' || out.length >= 12) continue;
            const url = safeUrl(l.url);
            const place = String(l.place || l.service || '').toLowerCase().replace(/^code:/, '');
            if (!url || !MARK_SLUG.test(place) || seen.has(place)) continue;
            seen.add(place);
            const host = new URL(url).hostname, known = PROOF_PLACES[place], name = clip(l.service_username, 80).replace(/^@/, '');
            const handle = typeof l.handle === 'string' ? clip(l.handle, 80) : !name || place === 'website' ? ''
                : ['mastodon', 'lemmy', 'peertube'].includes(place) ? `@${name}@${host}` : place === 'nostr' ? name : `@${name}`;
            const carried = l.mark && typeof l.mark === 'object' ? (MARK_SLUG.test(l.mark.brand || '') ? ['brand', l.mark.brand] : MARK_SLUG.test(l.mark.icon || '') ? ['icon', l.mark.icon] : null) : null;
            out.push({ label: clip(l.label, 60) || (known && known[0]) || host, handle, url, mark: known ? known.slice(1) : carried || ['icon', 'link'] });
        }
        return out;
    }
    function proofsRow(doc, person) {
        const proofs = proofsOf(person);
        if (!proofs.length) return null;
        const nav = element(doc, 'nav', undefined, 'ovu-proofs'); nav.setAttribute('aria-label', `@${person.username} elsewhere`);
        const list = element(doc, 'ul');
        for (const p of proofs) {
            const a = element(doc, 'a'); a.href = p.url; a.rel = 'ugc nofollow noopener noreferrer';
            a.title = 'Linked with a code put on this profile';
            const m = element(doc, 'span', undefined, 'ovu-proof-i'); m.setAttribute('aria-hidden', 'true');
            const i = element(doc, 'i'); i.setAttribute(p.mark[0] === 'brand' ? 'data-ov-brand' : 'data-ov-icon', p.mark[1]);
            i.setAttribute('data-fb', p.label.charAt(0).toUpperCase()); m.appendChild(i);
            const t = element(doc, 'span', p.label, 'ovu-proof-t');
            if (p.handle) { t.append(' '); t.appendChild(element(doc, 'small', p.handle)); }
            a.append(m, t);
            const li = element(doc, 'li'); li.appendChild(a); list.appendChild(li);
        }
        nav.appendChild(list);
        return nav;
    }
    function render(section, person) {
        const doc = section.ownerDocument;
        section.replaceChildren();
        section.setAttribute('aria-label', `User @${person.username}`);
        section.style.setProperty('--ovu-h', String(hueOf(person.username)));
        const avatar = safeUrl(person.avatar_url);
        const banner = element(doc, 'div', undefined, 'ovu-banner');
        if (avatar && !/["'()\\\s]/.test(avatar)) banner.style.setProperty('--ovu-bg', `url("${avatar}")`);
        section.appendChild(banner);
        const head = element(doc, 'div', undefined, 'ovu-head');
        const live = person.live && person.live.now === true;
        const face = element(doc, 'span', undefined, `ovu-face${live ? ' is-live' : ''}`);
        // Item 124: or their name's drawing, living at this size, where the page has faces 'names' (navbar.js OV.face).
        const drawn = (broken) => root.OV && typeof root.OV.face === 'function' && root.OV.face(face, person, 76, broken);
        if (avatar) { const img = doc.createElement('img'); img.src = avatar; img.alt = ''; img.decoding = 'async'; img.addEventListener('error', () => { img.remove(); face.textContent = person.username[0].toUpperCase(); drawn(true); }); face.appendChild(img); }
        else { face.textContent = person.username[0].toUpperCase(); drawn(false); }
        const names = element(doc, 'div', undefined, 'ovu-names');
        // §Z.3: the name wears its effect, hat and badge. The name text sits in its own span, so the hat stands beside
        // the name (not on a line of its own) and the heading keeps its own block.
        const title = element(doc, 'h2', undefined, 'ovu-name');
        const who = setSubject(element(doc, 'span', ovAccountLabel(person)), person);
        title.appendChild(who);
        names.appendChild(title);
        names.appendChild(element(doc, 'p', `@${person.username}`, 'ovu-handle'));
        head.append(face, names);
        section.appendChild(head);
        // 4.476.0: where the site met this person ("in Maticus's room", "on Twitch"), in the site's own words.
        if (typeof section.__ovuWhere === 'string' && section.__ovuWhere.trim()) section.appendChild(element(doc, 'p', section.__ovuWhere.trim().slice(0, 140), 'ovu-where'));
        // §Z.3: the name in the card wears its effect, hat and badge.
        wearNames(section);
        if (live) {
            const a = link(doc, 'Live now', person.live.url);
            if (a) { a.className = 'ovu-live'; if (typeof person.live.where === 'string' && person.live.where) a.appendChild(element(doc, 'small', `on ${person.live.where}`)); section.appendChild(a); }
        } else if (person.live && person.live.now === false) section.appendChild(element(doc, 'p', 'Not live right now', 'ovu-state'));
        const chips = element(doc, 'ul', undefined, 'ovu-chips');
        for (const [key, label] of [['level', 'Level'], ['streak', 'day streak'], ['badges_count', 'badges'], ['followers', 'followers']]) {
            const value = person[key];
            if (!Number.isSafeInteger(value) || value < 0) continue;
            const li = element(doc, 'li');
            if (key === 'level') { li.append(label + ' '); li.appendChild(element(doc, 'b', value)); }
            else { li.appendChild(element(doc, 'b', compact(value))); li.append(` ${key === 'streak' && value === 1 ? 'day streak' : key === 'badges_count' && value === 1 ? 'badge' : key === 'followers' && value === 1 ? 'follower' : label}`); }
            chips.appendChild(li);
        }
        if (chips.childNodes.length) section.appendChild(chips);
        const proofs = proofsRow(doc, person);
        if (proofs) section.appendChild(proofs);
        if (Array.isArray(person.active_sites)) {
            const list = element(doc, 'ul', undefined, 'ovu-sites');
            for (const site of person.active_sites) {
                if (!site || typeof site.name !== 'string') continue;
                const a = link(doc, site.name, site.url);
                if (a) { a.className = ''; const li = element(doc, 'li'); li.appendChild(a); list.appendChild(li); }
            }
            if (list.childNodes.length) { const sec = element(doc, 'div', undefined, 'ovu-sec'); sec.append(element(doc, 'h3', 'This week'), list); section.appendChild(sec); }
        }
        const acts = element(doc, 'div', undefined, 'ovu-acts');
        const pinned = subjectOf(person);
        for (const [label, url] of [['Profile', pinned ? NETWORK + '/u/' + pinned : person.profile_url],
            ['Channel', pinned && person.channel_url ? 'https://openvibe.live/u/' + pinned : person.channel_url]]) {
            const a = link(doc, label, url);
            if (a) { a.className = ''; acts.appendChild(a); }
        }
        if (acts.childNodes.length) section.appendChild(acts);
        // 4.242.0 (plan §Y.1 A2): what this viewer can do with this person, as Network computed it for their token:
        // Message, Follow, Add friend, Tip, Watch together, Mute, Block, Report, and staff tools by capability. A link
        // opens; an action calls Network with the viewer's token, then the card reads itself again for the new state.
        const more = Array.isArray(person.actions) ? person.actions.filter((x) => x && x.id && x.label && !['profile', 'channel'].includes(x.id)).slice(0, 14) : [];
        if (more.length && section.__ovuAct && pinned) {
        const row = element(doc, 'div', undefined, 'ovu-more'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Actions');
        const MAIN = new Set(['follow', 'add-friend']), QUIET = new Set(['unfollow', 'unmute', 'unblock', 'unfriend', 'cancel-request', 'mute']), DANGER = new Set(['block', 'report']);
        for (const x of more) {
            const cls = MAIN.has(x.id) ? 'is-main' : DANGER.has(x.id) ? 'is-quiet is-danger' : QUIET.has(x.id) ? 'is-quiet' : '';
            const followColour = x.id === 'follow' ? 'follow' : x.id === 'unfollow' ? 'following' : null;
            if (x.href) { const a = link(doc, String(x.label).slice(0, 40), x.href); if (a) { a.className = cls; if (followColour) a.setAttribute('data-ov-small-action', followColour); row.appendChild(a); } continue; }
            if (!/^(PUT|POST|DELETE)$/.test(String(x.method || '')) || !/^\/api\/v1\/[A-Za-z0-9_\/%.-]{1,200}$/.test(String(x.path || ''))) continue;
            // Do not dispatch an old producer's name-addressed action after reassignment.
            if (!x.path.split('/').includes(pinned) && x.body?.target !== pinned) continue;
            const b = element(doc, 'button', String(x.label).slice(0, 40), cls); b.type = 'button';
            if (followColour) b.setAttribute('data-ov-small-action', followColour);
            if (x.id === 'report' && x.state && x.state.reported) { b.textContent = 'Reported'; b.disabled = true; }
            b.addEventListener('click', () => section.__ovuAct(x, b));
            row.appendChild(b);
        }
        if (row.childNodes.length) section.appendChild(row);
        }
        siteItems(section, person);
    }
    function card(host, options = {}) {
        const username = usernameOf(options.username);
        if (!host?.ownerDocument || typeof host.replaceChildren !== 'function') throw new TypeError('OVUser.card: pass a host element');
        if (!username) throw new TypeError('OVUser.card: use a username of 3–24 letters, digits or underscores');
        mounts.get(host)?.destroy();
        const doc = host.ownerDocument;
        styles(doc);
        const section = element(doc, 'section', undefined, 'ovu');
        section.setAttribute('data-ov-user-card', '');
        if (typeof options.where === 'string') section.__ovuWhere = options.where;
        if (typeof options.onDone === 'function') section.__ovuDone = options.onDone;
        host.replaceChildren(section);
        let generation = 0, controller, disposed = false;
        let expected = options.subject_id ?? host.getAttribute?.('data-ov-subject');
        if (expected != null && (typeof expected !== 'string' || !SUBJECT_RE.test(expected))) throw new TypeError('invalid Network subject');
        let version = 0, offerNext = false, offerBox = null, followed = false;
        const profile = () => expected ? NETWORK + '/u/' + expected : NETWORK + '/@' + username.toLowerCase();
        const api = {
            ready: null,
            offer: null,   // after a Follow: the alerts offer (a promise of its element, or null when not offered)
            refresh() {
                if (disposed) return Promise.resolve(null);
                const ticket = ++generation;
                followed = false;
                controller?.abort();
                const request = controller = new AbortController();
                const timer = setTimeout(() => request.abort(), 8000);
                const status = element(doc, 'div', undefined, 'ovu-wait'); status.setAttribute('role', 'status'); status.setAttribute('aria-label', 'Loading the profile');
                status.append(element(doc, 'i'), element(doc, 'i'), element(doc, 'i'));
                section.style.setProperty('--ovu-h', String(hueOf(username)));
                section.replaceChildren(element(doc, 'div', undefined, 'ovu-banner'), status); section.setAttribute('aria-busy', 'true');
                const transport = options.fetchImpl || ((...args) => root.fetch(...args));
                const fetcher = (...args) => ovNetworkFetch(transport, ...args);
                const base = String(options.networkUrl || NETWORK).replace(/\/+$/, '');
                const url = `${base}/api/v1/people/${encodeURIComponent(username)}/card`;
                // 4.242.0: with the viewer's token (the page's, or the bar's), so Network can say what they may do.
                const tok = (() => { try { const t = typeof options.token === 'function' ? options.token() : options.token; if (t) return String(t); const N = root.OpenVibeNavbar; return N && typeof N.viewerToken === 'function' ? N.viewerToken() : ''; } catch { return ''; } })();
                const auth = tok ? { Authorization: `Bearer ${tok}` } : {};
                section.__ovuAct = tok ? async (x, button) => {
                    if (disposed || ticket !== generation || !expected) return;
                    if (button) button.disabled = true;
                    try {
                        const r = await fetcher(`${base}${x.path}`, { method: x.method, credentials: 'omit', headers: Object.assign({ Accept: 'application/json' }, x.body ? { 'Content-Type': 'application/json' } : {}, auth), body: x.body ? JSON.stringify(x.body) : undefined });
                        if (!r.ok) throw new Error(String(r.status));
                        if (x.id === 'follow') offerNext = true;
                        api.refresh();
                    } catch { if (button) { button.disabled = false; button.textContent = 'Try again'; } }
                } : null;
                const read = (name) => fetcher(`${base}/api/v1/people/${encodeURIComponent(name)}/card`, { credentials: 'omit', cache: 'no-store',
                    headers: Object.assign({ Accept: 'application/json' }, auth), signal: request.signal })
                    .then(async (r) => (r && r.ok ? r.json().catch(() => null) : null));
                // Review 3 of #904: with a known account, a stale handle (renamed, or the name now someone else's) recovers
                // by the account: Network's card read by subject gives the current name, and the card reads that.
                const currentName = (subject) => fetcher(`${base}/api/users/${subject}/card`, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: request.signal })
                    .then(async (r) => { const d = r && r.ok ? await r.json().catch(() => null) : null; const u = d && d.user; return u && subjectOf(u) === subject ? usernameOf(u.username) : null; })
                    .catch(() => null);
                api.ready = Promise.resolve().then(async () => {
                    let person = await read(username);
                    if (expected && (!person || subjectOf(person) !== expected)) {
                        const now = await currentName(expected);
                        if (now && now.toLowerCase() !== String((person && person.username) || username).toLowerCase()) person = await read(now);
                    }
                    return person;
                })
                    .then(async person => {
                        if (!person || !usernameOf(person.username)) throw new Error('Profile unavailable');
                        if (disposed || ticket !== generation) return null;
                        const subject = subjectOf(person);
                        if (expected && subject !== expected) throw new Error('Profile unavailable');
                        if (version && (!Number.isSafeInteger(person.identity_version) || person.identity_version < version)) throw new Error('Profile unavailable');
                        expected = subject;
                        version = person.identity_version || 0;
                        if (person.display_name !== undefined) person = { ...person, display_name: ovAccountLabel(person) };
                        render(section, person);
                        // An action answered after the Follow (Mute pressed first, on a slow Network) re-renders the card: an
                        // unanswered offer stays while the card still shows the person followed, and goes with an Unfollow.
                        followed = !(Array.isArray(person.actions) && person.actions.some((x) => x && x.id === 'follow'));
                        if (offerNext) {
                            offerNext = false; offerBox = null;
                            const asked = api.offer = offerAlerts(doc, ovAccountLabel(person), () => !disposed).then((box) => {
                                if (!box || asked !== api.offer) return null;
                                offerBox = box;
                                if (!followed || disposed) return null;
                                section.appendChild(box);
                                return box;
                            });
                        } else if (offerBox && followed && !offersClosed.has(offerBox)) section.appendChild(offerBox);
                        else offerBox = null;
                        return person;
                    }).catch(() => {
                        if (!disposed && ticket === generation) {
                            const message = element(doc, 'p', 'The profile did not load.', 'ovu-none'); message.setAttribute('role', 'status');
                            const acts = element(doc, 'div', undefined, 'ovu-acts'); const a = link(doc, 'Open the profile', profile()); if (a) { a.className = ''; acts.appendChild(a); }
                            section.replaceChildren(element(doc, 'div', undefined, 'ovu-banner'), message, acts);
                        }
                        return null;
                    }).finally(() => {
                        clearTimeout(timer);
                        if (!disposed && ticket === generation) section.removeAttribute('aria-busy');
                    });
                return api.ready;
            },
            destroy() {
                if (disposed) return;
                disposed = true; generation++; controller?.abort();
                section.remove();
                if (mounts.get(host) === api) mounts.delete(host);
            },
        };
        mounts.set(host, api);
        api.refresh();
        return api;
    }
    /** Delegated hook: marked mentions/avatars and profile links; call only when the site opts in. */
    function bind(scope, options = {}) {
        if (!scope?.addEventListener) throw new TypeError('OVUser.bind: pass a document or element');
        bindings.get(scope)?.();
        const doc = scope.ownerDocument || scope;
        let close = null, disposed = false;
        // review 6 of #904: where no card can open (no window, no dialog support), the click still goes where its link goes
        const follow = (trigger) => { try { const a = trigger && trigger.closest && trigger.closest('a[href]'); if (a && a.href && !disposed) (root.location || {}).assign?.(a.href); } catch { /* nowhere to go */ } };
        function open(username, trigger) {
            if (closingNow()) return true;   // review 11 of #904: consumed during a close: nothing opens, the link is not followed
            // review 9 of #904: the number is taken before the previous card of this binding closes, so a close() fired by
            // its focus restoration cancels this open instead of being overtaken by it
            const ticket = nextOpen();
            close?.();
            if (ticket !== root.OVUserOpenSeq) return true;
            if (root.OVWindow || selfSrc) {
                // Review 2 of #904: two cold opens made two windows, and an unbind could still open one late.
                needWindow().then((W) => {
                    if (disposed || ticket !== root.OVUserOpenSeq) return;
                    if (!W) { if (!openDialog(username, trigger, ticket)) follow(trigger); return; }
                    const host = element(doc, 'div');
                    let win = null, gone = false, mounted = null;
                    const cleanup = () => { if (gone) return; gone = true; if (mounted) mounted.destroy(); if (win) { const w = win; win = null; w.close(); } if (close === cleanup) close = null; giveSlot(cleanup); };
                    if (!takeSlot(ticket, cleanup)) { gone = true; return; }
                    close = cleanup;
                    // the #904 recheck (12-22): a site item chosen on the card closes it (onDone), as OVUser.show's does, so a
                    // second press never runs it again
                    // review 6 of #904: the window's own X runs the same cleanup (the slot is given back), and a card or window
                    // that fails to build leaves nothing behind but the profile link
                    try {
                        mounted = card(host, { ...options, username, subject_id: renderedSubject(trigger) ?? options.subject_id, onDone: cleanup });
                        const w = W.open({ id: 'ov-user-card', kind: 'panel', size: 'sm', bare: true, title: `@${username}`, body: host, from: trigger, onClose: () => { win = null; cleanup(); } });
                        // review 9 of #904: a close() during the window's initial focus already ran cleanup: close what was opened
                        if (gone) { try { w && w.close(); } catch { /* already gone */ } } else win = w;
                    // review 12 of #904: the link is followed only if no close() ran while cleanup restored focus
                    } catch { if (!gone) { const t = root.OVUserOpenSeq; cleanup(); if (t === root.OVUserOpenSeq && !closingNow()) follow(trigger); } }
                });
                return true;
            }
            return openDialog(username, trigger, ticket);
        }
        function openDialog(username, trigger, seq) {
            const dialog = element(doc, 'dialog');
            if (typeof dialog.showModal !== 'function') return false;
            dialog.setAttribute('aria-label', `User @${username}`);
            const dismiss = element(doc, 'button', 'Close', 'ovk-btn ovk-btn--quiet ovu-close'); dismiss.type = 'button';
            const host = element(doc, 'div');
            dialog.append(dismiss, host); doc.body.appendChild(dialog);
            let gone = false, mounted = null;
            // review 7 of #904: give the slot back first and restore focus last, so whatever focus sets off is newer
            const cleanup = () => {
                if (gone) return;
                gone = true;
                giveSlot(cleanup);
                if (close === cleanup) close = null;
                if (mounted) mounted.destroy();
                dialog.remove();
                trigger.focus?.();
            };
            // review 5 of #904: the fallback dialog holds the one slot too, so the next open of any kind closes it
            if (!takeSlot(seq, cleanup)) { gone = true; dialog.remove(); return true; }   // cancelled: consumed, the link is not followed (review 11)
            close = cleanup;
            // reviews 7-8 of #904: the card is built after its cleanup exists; a builder or showModal that throws leaves
            // nothing behind, and the click goes where its link goes
            try {
                mounted = card(host, { ...options, username, subject_id: renderedSubject(trigger) ?? options.subject_id, onDone: cleanup });
                dismiss.addEventListener('click', cleanup);
                dialog.addEventListener('cancel', cleanup);
                dialog.addEventListener('close', cleanup);
                dialog.addEventListener('click', event => { if (event.target === dialog) cleanup(); });
                if (gone) return true;   // review 9 of #904: closed while it was being built
                dialog.showModal();
                // a close() during showModal's initial focus already ran cleanup: make sure the dialog is shut and gone
                if (gone) { try { if (dialog.open) dialog.close(); } catch { /* already shut */ } dialog.remove(); }
            } catch { if (!gone) { const t = root.OVUserOpenSeq; cleanup(); if (t === root.OVUserOpenSeq && !closingNow()) follow(trigger); } else dialog.remove(); return true; }   // review 12 of #904
            return true;
        }
        function handle(event) {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            if (event.type === 'click' && event.button > 0) return;
            const target = event.target?.closest?.('[data-ov-user], [data-username], a[href]');
            if (!target || target.closest('[data-ov-user-card]')) return;
            if (event.type === 'keydown' && (!['Enter', ' '].includes(event.key) || ['A', 'BUTTON'].includes(target.tagName) || event.repeat)) return;
            let username = usernameOf(target.getAttribute('data-ov-user') || target.getAttribute('data-username'));
            // A person is never read back out of an /@name href (the audit): only
            // elements annotated with data-ov-user/data-username open the card;
            // a plain profile link just navigates.
            if (!username) return;
            const raw = target.getAttribute('data-ov-subject');
            if (raw !== null && !SUBJECT_RE.test(raw)) { event.preventDefault(); return; }
            const subject = renderedSubject(target);   // review 4 of #904: the name's own or the nearest around it, for onOpen too
            if (typeof options.onOpen === 'function') {
                event.preventDefault(); options.onOpen({ username, ...(subject ? { subject_id: subject } : {}), trigger: target, event });
            } else if (open(username, target)) event.preventDefault();
        }
        for (const type of ['click', 'contextmenu', 'keydown']) scope.addEventListener(type, handle);
        const cleanup = () => {
            if (disposed) return;
            disposed = true; close?.();
            for (const type of ['click', 'contextmenu', 'keydown']) scope.removeEventListener(type, handle);
            if (bindings.get(scope) === cleanup) bindings.delete(scope);
        };
        bindings.set(scope, cleanup);
        return cleanup;
    }
    // 4.476.0: open the card from code (user-card.js's bridge, a site's own name menu): beside an element, or at a point
    // (a right-click), in the one window (a panel beside it on a computer, a sheet on a phone: never cut off by a frame or
    // a scrolling box). Resolves to a close function, or null when the window could not load (the caller falls back).
    function show(username, at, options = {}) {
        if (closingNow()) return Promise.resolve(() => {});   // review 11 of #904
        const name = usernameOf(username);
        if (!name || typeof document === 'undefined') return Promise.resolve(null);
        // the bridge passes the number it took at the click; anything opened since then wins
        if (options.openSeq != null && options.openSeq !== root.OVUserOpenSeq) return Promise.resolve(() => {});
        const ticket = options.openSeq != null ? options.openSeq : nextOpen();
        const doc = document;
        let from = at && at.nodeType === 1 ? at : null, pin = null;
        if (!from && at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
            pin = element(doc, 'span'); pin.setAttribute('aria-hidden', 'true');
            pin.style.cssText = `position:fixed;left:${Math.round(at.x)}px;top:${Math.round(at.y)}px;width:1px;height:1px;pointer-events:none`;
            doc.body.appendChild(pin); from = pin;
        }
        return needWindow().then((W) => {
            if (!W) { if (pin) pin.remove(); return null; }
            // a newer open came while the window loaded: this one opens nothing (and is not a failure to fall back from)
            if (ticket !== root.OVUserOpenSeq) { if (pin) pin.remove(); return () => {}; }
            const host = element(doc, 'div');
            let win = null, done = false, mounted = null;
            const cleanup = () => {
                if (done) return;
                done = true;
                if (mounted) mounted.destroy();
                if (pin) pin.remove();
                if (win) { const w = win; win = null; w.close(); }
                giveSlot(cleanup);
            };
            if (!takeSlot(ticket, cleanup)) { done = true; if (pin) pin.remove(); return () => {}; }
            // review 7 of #904: a card or window that throws while building releases the slot and the pin
            try {
                mounted = card(host, { ...options, username: name, subject_id: options.subject_id ?? renderedSubject(at), onDone: cleanup });
                const w = W.open({ id: 'ov-user-card', kind: 'panel', size: 'sm', bare: true, title: `@${name}`, body: host, from, onClose: () => { win = null; cleanup(); } });
                // review 9 of #904: a close() during the window's initial focus already ran cleanup: close what was opened
                if (done) { try { w && w.close(); } catch { /* already gone */ } return () => {}; }
                win = w;
            } catch { if (done) return () => {}; cleanup(); return null; }
            return cleanup;
        });
    }
    // Review 6 of #904: closing cancels opens still on their way (lookups, the window script, focus restoration): it takes a
    // new open number, so they resolve to nothing, and closes whatever holds the slot.
    function close() {
        root.OVUserClosing = (Number(root.OVUserClosing) || 0) + 1;
        try {
        const slot = root.OVUserCardSlot;
        if (slot) { root.OVUserCardSlot = null; try { slot.close(); } catch { /* already gone */ } }
        // review 7 of #904: the number is taken after the holder closed, so an open set off by its focus restoration is stale too
        nextOpen();
        // review 10 of #904: a synchronous open that its focus restoration started may already hold the slot (a native
        // dialog opens at once): anything holding it with an older number than the close's goes too
        const late = root.OVUserCardSlot;
        if (late && late.seq < root.OVUserOpenSeq) { root.OVUserCardSlot = null; try { late.close(); } catch { /* already gone */ } }
        } finally { root.OVUserClosing = Math.max(0, (Number(root.OVUserClosing) || 1) - 1); }
    }
    return { card, bind, show, register, close };
});
