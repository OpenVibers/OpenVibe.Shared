'use strict';
// The Dock keeps a copy of the person's state in localStorage ('ov-dock') so the bar's menu button can show a running
// timer before the Network answers. That copy is this browser's, not this person's: a second person signing in on the
// same browser saw the first one's timer and its label ("Interview prep: 12 min left") on the dot until the read came
// back. The copy now names its account and is painted only for that account; a switch drops the one before (its
// copy, its unsent change, its late read and the timer's "time's up").
// Real dock.js and dock-timer.js in a linkedom page; fetch and the clock's timeouts are held by the test.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const DOCK = fs.readFileSync(path.join(__dirname, '..', 'dock.js'), 'utf8');
const TIMER = fs.readFileSync(path.join(__dirname, '..', 'dock-timer.js'), 'utf8');
const A = 'usr_' + '1'.repeat(26), B = 'usr_' + '2'.repeat(26);
const LABEL = 'Interview prep';
const later = (min) => new Date(Date.now() + min * 60000).toISOString();
const timerOf = (label) => ({ kind: 'timer', started_at: new Date().toISOString(), ends_at: later(12), label });
const docOf = (timer) => ({ state: { tab: 'vibe', agent: null, chat: null, vibe: null, timer }, counts: {} });
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

function page(stored) {
    const { document } = parseHTML('<!doctype html><html><head></head><body><nav class="openvibe-navbar"><button id="openvibe-search-btn" aria-label="Menu"></button></nav></body></html>');
    const store = new Map(Object.entries(stored || {}));
    const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const timeouts = new Map(); let nextId = 0;
    const reads = [], puts = [];
    const ctx = vm.createContext({
        console, document, URL, Promise, JSON, Date, Math,
        localStorage: storage, sessionStorage: { getItem: () => null, setItem: () => {} },
        setTimeout: (fn, ms) => { const id = ++nextId; timeouts.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => timeouts.delete(id),
        setInterval: () => 0, clearInterval: () => {},
        innerWidth: 1280, addEventListener: () => {}, removeEventListener: () => {}, location: { href: 'https://openvibe.live/', origin: 'https://openvibe.live', hostname: 'openvibe.live' },
        async fetch(url, init) {
            const u = new URL(String(url));
            const auth = init && init.headers && init.headers.authorization;
            if (u.pathname !== '/api/v1/me/dock') return { ok: false, status: 503, json: async () => null };
            let release;
            if (init.method === 'PUT') {
                puts.push({ auth, body: JSON.parse(init.body), answer: (body) => release({ ok: true, status: 200, json: async () => body }) });
                return new Promise((r) => { release = r; });
            }
            const held = new Promise((r) => { release = r; });
            reads.push({ auth, answer: (body) => release({ ok: true, status: 200, json: async () => body }) });
            return held;
        },
    });
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.runInContext(TIMER, ctx);
    const realAttach = ctx.OpenVibeDockTimer.attach;
    const seen = { ctx: null };
    ctx.OpenVibeDockTimer.attach = (c) => { seen.ctx = c; return realAttach(c); };
    vm.runInContext(DOCK, ctx);
    const painted = [];
    const mount = (who) => ctx.OpenVibeDock.mount({ token: 'tok-' + who, meSubject: who, me: who === A ? 'ann' : 'bo', status: (s) => painted.push(s), sibling: (n) => 'https://openvibe.network/shared/' + n });
    const saw = (label) => painted.some((s) => s && String(s.label || '').includes(label))
        || String(document.querySelector('#openvibe-search-btn').getAttribute('aria-label')).includes(label);
    const runTimeouts = (ms) => { for (const [id, t] of [...timeouts]) if (t.ms === ms) { timeouts.delete(id); t.fn(); } };
    return { ctx, store, reads, puts, painted, mount, saw, seen, runTimeouts, cached: () => JSON.parse(store.get('ov-dock') || 'null') };
}

(async () => {
    // 1. A copy left by the release before (no account on it): another person's page paints none of it.
    {
        const p = page({ 'ov-dock': JSON.stringify(docOf(timerOf(LABEL))) });
        p.mount(B);
        await flush();
        assert.ok(!p.saw(LABEL), 'a copy that names no account is not painted for whoever signs in');
        assert.strictEqual(p.reads.length, 1, 'the Dock still asks the Network');
        p.reads[0].answer(docOf(null));
        await flush();
        assert.ok(!p.saw(LABEL), 'and B\'s own state has no timer');
    }

    // 2. A's copy on a fresh page where B signs in: nothing of A's before or after B's read.
    {
        const first = page();
        first.mount(A);
        await flush();
        first.reads[0].answer(docOf(timerOf(LABEL)));
        await flush();
        assert.ok(first.saw(LABEL), 'A sees A\'s own timer');
        const kept = first.cached();
        assert.strictEqual(kept.who, A, 'the copy names its account');

        const p = page({ 'ov-dock': JSON.stringify(kept) });
        p.mount(B);
        await flush();
        assert.ok(!p.saw(LABEL), 'B\'s dot never shows A\'s timer label while B\'s read is out');
        p.reads[0].answer(docOf(null));
        await flush();
        assert.ok(!p.saw(LABEL), 'nor after it');
        assert.strictEqual(p.cached().who, B, 'the copy is B\'s now');

        // The same copy still paints at once for its own account.
        const again = page({ 'ov-dock': JSON.stringify(kept) });
        again.mount(A);
        await flush();
        assert.ok(again.saw(LABEL), 'A\'s own copy paints before A\'s read returns');
    }

    // 3. A switch in the same tab (mounted again with B's token, no sign-out between).
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(timerOf(LABEL)));
        await flush();
        assert.ok(p.saw(LABEL));
        p.painted.length = 0;
        p.mount(B);
        await flush();
        assert.ok(!p.painted.some((s) => s && String(s.label || '').includes(LABEL)), 'after the switch B\'s dot shows nothing of A\'s');
        assert.ok(!p.saw(LABEL), 'and the button\'s name says nothing of it');
    }

    // 4. A's read still out when B signs in: its late answer is not painted, nor kept as B's.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.mount(B);
        await flush();
        assert.strictEqual(p.reads.length, 2);
        p.reads[0].answer(docOf(timerOf(LABEL)));
        await flush();
        assert.ok(!p.saw(LABEL), 'A\'s late answer is not painted for B');
        const c = p.cached();
        assert.ok(!(c && c.who === B && c.state && c.state.timer), 'nor stored for B');
    }

    // 5. A's change still waiting to be sent when B signs in: it is not sent with B's token.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(timerOf('Old')));
        await flush();
        assert.ok(p.seen.ctx, 'the timer is attached');
        p.seen.ctx.save({ timer: timerOf(LABEL) });
        p.painted.length = 0;
        p.mount(B);
        await flush();
        p.runTimeouts(700);
        await flush();
        assert.ok(!p.puts.some((x) => x.auth === 'Bearer tok-' + B), 'A\'s unsent timer is never written to B\'s account');
        assert.ok(!p.saw(LABEL), 'B\'s dot does not show it either');
    }

    // 6. A signs out with a change still waiting: it is not sent once nobody is signed in.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(null));
        await flush();
        p.seen.ctx || p.ctx.OpenVibeDock.timer();
        await flush();
        p.seen.ctx.save({ timer: timerOf(LABEL) });
        p.ctx.OpenVibeDock.mount(null);
        p.runTimeouts(700);
        await flush();
        assert.deepStrictEqual(p.puts, [], 'nothing is sent after sign-out');
    }

    // 7. A's timer ran out just before the switch: its "time's up" (with A's label) is not B's.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf({ kind: 'timer', started_at: later(-10), ends_at: later(-0.1), label: LABEL }));
        await flush();
        assert.ok(p.saw(LABEL), 'A sees A\'s timer end');
        p.painted.length = 0;
        p.mount(B);
        await flush();
        p.reads[1].answer(docOf(null));
        await flush();
        assert.ok(!p.saw(LABEL), 'B\'s dot does not say A\'s timer is up');
    }

    // 8. A's change was sent and its answer comes back after B signed in: it is not painted for B.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(timerOf('Old')));
        await flush();
        p.seen.ctx.save({ timer: timerOf(LABEL) });
        p.runTimeouts(700);
        await flush();
        assert.strictEqual(p.puts.length, 1, 'A\'s change went with A\'s token');
        assert.strictEqual(p.puts[0].auth, 'Bearer tok-' + A);
        p.painted.length = 0;
        p.mount(B);
        await flush();
        p.puts[0].answer(docOf(timerOf(LABEL)));
        await flush();
        assert.ok(!p.saw(LABEL), 'the late answer to A\'s change is not painted for B');
        const c = p.cached();
        assert.ok(!(c && c.who === B && c.state && c.state.timer), 'nor kept as B\'s');
    }

    // 9. switch-back-before-put: A's change was sent, B signed in, A came back and A's fresh read shows a newer timer;
    // the answer to the old PUT then arrives. It belongs to A's session before the switch and must not replace it.
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(timerOf('Old')));
        await flush();
        p.seen.ctx.save({ timer: timerOf(LABEL) });
        p.runTimeouts(700);
        await flush();
        assert.strictEqual(p.puts.length, 1);
        p.mount(B);
        await flush();
        p.mount(A);
        await flush();
        assert.strictEqual(p.reads.length, 3, 'A, B and A again each read');
        p.reads[2].answer(docOf(timerOf('Fresh')));
        await flush();
        assert.strictEqual(p.cached().state.timer.label, 'Fresh', 'A\'s fresh read is kept');
        p.painted.length = 0;
        p.puts[0].answer(docOf(timerOf(LABEL)));
        await flush();
        assert.strictEqual(p.cached().state.timer.label, 'Fresh', 'the old PUT\'s answer does not replace the newer timer in storage');
        assert.ok(!p.painted.some((s) => s && String(s.label || '').includes(LABEL)), 'nor on the dot');
    }

    // 10. Uninterrupted A: the answer to A's own PUT is still taken (the Network's word on the state).
    {
        const p = page();
        p.mount(A);
        await flush();
        p.reads[0].answer(docOf(timerOf('Old')));
        await flush();
        p.seen.ctx.save({ timer: timerOf(LABEL) });
        p.runTimeouts(700);
        await flush();
        p.mount(A);   // the same account mounted again (navbar refresh) is no switch
        await flush();
        p.puts[0].answer(docOf(timerOf('Saved')));
        await flush();
        assert.strictEqual(p.cached().state.timer.label, 'Saved', 'A\'s own PUT answer is kept');
        assert.strictEqual(p.cached().who, A);
    }

    console.log('dock cache account: the kept copy, a late read and an unsent change stay with the account they belong to');
    console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
