'use strict';
// ov-find.js (plan-find-1221 step 7) without a browser: what the box sends, how a value reads by its type, which
// answers it draws, and that it mounts only on the site's own path. The page itself runs in ov-find-chrome.test.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
require('../ov-find-core.js');   // the SDK's factText, as a page has it beside ov-find.js (ov-find-core.test.js: without it)
const find = require('../ov-find.js');
const files = require('../files');
const pkg = require('../package.json');

// What is sent: a link alone is a url, other words are q, a photo is a data URL; a profile only when it is a name.
assert.deepStrictEqual(find.inputOf({ text: ' https://www.instagram.com/p/abc ' }, 'shoe_release'), { url: 'https://www.instagram.com/p/abc', profile: 'shoe_release' });
assert.deepStrictEqual(find.inputOf({ text: 'sonic timberland boot' }), { q: 'sonic timberland boot' });
assert.deepStrictEqual(find.inputOf({ text: 'see https://a.example/x' }), { q: 'see https://a.example/x' }, 'words with a link in them are words');
assert.strictEqual(find.inputOf({ text: 'x'.repeat(900) }).q.length, 500);
assert.deepStrictEqual(find.inputOf({ image: 'data:image/png;base64,AAAA' }, 'Bad Profile!'), { image: { data_url: 'data:image/png;base64,AAAA' } });
assert.strictEqual(find.inputOf({ image: 'https://a.example/p.png' }), null, 'only a photo read on the device, never an address passed as one');
assert.strictEqual(find.inputOf({ text: '   ' }), null, 'nothing to find sends nothing');
assert.deepStrictEqual(find.inputOf({ text: 'javascript:alert(1)' }), { q: 'javascript:alert(1)' });

// A value by its type: amounts keep every decimal, a day stays the day it was written, a moment keeps its zone.
assert.strictEqual(find.valueText({ amount: 39600, currency: 'JPY' }, 'money'), 'JPY 39,600');
assert.strictEqual(find.valueText({ amount: 0.125, currency: 'USD' }, 'money'), 'USD 0.125');
assert.strictEqual(find.valueText({ amount: 449 }, 'money'), '449', 'no currency is guessed');
assert.strictEqual(find.valueText(1000000, 'number'), '1,000,000');
// A price per token is written 1.5e-7 by JavaScript: it is still $0.00000015, never "USD 0".
assert.strictEqual(find.valueText({ amount: 1.5e-7, currency: 'USD' }, 'money'), 'USD 0.00000015');
assert.strictEqual(find.valueText(-2.5e-7, 'number'), '-0.00000025');
assert.strictEqual(find.valueText({ amount: 1e-21, currency: 'USD' }, 'money'), 'USD 0.000000000000000000001', 'past 20 decimals too, never as 0 or in e-notation');
assert.strictEqual(find.valueText('2026-12-23', 'date'), 'Dec 23, 2026');
assert.strictEqual(find.valueText('2026-12-21T10:00:00+09:00', 'date'), 'Dec 21, 2026, 10:00 UTC+9');
assert.strictEqual(find.valueText('2026-12-21T10:00:00+05:30', 'date'), 'Dec 21, 2026, 10:00 UTC+5:30');
assert.strictEqual(find.valueText('2026-12-21T10:00Z', 'date'), 'Dec 21, 2026, 10:00 UTC');
assert.strictEqual(find.valueText('next spring', 'date'), 'next spring');
assert.strictEqual(find.valueText('https://www.timberland.co.jp/x', 'url'), 'timberland.co.jp');
assert.strictEqual(find.valueText({ odd: 1 }, 'text'), '', 'an object it does not know is not drawn as [object Object]');

