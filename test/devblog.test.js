'use strict';
// openvibe-shared/devblog (4.348.0): the devblog look every site and bot shares. The title art is an SVG in five
// treatments with ids of its own (two on a page never share a filter); titles, summaries and names are escaped; only
// http(s) and same-site addresses become links or pictures; a picture's address cannot break out of its style
// attribute; a rendered body is cut at its h2s into parts with their first picture; devblog.css matches the module.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const D = require('../devblog');

// Title art.
for (const style of D.STYLES) {
    const svg = D.titleArt({ title: 'Printed and polished', style, hue: 12, kicker: 'Devblog' });
    assert.match(svg, /^<svg class="ovdb-art-svg" data-style="[a-z]+" viewBox="0 0 1200 \d+" role="img" aria-label="Printed and polished"/, style);
    assert.ok(svg.includes(`data-style="${style}"`) && svg.includes('textLength='), `${style}: lines fitted to their width`);
    assert.ok(svg.includes('>DEVBLOG</text>'), `${style}: the kicker`);
}
const a = D.titleArt({ title: 'One', style: 'slab' }), b = D.titleArt({ title: 'Two', style: 'slab' });
const ids = (s) => [...s.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
assert.ok(ids(a).length && ids(a).every((x) => !ids(b).includes(x)), 'two arts on a page never share an id');
assert.strictEqual(D.titleArt({ title: 'Same title' }), D.titleArt({ title: 'Same title' }), 'the same title draws the same art');
assert.deepStrictEqual(D.lines('Printed and polished'), ['PRINTED', 'AND POLISHED']);
assert.strictEqual(D.lines('Uzi').length, 1);
assert.ok(D.lines('One sign-in now opens Actor, AI and Network').length <= 3);

// Escaping and addresses.
const evil = { title: '<script>alert(1)</script>', summary: '"><img src=x onerror=alert(1)>', url: 'javascript:alert(1)', image: 'javascript:alert(2)',
    category: { name: '<b>x</b>', url: 'javascript:void 0' }, author: { name: '<i>bot</i>', avatar: 'data:image/png;base64,AAAA', url: '//ok.example/u' }, date: '2026-11-28' };
for (const html of [D.hero(evil), D.card(evil), D.postHead(evil), D.section({ heading: '<h1>x</h1>', html: '<p>trusted</p>', author: evil.author }, evil)]) {
    assert.ok(!/<script|<img src=x|<b>x|<i>bot|<h1>x/.test(html), 'text is escaped');
    assert.ok(!/javascript:|data:image/.test(html), 'only http(s) and same-site addresses');
}
assert.ok(D.section({ heading: 'H', html: '<p>trusted</p>' }, {}).includes('<p>trusted</p>'), 'a part\'s body is the site\'s own rendered HTML');
const quoted = D.postHead({ title: 'Q', url: '/p/q', image: "/pic/a'b\"c(d).png" });
const style = /<header class="ovdb ovdb-head has-bg has-cover" style="([^"]*)"/.exec(quoted);
assert.ok(style && style[1].includes("url('/pic/a%27b%22c%28d%29.png')"), `a picture's address stays inside its style attribute: ${style && style[1]}`);
assert.ok(/<img src="\/pic\/a&#39;b&quot;c\(d\)\.png"/.test(D.card({ title: 'Q', url: '/p/q', image: "/pic/a'b\"c(d).png" })), 'and inside the card picture\'s src');

// A post's own picture, crisp (12-12, the owner: "where's our custom hero BG"; Codex: the index drew title-only art
// over the published cover): framed under the art on the banner and the head; the card's picture is the cover itself.
{
    const withCover = { title: 'The frame fills the page', url: '/@openvibe/frame', summary: 'S', date: '2026-12-11', image: 'https://openvibe.media/o/med_01M9KE666BWDAKA7RWWTP5B3J2' };
    const head = D.postHead(withCover);
    assert.match(head, /<figure class="ovdb-cover"><img src="https:\/\/openvibe\.media\/o\/med_01M9KE666BWDAKA7RWWTP5B3J2" alt="" decoding="async" fetchpriority="high"><\/figure>\n<\/div>\n<\/header>/, 'the head shows the cover, last');
    assert.match(D.hero(withCover), /<a class="ovdb-cover-link" href="\/@openvibe\/frame" tabindex="-1" aria-hidden="true"><figure class="ovdb-cover">/, 'the banner\'s cover opens the post');
    const card = D.card(withCover);
    assert.match(card, /<span class="ovdb-card-art is-cover" style="--ovdb-h:\d+;"><img src="https:\/\/openvibe\.media\/o\/med_01M9KE666BWDAKA7RWWTP5B3J2" alt="" loading="lazy" decoding="async"><\/span>/);
    assert.ok(!/ovdb-art-svg|<svg/.test(card), 'no title art over a cover on a card (the title is right under it)');
    const bare = D.card({ title: 'No picture', url: '/p/n' });
    assert.ok(/<span class="ovdb-card-art" style=/.test(bare) && /<svg/.test(bare), 'without one, the title art');
    assert.ok(!/ovdb-cover/.test(D.postHead({ title: 'No picture' })), 'and no empty frame on the head');
    assert.ok(D.CSS.includes('.ovdb-cover{display:block;width:min(100%,920px);aspect-ratio:16/9;'), 'the cover is a framed 16:9 picture');
}

