'use strict';
// The full footer's link columns are folds (footer.js; the owner's short-pages rule, 2026-10-28: a phone page is one or
// two screens, and the footer alone was 1.1–1.4 of them): the server writes every column open, so a page without
// script and every crawler still has all the links; on a desktop the heading reads and behaves as a heading; on a
// phone each column is a 48 px row with a chevron.
const assert = require('assert');
const footer = require('../footer');

const links = [
    { heading: 'Watch', items: [{ name: 'Live now', url: '/browse' }, { name: 'Clips', url: '/clips' }] },
    { heading: 'Create', items: [{ name: 'Go live', url: '/go-live' }] },
];
const html = footer.buildHTML({ service: 'live', variant: 'full', links });

const folds = html.match(/<details class="ovf-fold"[^>]*>/g) || [];
assert.ok(folds.length >= 4, `the site's columns, Network and Legal are folds (${folds.length})`);
assert.ok(folds.every((d) => / open\b/.test(d)), 'every fold is written open');
// Each fold's line says how many links it holds (4.93.2): a site's own columns, the network's eight groups,
// the For AI agents door and Everything else (10, 12-17), Legal.
const counts = { Watch: null, Create: null, Network: 10, Legal: null };
for (const [label, heading] of [['Watch', 'Watch'], ['Create', 'Create'], ['The OpenVibe network', 'Network'], ['Legal', 'Legal']]) {
    const re = new RegExp(`<nav class="ovf-col" aria-label="${label}"><details class="ovf-fold" open><summary><h2>${heading}</h2><span class="ovf-fold-n">(\\d+) links?</span></summary>`);
    const m = re.exec(html);
    assert.ok(m && Number(m[1]) > 0, `${label}: the fold's line carries its count`);
    if (counts[heading]) assert.strictEqual(Number(m[1]), counts[heading], `${label}: ${counts[heading]} links`);
    assert.match(html, re, `${label}: a nav, its fold and its heading as the summary`);
}
for (const href of ['/browse', '/clips', '/go-live']) assert.ok(html.includes('href="' + href + '"'), `${href} stays in the page`);
assert.ok(html.includes('href="https://openvibe.network/agents"'), 'the network column carries the agents front door (the HTML page people land on)');

// The compact footer opens into the whole one: its columns are folds too.
const compact = footer.buildHTML({ service: 'live', variant: 'compact', links });
assert.ok((compact.match(/<details class="ovf-fold" open>/g) || []).length >= 4, 'the compact footer\'s whole footer folds the same way');

// Desktop: the summary is not a control. Phone: a 48 px row with a chevron.
const css = footer.CSS;
assert.match(css, /\.ovf-fold>summary\{list-style:none;cursor:default;pointer-events:none\}/);
const phone = css.slice(css.indexOf('@media (max-width:560px)'));
assert.ok(phone.length < css.length, 'the phone block exists');
assert.match(phone, /\.ovf-fold>summary\{pointer-events:auto;cursor:pointer;[^}]*min-height:48px\}/);
assert.match(phone, /\.ovf-fold\[open\]>summary::after\{transform:/);

// An untitled or empty group is never a fold (4.202.0's screenshots showed two "0 links" folds with no heading).
{
    const empty = footer.buildHTML({ service: 'live', variant: 'full', links: [{ heading: '', items: [] }, { heading: 'Nothing', items: [] }, { heading: '', items: [{ name: 'X', url: '/x' }] }, ...links] });
    assert.ok(!/<h2><\/h2>/.test(empty), 'no fold without a heading');
    assert.ok(!/>0 links</.test(empty), 'no fold with no links');
    assert.strictEqual((empty.match(/<details class="ovf-fold"/g) || []).length, folds.length, 'only the real columns are folds');
}

console.log('footer-folds: all checks passed');
