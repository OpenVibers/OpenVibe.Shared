'use strict';
// ov-analytics.js (plan-analytics-1219 module 2): browser-known analytics — SPA route changes, active time and scroll
// depth, Web Vitals (LCP, INP, CLS), JS errors and cross-site clicks — batched over a configured endpoint/transport,
// privacy-safe (no query strings or full URLs), opt-out aware (GPC/DNT), never throwing into the page.
//   node test/ov-analytics.test.js
const assert = require('assert');
const { parseHTML } = require('linkedom');
const OVA = require('../ov-analytics.js');
const { isBrowserFile } = require('../files');

let failures = 0;
const check = (name, fn) => {
    try { fn(); console.log('  ✓', name); } catch (e) { failures++; console.log('  ✗', name, '\n    ', e.stack); }
};
const checkAsync = async (name, fn) => {
    try { await fn(); console.log('  ✓', name); } catch (e) { failures++; console.log('  ✗', name, '\n    ', e.stack); }
};

class FakeWindow {
    constructor() { this.listeners = new Map(); this.innerWidth = 1000; }
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
    removeEventListener(type, fn) { const a = this.listeners.get(type); if (a) this.listeners.set(type, a.filter((x) => x !== fn)); }
    emit(type, event) { for (const fn of [...(this.listeners.get(type) || [])]) fn(event || {}); }
    count(type) { return (this.listeners.get(type) || []).length; }
}

function fakeTimers() {
    let next = 1;
    const timers = new Map();
    return {
        setTimeout(fn, ms) { const id = next++; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        fire() { const list = [...timers.entries()]; timers.clear(); for (const [, t] of list) t.fn(); },
        pending() { return timers.size; },
        keys() { return [...timers.keys()]; },
    };
}

function setup({ html = '<!doctype html><html><body><a id="chat" href="https://openvibe.chat/c/room?secret=abc#frag"><span id="inner">Chat</span></a><a id="self" href="https://openvibe.live/other">Self</a><a id="ext" href="https://example.com/x">Ext</a></body></html>', options = {} } = {}) {
    const { document, window: docWindow } = parseHTML(html);
    const loc = { protocol: 'https:', hostname: 'openvibe.live', href: 'https://openvibe.live/start', pathname: '/start', search: '', hash: '' };
    const hist = {
        pushState(_s, _t, url) { const u = new URL(url, loc.href); loc.href = u.href; loc.pathname = u.pathname; loc.search = u.search; loc.hash = u.hash; },
        replaceState(_s, _t, url) { const u = new URL(url, loc.href); loc.href = u.href; loc.pathname = u.pathname; loc.search = u.search; loc.hash = u.hash; },
    };
    const nav = { doNotTrack: null, globalPrivacyControl: false };
    const win = new FakeWindow();
    const timers = fakeTimers();
    let clock = 100000;
    let visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => visibility === 'hidden' });
    const calls = [];
    const transport = options.transport || ((payload, meta) => { calls.push({ payload, meta }); return true; });
    const defaults = {
        document,
        window: win,
        navigator: nav,
        location: loc,
        history: hist,
        performance: options.performance || { now: () => 0 },
        now: options.now || (() => clock),
        setTimeout: timers.setTimeout.bind(timers),
        clearTimeout: timers.clearTimeout.bind(timers),
        transport,
        ...options,
        ...(options.document ? { document: options.document } : {}),
    };
    if (options.transport === null) defaults.transport = null;
    const collector = OVA.create(defaults);
    const allEvents = () => calls.flatMap((c) => c.payload.events);
    const setVisibility = (v) => { visibility = v; document.dispatchEvent(new docWindow.Event('visibilitychange')); };
    const setScroll = (scrollTop, scrollHeight, clientHeight) => {
        Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: scrollTop });
        Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollHeight });
        Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: clientHeight });
        document.dispatchEvent(new docWindow.Event('scroll'));
    };
    return {
        collector, document, docWindow, loc, hist, nav, win, timers, calls, transport,
        advance: (ms) => { clock += ms; },
        setClock: (v) => { clock = v; },
        clock: () => clock,
        setVisibility, setScroll, allEvents,
    };
}

