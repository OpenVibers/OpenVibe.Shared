'use strict';
// The look a visitor with no theme of their own gets today is in the first stylesheet a page blocks on (12-29: Live, Network
// and Tools painted the default blue, then turned teal a second later when the deferred theme-loader.js found the season):
//   - theme-season.css carries the season's theme on its days, the default's otherwise, token for token theme-loader.js's;
//   - its address changes when the answer does, and its cache life never outlives the season's last day;
//   - a page kept from yesterday names yesterday's address and still gets today's look;
//   - theme-loader.js finds those colours in force and writes none, and keeps a look made from no choice as f: 0 with every
//     token, so theme-first.js leaves it to the stylesheet; a chosen one is f: 1.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const express = require('express');
const season = require('../theme-season');
const serve = require('../serve');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'theme-loader.js'), 'utf8');
const at = (y, m, d, h = 12, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);
const vars = (css) => Object.fromEntries([...css.matchAll(/(--[a-z-]+):([^;}]+)/g)].map((x) => [x[1], x[2]]));
const rgb = (c) => `rgb(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(', ')})`;

/** theme-loader.js in a small fake browser on `day`, the stylesheet's colours in force (getComputedStyle). */
function load(day, store = new Map(), sheet = {}) {
    const fixed = day.getTime();
    class FixedDate extends Date { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
    const attrs = new Map(), props = new Map(), writes = [], timers = [];
    const html = {
        style: { getPropertyValue: (k) => props.get(k) || '', setProperty: (k, v) => { writes.push(k); props.set(k, v); }, removeProperty: (k) => { writes.push('-' + k); props.delete(k); } },
        setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
    };
    const sandbox = {
        Date: FixedDate, JSON, Object, String, Number, Math, Array, Promise, Error,
        document: { documentElement: html, readyState: 'complete', cookie: '', head: null, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, referrer: '', addEventListener() {} },
        URL, setTimeout: (fn) => timers.push(fn), clearTimeout() {},
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        location: { hostname: 'openvibe.live', protocol: 'https:', search: '' },
        getComputedStyle: () => ({ getPropertyValue: (p) => sheet[p] || '' }),
        fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve(null) }),
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        addEventListener() {}, dispatchEvent() {},
    };
    sandbox.window = sandbox; sandbox.globalThis = sandbox;
    vm.runInNewContext(SRC, sandbox);
    timers.splice(0).forEach((fn) => fn());   // rememberPaint
    return { L: sandbox.OpenVibeThemeLoader, writes, store };
}
/** What a browser computes from theme-season.css on `day`, over a site's own :root. */
const computed = (day) => { const v = vars(season.css(day)); return { ...v, 'background-color': rgb(v['--bg-primary']), color: rgb(v['--text-primary']), 'color-scheme': 'dark' }; };

// ── The answer: the season's dark half on its days, the default's otherwise, as theme-loader.js has them ──
const { L } = load(at(2026, 3, 10));
for (const [day, id] of [[at(2026, 12, 29), 'frost'], [at(2026, 10, 24), 'halloween'], [at(2026, 3, 10), 'vibe'], [at(2027, 1, 1), 'frost'], [at(2027, 1, 2), 'vibe']]) {
    assert.strictEqual(season.themeOn(day), id, `${day.toDateString()}: ${id}`);
    const css = season.css(day);
    assert.deepStrictEqual(vars(css), JSON.parse(JSON.stringify(L.THEMES[id])), `${id}: every token, theme-loader.js's own`);
    assert.match(css, /\nhtml:root\{--bg-primary:/, 'on html:root: above a site\'s own :root, below the inline style');
    assert.match(css, /;color-scheme:dark;background-color:var\(--bg-primary\);color:var\(--text-primary\)\}\n$/, 'its canvas and its scheme');
}
assert.ok(Buffer.byteLength(season.css(at(2026, 12, 29))) < 1000, 'under 1 KB before compression');

// ── The address changes when the answer does, not every day ──
// 12-30: New Year (12-31 and 01-01) wears winter's colours, so the address holds through 01-01.
assert.strictEqual(season.hash(at(2026, 12, 1)), season.hash(at(2027, 1, 1)), 'one address for the whole season');
assert.notStrictEqual(season.hash(at(2027, 1, 1)), season.hash(at(2027, 1, 2)), 'a new one the day after');
assert.strictEqual(season.hash(at(2027, 1, 2)), season.hash(at(2027, 3, 10)), 'and one for the days between seasons');

// ── Its cache life never outlives the answer ──
assert.strictEqual(season.untilChange(at(2027, 1, 1, 23)), 3600 * 1000, 'the season\'s last hour: an hour');
assert.strictEqual(season.untilChange(at(2027, 3, 10, 0)), at(2027, 10, 1, 0).getTime() - at(2027, 3, 10, 0).getTime(), 'between seasons: until the next begins');
assert.strictEqual(season.cacheControl(at(2027, 1, 1, 23), true), 'public, max-age=3600');
assert.strictEqual(season.cacheControl(at(2027, 1, 1, 23, 59, 58), true), 'public, max-age=2');
assert.strictEqual(season.cacheControl(at(2026, 12, 20), false), 'public, max-age=300', 'any other address: five minutes');
assert.ok(!/immutable/.test(season.cacheControl(at(2026, 12, 20), true)), 'never immutable');

