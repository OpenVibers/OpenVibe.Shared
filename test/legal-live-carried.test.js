'use strict';
// OpenVibe.Live serves this privacy policy instead of its own hand-written page (change list 28). Three true facts
// that only Live's page said come along, so nothing is lost when it switches: speech to text runs on our own server
// while stream pictures may go to an AI provider, the page-speed report keeps numbers and not people, and a restream
// sends the stream to the platforms the streamer connects. They are the streaming profile's (Live's) words only.
//   node test/legal-live-carried.test.js
const assert = require('assert');
const legal = require('../legal');

const words = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const section = (site, title) => {
    const found = legal.build('privacy', site).sections.find(([h]) => h === title);
    assert.ok(found, `${site.profile}: privacy has "${title}"`);
    return words(found[1]);
};

const live = { id: 'live', service: 'live', host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' };

const collect = section(live, 'What we collect');
assert.match(collect, /The speech in a stream is turned into text on our own server, not sent to an outside transcription service/);
assert.match(collect, /still pictures from a stream may be sent to an AI provider to say what is on screen/);
assert.match(collect, /Page speed\. When you open a page, your browser reports how fast it loaded and the text of any script error, with the page’s address and your screen width\./);
assert.match(collect, /No IP address, account or browser name is kept with it/);

const share = section(live, 'Who we share with');
assert.match(share, /When you restream, your stream goes to the platforms you connect, such as Twitch, YouTube and Kick, with the account or stream key you gave us\. What happens to it there follows their own privacy policies\./);

// The served page says it too, once each.
let body = null;
legal.handler(live)({ path: '/privacy' }, { set() {}, send: (b) => { body = String(b); } }, () => { throw new Error('/privacy fell through'); });
for (const s of ['on our own server, not sent to an outside transcription service', '<b>Page speed.</b>', 'When you restream, your stream goes to the platforms you connect']) {
    assert.strictEqual(body.split(s).length - 1, 1, `the page says "${s}" once`);
}

// No other profile claims Live's beacon, transcription or restreams, and none gets an empty paragraph from them.
for (const profile of legal.PROFILES.filter((p) => p !== 'streaming')) {
    const site = { id: 'x', service: 'x', host: 'x.openvibe.network', name: 'OpenVibe.X', profile };
    const html = legal.article('privacy', site);
    assert.ok(!/Page speed|restream|outside transcription service|what is on screen/i.test(words(html)), `${profile}: none of Live's own facts`);
    assert.ok(!/<p>\s*<\/p>/.test(html), `${profile}: no empty paragraph`);
}
assert.ok(!/<p>\s*<\/p>/.test(legal.article('privacy', live)), 'streaming: no empty paragraph');
console.log('legal-live-carried: ok');
