'use strict';
// Read aloud on the person's own computer (plan 141: "optional voices on a person's own Link machine ... retaining the
// same choice"). In a sandbox with a stubbed Frame:
//   • off by default: nothing is asked, nothing is offered, and a saved 'machine' choice sends no word anywhere;
//   • turned on by the page, the choice is offered only on a clear yes from GET /speech/machine (404, error, junk: none);
//   • two asks at once are one request; an answer for the previous sign-in (the account changed while it waited) is none;
//   • words go to POST /speech/machine only, never to the paid /speech, and a computer that fails is said, not replaced;
//   • another voice chosen while one reads stops it: the rest of the answer is not sent on.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-speak.js'), 'utf8');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((ok) => setTimeout(ok, 0)); };

function sandbox(saved, frame) {
    const store = new Map(saved ? [['ov:speak', JSON.stringify(saved)]] : []);
    const asked = [], audios = [], utterances = [];
    const ctx = {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        navigator: { language: 'en-US' },
        speechSynthesis: { getVoices: () => [], speak(u) { utterances.push(u); setTimeout(() => u.onend && u.onend(), 0); }, cancel() {} },
        SpeechSynthesisUtterance: function (t) { this.text = t; },
        Audio: function (url) { this.url = url; audios.push(this); this.play = () => Promise.resolve(); this.pause = () => {}; },
        URL: { createObjectURL: () => `blob:${asked.length}`, revokeObjectURL() {} },
        fetch: async (url, o = {}) => {
            const call = { url, method: o.method || 'GET', auth: (o.headers || {}).authorization || '', body: o.body ? JSON.parse(o.body) : null };
            asked.push(call);
            return frame(call);
        },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        dispatchEvent() { return true; },
        setTimeout, clearTimeout, console, Promise,
    };
    ctx.window = ctx;
    vm.runInNewContext(SRC, ctx, { filename: 'ov-speak.js' });
    return { S: ctx.OpenVibeSpeak, store, asked, audios, utterances };
}
const answer = (status, body) => ({ ok: status < 300, status, json: async () => body, blob: async () => ({}) });
const yes = { ok: true, name: 'Gaming PC', voices: [{ id: 'piper:amy', name: 'Amy', line: 'Piper, American' }, { id: '', name: 'nameless' }, 'junk'] };
const frame = (call) => (call.method === 'GET' ? answer(200, yes) : answer(200, {}));

