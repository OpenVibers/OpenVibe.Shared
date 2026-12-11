'use strict';
// ov-compat.js: every optional part of the browser works or answers plainly, on browsers that lack it (12-11: an Android
// browser without speechSynthesis ended seven go-lives in a second; iPhone Safari tabs have no Notification; copy buttons
// had no fallback; speech stalled on an end that never came).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-compat.js'), 'utf8');

function browser(extra = {}) {
    const listeners = {};
    const doc = {
        body: { appendChild() {} },
        activeElement: null,
        execCommand: extra.execCommand || (() => false),
        createElement: () => ({ value: '', style: {}, setAttribute() {}, select() {}, setSelectionRange() {}, remove() {} }),
        addEventListener(type, f) { (listeners[type] = listeners[type] || []).push(f); },
        dispatchEvent(e) { (listeners[e.type] || []).forEach((f) => f(e)); return true; },
        visibilityState: 'visible',
    };
    const win = {
        document: doc,
        navigator: extra.navigator || { userAgent: 'Mozilla/5.0' },
        setTimeout, clearTimeout,
        isSecureContext: true,
        crypto: extra.crypto,
        CustomEvent: class { constructor(type) { this.type = type; } },
        Uint8Array,
        ...extra.globals,
    };
    vm.runInNewContext(SRC, { window: win, globalThis: win, Uint8Array, Array, Math, Promise, Number, String, Object, Error });
    return { win, listeners };
}

