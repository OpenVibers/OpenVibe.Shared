'use strict';
/**
 * Web Bot Auth signer (plan-agent-web-1220 item 10, Shared half): OpenVibeBot signs its outbound
 * fetches with an Ed25519 key (RFC 9421 message signatures carried in `Signature-Agent`,
 * `Signature-Input` and `Signature`), so a receiver can tell our bot from a scraper. Unsigned
 * traffic is untouched everywhere: signing is additive, and the matching verifier is
 * annotate-only (it labels, never blocks, and never throws).
 *
 *   const { createKeyPair, signRequest, verifyRequest, importPublicKey, verifyAgent } =
 *     require('openvibe-shared/bot-auth');
 *   const keys = createKeyPair();
 *   const headers = signRequest({ method: 'GET', url: 'https://example.com/feed', keyId: 'bot-1', privateKey: keys.privateKey });
 *   verifyRequest({ method: 'GET', url: 'https://example.com/feed', headers }, keys.publicKey); // true
 *
 * Signed components: "@method", "@target-uri", and "content-type" ONLY when the request carries
 * one (an ordinary GET signs no absent header). The target-uri is canonicalized through URL
 * parsing on both sides, so a Fetch-normalized URL (lowercased host, default port dropped)
 * verifies against the URL the signer was handed.
 *
 * Trust profile (private, until the signed directory lands): verification is only as strong as
 * the caller's key source. `verifyRequest(req, key)` proves possession of the key's mate and
 * nothing about who the key belongs to. `verifyAgent(req, directory)` binds the signature to
 * identity: it reads the agent id from `Signature-Agent` and verifies only against THAT agent's
 * key from the caller-supplied directory (agent id → public JWK or KeyObject). The directory is
 * the trust root — serve it over an authenticated channel (Network's /bot.json when it lands);
 * a key accepted from anywhere else proves nothing. JWKs move through `importPublicKey`.
 *
 * Both entry points are total: `signRequest` returns null and `verifyRequest`/`verifyAgent`
 * return false/null on any malformed input, null included — never a throw.
 */

const crypto = require('crypto');

const LABEL = 'sig1';
const BASE_COMPONENTS = ['@method', '@target-uri'];
const DEFAULT_TTL_SECONDS = 300;

function createKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return {
        publicKey,
        privateKey,
        publicKeyJwk: publicKey.export({ format: 'jwk' }),
    };
}

/** A public key from a KeyObject or a JWK ({kty, crv, x, ...}); anything else is a TypeError. */
function importPublicKey(key) {
    if (key && typeof key === 'object' && typeof key.export === 'function') return key;
    if (key && typeof key === 'object' && key.kty) return crypto.createPublicKey({ key, format: 'jwk' });
    throw new TypeError('bot-auth: a public KeyObject or JWK is required');
}

function headerPresent(headers, name) {
    if (!headers) return false;
    if (typeof headers.get === 'function') return headers.get(name) != null;
    return Object.keys(headers).some((k) => k.toLowerCase() === name);
}

function headerValue(headers, name) {
    if (!headers) return '';
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
    return key ? String(headers[key] || '') : '';
}

/** The target-uri as both sides canonize it: URL-parsed when absolute (Fetch normalization converges). */
function canonicalTarget(url) {
    const raw = String(url == null ? '' : url);
    try { return new URL(raw).href; } catch { return raw; }
}

function signedComponents(headers) {
    return headerPresent(headers, 'content-type') ? [...BASE_COMPONENTS, 'content-type'] : [...BASE_COMPONENTS];
}

function signatureParams({ components, keyId, created, expires }) {
    return `(${components.map((c) => `"${c}"`).join(' ')});keyid="${keyId}";alg="ed25519";created=${created};expires=${expires}`;
}

function signatureBase(input) {
    const { method, url, headers } = input || {};
    // Back-compatible shape: {keyId, created, expires} derives the params as the signer emits them.
    let { components, params } = input || {};
    if (!params && input && input.keyId) {
        components = signedComponents(headers);
        params = signatureParams({ components, keyId: input.keyId, created: input.created, expires: input.expires });
    }
    if (!components) components = signedComponents(headers);
    const lines = [
        // RFC 9421 canonicalizes the method to lowercase; independent implementations sign that form.
        `"@method": ${String(method || 'GET').toLowerCase()}`,
        `"@target-uri": ${canonicalTarget(url)}`,
    ];
    if (components.includes('content-type')) lines.push(`"content-type": ${headerValue(headers, 'content-type')}`);
    lines.push(`"@signature-params": ${params}`);
    return lines.join('\n');
}

/**
 * Sign one request. Returns the three headers to merge into the fetch, or null on malformed
 * input. `now` is injectable for tests; `ttlSeconds` bounds the signature's life (default five
 * minutes). `privateKey` may be a KeyObject or a JWK.
 */
