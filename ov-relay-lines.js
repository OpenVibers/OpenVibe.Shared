/*!
 * openvibe-shared/ov-relay-lines — a line from Twitch, Kick, YouTube and the others looks the same in every OpenVibe chat:
 * what was paid, and the OpenVibe person behind a linked account. First drawn by OpenVibe.Chat (public/web/paid-lines.js,
 * Chat #1354; public/web/chat.js linePerson, Chat #1361 and #1364); one copy here so Chat and Live never drift apart.
 * Its look is ov-relay-lines.css: load it beside this file. No dependencies; DOM nodes and text only.
 *
 * Paid lines (openre.chat.message `paid`, `gift`, `member_months`, openvibe-contracts PR #665):
 *   shape(x)                 → { paid?, gift?, member_months? } in the contract's shapes only, or null
 *   digitsOf(code)           → the currency's ISO 4217 minor-unit digits (2 unless listed): how amount_minor is read everywhere
 *   read(metadata)           → null or { chip, kind, step, note }: chip the amount in the writer's currency, exact
 *                              ("$5.00", "¥1,000") or bits ("500 bits"); kind the platform's word (the chip's title);
 *                              step 1..3 (the platform's five tiers in three); note "gifted 10 subs", "member for 14 months"
 *   paid(metadata, colour)   → null or read() with { rowClass, style, textClass, html }: what a server prints on the
 *                              row, on the words' element and before the words (html is escaped), as the browser draws
 *   decorate(row, text, metadata, colour)  draws it on a browser's row; colour is the platform's #rrggbb or ''
 * Only what the platform reported: never converted, never summed, and nothing is granted for it.
 *
 * Linked people (a chat's `line-person` frame { ids, account, every, person, as }):
 *   const people = OVRelayLines.people({ root: feed, rows: 'li.oc-msg', id: 'data-id', name: '.oc-relay-name' });
 *   people.frame(frame)      the frame's rows (and, with `every`, all rows of that account kept here) become the person
 *   people.row(row, linePerson)  a row drawn with its `line_person` ({ person, as }) already known
 *   people.page()            the server's rows that carry data-line-person
 *   OVRelayLines.person(row, person, as, opts)  one row
 * A person is their name and picture with the platform's mark beside it, linked to their /@handle; person null gives the
 * line its platform name back. opts: name (the relay name's selector), mark (the platform mark's selector), picture
 * (omitted: a small face in the name; '--var': a custom property on the row; else the selector of the row's <img>),
 * nameClass, textClass, platformName(slug).
 */
