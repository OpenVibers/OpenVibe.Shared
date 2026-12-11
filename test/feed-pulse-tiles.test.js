'use strict';
// 12-11 (the owner, on the OpenVibe right now card: "so which is it, 8 or 29 … what the hell is this even representing"):
// a tile says what its number is. A Report title "Heading: number words" gives the heading over the number.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const m = /function pulseTile\(c, fmt\) \{[\s\S]*?\n    \}/.exec(src);
assert.ok(m, 'pulseTile is in ov-home.js');
const box = {};
vm.runInNewContext(`${m[0]}\nthis.pulseTile = pulseTile;`, box);
const fmt = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const t = (title, people, text) => ({ ...box.pulseTile({ title, counts: people == null ? {} : { people }, text }, fmt) });

assert.deepStrictEqual(t('Most at once today: 29 people online together', 29), { heading: 'Most at once today', big: '29', words: 'people online together' });
assert.deepStrictEqual(t('Online now: 8 people on 6 sites', 8), { heading: 'Online now', big: '8', words: 'people on 6 sites' });
assert.deepStrictEqual(t('Bots today: 321,628 requests, 62% of all', 321628), { heading: 'Bots today', big: '322k', words: 'requests, 62% of all' });
assert.deepStrictEqual(t('Growing fastest: Directory, 2.4× its views this month', 3602), { heading: 'Growing fastest', big: '4k', words: 'Directory, 2.4× its views this month' }, 'another number stays in the words');
assert.deepStrictEqual(t('Page views, 30 days: 916,715', 916715, '6 sites open'), { heading: 'Page views, 30 days', big: '917k', words: '6 sites open' }, 'no words left: the card\'s line');
assert.deepStrictEqual(t('A sentence with 12 things', null), { heading: '', big: '12', words: 'A sentence with things' }, 'no heading: the first number leads, as before');
assert.ok(/\.ovfd-pulse-h\{/.test(src), 'the heading has its style');
console.log('feed-pulse-tiles: each tile names its number');
