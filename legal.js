'use strict';
// ═══════════════════════════════════════════════════════════════
// openvibe-shared/legal — Terms, Privacy, DMCA, Refunds and Contact for every OpenVibe site.
//
// Each domain answers for itself: /terms, /privacy, /dmca, /refunds and /contact live on the site's own apex and say
// what THAT site does. One template per document, with clauses switched by the site's profile:
//   streaming  live video, chat, payments      tools    files processed, then deleted
//   ugc        posts, pastes, comments          games    accounts and game state
//   hosting    stored user media                account  the identity provider
//   info       a placeholder site, not open yet
//   public     an open, read-only site: public information, no account needed (search, reports, domain prices)
//   service    a personal tool or API: what you make is kept with your account (AI runs, events, watches, designs)
//
// public and service sites say what they do and keep in their own words (handler options, all optional):
//   what       one sentence, what the site does (its manifest's site.what)
//   makes      what it keeps for you, a list: ['the watches you set and their history', …]
//   fetches    true when it fetches addresses people give it (pages, feeds, webhooks)
//   ai         true when it sends what people give it to AI models
//   processors extra third parties, a list: ['the streaming platforms you send to']
//
// Every site's privacy page carries the chat log, open since 2026-12-23 (both on by default):
//   archive    OpenVibe.Chat's /logs pages are open to everyone; 'soon' turns the words into a launch promise again
//   logsMine   openvibe.chat/logs/mine (prove a relayed name, take out its lines); false when it is not there, and it is not named
//
//   const legal = require('openvibe-shared/legal');
//   app.get(legal.PATHS, legal.handler({ host: 'openvibe.tools', name: 'OpenVibe.Tools', profile: 'tools' }));
//   legal.page('privacy', site) → complete HTML document (static generators use this)
//
// Plain language on purpose. These are templates maintained by the project, not legal advice;
// the owner reviews them before relying on them. Facts stated here (what is stored, for how
// long) must match the code — change both together.
// ═══════════════════════════════════════════════════════════════
const UPDATED = '2026-09-18';
const UPDATED_TEXT = 'September 18, 2026';
// A profile written later carries the day it was written, so its pages never claim an older date (11-03).
const PROFILE_UPDATED = { public: ['2026-11-03', 'November 3, 2026'], service: ['2026-11-03', 'November 3, 2026'] };
const updatedOf = (profile, kind) => KIND_UPDATED[kind] || PROFILE_UPDATED[profile] || [UPDATED, UPDATED_TEXT];
const CONTACT = 'dmca@openvibe.live';
// 12-13: and /stats, every site's own page of the network's open numbers (./open-stats.js: one renderer, Network's numbers).
const PATHS = ['/terms', '/privacy', '/dmca', '/refunds', '/contact', '/how-it-works', '/stats'];
// 4.425.0: every path has its title and its document. 4.424.0 added /stats to PATHS with neither, so a site that lists
// PATHS with TITLES and article() (Tips' llms-full.txt) answered 500. /stats is served live by open-stats (handler below);
// its document is the words around those numbers, for a site's twins and full-text maps.
const TITLES = { terms: 'Terms of Service', privacy: 'Privacy Policy', dmca: 'DMCA & Copyright', refunds: 'Refund Policy', contact: 'Contact', 'how-it-works': 'How OpenVibe works', stats: 'Open numbers' };
// The one inbox for people, businesses and payment processors (12-05). The location is public at city level only.
const CONTACT_EMAIL = 'Contact@OpenVibe.Network';
const LOCATION = 'Arlington, Washington, United States';
// Refunds and Contact were written on this day; the older documents keep their own dates.
// 12-23 (the owner approved the words): terms, privacy and DMCA are one text for every site again, so one date for all three.
const WORDS_1223 = ['2026-12-23', 'December 23, 2026'];
// 12-24: the privacy table's Server logs row got its number after the 12-23 words were released (v4.504.0), so privacy
// carries its own date: a reader, or two sites on two releases, can tell the texts apart (now WORDS_1231, below).
const TERMS_1224 = ['2026-12-24', 'December 24, 2026'];   // what's generally fine, the AI training switch; no selling, on the record
// 12-24: the DMCA says where recordings and clips are kept, carried over from OpenVibe.Live's own page.
const DMCA_1224 = ['2026-12-24', 'December 24, 2026'];
// 12-31 (the owner): privacy says every RobotStreamer room is logged; refunds and How it works say payments are closed, warmly.
const WORDS_1231 = ['2026-12-31', 'December 31, 2026'];
const KIND_UPDATED = { terms: TERMS_1224, privacy: WORDS_1231, dmca: DMCA_1224, refunds: WORDS_1231, contact: ['2026-12-05', 'December 5, 2026'], 'how-it-works': WORDS_1231, stats: ['2026-12-13', 'December 13, 2026'] };

// Network's account hub (public/my.html): #accounts has Download your data and Delete your account, #data the AI & Data
// switches (Keep what I ask AI; Your data choices, where AI training and the open dataset are off until turned on).
const MY_ACCOUNT = 'https://openvibe.network/my#accounts';
const MY_DELETE = 'https://openvibe.network/my#delete';
const MY_DATA = 'https://openvibe.network/my#data';
const CHAT_SETTINGS = 'https://openvibe.chat/settings';
// How OpenVibe works, the "Our toughest reader" card (howItWorks below, its own anchor): Live's terms linked it here.
const HOW_ON_RECORD = 'https://openvibe.network/how-it-works#on-the-record';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (site, ...profiles) => profiles.includes(site.profile);
const userContent = (site) => has(site, 'streaming', 'ugc', 'hosting', 'games', 'service');
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x)).filter(Boolean);
const joinAnd = (xs) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

// Clause helpers. Every statement of fact below is backed by code in one of the repositories:
// retention windows (OpenVibe.Tools apps/*/server/config.js), cookies (server/auth/*), the anonymous
// page-view count (Network server/frame), cross-site history (Network server/history), display and
// theme preferences (theme-loader.js), AI site copy (Live server/internal/routes.js).
const P = (...t) => t.map(x => `<p>${x}</p>`).join('');
const UL = (items) => `<ul>${items.filter(Boolean).map(i => `<li>${i}</li>`).join('')}</ul>`;

/** The terms' change history, newest first: one dated line per change of the words. */
const TERMS_HISTORY = [
    ['December 24, 2026', 'New: “What’s generally fine”, the list OpenVibe.Live always had, now on every site where people post or stream, and the account switch that keeps your public pages out of AI training. From OpenVibe.Live’s own terms: where you post or stream, we don’t sell your content or license it to other companies; and on every site, a link to the replies we have published.'],
    ['December 23, 2026', 'One text for every site. New: "Found a problem? Tell us first", what is public here (search, AI answers and AI training, and how to keep something out), no putting out other people’s private details, export any time and 30 days’ notice if we ever close, your own API keys, labelled AI characters, and a streamer’s ban being the streamer’s.'],
];

function terms(site) {
    const n = esc(site.name), host = esc(site.host);
    const S = [];
    S.push(['The short version', P(`${n} is part of OpenVibe, an open source, community-run network. Use it for lawful things, be decent to other people, and do not try to break it. Most of it works without an account. We can remove content or accounts that break these terms. The service is provided as it is, without warranties.`,
        `These terms cover ${host}, its subdomains, and any other domain that serves the same service. Other OpenVibe sites have their own terms, written for what those sites do.`)]);
    S.push(['Who can use it', P(`You must be at least 13 years old, or the minimum age of digital consent where you live. If you are under 18, a parent or guardian must agree to these terms for you. You may not use ${n} if you were banned from the network, or if the law where you live forbids it.`)]);
    if (site.what && has(site, 'public', 'service')) S.push([`What ${n} does`, P(esc(site.what))]);
    if (has(site, 'info')) S.push(['This site is not open yet', P(`${n} is a reserved address that currently shows a preview page. There is nothing to sign up for or post here yet. When it opens, these terms will be replaced with ones written for what it does, and the date above will change.`)]);
    if (has(site, 'public')) S.push(['No account needed', P(`${n} shows public information and needs no account. Signing in with OpenVibe, where it is offered, only adds conveniences such as your theme and your cross-site history.`)]);
    if (!has(site, 'info', 'public')) S.push(['Your account', P(`An OpenVibe account is managed at <a href="https://openvibe.network/">openvibe.network</a> and works on every OpenVibe site. One sign-in can quietly sign you in on the other sites you visit; you can sign out everywhere from your account page.`,
        `You are responsible for what happens under your account. Keep your password to yourself, use a working email address so you can recover access, and tell us if you think someone else has got in. One person per account; do not sell, lend or share it. We may reclaim usernames that impersonate someone or sit unused.`,
        'Your own API keys (for example for an AI provider) are used only for your requests, and are never a password.')]);
    if (has(site, 'account')) S.push(['What the account does', P(`The account holds your sign-in, profile, theme, display and notification preferences, linked services, cross-site history and any balances shown in your wallet. Linking a third-party service (for example Discord) lets us read the basic profile that service shares and nothing you did not approve. You can unlink a service at any time.`,
        `Themes you publish to the theme gallery are shared with other users under the licence shown when you publish; do not publish a theme that copies someone else's work.`,
        `Balances, points, payouts and purchases are governed by the rules shown at the place where you earn, buy or cash them out. Unless those rules say otherwise, balances have no cash value and cannot be transferred.`)]);
    if (has(site, 'tools')) {
        S.push(['Files, text and links you give the tools', P(`A tool processes what you upload, paste or point it at and hands you the result. Uploads and results are temporary: they normally expire after one hour for visitors and 24 hours for signed-in users. Results you have referenced are kept until you remove the reference; results under a retention hold or whose media deletion is still failing are kept longer and retried by the pruner. ${n} is not storage; keep your own copies.`,
            `Many text and developer tools run entirely in your browser and send nothing to us. Tools that need a server say so by their nature: converters, downloaders, PDF tools and network lookups.`,
            `You keep all rights in what you process and in the results. We claim no ownership of either. Logos, wordmarks and other generated designs are yours to use, but we do not check them against trademarks; clearing a name or a design is your job.`)]);
        S.push(['Rules for specific tools', UL([
            `<b>Downloaders</b> are for your own uploads and for content you are allowed to keep: public-domain and openly licensed work, or where the law gives you the right. You are responsible for respecting the terms of the site the content comes from. We do not host or index the downloaded content.`,
            `<b>Network tools</b> (DNS, WHOIS, ping, traceroute, port and SSL checks, HTTP fetchers) send real traffic to the target you enter. Only point them at systems you own or are authorised to test. Do not use them to scan, probe or load-test other people's infrastructure.`,
            `<b>Maps and food finder</b> data comes from public and community sources and can be out of date. Check opening hours, access rules and land status before you travel. It is not an emergency service; in an emergency call your local emergency number.`,
            `<b>Converters and PDF tools</b>: do not upload files you have no right to process, and do not use the unlock or protect tools to defeat protection on documents that are not yours.`,
            `<b>Automation</b>: the tool catalog is public JSON and crawlers are welcome. Automated use of the tools themselves is rate limited; heavy or commercial automation needs our agreement first.`])]);
    }
    if (has(site, 'service')) {
        const makes = list(site.makes).map(esc);
        S.push(['What you make here', P(`${n} keeps what you make with it${makes.length ? `: ${joinAnd(makes)}` : ''}, linked to your OpenVibe account, so it can do its work for you. It stays until you delete it or your account. What you make is private to you unless you choose to share or publish it.`,
            `Keys, tokens and secrets you create or store here are yours to keep secret. Treat them like passwords, and replace one at once if you think it leaked. Automated use is welcome within the limits the site shows; heavy or commercial use needs our agreement first.`)]);
        if (site.fetches) S.push(['Requests it makes for you', P(`${n} fetches the addresses you give it, on your behalf, from our servers. Only point it at things you are allowed to read or send to, and respect the rules of the sites involved. It checks politely and backs off when a site asks it to; do not use it to load-test or probe systems that are not yours.`)]);
        if (site.ai) S.push(['AI models', P(`Some of what ${n} does sends what you give it to an AI model, which writes the answer. The answer says which model wrote it where the site shows that. Models make mistakes: check anything that matters before you rely on it.`)]);
    }
    if (has(site, 'ugc')) S.push(['Pastes, posts and comments', P(`You choose whether an item is public or unlisted. Public items appear in listings and feeds, can be indexed by search engines, and may be copied by other people while they are public. Unlisted items are reachable by anyone who has the link; they are not private. Mark adult content as such.`,
        `Never post passwords, API keys, private keys, payment details or other people's personal information. We remove leaked credentials, malware, phishing kits and doxxing when we find them, and may do so without notice to limit harm.`)]);
    if (has(site, 'hosting')) S.push(['Stored media', P(`${n} stores recorded streams, clips, thumbnails, images and files for the OpenVibe sites that use them. Whether an item is public follows the setting on the site it came from. Public media can be embedded and linked from elsewhere. Media may be kept on third-party object storage and served through a content delivery network.`,
        `Deleting an item on the site it came from removes it here; copies in caches expire on their own. We may remove media that breaks these terms, and we may expire old or unused media according to the storage limits shown on the originating site.`)]);
    if (has(site, 'streaming')) S.push(['Streams, clips and chat', P(`You are responsible for everything in your broadcast, including music, games, other people who appear in it, and what your viewers can control. Get consent before streaming people in private settings. Label streams honestly and put adult or graphic content behind the mature flag.`,
        `Streams may be recorded, clipped by viewers, transcribed and summarised by automated systems so they can be searched and highlighted. Restreaming to other platforms is done on your behalf and is subject to those platforms' rules.`)]);
    if (has(site, 'games')) S.push(['Games', P(`Games here are in active development. Worlds, characters, items and progress may be changed, rebalanced, rolled back or reset, and servers may be unavailable. Items and in-game currency have no cash value and may not be sold or traded for money.`,
        `Play fair: no cheats, bots, packet tampering, exploiting bugs for advantage, or harassing other players in game chat. What you draw on shared canvases is public, may be captured in public snapshots, and follows the same content rules as the rest of the network.`)]);
    if (userContent(site)) S.push(['Your content and the licence you give us', P(`You keep ownership of what you ${has(site, 'streaming') ? 'stream, upload, clip or write' : 'create, upload or write'}. You give OpenVibe a worldwide, non-exclusive, royalty-free licence to host, store, reproduce, transcode, display and distribute it so the service can work, including on other OpenVibe sites where your content is meant to appear, and to show it in previews and search results. The licence ends when you delete the content, except for copies other people made while it was public and backups that expire on their own.`,
        // 12-24, from Live's own terms. Nothing in any repository sells content or licenses it to a company; public
        // content is open to every reader alike (seo.js robotsTxt), and the open dataset and apps that use your content are
        // consents that start off (Network public/my.html, Your data choices).
        `We don’t sell your content, and we don’t license it to other companies. What is public is open to everyone alike, as the next section says; the open dataset and apps that use your content get it only if you turn them on, in <a href="${MY_DATA}">Your data choices</a>.`,
        `You promise that you have the rights to everything you post and that it does not break the law or anyone's rights.`)]);
    // 12-23: the owner's words. Public is open to search and AI by default (seo.js robotsTxt: Content-Signal ai-train=yes);
    // OpenVibe's own AI training on your content is a separate consent, off until turned on (Network /my, Your data choices).
    S.push(['What is public here', P(`What is public here is open for search, AI answers and AI training, on by default: our robots.txt invites search engines and AI crawlers to read it. To keep something out, don’t make it public, or delete it; how to take your lines out of the public chat log is in the <a href="/privacy#chat-log">Privacy Policy</a>. OpenVibe’s own use of your content for AI training is off until you turn it on, in <a href="${MY_DATA}">Your data choices</a>.`,
        `Public, but not for AI training? Turn off <a href="${MY_DATA}">“Use my public posts for AI training”</a> in your account. Your pages stay public and searchable, and they tell AI companies not to train on them. We can’t undo a copy somebody already made.`)]);
    S.push(['Rules for everyone', P(`OpenVibe leans toward open expression. These limits apply on every site:`) + UL([
        'Nothing illegal where you are or in the United States, where our servers are.',
        'No sexual content involving minors and no sexualisation of minors, ever. We report it to the authorities.',
        'No credible threats or incitement to violence.',
        'Don’t put out other people’s private details: real names they don’t use here, addresses, workplaces, family. We cover them, and we may ban the account that did it. This goes for chat, posts, clips and streams.',
        'No content you do not have the rights to.',
        'No malware, phishing, spam, fraud, or impersonation of a person or organisation to deceive.',
        'No attempts to disrupt the service, get around bans, rate limits or access controls, or reach other people\'s accounts or data.',
        'No scraping that ignores robots.txt or our rate limits. Respectful crawlers, archives and AI agents are welcome; a machine-readable map is at /llms.txt where available.'])]);
    // Word for word OpenVibe.Live's own list and note (its /tos until 12-24), so nothing is lost when Live serves this text.
    if (has(site, 'streaming', 'ugc', 'account')) S.push(['What’s generally fine', UL([
        'Adult content between consenting adults (keep it legal)',
        'Profanity, crude humor, offensive jokes, and generally unfiltered internet culture',
        'Political speech, satire, criticism, parody',
        'Weird streams, niche content, unconventional creators',
        'Being controversial, having opinions people disagree with, making things that mainstream platforms won’t host'])
        + P('“Generally fine” doesn’t mean we won’t act if something crosses into illegal territory. It means we’re not going to ban you for saying something edgy or hosting content that corporate platforms won’t touch. We’re not Twitch. We don’t operate on arbitrary corporate rules.')]);
    if (has(site, 'streaming')) S.push(['Tips and Vibes', P(`Donations, tips and purchases of virtual currency are voluntary and final except where the law requires a refund. Payment processors handle the payment under their own terms. Virtual currencies have no cash value outside the payout rules shown on the site. Creators are responsible for their own taxes, and we may withhold payouts connected to fraud or chargebacks.`)]);
    S.push(['Automated and AI-written text', P(`Some descriptive text on OpenVibe, such as footer blurbs, summaries and suggestions, is written by automated systems and checked by rules rather than by a person. It can be wrong. Do not rely on it for decisions that matter.`, 'AI characters are labelled as AI wherever they chat, post or stream.')]);
    S.push(['Reporting and moderation', P(`Report content with the report controls where they exist, or write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>. Copyright complaints follow the <a href="/dmca">DMCA process</a>. We may remove content, limit features, or suspend accounts that break these terms or put other people or the service at risk, and we may act without notice when the harm is urgent. If you think we got it wrong, reply to the notice or write to the same address and a person will look again.`,
        'A ban a streamer gives in their own channel or chat is the streamer’s: they decide it, not OpenVibe.')]);
    S.push(['Found a problem? Tell us first', P('OpenVibe is built in public and it isn’t finished. If something’s wrong, unsafe or untrue, tell us and we’ll fix it. You don’t need to be nice about it.')
        + UL(['A ticket on <a href="https://openvibe.help/tickets/new">OpenVibe.Help</a>, no account needed. This is the best way.',
            'An unlisted paste on <a href="https://openvibe.community/">OpenVibe.Community</a>, as an anon if you like. Good for logs, screenshots and long reports.',
            'A message in <a href="https://openvibe.chat/">OpenVibe.Chat</a>, to us or in the room.',
            'Your own agent can write it up and send it.'])
        + P('For a security problem, please give us a fair chance to fix it before you publish it. If you want credit, you get credit. We don’t go after anybody for reporting something in good faith.',
            'You can also criticize us in public, as loud as you like. We answer in public too. When somebody makes claims about OpenVibe in public chats or on public streams, we may publish a reply that quotes them, links to the original lines, and shows the code next to it. We don’t publish private messages, addresses or people’s legal names, and we correct a post if it’s wrong.',
            `<a href="${HOW_ON_RECORD}">Here’s what that looks like</a>.`)]);
    S.push(['Leaving', P(`You can stop using ${n} at any time${has(site, 'info', 'public') ? '' : ' and delete your account from your account settings. Deleting the account removes your access on every OpenVibe site'}. Sections that by their nature should survive (licences for content already shared, liability, governing law) continue after you leave.`,
        `You can export your data any time, on <a href="${MY_ACCOUNT}">your account page</a>. If we ever close ${n} or OpenVibe, we tell you at least 30 days before, so you can take it with you.`)]);
    S.push(['Open source, links and feedback', P(`OpenVibe's code is public. Each repository's licence governs your use of the code; these terms govern your use of the hosted service at ${host}. Links to other sites are provided for convenience and we are not responsible for them. If you send us ideas or fixes, we may use them without owing you anything, and contributions to the code are made under the repository's licence.`)]);
    S.push(['No warranty, limited liability', P(`The service is provided "as is" and "as available", without warranties of any kind, including fitness for a particular purpose, accuracy of results, or uninterrupted availability. To the extent the law allows, OpenVibe and the people who run it are not liable for indirect, incidental or consequential losses, lost data or lost profits arising from your use of ${n}, and our total liability is limited to the greater of what you paid us in the past twelve months or fifty US dollars. Nothing here limits liability that cannot be limited by law, and consumer rights you have under the law of your country remain.`,
        `If your use of ${n} breaks these terms or the law and someone brings a claim against us because of it, you agree to cover our reasonable costs.`)]);
    S.push(['Governing law', P(`These terms are governed by the laws of the United States and the State of Washington, without regard to conflicts of law. Disputes are handled in the federal or state courts located in Washington State, unless the consumer law of your country gives you the right to use your local courts. If part of these terms cannot be enforced, the rest still applies. Not enforcing a term once does not waive it. These terms are the whole agreement between us about ${n}.`)]);
    S.push(['Changes and contact', P(`We may update these terms. Material changes are announced on the site before they take effect, and the date at the top changes. Continuing to use ${n} after a change means you accept it. Questions: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.`)]);
    S.push(['Change history', UL(TERMS_HISTORY.map(([d, t]) => `<b>${d}:</b> ${t}`))]);
    return S;
}

