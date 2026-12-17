'use strict';
// Shared kit classes show a keyboard focus ring on every site (12-16: Media #643, Community #642, Compare #226,
// Services #481, Cam #343, Domains #339, Today #351, Vision #354 each patched a local ring for these classes):
// stats links, stretched card links, and room hero chips. The ring is 2 px accent, shaped like its element, and a
// stretched card link draws inside the card (offset -2px) so overflow: hidden or a rail cannot clip it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const kit = require('../kit');
const sc = require('../showcase');

const kitCss = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
const roomCss = fs.readFileSync(path.join(__dirname, '..', 'room.css'), 'utf8');

// Numbers strip links (kit.css, and room.css copies the strip so a front page can load room.css alone).
const statsRing = '.ovk-stats a:focus-visible { outline: 2px solid var(--ovk-accent); outline-offset: 2px; border-radius: var(--ov-radius-1); }';
assert.ok(kitCss.includes(statsRing), 'kit.css: a stats link draws a 2 px accent ring with the small radius');
assert.ok(roomCss.includes(statsRing), 'room.css: the standalone numbers strip carries the same ring');
assert.ok(!/\.ovk-stat--link dt a:focus-visible \{ outline: none; \}/.test(kitCss) && !/\.ovk-stat--link dt a:focus-visible \{ outline: none; \}/.test(roomCss),
    'no rule takes the ring away from a focused stats link');
assert.ok(!/\.ovk-stat--link:focus-within \{/.test(kitCss) && !/\.ovk-stat--link:focus-within \{/.test(roomCss),
    'one ring: the tile does not draw a second ring beside the link\'s');

// Card links (the stretched link pattern): the pseudo-element covers the card, so it carries the card's radius and
// draws its outline 2 px inside the card.
assert.match(roomCss, /\.ovk-card-link::after \{ content: ""; position: absolute; inset: 0; z-index: 1; border-radius: var\(--ovk-radius\); \}/,
    'the stretched card link shares the card\'s radius');
assert.match(roomCss, /\.ovk-card-link:focus-visible \{ outline: none; \}/,
    'the inline title link itself draws no text ring beside the card ring');
assert.match(roomCss, /\.ovk-card-link:focus-visible::after \{ outline: 2px solid var\(--room-accent, var\(--ovk-accent\)\); outline-offset: -2px; \}/,
    'a focused card link draws its 2 px ring 2 px inside the card, clear of overflow: hidden');
assert.ok(!/outline-offset: 3px/.test(roomCss) || !/\.ovk-card-link:focus-visible::after \{[^}]*outline-offset: 3px/.test(roomCss),
    'the old outer offset that rails/clips could cut is gone');

// Room hero chips: pills, so the ring is drawn outside their pill edge with the pill radius; the hover rule no longer
// zeroes the outline.
assert.match(roomCss, /\.sc-room-chips a\{[^}]*border-radius:999px/, 'a room chip is a pill');
assert.match(roomCss, /\.sc-room-chips a:hover,\.sc-room-chips a:focus-visible\{[^}]*\}/, 'the hover/focus colour rule is still there');
assert.ok(!/\.sc-room-chips a:hover,\.sc-room-chips a:focus-visible\{[^}]*outline:0/.test(roomCss), 'the hover/focus rule no longer hides the ring');
assert.match(roomCss, /\.sc-room-chips a:focus-visible\{outline:2px solid var\(--room-accent,#3b82f6\);outline-offset:2px;border-radius:999px\}/,
    'a focused room chip draws a 2 px ring with the pill shape');

// The builders that draw these classes still produce them.
assert.ok(kit.stats([[3, 'things', '/things']]).includes('<dl class="ovk-stats"'), 'kit.stats draws the numbers strip');
assert.ok(kit.card({ href: '/card', title: 'Card' }).includes('class="ovk-card-link"'), 'kit.card draws the stretched card link');
assert.ok(sc.room({ room: 'surf', hero: { title: 'Surf', chips: [{ label: 'Try', href: '/try' }] } }).includes('class="sc-room-chips"'), 'sc.room draws the hero chips');
console.log('kit-focus-rings: stats links, stretched card links and room chips draw one shared keyboard ring: passed');
