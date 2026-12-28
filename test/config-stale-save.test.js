'use strict';
// A settings save or a rollback is made on the revision its checks read, or not at all: when a secret write (or any other change) lands
// while it waits its turn, it answers 409 config.stale and the secret stays.
const assert = require('assert');
const crypto = require('crypto');
let createDb;
try { ({ createDb } = require('openvibe-sdk/db')); } catch { console.log('config-stale-save: skipped (openvibe-sdk not installed)'); process.exit(0); }
const express = require('express');
const { configSchema } = require('../config-pg');
const { createConfigStore, adminRoutes } = require('../config');

const USER = { type: 'user', id: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ' };
const SECRET = 'MADE-UP-KEY-1a2b3c4d5e';
const SECRET2 = 'MADE-UP-KEY-9f8e7d6c5b';
const SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: { provider: { type: 'string' }, timeout: { type: 'integer' }, api_key: { type: 'string' } },
};

(async () => {
    const db = createDb({ pglite: true, log: { log() {}, warn() {} } });
    await db.query(configSchema());
    let hold = null;
    const store = await createConfigStore({
        db, service: 'live', namespace: 'live.stale', schema: SCHEMA, keks: { current: 'k1', keys: { k1: crypto.randomBytes(32) } },
        classify: (k) => (/_key$/.test(k) ? 'secret' : undefined),
        onActivate: async () => { if (hold) await hold; },
        log: () => {},
    });
    await store.apply({ provider: 'p' }, { actor: USER });

    // Each write tells when it has asked for its turn.
    const asked = [];
    for (const name of ['apply', 'setSecret', 'rollback']) {
        const real = store[name];
        store[name] = (...a) => { asked.push(name); return real(...a); };
    }
    const app = express();
    app.use(express.json());
    adminRoutes([store], { requireAdmin: (_q, _s, next) => next(), requireFresh: () => true, actor: () => USER }).mount(app);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const call = async (method, path, body) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/config/live.stale${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        return { status: res.status, body: await res.json() };
    };
    const until = async (names) => { for (let i = 0; i < 500 && !names.every((n) => asked.includes(n)); i += 1) await new Promise((r) => setTimeout(r, 5)); };
    // Another activation holds the store's turn while two admins act.
    const busy = () => {
        let release;
        hold = new Promise((r) => { release = r; });
        const running = store.apply({ timeout: Math.floor(Math.random() * 1000) + 1 }, { merge: true, actor: USER });
        return { running, release: () => { hold = null; release(); } };
    };

    try {
        // A sets a secret; B, meanwhile, saves the whole form, which never held the secret.
        let b = busy(); asked.length = 0;
        const secret = call('PUT', '/secrets/api_key', { value: SECRET, reason: 'new key' });
        await until(['setSecret']);
        const save = call('POST', '', { values: { provider: 'q' }, reason: 'the whole form' });
        await until(['setSecret', 'apply']);
        b.release(); await b.running;
        const [a, form] = await Promise.all([secret, save]);
        assert.strictEqual(a.status, 200, JSON.stringify(a.body));
        assert.strictEqual(form.status, 409, `the save checked against an older revision is refused: ${JSON.stringify(form.body)}`);
        assert.strictEqual(form.body.code, 'config.stale');
        assert.strictEqual(store.get('api_key'), SECRET, 'the secret stays');
        assert.strictEqual(store.get('provider'), 'p');

        // Saved again on what is there now, it goes in; a merge keeps the secret, as before.
        const again = await call('POST', '', { values: { provider: 'q' }, merge: true, reason: 'again' });
        assert.strictEqual(again.status, 200, JSON.stringify(again.body));
        assert.strictEqual(store.get('provider'), 'q');
        assert.strictEqual(store.get('api_key'), SECRET);

        // A rollback whose checks ran before a secret write is refused the same way.
        b = busy(); asked.length = 0;
        const rotate = call('PUT', '/secrets/api_key', { value: SECRET2, reason: 'rotated' });
        await until(['setSecret']);
        const back = call('POST', '/rollback', { reason: 'undo' });
        await until(['setSecret', 'rollback']);
        b.release(); await b.running;
        const [r, rb] = await Promise.all([rotate, back]);
        assert.strictEqual(r.status, 200, JSON.stringify(r.body));
        assert.strictEqual(rb.status, 409, `the rollback checked against an older revision is refused: ${JSON.stringify(rb.body)}`);
        assert.strictEqual(rb.body.code, 'config.stale');
        assert.strictEqual(store.get('api_key'), SECRET2, 'the rotated secret stays');

        // Nothing in between: a rollback goes in.
        const quiet = await call('POST', '/rollback', { reason: 'undo the rotation' });
        assert.strictEqual(quiet.status, 200, JSON.stringify(quiet.body));
        assert.strictEqual(store.get('api_key'), SECRET);

        // The store's own callers: an expected revision that is not the active one is stale; a bad one is refused.
        await assert.rejects(store.apply({ provider: 'z' }, { merge: true, actor: USER, expectedRevision: store.revision() - 1 }), (e) => e.code === 'config.stale');
        await assert.rejects(store.apply({ provider: 'z' }, { merge: true, actor: USER, expectedRevision: 'latest' }), (e) => e.code === 'config.bad_request');
        assert.strictEqual(store.get('provider'), 'q');
        const ok = await store.apply({ provider: 'z' }, { merge: true, actor: USER, expectedRevision: store.revision() });
        assert.strictEqual(ok.state, 'active');
        assert.strictEqual(store.get('provider'), 'z');
        console.log('config-stale-save: ok');
    } finally {
        server.close();
        await db.close?.();
    }
})().catch((e) => { console.error(e); process.exit(1); });
