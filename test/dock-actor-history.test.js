'use strict';
// The Dock's Actor block, "Recent steps" (dock-actor.js): the real file runs on linkedom with a stubbed Network, the
// clock button is pressed, and the line in the list is checked for each answer of GET /api/v1/history/agents/recent.
//   • 403 { error: 'paused' }: "Your history is paused…", the Companion's line (OpenVibe.Extensions #32), never "the
//     setting is off" (plan 372: a pause is not a setting to turn on);
//   • 403 { error: 'not_allowed' } and a 403 with no reason: the setting line, as before;
//   • a 200 that is not a list (no JSON, no items): "unavailable", never "No recent history";
//   • an answer that lands after the block was destroyed opens nothing.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'dock-actor.js'), 'utf8');
const ACTOR = { id: 'act_1', name: 'Juniper', enabled: true, status: 'working', now: {}, asks: [] };
const PAUSED = 'Your history is paused. Turn it back on in My settings to allow this read.';
const OFF = 'Your agent history setting is off. Turn it on in My settings to allow this read.';
const NONE = 'Recent history is unavailable.';

const tick = () => new Promise((r) => setImmediate(r));

/** Mounts the block; `history` answers the agent history read: { status, body } (body a string is sent as is). */
async function mount(history) {
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><div id="box"></div></body></html>');
    const calls = [];
    let release = null;
    const fetch = async (url, init) => {
        calls.push({ url: String(url), auth: init && init.headers && init.headers.authorization, credentials: init && init.credentials });
        if (/\/api\/v1\/history\/agents\/recent/.test(url)) {
            if (history.hold) await new Promise((r) => { release = r; });
            const raw = typeof history.body === 'string' ? history.body : JSON.stringify(history.body);
            return { ok: history.status >= 200 && history.status < 300, status: history.status, json: async () => JSON.parse(raw) };
        }
        return { ok: true, status: 200, json: async () => ACTOR };
    };
    const noTimer = () => 0;
    // A fresh root each time (linkedom's window falls back to the process globals, so the block would mount once).
    const root = {};
    new Function('window', 'document', 'fetch', 'setInterval', 'clearInterval', SRC)(root, document, fetch, noTimer, () => {});
    const box = document.getElementById('box');
    const block = root.OpenVibeDockActor.mount(box, { token: async () => 'tok-1', base: 'https://actor.test', networkBase: 'https://network.test/' });
    for (let i = 0; i < 50 && !box.querySelector('.ovdac-past'); i++) await tick();
    const past = box.querySelector('.ovdac-past');
    assert.ok(past, 'the Actor row shows its clock button');
    const hist = box.querySelector('.ovdac-hist');
    return { box, block, past, hist, calls, release: () => release && release(), clicked: () => past.dispatchEvent(new window.Event('click')) };
}

async function read(history) {
    const t = await mount(history);
    t.clicked();
    for (let i = 0; i < 50 && (t.hist.hidden || t.past.disabled); i++) await tick();
    assert.strictEqual(t.hist.hidden, false, 'the list opens');
    assert.strictEqual(t.past.getAttribute('aria-expanded'), 'true');
    const asked = t.calls.find((c) => c.url.startsWith('https://network.test/api/v1/history/agents/recent?limit=10'));
    assert.ok(asked, 'the read goes to Network\'s opt-in agent endpoint');
    assert.deepStrictEqual([asked.auth, asked.credentials], ['Bearer tok-1', 'omit']);
    const text = t.hist.textContent;
    t.block.destroy();
    return text;
}

(async () => {
    assert.strictEqual(await read({ status: 403, body: { error: 'paused' } }), PAUSED, 'a paused history says it is paused');
    assert.strictEqual(await read({ status: 403, body: { error: 'not_allowed' } }), OFF, 'the setting off says the setting is off');
    assert.strictEqual(await read({ status: 403, body: 'not json' }), OFF, 'a 403 with no reason keeps the setting line');
    assert.strictEqual(await read({ status: 500, body: { error: 'paused' } }), NONE, 'only a 403 is a refusal');

    assert.strictEqual(await read({ status: 200, body: '<html>oops' }), NONE, 'a 200 that is not JSON is a failure, not "none"');
    assert.strictEqual(await read({ status: 200, body: {} }), NONE, 'a 200 without a list is a failure, not "none"');
    assert.strictEqual(await read({ status: 200, body: { items: 'x' } }), NONE);
    assert.strictEqual(await read({ status: 200, body: { items: [] } }), 'No recent history.', 'an empty list is the only "none"');
    assert.strictEqual(await read({ status: 200, body: { items: [{ type: 'video', title: '<b>A</b> stream' }, { type: 'chat', title: 'A room' }] } }),
        'video<b>A</b> streamchatA room', 'the visits are listed as text');

    // The answer lands after the Dock closed the block: nothing opens.
    const late = await mount({ status: 200, hold: true, body: { items: [{ type: 'video', title: 'Late' }] } });
    late.clicked();
    for (let i = 0; i < 20 && !late.calls.some((c) => /agents\/recent/.test(c.url)); i++) await tick();
    late.block.destroy();
    late.release();
    for (let i = 0; i < 20; i++) await tick();
    assert.strictEqual(late.hist.hidden, true, 'a late answer opens nothing');
    assert.strictEqual(late.hist.textContent, '', 'a late answer writes nothing');
    assert.strictEqual(late.past.disabled, false, 'the button is free again');

    console.log('dock-actor history: paused, off, failed and late answers passed');
})().catch((err) => { console.error(err); process.exit(1); });