check('pure helpers: paths, hosts, props, opt-out, OpenVibe hosts, CLS windows and INP percentile', () => {
    assert.strictEqual(OVA.sanitizePath('/a/b?x=1#y'), '/a/b');
    assert.strictEqual(OVA.sanitizePath('//evil.example/x'), '/evil.example/x');
    assert.strictEqual(OVA.sanitizePath('not/a/path'), '/not/a/path');
    assert.strictEqual(OVA.sanitizePath('/a b\u0000c'), '/abc');
    assert.strictEqual(OVA.sanitizeHost('WWW.OpenVibe.Live.'), 'openvibe.live');
    assert.strictEqual(OVA.sanitizeHost('not a host'), '');
    const props = OVA.sanitizeProps({ ok: 1, flag: true, none: null, str: ' a\n b ', nested: { x: 1 }, 'bad key': 1, empty: '   ', long: 'x'.repeat(300) });
    assert.deepStrictEqual(Object.keys(props), ['ok', 'flag', 'none', 'str', 'long']);
    assert.deepStrictEqual([props.ok, props.flag, props.none, props.str, props.long.length], [1, true, null, 'a b', 160]);
    assert.strictEqual(OVA.isOptedOut({ doNotTrack: '1' }), true);
    assert.strictEqual(OVA.isOptedOut({ globalPrivacyControl: true }), true);
    assert.strictEqual(OVA.isOptedOut({ doNotTrack: '0' }), false);
    assert.strictEqual(OVA.isOptedOut(null), false);
    assert.strictEqual(OVA.isOpenVibeHost('openvibe.chat'), true);
    assert.strictEqual(OVA.isOpenVibeHost('maps.openvibe.tools'), true);
    assert.strictEqual(OVA.isOpenVibeHost('notopenvibe.example'), false);
    assert.strictEqual(OVA.clsOf([{ t: 1000, v: 0.1 }, { t: 1400, v: 0.05 }, { t: 3000, v: 0.2 }]), 0.2);
    assert.strictEqual(OVA.clsOf([{ t: 0, v: 0.1 }, { t: 500, v: 0.15 }, { t: 1000, v: 0.2 }]), 0.45);
    assert.strictEqual(OVA.clsOf([]), null);
    assert.strictEqual(OVA.inpOf(new Map([['1', 80], ['2', 200], ['3', 60]])), 200);
    assert.strictEqual(OVA.inpOf(new Map()), null);
    assert.ok(isBrowserFile('ov-analytics.js'), 'the collector is served from /shared');
});

check('opt-out and missing transport/endpoint leave collection off and never call the network', () => {
    const off = setup({ options: { navigator: { doNotTrack: '1' } } });
    assert.strictEqual(off.collector.enabled, false);
    off.collector.start();
    assert.strictEqual(off.win.count('pagehide'), 0, 'no listeners are attached while opted out');
    assert.strictEqual(off.collector.track('custom.event', { a: 1 }), false);
    assert.strictEqual(off.collector.pending(), 0);
    const gpc = setup({ options: { navigator: { globalPrivacyControl: true } } });
    assert.strictEqual(gpc.collector.enabled, false);
    const none = setup({ options: { transport: null } });
    assert.strictEqual(none.collector.enabled, false, 'an endpoint or transport is required');
    assert.strictEqual(none.collector.start().track('custom.event', { a: 1 }), false);
    assert.strictEqual(none.calls.length, 0);
    const insecure = OVA.create({ site: 'openvibe.live', endpoint: 'https://openvibe.network/api/v1/analytics/collect', location: { protocol: 'http:', hostname: 'openvibe.live', pathname: '/', href: 'http://openvibe.live/' }, transport: undefined });
    assert.strictEqual(insecure.enabled, false, 'http pages do not send');
});

