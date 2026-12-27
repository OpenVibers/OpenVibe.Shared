'use strict';
// Achievement cards follow main's rich-card rule (richAllowed, mediaImage): a card or achievement that is not public
// shows no named list, picture or reward, and a sign picture waits until it is in view and sends no referrer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const { document } = parseHTML('<html><head></head><body></body></html>');
const root = { addEventListener() {} };
const observed = [];
class IntersectionObserver { constructor() {} observe(el) { observed.push(el); } unobserve() {} }
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8').replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { _card: feedCard,');
new Function('fetch', 'globalThis', 'document', 'location', 'navigator', 'matchMedia', 'setTimeout', 'clearTimeout', 'IntersectionObserver', source)(
    async () => ({ ok: false, json: async () => ({}) }), root, document, { href: 'https://openvibe.network/feed', origin: 'https://openvibe.network' },
    {}, () => ({ matches: false }), () => 0, () => {}, IntersectionObserver);
const card = (extra = {}, items) => ({ id: 'f:quest:achievement:g1', kind: 'quest', site: 'quest', site_name: 'Quest', actor: { name: 'Fixture person' },
    title: 'Finished 2 quests', text: '', at: '2026-12-27T12:00:00Z', url: 'https://openvibe.quest/achievements/g1', counts: {},
    achievements: items || [
        { id: 'q1', kind: 'quest', title: 'Go live', url: 'https://openvibe.quest/quests/q1', image: 'https://openvibe.quest/signs/q1.png', rewards: ['25 XP'] },
        { id: 'q2', kind: 'quest', title: 'First post', url: 'https://openvibe.quest/quests/q2', image: null, rewards: ['Badge: Writer'] },
    ], ...extra });
const draw = (c) => root.OpenVibeHome._card(c, { token: null });

const open = draw(card());
assert.ok(open.classList.contains('ovfd-achievement-card'), 'a public achievement card is the named card');
assert.match(open.querySelector('h3').textContent, /Fixture person finished 2 quests/);
const img = open.querySelector('.ovfd-achievement-sign img');
assert.ok(img, 'the sign picture is drawn');
assert.equal(img.referrerPolicy, 'no-referrer', 'the sign picture sends no referrer');
assert.ok(!img.getAttribute('src') && img.dataset.ovfdSrc === 'https://openvibe.quest/signs/q1.png' && observed.includes(img), 'the sign picture waits until it is in view');

for (const held of [{ visibility: 'followers' }, { unlisted: true }, { audience: 'owner' }, { explicit: true }]) {
    const el = draw(card(held));
    const what = JSON.stringify(held);
    assert.ok(el, `${what}: the card still shows, as a plain card`);
    assert.ok(!el.classList.contains('ovfd-achievement-card') && !el.querySelector('.ovfd-achievement'), `${what}: no named achievement card`);
    assert.doesNotMatch(el.outerHTML, /Go live|First post|25 XP|Badge: Writer|signs\/q1/, `${what}: no achievement name, reward or picture`);
}

const mixed = draw(card({}, [
    { id: 'q1', kind: 'quest', title: 'Go live', url: 'https://openvibe.quest/quests/q1', rewards: ['25 XP'] },
    { id: 'q9', kind: 'quest', title: 'Withheld quest', visibility: 'followers', url: 'https://openvibe.quest/quests/q9', rewards: ['Withheld reward'] },
]));
assert.match(mixed.querySelector('h3').textContent, /finished a quest$/, 'the heading counts only what it shows');
assert.doesNotMatch(mixed.outerHTML, /Withheld quest|Withheld reward|quests\/q9/, 'a withheld achievement is not listed');

const none = draw(card({}, [{ id: 'q9', kind: 'quest', title: 'Withheld quest', visibility: 'followers', rewards: ['Withheld reward'] }]));
assert.ok(none && !none.classList.contains('ovfd-achievement-card'), 'only withheld achievements: a plain card');
assert.doesNotMatch(none.outerHTML, /Withheld quest|Withheld reward/);
console.log('achievement-rich-allowed: public cards named, withheld cards and achievements plain, sign pictures deferred without referrer');
