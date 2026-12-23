'use strict';
// Plan 58 (one Vibe conversation on every site): a question asked on openvibe.chat to two or three models reads the same
// in the Dock on Live. Chat's /api/vibe/chat puts the models' answers on the question (OpenVibe.Chat
// server/rooms/vibe-api.js, vibe-compare.js answers()); the Dock's Vibe tab shows one card a model under it, with the model,
// Chat's receipt (provider · cost · time), "Writing…" until it lands and the reason when it failed, and keeps asking for
// that question until every answer is in, also for a question sent from the Dock itself.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'dock-vibe.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'dock-vibe.css'), 'utf8');

const { window, document } = parseHTML('<!doctype html><html><head></head><body><div id="panel"></div></body></html>');
const timers = [];
const ctx = vm.createContext({ console, document, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {} });
ctx.window = ctx; ctx.globalThis = ctx;
vm.runInContext(SRC, ctx);
assert.ok(ctx.OpenVibeDockVibe, 'dock-vibe.js loads');

const iso = new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));
const server = [{ id: 10, from: 'you', text: 'Which sorting is faster?', at: iso, answers: [
    { model: 'openai/gpt-5-mini', status: 'finished', text: 'Merge sort, see https://openvibe.wiki/a/sort', provider: 'openai', cost_usd: 0.00123, ms: 1500, run_id: 'r1' },
    { model: 'anthropic/<img src=x onerror=alert(1)>', status: 'writing', text: '', provider: null, cost_usd: null, ms: null, run_id: null },
    { model: 'google/gemini-flash', status: 'failed', text: '', provider: null, cost_usd: null, ms: null, run_id: null, error: 'The model could not answer' },
] }];
const calls = [];
async function chatCall(p, opts) {
    calls.push(p);
    const u = new URL(p, 'https://openvibe.chat');
    if (u.pathname === '/api/vibe/chat') {
        const after = Number(u.searchParams.get('after')) || 0;
        return { chat: { slug: 'v1', name: 'Sorting', url: 'https://openvibe.chat/vibe/v1', models: ['openai/gpt-5-mini'] }, messages: clone(server.filter((m) => m.id > after)) };
    }
    if (u.pathname === '/api/vibe/ask') {
        const b = JSON.parse(opts.body);
        const mine = { id: 11, from: 'you', text: b.message, at: iso };
        server.push({ ...mine, answers: [{ model: 'openai/gpt-5-mini', status: 'writing', text: '' }, { model: 'mistral/small', status: 'writing', text: '' }] });
        return { chat: { slug: 'v1', name: 'Sorting', url: 'https://openvibe.chat/vibe/v1' }, message: mine };
    }
    throw Object.assign(new Error('unexpected ' + p), { status: 404 });
}
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const nextPull = async () => { const t = timers.filter((x) => x.ms >= 1000).pop(); timers.length = 0; t.fn(); await flush(); return t; };
const cards = (id) => [...document.querySelectorAll(`.ovdk-cmp[data-question="${id}"] .ovdk-cmp-a`)];
const words = (n) => n.textContent.replace(/\s+/g, ' ').trim();

