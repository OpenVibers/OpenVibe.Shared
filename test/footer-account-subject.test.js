'use strict';
// Plan ID-02: the footer's signed-in row opens "My channel" by the person's stable subject, as the navbar's menu does.
// openvibe.live/u/<subject> follows a rename; a link built from the handle breaks the moment the handle changes. With no
// valid subject the @username link stays as the harmless fallback, and nothing is invented.
//   node test/footer-account-subject.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const ctx = vm.createContext({ console, URLSearchParams });
ctx.globalThis = ctx; ctx.window = ctx;
ctx.location = { protocol: 'https:', hostname: 'openvibe.chat', origin: 'https://openvibe.chat', pathname: '/', href: 'https://openvibe.chat/' };
ctx.localStorage = { getItem: () => null, setItem() {} };
vm.runInContext(SRC, ctx);
const f = ctx.OpenVibeFooter;
assert.strictEqual(typeof f.accountHTML, 'function', 'the signed-in row can be drawn on its own');

const ANN = `usr_${'0'.repeat(25)}A`;
const channelHref = (html) => {
    const m = html.match(/<a href="([^"]*)"[^>]*>(?:(?!<\/a>).)*My channel<\/a>/);
    return m ? m[1] : null;
};

// First render: Ann, with her subject.
const before = f.accountHTML({ id: 7, username: 'ann', display_name: 'ann', subject: ANN }, 'chat');
assert.strictEqual(channelHref(before), `https://openvibe.live/u/${ANN}`, 'a member with a subject: My channel goes by it');
assert.ok(!before.includes('openvibe.live/@'), 'never the handle link when the subject is known');

// Renamed to "annie": same subject, same link; the row shows the current name, with no @ put before it.
const after = f.accountHTML({ id: 7, username: 'annie', display_name: 'Annie', subject: ANN }, 'chat');
assert.strictEqual(channelHref(after), `https://openvibe.live/u/${ANN}`, 'after a rename the link is the same stable one');
assert.ok(!after.includes('/@ann') && !after.includes('/@annie'), 'neither the old handle nor the new one is parsed into a link');
assert.ok(after.includes(`<strong data-ov-subject="${ANN}">Annie</strong>`), 'the current name, marked by the subject');
assert.ok(!after.includes('@Annie') && !after.includes('@annie'), 'no @ before the name');

// The subject may come as subject_id or { id } (subjectOf reads both).
assert.strictEqual(channelHref(f.accountHTML({ username: 'annie', subject_id: ANN }, 'tools')), `https://openvibe.live/u/${ANN}`, 'subject_id counts');
assert.strictEqual(channelHref(f.accountHTML({ username: 'annie', subject: { id: ANN } }, 'tools')), `https://openvibe.live/u/${ANN}`, 'a { id } subject counts');

// No subject, or a malformed one: the @username link, encoded; the name is not marked.
const none = f.accountHTML({ username: 'eve' }, 'chat');
assert.strictEqual(channelHref(none), 'https://openvibe.live/@eve', 'no subject: the handle link');
assert.ok(!none.includes('data-ov-subject') && !none.includes('/u/'), 'and nothing made up');
const bad = f.accountHTML({ username: 'cy', subject: 'usr_not-a-subject' }, 'chat');
assert.strictEqual(channelHref(bad), 'https://openvibe.live/@cy', 'a malformed subject falls back to the handle link');
assert.ok(!bad.includes('usr_not-a-subject'), 'a malformed subject is never put in the page');

// On Live itself the slot is the dashboard, subject or not.
const live = f.accountHTML({ username: 'annie', subject: ANN }, 'live');
assert.strictEqual(channelHref(live), null, 'no My channel on Live');
assert.ok(live.includes('href="/dashboard"'), 'Live shows My dashboard');

console.log('footer-account-subject: My channel goes by the subject and survives a rename; no or a bad subject falls back to @username');
