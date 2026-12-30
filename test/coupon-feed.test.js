'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const fixture = require('./helpers/coupon-feed-fixture');
const base = 'https://coupon-fixture.invalid';
const src = readFileSync(require.resolve('../ov-home.js'), 'utf8');

async function mount() {
    const { document } = parseHTML('<!doctype html><html><head></head><body><main></main></body></html>');
    const data = fixture(base);
    const window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };
    Object.assign(window, { document, window });
    const fetch = async (url) => ({ ok: true, json: async () => String(url).includes('/examples') ? {} : data });
    vm.runInNewContext(src, { window, document, URL, URLSearchParams, location: new URL(base), fetch, setTimeout: (...args) => setTimeout(...args).unref(), clearTimeout, Intl, console });
    window.OpenVibeHome.feed(document.querySelector('main'), { frameBase: base, glimpse: 8, siteLines: false, views: false });
    await new Promise((resolve) => setImmediate(resolve));
    const articles = [...document.querySelectorAll('.ovfd-list > article')];
    assert.equal(articles.length, 4);
    return { articles, ...data };
}

test('single Coupon shows all material terms even with an image, one offer link and its usual actions', async () => {
    const { articles: [single], terms } = await mount();
    const body = single.querySelector('.ovfd-card');
    assert.ok(body.querySelector('.ovfd-media'), 'this is an actual image card');
    assert.equal(body.querySelector('.ovfd-text')?.textContent, terms.single);
    assert.equal(single.querySelectorAll('a[href="' + base + '/c/single"]').length, 1);
    assert.ok(single.querySelector('.ovfd-reply') && single.querySelector('[aria-label="Share"]'));
});

test('each distinct grouped Coupon has its own link and terms, even after the fourth; no nested links', async () => {
    const { articles: [, grouped], terms, paths } = await mount();
    const rows = [...grouped.querySelectorAll('.ovfd-group-i')];
    assert.deepEqual(rows.map((row) => row.getAttribute('href')), paths.map((path) => base + path));
    assert.ok(rows.every((row) => row.tagName === 'A' && !row.parentElement.closest('a')));
    assert.ok(rows[0].textContent.includes(terms.welcome) && rows[1].textContent.includes(terms.pickup));
    assert.equal(rows[2].querySelector('.ovfd-group-n').textContent, terms.legacy);
    assert.match(rows[3].textContent, /<fine-print> & notices/);
    assert.equal(rows[3].querySelector('fine-print'), null, 'offer terms are text');
    assert.match(rows[4].textContent, /Sunday pickup\./, 'valid Unicode terms are not truncated by UTF-16 length');
    assert.match(rows[0].textContent, /\$5\.00.*\$10\.00/);
    assert.match(rows[1].textContent, /Fixture Market/);
    assert.match(grouped.querySelector('.ovfd-group-sum').textContent, /views across 8/);
    assert.equal(grouped.querySelector('.ovfd-group-more').getAttribute('href'), base + '/');
    assert.ok(grouped.querySelector('.ovfd-reply') && grouped.querySelector('[aria-label="Share"]'));
});

test('legacy grouped title and first-offer terms survive; ordinary Deals keep their old rendering', async () => {
    const { articles: [, , old, deals] } = await mount();
    const [first, second] = old.querySelectorAll('.ovfd-group-i');
    assert.match(first.textContent, /Legacy first-offer terms/);
    assert.equal(second.querySelector('.ovfd-group-n').textContent, 'Regional offer — Pickup only');
    assert.equal(second.querySelector('.ovfd-price'), null, 'a legacy restriction must not be mislabeled as a store');
    assert.equal(old.querySelectorAll('a[href="' + base + '/c/old-first"]').length, 1);
    assert.equal(deals.querySelector('.ovfd-card').getAttribute('href'), base + '/deals');
    assert.ok([...deals.querySelectorAll('.ovfd-group-i')].every((row) => row.tagName === 'SPAN'));
    assert.equal(deals.querySelector('.ovfd-group-n').textContent, 'Normal deal');
});
