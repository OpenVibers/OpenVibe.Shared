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
