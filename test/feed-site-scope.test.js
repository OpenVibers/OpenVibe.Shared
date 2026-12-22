'use strict';
// 4.480.0 (the owner, 12-20, on OpenVibe.Video: a 'Feed' page that "should reuse our multipurpose modular shared universal
// versatile feed feature … filtered to only openvibe.video related" content, reusable "across different sites with
// different types of content from deals to video"): feed(el, { kinds, sites, allLabel }) scopes the one feed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');

const grab = (re, name) => { const m = re.exec(src); assert.ok(m, `${name} is in ov-home.js`); return m[0]; };
const kinds = grab(/    const KINDS = \[\['', 'For you'\][^\n]*\n/, 'KINDS');
const consts = grab(/    const FEED_KIND_RE = [^\n]*\n/, 'the scope patterns');
const scope = grab(/    function feedScope\(o\) \{[\s\S]*?\n    \}\n/, 'feedScope');
const scopeKinds = grab(/    const SCOPE_KINDS = [^\n]*\n/, 'SCOPE_KINDS');
const chips = grab(/    function feedChips\(o, signed[^\n]*\) \{[\s\S]*?\n    \}\n/, 'feedChips');
const url = grab(/    function feedUrl\(o, kind, cursor[^\n]*\) \{[\s\S]*?\n    \}\n/, 'feedUrl');
const box = { URLSearchParams };
vm.runInNewContext(`const FRAME = 'https://openvibe.network/api/frame';\n${kinds}${consts}${scope}${scopeKinds}${chips}${url}
this.feedScope = feedScope; this.feedChips = feedChips; this.feedUrl = feedUrl;`, box);
const q = (u) => Object.fromEntries(new URL(u).searchParams);
const plain = (v) => JSON.parse(JSON.stringify(v));   // values made in the sandbox carry its own prototypes

// The unscoped feed is as before: no kinds or sites asked for, every chip.
assert.deepStrictEqual(q(box.feedUrl({}, '', null)), { limit: '12' });
assert.deepStrictEqual(q(box.feedUrl({}, 'clip', 'c1')), { limit: '12', kind: 'clip', cursor: 'c1' });
assert.ok(box.feedChips({}, true).length > 6, 'every kind has its chip');
assert.strictEqual(box.feedChips({}, true)[0][1], 'For you');

// A video site's feed: All asks for its kinds; one chip asks for that kind only; Following keeps the scope.
const video = { kinds: ['live', 'video', 'clip', 'stream'], allLabel: 'All videos' };
assert.deepStrictEqual(q(box.feedUrl(video, '', null)), { limit: '12', kinds: 'live,video,clip,stream' });
assert.deepStrictEqual(q(box.feedUrl(video, 'clip', null)), { limit: '12', kind: 'clip' });
assert.deepStrictEqual(q(box.feedUrl(video, 'following', null)), { limit: '12', following: '1', kinds: 'live,video,clip,stream' });
const shown = plain(box.feedChips(video, true)).map(([k]) => k);
assert.deepStrictEqual(shown.filter((k) => !['', 'following'].includes(k)).sort(), ['clip', 'live', 'stream', 'video'], 'only its kinds have chips, Streams included');
assert.strictEqual(box.feedChips(video, true)[0][1], 'All videos', 'the first chip takes the site\'s label');
assert.ok(!box.feedChips(video, false).some(([k]) => k === 'following'), 'Following only when signed in');

// Sites, and nothing unsafe reaches the address.
assert.deepStrictEqual(q(box.feedUrl({ sites: ['deals'] }, '', null)), { limit: '12', sites: 'deals' });
assert.deepStrictEqual(plain(box.feedScope({ kinds: ['video', 'Bad Kind', 'x&y=1', 5], sites: ['media-hub', 'Not.A.Site', '../x'] })),
    { kinds: ['video'], sites: ['media-hub'], closed: false, scoped: true });
// A filter given but holding nothing valid closes the feed, whatever the other says (the review of #936).
for (const o of [{ kinds: [] }, { kinds: ['Bad'], sites: ['video'] }, { kinds: ['notakind'], sites: ['video'] }, { kinds: ['video'], sites: [] }, { sites: 'video' }, { sites: null }]) {
    assert.strictEqual(box.feedScope(o).closed, true, JSON.stringify(o));
    assert.strictEqual(box.feedUrl(o, '', null), null, 'no feed URL when closed');
}
assert.strictEqual(box.feedScope({}).scoped, false, 'no filter: unscoped');
assert.strictEqual(box.feedChips({ sites: ['deals'], allLabel: 'All deals' }, true)[0][1], 'All deals', 'sites only: allLabel');
console.log('feed-site-scope: ok');