check('SPA route changes: pushState, popstate and ov:boost:load emit page.view with the old route leave, no duplicates', () => {
    const s = setup();
    s.collector.start();
    assert.strictEqual(s.collector.track('custom.start', {}), true);
    s.timers.fire();
    assert.strictEqual(s.allEvents().filter((e) => e.event === 'page.view').length, 0, 'the initial page load is the server request, not a browser page.view');
    s.calls.length = 0;
    s.hist.pushState({}, '', '/next?token=secret#frag');
    s.timers.fire();
    const evs = s.allEvents();
    assert.deepStrictEqual(evs.map((e) => [e.event, e.route]), [['page.leave', '/start'], ['page.view', '/next']]);
    assert.deepStrictEqual(evs[1].props, { from: '/start', spa: true, trigger: 'push' });
    assert.ok(!JSON.stringify(evs).includes('secret'), 'no query token or fragment leaves the page');
    s.calls.length = 0;
    s.hist.replaceState({}, '', '/next#only-hash');
    s.timers.fire();
    assert.strictEqual(s.calls.length, 0, 'replaceState on the same path is not a route change');
    s.loc.pathname = '/back'; s.loc.href = 'https://openvibe.live/back';
    s.win.emit('popstate', {});
    s.timers.fire();
    assert.deepStrictEqual(s.allEvents().map((e) => [e.event, e.route]), [['page.leave', '/next'], ['page.view', '/back']]);
    assert.strictEqual(s.allEvents()[1].props.trigger, 'pop');
    s.calls.length = 0;
    s.loc.pathname = '/boost'; s.loc.href = 'https://openvibe.live/boost';
    s.document.dispatchEvent(new s.docWindow.Event('ov:boost:load'));
    s.timers.fire();
    assert.strictEqual(s.allEvents().filter((e) => e.event === 'page.view')[0].props.trigger, 'boost');
    assert.strictEqual(s.collector.track('bad name!', {}), false);
});

check('active time on page and maximum scroll depth are sent on hidden, once per view', () => {
    const s = setup();
    s.collector.start();
    s.advance(4000);
    s.setScroll(600, 2000, 1000); // 60%
    s.advance(1000);
    s.setVisibility('hidden');
    assert.strictEqual(s.calls.length, 1);
    assert.strictEqual(s.calls[0].meta.beacon, true, 'hiding flushes with the beacon');
    const leave = s.allEvents()[0];
    assert.strictEqual(leave.event, 'page.leave');
    assert.strictEqual(leave.route, '/start');
    assert.deepStrictEqual(leave.props, { duration_ms: 5000, scroll_pct: 60, reason: 'hidden' });
    s.calls.length = 0;
    s.setVisibility('visible');
    s.advance(2000);
    s.setVisibility('hidden');
    s.win.emit('pagehide', {});
    s.timers.fire();
    assert.strictEqual(s.allEvents().filter((e) => e.event === 'page.leave').length, 0, 'one view, one page.leave: hiding again or unloading adds none');
    s.setVisibility('visible');
    s.hist.pushState({}, '', '/after');
    s.advance(3000);
    s.setVisibility('hidden');
    s.timers.fire();
    assert.deepStrictEqual(s.allEvents().map((e) => [e.event, e.route]), [['page.view', '/after'], ['page.leave', '/after']],
        'the next view gets its own page.leave, and the left view none');
    assert.strictEqual(s.allEvents()[1].props.duration_ms, 3000, 'hidden time is not counted');
    // A short non-scrollable page counts as fully scrolled.
    const s2 = setup();
    s2.collector.start();
    s2.setScroll(0, 800, 800);
    s2.win.emit('pagehide', {});
    assert.strictEqual(s2.allEvents()[0].props.scroll_pct, 100);
});

