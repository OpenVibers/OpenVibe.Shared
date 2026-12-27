// ═══════════════════════════════════════════════════════════════
// OpenVibe presence (4.131.0; the owner, 2026-11-07: "we could have online status, especially in DMs … Discord …
// people should be able to easily change it off"). navbar.js loads this beside itself for a signed-in person.
//
//   OpenVibePresence.start({ token: () => string, apiBase, user })   idempotent: navbar calls it after every render
//   OpenVibePresence.open()                                          the status picker
//
// Your dot: a coloured dot on your picture in the bar — online, away, do not disturb, invisible, live — from
// Network's own answer (network.presence@1, the self view). A heartbeat keeps you online while a tab of any
// OpenVibe site is visible: POST <apiBase>/api/v1/me/presence/heartbeat, once a minute across all tabs of this site
// (localStorage ov-presence-beat), { idle: true } after five minutes without a key, click, scroll or touch, so
// Network turns you Away; the first input after that beats at once. A hidden tab never beats (offline in 3 min).
// Your status: Online (automatic), Do not disturb (no pings; people see you are busy), Invisible (offline to
// everyone, nothing else changes), and a short line of your own. PUT <apiBase>/api/v1/me/presence
// (network.presence-update-request@1). Only people you follow or message can see it (Network's rule).
// Desktop: a card under the bar. Phones: a sheet from the bottom over a scrim. Escape, × or outside closes it.
// ═══════════════════════════════════════════════════════════════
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
    const CSS_REV = { 'presence.css': 'a15d6e66718a' };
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

    if (typeof document === 'undefined' || root.OpenVibePresence) return;
    const BEAT_MS = 60000, IDLE_MS = 5 * 60000;
    const STATES = {
        online: ['Online', '#22c55e'], away: ['Away', '#f59e0b'], dnd: ['Do not disturb', '#ef4444'],
        invisible: ['Invisible', '#94a3b8'], offline: ['Status hidden', '#94a3b8'], live: ['Live now', '#ef4444'],
    };
    const CHOICES = [
        ['auto', 'online', 'Online', 'Shown as online while you are here, away when you step away'],
        ['dnd', 'dnd', 'Do not disturb', 'No pings or message sounds; people see you are busy'],
        ['invisible', 'invisible', 'Invisible', 'You look offline to everyone, and can still do everything'],
    ];
    let o = null, me = null, timer = 0, lastInput = Date.now(), lastBeat = 0, itemId = null, pop = null, lastFocus = null;
    const store = {
        get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
        set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
    };
    const keyOf = () => `ov-presence-me:${(o && o.user && (o.user.subject || o.user.id || o.user.username)) || ''}`;
    function call(path, init) {
        const t = o && o.token && o.token();
        if (!t || typeof fetch !== 'function') return Promise.reject(new Error('signed out'));
        return fetch(`${o.apiBase}${path}`, Object.assign({ credentials: 'omit' }, init, { headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' } }))
            .then((r) => (r.ok ? r.json() : Promise.reject(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }))));
    }

    function injectStyles() { cssLink('ov-presence-styles', 'presence.css', CSS_REV['presence.css']); }

    const stateOf = (v) => (v ? (v.live ? 'live' : v.state) : null);
    function dot(state) {
        const d = document.createElement('span');
        d.className = 'ovp-dot';
        d.setAttribute('aria-hidden', 'true');
        d.dataset.state = state;
        d.style.setProperty('--ovp', (STATES[state] || STATES.offline)[1]);
        return d;
    }
    /** Your dot on your picture in the bar (the bar re-renders: this runs again each time). */
    function paint() {
        const img = document.getElementById('openvibe-avatar-btn');
        const state = stateOf(me);
        if (!img || !state) return;
        let wrap = img.parentElement && img.parentElement.classList.contains('ovp-wrap') ? img.parentElement : null;
        if (!wrap) { wrap = document.createElement('span'); wrap.className = 'ovp-wrap'; img.replaceWith(wrap); wrap.appendChild(img); }
        const old = wrap.querySelector('.ovp-dot');
        const d = dot(state);
        if (old) old.replaceWith(d); else wrap.appendChild(d);
        const label = (STATES[state] || STATES.offline)[0];
        img.setAttribute('title', me && me.status_text ? `${label} · ${me.status_text}` : label);
    }
    function remember(view) {
        if (!view || !view.state) return;
        me = view;
        store.set(keyOf(), { view, at: Date.now() });
        paint();
        if (pop) drawChoices();
    }

    function beat(force) {
        if (!o || document.visibilityState === 'hidden') return;
        const shared = store.get('ov-presence-beat') || 0;
        if (!force && Date.now() - Math.max(lastBeat, Number(shared) || 0) < BEAT_MS - 5000) {
            const saved = store.get(keyOf());
            if (saved && saved.view) { me = saved.view; paint(); }
            return;
        }
        lastBeat = Date.now();
        store.set('ov-presence-beat', lastBeat);
        call('/api/v1/me/presence/heartbeat', { method: 'POST', body: JSON.stringify({ idle: Date.now() - lastInput > IDLE_MS }) })
            .then(remember).catch((e) => { if (e && e.status === 404) stop(); });
    }
    function onInput() {
        const wasIdle = Date.now() - lastInput > IDLE_MS || (me && me.state === 'away');
        lastInput = Date.now();
        if (wasIdle && Date.now() - lastBeat > 15000) beat(true);
    }
    function onVisible() { if (document.visibilityState === 'visible') beat(false); }
    function onStorage(e) { if (e && e.key === keyOf()) { const s = store.get(keyOf()); if (s && s.view) { me = s.view; paint(); } } }
    function stop() {
        clearInterval(timer); timer = 0;
        ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) => document.removeEventListener(t, onInput, true));
        document.removeEventListener('visibilitychange', onVisible);
        root.removeEventListener && root.removeEventListener('storage', onStorage);
    }

    // ── The picker ──────────────────────────────────────────────────────────────────────────────────────────────
    function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
    function drawChoices() {
        const box = pop && pop.querySelector('.ovp-opts');
        if (!box) return;
        const now = me ? (me.state === 'away' || me.state === 'offline' ? 'online' : me.state) : 'online';
        box.replaceChildren(...CHOICES.map(([value, state, label, help]) => {
            const b = el('button', 'ovp-opt');
            b.type = 'button';
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', String(now === state));
            b.dataset.value = value;
            const t = el('span');
            t.style.display = 'grid';
            t.append(el('b', '', label), el('small', '', help));
            b.append(dot(state), t);
            b.addEventListener('click', () => choose({ state: value, show_status: true }, label));
            return b;
        }));
    }
    function say(text) { const s = pop && pop.querySelector('.ovp-say'); if (s) s.textContent = text; }
    function choose(body, label) {
        say('Saving…');
        return call('/api/v1/me/presence', { method: 'PUT', body: JSON.stringify(body) })
            .then((view) => { remember(view); say(label ? `${label}.` : 'Saved.'); })
            .catch(() => say('That did not save. Check your connection and try again.'));
    }
    function close() {
        if (!pop) return;
        pop.remove(); pop = null;
        const s = document.querySelector('.ovp-scrim'); if (s) s.remove();
        document.removeEventListener('keydown', onKey, true);
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
    function open() {
        if (!o) return;
        if (pop) return close();
        injectStyles();
        lastFocus = document.activeElement;
        const scrim = el('div', 'ovp-scrim');
        scrim.addEventListener('click', close);
        pop = el('div', 'ovp-pop');
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', 'Your status');
        const head = el('div', 'ovp-head');
        const x = el('button', 'ovp-x', '×');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', close);
        head.append(el('b', '', 'Your status'), x);
        const form = el('form', 'ovp-text');
        const input = el('input');
        input.type = 'text';
        input.maxLength = 80;
        input.placeholder = 'What are you up to?';
        input.setAttribute('aria-label', 'Your status line');
        input.value = (me && me.status_text) || '';
        const save = el('button', 'ovp-btn', 'Save');
        save.type = 'submit';
        form.append(input, save);
        form.addEventListener('submit', (e) => { e.preventDefault(); choose({ status_text: input.value.trim() || null }, input.value.trim() ? 'Status line saved' : 'Status line cleared'); });
        const opts = el('div', 'ovp-opts');
        opts.setAttribute('role', 'radiogroup');
        opts.setAttribute('aria-label', 'Show me as');
        pop.append(head, form, opts, el('p', 'ovp-say'), el('p', 'ovp-foot', 'Only people you follow or message can see your status. Invisible hides it from everyone.'));
        document.body.append(scrim, pop);
        drawChoices();
        document.addEventListener('keydown', onKey, true);
        const first = pop.querySelector('.ovp-opt[aria-checked="true"]') || pop.querySelector('.ovp-opt');
        if (first) first.focus();
    }

    function start(opts) {
        if (!opts || !opts.user || opts.user.is_anon) return;
        const first = !o;
        o = opts;
        injectStyles();
        const saved = store.get(keyOf());
        if (saved && saved.view && !me) me = saved.view;
        paint();
        // One menu row in the account menu (added once; the bar redraws itself when it is added).
        if (!itemId && root.OpenVibeNavbar && root.OpenVibeNavbar.addMenuItem) {
            itemId = 'ov-presence';
            root.OpenVibeNavbar.addMenuItem({ id: itemId, label: 'Your status', icon: 'fa-circle-half-stroke', position: 'before', onClick: () => open() });
        }
        if (!first) return;
        ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) => document.addEventListener(t, onInput, { capture: true, passive: true }));
        document.addEventListener('visibilitychange', onVisible);
        if (root.addEventListener) root.addEventListener('storage', onStorage);
        beat(false);
        timer = setInterval(() => beat(false), BEAT_MS);
    }

    root.OpenVibePresence = { start, open, stop: () => { stop(); o = null; }, _test: { STATES, CHOICES, get me() { return me; } } };
})(typeof window !== 'undefined' ? window : globalThis);
