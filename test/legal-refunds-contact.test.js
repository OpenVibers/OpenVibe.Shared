'use strict';
// legal.js — Refund Policy and Contact (12-05): payment processors (Stripe, PayPal, CCBill) require both on the site
// where people pay, so every site that mounts legal.PATHS serves them beside Terms, Privacy and DMCA.
const assert = require('assert');
const legal = require('../legal');

const site = { id: 'network', service: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' };
const text = (kind) => legal.article(kind, site).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

assert.deepStrictEqual(legal.PATHS, ['/terms', '/privacy', '/dmca', '/refunds', '/contact', '/how-it-works', '/stats']);   // 12-13: /stats, the open numbers (open-stats.js)
assert.strictEqual(legal.TITLES.refunds, 'Refund Policy');
assert.strictEqual(legal.TITLES.contact, 'Contact');

const r = text('refunds');
assert.match(r, /always refunded in full/, 'errors and unauthorized charges are always refunded');
assert.match(r, /within 14 days/, 'unused credit window');
assert.match(r, /Contact@OpenVibe\.Network/);
assert.match(r, /Vibes/, 'the wallet currency is Vibes, not OpenCoins');
assert.doesNotMatch(r, /OpenCoins/);

const c = text('contact');
assert.match(c, /Contact@OpenVibe\.Network/);
assert.match(c, /security\.txt/);
assert.match(c, /Arlington, Washington/);
assert.doesNotMatch(legal.page('contact', site), /17914|43RD|425-367|4253673997/, 'no street address or phone on a public page');

// Each document dates itself: Contact says December 5, Refunds December 31 (payments closed, 12-31), the older ones keep theirs.
assert.match(legal.article('contact', site), /datetime="2026-12-05"/);
assert.match(legal.article('refunds', site), /datetime="2026-12-31"/);
assert.doesNotMatch(legal.article('terms', site), /datetime="2026-12-05"/);

// Every document links the other four.
for (const k of Object.keys(legal.TITLES)) {
    const a = legal.article(k, site);
    for (const other of Object.keys(legal.TITLES).filter((x) => x !== k)) assert.ok(a.includes(`href="/${other}"`), `${k} links /${other}`);
}

// The handler answers the new paths and leaves others alone.
const h = legal.handler(site);
let sent = null, nexted = false;
h({ path: '/refunds' }, { set() {}, send(b) { sent = b; } }, () => {});
assert.ok(sent && sent.includes('<h1>Refund Policy</h1>'));
h({ path: '/elsewhere' }, { set() {}, send() {} }, () => { nexted = true; });
assert.ok(nexted);
// 4.425.0: each path is a document with its title, as every site that lists PATHS (a full-text map, the twins) expects.
// 4.424.0 added /stats with neither, and Tips' /llms-full.txt answered 500 (legal.article('stats') threw).
{
    const site = { id: 'tips', service: 'tips', host: 'openvibe.tips', name: 'OpenVibe.Tips', profile: 'ugc' };
    legal.PATHS.forEach((p) => {
        const kind = p.slice(1);
        assert.ok(legal.TITLES[kind], `${p} has a title`);
        assert.match(legal.article(kind, site), new RegExp(`<h1>${legal.TITLES[kind].replace('&', '&amp;')}</h1>`), `${p} has a document`);
    });
    const words = legal.article('stats', site);
    assert.match(words, /<a href="\/stats">OpenVibe\.Tips's open numbers<\/a>/, 'the words point at the live page');
    assert.match(words, /https:\/\/openvibe\.network\/api\/v1\/stats/, 'and at the open JSON');
    assert.match(legal.build('stats', site).updated, /^2026-12-13$/);
}
console.log('legal-refunds-contact: ok');
