'use strict';
// The username rollout's shared helpers (usernames.js): a canonical lower-case handle for @handles and URLs, a
// display label only when Network's display_name is just the handle's capitalization, structured mention links by
// subject (never by matching text), and identity-versioned case updates. The embedded copies in widgets are checked
// against the source by scripts/build-usernames.js --check.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseHTML } = require('linkedom');
const U = require('../usernames');

const SUBJECT = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';
const OTHER = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPR';

// normalizeUsername: ASCII before lowercasing, and only policy bounds 3..24.
assert.strictEqual(U.normalizeUsername('Ada_1'), 'ada_1');
assert.strictEqual(U.normalizeUsername('ab'), null, 'too short');
assert.strictEqual(U.normalizeUsername('a'.repeat(25)), null, 'too long');
assert.strictEqual(U.normalizeUsername('café'), null, 'non-ASCII rejected');
assert.strictEqual(U.normalizeUsername('İstanbul'), null, 'a non-ASCII capital rejected before lowercasing');
assert.strictEqual(U.normalizeUsername('ada', { min_length: 4, max_length: 24 }), null, 'site policy honoured');
assert.strictEqual(U.normalizeUsername('ada', { min_length: 2, max_length: 24 }), null, 'a policy under three is invalid');

// Casing: display_name is preferred only when it is the same ASCII handle, otherwise the verified handle wins.
assert.strictEqual(U.ovAccountLabel({ username: 'ada', display_name: 'Ada' }), 'Ada');
assert.strictEqual(U.ovAccountLabel({ username: 'ada', display_name: 'ADA' }), 'ADA');
assert.strictEqual(U.ovAccountLabel({ username: 'ada', display_name: 'Ada Lovelace' }), 'ada', 'an unrelated label is discarded');
assert.strictEqual(U.ovAccountLabel({ username: 'ada', display_name: '<b>Ada</b>' }), 'ada', 'markup is not a label');
assert.strictEqual(U.ovAccountLabel({ username: 'ada' }), 'ada', 'missing label falls back to the handle');
assert.strictEqual(U.ovAccountLabel({ display_name: 'Ada' }), '', 'no handle, no display identity');
assert.strictEqual(U.displayUsername('ada', 'Ada'), 'Ada');

// New spellings: same immutable subject, strictly newer identity_version, valid lowercase handle and matching label.
assert.deepStrictEqual(U.ovNewSpelling(SUBJECT, 1, { subject_id: SUBJECT, username: 'ada', display_name: 'ADA', identity_version: 2 }),
    { username: 'ada', display_name: 'ADA', identity_version: 2 });
assert.strictEqual(U.ovNewSpelling(SUBJECT, 2, { subject_id: SUBJECT, username: 'ada', display_name: 'Ada', identity_version: 2 }), null, 'same version ignored');
assert.strictEqual(U.ovNewSpelling(SUBJECT, 2, { subject_id: SUBJECT, username: 'ada', display_name: 'Ada', identity_version: 1 }), null, 'older version ignored');
assert.strictEqual(U.ovNewSpelling(SUBJECT, 1, { subject_id: OTHER, username: 'ada', display_name: 'Ada', identity_version: 2 }), null, 'another subject ignored');
assert.strictEqual(U.ovNewSpelling(SUBJECT, 1, { subject_id: SUBJECT, username: 'Ada', display_name: 'Ada', identity_version: 2 }), null, 'handle must be lower-case');
assert.strictEqual(U.ovNewSpelling(SUBJECT, 1, { subject_id: SUBJECT, username: 'ada', display_name: 'Ada Lovelace', identity_version: 2 }), null, 'mismatched label ignored');
assert.strictEqual(U.ovNewSpelling('not-a-subject', 1, { subject_id: 'not-a-subject', username: 'ada', display_name: 'Ada', identity_version: 2 }), null, 'invalid subject ignored');

// Mentions: only trusted structured refs supplied at creation become mentions, and none gets an address from the words.
// The handle written in a message is what the person was called then: after a rename and a reassignment /@<that handle>
// is someone else, and /u/<subject> answers only for a public profile. A mention carries its subject; items.js gives it
// /@<current handle> (test/message-row.test.js, reassigned handle).
{
    const { document } = parseHTML('<!doctype html><html><body><p id="t"></p></body></html>');
    const node = document.getElementById('t');
    const refs = [{ username: 'ada', subject_id: SUBJECT }, { username: 'bob', subject_id: OTHER }];
    U.ovMentionText(node, 'Hi @Ada and @bob; mail me@ada or see https://x.test/@ada', refs);
    assert.strictEqual(node.textContent, 'Hi @Ada and @bob; mail me@ada or see https://x.test/@ada', 'text is kept as written');
    const links = [...node.querySelectorAll('a')];
    assert.deepStrictEqual(links.map((a) => [a.textContent, a.getAttribute('data-ov-mention'), a.getAttribute('href')]),
        [['@Ada', SUBJECT, null], ['@bob', OTHER, null]],
        'a complete handle with a trusted subject is a mention of that subject, with no address yet; emails and URL fragments stay text');
    assert.ok(!/href|\/u\/|openvibe\.network/.test(node.innerHTML), 'never the written handle\'s address, never the public-only subject route');
    const unknown = document.createElement('p');
    U.ovMentionText(unknown, 'Hi @nobody', refs);
    assert.strictEqual(unknown.querySelectorAll('a').length, 0, 'references without a trusted subject become no link');
    const ambiguous = document.createElement('p');
    U.ovMentionText(ambiguous, '@ada', [{ username: 'ada', subject_id: SUBJECT }, { username: 'ada', subject_id: OTHER }]);
    assert.strictEqual(ambiguous.querySelectorAll('a').length, 0, 'ambiguous handles are never guessed');
    const invalidRef = document.createElement('p');
    U.ovMentionText(invalidRef, '@ada', [{ username: 'ada', subject_id: 'usr_bad' }]);
    assert.strictEqual(invalidRef.querySelectorAll('a').length, 0, 'an invalid subject is not linked');
}

// The generated copies inside the widgets are current, and the module is shipped and exported.
{
    const out = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-usernames.js'), '--check'], { encoding: 'utf8' });
    assert.strictEqual(out.status, 0, out.stderr || out.stdout || 'embedded username helpers are out of date');
    assert.ok(require('../files').BROWSER.includes('usernames.js'), 'usernames.js is a served browser file');
    assert.strictEqual(require('../package.json').exports['./usernames'], './usernames.js');
    const src = fs.readFileSync(path.join(__dirname, '..', 'usernames.js'), 'utf8');
    assert.match(src, /root\.OVUsernames = api/, 'classic script exposes OVUsernames');
}
console.log('usernames: normalisation, casing, new spellings, trusted mentions and embedded helper sync ok');
