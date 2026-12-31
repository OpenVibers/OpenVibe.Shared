'use strict';
// Data (plan 215) on the paths that fetch pages and scripts ahead: the person's Data choice (html[data-ov-data]) is
// read at each decision. Saver holds a fetch ahead as the browser's Save-Data does; Full lifts Save-Data (a 2G link
// still waits); Auto follows the browser. boost.js and navbar.js here (prefetchHere and warmMenuLater); soft.js and
// web-runtime.js in their own tests (soft.test.js, web-runtime.test.js).
//   node test/data-saver-prefetch.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

// ── boost.js: prefetch on intent ─────────────────────────────────────────────────────────────
const BOOST = fs.readFileSync(path.join(__dirname, '..', 'boost.js'), 'utf8');
const PAGE = '<!doctype html><html lang="en"><head><title>Home</title><meta name="ov-boost" content="site@r1"></head>'
    + '<body><main id="main"><a id="next" href="/next">Next</a></main></body></html>';

function boost(mark, connection) {
    const { window, document } = parseHTML(PAGE);
    if (mark) document.documentElement.setAttribute('data-ov-data', mark);
    const asked = [];
    const loc = new URL('https://site.test/');
    const root = {
        document, DOMParser: window.DOMParser, CustomEvent: window.CustomEvent,
        location: { get href() { return loc.href; }, get pathname() { return loc.pathname; }, get search() { return loc.search; }, get origin() { return loc.origin; }, get hash() { return loc.hash; }, assign() {}, reload() {} },
        history: { state: null, replaceState() {}, pushState() {} },
        fetch: (url) => { asked.push(url); return new Promise(() => {}); },
        setTimeout: () => 0, clearTimeout() {}, scrollTo() {}, scrollY: 0, addEventListener() {}, removeEventListener() {},
        navigator: connection ? { connection } : {},
    };
    new Function('window', 'globalThis', 'document', BOOST)(root, root, document);
    const c = root.OVBoost.start({ main: '#main' });
    const hover = () => document.getElementById('next').dispatchEvent(new window.Event('mouseover', { bubbles: true }));
    return { asked, c, hover, document };
}
{
    const fetched = (mark, connection) => { const b = boost(mark, connection); b.hover(); return b.asked.length; };
    assert.strictEqual(fetched('', { effectiveType: '4g' }), 1, 'Auto on a fast link: the hovered page is fetched ahead');
    assert.strictEqual(fetched('', { saveData: true }), 0, 'Auto under Save-Data: nothing ahead');
    assert.strictEqual(fetched('saver', { effectiveType: '4g' }), 0, 'Saver: nothing ahead on a fast link');
    assert.strictEqual(fetched('saver', null), 0, 'Saver: nothing ahead where the browser tells nothing');
    assert.strictEqual(fetched('full', { saveData: true, effectiveType: '4g' }), 1, 'Full lifts Save-Data');
    assert.strictEqual(fetched('full', { effectiveType: '2g' }), 0, 'Full: a 2G link still waits');
    // A pick on an open page counts at the next hover.
    const b = boost('', { effectiveType: '4g' });
    b.document.documentElement.setAttribute('data-ov-data', 'saver');
    b.hover();
    assert.strictEqual(b.asked.length, 0, 'Saver picked after the page opened: the next hover fetches nothing');
}

