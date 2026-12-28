'use strict';
// The full footer's link columns are folds (footer.js; the owner's short-pages rule, 2026-10-28: a phone page is one or
// two screens, and the footer alone was 1.1–1.4 of them): every column is printed folded, the same markup for every
// visitor and crawler, with all its links in the page; a phone is short before any script, and wider than a phone
// footer.css shows a folded column's links, where the heading reads and behaves as a heading; on a phone each column
// is a 48 px row with a chevron.
const assert = require('assert');
const footer = require('../footer-server');

const links = [
    { heading: 'Watch', items: [{ name: 'Live now', url: '/browse' }, { name: 'Clips', url: '/clips' }] },
    { heading: 'Create', items: [{ name: 'Go live', url: '/go-live' }] },
];
const html = footer.buildHTML({ service: 'live', variant: 'full', links });

const folds = html.match(/<details class="ovf-fold"[^>]*>/g) || [];
assert.ok(folds.length >= 4, `the site's columns, Network and Legal are folds (${folds.length})`);
assert.ok(folds.every((d) => !/ open\b/.test(d)), 'every fold is printed folded');
// Every authored column and actual directory group has a heading, plain links and its own count.
for (const [label, count] of [['Watch', 2], ['Create', 1]]) {
    const re = new RegExp(`aria-label="${label}"><details class="ovf-fold"><summary><h2>${label}</h2><span class="ovf-fold-n">${count} links?</span>`);
    assert.match(html, re, `${label}: actual links and a named fold`);
}
const {sites,groups}=require('../crawl-sites.json');
for(const group of groups) assert.ok(html.includes('<h2>'+group.name.replace(/&/g,'&amp;')+'</h2>'), group.name);
assert.strictEqual((html.match(/data-ovf-site=/g)||[]).length, sites.length, 'one canonical directory link for every public site');
assert.strictEqual((html.match(/aria-label="Legal"/g)||[]).length,1,'one legal row');
for (const href of ['/browse', '/clips', '/go-live']) assert.ok(html.includes('href="' + href + '"'), `${href} stays in the page`);
assert.ok(html.includes('href="https://openvibe.network/agents"'), 'the network column carries the agents front door (the HTML page people land on)');

// The compact footer opens into the whole one: its columns are folds too.
const compact = footer.buildHTML({ service: 'live', variant: 'compact', links });
assert.ok((compact.match(/<details class="ovf-fold">/g) || []).length >= 4, 'the compact footer\'s whole footer folds the same way');

// Desktop: the summary is not a control. Phone: a 48 px row with a chevron.
const css = footer.CSS;
assert.match(css, /\.ovf-fold>summary\{list-style:none;cursor:default;pointer-events:none\}/);
assert.match(css, /@media not \(max-width:560px\)\{\.ovf-fold::details-content\{content-visibility:visible\}\}/, 'wider than a phone a folded column shows its links');
assert.match(css, /@supports not selector\(::details-content\)\{\.ovf-fold>summary\{pointer-events:auto;cursor:pointer\}\}/, 'a browser that cannot show them can open the column');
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
