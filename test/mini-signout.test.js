'use strict';
// When the small player would start (a page's load), mini.js forgets a record that was written while signed in and
// has outlasted that session (plan 216, next). These cases need no browser: the tab's record, the site's sign-in marker
// (ov_sso_hint) and token (ov_token) are stubbed, and the real mini.js decides.
//   - account-switcher.js's switch to an anonymous identity (switchToAnon, createNewAnon) removes the token and leaves
//     the marker as it was ('account' or 'account:<name>'): the signed-in account's record must not go on for the
//     anonymous one.
//   - a marker that is gone altogether (cookies and storage cleared) no longer says signed in.
//   - a record the previous release wrote (no `who`) is forgotten even when the next account is signed in already by
//     the first page that asks.
//   - a record a page hands to OpenVibeMini.open() itself says who is signed in now, so it is not taken for one of
//     the previous release.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mini.js'), 'utf8');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (sub) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`;

function load({ rec, cookie = '', local = {} }) {
    const tab = rec ? { 'ov-mini': JSON.stringify(rec) } : {};
    const ls = Object.assign({}, local);
    const loc = { protocol: 'https:', hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', search: '', hash: '' };
    Object.defineProperty(loc, 'href', { get: () => `${loc.origin}${loc.pathname}${loc.search}${loc.hash}` });
    const store = (m) => ({ getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } });
    const win = {
        location: loc, sessionStorage: store(tab), localStorage: store(ls),
        history: { state: null, replaceState() {} },
        performance: { getEntriesByType: () => [{ type: 'navigate' }] },
        addEventListener() {}, removeEventListener() {}, atob,
        setTimeout, clearTimeout, URL, JSON, Date, Math, Object, Set, String, Number, Array, encodeURIComponent, decodeURIComponent, isFinite,
    };
    win.document = {
        readyState: 'complete', referrer: '', cookie,
        currentScript: { src: 'https://openvibe.live/shared/mini.js', dataset: {} },
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
        documentElement: { getAttribute: () => null },
        // Drawing the small player is not under test: a record that is kept gets as far as open(), which stops here.
        createElement: () => { throw new Error('no DOM in this test'); },
    };
    win.window = win;
    try { vm.runInNewContext(SRC, win); } catch (e) { if (!/no DOM/.test(e.message)) throw e; }
    return { win, tab, kept: () => 'ov-mini' in tab };
}

const base = () => ({ page: 'https://openvibe.live/watch?v=9', src: 'https://openvibe.live/v/9.webm', title: 'Mine', t: 3, playing: true, at: Date.now() });
const kim = token('id-kim'), sam = token('id-sam');

{
    // Still signed in as the same account: it stays (so the cases below forget it for their reason, not by default).
    assert.ok(load({ rec: { ...base(), who: 'account', acct: 'id-kim' }, cookie: `ov_sso_hint=account; ov_token=${kim}` }).kept(), 'the same account: it stays');
    assert.ok(load({ rec: { ...base(), who: 'account:kim', acct: '' }, cookie: 'ov_sso_hint=account%3Akim' }).kept(), 'the same named marker and no token either time: it stays');
    assert.ok(load({ rec: { ...base(), who: 'account', acct: 'id-kim' }, cookie: 'ov_sso_hint=account', local: { ov_token: kim } }).kept(), 'the token in this browser\'s copy: it stays');
    // A guest's record stays whoever signs in.
    assert.ok(load({ rec: { ...base(), who: '', acct: '' }, cookie: `ov_sso_hint=account; ov_token=${sam}` }).kept(), 'a guest\'s record stays');
}
{
    // The account switcher's switch to an anonymous identity: the token is gone, the marker still says account.
    for (const marker of ['account', 'account%3Akim']) {
        const { kept } = load({ rec: { ...base(), who: decodeURIComponent(marker), acct: 'id-kim' }, cookie: `ov_sso_hint=${marker}`, local: { openvibe_anon_token: 'anon-1', openvibe_active_account: 'anon_1' } });
        assert.ok(!kept(), `${marker}: switched to an anonymous identity, the account's record is forgotten`);
    }
    // Another account's token behind the same marker (control for the rule above).
    assert.ok(!load({ rec: { ...base(), who: 'account', acct: 'id-kim' }, cookie: `ov_sso_hint=account; ov_token=${sam}` }).kept(), 'another account: forgotten');
}
{
    // The marker is gone altogether (the site's cookies and this browser's copy cleared): no longer signed in.
    assert.ok(!load({ rec: { ...base(), who: 'account:kim', acct: '' }, cookie: '' }).kept(), 'no marker any more: forgotten');
    assert.ok(!load({ rec: { ...base(), who: 'account:kim', acct: '' }, cookie: 'ov_sso_hint=guest' }).kept(), 'guest: forgotten');
}
{
    // The previous release's record (no `who`): Kim's, then the sign-out pass, then Sam signed in by a hand-off whose
    // landing page is the first one with the small player. Whose it was is unknown: it ends.
    assert.ok(!load({ rec: base(), cookie: `ov_sso_hint=account%3Asam; ov_token=${sam}` }).kept(), 'the previous release\'s record, another account signed in since: forgotten');
    assert.ok(!load({ rec: base(), cookie: 'ov_sso_hint=account' }).kept(), 'the previous release\'s record behind an unnamed marker: forgotten');
}
{
    // A page hands open() a record of its own: it says who is signed in now, so the next page keeps it.
    const { win } = load({ cookie: `ov_sso_hint=account; ov_token=${kim}` });
    const r = base();
    try { win.OpenVibeMini.open(r); } catch (e) { if (!/no DOM/.test(e.message)) throw e; }
    assert.equal(r.who, 'account', 'open() writes down the marker');
    assert.equal(r.acct, 'id-kim', 'and the token\'s account');
    assert.ok(load({ rec: r, cookie: `ov_sso_hint=account; ov_token=${kim}` }).kept(), 'so the next page of the same session keeps it');
}
console.log('mini-signout: a switch to an anonymous identity, a marker gone, and the previous release\'s record end what came along; the same account and a guest keep it');
