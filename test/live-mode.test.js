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
function first(store) {
    const attrs = {}, links = [];
    const html = { style: { setProperty() {} }, setAttribute: (k, v) => { attrs[k] = String(v); } };
    vm.runInNewContext(FIRST, {
        document: { documentElement: html, referrer: '', head: { appendChild: (l) => links.push(l) }, currentScript: null,
            getElementById: () => null, querySelector: () => null, createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
        location: { search: '' }, localStorage: { getItem: (k) => (k in store ? store[k] : null) },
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

// ── theme-loader.css: the one cover, for every site ──
const CSS = read('theme-loader.css');
assert.ok(CSS.includes('html[data-ov-live-mode] [data-ov-private]:not([data-ov-shown]){color:transparent!important;'), 'the text is not painted');
assert.ok(CSS.includes('html[data-ov-live-mode] [data-ov-private]:not([data-ov-shown]) *{visibility:hidden!important}'), 'nor anything inside it');
assert.ok(/\[data-ov-private\]:not\(\[data-ov-shown\]\)\{[^}]*user-select:none/.test(CSS), 'and it cannot be selected and copied');
assert.ok(!/#[0-9a-f]{3,8}/i.test(CSS.slice(CSS.indexOf('/* Live mode'))), 'theme tokens only');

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
        fetch: (url, init) => { asked.push({ url, auth: init && init.headers && init.headers.Authorization }); const a = answer; return Promise.resolve({ ok: a.status === 200, status: a.status, json: async () => a.body }); },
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
    assert.ok(!store.has('ov_live_cover') && !A.document.getElementById('ov-live-mark') && !A.document.querySelector('.ovlm-pop'), 'no kept cover, no mark');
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

    // Signed out: nothing of the person's is kept.
    A.L.stop();
    assert.ok(!store.has('ov_live_now') && !store.has('ov_live_cover') && html.getAttribute('data-ov-live-mode') === null, 'signed out: nothing kept');

    // A site that does not ask (liveMode off): the choice still works, Network is not asked.
    B.L.stop();
    const C = page(), before = asked.length;
    C.L.start({ subject: SUBJECT, token: 't', ask: false });
    await pass(120000);
    assert.strictEqual(asked.length, before, 'liveMode off: no question');
    assert.strictEqual(C.document.documentElement.getAttribute('data-ov-live-mode'), null);

    // ── Wiring ──
    const nav = read('navbar.js');
    assert.ok(nav.includes("const ask = _config.liveMode === true") && nav.includes("siblingV('live-mode.js')") && nav.includes('mountLiveMode(u); }, 0);'), 'navbar.js loads it, asking only where liveMode: true');
    assert.ok(nav.includes("localStorage.removeItem('ov_live_now'); localStorage.removeItem('ov_live_cover');"), 'sign-out forgets it');
    assert.ok(/cover: \['auto', 'always', 'never'\]/.test(read('theme-loader.js')), 'a display setting, with the others');
    assert.ok(read('ov-look.js').includes("row('cover', 'Cover private things'"), 'in the Look settings');
    const bell = read('notification-ui.js');
    assert.ok(bell.includes('<div class="msg" data-ov-private="message">') && bell.includes('data-role="msg" data-ov-private="message">'), 'what a notification says is covered, in the list and the toast');
    assert.ok(read('ov-wallet.js').includes("value.setAttribute('data-ov-private', 'money')"), 'and the balances in the wallet');
    const files = require('../files');
    assert.ok(files.BROWSER.includes('live-mode.js') && files.STYLES.includes('live-mode.css'), 'served');
    console.log('live-mode: covered before the first paint, asked once a minute, pushed at once, shown one at a time');
})().catch((e) => { console.error(e); process.exit(1); });
