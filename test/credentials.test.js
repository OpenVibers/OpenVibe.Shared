'use strict';
/**
 * The C2PA structural verifier (credentials.js) against a real c2patool-signed JPEG
 * (test/fixtures/c2pa-signed.jpg: a 320x180 ffmpeg frame signed by c2patool 0.29.1 with a throwaway
 * mini-CA chain; creator 'OpenVibe Media pipeline', one c2pa.edited action). Stripped and tampered
 * variants are derived from it here, so the fixture is the only binary committed.
 *
 *   node test/credentials.test.js
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { verifyCredentials, decodeCbor } = require('../credentials.js');

const signed = fs.readFileSync(path.join(__dirname, 'fixtures', 'c2pa-signed.jpg'));

/** The fixture's JUMBF store (the superbox from its LBox), joined from its APP11 segments. */
function storeOf(bytes) {
    const segs = app11(bytes).segs;
    return Buffer.concat(segs.map((seg, k) => (k ? seg.subarray(16) : seg.subarray(8))));
}
function app11(bytes) {
    const segs = [];
    let i = 2, first = -1, end = -1;
    while (bytes[i + 1] !== 0xDA) {
        const len = bytes.readUInt16BE(i + 2);
        if (bytes[i + 1] === 0xEB) { if (first < 0) first = i; end = i + 2 + len; segs.push(bytes.subarray(i + 4, i + 2 + len)); }
        i += 2 + len;
    }
    return { segs, first, end };
}
/**
 * The picture with `store` written back as APP11 segments in place of its own, each carrying `sizes[k]` store bytes
 * (the rest in the last). Every segment repeats CI, En, its sequence number and the superbox's LBox + TBox.
 */
function withStore(bytes, store, sizes = []) {
    const { segs, first, end } = app11(bytes);
    const head = segs[0].subarray(0, 4);
    const out = [];
    let at = 0;
    for (let z = 1; at < store.length; z++) {
        const take = Math.min(sizes[z - 1] || 64000, store.length - at);
        const seq = Buffer.alloc(4); seq.writeUInt32BE(z);
        const body = Buffer.concat([head, seq, z > 1 ? store.subarray(0, 8) : Buffer.alloc(0), store.subarray(at, at + take)]);
        const marker = Buffer.from([0xFF, 0xEB, 0, 0]); marker.writeUInt16BE(body.length + 2, 2);
        out.push(marker, body);
        at += take;
    }
    return Buffer.concat([bytes.subarray(0, first), ...out, bytes.subarray(end)]);
}
const sha = (b) => crypto.createHash('sha256').update(b).digest();
/** [start, end) of the jumb box holding the assertion labelled `label`, inside `box`. */
function assertionSpan(box, label) {
    const jumd = box.indexOf(Buffer.from(label + '\0')) - 25;
    return [jumd, jumd - 8 + box.readUInt32BE(jumd - 8)];
}

/** The fixture with its APP11/JUMBF segments removed (the picture c2patool started from). */
function stripJumbf(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
        if (bytes[i] !== 0xFF) { out.push(bytes[i]); i++; continue; }
        const m = bytes[i + 1];
        if (m === 0xDA || m === 0xD9) { out.push(bytes.subarray(i)); break; }
        if (m === 0xD8 || (m >= 0xD0 && m <= 0xD9)) { out.push(bytes.subarray(i, i + 2)); i += 2; continue; }
        const len = bytes.readUInt16BE(i + 2);
        if (m !== 0xEB) out.push(bytes.subarray(i, i + 2 + len));
        i += 2 + len;
    }
    return Buffer.concat(out.map((c) => Buffer.from(c)));
}

