'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scripts = ['footer.js', 'navbar.js'].map(file =>
    new vm.Script(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { filename: file }));
const host = 'fixture.invalid', key = 'ov_frame_v2';
const cards = Array.from({ length: 13 }, (_, i) => ({ id: 'card-' + i }));
const ids = Array.from({ length: 41 }, (_, i) => 'site-' + i);
const next = { id: 'more' }, menu = { beacon: 'https://fixture.invalid/beacon' };

function page(order, storage, response) {
    let requests = 0;
    const ctx = vm.createContext({ URL, location: { hostname: host }, localStorage: {
        getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v),
    }, fetch: async () => { requests++; return response; } });
    vm.runInContext('globalThis.window = globalThis', ctx);
    ctx.addEventListener = () => {};
    ctx.document = { readyState: 'loading', addEventListener() {}, querySelector: () => null };
    scripts[order[0]].runInContext(ctx);
    const frame = ctx.OpenVibeFrame;
    scripts[order[1]].runInContext(ctx);
    assert.equal(ctx.OpenVibeFrame, frame, 'the second script reuses the first Frame');
    return { frame, requests: () => requests };
}
async function check(order, fields, expected) {
    const storage = new Map();
    const response = { ok: true, json: async () => ({ nav: [], ...fields }) };
    const first = page(order, storage, response);
    const fresh = await first.frame.refresh();
    assert.equal(first.requests(), 1);
    const saved = JSON.parse(storage.get(key));
    assert.equal(saved.host, host);
    const { cards, next, discover_ids, menu } = saved.data;
    assert.deepEqual({ cards, next, discover_ids, menu }, expected, 'both writers preserve the same menu fields');
    assert.deepEqual(JSON.parse(JSON.stringify(fresh)), saved.data);
    const second = page(order.slice().reverse(), storage, { ok: false });
    assert.deepEqual(JSON.parse(JSON.stringify(second.frame.get())), saved.data, 'other loader reads the same cache');
    assert.equal(second.requests(), 0, 'fresh saved data needs no fetch');
    storage.set(key, JSON.stringify({ ...saved, at: 0 }));
    assert.deepEqual(JSON.parse(JSON.stringify(second.frame.get())), saved.data, 'stale data is readable during refresh');
    assert.equal(await second.frame.refresh(), null);
    assert.equal(second.requests(), 1, 'the in-flight refresh is shared');
    assert.deepEqual(JSON.parse(storage.get(key)).data, saved.data, 'failed refresh does not wipe menu data');
}
(async () => {
    for (const order of [[0, 1], [1, 0]]) {
        await check(order, { cards, next, discover_ids: ids, menu: { ...menu, extra: 1 } },
            { cards: cards.slice(0, 12), next, discover_ids: ids.slice(0, 40), menu });
        const empty = { cards: [], next: null, discover_ids: [], menu: null };
        await check(order, {}, empty);
        await check(order, { cards: {}, next: 'wrong', discover_ids: 1, menu: { beacon: 'http://fixture.invalid' } }, empty);
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
