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

console.log('agent-skills: index renders, sha256 verifies, tamper and gaps flagged');
console.log('all passed');
