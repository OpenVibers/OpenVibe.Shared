'use strict';
// Plan 336: a pricing block can say what a buyer keeps whatever they pay (self-hosting, the licence, download and
// delete). Off unless the page asks; code is called open only with a licence and a source link to show for it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sc = require('../showcase');

const tiers = [{ name: 'Free', price: 0 }, { name: 'Pro', price: '$5', per: 'month', highlight: true }];
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Off by default: a page that passes nothing renders what it did before.
const plain = sc.pricing({ title: 'Plans', tiers });
assert.ok(!plain.includes('sc-own'), 'no own section unless asked');
assert.equal(sc.pricing({ title: 'Plans', tiers, own: false }), plain, 'own: false changes nothing');
assert.equal(sc.pricing({ title: 'Plans', tiers: [], own: true }), '', 'no plans, no section at all');

// own: true is the data row alone, linked to Network's account page where both the download and the delete live.
const data = sc.pricing({ title: 'Plans', tiers, own: true });
assert.ok(data.includes('<div class="sc-own" role="group" aria-labelledby="sc-plans-own"><h3 id="sc-plans-own">Your data is yours</h3>'), 'a named group under the plans');
assert.ok(data.includes('<a href="https://openvibe.network/my#accounts">Download or delete</a>'), 'links the real export and delete page');
assert.match(text(data), /Download a copy of your data, or delete your account, whenever you like\./);
assert.doesNotMatch(text(data), /open|licen[cs]e|own machine|host it/i, 'no claim about code without a licence and a source');
assert.ok(data.indexOf('sc-tiers') < data.indexOf('sc-own') && data.endsWith('</div></section>'), 'inside the section, after the plans');

// A licence alone, or a source that is not a safe link, still claims nothing about the code.
for (const own of [{ licence: 'MIT' }, { source: 'https://github.com/OpenVibers/OpenVibe.Shared' }, { licence: 'MIT', source: 'javascript:alert(1)' }, { licence: 'MIT', source: '//evil.example/x' }]) {
    const out = sc.pricing({ title: 'Plans', tiers, own });
    assert.doesNotMatch(text(out), /Run it yourself|licence/, `no open-code claim for ${JSON.stringify(own)}`);
    assert.ok(!out.includes('javascript:') && !out.includes('evil.example'), 'an unsafe link is dropped');
}

// With a licence and a source: run it yourself, what a plan pays for, and your data.
const full = sc.pricing({ title: 'Plans', tiers, own: {
    licence: 'AGPL-3.0', source: 'https://github.com/OpenVibers/OpenVibe.Live', licenceHref: '/LICENSE', selfHost: 'https://github.com/OpenVibers/OpenVibe.Live#self-host',
} });
const t = text(full);
assert.match(t, /Open code, your data/);
assert.match(t, /Run it yourself The code is open under the AGPL-3\.0 licence\. Run it on your own machine for free\./);
assert.match(t, /What a plan pays for A plan pays for us to host it for you/);
assert.ok(full.includes('<a href="https://github.com/OpenVibers/OpenVibe.Live">Source code</a><a href="/LICENSE">Licence</a><a href="https://github.com/OpenVibers/OpenVibe.Live#self-host">How to host it</a>'), 'source, licence and host guide links');
assert.ok(t.indexOf('Run it yourself') < t.indexOf('What a plan pays for') && t.indexOf('What a plan pays for') < t.indexOf('Your data'), 'in that order');

// Every field is escaped; a page's own words for the hosted row and its own data link are used when safe.
const custom = sc.pricing({ title: 'Plans', tiers, own: { licence: 'MIT<b>', source: 'https://x.example/', hosted: 'We run <it>.', data: '/account#data', title: 'Yours <too>' } });
assert.ok(custom.includes('MIT&lt;b&gt; licence') && custom.includes('We run &lt;it&gt;.') && custom.includes('Yours &lt;too&gt;'), 'escaped');
assert.ok(custom.includes('<a href="/account#data">Download or delete</a>'), 'a path on the site may replace the data link');
assert.ok(sc.pricing({ title: 'Plans', tiers, own: { data: 'http://plain.example/' } }).includes('href="https://openvibe.network/my#accounts"'), 'an unsafe data link falls back to Network');

// Theme tokens only, and 44 px links; the generated stylesheet carries the same rules.
const rules = sc.CSS.split('\n').filter((l) => l.startsWith('.sc-own'));
assert.ok(rules.length >= 5, 'the own section has its rules');
for (const r of rules) for (const m of r.matchAll(/#[0-9a-f]{3,8}\b/gi)) assert.ok(r.slice(0, m.index).endsWith(',') && /var\(--[a-z-]+,$/.test(r.slice(0, m.index)), `colour ${m[0]} is only a token's fallback`);
assert.ok(rules.join('').includes('.sc-own-links a{display:inline-flex;align-items:center;min-height:44px'), '44 px link targets');
const css = fs.readFileSync(path.join(__dirname, '..', 'showcase.css'), 'utf8');
for (const r of rules) assert.ok(css.includes(r), 'showcase.css is regenerated');
console.log('showcase-pricing-own: off by default, open-code claims need a licence and a source, export and delete linked');
