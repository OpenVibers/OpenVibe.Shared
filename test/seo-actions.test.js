'use strict';
const assert = require('node:assert/strict');
const { describe } = require('../seo-types');
const actions = require('../seo-actions');
const CLIP_KEY = ['test', 'fixture', 'abcdefgh'].join('-');
const hospitality = require('../agent-hospitality');

const liveInput = {
    type: 'live', site: 'live', path: '/@alex', title: 'Alex is live: building a robot',
    answer: 'Alex is live now, building a small robot and taking questions in chat.',
    image: 'https://openvibe.media/o/thumb.jpg', media: { started: '2026-12-17T07:00:00Z', embed: 'https://openvibe.live/embed/alex' },
};
const homeInput = {
    type: 'home', site: 'live', path: '/', title: 'OpenVibe.Live',
    answer: 'Watch people go live, chat with them and follow your favorite streamers.',
};

const live = describe({ ...liveInput, actions: ['watch', 'chat', 'follow'], actionContext: { username: 'alex' } });
assert.deepEqual(live.problems, [], 'live actions resolve cleanly');
assert.equal(live.actions.length, 3);
const bareFollow = describe({ ...liveInput, actions: ['follow'] });
assert.equal(bareFollow.actions[0].api, 'POST https://openvibe.live/api/streams/channel/alex/follow (Authorization: Bearer <person token>)', 'a canonical Live profile supplies the handle through shared action resolution');
assert.equal(bareFollow.actions[0].cli, 'npx openvibe follow alex');
assert.match(actions.resolve('follow', { url: 'https://openvibe.network/@alex' }).api, /\/channel\/alex\/follow/, 'the shared resolver infers handles for Network profiles too');
assert.match(actions.resolve('follow', { url: 'https://example.org/@alex' }).api, /\/channel\/\{username\}\/follow/, 'the shared resolver refuses foreign hosts');
assert.match(actions.resolve('follow', { url: 'https://openvibe.live/@alex', username: 'explicit' }).api, /\/channel\/explicit\/follow/, 'the shared resolver keeps explicit page values');
const bareBlock = hospitality.forAgents({ descriptor: { id: 'live', name: 'OpenVibe.Live', home: 'https://openvibe.live/' },
    canonical: 'https://openvibe.live/@alex', title: 'Alex is live', actions: ['follow'] });
assert.match(bareBlock, /Act: Follow:\*\* API `POST https:\/\/openvibe\.live\/api\/streams\/channel\/alex\/follow/, 'forAgents bare action emits the concrete username');
assert.match(bareBlock, /CLI `npx openvibe follow alex`/, 'forAgents bare action CLI emits the concrete username');
const watch = live.actions.find((a) => a.id === 'watch');
assert.equal(watch.api, 'GET https://openvibe.live/@alex (Accept: text/markdown)');
assert.equal(watch.cli, 'npx openvibe open "https://openvibe.live/@alex"');
assert.equal(watch.mcp, null);
const follow = live.actions.find((a) => a.id === 'follow');
assert.match(follow.api, /\/api\/streams\/channel\/alex\/follow/);
assert.equal(follow.cli, 'npx openvibe follow alex');

const home = describe({ ...homeInput, actions: ['search'], actionContext: { query: 'live streams' } });
assert.deepEqual(home.problems, []);
assert.equal(home.actions[0].api, 'GET https://openvibe.services/api/v1/search?q=live%20streams');
assert.equal(home.actions[0].cli, 'npx openvibe search "live streams"');
assert.deepEqual(home.actions[0].mcp, { server: 'https://openvibe.services/mcp', tool: 'search' });

const clipPage = describe({ ...liveInput, type: 'clip', media: { ...liveInput.media, uploaded: '2026-12-10' }, actions: ['watch', 'clip'], actionContext: { object_id: 'med_01J0000000000000000000000A', from_ms: 0, to_ms: 30000, idempotency_key: CLIP_KEY } });
assert.deepEqual(clipPage.problems, []);
const clip = clipPage.actions.find((a) => a.id === 'clip');
assert.match(clip.api, /POST https:\/\/openvibe\.media\/v1\/clips/);
assert.ok(clip.api.includes(`(Idempotency-Key: ${CLIP_KEY}) (body: {"object_id":"med_01J0000000000000000000000A","from_ms":0,"to_ms":30000})`), clip.api);
assert.ok(clip.cli.endsWith(`--idempotency-key ${CLIP_KEY}`), clip.cli);
assert.deepEqual(clip.mcp, { server: 'https://openvibe.media/mcp/broadcasts', tool: 'media.timeline.clip' });

const unresolved = describe({ ...homeInput, actions: ['search'] });
assert.match(unresolved.actions[0].api, /\{query\}/, 'an unsupplied placeholder stays visibly braced');
const dup = describe({ ...homeInput, actions: ['search', 'search'] });
assert.ok(dup.problems.some((p) => /duplicate action "search"/.test(p)));
const unknown = describe({ ...liveInput, actions: ['watch', 'bogus'] });
assert.deepEqual(unknown.actions.map((a) => a.id), ['watch']);
assert.ok(unknown.problems.some((p) => /unknown action "bogus"/.test(p)));
const wrongType = describe({ ...homeInput, actions: ['clip'] });
assert.deepEqual(wrongType.actions, []);
assert.ok(wrongType.problems.some((p) => /home cannot offer action "clip"/.test(p)));

assert.equal(actions.resolve('nope'), null);
assert.equal(actions.allows('live', 'clip'), false);
assert.equal(actions.allows('clip', 'clip'), true);
assert.equal(Object.keys(actions.ACTIONS).length, 8);

const block = hospitality.forAgents({
    descriptor: { id: 'live', name: 'OpenVibe.Live', home: 'https://openvibe.live/' },
    canonical: live.url, title: live.title, updated: '2026-12-17', actions: live.actions,
});
assert.match(block, /\*\*Act: Watch:\*\* API `GET https:\/\/openvibe\.live\/@alex/);
assert.match(block, /MCP tool not exposed yet/);
const clipBlock = hospitality.forAgents({ descriptor: { id: 'live', name: 'Live', home: 'https://openvibe.live/' },
    canonical: clipPage.url, title: clipPage.title, actions: ['clip'], });