check('Web Vitals: LCP, INP (98th percentile per interaction) and CLS (largest session window) ride page.vitals', () => {
    const observers = new Map();
    const instances = [];
    class FakePO {
        constructor(cb) { this.cb = cb; this.type = null; instances.push(this); }
        observe(opts) { this.type = opts.type; observers.set(opts.type, this); }
        disconnect() { this.disconnected = true; }
    }
    const trigger = (type, entries) => { const po = observers.get(type); assert.ok(po, `observes ${type}`); po.cb({ getEntries: () => entries }); };
    const s = setup({ options: { PerformanceObserver: FakePO } });
    s.collector.start();
    assert.deepStrictEqual([...observers.keys()].sort(), ['event', 'largest-contentful-paint', 'layout-shift']);
    trigger('largest-contentful-paint', [{ startTime: 1200 }, { startTime: 1500 }]);
    trigger('layout-shift', [
        { startTime: 1000, value: 0.1 }, { startTime: 1400, value: 0.05 },
        { startTime: 3000, value: 0.2 }, { startTime: 3100, value: 0.3, hadRecentInput: true },
    ]);
    trigger('event', [
        { startTime: 1000, duration: 80, interactionId: 1 }, { startTime: 1100, duration: 120, interactionId: 1 },
        { startTime: 1200, duration: 200, interactionId: 2 }, { startTime: 1300, duration: 60, interactionId: 3 },
        { startTime: 1400, duration: 500, interactionId: 0 }, // not an interaction
    ]);
    s.win.emit('pagehide', {});
    const evs = s.allEvents();
    assert.deepStrictEqual(evs.map((e) => e.event), ['page.leave', 'page.vitals']);
    const vitals = evs[1];
    assert.strictEqual(vitals.route, '/start');
    assert.deepStrictEqual(vitals.props, { lcp_ms: 1500, inp_ms: 200, cls: 0.2 });
    const s2 = setup({ options: { PerformanceObserver: FakePO } });
    s2.collector.start();
    s2.win.emit('pagehide', {});
    assert.deepStrictEqual(s2.allEvents().map((e) => e.event), ['page.leave'], 'no observations, no empty vitals event');
});

check('JS errors and unhandled rejections: sanitized, deduped and capped per route', () => {
    const s = setup();
    s.collector.start();
    s.win.emit('error', { message: 'Uncaught TypeError: bad', filename: 'https://openvibe.live/js/app.js?v=2#x', lineno: 12, colno: 3 });
    s.advance(1000);
    s.win.emit('error', { message: 'Uncaught TypeError: bad', filename: 'https://openvibe.live/js/app.js?v=3', lineno: 12, colno: 3 });
    s.win.emit('error', { message: 'x'.repeat(300), filename: '/local.js', lineno: 1, colno: 2 });
    s.win.emit('unhandledrejection', { reason: new Error('rejected thing') });
    s.win.emit('unhandledrejection', { reason: 'plain reason' });
    s.timers.fire();
    const errs = s.allEvents().filter((e) => e.event === 'error.js');
    assert.strictEqual(errs.length, 4, 'the duplicate error is dropped');
    assert.deepStrictEqual(errs[0].props, { kind: 'error', message: 'Uncaught TypeError: bad', source: '/js/app.js', line: 12, column: 3 });
    assert.strictEqual(errs[1].props.message.length, 160);
    assert.strictEqual(errs[1].props.source, '/local.js');
    assert.deepStrictEqual(errs[2].props, { kind: 'unhandledrejection', message: 'rejected thing' });
    assert.deepStrictEqual(errs[3].props, { kind: 'unhandledrejection', message: 'plain reason' });
    const s2 = setup();
    s2.collector.start();
    for (let i = 0; i < 15; i++) s2.win.emit('error', { message: `err ${i}`, filename: '/a.js', lineno: i, colno: 1 });
    s2.timers.fire();
    assert.strictEqual(s2.allEvents().filter((e) => e.event === 'error.js').length, 10, 'ten errors per route at most');
    assert.ok(s2.collector.stats().dropped >= 5);
    s2.win.emit('error', null);
    s2.win.emit('unhandledrejection', {});
    assert.doesNotThrow(() => s2.timers.fire());

    // URLs, credentials and sensitive query values embedded in error text never reach the transport.
    const s3 = setup();
    s3.collector.start();
    s3.win.emit('error', { message: 'Fetch failed for https://user:pass@openvibe.chat/api/x?token=secret123 and /rel?a=1&api_key=topsecret#frag', filename: '/app.js', lineno: 1, colno: 1 });
    s3.win.emit('unhandledrejection', { reason: new Error('rejected https://openvibe.network/api/v1/x?access_token=abc and token=plainsecret') });
    s3.win.emit('error', { message: 'plain token=anothersecret failed', filename: '/a.js', lineno: 2, colno: 1 });
    s3.timers.fire();
    const safeErrs = s3.allEvents().filter((e) => e.event === 'error.js');
    assert.strictEqual(safeErrs.length, 3);
    assert.strictEqual(safeErrs[0].props.message, 'Fetch failed for /api/x and /rel');
    assert.strictEqual(safeErrs[1].props.message, 'rejected /api/v1/x and token=[redacted]');
    assert.strictEqual(safeErrs[2].props.message, 'plain token=[redacted] failed');
    const wire = JSON.stringify(s3.calls);
    for (const bad of ['secret123', 'topsecret', 'plainsecret', 'anothersecret', 'user:pass', '?token', 'a=1', '#frag']) assert.ok(!wire.includes(bad), `leaked ${bad}`);
});

