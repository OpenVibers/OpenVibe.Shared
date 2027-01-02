'use strict';
// A line from Twitch, Kick, YouTube and the others looks the same in every chat (ov-relay-lines.js): what was paid reads
// as OpenVibe.Chat's paid lines did (Chat #1354: exact amounts, the platform's word, three steps, a quiet note), the
// server's string is the browser's drawing, and a `line-person` frame turns a linked writer's rows into them and back
// (Chat #1361, #1364), over Chat's rows and Live's alike, taking only safe values.
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const R = require('../ov-relay-lines');

const SUBJ = 'usr_0123456789ABCDEFGHJKMNPQRS';
const money = (kind, amount_minor, currency, tier) => ({ paid: { kind, amount_minor, currency, ...(tier ? { tier } : {}) } });

// ── what was paid ──
assert.deepEqual(R.read(money('super_chat', 500, 'USD')), { chip: '$5.00', kind: 'Super Chat', step: 1, note: '' });
assert.equal(R.read(money('tip', 1000, 'JPY')).chip, '¥1,000', 'a currency without minor units');
// By ISO 4217, never by Intl's own digits: those show 50,000 rupiah (5,000,000 minor units) as 5,000,000.
for (const [n, code, want] of [[5000000, 'IDR', 'IDR 50,000.00'], [100000, 'HUF', 'HUF 1,000.00'], [150050, 'PKR', 'PKR 1,500.50'], [1500, 'KWD', 'KWD 1.500'], [5, 'USD', '$0.05'], [5000, 'KRW', '₩5,000'], [1234, 'IQD', 'IQD 1.234']]) {
    assert.equal(R.read(money('super_chat', n, code)).chip.replace(/\u00a0/g, ' '), want, `${n} ${code}`);
}
assert.deepEqual(['USD', 'IDR', 'JPY', 'KWD', 'CLF', 'XYZ'].map(R.digitsOf), [2, 2, 0, 3, 4, 2], 'the digits a sender uses too');
assert.equal(R.read(money('rant', 9007199254740991, 'USD')).chip, '$90,071,992,547,409.91', 'a large amount is exact');
assert.equal(R.read(money('tip', 7, 'EUR')).chip, '€0.07', 'a few cents');
assert.deepEqual(R.read({ paid: { kind: 'bits', bits: 500, tier: 3 } }), { chip: '500 bits', kind: 'Bits', step: 2, note: '' });
assert.equal(R.read({ paid: { kind: 'bits', bits: 1 } }).chip, '1 bit');
assert.deepEqual([1, 2, 3, 4, 5].map((t) => R.read(money('super_chat', 100, 'USD', t)).step), [1, 1, 2, 3, 3], 'five tiers in three steps');
assert.deepEqual(R.read({ gift: { count: 10 }, member_months: 14 }), { chip: '', kind: '', step: 1, note: 'gifted 10 subs · member for 14 months' });
assert.deepEqual(R.read(JSON.stringify({ member_months: 1 })), { chip: '', kind: '', step: 1, note: 'member for 1 month' }, 'metadata as a string');
for (const bad of [null, 'nope', {}, money('tip', -5, 'USD'), money('tip', 1.5, 'USD'), money('tip', 100, 'usd'), money('gold', 100, 'USD'),
    { paid: { kind: 'bits', bits: 5, currency: 'USD' } }, { paid: { kind: 'tip', bits: 5 } }, { gift: { count: 10001 } }, { member_months: 1201 }]) {
    assert.equal(R.read(bad), null, `not the contract's shape: ${JSON.stringify(bad)}`);
}
assert.deepEqual(R.shape({ paid: { kind: 'tip', amount_minor: 100, currency: 'USD', tier: 9, to: 'x' }, gift: { count: 2, to: 'someone' }, extra: 1 }),
    { paid: { kind: 'tip', amount_minor: 100, currency: 'USD' }, gift: { count: 2 } }, 'only the contract\'s fields are kept');

// ── the server's string is the browser's drawing ──
const p = R.paid(money('super_chat', 2500, 'USD', 5), '#ff0000');
assert.equal(p.rowClass, 'ovln-paid ovln-paid--3');
assert.equal(p.style, '--pc:#ff0000');
assert.equal(p.textClass, 'ovln-words');
assert.equal(p.html, '<span class="ovln-chip" title="Super Chat">$25.00</span>');
assert.equal(R.paid(money('tip', 100, 'USD'), 'red;background:url(x)').style, '', 'a colour is #rrggbb or nothing');
assert.equal(R.paid({ gift: { count: 3 } }, '#9146ff').rowClass, '', 'a note alone is no paid line');
assert.equal(R.paid({ gift: { count: 3 } }, '#9146ff').style, '');

