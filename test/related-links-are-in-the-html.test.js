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
// PR #1317 review (4): a secret is refused however its name is spelled and wherever it sits; the browser file agrees.
const OVR = require('../ov-related.js');
const secretLinks = ['https://openvibe.video/x?accessToken=abc', 'https://openvibe.video/x?api-key=abc', 'https://openvibe.video/x#access_token=abc',
    'https://openvibe.video/x?X-Amz-Signature=abc', 'https://openvibe.video/x;jsessionid=abc', 'https://openvibe.video/x#/cb?id_token=abc',
    'https://openvibe.video/x?%74oken=abc', 'https://openvibe.video/x?a=1&Session_ID=abc', 'https://openvibe.video/x?client_secret=abc'];
for (const url of secretLinks) {
    assert.equal(related.cards([{ url, title: 'x' }]).length, 0, 'the server refuses ' + url);
    assert.equal(OVR.pick([{ url, title: 'x' }]).length, 0, 'the browser refuses ' + url);
}
const plainLinks = ['https://openvibe.video/watch?v=1', 'https://openvibe.community/search?q=keys&author=ada&page=2', 'https://openvibe.wiki/E=mc2#history'];
for (const url of plainLinks) {
    assert.equal(related.cards([{ url, title: 'x' }]).length, 1, 'the server keeps ' + url);
    assert.equal(OVR.pick([{ url, title: 'x' }]).length, 1, 'the browser keeps ' + url);
}

