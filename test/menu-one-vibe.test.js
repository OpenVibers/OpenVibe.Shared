'use strict';
// One Vibe in the menu (4.422.0; the owner, 12-13: "Why do we have like vibe chat and then vibe chat tab in the same menu
// … it should just bring you to the vibe tab … it's missing shit like codes"): when Chat's own Vibe page opens inside the
// menu's Chat door, the menu shows its Vibe tab instead (the session surface with Codes and Actor) and the frame goes back
// to Chat's start. The Feed tab's live bar sits right under the tabs with lower pills; the My tab's first section closer.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const dock = read('dock.js');
const hello = dock.slice(dock.indexOf("if (e.data.type === 'ov-chat-hello') {"), dock.indexOf("} else if (e.data.type === 'ov-chat-ready') {"));
assert.ok(hello.length > 0, 'the hello handler');
assert.match(hello, /\/\^\\\/vibe\(\\\/\|\$\)\/\.test\(String\(e\.data\.path/, 'Chat\'s /vibe is recognised');
assert.match(hello, /root\.OpenVibeSearch\.door\('vibe'\)/, 'the menu\'s Vibe tab opens');
assert.match(hello, /setTab\('vibe', true\)/, 'the Dock on its own shows its own Vibe');
assert.match(hello, /encodeURIComponent\('\/'\)/, 'the frame goes back to Chat\'s start');
const search = read('search.css');
assert.match(search, /\.ovs-list > \.ovh\[data-sec="wall-top"\]:not\(:has\(> :not\(:empty\)\)\) \{ display: none; \}/);
assert.match(search, /\.ovs-livebar \.ovs-live \{ height: 36px; padding: 0 12px;/);
assert.match(search, /\.ovs-list > \.ovs-appshome > \.ovh-sec:first-child \{ padding-top: 4px; \}/);
console.log('menu one vibe: Chat\'s Vibe opens the menu\'s Vibe; the Feed and My tabs sit closer');
