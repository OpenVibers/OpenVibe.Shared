'use strict';
// The navbar's own speculation rule element obeys the Data preference. Inert DOM: no requests or browser speculation.
const assert = require('assert');
const path = require('path');
const NAVBAR_PATH = path.join(__dirname, '..', 'navbar.js');

function stubElement(tag) {
    const el = {
        tag, style: { setProperty() {} }, textContent: '', className: '', id: '', innerHTML: '', dataset: {}, attrs: {}, children: [], removed: false,
        classes: new Set(),
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
        appendChild(c) { this.children.push(c); return c; }, prepend(c) { this.children.unshift(c); }, remove() { this.removed = true; }, addEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
    };
    el.classList = { add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c), toggle() {}, contains: (c) => el.classes.has(c) };
    return el;
}

function load({ data = null, external = false, boosted = false, supported = true } = {}) {
    global.location = { hostname: 'openvibe.chat', href: 'https://openvibe.chat/', pathname: '/', protocol: 'https:', origin: 'https://openvibe.chat' };
    const listeners = {};
    global.window = { location: global.location, isSecureContext: true, addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); } };
    const nav = { userAgent: 'test' };
    try { Object.defineProperty(global, 'navigator', { value: nav, configurable: true }); } catch { /* */ }
    const body = stubElement('body');
    const head = stubElement('head');
    const html = stubElement('html');
    if (data) html.setAttribute('data-ov-data', data);
    const addExternal = () => { const sc = stubElement('script'); sc.type = 'speculationrules'; head.appendChild(sc); return sc; };
    if (external) addExternal();
    const rules = () => head.children.filter(c => c.tag === 'script' && c.type === 'speculationrules' && !c.removed);
    global.document = {
        cookie: '', head, body, documentElement: html, title: 'T', readyState: 'complete',
        getElementById: () => null, createElement: (tag) => stubElement(tag),
        querySelector: (sel) => sel === 'script[type="speculationrules"]' ? rules()[0] || null : sel === 'meta[name="ov-boost"]' && boosted ? {} : null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    global.HTMLScriptElement = { supports: () => supported };
    global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
    const store = {};
    global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete require.cache[require.resolve(NAVBAR_PATH)];
    const navbar = require(NAVBAR_PATH);
    const display = (choice) => {
        if (choice === null) delete html.attrs['data-ov-data']; else html.setAttribute('data-ov-data', choice);
        for (const listener of listeners['ov:display'] || []) listener({ type: 'ov:display', detail: { data: choice || 'auto' } });
    };
    return { navbar, rules, display, addExternal };
}


const setup = (fixture, opts = {}) => {
    fixture.navbar.init({ service: 'chat', links: [{ label: 'Example', href: '/example' }], ...opts });
    return fixture;
};
{
    const f = setup(load({ data: 'saver' }));
    assert.equal(f.rules().length, 0, 'Saver on first paint adds no rules');
    f.display('saver');
    assert.equal(f.rules().length, 0, 'a repeated display event in Saver adds nothing');
    f.display('full');
    assert.equal(f.rules().length, 1, 'Full restores the otherwise permitted rules');
    const first = f.rules()[0];
    f.display(null);
    assert.deepStrictEqual(f.rules(), [first], 'Auto does not duplicate the rules');
    f.display('saver');
    assert.equal(f.rules().length, 0, 'Saver chosen on the open page removes the rules');
    f.display('saver');
    assert.equal(f.rules().length, 0, 'repeated Saver remains empty');
    f.display(null);
    assert.equal(f.rules().length, 1, 'Auto restores the usual rules');
}
{
    const f = setup(load());
    assert.equal(f.rules().length, 1, 'Auto before any preference event is unchanged');
    const initial = f.rules()[0];
    f.display('full');
    assert.deepStrictEqual(f.rules(), [initial], 'Full does not redraw an already present rule element');
    f.display('saver');
    assert.equal(f.rules().length, 0, 'the initial Auto rules disappear when Saver is picked');
}
{
    const f = setup(load({ external: true }));
    const original = f.rules()[0];
    f.display('saver');
    f.display('full');
    assert.deepStrictEqual(f.rules(), [original], 'site-owned rules are never removed or duplicated by the navbar');
}
{
    const f = setup(load({ data: 'full' }));
    const own = f.rules()[0];
    const siteRule = f.addExternal();
    f.display('saver');
    assert.equal(own.removed, true, 'only the navbar-created rule is removed');
    assert.deepStrictEqual(f.rules(), [siteRule], 'a site rule added later stays in place');
    f.display('full');
    assert.deepStrictEqual(f.rules(), [siteRule], 'Full never adds a second set beside the site rule');
}
for (const [options, opts] of [[{}, { speculate: false }], [{ boosted: true }, {}], [{ supported: false }, {}]]) {
    const f = setup(load(options), opts);
    f.display('saver');
    f.display('full');
    assert.equal(f.rules().length, 0, 'site opt-out, Boost and unsupported browser remain off');
}
console.log('navbar-speculation-data-saver: first paint and live preference, owner-only removal, opposite controls');
