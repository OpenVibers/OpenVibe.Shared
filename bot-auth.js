'use strict';
/**
 * OpenVibe's bot-request signing profile, built on RFC 9421 message signatures over the HTTP
 * method, target URI and Content-Type when present. Shared only annotates; it does not
 * authorize or block unsigned requests.
 *
 * INTERNAL PROFILE — NOT IETF WEB BOT AUTH WIRE COMPATIBILITY. The component set (@method,
 * @target-uri, optional content-type), the sig1 label, the Signature-Agent key-id mapping,
 * the ed25519-only signature parameters and the 300-second TTL are OpenVibe's choices. An
 * external Web Bot Auth signer or verifier will not interoperate with this module, and this
 * module will not verify theirs. Both ends of an OpenVibe signature must run this profile;
 * do not wire callers on the assumption of standards-track interop.
 *
 *   const { createKeyPair, signRequest } = require('openvibe-shared/bot-auth');
 *   const { privateKey } = createKeyPair();
 *   const request = new Request('https://example.com/feed');
 *   const signature = signRequest({ request, keyId: 'bot-1', privateKey });
 *   for (const [name, value] of Object.entries(signature || {})) request.headers.set(name, value);
 *   // Send that Request, without changing the signed fields.
 *
 * The options form { method, url, headers, body } also uses Fetch's normalization. For FormData,
 * supply a prepared Request so the signed Content-Type boundary and the transmitted body agree.
 * Signature-Agent defaults to the key ID unless a distinct agentId is supplied.
 *
 * verifyRequest checks a signature against a public KeyObject or JWK, not an identity.
 * verifyAgent names the signer only after checking the claimed agent's public key and signed
 * keyid against a trusted directory. Entries may be a key, { key, keyId }, or [key, keyId].
 * Omit keyId to use the agent ID. Do not populate the directory from an untrusted request.
 */
const crypto = require('node:crypto');
const { parseDictionary, serializeDictionary, serializeList } = require('structured-headers');

const LABEL = 'sig1';
const BASE_COMPONENTS = ['@method', '@target-uri'];
const COMPONENTS = [...BASE_COMPONENTS, 'content-type'];
const DEFAULT_TTL_SECONDS = 300;

function createKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return {
        publicKey,
        privateKey,
        publicKeyJwk: publicKey.export({ format: 'jwk' }),
    };
}

/** A public key from a KeyObject or a JWK; anything else is a TypeError. */
function importPublicKey(key) {
    if (key && typeof key === 'object' && typeof key.export === 'function') return key;
    if (key && typeof key === 'object' && key.kty) return crypto.createPublicKey({ key, format: 'jwk' });
    throw new TypeError('bot-auth: a public KeyObject or JWK is required');
}

function headersOf(headers) {
    return headers instanceof Headers ? headers : new Headers(headers || undefined);
}

function canonicalTarget(url) {
    const target = new URL(url);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new TypeError('bot-auth: expected an HTTP URL');
    target.hash = ''; // A fragment is not transmitted.
    return target.href;
}

function signedComponents(headers) {
    return headers.has('content-type') ? COMPONENTS : BASE_COMPONENTS;
}

function signatureParameters(components, keyId, created, expires) {
    const items = components.map((name) => [name, new Map()]);
    return [items, new Map([['keyid', keyId], ['alg', 'ed25519'], ['created', created], ['expires', expires]])];
}

/** Assemble a signature base from the method token and headers as sent. */
function signatureBase(input) {
    const { method = 'GET', url, headers } = input || {};
    const sentHeaders = headersOf(headers);
    const components = input?.components || signedComponents(sentHeaders);
    const params = input?.params || serializeList([signatureParameters(components, input.keyId, input.created, input.expires)]);
    const values = { '@method': method, '@target-uri': canonicalTarget(url), 'content-type': sentHeaders.get('content-type') };
    return components.map((name) => `"${name}": ${values[name]}`).concat(`"@signature-params": ${params}`).join('\n');
}

