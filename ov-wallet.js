/* The universal Wallet. Loaded by the navbar on first tap; bearer requests never send cookies. */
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
    // A purchase's idempotency key (12-11): crypto.randomUUID is missing on older Safari and WebViews, and the Buy button threw.
    const newKey = () => {
        if (root.OVCompat) return root.OVCompat.uuid();
        const c = root.crypto;
        if (c && typeof c.randomUUID === 'function') return c.randomUUID();
        const b = new Uint8Array(16);
        if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
        b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
        const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    };
    let active = null, openAttempt = 0;
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    function amount(b) {
        const value = Number(b.amount) / Math.pow(10, b.scale || 0);
        // 4.360.0 (one currency, the fair-fees schedule): Vibes at par read as dollars, 400 of them as 4.00 (scale 2).
        return b.currency === 'USD' ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(value)
            : value.toLocaleString(undefined, { minimumFractionDigits: b.scale || 0, maximumFractionDigits: b.scale || 0 });
    }
    function close() { openAttempt++; if (active) active.close(); }
    // 4.221.0: the sheet's marks are the network's glyphs (openvibe-shared/glyphs, openvibe.design/icons);
    // test/wallet-glyphs.test.js keeps them equal to the registry.
    const GLYPHS = {
        wallet: '<path d="M3.5 6.8A2.7 2.7 0 0 1 6.2 4.2H18.4v4.2M3.5 6.8V18a2.1 2.1 0 0 0 2.1 2.1h14.9V8.4H6.2A2.7 2.7 0 0 1 3.5 6.8Z"/><path d="M16.2 14.2h0"/>',
        history: '<path d="M3.8 12.1a8.3 8.3 0 1 0 2.5-5.9L3.8 8.5M3.8 4.2v4.2h4.2"/><path d="M12 7.9v4.3l3.1 1.9"/>',
        store: '<path d="M3.7 8.8L5.3 3.7h13.4L20.3 8.8M3.7 8.8h16.5v1.6a2.8 2.8 0 0 1-5.4 0a2.8 2.8 0 0 1-5.6 0A2.8 2.8 0 0 1 3.7 10.4ZM4.8 12.9v7.2h14.5v-7.2M9.9 20.1v-4.1h4.1v4.1"/>',
        gift: '<rect x="4.45" y="8.15" width="15.1" height="10.4" rx="0.9"/><path d="M3.5 8.15h17M12 8.15v10.4M12 8.15c-1.4-2.8-4.7-3.8-4.7-1.4S12 8.15 12 8.15s4.7 1 4.7-1.4S13.4 5.35 12 8.15"/>',
        list: '<path d="M8.2 5.5h11.9M8.2 12h11.9M8.2 18.5h11.9M3.3 5.5h0M3.3 12h0M3.3 18.5h0"/>',
        trophy: '<path d="M7.9 4h8.4v5.2a4.1 4.1 0 0 1-8.4 0ZM7.9 6.1H4.7a3.2 3.2 0 0 0 3.2 4.1M16.2 6.1h3.2a3.2 3.2 0 0 1-3.2 4.1M12 13.4v4.1M7.9 20.8h8.4"/>',
        check: '<path d="M3.7 12.1l5.4 5.4L20.4 6.1"/>',
        chevron: '<path d="M7.9 3.6l8.4 8.4l-8.4 8.4"/>',
    };
    const glyph = (name, cls) => { const t = el('span', cls || 'ov-wallet-glyph'); t.setAttribute('aria-hidden', 'true'); t.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name] || ''}</svg>`; return t; };
    /** "3 min ago", "2 h ago", "yesterday", or the date. */
    function ago(at) {
        const t = Date.parse(at || ''); if (!Number.isFinite(t)) return '';
        const m = Math.max(0, Math.round((Date.now() - t) / 60000));
        if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
        const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
        return h < 48 ? 'yesterday' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    }
    /**
     * A currency's recent moves, grouped so they read as a list, not a paragraph: every "for the quest …" is one group
     * (Quests done ×10, each quest named in the fold); any other reason is its own row, counted when it repeats.
     */
    function groupMoves(moves) {
        const groups = new Map();
        for (const m of moves) {
            const label = String((m && m.label) || '').replace(/\s+/g, ' ').trim(); if (!label) continue;
            const quest = /^for the quest\s+(.+)$/i.exec(label);
            const key = quest ? 'quest' : label.toLowerCase();
            const g = groups.get(key) || { key, title: quest ? 'Quests done' : label.charAt(0).toUpperCase() + label.slice(1), icon: quest ? 'trophy' : null, items: [], n: 0, delta: 0, at: '' };
            const d = Number(m.delta); if (Number.isFinite(d)) g.delta += d;
            if (quest) g.items.push({ text: quest[1], delta: Number.isFinite(d) ? d : null });
            g.n += 1; if (String(m.at || '') > g.at) g.at = String(m.at || '');
            groups.set(key, g);
        }
        return [...groups.values()].sort((a, b) => b.at.localeCompare(a.at));
    }
    const maker = (issuer) => { const n = String(issuer || '').replace(/^(service|app):/, '').replace(/[-_]+/g, ' ').trim(); return n ? n.charAt(0).toUpperCase() + n.slice(1) : 'OpenVibe'; };
    /**
     * The processor's fee on a purchase of `cents`, as Billing charges it: a card's fee by default; with PayPal, PayPal's
     * own fee (Billing's offer names it as paypal_fee), the total rounded UP to total_rounded_up_to_cents (12-07, the
     * owner: the fan pays PayPal's real fee, in numbers that read cleanly). 0 when no fee is set.
     */
    function processingFee(cents, offer, provider) {
        if (!offer || !(cents > 0)) return 0;
        const pp = String(provider || '').toLowerCase() === 'paypal' && offer.paypal_fee;
        // one of the first people who pay with PayPal (Billing's paypal_promo, 12-07): no fee on their first purchase
        if (pp && offer.paypal_promo && offer.paypal_promo.applies) return 0;
        if (pp && (pp.pct || pp.cents)) {
            const step = Math.max(1, Math.round(pp.total_rounded_up_to_cents || 1));
            return Math.ceil((cents + (cents * (pp.pct || 0)) / 100 + (pp.cents || 0) - 1e-9) / step) * step - cents;
        }
        const f = offer.processing_fee;
        return f && (f.pct || f.cents) ? Math.round((cents * (f.pct || 0)) / 100 + (f.cents || 0)) : 0;
    }

    /**
     * A hosted checkout is followed only to a host Billing names for the chosen provider (checkout.providers:
     * [{ name, hosts }]) or to Billing itself. Anything else — http, a URL with a username, a foreign host — is refused.
     * `chosen` is the provider the person picked: then only its hosts count (the review of #1012: a Card purchase whose
     * answer pointed at PayPal's host was followed). Without it, any listed provider's (the public two-argument form).
     */
    function checkoutAllowed(value, providers, chosen) {
        let url;
        try { url = new URL(String(value)); } catch { return false; }
        if (url.protocol !== 'https:' || url.username || url.password) return false;
        const hosts = new Set(['billing.openvibe.network']);
        const named = chosen === undefined ? providers || [] : (providers || []).filter((p) => p && p.name === chosen);
        for (const provider of named) for (const host of (provider && provider.hosts) || []) {
            if (typeof host === 'string' && host) hosts.add(host.toLowerCase());
        }
        return hosts.has(url.hostname.toLowerCase());
    }
    // What the sheet last showed in this tab (the wallet's own answer: the person's balances and recent lines, kept only
    // in their tab): the next opening starts from it,
    // so the cards are right from the first frame. Forgotten when the account changes. What is for sale (checkout) is not
    // kept: only this opening's own answer says whether payments are open.
    const KEEP = 'ov-wallet-last';
    const kept = () => { try { const j = JSON.parse(root.sessionStorage.getItem(KEEP) || 'null'); if (!(j && j.balances && j.subject && j.subject.id)) return null; delete j.checkout; return j; } catch { return null; } };
    const keep = (d) => { try { const { checkout: _, ...shown } = d; root.sessionStorage.setItem(KEEP, JSON.stringify(shown)); } catch { /* a closed store: it opens with placeholders */ } };
    // The words of a closed checkout before ov-payments-note.js has drawn its note, and where it never does (slow or missing).
    const PAY_WORDS = {
        checking: { title: 'Checking payments', message: 'Nothing is for sale until we know payments are open.' },
        unknown: { title: 'We can’t check payments right now', message: 'Nothing is for sale until we can. Try again in a few minutes.' },
        frozen: { title: 'Adding Vibes is paused', message: 'Your balances and items are still here.' },
    };
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('openvibe-auth-changed', () => { try { root.sessionStorage.removeItem(KEEP); } catch { /* */ } });

    // 4.202.0 (asks 304 and 318): the wallet sits in the one window (ov-window.js, loaded from beside this file): the
    // same motion, keys, phone sheet and window style as every other window; its own <dialog> where that is missing.
    const WALLET_REV = { 'ov-window.js': '2bdef0b671fe', 'ov-payments-note.js': '16e3508ed041' };
    const selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    /** A script from beside this file, once; null where it cannot load. */
    function beside(file, name) {
        return new Promise((ok) => {
            if (root[name]) return ok(root[name]);
            const m = /^(https?:\/\/[^?#]*\/)ov-wallet(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m) return ok(null);
            const sc = document.createElement('script');
            sc.src = m[1] + file + (WALLET_REV[file] ? '?v=' + WALLET_REV[file] : '');
            sc.onload = () => ok(root[name] || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
    }
    const needWindow = () => beside('ov-window.js', 'OVWindow');
    async function open(options) {
        close();
        const attempt = openAttempt;
        const token = (options.getToken ? options.getToken() : options.token) || null;
        // cookieSession: no token for the page (httpOnlyAccess sites): ask with the person's Network cookie instead.
        const cookie = !token && options.cookieSession === true;
        if (!token && !cookie) throw new Error('Sign in to open your wallet');
        // Every site's connect-src allows openvibe.network and refuses billing./inventory.openvibe.network, so the
        // sheet asks Network's relays (/api/frame/wallet/…); Network forwards the bearer and never a cookie.
        const walletApi = `${(options.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '')}/wallet`;
        const controller = new AbortController();
        const W = await needWindow();
        // A second click or a close can overtake the first while the window code loads. Only the latest
        // open gets to mount a dialog or set its description and focus.
        if (attempt !== openAttempt) return null;
        let win = null;
        const dialog = W ? el('div', 'ov-wallet ov-wallet-in') : el('dialog', 'ov-wallet');
        dialog.setAttribute('aria-labelledby', 'ov-wallet-title');
        const header = el('header', 'ov-wallet-head'), heading = el('div', 'ov-wallet-name');
        const title = el('h2', '', 'Wallet'); title.id = 'ov-wallet-title'; title.tabIndex = -1;   // where focus goes when its control is gone
        heading.append(title, el('small', '', 'Yours on every OpenVibe site'));
        header.append(glyph('wallet', 'ov-wallet-mark'));
        const exit = el('button', 'ov-wallet-close', '×'); exit.type = 'button'; exit.setAttribute('aria-label', 'Close wallet');
        header.append(heading, exit);
        const body = el('div', 'ov-wallet-body is-first'), status = el('p', 'ov-wallet-status', '');
        status.setAttribute('role', 'status'); body.append(status); dialog.append(header, body); if (W) exit.remove();   // the window's own × closes it
        // 12-21 (the review of Live #1674: Donate with no Vibes opened the Wallet, and the reason stayed behind it): why the
        // wallet was opened, when a caller says so. Plain text at the top of the body, read with the dialog's name (its
        // description: on the <dialog>, or on the shared window's dialog, the one that has focus), never over Close.
        const why = typeof options.note === 'string' ? options.note.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
        const reason = why ? el('p', 'ov-wallet-reason', why) : null;   // kept first through every render below
        if (reason) {
            reason.id = 'ov-wallet-reason';
            body.prepend(reason);
            dialog.setAttribute('aria-describedby', reason.id);
        }
        const lead = reason ? [reason] : [];
        const previousFocus = document.activeElement, previousOverflow = document.documentElement.style.overflow;
        // A site's surfaces.js locks the page for any modal dialog and restores it on close; locking here as well would
        // make its saved state "hidden". Only a page without it needs the wallet's own lock.
        const ownLock = !!W || !root.OVSurfaces;   // in the window there is no <dialog> for surfaces.js to see
        // live: data is this opening's own wallet answer (a kept copy never says payments are open); failed: it could not come.
        let live = false, failed = false;
        let disposed = false, data = null, allItems = null, equipped = {}, kinds = [], storeItems = [], changeData = null;
        const here = { store: false, items: false };   // which parts have answered: until then a placeholder of their size stands in
        const wait = (n, cls) => { const w = el('div', 'ov-wallet-wait-set'); w.setAttribute('aria-hidden', 'true'); for (let i = 0; i < n; i += 1) w.append(el('div', `ov-wallet-wait ${cls || ''}`)); return w; };
        const shown = {};   // what each balance last showed, so a change counts from it
        const pending = new Map();
        const session = { close() {
            if (disposed) return; disposed = true; controller.abort();
            if (win) { const w = win; win = null; w.close(); } else if (dialog.close) dialog.close();
            dialog.remove();
            if (ownLock) document.documentElement.style.overflow = previousOverflow;
            document.removeEventListener('openvibe-auth-changed', session.close);
            if (active === session) active = null;
            if (previousFocus && previousFocus.isConnected) previousFocus.focus();
        } };
        active = session;
        const identity = () => {
            if (disposed || (options.getToken && (options.getToken() || null) !== token)) { session.close(); throw new Error('Your account changed. Open Wallet again.'); }
        };
        async function request(path, method = 'GET', payload, publicRead = false) {
            identity();
            const r = await fetch(walletApi + path, { method, credentials: cookie && !publicRead ? 'include' : 'omit', signal: controller.signal,
                headers: { ...(publicRead || !token ? {} : { Authorization: `Bearer ${token}` }), ...(payload ? { 'Content-Type': 'application/json' } : {}) },
                ...(payload ? { body: JSON.stringify(payload) } : {}) });
            const value = await r.json(); identity();
            // A refusal keeps Billing's code and its own data (billing.payments_closed carries details.payments, its words).
            if (!r.ok) throw Object.assign(new Error(value.detail || 'This is temporarily unavailable. Please try again.'), { code: value.code, details: value.details });
            return value;
        }
        // What went wrong, in a person's words: a program's own error (a TypeError from a read that came back in another
        // shape, a failed fetch) is never shown as it is.
        function said(error) {
            if (error && error.name === 'TypeError' && /fetch|network|load/i.test(error.message || '')) return 'Your wallet could not be reached. Check your connection and try again.';
            if (!error || (error.name && error.name !== 'Error') || !error.message) return 'Part of your wallet could not be loaded. Close Wallet and open it again.';
            return error.message;
        }
        function message(error) { if (!disposed) { status.textContent = said(error); status.classList.add('is-error'); status.scrollIntoView({ block: 'nearest' }); } }
        function button(label, action, cls) {
            const b = el('button', cls || 'ov-wallet-button', label); b.type = 'button';
            b.addEventListener('click', async () => {
                if (b.disabled) return; b.disabled = true;
                try { identity(); await action(); } catch (e) { message(e); } finally { if (b.isConnected) b.disabled = false; }
            }); return b;
        }
        function section(title, description, icon, into) {
            const s = el('section', 'ov-wallet-section'), head = el('div', 'ov-wallet-sh'), words = el('div');
            words.append(el('h3', '', title)); if (description) words.append(el('p', 'ov-wallet-muted', description));
            if (icon) head.append(glyph(icon)); head.append(words); s.append(head); (into || body).append(s); return s;
        }
        /** Nothing here yet, said as a small card with its mark (never two grey lines under a heading). */
        function empty(icon, line, sub) {
            const e = el('div', 'ov-wallet-empty'); e.append(glyph(icon)); const w = el('div'); w.append(el('strong', '', line)); if (sub) w.append(el('span', '', sub)); e.append(w); return e;
        }
        function preview(art, name) {
            const p = el('div', 'ov-wallet-preview');
            if (art && /^med_[0-9A-HJKMNP-TV-Z]{26}$/.test(art.media_id || '')) {
                // The drawn picture as Media's 96 px raster (4.410.0): the stored SVGs carried xmlns twice (SDK 0.206.0 fixes the
                // cleaner), which no browser draws; Media's renderer does. A picture that still fails shows the item's emoji.
                const img = el('img'); img.src = `https://openvibe.media/o/${art.media_id}?w=96`; img.alt = ''; img.width = 48; img.height = 48; img.loading = 'lazy'; img.decoding = 'async';
                img.onerror = () => { img.remove(); if (art.emoji) p.textContent = String(art.emoji).slice(0, 12); else p.append(el('span', 'ov-wallet-sample', name)); };
                p.append(img);
            } else if (art && art.emoji) p.textContent = String(art.emoji).slice(0, 12);
            else { p.append(el('span', 'ov-wallet-sample', name)); if (art && /rainbow|neon|galaxy/.test(art.token || '')) p.classList.add('is-rainbow'); }
            return p;
        }
        async function refreshWallet() {
            data = await request('/api/v1/me/wallet'); live = true;
            if (options.onWallet) options.onWallet(data);
        }
        async function refreshItems() {
            [allItems, equipped] = await Promise.all([
                request('/api/v1/me/items?limit=100'),
                request(`/api/v1/people/${encodeURIComponent(data.subject.id)}/equipped`, 'GET', null, true),
            ]);
        }
        /**
         * What the sheet knows of payments, as a key that changes when the checkout must be drawn again: 'open:…' only from
         * this opening's own answer with Billing's payments.open true (and its offers), never from a kept copy.
         */
        function payState() {
            if (!live) return failed ? 'unknown' : 'checking';
            if (data.money_writes_frozen) return 'frozen';
            const offers = data.checkout || {}, p = offers.payments;
            if (p && p.open === true) return 'open:' + JSON.stringify(offers);
            return p && p.open === false && p.title ? 'closed:' + JSON.stringify(p) : 'unknown';
        }
        const drawn = new WeakMap();   // each checkout form: its kind and the payState it was drawn for
        /**
         * A checkout drawn for an older payState is drawn again; focus follows it only when it was in it. `focused` is what
         * had focus in it before a redraw took the form out of the page (and focus with it); else what has it now.
         */
        function reconcile(focused = document.activeElement) {
            const form = body.querySelector('.ov-wallet-checkout'), was = form && drawn.get(form);
            const inside = !!form && !!focused && form.contains(focused);
            if (was && was.state !== payState()) checkout(was.kind, { focus: inside });
            else if (inside && document.activeElement !== focused) focused.focus({ preventScroll: true });
        }
        /**
         * The person closes a checkout (Got it, Cancel): back to the card's own button (Safari does not focus a button that
         * is clicked, so it is looked up), or to the Wallet heading when it is gone or disabled now (adding paused since the
         * tap, the review of #1012): focus never falls out of the sheet with the form.
         */
        function dismiss(form, kind) {
            form.remove();
            const opener = body.querySelector(`.ov-wallet-balance.is-${kind === 'vibes' ? 'vibes' : 'balance'} .ov-wallet-button`);
            if (opener && !opener.disabled) opener.focus();
            if (!opener || document.activeElement !== opener) title.focus({ preventScroll: true });
        }
        // focus: false when the sheet redraws it (fresh news, not the person's tap): it neither scrolls nor takes focus.
        function checkout(kind, { focus = true } = {}) {
            const old = body.querySelector('.ov-wallet-checkout'); if (old) old.remove();
            const form = el('form', 'ov-wallet-checkout');
            const state = payState(); drawn.set(form, { kind, state });
            const offers = live ? data.checkout || {} : {}, topup = offers.topup || {};
            // Billing takes no payments for now, did not say that it does, or has not answered this opening yet: words,
            // nothing to fill in. The words are there at once; ov-payments-note.js draws Billing's note over them when it comes.
            if (!state.startsWith('open:')) {
                form.classList.add('is-closed');
                const pay = offers.payments, words = state.startsWith('closed:') ? { title: pay.title, message: pay.message || '' } : PAY_WORDS[state];
                const plain = [el('h3', '', words.title), el('p', '', words.message)];
                const done = button('Got it', () => dismiss(form, kind), 'ov-wallet-button');
                form.append(...plain, done); body.prepend(form);
                if (focus) { form.scrollIntoView({ block: 'start' }); done.focus({ preventScroll: true }); }
                if (state.startsWith('closed:') || state === 'unknown') beside('ov-payments-note.js', 'OVPayments').then((P) => {
                    // Only into the form it was asked for, still showing; it moves no focus and no scroll.
                    if (!P || !form.isConnected || drawn.get(form).state !== payState()) return;
                    for (const n of plain) n.remove();
                    form.prepend(P.note(P.closed(state === 'unknown' ? null : offers)));
                });
                return;
            }
            form.append(el('h3', '', kind === 'vibes' ? 'Buy Vibes' : 'Get Vibes'));
            // Billing names each provider and the hosts its hosted checkout may use; an older answer (plain names)
            // still lists the provider but allows no checkout host, so the sheet fails closed rather than guess.
            const providers = (offers.providers || []).map((p) => (typeof p === 'string' ? { name: p, hosts: [] } : p)).filter((p) => p && p.name);
            // Nothing to pay with: words and Got it, as a closed answer has. When a fresh read takes the providers away while the
            // person types in the form (the review of #1012), focus goes to Got it in it, never out of the sheet with the form.
            if (!providers.length || (kind === 'topup' && !topup.enabled)) {
                form.classList.add('is-closed');
                const done = button('Got it', () => dismiss(form, kind), 'ov-wallet-button');
                form.append(el('p', '', 'Checkout is not available right now. Please try again later.'), done); body.prepend(form);
                if (focus) { form.scrollIntoView({ block: 'start' }); done.focus({ preventScroll: true }); }
                return;
            }
            const providerLabel = el('label', '', 'Pay with'), provider = el('select');
            for (const p of providers) { const option = el('option', '', p.name === 'stripe' ? 'Card' : p.name); option.value = p.name; provider.append(option); }
            providerLabel.append(provider);
            const amountLabel = el('label', '', kind === 'vibes' ? 'Vibes' : 'Amount to add');
            const input = el(kind === 'vibes' ? 'input' : 'select');
            // At par (scale 2) Vibes are typed as dollars of Vibes (10.00); the purchase is still whole hundredths.
            const vscale = kind === 'vibes' ? Number(offers.vibes.scale) || 0 : 0, unit = Math.pow(10, vscale);
            if (kind === 'vibes') { input.type = 'number'; input.min = offers.vibes.minimum / unit; input.max = offers.vibes.maximum / unit; input.step = vscale ? '0.01' : '1'; input.value = offers.vibes.minimum / unit; input.required = true; input.inputMode = vscale ? 'decimal' : 'numeric'; }
            else for (const cents of topup.amounts_cents || []) { const opt = el('option', '', amount({ amount: cents, scale: 2, currency: 'USD' })); opt.value = cents; input.append(opt); }
            amountLabel.append(input);
            const cost = el('p', 'ov-wallet-muted');
            const usd = (c) => amount({ amount: c, scale: 2, currency: 'USD' });
            // Vibes v2 (12-11, the owner): the packs, each with its one price whichever way you pay; a pack fills the box.
            // Shown when Billing prices by pack (more than one tier); at par a box is all there is.
            const PACKS = [500, 1000, 2500, 5000, 10000, 25000];
            const tiersDesc = kind === 'vibes' ? [...(offers.vibes.price_tiers || [])].sort((a, b) => b.min - a.min) : [];
            const priceOf = (bits) => { const t = tiersDesc.find((x) => bits >= x.min); return t ? Math.round(bits * t.usd_per_bit * 100) : null; };
            const packRow = el('div', 'ov-wallet-packs');
            if (kind === 'vibes' && tiersDesc.length > 1) {
                packRow.setAttribute('role', 'group'); packRow.setAttribute('aria-label', 'Packs');
                for (const bits of PACKS.filter((b) => b >= (Number(offers.vibes.minimum) || 0) && b <= (Number(offers.vibes.maximum) || Infinity))) {
                    const cents = priceOf(bits); if (cents == null) continue;
                    const b = el('button', 'ov-wallet-pack'); b.type = 'button'; b.dataset.bits = String(bits); b.setAttribute('aria-pressed', 'false');
                    b.append(el('b', '', `${(bits / unit).toLocaleString()} Vibes`), el('span', '', usd(cents)));
                    b.addEventListener('click', () => { input.value = String(bits / unit); input.dispatchEvent(new Event('input')); });
                    packRow.append(b);
                }
            }
            // The card processor's own fee is added to the price at checkout, as Billing names it: shown as its own line.
            // The fee follows the way the fan pays (PayPal costs more than a card, 12-07): the same rule Billing charges.
            const fee = (c) => (kind === 'vibes' ? processingFee(c, offers.vibes, provider.value) : 0);
            const isPaypal = () => String(provider.value).toLowerCase() === 'paypal' && !!(offers.vibes && offers.vibes.paypal_fee);
            function quote() {
                const quantity = kind === 'vibes' ? Math.round(Number(input.value) * unit) : Number(input.value);
                const tier = kind === 'vibes' && [...offers.vibes.price_tiers].sort((a, b) => b.min - a.min).find((t) => quantity >= t.min);
                const cents = kind === 'vibes' ? (tier ? Math.round(quantity * tier.usd_per_bit * 100) : null) : quantity + Math.ceil(quantity * topup.fee_bps / 10000);
                const f = cents == null ? 0 : fee(cents);
                for (const b of packRow.children) b.setAttribute('aria-pressed', String(Number(b.dataset.bits) === quantity));
                // What is in the price (Vibes v2): the credit it holds and the rest, as information, never added.
                const perUsd = Number(offers.vibes && offers.vibes.bits_per_usd) || 100;
                const credit = kind === 'vibes' ? Math.round((quantity * 100) / perUsd) : 0;
                cost.textContent = cents == null ? 'Choose a valid amount.'
                    : kind === 'vibes' && !f && packRow.children.length && cents > credit
                        ? `Total ${usd(cents)}: ${usd(credit)} of credit + ${usd(cents - credit)} for payment processing and running OpenVibe. One price, whichever way you pay.`
                    : isPaypal() && offers.vibes.paypal_promo && offers.vibes.paypal_promo.applies
                        ? `Total ${usd(cents)}. No fee: you're one of the first ${offers.vibes.paypal_promo.first} people to pay with PayPal (${offers.vibes.paypal_promo.left} ${offers.vibes.paypal_promo.left === 1 ? 'place' : 'places'} left).`
                    : f && isPaypal() ? `${usd(cents)} of Vibes + ${usd(f)} PayPal fee = ${usd(cents + f)}. PayPal costs more than a card; the total is rounded up to the next ${offers.vibes.paypal_fee.total_rounded_up_to_cents || 1}¢ and those few cents stay with OpenVibe.`
                    : f ? `${usd(cents)} of Vibes + ${usd(f)} card fee = ${usd(cents + f)}. OpenVibe adds nothing; the card fee goes to the card processor.`
                        : `Total ${usd(cents)}${kind === 'topup' && topup.fee_bps ? ' including the top-up fee' : ''}. Confirm the final total at checkout.`;
            }
            input.addEventListener('input', quote); provider.addEventListener('change', quote); quote();
            const submit = el('button', 'ov-wallet-button is-primary', 'Continue to checkout'); submit.type = 'submit';
            form.append(...(packRow.children.length ? [packRow] : []), amountLabel, providerLabel, cost);
            // What creators keep, and a change Billing has announced (with its date and the page that explains it).
            if (kind === 'vibes') {
                const v = offers.vibes;
                if (v.creator_receives_pct != null && v.creator_receives_pct < 100) form.append(el('p', 'ov-wallet-muted', `Creators keep ${v.creator_receives_pct}% of every tip.`));
                if (v.next && v.next.from) {
                    const on = new Date(v.next.from);
                    const note = el('p', 'ov-wallet-note', `From ${on.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}: 100 Vibes cost ${usd(Math.round(100 * ((v.next.price_tiers || [])[0] || { usd_per_bit: 0.01 }).usd_per_bit * 100))} and read as 1.00, the card fee is shown as itself, creators keep ${v.next.creator_receives_pct}% of tips. `);
                    if (v.next.policy_url && /^https:\/\//.test(v.next.policy_url)) { const a = el('a', '', 'How Vibes work'); a.href = v.next.policy_url; a.target = '_blank'; a.rel = 'noopener'; note.append(a); }
                    form.append(note);
                }
            }
            form.append(submit, button('Cancel', () => dismiss(form, kind), 'ov-wallet-button'));
            let attempt = null;
            form.addEventListener('submit', async (event) => {
                event.preventDefault(); if (submit.disabled || !form.reportValidity()) return; submit.disabled = true;
                try {
                    if (!attempt) attempt = { idempotency_key: root.crypto.randomUUID(), provider: provider.value,
                        ...(kind === 'vibes' ? { vibes: Math.round(Number(input.value) * unit) } : { amount_cents: Number(input.value) }) };
                    input.disabled = true; provider.disabled = true;
                    const result = await request(kind === 'vibes' ? '/api/v1/me/vibes/buy' : '/api/v1/me/wallet/topups', 'POST', attempt);
                    if (!checkoutAllowed(result.checkout_url, providers, attempt.provider)) throw new Error('Checkout is unavailable.');
                    root.location.assign(result.checkout_url);
                } catch (e) {
                    submit.disabled = false;
                    // Billing closed payments after this sheet read them (the review of #1012): its refusal says so with its
                    // words; the checkout shows them in place of the form, as a fresh closed answer would, until the next read.
                    const closed = e && e.code === 'billing.payments_closed' && e.details && e.details.payments;
                    if (closed && closed.open === false && closed.title && live && !disposed) {
                        data = { ...data, checkout: { ...(data.checkout || {}), payments: closed, providers: [] } };
                        const now = document.activeElement;
                        if (form.isConnected) checkout(kind, { focus: !now || now === document.body || form.contains(now) });
                    }
                    message(e);
                }
            });
            body.prepend(form); if (focus) { form.scrollIntoView({ block: 'start' }); input.focus(); }
        }
        /** "What are Vibes?": what the balance is and is not, in four lines, folded under the Vibes card. */
        function vibesFacts(perUsd, scale) {
            const d = el('details', 'ov-wallet-facts'), s = el('summary', '', 'What are Vibes?'), list = el('ul');
            const lines = [
                'Credit for OpenVibe\'s own goods and services. Vibes you buy are for spending here and can\'t be withdrawn.',
                // 12-11 (Vibes v2, the owner): whole Vibes again, 100 of them a dollar; at scale 2 the same par reads 1.00 = $1.00.
                perUsd === 100 ? `${scale === 2 ? '1.00 Vibes is $1.00' : '100 Vibes is $1'} of credit. Every price is shown before you pay.` : 'Prices are shown in Vibes before you pay.',
                'Your Vibes never expire.',
                'Not a bank account: Vibes earn no interest and are not a deposit. Add what you plan to use.',
                'Creators can cash out the tips they receive.',
            ];
            for (const line of lines) list.append(el('li', '', line));
            d.append(s, list); return d;
        }
        // Before anything is known (the first opening in a tab): three cards' worth of room, so nothing moves when they come.
        function hold() { body.replaceChildren(...lead, status, wait(3, 'is-card'), wait(2, 'is-row')); status.textContent = 'Opening your wallet…'; }
        // A checkout the person opened stays open through a redraw (12-11: a tap on Add Vibes in the sheet's first moment
        // was undone when the items arrived and the sheet drew itself again; the test caught it on a busy runner).
        // 12-22 (the review of #1012): a redraw draws every card again, so focus on one of their controls (Add Vibes, How to
        // earn, What are Vibes?, a Buy) fell to the page. It goes to the control with the same key in the new cards (a
        // fold it was on keeps its open state), or to the Wallet heading when there is none or it is disabled now.
        function render() {
            const keep = body.querySelector('.ov-wallet-checkout'), focused = document.activeElement;
            const card = !!focused && focused !== body && body.contains(focused) && !(keep && keep.contains(focused));
            const key = card ? focused.getAttribute('data-wallet-key') || '' : null;
            const fold = card && focused.parentElement && focused.parentElement.tagName === 'DETAILS' ? focused.parentElement.open : null;
            renderSheet();
            if (keep && !body.contains(keep)) body.prepend(keep);
            reconcile(focused);   // but never with what an older answer offered (a kept copy, or payments since closed or opened)
            if (key === null || (focused.isConnected && document.activeElement === focused)) return;
            const next = key ? [...body.querySelectorAll('[data-wallet-key]')].find((n) => n.getAttribute('data-wallet-key') === key) : null;
            if (next) { if (fold !== null && next.parentElement.tagName === 'DETAILS') next.parentElement.open = fold; next.focus({ preventScroll: true }); }
            if (!next || document.activeElement !== next) title.focus({ preventScroll: true });
        }
        const keyed = (node, key) => { node.setAttribute('data-wallet-key', key); return node; };
        function renderSheet() {
            body.replaceChildren(...lead, status); status.textContent = data.money_writes_frozen ? 'Adding Vibes and buying are paused. Your balances and items are still here.' : '';
            status.classList.remove('is-error');
            // The bar keeps the last window in this tab after marking it read. A direct sheet read supplies it when
            // the bar has not yet fetched changes. Reasons are the API's plain labels, never ledger keys.
            const balances = el('div', 'ov-wallet-balances'); body.append(balances);
            const pair = el('div', 'ov-wallet-pair');
            const changeWindow = (root.OpenVibePurse && root.OpenVibePurse.recentChanges()) || changeData;
            const changes = [];
            if (changeWindow) {
                for (const [key, id, name] of [['opencoins', 'coins', 'OpenCoins'], ['vibes', 'vibes', 'Vibes'], ['channel_points', 'channel-points', 'Channel points']]) {
                    const part = changeWindow[key];
                    if (part && Number.isSafeInteger(Number(part.net)) && Number(part.net) !== 0) changes.push({ id, name, part });
                }
                changes.sort((a, b) => String((b.part.moves || []).at(-1)?.at || '').localeCompare(String((a.part.moves || []).at(-1)?.at || '')));
            }
            if (changes.length) {
                const sec = section('What changed', 'Since you last looked.', 'history', pair);
                sec.classList.add('ov-wallet-changes');
                for (const { id, name, part } of changes) {
                    const row = el('div', 'ov-wallet-change'), info = el('div', 'ov-wallet-change-t');
                    const purse = root.OpenVibePurse || null;
                    const mark = el('span', 'ov-wallet-change-ic'); if (purse && purse.icon) { mark.innerHTML = purse.icon(id === 'channel-points' ? 'coins' : id, 22); mark.setAttribute('data-purse', id === 'channel-points' ? 'coins' : id); } else mark.append(glyph('wallet'));
                    mark.setAttribute('aria-hidden', 'true');
                    const moves = Array.isArray(part.moves) ? [...part.moves].sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))) : [];
                    const groups = groupMoves(moves);
                    info.append(el('strong', '', name));
                    const line = groups.slice(0, 2).map((g) => (g.n > 1 ? `${g.title} ×${g.n}` : g.title)).join(' · ') + (groups.length > 2 ? ` · ${groups.length - 2} more` : '');
                    const when = ago(moves[0] && moves[0].at);
                    if (line || when) info.append(el('small', '', [line, when].filter(Boolean).join(' · ')));
                    // A Vibes net is in hundredths at par (scale 2): 25 of them read 0.25, never +25 (12-11).
                    const vsc = id === 'vibes' && data.balances && data.balances.vibes ? Number(data.balances.vibes.scale) || 0 : 0;
                    const n = Number(part.net) / Math.pow(10, vsc), full = `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: vsc, maximumFractionDigits: vsc }).replace(/,/g, '\u2009')}`;
                    const compact = Math.abs(n) > 10000 ? `${n > 0 ? '+' : '−'}${Math.round(Math.abs(n) / 1000)}k` : full;
                    const value = el('span', `ov-wallet-change-n ${n > 0 ? 'is-gain' : 'is-loss'}`, compact);
                    value.style.fontVariantNumeric = 'tabular-nums'; value.title = full; value.setAttribute('aria-label', full);
                    row.append(mark, info, value);
                    // Each move, in a fold: the quests by name, the rest as they were said.
                    if (moves.length > 1 || groups.some((g) => g.items.length)) {
                        const more = el('details', 'ov-wallet-change-more'), sum = keyed(el('summary'), `changes:${id}`);
                        sum.append(el('span', '', `See all ${moves.length}`), glyph('chevron', 'ov-wallet-chev'));
                        const list = el('ul');
                        const signed = (v) => (v == null || !v ? null : el('b', v > 0 ? 'is-gain' : 'is-loss', `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString()}`));
                        const item = (icon, text, v) => { const li = el('li'); li.append(glyph(icon), el('span', '', text)); const b = signed(v); if (b) li.append(b); list.append(li); };
                        for (const g of groups) {
                            if (g.items.length) for (const it of g.items) item(g.icon || 'list', it.text, it.delta);
                            else item('list', g.n > 1 ? `${g.title} ×${g.n}` : g.title, g.delta);
                        }
                        more.append(sum, list); row.append(more);
                    }
                    sec.append(row);
                }
            }
            body.append(pair);
            // Vibes ARE the balance (D13; the owner 12-09: "account balance is called vibes basically, they're the same"):
            // the sheet shows OpenCoins and Vibes. Billing's `balance` (the second pot, never opened in production) is not
            // drawn; older sheets still read it, so Billing keeps sending it.
            // Vibes first: the person's money, the balance they spend everywhere; OpenCoins after it (4.392.0).
            const SAY = { vibes: 'Spend it on AI, desktops, items and tips for creators.', coins: 'Earned by watching, chatting and quests; spent on items. No cash value.' };
            for (const id of ['vibes', 'coins']) {
                const b = data.balances[id];
                if (!b) continue;
                const card = el('article', `ov-wallet-balance is-${id}`);
                const numeric = Number(b.amount) / Math.pow(10, b.scale || 0);
                const words = (n) => amount({ ...b, amount: String(Math.round(n * Math.pow(10, b.scale || 0))) });
                // The currency's own icon and colour (purse.js, the one the bar's pill has); the letter where that file is not on the page.
                const purse = root.OpenVibePurse || null;
                const symbol = el('span', 'ov-wallet-symbol', purse ? null : { coins: 'O', vibes: 'V', balance: '$' }[id]);
                if (purse) { symbol.innerHTML = purse.icon(id, 30); symbol.classList.add('is-drawn', 'ovp-play'); symbol.setAttribute('aria-hidden', 'true'); card.setAttribute('data-purse', id); }
                const title = el('div', 'ov-wallet-balance-title'); title.append(symbol, el('h3', '', b.label));
                // What each one is, said on the card (the owner, 12-11: "people gotta know this is a virtual account credit
                // balance to be spent on our goods and services"): Vibes are the credit balance, OpenCoins free points.
                title.querySelector('h3').append(el('span', 'ov-wallet-kind', id === 'vibes' ? 'Your credit balance' : 'Free points'));
                const value = el('p', 'ov-wallet-value', amount(b));
                card.append(title, value);
                const perUsd = Number(data.bits_per_usd);
                if (id === 'vibes' && perUsd > 0 && Number.isFinite(Number(b.amount))) card.append(el('p', 'ov-wallet-par', `${amount({ amount: String(Math.round(Number(b.amount) * 100 / perUsd)), scale: 2, currency: 'USD' })} of credit`));
                card.append(el('p', 'ov-wallet-purpose', SAY[id] || b.purpose));
                if (id === 'coins') { const link = keyed(el('a', 'ov-wallet-button', 'How to earn'), 'earn:coins'); link.setAttribute('aria-label', b.action || 'How to earn OpenCoins'); link.href = 'https://openvibe.network/my#coins'; card.append(link); }
                else { const action = keyed(button(b.action, () => checkout(id === 'vibes' ? 'vibes' : 'topup')), `add:${id}`); action.disabled = data.money_writes_frozen; card.append(action); }
                if (id === 'vibes') { const facts = vibesFacts(perUsd, Number(b.scale) || 0); keyed(facts.querySelector('summary'), 'facts:vibes'); card.append(facts); }
                balances.append(card);
                // The number counts in as the sheet opens; after a purchase it counts to the new amount and the currency's
                // pieces leave (or reach) its card. The full amount is what a screen reader hears, at once.
                if (purse && isFinite(numeric)) {
                    const was = shown[id]; shown[id] = numeric;
                    value.setAttribute('aria-label', amount(b));
                    if (was == null) purse.count(value, numeric * .82, numeric, words);
                    else if (was !== numeric) { purse.count(value, was, numeric, words); card.classList.add(numeric > was ? 'is-gain' : 'is-loss'); setTimeout(() => { if (card.isConnected) purse.burst(card, id, numeric - was); }, 60); }
                }
            }
            const store = section('Store', 'A little more you. Items travel with your OpenVibe account.', 'store');
            const grid = el('div', 'ov-wallet-grid'); store.append(grid);
            if (!here.store) grid.append(wait(2, 'is-tile'));
            else if (!storeItems.length) grid.append(empty('store', 'New items are on their way', 'They appear here once they pass review.'));
            for (const item of storeItems) {
                const card = el('article', 'ov-wallet-item'); card.append(preview(item.preview, item.name), el('h4', '', item.name), el('p', 'ov-wallet-muted', `By ${maker(item.issuer)}`));
                const owned = item.owned || (allItems && allItems.instances.some((i) => i.definition_id === item.id && i.state === 'owned'));
                const prices = el('div', 'ov-wallet-prices');
                if (owned) { const o = el('span', 'ov-wallet-owned', 'Owned'); o.prepend(glyph('check', 'ov-wallet-tick')); prices.append(o); }
                else for (const [currency, price] of Object.entries(item.prices)) {
                    const word = currency === 'vibes' ? 'Vibes' : 'OpenCoins';
                    const vs = currency === 'vibes' && data.balances && data.balances.vibes ? Number(data.balances.vibes.scale) || 0 : 0;
                    const buy = button(`Buy · ${amount({ amount: price, scale: vs, currency })} ${word}`, async () => {
                        let attempt = pending.get(item.id);
                        if (!attempt) { attempt = { currency, idempotency_key: newKey() }; pending.set(item.id, attempt); }
                        if (attempt.currency !== currency) throw new Error('Retry this item in the currency you chose first.');
                        await request(`/api/v1/store/${encodeURIComponent(item.id)}/buy`, 'POST', attempt);
                        await Promise.all([refreshWallet(), refreshItems()]); render();
                    }, 'ov-wallet-price'); keyed(buy, `buy:${item.id}:${currency}`); buy.disabled = data.money_writes_frozen || !item.available;
                    buy.setAttribute('aria-label', `Buy ${item.name} for ${price.toLocaleString()} ${word}`); buy.title = `Buy for ${price.toLocaleString()} ${word}`;
                    const purse = root.OpenVibePurse; buy.textContent = '';
                    const ic = el('span', 'ov-wallet-price-ic'); ic.setAttribute('aria-hidden', 'true'); if (purse && purse.icon) { ic.innerHTML = purse.icon(currency === 'vibes' ? 'vibes' : 'coins', 16); ic.setAttribute('data-purse', currency === 'vibes' ? 'vibes' : 'coins'); } else ic.textContent = currency === 'vibes' ? 'V' : 'O';
                    buy.append(ic, el('span', '', price.toLocaleString())); prices.append(buy);
                }
                card.append(prices);
                grid.append(card);
            }
            const mine = section('Your items', 'Wear them wherever their kind is supported.', 'gift');
            const owned = allItems ? allItems.instances.filter((i) => i.state === 'owned') : [];
            if (!here.items) mine.append(wait(2, 'is-row'));
            else if (!owned.length) mine.append(empty('gift', 'Your collection starts here', 'What you get or earn shows up here, ready to wear.'));
            for (const item of owned) {
                const def = allItems.definitions[item.definition_id]; if (!def) continue;
                const kind = kinds.find((k) => k.id === def.kind), row = el('article', 'ov-wallet-owned-row'), copy = el('div');
                row.append(preview(def.art, def.name)); copy.append(el('h4', '', def.name));
                copy.append(el('p', 'ov-wallet-muted', `Across OpenVibe · ${(kind && kind.surfaces || []).map((s) => s.surface).join(', ') || 'supported sites'}`)); row.append(copy);
                for (const slot of kind && kind.slots || []) {
                    const worn = equipped.slots && equipped.slots[`${def.kind}:${slot}`];
                    const isWorn = worn && worn.instance_id === item.id;
                    row.append(keyed(button(isWorn ? 'Unequip' : 'Equip', async () => {
                        equipped = await request('/api/v1/me/equipped', 'PUT', { kind: def.kind, slot, instance_id: isWorn ? null : item.id });
                        document.dispatchEvent(new CustomEvent('openvibe-items-changed')); render();
                    }), `wear:${item.id}:${slot}`));
                }
                mine.append(row);
            }
            if (allItems && allItems.next_cursor) mine.append(keyed(button('More items', async () => {
                const page = await request('/api/v1/me/items?limit=100&cursor=' + encodeURIComponent(allItems.next_cursor));
                allItems = { ...page, instances: allItems.instances.concat(page.instances), definitions: { ...allItems.definitions, ...page.definitions } }; render();
            }), 'more-items'));
            const recent = section('Recent activity', 'Your last five balance changes.', 'list', pair);
            if (!data.recent_activity.length) recent.append(empty('list', 'No activity yet', 'What you add, spend, tip and earn shows up here.'));
            for (const event of data.recent_activity) {
                // The reason is a sentence made by billing.money-reason@1 (Billing or Network); when it names
                // something with a page, the sentence is the link to it. The raw ledger key is never drawn.
                const row = el('div', 'ov-wallet-event ov-wallet-act'), info = el('div', 'ov-wallet-act-t');
                { const mk = el('span', 'ov-wallet-change-ic'); mk.setAttribute('aria-hidden', 'true'); const id = event.kind === 'balance' || event.kind === 'vibes' ? 'vibes' : 'coins'; const purse = root.OpenVibePurse; if (purse && purse.icon) { mk.innerHTML = purse.icon(id, 20); mk.setAttribute('data-purse', id); } else mk.append(glyph('list')); row.append(mk); }
                const url = event.subject && event.subject.url;
                if (url && /^https:\/\//.test(url)) {
                    // The link is the reason and its line together: one target of a thumb's size, no underline across the row.
                    const a = keyed(el('a'), `activity:${event.id || event.at}`); a.append(el('strong', '', event.label), el('small', '', `${event.site} · ${new Date(event.at).toLocaleDateString()}`)); a.title = event.label;
                    a.href = url; a.target = '_blank'; a.rel = 'noopener';
                    info.append(a);
                } else { info.append(el('strong', '', event.label), el('small', '', `${event.site} · ${new Date(event.at).toLocaleDateString()}`)); info.title = event.label; }
                // A line in dollars (an AI or desktop charge, in billionths) reads as Vibes at par: they are the same money
                // (4.378.0); a charge under a cent keeps four places so it never reads as 0.00.
                const atPar = (n) => { const v = Number(n) / 1e9; return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: v !== 0 && Math.abs(v) < 0.01 ? 4 : 2 }); };
                const units = { currency: event.kind, scale: event.kind === 'vibes' && data.balances && data.balances.vibes ? Number(data.balances.vibes.scale) || 0 : 0 };
                row.append(info, el('span', `ov-wallet-act-n ${Number(event.amount) > 0 ? 'is-gain' : 'is-loss'}`, `${Number(event.amount) > 0 ? '+' : ''}${event.kind === 'balance' ? atPar(event.amount) : amount({ ...units, amount: event.amount })}${event.kind === 'balance' || event.kind === 'vibes' ? ' Vibes' : ' OpenCoins'}`)); recent.append(row);
            }
        }
        exit.addEventListener('click', session.close);
        if (!W) dialog.addEventListener('cancel', (e) => { e.preventDefault(); session.close(); });
        if (!W) dialog.addEventListener('click', (e) => { if (e.target !== dialog) return; const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) session.close(); });
        document.addEventListener('openvibe-auth-changed', session.close);
        if (W) win = W.open({ id: 'ov-wallet', title: 'Wallet', bare: true, body: dialog, kind: 'dialog', size: 'lg', width: 860, from: previousFocus, describedBy: reason ? reason.id : '', onClose: () => { win = null; session.close(); } });
        else { document.body.append(dialog); dialog.showModal(); exit.focus(); }
        if (ownLock) document.documentElement.style.overflow = 'hidden';
        // There at once: what this tab last showed, or room held for it. Then everything is asked side by side (the
        // store and the kinds need nothing; the items need to know whose they are, which a kept wallet already says).
        const seed = kept();
        if (seed) { data = seed; render(); } else hold();
        setTimeout(() => body.classList.remove('is-first'), 600);
        const settled = (pr) => pr.then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
        const storeAsked = settled(request('/api/v1/store')), kindsAsked = settled(request('/api/v1/kinds', 'GET', null, true));
        const changesAsked = settled(request('/changes'));
        let itemsAsked = seed ? settled(refreshItems()) : null;
        try {
            await refreshWallet();
            identity(); keep(data); render();
            changesAsked.then((result) => { if (!disposed && result.status === 'fulfilled') { changeData = result.value; render(); } });
            if (!itemsAsked || (seed && seed.subject.id !== data.subject.id)) itemsAsked = settled(refreshItems());
            const results = await Promise.all([storeAsked, itemsAsked, kindsAsked]);
            identity(); storeItems = results[0].status === 'fulfilled' ? results[0].value.items : [];
            kinds = results[2].status === 'fulfilled' ? results[2].value.kinds : [];
            here.store = here.items = true;
            render(); if (results.some((r) => r.status === 'rejected')) message(new Error('Your balances are ready. The store or your items could not load. Close and reopen Wallet to retry.'));
        } catch (error) {
            failed = true;
            if (seed && !disposed) { here.store = here.items = true; reconcile(); }   // the kept balances stay; the checkout says it could not check
            message(error);
        }
        return session;
    }
    const api = { open, close, amount, checkoutAllowed, processingFee, GLYPHS, groupMoves };
    root.OpenVibeWallet = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
