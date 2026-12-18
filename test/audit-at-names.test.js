'use strict';
/**
 * The owner's @name audit (12-18), Shared part: a person's picture is
 * /avatar/u/<subject> where the data carries the subject (username form only
 * as fallback), no bare @ before a display name in thread targets, and no
 * person is read back out of an /@name href (ov-user card, chat live cards).
 *   node test/audit-at-names.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const footer = read('footer.js');
assert.match(footer, /avatar\/u\/\$\{[^}]+\}\?s=32/, 'footer account avatar prefers the subject form');
const navbar = read('navbar.js');
assert.match(navbar, /avatar\/u\/\$\{[^}]+\}\?s=\$\{size\}/, 'navbar currentAvatarUrl prefers the subject form');
assert.ok(!/return `\$\{network\}\/avatar\/\$\{encodeURIComponent\(user\.username\)\}`/.test(navbar), 'navbar no longer returns the username avatar first');
const panel = read('profile-panel.js');
assert.match(panel, /avatar\/u\/\$\{[^}]+\}\?s=96/, 'profile panel avatar prefers the subject form');
const thread = read('thread.js');
assert.match(thread, /avatar\/u\/\$\{[^}]+\}\?s=80/, 'thread comment avatar prefers the subject form');
assert.ok(!thread.includes('@${ovcNameMarkup(c.reply_to'), 'thread reply target has no bare @ before the display name');
const cards = read('ov-chat-cards.js');
assert.ok(!cards.includes('decodeURIComponent(handle)'), 'chat live card name never comes from the URL handle');
assert.match(cards, /avatar\/u\/\$\{[^}]+\}\?s=64/, 'chat live card avatar prefers the subject form');
const ovUser = read('ov-user.js');
assert.ok(!ovUser.includes('exec(url.pathname)'), 'ov-user card never reads a person out of an /@name href');
assert.match(cards, /meta\.streamer_subject/, 'chat live cards read the dedicated streamer subject from metadata');
assert.ok(!cards.includes('sender_subject_id'), 'the announcement sender is never read as the streamer');
assert.match(cards, /live-subj:/, 'live cards fold by verified streamer identity');
console.log('audit-at-names (Shared): checks passed');
