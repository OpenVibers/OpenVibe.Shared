'use strict';
// A page's Markdown twin says where the page sits (the owner, 12-27: twins carry the same facts and links as the page):
// the breadcrumb trail is kept as one line, links and all, while every other nav is still left out.
//   node test/markdown-twin-keeps-the-trail.test.js
const assert = require('node:assert/strict');
const { markdownTwin } = require('../agent-layer');

const page = (trail) => '<html><head><title>Exercise equipment deals</title></head><body><nav aria-label="Main"><a href="/hot">Hot</a></nav>'
    + '<main>' + trail + '<h1>Exercise equipment deals</h1><p>Every price shows when it was seen.</p></main><footer><a href="/privacy">Privacy</a></footer></html>';
const twin = (trail) => markdownTwin({ html: page(trail), canonical: 'https://openvibe.deals/c/exercise-equipment' });

const listed = twin('<nav class="ov-breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Deals</a></li><li><a href="/c">Categories</a></li><li aria-current="page">Exercise equipment</li></ol></nav>');
assert.match(listed, /\n\n\[Deals\]\(\/\) \/ \[Categories\]\(\/c\) \/ Exercise equipment\n\n/);
assert.ok(!listed.includes('Hot') && !listed.includes('Privacy'), 'a menu and the footer stay out');

const plain = twin('<nav class="oc-crumbs" aria-label="Breadcrumbs"><a href="/">OpenVibe.Chat</a> / <span aria-current="page">The wire</span></nav>');
assert.match(plain, /\n\n\[OpenVibe\.Chat\]\(\/\) \/ The wire\n\n/);

const empty = twin('<nav class="ov-breadcrumbs" aria-label="Breadcrumb"></nav>');
assert.ok(!/ \/ /.test(empty.split('# Exercise equipment deals')[0]), 'an empty trail prints nothing');

const labelled = twin('<nav aria-label="Breadcrumb">Deals</nav>');
assert.match(labelled, /\n\nDeals\n\n/);

// A trail the page hides is hidden in the twin too.
for (const mark of ['hidden', 'aria-hidden="true"']) {
    const hid = twin('<nav class="ov-breadcrumbs" aria-label="Breadcrumb" ' + mark + '><ol><li><a href="/">Deals</a></li><li>Secret step</li></ol></nav>');
    assert.ok(!hid.includes('Secret step') && !hid.includes('[Deals](/)'), 'a trail marked ' + mark + ' stays out');
}
const partly = twin('<nav class="ov-breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Deals</a></li><li hidden>Secret step</li><li>Exercise equipment</li></ol></nav>');
assert.match(partly, /\n\n\[Deals\]\(\/\) \/ Exercise equipment\n\n/, 'a hidden step is left out of the line');

// A trail written as nested lists names every step once.
const nested = twin('<nav class="ov-breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Deals</a><ol><li><a href="/c">Categories</a><ol><li aria-current="page">Exercise equipment</li></ol></li></ol></li></ol></nav>');
assert.match(nested, /\n\n\[Deals\]\(\/\) \/ \[Categories\]\(\/c\) \/ Exercise equipment\n\n/);
assert.equal((nested.match(/Exercise equipment(?! deals)/g) || []).length, 1, 'the last step once');
assert.equal((nested.match(/\[Categories\]/g) || []).length, 1, 'the middle step once');

console.log('markdown-twin-keeps-the-trail: the trail is one line in the twin; menus and the footer stay out');
