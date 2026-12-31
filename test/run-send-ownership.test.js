'use strict';
const assert = require('node:assert/strict');
const { setup, message, tick } = require('./helpers/run-thread');

(async () => {
    const env = await setup('waiting');
    try {
        const sending = env.send('A late message');
        await tick();
        await env.view.open('codes:b'); env.flush();
        env.posts[0].resolve(message(1, 'A late message', 'person'));
        await sending;
        assert.equal(env.view.state.run.ref, 'codes:b');
        assert.match(env.host.querySelector('.ovr-thread').textContent, /Answer for codes:b/, 'A response cannot replace B at the same sequence');
        assert.ok(!env.host.textContent.includes('A late message'));
        // Even a retained composer callback must not post into an abandoned view.
        await env.composers[1]({ text: 'detached composer' });
        assert.equal(env.posts.length, 1, 'detached composer cannot send');
    } finally { env.view.destroy(); }

    const upload = await setup('waiting');
    try {
        const sending = upload.send('With files', [{ name: 'notes.txt', type: 'text/plain', size: 4 }, { name: 'next.txt', type: 'text/plain', size: 4 }]);
        await tick();
        await upload.view.open('codes:b');
        upload.uploads[0].resolve({ file: { url: 'https://example.com/notes.txt' } });
        await tick();
        assert.equal(upload.uploads.length, 1, 'navigation stops the remaining uploads');
        assert.equal(upload.posts.length, 0, 'upload completion after navigation cannot start a message');
        await sending;
    } finally { upload.view.destroy(); }

    const destroyed = await setup('waiting');
    const sending = destroyed.send('In flight'); await tick();
    destroyed.view.destroy();
    destroyed.posts[0].resolve(message(1, 'In flight', 'person')); await sending;
    assert.equal(destroyed.host.textContent, '', 'late send cannot remount a destroyed view');
    console.log('run-send-ownership: pending sends, uploads and detached composers stay in their task');
})().catch((err) => { console.error(err); process.exitCode = 1; });
