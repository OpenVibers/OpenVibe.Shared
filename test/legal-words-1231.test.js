'use strict';
// The owner's 12-31 words. (1) Privacy: OpenVibe keeps the public chat of every RobotStreamer room it sees, connected or
// not, and says in the same sentence how to leave the log (openvibe.chat/logs/mine: your name, or your channel). (2) Money:
// payments stay closed, and the pages a person meets say so warmly: free while it is built, nobody charged, paying small
// and open when it comes; no date, no price, no pressure, no exclamation marks in a row.
//   node test/legal-words-1231.test.js
const assert = require('assert');
const legal = require('../legal');
const payments = require('../ov-payments-note');

const NETWORK = { id: 'network', service: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' };
const CHAT = { id: 'chat', service: 'chat', host: 'openvibe.chat', name: 'OpenVibe.Chat', profile: 'ugc' };
const LIVE = { id: 'live', service: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' };
const INFO = { id: 'fun', service: 'fun', host: 'openvibe.fun', name: 'OpenVibe.Fun', profile: 'info' };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const section = (kind, site, title) => {
    const s = legal.build(kind, site).sections.find(([t]) => t === title);
    assert.ok(s, `${site.host}/${kind} has "${title}"`);
    return s[1];
};

// (1) The chat log, on every profile: every RobotStreamer room, connected or not, and the way out in the same sentence.
const EVERY_ROOM = 'We keep the public chat of every RobotStreamer room we see, connected to OpenVibe or not; to leave the public log, go to';
for (const site of [NETWORK, CHAT, LIVE, INFO]) {
    const html = section('privacy', site, 'The chat log'), t = text(html);
    assert.ok(t.includes(EVERY_ROOM), `${site.host}: every RobotStreamer room is said to be logged`);
    assert.ok(/go to <a href="https:\/\/openvibe\.chat\/logs\/mine">[^<]+<\/a> with your name or your channel\./.test(html), `${site.host}: the way out, linked, for a name or a channel`);
    assert.ok(!/chat from other sites when a streamer connects them, like RobotStreamer/i.test(t), `${site.host}: the old claim is gone`);
    assert.ok(t.includes('Chat from other sites, like Kick or Twitch, is kept when a streamer connects them.'), `${site.host}: the relayed platforms keep their rule`);
    assert.strictEqual(legal.build('privacy', site).updated, '2026-12-31', `${site.host}: the privacy page carries the day of the new words`);
}
// No page names /logs/mine where it is not there; the RobotStreamer fact stays.
for (const site of [{ ...NETWORK, logsMine: false }, { ...LIVE, archive: 'soon' }]) {
    const t = text(section('privacy', site, 'The chat log'));
    assert.ok(t.includes('We keep the public chat of every RobotStreamer room we see, connected to OpenVibe or not.'), `${site.host}: the fact without the page`);
    assert.ok(!t.includes('/logs/mine'), `${site.host}: no page promised that is not there`);
}
// Chat's own archive section says the same, and no longer that RobotStreamer comes in only once a streamer connects it.
{
    const t = text(section('privacy', CHAT, 'The public chat archive'));
    assert.ok(t.includes('It also holds every public message in the RobotStreamer rooms OpenVibe sees, connected to OpenVibe or not,'), 'the archive section says every room');
    assert.ok(!/like RobotStreamer, Kick, Twitch or YouTube, once the streamer connects them/.test(t), 'the old archive claim is gone');
}

// (2) Money: one warm, honest text on Refunds and How it works, on every profile.
const FREE = 'Everything on OpenVibe is free to use while it is being built, and nobody is charged. When paying comes, it will be small and open.';
const calm = (s, where) => {
    assert.ok(!/!{2,}|!\s*!/.test(s), `${where}: no exclamation marks in a row`);
    assert.ok(!/\$\s?\d|\b\d+ (?:cents?|dollars?)\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December|20\d\d|next (?:week|month|year)|soon)\b/i.test(s), `${where}: no date or price promised`);
    assert.ok(!/\b(?:sorry|apolog|hurry|only \d+ left|act now|don.t miss|limited time)\b/i.test(s), `${where}: no apology, no pressure`);
};
for (const site of [NETWORK, CHAT, LIVE, INFO]) {
    const short = text(section('refunds', site, 'The short version'));
    assert.ok(short.startsWith(FREE + ' '), `${site.host}/refunds opens with the warm text`);
    assert.ok(!/Most of .* is free/.test(short), `${site.host}/refunds: no "most of it is free"`);
    const money = text(section('how-it-works', site, 'Money'));
    assert.ok(money.startsWith(FREE + ' '), `${site.host}/how-it-works: Money opens with the warm text`);
    calm(money, `${site.host}/how-it-works Money`);
    assert.ok(!/Some paid features use credits/.test(money), `${site.host}/how-it-works: no paid features offered while nothing can be bought`);
}
calm(FREE, 'the warm text');

// The payments note when nobody could ask Billing: nothing can be bought, and it says nobody is charged.
const unsure = payments.closed(null);
assert.strictEqual(unsure.title, 'We can’t check payments right now');
assert.strictEqual(unsure.message, 'Nothing can be bought until we can, so nobody is charged. Try again in a few minutes.');
calm(unsure.title + ' ' + unsure.message, 'the unsure note');
// The wallet's own words before the note is drawn are the same (ov-wallet.js PAY_WORDS), and checking says nobody is charged.
const wallet = require('fs').readFileSync(require('path').join(__dirname, '..', 'ov-wallet.js'), 'utf8');
assert.ok(wallet.includes(`unknown: { title: '${unsure.title}', message: '${unsure.message}' }`), 'the wallet says the same as the note');
assert.ok(wallet.includes("checking: { title: 'Checking payments', message: 'One moment. Nothing can be bought until we know, and nobody is charged.' }"), 'checking says nobody is charged');
assert.ok(!/Nothing is for sale/.test(wallet), 'no "for sale" words left in the wallet');

console.log('legal-words-1231: ok');
