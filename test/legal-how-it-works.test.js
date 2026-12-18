'use strict';
// How OpenVibe works (4.414.0, the owner, 12-12: "make sure we're clear, transparent … we are the good guys", after a
// stream's chat called an opt-in Link feature "residential IP proxying"): one plain page for the whole network at
// /how-it-works beside Terms and Privacy, and a link to it in every footer. What it must say, in words a viewer can hold
// us to: a page never uses your computer for anyone else, nothing is shared unless you switch it on, a lent browser's
// visits use your connection, community AI sees prompts and is labelled, your information is not for sale, the code is
// public.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
process.env.NODE_ENV = 'test';   // no live machine list: a test never reaches openvibe.bot
const legal = require('../legal');

assert.ok(legal.PATHS.includes('/how-it-works'));
assert.strictEqual(legal.TITLES['how-it-works'], 'How OpenVibe works');
const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
const text = html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
for (const must of [
    'Visiting a site never uses your computer for anyone else.',
    'pass anyone\'s traffic through your connection',
    'Nothing of yours is shared unless you turn it on.',
    'OpenVibe Link, a separate app you install yourself',
    'so the websites it opens see your connection\'s address for those visits',
    'It sees their prompts and nothing of yours',
    'every answer is labelled Community',
    'We do not sell or rent personal information',
    'github.com/OpenVibers',
    'both a small company (an LLC) and a nonprofit, charitable side',
    'paid for out of pocket',
    'A page never installs software on your computer.',
]) assert.ok(text.includes(must), `says: ${must}`);
assert.match(html, /<time datetime="2026-12-17">December 17, 2026<\/time>/);
assert.match(html, /data-ov-icon=/);
assert.match(html, /ov-how-card|ov-how-map/);
assert.match(html, /Folding@home/);
assert.match(html, /Seven things to know/);
assert.match(html, /ov-how-check-item/);
assert.match(html, /Read the code:/);
const privacy = legal.page('privacy', { host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' });
assert.match(privacy, /Read the code:/);
assert.match(privacy, /account deletion and retention/);

assert.ok(!/\b(he|she|his|her)\b/i.test(text.slice(text.indexOf('At a glance'), text.indexOf('Questions'))), 'the founder without pronouns');

// The handler serves it like the other documents.
let sent = null;
// It waits for the live machine list (none in tests), so its answer comes a moment later.
legal.handler({ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' })({ path: '/how-it-works' }, { set() {}, send(b) { sent = b; } }, () => { throw new Error('next'); });
setTimeout(() => assert.ok(sent && sent.includes('How OpenVibe works'), 'the handler answered'), 50);

// Every footer links to the network's copy.
const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
assert.match(footer, /const HOW = '<a href="https:\/\/openvibe\.network\/how-it-works">How OpenVibe works<\/a>';/);
assert.strictEqual((footer.match(/\$\{HOW\}/g) || []).length, 3, 'in each of the footer\'s legal rows');
// 12-13 (the owner: "official vs community … the page that describes … what host we use to use data directly from our
// current config and nodes … how everything is hella open"): the machines live, official and community said plainly.
{
    const machines = { nodes: [
        { id: 'dev_1', name: 'ov-node-01', official: true, online: true, lends: ['browser desks', 'jobs'], specs: { cpu: 'Intel(R) Core(TM) i7-7700 CPU @ 3.60GHz', cores: 4, threads: 8, memory_gb: 15 } },
        { id: 'community-1', name: 'Community machine', official: false, online: true, lends: ['jobs'], specs: {} },
    ] };
    const d = legal.build('how-it-works', { name: 'OpenVibe', host: 'openvibe.network', machines });
    const sec = (h) => (d.sections.find(([x]) => x === h) || [])[1] || '';
    const runs = sec('Where OpenVibe runs').replace(/<[^>]+>/g, '');
    assert.match(runs, /Right now 1 official machine serves everyone, and 1 community machine is lent by people for those who chose them/);
    assert.match(runs, /ov-node-01, a computer \(Intel Core i7-7700, 4 cores \(8 threads\), 15 GB of memory\); it runs browser desks and jobs for everyone\. Online now\./);
    assert.ok(!/Community machine/.test(runs), 'a community machine is counted, never listed');
    const oc = sec('Official and community machines');
    assert.match(oc, /Only OpenVibe's owner can mark a machine official/);
    assert.match(oc, /Everyone starts on official machines only/);
    assert.match(oc, /could still look inside it/);
    assert.match(sec('Everything is open'), /href="https:\/\/openvibe\.report\/traffic"/);
    // Without the live list (tests, Bot down) it still reads, and points at the list.
    const plain = legal.build('how-it-works', { name: 'OpenVibe', host: 'openvibe.network' });
    assert.match((plain.sections.find(([x]) => x === 'Where OpenVibe runs') || [])[1], /the public machine list<\/a>, read live/);
}
console.log('how OpenVibe works: one plain page, every claim a viewer can hold us to, linked from every footer');
