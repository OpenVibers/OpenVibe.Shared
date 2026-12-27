'use strict';
// OpenVibeNavbar.overlay() / overlays() load overlay.js beside the navbar. A script that fails to load, or loads without
// defining OVOverlay, must settle every waiter (the Dock's Float says so on the panel) and leave no dead tag behind,
// so the next press loads it again. Before, only 'load' was listened for and the promise never settled.
const assert = require('assert');
const path = require('path');
const NAVBAR_PATH = path.join(__dirname, '..', 'navbar.js');

function element(tag, head) {
    const listeners = new Map();
    const el = {
        tag, style: { setProperty() {} }, textContent: '', className: '', id: '', innerHTML: '', dataset: {}, attrs: {}, children: [],
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
        appendChild(c) { this.children.push(c); c.parent = this; return c; }, prepend(c) { this.children.unshift(c); c.parent = this; },
        remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
        addEventListener(type, fn, opts) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push({ fn, once: !!(opts && opts.once) }); },
        removeEventListener() {},
        fire(type) {
            for (const l of [...(listeners.get(type) || [])]) {
                if (l.once) listeners.get(type).splice(listeners.get(type).indexOf(l), 1);
                l.fn({ type, target: el });
            }
        },
        querySelector() { return null; }, querySelectorAll() { return []; },
    };
    el.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    return el;
}

function loadNavbar() {
    global.location = { hostname: 'openvibe.cam', href: 'https://openvibe.cam/', pathname: '/', search: '', hash: '', protocol: 'https:', origin: 'https://openvibe.cam' };
    global.window = { location: global.location, isSecureContext: true, addEventListener() {} };
    const head = element('head');
    global.document = {
        cookie: '', head, body: element('body'), documentElement: element('html'), title: 'T', readyState: 'complete',
        getElementById: (id) => head.children.find((c) => c.id === id) || null, createElement: (tag) => element(tag),
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    delete global.OVOverlay;
    delete require.cache[require.resolve(NAVBAR_PATH)];
    return { navbar: require(NAVBAR_PATH), head };
}
const tag = (head) => head.children.find((c) => c.id === 'ov-overlay-loader');
const outcome = (p) => p.then((v) => ({ ok: v }), (e) => ({ no: e }));
const settle = () => new Promise(setImmediate);
const DESC = { id: 'agent', src: 'https://openvibe.live/embed/agent/x', title: 'Your agent' };

(async () => {
    {   // overlay.js fails to load: both waiters settle, as a rejection, and the dead tag is gone.
        const { navbar, head } = loadNavbar();
        const card = outcome(navbar.overlay(DESC)), host = outcome(navbar.overlays());
        const sc = tag(head);
        assert.ok(sc && /overlay\.js/.test(sc.src), 'overlay.js is asked for');
        sc.fire('error');
        const [a, b] = await Promise.race([Promise.all([card, host]), settle().then(() => [null, null])]);
        assert.ok(a && a.no, 'a Float whose overlay.js failed settles (rejects), never waits for ever');
        assert.ok(b && b.no, 'overlays() settles too');
        assert.strictEqual(tag(head), undefined, 'the failed tag is removed');
        // The next press loads it again and can succeed.
        const again = outcome(navbar.overlay(DESC));
        const sc2 = tag(head);
        assert.ok(sc2 && sc2 !== sc, 'the next press asks for overlay.js again');
        global.OVOverlay = { open: (d) => ({ id: d.id }) };
        sc2.fire('load');
        assert.deepStrictEqual((await again).ok, { id: 'agent' }, 'and opens the card once it loads');
    }
    {   // overlay.js loads but defines nothing (a blocked or wrong file): a failure too, not a silent wait.
        const { navbar, head } = loadNavbar();
        const card = outcome(navbar.overlay(DESC));
        tag(head).fire('load');
        const r = await Promise.race([card, settle().then(() => null)]);
        assert.ok(r && r.no, 'a script without OVOverlay settles the Float');
        assert.strictEqual(tag(head), undefined);
    }
    {   // OVOverlay.open throws after a late load: the promise rejects instead of hanging.
        const { navbar, head } = loadNavbar();
        const card = outcome(navbar.overlay(DESC));
        global.OVOverlay = { open() { throw new Error('bad card'); } };
        tag(head).fire('load');
        const r = await Promise.race([card, settle().then(() => null)]);
        assert.ok(r && r.no && r.no.message === 'bad card', 'a card that throws while opening settles the Float');
    }
    {   // Already loaded: no tag, the card opens at once.
        const { navbar, head } = loadNavbar();
        global.OVOverlay = { open: () => null };
        assert.deepStrictEqual(await outcome(navbar.overlay(DESC)), { ok: null });
        assert.strictEqual(tag(head), undefined);
    }
    delete global.OVOverlay;
    console.log('navbar overlay loader: a failed overlay.js settles every waiter and loads again on the next press');
})().catch((e) => { console.error(e); process.exitCode = 1; });