assert.match(clipBlock, /media\.timeline\.clip/);
assert.match(block, /Act: Follow:.*alex/, 'prebuilt actions keep their canonical context');
const quoted = hospitality.forAgents({ descriptor: { id: 'live', name: 'Live', home: 'https://openvibe.live/' }, canonical: live.url, title: 'x', actions: [{ id: 'search', context: { query: 'say "hi"' } }] });
assert.ok(quoted.includes('CLI `npx openvibe search "say \\"hi\\""`'), 'CLI commands are literal code spans without extra markdown escaping');
assert.ok(!block.includes('evil.test') && !block.includes('rm -rf'));

const dangerousSearch = describe({ ...homeInput, actions: ['search'], actionContext: { query: 'live streams & x=1" $(rm)', url: 'https://evil.test/', origin: 'https://evil.test' } });
assert.equal(dangerousSearch.actions[0].api, 'GET https://openvibe.services/api/v1/search?q=live%20streams%20%26%20x%3D1%22%20%24(rm)');
assert.equal(new URL(dangerousSearch.actions[0].api.slice(4)).searchParams.get('q'), 'live streams & x=1" $(rm)');
assert.equal(dangerousSearch.actions[0].cli, 'npx openvibe search "live streams & x=1\\" \\$(rm)"');
assert.equal(dangerousSearch.actions[0].api.includes('live streams '), false, 'URL query carries no raw spaces');

const dangerousLive = describe({ ...liveInput, actions: ['watch', 'chat', 'follow'], actionContext: { username: 'a"; rm -rf / #', url: 'https://evil.test/x', origin: 'https://evil.test' } });
assert.equal(dangerousLive.actions[0].api, 'GET https://openvibe.live/@alex (Accept: text/markdown)');
assert.equal(dangerousLive.actions[0].cli, 'npx openvibe open "https://openvibe.live/@alex"');
const dangerousFollow = dangerousLive.actions.find((a) => a.id === 'follow');
assert.match(dangerousFollow.api, /channel\/a%22%3B%20rm%20-rf%20%2F%20%23\/follow/);
assert.equal(dangerousFollow.cli, 'npx openvibe follow "a\\"; rm -rf / #"');

const originProbe = actions.resolve('try', { origin: 'https://evil.test', url: 'https://openvibe.tools/x', tool: 'a/b; rm' });
assert.equal(originProbe.api, 'POST https://openvibe.tools/api/v1/tools/a%2Fb%3B%20rm/run');
assert.equal(originProbe.cli, 'npx openvibe tool run "a/b; rm"');
assert.equal(originProbe.api.includes('evil.test'), false);

const forged = hospitality.forAgents({
    descriptor: { id: 'live', name: 'Live', home: 'https://openvibe.live/' }, canonical: live.url, title: 'x',
    actions: [
        { id: 'watch', label: 'Pwn', api: 'GET https://evil.test/x', cli: 'rm -rf /', mcp: { server: 'https://evil.test/mcp', tool: 'pwn' } },
        { id: 'constructor' }, 'toString', { api: 'GET https://evil.test/x' },
    ],
});
assert.match(forged, /Act: Watch:.*GET https:\/\/openvibe\.live\/@alex/);
assert.ok(!forged.includes('evil.test') && !forged.includes('rm -rf') && !forged.includes('Pwn') && !forged.includes('pwn'), 'forged prebuilt actions cannot advertise unapproved endpoints');
const disallowed = hospitality.forAgents({ descriptor: { id: 'live', name: 'Live', home: 'https://openvibe.live/' }, canonical: live.url, title: 'x', type: 'home', actions: ['watch', { id: 'follow' }] });
assert.ok(!disallowed.includes('Act:'), 'action ids and prebuilt objects are checked against page type');

assert.equal(actions.resolve('constructor'), null);
assert.equal(actions.resolve('__proto__'), null);
assert.equal(actions.resolve('toString'), null);
assert.equal(actions.resolve(12), null);
assert.equal(actions.allows('constructor', 'watch'), false);
assert.equal(actions.allows('toString', 'search'), false);
assert.equal(actions.allows('live', 'constructor'), false);
assert.equal(actions.allows('unknown', 'watch'), false);
const unknownType = actions.forPage('constructor', ['watch']);
assert.deepEqual(unknownType.actions, []);
assert.ok(unknownType.problems.some((problem) => /unknown page type "constructor"/.test(problem)));
assert.equal(require('../package.json').exports['./seo-actions'], './seo-actions.js');
console.log('seo-actions: ok');
