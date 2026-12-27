'use strict';
// ov-audio.js (OVAudio), the one sound player: its markup is an OpenVibe.Publishing audio block's (the same classes, so
// both read as one player), every word is text, only a safe source gets a player, the lines play in time order, a wave
// is one character a bar scaled to the loudest, and with Publishing's blocks-audio.js already driving the page it binds
// nothing (a press must never play and pause at once). Plain Node, a stubbed document.
//   node test/ov-audio.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-audio.js'), 'utf8');
function load(win = {}) {
    const listened = [];
    const classes = new Set();
    const document = {
        currentScript: null,
        documentElement: { classList: { add: (c) => classes.add(c) } },
        addEventListener: (type) => listened.push(type),
        getElementById: () => null,
    };
    const window = Object.assign({ document }, win);
    vm.runInNewContext(SRC, Object.assign(window, { window, document, globalThis: window }));
    return { A: window.OVAudio, listened, classes, window };
}

const { A, listened, classes, window } = load();
assert.ok(A && typeof A.html === 'function' && typeof A.create === 'function', 'OVAudio is defined');
assert.ok(classes.has('ov-audio-on'), 'the page says the player runs, so the browser\'s own controls hide');
assert.deepStrictEqual(['click', 'input', 'play', 'pause', 'ended', 'loadedmetadata', 'error'].filter((t) => !listened.includes(t)), [], 'it drives the page');
assert.strictEqual(window.__ovAudioBlocks, true, 'a later Publishing blocks-audio.js stands down');

// The markup: Publishing's classes, a 48 px button's hook, the range, the time, the words in time order.
const out = A.html({ src: '/m/a.opus', id: 'med_1', seconds: 75, by: 'Ana <b>', title: 'On the call', when: 'Dec 22', peaks: '0123456789abcdefz',
    lines: [{ at: 62, text: 'Later <i>words</i>' }, { at: 4, text: 'First words' }, { at: 'x', text: 'no time' }, { at: 9 }] });
for (const cls of ['ov-audio', 'ov-audio-by', 'ov-audio-bar', 'ov-audio-play', 'ov-audio-wave', 'ov-audio-all', 'ov-audio-done', 'ov-audio-seek', 'ov-audio-time', 'ov-audio-words', 'ov-audio-line', 'ov-audio-at']) {
    assert.ok(out.includes(`class="${cls}"`), cls);
}
assert.ok(/<figure class="ov-audio" data-media-id="med_1" data-state="available" data-ov-audio>/.test(out), out.slice(0, 120));
assert.ok(out.includes('<b>Ana &lt;b&gt;</b> · On the call · <span>Dec 22</span>'), 'who, what and when, as text');
assert.ok(out.includes('aria-label="Play: Ana &lt;b&gt; · On the call · Dec 22"'));
assert.ok(out.includes('max="75"') && out.includes('<span class="ov-audio-time">1:15</span>'), 'the length before it loads');
assert.ok(out.includes('<audio controls preload="none" src="/m/a.opus"></audio>'), 'the browser\'s own player stays under it, for no script');
const at = [...out.matchAll(/data-at="([^"]+)"/g)].map((m) => m[1]);
assert.deepStrictEqual(at, ['4', '62'], 'lines in time order; one with no time or no words is left out');
assert.ok(out.includes('aria-label="Play from 1:02">1:02</button> <span>Later &lt;i&gt;words&lt;/i&gt;</span>'), 'a line is text');
assert.strictEqual((out.match(/viewBox="0 0 51 32"/g) || []).length, 2, 'both waves: 17 bars, 3 units each');

// No peaks: a flat row of 48 bars. Words without times: one paragraph.
const flat = A.html({ src: 'https://openvibe.media/a.mp3', words: 'Said <then>' });
assert.ok(flat.includes('viewBox="0 0 144 32"') && flat.includes('<p>Said &lt;then&gt;</p>') && !flat.includes('ov-audio-line'));

// Only http(s), blob: and this site's paths play; anything else keeps the words and says so.
for (const src of ['javascript:alert(1)', 'data:audio/wav;base64,AA', '//evil.example/a.mp3', '', null]) {
    const bad = A.html({ src, lines: [{ at: 0, text: 'kept' }] });
    assert.ok(!bad.includes('data-ov-audio') && !bad.includes('<audio') && bad.includes('This recording is not available.') && bad.includes('kept'), String(src));
}
assert.ok(A.html({ src: 'blob:https://openvibe.media/1' }).includes('data-ov-audio'), 'a file just picked plays');

