'use strict';
// The footer strip's one read (owner, 2026-11-10): openvibe.network GET /api/frame/online fills the strip with who
// was on the network in the last thirty minutes, the live channels, the counts that open what they count and this
// site's own items. The old /api/frame/pulse line is the fallback. Nothing from the read is trusted: every string is
// capped, every link must be https, and a guest is a number.
//   node test/footer-online.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
function load(host = 'openvibe.live') {
    const ctx = vm.createContext({ console, URL, URLSearchParams });   // URL as in every browser: providerOf reads the stream link's host
    ctx.globalThis = ctx; ctx.window = ctx;
    ctx.location = { protocol: 'https:', hostname: host, origin: `https://${host}`, pathname: '/@kim', href: `https://${host}/@kim` };
    ctx.localStorage = { getItem: () => null, setItem() {} };
    vm.runInContext(SRC, ctx);
    return ctx.OpenVibeFooter;
}

const f = load();
const read = {
    updated: '2026-11-10T10:00:00.000Z',
    members: 3, guests: 7, total: 10, more: 2,
    people: [{ name: 'Ann', username: 'ann', avatar: 'https://openvibe.network/avatar/ann?s=64', site: 'Live', doing: 'watching streams' },
        { name: 'Bo<b>b</b>', username: 'bob', avatar: 'javascript:alert(1)', site: 'Games<script>', doing: '<b>doing</b>' }],
    live: { channels: 2, watching: 41, first: [{ name: 'Eve', url: 'https://openvibe.live/@eve' }, { name: 'Fay', url: 'http://evil.example/' }] },
    counts: [
        { id: 'joined', label: 'Joined this week', value: 23, icon: 'members', url: 'https://openvibe.network/stats' },
        { id: 'videos', label: 'Videos today', value: 4, icon: 'video', url: 'https://openvibe.video/' },
        { label: 'Unsafe', value: 1, icon: 'video', url: 'http://openvibe.video/' },
    ],
    items: [
        { label: 'The Rundown', icon: 'news', link: 'https://openvibe.live/rundown', line: 'What streamers talked about' },
        { label: 'Clips', icon: 'clapper', link: 'https://openvibe.live/clips', value: 1284 },
    ],
    sites: 56, views_7d: 81234,
};

// ── the read is cleaned before it reaches a page ──
const clean = f.cleanOnline(read);
assert.deepStrictEqual(clean.people.map((p) => p.username), ['ann', 'bob']);
assert.strictEqual(clean.people[1].avatar, '', 'a picture must be https');
assert.ok(!clean.people[1].site.includes('<'), 'markup is gone');
assert.strictEqual('doing' in clean.people[0], false, 'unverified typical-use doing is not carried for named people');
assert.deepStrictEqual(clean.live.first.map((s) => s.url), ['https://openvibe.live/@eve'], 'an http channel link is dropped');
assert.deepStrictEqual(clean.counts.map((c) => c.link), ['https://openvibe.network/stats', 'https://openvibe.video/'], 'an http count link is dropped');
assert.strictEqual(clean.items.length, 2, 'a site item with no value and no line is dropped, as on the server');
assert.ok(!JSON.stringify(clean).includes('evil.example'));