{
    const { document } = parseHTML('<ul><li class="oc-msg"><span class="oc-text">hello <b>there</b></span></li></ul>');
    const li = document.querySelector('li'), text = li.querySelector('.oc-text');
    const meta = { ...money('super_chat', 2500, 'USD', 5), member_months: 3 };
    const drawn = R.decorate(li, text, meta, '#ff0000');
    assert.equal(drawn.chip, '$25.00');
    assert.deepEqual([...li.classList], ['oc-msg', 'ovln-paid', 'ovln-paid--3']);
    assert.equal(li.style.getPropertyValue('--pc'), '#ff0000');
    assert.ok(text.classList.contains('ovln-words'));
    const server = R.paid(meta, '#ff0000');
    const nodes = (el) => [...el.childNodes].map((n) => (n.nodeType === 3 ? n.nodeValue : [n.tagName, n.getAttribute('class'), n.getAttribute('title'), n.textContent]));
    const printed = document.createElement('span'); printed.innerHTML = server.html + 'hello <b>there</b>';
    assert.deepEqual(nodes(text), nodes(printed), 'the browser draws what the server prints');
    assert.equal(R.decorate(li, text, meta, '#ff0000'), null, 'a drawn row is left as it is');
    assert.equal(text.querySelectorAll('.ovln-chip').length, 1);
    const { document: d2 } = parseHTML('<li><span class="t">x</span></li>');
    assert.equal(R.decorate(d2.querySelector('li'), d2.querySelector('.t'), { paid: { kind: 'tip', amount_minor: 1, currency: 'USD', note: '<img>' } }, '').chip, '$0.01');
    assert.equal(d2.querySelector('li').style.getPropertyValue('--pc'), '', 'no colour: the theme\'s accent');
    assert.equal(R.decorate(d2.querySelector('li'), d2.querySelector('.t'), { nothing: 1 }, ''), null);
}