check('one view counts one page.leave: hidden then pagehide, or hidden, visible and hidden again', () => {
    const s = setup();
    s.collector.start();
    s.advance(1000);
    s.setVisibility('hidden');
    s.win.emit('pagehide', {});
    s.timers.fire();
    assert.deepStrictEqual(s.allEvents().map((e) => e.event), ['page.leave']);
    assert.strictEqual(s.allEvents()[0].props.reason, 'hidden');
    const t = setup();
    t.collector.start();
    t.setVisibility('hidden');
    t.setVisibility('visible');
    t.setVisibility('hidden');
    t.hist.pushState({}, '', '/next');
    t.timers.fire();
    assert.deepStrictEqual(t.allEvents().map((e) => [e.event, e.route]), [['page.leave', '/start'], ['page.view', '/next']]);
});

check('paths leave the page as route templates: no user name, email or token in route, from, to_path or an error', () => {
    const html = '<!doctype html><html><body><a id="u" href="https://openvibe.chat/@alex?x=1">u</a><a id="v" href="https://openvibe.network/verify/alex%40example.com">v</a><a id="r" href="https://openvibe.network/reset/Zk9aQ3xV7pLmT2bR">r</a></body></html>';
    const s = setup({ html });
    s.loc.pathname = '/@alex'; s.loc.href = 'https://openvibe.live/@alex';
    s.collector.start();
    s.collector.track('custom.here', {});
    s.hist.pushState({}, '', '/verify/alex%40example.com');
    s.hist.pushState({}, '', '/reset/Zk9aQ3xV7pLmT2bR');
    s.hist.pushState({}, '', '/u/alex/settings');
    for (const id of ['u', 'v', 'r']) s.document.getElementById(id).dispatchEvent(new s.docWindow.Event('click', { bubbles: true }));
    s.win.emit('error', { message: 'boom', filename: 'https://openvibe.live/@alex/app.js', lineno: 1, colno: 1 });
    s.timers.fire();
    const evs = s.allEvents();
    assert.strictEqual(evs[0].route, '/@:user');
    const views = evs.filter((e) => e.event === 'page.view').map((e) => [e.props.from, e.route]);
    assert.deepStrictEqual(views, [['/@:user', '/verify/:param'], ['/verify/:param', '/reset/:param'], ['/reset/:param', '/u/:param/settings']]);
    const clicks = evs.filter((e) => e.event === 'click.cross_site').map((e) => e.props.to_path);
    assert.deepStrictEqual(clicks, ['/@:user', '/verify/:param', '/reset/:param']);
    assert.strictEqual(evs.find((e) => e.event === 'error.js').props.source, '/@:user/:param');
    const wire = JSON.stringify(s.calls);
    for (const bad of ['alex', 'example.com', '%40', 'Zk9aQ3xV7pLmT2bR']) assert.ok(!wire.includes(bad), `leaked ${bad}`);
});

