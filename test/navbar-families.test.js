'use strict';
// navbar.js site families (4.377.0, plan 8.1; the Link family 12-05: connect.openvibe.link's menu listed only "Connect"):
// on an address of a family, the menu lists the site's own pages first, then the family's pages on its other addresses;
// a page on this host keeps its path, one already listed is not listed twice, and a site outside any family is unchanged.
//   node test/navbar-families.test.js
const assert = require('assert');
const path = require('path');
const NAVBAR_PATH = path.join(__dirname, '..', 'navbar.js');
const APPBAR_PATH = path.join(__dirname, '..', 'appbar.js');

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

function load(pathname = '/', { preload = true } = {}) {
    global.location = { hostname: 'openvibe.chat', href: `https://openvibe.chat${pathname}`, pathname, protocol: 'https:', origin: 'https://openvibe.chat' };
    global.window = { location: global.location };
    try { Object.defineProperty(global, 'navigator', { value: { userAgent: 'test' }, configurable: true }); } catch { /* */ }
    const body = stubElement('body');
    const html = stubElement('html');
    global.document = {
        cookie: '', head: stubElement('head'), body, documentElement: html, title: 'T',
        getElementById: () => null, createElement: (tag) => stubElement(tag),
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
    const store = {};
    global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete globalThis.OpenVibeAppBar;
    delete require.cache[require.resolve(APPBAR_PATH)];
    if (preload) require(APPBAR_PATH);   // what the page has once navbar.js has fetched appbar.js
    delete require.cache[require.resolve(NAVBAR_PATH)];
    return { navbar: require(NAVBAR_PATH), body, html, head: global.document.head };
}

const { navbar } = load('/');
const fam = (host, links) => navbar.familyLinks(host, links).map((l) => `${l.label} ${l.href}`);

// Connect: its own page, then Link's pages on openvibe.link.
assert.deepStrictEqual(fam('connect.openvibe.link', [{ label: 'Connect', href: '/' }]), [
    'Connect /', 'Link https://openvibe.link/', 'Machines https://openvibe.link/machines', 'Pair a computer https://openvibe.link/pair',
    'Install Link https://openvibe.link/install',
], 'the family is listed, and Connect\'s own home is not listed twice');
// openvibe.link: its own pages, then the ones it did not list, at their paths here; Connect on its own address.
assert.deepStrictEqual(fam('openvibe.link', [{ label: 'Link', href: '/' }, { label: 'Machines', href: '/machines' }]), [
    'Link /', 'Machines /machines', 'Pair a computer /pair', 'Install Link /install', 'Shares (Connect) https://connect.openvibe.link/',
]);
// www. is the same site; a site outside any family keeps its own list exactly.
assert.strictEqual(fam('www.openvibe.link', [{ label: 'Link', href: '/' }]).length, 5);
const chat = [{ label: 'Vibe', href: '/vibe' }];
assert.deepStrictEqual(navbar.familyLinks('openvibe.chat', chat), chat);
assert.deepStrictEqual(navbar.familyLinks('connect.openvibe.link', null).length, 5, 'no links of its own: the family');
console.log('navbar-families: a Link address lists the whole Link family in its menu');