// ── linked people, over Chat's rows ──
const CHAT = `<ul id="feed">
<li class="oc-msg" data-id="1" style="--av-img:url(&quot;https://twitch.example/sam.png&quot;)"><time>1</time> <button class="oc-name oc-anon oc-relay-name" data-relay-platform="twitch"><span class="oc-plat" title="From Twitch">TW</span><span class="oc-name-text">sam</span></button> <span class="oc-text">hi</span></li>
<li class="oc-msg" data-id="2"><button class="oc-name oc-anon oc-relay-name" data-relay-platform="twitch"><span class="oc-plat">TW</span><span class="oc-name-text">sam</span></button> <span class="oc-text">again</span></li>
<li class="oc-msg" data-id="3"><a class="oc-name" data-subject="${SUBJ}">ada</a> <span class="oc-text">mine</span></li>
<li class="oc-msg" data-id="4" data-line-person='{"person":{"subject":"${SUBJ}","username":"Ada_1","display_name":"Ada"}}'><button class="oc-name oc-relay-name" data-relay-platform="kick"><span class="oc-plat">KI</span><span class="oc-name-text">ada_k</span></button></li>
</ul>`;
{
    const { document } = parseHTML(`<!doctype html><html><body>${CHAT}</body></html>`);
    const feed = document.getElementById('feed');
    const people = R.people({ root: feed, rows: 'li.oc-msg', id: 'data-id', name: '.oc-relay-name', mark: '.oc-plat', picture: '--av-img', nameClass: 'oc-name oc-linked-name', textClass: 'oc-name-text', platformName: (s) => ({ twitch: 'Twitch', kick: 'Kick' }[s]) });
    const row = (id) => feed.querySelector(`li[data-id="${id}"]`);
    const ada = { subject: SUBJ, username: 'Ada_1', display_name: 'Ada', avatar_url: 'https://openvibe.media/o/med_0123456789ABCDEFGHJKMNPQRS' };
    const acct = 'a'.repeat(32);

    assert.equal(people.frame({ type: 'line-person', ids: [1, 3, 99], account: acct, person: ada, as: { name: 'sam' } }), 1, 'only the relayed row changes');
    const a = row(1).querySelector('.oc-name');
    assert.equal(a.tagName, 'A');
    assert.equal(a.className, 'oc-name oc-linked-name ovln-person');
    assert.equal(a.getAttribute('href'), 'https://openvibe.network/@ada_1', 'their /@handle, never the public-only subject route');
    assert.equal(a.getAttribute('data-subject'), SUBJ);
    assert.equal(a.getAttribute('data-handle'), 'Ada_1');
    assert.equal(a.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(a.getAttribute('data-writes-as'), 'Writes on Twitch as sam');
    assert.equal(a.querySelector('.oc-plat').textContent, 'TW', 'the platform\'s mark beside the name');
    assert.equal(a.querySelector('.oc-name-text.ovln-name').textContent, 'Ada');
    assert.equal(a.querySelector('.ovln-name').getAttribute('data-ov-subject'), SUBJ, 'the name wears their items');
    assert.equal(row(1).style.getPropertyValue('--av-img'), `url("${ada.avatar_url}")`, 'their picture');
    assert.equal(row(1).getAttribute('data-linked-account'), acct);
    assert.equal(row(3).querySelector('.oc-name').textContent, 'ada', 'an OpenVibe line is not touched');
    assert.equal(row(2).querySelector('.ovln-person'), null);

    // A rename reaches every row of the account kept here (every), not only the ids the server remembers.
    row(2).setAttribute('data-linked-account', acct);
    assert.equal(people.frame({ type: 'line-person', ids: [1], account: acct, every: true, person: { ...ada, display_name: 'Ada Lovelace', avatar_url: 'javascript:alert(1)' } }), 2);
    assert.equal(row(1).querySelector('.ovln-name').textContent, 'Ada Lovelace');
    assert.equal(row(2).querySelector('.ovln-name').textContent, 'Ada Lovelace');
    assert.equal(row(1).querySelectorAll('.oc-plat').length, 1, 'one mark after a rename');
    assert.equal(row(1).querySelector('.ovln-person').hasAttribute('data-writes-as'), false);
    assert.equal(row(1).style.getPropertyValue('--av-img'), 'url("https://twitch.example/sam.png")', 'an unsafe picture: the platform\'s stays');
    assert.equal(row(2).style.getPropertyValue('--av-img'), '');

    // person null: the platform's own name again, and its picture.
    assert.equal(people.frame({ type: 'line-person', ids: [1, 2], account: acct, person: null }), 2);
    assert.equal(row(1).querySelector('.oc-name').tagName, 'BUTTON');
    assert.equal(row(1).querySelector('.oc-name-text').textContent, 'sam');
    assert.equal(row(1).style.getPropertyValue('--av-img'), 'url("https://twitch.example/sam.png")');
    assert.equal(feed.querySelectorAll('.ovln-person').length, 0);
    assert.equal(people.frame({ type: 'line-person', ids: [1], person: null }), 0, 'null on a platform name changes nothing');

    // What is not a person, or not a frame, changes nothing.
    for (const bad of [{ ...ada, subject: 'usr_short' }, { ...ada, username: 'a b' }, { ...ada, username: 7 }, 'x']) assert.equal(people.frame({ type: 'line-person', ids: [1], person: bad }), 0);
    assert.equal(people.frame({ type: 'line-person', ids: '1', person: ada }), 0);
    assert.equal(people.frame({ type: 'other', ids: [1], person: ada }), 0);
    assert.equal(people.frame({ type: 'line-person', ids: ['1"],li'], person: ada }), 0, 'an id is never a selector');
    assert.equal(people.frame({ type: 'line-person', ids: [2], account: 'x"] , li[x', every: true, person: ada }), 1, 'a bad account mark is left out');
    assert.equal(row(2).getAttribute('data-linked-account'), acct);

    // The server's rows: data-line-person.
    assert.equal(people.page(), 1);
    assert.equal(row(4).querySelector('.ovln-name').textContent, 'Ada');
    assert.equal(row(4).querySelector('.ovln-person').getAttribute('data-writes-as'), null);
    // A row drawn with its line_person already known.
    people.frame({ type: 'line-person', ids: [2], person: null });
    assert.equal(people.row(row(2), { person: ada, as: { name: 'sam' } }), true);
    assert.equal(row(2).querySelector('.ovln-person').getAttribute('data-writes-as'), 'Writes on Twitch as sam');
    assert.equal(people.row(row(2), null), false);
    // The chat draws row 2's name again itself: the next frame finds the new name, not the one it remembered.
    row(2).querySelector('.ovln-person').outerHTML = '<button class="oc-name oc-relay-name" data-relay-platform="twitch"><span class="oc-plat">TW</span><span class="oc-name-text">sam2</span></button>';
    assert.equal(people.frame({ type: 'line-person', ids: [2], person: ada }), 1);
    assert.equal(row(2).querySelectorAll('.oc-name').length, 1);
    assert.equal(row(2).querySelector('.ovln-name').textContent, 'Ada');
    people.frame({ type: 'line-person', ids: [2], person: null });
    assert.equal(row(2).querySelector('.oc-name-text').textContent, 'sam2', 'the name it drew last comes back');
}

// ── over Live's rows: the mark stands beside the name, the picture is an <img> ──
{
    const { document } = parseHTML(`<!doctype html><html><body><div id="chat">
<div class="chat-msg" data-msg-id="m1" data-source-platform="kick" data-is-relay="1"><span class="chat-avatar-wrap"><img class="chat-avatar" src="https://kick.example/k.png"></span><span class="chat-badge chat-relay-badge" data-relay="kick">K</span><span class="chat-user" data-username="[Kick] kay">kay</span><span class="chat-text">yo</span></div>
</div></body></html>`);
    const people = R.people({ root: () => document.getElementById('chat'), rows: '.chat-msg', id: 'data-msg-id', name: '.chat-user', mark: '.chat-relay-badge', picture: 'img.chat-avatar', nameClass: 'chat-user' });
    const row = document.querySelector('.chat-msg');
    assert.equal(people.frame({ type: 'line-person', ids: ['m1'], person: { subject: SUBJ, username: 'kay', avatar_url: 'https://openvibe.media/o/k.webp' }, as: { name: 'kay' } }), 1);
    const a = row.querySelector('.ovln-person');
    assert.equal(a.className, 'chat-user ovln-person');
    assert.equal(a.querySelector('.chat-relay-badge, .ovln-mark'), null, 'the mark beside the name is not drawn twice');
    assert.equal(row.querySelectorAll('.chat-relay-badge').length, 1);
    assert.equal(a.getAttribute('data-writes-as'), 'Writes on Kick as kay');
    assert.equal(row.querySelector('img.chat-avatar').getAttribute('src'), 'https://openvibe.media/o/k.webp');
    people.frame({ type: 'line-person', ids: ['m1'], person: null });
    assert.equal(row.querySelector('.chat-user').textContent, 'kay');
    assert.equal(row.querySelector('.chat-user').tagName, 'SPAN');
    assert.equal(row.querySelector('img.chat-avatar').getAttribute('src'), 'https://kick.example/k.png');
}

// ── with no mark and no picture of the chat's own: ours ──
{
    const { document } = parseHTML('<!doctype html><html><body><ol><li data-id="5"><span class="n" data-relay-platform="youtube">yt</span></li></ol></body></html>');
    const li = document.querySelector('li');
    assert.equal(R.person(li, { subject: SUBJ, username: 'zed', avatar_url: 'https://openvibe.media/o/z' }, { name: 'Zed' }, { name: '.n' }), true);
    const mark = li.querySelector('.ovln-person > .ovln-mark');
    assert.equal(mark.getAttribute('data-ov-brand'), 'youtube', 'ov-glyphs.js draws the logo');
    assert.equal(mark.getAttribute('aria-label'), 'From YouTube');
    assert.equal(li.querySelector('.ovln-person').getAttribute('data-writes-as'), 'Writes on YouTube as Zed');
    const face = li.querySelector('.ovln-person > img.ovln-face');
    assert.equal(face.getAttribute('src'), 'https://openvibe.media/o/z');
    assert.equal(face.getAttribute('alt'), '');
    assert.equal(R.person(li, { subject: SUBJ, username: 'zed' }, null, { name: '.n' }), true);
    assert.equal(li.querySelectorAll('.ovln-mark').length, 1, 'our own mark, once, after a change');
    assert.equal(li.querySelector('.ovln-face'), null);
    assert.equal(R.person(li, null, null, { name: '.n' }), true);
    assert.equal(li.querySelector('.n').textContent, 'yt');
    const { document: d2 } = parseHTML('<li><span class="n">plain</span></li>');
    assert.equal(R.person(d2.querySelector('li'), { subject: SUBJ, username: 'zed' }, null, { name: '.n' }), false, 'a row with no platform is no relayed line');
}
console.log('ov-relay-lines: paid lines and linked people, one drawing for every chat');
