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
const fs = require('fs');
const path = require('path');
const { verifyCredentials, decodeCbor } = require('../credentials.js');

const signed = fs.readFileSync(path.join(__dirname, 'fixtures', 'c2pa-signed.jpg'));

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

    // Truncated credential and non-JPEG bytes: broken structure is invalid, non-JPEG is unsigned.
    assert.strictEqual((await verifyCredentials(signed.subarray(0, signed.length - 40000))).status, 'invalid');
    assert.strictEqual((await verifyCredentials(Buffer.from('not an image'))).status, 'unsigned');
    assert.strictEqual((await verifyCredentials(Buffer.alloc(0))).status, 'unsigned');

    // The CBOR reader decodes the claim shapes it must (maps, arrays, text, bytes, ints, bool/null).
    assert.deepStrictEqual(decodeCbor(Buffer.from([0xa2, 0x61, 0x61, 0x01, 0x61, 0x62, 0x82, 0x20, 0xf5])), { a: 1, b: [-1, true] });
    assert.strictEqual(decodeCbor(Buffer.from([0x63, 0x61, 0x62, 0x63])), 'abc');
    assert.deepStrictEqual([...decodeCbor(Buffer.from([0x43, 1, 2, 3]))], [1, 2, 3]);

    console.log('credentials: signed fixture hashes match, stripped is unsigned, both tamper kinds are invalid');
})().catch((err) => { console.error(err); process.exit(1); });
