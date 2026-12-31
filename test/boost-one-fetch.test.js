'use strict';
// boost.js asks for the next page while the transition's file (route-transition.js) comes, and uses that same answer
// after it, however long the file took. It used to ask again after the file: within 15 s the cache gave the same answer,
// but a file that took 15 s or more (a slow phone, a stalled edge) sent the page's request twice.
//   - the file comes 14 999, 15 000 and 15 001 ms after the click (a clock moved on): the page is fetched once each time,
//     and swapped in;
//   - a failed early request is not asked again: the click is a normal page load (any doubt), once.
//   node test/boost-one-fetch.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'boost.js'), 'utf8');
const PAGE = (name) => `<!doctype html><html lang="en"><head><title>${name}</title><meta name="ov-boost" content="site@r1">
<script src="/shared/boost.js"></script></head><body><main id="main"><h1>${name}</h1></main></body></html>`;

async function click(fxMs, { fail = false } = {}) {
    const { window, document } = parseHTML(PAGE('Home'));
    const clock = { now: 1_000_000 };
    const ClockDate = class extends Date { static now() { return clock.now; } };
    // As if loaded from <script src=".../shared/boost.js">: the transition's file is fetched from beside it.
    Object.defineProperty(document, 'currentScript', { configurable: true, value: { src: 'https://site.test/shared/boost.js', dataset: {} } });
    let fxScript = null;
    const append = document.head.appendChild.bind(document.head);
    document.head.appendChild = (el) => { if (/route-transition\.js/.test(el.src || el.getAttribute('src') || '')) { fxScript = el; return el; } return append(el); };
    const asked = [], assigned = [];
    const loc = new URL('https://site.test/');
    const root = {
        document, DOMParser: window.DOMParser, CustomEvent: window.CustomEvent,
        location: { get href() { return loc.href; }, get pathname() { return loc.pathname; }, get search() { return loc.search; }, get origin() { return loc.origin; }, get hash() { return loc.hash; }, assign: (u) => assigned.push(u), reload() {} },
        history: { state: null, replaceState() {}, pushState(st, t, u) { loc.href = new URL(u, loc.href).href; } },
        fetch: (url) => {
            asked.push(url);
            if (fail) return Promise.reject(new Error('offline'));
            return Promise.resolve({ ok: true, url, headers: { get: () => 'text/html; charset=utf-8' }, text: async () => PAGE('Page A') });
        },
        setTimeout: () => 0, clearTimeout() {}, scrollTo() {}, scrollY: 0, addEventListener() {}, removeEventListener() {}, navigator: {},
    };
    new Function('window', 'globalThis', 'document', 'Date', SRC)(root, root, document, ClockDate);
    const c = root.OVBoost.start({ main: '#main' });
    const done = c.go('https://site.test/a');
    await new Promise((ok) => setImmediate(ok));
    assert.ok(fxScript, 'the transition\'s file is asked for');
    clock.now += fxMs;                                   // the file comes this long after the click
    fxScript.onload();
    await done;
    return { asked, assigned, stats: c.stats(), shown: document.querySelector('main h1').textContent };
}

(async () => {
    for (const ms of [14999, 15000, 15001]) {
        const r = await click(ms);
        assert.deepStrictEqual(r.asked, ['https://site.test/a'], `the transition's file took ${ms} ms: the page is asked for once (${r.asked.length})`);
        assert.deepStrictEqual([r.stats.moves, r.stats.fallbacks, r.shown, r.assigned], [1, 0, 'Page A', []], `${ms} ms: swapped in, no full load`);
    }
    const r = await click(20000, { fail: true });
    assert.deepStrictEqual(r.asked, ['https://site.test/a'], `a failed early request is not asked again (${r.asked.length})`);
    assert.deepStrictEqual([r.stats.fallbacks, r.assigned], [1, ['https://site.test/a']], 'and the click is a normal page load, once');
    console.log('boost-one-fetch: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
