'use strict';
/**
 * Web Bot Auth signer (plan-agent-web-1220 item 10): a signed request verifies against the bot's
 * public key; a tampered method, URL or content-type, a wrong key, an expired window or a missing
 * signature all fail verification (annotate-only: false, never a throw). Unsigned requests are
 * simply unverifiable — signing never blocks anyone.
 */
const assert = require('node:assert/strict');
const { createKeyPair, signRequest, verifyRequest } = require('../bot-auth');

const keys = createKeyPair();
assert.strictEqual(keys.publicKeyJwk.kty, 'OKP', 'Ed25519 keypair');
const now = 1_700_000_000_000;
const req = { method: 'GET', url: 'https://example.com/feed.xml', headers: { 'content-type': 'application/xml' } };
const signed = signRequest({ ...req, keyId: 'openvibe-bot-1', privateKey: keys.privateKey, now });
const headers = { ...req.headers, ...signed };

assert.match(headers['Signature-Agent'], /agent="openvibe-bot-1"/);
assert.match(headers['Signature-Input'], /sig1=\("@method" "@target-uri" "content-type"\);keyid="openvibe-bot-1";alg="ed25519"/);
assert.match(headers.Signature, /^sig1=:[A-Za-z0-9+/=]+:$/);
assert.strictEqual(verifyRequest({ ...req, headers }, keys.publicKey, { now: now + 1000 }), true, 'a correctly signed request verifies');

// Tampering any signed component fails.
assert.strictEqual(verifyRequest({ ...req, method: 'POST', headers }, keys.publicKey, { now: now + 1000 }), false, 'tampered method rejected');
assert.strictEqual(verifyRequest({ ...req, url: 'https://example.com/other.xml', headers }, keys.publicKey, { now: now + 1000 }), false, 'tampered URL rejected');
assert.strictEqual(verifyRequest({ ...req, headers: { ...headers, 'content-type': 'text/html' } }, keys.publicKey, { now: now + 1000 }), false, 'tampered content-type rejected');

// Wrong key, expired window, and unsigned traffic all fail closed (annotate-only false).
const other = createKeyPair();
assert.strictEqual(verifyRequest({ ...req, headers }, other.publicKey, { now: now + 1000 }), false, 'wrong key rejected');
assert.strictEqual(verifyRequest({ ...req, headers }, keys.publicKey, { now: now + 301_000 }), false, 'expired signature rejected');
assert.strictEqual(verifyRequest({ ...req, headers: req.headers }, keys.publicKey, { now: now + 1000 }), false, 'unsigned request does not verify (and is still served by callers)');
assert.strictEqual(verifyRequest({}, null), false, 'malformed input returns false, never throws');

// A POST with a body content-type signs and verifies the same way.
const post = { method: 'POST', url: 'https://example.com/api', headers: { 'content-type': 'application/json' } };
const postSigned = signRequest({ ...post, keyId: 'openvibe-bot-1', privateKey: keys.privateKey, now, ttlSeconds: 600 });
assert.strictEqual(verifyRequest({ ...post, headers: { ...post.headers, ...postSigned } }, keys.publicKey, { now: now + 5000 }), true);

console.log('bot-auth: signed bot verifies, tamper/expired/wrong-key/unsigned all fail closed');
console.log('all passed');

// ── Round 2: absent Content-Type is not signed; URL normalization converges; params in any order ──
{
    const getOnly = { method: 'GET', url: 'https://example.com/feed', headers: {} };
    const s1 = signRequest({ ...getOnly, keyId: 'bot-1', privateKey: keys.privateKey, now });
    assert.ok(!s1['Signature-Input'].includes('content-type'), 'a GET with no Content-Type signs no absent header');
    assert.strictEqual(verifyRequest({ ...getOnly, headers: s1 }, keys.publicKey, { now: now + 1000 }), true, 'the headerless GET verifies');
    assert.strictEqual(verifyRequest({ ...getOnly, headers: { ...s1, 'content-type': 'application/json' } }, keys.publicKey, { now: now + 1000 }), false, 'adding a Content-Type after signing breaks it (component set changed)');

    // Independent signature: hand-built base, params reordered (expires before created, alg first),
    // URL as a Fetch-normalized string (host case, default port) vs the signer's raw form.
    const crypto = require('crypto');
    const created = Math.floor(now / 1000), expires = created + 300;
    const params = `("@method" "@target-uri");alg="ed25519";expires=${expires};created=${created};keyid="bot-1"`;
    const base = `"@method": get\n"@target-uri": https://example.com/feed\n"@signature-params": ${params}`;
    const sig = crypto.sign(null, Buffer.from(base, 'utf8'), keys.privateKey).toString('base64');
    const manual = { 'Signature-Agent': 'agent="bot-1"', 'Signature-Input': `sig1=${params}`, Signature: `sig1=:${sig}:` };
    assert.strictEqual(verifyRequest({ method: 'get', url: new URL('https://EXAMPLE.com:443/feed'), headers: manual }, keys.publicKey, { now: now + 1000 }), true,
        'reordered params, lowercase method verb and a normalized URL object still verify');

    // Multiline-ish extra params and a second label do not break the sig1 parse.
    const multi = { ...manual, 'Signature-Input': `other=("@method");created=1, sig1=${params}` };
    assert.strictEqual(verifyRequest({ method: 'GET', url: 'https://example.com/feed', headers: multi }, keys.publicKey, { now: now + 1000 }), true, 'sig1 is found among other labels');
}

// ── Round 2: JWK import, directory binding, null-total entry points ──
{
    const { importPublicKey, verifyAgent } = require('../bot-auth');
    const imported = importPublicKey(keys.publicKeyJwk);
    assert.strictEqual(verifyRequest({ ...req, headers }, imported, { now: now + 1000 }), true, 'an imported JWK verifies');
    assert.strictEqual(verifyRequest({ ...req, headers }, keys.publicKeyJwk, { now: now + 1000 }), true, 'verifyRequest accepts a JWK directly');
    assert.throws(() => importPublicKey({ nope: true }), /KeyObject or JWK/, 'importPublicKey documents its input by refusing others');

    const directory = { 'openvibe-bot-1': keys.publicKeyJwk, 'someone-else': other.publicKeyJwk };
    assert.strictEqual(verifyAgent({ ...req, headers }, directory, { now: now + 1000 }), 'openvibe-bot-1', 'the directory binds the signature to its agent');
    assert.strictEqual(verifyAgent({ ...req, headers }, { 'someone-else': keys.publicKeyJwk }, { now: now + 1000 }), null, 'an agent absent from the directory is not verified, even with its key present under another name');
    assert.strictEqual(verifyAgent({ ...req, headers }, { 'openvibe-bot-1': other.publicKeyJwk }, { now: now + 1000 }), null, 'the named agent key must be the signer');

    assert.strictEqual(signRequest(null), null, 'signRequest(null) is null, never a throw');
    assert.strictEqual(signRequest(), null, 'signRequest() is null');
    assert.strictEqual(signRequest({ url: 'https://x.example/' }), null, 'a keyless sign is null');
    assert.strictEqual(verifyRequest(null, keys.publicKey), false, 'verifyRequest(null) is false');
    assert.strictEqual(verifyRequest(null, null), false);
    assert.strictEqual(verifyAgent(null, directory), null, 'verifyAgent(null) is null');
    assert.strictEqual(verifyAgent({ ...req, headers }, null), null, 'no directory, no binding');
}

console.log('bot-auth round 2: headerless GET, normalized URL, reordered params, JWK/directory binding, null-total');
