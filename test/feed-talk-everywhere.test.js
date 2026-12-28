'use strict';
// 12-11 (the owner: "the feed also, you should be able to comment on things, like if you can comment on shit on
// Facebook … interconnected with the openvibe.community and the forum"): every card that is one thing has a reply row.
// 4.456.0 (the owner: "the community posts need the comment and share and other buttons, like ideally everything in feed
// has that"; "add a like / rating feature"): every card has the row. One that is not one thing (a run, the updates, the
// site's numbers) has its views and share, and the comments and heart of the thing it shows first.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');

assert.ok(!/const TALK = new Set/.test(src), 'no list of kinds that may be replied to: every card may');
assert.ok(/return withTalk\(activity\(c\), c, url, o, kind\);/.test(src), 'a line (a blog post, a wiki page) gets the row too');
assert.ok(/if \(!cardRef\(c\)\) return withActs\(el, c, url, o\);/.test(src), 'a card whose thread cannot be named still gets views and share');
assert.ok(/return many \? withActs\(a, c, url, o\) : withTalk\(a, c, url, o, kind\);/.test(src), 'a run gets the row of the thing it shows first');
assert.ok(/return withActs\(a, c, url, o\);/.test(src), 'a run of deals too');
assert.ok(/const addAll = \(items, card, acts, render\) => \{[\s\S]*?add\(items\[0\], withActs\(card, /.test(src), 'a card of several items gets the row, and is counted');
assert.ok(/addAll\(urun, updatesCard\(urun\)/.test(src), 'the updates card');
assert.ok(/addAll\(x\.ovfdPulse, pulseCard\(x\.ovfdPulse, o\)/.test(src), "the site's numbers");
assert.ok(/if \(talk && cardRef\(c\)\) row\.append\(likeButton\(c, o\)\);/.test(src), 'a heart on every card that is one thing');
assert.ok(/section-reactions`/.test(src) && /section_id: 'item', value: on \? 1 : 0/.test(src), "the heart is the item's rating in its Community thread");
console.log('feed-talk-everywhere: every card has the row; the heart rates the thing itself');