function privacy(site) {
    const n = esc(site.name);
    const S = [];
    S.push(['The short version', P(`${n} collects what it needs to work and to keep abuse out, and no more. We do not sell or rent personal information, we do not share it for advertising, and we do not run advertising trackers. Most of ${n} works without an account.`)]);
    S.push(['What we collect', UL([
        '<b>Request logs.</b> Like every web server, ours record your IP address, browser type, the address requested and the time. We use them for security, rate limiting, debugging and aggregate traffic statistics.',
        '<b>Usage statistics.</b> First-party page views with a random session identifier, kept on our own servers, so we can see which parts of the network are used.',
        '<b>An anonymous page count.</b> The shared navigation bar reports one count per page load containing only the site\'s hostname and the day. No user, IP address or page is stored with it. It decides the order of sites in our menus. It is skipped when your browser sends Global Privacy Control or Do Not Track.',
        has(site, 'public') ? '<b>What you look up.</b> Searches and lookups are answered from our own servers. They are kept with the request logs above for security and to see, in aggregate, what people look for; they are not tied to an account and are not sold or shared.' : '',
        has(site, 'service') ? `<b>What you make here.</b> ${list(site.makes).length ? `${joinAnd(list(site.makes).map(esc)).replace(/^./, (c) => c.toUpperCase())}, linked` : 'What you create and configure here, linked'} to your account and kept until you delete it or your account.` : '',
        has(site, 'service') && site.fetches ? '<b>Addresses you give it.</b> The pages, feeds and endpoints you point it at, and what it found there, so it can show you results and history. The sites it reaches see our servers\' address, not yours.' : '',
        has(site, 'service') && site.ai ? '<b>What you send to AI models.</b> Text and files you give an AI feature are sent to the provider of the model that answers (or to your own computer, when you choose it), which processes them to write the answer under its own terms.' : '',
        has(site, 'info') ? '' : `<b>Account information, if you sign in.</b> Your OpenVibe account is held by <a href="https://openvibe.network/privacy">openvibe.network</a>. ${has(site, 'account') ? 'See the next section.' : `${n} receives your user id, username, avatar and role so it can show you as signed in. It does not receive your password or your email address.`}`,
        has(site, 'account') ? '<b>Your account.</b> Username, email address, a salted hash of your password, profile and avatar, theme, display and notification preferences, push-notification subscriptions for devices where you switched them on, linked services and the basic profile they share, sign-in sessions, wallet balances and transactions, and your cross-site history while it is switched on.' : '',
        has(site, 'tools') ? '<b>What you give a tool.</b> Files, text, links, domain names and IP addresses you submit are processed to produce your result. Uploads and results normally expire after one hour for visitors and 24 hours for signed-in users; results you have referenced are kept until you remove the reference, and results under a retention hold or whose media deletion is still pending may be kept longer. Files can contain hidden metadata such as location or author; the tools only read what they need, but consider removing it first.' : '',
        has(site, 'tools') ? '<b>Targets of network tools.</b> A lookup necessarily sends the domain or address you enter to third parties such as DNS servers, WHOIS and RDAP registries and the target itself. Downloaders fetch the link you give from its source on your behalf. Maps load tiles and search results from third-party map providers, which see your IP address and the area you view.' : '',
        // 12-24, carried over from OpenVibe.Live's own privacy page before Live serves this one: speech to text runs on
        // our own machines (Live server/ai/transcribe.js, Parakeet and whisper.cpp; asr-run.js sends it to a worker of ours); stream pictures go to a vision model
        // (Live server/ai/stream-memory-job.js); the page-speed beacon keeps numbers, not people (Live server/web/rum.js),
        // though each error's count keeps the kind of page and the browser family and version it last came from, and a slow
        // tap or a late picture keeps the element's tag and id or class, its count and worst time (rum.js inp_on, lcp_on, cls_on)
        // (rum.js errorWhere, browserOf(user-agent), shown on /metrics as live_rum_errors{browser}).
        // 12-24, from Live's page: each item's visibility (Media vods/clips, Community pastes: public, unlisted, private;
        // Live docs/vods-and-clips.md "Who sees a private VOD or clip"), and an unlisted slot (Live #1884, migration 0078:
        // only its own address, no frame descriptions, transcript, moments or auto clips).
        has(site, 'streaming') ? '<b>Streams, clips, VODs and chat.</b> What you broadcast and write is stored so it can be shown. Each recording, clip and paste can be public (anyone can find it), unlisted (only people with the link) or private (only you and our moderators; a clip also shows to the streamer it came from). A live stream is public while it is live, unless you make it unlisted in the studio: then only people with its address can watch, and our AI does not describe, transcribe or clip it. Public streams and chat may be transcribed and summarised by AI services to create captions, highlights and overviews. The speech in a stream is turned into text by our own software, on our server or on a computer we run, not sent to an outside transcription service; still pictures from a stream may be sent to an AI provider to say what is on screen.' : '',
        // 12-24, from Live's page. A transcript and an overview are read under the item's own visibility (Media
        // server/transcripts/service.js; Live server/media-proxy/access.js answers 404 for a private item and its memories).
        // A delete through Live drops vod_ai_state / clip_ai_state, where the overview and the timed transcript are (Live
        // server/media-proxy/purge.js, db.forgetMediaItem). A delete on openvibe.video goes to Media alone, and Live only
        // learns of it when the backfill reads the row again, which a finished row never is: so the page says "on
        // OpenVibe.Live". A deleted paste's ai_summary is cleared with its words (Community server/pastes/store.js
        // softDelete, undo.js purgeDue).
        has(site, 'streaming') ? '<b>Transcripts and AI overviews.</b> A recording’s or clip’s transcript, with its timestamps, and its AI overview follow the visibility you chose for it: a private recording has a private transcript and overview. Deleting a recording or clip on OpenVibe.Live deletes its transcript and overview too, and a deleted paste’s AI summary goes with it.' : '',
        has(site, 'streaming') ? '<b>Page speed.</b> When you open a page, your browser reports how fast it loaded, which part of the page was slow to answer or to show (its kind and its name in the page, how often, and the longest wait) and the text of any script error, with the page’s address and your screen width. No IP address or account is kept with it: the numbers per kind of page and screen, those slow parts, and a count of each error with the kind of page and the browser and version it last came from.' : '',
        has(site, 'streaming') ? '<b>Payments.</b> Payment processors handle card details; we receive a record of the transaction, not your card number.' : '',
        has(site, 'ugc') ? '<b>What you post.</b> Pastes, posts and comments, their visibility setting, and the account that made them. Public items are visible to everyone and may be indexed and archived by third parties. Unlisted items are visible to anyone with the link.' : '',
        has(site, 'hosting') ? '<b>Media.</b> Videos, clips, images, thumbnails and files, with technical metadata (size, duration, format), the site and account they came from, and view counts. Files may contain embedded metadata that becomes public with the file.' : '',
        has(site, 'games') ? '<b>Game data.</b> Characters, items, progress, world edits, canvas pixels and in-game chat, linked to your account or to an anon identifier stored in your browser.' : ''])]);
    // The public chat archive section (plan-public-chat-1218 piece 5): Chat describes its own
    // archive in full; Network only links, since the archive and its switch live in Chat.
    // The site says which state the archive is in: open by default; 'soon' (or 'preparing')
    // where the archive pages are not mounted yet. The page must not promise an archive that is not
    // there, and must not call a live archive a preparation.
    const archiveLive = !['soon', 'preparing'].includes(site.archive); // open since 2026-12-23; a site can still say 'soon'
    if (site.id === 'chat') S.push(['The public chat archive',
        P(archiveLive
            ? `OpenVibe.Chat has a public archive at <a href="https://openvibe.chat/logs">openvibe.chat/logs</a>. Anyone can read and search it, and OpenVibe makes eligible archive pages available to search engines. The archive holds global chat and the messages of rooms and server channels that are public when the archive is read. If a room becomes public, earlier messages can be included; if it becomes private, its messages no longer appear. It also holds every public message in the RobotStreamer rooms OpenVibe sees, connected to OpenVibe or not, and what people say in public chats on a streamer’s other platforms, like Kick, Twitch or YouTube, once the streamer connects them: every message, also from people who are hidden or banned on OpenVibe. Chat typed in a stream’s own channel on OpenVibe is not included until Live can confirm which streams are public. Global chat uses the name stored with the message when available; room messages use the account’s current display name when available. Anons are shown without an account name, and relayed viewers (for example from Kick or RobotStreamer) appear under the name they posted with and their platform badge.`
            : `OpenVibe.Chat is preparing a public archive at <a href="https://openvibe.chat/logs">openvibe.chat/logs</a>. At launch, anyone will be able to read and search it, and OpenVibe will make eligible archive pages available to search engines. The archive will include global chat and messages from rooms and server channels that are public when the archive is read. If a room becomes public, earlier messages can be included; if it becomes private, its messages no longer appear. Stream channel chat is not included until Live can confirm which streams are public. Global chat uses the name stored with the message when available; room messages use the account’s current display name when available. Anons are shown without an account name, and relayed viewers (for example from Kick or RobotStreamer) appear under the name they posted with and their platform badge.`)
        + UL([
            '<b>Never included:</b> direct messages and group messages, private rooms and private servers, the support inbox, and messages set to expire on their own.',
            '<b>Removed stays removed.</b> Deleted, filtered and self-expiring messages never appear. When a message is removed, OpenVibe’s archive pages and built-in search stop showing it. Its individual message link returns Not Found (404); the day page remains available without the message. Cached sitemap entries and results on other search engines may take longer to update. OpenVibe does not control those search engines.',
            '<b>Nothing private behind the words:</b> no IP addresses, no anon identifiers, no edit histories, reports or moderation notes.',
        ])
        + P(archiveLive
            ? `<b>Your choice.</b> <a href="https://openvibe.chat/settings">Chat settings</a> has a switch called "Show my public chat messages in the public archive", on by default. Turning it off removes your messages from OpenVibe’s archive pages and built-in search, and from the public archive API. An account with no Network subject cannot be switched yet, so its messages stay out of the archive until it can.`
            : `<b>Your choice.</b> When the archive launches, <a href="https://openvibe.chat/settings">Chat settings</a> will have a switch called "Show my public chat messages in the public archive", on by default. Turning it off removes your messages from OpenVibe’s archive pages and built-in search. An account with no Network subject cannot be switched yet, so its messages stay out of the archive until it can.`)
        + P(archiveLive
            ? `<b>Relayed viewers and anons</b> have no OpenVibe account to switch. Every archived message carries a "Request removal" form on its own page: say which messages and why (it is mine, it is about me, it contains private information, or it is illegal) and a moderator reviews the request. If you cannot use that form, contact support at <a href="https://openvibe.help/">openvibe.help</a>.`
            : `<b>Relayed viewers and anons</b> have no OpenVibe account to switch. To request removal of specific messages, contact support at <a href="https://openvibe.help/">openvibe.help</a> and say which messages and why.`)]);
    // The chat log (12-23, the owner's words), on every site: public chat is network-wide. It follows the same state as
    // the archive section above (site.archive), and the self-serve page at /logs/mine is named only when the site says
    // it is there (site.logsMine, on by default): no page promises a page that is not there.
    const logsMine = archiveLive && site.logsMine !== false;
    // 12-31 (the owner): the RobotStreamer listener logs every room it sees, whether or not a streamer connected it (Chat
    // migrations/0099_relay_log.sql); other platforms come in through a streamer's relay. /logs/mine takes out a name or a channel.
    const everyRoom = `We keep the public chat of every RobotStreamer room we see, connected to OpenVibe or not${logsMine
        ? `; to leave the public log, go to <a href="https://openvibe.chat/logs/mine">https://openvibe.chat/logs/mine</a> with your name or your channel` : ''}.`;
    S.push(['The chat log', P(`Public chat is public here, and we keep it. ${everyRoom} Chat from other sites, like Kick or Twitch, is kept when a streamer connects them. ${archiveLive
            ? 'Every line has its own link, you can search it, and search engines and AI may read it.'
            : 'When the public log at <a href="https://openvibe.chat/logs">openvibe.chat/logs</a> opens, every line will have its own link, you will be able to search it, and search engines and AI may read it.'}`,
        'We keep the name you typed under, the message, the time and the room. We don’t show IP addresses, and private messages are never in it.',
        logsMine ? `Want something gone? Prove the name is yours with a code in chat at <a href="https://openvibe.chat/logs/mine">https://openvibe.chat/logs/mine</a> and take out your lines yourself. With an account, you can also switch the log off for your own name in <a href="${CHAT_SETTINGS}">Chat settings</a>. For anything else press “Request removal” on the line; no account needed, a person reads it.`
            : archiveLive ? `Want something gone? With an account, switch the log off for your name in <a href="${CHAT_SETTINGS}">Chat settings</a>. For anything else press “Request removal” on the line; no account needed, a person reads it.`
            : 'Want something gone? Ask on <a href="https://openvibe.help/">OpenVibe.Help</a> and say which lines and why; no account needed, a person reads it.',
        'We don’t change what people wrote. Private details, like somebody’s real name or home, get a black bar.'), 'chat-log']);
    S.push(['AI', P('AI is on by default. Switch it off here:') + UL([
        `<b>What you ask OpenVibe AI:</b> “Keep what I ask AI” in <a href="${MY_DATA}">AI &amp; Data</a>.`,
        `<b>Your public chat lines:</b> ${archiveLive ? `the public archive switch in <a href="${CHAT_SETTINGS}">Chat settings</a>` : `the public archive switch in <a href="${CHAT_SETTINGS}">Chat settings</a>, when the log opens`}; see <a href="#chat-log">The chat log</a>.`,
        `<b>The AI’s notes about you:</b> “Your AI notes” in <a href="${CHAT_SETTINGS}">Chat settings</a>, public, only you, or off, which deletes them.`,
        '<b>What you make public:</b> search engines and AI may read anything public. Keep a thing out by not making it public, or by deleting it.',
    ]) + P(`OpenVibe’s own AI training on your content, the open dataset and face recognition are the other way round: off until you turn them on, in <a href="${MY_DATA}">Your data choices</a>.`)]);
    S.push(['Why we use it', UL(['To provide the service you asked for and keep you signed in (performance of our agreement with you).', 'To keep the service secure, prevent abuse and understand usage in aggregate (our legitimate interests).', 'To send account email such as verification and password resets, and notifications you switched on (agreement and consent).', 'To comply with the law.'])]);
    S.push(['Cookies and storage in your browser', P(`We use a small number of first-party cookies: a sign-in token (<code>ov_token</code>), a refresh token limited to the sign-in paths, a short-lived state cookie during sign-in, and a hint (<code>ov_sso_hint</code>) that remembers whether you were signed in. openvibe.network also keeps a sign-in cookie that lets other OpenVibe sites check, in a hidden frame or through your browser's built-in federated sign-in, whether to sign you in quietly. It is never used for anything except that check.`,
        `Your theme, display settings (text size, reduced motion), recent pages, a cached copy of the navigation and similar conveniences are kept in your browser's local storage. There are no third-party advertising or social cookies. Our sites sit behind Cloudflare, which may set its own security cookies and measure performance.`)]);
    S.push(['Across OpenVibe sites', P(`OpenVibe sites share one account. When you are signed in, the site you visit learns who you are from openvibe.network. While cross-site history is switched on, the pages and tools you open while signed in are listed for you, and only you, at <a href="https://openvibe.network/history">openvibe.network/history</a>, where you can clear the list or pause it.`)]);
    const extra = list(site.processors).map(esc).concat(has(site, 'service') && site.ai ? ['the AI providers whose models answer your requests'] : []);
    // The streaming list names no outside transcription: "What we collect" says stream speech is turned into text on our
    // own server (Live server/ai/transcribe.js, asr-run.js on OpenVibe.Run, OpenVibe.AI's whisper), so AI providers get
    // the pictures and the text they summarise, not the voice.
    S.push(['Who we share with', P(`Only the services needed to run the network: hosting (OVH, servers in the United States), network security and delivery (Cloudflare), object storage for media (Backblaze B2 or Cloudflare R2)${has(site, 'streaming') ? ', payment processors, AI providers used for summaries and to describe stream pictures' : ''}${extra.map((x) => `, ${x}`).join('')}, and email delivery for account messages. They process data on our instructions. We disclose information when the law requires it, or when it is needed to protect somebody from imminent harm, and we tell the person affected when we are allowed to. If OpenVibe is ever reorganised or handed to new maintainers, the data moves under the same promises.`,
        // 12-24, from Live's own page: a restream sends the stream with the streamer's own linked account or key
        // (Live server/streaming/restream-manager.js); those platforms are the streamer's choice, not our processors.
        ...(has(site, 'streaming') ? ['When you restream, your stream goes to the platforms you connect, such as Twitch, YouTube and Kick, with the account or stream key you gave us. What happens to it there follows their own privacy policies.'] : []))]);
    // One table (12-23). Page views: raw analytics events are pruned after 30 days, rollups stay (Network
    // server/analytics/network.js RETENTION, Shared analytics/pg.js's default). Account deletion: 30 days after asking
    // (Network server/identity/account-data.js). Server logs (12-24, on ov-hil1, not set by any repository): nginx's
    // /etc/logrotate.d/nginx rotates daily and keeps 14 archives (OpenVibe.Host docs/operator-alerts.md, checked live
    // 12-19). The archives come after the current day's file, so a request logged just after a rotation is deleted by the
    // 15th rotation after it: about 15 days, not 14. The systemd journal has no day limit, only a size cap of 1 GB
    // (/etc/systemd/journald.conf.d/openvibe-size.conf).
    const keep = [
        ['Public chat', 'Forever.'],
        ['IP addresses', 'Forever: that is how a ban stays a ban. Never public.'],
        // 12-24, from Live's page: Media deleteVodObjects (server/vod/vod-storage.js) removes a recording's or clip's file
        // locally and on B2 and R2, retries a failed remote delete, and keeps the bytes of an object under a hold
        // (objects/model.js HOLD_KINDS: moderation, dmca, evidence …). How long B2 keeps a hidden old version is the
        // bucket's rule, not code, so no time is promised for backups.
        ['Your posts, streams and uploads', has(site, 'streaming')
            ? 'Until you delete them or your account. Deleting a recording or clip also deletes its copies in object storage (Backblaze B2 and Cloudflare R2), and a delete that fails is tried again; short-lived caches and backups expire on their own. Something under a hold, such as a copyright notice or evidence in a report, is kept until the hold ends.'
            : 'Until you delete them or your account, plus short-lived caches and backups.'],
        has(site, 'tools') ? ['Tool uploads and results', 'Normally one hour for visitors and 24 hours for signed-in users. Results you have referenced are kept until you remove the reference; results under a retention hold or whose media deletion is still failing are kept longer and retried by the pruner.'] : null,
        ['Server logs', 'Web server logs: about 15 days (the current day’s file and 14 daily archives), then deleted. Our services’ own logs: up to 1 GB in all, and the oldest are deleted first.'],
        ['Page views', '30 days, then only daily totals.'],
        ['The anonymous page count', 'Totals per site and day; nothing personal in it.'],
        ['Your account', `Until you delete it on <a href="${MY_DELETE}">your account page</a>; it goes 30 days after you ask. Records the law makes us keep, such as payment records and records tied to a report of child sexual abuse, are kept as the law asks.`],
    ].filter(Boolean);
    S.push(['How long we keep things', `<div class="ov-legal-keep"><table><thead><tr><th scope="col">What</th><th scope="col">How long</th></tr></thead><tbody>${keep.map(([w, h]) => `<tr><th scope="row">${w}</th><td>${h}</td></tr>`).join('')}</tbody></table></div>`]);
    S.push(['Where your data is', P(`Our servers are in the United States. If you use OpenVibe from elsewhere, your information is transferred to and processed in the United States, which may have different data protection rules from your country.`)]);
    S.push(['Security', P(`Traffic is encrypted in transit. Passwords are stored as salted hashes, sign-in tokens are signed and short-lived, and internal service routes are not reachable from the internet. No system is perfectly secure; if a breach affects your personal information we will tell you and the relevant authorities as the law requires.`)]);
    S.push(['Your choices and rights', P(`You can use most of ${n} without an account, block cookies, and switch on Global Privacy Control to skip the anonymous page count. With an account you can view and correct your data in your account settings, and download it or delete your account yourself on <a href="${MY_ACCOUNT}">your account page</a>.`,
        `Depending on where you live, including the EEA, the UK and US states such as California, you may have rights to access, correct, delete, restrict or object to the use of your data, to data portability, and to complain to your data protection authority. We do not sell or share personal information as those laws define it, and we do not make automated decisions with legal effect. Write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>; we answer within 30 days and will not treat you differently for asking.`)]);
    S.push(['Children', P(`${n} is not for children under 13, and we do not knowingly collect their information. If you believe a child has given us personal information, contact us and we will delete it.`)]);
    S.push(['Changes and contact', P(`We will post changes here and update the date above; significant changes are announced on the site. Questions and requests: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.`)]);
    // The transparency pass: every data practice points at the code that implements it.
    const CODE = {
        'What we collect': [['request logs and counts', 'OpenVibe.Network/blob/main/server/index.js'], ['account and sessions', 'OpenVibe.Network/blob/main/server/auth/routes.js'], ['cross-site history', 'OpenVibe.Network/blob/main/server/history/routes.js'], ['tool upload and result retention', 'OpenVibe.Tools/blob/main/apps/_shared/tools/run.js'], ['tool job pruner', 'OpenVibe.Tools/blob/main/apps/_shared/jobs/system.js']],
        'Cookies and storage in your browser': [['sign-in cookies', 'OpenVibe.Network/blob/main/server/auth/routes.js'], ['theme and display storage', 'OpenVibe.Shared/blob/main/theme-loader.js']],
        'Across OpenVibe sites': [['cross-site history', 'OpenVibe.Network/blob/main/server/history/routes.js']],
        'How long we keep things': [['raw analytics retention', 'OpenVibe.Network/blob/main/server/analytics/network.js'], ['tool upload and result retention', 'OpenVibe.Tools/blob/main/apps/_shared/tools/run.js'], ['tool job pruner', 'OpenVibe.Tools/blob/main/apps/_shared/jobs/system.js'], ['account deletion and retention', 'OpenVibe.Network/blob/main/server/identity/account-data.js']],
        'Security': [['password hashes and sessions', 'OpenVibe.Network/blob/main/server/auth/routes.js'], ['media storage', 'OpenVibe.Media']],
        'Your choices and rights': [['export and deletion', 'OpenVibe.Network/blob/main/server/identity/account-data.js']],
        'Who we share with': [['email delivery', 'OpenVibe.Network/blob/main/server/notifications/email-service.js'], ['payments', 'OpenVibe.Billing']],
        'The public chat archive': [['the archive rules', 'OpenVibe.Chat/blob/main/server/archive/archive.js'], ...(archiveLive
            ? [['the opt-out switch in Chat settings', 'OpenVibe.Chat/blob/main/server/web/pages.js'], ['the removal requests', 'OpenVibe.Chat/blob/main/server/archive/removal.js']]
            : [['the proposed settings switch', 'OpenVibe.Chat/pull/924']])],
        'The chat log': [['the black bars', 'OpenVibe.Chat/blob/main/server/archive/blackouts.js'], ...(archiveLive ? [['the removal requests', 'OpenVibe.Chat/blob/main/server/archive/removal.js']] : [])],
    };
    for (const section of S) {
        const links = CODE[section[0]];
        if (!links) continue;
        section[1] += `<p class="ov-how-code">Read the code: ${links.map(([what, where]) => `<a href="https://github.com/OpenVibers/${where}">${what}</a>`).join(', ')}.</p>`;
    }
    return S;
}