(async () => {
    // Off by default: nothing asked, nothing offered.
    let t = sandbox(null, frame);
    t.S.configure({ base: 'https://frame.test', headers: () => ({ authorization: 'Bearer a' }) });
    assert.strictEqual(await t.S.machine(), null, 'off unless the page turns it on');
    assert.deepStrictEqual(t.asked, [], 'and nothing is asked');
    assert.strictEqual(t.S.save({ engine: 'machine' }).engine, 'machine', 'the choice is kept in the same ov:speak setting');
    assert.strictEqual(t.S.save({ engine: 'robot' }).engine, 'device', 'anything else is this device');

    // A saved 'machine' choice on a page that has not turned it on sends no word anywhere, and says why.
    t = sandbox({ on: true, engine: 'machine' }, frame);
    t.S.configure({ base: 'https://frame.test' });
    let said = null; t.S.on(({ error }) => { if (error) said = error; });
    t.S.say('Private words.');
    await tick();
    assert.deepStrictEqual(t.asked, [], 'no word leaves for a computer the page did not turn on');
    assert.strictEqual(t.utterances.length, 0, 'and no other voice reads it instead');
    assert.match(said, /not on here/);

    // Turned on: a clear yes is offered, cleaned; anything else is none.
    t = sandbox(null, frame);
    t.S.configure({ base: 'https://frame.test', headers: () => ({ authorization: 'Bearer a' }), machine: true });
    const [m1, m2] = await Promise.all([t.S.machine(), t.S.machine()]);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(m1)), { name: 'Gaming PC', voices: [{ id: 'piper:amy', name: 'Amy', line: 'Piper, American' }] });
    assert.strictEqual(m1, m2, 'two asks at once share one answer');
    assert.strictEqual(t.asked.length, 1, 'and one request');
    assert.deepStrictEqual([t.asked[0].url, t.asked[0].method, t.asked[0].auth], ['https://frame.test/speech/machine', 'GET', 'Bearer a'], 'asked of the Frame as the person');
    for (const [status, body, why] of [[404, { error: 'not_found' }, 'a Frame without it'], [200, { ok: 'yes' }, 'not a clear yes'], [200, null, 'an empty answer'], [503, { ok: true }, 'a failed answer with ok in it']]) {
        const n = sandbox(null, () => answer(status, body));
        n.S.configure({ base: 'https://frame.test', machine: true });
        assert.strictEqual(await n.S.machine(), null, `${why} is none`);
    }
    const down = sandbox(null, () => { throw new Error('offline'); });
    down.S.configure({ base: 'https://frame.test', machine: true });
    assert.strictEqual(await down.S.machine(), null, 'an error is none, never yes');

    // The account changes while the answer is on its way: the old account's computer is not shown to the new one.
    let token = 'a', release = null;
    t = sandbox(null, (call) => new Promise((ok) => { release = () => ok(answer(200, yes)); }));
    t.S.configure({ base: 'https://frame.test', headers: () => ({ authorization: `Bearer ${token}` }), machine: true });
    const late = t.S.machine();
    await tick(2);
    token = 'b';
    release();
    assert.strictEqual(await late, null, 'an answer for the previous sign-in is none');

    // Words go to the computer only: never the paid /speech. A failure is said, not replaced by another voice.
    t = sandbox({ on: true, engine: 'machine', voice: 'piper:amy' }, (call) => (call.method === 'GET' ? answer(200, yes) : answer(503, null)));
    t.S.configure({ base: 'https://frame.test', machine: true });
    said = null; t.S.on(({ error }) => { if (error) said = error; });
    t.S.say('Read this on my computer.');
    await tick();
    assert.deepStrictEqual(t.asked.map((c) => [c.method, c.url]), [['POST', 'https://frame.test/speech/machine']], 'one request, to the computer');
    assert.deepStrictEqual(t.asked[0].body, { text: 'Read this on my computer.', voice: 'piper:amy', speed: 1 });
    assert.strictEqual(said, 'Your computer did not answer: choose another voice');
    assert.strictEqual(t.utterances.length, 0, 'no other voice reads it instead');

    // It plays here, at the chosen volume; another voice chosen mid-answer stops it, and the rest is not sent on.
    t = sandbox({ on: true, engine: 'machine', volume: 0.5 }, frame);
    t.S.configure({ base: 'https://frame.test', machine: true });
    t.S.say(`${'One sentence that goes on for a while. '.repeat(6)}${'Then more that goes on for a while. '.repeat(6)}${'And the last part of it. '.repeat(9)}`);
    await tick();
    assert.strictEqual(t.audios.length, 1, 'the first piece plays here');
    assert.strictEqual(t.audios[0].volume, 0.5, 'at the chosen volume');
    const sent = t.asked.length;
    assert.ok(t.asked.every((c) => c.url === 'https://frame.test/speech/machine'), 'every piece to the computer');
    t.S.save({ engine: 'openvibe' });
    assert.strictEqual(t.S.speaking(), false, 'another voice chosen stops what was being read');
    t.audios[0].onended();
    await tick();
    assert.strictEqual(t.asked.length, sent, 'and nothing more is sent, to the computer or to the paid voices');
    assert.strictEqual(t.audios.length, 1, 'and nothing more plays');

    console.log('speak-machine: off by default; offered only on a clear yes; one ask at once; an old sign-in\'s answer is none; words to the computer only; a change of voice stops it');
})().catch((e) => { console.error(e); process.exit(1); });