// ── navbar.js: prefetchHere (a link under the pointer) and warmMenuLater (the menu's script at idle) ────────────────
const NAVBAR_PATH = path.join(__dirname, '..', 'navbar.js');
function stubElement(tag) {
    const el = {
        tag, style: { setProperty() {} }, textContent: '', className: '', id: '', innerHTML: '', dataset: {}, attrs: {}, children: [], removed: false,
        classes: new Set(),
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, hasAttribute(k) { return k in this.attrs; },
        appendChild(c) { this.children.push(c); return c; }, prepend(c) { this.children.unshift(c); }, remove() { this.removed = true; }, addEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
    };
    el.classList = { add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c), toggle() {}, contains: (c) => el.classes.has(c) };
    return el;
}
function navbar(mark, connection, { rules = false } = {}) {
    global.location = { hostname: 'openvibe.chat', href: 'https://openvibe.chat/', pathname: '/', search: '', protocol: 'https:', origin: 'https://openvibe.chat' };
    global.window = { location: global.location, isSecureContext: true, addEventListener() {} };
    Object.defineProperty(global, 'navigator', { value: connection ? { userAgent: 'test', connection } : { userAgent: 'test' }, configurable: true });
    const head = stubElement('head');
    const html = stubElement('html');
    if (mark) html.setAttribute('data-ov-data', mark);
    const listeners = {};
    global.document = {
        cookie: '', head, body: stubElement('body'), documentElement: html, title: 'T', readyState: 'complete',
        getElementById: () => null, createElement: (tag) => stubElement(tag),
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener() {}, dispatchEvent() {},
    };
    global.HTMLScriptElement = { supports: () => rules };
    // The bar's watch on html[data-ov-data]: held here, run by the test after it changes the attribute.
    const watchers = [];
    global.MutationObserver = class { constructor(f) { this.f = f; } observe(target, o) { if (target === html && o.attributeFilter.includes('data-ov-data')) watchers.push(this.f); } };
    global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
    global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete global.__ovWarm;
    // The bar's timers and idle callbacks are held, not run: the test moves the clock on by calling them.
    const timers = [], idle = [];
    const realSetTimeout = global.setTimeout;
    global.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
    global.requestIdleCallback = (f) => { idle.push(f); return idle.length; };
    delete require.cache[require.resolve(NAVBAR_PATH)];
    try { require(NAVBAR_PATH).init({ service: 'chat', links: [{ label: 'Vibe', href: '/vibe' }] }); } finally { global.setTimeout = realSetTimeout; }
    const link = (href) => { const a = stubElement('a'); a.href = 'https://openvibe.chat' + href; a.target = ''; a.rel = ''; a.closest = () => a; return a; };
    const pointAt = (href) => { for (const fn of listeners.pointerover || []) fn({ target: link(href) }); };
    const prefetched = (as) => head.children.filter((c) => c.tag === 'link' && c.rel === 'prefetch' && c.as === as).map((c) => c.href);
    // warmMenuLater is the bar's 3 s timer; it asks for an idle moment, and the idle moment warms the menu.
    const settle = () => { for (const t of timers.filter((x) => x.ms === 3000)) t.f(); while (idle.length) idle.shift()(); };
    const pick = (mark) => { html.setAttribute('data-ov-data', mark); for (const f of watchers) f([]); };
    const speculation = () => head.children.filter((c) => c.tag === 'script' && c.type === 'speculationrules' && !c.removed);
    return { html, pointAt, prefetched, settle, idle, timers, pick, speculation };
}
{
    const here = (mark, connection) => { const n = navbar(mark, connection); n.pointAt('/two'); return n.prefetched('document').length; };
    assert.strictEqual(here('', { effectiveType: '4g' }), 1, 'Auto on a fast link: the page under the pointer is fetched ahead');
    assert.strictEqual(here('', { saveData: true }), 0, 'Auto under Save-Data: nothing ahead');
    assert.strictEqual(here('saver', { effectiveType: '4g' }), 0, 'Saver: nothing ahead on a fast link');
    assert.strictEqual(here('saver', null), 0, 'Saver: nothing ahead where the browser tells nothing');
    assert.strictEqual(here('full', { saveData: true, effectiveType: '4g' }), 1, 'Full lifts Save-Data');
    assert.strictEqual(here('full', { effectiveType: '2g' }), 0, 'Full: a 2G link still waits');
}
{
    const menu = (mark, connection) => { const n = navbar(mark, connection); n.settle(); return n.prefetched('script').filter((h) => /search\.js/.test(h)).length; };
    assert.strictEqual(menu('', { effectiveType: '4g' }), 1, 'Auto on a fast link: the menu is warmed at idle');
    assert.strictEqual(menu('', { saveData: true }), 0, 'Auto under Save-Data: the menu waits for a press');
    assert.strictEqual(menu('saver', { effectiveType: '4g' }), 0, 'Saver: the menu waits for a press');
    assert.strictEqual(menu('saver', null), 0, 'Saver: where the browser tells nothing too');
    assert.strictEqual(menu('full', { saveData: true, effectiveType: '4g' }), 1, 'Full lifts Save-Data');
    assert.strictEqual(menu('full', { effectiveType: '2g' }), 0, 'Full: a 2G link still waits');
    // Saver picked while the warm-up waits for an idle moment: the idle moment fetches nothing.
    const n = navbar('', { effectiveType: '4g' });
    for (const t of n.timers.filter((x) => x.ms === 3000)) t.f();
    assert.ok(n.idle.length > 0, 'the warm-up waits for an idle moment');
    n.html.setAttribute('data-ov-data', 'saver');
    while (n.idle.length) n.idle.shift()();
    assert.strictEqual(n.prefetched('script').filter((h) => /search\.js/.test(h)).length, 0, 'Saver picked while it waited: nothing warmed');
}

{   // navbar.js hookMoves: the speculation rules (prefetch and prerender of same-site pages) where the browser has them.
    const rulesIn = (mark, connection) => navbar(mark, connection, { rules: true }).speculation().length;
    assert.strictEqual(rulesIn('', { effectiveType: '4g' }), 1, 'Auto on a fast link: the rules are in the page');
    assert.strictEqual(rulesIn('', null), 1, 'Auto where the browser tells nothing: the rules are in the page');
    assert.strictEqual(rulesIn('', { saveData: true }), 0, 'Auto under Save-Data: no rules');
    assert.strictEqual(rulesIn('saver', { effectiveType: '4g' }), 0, 'Saver: no rules on a fast link');
    assert.strictEqual(rulesIn('saver', null), 0, 'Saver: no rules where the browser tells nothing');
    assert.strictEqual(rulesIn('full', { saveData: true, effectiveType: '4g' }), 1, 'Full lifts Save-Data');
    assert.strictEqual(rulesIn('full', { effectiveType: '2g' }), 0, 'Full: a 2G link still gets no rules');
    // A pick on an open page: Saver takes the rules away at once, Full puts them back, once.
    const n = navbar('', { effectiveType: '4g' }, { rules: true });
    const first = n.speculation()[0];
    assert.ok(first, 'the rules are in the page');
    n.pick('saver');
    assert.strictEqual(first.removed, true, 'Saver picked on an open page: the rules leave the page');
    assert.strictEqual(n.speculation().length, 0, 'nothing is fetched or prerendered ahead');
    n.pick('full');
    assert.strictEqual(n.speculation().length, 1, 'Full picked: the rules come back');
    n.pick('auto');
    assert.strictEqual(n.speculation().length, 1, 'another pick does not add a second rule set');
    // Saver picked before the bar started: Auto later puts the rules in.
    const s = navbar('saver', { effectiveType: '4g' }, { rules: true });
    assert.strictEqual(s.speculation().length, 0, 'Saver at start: no rules');
    s.pick('auto');
    assert.strictEqual(s.speculation().length, 1, 'Auto picked later: the rules are in');
}

console.log('data-saver-prefetch: ok');
