'use strict';
// Local synthetic DOM and HTTP doubles for lifecycle/receipt invariants. Real focus/layout
// and browser navigation are exercised separately by dock-relay-chrome.test.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../dock-agent.js'), 'utf8');
const HELD = 'const WIPE_ENABLED = false;';
const owner = (n) => 'usr_' + String(n).padStart(26, '0');
const stream = (n) => 'ags_' + String(n).padStart(26, '0');
const id = (letter) => 'wrq_' + letter.repeat(12);
const A = stream(1), B = stream(2), receipt = id('a'), wrong = id('b');
const active = (id = A) => ({ id, state: 'live', mode: 'chatplays' });
const done = (id, which) => ({ ...active(which), wipe_request_id: id, wipe_requested_at: null, wiped_at: '2026-12-20T12:00:00Z' });
const accept = (id, which = A) => ({ outcome: 'accepted', stream_id: which, wipe_request_id: id });
const tick = () => new Promise(setImmediate);
const fakeStorage = () => {
    const entries = new Map();
    return { entries, getItem: (k) => entries.get(k) ?? null, setItem: (k, value) => entries.set(k, value) };
};
function documentFixture() {
    const document = { currentScript: null };
    class Element {
        constructor(tag) {
            this.tag = tag; this.ownerDocument = document; this.children = []; this.dataset = {}; this.style = {};
            this.attrs = new Map(); this.events = new Map(); this.className = ''; this.textContent = '';
            const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
            this.classList = {
                add: (name) => { const c = classes(); c.add(name); this.className = [...c].join(' '); },
                remove: (name) => { const c = classes(); c.delete(name); this.className = [...c].join(' '); },
                toggle: (name, on) => (on ? this.classList.add(name) : this.classList.remove(name)),
                contains: (name) => classes().has(name),
            };
        }
        append(...children) { for (const child of children) this.insertBefore(child, null); }
        appendChild(child) { this.append(child); return child; }
        insertBefore(child, before) {
            child.remove(); child.parent = this;
            this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
        }
        remove() {
            if (!this.parent) return;
            this.parent.children.splice(this.parent.children.indexOf(this), 1);
            this.parent = null;
            if (document.activeElement === this) document.activeElement = document.body;
        }
        contains(el) { return !!el && (this === el || this.children.some((c) => c.contains(el))); }
        closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
        matches(selector) {
            if (selector === 'button[data-act]') return this.tag === 'button' && !!this.dataset.act;
            if (selector.startsWith('button[data-act="')) return selector === `button[data-act="${this.dataset.act}"]` && this.tag === 'button';
            if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
            return selector === this.tag;
        }
        querySelectorAll(selector) {
            const test = (child) => selector.split(/\s*,\s*/).some((s) => child.matches(s));
            return this.children.flatMap((child) => [...(test(child) ? [child] : []), ...child.querySelectorAll(selector)]);
        }
        querySelector(s) { return this.querySelectorAll(s)[0] || null; }
        getAttribute(k) { return k === 'data-act' ? this.dataset.act : this.attrs.get(k) ?? null; }
        setAttribute(k, v) { this.attrs.set(k, String(v)); }
        removeAttribute(k) { this.attrs.delete(k); }
        addEventListener(k, f) { this.events.set(k, f); }
        focus() { document.activeElement = this; }
        set innerHTML(v) { for (const c of this.children.slice()) c.remove(); this.textContent = String(v).replace(/<[^>]*>/g, ''); }
    }
    document.createElement = (tag) => new Element(tag);
    document.head = new Element('head'); document.body = new Element('body'); document.documentElement = new Element('html');
    document.getElementById = (id) => document.head.children.find((n) => n.id === id) || null;
    document.activeElement = document.body;
    return document;
}

