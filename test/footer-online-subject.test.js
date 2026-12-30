'use strict';
// Plan ID-02: the footer's "who is online" list marks each member's name with their stable subject (usr_…), so it wears
// their effect across reads and renames. Where the name links is Network's call, made at the click: /@username
// (Network's profile/links.js profileUrl) answers for every member, with the full page for a public profile, the
// minimal page for a private one, and a move to the current handle after a rename. The read is cached (the footer a
// minute, Network and its edge longer), so nothing in it may decide visibility: /u/<subject> answers only while a
// profile is public, and a member who went private after the read would land on a 404. The subject never goes into a
// link or a picture; someone live opens their stream first; no subject or a bad one is the plain @username link.
//   node test/footer-online-subject.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const ctx = vm.createContext({ console, URLSearchParams });
ctx.globalThis = ctx; ctx.window = ctx;
ctx.location = { protocol: 'https:', hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', href: 'https://openvibe.live/' };
ctx.localStorage = { getItem: () => null, setItem() {} };
vm.runInContext(SRC, ctx);
const f = ctx.OpenVibeFooter;

const ANN = `usr_${'0'.repeat(25)}A`;
const BO = `usr_${'0'.repeat(25)}B`;
const DEE = `usr_${'0'.repeat(25)}D`;
const FAY = `usr_${'0'.repeat(25)}F`;
const GUS = `usr_${'0'.repeat(25)}G`;
const HAL = `usr_${'0'.repeat(25)}H`;
const read = (people) => f.onlineHTML(f.cleanOnline({ members: people.length, guests: 1, total: people.length + 1, people,
    guests_list: [{ label: 'Guest 4821', site: 'Deals', doing: 'browsing deals', url: 'https://openvibe.deals/' }] }));
const item = (html, name) => (html.match(new RegExp(`<li[^>]*><a [^>]*>(?:(?!</li>).)*${name}(?:(?!</li>).)*</li>`)) || [''])[0];
const hrefOf = (html, name) => ((item(html, name).match(/<a href="([^"]*)"/) || [])[1] || '');

// Network's two profile addresses, as server/profile/public.js answers them (pageHandler, subjectHandler, usernames.lookup).
// world: subject → { handle, reserved: [old handles that still move on], public }.
function network(world, href) {
    const u = new URL(href);
    if (u.origin !== 'https://openvibe.network') return { other: href };
    let m = u.pathname.match(/^\/u\/(usr_[0-9A-HJKMNP-TV-Z]{26})$/);
    if (m) {
        const who = world[m[1]];
        // subjectHandler: only an active handle of a public profile; anything else falls through to a 404.
        return who && who.public ? { subject: m[1], page: 'full' } : { status: 404 };
    }
    m = u.pathname.match(/^\/@([^/]+)$/);
    if (m) {
        const name = decodeURIComponent(m[1]).toLowerCase();
        for (const [subject, who] of Object.entries(world)) {
            // An active handle is the page, full or minimal by the profile's switch now; a reserved old one moves on to it.
            if (who.handle === name || (who.reserved || []).includes(name)) return { subject, page: who.public ? 'full' : 'minimal' };
        }
        return { status: 404 };
    }
    return { status: 404 };
}

// 1. Visibility changes, fresh and cached. The read was taken in one state, the click lands in another: every pair must
// reach that member's page as Network shows it now (full when public, minimal when private), never a 404, and never by a
// subject in the address. On the old head a cached public→private member linked /u/<subject>, which 404s.
const pic = (s) => `https://openvibe.network/avatar/u/${s}?s=64`;
for (const thenPublic of [true, false]) {
    for (const nowPublic of [true, false]) {
        // What Network sent at read time: its own subject picture only for a public profile (frame/service.js).
        const html = read([{ name: 'Ann', username: 'ann', subject: ANN, avatar: thenPublic ? pic(ANN) : null, site: 'Live' }]);
        const href = hrefOf(html, 'Ann');
        const got = network({ [ANN]: { handle: 'ann', public: nowPublic } }, href);
        const when = `read ${thenPublic ? 'public' : 'private'}, clicked ${nowPublic ? 'public' : 'private'}`;
        assert.strictEqual(got.subject, ANN, `${when}: the link reaches Ann (${href})`);
        assert.strictEqual(got.page, nowPublic ? 'full' : 'minimal', `${when}: Network shows the page her profile has now`);
        assert.ok(!href.includes(ANN), `${when}: her subject is not in the link`);
        assert.ok(item(html, 'Ann').includes(`<span data-ov-subject="${ANN}">Ann</span>`), `${when}: her name still wears her effect`);
    }
}

// 2. Rename stability. A read cached from before a rename still reaches the renamed member (Network moves the old handle
// on, public or private); the next read links the new handle, and the same subject keeps marking the name.
for (const isPublic of [true, false]) {
    const before = read([{ name: 'Ann', username: 'ann', subject: ANN, avatar: isPublic ? pic(ANN) : null, site: 'Live' }]);
    const after = { [ANN]: { handle: 'annie', reserved: ['ann'], public: isPublic } };
    assert.deepStrictEqual(network(after, hrefOf(before, 'Ann')), { subject: ANN, page: isPublic ? 'full' : 'minimal' }, `a cached read from before the rename still reaches her (${isPublic ? 'public' : 'private'})`);
    const next = read([{ name: '✦ Annie ✦', username: 'annie', subject: ANN, avatar: isPublic ? pic(ANN) : null, site: 'Live' }]);
    const ann2 = item(next, 'Annie');
    assert.strictEqual(hrefOf(next, 'Annie'), 'https://openvibe.network/@annie', 'the next read links her current handle');
    assert.deepStrictEqual(network(after, hrefOf(next, 'Annie')), { subject: ANN, page: isPublic ? 'full' : 'minimal' });
    assert.ok(ann2.includes(`<span data-ov-subject="${ANN}">✦ Annie ✦</span>`), 'the same subject marks the current display name, as it is, with no @ before it');
    assert.ok(!next.includes('/@ann"'), 'no stale handle once Network sends the new one');
}

// 3. Live first, safe fallbacks, nothing widened.
const first = read([
    { name: 'Ann', username: 'ann', subject: ANN, avatar: pic(ANN), site: 'Live' },
    { name: 'Bo', username: 'bo', subject: BO, avatar: null, site: 'Chat' },
    { name: 'Cy', username: 'cy', subject: 'usr_not-a-subject', avatar: '', site: 'Chat' },
    { name: 'Dee', username: 'dee', subject: DEE, live: true, live_url: 'https://openvibe.live/@dee', viewers: 3 },
    { name: 'Eve', username: 'eve', site: 'Games' },
    { name: 'Fay', username: 'fay', subject: FAY, avatar: pic(ANN), site: 'Games' },
    { name: 'Gus', username: 'gus', subject: GUS, avatar: `https://example.com/avatar/u/${GUS}?s=64`, site: 'Games' },
    { name: 'Hal', username: 'hal', subject: HAL, live: true, live_url: 'http://evil.example/@hal', viewers: 1 },
]);
assert.strictEqual(hrefOf(first, 'Dee'), 'https://openvibe.live/@dee', 'someone live opens their stream before their profile');
assert.ok(item(first, 'Dee').includes(`data-ov-subject="${DEE}"`), 'and their name still carries the subject');
assert.strictEqual(hrefOf(first, 'Hal'), 'https://openvibe.network/@hal', 'a live member whose stream link is unsafe falls back to their profile');
for (const who of ['ann', 'bo', 'cy', 'eve', 'fay', 'gus']) {
    assert.strictEqual(hrefOf(first, who.charAt(0).toUpperCase() + who.slice(1)), `https://openvibe.network/@${who}`, `${who} links to the /@ page Network answers for every member`);
}
assert.ok(!/href="[^"]*\/u\//.test(first) && !/href="[^"]*usr_/.test(first), 'no link carries a subject, whatever picture came with it');
assert.ok(item(first, 'Ann').includes(`src="${pic(ANN)}"`), 'a picture is only the one Network sent');
assert.ok(!first.includes(`/avatar/u/${BO}`) && !first.includes('/avatar/u/usr_not-a-subject') && !item(first, 'Eve').includes('<img'), 'no picture is built from a subject');
assert.ok(!item(first, 'Cy').includes('data-ov-subject') && !('subject' in f.cleanOnline({ people: [{ name: 'Cy', username: 'cy', subject: 'usr_not-a-subject' }] }).people[0]), 'a malformed subject is dropped, unmarked');
assert.strictEqual((first.match(/data-ov-subject=/g) || []).length, 6, 'exactly the six people with a valid subject are marked');
assert.ok(!/ovf-who-guests[\s\S]*data-ov-subject/.test(first) && !/Guest[^<]*\/@/.test(first), 'a guest is a number, never a person link');

// 4. The labelled chip (#925) keeps all of this: "on <site>" and the Streaming badge sit beside the subject-marked name,
// the link is still the stream or the cleaned /@ profile, and the label says the phrase without carrying a subject.
const labelled = read([
    { name: 'Bo', username: 'bo', subject: BO, avatar: null, site: 'Chat' },
    { name: 'Dee', username: 'dee', subject: DEE, live: true, live_url: 'https://openvibe.live/@dee', viewers: 3, viewers_complete: true },
    { name: 'Hal', username: 'hal', subject: HAL, live: true, live_url: 'http://evil.example/@hal', viewers: 1 },
]);
assert.ok(item(labelled, 'Bo').includes(`<span data-ov-subject="${BO}">Bo</span><small class="ovf-who-what">on Chat</small>`), 'a member reads "on <site>" beside their subject-marked name');
assert.strictEqual(hrefOf(labelled, 'Bo'), 'https://openvibe.network/@bo', 'and links to their /@ page');
assert.ok(item(labelled, 'Dee').includes(`<span data-ov-subject="${DEE}">Dee</span><em class="ovf-who-live">Streaming</em><small class="ovf-who-what">on Live · 3 watching</small>`), 'someone live wears the Streaming badge beside their subject-marked name');
assert.strictEqual(hrefOf(labelled, 'Dee'), 'https://openvibe.live/@dee', 'and opens their stream');
assert.ok(item(labelled, 'Hal').includes(`data-ov-subject="${HAL}"`) && item(labelled, 'Hal').includes('Streaming') && !item(labelled, 'Hal').includes('watching'), 'an unchecked count is not printed, the name stays marked');
assert.strictEqual(hrefOf(labelled, 'Hal'), 'https://openvibe.network/@hal', 'an unsafe stream link still falls back to the /@ profile');
assert.ok(!/(?:aria-label|title)="[^"]*usr_/.test(labelled), 'no label carries a subject');

console.log('footer-online-subject: every member links to the /@ page Network answers at the click, through fresh and cached visibility changes and renames; the subject marks the name only; live first; guests stay numbers');
