'use strict';
/**
 * AL12: the aggregate Needs-you counts against the underlying lists. The server doc carries counts counted
 * apart from its buckets; every number the Action Center shows (the tab badges, the Dock mount's group heads
 * and the counts the Dock hears) must be the length of the list under it, even when the two disagree.
 *   node test/action-center-counts.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const linkedom = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'action-center.js'), 'utf8');
const item = (bucket, id) => ({
    bucket, service: 'codes', id: String(id), kind: 'code_task', title: `Task ${bucket} ${id}`, summary: '',
    href: 'https://openvibe.codes/', actions: bucket === 'waiting' ? ['approve'] : [],
    updated_at: '2026-12-20T00:00:00Z', steps: 0,
});

(async () => {
    const { window: lw, document } = linkedom.parseHTML('<!doctype html><html><head></head><body></body></html>');
    // The counts say 7 waiting, none running, 3 scheduled, 1 done, 2 failed. The lists say otherwise.
    const doc = {
        buckets: {
            waiting: [item('waiting', 1), item('waiting', 2)],
            running: [item('running', 1)],
            scheduled: [],
            done: Array.from({ length: 105 }, (_, i) => item('done', i + 1)),
            failed: [],
        },
        counts: { waiting: 7, running: 0, scheduled: 3, done: 1, failed: 2 },
        sources: {}, generated_at: '2026-12-20T01:00:00Z',
    };
    const ctx = {
        document, console, URL, JSON, Promise, Math, Date,
        Event: lw.Event, CustomEvent: lw.CustomEvent,
        location: { href: 'https://openvibe.network/', origin: 'https://openvibe.network' }, navigator: {},
        setTimeout: () => 0, clearTimeout: () => {},
        fetch: async () => ({ ok: true, status: 200, json: async () => doc }),
    };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx, { filename: 'action-center.js' });
    const ac = ctx.OpenVibeActionCenter;
    assert.ok(ac && typeof ac.open === 'function' && typeof ac.mount === 'function', 'the Action Center loads');

    const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
    const badge = (id) => document.querySelector(`[data-n="${id}"]`);
    const shown = () => [...document.querySelectorAll('.ovac-list .ovac-item')];

    ac.open({ token: 't', apiBase: 'https://openvibe.network' });
    await settle();

    // Every badge is its list's length, not the counted-apart number.
    assert.strictEqual(badge('waiting').textContent, '2', 'waiting badge counts its list');
    assert.strictEqual(badge('waiting').parentNode.getAttribute('aria-label'), 'Waiting, 2');
    assert.strictEqual(badge('running').textContent, '1', 'running badge counts its list');
    assert.strictEqual(badge('scheduled').textContent, '', 'an empty list has no badge');
    assert.strictEqual(badge('done').textContent, '99+', 'a long list caps the badge text');
    assert.strictEqual(badge('done').parentNode.getAttribute('aria-label'), 'Done today, 105', 'and says the exact length');
    assert.strictEqual(badge('failed').textContent, '', 'failed badge counts its (empty) list');

    // The first tab is the first list with something in it, and it renders exactly its badge's number.
    assert.strictEqual(shown().length, 2, 'the waiting list renders two items');
    assert.ok(shown().every((el) => el.dataset.bucket === 'waiting'), 'on the waiting tab');

    const click = (id) => document.querySelector(`[data-tab="${id}"]`).dispatchEvent(new ctx.Event('click'));
    click('running');
    assert.strictEqual(shown().length, 1, 'the running list renders its one item');
    click('done');
    assert.strictEqual(shown().length, 105, 'the done list renders every item its badge counted');
    click('failed');
    assert.strictEqual(shown().length, 0, 'the failed list is empty, as its blank badge said');

    // The Dock mount: group heads and the counts it reports are the same lengths.
    let heard = null;
    const box = document.createElement('div');
    document.body.appendChild(box);
    ac.mount(box, { token: 't', apiBase: 'https://openvibe.network', onCounts: (c) => { heard = c; } });
    await settle();
    const heads = Object.fromEntries([...box.querySelectorAll('.ovac-group')].map((h) => [h.dataset.bucket, h.querySelector('span').textContent]));
    assert.deepStrictEqual(heads, { waiting: '2', running: '1' }, 'group heads count their lists');
    assert.strictEqual(box.querySelectorAll('.ovac-item').length, 3, 'the mount renders what its heads counted');
    assert.deepStrictEqual({ ...heard }, { running: 1, waiting: 2, scheduled: 0, done: 105, failed: 0 }, 'the Dock hears list lengths, not counted-apart numbers');

    console.log('action-center-counts.test.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
