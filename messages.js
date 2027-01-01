'use strict';
// BEGIN username helpers (scripts/build-usernames.js)
function ovAccountLabel(p) {
    const u = p?.username, d = p?.display_name;
    if (typeof u !== 'string') return '';
    return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
        d.toLowerCase() === u.toLowerCase() ? d : u;
}
function ovMentionText(node, raw, refs) {
    const doc = node.ownerDocument || document;
    if (!Array.isArray(refs) || !refs.length || !raw.includes('@')) {
        node.appendChild(doc.createTextNode(raw));
        return;
    }
    const map = new Map();
    for (const r of refs) {
        if (typeof r?.username !== 'string' || !/^[a-z0-9_]{3,24}$/.test(r.username)) continue;
        const id = r.subject_id;
        const valid = typeof id === 'string' && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(id);
        map.set(r.username, valid && (!map.has(r.username) || map.get(r.username) === id) ? id : null);
    }
    let at = 0;
    for (const m of raw.matchAll(/(?:^|[\s(\[{"'“])@([a-zA-Z0-9_]{3,24})(?=$|[\s!?,:;)\]}"'”]|\.(?:\s|$))/g)) {
        const id = map.get(m[1].toLowerCase());
        if (!id) continue;
        const end = m.index + m[0].length, start = end - m[1].length - 1;
        node.appendChild(doc.createTextNode(raw.slice(at, start)));
        const a = doc.createElement('a');
        a.href = 'https://openvibe.network/@' + m[1].toLowerCase();
        a.textContent = raw.slice(start, end);
        node.appendChild(a);
        at = end;
    }
    node.appendChild(doc.createTextNode(raw.slice(at)));
}
// END username helpers
/**
 * Render Chat messages as a compact room or grouped conversation bubbles.
 *
 *   render(root, { messages, view: 'room' | 'bubbles', me, now, actions, onAction })
 *     actions: the ids to offer on each message ('reply', 'edit', 'react', 'translate', 'copy', 'delete'), or
 *              (message, { mine }) → ids. 'edit' and 'delete' are offered only on your own messages.
 *     onAction(id, message, row): a button was pressed (an 'ovm:action' event with { action, message } also bubbles).
 *     emotes: OVEmotes' list, drawn in the room's words; locale, timeZone: the times' words (the browser's by default).
 *   actions(row, ids, { onAction, message }) → the cluster: the same buttons for a row a site draws itself (Live's chat).
 *   edited(textNode, at) → the quiet "edited" word after a message's words, its time as the title.
 *   roomRow(message, { doc, emotes, brands, card, locale, timeZone }) → one room line (an <li>), the one description of
 *     it: render() draws with it here and messages-server.js on a server (rowHtml/listHtml), so both are the same HTML.
 *   adopt(root, { messages, me, actions, onAction }) → takes over a list a server drew: actions, tap, cards, names,
 *     without drawing a line again (no jump).
 *
 * A message's actions are one cluster at its corner (openvibe.design rule 138): shown on hover or focus on a computer,
 * on a tap on a phone, never in the words. "edited" is one quiet word after them, never a line of its own.
 */
const text = (parent, value) => parent.appendChild(parent.ownerDocument.createTextNode(String(value == null ? '' : value)));
function safeLinkify(node, value, refs) {
    const raw = String(value || ''), re = /https?:\/\/[^\s<>"']+/g;
    let last = 0, match;
    while ((match = re.exec(raw))) {
        if (match.index > last) ovMentionText(node, raw.slice(last, match.index), refs);
        const a = node.ownerDocument.createElement('a'); a.className = 'ovm-link'; a.href = match[0]; a.rel = 'nofollow noopener noreferrer'; a.target = '_blank'; text(a, match[0]); node.appendChild(a);
        last = match.index + match[0].length;
    }
    if (last < raw.length) ovMentionText(node, raw.slice(last), refs);
}
// 4.320.0 (plan §Y.1 A8): the cards Chat read for a message's addresses (its `embeds`), drawn by ov-linkcard.js, loaded
// from beside this file the first time a message has one. Three at most per message.
const ovmSelf = typeof document !== 'undefined' && document.currentScript && document.currentScript.src ? document.currentScript.src : '';
let ovmCardLoad = null;
function ovmCards(host, embeds) {
    if (!host || !Array.isArray(embeds) || !embeds.length || typeof document === 'undefined') return;
    const draw = (M) => { if (M && M.render(host, embeds, { max: 3 }) === 0) host.remove(); };
    if (window.OVLinkCard) { draw(window.OVLinkCard); return; }
    if (!ovmCardLoad) {
        ovmCardLoad = new Promise((resolve) => {
            let src = '';
            try { src = new URL('ov-linkcard.js', ovmSelf || `${location.origin}/shared/`).href; } catch { resolve(null); return; }
            const sc = document.createElement('script'); sc.src = src; sc.async = true;
            sc.onload = () => resolve(window.OVLinkCard || null);
            sc.onerror = () => resolve(null);
            document.head.appendChild(sc);
        });
    }
    ovmCardLoad.then(draw);
}
function ovmCardBox(parent, message) {
    if (!Array.isArray(message.embeds) || !message.embeds.length) return;
    const box = document.createElement('div'); box.className = 'ovm-cards'; parent.appendChild(box);
    ovmCards(box, message.embeds);
}
// A time as Chat sends it ('2026-12-30 18:01:00', UTC when it names no zone), or a Date (a server's database row).
function ovmDate(value) {
    if (Object.prototype.toString.call(value) === '[object Date]') return Number.isNaN(value.getTime()) ? null : value;
    let raw = String(value || '').replace(' ', 'T'); if (!raw) return null; if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) raw += 'Z'; const d = new Date(raw); return Number.isNaN(d.getTime()) ? null : d;
}
function timeValue(message) { return ovmDate(message.created_at || message.at || message.timestamp); }
function safeAvatar(value) { try { const u = new URL(String(value || '')); return u.protocol === 'https:' && !u.port && u.hostname.toLowerCase() === 'openvibe.media' ? u.href : ''; } catch { return ''; } }
// §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the message carries is what is used.
// The names carry an ovm- prefix: this file is a plain browser script, so a top-level const of a plain name would
// clash with another script's (two scripts cannot both declare the same top-level const). See navbar.js's OV.names.
const OVM_SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
const ovmSubjectOf = (data) => {
    if (!data || typeof data !== 'object') return null;
    for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject', 'sender_subject', 'sender_subject_id']) {
        const v = data[key];
        if (typeof v === 'string' && OVM_SUBJECT_RE.test(v)) return v;
        if (v && typeof v === 'object' && typeof v.id === 'string' && OVM_SUBJECT_RE.test(v.id)) return v.id;
    }
    return null;
};
// The attribute a name wears, when the data carries a subject. Never invented.
const ovmSetSubject = (node, data) => { const s = ovmSubjectOf(data); if (s && node && node.setAttribute) node.setAttribute('data-ov-subject', s); return node; };
// Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
const ovmWearNames = (scope) => { try { const OV = (typeof window !== 'undefined' && window.OV) || (typeof globalThis !== 'undefined' && globalThis.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stays plain */ } };
/** A steady hue per person: their name in the room and their initial's circle keep one colour everywhere. */
function hueOf(id) { let x = 7; for (const c of String(id || '')) x = (x * 31 + c.codePointAt(0)) % 360; return x; }
function dayLabel(date, now) {
    const days = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000);
    if (days === 0) return 'Today'; if (days === 1) return 'Yesterday';
    return new Intl.DateTimeFormat(undefined, { weekday: days < 7 ? 'short' : undefined, day: 'numeric', month: 'short' }).format(date);
}
// The actions' icons (24-unit strokes, as the composer's).
const ICON = {
    reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
    edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
    react: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
    translate: 'M4 5h9M8.5 3v2M6 5c.6 3 2.6 5.5 5.5 7M11 5c-.8 3.6-3.2 6.4-6.5 8M13 21l4-10 4 10M14.5 17.5h5',
    copy: 'M9 9h10v12H9zM5 15V3h10',
    delete: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
};
const LABEL = { reply: 'Reply', edit: 'Edit your message', react: 'React', translate: 'Translate', copy: 'Copy text', delete: 'Delete your message' };
const OWN = new Set(['edit', 'delete']);
function svgIcon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); s.appendChild(p);
    return s;
}
/** One cluster of icon buttons at a row's corner. A site's own rows (Live's chat) use it too, so every chat matches. */
function actions(row, ids, { onAction = null, message = null, mine = false } = {}) {
    if (!row) return null;
    let box = row.querySelector(':scope > .ovm-actions');
    if (!box) { box = document.createElement('span'); box.className = 'ovm-actions'; row.appendChild(box); }
    box.replaceChildren();
    (ids || []).filter((id) => ICON[id] && (!OWN.has(id) || mine)).forEach((id) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = `ovm-act ovm-act-${id}`; b.dataset.action = id; b.title = LABEL[id]; b.setAttribute('aria-label', LABEL[id]);
        b.appendChild(svgIcon(ICON[id]));
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            row.classList.remove('is-acting');
            if (typeof onAction === 'function') onAction(id, message, row);
            const view = row.ownerDocument && row.ownerDocument.defaultView;
            const CE = (view && view.CustomEvent) || (typeof CustomEvent === 'function' ? CustomEvent : null);
            if (CE) row.dispatchEvent(new CE('ovm:action', { bubbles: true, detail: { action: id, message } }));
        });
        box.appendChild(b);
    });
    row.classList.add('ovm-has-actions');
    if (!box.children.length) { box.remove(); row.classList.remove('ovm-has-actions', 'is-acting'); return null; }
    return box;
}
/** "edited": one quiet word right after the words, the time it changed as its title. */
function edited(after, at, { locale, timeZone } = {}) {
    if (!after || !after.parentNode) return null;
    let mark = after.nextElementSibling && after.nextElementSibling.classList.contains('ovm-edited') ? after.nextElementSibling : null;
    if (!mark) { mark = after.ownerDocument.createElement('small'); mark.className = 'ovm-edited'; after.after(mark); }
    mark.textContent = 'edited';
    const d = ovmDate(at);
    mark.title = d ? `Edited at ${new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(d)}` : 'Edited';
    return mark;
}
/** A phone has no hover: a tap on a message shows its actions, a tap elsewhere hides them. */
function tapToAct(root) {
    if (!root || root.__ovmTap) return;
    root.__ovmTap = true;
    root.addEventListener('click', (e) => {
        const t = e.target;
        if (!t || !t.closest || t.closest('.ovm-actions')) return;
        const noHover = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
        const row = t.closest('.ovm-has-actions');
        root.querySelectorAll('.is-acting').forEach((r) => { if (r !== row) r.classList.remove('is-acting'); });
        if (noHover && row && !t.closest('a, button, input, textarea')) row.classList.toggle('is-acting');
    });
}
// Group by the original user, never by a handle that may have since been reassigned.
const ovmSender = m => ovmSubjectOf(m) || String(m.sender_id ?? m.user_id ?? m.from ?? '');
const ovmMine = (message, me) => me != null && (typeof me === 'string' && me.startsWith('usr_')
    ? ovmSubjectOf(message) === me : String(message.sender_id ?? message.user_id ?? '') === String(me));
