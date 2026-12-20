'use strict';
/**
 * Web Bot Auth signer (plan-agent-web-1220 item 10, Shared half): OpenVibeBot signs its outbound
 * fetches with an Ed25519 key (RFC 9421 message signatures carried in `Signature-Agent`,
 * `Signature-Input` and `Signature`), so a receiver can tell our bot from a scraper without the
 * bot proving anything about persons. Unsigned traffic is untouched everywhere: signing is
 * additive, and the matching verifier is annotate-only (it labels, never blocks).
 *
 *   const { createKeyPair, signRequest, verifyRequest } = require('openvibe-shared/bot-auth');
 *   const keys = createKeyPair();
 *   const headers = signRequest({ method: 'GET', url: 'https://example.com/feed', keyId: 'bot-1', privateKey: keys.privateKey });
 *   verifyRequest({ method: 'GET', url: 'https://example.com/feed', headers }, keys.publicKey); // true
 *
 * The signed components are "@method", "@target-uri" and "content-type" (empty when the request
 * carries none), the standard RFC 9421 base with the `@signature-params` line last.
 */

const crypto = require('crypto');

const LABEL = 'sig1';
const COMPONENTS = ['@method', '@target-uri', 'content-type'];
const DEFAULT_TTL_SECONDS = 300;

function createKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return {
        publicKey,
        privateKey,
        publicKeyJwk: publicKey.export({ format: 'jwk' }),
    };
}

function headerValue(headers, name) {
    if (!headers) return '';
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
    return key ? String(headers[key] || '') : '';
}

function signatureParams({ keyId, created, expires }) {
    return `(${COMPONENTS.map((c) => `"${c}"`).join(' ')});keyid="${keyId}";alg="ed25519";created=${created};expires=${expires}`;
}

function signatureBase({ method, url, headers, keyId, created, expires }) {
    const lines = [
        `"@method": ${String(method || 'GET').toUpperCase()}`,
        `"@target-uri": ${String(url)}`,
        `"content-type": ${headerValue(headers, 'content-type')}`,
        `"@signature-params": ${signatureParams({ keyId, created, expires })}`,
    ];
    return lines.join('\n');
}

/**
 * Sign one request. Returns the three headers to merge into the fetch. `now` is injectable for
 * tests; `ttlSeconds` bounds the signature's life (default five minutes).
 */
function signRequest({ method = 'GET', url, headers = {}, keyId, privateKey, now = Date.now(), ttlSeconds = DEFAULT_TTL_SECONDS }) {
    if (!url) throw new TypeError('bot-auth: url is required');
    if (!keyId) throw new TypeError('bot-auth: keyId is required');
    if (!privateKey) throw new TypeError('bot-auth: privateKey is required');
    const created = Math.floor(now / 1000);
    const expires = created + Math.max(1, Math.floor(ttlSeconds));
    const base = signatureBase({ method, url, headers, keyId, created, expires });
    const signature = crypto.sign(null, Buffer.from(base, 'utf8'), privateKey).toString('base64');
    return {
        'Signature-Agent': `agent="${keyId}"`,
        'Signature-Input': `${LABEL}=${signatureParams({ keyId, created, expires })}`,
        Signature: `${LABEL}=:${signature}:`,
    };
}

function parseSignatureInput(value) {
    const m = new RegExp(`(?:^|,\\s*)${LABEL}=\\(([^)]*)\\)((?:;[^,;]+(?:="[^"]*"|=[^;,]+))*);created=(\\d+);expires=(\\d+)`).exec(String(value || ''));
    if (!m) return null;
    const keyid = /keyid="([^"]+)"/.exec(m[2]);
    if (!keyid) return null;
    return { components: m[1].trim().split(/\s+/).map((c) => c.replace(/^"|"$/g, '')), params: m[2], keyId: keyid[1], created: Number(m[3]), expires: Number(m[4]) };
}

/**
 * Verify a signed request against the signer's public key. Annotate-only by contract: this
 * returns false for anything off — tampered method/url/content-type, wrong key, expired or
 * not-yet-valid window, malformed headers — and callers log/label, never block, on false.
 */
function verifyRequest({ method = 'GET', url, headers = {} } = {}, publicKey, { now = Date.now() } = {}) {
    try {
        if (!publicKey || !url) return false;
        const parsed = parseSignatureInput(headerValue(headers, 'signature-input'));
        if (!parsed) return false;
        if (JSON.stringify(parsed.components) !== JSON.stringify(COMPONENTS)) return false;
        const nowSeconds = Math.floor(now / 1000);
        if (nowSeconds < parsed.created || nowSeconds > parsed.expires) return false;
        const sigMatch = new RegExp(`(?:^|,\\s*)${LABEL}=:([A-Za-z0-9+/=]+):`).exec(headerValue(headers, 'signature'));
        if (!sigMatch) return false;
        const base = signatureBase({ method, url, headers, keyId: parsed.keyId, created: parsed.created, expires: parsed.expires });
        return crypto.verify(null, Buffer.from(base, 'utf8'), publicKey, Buffer.from(sigMatch[1], 'base64'));
    } catch {
        return false;
    }
}

module.exports = { createKeyPair, signRequest, verifyRequest, signatureBase, LABEL, COMPONENTS, DEFAULT_TTL_SECONDS };