check('routeTemplate is the server normalisePath: the same answer for every case', () => {
    const privacy = require('../analytics/privacy');
    const cases = [
        '', '/', '/vods', '/vod/8a7c2f10-1b2c-4d5e-8f90-123456789abc?t=30', '/api/vods/123/comments?page=2&token=abc',
        '/@JapaneseOldGuy', '/@alex/main-stage?stream=77', '/p/k3yF00bar', '/recap/some-words', '/u/alex/settings',
        '/api/users/alex', '/watch/dQw4w9WgXcQ', '/files/3f786850e387550fdab836ed7e6dc881de23001b',
        '/api/things/usr_01J8ZQ4K7M2N3P4Q5R6S7T8V9W', '/x/01J8ZQ4K7M2N3P4Q5R6S7T8V9W', '/verify/alex%40example.com',
        '/share/alex@example.com/x', '/maps/@40.7128,-74.0060,12z', '/dashboard/settings', '/wp-login.php',
        '/stream-2024-09-23-highlights', '/hello world', '/hello%20world', 'https://openvibe.live/@alex?x=1#y',
        '/one/two/three/four/five/six/seven/eight/nine', '/api/info?url=https://youtube.com/watch?v=abc',
        '/reset/Zk9aQ3xV7pLmT2bR', '/a\\b', '/bad%E0%A4%A', '/x\u0000y', '/api/vods/:id/comments', '/@:user/:param',
        '/' + Array.from({ length: 8 }, (_, i) => 'abcdefghijklmnopqrstuvwxyzabcd' + 'xy'[i % 2]).join('/'),
    ];
    for (const raw of cases) assert.strictEqual(OVA.routeTemplate(raw), privacy.normalisePath(raw), JSON.stringify(raw));
    const src = require('fs').readFileSync(require.resolve('../ov-analytics.js'), 'utf8');
    const words = src.match(/const PARAM_PREFIXES = new Set\(\[([\s\S]*?)\]\)/)[1].match(/'([^']+)'/g).map((w) => w.slice(1, -1));
    assert.deepStrictEqual(words, privacy.DEFAULT_PARAM_PREFIXES, 'the same parameter words as the server');
});

check('error messages: email addresses and user paths are redacted', () => {
    assert.strictEqual(OVA.redactText('no user alex@x.com'), 'no user [email]');
    assert.strictEqual(OVA.redactText('mailto:Alex.Smith+tag@mail.example.org failed'), 'mailto:[email] failed');
    assert.strictEqual(OVA.redactText('GET /@alex/settings 404'), 'GET /@:user/:param 404');
    assert.strictEqual(OVA.redactText('load (/verify/alex%40example.com) at https://openvibe.live/reset/Zk9aQ3xV7pLmT2bR?x=1'), 'load (/verify/:param) at /reset/:param');
    // Separators and delimiters before a bare path, and non-equals secret forms, must redact too.
    const redactedCases = [
        ['url=/@alex/settings', 'url=/@:user/:param'],
        ['url=/verify/<token>', 'url=/verify/:param'],
        ['path:/@alex/settings', 'path:/@:user/:param'],
        ['`/@alex/settings`', '`/@:user/:param`'],
        ['[/@alex/settings]', '[/@:user/:param]'],
        ['a;/@alex/settings,b->/verify/alex%40example.com', 'a;/@:user/:param,b->/verify/:param'],
        ['password: hunter2', 'password: [redacted]'],
        ['token <abc123>', 'token [redacted]'],
        ['Authorization=Bearer abc123', 'Authorization=[redacted]'],
        ['api_key: topsecret', 'api_key: [redacted]'],
    ];
    for (const [input, expected] of redactedCases) {
        const out = OVA.redactText(input);
        assert.strictEqual(out, expected, `${input} -> ${out}`);
        for (const secret of ['alex', 'hunter2', 'abc123', 'topsecret', 'example.com']) assert.ok(!out.includes(secret), `${input} leaked ${secret}`);
    }
    const s = setup();
    s.collector.start();
    s.win.emit('unhandledrejection', { reason: new Error('no user alex@x.com at /@alex') });
    s.timers.fire();
    const wire = JSON.stringify(s.calls);
    assert.ok(wire.includes('no user [email] at /@:user'), wire);
    assert.ok(!wire.includes('alex'), wire);
});

