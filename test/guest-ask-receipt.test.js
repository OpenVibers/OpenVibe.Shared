'use strict';
// A guest's quota receipt (plan #329, 12-22). OpenVibe.Network's POST /api/frame/ask/guest says on every reply whether
// the question `counted` and how many are `left` today, and tells a refusal (422 guest.answer_refused, counted) and an
// empty reply (502 guest.answer_empty, not counted) from an answer. ov-guest-ask.js used to keep `left` only for an
// answer and drop both on a failure, so a page could not tell a guest what a refusal cost. Here, with Network stood in for:
//   - an answer returns `counted` and `left`; a failure carries .counted and .left;
//   - kind(err) is 'refused', 'empty', 'limited' (nothing left, or the limit) or 'failed';
//   - a 200 with no words is an empty reply, never an answer;
//   - an older Network that says neither leaves both null.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
let reply = null;
const store = new Map();
const sandbox = {
    document: { title: 'Go live', head: {} },
    location: { hostname: 'openvibe.chat', origin: 'https://openvibe.chat', pathname: '/vibe' },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    crypto: globalThis.crypto, TextEncoder, btoa, Uint8Array, Promise, Number, String, JSON, Math, Object, Error,
    fetch: async (url, o = {}) => {
        if (String(url).endsWith('/challenge')) {
            const salt = 'salt-1?expires=9999999999';
            return { ok: true, status: 200, json: async () => ({ algorithm: 'SHA-256', salt, challenge: sha(salt + 42), maxnumber: 2000, signature: 'sig' }) };
        }
        assert.equal(o.method, 'POST');
        assert.equal(JSON.parse(o.body).proof.number, 42, 'the check was solved');
        return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, json: async () => reply.body };
    },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'ov-guest-ask.js'), 'utf8'), sandbox);
const G = sandbox.OpenVibeGuestAsk;
assert.equal(typeof G.kind, 'function', 'kind() is exported');

async function failure(status, body) {
    reply = { status, body };
    try { await G.ask('Is this a question?', { site: 'chat' }); } catch (err) { return err; }
    throw new Error('expected a failure');
}

(async () => {
    reply = { status: 200, body: { answer: 'Yes.', model: 'cheap-1', counted: true, left: 2 } };
    const d = await G.ask('Is this a question?', { site: 'chat' });
    assert.deepEqual([d.answer, d.counted, d.left], ['Yes.', true, 2], 'an answer says it counted and how many are left');

    const refused = await failure(422, { error: 'Vibe will not answer that. That counted: 1 guest question left today.', code: 'guest.answer_refused', counted: true, left: 1 });
    assert.deepEqual([refused.message, refused.code, refused.counted, refused.left], ['Vibe will not answer that. That counted: 1 guest question left today.', 'guest.answer_refused', true, 1]);
    assert.equal(G.kind(refused), 'refused');
    assert.equal(G.limited(refused), false);

    const empty = await failure(502, { error: 'Vibe had no answer to that. Try asking another way. That did not count: 2 guest questions left today.', code: 'guest.answer_empty', counted: false, left: 2 });
    assert.deepEqual([empty.counted, empty.left, G.kind(empty)], [false, 2, 'empty']);

    const blank = await failure(200, { answer: '  \n', model: 'cheap-1', counted: false, left: 3 });
    assert.deepEqual([blank.code, blank.counted, blank.left, G.kind(blank)], ['guest.answer_empty', false, 3, 'empty'], 'a 200 with no words is not an answer');

    const last = await failure(422, { error: 'Vibe will not answer that. That counted: no guest questions left today.', code: 'guest.answer_refused', counted: true, left: 0 });
    assert.deepEqual([G.limited(last), G.kind(last)], [true, 'limited'], 'nothing left today: sign in, not again');

    const failed = await failure(502, { error: 'Vibe could not answer right now. Try again in a moment. That did not count: 3 guest questions left today.', code: 'guest.answer_failed', counted: false, left: 3 });
    assert.deepEqual([failed.counted, failed.left, G.kind(failed)], [false, 3, 'failed']);

    const limit = await failure(429, { error: "That was today's 3 guest questions.", code: 'guest.limit', counted: false, left: 0 });
    assert.equal(G.kind(limit), 'limited');

    const older = await failure(502, { error: 'Vibe could not answer right now.', code: 'guest.answer_failed' });
    assert.deepEqual([older.counted, older.left, G.kind(older)], [null, null, 'failed'], 'an older Network says neither');

    // A reply that is something else (a proxy, a broken upstream): a plain failure, never a TypeError's words or
    // "[object Object]" in front of the visitor, and a left that is not a count is not "nothing left".
    const PLAIN = 'Vibe could not answer right now. Try again in a moment.';
    const nullBody = await failure(502, null);
    assert.deepEqual([nullBody.message, nullBody.status, nullBody.counted, nullBody.left, G.kind(nullBody)], [PLAIN, 502, null, null, 'failed'], 'a JSON null is a plain failure');
    const nullOk = await failure(200, null);
    assert.deepEqual([nullOk.message, nullOk.status, G.kind(nullOk)], [PLAIN, 200, 'failed'], 'a 200 of JSON null is a plain failure');
    const notWords = await failure(502, { error: { message: 'upstream' }, code: 'guest.answer_failed' });
    assert.equal(notWords.message, PLAIN, 'an error that is not words is not drawn');
    const leftFalse = await failure(502, { error: PLAIN, code: 'guest.answer_failed', counted: false, left: false });
    assert.deepEqual([leftFalse.left, G.limited(leftFalse), G.kind(leftFalse)], [null, false, 'failed'], 'left: false is not "nothing left"');
    const leftTrue = await failure(502, { error: PLAIN, code: 'guest.answer_failed', counted: false, left: true });
    assert.equal(leftTrue.left, null, 'left: true is not one');
    const leftText = await failure(502, { error: PLAIN, code: 'guest.answer_failed', counted: false, left: '2' });
    assert.equal(leftText.left, 2, 'a count sent as text still reads');
    reply = { status: 200, body: { answer: 'Yes.', left: null } };
    const old = await G.ask('Is this a question?');
    assert.deepEqual([old.counted, old.left], [null, null], 'a missing left is not 0');
    assert.equal(G.kind(null), 'failed');
    console.log('guest-ask-receipt: answers, refusals, empty replies and failures carry counted and left; kind() tells them apart');
})().catch((err) => { console.error(err); process.exit(1); });