// ── the strip: the old facts, then who is online, then the counts and the site's own items ──
const html = f.onlineHTML(clean);
// L8 (#927): "2 Live", then the eye and the count; "watching" is read out, not shown.
assert.match(html, /<a class="ovf-tile is-live" href="https:\/\/openvibe\.live\/"><span class="ovf-dot" aria-hidden="true"><\/span><b>2<\/b><span>Live<\/span><small class="ovf-pulse-watch" title="41 watching"><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>41<span class="ovf-sr"> watching<\/span><\/small><\/a>/, 'live is one small tile, with its dot and its way in');
assert.ok(html.indexOf('ovf-who') < html.indexOf('is-live'), 'who is online comes first; live is among the tiles');
assert.ok(html.includes('<b>56</b><span>sites, one account</span>') && html.includes('<b>81k</b><span>page views this week</span>'), 'the old facts are kept, as tiles');
assert.ok(html.includes('href="https://openvibe.network/sites"') && html.includes('href="https://openvibe.report/stats"'), 'the counts open the sites list and every site\'s numbers (4.249.0)');
assert.ok(html.includes('<details class="ovf-who">') && html.includes('<b>10</b> online</span>') && html.includes('data-ov-tip="In the last 30 minutes" data-ov-tip-sub="3 members · 7 anons"'), 'shorthand: the count, with when and who in its tooltip');
assert.ok(html.includes('<p class="ovf-who-when">In the last 30 minutes · 3 members · 7 anons</p>'), 'a press opens the same words (a finger never sees a tooltip)');
assert.ok(!/online in the last 30 min/.test(html), 'the strip itself stays short');
assert.ok(/class="ovf-who-faces" aria-hidden="true"><img src="https:\/\/openvibe\.network\/avatar\/ann\?s=64"[^>]*><i aria-hidden="true">B<\/i>/.test(html), 'a few faces beside the count: a picture, or a first letter where there is none');
assert.ok(html.includes('href="https://openvibe.network/@ann"') && html.includes('https://openvibe.network/avatar/ann?s=64') && html.includes('<small class="ovf-who-what">on Live</small>'), 'a named member links to their profile with neutral presence place copy');
assert.ok(!html.includes('watching streams on Live') && !html.includes('&lt;b&gt;doing'), 'typical-use habits are not claimed as what a named person did');
assert.ok(html.includes('aria-label="Ann, on Live"') && html.includes('title="Ann, on Live"'), 'the chip says the neutral presence place to assistive tech and on hover');
assert.ok(html.includes('<p class="ovf-who-gh">Members here</p>'), 'the open card labels the members list');
assert.ok(html.includes('and 2 more'), 'the rest of the list is a count');
assert.ok(!html.includes('guest') || !/guest[^s]/.test(html.replace(/7 guests/, '')), 'nothing about a guest but the count');
assert.ok(html.includes('href="https://openvibe.network/stats"') && html.includes('23') && html.includes('Joined this week'), 'a count opens what it counts');
assert.ok(html.includes('href="https://openvibe.live/rundown"') && html.includes('What streamers talked about'), 'a site\'s own fixed line');
assert.ok(html.includes('href="https://openvibe.live/clips"') && html.includes('1.3k'), 'a site\'s own number');
assert.ok(html.includes('class="ovf-ic"'), 'a count and an item carry their glyph');
assert.ok(html.includes('data-icon=') === false, 'the glyph is drawn, not left for another script');
assert.ok(!html.includes('http://'), 'no insecure link reaches the page');

