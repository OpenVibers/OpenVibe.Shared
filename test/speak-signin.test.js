'use strict';
// Read aloud sends words only as the person they were queued for (found reading #1169: an account switched mid-answer
// re-signed the later pieces as the new person, so the last person's words reached the new person's computer and bill).
// In a sandbox with a stubbed Frame:
//   • the account switched while an answer is read: no further piece is sent, as either person, and the piece already
//     on its way is not played; the rest of the queue goes too, and the person is told;
//   • the same on this device's voices: the rest of the last person's answer is not read to the next one;
//   • the person is the token's subject_id (a Network token's usr_… person) before its sub: two accounts whose tokens
//     share a sub are two people, and a renewed token naming the same subject_id goes on reading;
//   • words queued under a sign-in (say(…, { headers })) are read only as it, whoever is signed in when they are queued;
//   • words the next person queued while the last person's piece was playing are kept, and read as them;
//   • signed out: nothing is sent to OpenVibe voices or to a computer, and the computer is not asked about.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-speak.js'), 'utf8');
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((ok) => setTimeout(ok, 0)); };
const long = `${'One sentence that goes on for a while. '.repeat(6)}${'Then more that goes on for a while. '.repeat(6)}${'And the last part of it. '.repeat(9)}`;

function sandbox(saved, frame, { holdDevice = false } = {}) {
    const store = new Map([['ov:speak', JSON.stringify(saved)]]);
    const asked = [], audios = [], utterances = [];
    const ctx = {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        navigator: { language: 'en-US' },
        speechSynthesis: { getVoices: () => [], speak(u) { utterances.push(u); if (!holdDevice) setTimeout(() => u.onend && u.onend(), 0); }, cancel() {} },
        SpeechSynthesisUtterance: function (t) { this.text = t; },
        Audio: function (url) { this.url = url; audios.push(this); this.play = () => Promise.resolve(); this.pause = () => {}; },
        URL: { createObjectURL: () => `blob:${asked.length}`, revokeObjectURL() {} },
        fetch: async (url, o = {}) => {
            const call = { url, method: o.method || 'GET', auth: (o.headers || {}).Authorization || '', body: o.body ? JSON.parse(o.body) : null };
            asked.push(call);
            return frame(call);
        },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        dispatchEvent() { return true; },
        setTimeout, clearTimeout, console, Promise, atob, // a browser has atob: the token's account is read with it
    };
    ctx.window = ctx;
    vm.runInNewContext(SRC, ctx, { filename: 'ov-speak.js' });
    return { S: ctx.OpenVibeSpeak, asked, audios, utterances };
}
const answer = (status, body) => ({ ok: status < 300, status, json: async () => body, blob: async () => ({}) });

