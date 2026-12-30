'use strict';

const assert = require('assert');
const { offerCard, TERMS_MAX } = require('../offer-card');

const now = Date.parse('2026-11-09T12:00:00Z');
const html = offerCard({ title: '<Boot>', url: 'https://store.example/item', store: 'Shop', price: 90, shipping: null, currency: 'USD', size: '9', checked_at: '2026-11-09T09:00:00Z' }, { now });
assert.ok(html.includes('&lt;Boot&gt;'), 'the title is escaped');
assert.ok(html.includes('Shipping not stated'), 'unknown shipping stays unknown');
assert.ok(html.includes('$90.00'), 'the price is formatted as money');
assert.ok(html.includes('Size 9'));
assert.ok(html.includes('Checked 3 hours ago'));
assert.ok(offerCard({ price: 50, shipping: 0, currency: 'EUR' }).includes('€50.00') && offerCard({ price: 50, shipping: 0 }).includes('Free shipping'));
assert.ok(offerCard({ title: 'X' }).includes('Price not known yet') && offerCard({ title: 'X' }).includes('Check time not known yet'), 'nothing is invented');
assert.ok(offerCard({ title: 'X', price: 1, stale: true }).includes('may have changed'));
assert.ok(!offerCard({ url: 'javascript:alert(1)', title: 'Unsafe' }).includes('href="javascript:'), 'only http(s) links');
assert.ok(!offerCard({ title: 'X', price: 1, currency: '"><script>' }).includes('<script>'), 'a bad currency code falls back');
// Plan 87 PRODUCT-02: the offer's own terms and its source, each on its own line, apart from the shop's link.
{
    const shop = 'https://shop.example/item/9';
    const card = offerCard({ title: 'Lamp', url: shop, store: 'Shop', price: 20, terms: '  New  customers\nonly. One per order. ', source: { url: 'https://www.dealnews.com/x/1', name: '' } });
    assert.ok(card.includes('<p class="ov-offer-terms">Terms as posted: New customers only. One per order.</p>'), 'the terms, in plain words, on their own line');
    assert.ok(card.includes('<p class="ov-offer-source">Source: <a href="https://www.dealnews.com/x/1" rel="nofollow ugc noopener">dealnews.com</a></p>'), 'the source, named by its host, on its own line');
    assert.equal(card.split(`href="${shop}"`).length - 1, 1, 'the shop\'s link stays the title\'s only');
    const titleEnd = card.indexOf('</h3>');
    assert.ok(card.indexOf('ov-offer-source') > titleEnd && !card.slice(0, titleEnd).includes('dealnews'), 'the source is not in the shop\'s link');
    assert.ok(offerCard({ title: 'X', source: { url: 'https://a.example/p', name: 'Slickdeals' } }).includes('>Slickdeals</a>'), 'a given name labels the source');
    assert.ok(offerCard({ title: 'X', source: 'https://a.example/p' }).includes('href="https://a.example/p"'), 'a plain address is a source too');
}
{
    const plain = offerCard({ title: 'X', url: 'https://shop.example/', price: 1 });
    assert.ok(!plain.includes('ov-offer-terms') && !plain.includes('ov-offer-source'), 'no terms or source given: no lines, the card as before');
    assert.ok(!plain.includes('Source:'), 'the shop\'s link is never shown as the source');
    for (const bad of ['javascript:alert(1)', '/c/1', '//evil.example/', { url: 'data:text/html,x' }, {}]) {
        const c = offerCard({ title: 'X', source: bad });
        assert.ok(c.includes('Source: no link recorded') && !/ov-offer-source"[^]*href=/.test(c), `an unusable source links nowhere: ${JSON.stringify(bad)}`);
    }
    const evil = offerCard({ title: 'X', terms: '<img src=x onerror=alert(1)>', source: { url: 'https://a.example/?q="><script>', name: '<b>' } });
    assert.ok(!evil.includes('<img') && !evil.includes('<script>') && !evil.includes('<b>'), 'terms and source are escaped');
}
{
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const cut = offerCard({ title: 'X', terms: words, terms_url: '/c/42' });
    const shown = cut.match(/Terms as posted: ([^…]*)…/);
    assert.ok(shown && shown[1].length <= TERMS_MAX && words.startsWith(shown[1]) && / word\d+$/.test(' ' + shown[1]), 'long terms are cut at a word');
    assert.ok(cut.includes('… <a href="/c/42">Full terms</a>'), 'with Full terms to the page that has the rest');
    const whole = offerCard({ title: 'X', terms: words });
    assert.ok(whole.includes(words) && !whole.includes('Full terms'), 'with no page for the rest, the terms are shown whole');
    assert.ok(offerCard({ title: 'X', terms: words, terms_url: '//evil.example/t' }).includes(words), 'an off-site protocol-relative terms link is no page');
    assert.ok(!offerCard({ title: 'X', terms: '   ' }).includes('ov-offer-terms'), 'blank terms: no line');
}
// Review of #1079: an off-site terms page is a posted link, a cut never splits a character, an unparseable source is no link.
{
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const off = offerCard({ title: 'X', terms: words, terms_url: 'https://terms.example/t' });
    assert.ok(off.includes('<a href="https://terms.example/t" rel="nofollow ugc noopener">Full terms</a>'), 'an off-site Full terms link carries nofollow ugc, like the source');
    assert.ok(offerCard({ title: 'X', terms: words, terms_url: '/c/42' }).includes('<a href="/c/42">Full terms</a>'), 'a page on this site stays a plain link');
    const emoji = offerCard({ title: 'X', terms: 'a'.repeat(TERMS_MAX - 1) + '\u{1F600}' + 'b'.repeat(50), terms_url: '/c/1' });
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji) && emoji.includes('a'.repeat(TERMS_MAX - 1) + '…'), 'the cut never leaves half of an emoji');
    for (const bad of ['https://[x', 'http://', 'https:// ']) {
        const c = offerCard({ title: 'X', source: bad });
        assert.ok(c.includes('Source: no link recorded') && !/ov-offer-source"[^]*href=/.test(c), `an address that does not parse is no link: ${bad}`);
    }
    assert.ok(offerCard({ title: 'X', terms: words, terms_url: 'https://[x' }).includes(words), 'an unparseable terms page is no page: the terms are shown whole');
}
console.log('offer card: all checks passed');
