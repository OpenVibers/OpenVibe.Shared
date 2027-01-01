'use strict';
// A chat line looks the same when the server draws it: messages-server.js's HTML for thirty invented lines of every
// kind is exactly what messages.js's render() draws in a page (one description, roomRow), every field is escaped, and
// OVMessages.adopt() takes a server's list over (actions, names) without drawing a line again.
const assert = require('assert');
const { parseHTML } = require('linkedom');
const { messages, emotes, EVIL } = require('./fixtures/message-rows');
const server = require('../messages-server');

const { window } = parseHTML('<!doctype html><html><body><ol id="list"></ol><div id="host"></div></body></html>');
global.window = window; global.document = window.document;
window.OVBrands = require('../brands');
const M = require('../messages');
const TIME = { locale: 'en-GB', timeZone: 'UTC' };

// 1. The browser's rows and the server's rows are the same HTML, line by line. (The browser draws link cards once
// ov-linkcard.js has loaded; the server prints that card's own html(). The cards are compared on their own below.)
const list = document.getElementById('list');
M.render(list, { view: 'room', messages, emotes, ...TIME });
const browserRows = [...list.children];
assert.strictEqual(browserRows.length, 30, 'thirty lines in the page');
const html = server.listHtml(messages, { emotes, label: 'Global, 30 December' });
const host = document.getElementById('host');
host.innerHTML = html;
const ol = host.firstElementChild;
assert.strictEqual(ol.tagName, 'OL'); assert.strictEqual(ol.className, 'ovm-messages'); assert.strictEqual(ol.getAttribute('data-view'), 'room');
assert.strictEqual(ol.getAttribute('aria-label'), 'Global, 30 December');
const serverRows = [...ol.children];
assert.strictEqual(serverRows.length, 30, 'thirty lines from the server');
const noCards = (row) => { const c = row.cloneNode(true); const box = c.querySelector(':scope > .ovm-cards'); if (box) box.replaceChildren(); return c.outerHTML; };
messages.forEach((m, i) => {
    assert.strictEqual(noCards(serverRows[i]), noCards(browserRows[i]), `line ${i + 1} (id ${String(m.id).slice(0, 12)}) is the same HTML`);
    assert.strictEqual(server.rowHtml(m, { emotes }), serverRows[i].outerHTML, `rowHtml ${i + 1} is listHtml's line`);
});
const linkcard = require('../ov-linkcard');
assert.strictEqual(serverRows[20].querySelector('.ovm-cards').innerHTML, linkcard.html(messages[20].embeds[0]), 'a card is ov-linkcard.js\'s plain form');
assert.strictEqual(serverRows[26].querySelectorAll('.ovm-cards > .ovlc').length, 1, 'a javascript: card is never drawn');

