// ═══════════════════════════════════════════════════════════════
// OpenVibe — Account Switcher
// Google-style multi-account management with anonymous mode.
// Persists sessions in localStorage, coordinates with server
// for token swapping. Integrates with OpenVibeNavbar dropdown.
// Usage: OpenVibeAccountSwitcher.init({ apiBase, onSwitch })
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
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    function ovNewSpelling(subject, version, next) {
        if (typeof subject !== 'string' || !/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(subject) || next?.subject_id !== subject || !Number.isSafeInteger(next.identity_version) ||
            next.identity_version <= (version || 0) || typeof next.username !== 'string' ||
            !/^[a-z0-9_]{3,24}$/.test(next.username) || typeof next.display_name !== 'string' ||
            ovAccountLabel(next) !== next.display_name) return null;
        const { username, display_name, identity_version } = next;
        return { username, display_name, identity_version };
    }
    // END username helpers

    const CSS_REV = { 'account-switcher.css': '6de1f48d5e77' };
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


    const STORAGE_KEY = 'openvibe_accounts';
    const TOKEN_KEY = 'ov_token';
    const ACTIVE_KEY = 'openvibe_active_account';
    const ANON_KEY = 'openvibe_anon_token';
    const ANON_TOKENS_KEY = 'openvibe_anon_tokens'; // Map<anonId, sessionToken>
    const MAX_ACCOUNTS = 10;
    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the session carries is what is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data || typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    const subjectAttr = (data) => { const s = subjectOf(data); return s ? ` data-ov-subject="${s}"` : ''; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };

    let _config = { apiBase: 'https://openvibe.network', onSwitch: null };
    let _panelEl = null;

    // The account hub is a redirect when signed out: it loads this file, opts into cross-document view transitions
    // (kit.css) and then navigates to /login, which does not include the kit and so does not opt in. Chrome aborts
    // the transition and leaves an uncaught InvalidStateError on the sign-in page ("ViewTransition opt-in disabled",
    // 11-01). A replace navigation is that redirect, not a page move: skip its transition before it starts, and keep
    // the transition's promises handled so a transition that cannot complete is silent either way.
    function quietViewTransition(event) {
        const transition = event && event.viewTransition;
        if (!transition) return;
        for (const promise of [transition.finished, transition.ready, transition.updateCallbackDone]) {
            try { if (promise && typeof promise.catch === 'function') promise.catch(() => {}); } catch { /* not a promise */ }
        }
        const activation = event.activation;
        if (!activation || activation.navigationType !== 'replace') return;
        try { if (typeof transition.skipTransition === 'function') transition.skipTransition(); } catch { /* already gone */ }
    }
    if (typeof document !== 'undefined' && typeof root.addEventListener === 'function') {
        root.addEventListener('pageswap', quietViewTransition);
        root.addEventListener('pagereveal', quietViewTransition);
    }

    function isAnonId(id) {
        return String(id) === 'anon' || String(id).startsWith('anon_');
    }

    /** Store of session tokens per anon identity */
    function getAnonTokens() {
        try { return JSON.parse(localStorage.getItem(ANON_TOKENS_KEY) || '{}'); } catch { return {}; }
    }
    function saveAnonTokens(tokens) {
        localStorage.setItem(ANON_TOKENS_KEY, JSON.stringify(tokens));
    }
    function setAnonToken(anonId, token) {
        const tokens = getAnonTokens();
        tokens[anonId] = token;
        saveAnonTokens(tokens);
    }
    function getAnonToken(anonId) {
        return getAnonTokens()[anonId] || null;
    }
    function removeAnonToken(anonId) {
        const tokens = getAnonTokens();
        delete tokens[anonId];
        saveAnonTokens(tokens);
    }

    // Cookie policy (CONTRACTS.md): ov_token is host-only everywhere EXCEPT on
    // openvibe.tools + its subdomains, where a Domain=.openvibe.tools cookie is
    // shared across the tool satellites.
    function onToolsDomain() {
        const host = (typeof location !== 'undefined' && location.hostname) || '';
        return host === 'openvibe.tools' || host.endsWith('.openvibe.tools');
    }

    function clearAuthCookie() {
        document.cookie = 'ov_token=;path=/;max-age=0;SameSite=Lax';
        if (onToolsDomain()) {
            document.cookie = 'ov_token=;path=/;max-age=0;domain=.openvibe.tools;SameSite=Lax';
        }
    }

    function setAuthCookie(token) {
        const secure = (typeof location !== 'undefined' && location.protocol === 'https:') ? ';Secure' : '';
        if (onToolsDomain()) {
            document.cookie = `ov_token=${token};path=/;max-age=${60 * 60 * 24 * 30};domain=.openvibe.tools;SameSite=Lax;Secure`;
        } else {
            document.cookie = `ov_token=${token};path=/;max-age=${60 * 60 * 24 * 30};SameSite=Lax${secure}`;
        }
    }

    const textValue = (s) => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('ov:username-changed', ({ detail }) => {
            try {
                const entries = getAccounts();
                const entry = entries.find(a => subjectOf(a) && subjectOf(a) === detail?.subject_id);
                const next = entry && ovNewSpelling(subjectOf(entry), entry.identity_version, detail);
                if (next) { Object.assign(entry, next); saveAccounts(entries); }
            } catch { /* private browsing or storage disabled */ }
        });
    }

    function normalizeAccount(user, token) {
        const isAnon = !!user?.is_anon || isAnonId(user?.id);
        const anonNum = user.anon_number || null;
        // Each anon gets a unique ID based on its anon_number
        const id = isAnon ? (anonNum ? `anon_${anonNum}` : 'anon') : user.id;
        return {
            id,
            username: user.username,
            display_name: ovAccountLabel(user),
            identity_version: user.identity_version,
            avatar_url: user.avatar_url || null,
            email: user.email || null,
            is_anon: isAnon,
            anon_number: anonNum,
            // §Z.3: the subject too, so the name wears its effect when the list is drawn again later.
            subject: subjectOf(user),
            token,
            added_at: Date.now(),
        };
    }

    function getAnonAccount(id) {
        if (id) return getAccounts().find(a => a && a.is_anon && String(a.id) === String(id)) || null;
        return getAccounts().find(a => a && a.is_anon) || null;
    }

    function getAnonAccounts() {
        return getAccounts().filter(a => a && a.is_anon);
    }

    // ─── Account Store ─────────────────────────────────────────
    function getAccounts() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
    }

    function saveAccounts(accounts) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
    }

    function getActiveId() {
        return localStorage.getItem(ACTIVE_KEY);
    }

    function setActiveId(id) {
        localStorage.setItem(ACTIVE_KEY, id);
    }

    function addAccount(user, token) {
        const accounts = getAccounts();
        const entry = normalizeAccount(user, token);
        const existing = accounts.findIndex(a => String(a.id) === String(entry.id));
        if (existing !== -1) {
            accounts[existing] = entry;
        } else {
            if (accounts.length >= MAX_ACCOUNTS) {
                accounts.shift(); // Remove oldest
            }
            accounts.push(entry);
        }
        saveAccounts(accounts);
        return accounts;
    }

    function removeAccount(id) {
        const targetId = String(id);
        const accounts = getAccounts().filter(a => String(a.id) !== targetId);
        saveAccounts(accounts);
        // Clean up anon token if removing an anon identity
        if (isAnonId(targetId)) removeAnonToken(targetId);
        if (getActiveId() === targetId) {
            const fallback = accounts.find(a => !a.is_anon) || accounts[0];
            if (fallback) switchTo(fallback.id);
            else logout();
        }
        return accounts;
    }

    /** Read ov_token from the cookie (host-only; Domain=.openvibe.tools on tools hosts) */
    function getCookieToken() {
        const m = document.cookie.match(/(?:^|; )ov_token=([^;]*)/);
        return m ? decodeURIComponent(m[1]) : null;
    }

    // ─── API ───────────────────────────────────────────────────
    async function apiFetch(path, opts = {}) {
        const token = localStorage.getItem(TOKEN_KEY) || getCookieToken();
        const headers = { 'Content-Type': 'application/json', ...opts.headers };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${_config.apiBase}${path}`, { ...opts, headers, credentials: 'include' });
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        return res.json();
    }

    async function switchTo(accountId) {
        if (isAnonId(accountId)) return switchToAnon(accountId);

        const accounts = getAccounts();
        const target = accounts.find(a => String(a.id) === String(accountId));
        if (target?.is_anon) return switchToAnon(accountId);
        if (!target || !target.token) {
            // Token expired — need re-login
            window.location.href = `${_config.apiBase}/login?switch_to=${accountId}&return=${encodeURIComponent(window.location.href)}`;
            return;
        }

        // Validate token is still good
        try {
            const headers = { Authorization: `Bearer ${target.token}` };
            const res = await fetch(`${_config.apiBase}/api/auth/me`, { headers });
            if (!res.ok) throw new Error('Token invalid');
        } catch {
            // Token expired
            removeAccount(target.id);
            window.location.href = `${_config.apiBase}/login?switch_to=${accountId}&return=${encodeURIComponent(window.location.href)}`;
            return;
        }

        localStorage.setItem(TOKEN_KEY, target.token);
        setActiveId(target.id);
        setAuthCookie(target.token);

        if (_config.onSwitch) _config.onSwitch(target);
        else window.location.reload();
    }

    /**
     * Switch to an anonymous identity. If anonId is provided, switch to that
     * specific anon. Otherwise use the most recently active or create a new one.
     */
    async function switchToAnon(anonId) {
        async function fetchAnonUser(token) {
            const res = await fetch(`${_config.apiBase}/api/auth/anon/${encodeURIComponent(token)}`, { credentials: 'include' });
            if (!res.ok) throw new Error('Anon session invalid');
            const data = await res.json();
            return data.user || null;
        }

        let anonToken = null;
        let anonUser = null;

        // If switching to a specific anon identity, look up its token
        if (anonId && anonId !== 'anon') {
            anonToken = getAnonToken(anonId);
        }

        // Fallback to legacy single-anon token
        if (!anonToken) {
            anonToken = localStorage.getItem(ANON_KEY);
        }

        // Try to validate the existing token
        if (anonToken) {
            try {
                anonUser = await fetchAnonUser(anonToken);
            } catch {
                // Token invalid — clear it
                if (anonId) removeAnonToken(anonId);
                localStorage.removeItem(ANON_KEY);
                anonToken = null;
            }
        }

        // Create new anon session if we don't have a valid one
        if (!anonToken) {
            try {
                const data = await fetch(`${_config.apiBase}/api/auth/anon-session`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                    credentials: 'include',
                }).then(async (res) => {
                    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
                    return res.json();
                });
                anonToken = data.token;
                anonUser = data.user || null;
            } catch (err) {
                console.error('[OpenVibeAccountSwitcher] Failed to create anon session:', err);
                return;
            }
        }

        if (!anonUser) {
            try {
                anonUser = await fetchAnonUser(anonToken);
            } catch (err) {
                console.error('[OpenVibeAccountSwitcher] Failed to load anon session:', err);
                return;
            }
        }

        // Store the anon account and its token
        if (anonUser) {
            const entry = addAccount(anonUser, anonToken);
            const realId = anonUser.anon_number ? `anon_${anonUser.anon_number}` : 'anon';
            setAnonToken(realId, anonToken);
            // Also keep legacy key for backward compat
            localStorage.setItem(ANON_KEY, anonToken);

            localStorage.removeItem(TOKEN_KEY);
            setActiveId(realId);
            clearAuthCookie();

            if (_config.onSwitch) _config.onSwitch(getAnonAccount(realId) || { id: realId, is_anon: true, anon_number: anonUser.anon_number || null });
            else window.location.reload();
        }
    }

    /**
     * Create a brand-new anonymous identity (even if one already exists).
     * Useful for the "New Anon Identity" button.
     */
    async function createNewAnon() {
        try {
            const data = await fetch(`${_config.apiBase}/api/auth/anon-session`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ force_new: true }),
                credentials: 'include',
            }).then(async (res) => {
                if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
                return res.json();
            });
            const anonToken = data.token;
            const anonUser = data.user;
            if (!anonUser) throw new Error('No user returned');

            const entry = addAccount(anonUser, anonToken);
            const realId = anonUser.anon_number ? `anon_${anonUser.anon_number}` : 'anon';
            setAnonToken(realId, anonToken);

            localStorage.removeItem(TOKEN_KEY);
            localStorage.setItem(ANON_KEY, anonToken);
            setActiveId(realId);
            clearAuthCookie();

            if (_config.onSwitch) _config.onSwitch(getAnonAccount(realId) || { id: realId, is_anon: true, anon_number: anonUser.anon_number });
            else window.location.reload();
        } catch (err) {
            console.error('[OpenVibeAccountSwitcher] Failed to create new anon:', err);
        }
    }

    /** Drop the server-held cookies (ov_sso is httpOnly, so only the server can). Best effort. */
    function serverLogout() {
        try { fetch(`${_config.apiBase}/api/auth/logout`, { method: 'POST', credentials: 'include', keepalive: true }).catch(() => {}); } catch { /* */ }
        try { localStorage.setItem('ov_sso_hint', 'guest'); } catch { /* */ }
    }

    function logout() {
        serverLogout();
        const activeId = getActiveId();
        if (activeId) removeAccount(activeId);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(ACTIVE_KEY);
        clearAuthCookie();
        if (_config.onSwitch) _config.onSwitch(null);
        else window.location.reload();
    }

    function logoutAll() {
        serverLogout();
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(ACTIVE_KEY);
        localStorage.removeItem(ANON_KEY);
        localStorage.removeItem(ANON_TOKENS_KEY);
        clearAuthCookie();
        if (_config.onSwitch) _config.onSwitch(null);
        else window.location.reload();
    }

    // ─── Switcher Panel UI ─────────────────────────────────────
    function injectStyles() { cssLink('openvibe-switcher-styles', 'account-switcher.css', CSS_REV['account-switcher.css']); }

    function showPanel() {
        if (_panelEl) return;
        injectStyles();

        const accounts = getAccounts();
        const activeId = getActiveId();
        const isAnonActive = isAnonId(activeId);
        const loggedAccounts = accounts.filter(a => !a.is_anon);
        const anonAccounts = accounts.filter(a => a.is_anon);

        const overlay = document.createElement('div');
        overlay.className = 'openvibe-switcher-overlay';
        overlay.addEventListener('click', e => {
            if (e.target === overlay) closePanel();
        });

        const panel = document.createElement('div');
        panel.className = 'openvibe-switcher-panel';

        panel.innerHTML = `
            <div class="openvibe-switcher-header">
                <h3>\uD83D\uDD25 Switch Account</h3>
                <p>Choose an account or browse anonymously</p>
            </div>
            <div class="openvibe-switcher-list">
                ${loggedAccounts.map(a => `
                    <div class="openvibe-switcher-item ${String(a.id) === String(activeId) ? 'active' : ''}" data-id="${textValue(a.id)}">
                        <img src="${textValue(a.avatar_url || '/data/avatars/default.png')}" alt="" width="40" height="40" decoding="async">
                        <div class="info">
                            <div class="name"><span${subjectAttr(a)}>${textValue(ovAccountLabel(a))}</span></div>
                            <div class="sub">${textValue(a.email || `@${a.username}`)}</div>
                        </div>
                        ${String(a.id) !== String(activeId) ? `<span class="remove" data-remove-id="${textValue(a.id)}" title="Remove account">\u2715</span>` : ''}
                    </div>
                `).join('')}

                ${anonAccounts.length > 0 ? `
                    <div style="padding:6px 12px 2px;font-size:12px;font-weight:600;color:var(--text-muted,#707080);text-transform:uppercase;letter-spacing:0.05em;">Anonymous Identities</div>
                    ${anonAccounts.map(a => `
                        <div class="openvibe-switcher-item ${String(a.id) === String(activeId) ? 'active' : ''}" data-id="${textValue(a.id)}">
                            <span style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;font-size:20px;border-radius:50%;background:var(--bg-secondary,#1a1a26);flex-shrink:0;">\uD83E\uDEE5</span>
                            <div class="info">
                                <div class="name">Anonymous #${textValue(a.anon_number || '?')}</div>
                                <div class="sub">anon_${textValue(a.anon_number || '?')}</div>
                            </div>
                            ${String(a.id) !== String(activeId) ? `<span class="remove" data-remove-id="${textValue(a.id)}" title="Remove identity">\u2715</span>` : ''}
                        </div>
                    `).join('')}
                ` : ''}
            </div>
            <div class="openvibe-switcher-anon" id="openvibe-sw-new-anon">
                <span class="anon-icon">+</span>
                <div class="info">
                    <div class="name" style="color:var(--text-primary,#e0e0e0)">${anonAccounts.length > 0 ? 'New Anon Identity' : 'Go Anonymous'}</div>
                    <div class="sub">${anonAccounts.length > 0 ? 'Create another anonymous identity' : 'Browse without an account \u00b7 Limited features'}</div>
                </div>
            </div>
            <div class="openvibe-switcher-actions">
                <button class="btn-add" id="openvibe-sw-add">+ Add Account</button>
                <button class="btn-signout" id="openvibe-sw-signout">Sign Out All</button>
            </div>
        `;

        overlay.appendChild(panel);
        document.body.appendChild(overlay);
        _panelEl = overlay;
        // §Z.3: every name in the list wears its effect, hat and badge.
        wearNames(panel);

        // Wire events
        panel.querySelectorAll('.openvibe-switcher-item[data-id]').forEach(el => {
            el.addEventListener('click', e => {
                if (e.target.closest('.remove')) return;
                switchTo(el.dataset.id);
                closePanel();
            });
        });

        panel.querySelectorAll('[data-remove-id]').forEach(el => {
            el.addEventListener('click', e => {
                e.stopPropagation();
                removeAccount(el.dataset.removeId);
                closePanel();
                showPanel(); // Re-render
            });
        });

        panel.querySelector('#openvibe-sw-new-anon').addEventListener('click', () => {
            if (anonAccounts.length > 0) {
                createNewAnon();
            } else {
                switchToAnon();
            }
            closePanel();
        });

        panel.querySelector('#openvibe-sw-add').addEventListener('click', () => {
            window.location.href = `${_config.apiBase}/login?add_account=1&return=${encodeURIComponent(window.location.href)}`;
        });

        panel.querySelector('#openvibe-sw-signout').addEventListener('click', () => {
            logoutAll();
            closePanel();
        });

        // Esc to close
        const escHandler = e => { if (e.key === 'Escape') closePanel(); };
        document.addEventListener('keydown', escHandler);
        overlay._escHandler = escHandler;
    }

    function closePanel() {
        if (!_panelEl) return;
        document.removeEventListener('keydown', _panelEl._escHandler);
        _panelEl.remove();
        _panelEl = null;
    }

    // ─── Token Refresh ───────────────────────────────────────────
    // Decode JWT payload without verification (client-side can't verify RS256).
    // Used only to check `exp` claim for proactive refresh.
    function decodeJwtPayload(token) {
        try {
            const parts = token.split('.');
            if (parts.length !== 3) return null;
            const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            return JSON.parse(atob(payload));
        } catch { return null; }
    }

    let _refreshTimer = null;
    let _refreshInProgress = false;

    /**
     * Silently refresh the JWT if it expires within the next 2 hours,
     * or if it has already expired (7-day grace period on the server).
     * Updates localStorage, cookie, and account list.
     */
    async function silentRefresh() {
        if (_refreshInProgress) return;
        const token = localStorage.getItem(TOKEN_KEY) || getCookieToken();
        if (!token) return;
        const payload = decodeJwtPayload(token);
        if (!payload || !payload.exp) return;

        const expiresAt = payload.exp * 1000;
        const now = Date.now();
        const twoHours = 2 * 60 * 60 * 1000;

        // Only refresh if token expires within 2 hours or is already expired
        if (expiresAt - now > twoHours) return;

        _refreshInProgress = true;
        try {
            const res = await fetch(`${_config.apiBase}/api/auth/refresh`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                credentials: 'include',
            });
            if (!res.ok) {
                // If refresh fails with 401, token is truly dead — don't retry
                if (res.status === 401) {
                    console.warn('[OpenVibeAuth] Token refresh failed — session expired');
                }
                return;
            }
            const data = await res.json();
            if (data.token) {
                // Update localStorage
                localStorage.setItem(TOKEN_KEY, data.token);
                // Update cookie
                setAuthCookie(data.token);
                // Update the stored account entry
                const activeId = getActiveId();
                if (activeId && !isAnonId(activeId)) {
                    const accounts = getAccounts();
                    const idx = accounts.findIndex(a => String(a.id) === String(activeId));
                    if (idx !== -1) {
                        accounts[idx].token = data.token;
                        saveAccounts(accounts);
                    }
                }
                console.log('[OpenVibeAuth] Token refreshed silently');
            }
        } catch (err) {
            console.warn('[OpenVibeAuth] Silent refresh error:', err.message);
        } finally {
            _refreshInProgress = false;
        }
    }

    /**
     * Start a periodic timer that checks token expiry and refreshes when needed.
     * Checks every 15 minutes. Also runs an immediate check.
     */
    function startRefreshTimer() {
        if (_refreshTimer) return;
        silentRefresh(); // Immediate check
        _refreshTimer = setInterval(silentRefresh, 15 * 60 * 1000); // Every 15 min
    }

    function stopRefreshTimer() {
        if (_refreshTimer) { clearInterval(_refreshTimer); _refreshTimer = null; }
    }

    // ─── Listen for navbar events ──────────────────────────────
    document.addEventListener('openvibe-switch-account', e => {
        switchTo(e.detail.accountId);
    });

    // ─── Public API ────────────────────────────────────────────
    const OpenVibeAccountSwitcher = {
        init(opts = {}) {
            Object.assign(_config, opts);
            // Start silent token refresh for logged-in users
            const activeId = getActiveId();
            if (activeId && !isAnonId(activeId)) {
                startRefreshTimer();
            }
        },

        /** Call after login success to store this account. */
        addAccount,
        removeAccount,
        getAccounts,
        getActiveId,
        switchTo,
        switchToAnon,
        createNewAnon,
        getAnonAccounts,
        logout,
        logoutAll,
        silentRefresh,
        startRefreshTimer,
        stopRefreshTimer,

        /** Show the full-screen account switcher panel. */
        showPanel,
        closePanel,

        /** Quick check: is user on an anonymous session? */
        isAnonymous() {
            const id = getActiveId();
            return isAnonId(id);
        },

        /** Get the current active account object. */
        getActive() {
            const id = getActiveId();
            if (!id) return null;
            if (isAnonId(id)) return getAnonAccount(id) || getAnonAccount() || null;
            return getAccounts().find(a => String(a.id) === String(id)) || null;
        },
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = OpenVibeAccountSwitcher;
    else root.OpenVibeAccountSwitcher = OpenVibeAccountSwitcher;

})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
