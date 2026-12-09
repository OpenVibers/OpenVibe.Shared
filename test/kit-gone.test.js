'use strict';
// kit.gone (4.386.0): a missing thing's page body, one centred card with the mark, the heading, what happened and the
// ways on (the owner, 12-09, on OpenRestream's "Stream not found": "improve how error pages are").
//   node test/kit-gone.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const kit = require('../kit');

const html = kit.gone({
    title: 'Stream not found',
    text: 'It was deleted, or it is <another> account\'s.',
    actions: [{ href: '/streams', label: 'Your streams' }, { href: '/go-live', label: 'Go live' }, { href: '/', label: 'Home' }, { href: '/x', label: 'Fourth' }],
});
assert.match(html, /^<section class="ovk-gone" aria-labelledby="ovk-gone-h">/, 'a labelled section');
assert.match(html, /<span class="ovk-gone-mark" aria-hidden="true"><svg class="ovk-i"/, 'the mark, hidden from screen readers');
assert.match(html, /<h1 id="ovk-gone-h" class="ovk-gone-title">Stream not found<\/h1>/, 'the heading names what is missing');
assert.ok(html.includes('&lt;another&gt; account&#39;s.') || html.includes('&lt;another&gt; account&#x27;s.'), 'the words are escaped');
assert.match(html, /class="ovk-btn ovk-btn--primary"[^>]*href="\/streams"|href="\/streams"[^>]*class="ovk-btn ovk-btn--primary"/, 'the first way on is the primary button');
assert.match(html, /class="ovk-btn ovk-btn--ghost"[^>]*href="\/go-live"|href="\/go-live"[^>]*class="ovk-btn ovk-btn--ghost"/, 'the others are quiet');
assert.ok(!html.includes('Fourth'), 'three ways on at most');
assert.match(kit.gone({ title: 'Gone', headingLevel: 2 }), /<h2 id="ovk-gone-h"/, 'an h2 where the page has its own h1');
assert.ok(!kit.gone({ title: 'Gone' }).includes('ovk-gone-ways'), 'no empty row of ways');

const css = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
assert.match(css, /\.ovk-gone \{ display: grid; place-items: center; min-height: min\(62vh, 560px\)/, 'the card is centred in the room the page has');
assert.match(css, /\.ovk-gone-mark > \.ovk-i \{ width: 34px; height: 34px; \}/, 'the mark fills its 64 px tile');
console.log('kit-gone: the card, its words escaped, the ways on, the CSS: passed');
