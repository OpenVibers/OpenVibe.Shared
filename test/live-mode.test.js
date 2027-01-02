'use strict';
// Live mode (01-01, the owner: messages covered while he is live on OpenVibe, Twitch or Kick, "smart and smooth", "anything
// else we can sync across all sites too"): one attribute on <html>, one on what is private, one module for every site.
//   - theme-first.js covers from the first frame when the cover was on at the last visit, or when the choice is Always;
//   - theme-loader.css holds the cover, so no site needs a stylesheet of its own;
//   - live-mode.js asks Network once a minute at most for every tab, takes a push at once, puts a quiet mark beside the
//     picture, and a tap shows one thing for 15 seconds;
//   - the choice (While I am live, Always, Never) is a display setting, so it goes with the account to every site.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FIRST = read('theme-first.js');
const MODE = read('live-mode.js');

// ── theme-first.js: the cover before the first paint ──
function first(store, { search = '', referrer = '', cookie = '', refused = '' } = {}) {
    const no = () => { throw new Error('SecurityError'); };
    const attrs = {}, links = [];
    const html = { style: { setProperty() {} }, setAttribute: (k, v) => { attrs[k] = String(v); } };
    vm.runInNewContext(FIRST, {
        document: { documentElement: html, referrer, get cookie() { return refused.includes('cookies') ? no() : cookie; }, head: { appendChild: (l) => links.push(l) }, currentScript: null,
            getElementById: () => null, querySelector: () => null, createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
        location: { search }, localStorage: { getItem: (k) => (refused.includes(k) ? no() : k in store ? store[k] : null) },
        atob: (x) => Buffer.from(x, 'base64').toString('binary'),
        URL, JSON, Date, String, addEventListener() {}, window: { addEventListener() {} },
    });
    return { attrs, links };
}
let p = first({ ov_live_cover: '1' });
assert.strictEqual(p.attrs['data-ov-live-mode'], 'on', 'covered in the first frame: it was on at the last visit');
assert.deepStrictEqual([p.links.length, p.links[0] && p.links[0].blocking], [1, 'render'], 'and the cover styles hold the first paint');
assert.strictEqual(first({ ov_display: JSON.stringify({ cover: 'always' }) }).attrs['data-ov-live-mode'], 'on', 'Always covers from the first frame');
assert.strictEqual(first({ ov_live_cover: '1', ov_display: JSON.stringify({ cover: 'never' }) }).attrs['data-ov-live-mode'], undefined, 'Never wins over a kept cover');
assert.strictEqual(first({}).attrs['data-ov-live-mode'], undefined, 'nothing kept: nothing covered');
// A browser that refuses cookies (or this one entry) paints the person's theme all the same (4.599.0 gave the paint up).
const paper = { ov_paint: JSON.stringify({ f: 1, m: 'light', a: { 'data-theme': 'paper', 'data-theme-mode': 'light' }, k: [] }) };
for (const refused of ['', 'cookies', 'ov_live_cover', 'cookies ov_live_cover']) {
    const q = first(paper, { refused }).attrs;
    assert.deepStrictEqual([q['data-theme-mode'], q['data-ov-live-mode']], ['light', undefined], `refused (${refused || 'nothing'}): the theme is painted, nothing is covered`);
}
// #1518 review (2): a look carried by a link may turn the cover on, never off. A crafted ?ov_look= with cover: never, from
// any OpenVibe page, does not uncover a kept cover or Always.
const carried = (o) => ({ search: '?ov_look=' + Buffer.from(JSON.stringify(Object.assign({ v: 1 }, o)), 'binary').toString('base64'), referrer: 'https://openvibe.network/x' });
assert.strictEqual(first({ ov_live_cover: '1' }, carried({ d: { cover: 'never' } })).attrs['data-ov-live-mode'], 'on', "a carried Never does not lift a kept cover");
assert.strictEqual(first({ ov_display: JSON.stringify({ cover: 'always' }) }, carried({ d: { cover: 'never' } })).attrs['data-ov-live-mode'], 'on', 'nor Always');
assert.strictEqual(first({}, carried({ d: { cover: 'always' }, lc: 1 })).attrs['data-ov-live-mode'], 'on', 'a look from an Always page (covered, so lc) turns it on');
// (5) A first visit: after a covered OpenVibe page (lc), or signed in and not asked here yet, covered until Network answers.
assert.strictEqual(first({}, carried({ d: {}, lc: 1 })).attrs['data-ov-live-mode'], 'on', 'from a covered page: covered from the first frame');
assert.strictEqual(first({ ov_display: JSON.stringify({ cover: 'never' }) }, carried({ d: {}, lc: 1 })).attrs['data-ov-live-mode'], undefined, 'unless this person chose Never');
assert.strictEqual(first({}, { cookie: 'a=1; ov_sso_hint=account' }).attrs['data-ov-live-mode'], 'on', 'signed in, never asked here: held until the answer');
assert.strictEqual(first({}, { cookie: 'ov_sso_hint=guest' }).attrs['data-ov-live-mode'], undefined, 'signed out: nothing held');
assert.strictEqual(first({ ov_live_cover: '0' }, { cookie: 'ov_sso_hint=account' }).attrs['data-ov-live-mode'], undefined, 'asked here and not live: not covered');

// ── theme-loader.css: the one cover, for every site ──
const CSS = read('theme-loader.css');
assert.ok(CSS.includes('html[data-ov-live-mode] [data-ov-private]:not([data-ov-shown]){color:transparent!important;'), 'the text is not painted');
assert.ok(CSS.includes('html[data-ov-live-mode] [data-ov-private]:not([data-ov-shown]) *{visibility:hidden!important}'), 'nor anything inside it');
assert.ok(/\[data-ov-private\]:not\(\[data-ov-shown\]\)\{[^}]*user-select:none/.test(CSS), 'and it cannot be selected and copied');
assert.ok(!/#[0-9a-f]{3,8}/i.test(CSS.slice(CSS.indexOf('/* Live mode'))), 'theme tokens only');
assert.ok(/html\[data-ov-live-mode\] :is\(img,[^)]*svg[^)]*\)\[data-ov-private\]:not\(\[data-ov-shown\]\)\{opacity:0!important\}/.test(CSS), 'a marked picture itself is not painted (#1518 review (5))');
assert.ok(CSS.includes('[data-ov-private]:not([data-ov-shown])::before,html[data-ov-live-mode] [data-ov-private]:not([data-ov-shown])::after{visibility:hidden!important}'), 'nor what it draws before or after itself');