(async () => {
    // A browser with none of the optional parts: nothing throws, everything answers.
    {
        const { win } = browser();
        const C = win.OVCompat;
        assert.ok(C, 'OVCompat is defined');
        assert.strictEqual(C.speech.available, false);
        assert.strictEqual(await C.speech.speak('hello'), 'unavailable', 'no speech engine: speak answers, never throws');
        C.speech.cancel();
        assert.deepStrictEqual(Array.from(await C.speech.voices()), []);
        assert.strictEqual(C.notifications.supported, false);
        assert.strictEqual(C.notifications.permission, 'unsupported', 'an iPhone Safari tab: no Notification');
        assert.strictEqual(await C.notifications.ask(), 'unsupported');
        assert.strictEqual(C.notifications.show('x'), null);
        assert.match(C.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'a v4 id without crypto');
        assert.strictEqual(await C.copy('x'), false, 'no clipboard and no copy command: false, not a throw');
        await assert.rejects(C.media({ video: true }), (e) => e.name === 'NotSupportedError' && /browser can't use a camera/.test(e.message));
        const can = C.can;
        assert.deepStrictEqual([can.speech, can.notifications, can.share, can.wakeLock, can.media], [false, false, false, false, false]);
    }
    // In an app's built-in browser, the camera error says to open the page in a browser.
    {
        const { win } = browser({ navigator: { userAgent: 'Mozilla/5.0 (iPhone) Instagram 300.0' } });
        assert.strictEqual(win.OVCompat.inApp(), 'Instagram');
        await assert.rejects(win.OVCompat.media({}), /Instagram's built-in browser can't use the camera or microphone\. Open the page in Chrome or Safari\./);
    }
    // getRandomValues without randomUUID (older Safari, WebViews).
    {
        const { win } = browser({ crypto: { getRandomValues: (b) => { for (let i = 0; i < b.length; i++) b[i] = i * 17; return b; } } });
        assert.match(win.OVCompat.uuid(), /^[0-9a-f-]{36}$/);
    }
    // Copy: the Clipboard API refused (an embed without the permission) falls back to the copy command.
    {
        let used = '';
        const { win } = browser({
            navigator: { userAgent: 'x', clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) } },
            execCommand: (c) => { used = c; return true; },
        });
        assert.strictEqual(await win.OVCompat.copy('a link'), true);
        assert.strictEqual(used, 'copy');
    }
    // Pieces: a long text is read in pieces under Chrome's 15-second cut, split at sentences.
    {
        const { win } = browser();
        const text = 'One sentence here. '.repeat(30);
        const parts = Array.from(win.OVCompat.speech.chunks(text));
        assert.ok(parts.length >= 3 && parts.every((p) => p.length <= 181), `pieces of at most 180 (${parts.map((p) => p.length)})`);
        assert.ok(parts.every((p) => /\.$/.test(p)), 'each piece ends at a sentence');
        assert.deepStrictEqual(Array.from(win.OVCompat.speech.chunks('  ')), []);
    }
    // Speech: before any tap a browser that can say so refuses; after one it speaks every piece in order.
    {
        const said = [];
        const synth = {
            paused: false, speak(u) { said.push(u.text); setTimeout(() => u.onend && u.onend(), 1); }, cancel() {}, resume() {},
            getVoices: () => [{ name: 'Alex', lang: 'en-US' }], addEventListener() {},
        };
        class Utterance { constructor(t) { this.text = t; } }
        const nav = { userAgent: 'x', userActivation: { hasBeenActive: false } };
        const { win, listeners } = browser({ navigator: nav, globals: { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance } });
        let toldLocked = 0;
        win.document.addEventListener('ov-speech-locked', () => toldLocked++);
        assert.strictEqual(await win.OVCompat.speech.speak('hi'), 'locked', 'no tap yet: locked, not a silent nothing');
        assert.strictEqual(toldLocked, 1, 'the page is told once');
        listeners.pointerdown.forEach((f) => f({}));    // the first tap: a silent utterance opens the engine
        assert.strictEqual(said.length, 1);
        said.length = 0;
        const [a, b] = await Promise.all([win.OVCompat.speech.speak('First. '.repeat(40)), win.OVCompat.speech.speak('Second', { voice: 'Alex' })]);
        assert.deepStrictEqual([a, b], ['done', 'done']);
        assert.ok(said.length >= 3 && said[said.length - 1] === 'Second', 'the second waits for every piece of the first');
    }
    // Speech: an end that never comes is given up, and what waits behind it is still read.
    {
        const said = [];
        const synth = { speak(u) { said.push(u.text); if (u.text === 'ok') setTimeout(() => u.onend(), 1); }, cancel() {}, getVoices: () => [{ name: 'A' }], addEventListener() {} };
        class Utterance { constructor(t) { this.text = t; } }
        const { win } = browser({ navigator: { userAgent: 'x' }, globals: { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance } });
        const r = await Promise.all([win.OVCompat.speech.speak('stuck', { maxWaitMs: 30 }), win.OVCompat.speech.speak('ok')]);
        assert.deepStrictEqual(r, ['cut', 'done'], 'a stuck piece does not hold the queue');
    }
    // Speech after a hidden tab (12-11, Android): an engine left "speaking" something that never plays starts over when
    // the tab is back in view; an idle one is left alone.
    {
        const calls = [];
        const synth = { speaking: true, pending: false, paused: false, speak() {}, cancel() { calls.push('cancel'); this.speaking = false; }, resume() { calls.push('resume'); }, getVoices: () => [], addEventListener() {} };
        class Utterance { constructor(t) { this.text = t; } }
        const { win, listeners } = browser({ navigator: { userAgent: 'x' }, globals: { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance } });
        win.document.visibilityState = 'hidden';
        listeners.visibilitychange.forEach((f) => f());
        assert.deepStrictEqual(calls, [], 'nothing while hidden');
        win.document.visibilityState = 'visible';
        listeners.visibilitychange.forEach((f) => f());
        assert.deepStrictEqual(calls, ['cancel', 'resume'], 'back in view: a stuck engine starts over');
        calls.length = 0;
        listeners.visibilitychange.forEach((f) => f());
        assert.ok(!calls.includes('cancel'), 'an idle engine is not cut');
    }
    // Notifications: Android Chrome refuses the page's constructor; the service worker shows it.
    {
        let shown = '';
        class Refused { constructor() { throw new TypeError('Illegal constructor'); } }
        Refused.permission = 'granted';
        const nav = { userAgent: 'x', serviceWorker: { getRegistration: () => Promise.resolve({ showNotification: (t) => { shown = t; return Promise.resolve(); } }) } };
        const { win } = browser({ navigator: nav, globals: { Notification: Refused } });
        assert.strictEqual(win.OVCompat.notifications.show('New message', {}), null);
        await new Promise((r) => setTimeout(r, 5));
        assert.strictEqual(shown, 'New message');
    }
    console.log('ov-compat: speech, notifications, copy, ids and the camera work or answer plainly on every browser');
})().catch((e) => { console.error(e); process.exit(1); });
