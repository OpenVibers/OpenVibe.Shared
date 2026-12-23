'use strict';
// The public chat archive clause (plan-public-chat-1218 piece 5): the words follow the code.
// The site says which state the archive is in - live when the archive pages are mounted,
// preparing before that - and the privacy page says the same: no page promises an archive that
// is not there, and no page calls a live archive a preparation.
//   node test/legal-chat-archive.test.js
const assert = require('assert');
const legal = require('../legal');

const NL = String.fromCharCode(10);
const text = (kind, site) => legal.build(kind, site).sections.map(([h, html]) => h + NL + html).join(NL);
const chat = (extra) => Object.assign({ id: 'chat', host: 'openvibe.chat', name: 'OpenVibe.Chat', profile: 'ugc' }, extra);
const net = (extra) => Object.assign({ id: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' }, extra);

// Preparing (the default): the archive pages are not mounted, so the page says so.
{
    const p = text('privacy', chat());
    assert.match(p, /is preparing a public archive/, 'the archive is announced, not promised as open');
    assert.match(p, /At launch, anyone will be able to read and search it/, 'reading is a launch promise');
    assert.doesNotMatch(p, /Anyone can read and search it/, 'no live promise before the pages are mounted');
    assert.match(p, /will have a switch called/, 'the switch comes with the archive');
    assert.doesNotMatch(p, /Request removal/, 'no removal form is promised before the pages exist');
    assert.strictEqual(legal.build('privacy', chat()).updated, '2026-12-18', 'the preparing page keeps its date');
}

// Live: the pages are mounted, so the page says the archive is there and names the routes.
{
    const p = text('privacy', chat({ archive: 'live' }));
    assert.match(p, /has a public archive at/, 'the archive is stated as running');
    assert.match(p, /Anyone can read and search it/, 'anyone can read it now');
    assert.doesNotMatch(p, /is preparing|At launch|will have a switch/, 'no launch wording is left when it is live');
    assert.match(p, /Chat settings<\/a> has a switch called/, 'the switch exists now');
    assert.match(p, /Show my public chat messages in the public archive/, 'the switch is named');
    assert.match(p, /removes your messages from OpenVibe’s archive pages and built-in search, and from the public archive API/, 'the control covers the API too');
    assert.match(p, /Every archived message carries a/, 'the guest and relayed route is named');
    assert.match(p, /Request removal/, 'the removal request is named');
    assert.match(p, /openvibe.help/, 'support stays the fallback');
    assert.strictEqual(legal.build('privacy', chat({ archive: 'live' })).updated, '2026-12-20', 'the live page carries the date of the live words');
}

// The code the words point at: the rules, the switch and the removal requests - not a proposal.
{
    const p = text('privacy', chat({ archive: 'live' }));
    assert.match(p, /OpenVibe.Chat\/blob\/main\/server\/archive\/archive.js/, 'the archive rules are linked');
    assert.match(p, /OpenVibe.Chat\/blob\/main\/server\/web\/pages.js/, 'the opt-out switch is linked');
    assert.match(p, /OpenVibe.Chat\/blob\/main\/server\/archive\/removal.js/, 'the removal requests are linked');
    assert.doesNotMatch(p, /OpenVibe.Chat\/pull\/\d+/, 'no pull request stands in for shipped code');
}

// Before the archive opens, the page points at no removal form or finished switch: its links are the launch ones.
{
    const p = text('privacy', chat());
    assert.match(p, /the proposed settings switch/, 'the switch is still called proposed');
    assert.doesNotMatch(p, /the removal requests|server\/archive\/removal\.js/, 'no link to a form nobody can use yet');
}

// Network links the archive briefly, in the same state as Chat's own page.
{
    assert.match(text('privacy', net()), /is preparing a public archive/, 'network keeps the launch wording before the launch');
    assert.doesNotMatch(text('privacy', net()), /Anyone can read and search it/, 'network does not promise reading before the launch');
    const pl = text('privacy', net({ archive: 'live' }));
    assert.match(pl, /Anyone can read and search it/, 'network states it when the archive is live');
    assert.doesNotMatch(pl, /is preparing|At launch/, 'no launch wording is left when it is live');
    assert.match(pl, /Show my public chat messages in the public archive/, 'network names the same switch');
}

// No other site claims an archive it does not have.
{
    const live = { id: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' };
    assert.doesNotMatch(text('privacy', live), /The public chat archive|Show my public chat messages/, 'other sites claim no chat archive');
}
console.log('legal chat archive: all checks passed');
