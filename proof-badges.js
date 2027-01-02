/** openvibe-shared/proof-badges.js — the profiles a person proved with a code (Network's server/identity/code-links.js),
 * drawn as the "Checked" badges /@name shows: the place's mark, its name, the handle and "Checked", each a link to that
 * profile. One source for both person cards: scripts/build-proof-badges.js writes these two functions into ov-user.js
 * (the one card) and user-card.js (the classic card, when ov-user.js cannot load), and CSS into ov-user.css and
 * user-card.css, so the two cards look the same and cannot drift (test/proof-badges.test.js checks the copies).
 *
 *   ovProofsOf(person)        [{ label, handle, url, mark: ['brand' | 'icon', name] }], at most 12, one a place
 *   ovProofsRow(doc, person)  <nav class="ovu-proofs"> with a badge each, or null when none was proved
 *   CSS                       the badges' look, theme tokens only, 44 px targets on touch
 *
 * A card draws only what its own read carried: the card list's `linked_services` entries marked `proof: 'code'`
 * ({ service: 'code:gitlab', service_username, url }, GET /api/users/:id/card) or `code_links` ({ place, label, handle,
 * url, mark }, GET /api/v1/people/:name/card and the page). Network decides who sees them; a card never reads them from
 * anywhere else. A badge is never a way to sign in, and it is not rel="me": the card sits on other people's pages.
 */
(function (root) {
    'use strict';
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
    const CSS = [
        '.ovu-proofs ul { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }',
        '.ovu-proofs li { min-width: 0; max-width: 100%; }',
        '.ovu-proofs a { box-sizing: border-box; display: flex; align-items: center; gap: 7px; min-height: 36px; max-width: 100%; padding: 4px 11px 4px 5px; border-radius: 999px; border: 1px solid var(--border, rgba(255,255,255,.12)); color: var(--text-primary, inherit); text-decoration: none; font-size: 13px; font-weight: 650; }',
        '.ovu-proofs a:hover { border-color: var(--accent, #3b82f6); }',
        '.ovu-proofs a:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }',
        '.ovu-proof-i { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 50%; background: color-mix(in srgb, var(--accent, #3b82f6) 13%, transparent); }',
        '.ovu-proof-i i { display: inline-grid; place-items: center; width: 16px; height: 16px; font-style: normal; }',
        '.ovu-proof-i i:empty::before { content: attr(data-fb); font-size: 12px; font-weight: 800; }',
        '.ovu-proof-t { min-width: 0; overflow-wrap: anywhere; }',
        '.ovu-proof-t small { font-size: 12.5px; font-weight: 500; color: var(--text-secondary, #a8b3c4); }',
        '.ovu-proof-ok { flex: none; margin-left: auto; font-size: 12px; font-weight: 600; color: var(--success-text, var(--success, #22c55e)); }',
        '@media (pointer: coarse) { .ovu-proofs a { min-height: 44px; min-width: 44px; } }',
    ].join('\n');
    const api = { ovProofsOf, ovProofsRow, CSS };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OVProofBadges = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