function dmca(site) {
    const n = esc(site.name), host = esc(site.host);
    const S = [];
    const position = has(site, 'tools') ? ` The tools here process material at a user's request and do not keep a library of it: uploads and results normally expire after one hour for visitors and 24 hours for signed-in users; results you have referenced are kept until you remove the reference, and results under a retention hold or whose media deletion is still failing are kept longer and retried by the pruner. Downloaders neither host nor index what they fetch. If the material you are concerned about lives on another platform, a notice to that platform removes it at the source.`
        : has(site, 'info') ? ` ${n} currently publishes only its own material and does not host uploads from the public.`
        : has(site, 'public') ? ` ${n} shows public information gathered from OpenVibe and other public sources and does not host uploads from the public. Material that lives on another OpenVibe site is removed through that site's notice process, which removes it here too.`
        : has(site, 'service') ? ` ${n} keeps what its users make for themselves, and most of it is private to them. A notice about something they chose to publish works as below.`
        // 12-24, from Live's page: a stream is recorded by OpenVibe.Media, and its recordings and clips are Media's objects,
        // watched on Live and OpenVibe.Video from there (Live docs/vods-and-clips.md); a removal on Media takes them off
        // both (Live server/media-proxy/purge.js afterDelete, also when Media answers 404). Other sites' files are not
        // all Media's, so the sentence names recordings and clips only.
        : has(site, 'streaming') ? ' Recordings and clips are kept by OpenVibe.Media, whichever OpenVibe site shows them, and this address takes notices for every OpenVibe site: one notice about a recording or clip takes it down everywhere it shows.'
        : has(site, 'hosting') ? ` ${n} stores media for other OpenVibe sites. Removing an item here removes it from the sites that embed it.`
        : has(site, 'account') ? ` ${n} hosts account profiles, avatars and published themes; content on the other OpenVibe sites is handled by the notice process on those sites.` : '';
    S.push(['Our position', P(`${n} respects copyright and responds to clear notices of alleged infringement under the Digital Millennium Copyright Act (17 U.S.C. § 512).${position}`)]);
    S.push(['Before you send a notice', P(`Consider whether the use is permitted, for example as fair use, commentary, criticism, or under a licence. Notices must come from the copyright owner or someone authorised to act for them. Misrepresentations in a notice carry legal liability.`)]);
    S.push(['Send a takedown notice', P(`Email <a href="mailto:${CONTACT}">${CONTACT}</a> with all of the following:`) + `<ol><li>Your name, postal address, phone number and email address, and whom you represent.</li><li>The copyrighted work you say was infringed, or a representative list if there are several.</li><li>The exact URL on ${host} of each item you want removed. General descriptions, search results and channel links are not enough to find it.</li><li>A statement that you have a good-faith belief the use is not authorised by the copyright owner, its agent or the law.</li><li>A statement, under penalty of perjury, that the information is accurate and that you are the owner or authorised to act for the owner.</li><li>Your physical or electronic signature.</li></ol>`]);
    S.push(['What happens next', P(`We remove or disable access to the material, tell the person who posted it, and give them a copy of your notice, including your contact details. We act on complete notices as quickly as we can, normally within a few business days. Incomplete notices get a reply saying what is missing.${userContent(site) ? ' Copies held in caches and in third-party archives are outside our control and expire or must be requested separately.' : ''}`)]);
    if (!has(site, 'info', 'tools', 'public')) S.push(['Counter-notice', P(`If your material was removed by mistake or misidentification, send a counter-notice to the same address with: your name, address, phone number and email; the material and where it appeared before removal; a statement under penalty of perjury that you believe in good faith it was removed by mistake or misidentification; your consent to the jurisdiction of the federal district court for your address (or for Washington State if you are outside the United States) and to accept service from the complainant; and your signature.`,
        `We forward the counter-notice to the complainant and may restore the material after 10 to 14 business days unless they tell us they have filed a court action.`)]);
    S.push(['Repeat infringers and false claims', P(`Accounts that receive repeated valid notices lose the ability to post and, in appropriate circumstances, are terminated across the network. A closed account can be looked at again: write to the same address and a person reviews it. Knowingly false notices and counter-notices carry liability under § 512(f); we refuse notices that are clearly abusive or automated without review.`)]);
    S.push(['Other complaints', P(`Trademark, privacy, impersonation, harassment and other non-copyright complaints go to the same address; say which kind of complaint it is and give the exact URL. Content that sexually exploits children should be reported to us immediately and to the <a href="https://report.cybertip.org/" rel="noopener">NCMEC CyberTipline</a> or your national hotline; we remove it and report it to the authorities.`)]);
    return S;
}