/** Returns the signature headers, or null if the request cannot be signed. */
function signRequest(input) {
    try {
        const { request, method, url, headers, body, keyId, agentId = keyId, privateKey, now = Date.now(),
            ttlSeconds = DEFAULT_TTL_SECONDS } = input || {};
        if (typeof keyId !== 'string' || !keyId || typeof agentId !== 'string' || !agentId || !privateKey) return null;
        // Reconstructing FormData independently would choose a different multipart boundary.
        if (request === undefined && body instanceof FormData) return null;
        if (request !== undefined && !(request instanceof Request)) return null;
        if (request === undefined && !url) return null;
        const sent = request || new Request(url, { method, headers, body, duplex: 'half' });
        const key = privateKey && typeof privateKey.export === 'function' ? privateKey : crypto.createPrivateKey({ key: privateKey, format: 'jwk' });
        if (key.asymmetricKeyType !== 'ed25519') return null;
        const created = Math.floor(now / 1000);
        const expires = created + Math.max(1, Math.floor(ttlSeconds));
        const components = signedComponents(sent.headers);
        const member = signatureParameters(components, keyId, created, expires);
        const base = signatureBase({ method: sent.method, url: sent.url, headers: sent.headers, components, params: serializeList([member]) });
        const signature = crypto.sign(null, Buffer.from(base, 'utf8'), key);
        return {
            'Signature-Agent': serializeDictionary(new Map([['agent', [agentId, new Map()]]])),
            'Signature-Input': serializeDictionary(new Map([[LABEL, member]])),
            Signature: serializeDictionary(new Map([[LABEL, [signature, new Map()]]])),
        };
    } catch {
        return null;
    }
}

function parseSignatureInput(headers) {
    const member = parseDictionary(headers.get('signature-input') || '').get(LABEL);
    if (!member || !Array.isArray(member[0])) return null;
    const [items, parameters] = member;
    const expected = signedComponents(headers);
    if (items.length !== expected.length || items.some(([name, params]) => !expected.includes(name) || params.size)) return null;
    const components = items.map(([name]) => name);
    if (new Set(components).size !== expected.length) return null;
    const keyId = parameters.get('keyid');
    const created = parameters.get('created');
    const expires = parameters.get('expires');
    if (typeof keyId !== 'string' || !keyId || !Number.isSafeInteger(created) || !Number.isSafeInteger(expires)
        || created < 0 || expires < created || (parameters.has('alg') && parameters.get('alg') !== 'ed25519')) return null;
    // RFC 9421 §2.3: reserialize the parsed member, preserving its chosen order, not its header spacing.
    return { components, params: serializeList([member]), keyId, created, expires };
}

function verificationInput(request) {
    const { method = 'GET', url, headers } = request || {};
    if (!url) return null;
    const sent = headersOf(headers);
    const parsed = parseSignatureInput(sent);
    return parsed && { method, url, headers: sent, parsed };
}

function verify(input, publicKey, opts) {
    if (!input || !publicKey) return false;
    const { parsed, headers, ...target } = input;
    const { now = Date.now() } = opts || {};
    const nowSeconds = Math.floor(now / 1000);
    if (!Number.isSafeInteger(nowSeconds) || nowSeconds < parsed.created || nowSeconds > parsed.expires) return false;
    const key = importPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519') return false;
    const signature = parseDictionary(headers.get('signature') || '').get(LABEL)?.[0];
    if (!(signature instanceof ArrayBuffer) || signature.byteLength !== 64) return false;
    const base = signatureBase({ ...target, headers, components: parsed.components, params: parsed.params });
    return crypto.verify(null, Buffer.from(base, 'utf8'), key, Buffer.from(signature));
}

/** Annotate-only: return true for a signature from the given key, false otherwise. */
function verifyRequest(request, publicKey, opts) {
    try {
        return verify(verificationInput(request), publicKey, opts);
    } catch {
        return false;
    }
}

/** Return the authenticated directory agent ID, or null. */
function verifyAgent(request, directory, opts) {
    try {
        const input = verificationInput(request);
        if (!input || !directory) return null;
        const agent = parseDictionary(input.headers.get('signature-agent') || '').get('agent')?.[0];
        if (typeof agent !== 'string' || !agent) return null;
        const bound = typeof directory.get === 'function' ? directory.get(agent) : Object.hasOwn(directory, agent) ? directory[agent] : null;
        if (!bound) return null;
        const wrapped = typeof bound === 'object' && Object.hasOwn(bound, 'key');
        const key = Array.isArray(bound) ? bound[0] : wrapped ? bound.key : bound;
        const keyId = (Array.isArray(bound) ? bound[1] : wrapped ? bound.keyId : undefined) ?? agent;
        if (input.parsed.keyId !== keyId) return null;
        return verify(input, key, opts) ? agent : null;
    } catch {
        return null;
    }
}

module.exports = {
    createKeyPair, signRequest, verifyRequest, verifyAgent, importPublicKey,
    signatureBase, LABEL, COMPONENTS, DEFAULT_TTL_SECONDS,
};