// ── live-mode.js in a page ──
let now = 1_800_000_000_000;
const timers = [];
const store = new Map();
const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const asked = [];
let answer = { status: 200, body: { openvibe: false, twitch: true, kick: null, youtube: null } };
function page() {
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><nav><div class="openvibe-navbar-right"><span class="ovnav-avatar-wrap"><img id="openvibe-avatar-btn"></span></div></nav>'
        + '<a id="row" href="/dm/1"><b>Ann</b> <span id="text" data-ov-private="message">see you at 5</span></a><p id="mail" data-ov-private="mail">ann@example.test</p>'
        + '<input id="draft" data-ov-private="message" value="a draft"></body></html>');
    window.Element.prototype.getBoundingClientRect = () => ({ bottom: 56 });
    // Each page its own root (linkedom's window is one for every parse): its clock, its storage, its own listeners.
    const heard = {};
    const root = {
        document, localStorage,
        setTimeout: (f, ms) => { const t = { f, at: now + ms }; timers.push(t); return t; },
        clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
        addEventListener: (type, f) => { (heard[type] = heard[type] || []).push(f); },
    };
    const ctx = {
        window: root, document, localStorage, JSON, URL, Promise, String, Number, Object, Array, Math, Boolean, Set,
        Date: { now: () => now },
        fetch: (url, init) => {
            asked.push({ url, auth: init && init.headers && init.headers.Authorization });
            const reply = (a) => (a.status === 0 ? Promise.reject(new TypeError('offline')) : { ok: a.status === 200, status: a.status, json: async () => a.body });
            return answer.held ? answer.held.then(() => reply(answer)) : Promise.resolve(reply(answer));
        },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(MODE, ctx);
    return { window, document, L: root.OVLiveMode };
}
const settle = () => new Promise((r) => setImmediate(r));
async function pass(ms) {
    now += ms;
    for (let t; (t = timers.filter((x) => x.at <= now).sort((a, b) => a.at - b.at)[0]);) { timers.splice(timers.indexOf(t), 1); t.f(); await settle(); }
    await settle();
}
const SUBJECT = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZZ';

