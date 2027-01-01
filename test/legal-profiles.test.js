'use strict';
// legal.js — the public and service profiles (11-03): ten sites served no /terms, /privacy or /dmca because no profile
// told the truth about them ("info" says the site is not open yet; "tools" promises uploads deleted within the hour).
//   node test/legal-profiles.test.js
const assert = require('assert');
const legal = require('../legal');

const text = (kind, site) => legal.build(kind, site).sections.map(([h, html]) => `${h}\n${html}`).join('\n');

// public: open, read-only, no account; never "not open yet", never an account to delete, no counter-notice.
{
    const site = { host: 'openvibe.report', name: 'OpenVibe.Report', profile: 'public', what: 'The network\'s numbers open to everyone.' };
    const t = text('terms', site);
    assert.match(t, /What OpenVibe\.Report does\n<p>The network&#39;s numbers open to everyone\.<\/p>/);
    assert.match(t, /No account needed/);
    assert.doesNotMatch(t, /not open yet|delete your account|Your account\n/);
    const p = text('privacy', site);
    assert.match(p, /What you look up/);
    assert.doesNotMatch(p, /deleted automatically|Account data: until/);
    const d = text('dmca', site);
    assert.match(d, /does not host uploads from the public/);
    assert.doesNotMatch(d, /Counter-notice/);
}

// service: what it keeps, fetches and AI only when the site says so; its own processors named.
{
    const site = { host: 'openvibe.watch', name: 'OpenVibe.Watch', profile: 'service', what: 'Watch a page and get told when it changes.', makes: ['the watches you set', 'what each check found'], fetches: true };
    const t = text('terms', site);
    assert.match(t, /What you make here\n<p>OpenVibe\.Watch keeps what you make with it: the watches you set and what each check found/);
    assert.match(t, /Requests it makes for you/);
    assert.doesNotMatch(t, /AI models\n/, 'no AI unless the site says so');
    assert.match(t, /Your content and the licence you give us/);
    assert.doesNotMatch(t, /deleted automatically|not open yet/);
    const p = text('privacy', site);
    assert.match(p, /The watches you set and what each check found, linked to your account/);
    assert.match(p, /Addresses you give it/);
    assert.doesNotMatch(p, /What you send to AI models/);
    assert.match(text('dmca', site), /keeps what its users make for themselves/);
}
{
    const site = { host: 'ai.openvibe.services', name: 'OpenVibe AI', profile: 'service', ai: true, makes: ['your runs and their costs'], processors: ['your <own> list'] };
    assert.match(text('terms', site), /AI models\n<p>Some of what OpenVibe AI does sends what you give it to an AI model/);
    const p = text('privacy', site);
    assert.match(p, /What you send to AI models/);
    assert.match(p, /the AI providers whose models answer your requests/);
    assert.match(p, /your &lt;own&gt; list/, 'escaped');
    assert.doesNotMatch(p, /Addresses you give it/);
}

// The older profiles read as before.
{
    assert.match(text('terms', { host: 'x.openvibe.tools', name: 'X', profile: 'info' }), /This site is not open yet/);
    const toolsPrivacy = text('privacy', { host: 'openvibe.tools', name: 'OpenVibe.Tools', profile: 'tools' });
    assert.match(toolsPrivacy, /normally expire after one hour for visitors and 24 hours for signed-in users/);
    assert.match(toolsPrivacy, /referenced are kept until you remove the reference/);
    assert.match(toolsPrivacy, /retention hold or whose media deletion is still failing are kept longer and retried by the pruner/);
    const dmca = text('dmca', { host: 'openvibe.tools', name: 'OpenVibe.Tools', profile: 'tools' });
    assert.match(dmca, /normally expire after one hour for visitors and 24 hours for signed-in users/, 'the DMCA page gives the tools retention periods, not "within hours"');
    assert.match(dmca, /referenced are kept until you remove the reference/, 'the DMCA page carries the referenced retention exception');
    assert.doesNotMatch(dmca, /within hours/, 'the old vague wording is gone');
    assert.doesNotMatch(text('terms', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' }), /What you make here|No account needed/);
}

// Each page carries the day its words were written: terms, privacy and DMCA were rewritten for every profile on 12-23,
// then on 12-24 privacy's Server logs row got its number and the terms their "What's generally fine".
assert.strictEqual(legal.build('terms', { host: 'openvibe.report', name: 'R', profile: 'public' }).updated, '2026-12-24');
assert.match(legal.article('privacy', { host: 'openvibe.watch', name: 'W', profile: 'service' }), /<time datetime="2026-12-31">December 31, 2026<\/time>/);
assert.match(legal.article('terms', { host: 'openvibe.live', name: 'L', profile: 'streaming' }), /<time datetime="2026-12-24">December 24, 2026<\/time>/);
assert.strictEqual(legal.build('refunds', { host: 'openvibe.live', name: 'L', profile: 'streaming' }).updated, '2026-12-31', 'refunds keep their own day (12-31: payments closed, said warmly)');
assert.deepStrictEqual(legal.PROFILES, ['streaming', 'tools', 'ugc', 'games', 'hosting', 'account', 'info', 'public', 'service']);
for (const profile of legal.PROFILES) for (const kind of Object.keys(legal.TITLES)) assert.ok(legal.page(kind, { host: 'a.openvibe.network', name: 'A', profile, id: 'network' }).includes('</html>'));
// The page loads the shared scripts from the site's own /shared/, never another origin.
const html = legal.page('terms', { host: 'openvibe.zone', name: 'OpenVibe.Zone', profile: 'service', id: 'zone' });
assert.match(html, /<script src="\/shared\/navbar\.js" defer>/);
assert.doesNotMatch(html, /src="https:\/\/openvibe\.network\/shared\//);
// 11-28: the site's share card, from its own /shared/ (an SEO left-over: four sites' legal pages had no og:image).
assert.match(html, /<meta property="og:image" content="https:\/\/openvibe\.zone\/shared\/social\/zone\.jpg\?v=[0-9a-f]+">/);
assert.doesNotMatch(legal.page('terms', { host: 'x.example', name: 'X', profile: 'service', id: 'no-such-site' }), /og:image/, 'a site with no card: none');
// The public chat archive (plan-public-chat-1218 piece 5): Chat describes it in full,
// Network links to it, and no other site claims an archive it does not have.
{
    const chat = { id: 'chat', host: 'openvibe.chat', name: 'OpenVibe.Chat', profile: 'ugc' };
    const p = text('privacy', chat);
    assert.match(p, /The public chat archive\n/, 'chat privacy carries the archive section');
    assert.match(p, /Anyone can read and search it/, 'the archive is open since 2026-12-23');
    assert.doesNotMatch(p, /At launch|is preparing/, 'no launch wording is left');
    assert.match(p, /every public message in the RobotStreamer rooms OpenVibe sees, connected to OpenVibe or not, and what people say in public chats on a streamer’s other platforms, like Kick, Twitch or YouTube, once the streamer connects them: every message, also from people who are hidden or banned on OpenVibe/, 'the relayed log is stated, and that a ban does not take anybody out of it');
    assert.match(p, /makes eligible archive pages available to search engines/, 'first-party discoverability, not promised indexing');
    assert.match(p, /Global chat uses the name stored with the message when available; room messages use the account’s current display name when available/, 'name source depends on the archive surface');
    assert.doesNotMatch(p, /search engines will index|renaming your account renames your archived messages/, 'no indexing or historic rename guarantee');
    assert.match(p, /individual message link returns Not Found \(404\); the day page remains available without the message/, 'only the individual message link becomes unavailable');
    assert.doesNotMatch(p, /and stream chat/, 'stream chat is not claimed (excluded until Live confirms publicity)');
    assert.match(p, /Chat typed in a stream’s own channel on OpenVibe is not included until Live can confirm/, 'the stream-chat exclusion is stated');
    assert.match(p, /If a room becomes public, earlier messages can be included; if it becomes private, its messages no longer appear/, 'visibility is checked now, not when each message was sent');
    assert.match(p, /Cached sitemap entries and results on other search engines may take longer to update/, 'sitemap and search-engine lag are distinct from first-party removal');
    assert.doesNotMatch(p, /Sitemaps refresh hourly|search result may point at a removed message briefly/, 'no fixed external refresh window');
    assert.match(p, /Turning it off removes your messages from OpenVibe’s archive pages and built-in search/, 'the control only governs our own archive');
    assert.match(p, /href="https:\/\/openvibe\.help\/"/, 'guests and relayed viewers still have the support route');
    assert.doesNotMatch(p, /We check the proof and remove/, 'no unbuilt proof workflow is promised');
    assert.match(p, /direct messages and group messages, private rooms and private servers/, 'what is never included is named');
    assert.match(p, /Deleted, filtered and self-expiring messages never appear/, 'removed stays removed');
    assert.match(p, /Show my public chat messages in the public archive/, 'the switch is named');
    assert.match(p, /Relayed viewers and anons/, 'the removal path for people without an account is stated');
    assert.strictEqual(legal.build('privacy', chat).updated, '2026-12-31', 'the date moves with the new words');
    const net = { id: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' };
    // 12-23: Network's brief link gave way to the chat log every site carries, in the same state as Chat's own page.
    const pn = text('privacy', net);
    assert.doesNotMatch(pn, /Public chat, archived by OpenVibe\.Chat\n/, 'no second, shorter archive section on Network');
    assert.match(pn, /The chat log\n/, 'network privacy carries the chat log');
    assert.match(pn, /Every line has its own link, you can search it/, 'Network says the log is open too');
    assert.doesNotMatch(pn, /indexed by search engines|at once/, 'neither external indexing nor timing is guaranteed');
    assert.strictEqual(legal.build('privacy', net).updated, '2026-12-31', 'network date moves too');
    const live = { id: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' };
    assert.doesNotMatch(text('privacy', live), /The public chat archive|Show my public chat messages/, 'other sites claim no chat archive');
    assert.strictEqual(legal.build('privacy', live).updated, '2026-12-31', 'one date for the one text');
}
console.log('legal profiles: all checks passed');
