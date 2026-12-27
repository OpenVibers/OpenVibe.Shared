'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 131: Vibe's voice without the browser's speech recognition, and what Vibe did with its Undo, in a real headless
// Chrome (its fake microphone, a real MediaRecorder) against a stand-in for Chat's /api/vibe:
//   • a normal press: hold, let go, one recording reaches /api/vibe/listen and its words are asked; the mic is let go;
//   • a tap and nothing more: the recording ends on its own at 30 s (the clock is moved on), heard once;
//   • a double tap while the browser opens the mic: one microphone, one recording;
//   • leaving while recording (the Dock closed, another tab: pause()): the mic is let go at once, nothing is heard or asked;
//     leaving while the browser still opens the mic: it is let go as it opens, nothing is recorded;
//   • held and let go before the browser opened the mic: it is let go as it opens, nothing is recorded;
//   • leaving while the words are on their way back: they are never asked;
//   • with speech recognition, talk() (Alt+V) listens only for the conversation showing, not the list or a paused tab;
//   • a timer Vibe started: its chip on Vibe's own answer, Undo with its name, one undo for two clicks, the timer read
//     again; Undo only for a day; one undone already in another tab reads stopped and the timer is read again.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-vibe-voice-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const iso = (ago) => new Date(Date.now() - ago).toISOString();
let listened = [], asked = [], undone = [], listenDelay = 0;
const HEARD = 'remind me to drink water at 3';
const vibeMsgs = () => [
    { id: 701, from: 'you', text: 'Start a 25-minute focus timer', at: iso(60e3), results: [{ kind: 'timer', action: 'set', title: 'Not mine' }] },
    { id: 702, from: 'vibe', text: 'Timer started.', at: iso(50e3), results: [{ kind: 'timer', action: 'set', id: 'tmr_1', title: 'Focus', when: '25 min' }, { kind: 'timer', action: 'set', id: 'tmr_2', title: 'Tea', when: '4 min' }] },
    { id: 650, from: 'vibe', text: 'Timer started.', at: iso(2 * 24 * 3600e3), results: [{ kind: 'timer', action: 'set', id: 'tmr_0', title: 'Yesterday' }] },
].sort((a, b) => a.id - b.id);
let msgs = vibeMsgs();

// Before dock-vibe.js: no speech recognition (Firefox's case), the fake microphone opened after a moment (as a browser
// asking for it does), every stream it gave kept to look at, and the 30 s cap moved on to ?cap= ms.
const PRELUDE = `
window.recognitions = 0;
// ?sr: a browser with speech recognition (Chrome's case), a stand-in that counts the times it starts listening.
class FakeSR { start() { window.recognitions++; } stop() { setTimeout(() => this.onend && this.onend(), 0); } abort() { this.stop(); } }
for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) { try { delete window[k]; } catch (e) {} if (window[k]) window[k] = undefined; if (location.search.includes('sr')) window[k] = FakeSR; }
window.mics = []; window.caps = []; window.refreshes = 0;
const realMic = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
// ?open= ms: a browser slower to open the mic (a Bluetooth headset, its own prompt).
const openMs = Number(new URLSearchParams(location.search).get('open')) || 300;
navigator.mediaDevices.getUserMedia = async (c) => { await new Promise((r) => setTimeout(r, openMs)); const s = await realMic(c); window.mics.push(s); return s; };
const capMs = Number(new URLSearchParams(location.search).get('cap')) || 0;
const realTimeout = window.setTimeout;
window.setTimeout = function (f, ms, ...a) { if (ms === 30000) { window.caps.push(ms); if (capMs) ms = capMs; } return realTimeout.call(window, f, ms, ...a); };
const call = async (p, o = {}) => {
    const headers = {}; if (o.body != null) headers['content-type'] = o.type || 'application/json';
    const r = await fetch(p, { method: o.method || 'GET', body: o.body, headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || String(r.status)); e.status = r.status; e.code = j.code; throw e; }
    return j;
};
window.ctx = { chatCall: call, active: () => true, save: () => {}, refresh: () => { window.refreshes++; },
    state: () => (location.search.includes('chat') ? { vibe: { slug: 'v1', at: new Date().toISOString() } } : {}) };`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vibe</title><link rel="icon" href="data:,">
