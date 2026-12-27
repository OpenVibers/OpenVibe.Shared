/**
 * openvibe-shared ov-save.js (4.378.0): one Save button on every site, one Saved list on Network (plan 10.1, 12-09;
 * UI note #290: News had no Save on a brief and no Saved place).
 *
 *   <button data-ov-save data-site="openvibe.news" data-kind="brief" data-id="1234"
 *           data-title="Rain in Seattle" data-url="https://openvibe.news/briefs/1234" hidden></button>
 *
 * Load this file (defer) on a page with such buttons. It shows them (they stay hidden without JavaScript), asks
 * Network once which of them are saved (GET <frame>/saved/state), and a press saves or removes the item
 * (PUT / DELETE <frame>/saved). The person's navbar token goes along, or their Network cookie, as the wallet's do.
 * Signed out, a press opens sign-in. The list itself is openvibe.network/saved.
 *
 *   OVSave.enhance(root?)   wire buttons added later (a list that loads more)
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
    const CSS_REV = { 'ov-save.css': 'c47d8e1fb095' };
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

    if (!root || root.OVSave || typeof document === 'undefined') return;
    const FRAME = 'https://openvibe.network/api/frame';
    const nav = () => root.OpenVibeNavbar || null;
    // Network's frame (every site's CSP allows openvibe.network); a page or a test may name another (OVSaveFrame).
    const base = () => `${String(root.OVSaveFrame || FRAME).replace(/\/+$/, '')}/saved`;
    const token = () => { try { const n = nav(); return (n && typeof n.token === 'function' && n.token()) || null; } catch { return null; } };
    const keyOf = (b) => `${b.dataset.site}|${b.dataset.kind}|${b.dataset.id}`;
    const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6.5 3.8h11a1 1 0 0 1 1 1v15.4l-6.5-4.3-6.5 4.3V4.8a1 1 0 0 1 1-1Z" fill="var(--ovsv-fill, none)" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';

    function styles() { cssLink('ov-save-css', 'ov-save.css', CSS_REV['ov-save.css']); }

    async function ask(method, path, body) {
        const t = token();
        const r = await fetch(base() + path, {
            method, credentials: t ? 'omit' : 'include',
            headers: { Accept: 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}),
        });
        let data = null; try { data = await r.json(); } catch { data = null; }
        return { status: r.status, data };
    }

    function show(b, on, note) {
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        const word = b.querySelector('.ov-save-l');
        if (word) word.textContent = note || (on ? 'Saved' : 'Save');
        b.title = on ? 'Saved: remove from your Saved' : 'Save to your Saved, on every OpenVibe site';
    }

    function signIn() {
        const link = document.querySelector('.openvibe-navbar a[href*="login"]');
        location.href = link ? link.href : `https://openvibe.network/login?return=${encodeURIComponent(location.href)}`;
    }

    async function press(b) {
        if (b.getAttribute('aria-busy') === 'true') return;
        const was = b.getAttribute('aria-pressed') === 'true';
        b.setAttribute('aria-busy', 'true');
        show(b, !was);
        try {
            const d = b.dataset;
            const r = was
                ? await ask('DELETE', `?site=${encodeURIComponent(d.site)}&kind=${encodeURIComponent(d.kind)}&id=${encodeURIComponent(d.id)}`)
                : await ask('PUT', '', { site: d.site, kind: d.kind, id: d.id, title: d.title || document.title, url: d.url || location.href });
            if (r.status === 401) { show(b, was, 'Sign in to save'); signIn(); return; }
            if (r.status >= 400) { show(b, was, (r.data && r.data.error) ? 'Could not save' : 'Try again'); b.title = (r.data && r.data.error) || 'Saved could not be reached'; return; }
            show(b, !was);
            b.dispatchEvent(new CustomEvent('ov-save-change', { bubbles: true, detail: { key: keyOf(b), saved: !was } }));
        } catch {
            show(b, was, 'Try again');
        } finally {
            b.removeAttribute('aria-busy');
        }
    }

    /** Which of these wired buttons are saved: one read for all of them (up to 100 items). */
    async function refresh(buttons) {
        if (!buttons.length) return;
        try {
            const keys = [...new Set(buttons.map(keyOf))].slice(0, 100);
            const r = await ask('GET', `/state?keys=${encodeURIComponent(keys.join(','))}`);
            if (r.status === 200 && r.data && Array.isArray(r.data.saved)) {
                const saved = new Set(r.data.saved);
                for (const b of buttons) show(b, saved.has(keyOf(b)));
            }
        } catch { /* the buttons still work: a press asks again */ }
    }

    /** Wire the buttons not wired yet (each once), then read their state. */
    function enhance(scope) {
        const buttons = [...(scope || document).querySelectorAll('[data-ov-save]:not([data-ov-save-wired])')]
            .filter((b) => b.dataset.site && b.dataset.kind && b.dataset.id);
        if (!buttons.length) return Promise.resolve();
        styles();
        for (const b of buttons) {
            b.setAttribute('data-ov-save-wired', '');
            if (b.tagName === 'BUTTON') b.type = 'button';
            b.classList.add('ov-save');
            b.innerHTML = `${ICON}<span class="ov-save-l">Save</span>`;
            show(b, false);
            b.hidden = false;
            b.addEventListener('click', (e) => { e.preventDefault(); press(b); });
        }
        return refresh(buttons);
    }

    root.OVSave = { enhance };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhance());
    else enhance();
    // Another account (or none): the same buttons, read again.
    document.addEventListener('openvibe-auth-changed', () => {
        const wired = [...document.querySelectorAll('[data-ov-save-wired]')];
        for (const b of wired) show(b, false);
        refresh(wired);
    });
})(typeof window !== 'undefined' ? window : globalThis);