check('localhost and 127.0.0.1 collect in local development when an endpoint is configured', () => {
    for (const hostname of ['localhost', '127.0.0.1']) {
        const c = OVA.create({
            endpoint: 'http://localhost:3000/collect', location: { protocol: 'http:', hostname, pathname: '/', href: `http://${hostname}:3000/` },
            navigator: {}, fetch: () => Promise.resolve({ ok: true }),
        });
        assert.strictEqual(c.site, hostname);
        assert.strictEqual(c.enabled, true, hostname);
    }
    assert.strictEqual(OVA.sanitizeHost('localhost.'), 'localhost');
    assert.strictEqual(OVA.sanitizeHost('localhostx'), '');
});

check('the usage notes say the endpoint origin belongs in CSP connect-src, which openvibe-shared/csp already allows for Network', () => {
    const src = require('fs').readFileSync(require.resolve('../ov-analytics.js'), 'utf8');
    const header = src.slice(0, src.indexOf('*/'));
    assert.match(header, /connect-src/);
    const endpoint = header.match(/endpoint: '([^']+)'/)[1];
    const csp = require('../csp');
    assert.ok(csp.connectSources().split(' ').includes(new URL(endpoint).origin), 'the documented endpoint passes the shared CSP');
});

check('cross-site clicks: another OpenVibe host flushes immediately without the query; own-site and web links are ignored', () => {
    const s = setup();
    s.collector.start();
    s.document.getElementById('inner').dispatchEvent(new s.docWindow.Event('click', { bubbles: true }));
    assert.strictEqual(s.calls.length, 1);
    assert.strictEqual(s.calls[0].meta.beacon, true);
    const ev = s.calls[0].payload.events[0];
    assert.strictEqual(ev.event, 'click.cross_site');
    assert.strictEqual(ev.route, '/start');
    assert.deepStrictEqual(ev.props, { to_host: 'openvibe.chat', to_path: '/c/:param' }, 'a room name is a parameter');
    assert.ok(!JSON.stringify(s.calls).includes('secret'));
    s.calls.length = 0;
    s.document.getElementById('self').dispatchEvent(new s.docWindow.Event('click', { bubbles: true }));
    s.document.getElementById('ext').dispatchEvent(new s.docWindow.Event('click', { bubbles: true }));
    assert.strictEqual(s.calls.length, 0, 'same-site and external links are not cross-site journeys');
});