// Labels and types come with the answer, else from the name and the value: a new profile needs no code here.
const fields = [{ name: 'ends', label: 'Offer ends', type: 'date' }, { name: 'code', type: 'code' }];
assert.strictEqual(find.labelOf('ends', fields), 'Offer ends');
assert.strictEqual(find.labelOf('raffle_closes', fields), 'Raffle closes');
assert.strictEqual(find.typeOf('code', '2026-01-01', fields), 'code', 'the answer\'s type wins over a guess');
assert.strictEqual(find.typeOf('price', { amount: 1, currency: 'EUR' }), 'money');
assert.strictEqual(find.typeOf('context', 200000), 'number');
assert.strictEqual(find.typeOf('release', '2026-12-23'), 'date');
assert.strictEqual(find.typeOf('page', 'https://a.example'), 'url');
assert.strictEqual(find.typeOf('page', 'javascript:alert(1)'), 'text', 'only a web address is ever a link');

// An answer the card can draw; a failure is never read as "nothing found".
assert.ok(find.isAnswer({ things: [] }));
assert.ok(find.isAnswer({ things: [{ name: 'x', facts: [] }] }));
for (const bad of [null, {}, { things: 'no' }, { things: [{ name: 'x' }] }, { result: 'a paragraph' }]) assert.ok(!find.isAnswer(bad), JSON.stringify(bad));

// Only the site's own path: the photo and the words never go to another site, and no key is ever in the page.
assert.ok(find.ownPath('/api/find'));
for (const bad of ['https://api.openvibe.exchange/v1/find', '//elsewhere.example/find', '/\\elsewhere.example', 'api/find', '', null, '/a b'])
    assert.ok(!find.ownPath(bad), String(bad));
assert.strictEqual(find.mount({}, { endpoint: 'https://api.openvibe.exchange/v1/find' }), null, 'nothing mounts without a same-site endpoint');
assert.strictEqual(find.mount({}, {}), null);

// The navbar knew who was signed in before the box was mounted (it usually loads first): its next word is a change.
(async () => {
    const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-find.js'), 'utf8');
    const tick = () => new Promise((ok) => setImmediate(ok));
    function page(user) {
        const { window, document, CustomEvent } = parseHTML('<!doctype html><html><head></head><body><div id="b"></div></body></html>');
        const waiting = [];
        const fetch = () => new Promise((ok) => waiting.push(ok));
        window.OpenVibeNavbar = { session: { user, token: user ? 't' : null } };
        delete window.OVFind;
        new Function('globalThis', 'document', 'fetch', 'module', SRC)(window, document, fetch, undefined);
        const box = window.OVFind.mount(document.getElementById('b'), { endpoint: '/api/find' });
        const answer = { things: [{ name: 'What A looked for', facts: [] }], sources: [], gaps: [] };
        return { box,
            answer: () => waiting.shift()({ ok: true, status: 200, json: async () => answer }),
            shown: () => document.querySelector('.ovfn-out').textContent,
            navbar: (u) => document.dispatchEvent(new CustomEvent('openvibe-navbar-auth', { detail: { user: u } })) };
    }
    let p = page({ id: 'a' });
    p.box.find({ text: 'a thing' }); await tick(); p.answer(); await tick(); await tick();
    assert.strictEqual(p.shown(), 'What A looked for');
    p.navbar(null);
    assert.strictEqual(p.shown(), '', 'signed out after the box was mounted: A\'s answer goes');

    p = page({ id: 'a' });
    p.box.find({ text: 'a thing' }); await tick(); p.answer(); await tick(); await tick();
    p.navbar({ id: 'a' });
    assert.strictEqual(p.shown(), 'What A looked for', 'the same person again (a token refresh): the answer stays');

    p = page({ id: 'a' });
    p.box.find({ text: 'a thing' }); await tick();
    p.navbar({ id: 'b' }); p.answer(); await tick(); await tick();
    assert.strictEqual(p.shown(), '', 'B is signed in while A\'s find is out: A\'s answer never lands in front of B');
    console.log('ov-find: ok');
})().catch((e) => { console.error(e); process.exit(1); });

// Served by every site and loadable by name.
assert.ok(files.BROWSER.includes('ov-find.js') && files.STYLES.includes('ov-find.css'), 'files.js serves both');
assert.strictEqual(pkg.exports['./ov-find'], './ov-find.js');
