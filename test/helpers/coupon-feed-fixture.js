'use strict';

module.exports = function fixture(base) {
    const at = '2026-12-20T12:00:00Z';
    const row = (id, title, extra = {}) => ({
        id: 'f:coupons:offer:' + id, url: base + '/c/' + id, title, media: null, ...extra,
    });
    const coupon = (id, title, extra = {}) => ({
        ...row(id, title), kind: 'deal', site: 'coupons', site_name: 'Coupons', at, counts: { views: 2 }, ...extra,
    });
    const group = (id, rows, extra = {}) => coupon(id, id, {
        id: 'g:deal:coupons:' + id, url: base + '/', group: { count: rows.length, items: rows, views: 7 }, ...extra,
    });
    const terms = {
        single: 'Earn a $5 credit. ' + 'See the store details. '.repeat(7) + 'New customers only; regional pickup by Friday. Expires Jan 2.',
        welcome: 'New customers only. Expires Jan 2.',
        pickup: 'Pickup only in the Northwest. Earn a $5 credit.',
        legacy: 'Kitchen credit for local members — Central region pickup',
    };
    const item = [
        row('welcome', 'Same kitchen credit', { text: terms.welcome, price: { amount: 5, currency: 'USD' }, was: 10, views: 2 }),
        row('pickup', 'Same kitchen credit', { text: terms.pickup, store: 'Fixture Market', views: 3 }),
        row('legacy', terms.legacy),
        row('long', 'Extra terms', { text: 'Read the <fine-print> & notices. ' + 'x'.repeat(92) + ' Pickup window ends at noon.' }),
        row('later', 'Fifth separate coupon', { text: '🍎'.repeat(124) + ' ✦ Sunday pickup.' }),
    ];
    const modern = group('offers', item);
    modern.group.count = 8;
    modern.group.items = [...item.slice(0, 2), { ...item[0], title: 'Duplicate id' }, ...item.slice(2),
        { ...item[1], id: 'f:coupons:offer:duplicate-url' }];
    const old = group('legacy-run', [row('old-first', 'Store credit'), row('old-other', 'Regional offer — Pickup only')], {
        url: base + '/c/old-first', text: 'Legacy first-offer terms',
    });
    const deals = group('ordinary-deals', [
        { id: 'f:deals:offer:one', url: base + '/deal/one', title: 'Normal deal — Fixture Shop', media: null },
        { id: 'f:deals:offer:two', url: base + '/deal/two', title: 'Second deal', media: null },
    ], { site: 'deals', site_name: 'Deals', url: base + '/deals' });
    return {
        items: [coupon('single', 'Single market offer', {
            text: terms.single, media: { thumb: 'https://coupon-fixture.invalid/preview.png' },
        }), modern, old, deals],
        terms,
        paths: ['/c/welcome', '/c/pickup', '/c/legacy', '/c/long', '/c/later'],
    };
};