// ── theme-loader.js finds the season's colours in force and writes none; it keeps every token, made from no choice ──
let p = load(at(2026, 12, 29), new Map(), computed(at(2026, 12, 29)));
assert.deepStrictEqual(p.writes, [], 'in season, nothing chosen: no colour written on <html>');
let kept = JSON.parse(p.store.get('ov_paint'));
assert.strictEqual(kept.f, 0, 'made from no choice');
assert.strictEqual(kept.k[9], '#2dd4bf', 'every token kept, though none was written');
p = load(at(2027, 3, 10), new Map(), computed(at(2027, 3, 10)));
assert.deepStrictEqual(p.writes, [], 'out of season, nothing chosen: none either');
// Somebody who picked the default theme has a copy of it saved: the same colours, so none is written for them either
// (2027-01-01: every colour was, on every page, on each day without a season). Another look under that name still is.
const savedVibe = (change = {}) => new Map([['ov_theme', JSON.stringify({ id: 'vibe', variables: { ...p.L.THEMES.vibe, ...change }, at: 1 })]]);
const mine = load(at(2027, 3, 10), savedVibe(), computed(at(2027, 3, 10)));
assert.deepStrictEqual(mine.writes, [], 'out of season, the default picked by hand: no colour written');
assert.ok(load(at(2027, 3, 10), savedVibe({ '--accent': '#ff0000' }), computed(at(2027, 3, 10))).writes.includes('--accent'), 'an older copy with another colour is painted as it was saved');
// A sheet from yesterday (the season's) under today's default: the loader corrects it, as before.
p = load(at(2027, 1, 2), new Map(), computed(at(2027, 1, 1)));
assert.ok(p.writes.includes('--accent') && p.writes.includes('background'), 'a stale sheet is corrected');
for (const [label, store] of [
    ['a chosen theme', new Map([['ov_theme', JSON.stringify({ id: 'forest', at: 1 })]])],
    ['seasons off', new Map([['ov_display', JSON.stringify({ seasonal: 'off', at: 1 })]])],
    ['a larger text', new Map([['ov_display', JSON.stringify({ text: '125', at: 1 })]])],
    ['a custom theme', new Map([['ov_theme', JSON.stringify({ id: 'mine', custom: true, variables: { '--bg-primary': '#101010', '--accent': '#ff00aa' }, at: 1 })]])],
]) {
    p = load(at(2026, 12, 29), store, computed(at(2026, 12, 29)));
    kept = JSON.parse(p.store.get('ov_paint'));
    assert.strictEqual(kept.f, 1, `${label}: theme-first.js puts it in force`);
}
assert.strictEqual(JSON.parse(load(at(2026, 12, 29), new Map([['ov_display', JSON.stringify({ seasonal: 'off', at: 1 })]]), computed(at(2026, 12, 29))).store.get('ov_paint')).k[9], '#3b82f6', 'seasons off keeps the default\'s colours');

// ── Served: today's answer at any address; the current one until the answer changes ──
(async () => {
    let now = at(2027, 1, 1, 23, 59, 58);
    const app = express();
    app.use('/shared', serve.handler({ now: () => now }));
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
        assert.match(serve.url('theme-season.css'), new RegExp(`^/shared/theme-season\\.css\\?v=${season.hash(new Date())}$`), 'serve.url names today\'s answer');
        const yesterday = season.hash(now);
        let r = await fetch(`${base}/shared/theme-season.css?v=${yesterday}`);
        assert.strictEqual(r.status, 200);
        assert.match(r.headers.get('content-type'), /^text\/css/);
        assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=2', 'kept two seconds: the season ends then');
        assert.strictEqual(r.headers.get('etag'), `"${yesterday}"`);
        assert.ok((await r.text()).includes('--accent:#2dd4bf'));
        now = at(2027, 1, 2, 0, 0, 1);
        r = await fetch(`${base}/shared/theme-season.css?v=${yesterday}`);
        assert.ok((await r.text()).includes('--accent:#3b82f6'), 'yesterday\'s address, the first day after: today\'s look');
        assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=300', 'for five minutes');
        assert.strictEqual(r.headers.get('etag'), `"${season.hash(now)}"`);
        r = await fetch(`${base}/shared/theme-season.css`, { headers: { 'If-None-Match': `"${season.hash(now)}"` } });
        assert.strictEqual(r.status, 304);
        r = await fetch(`${base}/shared/theme-season.css`, { headers: { 'If-None-Match': `"${yesterday}"` } });
        assert.strictEqual(r.status, 200, 'yesterday\'s copy is not revalidated as today\'s');
        // theme-first.js as a visitor gets it: minified, compressed, under 1.6 KB (1.5 KB until 01-01: Live mode's cover
        // reads your own choice apart from a carried look's, and holds a first visit, #1518; brotli is about 1.37 KB).
        r = await fetch(base + serve.url('theme-first.js'));
        const sent = Buffer.from(await r.arrayBuffer());
        assert.ok(require('zlib').gzipSync(sent).length < 1638 && require('zlib').brotliCompressSync(sent).length < 1638, `theme-first.js sent under 1.6 KB (${sent.length} B minified)`);
        console.log('theme-season: the season\'s look in the first stylesheet, its address and cache life follow the answer, theme-loader writes none of it');
    } finally { srv.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
