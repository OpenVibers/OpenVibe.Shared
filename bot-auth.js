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
    // Header values are signed as transmitted: fetch strips leading/trailing optional whitespace.
    if (typeof headers.get === 'function') return String(headers.get(name) || '').trim();
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
    return key ? String(headers[key] || '').trim() : '';
}

/** The headers as the request goes out: Fetch adds an automatic Content-Type for a string body
 *  when none was set, and that transmitted header is part of what gets signed and verified. */
function transmittedHeaders(headers, body) {
    const base = headers || {};
    if (typeof body === 'string' && body.length && !headerPresent(base, 'content-type')) {
        if (typeof base.get === 'function') {
            const merged = {};
            base.forEach((v, k) => { merged[k] = v; });
            merged['content-type'] = 'text/plain;charset=UTF-8';
            return merged;
        }
        return { ...base, 'content-type': 'text/plain;charset=UTF-8' };
    }
    return base;
}

/** The target-uri as both sides canonize it: URL-parsed when absolute (Fetch normalization converges). */
function canonicalTarget(url) {
    const raw = String(url == null ? '' : url);
    try {
        const u = new URL(raw);
        u.hash = ''; // a fragment is never transmitted; the signed target excludes it
        return u.href;
    } catch { return raw.split('#')[0]; }
}

function signedComponents(headers) {
    return headerPresent(headers, 'content-type') ? [...BASE_COMPONENTS, 'content-type'] : [...BASE_COMPONENTS];
}

