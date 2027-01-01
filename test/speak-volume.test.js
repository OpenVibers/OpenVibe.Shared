'use strict';
// Read aloud has a volume next to its voice and speed (plan 141: "appropriate voice/volume and stop controls"). In a
// sandbox with this browser's voices and an <audio> stood in for:
//   • an old saved choice with no volume reads at full volume, as it did before;
//   • a saved volume is kept between 0.1 and 1 (never silent: off is the switch), and junk falls back to full;
//   • this device's voice speaks at the chosen volume, and so does an OpenVibe voice;
//   • a new volume while an OpenVibe voice reads changes the sound at once, and holds for the next sentence.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-speak.js'), 'utf8');
const tick = () => new Promise((ok) => setTimeout(ok, 0));

function sandbox(saved) {
    const store = new Map(saved ? [['ov:speak', JSON.stringify(saved)]] : []);
    const utterances = [], audios = [], asked = [];
    const ctx = {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        navigator: { language: 'en-US' },
        speechSynthesis: { getVoices: () => [], speak(u) { utterances.push(u); setTimeout(() => u.onend && u.onend(), 0); }, cancel() {} },
        SpeechSynthesisUtterance: function (t) { this.text = t; },
        Audio: function (url) { this.url = url; this.volume = 1; audios.push(this); this.play = () => Promise.resolve(); this.pause = () => {}; },
        URL: { createObjectURL: () => `blob:${asked.length}`, revokeObjectURL() {} },
        fetch: async (url, o) => { asked.push(JSON.parse(o.body)); return { ok: true, blob: async () => ({}) }; },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        dispatchEvent() { return true; },
        setTimeout, clearTimeout, console,
    };
    ctx.window = ctx;
    vm.runInNewContext(SRC, ctx, { filename: 'ov-speak.js' });
    return { S: ctx.OpenVibeSpeak, store, utterances, audios, asked };
}

(async () => {
    // An old choice, saved before there was a volume: full, as it always was.
    let t = sandbox({ on: true, engine: 'device', voice: '', rate: 1 });
    assert.strictEqual(t.S.prefs().volume, 1, 'an old saved choice reads at full volume');

    // Kept in bounds, saved, junk falls back.
    assert.strictEqual(t.S.save({ volume: 0.5 }).volume, 0.5);
    assert.strictEqual(JSON.parse(t.store.get('ov:speak')).volume, 0.5, 'the volume is kept on this device');
    assert.strictEqual(t.S.save({ volume: 0 }).volume, 0.1, 'never silent: off is the switch');
    assert.strictEqual(t.S.save({ volume: 7 }).volume, 1, 'never above full');
    assert.strictEqual(t.S.save({ volume: 'loud' }).volume, 1, 'junk is full');
    t.store.set('ov:speak', JSON.stringify({ on: true, volume: -3 }));
    assert.strictEqual(t.S.prefs().volume, 0.1, 'a stored value out of bounds reads in bounds');

    // This device's voice speaks at the chosen volume.
    t = sandbox({ on: true, engine: 'device', volume: 0.25 });
    t.S.say('Quiet words.');
    for (let i = 0; i < 5 && !t.utterances.length; i++) await tick();
    assert.strictEqual(t.utterances.length, 1);
    assert.strictEqual(t.utterances[0].volume, 0.25, "this device's voice speaks at the chosen volume");

    // An OpenVibe voice plays at the chosen volume; a change while it reads is heard at once and holds.
    t = sandbox({ on: true, engine: 'openvibe', volume: 0.75 });
    t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: 'Bearer a' }) });
    let endFirst = null;
    t.S.say(`${'One sentence that goes on. '.repeat(9)}Then another one.`);
    for (let i = 0; i < 10 && !t.audios.length; i++) await tick();
    assert.strictEqual(t.audios.length, 1, 'the first piece plays');
    assert.strictEqual(t.audios[0].volume, 0.75, 'an OpenVibe voice plays at the chosen volume');
    assert.ok(!('volume' in t.asked[0]), 'the volume stays on this device: the Frame is asked only for words, voice and speed');
    t.S.save({ volume: 0.5 });
    assert.strictEqual(t.audios[0].volume, 0.5, 'a new volume is heard at once');
    endFirst = t.audios[0].onended; endFirst();
    for (let i = 0; i < 10 && t.audios.length < 2; i++) await tick();
    assert.strictEqual(t.audios.length, 2, 'the next piece plays');
    assert.strictEqual(t.audios[1].volume, 0.5, 'and the new volume holds for the next sentence');
    t.S.stop();

    console.log('speak-volume: full by default, kept in bounds on this device, both voices speak at it, a change is heard at once');
})().catch((e) => { console.error(e); process.exit(1); });
