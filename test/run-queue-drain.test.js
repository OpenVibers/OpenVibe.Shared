'use strict';
const assert = require('node:assert/strict');
const { setup, message, tick } = require('./helpers/run-thread');

(async () => {
    const end = await setup();
    try {
        for (const text of ['first', 'second', 'third']) await end.send(text);
        assert.equal(end.posts.length, 0);
        await end.events([['end', { status: 'done' }]]);
        assert.equal(end.posts.length, 1);
        for (let i = 0; i < 3; i++) {
            assert.equal(end.posts[i] && end.posts[i].text, ['first', 'second', 'third'][i], 'one terminal event drains every queued message in order');
            end.posts[i].resolve(message(i + 2, end.posts[i].text, 'person')); await tick();
        }
        assert.equal(end.host.querySelectorAll('.is-queued').length, 0);
    } finally { end.view.destroy(); }

    const busy = await setup();
    try {
        await busy.send('one'); await busy.send('two');
        await busy.status('waiting'); await busy.status('waiting');
        assert.equal(busy.posts.length, 1, 'duplicate status events cannot overlap sends');
        await busy.send('three');
        assert.equal(busy.posts.length, 1, 'a fresh send stays behind an in-flight queued message');
        await busy.status('running');
        busy.posts[0].resolve(message(2, 'one', 'person')); await tick();
        assert.equal(busy.posts.length, 1, 'busy pauses the drain');
        await busy.status('waiting');
        assert.equal(busy.posts[1].text, 'two');
        await busy.view.open('codes:b');
        busy.posts[1].resolve(message(3, 'two', 'person')); await tick();
        assert.equal(busy.posts.length, 2, 'navigation prevents the next queued send');
        assert.match(busy.host.textContent, /Answer for codes:b/);
    } finally { busy.view.destroy(); }

    const failure = await setup();
    try {
        await failure.send('failed'); await failure.send('next');
        await failure.status('waiting');
        failure.posts[0].fail('Try again later'); await tick();
        assert.match(failure.host.querySelector('.is-queued.is-failed').textContent, /Try again later/, 'failed message stays visible with its error');
        assert.equal(failure.posts.length, 1, 'failure stops the current drain without retrying');
        await failure.status('waiting');
        assert.equal(failure.posts[1].text, 'next', 'later status can resume the remaining queue');
        failure.posts[1].resolve(message(2, 'next', 'person')); await tick();
        assert.equal(failure.posts.length, 2, 'failed message is never silently retried');
    } finally { failure.view.destroy(); }
    console.log('run-queue-drain: FIFO, single owner, busy pause, failure and navigation passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });
