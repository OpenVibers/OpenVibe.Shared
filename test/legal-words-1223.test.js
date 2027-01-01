'use strict';
// The words the owner approved on 12-23, one text for every site: each sentence is on the served /terms or /privacy of
// sites with different profiles (Network: account, Chat: ugc, Live: streaming, a placeholder: info), and the facts
// beside them follow the code (the retention table, the account links, the contact address, the chat log's state).
//   node test/legal-words-1223.test.js
const assert = require('assert');
const legal = require('../legal');

const NETWORK = { id: 'network', service: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' };
const CHAT = { id: 'chat', service: 'chat', host: 'openvibe.chat', name: 'OpenVibe.Chat', profile: 'ugc' };
const LIVE = { id: 'live', service: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' };
const INFO = { id: 'fun', service: 'fun', host: 'openvibe.fun', name: 'OpenVibe.Fun', profile: 'info' };

/** The page a site's handler serves at a path, as a reader sees it: tags out, entities and spaces folded. */
function served(site, path) {
    let body = null, type = null;
    legal.handler(site)({ path }, { set: (k, v) => { if (/content-type/i.test(k)) type = v; }, send: (b) => { body = String(b); } }, () => { throw new Error(`${path} fell through`); });
    assert.ok(body && /text\/html/.test(type), `${site.host}${path} answers a page`);
    const main = body.slice(body.indexOf('<main>'), body.indexOf('</main>'));
    return { html: main, text: main.replace(/<\/?(?:a|b|code|time|em|i|span)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ') };
}
const has = (page, sentence, where) => assert.ok(page.text.includes(sentence), `${where} says: ${sentence}`);
const onTwo = (kind, sites, sentences) => {
    const profiles = new Set(sites.map((s) => s.profile));
    assert.ok(profiles.size >= 2, 'two different profiles');
    for (const site of sites) { const page = served(site, `/${kind}`); for (const s of sentences) has(page, s, `${site.host}/${kind}`); }
};

// TERMS: "Found a problem? Tell us first", the private-details rule, and the further lines, on every profile.
const TERMS = [
    'Found a problem? Tell us first',
    'OpenVibe is built in public and it isn’t finished. If something’s wrong, unsafe or untrue, tell us and we’ll fix it. You don’t need to be nice about it.',
    'A ticket on OpenVibe.Help, no account needed. This is the best way.',
    'An unlisted paste on OpenVibe.Community, as an anon if you like. Good for logs, screenshots and long reports.',
    'A message in OpenVibe.Chat, to us or in the room.',
    'Your own agent can write it up and send it.',
    'For a security problem, please give us a fair chance to fix it before you publish it. If you want credit, you get credit. We don’t go after anybody for reporting something in good faith.',
    'You can also criticize us in public, as loud as you like. We answer in public too. When somebody makes claims about OpenVibe in public chats or on public streams, we may publish a reply that quotes them, links to the original lines, and shows the code next to it. We don’t publish private messages, addresses or people’s legal names, and we correct a post if it’s wrong.',
    'Don’t put out other people’s private details: real names they don’t use here, addresses, workplaces, family. We cover them, and we may ban the account that did it. This goes for chat, posts, clips and streams.',
    'What is public here is open for search, AI answers and AI training, on by default',
    'OpenVibe’s own use of your content for AI training is off until you turn it on, in Your data choices',
    'You can export your data any time, on your account page.',
    'we tell you at least 30 days before, so you can take it with you.',
    'AI characters are labelled as AI wherever they chat, post or stream.',
    'A ban a streamer gives in their own channel or chat is the streamer’s: they decide it, not OpenVibe.',
    'December 23, 2026: One text for every site.',
    'Turn off “Use my public posts for AI training” in your account. Your pages stay public and searchable, and they tell AI companies not to train on them. We can’t undo a copy somebody already made.',
];
onTwo('terms', [NETWORK, CHAT, LIVE, INFO], TERMS);
// What's generally fine (12-24): OpenVibe.Live's own list and note, word for word, wherever people post or stream; a preview
// page or a site without posts does not talk about bans for saying something.
const FINE = [
    'What’s generally fine',
    'Adult content between consenting adults (keep it legal)',
    'Profanity, crude humor, offensive jokes, and generally unfiltered internet culture',
    'Political speech, satire, criticism, parody',
    'Weird streams, niche content, unconventional creators',
    'Being controversial, having opinions people disagree with, making things that mainstream platforms won’t host',
    'It means we’re not going to ban you for saying something edgy or hosting content that corporate platforms won’t touch. We’re not Twitch. We don’t operate on arbitrary corporate rules.',
];
onTwo('terms', [NETWORK, CHAT, LIVE], FINE);
assert.ok(!legal.build('terms', INFO).sections.some(([h]) => h === 'What’s generally fine'), 'a preview page has nothing to post');
for (const site of [NETWORK, CHAT, LIVE]) {
    const heads = legal.build('terms', site).sections.map(([h]) => h);
    assert.strictEqual(heads.indexOf('What’s generally fine'), heads.indexOf('Rules for everyone') + 1, 'right after the rules');
}
// Your own API keys: wherever there is an account to hold them.
onTwo('terms', [NETWORK, CHAT, LIVE], ['Your own API keys (for example for an AI provider) are used only for your requests, and are never a password.']);
{
    const t = served(LIVE, '/terms');
    assert.ok(!/harass/i.test(t.text.replace(/harassing other players/g, '')), 'no harassment rule was added (the owner decided)');
    assert.ok(!t.text.includes('publishing private information to harm someone'), 'the old, narrower private-information rule is gone');
    assert.ok(/<a href="https:\/\/openvibe\.network\/my#data">Your data choices<\/a>/.test(t.html), 'the AI-training consent is linked');
    assert.ok(/<a href="\/privacy#chat-log">/.test(t.html), 'the chat log opt-out is named and linked');
    assert.ok(t.html.indexOf('id="s') > 0 && /Change history<\/h2>/.test(t.html), 'the terms carry a change history');
}

// TERMS: questions and reports go to the contact address; only copyright notices go to the DMCA mailbox.
assert.ok(!served(NETWORK, '/terms').html.includes('dmca@openvibe.live'), 'the terms send nobody with a question to the copyright mailbox');
assert.ok(served(NETWORK, '/dmca').html.includes('dmca@openvibe.live'), 'copyright notices keep their own mailbox');

// PRIVACY: the chat log, with the self-serve page, open since 2026-12-23.
const LOG = [
    'The chat log',
    // 12-31: every RobotStreamer room is logged, connected or not, and /logs/mine takes out a name or a channel (legal-words-1231).
    'Public chat is public here, and we keep it. We keep the public chat of every RobotStreamer room we see, connected to OpenVibe or not; to leave the public log, go to OpenVibe.Chat/logs/mine with your name or your channel. Chat from other sites, like Kick or Twitch, is kept when a streamer connects them. Every line has its own link, you can search it, and search engines and AI may read it.',
    'We keep the name you typed under, the message, the time and the room. We don’t show IP addresses, and private messages are never in it.',
    // link-names.js shows a link as its site's name: the address reads OpenVibe.Chat/logs/mine, the link goes to https://openvibe.chat/logs/mine.
    'Want something gone? Prove the name is yours with a code in chat at OpenVibe.Chat/logs/mine and take out your lines yourself. With an account, you can also switch the log off for your own name in Chat settings. For anything else press “Request removal” on the line; no account needed, a person reads it.',
    'We don’t change what people wrote. Private details, like somebody’s real name or home, get a black bar.',
];
const open = (s) => s; // the default since 2026-12-23
const soon = (s) => ({ ...s, archive: 'soon' });
onTwo('privacy', [open(NETWORK), open(CHAT), open(LIVE)], LOG);
for (const site of [open(NETWORK), open(LIVE)]) assert.ok(served(site, '/privacy').html.includes('<a href="https://openvibe.chat/logs/mine">'), `${site.host}: the self-serve page is linked`);
// A site that says /logs/mine is not there, or that the log opens soon: no page sends anybody to it; before the archive opens, nothing is promised.
for (const site of [soon(NETWORK), soon(CHAT), soon(LIVE), { ...CHAT, logsMine: false }]) {
    const p = served(site, '/privacy');
    assert.ok(!p.text.includes('/logs/mine'), `${site.host}: no self-serve page promised before it exists`);
    has(p, 'Public chat is public here, and we keep it.', site.host);
    has(p, 'Private details, like somebody’s real name or home, get a black bar.', site.host);
}
assert.ok(!served(soon(NETWORK), '/privacy').text.includes('Every line has its own link'), 'no live log promised before the archive opens');
assert.ok(!served(soon(NETWORK), '/privacy').text.includes('Request removal'), 'no removal form promised before the archive opens');
has(served({ ...NETWORK, logsMine: false }, '/privacy'), 'For anything else press “Request removal” on the line; no account needed, a person reads it.', 'network, live');

// PRIVACY: AI on by default, with the real switches; one keep table; deletion and questions where they really go.
onTwo('privacy', [NETWORK, LIVE, INFO], [
    'AI is on by default. Switch it off here:',
    'What you ask OpenVibe AI: “Keep what I ask AI” in AI & Data.',
    'How long we keep things What How long Public chat Forever.',
    'IP addresses Forever: that is how a ban stays a ban. Never public.',
    'Your posts, streams and uploads Until you delete them or your account',
    'Page views 30 days, then only daily totals.',
    'Server logs Web server logs: about 15 days (the current day’s file and 14 daily archives), then deleted.',
    'it goes 30 days after you ask.',
]);
for (const site of [NETWORK, LIVE, CHAT]) {
    const p = served(site, '/privacy');
    assert.ok(/<a href="https:\/\/openvibe\.network\/my#data">AI &amp; Data<\/a>/.test(p.html), `${site.host}: the AI switch is a real link`);
    assert.ok(/<a href="https:\/\/openvibe\.chat\/settings">Chat settings<\/a>/.test(p.html), `${site.host}: the chat switch is a real link`);
    assert.ok(/<a href="https:\/\/openvibe\.network\/my#delete">your account page<\/a>/.test(p.html), `${site.host}: delete your account yourself`);
    assert.ok(/<a href="https:\/\/openvibe\.network\/my#accounts">your account page<\/a>/.test(p.html), `${site.host}: download your data yourself`);
    assert.ok(/<div class="ov-legal-keep"><table>/.test(p.html) && !/Request logs and raw usage events/.test(p.text), `${site.host}: one table, not the old list`);
    assert.ok(!/optional/i.test(p.text), `${site.host}: AI is not called optional`);
    assert.ok(!/reach out|or ask us to do it/i.test(p.text), `${site.host}: no "reach out" for what a person can do themselves`);
    assert.ok(!p.text.includes(legal.CONTACT), `${site.host}: privacy questions do not go to the DMCA mailbox`);
    has(p, `Questions and requests: ${legal.CONTACT_EMAIL}.`, site.host);
}
assert.ok(!served(open(NETWORK), '/privacy').text.includes('Public chat, archived by OpenVibe.Chat'), 'the chat log replaces Network\'s short link');

// DMCA: a closed account can be looked at again; one date on the three rewritten documents.
for (const site of [NETWORK, LIVE]) {
    const d = served(site, '/dmca');
    has(d, 'A closed account can be looked at again: write to the same address and a person reviews it.', site.host);
    assert.ok(!/no appeal/i.test(d.text), 'no "no appeal"');
    for (const [kind, day] of [['terms', '2026-12-24'], ['privacy', '2026-12-31'], ['dmca', '2026-12-24']]) assert.strictEqual(legal.build(kind, site).updated, day, `${site.host}/${kind} is dated ${day}`);
}
// The table wraps at 390 px instead of scrolling sideways, with theme tokens only.
assert.ok(/\.ov-legal-keep table\{width:100%;border-collapse:collapse;table-layout:fixed/.test(legal.CSS) && /\.ov-legal-keep th,\.ov-legal-keep td\{[^}]*overflow-wrap:anywhere/.test(legal.CSS), 'the table fits a phone');
{
    const rules = legal.CSS.split('\n').filter((l) => l.includes('.ov-legal-keep')).join('').replace(/var\(--[a-z-]+,[^)]*\)/g, 'var()');
    assert.ok(rules.length > 0 && !/#[0-9a-f]{3,8}\b|rgba?\(/i.test(rules), 'colours only through theme tokens');
}
console.log('legal words 12-23: all checks passed');