// The pieces carry what a reader needs.
// 4.421.0 (the owner, 12-13: "prevent dots"): a long title keeps every word, on as many lines as it needs (up to five).
{
    const long = 'Covers that hold their text, badges at full size, exports that start before they finish';
    const svg = D.titleArt({ title: long, style: 'chrome' });
    assert.ok(!svg.includes('…'), 'no line is cut short');
    const shown = [...svg.matchAll(/<text[^>]*textLength[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    const unique = [...new Set(shown)];
    assert.strictEqual(unique.join(' '), long.toUpperCase(), 'every word, in order');
    assert.ok(unique.length >= 3 && unique.length <= 5, String(unique.length));
}
const post = { title: 'Quinn learns to host', url: '/@quinn/hosting', summary: 'Memories that last.', date: '2026-11-28', site: 'quinn', category: { name: 'Bots', url: '/category/bots' }, author: { name: 'Quinn', url: '/@quinn' } };
const hero = D.hero(post);
assert.ok(hero.includes('Saturday, November 28, 2026') && hero.includes('href="/@quinn/hosting"') && hero.includes('Read more') && hero.includes('>Bots</a>'));
assert.ok(D.card(post).includes('>Nov 28, 2026</time>') && D.grid([post, post]).match(/<li class="ovdb-card"/g).length === 2);
assert.ok(D.postHead(post).includes('<span class="ovdb-sr">Quinn learns to host</span>'), 'the page title is in the h1 for readers and search');
// UI note #251 (12-08): the h1's title art is decorative (its text layers repeated the title eleven times in an
// accessibility snapshot); the title is read once, from the span.
{
    const h1 = /<h1 class="ovdb-head-art">([\s\S]*?)<\/h1>/.exec(D.postHead(post))[1];
    assert.match(h1, /^<svg class="ovdb-art-svg"[^>]* aria-hidden="true" focusable="false"/, 'the art is hidden from assistive technology');
    assert.ok(!/role="img"|aria-label=/.test(h1), 'no second name for the title');
}
assert.strictEqual(D.hueFor('quinn'), D.hueFor('quinn'));
assert.ok(/--ovdb-h:(\d+);/.exec(D.card(post))[1] === /--ovdb-h:(\d+);/.exec(D.postHead(post))[1], 'a post is one hue on its card and its page');
assert.ok(D.hero(post).includes('--ovdb-th:280'), 'a category keeps its colour (Bots)');

// A rendered body cut into parts.
const parts = D.splitSections('<p>Intro</p><h2 id="a">One &amp; two</h2><p>x</p><img src="/m/1.png?a=1&amp;b=2"><h2>Three</h2><p>y</p>');
assert.deepStrictEqual(parts.map((p) => [p.heading, p.id, p.image]), [['', '', null], ['One & two', 'a', '/m/1.png?a=1&b=2'], ['Three', '', null]]);
const demoted = D.splitSections('<p>Intro</p><h3 id="x">X</h3><p>a</p><details><summary>All</summary><h3>Inside</h3><p>b</p></details><h3 id="y">Y</h3><p>c</p>');
assert.deepStrictEqual(demoted.map((p) => [p.heading, p.id]), [['', ''], ['X', 'x'], ['Y', 'y']], 'h3 where a site demotes its headings; never inside a fold');
assert.ok(demoted[1].html.includes('<details><summary>All</summary><h3>Inside</h3><p>b</p></details>'), 'the fold stays whole');

// The served stylesheet is the module's.
assert.ok(fs.readFileSync(path.join(__dirname, '..', 'devblog.css'), 'utf8').includes(D.CSS.trim()), 'devblog.css is current (node scripts/build-styles.js)');
assert.ok(/html\[data-ov-motion=off\] \.ovdb \*\{animation:none!important;transition:none!important\}/.test(D.CSS), 'Off stops the motion');
// Every site's "What's new" card (shipped.js) draws its lead with this kit, fetched beside it, the plain card until then.
const shipped = fs.readFileSync(path.join(__dirname, '..', 'shipped.js'), 'utf8');
assert.ok(shipped.includes("sibling('devblog.js')") && shipped.includes("sibling('devblog.css')") && shipped.includes('box.innerHTML = D.grid([{'), 'the What\'s new lead is the kit\'s card');
// The stamp's ink reads on its paper (the owner's phone, 2026-12-23: the grain let a quarter of the ink through, a title was pink dust).
{
    const svg = D.titleArt({ title: 'Not So Supreme, My G', style: 'stamp', hue: 8, kicker: 'Receipts attached' });
    const [slope, offset] = /0 0 0 (-?[\d.]+) (-?[\d.]+)" result="m"/.exec(svg).slice(1).map(Number);
    assert.ok(slope * 0.5 + offset >= 0.9, 'at the middle of the noise the ink is whole');
    assert.ok(slope * 0.8 + offset <= 0.1, 'and its peaks still take specks out');
}

console.log(`devblog: ${D.STYLES.length} title treatments, escaped text, safe addresses, parts cut at their h2s`);
