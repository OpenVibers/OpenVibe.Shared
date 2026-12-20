'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const files = require('../files');
require('node:child_process').execFileSync(process.execPath, [require.resolve('../scripts/build-chat-ai-mark-client'), '--check']);
const c = require('openvibe-shared/chat-ai-mark');
const { isMessage, html, classifyGlobalRoomOrigin: origin, canGroupRoomMessages: sameRoom, collapsedRoomPreview: preview } = c;
const a = 'usr_' + 'A'.repeat(26);
const b = 'usr_' + 'B'.repeat(26);
const room = { is_global: false, channel_user_id: 18, stream_id: 42, stream_channel: 'streamer', stream_channel_subject: a };
assert.deepEqual(origin({ is_global: true, username: 'human' }), { kind: 'global' });
assert.deepEqual(origin({ is_global: 1, stream_id: 0, source_channel: null }), { kind: 'global' });
assert.deepEqual(origin({ is_global: true, voiceChannelId: 'existing-global-call' }), { kind: 'global' });
assert.deepEqual(origin(room), { kind: 'room', owner: '18', subject: a, handle: 'streamer', label: 'streamer' });
assert.deepEqual(origin({ ...room, is_global: 0, stream_id: null, source_channel: 'Streamer', stream_channel_name: ' The Streamer ' }),
    { kind: 'room', owner: '18', subject: a, handle: 'streamer', label: 'The Streamer' });
for (const invalid of [
    null, { ...room, roomId: 'private' }, { ...room, voice_channel_id: 7 },
    { ...room, source_stream_id: 44 }, { ...room, source_channel: 'another' },
    { ...room, channel_user_id: 'not a number' }, { ...room, stream_id: Number.MAX_SAFE_INTEGER + 1 },
    { ...room, channel_user_id: null, stream_channel_subject: null },
    { ...room, is_global: 'false' }, { ...room, stream_channel: 'stream-42' },
    { ...room, is_global: true }, { is_global: true, source_platform: 'ai' },
    { is_global: true, is_ai: true }, { is_global: true, source_channel: 'streamer' },
    { is_global: 1, stream_channel: 'streamer' }, { is_global: true, stream_channel_subject: a },
]) assert.equal(origin(invalid), null, 'unknown or ambiguous origin never joins a room');
assert.ok(sameRoom(origin(room), origin({ ...room, stream_id: '43', stream_channel: 'renamed' })), 'stable owner across slots and rename');
assert.ok(sameRoom(origin(room), origin({ ...room, channel_user_id: null })), 'matching subject is sufficient');
assert.equal(sameRoom(origin(room), origin({ ...room, stream_channel_subject: b })), false, 'conflicting subjects outweigh a matching owner');
assert.equal(sameRoom(origin(room), origin({ ...room, channel_user_id: 37 })), false, 'conflicting owners outweigh a matching subject and handle');
assert.equal(sameRoom(origin(room), origin({ is_global: true })), false, 'a genuine Global line is a group boundary');
assert.equal(sameRoom(origin(room), null), false, 'unresolved origin is never attached to a card');

const generated = { username: 'plainhandle', source_platform: 'ai', message: 'Generated line' };
const human = { username: '[AI] Human', is_ai: 'false', role: 'bot', message: ' Human   line ' };
assert.ok(isMessage(generated) && isMessage({ is_ai: true }));
for (const line of [null, human, { source_platform: 'AI' }, { is_ai: 1 }, { metadata: { is_ai: true } }]) {
    assert.equal(isMessage(line), false);
    assert.equal(html(line), '');
}
assert.match(html(generated), /class="chat-ai-badge"[^>]+aria-label="AI viewer message">AI<\/span>/);
assert.equal(preview([human, { is_filtered: true, message: 'filtered' }, generated]), 'Human line');
assert.equal(preview([generated, { is_ai: true, message: 'another AI line' }]), '');
assert.equal(preview([human, { is_deleted: true, message: 'deleted' }]), 'Human line');

for (const name of ['chat-ai-mark-client.js', 'chat-ai-mark.css']) assert.ok(files.isBrowserFile(name), name + ' is served on the same origin');
const window = {};
vm.runInNewContext(fs.readFileSync(files.path('chat-ai-mark-client.js'), 'utf8'), { window });
assert.equal(window.ovChatAiMark.html(generated), c.html(generated), 'browser and SSR emit identical disclosure');
assert.equal(window.ovChatAiMark.collapsedRoomPreview([human, generated]), 'Human line');
console.log('chat-ai-mark: server/browser contracts, real AI only, stable room keys, hidden AI preview, and served assets passed');
