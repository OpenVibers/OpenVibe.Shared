'use strict';
// OpenVibe.Live is about to serve the shared Terms, Privacy and DMCA (Live#1892). Its own pages said a few more true
// things, items 1 to 8 and 10 of that list; each was checked against the code and comes here, once, only on the pages
// where it is true. What the code does not do stays out: the strike table, "agent registration in progress", and a
// daily budget that pictures are sent within (Live's cap is optional, and its backlog job also reads private recordings).
//   node test/legal-live-carried-rest.test.js
const assert = require('assert');
const legal = require('../legal');

const words = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:])/g, '$1').trim();
const siteOf = (profile) => profile === 'streaming'
    ? { id: 'live', service: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile }
    : { id: 'x', service: 'x', host: 'x.openvibe.network', name: 'OpenVibe.X', profile };
const served = (site, path) => {
    let body = null;
    legal.handler(site)({ path }, { set() {}, send: (b) => { body = String(b); } }, () => { throw new Error(`${path} fell through`); });
    return body;
};
const count = (text, s) => text.split(s).length - 1;

// [document, sentence, the profiles it is true for]
const ALL = legal.PROFILES;
const USER_CONTENT = ['streaming', 'ugc', 'hosting', 'games', 'service'];
const CARRIED = [
    // (1) AI data follows the content.
    ['privacy', 'A recording’s or clip’s transcript, with its timestamps, and its AI overview follow the visibility you chose for it: a private recording has a private transcript and overview.', ['streaming']],
    ['privacy', 'Deleting a recording or clip on OpenVibe.Live deletes its transcript and overview too, and a deleted paste’s AI summary goes with it.', ['streaming']],
    // (2) public, unlisted, private per item; a live stream, and an unlisted slot (Live #1884).
    ['privacy', 'Each recording, clip and paste can be public (anyone can find it), unlisted (only people with the link) or private (only you and our moderators; a clip also shows to the streamer it came from).', ['streaming']],
    ['privacy', 'A live stream is public while it is live, unless you make it unlisted in the studio: then only people with its address can watch, and our AI does not describe, transcribe or clip it.', ['streaming']],
    // (3) the AI's notes about you, beside the other AI switches (every site: the switch is the account's, in Chat).
    ['privacy', 'The AI’s notes about you: “Your AI notes” in Chat settings, public, only you, or off, which deletes them.', ALL],
    // (5) object storage, holds, and records tied to a child abuse report.
    ['privacy', 'Deleting a recording or clip also deletes its copies in object storage (Backblaze B2 and Cloudflare R2), and a delete that fails is tried again; short-lived caches and backups expire on their own. Something under a hold, such as a copyright notice or evidence in a report, is kept until the hold ends.', ['streaming']],
    ['privacy', 'Records the law makes us keep, such as payment records and records tied to a report of child sexual abuse, are kept as the law asks.', ALL],
    // (6) imminent harm.
    ['privacy', 'We disclose information when the law requires it, or when it is needed to protect somebody from imminent harm, and we tell the person affected when we are allowed to.', ALL],
    // (7) no selling, no licensing to other companies, said so it fits "open for search, AI answers and AI training".
    ['terms', 'We don’t sell your content, and we don’t license it to other companies. What is public is open to everyone alike, as the next section says; the open dataset and apps that use your content get it only if you turn them on, in Your data choices.', USER_CONTENT],
    // (8) "Found a problem? Tell us first": the on-the-record posts.
    ['terms', 'We don’t publish private messages, addresses or people’s legal names, and we correct a post if it’s wrong. Here’s what that looks like.', ALL],
    // (10) one notice for a recording or clip on every site.
    ['dmca', 'Recordings and clips are kept by OpenVibe.Media, whichever OpenVibe site shows them, and this address takes notices for every OpenVibe site: one notice about a recording or clip takes it down everywhere it shows.', ['streaming']],
];

for (const profile of ALL) {
    const site = siteOf(profile);
    const pages = { terms: served(site, '/terms'), privacy: served(site, '/privacy'), dmca: served(site, '/dmca') };
    const text = Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, words(v)]));
    for (const [kind, sentence, where] of CARRIED) {
        const n = count(text[kind], sentence);
        assert.strictEqual(n, where.includes(profile) ? 1 : 0, `${profile} /${kind}: "${sentence.slice(0, 60)}…" ${where.includes(profile) ? 'once' : 'not at all'} (found ${n})`);
    }
    // The links go where the words say.
    assert.strictEqual(count(pages.terms, '<a href="https://openvibe.network/how-it-works#on-the-record">Here’s what that looks like</a>.'), 1, `${profile}: the on-the-record link`);
    assert.strictEqual(count(pages.privacy, '“Your AI notes” in <a href="https://openvibe.chat/settings">Chat settings</a>'), 1, `${profile}: the AI notes switch is linked`);
    // The switch sits with the other AI switches, before what you make public.
    const ai = legal.build('privacy', site).sections.find(([h]) => h === 'AI')[1];
    assert.ok(ai.indexOf('Your AI notes') > ai.indexOf('Your public chat lines') && ai.indexOf('Your AI notes') < ai.indexOf('What you make public'), `${profile}: AI notes beside the other switches`);
    // Not carried over: no code ever kept strikes, and the agent registration is not done.
    assert.ok(!/strike/i.test(text.dmca), `${profile}: no strike table`);
    assert.ok(!/registration in progress|in the process of completing/i.test(text.dmca), `${profile}: no "agent registration in progress"`);
    assert.ok(text.dmca.includes('Accounts that receive repeated valid notices lose the ability to post'), `${profile}: the shared sentence on repeated notices stays`);
    // Not true, so not said: no daily budget for pictures, and no "files of every site" in Media.
    assert.ok(!/daily budget|within a (strict )?daily/i.test(text.privacy), `${profile}: no picture budget is promised`);
    assert.ok(!/files of every OpenVibe site|clips and files are kept by OpenVibe\.Media/i.test(text.dmca), `${profile}: Media is not said to hold every site's files`);
    // An unconditional "deleting … deletes its AI data" is not true: a delete on openvibe.video leaves Live's rows.
    assert.ok(!/Deleting a recording or clip deletes its/.test(text.privacy), `${profile}: the deletion promise names where it holds`);
    assert.ok(!/<p>\s*<\/p>|<li>\s*<\/li>/.test(pages.privacy + pages.terms + pages.dmca), `${profile}: no empty paragraph or item`);
    // Date and change history as for the earlier 12-24 changes.
    for (const kind of ['terms', 'dmca']) assert.strictEqual(legal.build(kind, site).updated, '2026-12-24', `${profile}/${kind} is dated 2026-12-24`);
    assert.strictEqual(legal.build('privacy', site).updated, '2026-12-31', `${profile}/privacy is dated 2026-12-31, the chat log's new words`);
    assert.ok(text.terms.includes('From OpenVibe.Live’s own terms: where you post or stream, we don’t sell your content or license it to other companies; and on every site, a link to the replies we have published.'), `${profile}: the change history says it`);
}

// The anchor the terms link to is there on How OpenVibe works.
assert.ok(legal.article('how-it-works', siteOf('account')).includes('id="on-the-record"'), 'How OpenVibe works has #on-the-record');
// The no-selling line comes right before "What is public here", so "the next section" is that one.
for (const profile of USER_CONTENT) {
    const heads = legal.build('terms', siteOf(profile)).sections.map(([h]) => h);
    assert.strictEqual(heads.indexOf('What is public here'), heads.indexOf('Your content and the licence you give us') + 1, `${profile}: "the next section" is What is public here`);
}
console.log('legal-live-carried-rest: ok');