function harness({ enable = true, direct = true, storage = fakeStorage(), ownerId = owner(1) } = {}) {
    const document = documentFixture(), box = document.createElement('div');
    document.body.append(box);
    let view = active(), response, readResponse, mount, sends = 0, now = 1000, serial = 0;
    const timers = new Map(), paths = [];
    const time = class extends Date { static now() { return now; } };
    const reply = (status, value) => ({ ok: status < 400, status, json: async () => value });
    const root = { sessionStorage: storage };
    const context = { window: root, document, Date: time, AbortController, URL,
        setTimeout: (fn, delay) => { const n = ++serial; timers.set(n, { fn, at: now + delay }); return n; },
        clearTimeout: (id) => timers.delete(id),
        async fetch(url, options) {
            const target = new URL(url, 'https://fixture.invalid');
            paths.push(target.pathname);
            assert.equal(options.headers.authorization, 'Bearer inert-fixture');
            if (options.method === 'POST') {
                if (!target.pathname.endsWith('/wipe')) return response;
                assert.equal(target.pathname, (direct ? '/api/v1/me' : '/api/frame') + '/agent-view/wipe');
                assert.equal(JSON.parse(options.body).stream_id, view.id);
                assert.equal(options.redirect, 'error');
                sends++;
                return await response;
            }
            // A held poll answers only its own read; any other read (End checks the view before it sends) is answered now.
            if (readResponse) { const held = readResponse; readResponse = null; return held; }
            return reply(200, { agent: view });
        },
    };
    vm.runInNewContext(enable ? source.replace(HELD, 'const WIPE_ENABLED = true;') : source, context);
    const open = async () => {
        mount = root.OpenVibeDockAgent.mount(box, { token: 'inert-fixture', meSubject: ownerId,
            ...(direct ? { base: 'https://fixture.invalid' } : { frameBase: '/api/frame' }), wipeConfirmMs: 1000, wipeStallMs: 100 });
        await tick();
    };
    const button = (action = 'wipe') => box.querySelector(`button[data-act="${action}"]`);
    const status = () => box.querySelector('.ovda-wipe-status').textContent;
    return { open, close: () => mount.destroy(), button, status, paths, sends: () => sends,
        meta: () => box.querySelector('.ovda-meta').textContent,
        async press(action) {
            const b = button(action); assert.ok(b); b.focus();
            box.querySelector('.ovda-acts').events.get('click')({ target: b });
            await tick();
        },
        async show(data) { view = data; await mount.refresh(); await tick(); },
        async pollLater() {
            let release;
            readResponse = new Promise((resolve) => { release = resolve; });
            const polled = mount.refresh();
            await tick();
            return async (snapshot) => {
                release(reply(200, { agent: snapshot }));
                await polled;
            };
        },
        async advance(ms) {
            now += ms;
            for (const [n, t] of [...timers]) if (timers.has(n) && now >= t.at) { timers.delete(n); t.fn(); }
            await tick();
        },
        respondLater() { return new Promise((ok) => { response = new Promise((resolve) => ok((body, code = 200) => resolve(reply(code, body)))); }); },
    };
}

async function controlOrdering() {
    const actions = [
        ['pause', { paused: true }, 'Resume', 'Paused'],
        ['mute', { voice_muted: true }, 'Unmute', 'Live'],
        ['curtain', { curtain: { up: true } }, null, 'Private screen'],
        ['end', { state: 'ended' }, null, 'Ended'],
    ];
    const failures = [];
    for (const direct of [true, false]) for (const [action, change, label, status] of actions) {
        for (const readStartedFirst of [false, true]) for (const readFinishedFirst of [true, false]) {
            const a = harness({ direct, enable: false });
            await a.open();
            const acknowledge = await a.respondLater();
            let poll;
            if (readStartedFirst) poll = await a.pollLater();
            await a.press(action);
            if (!readStartedFirst) poll = await a.pollLater();
            const base = direct ? '/api/v1/me/agent-view' : '/api/frame/agent-view';
            // End reads the view again before it is sent (Codes ends whichever stream is current), so it reads once more.
            assert.deepEqual(a.paths.slice(1).sort(), [...(action === 'end' ? [base] : []), base, base + '/' + action]);
            if (readFinishedFirst) await poll(active());
            acknowledge({ agent: { ...active(), ...change } });
            await tick();
            if (!readFinishedFirst) await poll(active());
            if ((a.button(action)?.textContent ?? null) !== label || !a.meta().includes(status)) {
                failures.push(`${direct ? 'direct' : 'Frame'} ${action}, poll started ${readStartedFirst ? 'first' : 'second'} and finished ${readFinishedFirst ? 'first' : 'second'}`);
            }
            await a.show(active(B));
            assert.ok(a.button(action), 'a later poll can show a new active stream');
            a.close();
        }
    }
    assert.deepEqual(failures, [], 'a stale poll cannot discard or roll back a confirmed control');
    for (const next of [active(B), null]) {
        const a = harness({ enable: false });
        await a.open();
        const acknowledge = await a.respondLater();
        await a.press('pause');
        await a.show(next);
        acknowledge({ agent: { ...active(), paused: true } });
        await tick();
        assert.equal(a.button('pause')?.textContent, next ? 'Pause' : undefined,
            'a late acknowledgment cannot restore a stream that the view has left');
        a.close();
    }
}

