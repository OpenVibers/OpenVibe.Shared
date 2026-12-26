'use strict';
// A video sent from another OpenVibe site (mini.js, plan 216) arrives in the address's fragment (#ov-mini=…). The page's
// other scripts must never see it: a deferred navbar.js runs before DOMContentLoaded and sends location.href to a server
// (the silent sign-in's next={url}, the history's url). So mini.js takes the fragment off, and writes the video down,
// while the page is still loading: when its own script runs, not at DOMContentLoaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mini.js'), 'utf8');

function load({ across, referrer, hash }) {
    const tab = {};
    const ready = [];
    const loc = { protocol: 'https:', hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', search: '', hash };
    Object.defineProperty(loc, 'href', { get: () => `${loc.origin}${loc.pathname}${loc.search}${loc.hash}` });
    const win = {
        location: loc,
        sessionStorage: { getItem: (k) => (k in tab ? tab[k] : null), setItem: (k, v) => { tab[k] = String(v); }, removeItem: (k) => { delete tab[k]; } },
        history: { state: null, replaceState(s, t, u) { const x = new URL(u, loc.href); loc.pathname = x.pathname; loc.search = x.search; loc.hash = x.hash; } },
        performance: { getEntriesByType: () => [{ type: 'navigate' }] },
        addEventListener() {}, removeEventListener() {},
        setTimeout, URL, JSON, Date, Math, Object, Set, String, Number, Array, encodeURIComponent, decodeURIComponent, isFinite,
    };
    win.document = {
        readyState: 'loading', referrer,
        currentScript: { src: 'https://openvibe.live/shared/mini.js', dataset: across ? { across } : {} },
        addEventListener: (t, f) => { if (t === 'DOMContentLoaded') ready.push(f); },
        removeEventListener() {},
        querySelector: () => null, getElementById: () => null,
        documentElement: { getAttribute: () => null },
    };
    win.window = win;
    vm.runInNewContext(SRC, win);
    return { win, tab, ready };
}

const handoff = (o = {}) => '#ov-mini=' + encodeURIComponent(JSON.stringify(Object.assign({
    v: 1, page: 'https://openvibe.video/watch?v=1', src: 'https://openvibe.video/v/1.webm', hls: '', title: 'The harbour', by: 'Kim', poster: '',
    t: 12, dur: 60, rate: 1, vol: 1, muted: false, playing: true, at: Date.now(),
}, o)));

{
    // A named site sent it: taken, and the address is clean before any later script runs.
    const { win, tab } = load({ across: 'openvibe.video openvibe.live', referrer: 'https://openvibe.video/watch?v=1', hash: handoff() });
    assert.strictEqual(win.location.hash, '', 'the fragment is off while the page is still loading');
    assert.ok(!/ov-mini/.test(win.location.href), 'location.href no longer carries the video');
    const r = JSON.parse(tab['ov-mini'] || 'null');
    assert.ok(r && r.src === 'https://openvibe.video/v/1.webm' && r.t === 12 && r.from === 'openvibe.video', 'and the video is written down already');
}
{
    // A site that names no other takes nothing, and still clears the address at once.
    const { win, tab } = load({ across: '', referrer: 'https://openvibe.video/watch?v=1', hash: handoff() });
    assert.strictEqual(win.location.hash, '', 'no other site named: the fragment is off at once');
    assert.strictEqual(tab['ov-mini'], undefined, 'and nothing is taken');
}
{
    // The video's page is an address too: one that carries a token or a signature (a share key, a sign-in link) is
    // never taken, as for its file, playlist and poster.
    for (const page of ['https://openvibe.video/watch?v=1&token=s3cret', 'https://openvibe.video/watch?v=1&sig=abc', 'https://kim:pw@openvibe.video/watch?v=1']) {
        const { win, tab } = load({ across: 'openvibe.video openvibe.live', referrer: 'https://openvibe.video/', hash: handoff({ page }) });
        assert.strictEqual(win.location.hash, '', `${page}: the fragment is off`);
        assert.strictEqual(tab['ov-mini'], undefined, `${page}: nothing is taken`);
    }
}
{
    // The keys OpenVibe's own links use, and the usual longer names: an unlisted stream's ?k= (OpenVibe.Live,
    // OpenVibe.Chat), a share key in the fragment (ov-share.js #k=), access_token, share_token, api_key, CloudFront's
    // Key-Pair-Id. In the page or in the file: never taken.
    const K = 'AbCdEfGhIjKlMnOpQrStUv';
    const pages = [`https://openvibe.video/watch?v=1&k=${K}`, `https://openvibe.video/watch?v=1#k=${K}`, 'https://openvibe.video/watch?v=1&access_token=s3cret',
        'https://openvibe.video/watch?v=1&share_token=s3cret', 'https://openvibe.video/watch?api_key=s3cret', 'https://openvibe.video/watch?v=1#access_token=s3cret'];
    const files = [`https://openvibe.video/v/1.webm?k=${K}`, 'https://openvibe.video/v/1.webm?Key-Pair-Id=APK&Expires=1', 'https://openvibe.video/v/1.webm?access_token=s3cret'];
    for (const o of [...pages.map((page) => ({ page })), ...files.map((src) => ({ src })), ...files.map((poster) => ({ poster }))]) {
        const { win, tab } = load({ across: 'openvibe.video openvibe.live', referrer: 'https://openvibe.video/', hash: handoff(o) });
        assert.strictEqual(win.location.hash, '', `${JSON.stringify(o)}: the fragment is off`);
        assert.strictEqual(tab['ov-mini'], undefined, `${JSON.stringify(o)}: nothing is taken`);
    }
    // Plain addresses that only look alike still go: ?v=, ?kind=, ?t=, ?s=.
    for (const page of ['https://openvibe.video/watch?v=1&kind=talk', 'https://openvibe.video/watch?v=1&t=30&s=64']) {
        const { tab } = load({ across: 'openvibe.video openvibe.live', referrer: 'https://openvibe.video/', hash: handoff({ page }) });
        assert.ok(tab['ov-mini'], `${page}: taken`);
    }
}
{
    // Any other fragment is the page's own: left alone.
    const { win } = load({ across: 'openvibe.video', referrer: 'https://openvibe.video/', hash: '#comments' });
    assert.strictEqual(win.location.hash, '#comments', 'a page fragment stays');
}
console.log('mini-arrive: all tests passed');