// A member who is live now says what they are doing (Streaming) and where (on Live), with the viewers beside it;
// an older read with no `doing` still labels the place instead of leaving a bare site word.
{
    const live = f.onlineHTML(f.cleanOnline({ ...read, people: [
        { name: 'Alex', username: 'alex', site: 'Community', doing: 'streaming', live: true, live_url: 'https://openvibe.live/@alex', viewers: 4, viewers_complete: true },
        { name: 'Nils', username: 'nils', site: 'Network', doing: 'on their account' },
    ] }));
    assert.ok(live.includes('<em class="ovf-who-live">Streaming</em><small class="ovf-who-what">on Live · 4 watching</small>'), 'a live member: Streaming badge, actual provider and viewers');
    assert.ok(live.includes('aria-label="Alex, streaming on Live · 4 watching"'), 'the live member chip says streaming on the stream provider');
    assert.ok(live.includes('href="https://openvibe.live/@alex"'), 'a live member links to their channel');
    assert.ok(live.includes('<small class="ovf-who-what">on Network</small>'), 'neutral presence copy names the last site');
    assert.ok(!live.includes('on Community') && !live.includes('on their account'), 'last-site or typical-use labels cannot become a live provider or activity');
    assert.ok(!live.includes('<em class="ovf-who-live">Live</em>'), 'the bare "Live" word beside a name is gone');
}
// Review of #925 (3): Network's /online passes Live's raw viewer count; "N watching" is said only for a count Network marks
// complete (viewers_complete, as /pulse's live list does). (4): only a stream host names the provider: an
// openvibe.network (or any other OpenVibe) link is never "on Network"; openre.stream is OpenRestream.
{
    const ppl = f.cleanOnline({ ...read, people: [
        { name: 'Raw', username: 'raw', live: true, live_url: 'https://openvibe.live/@raw', viewers: 9 },
        { name: 'Half', username: 'half', live: true, live_url: 'https://openvibe.live/@half', viewers: 7, viewers_complete: 'true' },
        { name: 'Net', username: 'net', site: 'Live', live: true, live_url: 'https://openvibe.network/@net', viewers: 3, viewers_complete: true },
        { name: 'Ore', username: 'ore', live: true, live_url: 'https://openre.stream/@ore' },
        { name: 'Vid', username: 'vid', live: true, live_url: 'https://www.openvibe.video/@vid' },
    ] });
    assert.strictEqual(ppl.people[0].viewers, null, 'a count without viewers_complete is not kept');
    assert.strictEqual(ppl.people[1].viewers, null, 'only viewers_complete === true counts as complete');
    assert.strictEqual(ppl.people[2].viewers, 3, 'a complete count is kept');
    const h = f.onlineHTML(ppl);
    assert.ok(h.includes('aria-label="Raw, streaming on Live"') && !/\b9 watching/.test(h), 'an unchecked count is never printed as watching');
    assert.ok(h.includes('aria-label="Half, streaming on Live"') && !/\b7 watching/.test(h), 'a string "true" is not a complete count');
    assert.ok(!h.includes('on Network'), 'an openvibe.network link is not a stream provider');
    assert.ok(h.includes('aria-label="Net, streaming on Live · 3 watching"'), 'an unknown host falls back to Live, with its complete count');
    assert.ok(h.includes('aria-label="Ore, streaming on OpenRestream"'), 'openre.stream is OpenRestream');
    assert.ok(h.includes('aria-label="Vid, streaming on Live"') && !h.includes('on Video'), 'another OpenVibe site is not a provider');
}

// Nobody live: nothing at all about live (the owner: show it only while someone is). Nobody online: no disclosure.
assert.ok(!f.onlineHTML(f.cleanOnline({ ...read, live: { channels: 0, watching: 0, first: [] } })).includes('is-live'), 'nobody live: no live line');
// 12-11 (the owner: "add the number of anonymous users online … when you click it, you show a list of all of them"):
// the head says how many guests, and what a press opens lists them by number, with where they are; nothing else.
{
    const g = f.onlineHTML(f.cleanOnline({ ...read,
        guest_sites: [{ name: 'Deals', n: 7, doing: 'browsing deals', url: 'https://openvibe.deals/' }],
        guests_list: [
            { label: 'Guest 4821', site: 'Deals', doing: 'browsing deals', url: 'https://openvibe.deals/' },
            { label: 'Guest 0193', site: null, doing: 'looking around', url: null },
            { label: '<b>x</b>', site: 'Evil', doing: 'x', url: 'javascript:alert(1)' },
        ] }));
    assert.ok(g.includes('<p class="ovf-who-gh">Anons by site</p>') && g.indexOf('Members here') < g.indexOf('Anons by site'), 'members first, then guests by site in the open card');
    assert.ok(g.includes('<span class="ovf-who-g"> · <b>7</b> anons</span>'), 'the head: 10 online · 7 guests');
    // 4.422.0 (the owner, 12-13: "compact and consolidate"): folded under one line that says how many it lists.
    assert.ok(g.includes('<details class="ovf-who-each"><summary>See each anon <b>7</b> <small>the newest 2</small></summary><ul class="ovf-who-guests">'), 'each guest folded, the line says how many');
    assert.ok(/<\/ul><\/details>/.test(g));
    assert.ok(g.includes('<a href="https://openvibe.deals/" aria-label="Anon 4821, browsing deals on Deals"><b>#4821</b><span>Deals</span><small>browsing deals</small></a>'), 'a guest by number, opening their site');
    assert.ok(g.includes('<span><b>#0193</b><span>OpenVibe</span><small>looking around</small></span>'), 'no site: a chip that opens nothing');
    assert.ok(!g.includes('javascript:') && !g.includes('<b>x</b>'), 'only labels that are a guest number');
}
assert.ok(f.pulseHTML({ live_now: 0, watching: 0, sites: 40, views_7d: 1500 }).includes('Nobody live right now · go live'), 'the old line is the fallback');
assert.ok(!f.onlineHTML(f.cleanOnline({ ...read, members: 0, guests: 0, total: 0, people: [] })).includes('online in the last'), 'nobody online: no list');
assert.ok(!f.onlineHTML(f.cleanOnline({ ...read, counts: [], items: [] })).includes('ovf-online-actions'), 'no counts and no items: only the old facts');
{
    const guests = f.onlineHTML(f.cleanOnline({ ...read, people: [], members: 0, total: 7 }));
    assert.ok(guests.includes('<details class="ovf-who">') && guests.includes('<p class="ovf-who-when">In the last 30 minutes') && !guests.includes('ovf-who-list'), 'guests only: the count opens when, with no list of names');
}