(async () => {
    await controlOrdering();
    const release = harness({ enable: false });
    await release.open(); await release.show({ ...done(receipt), wipe_supported: true });
    assert.equal(release.button(), null, 'release build cannot show Wipe');
    assert.equal(release.sends(), 0);
    release.close();

    for (const direct of [true, false]) {
        const storage = fakeStorage(), a = harness({ direct, storage });
        await a.open();
        const acceptFirst = await a.respondLater();
        await a.press();
        assert.match(a.status(), /Sending/);
        a.close(); await a.open(); await a.press();
        assert.equal(a.sends(), 1, 'a remount while sending never sends again');
        a.close();
        acceptFirst(accept(receipt)); await tick();
        await a.open();
        assert.match(a.status(), /waiting for the reset/);
        await a.show(done(receipt, B));
        assert.equal(a.status(), '', 'another stream never adopts this receipt');
        await a.show(done(wrong));
        assert.match(a.status(), /waiting for the reset/);

        const back = harness({ direct, storage }), stranger = harness({ direct, storage, ownerId: owner(2) });
        await stranger.open();
        assert.equal(stranger.status(), '', 'another owner never sees status or adopts a held receipt');
        stranger.close();
        await back.open(); await back.show(done(wrong));
        assert.match(back.status(), /waiting for the reset/, 'a new document restores the exact pending public receipt');
        await back.press();
        assert.equal(back.sends(), 0);
        await back.show({ ...done(receipt), wipe_requested_at: '2026-12-20T12:00:00Z' });
        assert.match(back.status(), /waiting for the reset/);
        await back.show({ ...done(receipt), wipe_requested_at: undefined });
        assert.match(back.status(), /waiting for the reset/);
        await back.show({ ...done(receipt), wiped_at: 'invalid' });
        assert.match(back.status(), /waiting for the reset/);
        await back.show(done(receipt));
        assert.equal(back.status(), 'Sandbox wiped.');
        await back.press();
        assert.equal(back.sends(), 0);
        assert.ok([...storage.entries.values()].every(s => !s.includes('inert-fixture') && !s.includes('http')));
        a.close(); back.close();

        const uncertain = harness({ direct });
        await uncertain.open();
        const acceptLate = await uncertain.respondLater();
        await uncertain.press();
        await uncertain.advance(1010);
        assert.match(uncertain.status(), /timed out/);
        await uncertain.press();
        assert.equal(uncertain.sends(), 1);
        acceptLate(accept(receipt)); await tick();
        await uncertain.show(done(wrong));
        assert.match(uncertain.status(), /timed out/);
        await uncertain.show(done(receipt));
        assert.equal(uncertain.status(), 'Sandbox wiped.');
        uncertain.close();

        const refused = harness({ direct });
        await refused.open();
        const decline = await refused.respondLater(); await refused.press();
        decline({ detail: 'Fixture refusal' }, 409); await tick();
        assert.match(refused.status(), /Wipe rejected/);
        const retry = await refused.respondLater(); await refused.press();
        retry({ outcome: 'unknown', stream_id: A }, 202); await tick();
        await refused.press();
        assert.equal(refused.sends(), 2, 'only the confirmed refusal permitted a fresh press');
        assert.match(refused.status(), /outcome unknown/);
        refused.close();
    }

    const unwritable = harness({ storage: { getItem: () => null, setItem() { throw Error('disabled'); } } });
    await unwritable.open();
    await unwritable.press();
    assert.equal(unwritable.sends(), 0, 'no POST without a durable tab-local hold');
    unwritable.close();
    console.log('dock wipe state: release off; ordinary direct/Frame remount, Back, late/unknown, account/stream and safe retry controls passed');
    console.log('all passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });
