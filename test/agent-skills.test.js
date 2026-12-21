'use strict';
/**
 * Agent Skills index (plan-agent-web-1220 item 07): the rendered index names the exact bytes per skill,
 * sorting and shape are the draft's, and verifyIndex passes on the bytes the index approved while
 * flagging a tampered body and a missing one by name.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { skillsIndex, verifyIndex, SCHEMA } = require('../agent-skills');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const CHAT_MD = '# Chat skill\npost a message\n';
const SEARCH_MD = '# Search skill\nfind things\n';

const index = skillsIndex([
    { name: 'search', url: 'https://openvibe.network/skills/search/SKILL.md', description: 'Search the estate', body: SEARCH_MD },
    { name: 'chat', url: '/skills/chat/SKILL.md', description: 'Post a chat message', body: CHAT_MD },
]);
assert.strictEqual(index.$schema, SCHEMA);
assert.deepStrictEqual(index.skills.map((s) => s.name), ['chat', 'search'], 'entries sorted by name');
assert.deepStrictEqual(index.skills[0], {
    name: 'chat', type: 'skill-md', description: 'Post a chat message',
    url: '/skills/chat/SKILL.md', digest: `sha256:${sha(CHAT_MD)}`,
}, 'each entry carries the draft-required tagged digest of its exact bytes');
assert.strictEqual(index.skills[1].digest, `sha256:${sha(SEARCH_MD)}`);
assert.equal('sha256' in index.skills[0], false, 'no bare sha256 field: the draft field is digest');

// Verify: the approved bytes pass; a tampered body and a missing body are named.
const bodies = {
    '/skills/chat/SKILL.md': CHAT_MD,
    'https://openvibe.network/skills/search/SKILL.md': SEARCH_MD,
};
assert.deepStrictEqual(verifyIndex(index, bodies), [], 'the approved bytes verify exactly');
assert.deepStrictEqual(
    verifyIndex(index, { ...bodies, '/skills/chat/SKILL.md': CHAT_MD + 'evil' }),
    [ { name: 'chat', url: '/skills/chat/SKILL.md', problem: 'digest mismatch' }],
    'a tampered body is flagged by name');
assert.deepStrictEqual(
    verifyIndex(index, { '/skills/chat/SKILL.md': CHAT_MD }),
    [{ name: 'search', url: 'https://openvibe.network/skills/search/SKILL.md', problem: 'missing body' }],
    'a missing body is flagged by name');

// Buffer bodies hash the same bytes as their string form; archive type is accepted.
const bufIndex = skillsIndex([{ name: 'pack', type: 'archive', url: 'https://openvibe.network/skills/pack.zip', description: 'Packed skills', body: Buffer.from('zipbytes') }]);
assert.strictEqual(bufIndex.skills[0].type, 'archive');
assert.strictEqual(bufIndex.skills[0].digest, `sha256:${sha('zipbytes')}`);

// Invalid input throws instead of publishing a lying index.
assert.throws(() => skillsIndex([]), /at least one skill/);
assert.throws(() => skillsIndex([{ name: 'Bad Name', url: '/x.md', description: 'd', body: 'x' }]), /invalid skill name/);
assert.throws(() => skillsIndex([{ name: 'ok', url: 'http://insecure.example/x.md', description: 'd', body: 'x' }]), /invalid url/);
assert.throws(() => skillsIndex([{ name: 'ok', url: '/x.md', description: 'd' }]), /exact bytes/);
assert.throws(() => skillsIndex([
    { name: 'dup', url: '/a.md', description: 'd', body: 'x' },
    { name: 'dup', url: '/b.md', description: 'd', body: 'y' },
]), /duplicate skill/);

// URL forms: relative and root-relative paths pass; https needs a host; other schemes refuse.
assert.doesNotThrow(() => skillsIndex([{ name: 'rel', url: 'skills/rel/SKILL.md', description: 'd', body: 'x' }]), 'a relative path passes');
assert.doesNotThrow(() => skillsIndex([{ name: 'root', url: '/skills/root/SKILL.md', description: 'd', body: 'x' }]), 'a root-relative path passes');
assert.throws(() => skillsIndex([{ name: 'ok', url: 'https://', description: 'd', body: 'x' }]), /invalid url/, 'https with no host refuses');
assert.throws(() => skillsIndex([{ name: 'ok', url: 'https:///skills/x.md', description: 'd', body: 'x' }]), /invalid url/, 'hostless https with a path refuses (no authority to promote)');
assert.doesNotThrow(() => skillsIndex([{ name: 'ok', url: 'https://example.com/x.md', description: 'd', body: 'x' }]), 'https with an explicit host passes');
assert.throws(() => skillsIndex([{ name: 'ok', url: '//evil.example/x.md', description: 'd', body: 'x' }]), /invalid url/, 'a protocol-relative URL refuses');
assert.throws(() => skillsIndex([{ name: 'ok', url: 'javascript:alert(1)', description: 'd', body: 'x' }]), /invalid url/, 'a non-https scheme refuses');

// Names: the draft forbids consecutive hyphens.
assert.throws(() => skillsIndex([{ name: 'a--b', url: '/x.md', description: 'd', body: 'x' }]), /invalid skill name/, 'consecutive hyphens refuse');
assert.doesNotThrow(() => skillsIndex([{ name: 'a-b-c', url: '/x.md', description: 'd', body: 'x' }]), 'single hyphens pass');

// A valid draft fixture (tagged digest, no bare sha256) verifies; an untagged entry is named.
const fixture = { $schema: SCHEMA, skills: [{ name: 'chat', type: 'skill-md', description: 'Post', url: '/c.md', digest: `sha256:${sha(CHAT_MD)}` }] };
assert.deepStrictEqual(verifyIndex(fixture, { '/c.md': CHAT_MD }), [], 'a valid tagged-digest fixture verifies');
const untagged = { skills: [{ name: 'chat', url: '/c.md', sha256: sha(CHAT_MD) }] };
assert.deepStrictEqual(verifyIndex(untagged, { '/c.md': CHAT_MD }),
    [{ name: 'chat', url: '/c.md', problem: 'digest missing or unsupported' }], 'a bare-sha256 entry is named, not silently accepted');

// One URL, one content: conflicting bytes for the same address refuse; identical bytes are fine.
assert.throws(() => skillsIndex([
    { name: 'one', url: '/shared.md', description: 'd', body: 'first' },
    { name: 'two', url: '/shared.md', description: 'd', body: 'second' },
]), /conflicting content for \/shared\.md/, 'different bytes at one URL refuse');
assert.doesNotThrow(() => skillsIndex([
    { name: 'one', url: '/shared.md', description: 'd', body: 'same' },
    { name: 'two', url: '/shared.md', description: 'd', body: 'same' },
]), 'identical bytes at one URL publish under both names');

// Fetch identity uses the canonical index directory for relative paths. It ignores only browser
// URL aliases, never meaningful query differences, non-default ports, hosts, or path case.
{
    const pair = (left, right, rightBody = 'second') => [
        { name: 'one', url: left, description: 'd', body: 'first' },
        { name: 'two', url: right, description: 'd', body: rightBody },
    ];
    const aliases = [
        ['/example/%78.md', '/example/x.md'],
        ['/example/%7e%2D%2e%5fA.md', '/example/~-._A.md'],
        ['/caf%c3%a9.md', '/café.md'],
        ['/dir%2fitem.md', '/dir%2Fitem.md'],
        ['https://example.com/%53KILL.md', 'HTTPS://EXAMPLE.com:443/SKILL.md#read'],
        ['draft/../skill/SKILL.md#a', './skill/SKILL.md#b'],
        ['skill/SKILL.md', '/.well-known/agent-skills/skill/SKILL.md'],
        ['/draft/../shared.md?format=md#a', '/shared.md?format=md#b'],
        ['/x.md?%61=%78', '/x.md?a=x'],
        ['/x.md?tap=%7e%2d%2e%5f', '/x.md?tap=~-._'],
        ['/x.md?k%2fy=v%3dz', '/x.md?k%2Fy=v%3Dz'],
        ['/x.md?q=caf%c3%a9', '/x.md?q=café'],
        ['HTTPS://EXAMPLE.com:443/x.md?%74opic=%78#read', 'https://example.com/x.md?topic=x#read'],
        ['HTTPS://EXAMPLE.com:443/skills/../x.md#a', 'https://example.com/x.md#b'],
        ['https://[2001:DB8::1]:443/x.md', 'https://[2001:db8::1]/x.md#heading'],
    ];
    for (const [left, right] of aliases) {
        assert.throws(() => skillsIndex(pair(left, right)), /conflicting content/, 'aliases conflict: ' + left + ' / ' + right);
        const same = skillsIndex(pair(left, right, Buffer.from('first')));
        assert.deepStrictEqual(same.skills.map((s) => s.url), [left, right], 'byte aliases retain original published URLs');
        assert.deepStrictEqual(verifyIndex(same, { [left]: 'first', [right]: Uint8Array.from(Buffer.from('first')) }), []);
    }
    const options = { indexUrl: 'https://example.com/.well-known/agent-skills/index.json' };
    assert.throws(
        () => skillsIndex(pair('skill/SKILL.md', 'HTTPS://EXAMPLE.COM:443/.well-known/agent-skills/skill/SKILL.md#read'), options),
        /conflicting content/, 'known index origin lets an absolute URL alias a relative one',
    );
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', 'https://example.com/x.md', 'first'), options));
    assert.throws(() => skillsIndex(pair('/x.md', '/y.md'), { indexUrl: 'https://:443/index.json' }), /invalid index url/);
    assert.throws(() => skillsIndex(pair('/x.md', 'https://example.com/%78.md'), options), /conflicting content/);
    assert.throws(() => skillsIndex(pair('/x.md', 'https://example.com/%78.md')), /conflicting content.*provide indexUrl/);
    assert.throws(() => skillsIndex(pair('https://example.com/x.md', './%78.md'), {
        indexUrl: 'https://example.com/index.json',
    }), /conflicting content/);
    assert.throws(() => skillsIndex(pair('skill/SKILL.md', 'https://example.com/.well-known/agent-skills/skill/SKILL.md')),
        /provide indexUrl/, 'default index directory detects an ambiguous relative alias');
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', 'https://example.com/%78.md', 'first')));
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', 'https://agent-skills.invalid/x.md'), options), 'the placeholder origin is internal only');
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', 'https://other.example/y.md')), 'mixed unambiguous paths need no base');
    assert.doesNotThrow(() => skillsIndex(pair('/path%2Fx.md', '/path/x.md')), 'encoded delimiters remain distinct');
    assert.doesNotThrow(() => skillsIndex(pair('/%2578.md', '/%78.md')), 'encoded percent is not decoded twice');
    const queryAlias = ['./x.md?%6dode=%31', 'https://example.com/.well-known/agent-skills/x.md?mode=1'];
    assert.throws(() => skillsIndex(pair(...queryAlias), options), /conflicting content/);
    assert.throws(() => skillsIndex(pair(...queryAlias)), /conflicting content.*provide indexUrl/);
    const known = 'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    for (const base of [undefined, options]) {
        const tagged = skillsIndex(pair(...queryAlias).map(s => ({ ...s, body: 'abc' })), base);
        assert.deepStrictEqual(tagged.skills.map(({ url, digest }) => [url, digest]), queryAlias.map(url => [url, known]));
        assert.deepStrictEqual(verifyIndex(tagged, Object.fromEntries(queryAlias.map(url => [url, Buffer.from('abc')]))), []);
    }
    assert.doesNotThrow(() => skillsIndex(pair(queryAlias[0], queryAlias[1].replace('example.com', 'other.example')), options));
    const distinct = [
        ['?a=1', '?a=2'], ['?A=1', '?a=1'], ['?a=X', '?a=x'],
        ['?a=1&b=2', '?b=2&a=1'], ['?a=1&a=2', '?a=2&a=1'], ['?a=1&a=1', '?a=1'],
        ['?a', '?a='], ['?a=1&', '?a=1'], ['?', ''],
        ['?a=a+b', '?a=a%20b'], ['?a=a+b', '?a=a%2Bb'],
        ['?a=x%2Fy', '?a=x/y'], ['?a=x%3Fy', '?a=x?y'], ['?a=x%26b=y', '?a=x&b=y'],
        ['?a%3Db=c', '?a=b=c'], ['?a=x%3Bb=y', '?a=x;b=y'], ['?a=%2578', '?a=%78'],
    ];
    for (const [left, right] of distinct) {
        assert.doesNotThrow(() => skillsIndex(pair('/x.md' + left, '/x.md' + right)), 'distinct query syntax: ' + left + ' / ' + right);
    }
    assert.throws(() => skillsIndex(pair('/x.md', '/y.md'), { indexUrl: 'https://example.com/%xy/index.json' }), /invalid index url/);
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', 'https://other.example/x.md'), options));
    assert.doesNotThrow(() => skillsIndex(pair('/x.md', '/X.md')));
    assert.doesNotThrow(() => skillsIndex(pair('https://example.com:8443/x.md', 'https://example.com/x.md')));
}

// Validate the authority as a URL, not merely as a nonempty token before the path.
{
    const malformed = [
        'https://:443/x.md',
        'https://example.com:nope/x.md',
        'https://example.com:65536/x.md',
        'https://[bad]/x.md',
        'https://[2001:db8::1/x.md',
        'https://@/x.md',
        'https://user:pass@example.com/x.md',
        '/bad%zz/SKILL.md',
        'short%2',
        'https://example.com/suffix%',
        '/bad%FF/SKILL.md',
        '/artifact.md?edition=%z9',
        String.raw`/\\example.com/x.md`,
    ];
    const accepted = malformed.filter((url) => {
        try { skillsIndex([{ name: 'ok', url, description: 'd', body: 'x' }]); return true; }
        catch (error) { assert.match(error.message, /invalid url/); return false; }
    });
    assert.deepStrictEqual(accepted, [], 'malformed authorities never publish');
    assert.doesNotThrow(() => skillsIndex([{ name: 'ok', url: 'https://[2001:db8::1]:8443/x.md', description: 'd', body: 'x' }]));
}

// Only own fetched entries count: a relative artifact literally named toString reports missing, never throws.
{
    const idx = skillsIndex([{ name: 'ts', url: 'toString', description: 'd', body: 'bytes' }]);
    assert.deepStrictEqual(verifyIndex(idx, {}),
        [{ name: 'ts', url: 'toString', problem: 'missing body' }], 'an inherited toString is a missing body, not a crash');
    assert.deepStrictEqual(verifyIndex(idx, { toString: 'bytes' }), [], 'an OWN toString entry verifies');
    assert.deepStrictEqual(verifyIndex(idx, { toString: 42 }),
        [{ name: 'ts', url: 'toString', problem: 'body is not bytes' }], 'a non-bytes own entry is named');
}

console.log('agent-skills: index renders, sha256 verifies, tamper and gaps flagged');
console.log('all passed');
