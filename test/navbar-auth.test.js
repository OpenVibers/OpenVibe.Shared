// ═══════════════════════════════════════════════════════════════
// navbar.js — SSO auth resolution tests (plain node, no browser)
// Covers: ov_token cookie parsing, host branching (network vs tools
// apex/gateway/satellite), sign-in link resolution, and the async
// user-resolution flow (me → gateway refresh → network grace refresh)
// using stubbed document/location/localStorage/fetch globals.
// ═══════════════════════════════════════════════════════════════

'use strict';

const assert = require('assert');
const path = require('path');

const NAVBAR_PATH = path.join(__dirname, '..', 'navbar.js');

function stubElement() {
    return {
        style: {},
        textContent: '',
        className: '',
        id: '',
        innerHTML: '',
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild() {},
        prepend() {},
        remove() {},
        addEventListener() {},
        querySelector() { return stubElement(); },
        querySelectorAll() { return []; },
    };
}

/**
 * Build a fresh browser-ish environment and load navbar.js into it.
 * @param {Object} opts
 * @param {string} opts.hostname   - location.hostname
 * @param {string} [opts.href]     - location.href
 * @param {string} [opts.cookie]   - document.cookie contents
 * @param {Object} [opts.storage]  - initial localStorage entries
 * @param {Function} [opts.fetch]  - fetch stub
 */
function loadNavbar(opts) {
    const calls = [];
    global.location = {
        hostname: opts.hostname,
        href: opts.href || `https://${opts.hostname}/`,
        protocol: 'https:',
        origin: `https://${opts.hostname}`,
        search: new URL(opts.href || `https://${opts.hostname}/`).search,
        replace: url => calls.push({ navigation: url }),
    };
    Object.defineProperty(global, 'navigator', { configurable: true, value: { userAgent: opts.userAgent || 'Chrome' } });
    const tab = { ...(opts.tab || {}) };
    global.sessionStorage = {
        getItem: k => { if (opts.storageBlocked) throw new Error('blocked'); return tab[k] || null; },
        setItem: (k, v) => { tab[k] = String(v); },
        removeItem: (k) => { delete tab[k]; },
    };
    global.window = { location: global.location, addEventListener() {}, removeEventListener() {} };
    global.document = {
        cookie: opts.cookie || '',
        referrer: opts.referrer || '',
        head: stubElement(),
        body: stubElement(),
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => stubElement(),
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
    };
    global.CustomEvent = class CustomEvent {
        constructor(type, init) { this.type = type; this.detail = init && init.detail; }
    };
    const store = { ...(opts.storage || {}) };
    global.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
        get length() { return Object.keys(store).length; },
        key: (i) => Object.keys(store)[i] ?? null,
        _store: store,
    };
    global.fetch = async (url, init) => {
        calls.push({ url, init: init || {} });
        if (opts.fetch) return opts.fetch(url, init || {});
        return { ok: false, status: 404, json: async () => ({}) };
    };

    delete require.cache[require.resolve(NAVBAR_PATH)];
    const navbar = require(NAVBAR_PATH);
    return { navbar, calls, storage: global.localStorage };
}