// 12-31 (the owner): payments stay closed (OpenVibe.Billing's payments_open, off), and the pages say so warmly: free while it is
// built, nobody charged, and no date or price promised. Change it with Billing's own words when payments open.
const FREE_WHILE_BUILT = 'Everything on OpenVibe is free to use while it is being built, and nobody is charged. When paying comes, it will be small and open.';

/** Refund Policy: one policy for every site, because every purchase goes through OpenVibe.Billing (12-05). */
function refunds() {
    const mail = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
    return [
        ['The short version', P(`${FREE_WHILE_BUILT} When you pay for something on an OpenVibe site, it is digital and delivered at once, and every payment goes through one ledger (OpenVibe.Billing) under your OpenVibe account. If something went wrong, write to ${mail} and we will make it right: charges made in error, twice, or without your permission are always refunded in full.`)],
        ['What you can buy', UL([
            '<b>Vibes</b>: credit in your <a href="https://openvibe.network/wallet">OpenVibe wallet</a> (100 Vibes = $1 of credit; Vibes never expire), used for tips, paid messages, AI and store items.',
            '<b>Memberships</b> on <a href="https://openvibe.vip">OpenVibe.VIP</a>: a monthly subscription to a creator or an app.',
            '<b>Tips and paid alerts</b> on <a href="https://openvibe.tips">OpenVibe.Tips</a> and in stream chats: one-time payments that go to the creator.',
            '<b>AI usage</b>: prepaid credit for OpenVibe.AI and the API.',
        ])],
        ['Refunds we always give', UL([
            'A charge you did not make or authorize.',
            'A duplicate charge, or a charge for the wrong amount.',
            'A purchase that was not delivered or did not work because of a fault on our side.',
        ]) + P('These are refunded in full to the original payment method, whenever you tell us.')],
        ['Unused credit', P('Vibes and AI credit that you have not spent can be refunded within 14 days of buying them. Credit you have already used (a tip sent, a message delivered, an AI request answered) has been delivered and is not refundable, except under the section above.')],
        ['Memberships', P('You can cancel a membership at any time from your account; it stays active until the end of the period you paid for and does not renew. If you cancel within 48 hours of your first payment and have not used the membership, ask us and we will refund it. Renewal payments are not refunded once the new period has started, except under "Refunds we always give".')],
        ['Tips and paid messages', P('A tip or paid message is a gift that reaches the creator straight away, so it is not refundable once delivered. If a tip was sent by mistake (the wrong amount or the wrong creator) tell us within 48 hours and we will try to reverse it before it is paid out.')],
        ['How to ask', P(`Write to ${mail} from the email on your OpenVibe account, with the date, the amount and what you bought (the receipt id helps). We answer within 3 business days. Approved refunds go back to the original payment method; your bank or provider usually shows them within 5 to 10 business days.`)],
        ['Before a chargeback', P('Please contact us first: it is faster than a chargeback, and we refund real problems. A chargeback for a purchase that was delivered may pause paid features on the account while it is reviewed.')],
        ['Your rights', P('Where the law where you live gives you more rights than this policy, those rights apply. This policy is part of the <a href="/terms">Terms of Service</a>.')],
    ];
}

/** Contact: who to write to, and for what (12-05). City-level location only. */
function contact(site) {
    const n = esc(site.name);
    const mail = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
    return [
        ['Write to us', P(`${n} is part of <a href="https://openvibe.network">OpenVibe.Network</a>, one account for every OpenVibe site. The quickest way to reach a person is email: ${mail}. We read everything and answer within 3 business days.`)],
        ['Help with a site', P('Most questions already have an answer on <a href="https://openvibe.help">OpenVibe.Help</a>, which covers every OpenVibe site. Signed in, you can also ask Vibe on any site.')],
        ['Payments and refunds', P(`Write to ${mail} with the date, amount and receipt id. How refunds work is on the <a href="/refunds">Refund Policy</a>.`)],
        ['Business, partners and press', P(`Use ${mail} and say what it is about in the subject.`)],
        ['Security', P('Found a vulnerability? See <a href="https://openvibe.network/.well-known/security.txt">security.txt</a> for how to report it privately.')],
        ['Abuse and safety', P(`Use the report button on the content, or write to ${mail}. Anything involving the sexual abuse of a child is removed at once and reported to the authorities.`)],
        ['Copyright', P(`Notices go to <a href="mailto:${CONTACT}">${CONTACT}</a>; the process is on the <a href="/dmca">DMCA page</a>.`)],
        ['Where we are', P(`OpenVibe.Network is run from ${LOCATION}.`)],
    ];
}

/**
 * How OpenVibe works, plainly (4.414.0, the owner, 12-12: "make sure we're clear, transparent … not just look like, but
 * we are the good guys", after a stream's chat called an opt-in feature "residential IP proxying" and asked whether a
 * viewer was "opted into GPU sharing"). One page for the whole network, the same on every site: what a page does on
 * your device, where OpenVibe runs, what OpenVibe Link can share and only when you choose to, and money.
 * Every statement is backed by code: the browser side (no compute or relay code in any site), Link's sandboxes and
 * their network (OpenVibe.Link docs/computer.md "desk_egress: public", docs/worker.md), the switches and their
 * defaults (OpenVibe.Network public/js/my/machines.js, server/link/page.js "Use my computer's internet"), community AI
 * (OpenVibe.Link docs/ai.md "Offer to the network": off by default, idle only, labelled Community, the machine sees
 * the prompt), hosting (the privacy policy's "Who we share with").
 */
/**
 * The last reported list of machines that serve everyone: OpenVibe.Bot's public list (GET /api/v1/nodes, official ones by name,
 * community ones never with their owner or name), read by each site's server and cached a minute; never fetched from the
 * visitor's browser. null in tests and if Bot has never answered; a failed refresh keeps the last reported list.
 */
const NODES_URL = process.env.OV_NODES_URL || 'https://openvibe.bot/api/v1/nodes';
const machinesCache = { at: 0, value: null, pending: null };
function machineFacts({ fetchImpl = globalThis.fetch, now = Date.now, maxAgeMs = 60_000 } = {}) {
    if (process.env.NODE_ENV === 'test' && !process.env.OV_NODES_URL) return Promise.resolve(null);
    if (machinesCache.value && now() - machinesCache.at < maxAgeMs) return Promise.resolve(machinesCache.value);
    if (machinesCache.pending) return machinesCache.pending;
    if (typeof fetchImpl !== 'function') return Promise.resolve(machinesCache.value);
    machinesCache.pending = (async () => {
        try {
            const r = await fetchImpl(NODES_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(1500) });
            if (!r.ok) throw new Error(String(r.status));
            const j = await r.json();
            if (!j || !Array.isArray(j.nodes)) throw new Error('shape');
            machinesCache.at = now(); machinesCache.value = j;
        } catch { /* the last answer, or none */ }
        machinesCache.pending = null;
        return machinesCache.value;
    })();
    return machinesCache.pending;
}

/**
 * The posts of the blog series "On the record" (12-23, the owner: critics who go public get an answer in public, and this
 * page shows it), read by each site's server and kept ten minutes: titles, summaries and pictures are the posts' own, so
 * nobody is named in this code and a new part shows up by itself. null in tests and until the blog has answered once; a
 * failed refresh keeps the last list. Only addresses on OpenVibe.Blog and OpenVibe.Media are used.
 */
const RECORD_URL = (process.env.OV_RECORD_URL || 'https://openvibe.blog/api/v1').replace(/\/+$/, '');
const recordCache = { at: 0, value: null, pending: null, tried: 0 };
function recordPosts({ fetchImpl = globalThis.fetch, now = Date.now, maxAgeMs = 600_000, retryMs = 30_000 } = {}) {
    if (process.env.NODE_ENV === 'test' && !process.env.OV_RECORD_URL) return Promise.resolve(null);
    const c = recordCache;
    if ((c.value && now() - c.at < maxAgeMs) || (c.tried && now() - c.tried < retryMs)) return Promise.resolve(c.value);
    if (c.pending) return c.pending;
    if (typeof fetchImpl !== 'function') return Promise.resolve(c.value);
    c.pending = (async () => {
        try {
            const read = async (p) => {
                const res = await fetchImpl(RECORD_URL + p, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(2500) });
                if (!res.ok) throw new Error(String(res.status));
                return (await res.json()).posts;
            };
            const [posts, pictures] = await Promise.all([read('/blogs/openvibe/posts?series=on-the-record&limit=100'), read('/devblogs?limit=100').catch(() => [])]);
            if (!Array.isArray(posts)) throw new Error('shape');
            const pic = new Map((Array.isArray(pictures) ? pictures : []).map((p) => [p && p.id, p && p.figure && p.figure.url]));
            const list = posts.filter((p) => p && p.series && p.series.slug === 'on-the-record' && /^https:\/\/openvibe\.blog\//.test(p.url || '') && p.title)
                .sort((a, b) => Number(b.series.position || 0) - Number(a.series.position || 0)).slice(0, 6)
                .map((p) => ({ title: String(p.title), summary: String(p.summary || ''), url: p.url, picture: /^https:\/\/openvibe\.media\/o\/med_[0-9A-Z]+$/.test(pic.get(p.id) || '') ? pic.get(p.id) : null }));
            if (list.length) { c.value = list; c.at = now(); }
        } catch { /* the last answer, or none */ }
        c.tried = now(); c.pending = null;
        return c.value;
    })();
    return c.pending;
}

/**
 * The AI companies OpenVibe sends work to now: OpenVibe.AI's one public list (GET /api/v1/ai-companies, the same one
 * OpenVibe.Network's /privacy reads), read by each site's server and kept an hour. null in tests and until AI has
 * answered once. Whatever is not a good list (a 503, a timeout, HTML, a missing `companies`, lines none of which can be
 * read) keeps the last good list. An empty `companies` in a 200 is a good list: AI answers a failed read with a 503, never
 * an empty list, so an empty one means it sends work to nobody now, and the page says so rather than keep naming the
 * companies of an hour ago. Only plain words, https links and a YYYY-MM-DD day are kept from each line; every use is kept
 * (AI names twelve kinds), up to 24 as a bound on a huge answer.
 */