// PR #1317 review (6): one page however it is written is one card, and never this page, with or without a site.
const variants = [
    { url: 'https://openvibe.community/p/abc', title: 'A post' },
    { url: 'https://openvibe.community/p/abc/', title: 'The same post' },
    { url: 'https://www.openvibe.community/p/abc#replies', title: 'The same post again' },
    { url: 'https://openvibe.video/watch?v=2', title: 'Another clip' },
    { url: 'https://openvibe.video/watch?v=3', title: 'A third clip' },
];
assert.deepStrictEqual(related.cards(variants).map((c) => c.title), ['A post', 'Another clip', 'A third clip'], 'a trailing slash, www or fragment is not a second card');
assert.deepStrictEqual(related.cards(variants, { here: 'https://openvibe.community/p/abc/' }).map((c) => c.title), ['Another clip', 'A third clip'], 'this page, written with a slash, is not a card');
assert.deepStrictEqual(related.render({ items: variants, here: 'https://openvibe.video/watch?v=2' }).match(/ovrl-t">[^<]+/g), ['ovrl-t">A post', 'ovrl-t">A third clip'], 'render leaves this page out too');
assert.deepStrictEqual(OVR.pick(variants, { here: 'https://openvibe.community/p/abc/#top' }).map((c) => c.title), ['Another clip', 'A third clip'], 'the browser leaves this page out however it is written');
assert.deepStrictEqual(OVR.pick(variants).map((c) => c.title), ['A post', 'Another clip', 'A third clip'], 'the browser shows one card per page');

// PR #1317 review (2): the documented search() -> render() path keeps each card's kind: render() reads cards() output
// again, so "Clip" stays "Clip" in the meta line and the big text, the same as rendering the raw rows.
const picked = related.cards(rows, { site: 'openvibe.wiki' });
assert.deepStrictEqual(picked.map((c) => c.kind), ['Clip', 'Post'], 'cards() names the kinds');
const fromCards = related.render({ items: picked, q: 'A clip of the stream', site: 'openvibe.wiki' });
assert.match(fromCards, /<span class="ovrl-s">Clip · OpenVibe\.Video<\/span>/, 'a card rendered again keeps its kind in the meta line');
assert.match(fromCards, /<span class="ovrl-big">Post<\/span>/, 'and in the big text');
assert.strictEqual(fromCards, html, 'rendering the cards is rendering the rows');
const everyKind = ['paste', 'vod', 'tld', 'pic', 'track', 'wiki'].map((type, i) => ({ url: 'https://openvibe.video/k' + i, title: 'K' + i, type }));
assert.deepStrictEqual(related.cards(related.cards(everyKind)).map((c) => c.kind), related.cards(everyKind).map((c) => c.kind), 'every kind survives a second pass (Domain, Picture, Song too)');
assert.deepStrictEqual(related.cards([{ url: 'https://openvibe.video/c', title: 'C', type: 'Clip' }]).map((c) => c.kind), ['Clip'], 'a kind in any case');
assert.deepStrictEqual(OVR.pick([{ url: 'https://openvibe.video/c', title: 'C', type: 'Clip' }, { url: 'https://openvibe.video/d', title: 'D', type: 'clip' }]).map((c) => c.kind), ['Clip', 'Clip'], 'the browser reads a kind in any case too');

const marked = related.render({ items: [{ url: 'https://openvibe.video/x', title: '<img src=x onerror=alert(1)>' }] });
assert.ok(!marked.includes('<img') && marked.includes('&lt;img'), 'a title is text, never markup');

// Search: the public Search Fabric, kept a minute, never longer than the timeout, never a throw.
// A Search that never settles would let Node exit quietly with 0: the run counts only if it reached the end.
let finished = false;
process.on('exit', (code) => { if (!finished && !code) { console.error('related: the checks stopped before the end'); process.exitCode = 1; } });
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

    // PR #1317 review (3): the minute's answer is shared, the choice is per caller: a page is never its own relative.
    let asked = 0;
    const fetchVariants = async () => { asked++; return { ok: true, json: async () => ({ results: variants }) }; };
    const searched = await related.search('a clip', { site: 'openvibe.wiki', fetch: fetchOk });
    assert.match(related.render({ items: searched, site: 'openvibe.wiki' }), /<span class="ovrl-s">Clip · OpenVibe\.Video<\/span>/, 'search() then render(), as the module documents, keeps the kind');
    const elsewhere = await related.search('one post', { site: 'openvibe.wiki', here: 'https://openvibe.wiki/a', fetch: fetchVariants });
    assert.ok(elsewhere.some((c) => c.url === 'https://openvibe.community/p/abc'), 'another page shows the post');
    const onThePost = await related.search('one post', { site: 'openvibe.wiki', here: 'https://openvibe.community/p/abc', fetch: fetchVariants });
    assert.ok(!onThePost.some((c) => c.url === 'https://openvibe.community/p/abc'), 'the post itself, asking the same words, is not shown itself');
    const onVideo = await related.search('one post', { site: 'openvibe.video', fetch: fetchVariants });
    assert.ok(!onVideo.some((c) => /openvibe\.video/.test(c.url)), 'another site asking the same words gets its own cut');
    const again = await related.search('one post', { site: 'openvibe.wiki', here: 'https://openvibe.wiki/a', fetch: fetchVariants });
    assert.deepStrictEqual(again, elsewhere, 'the first page still gets its cards');
    assert.equal(asked, 1, 'one request for all of them');

    // A failed Search is not kept as "nothing": the next page asks again and shows the cards.
    let tries = 0;
    const flaky = async () => { tries++; if (tries === 1) throw new Error('down'); return { ok: true, json: async () => ({ results: variants }) }; };
    assert.deepStrictEqual(await related.search('flaky words', { fetch: flaky }), [], 'the failed answer shows nothing');
    assert.equal((await related.search('flaky words', { fetch: flaky })).length, 3, 'the next page asks again');
    assert.equal(tries, 2);
    let tries5 = 0;
    const down = async () => { tries5++; return { ok: false, json: async () => ({}) }; };
    await related.search('refused words', { fetch: down });
    await related.search('refused words', { fetch: down });
    assert.equal(tries5, 2, 'a refused answer (not ok) is not kept either');

    // A transport that ignores the abort still never holds the page past the timeout, and its late answer is not kept.
    let release;
    const deaf = () => new Promise((ok) => { release = () => ok({ ok: true, json: async () => ({ results: variants }) }); });
    const started = Date.now();
    assert.deepStrictEqual(await related.search('deaf words', { timeoutMs: 20, fetch: deaf }), []);
    assert.ok(Date.now() - started < 1000, 'the timeout holds');
    release();
    await new Promise((ok) => setImmediate(ok));
    let asked2 = 0;
    await related.search('deaf words', { fetch: async () => { asked2++; return { ok: true, json: async () => ({ results: [] }) }; } });
    assert.equal(asked2, 1, 'the late answer was dropped, not kept');

    // The browser piece leaves a server-drawn place alone.
    const browser = fs.readFileSync(path.join(__dirname, '..', 'ov-related.js'), 'utf8');
    assert.ok(browser.includes("place.getAttribute('data-ov-ssr') !== null"), 'ov-related.js skips a place the server drew');
    finished = true;
    console.log('related: the links are in the HTML, safe, cached, and never block a page');
})().catch((e) => { console.error(e); process.exit(1); });
