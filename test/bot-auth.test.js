'use strict';
/**
 * bot-auth signer (plan-agent-web-1220 item 10; OpenVibe's internal profile — see bot-auth.js):
 * a signed request verifies against the bot's
 * public key; a tampered method, URL or content-type, a wrong key, an expired window or a missing
 * signature all fail verification (annotate-only: false, never a throw). Unsigned requests are
 * simply unverifiable — signing never blocks anyone.
 */
const assert = require('node:assert/strict');
const { createKeyPair, signRequest, verifyRequest } = require('../bot-auth');
const fs = require('node:fs');
const path = require('node:path');
assert.match(fs.readFileSync(path.join(__dirname, '..', 'bot-auth.js'), 'utf8'),
    /INTERNAL PROFILE — NOT IETF WEB BOT AUTH WIRE COMPATIBILITY/,
    'the header names this an internal profile, not IETF wire compatibility');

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
    const base = `"@method": GET\n"@target-uri": https://example.com/feed\n"@signature-params": ${params}`;
    const sig = crypto.sign(null, Buffer.from(base, 'utf8'), keys.privateKey).toString('base64');
    const manual = { 'Signature-Agent': 'agent="bot-1"', 'Signature-Input': `sig1=${params}`, Signature: `sig1=:${sig}:` };
    assert.strictEqual(verifyRequest({ method: 'GET', url: new URL('https://EXAMPLE.com:443/feed'), headers: manual }, keys.publicKey, { now: now + 1000 }), true,
        'reordered params and a normalized URL object still verify');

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

// ── Round 3: transmitted-form signing, quoted metadata, keyid binding ──
{
    const { verifyAgent } = require('../bot-auth');
    // Independent signature again, now RFC-correct: uppercase @method, fragment-free target.
    const crypto = require('crypto');
    const created2 = Math.floor(now / 1000), expires2 = created2 + 300;
    const params2 = `("@method" "@target-uri");created=${created2};keyid="bo;t=1";expires=${expires2};alg="ed25519"`;
    const base2 = `"@method": POST\n"@target-uri": https://example.com/submit?q=1\n"@signature-params": ${params2}`;
    const sig2 = crypto.sign(null, Buffer.from(base2, 'utf8'), keys.privateKey).toString('base64');
    const h2 = { 'Signature-Agent': 'agent="bo;t=1"', 'Signature-Input': `sig1=${params2}`, Signature: `sig1=:${sig2}:` };
    assert.strictEqual(verifyRequest({ method: 'POST', url: 'https://EXAMPLE.com:443/submit?q=1#frag', headers: h2 }, keys.publicKey, { now: now + 1000 }), true,
        'quoted keyid with ; and =, fragment and default port all verify as transmitted');

    // Header whitespace is signed as transmitted (trimmed), not as handed over.
    const ws = signRequest({ method: 'POST', url: 'https://example.com/x', headers: { 'content-type': '  application/json  ' }, keyId: 'bot-1', privateKey: keys.privateKey, now });
    assert.strictEqual(verifyRequest({ method: 'POST', url: 'https://example.com/x', headers: { ...ws, 'content-type': 'application/json' } }, keys.publicKey, { now: now + 1000 }), true, 'padded Content-Type verifies trimmed');

    // Automatic Content-Type for a string body is signed and verifies against transmitted headers.
    const auto = signRequest({ method: 'POST', url: 'https://example.com/x', body: 'hello', keyId: 'bot-1', privateKey: keys.privateKey, now });
    assert.ok(auto['Signature-Input'].includes('content-type'), 'a string body signs the automatic Content-Type');
    assert.strictEqual(verifyRequest({ method: 'POST', url: 'https://example.com/x', headers: { ...auto, 'content-type': 'text/plain;charset=UTF-8' } }, keys.publicKey, { now: now + 1000 }), true, 'and verifies against the transmitted header');

    // Fragment never reaches the wire: signing with one verifies without it.
    const frag = signRequest({ method: 'GET', url: 'https://example.com/feed#section', keyId: 'bot-1', privateKey: keys.privateKey, now });
    assert.strictEqual(verifyRequest({ method: 'GET', url: 'https://example.com/feed', headers: frag }, keys.publicKey, { now: now + 1000 }), true, 'the fragment is excluded on both sides');

    // Keyid binding: the signed key identifier must name the directory entry's key.
    const boundReq = { method: 'POST', url: 'https://example.com/submit?q=1', headers: h2 };
    assert.strictEqual(verifyAgent(boundReq, { 'bo;t=1': { key: keys.publicKeyJwk, keyId: 'other-key' } }, { now: now + 1000 }), null, 'a keyid naming a different key is not the directory entry');
    assert.strictEqual(verifyAgent(boundReq, { 'bo;t=1': { key: keys.publicKeyJwk, keyId: 'bo;t=1' } }, { now: now + 1000 }), 'bo;t=1', 'the bound entry verifies and returns the agent');
    assert.strictEqual(verifyAgent(boundReq, { 'bo;t=1': keys.publicKeyJwk }, { now: now + 1000 }), 'bo;t=1', 'a bare-key entry binds the keyid to the agent id by default');
}

console.log('bot-auth round 3: RFC method case, transmitted-form signing, SF quoted params, keyid binding');