const AI_COMPANIES_URL = process.env.OV_AI_COMPANIES_URL || 'https://ai.openvibe.services/api/v1/ai-companies';
const aiCache = { at: 0, value: null, pending: null, tried: 0 };
const httpsOnly = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
function aiCompanyOf(c) {
    if (!c || typeof c.company !== 'string' || !c.company.trim() || typeof c.says !== 'string' || !c.says.trim()) return null;
    const src = (f) => (f && typeof f === 'object' ? httpsOnly(f.source) : null);
    return { company: c.company.trim().slice(0, 120), says: c.says.trim().slice(0, 300),
        uses: (Array.isArray(c.uses) ? c.uses : []).filter((u) => typeof u === 'string' && u.trim()).slice(0, 24).map((u) => u.slice(0, 60)),
        policy: httpsOnly(c.policy_url), source: src(c.keeps) || src(c.trains),
        checked: typeof c.checked_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.checked_on) ? c.checked_on : null };
}
function aiCompanies({ fetchImpl = globalThis.fetch, now = Date.now, maxAgeMs = 3_600_000, retryMs = 60_000 } = {}) {
    if (process.env.NODE_ENV === 'test' && !process.env.OV_AI_COMPANIES_URL) return Promise.resolve(null);
    const c = aiCache;
    if ((c.value && now() - c.at < maxAgeMs) || (c.tried && now() - c.tried < retryMs)) return Promise.resolve(c.value);
    if (c.pending) return c.pending;
    if (typeof fetchImpl !== 'function') return Promise.resolve(c.value);
    c.pending = (async () => {
        try {
            const r = await fetchImpl(AI_COMPANIES_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(2500) });
            if (!r.ok) throw new Error(String(r.status));
            const j = await r.json();
            if (!j || !Array.isArray(j.companies)) throw new Error('shape');
            const list = j.companies.map(aiCompanyOf).filter(Boolean);
            if (list.length || !j.companies.length) { c.value = list; c.at = now(); }
        } catch { /* the last good list, or none */ }
        c.tried = now(); c.pending = null;
        return c.value;
    })();
    return c.pending;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayText = (d) => `${MONTHS[Number(d.slice(5, 7)) - 1] || ''} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
/** The list in "Why it's open": one line per company, in AI's own words, with its links; or where to read it. */
function aiCompanyList(site) {
    const list = Array.isArray(site.aiCompanies) ? site.aiCompanies : null;
    const from = `<a href="${esc(AI_COMPANIES_URL)}">OpenVibe.AI’s public list</a>`;
    if (!list) return P(`Which AI companies those are, and what each one keeps, is in ${from}.`);
    if (!list.length) return P(`<b>We send work to no AI company now</b>, says ${from}.`);
    return P(`<b>The AI companies we send work to now</b>, from ${from}:`)
        + `<ul class="ov-how-ai">${list.map((c) => {
            const links = [[c.policy, 'Their policy'], [c.source !== c.policy ? c.source : null, 'Where we read it']].filter(([u]) => u);
            const more = [c.uses.length ? `For ${c.uses.join(', ')}.` : '', c.checked ? `Checked ${dayText(c.checked)}.` : ''].filter(Boolean).join(' ');
            return `<li class="ov-how-ai-co"><b>${esc(c.company)}</b><span>${esc(c.says)}</span>${more ? `<small>${esc(more)}</small>` : ''}`
                + (links.length ? `<span class="ov-how-open-links">${links.map(([u, l]) => `<a href="${esc(u)}">${l}</a>`).join('')}</span>` : '') + '</li>';
        }).join('')}</ul>`;
}

/** One machine in a sentence: its name, size and what it does for everyone, and whether it is up. */
function machineLine(n) {
    const s = n.specs || {};
    const size = [s.cores ? `${s.cores} core${s.cores === 1 ? '' : 's'}${s.threads && s.threads !== s.cores ? ` (${s.threads} threads)` : ''}` : '',
        s.memory_gb ? `${s.memory_gb} GB of memory` : '', s.disk_gb ? `${Math.round(s.disk_gb)} GB of disk` : ''].filter(Boolean).join(', ');
    const cpu = s.cpu ? String(s.cpu).replace(/\((R|TM)\)/g, '').replace(/\s+CPU\b/, '').replace(/\s*@\s*[\d.]+\s*GHz/i, '').replace(/\s+/g, ' ').trim() : '';
    const vm = s.virtual && typeof s.virtual === 'object' && s.virtual.guest ? 'a rented virtual server' : 'a computer';
    const what = (n.lends || []).length ? `; it runs ${n.lends.join(', ').replace(/, ([^,]*)$/, ' and $1')} for everyone` : '';
    return `<b>${esc(n.name)}</b>, ${vm}${cpu ? ` (${esc(cpu)}${size ? `, ${esc(size)}` : ''})` : size ? ` (${esc(size)})` : ''}${esc(what)}. ${n.online ? '<span class="ov-legal-up">Last reported online.</span>' : 'Last reported offline.'}`;
}

// Ask 41 (12-19, the owner): one short part, a phone screen and a half, with one small picture: where things run (the
// main server, OpenVibe's official nodes, the shared nodes people lend) and the three ways your own computer can work,
// just you, with friends or with everybody, and what each one shares. Every fact is from Link's README ("Sharing,
// plainly"), docs/access-and-agents.md, docs/connect.md and Network's Your machines (public/js/my/machines.js).
// Who decides a shared node (12-23, from the servers): Run places jobs, desks and sessions on one only for a person who
// turned on Use community machines too (OpenVibe.Run server/placement-choices.js); AI places a run on one only when the
// request asks for community capacity (OpenVibe.AI server/runs.js), whatever that switch says. A lender's AI models are
// offered by the Link ai plugin's own switch alone (OpenVibe.Bot server/api/v1.js svc:ai), not openvibe.link's.
const WHERE_TITLE = 'Where things run, and who it is for';
const whereWays = () => [
    ['computer', 'Just you', 'Where Link starts', 'on',
        'Pair your computer with Link and it works for you alone: your agents, models and robots, from your phone.',
        'Nothing with other people.'],
    ['members', 'With friends', 'If you approve', 'off',
        `A friend’s computer can <a href="${ghLine('OpenVibe.Link', 'docs/access-and-agents.md', 3, 17)}">ask to reach yours</a>: you pick the parts (screen, a private desk, your agents, sandbox jobs) and the time, up to 30 days, and can take it back. Or put one app on the web for people you pick, with <a href="${ghLine('OpenVibe.Link', 'docs/connect.md', 3, 4)}">OpenVibe Connect</a>.`,
        'Only what you approved, with only them.'],
    ['globe', 'With everybody', 'If you lend it', 'off',
        `Tasks and <a href="${ghLine('OpenVibe.Link', 'README.md', 12, 22)}">lent browsers</a> need a switch on it and on <a href="https://openvibe.link/">openvibe.link</a> (For other people). Tasks run in their own sandbox, without your home folder; lent browsers use your internet. AI models need only the computer’s switch, and answer community requests, labelled Community.`,
        'Spare power, your public internet address (for lent browsers) and the prompts sent to your model. Switching off stops new work.'],
];
function whereItRuns() {
    const ring = (cls, [icon, title, tag, tone], inner = '') => `<div class="ov-how-ring ov-how-ring--${cls}"><span class="ov-how-ring-h"><i class="ov-how-ic" data-ov-icon="${icon}" aria-hidden="true"></i><b>${title}</b><em class="ov-how-tag ov-how-tag--${tone}">${tag}</em></span>${inner}</div>`;
    const ways = whereWays();
    const [you, friends, all] = ways;
    return P('The sites run on OpenVibe’s <b>main server</b>, rented at OVH in the United States; heavy work like coding and AI runs on its <b>official nodes</b>. <b>Shared nodes</b> are computers people lend through Link; your jobs and desks use one only if you turn on <b>Use community machines too</b> in <a href="https://openvibe.network/my/machines">Your machines</a>; AI, only if a request asks for them. With Link, your own computer works three ways, each wider one off until you switch it on:')
        + `<figure class="ov-how-where" role="img" aria-label="OpenVibe’s main server and official nodes serve everyone. With Link, your computer works for just you, or also for friends you pick, or also for everybody, as a shared node.">`
        + `<div class="ov-how-where-ov"><span><i class="ov-how-ic" data-ov-icon="server" aria-hidden="true"></i>Main server</span><span><i class="ov-how-ic" data-ov-icon="cpu" aria-hidden="true"></i>Official nodes</span><small>OpenVibe’s, for everyone</small></div>`
        + ring('all', all, ring('friends', friends, ring('you', you)))
        + `</figure>`
        + `<ol class="ov-how-ways">${ways.map(([icon, title, , , body, shares]) => `<li><i class="ov-how-ic" data-ov-icon="${icon}" aria-hidden="true"></i><div><b>${title}.</b> ${body}<p class="ov-how-shares"><b>Shares:</b> ${shares}</p></div></li>`).join('')}</ol>`;
}

// 12-23 (the owner approved the words): two cards after "Everything is open". "Found something? Say so" is the owner's
// wording, word for word, naming nobody. "Why it's open" says what is public, what our AI does with it, which company
// sees what, and where the switches are, each with its link. Its facts are the privacy policy's own ("What we collect",
// "Who we share with", above, linked to the site's own sections) and the switches this page already names; a paste on
// Community can be public, unlisted or private (OpenVibe.Community server/app.js GET|POST /new).
const FOUND_TITLE = 'Found something? Say so';
const OPEN_TITLE = 'Why it’s open';
const ON_THE_RECORD = 'https://openvibe.blog/@openvibe/series/on-the-record';
const LIVE_PRIVACY = 'https://openvibe.live/privacy';
// The three places are 44 px chips under the sentence rather than links inside it: a tap on the edge of a link in a
// sentence lands on the next line. The last words are the one link in the closing line, kept on one line.
const SAY_TO = [['ticket', 'https://openvibe.help/tickets/new', 'OpenVibe.Help'], ['clipboard', 'https://openvibe.community/new', 'OpenVibe.Community'], ['chat', 'https://openvibe.chat/', 'OpenVibe.Chat']];
function foundSomething() {
    return `<div class="ov-how-say">` + P('The code is public, so people find things. Send it to OpenVibe.Help, drop an unlisted paste on OpenVibe.Community, or say it in OpenVibe.Chat. We fix it, say what changed, and put your name on it if you want. If you’d rather go on a stream with it, that’s fine too. We’ll answer with links.')
        + `<span class="ov-how-open-links ov-how-say-to">${SAY_TO.map(([icon, href, label]) => `<a href="${href}"><i class="ov-how-ic" data-ov-icon="${icon}" aria-hidden="true"></i>${label}</a>`).join('')}</span>`
        + `<p class="ov-how-say-end">Loud is fine. Rude is fine. Wrong gets an answer, in public, with links. <a href="${ON_THE_RECORD}">Here’s what that looks like</a>.</p></div>`;
}
// 12-26 (the owner: "credit them on how it works … since they did this the right way"): the names "Found something?" promises,
// newest first, spelled the way each person asked for. A name goes here when the fix is live, never before.
const THANKS_TITLE = 'Names on the fixes';
const THANKS = [
    { name: 'Erlend Røsvik', at: 'Intelliapp AS', site: 'https://estr.no/en', date: ['2026-12-26', 'December 26, 2026'], where: 'OpenVibe.Zone',
        what: 'Someone who left a project could still open the details page of the storage zones they had made there, and share that page on. Never the files inside. Erlend’s team found it in the code, proved it in their own lab, and wrote to us first, with the steps and an idea for the fix. Fixed the same day. Nobody was affected.',
        links: [['https://openvibe.blog/@openvibe/somebody-found-a-real-one', 'The story'], ['https://github.com/OpenVibers/OpenVibe.Zone/pull/483', 'The fix']] },
];
function thanks() {
    return P('People who found something real and told us first.')
        + `<ul class="ov-how-open ov-how-thanks">${THANKS.map((t) => `<li><span class="ov-how-tile"><i data-ov-icon="star" aria-hidden="true"></i></span><span class="ov-how-open-txt"><b>${esc(t.name)}</b><small>${esc(t.at)} · ${esc(t.where)} · <time datetime="${t.date[0]}">${t.date[1]}</time></small><span>${t.what}</span><span class="ov-how-open-links">${[...t.links, [t.site, t.at]].map(([href, label]) => `<a href="${esc(href)}">${esc(label)}</a>`).join('')}</span></span></li>`).join('')}</ul>`;
}
// 12-23 (the owner: "He spent two days reading my docs out loud. Now he's in them." "double down on this"): what one critic
// typed in public, beside what came back, each chat quote linked to its line in the public chat log. The posts come from
// the blog (recordPosts), names included; this code names nobody.
const RECORD_TITLE = 'Our toughest reader';
const LOG = 'https://openvibe.chat/logs/m/';
const SAID = [
    ['“Reported for running a botnet”', 'l21833', 'ChatGPT, asked about it live on the critic’s own screen', '“No supporting evidence found.”', 'Nothing here runs on your computer for other people unless you install Link, pair it and switch lending on.', ['#where', 'Where your things run']],
    ['“he wants to use your compute”', 'l21123', 'What watching really uses', 'Your browser, to play a video.', 'Lending is a separate app, and every lending switch starts off.', ['https://github.com/OpenVibers/OpenVibe.Link', 'Read the app']],
    ['“it’s breaking TOS with AI providers”', 'l21127', 'ChatGPT again, same screen', '“Requires additional evidence.”', 'Our products use normal API keys. Your own key runs on your account, on that company’s terms.', ['https://openvibe.exchange/', 'See the models']],
    ['“scan if my computer’s being hijacked”', null, 'Grok, one minute later', '“I found no sign that another entity is currently controlling this PC.”', 'It was a giant ChatGPT window. The critic had ordered it.', null],
];
function onTheRecord(site) {
    const posts = Array.isArray(site.record) ? site.record : [];
    const cards = `<div class="ov-how-record">${posts.map((p) => `<a class="ov-how-post" href="${esc(p.url)}">${p.picture ? `<img src="${esc(p.picture)}" alt="" width="1600" height="900" loading="lazy" decoding="async">` : ''}<span class="ov-how-post-t"><b>${esc(p.title)}</b><span>${esc(p.summary)}</span><em>Read it</em></span></a>`).join('')}</div>`;
    return P('One streamer spent two days reading these docs out loud, live, looking for the catch. Fair enough: that is what they are for. Now they have a chapter about it.')
        + (posts.length ? cards : `<p class="ov-how-say-end"><a href="${ON_THE_RECORD}">Read the whole story, with receipts</a></p>`)
        + `<p class="ov-how-said-more"><b>What was said, and what came back:</b></p>`
        + `<ol class="ov-how-said">${SAID.map(([said, ref, who, back, plain, link]) => `<li><div class="ov-how-said-q"><small>${ref ? 'Typed in a public chat' : 'Typed to Grok, live on stream'}</small><b>${said}</b>${ref ? `<a href="${LOG}${ref}">See the line</a>` : ''}</div>`
            + `<div class="ov-how-said-a"><small>${who}</small><b>${back}</b><span>${plain}</span>${link ? `<a href="${link[0]}">${link[1]}</a>` : ''}</div></li>`).join('')}</ol>`
        + '<p class="ov-how-say-end">Found something real? <a href="#found">Say so</a>, and your name goes <a href="#thanks">on the fix</a> instead.</p>';
}
function whyOpen(site) {
    // A row cites this site's own privacy section only when that section says what the row says: the shared policy
    // differs by profile, and on Network, Chat, Codes and Coupons "What we collect" says nothing about AI and "Who we
    // share with" names no payment or AI company. Where this site's policy is silent, the row cites OpenVibe.Live's
    // privacy policy, which states both (its "AI & Transcription", "Payments" and "Who we share with").
    const sections = privacy(site);
    const ids = sectionIds(sections);
    const text = (h) => { const i = sections.findIndex(([x]) => x === h); return i < 0 ? null : [`/privacy#${ids[i]}`, sections[i][1].replace(/<[^>]+>/g, ' ')]; };
    const cite = (h, ...facts) => { const t = text(h); return t && facts.every((re) => re.test(t[1])) ? [[t[0], h]] : null; };
    const elsewhere = [LIVE_PRIVACY, 'OpenVibe.Live privacy'];
    const aiLinks = cite('What we collect', /\bAI\b/) || [elsewhere];
    const whoLinks = cite('Who we share with', /payment processors/i, /AI providers/i)
        || [...(cite('Who we share with', /OVH/, /Cloudflare/) || []), elsewhere];
    const rows = [
        ['globe', 'What is public here', 'All the code, the open numbers and the list of machines that serve everyone. What you stream or post in public is public too; an unlisted paste is for anyone with its link.',
            [['https://git.openvibe.codes/', 'OpenVibe Git'], ['https://github.com/OpenVibers', 'GitHub'], ['/stats', 'Open numbers'], ['https://openvibe.bot/api/v1/nodes', 'Machine list']]],
        ['robot', 'What our AI does with it', 'Public streams and chat can be turned into captions, highlights and summaries by AI. What you send to an AI feature goes to the model that answers it, or to your own computer if you pick that.',
            aiLinks],
        ['server', 'Which company sees what', 'OVH runs our servers in the United States. Cloudflare sits in front and sees the traffic. Media is kept on Backblaze B2 or Cloudflare R2. A payment company sees your card; we see only the receipt. An AI company sees what is sent to its model. An email service sends account email.',
            whoLinks],
        ['sliders', 'Where your switches are', 'Community machines: Your machines. Lending: Link on that computer, and openvibe.link. Where your agents browse from: Link’s browsing settings. Your history: pause or clear it. The page count: Global Privacy Control turns it off.',
            [['https://openvibe.network/my/machines', 'Your machines'], ['https://openvibe.link/', 'Lending'], ['https://openvibe.link/#browsing', 'Browsing'], ['https://openvibe.network/history', 'History']]],
    ];
    return P('Open means you can check us. Here is what that covers, with a link for each.')
        + `<ul class="ov-how-open">${rows.map(([icon, title, body, links]) => `<li><span class="ov-how-tile"><i data-ov-icon="${icon}" aria-hidden="true"></i></span><span class="ov-how-open-txt"><b>${title}</b><span>${body}</span><span class="ov-how-open-links">${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</span></span></li>`).join('')}</ul>`
        + aiCompanyList(site);
}