(async () => {
    for (const engine of ['openvibe', 'machine']) {
        // Piece 1 plays as A while piece 2 is on its way (asked as A). A signs out of this tab and B signs in.
        let token = 'A';
        const held = [];
        const t = sandbox({ on: true, engine }, (call) => (call.method === 'GET' ? answer(200, { ok: true }) : new Promise((ok) => held.push(() => ok(answer(200, {}))))));
        t.S.configure({ base: 'https://frame.test', headers: () => (token ? { Authorization: `Bearer ${token}` } : {}), machine: true });
        const errors = []; t.S.on(({ error }) => { if (error) errors.push(error); });
        t.S.say(long);
        t.S.say('A second answer for A.');
        await tick();
        held.shift()();
        await tick();
        assert.strictEqual(t.audios.length, 1, `${engine}: the first piece plays`);
        assert.deepStrictEqual(t.asked.map((c) => c.auth), ['Bearer A', 'Bearer A'], `${engine}: piece 1 and piece 2 asked as A`);
        token = 'B';
        held.shift()();
        await tick();
        t.audios[0].onended();
        await tick();
        assert.deepStrictEqual(t.asked.map((c) => c.auth), ['Bearer A', 'Bearer A'], `${engine}: nothing more is sent, as A or as B`);
        assert.strictEqual(t.audios.length, 1, `${engine}: piece 2, asked for A, is not played to B`);
        assert.deepStrictEqual(errors, ['The sign-in changed: reading stopped'], `${engine}: and the person is told`);
        assert.strictEqual(t.S.speaking(), false, `${engine}: reading has stopped`);

        // B's own words are read as B.
        t.S.say('Words for B.');
        await tick();
        held.shift()();
        await tick();
        assert.deepStrictEqual(t.asked.slice(2).map((c) => [c.auth, c.body.text]), [['Bearer B', 'Words for B.']], `${engine}: B's own words, as B`);
    }

    // The account switched while A's last piece plays, with another answer of A's queued: it is not sent as B.
    {
        let token = 'A';
        const t = sandbox({ on: true, engine: 'openvibe' }, () => answer(200, {}));
        t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: `Bearer ${token}` }) });
        t.S.say('A short answer for A.');
        t.S.say('A queued answer for A.');
        await tick();
        assert.strictEqual(t.audios.length, 1, 'queued: the first answer plays');
        token = 'B';
        t.audios[0].onended();
        await tick();
        assert.deepStrictEqual(t.asked.map((c) => [c.auth, c.body.text]), [['Bearer A', 'A short answer for A.']], 'queued: A\'s next answer is not sent as B');
        assert.strictEqual(t.S.speaking(), false);
    }

    // This device's voices: the rest of the last person's answer is not read to the next one.
    {
        let token = 'A';
        const t = sandbox({ on: true, engine: 'device' }, () => answer(500, null), { holdDevice: true });
        t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: `Bearer ${token}` }) });
        t.S.say(long);
        await tick();
        assert.strictEqual(t.utterances.length, 1, 'device: the first piece is read');
        token = 'B';
        t.utterances[0].onend();
        await tick();
        assert.strictEqual(t.utterances.length, 1, 'device: the rest is not read after another sign-in');
        assert.strictEqual(t.S.speaking(), false);
        assert.deepStrictEqual(t.asked, [], 'and this device sends nothing anywhere');
    }

    // The same person's token renewed mid-answer (the navbar refreshes it at expiry): the reading goes on, as them, with the
    // new token. Another account's token (another sub) still stops it.
    const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
    // The repo's own Network token shapes too (test/composer-made-tools-chrome.test.js, composer-tools-sent-again-chrome):
    // { subject_id, sub: 7 } for two accounts is two people, and { subject_id } renewed is the same one.
    const SA = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZA', SB = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZB';
    const shapes = [
        [jwt({ sub: 'u1', exp: 1000 }), jwt({ sub: 'u1', exp: 2000 }), true],
        [jwt({ sub: 'u1', exp: 1000 }), jwt({ sub: 'u2', exp: 2000 }), false],
        [jwt({ subject_id: SA, sub: 7 }), jwt({ subject_id: SB, sub: 7 }), false],
        [jwt({ subject_id: SA, sub: 7, exp: 1000 }), jwt({ subject_id: SA, sub: 7, exp: 2000 }), true],
        [jwt({ subject_id: SA, exp: 1000 }), jwt({ subject_id: SA, exp: 2000 }), true],
        [jwt({ subject_id: SA }), jwt({ subject_id: SB }), false],
    ];
    for (const engine of ['openvibe', 'machine', 'device']) {
        for (const [earlier, later, goesOn] of shapes) {
            let token = earlier;
            const first = `Bearer ${token}`;
            const t = sandbox({ on: true, engine }, (call) => (call.method === 'GET' ? answer(200, { ok: true }) : answer(200, {})), { holdDevice: true });
            t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: `Bearer ${token}` }), machine: true });
            const errors = []; t.S.on(({ error }) => { if (error) errors.push(error); });
            t.S.say(`${'The first sentence of it. '.repeat(8)}${'And the second part. '.repeat(10)}${'A third part of it. '.repeat(10)}`);
            await tick();
            const played = () => (engine === 'device' ? t.utterances : t.audios);
            assert.strictEqual(played().length, 1, `${engine}: the first piece plays`);
            token = later;
            if (engine === 'device') t.utterances[0].onend(); else t.audios[0].onended();
            await tick();
            const why = `${engine}, ${goesOn ? 'renewed for the same person' : 'another account'} (${Buffer.from(later.split('.')[1], 'base64url')})`;
            assert.strictEqual(played().length, goesOn ? 2 : 1, `${why}: the second piece ${goesOn ? 'is' : 'is not'} read`);
            assert.deepStrictEqual(errors, goesOn ? [] : ['The sign-in changed: reading stopped'], `${why}: what the person is told`);
            if (engine !== 'device') {
                const posts = t.asked.filter((c) => c.method === 'POST').map((c) => c.auth);
                assert.deepStrictEqual(posts, goesOn ? [first, first, `Bearer ${later}`] : [first, first], `${why}: each piece signed as the person, with the renewed token once it is there`);
            }
        }
    }

    // Words queued under A's sign-in (a session's answer that finished while this file was still loading) while B is
    // signed in now: never sent or read as B.
    for (const engine of ['openvibe', 'machine', 'device']) {
        const A = jwt({ subject_id: SA, sub: 7 }), B = jwt({ subject_id: SB, sub: 7 });
        const t = sandbox({ on: true, engine }, (call) => (call.method === 'GET' ? answer(200, { ok: true }) : answer(200, {})));
        t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: `Bearer ${B}` }), machine: true });
        const errors = []; t.S.on(({ error }) => { if (error) errors.push(error); });
        t.S.say('A\'s answer.', { headers: { Authorization: `Bearer ${A}` } });
        await tick();
        assert.deepStrictEqual(t.asked, [], `${engine}: A's words are not sent as B`);
        assert.strictEqual(t.utterances.length + t.audios.length, 0, `${engine}: nor read on B's sign-in`);
        assert.deepStrictEqual(errors, ['The sign-in changed: reading stopped'], `${engine}: and the person is told`);
        // Under B's own sign-in (given, or the one now): read as B.
        t.S.say('B\'s answer.', { headers: () => ({ Authorization: `Bearer ${B}` }) });
        await tick();
        if (engine === 'device') assert.deepStrictEqual(t.utterances.map((u) => u.text), ['B\'s answer.'], 'device: B\'s words, read');
        else assert.deepStrictEqual(t.asked.filter((c) => c.method === 'POST').map((c) => [c.auth, c.body.text]), [[`Bearer ${B}`, 'B\'s answer.']], `${engine}: B's words, as B`);
    }

    // The account switched while A's piece plays, and B queued words of their own before it ended: A's rest goes, B's
    // words stay and are read as B.
    for (const engine of ['openvibe', 'machine', 'device']) {
        const A = jwt({ subject_id: SA, sub: 7 }), B = jwt({ subject_id: SB, sub: 7 });
        let token = A;
        const t = sandbox({ on: true, engine }, (call) => (call.method === 'GET' ? answer(200, { ok: true }) : answer(200, {})), { holdDevice: true });
        t.S.configure({ base: 'https://frame.test', headers: () => ({ Authorization: `Bearer ${token}` }), machine: true });
        const errors = []; t.S.on(({ error }) => { if (error) errors.push(error); });
        t.S.say(long);
        t.S.say('Another answer for A.');
        await tick();
        const played = () => (engine === 'device' ? t.utterances : t.audios);
        assert.strictEqual(played().length, 1, `${engine}: A's first piece plays`);
        token = B;
        t.S.say('Words B asked for.');
        if (engine === 'device') t.utterances[0].onend(); else t.audios[0].onended();
        await tick();
        assert.deepStrictEqual(errors, ['The sign-in changed: reading stopped'], `${engine}: A's reading stops, and the person is told`);
        if (engine === 'device') {
            assert.deepStrictEqual(t.utterances.slice(1).map((u) => u.text), ['Words B asked for.'], 'device: B\'s words are read, none of A\'s');
        } else {
            const posts = t.asked.filter((c) => c.method === 'POST');
            assert.ok(posts.slice(0, 2).every((c) => c.auth === `Bearer ${A}`), `${engine}: A's pieces asked as A`);
            assert.deepStrictEqual(posts.slice(2).map((c) => [c.auth, c.body.text]), [[`Bearer ${B}`, 'Words B asked for.']], `${engine}: then only B's words, as B`);
            assert.strictEqual(t.audios.length, 2, `${engine}: A's prefetched piece is not played; B's is`);
            t.audios[1].onended();
            await tick();
        }
        if (engine === 'device') t.utterances[1].onend();
        await tick();
        assert.strictEqual(t.S.speaking(), false, `${engine}: and then it is done`);
    }

    // Signed out: OpenVibe voices and the computer get no words, the computer is not asked about, and the person is told.
    for (const [engine, why] of [['openvibe', 'Sign in to hear OpenVibe voices'], ['machine', 'Sign in to use your computer\'s voice']]) {
        const t = sandbox({ on: true, engine }, () => answer(200, { ok: true }));
        t.S.configure({ base: 'https://frame.test', headers: () => ({}), machine: true });
        const errors = []; t.S.on(({ error }) => { if (error) errors.push(error); });
        assert.strictEqual(await t.S.machine(), null, `${engine}: signed out, no computer is offered`);
        t.S.say('Private words.');
        await tick();
        assert.deepStrictEqual(t.asked, [], `${engine}: signed out, nothing leaves this device`);
        assert.deepStrictEqual(errors, [why]);
        assert.strictEqual(t.utterances.length, 0, `${engine}: and no other voice reads it instead`);
    }

    console.log('speak-signin: another sign-in mid-answer stops it (nothing sent or played for the next person); signed out, nothing is sent');
})().catch((e) => { console.error(e); process.exit(1); });