(function (root, make) {
    var api = make(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OVRelayLines = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
    'use strict';
    var KIND = { rant: 'Rant', super_chat: 'Super Chat', super_sticker: 'Super Sticker', tip: 'Tip', bits: 'Bits' };
    var HEX = /^#[0-9a-f]{6}$/i, SUBJECT = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/, HANDLE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
    var PICTURE = /^https:\/\/[^\s"'()\\]+$/, ACCOUNT = /^[0-9a-f]{16,64}$/, ID = /^[A-Za-z0-9_-]{1,80}$/;
    var NAMES = { youtube: 'YouTube', tiktok: 'TikTok', x: 'X', dlive: 'DLive' };
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var whole = function (n, most) { return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= (most || Number.MAX_SAFE_INTEGER); };
    var tierOf = function (o, v) { if (whole(v, 5)) o.tier = v; return o; };
    function shape(x) {
        if (!x || typeof x !== 'object') return null;
        var out = {}, p = x.paid && typeof x.paid === 'object' ? x.paid : null;
        if (p && p.kind !== 'bits' && KIND[p.kind] && whole(p.amount_minor) && typeof p.currency === 'string' && /^[A-Z]{3}$/.test(p.currency)) {
            out.paid = tierOf({ kind: p.kind, amount_minor: p.amount_minor, currency: p.currency }, p.tier);
        } else if (p && p.kind === 'bits' && whole(p.bits) && p.amount_minor == null && p.currency == null) out.paid = tierOf({ kind: 'bits', bits: p.bits }, p.tier);
        if (x.gift && typeof x.gift === 'object' && whole(x.gift.count, 10000)) out.gift = tierOf({ count: x.gift.count }, x.gift.tier);
        if (whole(x.member_months, 1200)) out.member_months = x.member_months;
        return out.paid || out.gift || out.member_months ? out : null;
    }
    var count = function (n, one, many) { return new Intl.NumberFormat('en').format(n) + ' ' + (n === 1 ? one : many); };
    // ISO 4217's minor units, the one reading of amount_minor for who sends it (OpenRestream), keeps it and shows it. Every
    // currency not listed has two. Intl's own digits are not used: they follow CLDR, which shows no cents for IDR, HUF,
    // COP, PKR and more and none of IQD's three, and differ between ICU versions: 100 times too much on one side.
    var DIGITS = { 0: 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF', 3: 'BHD IQD JOD KWD LYD OMR TND', 4: 'CLF UYW' };
    function digitsOf(currency) {
        for (var d in DIGITS) if ((' ' + DIGITS[d] + ' ').indexOf(' ' + currency + ' ') !== -1) return Number(d);
        return 2;
    }
    function amount(p) {
        if (p.kind === 'bits') return count(p.bits, 'bit', 'bits');
        var d = digitsOf(p.currency), s = String(p.amount_minor);
        while (s.length <= d) s = '0' + s;
        try {
            // The amount goes in as a decimal string, so a large one is exact (9007199254740991 cents is …409.91, not the
            // .90 a division by 100 gives).
            return new Intl.NumberFormat('en', { style: 'currency', currency: p.currency, minimumFractionDigits: d, maximumFractionDigits: d })
                .format(d ? s.slice(0, s.length - d) + '.' + s.slice(s.length - d) : s);
        } catch (e) { return ''; }
    }
    function read(metadata) {
        var meta = metadata;
        if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch (e) { meta = null; } }
        meta = shape(meta);
        if (!meta) return null;
        var p = meta.paid, chip = p ? amount(p) : '', notes = [];
        if (meta.gift) notes.push('gifted ' + count(meta.gift.count, 'sub', 'subs'));
        if (meta.member_months) notes.push('member for ' + count(meta.member_months, 'month', 'months'));
        if (!chip && !notes.length) return null;
        var tier = chip ? Number(p.tier) || 1 : 1;
        return { chip: chip, kind: chip ? KIND[p.kind] : '', step: tier >= 4 ? 3 : tier === 3 ? 2 : 1, note: notes.join(' · ') };
    }
    // The one drawing, for a server's string and the browser's nodes alike.
    function paid(metadata, colour) {
        var p = read(metadata);
        if (!p) return null;
        var pc = p.chip && HEX.test(colour || '') ? colour : '';
        p.rowClass = p.chip ? 'ovln-paid ovln-paid--' + p.step : '';
        p.textClass = p.chip ? 'ovln-words' : '';
        p.style = pc ? '--pc:' + pc : '';
        p.html = (p.chip ? '<span class="ovln-chip" title="' + esc(p.kind) + '">' + esc(p.chip) + '</span>' : '') + (p.note ? '<span class="ovln-note">' + esc(p.note) + '</span>' : '');
        return p;
    }
    // A row already drawn (the server's, or an earlier call) is left as it is.
    function decorate(row, text, metadata, colour) {
        if (!row || !text || text.querySelector('.ovln-chip, .ovln-note')) return null;
        var p = paid(metadata, colour);
        if (!p) return null;
        var span = function (cls, words) { var e = text.ownerDocument.createElement('span'); e.className = cls; e.textContent = words; return e; };
        if (p.note) text.insertBefore(span('ovln-note', p.note), text.firstChild);
        if (!p.chip) return p;
        p.rowClass.split(' ').forEach(function (c) { row.classList.add(c); });
        text.classList.add(p.textClass);
        if (p.style) row.style.setProperty('--pc', p.style.slice(5));
        var chip = span('ovln-chip', p.chip); chip.title = p.kind;
        text.insertBefore(chip, text.firstChild);
        return p;
    }

    // ── Linked people ──
    function platformName(slug, o) {
        if (o.platformName) { var n = o.platformName(slug); if (n) return String(n); }
        var b = root && root.OVBrands && root.OVBrands.get && root.OVBrands.get(slug);
        return b ? b.title : NAMES[slug] || slug.charAt(0).toUpperCase() + slug.slice(1);
    }
    function markOf(doc, slug, o) {
        var m = doc.createElement('i'), b = root && root.OVBrands && root.OVBrands.get && root.OVBrands.get(slug);
        m.className = 'ovln-mark'; m.setAttribute('data-ov-brand', slug); m.setAttribute('role', 'img');
        m.setAttribute('aria-label', 'From ' + platformName(slug, o)); m.title = 'From ' + platformName(slug, o);
        // Brands' drawing when it is here (a generated, trusted SVG), else ov-glyphs.js draws data-ov-brand.
        if (b && HEX.test(b.hex)) { m.style.setProperty('--pc', b.hex); m.setAttribute('data-ov-drawn', 'brand:' + slug); m.innerHTML = root.OVBrands.svg(slug, { size: 12 }); }
        return m;
    }
    function picture(row, o, url) {
        var pic = o.picture;
        if (typeof pic === 'string' && pic.slice(0, 2) === '--') { if (url) row.style.setProperty(pic, 'url("' + url + '")'); return row.style.getPropertyValue(pic); }
        var img = typeof pic === 'string' ? row.querySelector(pic) : null;
        if (img && url) img.setAttribute('src', url);
        return img ? img.getAttribute('src') || '' : '';
    }
    function restorePicture(row, o, was) {
        if (typeof o.picture !== 'string') return;
        if (o.picture.slice(0, 2) === '--') { if (was) row.style.setProperty(o.picture, was); else row.style.removeProperty(o.picture); return; }
        var img = row.querySelector(o.picture);
        if (img) { if (was) img.setAttribute('src', was); else img.removeAttribute('src'); }
    }
    function person(row, p, as, opts) {
        var o = opts || {}, ok = !!(p && SUBJECT.test(String(p.subject || '')) && typeof p.username === 'string' && HANDLE.test(p.username));
        if (!row || !row.querySelector) return false;
        var st = row.__ovln;
        // The chat drew the name again itself (a kept row refreshed): what was remembered is gone with it.
        if (st && !row.contains(st.now)) { delete row.__ovln; st = null; }
        if (!st) {
            if (!ok) return false;
            var who = row.querySelector(o.name || '[data-relay-platform]');
            var slug = who && String(who.getAttribute('data-relay-platform') || row.getAttribute('data-source-platform') || '').toLowerCase();
            if (!who || !/^[a-z0-9-]{1,32}$/.test(slug)) return false;
            st = row.__ovln = { who: who, now: who, slug: slug, pic: picture(row, o) };
        }
        var next = st.who, doc = row.ownerDocument;
        if (ok) {
            next = doc.createElement('a');
            next.className = ((o.nameClass || '') + ' ovln-person').trim();
            next.href = 'https://openvibe.network/@' + encodeURIComponent(p.username.toLowerCase());
            next.setAttribute('data-subject', p.subject); next.setAttribute('data-handle', p.username); next.setAttribute('aria-haspopup', 'dialog');
            if (as && typeof as.name === 'string' && as.name.trim()) next.setAttribute('data-writes-as', 'Writes on ' + platformName(st.slug, o) + ' as ' + as.name.trim().slice(0, 100));
            // The platform's mark: the one the name carried, else one of ours; a mark beside the name stays where it is.
            var sel = o.mark || '.ovln-mark', inside = st.who.querySelector(sel);
            var beside = Array.prototype.some.call(row.querySelectorAll(sel), function (m) { return !st.now.contains(m); });
            if (inside) next.appendChild(inside.cloneNode(true)); else if (!beside) next.appendChild(markOf(doc, st.slug, o));
            var face = typeof p.avatar_url === 'string' && PICTURE.test(p.avatar_url) ? p.avatar_url : '';
            if (face) next.setAttribute('data-av', face);
            if (o.picture === undefined && face) {
                var img = doc.createElement('img'); img.className = 'ovln-face'; img.alt = ''; img.width = 18; img.height = 18;
                img.setAttribute('loading', 'lazy'); img.setAttribute('aria-hidden', 'true'); img.src = face; next.appendChild(img);
            } else if (face) picture(row, o, face); else restorePicture(row, o, st.pic);
            var text = doc.createElement('span');
            text.className = ((o.textClass || '') + ' ovln-name').trim(); text.setAttribute('data-ov-subject', p.subject);
            text.textContent = String(p.display_name || p.username).slice(0, 100);
            next.appendChild(text);
        } else {
            restorePicture(row, o, st.pic);
            delete row.__ovln;
        }
        if (st.now !== next && st.now.parentNode) st.now.parentNode.replaceChild(next, st.now);
        st.now = next;
        return true;
    }
    function people(opts) {
        var o = opts || {}, rows = o.rows || '[data-id]', idAttr = o.id || 'data-id';
        var base = function () { return (typeof o.root === 'function' ? o.root() : o.root) || (root && root.document); };
        var find = function (id) { var b = base(); id = String(id); return b && ID.test(id) ? b.querySelector(rows + '[' + idAttr + '="' + id + '"]') : null; };
        return {
            // Each row is stamped with its account's mark; a change (every) reaches all the lines of that account kept
            // here, not only the ids the server still remembers (a busy writer's older lines follow a rename too).
            frame: function (m) {
                if (!m || m.type !== 'line-person' || !Array.isArray(m.ids)) return 0;
                var acct = typeof m.account === 'string' && ACCOUNT.test(m.account) ? m.account : null, b = base();
                var list = m.ids.slice(0, 500).map(find).filter(Boolean);
                if (acct) {
                    list.forEach(function (li) { li.setAttribute('data-linked-account', acct); });
                    if (m.every && b) Array.prototype.forEach.call(b.querySelectorAll(rows + '[data-linked-account="' + acct + '"]'), function (li) { if (list.indexOf(li) < 0) list.push(li); });
                }
                return list.filter(function (li) { return person(li, m.person, m.as, o); }).length;
            },
            row: function (li, lp) { return !!(lp && typeof lp === 'object') && person(li, lp.person, lp.as, o); },
            page: function () {
                var b = base();
                if (!b) return 0;
                return Array.prototype.filter.call(b.querySelectorAll(rows + '[data-line-person]'), function (li) {
                    var x = null; try { x = JSON.parse(li.getAttribute('data-line-person')); } catch (e) { x = null; }
                    return !!(x && typeof x === 'object') && person(li, x.person, x.as, o);
                }).length;
            },
        };
    }
    return { shape: shape, digitsOf: digitsOf, read: read, paid: paid, decorate: decorate, person: person, people: people };
});
