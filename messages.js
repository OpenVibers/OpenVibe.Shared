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
        a.href = 'https://openvibe.network/u/' + id;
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
 *   actions(row, ids, { onAction, message }) → the cluster: the same buttons for a row a site draws itself (Live's chat).
 *   edited(textNode, at) → the quiet "edited" word after a message's words, its time as the title.
 *
 * A message's actions are one cluster at its corner (openvibe.design rule 138): shown on hover or focus on a computer,
 * on a tap on a phone, never in the words. "edited" is one quiet word after them, never a line of its own.
 */
const text = (parent, value) => parent.appendChild(document.createTextNode(String(value == null ? '' : value)));
function safeLinkify(node, value, refs) {
    const raw = String(value || ''), re = /https?:\/\/[^\s<>"']+/g;
    let last = 0, match;
    while ((match = re.exec(raw))) {
        if (match.index > last) ovMentionText(node, raw.slice(last, match.index), refs);
        const a = document.createElement('a'); a.className = 'ovm-link'; a.href = match[0]; a.rel = 'nofollow noopener noreferrer'; a.target = '_blank'; text(a, match[0]); node.appendChild(a);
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
function timeValue(message) { let raw = String(message.created_at || message.at || '').replace(' ', 'T'); if (raw && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) raw += 'Z'; const d = new Date(raw); return Number.isNaN(d.getTime()) ? null : d; }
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
    if (!box.children.length) { box.remove(); row.classList.remove('ovm-has-actions'); return null; }
    return box;
}
/** "edited": one quiet word right after the words, the time it changed as its title. */
function edited(after, at) {
    if (!after || !after.parentNode) return null;
    let mark = after.nextElementSibling && after.nextElementSibling.classList.contains('ovm-edited') ? after.nextElementSibling : null;
    if (!mark) { mark = document.createElement('small'); mark.className = 'ovm-edited'; after.after(mark); }
    mark.textContent = 'edited';
    const raw = String(at || '');
    const d = raw ? new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw.replace(' ', 'T')) ? raw.replace(' ', 'T') : raw.replace(' ', 'T') + 'Z') : null;
    mark.title = d && !isNaN(d) ? `Edited at ${new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(d)}` : 'Edited';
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
function render(root, { messages = [], view = 'room', me = null, now = new Date(), actions: offer = null, onAction = null } = {}) {
    if (!root || !root.ownerDocument) throw new TypeError('A message list element is required');
    if (view !== 'room' && view !== 'bubbles') throw new TypeError('view must be "room" or "bubbles"');
    root.replaceChildren(); root.classList.add('ovm-messages'); root.dataset.view = view;
    let previous = null, activeDay = '';
    messages.forEach((message, index) => {
        const date = timeValue(message), stamp = date ? date.getTime() : 0;
        const day = date ? dayLabel(date, now) : '';
        if (view === 'bubbles' && day && day !== activeDay) { const separator = document.createElement('li'); separator.className = 'ovm-day'; text(separator, day); root.appendChild(separator); activeDay = day; }
        const sender = ovmSender(message);
        const mine = me != null && (typeof me === 'string' && me.startsWith('usr_')
            ? ovmSubjectOf(message) === me : String(message.sender_id ?? message.user_id ?? '') === String(me));
        const same = previous && sender && sender === previous.sender && stamp && previous.stamp && stamp - previous.stamp >= 0 && stamp - previous.stamp <= 180000;
        if (view === 'room') {
            const row = document.createElement('li'); row.className = 'ovm-room'; row.dataset.id = String(message.id || '');
            const time = document.createElement('time'); if (date) { time.dateTime = date.toISOString(); text(time, new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date)); } row.appendChild(time);
            // §Z.3: the name wears its effect, hat and badge (the message's subject, when it carries one).
            const author = ovmSetSubject(document.createElement('span'), message); author.className = 'ovm-room-author'; author.style.setProperty('--ovm-h', String(hueOf(sender))); text(author, ovAccountLabel(message) || 'Someone');
            row.appendChild(author);
            const body = document.createElement('span'); body.className = 'ovm-room-text'; safeLinkify(body, message.message || message.text, message.mentions); row.appendChild(body); root.appendChild(row);
            if (message.edited_at) edited(body, message.edited_at);
            ovmCardBox(row, message);
            const ids = typeof offer === 'function' ? offer(message, { mine }) : offer;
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
const api = { render, actions, edited, tapToAct };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') {
    window.OVMessages = api;
    const ov = window.ov = window.ov || {};
    ov.chat = ov.chat || {};
    ov.chat.messages = api;
}