checkAsync('batching, prop bounds, beacon fallback to fetch keepalive and failed delivery retry', async () => {
    const batches = [];
    const s = setup({ options: { transport: (payload) => { batches.push(payload); return true; } } });
    s.collector.start();
    assert.strictEqual(s.collector.track('custom.event', { ok: 1, flag: true, str: 'x'.repeat(300), nested: { x: 1 }, 'bad key': 1 }), true);
    for (let i = 1; i < 25; i++) s.collector.track('custom.event', { n: i });
    assert.strictEqual(s.collector.pending(), 25);
    assert.strictEqual(s.collector.stats().queued, 25);
    assert.ok(s.timers.pending() === 1, 'one flush timer scheduled');
    s.timers.fire();
    await Promise.resolve();
    assert.deepStrictEqual(batches.map((b) => b.events.length), [20, 5]);
    const first = batches[0].events[0].props;
    assert.deepStrictEqual(first, { ok: 1, flag: true, str: 'x'.repeat(160) });
    assert.strictEqual(s.collector.stats().sent, 25);
    assert.strictEqual(s.collector.pending(), 0);

    // A track property that carries a URL or a secret is redacted before transport too.
    assert.strictEqual(s.collector.track('custom.event', { url: 'https://openvibe.live/@alex/settings', token: 'plain-secret' }), true);
    s.timers.fire();
    const tracked = batches[batches.length - 1].events[0].props;
    assert.deepStrictEqual(tracked, { url: '/@:user/:param', token: '[redacted]' });

    // Endpoint path: sendBeacon is preferred with a text/plain JSON body; false falls back to fetch keepalive.
    const beaconCalls = [];
    const fetchCalls = [];
    let beaconOk = false;
    const e = OVA.create({
        document: s.document, window: s.win, navigator: s.nav, location: s.loc, history: null, performance: { now: () => 0 },
        now: () => 5000, setTimeout: s.timers.setTimeout.bind(s.timers), clearTimeout: s.timers.clearTimeout.bind(s.timers),
        endpoint: 'https://openvibe.network/api/v1/analytics/collect',
        sendBeacon: (url, blob) => { beaconCalls.push({ url, blob }); return beaconOk; },
        fetch: (url, init) => { fetchCalls.push({ url, init }); return Promise.resolve({ ok: true }); },
    });
    e.start();
    e.track('custom.beacon', { a: 1 });
    await e.flush({ beacon: true });
    assert.strictEqual(beaconCalls.length, 1);
    assert.strictEqual(beaconCalls[0].url, 'https://openvibe.network/api/v1/analytics/collect');
    assert.strictEqual(beaconCalls[0].blob.type, 'text/plain;charset=utf-8');
    assert.deepStrictEqual(JSON.parse(await beaconCalls[0].blob.text()).events[0].props, { a: 1 });
    assert.strictEqual(fetchCalls.length, 1, 'sendBeacon false falls back to fetch');
    assert.deepStrictEqual([fetchCalls[0].init.method, fetchCalls[0].init.credentials, fetchCalls[0].init.keepalive, fetchCalls[0].init.headers['Content-Type']],
        ['POST', 'omit', true, 'text/plain;charset=UTF-8']);
    assert.deepStrictEqual(JSON.parse(fetchCalls[0].init.body).events[0].props, { a: 1 });
    beaconOk = true;
    e.track('custom.beacon', { a: 2 });
    await e.flush({ beacon: true });
    assert.strictEqual(beaconCalls.length, 2);
    assert.strictEqual(fetchCalls.length, 1, 'a successful beacon does not fetch');

    // Failed delivery keeps the events for a retry; a stopped collector removes its listeners and restores history.
    let fail = true;
    const r = setup({ options: { transport: () => { if (fail) return false; return true; } } });
    r.collector.start();
    r.collector.track('custom.retry', { a: 1 });
    assert.strictEqual(await r.collector.flush(), false);
    assert.strictEqual(r.collector.pending(), 1);
    assert.strictEqual(r.collector.stats().failed, 1);
    fail = false;
    assert.strictEqual(await r.collector.flush(), true);
    assert.strictEqual(r.collector.pending(), 0);
    assert.strictEqual(r.collector.stats().sent, 1);
    assert.ok(r.win.count('pagehide') > 0);
    const wrappedPush = r.hist.pushState;
    r.collector.stop();
    assert.strictEqual(r.win.count('pagehide'), 0);
    assert.notStrictEqual(r.hist.pushState, wrappedPush, 'history methods are restored');
    // GPC turned on later refuses new events and drops queued ones instead of sending them.
    const g = setup();
    g.collector.start();
    g.collector.track('custom.queued', {});
    g.nav.globalPrivacyControl = true;
    assert.strictEqual(g.collector.track('custom.after', {}), false);
    await g.collector.flush();
    assert.strictEqual(g.calls.length, 0);
    assert.strictEqual(g.collector.pending(), 0);
    assert.ok(g.collector.stats().dropped >= 1);
}).then(() => {
    if (failures) process.exit(1);
    console.log('ov-analytics: all passed');
});
