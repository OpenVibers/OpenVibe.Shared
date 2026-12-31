'use strict';
const assert = require('node:assert/strict');
const { setup, message } = require('./helpers/run-thread');

(async () => {
    const env = await setup();
    try {
        const w = env.host.querySelector('.ovr-words');
        const prefix = w.textContent;
        const chunks = Array.from({ length: 1000 }, (_, i) => `${i}🌍 `);
        await env.events(chunks.map((text) => ['delta', { seq: 1, text }]));
        assert.equal(env.frames.size, 1, 'one frame handles a burst of 1,000 chunks');
        assert.equal(w.childNodes.length, 1, 'chunks wait for the scheduled frame');
        env.flush();
        assert.equal(w.textContent, prefix + chunks.join(''), 'no text or Unicode is lost');
        assert.equal(w.childNodes.length, 2, 'one text tail instead of 1,000 nodes');
        await env.events([['delta', { seq: 1, text: 'next' }]]); env.flush();
        assert.equal(w.childNodes.length, 2, 'later frames reuse the text tail');
        await env.events([['delta', { seq: 1, text: 'obsolete' }], ['step', { step: message(1, 'Authoritative') }]]);
        env.flush();
        assert.equal(env.host.querySelector('.ovr-words').textContent, 'Authoritative', 'a stored step supersedes pending deltas');
        await env.events([['delta', { seq: 1, text: ' done' }], ['run', { run: { ref: 'codes:a', kind: 'code', status: 'done' } }]]);
        assert.equal(env.host.querySelector('.ovr-words').textContent, 'Authoritative done', 'a terminal run update also flushes before an end event');
        assert.equal(env.frames.size, 0);
        await env.events([['delta', { seq: 1, text: ' final' }], ['end', { status: 'done' }]]);
        assert.equal(env.host.querySelector('.ovr-words').textContent, 'Authoritative done final', 'end flushes the final text without waiting for a frame');
        assert.equal(env.frames.size, 0);
    } finally { env.view.destroy(); }

    const old = await setup();
    await old.events([['delta', { seq: 1, text: 'abandoned' }]]);
    await old.view.open('codes:b'); old.flush();
    assert.equal(old.host.querySelector('.ovr-words').textContent, 'Answer for codes:b');
    await old.events([['delta', { seq: 1, text: 'destroyed' }]], 'codes:b');
    old.view.destroy();
    assert.equal(old.frames.size, 0, 'destroy cancels a pending render');
    console.log('run-delta-batch: 1,000 deltas use one frame and one text tail; replacement, end and cleanup passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });
