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
for (const [id, from] of [[9, 'twitch'], [10, 'kick'], [11, 'youtube'], [12, 'tiktok'], [13, 'x'], [14, 'facebook'], [15, 'discord'], [16, 'rs']]) {
    const badge = row(id).querySelector('.ovm-from');
    assert.strictEqual(badge && badge.getAttribute('data-from'), from, `line ${id}: the badge of ${from}`);
    assert.ok(badge.querySelector('svg') && /^From /.test(badge.getAttribute('aria-label')), `line ${id}: the brand's drawing, named`);
    assert.ok(!/^\[/.test(row(id).querySelector('.ovm-room-author').textContent), `line ${id}: the [Platform] tag is the badge, not the name`);
}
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
assert.strictEqual(row(28).querySelector('.ovm-room-text a').getAttribute('href'), 'https://openvibe.network/u/usr_01JF0000000000000000000000');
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
(async () => {
    const js = await sent('messages.js'), styles = await sent('messages.css');
    assert.ok(js + styles <= 3668 + 1552 + 2 * 1024, `messages.js ${js} + messages.css ${styles} bytes sent: at most 2 KB more than before`);
    console.log('message-row: 30 lines, server HTML = browser HTML; names, ranks, badges, times, replies, cards, emotes, bars, deleted; hostile fields escaped; adopt() keeps every line; ' + `${js} + ${styles} bytes sent`);
})().catch((e) => { console.error(e); process.exit(1); });