// The wave: the loudest of each bar, scaled to the loudest bar; channels together; silence is flat.
const quietLoud = new Float32Array(800).map((_, i) => (i < 400 ? 0.1 : 0.8) * (i % 2 ? 1 : -1));
const w = A.peaks(quietLoud, 8);
assert.strictEqual(w, '4444zzzz');
assert.strictEqual(A.peaks([new Float32Array(80), new Float32Array(80).fill(-0.5)], 8), 'zzzzzzzz', 'the loudest channel counts');
assert.strictEqual(A.peaks(new Float32Array(80), 8), '00000000');
assert.strictEqual(A.peaks(quietLoud, 3).length, 8, 'at least 8 bars');
assert.strictEqual(A.peaks(quietLoud, 999).length, 240, 'at most 240 bars');
assert.ok(/^[0-9a-z]{48}$/.test(A.peaks(quietLoud)), '48 bars by default');

// A browser reads `\\` as `/` and drops tabs and line breaks, so these are another site, as `//host` is: no player.
for (const src of ['/\\evil.example/a.mp3', '/\t/evil.example/a.mp3', '/\n/evil.example/a.mp3', '/\r\\evil.example/a.mp3']) {
    assert.strictEqual(new URL(src, 'https://openvibe.network/').host, 'evil.example', 'the browser goes off the site');
    const off = A.html({ src, lines: [{ at: 0, text: 'kept' }] });
    assert.ok(!off.includes('data-ov-audio') && !off.includes('<audio') && off.includes('This recording is not available.') && off.includes('kept'), JSON.stringify(src));
}
assert.ok(A.html({ src: '/m/a\tb.opus' }).includes('src="/m/ab.opus"'), 'a path on this site still plays, as the browser reads it');

// A length that is no number of seconds (a live sound's duration is Infinity) shows no length, never "Infinity:NaN".
const endless = A.html({ src: '/m/a.opus', seconds: Infinity });
assert.ok(endless.includes('max="1"') && endless.includes('<span class="ov-audio-time"></span>') && !/Infinity|NaN/.test(endless), endless);

// A line whose time is null, '' or true has no time: it is left out, never played from 0:00.
const timed = A.html({ src: '/m/a.opus', lines: [{ at: null, text: 'null' }, { at: '', text: 'empty' }, { at: true, text: 'yes' }, { at: '7', text: 'seven' }] });
assert.deepStrictEqual([...timed.matchAll(/data-at="([^"]+)"/g)].map((m) => m[1]), ['7'], timed);
assert.ok(!/>(null|empty|yes)</.test(timed));

// Who, what and when are words: a number or an object is left out of the caption as it is of the button's name.
const odd = A.html({ src: '/m/a.opus', by: 5, title: 'On the call', when: {} });
assert.ok(odd.includes('<figcaption class="ov-audio-by">On the call</figcaption>') && odd.includes('aria-label="Play: On the call"') && !odd.includes('[object'), odd);

// A sample that is not a number of loudness (Infinity, NaN) is not a bar: still one character a bar.
assert.strictEqual(A.peaks([0.5, Infinity, NaN, 0.25, 0, 0, 0, 0], 8), 'z00i0000');

// draw() takes the wave as text: a wave given as a number draws those bars, never a NaN box.
const drawn = [];
const svg = () => { const s = { attrs: {}, setAttribute: (k, v) => { s.attrs[k] = v; }, querySelector: () => ({ setAttribute: (k, v) => { s.attrs[k] = v; } }) }; drawn.push(s); return s; };
const fig = { dataset: {}, querySelectorAll: () => [svg(), svg()] };
A.draw(fig, 12345678);
assert.deepStrictEqual(drawn.map((s) => s.attrs.viewBox), ['0 0 24 32', '0 0 24 32']);
assert.ok(drawn.every((s) => /^M1\.5 /.test(s.attrs.d)) && fig.dataset.peaks === '12345678', JSON.stringify(drawn[0].attrs));

// Publishing's player got here first: the same markup, so this one only builds; it binds nothing.
const second = load({ __ovAudioBlocks: true });
assert.ok(second.A && second.classes.has('ov-audio-on'));
assert.deepStrictEqual(second.listened, [], 'no second set of listeners');

console.log('ov-audio: all checks passed');
