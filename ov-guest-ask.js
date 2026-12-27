/*
 * OpenVibeGuestAsk (4.330.0): a signed-out visitor's question to Vibe, from any page (the plan's §V.1 guests; the
 * owner's register #801: "anons should be able to … use AI features with abuse prevention, severe rate limits … a global
 * cap"). The menu's box (search.js) and openvibe.chat's Vibe page use it; a page draws the answer its own way.
 *
 *   const { answer, model, left, counted, receipt } = await OpenVibeGuestAsk.ask('How do I go live?', { apiBase, context, site, current });
 *   (receipt: { chose, why } or null: which model answered and why, Auto's receipt from OpenVibe.AI)
 *
 * It asks OpenVibe.Network's GET /api/frame/ask/guest/challenge, solves it here (ALTCHA's proof of work: the number whose
 * SHA-256 of salt + number is the challenge, through WebCrypto, about half a second), then POST /api/frame/ask/guest.
 * Network keeps the limits: three a day per guest, ten per address, a daily budget for all guests. A failure throws an
 * Error whose message is for the visitor, with .status (Network's answer, 0 when none) and .code (guest.limit,
 * guest.ai_paused, guest.check_failed, guest.answer_refused, guest.answer_empty, guest.answer_failed, guest.offline,
 * guest.check_unsupported, guest.cancelled).
 * The quota receipt (plan #329, 12-22): Network says on every reply whether the question `counted` and how many are
 * `left` today. An answer returns both; a failure carries them as .counted and .left (null when Network did not say).
 * kind(err) tells a failure's kind: 'refused' (Vibe will not answer that; it counted, and asking it again counts again),
 * 'empty' (no answer; ask it another way), 'limited' (nothing left: sign in) or 'failed' (worth a Try again). An answer
 * with no words is 'empty', never drawn as an answer.
 * The guest's id is kept on the device (localStorage ov:guest-ask:id). No cookie, no token.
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
    if (typeof document === 'undefined' || root.OpenVibeGuestAsk) return;
    const KEY = 'ov:guest-ask:id';

    function guestId() {
        try {
            const kept = localStorage.getItem(KEY);
            if (kept && /^[A-Za-z0-9_-]{16,64}$/.test(kept)) return kept;
            const b = new Uint8Array(18); root.crypto.getRandomValues(b);
            const id = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            localStorage.setItem(KEY, id);
            return id;
        } catch { return ''; }
    }
    /** The number whose SHA-256 of salt + number is the challenge, or null (no WebCrypto, called off, or not found). */
    async function solve(c, current = () => true) {
        const subtle = root.crypto && root.crypto.subtle;
        if (!subtle || !c || c.algorithm !== 'SHA-256' || !/^[0-9a-f]{64}$/.test(String(c.challenge || ''))) return null;
        const want = new Uint8Array(32);
        for (let i = 0; i < 32; i++) want[i] = parseInt(c.challenge.slice(i * 2, i * 2 + 2), 16);
        const max = Math.min(Number(c.maxnumber) || 0, 1e6), enc = new TextEncoder(), salt = String(c.salt || '');
        const same = (buf) => { const a = new Uint8Array(buf); for (let i = 0; i < 32; i++) if (a[i] !== want[i]) return false; return true; };
        for (let n0 = 0; n0 <= max; n0 += 1000) {
            if (!current()) return null;
            const batch = [];
            for (let n = n0; n <= Math.min(n0 + 999, max); n++) batch.push(subtle.digest('SHA-256', enc.encode(salt + n)));
            const got = await Promise.all(batch);
            for (let k = 0; k < got.length; k++) if (same(got[k])) return n0 + k;
        }
        return null;
    }
    const fail = (message, status, code, d) => Object.assign(new Error(message), { status, code, ...quota(d) });
    /** Network's receipt: whether it counted and how many are left (each null when not said). */
    function quota(d) {
        // A count only: a number, or one sent as digits (never true, false or a list read as one).
        const left = d && (typeof d.left === 'number' || (typeof d.left === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(d.left))) ? Number(d.left) : NaN;
        return { counted: d && typeof d.counted === 'boolean' ? d.counted : null, left: Number.isFinite(left) && left >= 0 ? Math.floor(left) : null };
    }
    const siteHere = () => (/(?:^|\.)openvibe\.([a-z]{2,20})$/.exec(String(location.hostname || '')) || [])[1] || '';

    async function ask(text, o = {}) {
        const words = String(text || '').trim().slice(0, 1000);
        if (words.length < 2) throw fail('Ask a question.', 0, 'guest.ask_invalid');
        const current = typeof o.current === 'function' ? o.current : () => true;
        const frame = `${String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '')}/api/frame/ask/guest`;
        let c = null;
        try {
            const cr = await fetch(`${frame}/challenge`, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' } });
            c = cr.ok ? await cr.json() : null;
        } catch { c = null; }
        if (!c) throw fail('Vibe could not be reached. Try again in a moment.', 0, 'guest.offline');
        const number = await solve(c, current);
        if (!current()) throw fail('', 0, 'guest.cancelled');
        if (number == null) throw fail('This browser could not do the quick check. Sign in (free) to ask.', 0, 'guest.check_unsupported');
        const context = o.context != null ? String(o.context) : `${document.title || ''} (${location.origin}${location.pathname})`;
        const site = o.site != null ? String(o.site) : siteHere();
        let r;
        try {
            r = await fetch(frame, {
                method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ text: words, context: context.slice(0, 2000), site: site || undefined, guest: guestId() || undefined, proof: { ...c, number } }),
            });
        } catch { throw fail('Vibe could not be reached. Try again in a moment.', 0, 'guest.offline'); }
        // Anything that is not Network's object (a proxy's page, a JSON null) is a plain failure, and only words are shown.
        const got = await r.json().catch(() => null);
        const d = got && typeof got === 'object' ? got : {};
        if (!current()) throw fail('', 0, 'guest.cancelled');
        if (!r.ok || typeof d.answer !== 'string') throw fail((typeof d.error === 'string' && d.error.trim()) || 'Vibe could not answer right now. Try again in a moment.', r.status, String(d.code || ''), d);
        if (!d.answer.trim()) throw fail('Vibe had no answer to that. Try asking another way.', r.status, 'guest.answer_empty', d);
        const receipt = d.receipt && typeof d.receipt.why === 'string' ? { chose: d.receipt.chose ? String(d.receipt.chose) : null, why: String(d.receipt.why) } : null;
        return { answer: d.answer, model: d.model || null, ...quota(d), receipt };
    }
    /** Whether a failure is the day's limit, a resting budget or nothing left today (sign in, no Try again). */
    const limited = (err) => !!err && (err.status === 429 || err.status === 503 || err.code === 'guest.check_unsupported' || err.left === 0);
    /** A failure's kind: 'limited', 'refused', 'empty' or 'failed' (see the head of this file). */
    const kind = (err) => (limited(err) ? 'limited' : err && err.code === 'guest.answer_refused' ? 'refused' : err && err.code === 'guest.answer_empty' ? 'empty' : 'failed');

    root.OpenVibeGuestAsk = { ask, guestId, solve, limited, kind };
})(typeof window !== 'undefined' ? window : globalThis);