// The slot stays in the footer; the strip is read from /api/frame/online, with the old line as the fallback.
// The slot keeps its place while it waits (11-28: it appeared under a reader's eyes and pushed the footer down, the Live
// home's narrow-window CLS ~0.39): a waiting box, not hidden; a failed read takes it away; a painted strip keeps its height.
assert.ok(f.buildHTML({ service: 'live', variant: 'full' }).includes('<div class="ovf-pulse is-waiting" data-ovf-pulse></div>'), 'the strip slot, waiting in its place');
// 4.439.0: busy only while it is read (it waits below the fold; a loading region that is not loading held agents' ready checks).
assert.ok(!/data-ovf-pulse aria-busy/.test(f.buildHTML({ service: 'live', variant: 'full' })), 'not busy before it is read');
assert.ok(/reading\(\);\s*readNetwork\(\);/.test(SRC) && SRC.includes("el.setAttribute('aria-busy', 'true')"), 'busy once the reader nears it and the read starts');
assert.ok(require('../footer-server').CSS.includes('.ovf-pulse.is-waiting{min-height:100px}') && require('../footer-server').CSS.includes('.ovf-pulse.is-waiting{min-height:56px}'), 'fixed responsive slot before numbers arrive');
assert.ok(SRC.includes("}).catch(() => { pulseFailed(); });") && SRC.includes("if (!p || typeof p !== 'object') { pulseFailed(); return; }"), 'a failed read clears the waiting state');
assert.ok(SRC.includes("el.classList.add('is-empty')") && !SRC.includes('sessionStorage.setItem(PULSE_H_KEY'), 'unknown leaves the reserved space without remembering an open card height');
assert.ok(SRC.includes('const ONLINE_URL = `${NETWORK_URL}/api/frame/online`'));
assert.ok(SRC.includes('readNetwork()') && SRC.includes('setInterval(readNetwork, PULSE_MS)'), 'read when the footer is in view, every minute while it is');
assert.ok(SRC.includes('readPulse(); return;'), 'the old pulse line when the new read does not answer');
assert.ok(SRC.includes('?site=${encodeURIComponent(site)}'), 'the read asks as this site, so its own items come back');

// The page-view beacon says only whether the browser is signed in (a boolean, no identity): the network
// counts that person from their presence heartbeat and leaves them out of the guest count.
const NB = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
assert.ok(NB.includes('ovNetworkBeacon(_config.user && !_config.user.is_anon ? `${hit}?in=1` : hit)'), 'the beacon marks a signed-in browser, and never an anonymous account');
assert.ok(NB.includes("document.addEventListener('openvibe-navbar-auth', send, { once: true })"), 'it waits for the shared sign-in state, once');
assert.ok(NB.includes('|| !resolveToken()) return send()'), 'a guest\'s page view counts at once: only a browser that may be signed in waits');
assert.ok(!/(?:sendBeacon|ovNetworkBeacon)\([^)]*(?:username|token)/.test(NB), 'no identity travels with it');

console.log('footer-online: one read fills the strip, a guest is a number, a live member is named with their picture and site, counts and the site\'s own items open what they count');
