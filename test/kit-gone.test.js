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
assert.match(html, /<span class="ovk-gone-mark" aria-hidden="true"><span class="ovk-gone-ring"><\/span><svg class="ovk-i"/, 'the mark in its ring, hidden from screen readers');
assert.match(html, /<h1 id="ovk-gone-h" class="ovk-gone-title">Stream not found<\/h1>/, 'the heading names what is missing');
assert.ok(html.includes('&lt;another&gt; account&#39;s.') || html.includes('&lt;another&gt; account&#x27;s.'), 'the words are escaped');
assert.match(html, /class="ovk-btn ovk-btn--primary"[^>]*href="\/streams"|href="\/streams"[^>]*class="ovk-btn ovk-btn--primary"/, 'the first way on is the primary button');
assert.match(html, /class="ovk-btn ovk-btn--quiet"[^>]*href="\/go-live"|href="\/go-live"[^>]*class="ovk-btn ovk-btn--quiet"/, 'the others are quiet, with a shape of their own');
assert.ok(!html.includes('Fourth'), 'three ways on at most');
assert.match(kit.gone({ title: 'Gone', headingLevel: 2 }), /<h2 id="ovk-gone-h"/, 'an h2 where the page has its own h1');
assert.ok(!kit.gone({ title: 'Gone' }).includes('ovk-gone-ways'), 'no empty row of ways');

const css = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
assert.match(css, /\.ovk-gone \{ display: grid; grid-template-columns: minmax\(0, 1fr\); place-items: center; min-height: min\(72vh, 680px\)/, 'the card is centred in the room the page has');
assert.match(css, /\.ovk-gone-mark > \.ovk-i \{ width: 42px; height: 42px;/, 'the mark fills its 92 px ring');

// 4.434.0 (the owner, 12-13, of Community's "Paste not found": "the button styles are lame, need icons, and the overall
// layout and design these kinda pages needs overhaul").
const full = kit.gone({ status: 404, title: 'Paste not found', text: 'It may have been deleted.', icon: 'link-off',
    actions: [{ href: '/new', label: 'New paste' }, { href: '/pastes', label: 'Browse pastes' }, { href: '/', label: 'Home' }],
    search: { action: '/pastes', placeholder: 'Search pastes' },
    more: { title: 'New on Community', items: [{ href: '/p/a', title: 'A paste', meta: '2h' }, { href: '/p/b', title: 'Another' }] },
    report: { href: 'https://openvibe.network/report?url=x' } });
const ways = full.slice(full.indexOf('ovk-gone-ways'), full.indexOf('</p>', full.indexOf('ovk-gone-ways')));
assert.strictEqual((ways.match(/<svg class="ovk-i/g) || []).length, 3, 'every way on carries an icon');
assert.ok(ways.indexOf(kit.icon('plus')) >= 0 && ways.indexOf(kit.icon('list')) >= 0 && ways.indexOf(kit.icon('home')) >= 0, 'New, Browse and Home get plus, list and home from their words');
assert.match(full, /<p class="ovk-gone-code"><b>404<\/b><span>Not found<\/span><\/p>/, 'the status as a chip');
assert.match(full, /<form class="ovk-gone-find" role="search" action="\/pastes" method="get">/, 'a search of the site');
assert.match(full, /<input type="search" name="q" placeholder="Search pastes"/, 'with its words');
assert.match(full, /<h2 class="ovk-gone-more-h">New on Community<\/h2>/, 'a few things worth opening');
assert.strictEqual((full.match(/<li><a href="\/p\//g) || []).length, 2, 'each one a link');
assert.match(full, /<p class="ovk-gone-foot"><a href="https:\/\/openvibe\.network\/report\?url=x">/, 'and a quiet report link');
assert.match(kit.gone({ status: 503, title: 'Down' }), /class="ovk-gone is-error"/, 'a 5xx wears the error tone');
assert.match(css, /\.ovk-gone \.ovk-gone-ways > \.ovk-btn \{ width: 100%; min-height: 48px; min-width: 0; padding-inline: 12px; white-space: nowrap; \}/, 'on a phone the ways are 48 px tall, one line, the primary full width');
assert.match(css, /html\[data-ov-motion=off\] \.ovk-gone-card, html\[data-ov-motion=off\] \.ovk-gone-ring/, 'Off stops the motion');
console.log('kit-gone: the card, its words escaped, the ways on with icons, the status chip, search, a few things worth opening, report, the CSS: passed');
