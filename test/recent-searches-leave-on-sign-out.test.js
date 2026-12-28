'use strict';
// This browser's recent searches (search.js's ov_search_recent) go with the person who made them (the owner, audit
// 12-24): signing out from the bar (navbar.js finishSignOut), the account switcher's Sign out and Sign out of all
// accounts, and moving to another account or an anonymous one all remove the list, so whoever uses the browser next
// does not see it under "Recent searches". Staying on the same account keeps it. Plain Node: account-switcher.js in a
// small fake browser (as account-switcher-view-transition.test.js does), navbar.js with stubbed globals.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const KEY = 'ov_search_recent';
const LIST = JSON.stringify(['a private question']);

function switcher(storage) {
    const store = { ...storage };
    const sandbox = {
        console: { log() {}, warn() {}, error() {} }, JSON, Object, String, Number, Math, Array, Promise, Error, URL, URLSearchParams, Date,
        document: { cookie: '', addEventListener() {} },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        location: { hostname: 'openvibe.network', protocol: 'https:', href: 'https://openvibe.network/', reload() {} },
        fetch: async (u) => ({ ok: true, status: 200, json: async () => (/\/anon-session$/.test(String(u)) ? { token: 'anon-tok', user: { anon_number: 2, is_anon: true } } : { user: { id: 8 } }) }),
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
        setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'account-switcher.js'), 'utf8'), sandbox, { filename: 'account-switcher.js' });
    const S = sandbox.OpenVibeAccountSwitcher;
    S.init({ apiBase: 'https://openvibe.network', onSwitch() {} });
    return { S, store };
}

function navbar(storage) {
    const store = { ...storage };
    const stub = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, append() {}, prepend() {}, remove() {}, setAttribute() {}, addEventListener() {}, querySelector() { return stub(); }, querySelectorAll() { return []; } });
    global.location = { hostname: 'openvibe.live', href: 'https://openvibe.live/', protocol: 'https:', origin: 'https://openvibe.live', search: '', pathname: '/' };
    global.window = { location: global.location, addEventListener() {}, removeEventListener() {} };
    global.document = { cookie: '', head: stub(), body: stub(), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: stub, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const file = path.join(ROOT, 'navbar.js');
    delete require.cache[require.resolve(file)];
    return { nav: require(file), store };
}

(async () => {
    // The bar's own Sign out.
    {
        const { nav, store } = navbar({ [KEY]: LIST, ov_token: 'tok' });
        nav._auth.finishSignOut();
        assert.strictEqual(store[KEY], undefined, 'signing out from the bar removes this browser\'s recent searches');
    }
    // The account switcher: Sign out, and Sign out of all accounts.
    {
        const accounts = JSON.stringify([{ id: 7, username: 'ada', token: 'tok7' }, { id: 8, username: 'bo', token: 'tok8' }]);
        let { S, store } = switcher({ [KEY]: LIST, openvibe_accounts: accounts, openvibe_active_account: '7', ov_token: 'tok7' });
        S.logout();
        assert.strictEqual(store[KEY], undefined, 'Sign out removes them');

        ({ S, store } = switcher({ [KEY]: LIST, openvibe_accounts: accounts, openvibe_active_account: '7', ov_token: 'tok7' }));
        S.logoutAll();
        assert.strictEqual(store[KEY], undefined, 'Sign out of all accounts removes them');

        // Another account: the list goes; the same account again keeps it.
        ({ S, store } = switcher({ [KEY]: LIST, openvibe_accounts: accounts, openvibe_active_account: '7', ov_token: 'tok7' }));
        await S.switchTo('7');
        assert.strictEqual(store[KEY], LIST, 'the same account keeps its browser\'s list');
        await S.switchTo('8');
        assert.strictEqual(store.openvibe_active_account, '8', 'the switch happened');
        assert.strictEqual(store[KEY], undefined, 'moving to another account removes them');

        // An anonymous identity, and a new one.
        ({ S, store } = switcher({ [KEY]: LIST, openvibe_accounts: accounts, openvibe_active_account: '7', ov_token: 'tok7' }));
        await S.switchToAnon();
        assert.strictEqual(store.openvibe_active_account, 'anon_2', 'now anonymous');
        assert.strictEqual(store[KEY], undefined, 'moving to an anonymous identity removes them');
        store[KEY] = LIST;
        await S.createNewAnon();
        assert.strictEqual(store[KEY], undefined, 'a new anonymous identity starts with none');
    }
    console.log('recent-searches-leave-on-sign-out: the bar\'s sign-out, Sign out, Sign out of all, another account and anonymous all remove this browser\'s recent searches; the same account keeps them');
})().catch((e) => { console.error(e); process.exitCode = 1; });
