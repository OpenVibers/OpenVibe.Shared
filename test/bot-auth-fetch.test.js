'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { createKeyPair, signRequest, verifyRequest, verifyAgent } = require('../bot-auth');

const keys = createKeyPair();
const now = 1_700_000_001_000;
const opts = { now };
const created = Math.floor(now / 1000);
const expires = created + 300;
const agent = 'fixture-agent';
const target = 'https://example.test/inbox?q=1';

// A peer's canonical RFC 9421 base. The module under test is not used to construct it.
function independent(method, identifiers, { keyId = agent, spaced = false, contentType } = {}) {
    const items = identifiers.map((name) => JSON.stringify(name));
    const mandatory = `expires=${expires};keyid=${JSON.stringify(keyId)};alg="ed25519";created=${created}`;
    const meta = `(${items.join(' ')});${mandatory}`;
    const onWire = spaced ? `( ${items.join('  ')} ); ${mandatory}` : meta;
    const values = { '@method': method, '@target-uri': target, 'content-type': contentType };
    const base = identifiers.map((id) => `${JSON.stringify(id)}: ${values[id]}`).concat(`"@signature-params": ${meta}`).join('\n');
    const sig = crypto.sign(null, Buffer.from(base), keys.privateKey).toString('base64');
    return new Headers({
        'Signature-Agent': `agent="${agent}"`,
        'Signature-Input': `sig1=${onWire}`,
        Signature: `sig1=:${sig}:`,
        ...(contentType === undefined ? {} : { 'Content-Type': contentType }),
    });
}

const standard = ['@method', '@target-uri'];
const get = new Request('https://EXAMPLE.test:443/inbox?q=1#anchor', { method: 'get' });
assert.equal(get.method, 'GET');
assert.equal(verifyRequest({ method: get.method, url: get.url, headers: independent('GET', standard) }, keys.publicKeyJwk, opts), true);

const extension = new Request(target, { method: 'FixtureRead' });
assert.equal(extension.method, 'FixtureRead');
assert.equal(verifyRequest({ method: extension.method, url: extension.url, headers: independent(extension.method, standard) }, keys.publicKey, opts), true,
    'verify the method token with the case Fetch actually preserves');
const extSigned = signRequest({ method: extension.method, url: extension.url, keyId: agent, privateKey: keys.privateKey, now });
const extInput = extSigned['Signature-Input'].slice('sig1='.length);
const extBase = `"@method": ${extension.method}\n"@target-uri": ${target}\n"@signature-params": ${extInput}`;
assert.equal(crypto.verify(null, Buffer.from(extBase), keys.publicKey, Buffer.from(extSigned.Signature.slice('sig1=:'.length, -1), 'base64')), true,
    'an independent verifier sees the outgoing method token unchanged');

const keyId = 'fixture key;rev=2 "active" \\ named';
const post = { method: 'POST', url: target, headers: independent('POST', ['content-type', '@target-uri', '@method'], {
    keyId, spaced: true, contentType: 'application/json',
}) };
assert.equal(verifyRequest(post, keys.publicKeyJwk, opts), true, 'independent POST with legal Structured Fields spacing, quotes and signed order');
for (const value of [{ key: keys.publicKeyJwk, keyId }, [keys.publicKey, keyId]]) {
    assert.equal(verifyAgent(post, new Map([[agent, value]]), opts), agent, 'a trusted explicit key ID can differ from its agent ID');
}
const same = { method: 'GET', url: target, headers: independent('GET', standard) };
for (const value of [keys.publicKey, keys.publicKeyJwk, { key: keys.publicKeyJwk }, [keys.publicKeyJwk], [keys.publicKey, null]]) {
    assert.equal(verifyAgent(same, { [agent]: value }, opts), agent, 'the trusted bare and default-key wrapper shapes agree');
}
const outgoing = signRequest({ url: target, agentId: agent, keyId, privateKey: keys.privateKey.export({ format: 'jwk' }), now });
assert.equal(verifyAgent({ method: 'GET', url: target, headers: outgoing }, { [agent]: { key: keys.publicKeyJwk, keyId } }, opts), agent,
    'the signer can name the same distinct, escaped key ID as the directory');

(async () => {
    const server = http.createServer((req, res) => {
        const origin = `http://127.0.0.1:${server.address().port}`;
        const chunks = [];
        req.on('data', (data) => chunks.push(data));
        req.on('end', () => {
            const targetUrl = origin + req.url;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
                method: req.method,
                url: targetUrl,
                contentType: req.headers['content-type'] ?? null,
                body: Buffer.concat(chunks).toString(),
                verified: verifyRequest({ method: req.method, url: targetUrl, headers: req.headers }, keys.publicKeyJwk, opts),
            }));
        });
    }).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const url = `http://127.0.0.1:${server.address().port}/inbox?q=1#fragment`;
        const cases = [
            [{ method: 'get' }, null, ''],
            [{ method: 'post' }, null, ''],
            [{ method: 'post', headers: { 'Content-Type': '  application/json  ' }, body: '{}' }, 'application/json', '{}'],
            [{ method: 'POST', headers: new Headers({ 'Content-Type': ' application/json ' }), body: '{}' }, 'application/json', '{}'],
            [{ method: 'POST', body: 'hello' }, 'text/plain;charset=UTF-8', 'hello'],
            [{ method: 'POST', body: '' }, 'text/plain;charset=UTF-8', ''],
            [{ method: 'POST', body: new URLSearchParams({ tag: 'normal' }) }, 'application/x-www-form-urlencoded;charset=UTF-8', 'tag=normal'],
            [{ method: 'POST', body: new Blob(['{}'], { type: 'application/json' }) }, 'application/json', '{}'],
            [{ method: 'POST', headers: [['Content-Type', 'application/json']], body: '{}' }, 'application/json', '{}'],
        ];
        for (const [init, contentType, body] of cases) {
            const extra = signRequest({ ...init, url, keyId: agent, privateKey: keys.privateKey, now });
            assert.ok(extra);
            const headers = new Headers(init.headers);
            for (const [name, value] of Object.entries(extra)) headers.set(name, value);
            const reply = await fetch(url, { ...init, headers }).then((res) => res.json());
            assert.deepEqual(reply, { method: init.method.toUpperCase(), url: url.split('#')[0], contentType, body, verified: true });
        }
        // A multipart boundary belongs to the prepared Request, not a second independent Fetch.
        const body = new FormData();
        body.set('note', 'hello');
        const request = new Request(url, { method: 'POST', body });
        const extra = signRequest({ request, keyId: agent, privateKey: keys.privateKey, now });
        assert.ok(extra);
        for (const [name, value] of Object.entries(extra)) request.headers.set(name, value);
        const reply = await fetch(request).then((res) => res.json());
        assert.equal(reply.contentType, request.headers.get('content-type'));
        assert.match(reply.body, /name="note"[\s\S]+hello/);
        assert.equal(reply.verified, true);
        assert.equal(signRequest({ url, method: 'POST', body, keyId: agent, privateKey: keys.privateKey, now }), null);
        console.log('bot-auth-fetch: independent signature bases and 10 real loopback Fetch cases passed');
    } finally { server.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
