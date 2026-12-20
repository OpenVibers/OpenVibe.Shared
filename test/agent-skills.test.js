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
    url: '/skills/chat/SKILL.md', sha256: sha(CHAT_MD),
}, 'each entry carries the sha256 of its exact bytes');
assert.strictEqual(index.skills[1].sha256, sha(SEARCH_MD));

// Verify: the approved bytes pass; a tampered body and a missing body are named.
const bodies = {
    '/skills/chat/SKILL.md': CHAT_MD,
    'https://openvibe.network/skills/search/SKILL.md': SEARCH_MD,
};
assert.deepStrictEqual(verifyIndex(index, bodies), [], 'the approved bytes verify exactly');
assert.deepStrictEqual(
    verifyIndex(index, { ...bodies, '/skills/chat/SKILL.md': CHAT_MD + 'evil' }),
    [{ name: 'chat', url: '/skills/chat/SKILL.md', problem: 'sha256 mismatch' }],
    'a tampered body is flagged by name');
assert.deepStrictEqual(
    verifyIndex(index, { '/skills/chat/SKILL.md': CHAT_MD }),
    [{ name: 'search', url: 'https://openvibe.network/skills/search/SKILL.md', problem: 'missing body' }],
    'a missing body is flagged by name');

// Buffer bodies hash the same bytes as their string form; archive type is accepted.
const bufIndex = skillsIndex([{ name: 'pack', type: 'archive', url: 'https://openvibe.network/skills/pack.zip', description: 'Packed skills', body: Buffer.from('zipbytes') }]);
assert.strictEqual(bufIndex.skills[0].type, 'archive');
assert.strictEqual(bufIndex.skills[0].sha256, sha('zipbytes'));

// Invalid input throws instead of publishing a lying index.
assert.throws(() => skillsIndex([]), /at least one skill/);
assert.throws(() => skillsIndex([{ name: 'Bad Name', url: '/x.md', description: 'd', body: 'x' }]), /invalid skill name/);
assert.throws(() => skillsIndex([{ name: 'ok', url: 'http://insecure.example/x.md', description: 'd', body: 'x' }]), /invalid url/);
assert.throws(() => skillsIndex([{ name: 'ok', url: '/x.md', description: 'd' }]), /exact bytes/);
assert.throws(() => skillsIndex([
    { name: 'dup', url: '/a.md', description: 'd', body: 'x' },
    { name: 'dup', url: '/b.md', description: 'd', body: 'y' },
]), /duplicate skill/);

console.log('agent-skills: index renders, sha256 verifies, tamper and gaps flagged');
console.log('all passed');