(async () => {
    const panel = document.getElementById('panel');
    ctx.OpenVibeDockVibe.mount(panel, { chatCall, active: () => true, save: () => {}, state: () => ({ vibe: { slug: 'v1', at: iso } }) });
    await flush();

    // ── a comparison started on Chat reads the same here ────────────────────
    const asked = document.querySelector('.ovdk-msg[data-id="10"]');
    assert.ok(asked && asked.classList.contains('is-mine'), 'the question shows as the person\'s own message');
    const block = document.querySelector('.ovdk-cmp[data-question="10"]');
    assert.ok(block, 'the models\' answers show in the Dock');
    assert.strictEqual(asked.nextElementSibling, block, 'right under the question they answer');
    assert.strictEqual(block.getAttribute('aria-label'), '3 answers side by side');
    let c = cards(10);
    assert.strictEqual(c.length, 3, 'one card a model');
    assert.strictEqual(words(c[0].querySelector('header b')), 'openai/gpt-5-mini', 'each card names its model');
    assert.strictEqual(words(c[0].querySelector('header small')), 'openai · $0.0012 · 1.5s', 'Chat\'s receipt: provider, cost, time');
    assert.ok(words(c[0]).includes('Merge sort'), 'the finished answer is shown');
    assert.strictEqual(c[0].querySelector('a').getAttribute('href'), 'https://openvibe.wiki/a/sort', 'an https link in it is a link');
    assert.ok(c[1].classList.contains('is-writing') && words(c[1]).endsWith('Writing…'), 'an answer still coming says Writing…');
    assert.ok(!c[1].querySelector('small'), 'no receipt before it is finished');
    assert.strictEqual(c[1].querySelector('img'), null, 'a model name is text, never markup');
    assert.ok(c[2].classList.contains('is-failed') && words(c[2]).endsWith('The model could not answer'), 'a failed one says why');

    // ── the Dock keeps asking for that question until its answers land ──────
    let t = await nextPull();
    assert.strictEqual(t.ms, 1500, 'an answer being written is checked again quickly');
    assert.ok(calls.at(-1).includes('after=9'), `the question is asked for again: ${calls.at(-1)}`);
    server[0].answers[1] = { model: server[0].answers[1].model, status: 'finished', text: 'Quick sort on average.', provider: 'anthropic', cost_usd: 0.0004, ms: 2300 };
    t = await nextPull();
    c = cards(10);
    assert.strictEqual(document.querySelectorAll('.ovdk-cmp').length, 1, 'the cards are redrawn in place, not added twice');
    assert.ok(c[1].classList.contains('is-finished') && words(c[1]).includes('Quick sort on average.'), 'the answer that landed shows');
    assert.strictEqual(words(c[1].querySelector('header small')), 'anthropic · $0.0004 · 2.3s');
    t = await nextPull();
    assert.strictEqual(t.ms, 15000, 'once every answer is in, back to the slow check');
    assert.ok(calls.at(-1).includes('after=10'), `and only for what is new: ${calls.at(-1)}`);

    // ── a question sent from the Dock to a comparing chat gets its cards too ─
    const box = panel.querySelector('form.ovdk-send textarea');
    box.value = 'And for nearly sorted lists?';
    panel.querySelector('form.ovdk-send').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await flush();
    assert.ok(document.querySelector('.ovdk-msg[data-id="11"]'), 'the sent question shows');
    assert.ok(document.querySelector('.ovdk-typing'), 'while the answers are asked for');
    await nextPull();
    assert.ok(calls.at(-1).includes('after=10'), `the sent question is fetched again for its answers: ${calls.at(-1)}`);
    assert.strictEqual(cards(11).length, 2, 'its answers show under it');
    assert.ok(cards(11).every((x) => words(x).endsWith('Writing…')), 'each one writing');
    assert.strictEqual(document.querySelector('.ovdk-typing'), null, 'the cards replace the typing dots');
    assert.strictEqual(document.querySelector('.ovdk-err').hidden, true, 'and no failure is shown');

    // ── the look: side by side when there is room, never sideways scroll ───
    assert.match(CSS, /\.ovdk-cmp \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 180px\), 1fr\)\)/, 'cards side by side, or stacked on a phone');
    assert.match(CSS, /\.ovdk-cmp-a \{[^}]*min-width: 0/, 'a card never pushes the panel wider');
    assert.match(CSS, /\.ovdk-cmp-a header b \{[^}]*text-overflow: ellipsis/, 'a long model name is cut, not overflowing');
    for (const rule of CSS.split('Plan 58')[1].match(/\{[^}]*\}/g)) {
        for (const colour of rule.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) || []) assert.ok(rule.includes(`var(--`), `a colour comes from a theme token first: ${colour} in ${rule}`);
    }
    console.log('dock-vibe-compare: ok');
})().catch((e) => { console.error(e); process.exit(1); });
