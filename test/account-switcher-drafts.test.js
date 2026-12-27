'use strict';
// The composer keeps an unsent draft per account (ov-composer.js, 12-27). Moving to another account or signing out
// in the account switcher drops every draft in this browser, so the words never wait in the next person's box. The
// file is loaded in a small fake browser, as in account-switcher-view-transition.test.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'account-switcher.js'), 'utf8');

function load(entries) {
    const store = { ...entries };
    const localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
        get length() { return Object.keys(store).length; },
        key: (i) => Object.keys(store)[i] ?? null,
    };
    const sandbox = {
        console, JSON, Object, String, Number, Math, Array, Promise, Error, URL, URLSearchParams, Date, encodeURIComponent,
        document: { cookie: '', addEventListener() {} },
        localStorage,
        location: { hostname: 'openvibe.network', protocol: 'https:', href: 'https://openvibe.network/', reload() {} },
        addEventListener() {},
        dispatchEvent() {},
        fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
        setTimeout() {}, clearTimeout() {},
        module: { exports: {} },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(SRC, sandbox, { filename: 'account-switcher.js' });
    return { api: sandbox.module.exports, store };
}
const drafts = (store) => Object.keys(store).filter((k) => k.startsWith('ov:draft:'));
const A = 'usr_00000000000000000000000001', B = 'usr_00000000000000000000000002';
const start = () => ({
    openvibe_accounts: JSON.stringify([{ id: A, username: 'a', token: 'tok_a' }, { id: B, username: 'b', token: 'tok_b' }]),
    openvibe_active_account: A,
    [`ov:draft:${A}:/#ovh-feed-composer`]: '{"t":"words","at":1}',
    'ov:composer': '{"density":"compact"}',
});

(async () => {
    // 1. Another account: the drafts go, the settings stay.
    {
        const { api, store } = load(start());
        await api.switchTo(B);
        assert.strictEqual(store.openvibe_active_account, B, 'the switch went through');
        assert.deepStrictEqual(drafts(store), [], 'no draft is left after moving to another account');
        assert.ok(store['ov:composer'], 'the composer settings stay');
    }
    // 2. The same account again keeps its draft.
    {
        const { api, store } = load(start());
        await api.switchTo(A);
        assert.deepStrictEqual(drafts(store), [`ov:draft:${A}:/#ovh-feed-composer`], 'the same account keeps its draft');
    }
    // 3. Signing out (one account, or all of them) drops every draft.
    for (const how of ['logout', 'logoutAll']) {
        const { api, store } = load(start());
        api[how]();
        assert.deepStrictEqual(drafts(store), [], `no draft is left after ${how}`);
    }
    console.log('account-switcher-drafts: another account or a sign-out drops every unsent draft; the same account keeps its own');
})().catch((e) => { console.error(e); process.exit(1); });