function signatureParams({ components, keyId, created, expires }) {
    const quoted = String(keyId).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `(${components.map((c) => `"${c}"`).join(' ')});keyid="${quoted}";alg="ed25519";created=${created};expires=${expires}`;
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
        // RFC 9421 §2.2.1: the @method derived value is the method token as sent (uppercase verbs
        // sign uppercase); independent implementations sign that form.
        `"@method": ${String(method || 'GET').toUpperCase()}`,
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
        const { method = 'GET', url, headers = {}, body = null, keyId, privateKey, now = Date.now(), ttlSeconds = DEFAULT_TTL_SECONDS } = input || {};
        if (!url || !keyId || !privateKey) return null;
        const key = privateKey && typeof privateKey === 'object' && typeof privateKey.export === 'function'
            ? privateKey : crypto.createPrivateKey({ key: privateKey, format: 'jwk' });
        const created = Math.floor(now / 1000);
        const expires = created + Math.max(1, Math.floor(ttlSeconds));
        const sent = transmittedHeaders(headers, body);
        const components = signedComponents(sent);
        const params = signatureParams({ components, keyId, created, expires });
        const base = signatureBase({ method, url, headers: sent, components, params });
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
 * Minimal RFC 8941 Structured Fields dictionary parser, just deep enough for Signature-Input /
 * Signature: quoted strings with escapes, byte sequences, numbers, tokens, inner lists, and
 * parameters in any order — a quoted keyid carrying ';' or '=' must not break the parse.
 * Returns a Map name -> { value, inner, params: Map }, or null when malformed.
 */
function parseSFDict(text) {
    const src = String(text || '');
    let i = 0;
    const out = new Map();
    const skipWs = () => { while (src[i] === ' ' || src[i] === '\t') i++; };
    const parseToken = () => {
        const m = /^[A-Za-z*][A-Za-z0-9!#$%&'*+\-.^_`|~]*/.exec(src.slice(i));
        if (!m) return null;
        i += m[0].length;
        return m[0];
    };
    const parseString = () => {
        if (src[i] !== '"') return null;
        i++;
        let outStr = '';
        while (i < src.length) {
            const c = src[i++];
            if (c === '"') return outStr;
            if (c === '\\') {
                const n = src[i++];
                if (n !== '\\' && n !== '"') return null;
                outStr += n;
            } else outStr += c;
        }
        return null;
    };
    const parseValue = () => {
        if (src[i] === '"') return { kind: 'string', value: parseString() };
        if (src[i] === ':') {
            const end = src.indexOf(':', i + 1);
            if (end < 0) return null;
            const b64 = src.slice(i + 1, end);
            i = end + 1;
            return /^[A-Za-z0-9+/=]*$/.test(b64) ? { kind: 'bytes', value: b64 } : null;
        }
        if (src[i] === '(') {
            i++;
            const items = [];
            for (;;) {
                skipWs();
                if (src[i] === ')') { i++; break; }
                const item = parseValue();
                if (!item) return null;
                // Inner-list quirk: parameters on items are skipped to the next item boundary.
                while (src[i] === ';') { i++; parseToken(); if (src[i] === '=') { i++; if (!parseValue()) return null; } skipWs(); }
                items.push(item);
                skipWs();
            }
            return { kind: 'inner', value: items };
        }
        const num = /^-?\d+(?:\.\d+)?/.exec(src.slice(i));
        if (num) { i += num[0].length; return { kind: 'number', value: num[0] }; }
        const tok = parseToken();
        return tok == null ? null : { kind: 'token', value: tok };
    };
    const parseParams = () => {
        const params = new Map();
        while (src[i] === ';') {
            i++;
            skipWs();
            const name = parseToken();
            if (name == null) return null;
            let value = { kind: 'token', value: '?1' };
            if (src[i] === '=') {
                i++;
                value = parseValue();
                if (!value) return null;
            }
            params.set(name.toLowerCase(), value);
        }
        // Raw span of the parameter block follows the caller's own bookkeeping via indexByName.
        return params;
    };
    while (i < src.length) {
        skipWs();
        if (i >= src.length) break;
        const name = parseToken();
        if (name == null) return null;
        let parsed = { kind: 'token', value: '?1' };
        if (src[i] === '=') {
            i++;
            parsed = parseValue();
            if (!parsed) return null;
        }
        const params = parseParams();
        if (params == null) return null;
        out.set(name.toLowerCase(), { ...parsed, params });
        skipWs();
        if (src[i] === ',') { i++; continue; }
        if (i < src.length) return null;
    }
    return out;
}

/**
 * Parse one `sig1` entry of Signature-Input. Parameters may appear in any legal order; the raw
 * parameter string is kept verbatim so the verifier reconstructs the base exactly as sent.
 */
function parseSignatureInput(value) {
    const dict = parseSFDict(value);
    const entry = dict && dict.get(LABEL);
    if (!entry || entry.kind !== 'inner') return null;
    const components = entry.value.map((v) => (v.kind === 'string' || v.kind === 'token' ? String(v.value) : null));
    if (components.some((c) => c == null) || !components.length) return null;
    const p = entry.params;
    const keyId = p.get('keyid') && p.get('keyid').kind === 'string' ? p.get('keyid').value : null;
    const createdRaw = p.get('created') && p.get('created').kind === 'number' ? p.get('created').value : null;
    const expiresRaw = p.get('expires') && p.get('expires').kind === 'number' ? p.get('expires').value : null;
    if (!keyId || !/^\d+$/.test(createdRaw || '') || !/^\d+$/.test(expiresRaw || '')) return null;
    // The verbatim @signature-params line: this label's own '(...)' plus its parameters, exactly as
    // sent — find it by scanning for the label outside the parser's normalized view.
    const text = String(value || '');
    const at = text.search(new RegExp(`(?:^|,\\s*)${LABEL}=`));
    if (at < 0) return null;
    const start = text.indexOf('(', at);
    let depth = 0;
    let end = start;
    let inStr = false;
    while (end < text.length) {
        const c = text[end];
        if (inStr) { if (c === '\\') end++; else if (c === '"') inStr = false; }
        else if (c === '"') inStr = true;
        else if (c === '(') depth++;
        else if (c === ')') { depth--; if (depth === 0) { end++; break; } }
        end++;
    }
    while (end < text.length && text[end] !== ',') {
        // Stop at a top-level comma after the parameter block: SF params contain no bare comma
        // outside quoted strings, which the scan above already consumed as part of values; a
        // comma here at depth 0 ends this member. Track string state across the params too.
        if (text[end] === '"') {
            end++;
            while (end < text.length) { if (text[end] === '\\') end += 2; else if (text[end] === '"') { end++; break; } else end++; }
            continue;
        }
        end++;
    }
    return {
        components,
        paramsRaw: text.slice(start, end).trim(),
        keyId,
        created: Number(createdRaw),
        expires: Number(expiresRaw),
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
        // A directory entry is a key or { key, keyId }; the signed keyid must name THIS entry's key
        // (defaulting to the agent id itself) before any agent id is returned as verified.
        const key = Array.isArray(bound) ? bound[0] : (bound && typeof bound === 'object' && 'key' in bound ? bound.key : bound);
        const expectedKeyId = Array.isArray(bound) ? bound[1]
            : (bound && typeof bound === 'object' && 'key' in bound ? bound.keyId : agent);
        const parsed = parseSignatureInput(headerValue(headers, 'signature-input'));
        if (!parsed || (expectedKeyId != null && parsed.keyId !== expectedKeyId)) return null;
        return verifyRequest(request, key, opts) ? agent : null;
    } catch {
        return null;
    }
}

const COMPONENTS = [...BASE_COMPONENTS, 'content-type'];

module.exports = {
    createKeyPair, signRequest, verifyRequest, verifyAgent, importPublicKey,
    signatureBase, LABEL, COMPONENTS, DEFAULT_TTL_SECONDS,
};