// The platforms a relayed line comes from (Chat's names): the badge before the name, the brand's drawing when brands.js
// is there (a server always has it), its letters otherwise. A line from a platform not on this list wears no badge and
// no [Platform] tag on its name.
const OVM_FROM = { __proto__: null, twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube', tiktok: 'TikTok', x: 'X', facebook: 'Facebook', discord: 'Discord' };
const OVM_FROM_MARK = { __proto__: null, youtube: 'YT' };
const ovmSlug = (v) => { const s = String(v || '').toLowerCase(); return { __proto__: null, yt: 'youtube' }[s] || s; };
const OVM_RANK = { __proto__: null, admin: 'staff', global_mod: 'mod' };
/** OVEmotes' list ([{ code, url, title }]), or a Map of code → emote, as a map of code → emote; only https or same-site
 *  pictures, a Map a caller hands over too (only a map made here is taken as it is). */
const ovmEmoteMaps = new WeakSet();
function emoteMapOf(list) {
    if (ovmEmoteMaps.has(list)) return list;
    const map = new Map();
    const add = (code, e) => { if (e && typeof code === 'string' && /^(?:https:\/\/|\/(?!\/))[^\s"'<>]+$/.test(String(e.url)) && !map.has(code)) map.set(code, e); };
    if (list instanceof Map) list.forEach((e, code) => add(code, e));
    else for (const e of Array.isArray(list) ? list : []) add(e && e.code, e);
    ovmEmoteMaps.add(map);
    return map;
}
// A line's data-id: its id when that is a plain token, else '' (and a line with '' is never matched to a message).
const ovmRowId = (m) => (m && m.id != null && /^[\w-]{1,64}$/.test(String(m.id)) ? String(m.id) : '');
// The words after links and mentions: whole-word emote codes become pictures (ov-emotes.js's), ██ bars stay as given.
function ovmWords(body, map) {
    const doc = body.ownerDocument;
    for (const node of [...body.childNodes]) {
        if (node.nodeType !== 3 || !/█|\S/.test(node.nodeValue)) continue;
        const parts = node.nodeValue.split(/(█+|\s+)/);
        if (!parts.some((p) => p[0] === '█' || map.has(p))) continue;
        let words = '';
        for (const p of parts) {
            const e = map.get(p);
            let n;
            if (!e && p[0] !== '█') { words += p; continue; }
            if (words) { body.insertBefore(doc.createTextNode(words), node); words = ''; }
            if (e) { n = doc.createElement('img'); n.className = 'ovem'; n.setAttribute('src', e.url); n.setAttribute('alt', p); n.setAttribute('title', e.title && e.title !== p ? `${p} (${e.title})` : p); n.setAttribute('loading', 'lazy'); n.setAttribute('decoding', 'async'); }
            else { n = doc.createElement('span'); n.className = 'ovm-bar'; n.setAttribute('role', 'img'); n.setAttribute('aria-label', 'covered words'); text(n, p); }
            body.insertBefore(n, node);
        }
        if (words) body.insertBefore(doc.createTextNode(words), node);
        node.remove();
    }
}
/** One room line, the one description of it: render() draws with it, and messages-server.js on a server. */
function roomRow(message, { doc = document, emotes = null, brands = null, card = null, locale, timeZone } = {}) {
    const m = message || {}, el = (tag, cls) => { const n = doc.createElement(tag); n.className = cls; return n; };
    const B = brands || (typeof window !== 'undefined' && window.OVBrands) || null;
    const gone = !!(m.is_deleted || m.deleted_at), date = timeValue(m), sender = ovmSender(m);
    const row = el('li', 'ovm-room' + (gone ? ' is-deleted' : '')); row.setAttribute('data-id', ovmRowId(m));
    const r = m.reply_to;
    if (r && typeof r === 'object') {
        const quote = el('span', 'ovm-reply'); quote.setAttribute('dir', 'auto');
        const to = r.display_name || r.username;
        if (to) text(quote.appendChild(el('b', 'ovm-reply-to')), to);
        text(quote, (to ? ' ' : '') + (r.removed || r.is_deleted ? 'Message deleted' : String(r.message || r.text || 'Reply').slice(0, 200)));
        row.appendChild(quote);
    }
    const time = doc.createElement('time');
    if (date) { time.setAttribute('datetime', date.toISOString()); text(time, new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(date)); }
    row.appendChild(time);
    let name = ovAccountLabel(m) || m.display_name || m.anon_id || '';
    const tag = /^\[([a-z]+)\]\s*/i.exec(String(name)), from = OVM_FROM[ovmSlug(m.source_platform)] ? ovmSlug(m.source_platform) : (tag && OVM_FROM[ovmSlug(tag[1])] ? ovmSlug(tag[1]) : '');
    // A relayed line (no OpenVibe account, no guest id) keeps no tag of a platform this list does not know either.
    const relayed = !ovmSubjectOf(m) && !m.user_id && !m.sender_id && !m.core_username && !m.anon_id;
    if (tag && (from === ovmSlug(tag[1]) || (!from && relayed))) name = String(name).slice(tag[0].length);
    if (from) {
        const badge = el('span', 'ovm-from'), info = B && B.get && B.get(from), title = `From ${OVM_FROM[from]}`;
        badge.setAttribute('data-from', from); badge.setAttribute('title', title); badge.setAttribute('role', 'img'); badge.setAttribute('aria-label', title);
        if (info) { badge.style.setProperty('--ovm-pc', info.hex); badge.innerHTML = B.svg(from, { size: 12 }); }
        else text(badge, OVM_FROM_MARK[from] || OVM_FROM[from].charAt(0));
        row.appendChild(badge);
    }
    const rank = OVM_RANK[m.role || m.user_role];
    if (rank) { const b = el('span', 'ovm-rank'); b.setAttribute('data-rank', rank); text(b, rank); row.appendChild(b); }
    // §Z.3: the name wears its effect, hat and badge (the message's subject, when it carries one).
    const anon = !ovmSubjectOf(m) && !m.user_id && !m.sender_id && !m.core_username && !from;
    const author = ovmSetSubject(el('span', 'ovm-room-author' + (anon ? ' is-anon' : '')), m); author.style.setProperty('--ovm-h', String(hueOf(sender)));
    if (/^#[0-9a-f]{3,8}$/i.test(m.profile_color || '')) author.style.setProperty('--ov-author-color', m.profile_color);
    text(author, String(name).trim() || 'Someone'); row.appendChild(author);
    const body = el('span', 'ovm-room-text'); body.setAttribute('dir', 'auto'); row.appendChild(body);
    if (gone) { text(body.appendChild(el('em', 'ovm-deleted')), 'Message deleted'); return row; }
    safeLinkify(body, m.message || m.text, m.mentions); ovmWords(body, emoteMapOf(emotes));
    if (m.edited_at) edited(body, m.edited_at, { locale, timeZone });
    if (Array.isArray(m.embeds) && m.embeds.length) {
        const box = el('div', 'ovm-cards'); row.appendChild(box);
        // A server hands its card's html(); in a page the line draws its cards as render() does (ov-linkcard.js).
        if (typeof card === 'function') { box.innerHTML = m.embeds.map((e) => card(e) || '').filter(Boolean).slice(0, 3).join(''); if (!box.childNodes.length) box.remove(); }
        else ovmCards(box, m.embeds);
    }
    return row;
}
/** Takes over a list a server drew (messages-server.js): the actions, a tap, the cards and the names; no line is drawn again. */
function adopt(root, { messages = [], me = null, actions: offer = null, onAction = null } = {}) {
    if (!root || !root.querySelectorAll) throw new TypeError('A message list element is required');
    // An id two messages share (7 and "7" are one id), or two lines print, names neither: no line is matched to the wrong message.
    const byId = new Map(), rows = root.querySelectorAll(':scope > .ovm-room[data-id]'), printed = new Map();
    for (const m of Array.isArray(messages) ? messages : []) { const id = ovmRowId(m); if (id) byId.set(id, byId.has(id) ? null : m); }
    rows.forEach((row) => { const id = row.getAttribute('data-id'); printed.set(id, (printed.get(id) || 0) + 1); });
    rows.forEach((row) => {
        const id = row.getAttribute('data-id'), m = id && printed.get(id) === 1 ? byId.get(id) : null;
        // A line printed as deleted, or a message that is now, offers nothing; an adopt() again starts from no actions.
        const live = m && !row.classList.contains('is-deleted') && !(m.is_deleted || m.deleted_at);
        if (live) { const box = row.querySelector(':scope > .ovm-cards'); if (box && !box.children.length) ovmCards(box, m.embeds); }
        const mine = live && ovmMine(m, me), ids = !live ? null : typeof offer === 'function' ? offer(m, { mine }) : offer;
        if (ids && ids.length) actions(row, ids, { onAction, message: m, mine });
        else { const old = row.querySelector(':scope > .ovm-actions'); if (old) old.remove(); row.classList.remove('ovm-has-actions', 'is-acting'); }
    });
    if (typeof window !== 'undefined' && window.OVLinkCard) window.OVLinkCard.watch(root);
    if (offer) tapToAct(root);
    ovmWearNames(root);
    return root;
}
function render(root, { messages = [], view = 'room', me = null, now = new Date(), actions: offer = null, onAction = null, emotes = null, locale, timeZone } = {}) {
    if (!root || !root.ownerDocument) throw new TypeError('A message list element is required');
    if (view !== 'room' && view !== 'bubbles') throw new TypeError('view must be "room" or "bubbles"');
    root.replaceChildren(); root.classList.add('ovm-messages'); root.dataset.view = view;
    let previous = null, activeDay = '';
    const emoteMap = emoteMapOf(emotes);
    messages.forEach((message, index) => {
        const date = timeValue(message), stamp = date ? date.getTime() : 0;
        const day = date ? dayLabel(date, now) : '';
        if (view === 'bubbles' && day && day !== activeDay) { const separator = document.createElement('li'); separator.className = 'ovm-day'; text(separator, day); root.appendChild(separator); activeDay = day; }
        const sender = ovmSender(message);
        const mine = ovmMine(message, me);
        const same = previous && sender && sender === previous.sender && stamp && previous.stamp && stamp - previous.stamp >= 0 && stamp - previous.stamp <= 180000;
        if (view === 'room') {
            const row = roomRow(message, { doc: root.ownerDocument, emotes: emoteMap, locale, timeZone }); root.appendChild(row);
            const ids = row.classList.contains('is-deleted') ? null : typeof offer === 'function' ? offer(message, { mine }) : offer;
            if (ids && ids.length) actions(row, ids, { onAction, message, mine });
        } else {
            const group = document.createElement('li'); group.className = 'ovm-group'; group.dataset.id = String(message.id || ''); group.dataset.mine = String(mine); group.dataset.tail = String(!messages[index + 1] || !sender || ovmSender(messages[index + 1]) !== sender);
            if (same) group.dataset.continued = 'true';
            if (!mine && !same && safeAvatar(message.avatar_url)) { const avatar = document.createElement('img'); avatar.className = 'ovm-avatar'; avatar.alt = ''; avatar.loading = 'lazy'; avatar.referrerPolicy = 'no-referrer'; avatar.src = safeAvatar(message.avatar_url); group.appendChild(avatar); }
            else if (!mine && !same) { const spacer = document.createElement('span'); spacer.className = 'ovm-avatar is-initial'; spacer.setAttribute('aria-hidden', 'true'); spacer.style.setProperty('--ovm-h', String(hueOf(sender))); text(spacer, String(ovAccountLabel(message) || '?').trim().charAt(0).toUpperCase()); group.appendChild(spacer); }
            else if (!mine) { const gap = document.createElement('span'); gap.className = 'ovm-avatar is-gap'; gap.setAttribute('aria-hidden', 'true'); group.appendChild(gap); }   // a run keeps the avatar's column
            const body = document.createElement('div'); body.className = 'ovm-group-body';
            if (!mine && !same) {
                const author = document.createElement('div'); author.className = 'ovm-author';
                // §Z.3: the name wears its effect, hat and badge; it sits in its own span, so the hat stands beside it.
                const who = ovmSetSubject(document.createElement('span'), message); text(who, ovAccountLabel(message) || 'Someone');
                author.appendChild(who);
                body.appendChild(author);
            }
            const bubble = document.createElement('div'); bubble.className = 'ovm-bubble';
            if (message.reply_to) { const quote = document.createElement('span'); quote.className = 'ovm-reply'; text(quote, message.reply_to.message || message.reply_to.text || 'Reply'); bubble.appendChild(quote); }
            const content = document.createElement('span'); content.className = 'ovm-text'; const value = String(message.message || message.text || '');
            if (/^(?:\p{Extended_Pictographic}|\s)+$/u.test(value) && value.trim()) bubble.classList.add('ovm-emoji-only');
            safeLinkify(content, value, message.mentions); bubble.appendChild(content); body.appendChild(bubble);
            if (message.edited_at) edited(content, message.edited_at);
            ovmCardBox(body, message);
            const ids = typeof offer === 'function' ? offer(message, { mine }) : offer;
            if (ids && ids.length) actions(bubble, ids, { onAction, message, mine });
            if (!messages[index + 1] || !sender || ovmSender(messages[index + 1]) !== sender || !stamp || !timeValue(messages[index + 1]) || timeValue(messages[index + 1]).getTime() - stamp > 180000) {
                const meta = document.createElement('div'); meta.className = 'ovm-meta'; const time = document.createElement('time'); if (date) { time.dateTime = date.toISOString(); text(time, new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)); } meta.appendChild(time);
                if (mine && message.read) { const tick = document.createElement('span'); tick.className = 'ovm-tick'; tick.setAttribute('aria-label', 'Read'); text(tick, '✓✓'); meta.appendChild(tick); }
                body.appendChild(meta);
            }
            group.appendChild(body); root.appendChild(group);
        }
        previous = { sender, stamp };
    });
    if (offer) tapToAct(root);
    // §Z.3: every name in the room wears its effect, hat and badge.
    ovmWearNames(root);
    return root;
}
roomRow.emoteMap = emoteMapOf;
const api = { render, roomRow, adopt, actions, edited, tapToAct };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') {
    window.OVMessages = api;
    const ov = window.ov = window.ov || {};
    ov.chat = ov.chat || {};
    ov.chat.messages = api;
}
