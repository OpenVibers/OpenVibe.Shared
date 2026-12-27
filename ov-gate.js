/*
 * ov-gate.js (4.418.0): one-time confirmations, for any OpenVibe site. The owner (12-12): "show 18+ streams on homepage
 * and elsewhere … just blur thumbnail if user hasn't confirmed they are 18 … a one time confirmation upon opening
 * something 18+ which saves to your account and local device … modular and reusable across sites and sdk/api enabled …
 * so it can be used for all sorts of things … a nice popover prompt … customized style, animations, and effects."
 *
 * A gate is a question asked once: "Are you 18 or older?", "Flashing lights ahead", "Graphic content", "Spoilers".
 * A page marks what sits behind one, and the person sees it blurred with the gate's badge until they pass it:
 *
 *   <a href="/@sam" data-ov-gate="adult"><img data-ov-gate-media …>…</a>   blurred until the person is past "adult"
 *   data-ov-gate="adult,flashing"     both, asked one after the other
 *   data-ov-gate-media                on the child to blur (the thumbnail, the <video>), else the element itself
 *   data-ov-gate-opened               the thing's own page (a player): ask at once, without waiting for a tap
 *
 * Tapping a covered thing asks in a popover beside it (a sheet from the bottom on a phone); "yes" uncovers every
 * thing behind that gate on the page and carries on where the tap was going (a link opens). The answer is kept on
 * this device at once and, when the person is signed in, on their OpenVibe account (Network
 * PUT /api/v1/me/confirmations/<kind>, network.confirmations@1), so one answer counts on every site and device.
 * Signed out, it is this device only; nothing made on a shared device is attached to an account later.
 *
 *   OVGate.define(kind, { badge, title, text, yes, no, cue, tone, remember, version })   a gate of your own
 *   OVGate.passed(kind[, el]) → boolean          OVGate.ask(kind, { anchor }) → Promise<boolean>
 *   OVGate.need(kind, { target }) → Promise<boolean>      cover `target` and ask now (a page that opens gated)
 *   OVGate.apply(root?)   OVGate.forget(kind)   OVGate.kinds()   events: 'ov-gate:pass' { kind } on document
 *
 * remember: 'account' (device and account; the default), 'device', 'session' (this tab), 'item' (this one thing only).
 * Words are the site's to change; the look follows the theme tokens (--bg-card, --text-primary, --accent …) and the
 * motion follows html[data-ov-motion] (calm moves less, off stops it).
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
    const CSS_REV = { 'ov-gate.css': 'bf45ff864e85' };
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

    if (!root || !root.document || root.OVGate) return;
    const doc = root.document;
    const TOP_LAYER = typeof root.HTMLElement === 'function' && typeof root.HTMLElement.prototype.showPopover === 'function';
    function topLayer(node, open) {
        if (!TOP_LAYER || !node) return;
        if (open) {
            if (!node.hasAttribute('popover')) node.setAttribute('popover', 'manual');
            try { if (!node.matches(':popover-open')) node.showPopover(); } catch { node.removeAttribute('popover'); }
        } else if (node.hasAttribute('popover')) {
            try { if (node.matches(':popover-open')) node.hidePopover(); } catch { /* closed */ }
            node.removeAttribute('popover');
        }
    }
    const STORE = 'ov_gates_v1';
    const ACCOUNT = 'ov_gates_account';
    const ACCOUNT_MS = 5 * 60 * 1000;
    const KINDS = new Map();
    let started = false;   // define() re-applies once the page is running
    const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>';
    const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const ALERT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>';
    const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

    function define(kind, spec) {
        if (!/^[a-z][a-z0-9-]{1,31}(\.[a-z0-9-]{1,40})?$/.test(String(kind))) throw new TypeError('OVGate.define: a kind is lower-case letters, digits and dashes');
        KINDS.set(kind, Object.assign({ badge: '!', title: 'Before you look', text: '', yes: 'Show it', no: 'Not now', cue: 'Tap to show', tone: 'warn', remember: 'account', version: 1 }, KINDS.get(kind) || {}, spec || {}));
        if (started) apply();
        return KINDS.get(kind);
    }
    define('adult', {
        badge: '18+', tone: 'adult', remember: 'account',
        title: 'Are you 18 or older?',
        text: 'This is marked 18+, for adults only. Confirm once and OpenVibe remembers it.',
        yes: 'Yes, I’m 18 or older', no: 'Not now', cue: 'Tap to confirm your age',
    });
    define('flashing', {
        badge: BOLT, tone: 'warn', remember: 'account',
        title: 'Flashing lights ahead',
        text: 'This has flashing or strobing light, which can affect people with photosensitive epilepsy.',
        yes: 'Show it', no: 'Not now', cue: 'Tap to show',
    });
    define('graphic', {
        badge: ALERT, tone: 'warn', remember: 'account',
        title: 'Graphic content',
        text: 'This shows graphic violence or injury.',
        yes: 'Show it', no: 'Not now', cue: 'Tap to show',
    });
    define('spoilers', {
        badge: EYE, tone: 'calm', remember: 'item',
        title: 'Spoilers ahead',
        text: 'This gives away a story. Show this one?',
        yes: 'Show it', no: 'Keep it hidden', cue: 'Spoilers · tap to show',
    });

    // ── what is remembered ───────────────────────────────────────────────────
    const read = (store, key) => { try { return JSON.parse(store.getItem(key) || 'null') || {}; } catch { return {}; } };
    const write = (store, key, v) => { try { store.setItem(key, JSON.stringify(v)); } catch { /* private mode: this page only */ } };
    let session = null;          // the navbar's { token, user, apiBase }
    let account = null;          // { kind: { confirmed_at } } from the account, when signed in
    const thisPage = new Set();  // passed on this page (when storage refuses)
    function passed(kind, el) {
        const spec = KINDS.get(kind);
        if (!spec) return true;   // an unknown gate is not a wall
        if (spec.remember === 'item') return !!(el && el.getAttribute('data-ov-gate-passed') === kind) || thisPage.has(kind + '@' + itemKey(el));
        if (thisPage.has(kind)) return true;
        if (spec.remember === 'session') return !!read(root.sessionStorage, STORE)[kind];
        const mine = read(root.localStorage, STORE)[kind];
        if (mine && (mine.v || 1) >= spec.version) return true;
        return !!(spec.remember === 'account' && account && account[kind]);
    }
    const itemKey = (el) => (el && (el.getAttribute('data-ov-gate-id') || el.getAttribute('href') || '')) || '';
    function remember(kind, el) {
        const spec = KINDS.get(kind);
        if (spec.remember === 'item') { if (el) el.setAttribute('data-ov-gate-passed', kind); thisPage.add(kind + '@' + itemKey(el)); return; }
        thisPage.add(kind);
        const store = spec.remember === 'session' ? root.sessionStorage : root.localStorage;
        const all = read(store, STORE);
        all[kind] = { at: new Date().toISOString(), v: spec.version };
        write(store, STORE, all);
        if (spec.remember === 'account') saveToAccount(kind);
    }
    function forget(kind) {
        thisPage.delete(kind);
        for (const store of [root.localStorage, root.sessionStorage]) { const all = read(store, STORE); delete all[kind]; write(store, STORE, all); }
        if (account) delete account[kind];
        const s = session;
        if (s && s.token) fetch(`${apiBase()}/api/v1/me/confirmations/${encodeURIComponent(kind)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${s.token}` }, credentials: 'omit' }).catch(() => {});
        try { root.sessionStorage.removeItem(ACCOUNT); } catch { /* */ }
        apply();
    }
    const apiBase = () => String((session && session.apiBase) || 'https://openvibe.network').replace(/\/+$/, '');
    async function saveToAccount(kind) {
        const s = session;
        if (!s || !s.token) return false;
        const headers = { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' };
        const body = JSON.stringify({ confirm: true, site: root.location ? root.location.hostname : '' });
        try {
            let r = await fetch(`${apiBase()}/api/v1/me/confirmations/${encodeURIComponent(kind)}`, { method: 'PUT', headers, body, credentials: 'omit' });
            // Before Network serves confirmations, 18+ goes to the account's own flag (the one OpenVibe.AI reads).
            if (r.status === 404 && kind === 'adult') r = await fetch(`${apiBase()}/api/v1/me/adult`, { method: 'PUT', headers, body: JSON.stringify({ confirm: true }), credentials: 'omit' });
            if (r.ok) { account = Object.assign(account || {}, { [kind]: { confirmed_at: new Date().toISOString() } }); cacheAccount(); }
            return r.ok;
        } catch { return false; }
    }
    function cacheAccount() {
        const subject = session && session.user && (session.user.subject_id || session.user.subject);
        write(root.sessionStorage, ACCOUNT, { subject, at: Date.now(), kinds: account || {} });
    }
    async function loadAccount(s) {
        session = s && s.token ? s : null;
        if (!session) { account = null; apply(); return; }
        const subject = session.user && (session.user.subject_id || session.user.subject);
        const c = read(root.sessionStorage, ACCOUNT);
        if (c && c.subject === subject && Date.now() - c.at < ACCOUNT_MS) { account = c.kinds || {}; settle(); return; }
        const headers = { Authorization: `Bearer ${session.token}` };
        try {
            const r = await fetch(`${apiBase()}/api/v1/me/confirmations`, { headers, credentials: 'omit' });
            if (r.ok) account = ((await r.json()) || {}).confirmations || {};
            else if (r.status === 404) {
                const a = await fetch(`${apiBase()}/api/v1/me/adult`, { headers, credentials: 'omit' });
                const body = a.ok ? await a.json() : null;
                account = body && body.adult ? { adult: { confirmed_at: body.confirmed_at } } : {};
            } else account = account || {};
        } catch { account = account || {}; }
        cacheAccount();
        settle();
    }
    /** What the account says counts on this device too (so a later signed-out visit still knows). */
    function settle() {
        if (account) {
            const all = read(root.localStorage, STORE);
            let changed = false;
            for (const kind of Object.keys(account)) {
                const spec = KINDS.get(kind);
                if (spec && spec.remember === 'account' && !all[kind]) { all[kind] = { at: account[kind].confirmed_at || new Date().toISOString(), v: spec.version, from: 'account' }; changed = true; }
            }
            if (changed) write(root.localStorage, STORE, all);
        }
        apply();
    }

    // ── covers ───────────────────────────────────────────────────────────────
    const SEL = '[data-ov-gate]';
    const kindsOf = (el) => String(el.getAttribute('data-ov-gate') || '').split(',').map((k) => k.trim()).filter((k) => KINDS.has(k));
    const mediaOf = (el) => el.querySelector('[data-ov-gate-media]') || el.querySelector('[data-ov-labels-media]') || el;
    function cover(el, kind) {
        const media = mediaOf(el);
        const had = media.querySelector(':scope > .ov-gate-cover');
        if (had && had.dataset.kind === kind) return;
        if (had) had.remove();
        const spec = KINDS.get(kind);
        media.classList.add('ov-gated');
        media.classList.remove('ov-gate-opening');
        if (root.getComputedStyle(media).position === 'static') media.style.position = 'relative';
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'ov-gate-cover';
        b.dataset.kind = kind;
        b.dataset.tone = spec.tone;
        const badge = doc.createElement('span');
        badge.className = 'ov-gate-badge';
        badge.innerHTML = /^</.test(spec.badge) ? spec.badge : '';
        if (!/^</.test(spec.badge)) badge.textContent = spec.badge;
        const cue = doc.createElement('span');
        cue.className = 'ov-gate-cue';
        cue.textContent = spec.cue;
        b.append(badge, cue);
        b.setAttribute('aria-label', `${spec.title} ${spec.cue}`);
        b.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            // Tapping the covered picture is opening it: once confirmed, go where the thing links (a card's link).
            const link = el.matches('a[href]') ? el : el.querySelector('a[href]');
            openFor(el, b, link && link.href && !e.metaKey && !e.ctrlKey ? link.href : null);
        });
        media.prepend(b);
        // A player under the cover stays still (a live stream that starts later included), sound and all.
        const v = media.tagName === 'VIDEO' ? media : media.querySelector('video');
        if (v) {
            if (!v.paused) { try { v.pause(); v.dataset.ovGatePaused = '1'; } catch { /* */ } }
            if (!v.__ovGateHold) {
                v.__ovGateHold = () => { if (el.getAttribute('data-ov-gate-state') === 'locked') { try { v.pause(); v.dataset.ovGatePaused = '1'; } catch { /* */ } } };
                v.addEventListener('play', v.__ovGateHold);
            }
        }
    }
    function uncover(el, animate) {
        const media = mediaOf(el);
        const b = media.querySelector(':scope > .ov-gate-cover');
        if (!b && !media.classList.contains('ov-gated')) return;
        // What the cover held still plays on once the gate opens.
        const v = media.tagName === 'VIDEO' ? media : media.querySelector('video');
        if (v && v.dataset.ovGatePaused === '1') { delete v.dataset.ovGatePaused; try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch { /* */ } }
        if (animate && !motionOff()) {
            media.classList.add('ov-gate-opening');
            if (b) b.classList.add('is-leaving');
            setTimeout(() => { if (b) b.remove(); media.classList.remove('ov-gated', 'ov-gate-opening'); }, 520);
        } else { if (b) b.remove(); media.classList.remove('ov-gated', 'ov-gate-opening'); }
    }
    // Only Off stops motion; a device that asks for less gets Calm (the CSS above), never a cut.
    const motionOff = () => doc.documentElement.getAttribute('data-ov-motion') === 'off';
    const asked = new WeakSet();
    function apply(scope, animate) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        const list = base.matches && base.matches(SEL) ? [base] : [...base.querySelectorAll(SEL)];
        for (const el of list) {
            const locked = kindsOf(el).filter((k) => !passed(k, el));
            el.setAttribute('data-ov-gate-state', locked.length ? 'locked' : 'open');
            if (locked.length) {
                cover(el, locked[0]);
                if (el.hasAttribute('data-ov-gate-opened') && !asked.has(el) && !current) { asked.add(el); setTimeout(() => openFor(el, null, null), 60); }
            } else uncover(el, animate);
        }
    }
    // A tap anywhere on a locked thing (its title link, its card) asks first, then carries on.
    doc.addEventListener('click', (e) => {
        const el = e.target && e.target.closest ? e.target.closest('[data-ov-gate-state="locked"]') : null;
        if (!el || e.defaultPrevented) return;
        if (e.target.closest('.ov-gate-cover')) return;
        e.preventDefault();
        e.stopPropagation();
        const link = e.target.closest('a[href]') || (el.matches('a[href]') ? el : null);
        openFor(el, el, link && link.href && !e.metaKey && !e.ctrlKey ? link.href : null);
    }, true);

    async function openFor(el, anchor, href) {
        for (const kind of kindsOf(el)) {
            if (passed(kind, el)) continue;
            const ok = await ask(kind, { anchor: anchor || mediaOf(el), el });
            if (!ok) return false;
        }
        if (href) root.location.assign(href);
        return true;
    }

    // ── the prompt ───────────────────────────────────────────────────────────
    let current = null;
    function ask(kind, opts) {
        opts = opts || {};
        const spec = KINDS.get(kind);
        if (!spec || passed(kind, opts.el)) return Promise.resolve(true);
        if (current) return current.kind === kind ? current.promise : current.promise.then(() => ask(kind, opts));
        injectCSS();
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        const before = doc.activeElement;
        const phone = root.matchMedia && root.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 900px)').matches;
        const layer = doc.createElement('div');
        layer.className = 'ov-gate-layer' + (phone ? ' is-sheet' : '');
        layer.dataset.tone = spec.tone;
        const id = 'ov-gate-' + Math.random().toString(36).slice(2, 8);
        const signed = !!(session && session.token);
        const where = spec.remember === 'account' ? (signed ? 'Remembered on this device and your OpenVibe account, on every OpenVibe site.' : 'Remembered on this device. Sign in and it counts on every device.')
            : spec.remember === 'device' ? 'Remembered on this device.' : spec.remember === 'session' ? 'Remembered until you close this tab.' : 'Only this one.';
        layer.innerHTML = '<div class="ov-gate-scrim"></div>'
            + `<div class="ov-gate-pop" role="dialog" aria-modal="true" aria-labelledby="${id}-t" aria-describedby="${id}-d">`
            + '<span class="ov-gate-arrow" aria-hidden="true"></span>'
            + '<div class="ov-gate-mark" aria-hidden="true"><span class="ov-gate-ring"></span><span class="ov-gate-ring is-2"></span><span class="ov-gate-sigil"></span></div>'
            + `<h2 class="ov-gate-title" id="${id}-t"></h2><p class="ov-gate-text" id="${id}-d"></p>`
            + '<div class="ov-gate-acts"><button type="button" class="ov-gate-yes"></button><button type="button" class="ov-gate-no"></button></div>'
            + '<p class="ov-gate-foot"></p></div>';
        const pop = layer.querySelector('.ov-gate-pop');
        const sigil = layer.querySelector('.ov-gate-sigil');
        if (/^</.test(spec.badge)) sigil.innerHTML = spec.badge; else sigil.textContent = spec.badge;
        layer.querySelector('.ov-gate-title').textContent = spec.title;
        layer.querySelector('.ov-gate-text').textContent = spec.text;
        const yes = layer.querySelector('.ov-gate-yes');
        const no = layer.querySelector('.ov-gate-no');
        yes.textContent = spec.yes;
        no.textContent = spec.no;
        layer.querySelector('.ov-gate-foot').textContent = where;
        doc.body.appendChild(layer);
        topLayer(layer, true);
        place(layer, pop, opts.anchor, phone);
        const onResize = () => place(layer, pop, opts.anchor, phone);
        root.addEventListener('resize', onResize);
        root.addEventListener('scroll', onResize, { passive: true, capture: true });
        requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('is-open')));
        try { yes.focus({ preventScroll: true }); } catch { yes.focus(); }
        const done = (ok) => {
            if (!current || current.layer !== layer) return;
            current = null;
            root.removeEventListener('resize', onResize);
            root.removeEventListener('scroll', onResize, { capture: true });
            doc.removeEventListener('keydown', onKey, true);
            const close = () => {
                topLayer(layer, false);
                layer.classList.remove('is-open');
                layer.classList.add('is-closing');
                setTimeout(() => layer.remove(), motionOff() ? 0 : 260);
                try { if (before && before.focus && before.isConnected) before.focus({ preventScroll: true }); } catch { /* */ }
            };
            if (ok) {
                remember(kind, opts.el);
                layer.classList.add('is-passed');
                sigil.innerHTML = CHECK;
                setTimeout(close, motionOff() ? 0 : 420);
                apply(null, true);
                doc.dispatchEvent(new CustomEvent('ov-gate:pass', { detail: { kind } }));
            } else close();
            resolve(ok);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); done(false); }
            if (e.key === 'Tab') {   // keep the focus on the two buttons
                const f = [yes, no];
                const i = f.indexOf(doc.activeElement);
                e.preventDefault();
                f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
            }
        };
        doc.addEventListener('keydown', onKey, true);
        yes.addEventListener('click', () => done(true));
        no.addEventListener('click', () => done(false));
        layer.querySelector('.ov-gate-scrim').addEventListener('click', () => done(false));
        current = { kind, layer, promise };
        return promise;
    }
    /** Beside the thing on a wide screen (below it, else above), centred without one, a bottom sheet on a phone. */
    function place(layer, pop, anchor, phone) {
        if (phone) return;
        const vw = root.innerWidth, vh = root.innerHeight;
        const w = Math.min(380, vw - 32);
        pop.style.width = w + 'px';
        const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
        if (!r || r.width === 0 || r.bottom < 0 || r.top > vh) { layer.classList.add('is-center'); pop.style.left = pop.style.top = ''; return; }
        layer.classList.remove('is-center');
        const h = pop.offsetHeight || 300;
        const below = r.bottom + 14 + h <= vh - 12;
        const above = r.top - 14 - h >= 12;
        let top = below ? r.bottom + 14 : above ? r.top - 14 - h : Math.max(12, (vh - h) / 2);
        const cx = r.left + r.width / 2;
        const left = Math.max(16, Math.min(vw - w - 16, cx - w / 2));
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
        layer.dataset.side = below ? 'below' : above ? 'above' : 'over';
        pop.style.setProperty('--ov-gate-arrow-x', Math.max(22, Math.min(w - 22, cx - left)) + 'px');
    }
    function need(kind, opts) {
        opts = opts || {};
        const target = opts.target || doc.body;
        if (target && target !== doc.body) {
            const kinds = new Set(kindsOf(target)); kinds.add(kind);
            target.setAttribute('data-ov-gate', [...kinds].join(','));
            apply(target);
        }
        return ask(kind, { anchor: null, el: target });
    }

    // ── look and motion ──────────────────────────────────────────────────────
    function injectCSS() { cssLink('ov-gate-css', 'ov-gate.css', CSS_REV['ov-gate.css'], doc); }

    // ── start ────────────────────────────────────────────────────────────────
    function start() {
        started = true;
        injectCSS();
        const N = root.OpenVibeNavbar;
        const s = N && N.session;
        if (s && s.token) loadAccount(s); else apply();
        doc.addEventListener('openvibe-navbar-auth', (e) => {
            const d = (e && e.detail) || {};
            try { root.sessionStorage.removeItem(ACCOUNT); } catch { /* */ }
            loadAccount({ token: d.token, user: d.user, apiBase: N && N.session && N.session.apiBase });
        });
        // Another tab passed a gate: this one follows.
        root.addEventListener('storage', (e) => { if (e.key === STORE) apply(null, true); });
        if (typeof MutationObserver === 'function' && doc.body) {
            let soon = false;
            const own = (n) => n.nodeType !== 1 || (n.classList && (n.classList.contains('ov-gate-cover') || n.classList.contains('ov-gate-layer')));
            new MutationObserver((records) => {
                if (records.every((r) => r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(own))) return;
                if (soon) return;
                soon = true;
                setTimeout(() => { soon = false; apply(); }, 100);
            }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-gate'] });
        }
    }

    root.OVGate = { define, passed, ask, need, apply: (scope) => apply(scope), forget, kinds: () => [...KINDS.keys()], spec: (k) => (KINDS.get(k) ? { ...KINDS.get(k) } : null) };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : globalThis);