// 2. Every part the owner named, as given.
const row = (id) => serverRows[messages.findIndex((m) => m.id === id)];
assert.strictEqual(row(1).querySelector('time').getAttribute('datetime'), '2026-12-30T18:01:00.000Z');
assert.strictEqual(row(1).querySelector('time').textContent, '18:01', 'the time, in UTC words by default');
assert.strictEqual(row(1).querySelector('.ovm-room-author').getAttribute('data-ov-subject'), 'usr_01JF0000000000000000000000', 'a name wears its person');
assert.match(row(1).querySelector('.ovm-room-author').getAttribute('style'), /--ovm-h:\d+/, 'a name keeps its hue');
assert.match(row(17).querySelector('.ovm-room-author').getAttribute('style'), /--ov-author-color:#e11d48/, 'a chosen colour');
assert.strictEqual(row(17).querySelector('.ovm-rank').textContent, 'staff');
assert.strictEqual(row(18).querySelector('.ovm-rank').getAttribute('data-rank'), 'mod');
assert.ok(!row(2).querySelector('.ovm-rank, .ovm-from'), 'a role or platform named like an Object key draws nothing');
for (const [id, from] of [[9, 'twitch'], [10, 'kick'], [11, 'youtube'], [12, 'tiktok'], [13, 'x'], [14, 'facebook'], [15, 'discord']]) {
    const badge = row(id).querySelector('.ovm-from');
    assert.strictEqual(badge && badge.getAttribute('data-from'), from, `line ${id}: the badge of ${from}`);
    assert.ok(badge.querySelector('svg') && /^From /.test(badge.getAttribute('aria-label')), `line ${id}: the brand's drawing, named`);
    assert.ok(!/^\[/.test(row(id).querySelector('.ovm-room-author').textContent), `line ${id}: the [Platform] tag is the badge, not the name`);
}
// A line an older service relayed from a platform no longer listed: no badge, no tag, no name of the platform.
assert.ok(!row(16).querySelector('.ovm-from'), 'line 16: no badge for a platform not listed');
assert.strictEqual(row(16).querySelector('.ovm-room-author').textContent, 'oldfan', 'line 16: the name without its platform tag');
assert.doesNotMatch(row(16).outerHTML, /\[RS\]|data-from|\brs\b/i, 'line 16: nothing of the platform is drawn');
assert.ok(row(8).querySelector('.ovm-room-author.is-anon'), 'an anon is marked');
assert.strictEqual(row(8).querySelector('.ovm-room-author').textContent, 'anon-4821');
assert.strictEqual(row(3).querySelector('.ovm-room-text').getAttribute('dir'), 'auto', 'right-to-left words find their own direction');
assert.strictEqual(row(19).querySelector('.ovm-reply').textContent, 'maple Good evening, everyone', 'the line it answers');
assert.strictEqual(row(20).querySelector('.ovm-reply').textContent, 'gone Message deleted');
assert.strictEqual(row(5).querySelectorAll('a.ovm-link').length, 2);
assert.strictEqual(row(5).querySelector('a.ovm-link').getAttribute('href'), 'https://openvibe.today/news?a=1&b=2');
assert.match(row(6).querySelector('.ovm-room-text').textContent, /<div class="x">/, 'code stays words');
const pics = [...row(7).querySelectorAll('img.ovem')];
assert.deepStrictEqual(pics.map((p) => p.getAttribute('alt')), ['ovVibeHi', 'Kappa', 'Kappa'], 'whole-word emotes as pictures with their text');
assert.match(row(7).querySelector('.ovm-room-text').textContent, /notKappa Bad Evil$/, 'a code inside a word, and an unsafe picture, stay words');
assert.strictEqual(row(23).querySelector('.ovm-room-text').textContent, 'Message deleted', 'a deleted line keeps its place, not its words');
assert.ok(row(23).classList.contains('is-deleted'));
assert.deepStrictEqual([...row(24).querySelectorAll('.ovm-bar')].map((b) => b.textContent), ['██████', '██████'], 'covered words as given');
assert.strictEqual(row(24).querySelector('.ovm-room-text').textContent, 'my address is ██████ and my name ██████, ok');
assert.strictEqual(row(22).querySelector('.ovm-room-text').nextElementSibling.className, 'ovm-edited');
// A mention is its ref's subject, never the handle in its words: a server's line gives it no address (see reassigned-handle).
assert.strictEqual(row(28).querySelector('.ovm-room-text a').getAttribute('data-ov-mention'), 'usr_01JF0000000000000000000000', 'a mention carries its subject');
assert.strictEqual(row(28).querySelector('.ovm-room-text a').getAttribute('href'), null, 'and no address from the handle it was written with');
assert.doesNotMatch(row(28).outerHTML, /openvibe\.network\/(?:@|u\/)/, 'neither /@maple nor the public-only /u/<subject>');
assert.strictEqual(row(30).querySelector('time').textContent, '18:30');

// 3. Hostile markup in every field stays text: only these elements, no handler, every address https or same-site.
const ALLOWED = new Set(['OL', 'LI', 'SPAN', 'TIME', 'B', 'EM', 'A', 'IMG', 'DIV', 'SMALL', 'P', 'S', 'svg', 'path', 'SVG', 'PATH']);
for (const el of ol.querySelectorAll('*')) {
    assert.ok(ALLOWED.has(el.tagName), `no <${el.tagName}>`);
    for (const { name, value } of el.attributes) {
        assert.ok(!/^on/i.test(name), `no ${name} handler`);
        if (name === 'href' || name === 'src') assert.match(value, /^(?:https?:\/\/|\/(?!\/))/, `${name}="${value}"`);
        if (name === 'style') assert.match(value, /^(?:--[a-z-]+:[#\w]+;?)+$/, `style="${value}"`);
    }
}
assert.ok(!/<script|<img src=x/i.test(html), 'no markup from a field');
assert.strictEqual(row(25).querySelector('.ovm-room-text').textContent, EVIL, 'hostile words read as words');
assert.strictEqual(row(EVIL).querySelector('.ovm-room-author').textContent, EVIL, 'a hostile name reads as its words');
assert.strictEqual(row(EVIL).getAttribute('data-id'), '', 'an id that is not a plain token is left out');

// 4. adopt(): the server's list gets its actions and names, and every line stays exactly as printed.
const before = serverRows.map((r) => r.outerHTML);
const pressed = [];
M.adopt(ol, { messages, me: 1, actions: ['reply', 'edit', 'delete'], onAction: (id, m) => pressed.push(`${id}:${m.id}`) });
assert.strictEqual(ol.children.length, 30, 'no line added or removed');
serverRows.forEach((r, i) => {
    assert.strictEqual(r.parentNode, ol, `line ${i + 1} is the same node`);
    const c = r.cloneNode(true); const box = c.querySelector(':scope > .ovm-actions'); if (box) box.remove(); c.classList.remove('ovm-has-actions');
    assert.strictEqual(c.outerHTML.replace(' class=""', ''), before[i].replace(' class=""', ''), `line ${i + 1} is not drawn again`);
});
assert.deepStrictEqual([...row(17).querySelectorAll('.ovm-act')].map((b) => b.dataset.action), ['reply', 'edit', 'delete'], 'your own line: every action');
assert.strictEqual(row(1).querySelectorAll('.ovm-act').length, 1, 'someone else\'s: reply');
assert.ok(!row(23).querySelector('.ovm-actions'), 'a deleted line offers nothing');
row(19).querySelector('.ovm-act-reply').dispatchEvent(new window.Event('click', { bubbles: true }));
assert.deepStrictEqual(pressed, ['reply:19']);

// 7. The server's own inputs (the review of the server code). Each check is one input, what was wrong and what is right.
const one = (m, o) => { host.innerHTML = server.rowHtml(m, o); return host.firstElementChild; };
const listOne = (m, o) => { host.innerHTML = server.listHtml([m], o); return host.firstElementChild.firstElementChild; };
// A database row's time is a Date (pg's timestamptz): it was drawn as an empty <time>, it is the line's time.
const dated = one({ id: 40, username: 'pg', user_id: 40, created_at: new Date('2026-12-30T18:01:00Z'), edited_at: new Date('2026-12-30T18:02:00Z'), message: 'from a Date' });
assert.strictEqual(dated.querySelector('time').getAttribute('datetime'), '2026-12-30T18:01:00.000Z', 'a Date is the line\'s time');
assert.strictEqual(dated.querySelector('time').textContent, '18:01');
assert.strictEqual(dated.querySelector('.ovm-edited').getAttribute('title'), 'Edited at 18:02', 'a Date is the edit\'s time');
// Chat's tzOf() is null without ?tz=: { timeZone: null } threw for every line, and undefined drew the server's own zone and
// words. Both are UTC in en-GB words, as with no option.
const zone = process.env.TZ;
process.env.TZ = 'America/New_York';
try {
    const plain = { id: 41, username: 'tz', user_id: 41, created_at: '2026-12-30 18:01:00', edited_at: '2026-12-30 18:02:00', message: 'zone' };
    for (const o of [{ timeZone: null, locale: null }, { timeZone: undefined, locale: undefined }, { timeZone: '' }]) {
        const r = listOne(plain, o);
        assert.strictEqual(r.querySelector('time').textContent, '18:01', `${JSON.stringify(o)}: UTC, 24-hour`);
        assert.strictEqual(r.querySelector('.ovm-edited').getAttribute('title'), 'Edited at 18:02', `${JSON.stringify(o)}: the edit in UTC`);
    }
} finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
// A [Tag] of a platform not listed: gone from a relayed line (no account, no guest id), kept on a name a person chose.
const tagOnly = one({ id: 44, username: '[RS] tagonly', message: 'tag only' });
assert.ok(!tagOnly.querySelector('.ovm-from'), 'a tag alone draws no badge');
assert.strictEqual(tagOnly.querySelector('.ovm-room-author').textContent, 'tagonly', 'a relayed line loses a tag no platform claims');
assert.strictEqual(one({ id: 45, username: '[RS] mine', user_id: 45, message: 'my name' }).querySelector('.ovm-room-author').textContent, '[RS] mine', 'an account\'s own name stays whole');
assert.strictEqual(one({ id: 46, display_name: '[AFK] guest', anon_id: 'anon-46', message: 'brb' }).querySelector('.ovm-room-author').textContent, '[AFK] guest', 'a guest\'s own name stays whole');
assert.strictEqual(one({ id: 47, username: '[Kick] kicker', user_id: 47, message: 'hi' }).querySelector('.ovm-from').getAttribute('data-from'), 'kick', 'a listed platform\'s tag is still its badge');
// Cards: three are drawn, counted after the ones that cannot be. The server sliced first ([bad, 1, 2, 3] → 2 cards), the
// chat's ov-linkcard.js render() draws 3; both draw 3 now.
window.OVLinkCard = linkcard;
const cardMsg = { id: 42, username: 'cards', user_id: 42, message: 'four links', embeds: [{ url: 'javascript:alert(1)', title: 'bad' }, ...[1, 2, 3, 4].map((n) => ({ url: `https://openvibe.today/${n}`, title: `Story ${n}` }))] };
const inPage = document.createElement('ol');
M.render(inPage, { messages: [cardMsg], ...TIME });
assert.strictEqual(inPage.querySelectorAll('.ovm-cards > .ovlc').length, 3, 'the chat draws three cards');
assert.deepStrictEqual([...one(cardMsg).querySelectorAll('.ovm-cards > .ovlc .ovlc-title')].map((a) => a.textContent), ['Story 1', 'Story 2', 'Story 3'], 'the server draws the same three');
delete window.OVLinkCard;
// Emotes handed over as a Map: an http picture (a reader's address to any host) was drawn; only https or same-site is.
const tracker = new Map([['px', { url: 'http://tracker.test/p.gif', title: 'px' }], ['ok', { url: 'https://openvibe.media/o/ok.png', title: 'ok' }]]);
for (const r of [listOne({ id: 43, username: 'em', user_id: 43, message: 'px ok' }, { emotes: tracker }), one({ id: 43, username: 'em', user_id: 43, message: 'px ok' }, { emotes: tracker })]) {
    assert.deepStrictEqual([...r.querySelectorAll('img.ovem')].map((i) => i.getAttribute('src')), ['https://openvibe.media/o/ok.png'], 'a Map\'s http picture is not drawn');
}
const pageMap = document.createElement('ol');
M.render(pageMap, { messages: [{ id: 43, username: 'em', user_id: 43, message: 'px ok' }], emotes: tracker, ...TIME });
assert.strictEqual(pageMap.querySelectorAll('img.ovem').length, 1, 'nor in the page');
// adopt(): a line whose id is not a plain token printed data-id="", a line without an id "undefined"; the first then took the
// actions of the message without an id (yours: edit and delete on someone else's words, and onAction got your message).
// A line that cannot be matched gets no actions.
const mixed = [{ id: 'a.1', username: 'bob', user_id: 5, message: 'bob\'s words' }, { username: 'me', user_id: 1, message: 'mine, still sending' }];
host.innerHTML = server.listHtml(mixed);
const mixedList = host.firstElementChild;
assert.deepStrictEqual([...mixedList.children].map((r) => r.getAttribute('data-id')), ['', ''], 'no id is printed as one');
const got = [];
M.adopt(mixedList, { messages: mixed, me: 1, actions: ['reply', 'edit', 'delete'], onAction: (a, m) => got.push(`${a}:${m.username}`) });
assert.deepStrictEqual([...mixedList.querySelectorAll('.ovm-act')].map((b) => b.dataset.action), [], 'an unmatched line offers nothing');
// adopt() with ids that disagree with the printed lines. 7 and "7" are one id: the last won, so the deleted line got the
// live message's reply, edit and delete (yours) and called back with the live message. Now an id two messages share
// names neither, a line printed as deleted offers nothing, and an adopt() again clears what the last one added.
const ACT = ['reply', 'edit', 'delete'];
const acts = (list) => [...list.children].map((r) => [...r.querySelectorAll(':scope > .ovm-actions > .ovm-act')].map((b) => b.dataset.action).join(','));
const twin = [{ id: 7, username: 'me', user_id: 1, message: 'gone', is_deleted: true }, { id: '7', username: 'me', user_id: 1, message: 'live' }];
host.innerHTML = server.listHtml(twin);
const twinList = host.firstElementChild;
assert.deepStrictEqual([...twinList.children].map((r) => [r.getAttribute('data-id'), r.classList.contains('is-deleted')]), [['7', true], ['7', false]]);
const twinGot = [];
M.adopt(twinList, { messages: twin, me: 1, actions: ACT, onAction: (a, m) => twinGot.push(`${a}:${m.message}`) });
assert.deepStrictEqual(acts(twinList), ['', ''], 'an id two messages share is matched to neither line');
// printed-twins: two live lines printed with one id (7 and "7" both print data-id="7"). adopt() with just the second
// message bound both lines to it: two clusters, and Delete on the first line called back with the second (yours) message.
// An id printed on two lines names neither, however many messages carry it; with one line left, that line is matched.
const printed = [{ id: 7, username: 'bob', user_id: 2, message: 'first' }, { id: '7', username: 'me', user_id: 1, message: 'second' }];
host.innerHTML = server.listHtml(printed);
const printedList = host.firstElementChild;
assert.deepStrictEqual([...printedList.children].map((r) => r.getAttribute('data-id')), ['7', '7'], 'both live lines print as 7');
const printedGot = [];
const printedAdopt = (msgs) => M.adopt(printedList, { messages: msgs, me: 1, actions: ACT, onAction: (a, m) => printedGot.push(`${a}:${m.message}`) });
printedAdopt(printed);
assert.deepStrictEqual(acts(printedList), ['', ''], 'printed twins, both messages: no actions');
printedAdopt([printed[1]]);
assert.deepStrictEqual(acts(printedList), ['', ''], 'printed twins, one message: still no actions while the printed id is ambiguous');
assert.strictEqual(printedList.querySelectorAll('.ovm-actions').length, 0, 'no cluster on either line');
assert.deepStrictEqual(printedGot, [], 'no callback with the wrong message');
printedList.firstElementChild.remove();
printedAdopt([printed[1]]);
assert.deepStrictEqual(acts(printedList), ['reply,edit,delete'], 'the first line gone: one cluster, on the second');
printedList.firstElementChild.querySelector('.ovm-act-delete').dispatchEvent(new window.Event('click', { bubbles: true }));
assert.deepStrictEqual(printedGot, ['delete:second'], 'and it calls back with its own message');
for (const [n, want] of [[1, 1], [2, 0], [3, 0]]) {
    host.innerHTML = server.listHtml(Array.from({ length: n }, (_, i) => ({ id: i % 2 ? '12' : 12, username: 'me', user_id: 1, message: `line ${i}` })));
    const l = host.firstElementChild;
    M.adopt(l, { messages: [{ id: 12, username: 'me', user_id: 1, message: 'line 0' }], me: 1, actions: ACT });
    assert.strictEqual(l.querySelectorAll('.ovm-actions').length, want, `${n} printed line(s) with id 12: ${want} cluster(s)`);
}
// An open line adopted again as someone else's with only "edit" offered: its buttons went, its open state stayed.
const bobs = [{ id: 13, username: 'bob', user_id: 5, message: 'bob\'s' }];
host.innerHTML = server.listHtml(bobs);
const bobList = host.firstElementChild;
M.adopt(bobList, { messages: bobs, me: 1, actions: ACT });
bobList.firstElementChild.classList.add('is-acting');
M.adopt(bobList, { messages: bobs, me: 1, actions: ['edit'] });
assert.deepStrictEqual(acts(bobList), [''], 'edit only, not yours: no buttons');
assert.ok(!bobList.firstElementChild.classList.contains('is-acting') && !bobList.firstElementChild.classList.contains('ovm-has-actions'), 'and no open state');
const tomb = [{ id: 8, username: 'me', user_id: 1, message: 'x', deleted_at: '2026-12-30 18:00:00' }];
host.innerHTML = server.listHtml(tomb);
const tombList = host.firstElementChild;
M.adopt(tombList, { messages: [{ id: 8, username: 'me', user_id: 1, message: 'x' }], me: 1, actions: ACT });
assert.deepStrictEqual(acts(tombList), [''], 'a line printed as deleted offers nothing, whatever the message says');
const again = [{ id: 9, username: 'me', user_id: 1, message: 'mine' }, { id: 10, username: 'bob', user_id: 5, message: 'bob\'s' }];
host.innerHTML = server.listHtml(again);
const againList = host.firstElementChild;
M.adopt(againList, { messages: again, me: 1, actions: ACT });
assert.deepStrictEqual(acts(againList), ['reply,edit,delete', 'reply'], 'first adopt: the actions');
againList.firstElementChild.classList.add('is-acting');
M.adopt(againList, { messages: [{ ...again[0], is_deleted: true }, again[1]], me: 1, actions: ACT });
assert.deepStrictEqual(acts(againList), ['', 'reply'], 'adopt again after a deletion: the deleted line\'s buttons go');
assert.ok(!againList.firstElementChild.classList.contains('ovm-has-actions') && !againList.firstElementChild.classList.contains('is-acting'), 'and its open state');
M.adopt(againList, { messages: again, me: 1, actions: ACT });
M.adopt(againList, { messages: [], me: 1, actions: ACT });
assert.deepStrictEqual(acts(againList), ['', ''], 'adopt again with no messages: no stale buttons');
M.adopt(againList, { messages: again, me: 1, actions: ACT });
M.adopt(againList, { messages: again, me: 1, actions: [] });
assert.deepStrictEqual(acts(againList), ['', ''], 'adopt again with no actions: none left');
assert.strictEqual(againList.querySelectorAll('.ovm-actions').length, 0, 'not even an empty cluster');
// roomRow() itself, a later line appended in a page (docs/message-row.md): it drew an empty .ovm-cards with
// ov-linkcard.js loaded, while render() and the server drew the card. It draws the same cards now; a deleted line none.
window.OVLinkCard = linkcard;
const later = M.roomRow(cardMsg, { ...TIME });
assert.deepStrictEqual([...later.querySelectorAll(':scope > .ovm-cards > .ovlc .ovlc-title')].map((a) => a.textContent), ['Story 1', 'Story 2', 'Story 3'], 'a line roomRow() draws has its cards');
const drawn = document.createElement('ol');
M.render(drawn, { messages: [cardMsg], ...TIME });
assert.strictEqual(later.outerHTML, drawn.firstElementChild.outerHTML, 'the same line render() draws, cards and all');
const cardsOf = (r) => [...r.querySelectorAll('.ovm-cards > .ovlc')].map((c) => [c.className, c.getAttribute('data-kind'), c.querySelector('.ovlc-title').getAttribute('href'), c.textContent]);
assert.deepStrictEqual(cardsOf(later), cardsOf(one(cardMsg)), 'and the server\'s cards');
assert.ok(!M.roomRow({ ...cardMsg, is_deleted: true }, { ...TIME }).querySelector('.ovm-cards'), 'a deleted line: no cards');
assert.ok(!M.roomRow({ ...cardMsg, embeds: [{ url: 'javascript:alert(1)', title: 'bad' }] }, { ...TIME }).querySelector('.ovm-cards'), 'no card to draw: no empty box');
delete window.OVLinkCard;
// The takeover in docs/message-row.md loads brands.js, so a line render() draws later wears the drawing the server's do.
const doc = require('fs').readFileSync(require('path').join(__dirname, '..', 'docs', 'message-row.md'), 'utf8');
assert.match(doc.split('## Taking it over in the page')[1], /`brands\.js`/, 'the takeover loads brands.js');

// 5. The CSS has every new part, in theme tokens.
const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'messages.css'), 'utf8');
for (const sel of ['.ovm-from', '.ovm-rank', '.ovm-bar', '.ovm-deleted', '.ovm-room .ovem', '.ovm-room .ovm-reply']) assert.ok(css.includes(`${sel} {`), `messages.css styles ${sel}`);
// 6. What a browser is sent (minified, brotli 11, as /shared serves it): before the row was shared, messages.js was 3 668
// bytes and messages.css 1 552; the row for the server adds about 1.8 KB together, under the 3 KB this was allowed.
const zlib = require('zlib'), { minifyFile } = require('../minify');
const sent = async (f) => zlib.brotliCompressSync(Buffer.from(String(await minifyFile(f, require('fs').readFileSync(require('path').join(__dirname, '..', f))))), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
// reassigned-handle: row 28 keeps the words it was written with, "@maple", and its ref's subject (A). A renames to cedar;
// with name reuse on, once maple's reservation runs out B takes maple. /@maple then opens B. The mention opens A's
// handle today, which items.js reads with what A wears (Network's equipped relay names every subject's current handle,
// public or private); with no such answer it stays words. Never B, never /u/<subject> (a 404 for a private profile).
async function reassignedHandle() {
    const A = 'usr_01JF0000000000000000000000', realFetch = global.fetch;
    let answer = null;
    const asked = [];
    global.fetch = async (url) => {
        asked.push(String(url));
        if (answer === 'down') throw new Error('offline');
        const subjects = decodeURIComponent(String(url).split('subjects=')[1] || '').split(',');
        return { ok: true, json: async () => ({ equipped: subjects.map((s) => ({ subject: s, slots: {}, ...(s === A && answer ? { username: answer } : {}) })) }) };
    };
    require('../items.js');
    const Items = window.OpenVibeItems;
    const mention = async (now) => {
        Items._cache.clear();
        answer = now;
        const box = document.createElement('div');
        box.innerHTML = server.rowHtml(messages[27], { emotes });
        await Items.decorate(box);
        const a = box.querySelector('.ovm-room-text a');
        assert.strictEqual(a.textContent, '@maple', 'the words stay as written');
        return a.getAttribute('href');
    };
    // Private A, never renamed: maple is still A's, /@maple is A's short profile (/u/<subject> would be a 404).
    assert.strictEqual(await mention('maple'), 'https://openvibe.network/@maple', 'unchanged private maple: A\'s /@maple');
    // A renamed to cedar, maple reserved (it would redirect to cedar) or already reassigned to B: A's current handle.
    assert.strictEqual(await mention('cedar'), 'https://openvibe.network/@cedar', 'renamed A: /@cedar, never /@maple (B)');
    assert.strictEqual(await mention('Cedar'), 'https://openvibe.network/@cedar', 'a handle is lower-cased');
    // Unresolved: no handle for A (banned, deleted, merged away), a failed read, a handle of another shape: words.
    for (const now of [null, 'down', 'x', 'ce/dar', '../maple']) assert.strictEqual(await mention(now), null, `unresolved (${now}): no address`);
    assert.ok(asked.every((u) => u.startsWith('https://openvibe.network/api/frame/items/equipped?subjects=' + A)), 'asked by subject, never by the written handle');
    global.fetch = realFetch;
}
// retained-mention: the row stays on the page. Row 28 is decorated while A is maple, and kept. A renames to cedar and,
// with name reuse on, B takes maple. A new row is drawn once the read has aged (+60 001 ms): both rows, the kept one
// too, point at A's cedar (or stay words), never the kept /@maple that now opens B; and a kept mention followed after
// its read has aged is read again first. Never by the written handle, never /u/<subject>.
async function retainedMention() {
    const A = 'usr_01JF0000000000000000000000', realFetch = global.fetch, realNow = Date.now;
    let answer = 'maple', now = 1_800_000_000_000;
    const asked = [], went = [];
    Date.now = () => now;
    global.fetch = async (url) => {
        asked.push(String(url));
        if (answer === 'down') throw new Error('offline');
        const subjects = decodeURIComponent(String(url).split('subjects=')[1] || '').split(',');
        return { ok: true, json: async () => ({ equipped: subjects.map((s) => ({ subject: s, slots: {}, ...(s === A && answer ? { username: answer } : {}) })) }) };
    };
    const realLocation = Object.getOwnPropertyDescriptor(window, 'location');
    Object.defineProperty(window, 'location', { configurable: true, value: { assign: (u) => went.push(u) } });
    const Items = window.OpenVibeItems;
    Items._cache.clear();
    const draw = () => {
        const box = document.createElement('div');
        box.innerHTML = server.rowHtml(messages[27], { emotes });
        document.body.appendChild(box);
        return box;
    };
    const href = (box) => box.querySelector('.ovm-room-text a').getAttribute('href');
    const follow = async (box, type = 'click') => {
        const e = new window.Event(type, { bubbles: true, cancelable: true });
        box.querySelector('.ovm-room-text a').dispatchEvent(e);
        await new Promise(setImmediate);   // the fake relay answers at once; this lets its promise chain finish
        return e.defaultPrevented;
    };
    try {
        const kept = draw();
        await Items.decorate(kept);
        assert.strictEqual(href(kept), 'https://openvibe.network/@maple', 'A is maple: /@maple');
        // Unchanged maple stays maple, with no new read while it is fresh.
        now += 1; const before = asked.length;
        await Items.decorate(kept);
        assert.strictEqual(href(kept), 'https://openvibe.network/@maple', 'unchanged maple → maple');
        assert.strictEqual(asked.length, before, 'a fresh read is not asked again');
        assert.strictEqual(await follow(kept), false, 'a fresh mention is followed as drawn');
        assert.deepStrictEqual(went, [], 'by the browser itself');

        // A → cedar, B takes maple; a new row at +60 001 ms. Decorating only the new row points the kept one too.
        answer = 'cedar'; now += 60_000;
        const fresh = draw();
        await Items.decorate(fresh);
        assert.strictEqual(href(fresh), 'https://openvibe.network/@cedar', 'new row: A\'s cedar');
        assert.strictEqual(href(kept), 'https://openvibe.network/@cedar', 'kept row: A\'s cedar too, never /@maple (B)');
        // And decorating both again (re-entry) keeps them on A.
        await Items.decorate(document.body);
        assert.deepStrictEqual([href(kept), href(fresh)], ['https://openvibe.network/@cedar', 'https://openvibe.network/@cedar'], 'both rows: A');
        assert.strictEqual(kept.querySelector('.ovm-room-text a').textContent, '@maple', 'the words stay as written');

        // Re-entry once A has no handle (banned, deleted, merged): the kept address is cleared, both rows are words.
        answer = null; now += 60_001;
        await Items.decorate(document.body);
        assert.deepStrictEqual([href(kept), href(fresh)], [null, null], 'unresolved: no address left on either row');

        // Before navigation: kept at /@cedar, the read ages, A is maple again... or anyone: it is read again first.
        answer = 'cedar'; now += 60_001;
        await Items.decorate(document.body);
        answer = 'Birch'; now += 60_001;
        assert.strictEqual(await follow(kept), true, 'an aged mention is not followed as drawn');
        assert.deepStrictEqual(went, ['https://openvibe.network/@birch'], 'it opens where A is now');
        assert.strictEqual(href(fresh), 'https://openvibe.network/@birch', 'and the other row of A is pointed too');
        // A middle click on an aged mention: read again, no window opened, the new address ready for the next press.
        answer = 'cedar'; now += 60_001;
        assert.strictEqual(await follow(kept, 'auxclick'), true, 'an aged middle click waits for the read');
        assert.strictEqual(href(kept), 'https://openvibe.network/@cedar', 'and gets A\'s current handle');
        assert.strictEqual(went.length, 1, 'nothing opened on its own');
        // Aged and unresolved (a failed read): no address, nowhere to go.
        answer = 'down'; now += 60_001;
        assert.strictEqual(await follow(kept), true, 'an aged mention with a failed read is not followed');
        assert.strictEqual(href(kept), null, 'its stale address is cleared');
        assert.strictEqual(went.length, 1, 'and it goes nowhere');

        // A mention a page drew with an address of its own is not ours: left alone.
        const own = document.createElement('a');
        own.setAttribute('data-ov-mention', A); own.setAttribute('href', '/people/a');
        document.body.appendChild(own);
        await Items.decorate(document.body);
        assert.strictEqual(own.getAttribute('href'), '/people/a', 'a page\'s own href is kept');
        own.remove();
        assert.ok(asked.every((u) => u.startsWith('https://openvibe.network/api/frame/items/equipped?subjects=' + A)), 'asked by subject, never by the written handle');
        kept.remove(); fresh.remove();
    } finally {
        global.fetch = realFetch; Date.now = realNow;
        if (realLocation) Object.defineProperty(window, 'location', realLocation); else delete window.location;
    }
}
(async () => {
    await reassignedHandle();
    await retainedMention();
    const js = await sent('messages.js'), styles = await sent('messages.css');
    assert.ok(js + styles <= 3668 + 1552 + 2 * 1024, `messages.js ${js} + messages.css ${styles} bytes sent: at most 2 KB more than before`);
    console.log('message-row: 30 lines, server HTML = browser HTML; names, ranks, badges, times, replies, cards, emotes, bars, deleted; hostile fields escaped; adopt() keeps every line; ' + `${js} + ${styles} bytes sent`);
})().catch((e) => { console.error(e); process.exit(1); });
