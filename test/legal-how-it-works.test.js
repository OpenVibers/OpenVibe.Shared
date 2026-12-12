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
    'A page never installs anything.',
]) assert.ok(text.includes(must), `says: ${must}`);
assert.match(html, /<time datetime="2026-12-12">December 12, 2026<\/time>/);
assert.ok(!/\b(he|she|his|her)\b/i.test(text.slice(text.indexOf('The short version'), text.indexOf('Questions'))), 'the founder without pronouns');

// The handler serves it like the other documents.
let sent = null;
legal.handler({ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' })({ path: '/how-it-works' }, { set() {}, send(b) { sent = b; } }, () => { throw new Error('next'); });
assert.ok(sent && sent.includes('How OpenVibe works'));

// Every footer links to the network's copy.
const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
assert.match(footer, /const HOW = '<a href="https:\/\/openvibe\.network\/how-it-works">How OpenVibe works<\/a>';/);
assert.strictEqual((footer.match(/\$\{HOW\}/g) || []).length, 3, 'in each of the footer\'s legal rows');
console.log('how OpenVibe works: one plain page, every claim a viewer can hold us to, linked from every footer');