function howItWorks(site = {}) {
    const S = [];
    const live = site.machines && Array.isArray(site.machines.nodes) ? site.machines : null;
    // 12-18 (the owner: "missing official node info"; Link "hyper fixates on running on others … you also use it to run on
    // yours, which is one of the coolest features"; "the sharing with friends aspect … a social network type aspect";
    // "it sounds a little scary as is"): the flow names the official nodes, Link leads with your own computers, friends
    // come before strangers, and the page says each thing once.
    S.push(['At a glance', `<div class="ov-how-flow" role="list" aria-label="Where your requests go">${[
        ['globe', 'Your browser', 'Watch, chat, post and play. Nothing is installed.', 'Always', 'on'],
        ['server', 'OpenVibe servers', 'The sites, on a server rented at OVH in the United States, with Cloudflare in front.', 'Official', ''],
        ['cpu', 'Official nodes', 'OpenVibe’s own machines, at home and rented, doing the heavy work: coding, agents’ browsers, AI.', 'Official', ''],
        ['computer', 'Your computers', 'Paired with the Link app: your agents and models on your own hardware, reachable from anywhere.', 'If you install it', 'off'],
        ['members', 'Friends and community', 'Computers people chose to share: with you, or with everyone.', 'If you choose them', 'off'],
    ].map(([icon, title, body, tag, tone], i) => `${i ? '<span class="ov-how-joint" aria-hidden="true"></span>' : ''}<div class="ov-how-step${tone === 'off' ? ' ov-how-step--opt' : ''}" role="listitem"><span class="ov-how-tile"><i data-ov-icon="${icon}" aria-hidden="true"></i></span><b>${title}</b><span>${body}</span><em class="ov-how-tag${tone ? ` ov-how-tag--${tone}` : ''}">${tag}</em></div>`).join('')}</div>`
        + P(`OpenVibe is an independent, open-source network: live streaming, chat and friends, a feed, AI agents, coding, tools, games and more, on one account. All of its code is public at <a href="https://github.com/OpenVibers">github.com/OpenVibers</a>. It began as one developer\'s passion project, a community has grown around it, and it is still paid for out of pocket, built for the people who use it rather than for growth. The plan is for it to become both a small company (an LLC) and a nonprofit, charitable side.`)]);
    // Its own anchor (#where), so the numbered ones readers already link to (#s2 "Seven things to know" …) stay put.
    S.push([WHERE_TITLE, whereItRuns(), 'where']);
    S.push(['Seven things to know', `<ol class="ov-how-check">${[
        ['code', '<b>Everything is open source.</b> The code is at <a href="https://github.com/OpenVibers">github.com/OpenVibers</a>, so you can read what a page does instead of guessing.'],
        ['play', `<b>Watching and chatting install nothing.</b> Just watching a stream or reading chat does not turn on your camera or microphone. You can choose to use them in the broadcaster, including its preview, or use the <a href="${ghLine('OpenVibe.Shared', 'ov-composer.js', 1263, 1285)}">composer camera</a> to take a photo or clip for a post. Tap a mic to <a href="${ghLine('OpenVibe.Shared', 'ov-composer.js', 981, 1000)}">dictate a message</a>, <a href="${ghLine('OpenVibe.Shared', 'search.js', 1734, 1746)}">speak a search</a> or <a href="${ghLine('OpenVibe.Shared', 'dock-vibe.js', 346, 375)}">talk to Vibe</a>. Your browser controls permission; when it cannot transcribe speech itself, Vibe can send the short recording to OpenVibe for transcription.`],
        ['link', '<b>Link is the optional app for your own computers.</b> You download the <a href="https://github.com/OpenVibers/OpenVibe.Link">Link app</a>, pair your own computer, and it works for you: your coding agents, your AI models, your robot, reachable from your phone. Sharing it with anyone is a separate switch, off by default. You cannot be opted in to something you never turned on.'],
        ['computer', '<b>Your own hardware, joined to the cloud.</b> Run agents on the computer at home and steer them from your phone, or let them use OpenVibe’s official nodes when it’s off. <a href="https://grok.com/">Grok</a>, <a href="https://claude.com/">Claude</a> and <a href="https://openai.com/codex/">Codex</a> publish their own connectors for the same idea; Link is OpenVibe’s open-source, self-hosted take, with its own code and terms.'],
        ['server', '<b>Lending spare GPU power is normal.</b> Folding@home, BOINC, Salad, CoreWeave and Vast.ai are examples of the wider practice. OpenVibe’s sharing is separate, only where a Link owner turns it on, and always opt-in.'],
        ['server', '<b>OpenVibe can route AI and GPU work.</b> A job can run on its own machines, rented cloud GPUs, or a community machine only when its owner has switched sharing on and its Link serves other people; the dispatcher checks that before dispatch. You can also point Link at your own hardware. The <a href="https://github.com/OpenVibers/OpenVibe.Bot/blob/main/server/jobs/dispatch.js">dispatcher</a>, <a href="https://github.com/OpenVibers/OpenVibe.Bot/blob/main/server/machine-roles.js">machine roles</a> and <a href="https://github.com/OpenVibers/OpenVibe.Network/blob/main/server/connect/apps/ai.js">AI connector</a> are public.'],
        ['check', '<b>If something is wrong, report it.</b> If a line of code does something it should not, tell us through <a href="https://openvibe.help/">openvibe.help</a>; fixes are public.'],
    ].map(([icon, body]) => `<li class="ov-how-check-item"><i class="ov-how-ic" data-ov-icon="${icon}" aria-hidden="true"></i><span>${body}</span></li>`).join('')}</ol>`]);
    S.push([RECORD_TITLE, onTheRecord(site), 'on-the-record']);
    S.push(['What a page does on your device', P(
        `You get a page that plays video, shows chat and runs in your tab. The <a href="${ghLine('OpenVibe.Live', 'public/js/stream-player.js', 2748, 2769)}">player</a> can use your graphics chip for ordinary hardware decoding, the same way other video sites can. Playback stops when you close the tab.`,
        'Watching, reading chat and playing in your browser do not install software on your computer. The only OpenVibe app that lends your computer to other people is Link, and only if you install it and switch lending on.')
        + `<div class="ov-how-tip"><span aria-hidden="true">💡</span><p><b>Check it yourself:</b> while a stream plays, your device shows what each tab or app uses: Shift+Esc in Chrome or Edge, about:processes in Firefox, Activity Monitor on a Mac, or battery use by app in your phone’s settings. You’ll see ordinary video playback.</p></div>`]);
    // 12-13: the machines, live (Bot's public list, read each visit and kept a minute), and official versus community.
    const official = live ? live.nodes.filter((n) => n.official) : [];
    const community = live ? live.nodes.filter((n) => !n.official) : [];
    S.push(['Where OpenVibe runs', P('OpenVibe runs the way a lot of builders run their own setups now: some machines at home, some rented in data centres, all joined up with OpenVibe Link, the same open app anyone can install. The system that powers OpenVibe is the one you can read, line by line, and use yourself. Three kinds of machines, kept apart:')
        + UL([
            '<b>The servers.</b> The sites live on a server rented at OVH in the United States, with Cloudflare in front for security and delivery.',
            '<b>Official nodes.</b> OpenVibe\'s own machines take the heavy work (coding tasks, agents\' browsers, AI models, checks) so the sites stay quick. Only OpenVibe\'s owner can mark a machine official, and every machine that does work for other people is on the public machine list.',
            '<b>Community machines.</b> Other people\'s computers, lent through OpenVibe Link. <b>Everyone starts on official machines only.</b> Your jobs and desks go to a community machine only if you turn that on for yourself, in Your machines on <a href="https://openvibe.network/my/machines">openvibe.network</a>; an AI request goes to one only if it asks for community computers.',
        ])
        + (live ? P(`The last report lists ${official.length} official machine${official.length === 1 ? '' : 's'} serving everyone${community.length ? `, plus ${community.length} community machine${community.length === 1 ? '' : 's'} lent by people who chose to share` : ', with no community machines listed'}. Each line is what that machine's Link last told <a href="https://openvibe.bot/api/v1/nodes">the public machine list</a>. The page caches that list for a minute and keeps the last successful report when a refresh fails:`)
            + (official.length ? `<ul class="ov-legal-machines">${official.map((n) => `<li>${machineLine(n)}</li>`).join('')}</ul>` : '')
            : P('Which machines those are, and whether they are up, is in <a href="https://openvibe.bot/api/v1/nodes">the public machine list</a>.'))
        + P(`For jobs sent through the <a href="${ghLine('OpenVibe.Bot', 'server/jobs/dispatch.js', 127, 136)}">Bot dispatcher</a>, a service’s own job with no person attached is refused on a person’s machine, even if the machine is lending.`,
            `<b>Why community machines are your choice:</b> your job runs in its own sandbox as an unprivileged user. A <a href="${ghLine('OpenVibe.Bot', 'server/jobs/dispatch.js', 63, 80)}">named sandbox</a> can keep the tools and sign-ins you choose to save there for later jobs on that machine. The person who operates that computer could still look inside it, so community machines suit public pages, open code and tests; keep private work on machines you trust. They exist to add room when the official nodes are busy, and to let people with a spare computer help out and earn credits.`)]);
    S.push(['OpenVibe Link: your computers, working for you', P(
        'Link connects your own computers, phones and robots to your account, and out of the box it works for you alone. Think of it as self-hosting without the hassle: your hardware, joined up with OpenVibe’s cloud and reachable from any browser.')
        + `<div class="ov-how-cards">` + UL([
            '<i class="ov-how-ic" data-ov-icon="code" aria-hidden="true"></i><b>Run your coding agents at home.</b> Claude Code, Codex, OpenCode and the rest run on your own computer, with your own plans and keys. Start and follow them from your phone or any browser on <a href="https://openvibe.codes/">openvibe.codes</a>.',
            '<i class="ov-how-ic" data-ov-icon="robot" aria-hidden="true"></i><b>Use your own AI models.</b> Run a model at home with Ollama, LM Studio or llama.cpp and use it from OpenVibe through Link. Nothing is billed for it.',
            `<i class="ov-how-ic" data-ov-icon="computer" aria-hidden="true"></i><b>Give your agents a desk.</b> Your agents can use a browser or desktop on your own computer, only <a href="${ghLine('OpenVibe.Link', 'docs/access-and-agents.md', 3, 19)}">at the access you approve, for the time you choose</a>.`,
            `<i class="ov-how-ic" data-ov-icon="cloud" aria-hidden="true"></i><b>Your agents browse from home.</b> When your agents browse on OpenVibe computers, they can use your own internet while your paired Link is on, so sites see your usual address. That's the starting point if you haven't picked something else (<a href="${ghLine('OpenVibe.Network', 'migrations/0106_own_agent_internet_default_on.sql', 1, 5)}">a choice you saved is kept</a>), and it never lends your connection to anyone else. Use <a href="https://openvibe.link/#browsing">Link’s browsing settings</a> to switch to OpenVibe’s internet address, set a monthly limit, or exclude specific sites. Choosing which machine runs a job is a separate setting.`,
        ]).replace(/<li>/g, '<li class="ov-how-card">') + `</div>`
        + P('<b>Share with friends.</b> OpenVibe is social: friends, chat, a feed. Your computers can be too, on your terms. Let a friend\'s machine or agent reach yours for the scopes and the time you approve, or publish one thing on your computer, like an app you are building or a home dashboard, to just the people you pick with <a href="https://connect.openvibe.link/">OpenVibe Connect</a>.',
            '<b>Lend to everyone, if you want to.</b> Every way of sharing a computer is set up on that computer itself, and running other people\'s tasks and lending browsers or desktops also need their switch on <a href="https://openvibe.link/">openvibe.link</a> (Your machines, For other people). Each can be switched off at any time. Paid work can earn credits after it runs; volunteering an AI model earns kudos instead.')
        + `<div class="ov-how-cards">` + UL([
            `<i class="ov-how-ic" data-ov-icon="code" aria-hidden="true"></i><b>Help run other people's coding tasks.</b> Each shared Linux job runs as an unprivileged user inside a <a href="${ghLine('OpenVibe.Link', 'internal/worker/sandbox_linux.go', 142, 182)}">separate sandbox</a>, not in your desktop session. The worker does not mount your home folder or <a href="${ghLine('OpenVibe.Link', 'internal/worker/worker.go', 601, 607)}">load your plan sign-ins</a> for someone else's job. A job sees the inputs it is given, configured mounts and what its requester saved in that job's named sandbox, and if it may go online it reaches allowed public destinations, never your home network.`,
            `<i class="ov-how-ic" data-ov-icon="computer" aria-hidden="true"></i><b>Lend a browser desk to other people’s agents.</b> Each browser gets its own sandbox and temporary files, with limited read-only access to system and browser files; your home folder and Link settings are not mounted. It reaches the public internet, never your local network, and when it uses your connection, the websites it visits see your connection's public address. The <a href="${ghLine('OpenVibe.Link', 'docs/computer.md', 470, 486)}">shared browser-desk docs</a> describe this mode; they do not describe whole-desktop lending.`,
            `<i class="ov-how-ic" data-ov-icon="robot" aria-hidden="true"></i><b>Share your AI models.</b> Your computer answers only requests that allow community computers, and every answer is labelled Community. The requester's prompt is sent to your model. By default your <a href="${ghLine('OpenVibe.Link', 'docs/ai.md', 109, 134)}">offer pauses while you use the computer</a>.`,
        ]).replace(/<li>/g, '<li class="ov-how-card">') + `</div>` + P('Borrowing a community machine and lending yours are separate choices. Lending starts off, and turning a lending switch off stops new work of that kind going to your computer.')]);
    S.push(['Common questions', faq(HOW_FAQ)]);
    S.push(['Everything is open', P(
        `The code is public on <a href="https://git.openvibe.codes/">OpenVibe Git</a>, OpenVibe's own forge, and mirrored at <a href="https://github.com/OpenVibers">github.com/OpenVibers</a>. Want to see the numbers? <a href="https://openvibe.report/traffic">openvibe.report</a> shows aggregate traffic from our server logs, with people, bots and recognized AI crawlers shown separately. You can see the last reported machine counts above.${site.id === 'network' ? ` And what the network's AI agents and tools did, in published anonymous aggregates one completed hour at a time, is at <a href="https://openvibe.network/ai">AI at work</a>.` : ''}`)
        + P('<b>Read the code:</b> the exact lines behind the main claims on this page, pinned to a commit, on OpenVibe Git and on GitHub.')
        + `<ul class="ov-how-code">${HOW_READ.map(([icon, title, body, repo, path, a, b]) => `<li><span class="ov-how-tile"><i data-ov-icon="${icon}" aria-hidden="true"></i></span><span class="ov-how-code-txt"><b>${title}</b><small>${body}</small><code>${repo.replace('OpenVibe.', '')} · ${path.split('/').pop()}:${a}${b !== a ? `–${b}` : ''}</code><span class="ov-how-code-links"><a href="${forgeLine(repo, path, a)}">OpenVibe Git</a><a href="${ghLine(repo, path, a, b)}">GitHub</a></span></span></li>`).join('')}</ul>`]);
    // Their own anchors, like #where, so every numbered one after them stays where readers linked it.
    S.push([OPEN_TITLE, whyOpen(site), 'why-open']);
    S.push([FOUND_TITLE, foundSomething(), 'found']);
    S.push([THANKS_TITLE, thanks(), 'thanks']);
    S.push(['Money', P(
        `${FREE_WHILE_BUILT} Some things cost real money to run, like AI models and rented graphics cards: OpenVibe pays for them for now, and AI comes with a free allowance every day.`)]);
    // 12-23: a ticket needs no account (OpenVibe.Help#536, "Send it without an account" on /tickets/new, a private link
    // to read the answer), so neither this list nor the terms' "Tell us first" says it needs a sign-in.
    // 12-18 (the owner: "reorder … ticket first … the email … DM Alex directly … a link that opens DMs with me … any
    // OpenVibe chat … that's like a last idea"): the ways to reach us, best first.
    S.push(['Questions', P('Something unclear, or something wrong? The quickest ways to us, best first:') + `<ol class="ov-how-ask">${[
        ['ticket', `<b>Open a ticket</b> on <a href="https://openvibe.help/tickets/new">OpenVibe.Help</a>. No account needed: send it without one and keep the private link to read the answer. Signed in, you follow it in your account.`],
        ['mail', `<b>Email us</b> at <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.`],
        ['chat', `<b>Message Alex directly</b> on <a href="https://openvibe.chat/messages/new?to=alex">OpenVibe.Chat</a> (an anon signs in first).`],
        ['members', '<b>Ask in any OpenVibe chat</b>: someone usually knows.'],
    ].map(([icon, body]) => `<li class="ov-how-ask-item"><i class="ov-how-ic" data-ov-icon="${icon}" aria-hidden="true"></i><span>${body}</span></li>`).join('')}</ol>`
        + P('If a line of code ever does something this page says it does not, that is a bug: tell us and it gets fixed in public.')]);
    return S;
}

/** The open numbers, in words: what the live page at /stats shows, where it comes from, and how to reuse it. */
function stats(site) {
    const n = esc(site.name);
    const api = 'https://openvibe.network/api/v1/stats';
    return [
        ['What the numbers are', P(`<a href="/stats">${n}'s open numbers</a> are every OpenVibe site's page views, people, streams, OpenCoins and traffic, side by side, over the last 7, 30 or 90 days. Each site shows the same numbers on its own /stats page.`)],
        ['Where they come from', P('OpenVibe.Network counts them and publishes them every five minutes. Page views are counted on the page without cookies; accounts and OpenCoins come from the network\'s own records; requests, speed and errors from the servers. Nothing identifies a person.')],
        ['Use them yourself', P(`The same numbers are open as JSON at <a href="${api}"><code>${api}</code></a> (add <code>?days=7</code>, <code>30</code> or <code>90</code>), and the daily page views as CSV at <a href="${api}/pageviews.csv"><code>${api}/pageviews.csv</code></a>. They are free to reuse; say where they came from.`)],
    ];
}

const BUILDERS = { terms, privacy, dmca, refunds, contact, 'how-it-works': howItWorks, stats };

/** { title, description, sections: [[heading, html, anchor?]], updated } for one document of one site (site.machines: machineFacts(), site.record: recordPosts(), site.aiCompanies: aiCompanies()). */
function build(kind, site) {
    if (!BUILDERS[kind]) throw new Error('Unknown legal document: ' + kind);
    const s = Object.assign({ profile: 'info' }, site);
    const upd = updatedOf(s.profile, kind);
    return { kind, title: `${TITLES[kind]} — ${s.name}`, heading: TITLES[kind],
        description: { 'how-it-works': 'What OpenVibe is, what a page does on your device, where it runs, and what can be shared, only if you choose to.', stats: `Every OpenVibe site's page views, people, streams, OpenCoins and traffic, open to everyone and free to reuse as JSON or CSV.`, terms: `The rules for using ${s.name}, in plain language.`, privacy: `What ${s.name} collects, why, and the choices you have.`, dmca: `How to report copyright infringement on ${s.name}, and how to respond to a report.`, refunds: `How refunds work for purchases on ${s.name} and every OpenVibe site.`, contact: `How to reach the people behind ${s.name}: support, business, security, abuse and copyright.` }[kind],
        updated: upd[0], updatedText: upd[1], sections: BUILDERS[kind](s) };
}

/** The anchor of each section: its own when it names one, else s1, s2 … among the numbered ones (one rule for the page
 *  and for every link into it). */
function sectionIds(sections) {
    let n = 0;
    return sections.map(([, , id]) => id || `s${++n}`);
}

/** Article markup only, for sites that wrap it in their own layout. */
function article(kind, site) {
    const d = build(kind, site);
    const others = Object.keys(TITLES).filter(k => k !== kind);
    const how = kind === 'how-it-works';
    // A section may name its own anchor; the rest are numbered s1, s2 … among themselves, so adding a named one never
    // moves a numbered anchor someone already linked to.
    const ids = sectionIds(d.sections);
    const toc = how
        ? `<nav class="ov-how-toc" aria-label="On this page">${d.sections.map(([h], i) => `<a href="#${ids[i]}">${esc(h)}</a>`).join('')}</nav>`
        : `<nav class="ov-legal-toc" aria-label="On this page"><ol>${d.sections.map(([h], i) => `<li><a href="#${ids[i]}">${esc(h)}</a></li>`).join('')}</ol></nav>`;
    const hero = how ? `<p class="ov-how-lede">OpenVibe is open source and built in the open. Here’s how it works, in plain words, with links to the code.</p>
<ul class="ov-how-pillars">${HOW_PILLARS.map(([icon, title, body]) => `<li><span class="ov-how-tile"><i data-ov-icon="${icon}" aria-hidden="true"></i></span><div><b>${title}</b><span>${body}</span></div></li>`).join('')}</ul>` : '';
    const html = `<article class="ov-legal${how ? ' ov-legal--how' : ''}"><p class="ov-legal-kicker">${esc(site.name)}</p><h1>${esc(d.heading)}</h1>${how ? '' : `<p class="ov-legal-date">Last updated <time datetime="${d.updated}">${d.updatedText}</time></p>`}
${hero}${toc}
${d.sections.map(([h, html], i) => `<section><h2 id="${ids[i]}">${how ? `<span class="ov-how-htile"><i data-ov-icon="${HOW_ICONS[h] || 'info'}" aria-hidden="true"></i></span>` : ''}${esc(h)}</h2>${html}</section>`).join('\n')}
<nav class="ov-legal-more" aria-label="Other policies">${others.map(k => `<a href="/${k}">${esc(TITLES[k])}</a>`).join('')}<a href="https://openvibe.network/">About OpenVibe</a></nav></article>`;
    return require('./link-names').html(html);   // 12-18: GitHub, PayPal … as their sites write them
}

const HOW_ICONS = { 'At a glance': 'map', [WHERE_TITLE]: 'members', 'Seven things to know': 'list', 'What a page does on your device': 'play', 'Where OpenVibe runs': 'server',
    'OpenVibe Link: your computers, working for you': 'computer', 'Common questions': 'help',
    'Everything is open': 'code', [OPEN_TITLE]: 'shield', [FOUND_TITLE]: 'bug', [THANKS_TITLE]: 'star', [RECORD_TITLE]: 'megaphone', 'Money': 'coin', 'Questions': 'chat' };
/** The four promises at the top of How OpenVibe works (12-17: the owner asked for it to read positive, with icons). */
const HOW_PILLARS = [
    ['globe', 'Just watch, chat and play', 'Visiting a site never uses your computer for anyone else. A page runs in your tab, like any website.'],
    ['shield', 'Sharing is yours to switch on', 'Your computer is not lent to anyone unless you turn lending on, in OpenVibe Link, a separate app you install yourself.'],
    ['lock', 'Your information is not for sale', 'We do not sell or rent personal information, and there are no ad trackers (<a href="/privacy">Privacy Policy</a>).'],
    ['code', 'Every line is open', 'All of it is public on <a href="https://git.openvibe.codes/">OpenVibe Git</a> and <a href="https://github.com/OpenVibers">GitHub</a>. If anything here isn’t true, it’s a bug.'],
];
/** Read the code: the files behind the page's main claims. */
const HOW_PIN = { 'OpenVibe.Link': '357e24ce5d288765de035a32e7fa3c508372e47f', 'OpenVibe.Bot': 'eb91e24c8851c8c5a1692fcc214b2e9dbdf097e8',
    'OpenVibe.Network': '36772d9a957c08f5bf656bdcdcda11578ce293ef', 'OpenVibe.Live': '73544e0b07b301255e1e5f941db1110466b660f2',
    'OpenVibe.Shared': '66ca3badf6f6309c3db09a62433df19ecfce6b20', 'OpenVibe.Report': '28f0e13b351d070a112fef7967b857114c698003' };
/** Read the code: the exact lines behind the page's main claims, pinned to a commit, on GitHub and on OpenVibe's own forge. */
const HOW_READ = [
    ['shield', 'Shared jobs get their own sandbox', 'Own network, users and processes', 'OpenVibe.Link', 'internal/worker/sandbox_linux.go', 753, 754],
    ['lock', 'The sandbox root is read-only', 'Link detaches the host root, then remounts the sandbox root read-only', 'OpenVibe.Link', 'internal/worker/sandbox_linux.go', 222, 234],
    ['server', 'The dispatcher checks before sending', 'It refuses other people’s jobs when the machine is not lending', 'OpenVibe.Bot', 'server/jobs/dispatch.js', 212, 215],
    ['globe', 'How a shared browser desk connects', 'Public internet access excludes the host and its local network', 'OpenVibe.Link', 'internal/worker/egress_linux.go', 24, 47],
    ['list', 'The public machine list', 'Official machines by name; community machines unnamed', 'OpenVibe.Bot', 'server/api/v1.js', 913, 936],
    ['computer', 'Your lending switches', 'What each switch shares, by name', 'OpenVibe.Network', 'public/js/my/machines.js', 223, 226],
    ['cloud', 'Your agents browse from home first', 'Switch to OpenVibe’s internet address in Link’s browsing settings', 'OpenVibe.Network', 'server/link/egress.js', 29, 42],
    ['link', 'Only your paired devices are considered', 'Routing checks the owner, device availability and saved preference', 'OpenVibe.Network', 'server/link/egress.js', 65, 74],
    ['chart', 'How we count traffic', 'Requests from server logs are grouped, not published one by one', 'OpenVibe.Report', 'server/traffic/collect.js', 84, 103],
];
const ghLine = (repo, path, a, b) => `https://github.com/OpenVibers/${repo}/blob/${HOW_PIN[repo]}/${path}#L${a}${b && b !== a ? `-L${b}` : ''}`;
const forgeLine = (repo, path, a) => `https://git.openvibe.codes/openvibers/${repo.toLowerCase()}/blob?ref=${HOW_PIN[repo]}&path=${encodeURIComponent(path)}#L${a}`;
/** Common questions, answered from the code. */
const HOW_FAQ = [
    ['Can visiting an OpenVibe site use my computer for someone else?', 'No. A page plays video, shows chat and runs in your tab, like any website. No site has a path that lends your device to anyone: sharing a computer is only possible with the separate Link app, which you install and switch on yourself.'],
    ['Is any sharing on by default?', 'No. Running tasks for others, lending a browser or desktop, and offering AI models all start off. Borrowing a community computer is a separate choice. By default, your own agents can browse through your paired computer when Link is online. You can turn this off and use OpenVibe’s internet address instead. This never lends your connection to anyone else.'],
    ['What can a shared job see on my computer?', 'It runs in its own sandbox, not as you. An ordinary shared job does not mount the lender\'s home or load their plan sign-ins. Files sent to the job, configured mounts and sign-ins saved in the requester\'s named sandbox are different: the job can use those. If you borrow a machine, remember its operator can inspect the workload.'],
    ['Is this like other apps people already use?', 'Yes, three kinds. Using Link for yourself is like Claude, Codex and Grok connecting AI agents to your own computer, or a home server you can reach from anywhere. Sharing with friends is like sharing one app or machine with people you pick. Lending to everyone is like Folding@home and BOINC lending spare power to science, Salad paying for idle graphics cards, and Honeygain and Grass sharing bandwidth. OpenVibe Link is our open-source option for all three. Pairing a device for yourself does not lend it to anyone.'],
];
const faq = (items) => `<div class="ov-how-faq">${items.map(([q, a]) => `<details><summary><span>${q}</span><i data-ov-icon="arrow-down" aria-hidden="true"></i></summary><div>${P(a)}</div></details>`).join('')}</div>`;
const HOW_CODE = {
    'What a page does on your device': 'https://github.com/OpenVibers/OpenVibe.Live/blob/main/public/js/stream-player.js',
    'Where OpenVibe runs': 'https://github.com/OpenVibers/OpenVibe.Bot/blob/main/server/api/v1.js',
    'OpenVibe Link: your computers, working for you': 'https://github.com/OpenVibers/OpenVibe.Link',
    'Everything is open': 'https://github.com/OpenVibers',
};
const CSS = `*{box-sizing:border-box}body{margin:0;background:var(--bg-primary,#0a0f18);color:var(--text-primary,#e6edf7);font:400 16px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.ov-legal{max-width:760px;margin:0 auto;padding:40px 20px 24px}.ov-legal-kicker{margin:0;font-size:13px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--accent-light,var(--accent,#60a5fa))}
.ov-legal h1{font-size:clamp(28px,4.5vw,40px);letter-spacing:-.03em;line-height:1.1;margin:6px 0 4px}.ov-legal-date{color:var(--text-muted,#7d8aa0);font-size:14px;margin:0 0 28px}
.ov-legal-toc{margin:0 0 8px;padding:14px 18px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:12px;background:var(--bg-secondary,#111826)}.ov-legal-toc ol{margin:0;padding-left:20px;columns:2 220px;column-gap:28px}.ov-legal-toc li{margin:3px 0;font-size:14px;break-inside:avoid}.ov-legal-toc a{text-decoration:none}.ov-legal section{scroll-margin-top:80px}
.ov-legal h2{font-size:19px;margin:30px 0 8px;letter-spacing:-.01em}.ov-legal p,.ov-legal li{color:var(--text-secondary,#a8b3c4)}.ov-legal li{margin:6px 0}.ov-legal b{color:var(--text-primary,#e6edf7)}
.ov-legal-keep table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:15px}.ov-legal-keep th,.ov-legal-keep td{padding:10px 12px;border-bottom:1px solid var(--border,rgba(255,255,255,.1));text-align:left;vertical-align:top;overflow-wrap:anywhere;color:var(--text-secondary,#a8b3c4)}.ov-legal-keep th{width:36%;color:var(--text-primary,#e6edf7)}.ov-legal-keep thead th{font-size:13px;color:var(--text-muted,#7d8aa0)}
.ov-legal-machines{padding-left:20px}.ov-legal-up{color:var(--success-text,var(--success,#34d399));font-weight:600}
.ov-legal a{color:var(--accent-light,var(--accent,#60a5fa))}.ov-legal code{font-size:13.5px;background:var(--bg-secondary,#111826);padding:1px 6px;border-radius:5px}
.ov-legal-more{display:flex;flex-wrap:wrap;gap:10px;margin-top:40px;padding-top:20px;border-top:1px solid var(--border,rgba(255,255,255,.1))}.ov-legal-more a{padding:8px 14px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:10px;text-decoration:none;font-weight:600;font-size:14px}
.ov-how-ic{display:inline-grid;place-items:center;width:1.35em;height:1.35em;margin-right:.45em;vertical-align:-.22em;color:var(--accent-light,var(--accent,#60a5fa));font-style:normal}
.ov-how-tip{display:flex;gap:10px;margin:14px 0;padding:12px 14px;border:1px solid color-mix(in srgb,var(--accent,#60a5fa) 30%,var(--border,rgba(255,255,255,.1)));border-radius:12px;background:color-mix(in srgb,var(--accent,#60a5fa) 7%,var(--bg-secondary,#111826));color:var(--text-secondary,#a8b3c4)}.ov-how-tip b{color:var(--text-primary,#e6edf7)}
.ov-how-check{list-style:none;padding:0;margin:12px 0;display:grid;gap:10px}.ov-how-check-item{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:12px;background:var(--bg-secondary,#111826);color:var(--text-secondary,#a8b3c4)}.ov-how-check-item .ov-how-ic{margin:2px 0 0;flex:0 0 auto}
.ov-how-ask{list-style:none;padding:0;margin:12px 0;display:grid;gap:8px;counter-reset:ask}
.ov-how-ask-item{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:12px;background:var(--bg-secondary,#111826);color:var(--text-secondary,#a8b3c4)}
.ov-how-ask-item .ov-how-ic{margin:2px 0 0;flex:0 0 auto}
.ov-how-ask-item:first-child{border-color:color-mix(in srgb,var(--accent,#60a5fa) 45%,var(--border,rgba(255,255,255,.1)))}.ov-how-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;margin:14px 0}.ov-how-cards ul{display:contents;list-style:none;padding:0;margin:0}.ov-how-card{padding:14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826)}.ov-how-card h3{margin:0 0 6px;font-size:15px;color:var(--text-primary,#e6edf7)}.ov-how-card p{margin:0;font-size:14px}.ov-how-map{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:16px 0;padding:14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826)}.ov-how-map span{color:var(--text-muted,#7d8aa0)}.ov-how-node{padding:8px 12px;border-radius:10px;background:color-mix(in srgb,var(--accent,#60a5fa) 10%,transparent);font-weight:600}.ov-how-node--dashed{border:1.5px dashed color-mix(in srgb,var(--accent,#60a5fa) 55%,transparent);background:transparent}.ov-how-code{font-size:13px;color:var(--text-muted,#7d8aa0)}
.ov-legal--how{max-width:880px}.ov-legal--how h2{display:flex;align-items:center;gap:12px;font-size:21px;margin:44px 0 12px;scroll-margin-top:84px}
.ov-legal--how .ov-how-ic{width:22px;height:22px;margin:0;vertical-align:middle}
.ov-how-htile,.ov-how-tile{flex:none;display:inline-grid;place-items:center;border-radius:12px;color:var(--accent-light,var(--accent,#60a5fa));background:color-mix(in srgb,var(--accent,#60a5fa) 14%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent,#60a5fa) 26%,transparent)}
.ov-how-htile{width:36px;height:36px}.ov-how-htile .ovg,.ov-how-htile svg{width:20px;height:20px}
.ov-how-tile{width:44px;height:44px}.ov-how-tile .ovg,.ov-how-tile svg{width:24px;height:24px}
.ov-how-lede{font-size:clamp(17px,2.2vw,20px);line-height:1.55;color:var(--text-secondary,#a8b3c4);margin:4px 0 22px;max-width:62ch}
.ov-how-pillars{list-style:none;margin:0 0 26px;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.ov-how-pillars li{display:flex;gap:14px;align-items:flex-start;margin:0;padding:16px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;background:linear-gradient(160deg,color-mix(in srgb,var(--accent,#60a5fa) 9%,var(--bg-secondary,#111826)),var(--bg-secondary,#111826) 60%);animation:ovHowUp .5s var(--ov-ease-out,cubic-bezier(.2,.9,.25,1)) both}
.ov-how-pillars li:nth-child(2){animation-delay:.06s}.ov-how-pillars li:nth-child(3){animation-delay:.12s}.ov-how-pillars li:nth-child(4){animation-delay:.18s}
.ov-how-pillars b{display:block;margin:0 0 4px;font-size:16px;line-height:1.35}.ov-how-pillars span:not(.ov-how-tile){display:block;font-size:14.5px;line-height:1.55;color:var(--text-secondary,#a8b3c4)}
.ov-how-toc{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px;padding:10px 0;scrollbar-width:none;background:color-mix(in srgb,var(--bg-primary,#0a0f18) 88%,transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.ov-how-toc::-webkit-scrollbar{display:none}
.ov-how-toc a{flex:none;display:inline-flex;align-items:center;min-height:36px;padding:0 14px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:999px;color:var(--text-secondary,#a8b3c4);font-size:14px;text-decoration:none;white-space:nowrap;transition:border-color .15s,color .15s,background-color .15s}
.ov-how-toc a:hover{color:var(--text-primary,#e6edf7);border-color:var(--accent,#60a5fa);background:color-mix(in srgb,var(--accent,#60a5fa) 10%,transparent)}
.ov-how-flow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr) 28px) minmax(0,1fr);align-items:stretch;margin:6px 0 18px}
.ov-how-step{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:16px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;background:var(--bg-secondary,#111826);animation:ovHowUp .5s var(--ov-ease-out,cubic-bezier(.2,.9,.25,1)) both}
.ov-how-step:nth-of-type(2){animation-delay:.08s}.ov-how-step:nth-of-type(3){animation-delay:.16s}.ov-how-step:nth-of-type(4){animation-delay:.24s}
.ov-how-step b{font-size:15.5px;line-height:1.3}.ov-how-step span:not(.ov-how-tile){font-size:13.5px;line-height:1.5;color:var(--text-secondary,#a8b3c4)}
.ov-how-step--opt{border-style:dashed;background:transparent}
.ov-how-tag{margin-top:auto;padding:3px 10px;border-radius:999px;font-style:normal;font-size:12px;font-weight:650;color:var(--accent-light,var(--accent,#60a5fa));background:color-mix(in srgb,var(--accent,#60a5fa) 14%,transparent)}
.ov-how-tag--on{color:var(--success-text,var(--success,#34d399));background:color-mix(in srgb,var(--success,#34d399) 14%,transparent)}
.ov-how-tag--off{color:var(--text-secondary,#a8b3c4);background:color-mix(in srgb,var(--text-secondary,#a8b3c4) 12%,transparent)}
.ov-how-joint{position:relative;align-self:center;height:2px;background:linear-gradient(90deg,var(--accent,#60a5fa) 50%,transparent 0) 0 0/10px 2px repeat-x;animation:ovHowFlow 1.2s linear infinite;opacity:.7}
.ov-how-joint::after{content:"";position:absolute;right:-1px;top:-4px;border:5px solid transparent;border-left-color:var(--accent,#60a5fa)}
.ov-how-check{grid-template-columns:repeat(2,minmax(0,1fr))}.ov-how-check-item{align-items:flex-start;gap:14px;padding:16px;border-radius:16px;transition:transform .2s var(--ov-ease-out,ease),border-color .2s}
.ov-how-check-item:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent,#60a5fa) 40%,var(--border,rgba(255,255,255,.1)))}
.ov-how-check-item>.ov-how-ic{flex:none;display:grid;place-items:center;width:40px;height:40px;margin:0;border-radius:12px;background:color-mix(in srgb,var(--accent,#60a5fa) 14%,transparent)}
.ov-how-check-item>.ov-how-ic .ovg,.ov-how-check-item>.ov-how-ic svg{width:22px;height:22px}
.ov-how-faq{display:grid;gap:10px}.ov-how-faq details{border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);transition:border-color .2s}
.ov-how-faq details[open]{border-color:color-mix(in srgb,var(--accent,#60a5fa) 40%,var(--border,rgba(255,255,255,.1)))}
.ov-how-faq summary{display:flex;align-items:center;gap:12px;min-height:52px;padding:12px 16px;cursor:pointer;list-style:none;font-weight:600;color:var(--text-primary,#e6edf7)}
.ov-how-faq summary::-webkit-details-marker{display:none}.ov-how-faq summary span{flex:1}
.ov-how-faq summary i{flex:none;display:grid;place-items:center;width:20px;height:20px;color:var(--text-muted,#7d8aa0);transition:transform .2s var(--ov-ease-out,ease)}
.ov-how-faq details[open] summary i{transform:rotate(180deg)}.ov-how-faq details>div{padding:0 16px 6px;animation:ovHowUp .25s ease both}
.ov-how-code{list-style:none;margin:14px 0 0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.ov-how-code li{margin:0}.ov-how-code a{display:flex;gap:12px;align-items:center;height:100%;padding:12px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);text-decoration:none;transition:transform .2s var(--ov-ease-out,ease),border-color .2s}
.ov-how-code a:hover{transform:translateY(-2px);border-color:var(--accent,#60a5fa)}.ov-how-code .ov-how-tile{width:40px;height:40px}
.ov-how-code b{display:block;color:var(--text-primary,#e6edf7);font-size:14.5px}.ov-how-code small{display:block;color:var(--text-secondary,#a8b3c4);font-size:13px;line-height:1.4}
@keyframes ovHowUp{from{opacity:0;transform:translateY(10px)}}@keyframes ovHowFlow{to{background-position:10px 0}}
@media (max-width:760px){.ov-how-flow{grid-template-columns:1fr}.ov-how-joint{justify-self:center;width:2px;height:22px;background:linear-gradient(180deg,var(--accent,#60a5fa) 50%,transparent 0) 0 0/2px 10px repeat-y;animation-name:ovHowFlowY}
.ov-how-joint::after{right:auto;left:-4px;top:auto;bottom:-6px;border-left-color:transparent;border-top-color:var(--accent,#60a5fa)}.ov-how-step{flex-direction:row;flex-wrap:wrap;align-items:center;column-gap:12px}
.ov-how-step b{flex:1;min-width:0}.ov-how-step span:not(.ov-how-tile){flex-basis:100%}.ov-how-step .ov-how-tag{margin-top:2px}
.ov-how-pillars,.ov-how-check{grid-template-columns:1fr}.ov-how-code{grid-template-columns:1fr 1fr}}
@media (max-width:460px){.ov-how-code{grid-template-columns:1fr}}
@keyframes ovHowFlowY{to{background-position:0 10px}}
.ov-how-tile i,.ov-how-tile .ovg{font-size:24px}.ov-how-htile i,.ov-how-htile .ovg{font-size:20px}
.ov-how-check-item>.ov-how-ic{font-size:22px;margin-top:-7px}.ov-how-pillars .ov-how-tile{margin-top:-8px}
@media (max-width:760px){.ov-how-toc{position:sticky;top:0;z-index:2;flex-wrap:nowrap;margin:0 -20px 8px;padding:10px 20px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;background:color-mix(in srgb,var(--bg-primary,#0a0f18) 88%,transparent);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.ov-how-pillars li{padding:12px 14px;gap:12px;border-radius:14px}.ov-how-pillars .ov-how-tile{width:38px;height:38px;margin-top:-4px}.ov-how-pillars b{font-size:15px}.ov-how-pillars span:not(.ov-how-tile){font-size:14px;line-height:1.5}}
.ov-legal--how .ov-how-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.ov-legal--how .ov-how-card{margin:0;padding:16px;border-radius:16px;transition:transform .2s var(--ov-ease-out,ease),border-color .2s}
.ov-legal--how .ov-how-card:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent,#60a5fa) 40%,var(--border,rgba(255,255,255,.1)))}
.ov-legal--how .ov-how-card>.ov-how-ic:first-child{display:grid;place-items:center;width:40px;height:40px;margin:0 0 10px;border-radius:12px;font-size:22px;background:color-mix(in srgb,var(--accent,#60a5fa) 14%,transparent)}
.ov-legal--how .ov-how-card>.ov-how-ic:first-child+b{display:block;margin:0 0 4px;font-size:15.5px}
.ov-how-tag{white-space:nowrap}.ov-how-step .ov-how-tag{white-space:normal}
@media (max-width:760px){.ov-legal--how .ov-how-cards{grid-template-columns:1fr}}
.ov-how-code li{display:flex;gap:12px;align-items:flex-start;padding:14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);transition:transform .2s var(--ov-ease-out,ease),border-color .2s}
.ov-how-code li:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--accent,#60a5fa) 40%,var(--border,rgba(255,255,255,.1)))}
.ov-how-code-txt{display:grid;gap:3px;min-width:0}.ov-how-code code{justify-self:start;margin-top:4px;font-size:12px;color:var(--text-muted,#7d8aa0);overflow-wrap:anywhere}
.ov-how-code-links{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.ov-how-code-links a{display:inline-flex;align-items:center;min-height:30px;padding:0 10px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:999px;font-size:12.5px;font-weight:600;text-decoration:none}
.ov-how-code-links a:hover{border-color:var(--accent,#60a5fa);background:color-mix(in srgb,var(--accent,#60a5fa) 10%,transparent)}
.ov-how-where{margin:14px 0;display:grid;gap:8px}
.ov-how-where-ov{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:10px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826)}
.ov-how-where-ov span,.ov-how-ring-h{display:inline-flex;align-items:center;gap:8px;font-weight:600;color:var(--text-primary,#e6edf7)}
.ov-how-where-ov small{margin-left:auto;font-size:13px;color:var(--text-muted,#7d8aa0)}
.ov-how-ring{min-width:0;padding:8px 10px 10px;border:1.5px dashed color-mix(in srgb,var(--accent,#60a5fa) 45%,var(--border,rgba(255,255,255,.1)));border-radius:16px;background:color-mix(in srgb,var(--accent,#60a5fa) 5%,transparent)}
.ov-how-ring .ov-how-ring{margin-top:8px}.ov-how-ring--you{border-style:solid;border-color:var(--accent,#60a5fa);background:var(--bg-secondary,#111826)}
.ov-how-ring-h{flex-wrap:wrap;gap:6px 10px}.ov-how-ring-h b{font-size:15px}.ov-how-ring .ov-how-tag{margin:0}
.ov-how-ways{list-style:none;margin:12px 0;padding:0;display:grid;gap:10px}
.ov-how-ways>li{display:flow-root;margin:0;padding:12px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);font-size:14.5px;line-height:1.55}
.ov-legal--how .ov-how-ways>li>.ov-how-ic{float:left;display:grid;place-items:center;width:32px;height:32px;margin:0 10px 2px 0;border-radius:10px;font-size:18px;background:color-mix(in srgb,var(--accent,#60a5fa) 14%,transparent)}
.ov-legal .ov-how-shares{margin:6px 0 0;color:var(--text-primary,#e6edf7)}
@media (max-width:760px){.ov-how-ways>li{padding:10px 12px;font-size:14px;line-height:1.45}}
@media (min-width:761px){.ov-how-ways{grid-template-columns:repeat(3,minmax(0,1fr))}.ov-legal--how .ov-how-ways>li>.ov-how-ic{float:none;margin:0 0 8px}}
.ov-how-open{list-style:none;margin:12px 0;padding:0;display:grid;gap:10px}
.ov-how-open>li{display:flex;gap:12px;align-items:flex-start;margin:0;padding:14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);font-size:14.5px;line-height:1.55}
.ov-how-open-txt{display:grid;gap:4px;min-width:0}.ov-how-open-txt>b{font-size:15.5px}
.ov-how-open-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.ov-how-open-links a{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:999px;font-weight:600;text-decoration:none}
.ov-how-open-links a:hover{border-color:var(--accent,#60a5fa);background:color-mix(in srgb,var(--accent,#60a5fa) 10%,transparent)}
.ov-how-say{margin:12px 0;padding:16px 18px;border:1px solid color-mix(in srgb,var(--accent,#60a5fa) 40%,var(--border,rgba(255,255,255,.1)));border-radius:16px;background:color-mix(in srgb,var(--accent,#60a5fa) 7%,var(--bg-secondary,#111826));line-height:1.75}
.ov-how-say p{margin:0}.ov-how-say-to{margin:12px 0}.ov-legal .ov-how-say .ov-how-say-end{margin:0}.ov-legal .ov-how-say-end{margin:12px 0;color:var(--text-primary,#e6edf7);font-weight:600}
.ov-how-say-end a{display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}
.ov-how-thanks b{font-size:18px}.ov-how-thanks small{color:var(--text-muted,#7d8aa0);font-size:13px}.ov-how-thanks time{white-space:nowrap}
@media (min-width:761px){.ov-how-open:not(.ov-how-thanks){grid-template-columns:repeat(2,minmax(0,1fr))}}
.ov-how-ai{list-style:none;margin:12px 0;padding:0;display:grid;gap:10px}
.ov-how-ai>li{display:grid;align-content:start;justify-items:start;gap:4px;min-width:0;margin:0;padding:12px 14px;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:14px;background:var(--bg-secondary,#111826);font-size:14.5px;line-height:1.5;overflow-wrap:anywhere}
.ov-how-ai b{font-size:15.5px;color:var(--text-primary,#e6edf7)}.ov-how-ai small{font-size:13px;color:var(--text-muted,#7d8aa0)}.ov-how-ai .ov-how-open-links{margin-top:2px}
@media (min-width:761px){.ov-how-ai{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ov-how-said{list-style:none;margin:14px 0;padding:0;display:grid;gap:12px}
.ov-how-said>li{display:grid;grid-template-columns:minmax(0,1fr);margin:0;border:1px solid var(--border,rgba(255,255,255,.1));border-radius:16px;overflow:hidden;background:var(--bg-secondary,#111826);font-size:14.5px;line-height:1.5}
.ov-how-said-q,.ov-how-said-a{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;padding:14px 16px}
.ov-how-said-q{background:color-mix(in srgb,#ef4444 11%,transparent)}.ov-how-said-a{border-top:1px solid var(--border,rgba(255,255,255,.1))}
.ov-how-said small{font-size:12.5px;font-weight:600;color:var(--text-secondary,#a8b3c4)}.ov-how-said b{font-size:17px;line-height:1.35;color:var(--text-primary,#e6edf7);overflow-wrap:anywhere}
.ov-how-said-a b{color:var(--accent-light,var(--accent,#60a5fa))}.ov-how-said a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.ov-legal .ov-how-said-more{margin:18px 0 10px;color:var(--text-primary,#e6edf7)}
.ov-how-record{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin:0 0 16px}
.ov-legal .ov-how-post{display:flex;flex-direction:column;min-width:0;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:18px;overflow:hidden;background:var(--bg-secondary,#111826);color:inherit;text-decoration:none;transition:transform .2s var(--ov-ease-out,ease),border-color .2s}
.ov-legal .ov-how-post:hover{transform:translateY(-2px);border-color:var(--accent,#60a5fa)}.ov-legal .ov-how-post:active{transform:scale(.99)}
.ov-how-post img{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;background:var(--bg-tertiary,#1a2436)}
.ov-how-post-t{display:flex;flex-direction:column;gap:8px;padding:14px 16px 16px}.ov-how-post-t b{font-size:18px;line-height:1.3;color:var(--text-primary,#e6edf7)}
.ov-how-post-t span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;font-size:14.5px;line-height:1.5;color:var(--text-secondary,#a8b3c4)}
.ov-how-post-t em{font-style:normal;font-weight:700;color:var(--accent-light,var(--accent,#60a5fa))}
@media (min-width:761px){.ov-how-said>li{grid-template-columns:repeat(2,minmax(0,1fr))}.ov-how-said-a{border-top:0;border-left:1px solid var(--border,rgba(255,255,255,.1))}.ov-how-record{grid-template-columns:repeat(2,minmax(0,1fr))}}
html[data-ov-motion="off"] .ov-legal--how *{animation:none!important;transition:none!important}
html[data-ov-motion="calm"] .ov-how-joint{animation:none}
`;

/**
 * A complete page: shared theme, navbar and footer, readable without JavaScript. The scripts come from the site's own
 * /shared/ (every site serves openvibe-shared there), so the navbar's brand font and icons load from the same origin and
 * no site's CSP has to name openvibe.network for them (11-03: Connect, Cam, Surf, Tips and Zone refused the font).
 */
function page(kind, site) {
    const d = build(kind, site);
    const url = `https://${site.host}/${kind}`;
    let head;
    // The site's share card (11-28: Chat's, Media's, Codes' and Actor's legal pages had no og:image, an SEO left-over).
    let image = null;
    try { image = require('./social').url(site.id || site.service, '/shared'); } catch { image = null; }
    try { head = require('./seo').headTags({ title: d.title, description: d.description, canonical: url, siteName: site.name, type: 'article', ...(image ? { image } : {}) }); }
    catch { head = `<title>${esc(d.title)}</title><meta name="description" content="${esc(d.description)}"><link rel="canonical" href="${url}">`; }
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${head}
${require('./app-icon').headTags({ site: site.id })}
${require('./shell').firstPaint()}
<script src="/shared/theme-loader.js" defer></script><style>${CSS}</style></head><body>
${require('./frame').noscriptNav({ name: site.name })}
<main>${article(kind, site)}</main>${require('./footer-server').ssr({ service: site.service || site.id || 'network', variant: 'compact' })}
<script src="/shared/navbar.js" defer></script><script src="/shared/footer.js" defer></script>${kind === 'how-it-works' ? '<script src="/shared/ov-glyphs.js" defer></script>' : ''}
<script>addEventListener('DOMContentLoaded',function(){var t=null;try{t=(document.cookie.match(/(?:^|; )ov_token=([^;]*)/)||[])[1]||localStorage.getItem('ov_token')}catch(e){}
try{OpenVibeNavbar.init({service:${JSON.stringify(site.service || site.id || 'network')},apiBase:'https://openvibe.network',token:t?decodeURIComponent(t):null})}catch(e){}
try{OpenVibeFooter.init({service:${JSON.stringify(site.service || site.id || 'network')},variant:'compact',mount:'#ov-footer',apiBase:'https://openvibe.network'})}catch(e){}});</script>
</body></html>`;
}

/** Express handler for legal.PATHS. */
function handler(site) {
    const cache = new Map();
    const stats = require('./open-stats').handler(site);
    return function ovLegal(req, res, next) {
        const kind = String(req.path || '').replace(/^\/+|\/+$/g, '');
        if (kind === 'stats') return stats(req, res, next);
        if (!BUILDERS[kind]) return next();
        if (kind === 'how-it-works') {
            Promise.all([machineFacts(), recordPosts(), aiCompanies()]).then(([machines, record, companies]) => {
                const key = `how-it-works@${machines ? machinesCache.at : 0}.${record ? recordCache.at : 0}.${companies ? aiCache.at : 0}`;
                if (!cache.has(key)) { for (const k of cache.keys()) if (k.startsWith('how-it-works@')) cache.delete(k); cache.set(key, page(kind, { ...site, machines, record, aiCompanies: companies })); }
                res.set('Content-Type', 'text/html; charset=utf-8');
                res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=600');
                res.send(cache.get(key));
            }, next);
            return;
        }
        if (!cache.has(kind)) cache.set(kind, page(kind, site));
        res.set('Content-Type', 'text/html; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        res.send(cache.get(kind));
    };
}

const PROFILES = ['streaming', 'tools', 'ugc', 'games', 'hosting', 'account', 'info', 'public', 'service'];

module.exports = { PATHS, TITLES, UPDATED, CONTACT, CONTACT_EMAIL, PROFILES, build, article, page, handler, CSS, machineFacts, recordPosts, aiCompanies };