<style>body{margin:0;font:15px system-ui}#panel{max-width:420px;height:640px;display:flex;flex-direction:column}</style>
<script>${PRELUDE}</script><script src="/dock-vibe.js"></script></head><body><div id="panel"></div>
<script>const G = OpenVibeDockVibe.GLYPHS; window.api = OpenVibeDockVibe.mount(document.getElementById('panel'), { ...window.ctx, icons: { vibe: G.spark, send: G.send, clock: G.clock, bell: G.bell } });</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
        const u = new URL(req.url, 'http://x');
        const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
        if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
        const file = /^\/([a-z0-9-]+\.js)$/.exec(u.pathname);
        if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
        if (u.pathname === '/api/vibe/conversations') return json(200, { conversations: [], count: 0 });
        if (u.pathname === '/api/vibe/chat') return json(200, { chat: { slug: 'v1', name: 'Vibe', url: 'https://openvibe.chat/vibe/v1' }, messages: msgs.filter((m) => m.id > (Number(u.searchParams.get('after')) || 0)) });
        if (u.pathname === '/api/vibe/listen' && req.method === 'POST') {
            listened.push({ type: req.headers['content-type'], bytes: Buffer.concat(chunks).length, lang: u.searchParams.get('lang') });
            return setTimeout(() => json(200, { text: HEARD }), listenDelay);
        }
        if (u.pathname === '/api/vibe/ask' && req.method === 'POST') {
            asked.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
            return json(201, { chat: { slug: 'v1', name: 'Vibe', url: 'https://openvibe.chat/vibe/v1' }, message: { id: 900 + asked.length, from: 'you', text: asked[asked.length - 1].message, at: iso(0) } });
        }
        if (u.pathname === '/api/vibe/undo' && req.method === 'POST') {
            const b = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            undone.push(b);
            // The second timer was undone in another tab: Chat says 409 vibe.undo_already (rooms/vibe-results.js).
            if (b.index === 1) return setTimeout(() => json(409, { error: 'That is already undone', code: 'vibe.undo_already' }), 150);
            const m = msgs.find((x) => x.id === b.message_id);
            m.results = m.results.map((r, k) => (k === b.index ? { ...r, action: 'stopped' } : r));
            return setTimeout(() => json(200, { results: m.results, undone: { kind: 'timer', id: m.results[b.index].id } }), 150);
        }
        return json(404, {});
    });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
    const end = Date.now() + ms;
    for (;;) {
        const v = await fn();
        if (v) return v;
        if (Date.now() > end) throw new Error(`timed out: ${what}`);
        await wait(60);
    }
}
const MIC = "document.querySelector('.ovdk-mic')";
const press = (p) => p.evaluate(`${MIC}.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))`);
const release = (p) => p.evaluate(`${MIC}.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }))`);
const micState = (p) => p.evaluate(`({ opened: window.mics.length, live: window.mics.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length,
    on: ${MIC}.getAttribute('aria-pressed') === 'true', caps: window.caps.slice(), box: document.querySelector('.ovdk-send textarea').value })`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-vibe-voice-')),
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
    const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 860 });
    // A fresh Vibe conversation with the mic, the counts cleared.
    const fresh = async (query = '') => {
        listened = []; asked = []; undone = []; listenDelay = 0;
        await p.goto(base + query, { maxMs: 6000 });
        await until(() => p.evaluate("!!document.querySelector('.ovdk-vibe-new')"), 'the list of chats');
        await p.evaluate("document.querySelector('.ovdk-vibe-new').click()");
        await until(() => p.evaluate(`!!${MIC}`), 'the mic');
    };
    try {
        // 1. A normal press: hold for a second and a half, let go.
        await fresh();
        await press(p);
        await until(async () => (await micState(p)).on, 'recording');
        await wait(1500);
        await release(p);
        await until(() => asked.length === 1, 'the words asked');
        assert.strictEqual(listened.length, 1, 'one recording heard');
        assert.strictEqual(listened[0].type, 'audio/webm', `a constrained format, without its codec: ${listened[0].type}`);
        assert.ok(listened[0].bytes > 800 && listened[0].bytes <= 1024 * 1024, `a real recording under Chat's 1 MB: ${listened[0].bytes} bytes`);
        assert.strictEqual(listened[0].lang, 'en');
        assert.strictEqual(asked[0].message, HEARD, 'what was heard is asked');
        let s = await micState(p);
        assert.deepStrictEqual([s.opened, s.live, s.on], [1, 0, false], `the mic let go: ${JSON.stringify(s)}`);
        assert.deepStrictEqual(s.caps, [30000], 'a recording is capped at 30 s');

        // 2. A tap and nothing more: the cap (30 s, moved on to 1.2 s here) ends it, heard once.
        await fresh('?cap=1200');
        await press(p); await release(p);
        await until(async () => (await micState(p)).on, 'recording after a tap');
        await until(() => asked.length === 1, 'the capped recording asked');
        await wait(600);
        s = await micState(p);
        assert.deepStrictEqual([listened.length, asked.length, s.opened, s.live, s.on], [1, 1, 1, 0, false], `capped once, the mic let go: ${JSON.stringify(s)}`);

        // 3. A double tap while the browser opens the mic: one microphone, one recording.
        await fresh('?cap=1200');
        await press(p); await release(p); await press(p); await release(p);
        await until(() => asked.length >= 1, 'the double tap asked');
        await wait(2000);
        s = await micState(p);
        assert.deepStrictEqual([s.opened, listened.length, asked.length, s.live], [1, 1, 1, 0], `one microphone, heard and asked once: ${JSON.stringify(s)}`);

        // 4. Leaving while recording (the Dock closed or another tab: dock.js calls pause()): the mic is let go at once and
        // nothing is heard or asked, even after the cap would have ended it.
        await fresh('?cap=1200');
        await press(p);
        await until(async () => (await micState(p)).on, 'recording before leaving');
        await wait(600);
        await p.evaluate('window.api.pause()');
        await until(async () => (await micState(p)).live === 0, 'the mic let go on leaving', 1500);
        await wait(2000);
        s = await micState(p);
        assert.deepStrictEqual([listened.length, asked.length, s.live], [0, 0, 0], `left while recording: nothing sent (${JSON.stringify(s)})`);

        // 4b. Leaving while the browser is still opening the mic: once it opens, it is let go, and nothing is recorded.
        await fresh('?cap=1200');
        await press(p);
        await p.evaluate('window.api.pause()');
        await until(async () => (await micState(p)).opened === 1, 'the mic opened late');
        await wait(2000);
        s = await micState(p);
        assert.deepStrictEqual([listened.length, asked.length, s.live, s.caps.length], [0, 0, 0, 0], `left before the mic opened: nothing recorded (${JSON.stringify(s)})`);

        // 4c. Held and let go before the browser opened the mic (it takes 1.5 s here): letting go is the end. The mic is let
        // go as it opens, nothing is recorded, heard or asked; it used to record on to the 30 s cap and ask what it heard.
        await fresh('?cap=1200&open=1500');
        await p.evaluate(`(() => { const now = Date.now; ${MIC}.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
            Date.now = () => now() + 600; try { ${MIC}.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true })); } finally { Date.now = now; } })()`);
        await until(async () => { const m = await micState(p); return m.opened === 1 && m.live === 0; }, 'the mic opened after letting go, and let go at once', 4000);
        s = await micState(p);
        assert.deepStrictEqual([listened.length, asked.length, s.live, s.on, s.caps.length], [0, 0, 0, false, 0], `let go before the mic opened: nothing recorded (${JSON.stringify(s)})`);

        // 5. Leaving while the words are on their way back: they are never asked.
        await fresh();
        listenDelay = 1200;
        await press(p);
        await until(async () => (await micState(p)).on, 'recording before the slow answer');
        await wait(1200);
        await release(p);
        await until(() => listened.length === 1, 'the recording sent');
        await p.evaluate('window.api.pause()');
        await wait(2000);
        s = await micState(p);
        assert.deepStrictEqual([asked.length, s.box, s.live], [0, '', 0], `a late answer is dropped: ${JSON.stringify(s)}`);

        // 6. The timers Vibe started, on its own answers.
        listened = []; asked = []; undone = []; msgs = vibeMsgs();
        await p.goto(base + '?chat', { maxMs: 6000 });
        await until(() => p.evaluate("document.querySelectorAll('.ovdk-res-c').length === 3"), 'three timer chips');
        const chips = () => p.evaluate(`[...document.querySelectorAll('.ovdk-msg')].map((li) => [...li.querySelectorAll('.ovdk-res-c')].map((c) => {
            const b = c.querySelector('.ovdk-res-a button');
            return { text: c.querySelector('.ovdk-res-t').textContent, undo: b ? { label: b.getAttribute('aria-label'), text: b.textContent, disabled: b.disabled } : null };
        })).filter((x) => x.length)`);
        let seen = await chips();
        assert.deepStrictEqual(seen, [
            [{ text: 'Timer: Yesterday', undo: null }],
            [{ text: 'Timer: Focus25 min', undo: { label: 'Undo: Timer Focus', text: 'Undo', disabled: false } }, { text: 'Timer: Tea4 min', undo: { label: 'Undo: Timer Tea', text: 'Undo', disabled: false } }],
        ], `Vibe's own answers only, Undo for a day: ${JSON.stringify(seen)}`);
        await p.evaluate("(() => { const b = document.querySelector('.ovdk-res-a button[aria-label=\"Undo: Timer Focus\"]'); b.click(); b.click(); })()");
        await until(() => p.evaluate("[...document.querySelectorAll('.ovdk-res-t')].some((t) => t.textContent.startsWith('Timer stopped: Focus'))"), 'the timer stopped');
        await until(() => p.evaluate('window.refreshes === 1'), 'the Dock reads the timer again');
        // A second undo would be sent within this window; `undone` is the server's record, not the page.
        await wait(300);
        assert.deepStrictEqual(undone, [{ message_id: 702, index: 0 }], 'two clicks, one undo');
        await p.evaluate("document.querySelector('.ovdk-res-a button[aria-label=\"Undo: Timer Tea\"]').click()");
        await until(() => p.evaluate("[...document.querySelectorAll('.ovdk-res-t')].some((t) => t.textContent.startsWith('Timer stopped: Tea'))"), 'undone in another tab');
        seen = await chips();
        assert.deepStrictEqual(seen[1], [{ text: 'Timer stopped: Focus', undo: null }, { text: 'Timer stopped: Tea', undo: null }], `undone elsewhere reads stopped: ${JSON.stringify(seen)}`);
        assert.strictEqual(await p.evaluate('window.refreshes'), 2, 'and the Dock reads the timer again');
        // 7. With speech recognition (Alt+V, dock.js calls talk()): it listens in a conversation, never for a view that
        // is gone. Back to the list of chats, Alt+V used to start the last conversation's recognition, unseen.
        await p.goto(base + '?sr', { maxMs: 6000 });
        await until(() => p.evaluate("!!document.querySelector('.ovdk-vibe-new')"), 'the list of chats (speech recognition)');
        await p.evaluate("document.querySelector('.ovdk-vibe-new').click()");
        await until(() => p.evaluate(`!!${MIC}`), 'the mic (speech recognition)');
        await p.evaluate('window.api.talk()');
        assert.strictEqual(await p.evaluate('window.recognitions'), 1, 'talk() listens in a conversation');
        await p.evaluate('window.api.talk()');
        await until(() => p.evaluate(`${MIC}.getAttribute('aria-pressed') === 'false'`), 'the recognition ended');
        await p.evaluate("document.querySelector('.ovdk-vibe-back').click()");
        await until(() => p.evaluate("!!document.querySelector('.ovdk-vibe-new')"), 'back on the list');
        await p.evaluate('window.api.talk()');
        assert.strictEqual(await p.evaluate('window.recognitions'), 1, 'talk() on the list of chats does not listen');
        await p.evaluate('window.api.pause()');
        await p.evaluate('window.api.talk()');
        assert.strictEqual(await p.evaluate('window.recognitions'), 1, 'talk() after leaving does not listen');
        console.log('dock-vibe-voice-chrome: a press, a tap capped at 30 s, a double tap, leaving while recording or hearing, and timer Undo all hold');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
