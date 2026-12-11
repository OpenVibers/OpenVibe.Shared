'use strict';
// 12-11 (the owner: "the feed also, you should be able to comment on things, like if you can comment on shit on
// Facebook … interconnected with the openvibe.community and the forum"): every card that is one thing has a reply row,
// not only posts, pictures, clips and videos; numbers, member counts and runs of deals do not.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');

const talk = /const TALK = new Set\(\[([^\]]+)\]\)/.exec(src);
assert.ok(talk, 'the kinds that take replies are listed');
const kinds = talk[1].split(',').map((x) => x.trim().replace(/'/g, ''));
for (const k of ['news', 'live', 'game', 'wiki', 'work', 'deal', 'update', 'stream']) assert.ok(kinds.includes(k), `${k} takes replies`);
for (const k of ['report', 'member', 'chat']) assert.ok(!kinds.includes(k), `${k} does not`);
assert.ok(/return withTalk\(activity\(c\), c, url, o, kind\);/.test(src), 'a line (a blog post, a wiki page, a stream) gets the row too');
assert.ok(/return many \? a : withTalk\(a, c, url, o, kind\);/.test(src), 'a one-thing card gets it, a run of deals does not');
assert.ok(/if \(!el \|\| !TALK\.has\(kind\) \|\| !cardRef\(c\)\) return el;/.test(src), 'only a card whose thread can be named');
console.log('feed-talk-everywhere: every card that is one thing can be replied to');