(async () => {
    // Signed fixture: structure + both bindings verify; the extract reads creator, action and title.
    const ok = await verifyCredentials(signed);
    assert.strictEqual(ok.status, 'hashes-match', JSON.stringify(ok));
    assert.strictEqual(ok.bindingOk, true);
    assert.strictEqual(ok.assertionsOk, true);
    assert.strictEqual(ok.creatorTool, 'OpenVibe Media pipeline');
    assert.strictEqual(ok.title, 'c2pa verifier fixture');
    assert.ok(ok.actions.some((a) => a.action === 'c2pa.edited' && a.agent === 'OpenVibe Media pipeline'), JSON.stringify(ok.actions));
    assert.strictEqual(ok.hasSignature, true);
    assert.strictEqual(ok.signatureVerified, false, 'the COSE signature is reported unverified, honestly');

    // Stripped of its credential: unsigned, nothing claimed, no chip in the player.
    const stripped = stripJumbf(signed);
    assert.ok(stripped.length < signed.length && stripped[0] === 0xFF && stripped[1] === 0xD8);
    const none = await verifyCredentials(stripped);
    assert.strictEqual(none.status, 'unsigned');
    assert.strictEqual(none.creatorTool, undefined);

    // One flipped byte in the picture data: the asset binding catches it.
    const tamperedAsset = Buffer.from(signed);
    tamperedAsset[tamperedAsset.length - 50] ^= 0xFF;
    const badAsset = await verifyCredentials(tamperedAsset);
    assert.strictEqual(badAsset.status, 'invalid');
    assert.strictEqual(badAsset.bindingOk, false);
    assert.match(badAsset.reason, /asset hash/);

    // One flipped byte inside an assertion: the claim-hash binding catches it.
    const at = signed.indexOf('OpenVibe Media pipeline');
    assert.ok(at > 0);
    const tamperedAssertion = Buffer.from(signed);
    tamperedAssertion[at + 3] = 0x58; // 'e' → 'X'
    const badAssertion = await verifyCredentials(tamperedAssertion);
    assert.strictEqual(badAssertion.status, 'invalid');
    assert.strictEqual(badAssertion.assertionsOk, false);
    assert.match(badAssertion.reason, /assertion/);

    // The store crosses APP11 segments at whatever byte the signer's segment size lands on. Split inside an
    // assertion the claim names (same bytes, same exclusion), it still matches: each later segment's repeated
    // LBox + TBox is a header, not store bytes.
    const store = storeOf(signed);
    for (const label of ['c2pa.ingredient.v3', 'c2pa.actions.v2__1']) {
        const [s, e] = assertionSpan(store, label);
        const split = withStore(signed, store, [Math.floor((s + e) / 2)]);
        assert.strictEqual(split.length, signed.length);
        assert.strictEqual((await verifyCredentials(split)).status, 'hashes-match', `split inside ${label}`);
    }

    // Thumbnails are part of the claim too: a changed byte in the claim thumbnail is caught.
    const [ts, te] = assertionSpan(store, 'c2pa.thumbnail.claim');
    const thumbTampered = Buffer.from(store);
    thumbTampered[te - 200] ^= 0xFF;
    const badThumb = await verifyCredentials(withStore(signed, thumbTampered));
    assert.ok(te - 200 > ts);
    assert.strictEqual(badThumb.status, 'invalid');
    assert.match(badThumb.reason, /assertion/);

    // A signed source becomes the parent: its manifest stays in the store, ahead of the active (last) one. Only
    // the active manifest describes this file, so the parent's own hash.data (for the parent file) is not used.
    const manifestLen = store.readUInt32BE(38);
    const parent = Buffer.from(store.subarray(38, 38 + manifestLen));
    const urn = parent.indexOf('urn:c2pa:');
    parent[urn + 9] = parent[urn + 9] === 0x30 ? 0x31 : 0x30;              // another manifest id
    const active = Buffer.from(store.subarray(38, 38 + manifestLen));
    const newStoreLen = 38 + parent.length + active.length;
    const segments = Math.ceil(newStoreLen / 64000);
    const app11Len = newStoreLen + segments * 12 + (segments - 1) * 8;      // marker+length+CI+En+Z, repeated box headers
    const [hs, he] = assertionSpan(active, 'c2pa.hash.data');
    const oldHash = sha(active.subarray(hs, he));
    const lengthAt = active.indexOf(Buffer.from([0x66, ...Buffer.from('length'), 0x1a]), hs) + 8;
    assert.strictEqual(active.readUInt32BE(lengthAt), signed.length - stripJumbf(signed).length);
    active.writeUInt32BE(app11Len, lengthAt);                               // the exclusion now covers the larger store
    const hashAt = active.indexOf(oldHash, he);
    assert.ok(hashAt > he);
    sha(active.subarray(hs, he)).copy(active, hashAt);                      // the active claim names the new hash.data
    const twoStore = Buffer.concat([store.subarray(0, 38), parent, active]);
    twoStore.writeUInt32BE(twoStore.length, 0);
    const withParent = withStore(signed, twoStore);
    assert.strictEqual(withParent.length - stripJumbf(withParent).length, app11Len);
    const two = await verifyCredentials(withParent);
    assert.strictEqual(two.status, 'hashes-match', JSON.stringify(two));
    assert.strictEqual(two.creatorTool, 'OpenVibe Media pipeline');
    // and the active manifest's own binding still decides: a changed picture byte fails it.
    const twoTampered = Buffer.from(withParent);
    twoTampered[twoTampered.length - 50] ^= 0xFF;
    assert.strictEqual((await verifyCredentials(twoTampered)).status, 'invalid');

    // Truncated credential and non-JPEG bytes: broken structure is invalid, non-JPEG is unsigned.
    assert.strictEqual((await verifyCredentials(signed.subarray(0, signed.length - 40000))).status, 'invalid');
    assert.strictEqual((await verifyCredentials(Buffer.from('not an image'))).status, 'unsigned');
    assert.strictEqual((await verifyCredentials(Buffer.alloc(0))).status, 'unsigned');

    // The CBOR reader decodes the claim shapes it must (maps, arrays, text, bytes, ints, bool/null).
    assert.deepStrictEqual(decodeCbor(Buffer.from([0xa2, 0x61, 0x61, 0x01, 0x61, 0x62, 0x82, 0x20, 0xf5])), { a: 1, b: [-1, true] });
    assert.strictEqual(decodeCbor(Buffer.from([0x63, 0x61, 0x62, 0x63])), 'abc');
    assert.deepStrictEqual([...decodeCbor(Buffer.from([0x43, 1, 2, 3]))], [1, 2, 3]);

    console.log('credentials: signed fixture hashes match at any segment split and beside a parent manifest; stripped is unsigned; tampering is invalid');
})().catch((err) => { console.error(err); process.exit(1); });
