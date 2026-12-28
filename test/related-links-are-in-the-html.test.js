'use strict';
// An item's relatives on the other OpenVibe sites are in the HTML the server sends (the owner, 12-27: "interconnect all
// our sites and improve agent parsing"): openvibe-shared/related prints the cards ov-related.css styles, and the browser
// piece leaves a server-drawn place alone. Nothing invented: only https OpenVibe addresses, never this site or this
// page, never a link carrying a secret.
//   node test/related-links-are-in-the-html.test.js
const assert = require('node:assert/strict');
const related = require('../related');
const fs = require('node:fs');
const path = require('node:path');

const rows = [
    { url: 'https://openvibe.video/watch?v=1', title: 'A clip of the stream', type: 'clip', snippet: 'The best minute' },
    { url: 'https://openvibe.community/p/abc', title: 'A post about it', type: 'post' },
    { url: 'https://openvibe.wiki/other', title: 'This site itself', type: 'page' },
    { url: 'https://openvibe.video/watch?v=1', title: 'The same clip again', type: 'clip' },
];
const html = related.render({ items: rows, q: 'A clip of the stream', site: 'openvibe.wiki' });
assert.match(html, /^<section class="ovrl" data-ov-related data-ov-ssr/);
assert.match(html, /<h2 class="ovrl-h">Elsewhere on OpenVibe<\/h2>/);
assert.match(html, /<a class="ovrl-card" href="https:\/\/openvibe\.video\/watch\?v=1" rel="noopener">/);
assert.match(html, /<span class="ovrl-t">A clip of the stream<\/span>/);
assert.match(html, /<span class="ovrl-s">Clip · OpenVibe\.Video<\/span>/);
assert.match(html, /<span class="ovrl-quote">The best minute<\/span>/);
assert.equal((html.match(/<li>/g) || []).length, 2, 'this site and a repeat are left out');
assert.ok(!html.includes('openvibe.wiki/other'), 'never this site');
assert.equal(related.render({ items: [], site: 'openvibe.wiki' }), '', 'nothing to show prints nothing');
const styled = related.render({ items: rows, site: 'openvibe.wiki', css: '/shared/ov-related.css?v=abc' });
assert.match(styled, /^<link id="ov-related-css" rel="stylesheet" href="\/shared\/ov-related\.css\?v=abc"><section class="ovrl"/, 'the caller may bring the stylesheet for readers without scripts');

// Safety: no script, no other network, no secret in a link, no user name in a link.
assert.equal(related.cards([{ url: 'javascript:alert(1)', title: 'x' }]).length, 0);
assert.equal(related.cards([{ url: 'http://evil.example/x', title: 'x' }]).length, 0);
assert.equal(related.cards([{ url: 'https://openvibe.video.evil.example/x', title: 'x' }]).length, 0);
assert.equal(related.cards([{ url: 'https://openvibe.video/x?token=abc', title: 'x' }]).length, 0);
assert.equal(related.cards([{ url: 'https://user:pw@openvibe.video/x', title: 'x' }]).length, 0);
assert.equal(related.cards([{ url: 'https://openvibe.video/x', title: '  ' }]).length, 0);
assert.equal(related.cards(rows, { limit: 1 }).length, 1, 'the limit holds');
const marked = related.render({ items: [{ url: 'https://openvibe.video/x', title: '<img src=x onerror=alert(1)>' }] });
assert.ok(!marked.includes('<img') && marked.includes('&lt;img'), 'a title is text, never markup');

// Search: the public Search Fabric, kept a minute, never longer than the timeout, never a throw.
(async () => {
    let calls = 0;
    const fetchOk = async (url) => { calls++; assert.match(url, /^https:\/\/openvibe\.network\/api\/frame\/query\?q=/); return { ok: true, json: async () => ({ results: rows }) }; };
    const first = await related.search('a clip', { site: 'openvibe.wiki', fetch: fetchOk });
    assert.equal(first.length, 2);
    const second = await related.search('a clip', { site: 'openvibe.wiki', fetch: fetchOk });
    assert.equal(second.length, 2);
    assert.equal(calls, 1, 'the second page of the same words costs no request');
    const slow = await related.search('slow words', { site: 'openvibe.wiki', timeoutMs: 20, fetch: (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted')))) });
    assert.deepStrictEqual(slow, [], 'a slow Search means no section, never a slow page');
    const broken = await related.search('broken words', { site: 'openvibe.wiki', fetch: async () => { throw new Error('down'); } });
    assert.deepStrictEqual(broken, [], 'a failed Search throws nothing');
    assert.deepStrictEqual(await related.search('   ', { site: 'openvibe.wiki', fetch: fetchOk }), [], 'no words, no request');

    // The browser piece leaves a server-drawn place alone.
    const browser = fs.readFileSync(path.join(__dirname, '..', 'ov-related.js'), 'utf8');
    assert.ok(browser.includes("place.getAttribute('data-ov-ssr') !== null"), 'ov-related.js skips a place the server drew');
    console.log('related: the links are in the HTML, safe, cached, and never block a page');
})().catch((e) => { console.error(e); process.exit(1); });
