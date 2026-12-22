'use strict';
// Plan ID-02: the footer's "who is online" list names people by their stable subject, not by a parsed handle.
// Network's /api/frame/online sends each named member's subject (usr_…); the list keeps it, so a renamed member keeps
// their profile link (/u/<subject>) and their name effect (data-ov-subject) across reads. /u/<subject> answers only for
// a public profile, so it is used only when Network vouched for one: it sent that member's own subject picture, which
// it does only for a public profile. A private profile (still named, still marked) keeps /@username, the minimal page
// Network serves for everyone. With no valid subject the @username link stays as the fallback, and nothing is
// invented: no picture, no subject, no extra @.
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
const read = (people) => f.onlineHTML(f.cleanOnline({ members: people.length, guests: 1, total: people.length + 1, people,
    guests_list: [{ label: 'Guest 4821', site: 'Deals', doing: 'browsing deals', url: 'https://openvibe.deals/' }] }));
const item = (html, name) => (html.match(new RegExp(`<li[^>]*><a [^>]*>(?:(?!</li>).)*${name}(?:(?!</li>).)*</li>`)) || [''])[0];

// First read: Ann has her subject and a public picture; Bo's profile is private (Network sends his subject, no picture);
// Cy's subject is malformed; Dee is live; Eve has no picture; Fay carries someone else's subject picture; Gus a picture
// from elsewhere.
const first = read([
    { name: 'Ann', username: 'ann', subject: ANN, avatar: `https://openvibe.network/avatar/u/${ANN}?s=64`, site: 'Live' },
    { name: 'Bo', username: 'bo', subject: BO, avatar: null, site: 'Chat' },
    { name: 'Cy', username: 'cy', subject: 'usr_not-a-subject', avatar: '', site: 'Chat' },
    { name: 'Dee', username: 'dee', subject: DEE, live: true, live_url: 'https://openvibe.live/@dee', viewers: 3 },
    { name: 'Eve', username: 'eve', site: 'Games' },
    { name: 'Fay', username: 'fay', subject: FAY, avatar: `https://openvibe.network/avatar/u/${ANN}?s=64`, site: 'Games' },
    { name: 'Gus', username: 'gus', subject: GUS, avatar: `https://example.com/avatar/u/${GUS}?s=64`, site: 'Games' },
]);
const ann1 = item(first, 'Ann');
assert.ok(ann1.includes(`href="https://openvibe.network/u/${ANN}"`), 'a member with a subject links by it');
assert.ok(ann1.includes(`<span data-ov-subject="${ANN}">Ann</span>`), 'and her name carries it, so it wears her effect');
assert.ok(ann1.includes(`src="https://openvibe.network/avatar/u/${ANN}?s=64"`), 'her picture is the one Network sent');
assert.ok(!first.includes('/@ann'), 'never her handle link when the subject is known');

// A private profile: /u/<subject> answers 404 for it, so the link is the minimal page at /@username; the name is still marked.
const bo = item(first, 'Bo');
assert.ok(bo.includes('href="https://openvibe.network/@bo"') && !bo.includes('/u/'), 'a private profile links to its /@username page, never to /u/<subject>');
assert.ok(bo.includes(`<span data-ov-subject="${BO}">Bo</span>`), 'and the private member\'s name still wears their effect');
// Only a member's own Network subject picture vouches for a public profile.
assert.ok(item(first, 'Fay').includes('href="https://openvibe.network/@fay"'), 'someone else\'s subject picture proves nothing');
assert.ok(item(first, 'Gus').includes('href="https://openvibe.network/@gus"'), 'a look-alike picture from another host proves nothing');
assert.strictEqual((first.match(/href="https:\/\/openvibe\.network\/u\//g) || []).length, 1, 'only the one public profile links by subject');

const cy = item(first, 'Cy');
assert.ok(cy.includes('href="https://openvibe.network/@cy"') && !cy.includes('data-ov-subject'), 'a malformed subject falls back to the @username link, unmarked');
assert.ok(!('subject' in f.cleanOnline({ people: [{ name: 'Cy', username: 'cy', subject: 'usr_not-a-subject' }] }).people[0]), 'a malformed subject is dropped');

const dee = item(first, 'Dee');
assert.ok(dee.includes('href="https://openvibe.live/@dee"') && dee.includes(`data-ov-subject="${DEE}"`), 'someone live still opens their stream, and their name still carries the subject');

const eve = item(first, 'Eve');
assert.ok(eve.includes('href="https://openvibe.network/@eve"') && !eve.includes('<img'), 'no subject: the handle link, and no picture is made up');
assert.ok(!first.includes('/avatar/u/usr_not-a-subject') && !first.includes(`/avatar/u/${BO}`), 'no picture is built from a subject');

assert.strictEqual((first.match(/data-ov-subject=/g) || []).length, 5, 'exactly the five people with a valid subject are marked');
assert.ok(!/<a [^>]*>[^<]*Guest|ovf-who-guests[\s\S]*data-ov-subject/.test(first) && !/Guest[^<]*\/u\//.test(first), 'a guest is a number, never a person link');

// Next read: Ann renamed to "annie" with a decorated display name. Same subject, same link and mark; no stray @.
const next = read([{ name: '✦ Annie ✦', username: 'annie', subject: ANN, avatar: `https://openvibe.network/avatar/u/${ANN}?s=64`, site: 'Live' }]);
const ann2 = item(next, 'Annie');
assert.ok(ann2.includes(`href="https://openvibe.network/u/${ANN}"`), 'after a rename the link is the same stable one');
assert.ok(ann2.includes(`<span data-ov-subject="${ANN}">✦ Annie ✦</span>`), 'the current display name, as it is, with no @ put before it');
assert.ok(!next.includes('/@ann'), 'neither the old handle nor the new one is parsed into a link');

// Bo renamed to "bob" while private: his link is his current /@ page (Network moves an old handle on); still marked.
const bob = item(read([{ name: 'Bob', username: 'bob', subject: BO, avatar: null, site: 'Chat' }]), 'Bob');
assert.ok(bob.includes('href="https://openvibe.network/@bob"') && bob.includes(`data-ov-subject="${BO}"`), 'a renamed private member links to the page that answers for him');

console.log('footer-online-subject: public members link and wear by their subject across a rename; a private profile, a missing or bad subject link to @username; guests stay numbers');