function jsonResponse(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const USER = { id: 7, username: 'vibe', display_name: 'Vibe', avatar_url: null, role: 'user' };

(async () => {
    // ── 1. Cookie parsing ────────────────────────────────────
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.network' });
        const p = navbar._auth.parseCookieToken;
        assert.strictEqual(p('ov_token=abc123'), 'abc123');
        assert.strictEqual(p('theme=dark; ov_token=abc123; other=1'), 'abc123');
        assert.strictEqual(p('prefix_ov_token=nope; ov_token=real'), 'real');
        assert.strictEqual(p('ov_token=a%2Fb'), 'a/b');
        assert.strictEqual(p('ov_token='), null);
        assert.strictEqual(p('other=1'), null);
        assert.strictEqual(p(''), null);
    }

    // ── 2. Host branching ────────────────────────────────────
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.network' });
        const a = navbar._auth;
        assert.strictEqual(a.onToolsDomain('openvibe.tools'), true);
        assert.strictEqual(a.onToolsDomain('net.openvibe.tools'), true);
        assert.strictEqual(a.onToolsDomain('maps.openvibe.tools'), true);
        assert.strictEqual(a.onToolsDomain('mergepdf.openvibe.tools'), true);
        assert.strictEqual(a.onToolsDomain('openvibe.network'), false);
        assert.strictEqual(a.onToolsDomain('openvibe.live'), false);
        assert.strictEqual(a.onToolsDomain('evilopenvibe.tools'), false);
        assert.strictEqual(a.onNetworkDomain('openvibe.network'), true);
        assert.strictEqual(a.onNetworkDomain('net.openvibe.tools'), false);
    }

    // ── 3. Sign-in link resolution ───────────────────────────
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.network' });
        const a = navbar._auth;
        const ret = 'https://net.openvibe.tools/?q=8.8.8.8';
        const enc = encodeURIComponent(ret);
        // Any tools host — gateway subdomain, satellite, or apex — signs in
        // through the gateway apex (sets the Domain=.openvibe.tools cookie).
        assert.strictEqual(a.resolveLoginHref('net.openvibe.tools', ret), `https://openvibe.tools/auth/login?next=${enc}`);
        assert.strictEqual(a.resolveLoginHref('maps.openvibe.tools', ret), `https://openvibe.tools/auth/login?next=${enc}`);
        assert.strictEqual(a.resolveLoginHref('openvibe.tools', ret), `https://openvibe.tools/auth/login?next=${enc}`);
        // Network host uses its own login page.
        assert.strictEqual(a.resolveLoginHref('openvibe.network', ret), `/login?return=${enc}`);
        // Anything else (live, games, localhost) keeps the legacy behavior.
        assert.strictEqual(a.resolveLoginHref('openvibe.live', ret), `https://openvibe.network/login?return=${enc}`);
        assert.strictEqual(a.resolveLoginHref('localhost', ret), `https://openvibe.network/login?return=${enc}`);
    }

    // ── 4. loginUrl override hook ────────────────────────────
    {
        const { navbar } = loadNavbar({ hostname: 'maps.openvibe.tools' });
        navbar.init({ service: 'maps', loginUrl: '/custom-login' });
        assert.strictEqual(navbar._auth.resolveLoginHref('maps.openvibe.tools', 'https://x/'), '/custom-login');
    }

    // ── 5. Valid cookie token → user chip (the reported bug) ─
    {
        const { navbar, calls } = loadNavbar({
            hostname: 'net.openvibe.tools',
            href: 'https://net.openvibe.tools/?q=8.8.8.8',
            cookie: 'ov_token=valid-jwt',
            fetch: async (url, init) => {
                if (url === 'https://openvibe.network/api/auth/me') {
                    assert.strictEqual(init.headers.Authorization, 'Bearer valid-jwt');
                    return jsonResponse(200, { user: USER, preferences: { theme_id: 'vibe' } });
                }
                return jsonResponse(404, {});
            },
        });
        // Mirrors net.html: token passed, user NOT passed.
        navbar.init({ service: 'net', apiBase: 'https://openvibe.network', token: 'valid-jwt' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-avatar'), 'renders the avatar chip');
        assert.ok(!navbar.getElement().innerHTML.includes('openvibe-navbar-login'), 'no Sign In button');
        // The balances and the unread count (4.130.0, on for every signed-in page) are not auth calls.
        assert.strictEqual(calls.filter((c) => /\/api\/auth\//.test(c.url)).length, 1, 'exactly one auth call');
    }

    // ── 5b. An openvibe.media object avatar is asked for in the chip's size, as WebP (Media's /o/:id?w=&fmt=) ─
    for (const [avatar, want] of [
        ['https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN', 'src="https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN?w=64&amp;fmt=webp"'],
        ['https://openvibe.media/f/b.png', 'src="https://openvibe.media/f/b.png"'],
        // No picture in the record (or one that is not on openvibe.media): the account's current one, from the Network.
        [null, 'src="https://openvibe.network/avatar/vibe?s=64"'],
        ['https://example.com/me.png', 'src="https://openvibe.network/avatar/vibe?s=64"'],
    ]) {
        const { navbar } = loadNavbar({
            hostname: 'net.openvibe.tools', href: 'https://net.openvibe.tools/', cookie: 'ov_token=valid-jwt',
            fetch: async (url) => (url === 'https://openvibe.network/api/auth/me' ? jsonResponse(200, { user: { ...USER, avatar_url: avatar }, preferences: {} }) : jsonResponse(404, {})),
        });
        navbar.init({ service: 'net', apiBase: 'https://openvibe.network', token: 'valid-jwt' });
        await navbar.refreshAuth();
        assert.ok(navbar.getElement().innerHTML.includes(want), `${avatar}: ${want}`);
    }

    // A picture that fails to load asks the Network for the current one once, then shows the initial.
    {
        const { navbar } = loadNavbar({
            hostname: 'net.openvibe.tools', href: 'https://net.openvibe.tools/', cookie: 'ov_token=valid-jwt',
            fetch: async (url) => (url === 'https://openvibe.network/api/auth/me' ? jsonResponse(200, { user: { ...USER, avatar_url: 'https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN' }, preferences: {} }) : jsonResponse(404, {})),
        });
        navbar.init({ service: 'net', apiBase: 'https://openvibe.network', token: 'valid-jwt' });
        await navbar.refreshAuth();
        assert.ok(navbar.getElement().innerHTML.includes('data-retry-src="https://openvibe.network/avatar/vibe?s=64"'), 'a media picture carries the current-picture retry');
    }
    // On the Network itself the current picture is same-origin.
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.network', href: 'https://openvibe.network/updates', cookie: 'ov_token=valid-jwt',
            fetch: async (url) => (/\/api\/auth\/me$/.test(url) ? jsonResponse(200, { user: USER, preferences: {} }) : jsonResponse(404, {})) });
        navbar.init({ service: 'network', apiBase: 'https://openvibe.network', token: 'valid-jwt' });
        await navbar.refreshAuth();
        assert.ok(navbar.getElement().innerHTML.includes('src="/avatar/vibe?s=64"'), 'same-origin /avatar on openvibe.network');
    }

    // The footer's 24 px signed-in avatar asks for 64 px WebP of an object picture, and the current picture without one.
    const footerSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'footer.js'), 'utf8');
    assert.match(footerSrc, /media \? `\$\{user\.avatar_url\}\?w=64&fmt=webp`/, 'the footer sizes an object avatar');
    assert.match(footerSrc, /\$\{NETWORK_URL\}\/avatar\/\$\{encodeURIComponent\(user\.username\)\}/, 'the footer asks for the current picture');

    // ── 6. No token, no sessionUrl → signed out, zero fetches ─
    {
        const { navbar, calls } = loadNavbar({ hostname: 'maps.openvibe.tools' });
        navbar.init({ service: 'maps', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user, null);
        assert.strictEqual(calls.length, 0, 'anonymous visits make no auth traffic');
        const html = navbar.getElement().innerHTML;
        assert.ok(html.includes('https://openvibe.tools/auth/login?next='), 'Sign In goes through the gateway apex');
    }

    // ── 7. Expired token on a gateway host → same-origin refresh ─
    {
        const { navbar, storage } = loadNavbar({
            hostname: 'openvibe.tools',
            cookie: 'ov_token=expired-jwt',
            fetch: async (url, init) => {
                if (url === 'https://openvibe.network/api/auth/me') {
                    return init.headers.Authorization === 'Bearer fresh-jwt'
                        ? jsonResponse(200, { user: USER })
                        : jsonResponse(401, { error: 'Invalid or expired token' });
                }
                if (url === '/auth/refresh') return jsonResponse(200, { token: 'fresh-jwt', user: USER });
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'tools', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
        assert.strictEqual(storage.getItem('ov_token'), 'fresh-jwt', 'refreshed token persisted');
        assert.ok(global.document.cookie.includes('ov_token=fresh-jwt'), 'cookie updated');
        assert.ok(global.document.cookie.includes('domain=.openvibe.tools'), 'cookie scoped to .openvibe.tools');
    }

    // ── 8. Expired token on a satellite → Network grace refresh ─
    // Satellites do not mount /auth/refresh (404) — the Network's
    // 7-day-grace POST /api/auth/refresh recovers the session.
    {
        const { navbar, storage } = loadNavbar({
            hostname: 'maps.openvibe.tools',
            cookie: 'ov_token=expired-jwt',
            fetch: async (url, init) => {
                if (url === 'https://openvibe.network/api/auth/me') {
                    return init.headers.Authorization === 'Bearer graced-jwt'
                        ? jsonResponse(200, { user: USER })
                        : jsonResponse(401, {});
                }
                if (url === '/auth/refresh') return jsonResponse(404, {}); // satellite: no gateway routes
                if (url === 'https://openvibe.network/api/auth/refresh') {
                    assert.strictEqual(init.headers.Authorization, 'Bearer expired-jwt');
                    return jsonResponse(200, { token: 'graced-jwt', user: USER });
                }
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'maps', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
        assert.strictEqual(storage.getItem('ov_token'), 'graced-jwt');
        assert.ok(global.document.cookie.includes('domain=.openvibe.tools'));
    }

    // ── 8b. Expired token on the Network → kept renewed (4.260.0) ─
    // Network slides an expired session (within its grace) and answers the new token in X-OV-Token; the bar must keep
    // it, or every other site refuses the old one (the owner, 11-15: "Still see no chat messages").
    {
        const { navbar, storage } = loadNavbar({
            hostname: 'openvibe.network',
            storage: { ov_token: 'expired-jwt' },
            fetch: async (url, init) => {
                if (url === 'https://openvibe.network/api/auth/me') {
                    const r = jsonResponse(200, { user: USER });
                    r.headers = { get: (k) => (String(k).toLowerCase() === 'x-ov-token' && init.headers.Authorization === 'Bearer expired-jwt' ? 'renewed-jwt-0123456789' : null) };
                    return r;
                }
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'network', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
        assert.strictEqual(storage.getItem('ov_token'), 'renewed-jwt-0123456789', 'the renewed token replaces the expired one');
    }

    // ── 9. Token dead beyond recovery → signed out ───────────
    {
        const { navbar } = loadNavbar({
            hostname: 'net.openvibe.tools',
            cookie: 'ov_token=dead-jwt',
            fetch: async (url) => {
                if (url === 'https://openvibe.network/api/auth/me') return jsonResponse(401, {});
                return jsonResponse(401, {});
            },
        });
        navbar.init({ service: 'net', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user, null);
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-login'), 'renders signed-out');
    }

    // ── 10. localStorage fallback when no cookie ─────────────
    {
        const { navbar } = loadNavbar({
            hostname: 'openvibe.network',
            storage: { ov_token: 'ls-jwt' },
            fetch: async (url, init) => {
                if (url === 'https://openvibe.network/api/auth/me') {
                    assert.strictEqual(init.headers.Authorization, 'Bearer ls-jwt');
                    return jsonResponse(200, { user: USER });
                }
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'network', apiBase: 'https://openvibe.network' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
    }

    // ── 11. Cookie wins over stale localStorage ──────────────
    {
        const { navbar } = loadNavbar({
            hostname: 'net.openvibe.tools',
            cookie: 'ov_token=cookie-jwt',
            storage: { ov_token: 'stale-ls-jwt' },
        });
        assert.strictEqual(navbar._auth.resolveToken(), 'cookie-jwt');
    }

    // ── 12. sessionUrl hook (app-specific session, no token) ─
    {
        const { navbar } = loadNavbar({
            hostname: 'openvibe.live',
            fetch: async (url) => {
                if (url === '/api/session') return jsonResponse(200, { user: USER });
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'live', apiBase: 'https://openvibe.network', sessionUrl: '/api/session' });
        const user = await navbar.refreshAuth();
        assert.strictEqual(user.username, 'vibe');
    }

    // ── 12b. A stale stored token must not hide the site's own session (openvibe.blog) ─
    {
        const { navbar, storage } = loadNavbar({
            hostname: 'openvibe.blog',
            storage: { ov_token: 'stale-jwt' },
            fetch: async (url) => {
                if (url === '/auth/me') return jsonResponse(200, { user: USER });
                if (String(url).endsWith('/api/auth/me')) return jsonResponse(401, { error: 'expired' });
                if (String(url).endsWith('/api/auth/refresh')) return jsonResponse(401, { error: 'too old' });
                return jsonResponse(404, {});
            },
        });
        navbar.init({ service: 'blog', apiBase: 'https://openvibe.network', sessionUrl: '/auth/me', logoutUrl: '/auth/logout?next={url}' });
        const user = await navbar.refreshAuth();
        assert.ok(user && user.username === 'vibe', 'the site session answers when the stored token is stale');
        assert.strictEqual(storage.getItem('ov_token'), null, 'the stale token is dropped');
    }

    // ── 12b2. {path} and {url} in loginUrl/logoutUrl ─
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.blog', href: 'https://openvibe.blog/@openvibe/post?x=1' });
        const f = navbar._auth.fillUrl;
        assert.strictEqual(f('/auth/logout?next={path}', 'https://openvibe.blog/@openvibe/post?x=1'), '/auth/logout?next=%2F%40openvibe%2Fpost%3Fx%3D1');
        assert.strictEqual(f('/auth/login?next={url}', 'https://openvibe.blog/a'), '/auth/login?next=https%3A%2F%2Fopenvibe.blog%2Fa');
        navbar.init({ service: 'blog', apiBase: 'https://openvibe.network', loginUrl: '/auth/login?next={path}' });
        assert.strictEqual(navbar._auth.resolveLoginHref('openvibe.blog', 'https://openvibe.blog/w?y=2'), '/auth/login?next=%2Fw%3Fy%3D2');
    }

    // ── 12c. Without a sessionUrl a stale token still means signed out ─
    {
        const { navbar } = loadNavbar({
            hostname: 'openvibe.network',
            storage: { ov_token: 'stale-jwt' },
            fetch: async () => jsonResponse(401, {}),
        });
        navbar.init({ service: 'network', apiBase: 'https://openvibe.network' });
        assert.strictEqual(await navbar.refreshAuth(), null);
    }

    // ── 13. Explicit user passed → no auth traffic at all ────
    {
        const { navbar, calls } = loadNavbar({
            hostname: 'openvibe.network',
            cookie: 'ov_token=whatever',
        });
        navbar.init({ service: 'network', token: 'whatever', user: USER });
        await new Promise((r) => setImmediate(r));
        assert.strictEqual(calls.filter((c) => /\/api\/auth\//.test(c.url)).length, 0, 'pages that pass a user keep full control (no auth traffic; the balances and unread count are not auth)');
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-avatar'));
    }

    // A signed-in destination starts the shared guide only when an opaque step link is present.
    {
        const { navbar } = loadNavbar({ hostname: 'openvibe.chat', href: 'https://openvibe.chat/?qstep=abc123def456' });
        const scripts = [];
        document.head.appendChild = (el) => scripts.push(el.src);
        navbar.init({ service: 'chat', token: 'person-token', user: USER });
        assert.strictEqual(scripts.filter((src) => /guide\.js/.test(src)).length, 1);
    }

    // The top-level SDK route reads Network's first-party session even where third-party cookies are blocked; a guest
    // comes back with sso=none. It runs when there is a reason to think the person has a session: this site signed them
    // in before ('account'), or they came from another OpenVibe site. A first visit from elsewhere keeps the quiet
    // iframe check (no redirect for a newcomer from a search engine).
    for (const scenario of [
        { name: 'first visit from another OpenVibe site', referrer: 'https://openvibe.network/', navigate: true },
        { name: 'first visit from Shoes', referrer: 'https://open.shoes/x', navigate: true },
        { name: 'first visit from a search engine', referrer: 'https://www.google.com/' },
        { name: 'first visit typed in', referrer: '' },
        { name: 'a page of this same site', referrer: 'https://openvibe.blog/other' },
        { name: 'a look-alike host', referrer: 'https://openvibe.network.evil.example/' },
        { name: 'known account', cookie: 'ov_sso_hint=account', navigate: true },
        { name: 'explicit sign-out cookie', cookie: 'ov_sso_hint=guest' },
        { name: 'explicit sign-out storage', storage: { ov_sso_hint: 'guest' } },
        { name: 'guest callback', href: 'https://openvibe.blog/post?sso=none' },
        { name: 'recent attempt', tab: { ov_silent_sso_at: String(Date.now()) } },
        { name: 'expired attempt', referrer: 'https://openvibe.network/', tab: { ov_silent_sso_at: String(Date.now() - 600001) }, navigate: true },
        { name: 'crawler', userAgent: 'Googlebot' },
        { name: 'storage unavailable', storageBlocked: true },
        { name: 'site opted out', disabled: true },
        { name: 'existing site session', signedIn: true },
    ]) {
        const href = scenario.href || 'https://openvibe.blog/post?q=1#comments';
        const { navbar, calls } = loadNavbar({
            hostname: 'openvibe.blog', href, ...scenario,
            fetch: async url => jsonResponse(scenario.signedIn && url === '/auth/me' ? 200 : 401,
                scenario.signedIn && url === '/auth/me' ? { user: USER } : {}),
        });
        navbar.init({ service: 'blog', sessionUrl: '/auth/me', fedcm: false,
            silentLogin: scenario.disabled ? false : '/auth/login?silent=1&next={url}' });
        await navbar.refreshAuth();
        await navbar.refreshAuth();
        const navigations = calls.filter(c => c.navigation);
        assert.strictEqual(navigations.length, scenario.navigate ? 1 : 0, scenario.name);
        if (scenario.navigate) assert.strictEqual(navigations[0].navigation,
            '/auth/login?silent=1&next=' + encodeURIComponent(href), 'preserves the page, query and fragment');
    }

    // ── 12. First paint from the sign-in hint (no Sign In flash for a signed-in person) ──
    {
        // The hint saying account draws the avatar before the session check; a failed check corrects it.
        const { navbar, storage } = loadNavbar({
            hostname: 'openvibe.blog', cookie: 'ov_sso_hint=account',
            fetch: async () => jsonResponse(401, {}),
        });
        navbar.init({ service: 'blog', sessionUrl: '/auth/me', fedcm: false, silentLogin: false });
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-avatar'), 'account hint: avatar on the first paint');
        assert.ok(!navbar.getElement().innerHTML.includes('openvibe-navbar-login'), 'account hint: no Sign In on the first paint');
        await navbar.refreshAuth();
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-login'), 'a failed check corrects the bar to guest');
        assert.strictEqual(storage.getItem('openvibe_seen_accounts'), null, 'the hint is not remembered as an account');
    }
    {
        // A named hint shows the account's own name; the picture stays the neutral initial.
        const { navbar } = loadNavbar({
            hostname: 'openvibe.blog', cookie: 'ov_sso_hint=account%3Avibe',
            fetch: async () => jsonResponse(401, {}),
        });
        navbar.init({ service: 'blog', sessionUrl: '/auth/me', fedcm: false, silentLogin: false });
        const html = navbar.getElement().innerHTML;
        assert.ok(html.includes('openvibe-navbar-avatar'), 'named hint: avatar on the first paint');
        assert.ok(html.includes('alt="vibe"'), 'named hint: the hint name is the avatar alt');
        assert.ok(!html.includes('openvibe-navbar-login'), 'named hint: no Sign In on the first paint');
    }
    {
        // An explicit guest hint keeps the guest bar and never starts the silent round trip.
        const { navbar, calls } = loadNavbar({
            hostname: 'openvibe.blog', cookie: 'ov_sso_hint=guest', referrer: 'https://openvibe.network/',
            fetch: async () => jsonResponse(401, {}),
        });
        navbar.init({ service: 'blog', sessionUrl: '/auth/me', fedcm: false, silentLogin: '/auth/login?silent=1&next={url}' });
        assert.ok(navbar.getElement().innerHTML.includes('openvibe-navbar-login'), 'guest hint: guest bar on the first paint');
        await navbar.refreshAuth();
        assert.strictEqual(calls.filter(c => c.navigation).length, 0, 'guest hint: no silent navigation');
    }

    {
        // 11-14: a round trip that once found no session (the 'guest' kept in storage) does not stop the next one when the
        // person arrives from another OpenVibe site (openvibe.tours stayed signed out).
        const { navbar, calls } = loadNavbar({
            hostname: 'openvibe.tours', storage: { ov_sso_hint: 'guest' }, referrer: 'https://openvibe.network/',
            fetch: async () => jsonResponse(401, {}),
        });
        navbar.init({ service: 'tours', sessionUrl: '/auth/me', fedcm: false, silentLogin: '/auth/login?silent=1&next={url}' });
        await navbar.refreshAuth();
        assert.strictEqual(calls.filter(c => c.navigation).length, 1, 'stored guest + an OpenVibe referrer: one silent round trip');
    }
    // ── 13. An older session reply never overwrites a newer account switch ──
    {
        const OLD = { id: 1, username: 'old', display_name: 'Old', subject: 'usr_00000000000000000000000001' };
        const NEW = { id: 2, username: 'new', display_name: 'New', subject: 'usr_00000000000000000000000002' };
        let releaseOld;
        const { navbar } = loadNavbar({
            hostname: 'openvibe.network',
            fetch: (url) => (/\/api\/auth\/me$/.test(String(url))
                ? new Promise((resolve) => { releaseOld = () => resolve(jsonResponse(200, { user: OLD })); })
                : Promise.resolve(jsonResponse(404, {}))),
        });
        navbar.init({ service: 'site', auth: 'external', apiBase: 'https://openvibe.network', token: 'old-token' });
        const pending = navbar.refreshAuth();
        navbar.setUser(NEW, 'new-token');
        releaseOld();
        const returned = await pending;
        assert.strictEqual(navbar.session.user.username, 'new', 'the newer account stays after the old session reply');
        assert.strictEqual(navbar.session.token, 'new-token', 'the old reply cannot restore the old token');
        assert.strictEqual(returned && returned.username, 'new', 'the refresh resolves to the newer account');
        assert.ok(navbar.getElement().innerHTML.includes('New') && !navbar.getElement().innerHTML.includes('>Old<'), 'the bar keeps the newer name');
        assert.strictEqual(navbar.session.user.subject, NEW.subject, 'and keeps the newer subject for subject-addressed links');
    }
    // ── 14. Signing out forgets a video that came along (mini.js, plan 216) ──
    {
        const rec = JSON.stringify({ page: 'https://openvibe.video/watch?v=1', src: 'https://openvibe.media/v/1.mp4', pub: true, from: 'openvibe.video' });
        let { navbar } = loadNavbar({ hostname: 'openvibe.live', tab: { 'ov-mini': rec } });
        navbar._auth.finishSignOut();
        assert.strictEqual(global.sessionStorage.getItem('ov-mini'), null, 'no small player on the page: the record is removed');
        ({ navbar } = loadNavbar({ hostname: 'openvibe.live', tab: { 'ov-mini': rec } }));
        let closed = 0;
        global.OpenVibeMini = { close: () => { closed++; global.sessionStorage.removeItem('ov-mini'); } };
        try { navbar._auth.finishSignOut(); } finally { delete global.OpenVibeMini; }
        assert.strictEqual(closed, 1, 'a small player on the page is stopped and forgotten');
        assert.strictEqual(global.sessionStorage.getItem('ov-mini'), null);
    }
    // ── 14b. Signing out drops every unsent draft of the composer (they are kept per account, 12-27) ──
    {
        const { navbar, storage } = loadNavbar({ hostname: 'openvibe.network', storage: {
            'ov:draft:usr_00000000000000000000000001:/#ovh-feed-composer': '{"t":"words","at":1}',
            'ov:draft:usr_00000000000000000000000002:/ask#ov-dock-vibe': '{"t":"more","at":1}',
            'ov:composer': '{"density":"compact"}',
        } });
        navbar._auth.finishSignOut();
        assert.deepStrictEqual(Object.keys(storage._store).filter((k) => k.startsWith('ov:draft:')), [], 'no draft is left after a sign-out');
        assert.ok(storage._store['ov:composer'], 'the composer settings stay');
    }
    // ── 15. A video handed over from another site (#ov-mini=…, mini.js) never reaches a server through the bar ──
    {
        // The bar can run before mini.js has taken the fragment off (a deferred navbar.js, or mini.js later in the page).
        const page = 'https://openvibe.tours/watch?v=2';
        const href = page + '#ov-mini=' + encodeURIComponent(JSON.stringify({ v: 1, page: 'https://openvibe.video/watch?v=1', title: 'The harbour', t: 12, at: Date.now() }));
        const { navbar, calls } = loadNavbar({ hostname: 'openvibe.tours', href, referrer: 'https://openvibe.video/', fetch: async () => jsonResponse(401, {}) });
        navbar.init({ service: 'tours', sessionUrl: '/auth/me', fedcm: false, silentLogin: '/auth/login?silent=1&next={url}' });
        await navbar.refreshAuth();
        const navigations = calls.filter(c => c.navigation);
        assert.strictEqual(navigations.length, 1, 'from another OpenVibe site: one silent round trip');
        assert.strictEqual(navigations[0].navigation, '/auth/login?silent=1&next=' + encodeURIComponent(page), 'its return address carries no handed-over video');
    }
    {
        const href = 'https://openvibe.tours/watch?v=2#ov-mini=' + encodeURIComponent(JSON.stringify({ v: 1, title: 'The harbour', t: 12 }));
        const { navbar } = loadNavbar({ hostname: 'openvibe.tours', href });
        const seen = [];
        global.OpenVibeHistory = { record: (rec) => { seen.push(rec); } };
        try { navbar.init({ service: 'tours', auth: 'external', user: USER, token: 'tok', history: { type: 'page' } }); } finally { delete global.OpenVibeHistory; }
        assert.strictEqual(seen.length, 1, 'the visit is written to the history');
        assert.strictEqual(seen[0].url, 'https://openvibe.tours/watch?v=2', 'without the handed-over video');
        const own = loadNavbar({ hostname: 'openvibe.tours', href: 'https://openvibe.tours/post#comments' });
        global.OpenVibeHistory = { record: (rec) => { seen.push(rec); } };
        try { own.navbar.init({ service: 'tours', auth: 'external', user: USER, token: 'tok', history: { type: 'page' } }); } finally { delete global.OpenVibeHistory; }
        assert.strictEqual(seen[1].url, 'https://openvibe.tours/post#comments', 'a page fragment of its own stays');
    }
    {
        // Every other return address the bar hands to a server leaves the handed-over video out too: the Sign In link
        // it draws, Ask your agent signed out, a site's loginUrl ({url}, {path}) and the account rows (signInBack).
        // The page may hold the fragment for good: a page of the named site without mini.js, or one that runs it later.
        const page = 'https://openvibe.tours/watch?v=2';
        const href = page + '#ov-mini=' + encodeURIComponent(JSON.stringify({ v: 1, page: 'https://openvibe.video/watch?v=1', title: 'The harbour', t: 12, at: Date.now() }));
        let { navbar } = loadNavbar({ hostname: 'openvibe.tours', href, fetch: async () => jsonResponse(401, {}) });
        navbar.init({ service: 'tours', sessionUrl: '/auth/me', fedcm: false });
        await navbar.refreshAuth();
        const html = navbar.getElement().innerHTML;
        assert.ok(html.includes('openvibe-navbar-login'), 'signed out: the bar draws Sign In');
        assert.ok(!/ov-mini/.test(html), 'and no link in the bar carries the handed-over video');
        assert.ok(html.includes(`return=${encodeURIComponent(page)}"`), 'Sign In returns to the page itself');
        navbar.askAgent('hi');
        assert.strictEqual(global.location.href, `https://openvibe.network/login?return=${encodeURIComponent(page)}`, 'Ask your agent signed out: the same clean return');
        ({ navbar } = loadNavbar({ hostname: 'openvibe.tours', href }));
        navbar.init({ service: 'tours', auth: 'external', loginUrl: '/auth/login?next={url}&p={path}' });
        assert.strictEqual(navbar._auth.resolveLoginHref('openvibe.tours'), `/auth/login?next=${encodeURIComponent(page)}&p=${encodeURIComponent('/watch?v=2')}`, 'a site\'s loginUrl: {url} without it');
        assert.strictEqual(navbar._auth.fillUrl('/auth/logout?next={url}'), `/auth/logout?next=${encodeURIComponent(page)}`, 'and logoutUrl');
        const own = loadNavbar({ hostname: 'openvibe.tours', href: 'https://openvibe.tours/post#comments' });
        own.navbar.init({ service: 'tours', auth: 'external' });
        assert.strictEqual(own.navbar._auth.fillUrl('/auth/login?next={url}'), `/auth/login?next=${encodeURIComponent('https://openvibe.tours/post#comments')}`, 'a page fragment of its own still returns');
    }
    console.log('navbar-auth: all tests passed');
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