function signRequest(input) {
    try {
        const { method = 'GET', url, headers = {}, keyId, privateKey, now = Date.now(), ttlSeconds = DEFAULT_TTL_SECONDS } = input || {};
        if (!url || !keyId || !privateKey) return null;
        const key = privateKey && typeof privateKey === 'object' && typeof privateKey.export === 'function'
            ? privateKey : crypto.createPrivateKey({ key: privateKey, format: 'jwk' });
        const created = Math.floor(now / 1000);
        const expires = created + Math.max(1, Math.floor(ttlSeconds));
        const components = signedComponents(headers);
        const params = signatureParams({ components, keyId, created, expires });
        const base = signatureBase({ method, url, headers, components, params });
        const signature = crypto.sign(null, Buffer.from(base, 'utf8'), key).toString('base64');
        return {
            'Signature-Agent': `agent="${keyId}"`,
            'Signature-Input': `${LABEL}=${params}`,
            Signature: `${LABEL}=:${signature}:`,
        };
    } catch {
        return null;
    }
}

/**
 * Parse one `sig1` entry of Signature-Input. Parameters may appear in any legal order; the raw
 * parameter string is kept verbatim so the verifier reconstructs the base exactly as sent.
 */
function parseSignatureInput(value) {
    const text = String(value || '');
    const at = text.search(new RegExp(`(?:^|,\\s*)${LABEL}=`));
    if (at < 0) return null;
    let i = text.indexOf('=', at) + 1;
    if (text[i] !== '(') return null;
    const start = i;
    let depth = 0;
    while (i < text.length) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')') { depth--; if (depth === 0) { i++; break; } }
        i++;
    }
    if (depth !== 0) return null;
    const components = text.slice(start + 1, i - 1).trim().split(/\s+/).filter(Boolean).map((c) => c.replace(/^"|"$/g, ''));
    const params = {};
    let end = i;
    while (end < text.length && text[end] !== ',') {
        if (text[end] === ';') {
            const eq = text.indexOf('=', end);
            const stop = text.indexOf(';', end + 1);
            const comma = text.indexOf(',', end + 1);
            let pairEnd = text.length;
            if (stop >= 0) pairEnd = Math.min(pairEnd, stop);
            if (comma >= 0) pairEnd = Math.min(pairEnd, comma);
            if (eq < 0 || eq > pairEnd) break;
            const name = text.slice(end + 1, eq).trim();
            let val = text.slice(eq + 1, pairEnd).trim();
            if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
            params[name] = val;
            end = pairEnd;
        } else break;
    }
    if (!params.keyid || !/^\d+$/.test(String(params.created || '')) || !/^\d+$/.test(String(params.expires || ''))) return null;
    return {
        components,
        paramsRaw: text.slice(start, end),
        keyId: params.keyid,
        created: Number(params.created),
        expires: Number(params.expires),
    };
}

function agentIdOf(headers) {
    const m = /agent="([^"]+)"/.exec(headerValue(headers, 'signature-agent'));
    return m ? m[1] : null;
}

/**
 * Verify a signed request against the signer's public key (KeyObject or JWK). Annotate-only by
 * contract: returns false for anything off — tampered method/url/content-type, wrong key,
 * expired or not-yet-valid window, malformed headers, null input — and never throws. Callers
 * log/label, never block, on false. This proves the key's mate signed; identity binding is
 * `verifyAgent` against a trusted directory.
 */
function verifyRequest(request, publicKey, opts) {
    try {
        const { method = 'GET', url, headers = {} } = request || {};
        const { now = Date.now() } = opts || {};
        if (!publicKey || !url) return false;
        const key = importPublicKey(publicKey);
        const parsed = parseSignatureInput(headerValue(headers, 'signature-input'));
        if (!parsed) return false;
        const expected = signedComponents(headers);
        if (JSON.stringify(parsed.components) !== JSON.stringify(expected)) return false;
        const nowSeconds = Math.floor(now / 1000);
        if (nowSeconds < parsed.created || nowSeconds > parsed.expires) return false;
        const sigMatch = new RegExp(`(?:^|,\\s*)${LABEL}=:([A-Za-z0-9+/=]+):`).exec(headerValue(headers, 'signature'));
        if (!sigMatch) return false;
        const base = signatureBase({ method, url, headers, components: parsed.components, params: parsed.paramsRaw });
        return crypto.verify(null, Buffer.from(base, 'utf8'), key, Buffer.from(sigMatch[1], 'base64'));
    } catch {
        return false;
    }
}

/**
 * Verify against a trusted directory (agent id → public JWK or KeyObject): the agent named in
 * `Signature-Agent` must be in the directory and the signature must verify under that agent's
 * key. Returns the verified agent id, or null. The directory is the trust root (see header).
 */
function verifyAgent(request, directory, opts) {
    try {
        const headers = (request && request.headers) || {};
        const agent = agentIdOf(headers);
        if (!agent || !directory) return null;
        const bound = typeof directory.get === 'function' ? directory.get(agent) : directory[agent];
        if (!bound) return null;
        return verifyRequest(request, bound, opts) ? agent : null;
    } catch {
        return null;
    }
}

const COMPONENTS = [...BASE_COMPONENTS, 'content-type'];

module.exports = {
    createKeyPair, signRequest, verifyRequest, verifyAgent, importPublicKey,
    signatureBase, LABEL, COMPONENTS, DEFAULT_TTL_SECONDS,
};
