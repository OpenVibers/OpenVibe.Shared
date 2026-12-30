'use strict';
// Ask 41 (12-19, the owner): How OpenVibe works says, in one short part with one small picture, where things run (the
// main server, the official nodes, the shared nodes people lend) and the three ways your own computer can work (just
// you, with friends, with everybody), with what each one shares. The words are the code's and Link's docs, not promises.
const assert = require('assert');
process.env.NODE_ENV = 'test';   // no live machine list
const legal = require('../legal');

const TITLE = 'Where things run, and who it is for';
const d = legal.build('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
const names = d.sections.map(([h]) => h);
assert.deepStrictEqual(names.slice(0, 3), ['At a glance', TITLE, 'Seven things to know'], 'right after the overview');
assert.strictEqual(names.filter((h) => h === TITLE).length, 1, 'said once');
const html = d.sections[1][1];
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Where things run: the main server, the official nodes, and the shared nodes, which you only use if you turn them on.
assert.match(text, /The sites run on OpenVibe’s main server , rented at OVH in the United States; heavy work like coding and AI runs on its official nodes \./);
assert.match(text, /Shared nodes are computers people lend through Link; your jobs and desks use one only if you turn on Use community machines too in Your machines ; AI, only if a request asks for them\./);
assert.match(text, /your own computer works three ways, each wider one off until you switch it on/);
assert.match(html, /href="https:\/\/openvibe\.network\/my\/machines">Your machines<\/a>/);

// One small picture: OpenVibe's machines on top, then your computer inside friends inside everybody.
const figures = html.match(/<figure\b/g) || [];
assert.strictEqual(figures.length, 1, 'one picture');
assert.match(html, /<figure class="ov-how-where" role="img" aria-label="[^"]*main server and official nodes[^"]*just you[^"]*friends[^"]*everybody[^"]*">/);
const fig = html.slice(html.indexOf('<figure'), html.indexOf('</figure>'));
assert.match(fig, /Main server[\s\S]*Official nodes/);
const rings = [...fig.matchAll(/ov-how-ring--(\w+)"><span class="ov-how-ring-h">[\s\S]*?<b>([^<]+)<\/b>/g)].map((m) => [m[1], m[2]]);
assert.deepStrictEqual(rings, [['all', 'With everybody'], ['friends', 'With friends'], ['you', 'Just you']], 'widest outside, you in the middle');
const nested = (outer, inner) => {
    const at = fig.indexOf(`ov-how-ring--${outer}"`);
    let depth = 0, i = fig.lastIndexOf('<div', at);
    for (const m of fig.slice(i).matchAll(/<div\b|<\/div>/g)) {
        if (m[0] === '<div') depth++; else depth--;
        if (depth === 0) return fig.slice(i, i + m.index).includes(`ov-how-ring--${inner}"`);
    }
    return false;
};
assert.ok(nested('all', 'friends') && nested('friends', 'you') && !nested('you', 'friends'), 'the rings nest');
assert.match(fig, /Just you<\/b><em class="ov-how-tag ov-how-tag--on">Where Link starts/);
assert.match(fig, /With friends<\/b><em class="ov-how-tag ov-how-tag--off">If you approve/);
assert.match(fig, /With everybody<\/b><em class="ov-how-tag ov-how-tag--off">If you lend it/);
assert.doesNotMatch(fig, /<a\b/, 'nothing to tap inside the picture');

// Three ways, each with what it shares, in order.
const ways = [...html.matchAll(/<li><i class="ov-how-ic" data-ov-icon="[\w-]+" aria-hidden="true"><\/i><div><b>([^<]+)<\/b>[\s\S]*?<p class="ov-how-shares"><b>Shares:<\/b> ([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]);
assert.deepStrictEqual(ways.map(([w]) => w), ['Just you.', 'With friends.', 'With everybody.']);
assert.strictEqual(ways[0][1], 'Nothing with other people.');
assert.strictEqual(ways[1][1], 'Only what you approved, with only them.');
assert.strictEqual(ways[2][1], 'Spare power, your public internet address (for lent browsers) and the prompts sent to your model. Switching off stops new work.');
assert.match(text, /it works for you alone/);
assert.match(text, /the time, up to 30 days, and can take it back/);
assert.match(text, /put one app on the web for people you pick, with OpenVibe Connect/);
assert.match(text, /Tasks and lent browsers need a switch on it and on openvibe\.link \(For other people\)/);
assert.match(text, /AI models need only the computer’s switch, and answer community requests, labelled Community/);
assert.match(text, /Tasks run in their own sandbox, without your home folder/);
assert.match(text, /lent browsers use your internet/);
assert.match(text, /labelled Community/);
// 12-23, from the servers: the Your machines switch decides only Run's placement (jobs, desks, sessions: OpenVibe.Run
// server/placement-choices.js). An AI run goes to a person's machine when its request asks for community capacity
// (OpenVibe.AI server/runs.js body.community / x-openvibe-community), whatever that switch says; and a lender's models
// are offered by the Link ai plugin's switch alone (OpenVibe.Bot server/api/v1.js svc:ai), with no openvibe.link switch.
// So the page must not say all your work waits for that switch, nor that offering AI needs openvibe.link: on any part.
for (const site of [{ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' }, { id: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' }]) {
    const all = legal.build('how-it-works', site).sections.map(([h, x]) => [h, x.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')]);
    for (const [h, t] of all) {
        assert.doesNotMatch(t, /your work (uses|goes to) (one|a community machine) only if you turn/i, `${h}: AI does not wait for Your machines`);
        assert.doesNotMatch(t, /Switch lending on, on that computer and on openvibe\.link/, `${h}: AI models need no openvibe.link switch`);
    }
    const runs = (all.find(([h]) => h === 'Where OpenVibe runs') || [])[1] || '';
    assert.match(runs, /Your jobs and desks go to a community machine only if you turn that on for yourself, in Your machines on openvibe\.network ; an AI request goes to one only if it asks for community computers\./);
}
// No promises the code does not make (the same words the page's other tests keep out).
assert.doesNotMatch(text, /\bnever\b|guarantee|always|none of your sign-ins or keys|100%/i);

// Facts link to Link's docs, pinned to the page's commit.
const pin = /^https:\/\/github\.com\/OpenVibers\/OpenVibe\.Link\/blob\/[0-9a-f]{40}\/(docs\/access-and-agents\.md#L3-L17|docs\/connect\.md#L3-L4|README\.md#L12-L22)$/;
const links = [...html.matchAll(/href="(https:\/\/github\.com[^"]+)"/g)].map((m) => m[1]);
assert.strictEqual(links.length, 3);
for (const u of links) assert.match(u, pin);

// Short: about a phone screen and a half of words.
const words = text.trim().split(' ').length;
assert.ok(words <= 300, `short: ${words} words`);

// The whole page carries it with its heading icon and table of contents, on every site.
for (const site of [{ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' }, { id: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' }]) {
    const page = legal.page('how-it-works', site);
    assert.match(page, /<a href="#where">Where things run, and who it is for<\/a>/);
    assert.match(page, /<h2 id="where"><span class="ov-how-htile"><i data-ov-icon="members" aria-hidden="true"><\/i><\/span>Where things run, and who it is for<\/h2>/);
    // The numbered anchors people already link to stay on the part they named before this one came: #s2 is still
    // "Seven things to know", and every later #sN is the same part as before.
    // (Every part with its own anchor, this one and the later ones, is left out of the numbering.)
    const before = legal.build('how-it-works', site).sections.filter(([, , id]) => !id).map(([h]) => h);
    const anchored = [...page.matchAll(/<h2 id="(s\d+)">(?:<span class="ov-how-htile">[\s\S]*?<\/span>)?([^<]+)<\/h2>/g)].map((m) => [m[1], m[2]]);
    assert.deepStrictEqual(anchored, before.map((h, i) => [`s${i + 1}`, h.replace(/&/g, '&amp;')]), 'numbered anchors unmoved');
    assert.match(page, /<h2 id="s2">[\s\S]*?Seven things to know<\/h2>/);
    assert.match(page, /<a href="#s2">Seven things to know<\/a>/);
    assert.match(page, /\.ov-how-ring\{/, 'its styles ship with the page');
}
console.log(`how it works, where things run: one picture, three ways and what each shares, ${words} words`);
