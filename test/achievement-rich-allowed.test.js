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
assert.ok(!img.getAttribute('src') && img.dataset.ovfdSrc === 'https://openvibe.network/api/v1/feed/badges/quests/q1.svg' && observed.includes(img), 'the sign picture waits until it is in view');

for (const held of [{ visibility: 'followers' }, { unlisted: true }, { audience: 'owner' }, { explicit: true }]) {
    const el = draw(card(held));
    const what = JSON.stringify(held);
    assert.ok(el, `${what}: the card still shows, as a plain card`);
    assert.ok(!el.classList.contains('ovfd-achievement-card') && !el.querySelector('.ovfd-achievement'), `${what}: no named achievement card`);
    assert.doesNotMatch(el.outerHTML, /Go live|First post|25 XP|Badge: Writer|Writer badge|signs\/q1|badges\/quests\/q1\.svg/, `${what}: no achievement name, reward or picture`);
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
const named = /Fixture person|Go live|First post|25 XP|Badge: Writer|Writer badge|signs\/q1|badges\/quests\/q1\.svg|quests\/q1|quests\/q2/;
const publicItem = (id) => ({ item: { id, title: 'Finished 2 quests', by: 'Fixture person', achievements: card().achievements } });
const answers = new Map();
// Community, for the cards a test gives a thread (`talks`, by ref id): resolve, the thread's page and its likes. Any other
// card has no thread, so its refresh ends after the public read. A value may be a function, to hold or fail one answer.
const talks = new Map();
const idOfCall = (url, options) => { if (url.endsWith('/comments/resolve')) return JSON.parse(options.body).ref.id; const m = /\/threads\/cth_([^/?]+)/.exec(url); return m ? m[1] : null; };
network = async (url, options) => {
    if (url.includes('/feed/items/ref?')) { const a = answers.get(refOf(url)); return typeof a === 'function' ? a() : a || json(503, {}); }
    const t = talks.get(idOfCall(url, options));
    if (!t) return json(404, {});
    const step = url.endsWith('/comments/resolve') ? 'resolve' : url.includes('/section-reactions') ? 'votes' : 'thread';
    const a = t[step]; return typeof a === 'function' ? a() : a;
};
const talk = (id, { replies = 1, likes = 2, mine = 0 } = {}) => ({
    resolve: json(200, { thread: { id: `cth_${id}`, comment_count: replies } }),
    thread: json(200, { thread: { comment_count: replies, forum_url: `/forum/t/${id}` }, comments: [{ id: `m_${id}`, username: 'replier', message: `Old reply on ${id}` }] }),
    votes: json(200, { sections: { item: { up: likes, mine } } }),
});
global.requestAnimationFrame = () => 0;
// The discussion mounted under a card, as a person opens it: the reply button in the card's action row.
const discuss = async (el) => { el.querySelector('.ovfd-acts .ovfd-reply').dispatchEvent(new Event('click')); await settle(); };
const controls = (el) => el.querySelectorAll('.ovfd-acts .ovfd-reply, .ovfd-acts .ovfd-like, .ovfd-acts button[aria-label="Share"]').length;
const neutral = (el, what) => {
    withheldCard(el, what);
    assert.equal(el.querySelectorAll('.ovfd-inline, .ovfd-sheet, .ovfd-cm-wrap, textarea').length, 0, `${what}: no mounted discussion, reply or draft box`);
    assert.doesNotMatch(el.outerHTML, /Old reply|openvibe\.community\/forum|Replies/, `${what}: no old reply or forum link`);
    assert.equal(el.querySelectorAll('.ovfd-acts, .ovfd-reply, .ovfd-like, .ovfd-act-b').length, 0, `${what}: no action controls`);
};
const discussed = (el, id, what) => {
    assert.match(el.outerHTML, new RegExp(`Old reply on ${id}`), `${what}: keeps its reply`);
    assert.match(el.outerHTML, new RegExp(`openvibe\\.community/forum/t/${id}`), `${what}: keeps its forum link`);
    assert.equal(controls(el), 3, `${what}: keeps reply, like and share`);
};
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
const refreshAll = async () => { (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle(); };
const mount = (id, extra = {}) => { const el = draw(card({ id: `f:${id}`, ...extra })); document.body.append(el); return el; };
const resolvedFor = (id) => calls.filter((x) => x.url.endsWith('/comments/resolve') && JSON.parse(x.options.body).ref.id === id).length;
const withheldCard = (el, what) => {
    assert.doesNotMatch(el.outerHTML, named, `${what}: no person, achievement name, reward, picture or link`);
    assert.equal(el.querySelectorAll('.ovfd-achievement-item').length, 0, `${what}: no achievement rows`);
    assert.equal(el.querySelector('.ovfd-achievement-person, .ovfd-achievement-face'), null, `${what}: no profile link, picture or trophy`);
    assert.equal(el.querySelector('h3').textContent, 'This achievement is no longer shared', `${what}: says it is withheld`);
};
const shown = (el, what) => { assert.match(el.outerHTML, /Go live/, what); assert.match(el.outerHTML, /First post/, what); assert.match(el.querySelector('h3').textContent, /Fixture person finished 2 quests/, what); };

(async () => {
    // A withdrawn, B public: the control keeps A+B. Both have their discussion open (a reply, the forum link, the three
    // controls) when Network's answer comes; a third card's discussion is still loading and answers after the refusal.
    const a = mount('quest:achievement:withdrawn'), b = mount('quest:achievement:control'), slow = mount('quest:achievement:slow');
    talks.set('withdrawn', talk('withdrawn')); talks.set('control', talk('control'));
    let releaseThread; talks.set('slow', { ...talk('slow'), thread: () => new Promise((r) => { releaseThread = r; }) });
    shown(a, 'A starts public'); shown(b, 'B starts public');
    await discuss(a); await discuss(b); await discuss(slow);
    discussed(a, 'withdrawn', 'A before the refusal'); discussed(b, 'control', 'B before the refusal');
    assert.ok(releaseThread && slow.querySelector('.ovfd-inline'), 'the slow discussion is mounted and its read is on its way');
    answers.set('quest:achievement:withdrawn', json(404, { code: 'feed.not_found' }));
    answers.set('quest:achievement:control', json(200, publicItem('f:quest:achievement:control')));
    answers.set('quest:achievement:slow', json(404, {}));
    const before = resolvedFor('withdrawn');
    await refreshAll();
    neutral(a, 'withdrawn (404) with its discussion open');
    shown(b, 'public control (A+B) keeps both achievements');
    discussed(b, 'control', 'public control');
    assert.equal(resolvedFor('withdrawn'), before, 'a refused card reads no live counts for it');
    releaseThread(talk('slow').thread); await settle();
    neutral(slow, 'a discussion read that answers after the refusal');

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
    talks.set('down', talk('down')); talks.set('lost', talk('lost'));
    await discuss(down); await discuss(lost);
    answers.set('quest:achievement:down', json(503, {}));
    answers.set('quest:achievement:lost', () => Promise.reject(new TypeError('offline')));
    await refreshAll();
    shown(down, 'a 503 keeps the card'); shown(lost, 'a failed fetch keeps the card');
    discussed(down, 'down', 'a 503'); discussed(lost, 'lost', 'a failed fetch');

    // A refresh whose Community read is on its way when the card is refused (page data that is not public) paints
    // nothing when it lands: no count, no like kept for later. A later public read builds the row again from its own
    // answers only (here Community fails, so it has no count at all), and no old discussion comes back.
    const race = mount('quest:achievement:race');
    answers.set('quest:achievement:race', json(200, publicItem('f:quest:achievement:race')));
    let releaseResolve; talks.set('race', { ...talk('race', { replies: 9, likes: 9 }), resolve: () => new Promise((r) => { releaseResolve = r; }) });
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    assert.ok(releaseResolve, 'the race card waits on Community');
    const revoke = new Event('ov-achievement-data'); revoke.detail = card({ id: 'f:quest:achievement:race', visibility: 'followers' });
    race.dispatchEvent(revoke);
    releaseResolve(json(200, { thread: { id: 'cth_race', comment_count: 9 } })); await settle();
    neutral(race, 'a Community answer that lands after the refusal');
    talks.set('race', { resolve: json(503, {}) });
    await refreshAll();
    shown(race, 'public again after a fresh public read');
    assert.equal(race.querySelectorAll('.ovfd-acts').length, 1, 'one action row again');
    assert.equal(controls(race), 3, 'reply, like and share again');
    assert.equal(race.querySelectorAll('.ovfd-inline').length, 0, 'the old discussion is not brought back');
    assert.doesNotMatch(race.querySelector('.ovfd-acts').textContent, /9/, 'no count from the read that was on its way');
    assert.doesNotMatch([...race.querySelectorAll('.ovfd-acts [aria-label]')].map((x) => x.getAttribute('aria-label')).join(' '), /9/, 'no count said from that read');
    assert.equal(race.querySelector('.ovfd-like').getAttribute('aria-pressed'), 'false');
    // A like this person gave while it was public is not kept for the rebuilt row either: only a fresh read says it.
    const liked = root.OpenVibeHome._card(card({ id: 'f:quest:achievement:liked' }), { token: 'fixture-token' }); document.body.append(liked);
    talks.set('liked', talk('liked', { likes: 4, mine: 1 }));
    liked.querySelector('.ovfd-like').dispatchEvent(new Event('click')); await settle();
    assert.equal(liked.querySelector('.ovfd-like').getAttribute('aria-pressed'), 'true', 'the like went through');
    answers.set('quest:achievement:liked', json(404, {})); await refreshAll();
    neutral(liked, 'refused after a like');
    answers.set('quest:achievement:liked', json(200, publicItem('f:quest:achievement:liked'))); talks.set('liked', { resolve: json(503, {}) });
    await refreshAll();
    assert.equal(controls(liked), 3, 'public again: its row is back');
    assert.equal(liked.querySelector('.ovfd-like').getAttribute('aria-pressed'), 'false', 'no like kept from before the refusal');
    assert.equal(liked.querySelector('.ovfd-like').textContent, '', 'no like count kept from before the refusal');
    // A like still on its way when the card is refused: its answer starts a refresh, Network still refuses, and the
    // rebuilt row later keeps nothing of it.
    const late = root.OpenVibeHome._card(card({ id: 'f:quest:achievement:latelike' }), { token: 'fixture-token' }); document.body.append(late);
    let releaseLike; talks.set('latelike', { ...talk('latelike', { likes: 6, mine: 1 }), votes: () => new Promise((r) => { releaseLike = r; }) });
    late.querySelector('.ovfd-like').dispatchEvent(new Event('click')); await settle();
    assert.ok(releaseLike, 'the like is on its way');
    answers.set('quest:achievement:latelike', json(404, {})); await refreshAll();
    neutral(late, 'refused while a like travelled');
    talks.set('latelike', { resolve: json(503, {}) });
    releaseLike(json(200, {})); await settle();
    neutral(late, 'the like answered after the refusal');
    answers.set('quest:achievement:latelike', json(200, publicItem('f:quest:achievement:latelike'))); await refreshAll();
    assert.equal(controls(late), 3, 'public again after the late like');
    assert.equal(late.querySelector('.ovfd-like').getAttribute('aria-pressed'), 'false', 'the late like is not kept');

    // late-like-after-restore: viewer A's like is still on its way when the item is withdrawn, then made public again
    // while Community is down; A's receipt lands only after that. It belongs to the old card: neither A's rebuilt row
    // nor a same-ref copy drawn for viewer B says liked or counts it, until each viewer's own Community answer does.
    const voteFor = (viewer) => (viewer === 'Bearer viewer-a' ? { up: 1, mine: 1 } : { up: 1, mine: 0 });
    const viewerVotes = (id) => ({ ...talk(id), votes: () => json(200, { sections: { item: voteFor(lastAuth()) } }) });
    const lastAuth = () => calls[calls.length - 1].options.headers?.Authorization;
    const restoredId = 'f:quest:achievement:restored';
    const heldA = root.OpenVibeHome._card(card({ id: restoredId }), { token: 'viewer-a' }); document.body.append(heldA);
    let releaseA; talks.set('restored', { ...talk('restored'), votes: () => new Promise((r) => { releaseA = r; }) });
    heldA.querySelector('.ovfd-like').dispatchEvent(new Event('click')); await settle();
    assert.ok(releaseA, "A's like is on its way");
    answers.set('quest:achievement:restored', json(404, {})); await refreshAll();
    neutral(heldA, 'withdrawn while A liked');
    answers.set('quest:achievement:restored', json(200, publicItem(restoredId))); talks.set('restored', { resolve: json(503, {}) });
    await refreshAll();
    assert.equal(controls(heldA), 3, 'public again with Community down');
    releaseA(json(200, {})); await settle();
    const pressed = (el) => [el.querySelector('.ovfd-like').getAttribute('aria-pressed'), el.querySelector('.ovfd-like').textContent];
    assert.deepEqual(pressed(heldA), ['false', ''], "A's restored row keeps nothing of the old receipt");
    const copyB = root.OpenVibeHome._card(card({ id: restoredId }), { token: 'viewer-b' }); document.body.append(copyB);
    assert.deepEqual(pressed(copyB), ['false', ''], "B's same-ref copy is not liked and counts nothing from A's old receipt");
    const copyA = root.OpenVibeHome._card(card({ id: restoredId }), { token: 'viewer-a' }); document.body.append(copyA);
    assert.deepEqual(pressed(copyA), ['false', ''], "A's own new copy waits for a confirmation too: the receipt was the old card's");
    // Each viewer's own confirmation then says it: A liked it, B did not, one like.
    talks.set('restored', viewerVotes('restored')); await refreshAll();
    assert.deepEqual(pressed(copyB), ['false', '1'], "B's confirmation: not B's like, one like");
    assert.deepEqual(pressed(copyA), ['true', '1'], "A's confirmation: A's like");
    const lateB = root.OpenVibeHome._card(card({ id: restoredId }), { token: 'viewer-b' }); document.body.append(lateB);
    assert.equal(pressed(lateB)[0], 'false', "a copy drawn for B after A's confirmation is not pressed from A's answer");

    // The same like, the account switched while it waited: A's receipt is not kept for B.
    let viewer = 'viewer-a'; root.OpenVibeNavbar = { viewerToken: () => viewer };
    const switchId = 'f:quest:achievement:switched';
    const shared = root.OpenVibeHome._card(card({ id: switchId }), {}); document.body.append(shared);
    let releaseSwitch; talks.set('switched', { ...talk('switched'), votes: () => new Promise((r) => { releaseSwitch = r; }) });
    shared.querySelector('.ovfd-like').dispatchEvent(new Event('click')); await settle();
    assert.ok(releaseSwitch, "A's like on the switched card is on its way");
    viewer = 'viewer-b'; talks.set('switched', { resolve: json(503, {}) });
    releaseSwitch(json(200, {})); await settle();
    const switchedB = root.OpenVibeHome._card(card({ id: switchId }), {}); document.body.append(switchedB);
    assert.deepEqual(pressed(switchedB), ['false', ''], "after the switch B's copy shows nothing of A's receipt");
    await refreshAll();
    assert.deepEqual(pressed(shared), ['false', ''], "the switched card's own heart, Community down, no longer says A's like");
    // An item that came with A's own like (c.liked) says it for A, and not once the account is B.
    viewer = 'viewer-a';
    const own = root.OpenVibeHome._card(card({ id: 'f:quest:achievement:own', liked: true, counts: { likes: 3 } }), {}); document.body.append(own);
    assert.deepEqual(pressed(own), ['true', '3'], "A's item, liked by A");
    viewer = 'viewer-b'; await refreshAll();
    assert.deepEqual(pressed(own), ['false', '3'], 'B sees the public count only');
    // An item that came liked, refused, then public again while Community is down: its old like is not drawn again.
    const came = root.OpenVibeHome._card(card({ id: 'f:quest:achievement:came', liked: true, counts: { likes: 2 } }), { token: 'viewer-a' }); document.body.append(came);
    assert.deepEqual(pressed(came), ['true', '2'], 'it came liked');
    answers.set('quest:achievement:came', json(404, {})); await refreshAll(); neutral(came, 'a liked item refused');
    answers.set('quest:achievement:came', json(200, publicItem('f:quest:achievement:came'))); await refreshAll();
    assert.deepEqual(pressed(came), ['false', ''], 'public again: not the like it came with');
    delete root.OpenVibeNavbar;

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
    assert.equal(controls(older), 3, 'public again: its action row is built again');

    // A refusal that answers after the card has left the page still clears it (a restored card shows no stale names).
    const gone = mount('quest:achievement:gone');
    answers.set('quest:achievement:gone', () => new Promise((r) => { release = r; }));
    (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle();
    gone.remove(); release(json(404, {})); await settle();
    withheldCard(gone, 'refused after it left the page');
    // The new picture and profile link obey the same refusal. A later public ref omits avatar data, so
    // it must not restore the old picture; a subsequent actual card update may supply a fresh one.
    const avatarRef = 'quest:achievement:avatar', subject = 'usr_' + 'A'.repeat(26);
    const pictured = mount(avatarRef, { subject, actor: { name: 'Fixture person', avatar: 'https://openvibe.network/fixture-old.png' } });
    assert.match(pictured.outerHTML, /fixture-old\.png/);
    answers.set(avatarRef, json(404, {})); await refreshAll();
    withheldCard(pictured, 'pictured card refused');
    assert.doesNotMatch(pictured.outerHTML, /fixture-old\.png/);
    answers.set(avatarRef, json(200, publicItem('f:' + avatarRef))); await refreshAll();
    shown(pictured, 'pictured card public again'); assert.doesNotMatch(pictured.outerHTML, /fixture-old\.png/);
    const fresh = new Event('ov-achievement-data'); fresh.detail = card({ id: 'f:' + avatarRef, subject, actor: { name: 'Fixture person', avatar: 'https://openvibe.network/fixture-new.png' } });
    pictured.dispatchEvent(fresh); assert.match(pictured.outerHTML, /fixture-new\.png/);

    // restore-does-not-revive-handle-or-fx: A had an old name, @handle tooltip, name mark and picture; it is withdrawn,
    // then the public ref names "Fresh Name" with no actor metadata. A shows the fresh name and its stable subject link
    // only. A distinct public B and a 503 card keep their confirmed metadata; a fresh full update supplies new fields.
    const oldActor = { name: 'Old Name', handle: 'oldhandle', fx: 'name-fx-glow', avatar: 'https://openvibe.network/fixture-stale.png' };
    const stale = /Old Name|oldhandle|name-fx-glow|fixture-stale\.png/;
    const marked = (el) => { const n = el.querySelector('.ovfd-name'); return n ? [n.textContent, n.title, n.classList.contains('name-fx-glow')] : null; };
    const restoreRef = 'quest:achievement:restorefx', otherRef = 'quest:achievement:keepfx', downRef = 'quest:achievement:downfx';
    const restoredA = mount(restoreRef, { subject, actor: { ...oldActor } });
    const keptB = mount(otherRef, { subject: 'usr_' + 'B'.repeat(26), actor: { ...oldActor } });
    const downC = mount(downRef, { subject, actor: { ...oldActor } });
    assert.deepEqual(marked(restoredA), ['Old Name', '@oldhandle', true], 'A starts with its handle tooltip and mark');
    answers.set(restoreRef, json(404, {})); answers.set(otherRef, json(200, { item: { ...publicItem('f:' + otherRef).item, by: 'Old Name' } }));
    answers.set(downRef, json(503, {}));
    await refreshAll();
    withheldCard(restoredA, 'A withdrawn'); assert.doesNotMatch(restoredA.outerHTML, stale, 'withdrawn A keeps no old metadata');
    answers.set(restoreRef, json(200, { item: { ...publicItem('f:' + restoreRef).item, by: 'Fresh Name' } }));
    await refreshAll();
    assert.match(restoredA.querySelector('h3').textContent, /^Fresh Name finished 2 quests$/, 'A restored with the fresh name');
    assert.deepEqual(marked(restoredA), ['Fresh Name', '', false], 'A restored: no old handle tooltip or name mark');
    assert.doesNotMatch(restoredA.outerHTML, stale, 'A restored: no old name, handle, mark or picture anywhere');
    assert.equal(restoredA.querySelector('a.ovfd-achievement-person').getAttribute('href'), `https://openvibe.network/u/${subject}`, 'A restored links its stable subject');
    assert.deepEqual(marked(keptB), ['Old Name', '@oldhandle', true], 'a distinct public B keeps its confirmed metadata');
    assert.match(keptB.outerHTML, /fixture-stale\.png/, 'B keeps its picture');
    assert.deepEqual(marked(downC), ['Old Name', '@oldhandle', true], 'a 503 is not a refusal: C keeps its metadata');
    const full = new Event('ov-achievement-data');
    full.detail = card({ id: 'f:' + restoreRef, subject, actor: { name: 'Fresh Name', handle: 'freshhandle', fx: 'name-fx-wave', avatar: 'https://openvibe.network/fixture-fresh.png' } });
    restoredA.dispatchEvent(full);
    assert.equal(restoredA.querySelector('.ovfd-name').title, '@freshhandle', 'a fresh full update brings its handle');
    assert.ok(restoredA.querySelector('.ovfd-name').classList.contains('name-fx-wave'), 'a fresh full update brings its mark');
    assert.match(restoredA.outerHTML, /fixture-fresh\.png/, 'a fresh full update brings its picture');
    assert.doesNotMatch(restoredA.outerHTML, stale, 'and nothing of the old metadata');

    console.log('achievement-rich-allowed: current-visibility-revokes-rich-card (404, 410, private, all withheld, Games level, late events, after leaving, mounted discussion and actions, late reads), public A+B control, errors keep, newer answer wins');
})().catch((err) => { console.error(err); process.exit(1); });
console.log('achievement-rich-allowed: public cards named, withheld cards and achievements plain, sign pictures deferred without referrer');
