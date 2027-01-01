/** Optional standalone username helpers. Network is the only source of availability, ownership and policy.
 * The display and mention helpers are also embedded into existing standalone widgets by scripts/build-usernames.js.
 */
(function (root) {
    'use strict';
    const NAME = /^[a-zA-Z0-9_]+$/;
    const DEFAULTS = Object.freeze({ min_length: 3, max_length: 24 });
    function normalizeUsername(input, policy = DEFAULTS) {
        const { min_length: min, max_length: max } = policy || {};
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 3 || max < min || max > 24) return null;
        return typeof input === 'string' && input.length >= min && input.length <= max && NAME.test(input)
            ? input.toLowerCase() : null;
    }

    // A display label never creates a public identity. Keep the upstream username on legacy projections.
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    const displayUsername = (username, display_name) => ovAccountLabel({ username, display_name });

    // Only trusted structured references supplied at creation. Never look up historical text by handle.
    // Reject ambiguous targets for a token. Link a complete handle, not an email address or a URL fragment.
    // The handle in the words is only what the person was called when the message was written: after a rename it can
    // belong to someone else, so it never becomes the address. /u/<subject> answers only for a public profile. The mention
    // is drawn without an address and carries its subject (data-ov-mention); items.js gives it /@<current handle> once
    // Network names that subject's handle today. Until then, or when nobody can, it stays words.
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
            a.setAttribute('data-ov-mention', id);
            a.textContent = raw.slice(start, end);
            node.appendChild(a);
            at = end;
        }
        node.appendChild(doc.createTextNode(raw.slice(at)));
    }
    // Only unprivileged fields. An in-page event cannot change the active account.
    function ovNewSpelling(subject, version, next) {
        if (typeof subject !== 'string' || !/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(subject) || next?.subject_id !== subject || !Number.isSafeInteger(next.identity_version) ||
            next.identity_version <= (version || 0) || typeof next.username !== 'string' ||
            !/^[a-z0-9_]{3,24}$/.test(next.username) || typeof next.display_name !== 'string' ||
            ovAccountLabel(next) !== next.display_name) return null;
        const { username, display_name, identity_version } = next;
        return { username, display_name, identity_version };
    }

    const api = { ovNewSpelling, normalizeUsername, displayUsername, ovAccountLabel, ovMentionText };
    if (root) root.OVUsernames = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
