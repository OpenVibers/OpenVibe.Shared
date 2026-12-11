'use strict';
// scripts/browser-compat.js (4.398.0): lists optional browser parts called bare, the kind that ended seven go-lives in a
// second on an Android browser without speechSynthesis (12-11). It must find those and leave guarded calls alone, and
// this library must have none.
//   node test/browser-compat-script.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findings, browserFiles } = require('../scripts/browser-compat');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-compat-'));
fs.mkdirSync(path.join(dir, 'public', 'js'), { recursive: true });
const file = path.join(dir, 'public', 'js', 'page.js');
fs.writeFileSync(file, [
    'function goLive() {',
    '    speechSynthesis.cancel();',                                                     // 2: bare (the 12-11 crash)
    '}',
    'function notify(s) {',
    "    if (s.on && Notification.permission === 'granted') show();",                     // 5: bare (iPhone Safari)
    '}',
    'function speakSafe(t) {',
    "    if (!('speechSynthesis' in window)) return;",
    '    speechSynthesis.speak(new SpeechSynthesisUtterance(t));',                       // 9: guarded above
    '}',
    'function copy(t) { try { navigator.clipboard.writeText(t); } catch {} }',            // 11: try on the line
    'const id = () => (window.crypto && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()));',   // 12: guarded on the line
    'function share(u) {',
    '    if (!canShare) return;',
    '    navigator.share({ url: u }); // compat: canShare checks it',                    // 15: said so
    '}',
    'function other() {',
    '    window.OVCompat.speech.speak("hi");',                                            // the shared engine
    '    navigator.clipboard.writeText("x").then(ok);',                                   // 19: bare
    '}',
].join('\n'));
const got = findings(file).map((h) => `${h.line}:${h.name}`);
assert.deepStrictEqual(got, ['2:speechSynthesis', '5:Notification', '19:navigator.clipboard'], `found: ${got.join(' ')}`);
assert.ok(browserFiles(dir).includes(file), 'public/ is a browser tree');
// This library calls none bare.
const root = path.join(__dirname, '..');
const own = browserFiles(root).flatMap((f) => findings(f).map((h) => `${path.relative(root, f)}:${h.line} ${h.name}`));
assert.deepStrictEqual(own, [], 'openvibe-shared calls no optional browser part bare');
fs.rmSync(dir, { recursive: true, force: true });
console.log('browser-compat: bare calls found, guarded ones left alone, none in this library');
