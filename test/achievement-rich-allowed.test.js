'use strict';
// Achievement cards follow main's rich-card rule (richAllowed, mediaImage): a card or achievement that is not public
// shows no named list, picture or reward, and a sign picture waits until it is in view and sends no referrer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const { document, Event } = parseHTML('<html><head></head><body></body></html>');
const listeners = {};
let stream = null;
const root = { addEventListener(k, f) { (listeners[k] = listeners[k] || []).push(f); }, EventSource: class { constructor() { stream = this; } addEventListener() {} close() {} } };
// Network as the cards meet it: each answer is chosen per ref by the test (`network`), and every call is kept.
const calls = [];
let network = async () => ({ ok: false, status: 503, json: async () => ({}) });
const fetchStub = (url, options = {}) => { calls.push({ url: String(url), options }); return network(String(url), options); };
const observed = [];
class IntersectionObserver { constructor() {} observe(el) { observed.push(el); } unobserve() {} }
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8').replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { _card: feedCard,');
new Function('fetch', 'globalThis', 'document', 'location', 'navigator', 'matchMedia', 'setTimeout', 'clearTimeout', 'IntersectionObserver', source)(
    fetchStub, root, document, { href: 'https://openvibe.network/feed', origin: 'https://openvibe.network' },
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
// current-visibility-revokes-rich-card: a card mounted while public, then refused by Network's public ref (404 is its
// answer for withdrawn, private or a deleted person), keeps no name, picture, reward or link; a public control keeps both.
const json = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const refOf = (url) => { const q = new URL(url).searchParams; return `${q.get('service')}:${q.get('type')}:${q.get('id')}`; };
const named = /Fixture person|Go live|First post|25 XP|Badge: Writer|signs\/q1|quests\/q1|quests\/q2/;
const publicItem = (id) => ({ item: { id, title: 'Finished 2 quests', by: 'Fixture person', achievements: card().achievements } });
const answers = new Map();
network = async (url, options) => {
    if (url.includes('/feed/items/ref?')) { const a = answers.get(refOf(url)); return typeof a === 'function' ? a() : a || json(503, {}); }
    return json(404, {}); // Community: no thread, so the refresh ends after the public read
};
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const refreshAll = async () => { (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle(); };
const mount = (id, extra = {}) => { const el = draw(card({ id: `f:${id}`, ...extra })); document.body.append(el); return el; };
const resolvedFor = (id) => calls.filter((x) => x.url.endsWith('/comments/resolve') && JSON.parse(x.options.body).ref.id === id).length;
const withheldCard = (el, what) => {
    assert.doesNotMatch(el.outerHTML, named, `${what}: no person, achievement name, reward, picture or link`);
    assert.equal(el.querySelectorAll('.ovfd-achievement-item').length, 0, `${what}: no achievement rows`);
    assert.equal(el.querySelector('h3').textContent, 'This achievement is no longer shared', `${what}: says it is withheld`);
};
const shown = (el, what) => { assert.match(el.outerHTML, /Go live/, what); assert.match(el.outerHTML, /First post/, what); assert.match(el.querySelector('h3').textContent, /Fixture person finished 2 quests/, what); };

(async () => {
    // A withdrawn, B public: the control keeps A+B.
    const a = mount('quest:achievement:withdrawn'), b = mount('quest:achievement:control');
    shown(a, 'A starts public'); shown(b, 'B starts public');
    answers.set('quest:achievement:withdrawn', json(404, { code: 'feed.not_found' }));
    answers.set('quest:achievement:control', json(200, publicItem('f:quest:achievement:control')));
    await refreshAll();
    withheldCard(a, 'withdrawn (404)');
    shown(b, 'public control (A+B) keeps both achievements');
    const before = resolvedFor('withdrawn');
    assert.equal(before, 0, 'a refused card reads no live counts for it');

    // Late data after the refusal: a public quest.completed for the group and a page's own data do not bring names back.
    document.dispatchEvent(new Event('visibilitychange')); await settle();
    assert.ok(stream, 'the page listens for Events');
    stream.onmessage({ data: JSON.stringify({ event: { visibility: 'public', source: 'quest', event_type: 'quest.completed', payload: { group_id: 'withdrawn', achievement: { id: 'q7', kind: 'quest', title: 'Late quest', rewards: ['Late reward'] } } } }) });
    const data = new Event('ov-achievement-data'); data.detail = card({ id: 'f:quest:achievement:withdrawn' });
    a.dispatchEvent(data);
    withheldCard(a, 'after a late completion and page data');
    assert.doesNotMatch(a.outerHTML, /Late quest|Late reward/);

    // Other refusals: a 200 that is not public, a 200 whose every achievement is withheld, a Games level (the twin path
    // beside the Quest group), and page data that is itself not public.
    const priv = mount('quest:achievement:private');
    answers.set('quest:achievement:private', json(200, { item: { ...publicItem('x').item, visibility: 'followers' } }));
    const allHeld = mount('quest:achievement:allheld');
    answers.set('quest:achievement:allheld', json(200, { item: { ...publicItem('x').item, achievements: card().achievements.map((x) => ({ ...x, visibility: 'followers' })) } }));
    const level = mount('games:level:lvl5');
    answers.set('games:level:lvl5', json(410, {}));
    await refreshAll();
    withheldCard(priv, 'a 200 that is not public'); withheldCard(allHeld, 'every achievement withheld'); withheldCard(level, 'a Games level refused');
    assert.ok(calls.some((x) => x.url.includes('service=games') && x.options.credentials === 'omit'), 'a Games level is read again too, without credentials');
    const paged = mount('quest:achievement:paged');
    const held = new Event('ov-achievement-data'); held.detail = card({ id: 'f:quest:achievement:paged', visibility: 'followers' });
    paged.dispatchEvent(held); withheldCard(paged, 'page data that is not public');

    // An error is not a refusal: 503 and a failed fetch keep the last confirmed card.
    const down = mount('quest:achievement:down'), lost = mount('quest:achievement:lost');
    answers.set('quest:achievement:down', json(503, {}));
    answers.set('quest:achievement:lost', () => Promise.reject(new TypeError('offline')));
    await refreshAll();
    shown(down, 'a 503 keeps the card'); shown(lost, 'a failed fetch keeps the card');

    // Order: an older public answer that comes back late does not outlive a newer refusal, and a newer public answer
    // after an older refusal shows it again.
    let release; const older = mount('quest:achievement:order');
    answers.set('quest:achievement:order', () => new Promise((r) => { release = r; }));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    answers.set('quest:achievement:order', json(404, {}));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    release(json(200, publicItem('f:quest:achievement:order'))); await settle();
    withheldCard(older, 'older public, newer refusal');
    answers.set('quest:achievement:order', () => new Promise((r) => { release = r; }));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    answers.set('quest:achievement:order', json(200, publicItem('f:quest:achievement:order')));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    release(json(404, {})); await settle();
    shown(older, 'older refusal, newer public answer: public again');

    // A refusal that answers after the card has left the page still clears it (a restored card shows no stale names).
    const gone = mount('quest:achievement:gone');
    answers.set('quest:achievement:gone', () => new Promise((r) => { release = r; }));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    gone.remove(); release(json(404, {})); await settle();
    withheldCard(gone, 'refused after it left the page');
    console.log('achievement-rich-allowed: current-visibility-revokes-rich-card (404, 410, private, all withheld, Games level, late events, after leaving), public A+B control, errors keep, newer answer wins');
})().catch((err) => { console.error(err); process.exit(1); });
console.log('achievement-rich-allowed: public cards named, withheld cards and achievements plain, sign pictures deferred without referrer');