(async () => {
    const A = page(), html = A.document.documentElement;
    A.L.start({ subject: SUBJECT, token: () => 'tok', apiBase: 'https://openvibe.network/' });
    await settle(); await settle();
    assert.deepStrictEqual(asked.map((x) => [x.url, x.auth]), [['https://openvibe.network/api/v1/me/live-now', 'Bearer tok']], 'asks Network, with the person\'s token');
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), 'live', 'live on Twitch alone: covered');
    assert.strictEqual(store.get('ov_live_cover'), '1', 'kept for the next first paint');
    const mark = A.document.getElementById('ov-live-mark');
    assert.ok(mark && mark.nextElementSibling === A.document.querySelector('.ovnav-avatar-wrap'), 'a mark beside the picture');
    assert.strictEqual(mark.getAttribute('aria-label'), 'Live: private things are covered');

    // The bar re-renders (navbar.js starts it again each time), and a second tab opens: nobody asks again within the minute.
    A.L.start({ subject: SUBJECT, token: () => 'tok2', apiBase: 'https://openvibe.network' });
    const B = page();
    B.L.start({ subject: SUBJECT, token: () => 'tok', apiBase: 'https://openvibe.network' });
    await settle();
    assert.strictEqual(asked.length, 1, 'one question a minute for every tab of the site');
    assert.strictEqual(B.document.documentElement.getAttribute('data-ov-live-mode'), 'live', 'the other tab covers from what the first heard');

    // A tap on a covered thing shows it for 15 seconds and opens nothing; another tap elsewhere covers the first again.
    const text = A.document.getElementById('text'), mail = A.document.getElementById('mail');
    let ev = new A.window.Event('click', { bubbles: true, cancelable: true });
    text.dispatchEvent(ev);
    assert.ok(text.hasAttribute('data-ov-shown') && ev.defaultPrevented, 'shown, and the link did not open');
    ev = new A.window.Event('click', { bubbles: true, cancelable: true });
    text.dispatchEvent(ev);
    assert.ok(!ev.defaultPrevented, 'while shown, a tap opens it as usual');
    mail.dispatchEvent(new A.window.Event('click', { bubbles: true, cancelable: true }));
    assert.ok(mail.hasAttribute('data-ov-shown') && !text.hasAttribute('data-ov-shown'), 'one thing at a time');
    assert.strictEqual(mail.getAttribute('tabindex'), '0', 'a covered line can be reached by key');
    await pass(15000);
    assert.ok(!mail.hasAttribute('data-ov-shown'), 'covered again after 15 seconds');
    const draft = A.document.getElementById('draft');
    ev = new A.window.Event('click', { bubbles: true, cancelable: true });
    draft.dispatchEvent(ev);
    assert.ok(draft.hasAttribute('data-ov-shown') && !ev.defaultPrevented, 'a covered draft shows and still takes the focus');

    // The mark holds the choice: Never while live lifts the cover; While I am live brings it back.
    mark.dispatchEvent(new A.window.Event('click', { bubbles: true, cancelable: true }));
    const pop = A.document.querySelector('.ovlm-pop');
    assert.ok(pop && pop.textContent.includes('Live: private things are covered'), 'the mark opens its few words');
    assert.deepStrictEqual([...pop.querySelectorAll('[role=radio]')].map((b) => [b.textContent, b.getAttribute('aria-checked')]),
        [['While I am live', 'true'], ['Always', 'false'], ['Never', 'false']]);
    pop.querySelectorAll('[role=radio]')[2].dispatchEvent(new A.window.Event('click', { bubbles: true, cancelable: true }));
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), null, 'Never: nothing covered while live');
    assert.ok(store.get('ov_live_cover') === '0' && !A.document.getElementById('ov-live-mark') && !A.document.querySelector('.ovlm-pop'), 'no kept cover, no mark');
    assert.strictEqual(JSON.parse(store.get('ov_display')).cover, 'never', 'kept with the display settings');
    assert.ok(!text.hasAttribute('tabindex'), 'the tab stops it added are gone');
    A.L.choose('auto');
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), 'live');

    // A minute later it asks again: the stream ended.
    answer = { status: 200, body: { openvibe: false, twitch: false, kick: false, youtube: null } };
    await pass(61000);
    assert.strictEqual(asked.length, 2, 'asked again after the minute, by one tab');
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), null, 'off air: nothing covered');
    assert.strictEqual(B.document.documentElement.getAttribute('data-ov-live-mode'), null, 'the other tab follows from the kept answer, without asking');

    // A realtime push covers at once, without waiting for the minute.
    A.document.dispatchEvent(new A.window.CustomEvent('ov:live-now', { detail: { live: true } }));
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), 'live', 'pushed: covered at once');
    A.L.choose('always');
    A.document.dispatchEvent(new A.window.CustomEvent('ov:live-now', { detail: { live: false } }));
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), 'always', 'Always covers off air too');
    A.L.choose('auto');

    // Network without the answer yet: no question for ten minutes, and the last known state is kept.
    answer = { status: 404, body: null };
    await pass(61000);
    const n = asked.length;
    await pass(5 * 60000);
    assert.strictEqual(asked.length, n, 'quiet for ten minutes after a 404');
    await pass(6 * 60000);
    assert.strictEqual(asked.length, n + 1, 'then asks again');

    // #1518 review (3): a 200 whose body says nothing (null, a list, a word, an object without a place) is no answer:
    // the cover stays as it was, and the next minute asks again.
    A.document.dispatchEvent(new A.window.CustomEvent('ov:live-now', { detail: { live: true } }));
    for (const body of [null, [], 'ok', 0, {}, { live: 'yes' }]) {
        answer = { status: 200, body };
        await pass(11 * 60000);
        assert.strictEqual(html.getAttribute('data-ov-live-mode'), 'live', `a body of ${JSON.stringify(body)} keeps the cover`);
        assert.strictEqual(JSON.parse(store.get('ov_live_now')).live, true, 'and the kept answer');
    }
    answer = { status: 200, body: { live: false } };
    await pass(61000);
    assert.strictEqual(html.getAttribute('data-ov-live-mode'), null, '{ live: false } is an answer');

    // Signed out: nothing of the person's is kept.
    A.L.stop();
    assert.ok(!store.has('ov_live_now') && store.get('ov_live_cover') === '0' && html.getAttribute('data-ov-live-mode') === null, 'signed out: nothing kept, and no cover held next time');

    // A site that does not ask (liveMode off): the choice still works, Network is not asked.
    B.L.stop();
    const C = page(), before = asked.length;
    C.L.start({ subject: SUBJECT, token: 't', ask: false });
    await pass(120000);
    assert.strictEqual(asked.length, before, 'liveMode off: no question');
    assert.strictEqual(C.document.documentElement.getAttribute('data-ov-live-mode'), null);
    C.L.stop();

    // #1518 review (5): a first visit whose cover theme-first.js held (from a covered page, or signed in and not asked
    // here yet) stays covered until Network answers, through a failed question; Network's "cannot answer yet" lifts it.
    for (const [why, ans, covered] of [['an error', { status: 500, body: null }, 'live'], ['no answer yet (404)', { status: 404, body: null }, null], ['not live', { status: 200, body: { live: false } }, null], ['live', { status: 200, body: { live: true } }, 'live']]) {
        store.clear();
        const D = page(), dh = D.document.documentElement;
        dh.setAttribute('data-ov-live-mode', 'on');   // theme-first.js's
        let release;
        answer = { status: 0, held: new Promise((r) => { release = r; }) };
        D.L.start({ subject: SUBJECT, token: 't' });
        assert.strictEqual(dh.getAttribute('data-ov-live-mode'), 'live', `${why}: held while Network is asked`);
        answer = ans; release();
        await settle(); await settle(); await settle();
        assert.strictEqual(dh.getAttribute('data-ov-live-mode'), covered, `${why}: then as Network says`);
        D.L.stop();
    }
    // A site that does not ask lifts what theme-first.js held, and keeps that it is not covered.
    store.clear();
    const E = page();
    E.document.documentElement.setAttribute('data-ov-live-mode', 'on');
    E.L.start({ subject: SUBJECT, token: 't', ask: false });
    assert.deepStrictEqual([E.document.documentElement.getAttribute('data-ov-live-mode'), store.get('ov_live_cover')], [null, '0'], 'not asked: not held');
    E.L.stop();

    // ── Wiring ──
    const nav = read('navbar.js');
    assert.ok(nav.includes("const ask = _config.liveMode === true") && nav.includes("siblingV('live-mode.js')") && nav.includes('mountLiveMode(u); }, 0);'), 'navbar.js loads it, asking only where liveMode: true');
    assert.ok(nav.includes("localStorage.removeItem('ov_live_now'); localStorage.removeItem('ov_live_cover');"), 'sign-out forgets it');
    assert.ok(nav.includes('? liveWho(u) : null') && !nav.includes('? subjectOf(u) : null;\n        if (!root.OVLiveMode'), 'anyone signed in is asked, with or without a usr_ subject');
    assert.ok(/cover: \['auto', 'always', 'never'\]/.test(read('theme-loader.js')), 'a display setting, with the others');
    assert.ok(read('ov-look.js').includes("row('cover', 'Cover private things'"), 'in the Look settings');
    const bell = read('notification-ui.js');
    assert.ok(bell.includes('<div class="msg" data-ov-private="message">') && bell.includes('data-role="msg" data-ov-private="message">'), 'what a notification says is covered, in the list and the toast');
    assert.ok(read('ov-wallet.js').includes("value.setAttribute('data-ov-private', 'money')"), 'and the balances in the wallet');
    // #1518 review (4): navbar.js's own mountLiveMode, run as written: a person without a usr_ subject is asked too, and a
    // live-mode.js that failed to load leaves no tag and is tried again, instead of never on that page.
    {
        const src = nav.slice(nav.indexOf('    const SUBJECT_RE ='), nav.indexOf('    // The attribute a name wears'))
            + nav.slice(nav.indexOf('    const liveWho ='), nav.indexOf("    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('ov:display'"));
        const head = [], later = [], started = [];
        const doc = {
            documentElement: { hasAttribute: () => false },
            getElementById: (id) => head.find((x) => x.id === id) || null,
            createElement: () => { const sc = { remove() { head.splice(head.indexOf(sc), 1); } }; return sc; },
            head: { appendChild: (x) => head.push(x) },
        };
        const w = { _config: { liveMode: true, token: 't', apiBase: 'https://openvibe.network', user: { id: 42, username: 'ada' } }, _navEl: {} };
        const ctx = { document: doc, root: w, setTimeout: (f, ms) => later.push([f, ms]), siblingV: (f) => '/shared/' + f, get _config() { return w._config; }, get _navEl() { return w._navEl; } };
        vm.runInNewContext(src + '\nthis.mount = mountLiveMode;', ctx);
        ctx.mount(w._config.user);
        assert.strictEqual(head.length, 1, 'an account without a usr_ subject loads it');
        head[0].onerror();
        assert.deepStrictEqual([head.length, later.length, later[0][1]], [0, 1, 15000], 'a failed load leaves no tag and is tried again');
        later.shift()[0]();
        assert.strictEqual(head.length, 1, 'the second try asks for it again');
        w.OVLiveMode = { start: (o) => started.push(o) };
        head[0].onload();
        assert.strictEqual(started[0].subject, 'id:42', "keyed by the account's id");
        assert.strictEqual(started[0].ask, true);
        ctx.mount({ id: 1, subject_id: SUBJECT });
        assert.strictEqual(started[1].subject, SUBJECT, 'a usr_ subject is used when there is one');
        head.length = 0; later.length = 0; delete w.OVLiveMode;
        for (let i = 0; i < 5; i++) { ctx.mount(w._config.user); if (head[0]) head[0].onerror(); if (later[0]) later.shift()[0](); }
        assert.strictEqual(later.length, 0, 'and it stops trying after a few');
    }
    const files = require('../files');
    assert.ok(files.BROWSER.includes('live-mode.js') && files.STYLES.includes('live-mode.css'), 'served');
    console.log('live-mode: covered before the first paint, asked once a minute, pushed at once, shown one at a time');
})().catch((e) => { console.error(e); process.exit(1); });
