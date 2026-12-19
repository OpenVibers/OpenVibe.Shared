'use strict';
const assert = require('node:assert/strict');
const { describe } = require('../seo-types');
const actions = require('../seo-actions');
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
const watch = live.actions.find((a) => a.id === 'watch');
assert.equal(watch.api, 'GET https://openvibe.live/@alex (Accept: text/markdown)');
assert.equal(watch.cli, 'npx openvibe open "https://openvibe.live/@alex"');
assert.equal(watch.mcp, null);
const follow = live.actions.find((a) => a.id === 'follow');
assert.match(follow.api, /\/api\/streams\/channel\/alex\/follow/);
assert.equal(follow.cli, 'npx openvibe follow alex');

const home = describe({ ...homeInput, actions: ['search'], actionContext: { query: 'live streams' } });
assert.deepEqual(home.problems, []);
assert.equal(home.actions[0].api, 'GET https://openvibe.services/api/v1/search?q=live streams');
assert.equal(home.actions[0].cli, 'npx openvibe search "live streams"');
assert.deepEqual(home.actions[0].mcp, { server: 'https://openvibe.services/mcp', tool: 'search' });

const clipPage = describe({ ...liveInput, type: 'clip', media: { ...liveInput.media, uploaded: '2026-12-10' }, actions: ['watch', 'clip'], actionContext: { object_id: 'med_01J0000000000000000000000A', from_ms: 0, to_ms: 30000 } });
assert.deepEqual(clipPage.problems, []);
const clip = clipPage.actions.find((a) => a.id === 'clip');
assert.match(clip.api, /POST https:\/\/openvibe\.media\/v1\/clips/);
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
console.log('seo-actions: ok');
