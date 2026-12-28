'use strict';
// Every site's llms.txt ends with the same two sections (the owner, 12-27: "interconnect all our sites"): what an agent
// can do here without signing in, with a key and as a person, then every other public OpenVibe site from the directory
// the footer prints, each with the address of its own llms.txt. One list, read from crawl-sites.json; no site keeps one.
//   node test/llms-tail-names-every-site.test.js
const assert = require('node:assert/strict');
const seo = require('../seo');
const hosp = require('../agent-hospitality');
const catalog = require('../crawl-sites.json');

const live = { id: 'live', name: 'OpenVibe.Live', home: 'https://openvibe.live/', openapi: 'https://openvibe.live/openapi.json', mcp: { url: '/mcp' }, feeds: ['https://openvibe.live/feed.xml'] };
const txt = seo.llmsTxt({ name: 'OpenVibe.Live', summary: 'Go live, watch streams', base: 'https://openvibe.live/', agents: live,
    sections: [{ title: 'Main pages', links: [{ title: 'Home', url: 'https://openvibe.live/' }] }], optional: [{ title: 'More', url: 'https://openvibe.live/more' }] });

// The account: three ways in, and how to hear of changes.
const account = txt.slice(txt.indexOf('## What an agent can do here'), txt.indexOf('## The rest of OpenVibe'));
assert.match(account, /Without signing in[\s\S]*Accept: text\/markdown[\s\S]*https:\/\/openvibe\.live\/llms\.txt/);
assert.match(account, /With a key[\s\S]*https:\/\/openvibe\.live\/openapi\.json[\s\S]*\.well-known\/agent\.json/);
assert.match(account, /As a person[\s\S]*https:\/\/openvibe\.live\/mcp[\s\S]*https:\/\/openvibe\.services\/mcp[\s\S]*\.well-known\/mcp\.json/);
assert.match(account, /Told of changes[\s\S]*https:\/\/openvibe\.live\/feed\.xml[\s\S]*IndexNow/);
assert.ok(!/undefined|null/.test(account), 'no placeholder in the account');

// A site that passes no descriptor gets the same account without invented addresses.
const bare = seo.llmsTxt({ name: 'OpenVibe.Wiki', summary: 'Facts with sources', base: 'https://openvibe.wiki/' });
const bareAccount = bare.slice(bare.indexOf('## What an agent can do here'), bare.indexOf('## The rest of OpenVibe'));
assert.ok(!bareAccount.includes('openapi.json'), 'no OpenAPI address is invented for a site that named none');
assert.match(bareAccount, /As a person[\s\S]*https:\/\/openvibe\.services\/mcp/);

// The rest of OpenVibe: every other catalogued site, under its group, with its own llms.txt.
const rest = txt.slice(txt.indexOf('## The rest of OpenVibe'), txt.indexOf('## Optional'));
for (const group of catalog.groups) assert.ok(rest.includes('### ' + group.name), 'the group ' + group.name + ' is a heading');
for (const site of catalog.sites) {
    const map = new URL('/llms.txt', site.url).href;
    if (site.id === 'live') { assert.ok(!rest.includes(map), 'the site does not list itself'); continue; }
    assert.ok(rest.includes(map), site.id + ' has its llms.txt address');
    assert.ok(rest.includes(site.description), site.id + ' has its one line');
}
assert.equal((rest.match(/^- \[/gm) || []).length, catalog.sites.length - 1, 'one line for each other site');
assert.equal((txt.match(/## The rest of OpenVibe/g) || []).length, 1, 'never twice');
assert.ok(txt.indexOf('## The rest of OpenVibe') < txt.indexOf('## Optional'), 'llmstxt.org keeps Optional last');
assert.ok(!seo.llmsTxt({ name: 'X', summary: 's', agents: false }).includes('The rest of OpenVibe'), 'agents: false leaves the tail out');
assert.ok(!seo.llmsFull({ site: 'X', summary: 's', base: 'https://x.test/' }).includes('The rest of OpenVibe'), 'llms-full stays lean');
// A site that writes the tail itself keeps its own.
const own = seo.llmsTxt({ name: 'X', summary: 's', sections: [{ title: 'The rest of OpenVibe', links: [{ title: 'Mine', url: 'https://x.test/mine' }] }] });
assert.equal((own.match(/## The rest of OpenVibe/g) || []).length, 1);
// The three new sites are in the directory the footer prints, so every llms.txt names them.
for (const id of ['media', 'party', 'link']) assert.ok(catalog.sites.some((s) => s.id === id), id + ' is in the directory');
assert.equal(typeof hosp.llmsTail, 'function');
console.log('llms tail: every site names every other site, with its llms.txt, and says what an agent can do');
