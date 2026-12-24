'use strict';
// The production Dock component, mounted with synthetic status objects only. The fixture has no
// network access and permits only ordinary pause/mute/curtain/end response stubs; reset stays hard off.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../dock-agent.js'), 'utf8');
const settle = () => new Promise(setImmediate);
const active = (id = 'fixture-A', fields = {}) => ({
    id, state: 'live', mode: 'chatplays', paused: false, paused_by: null, voice_muted: false, curtain: { up: false }, ...fields,
});
const result = (agent) => ({ agent });
const answer = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });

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
            if (selector === '[role="region"]') return this.getAttribute('role') === 'region';
            if (selector === '[data-act]') return !!this.dataset.act;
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
        hasAttribute(k) { return this.attrs.has(k); }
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

function mounted(direct, start = answer(result(active())), token = 'inert-fixture') {
    const document = documentFixture(), panel = document.createElement('section'), box = document.createElement('div');
    const outside = document.createElement('button');
    panel.setAttribute('role', 'region');
    document.body.append(panel, outside);
    panel.append(box);
    const button = (id) => box.querySelector(`button[data-act="${id}"]`);
    const view = () => box.querySelector('.ovda-meta').textContent;
    const note = () => box.querySelector('.ovda-note');
    const calls = [], timers = new Map(), root = {};
    let read = start, now = 0, nextId = 0;
    const options = {
        token,
        ...(direct ? { base: 'https://fixture.invalid' } : { frameBase: '/api/frame' }),
    };
    vm.runInNewContext(source, {
        window: root, document, URL, AbortController,
        setTimeout(fn, delay) { const id = ++nextId; timers.set(id, [now + delay, fn]); return id; },
        clearTimeout(id) { timers.delete(id); },
        async fetch(raw, init) {
            const url = new URL(raw, 'https://fixture.invalid');
            const base = direct ? '/api/v1/me/agent-view' : '/api/frame/agent-view';
            assert.equal(url.hostname, 'fixture.invalid');
            assert.equal(init.headers.authorization, 'Bearer inert-fixture');
            if (init.method !== 'POST') { calls.push({ read: true }); assert.equal(url.pathname, base); return read; }
            const action = url.pathname.slice(base.length + 1);
            assert.match(action, /^(pause|mute|curtain|end)$/, 'only inert ordinary-control stubs are allowed');
            let resolve, reject;
            const response = new Promise((yes, no) => { resolve = yes; reject = no; });
            calls.push({ action, body: JSON.parse(init.body), reply: (value, status) => resolve(answer(value, status)), reject });
            return response;
        },
    });
    const mount = root.OpenVibeDockAgent.mount(box, options);
    return {
        document, outside, panel, button, view, note, calls, root,
        failNext: (e) => { read = { then(resolve, reject) { reject(e); } }; },
        setNext: (document, status) => { read = answer(document, status); },
        holdNext() {
            let release;
            read = new Promise((resolve) => { release = resolve; });
            return async (doc, status) => { release(answer(doc, status)); await settle(); };
        },
        actions: (what) => calls.filter((c) => c.action === what),
        async read(document, status) { this.setNext(document, status); await mount.refresh(); await settle(); },
        async holdRead() {
            let release;
            read = new Promise((resolve) => { release = resolve; });
            const poll = mount.refresh();
            await settle();
            return async (doc, status) => { release(answer(doc, status)); await poll; await settle(); };
        },
        async click(id, focus = true) {
            const b = button(id);
            assert.ok(b, id);
            if (focus) b.focus();
            box.querySelector('.ovda-acts').events.get('click')({ target: b });
            await settle();
            return b;
        },
        async refresh() { await mount.refresh(); await settle(); },
        async advance(ms) {
            now += ms;
            for (const [id, [due, fn]] of [...timers]) if (now >= due && timers.delete(id)) fn();
            await settle();
        },
        countTimers: () => timers.size,
        destroy: () => mount.destroy(),
    };
}

async function failures(direct) {
    const f = mounted(direct);
    await settle();
    const current = f.button('pause');
    current.focus();
    f.failNext(new TypeError('offline'));
    await f.refresh();
    assert.equal(f.button('pause'), current, 'transient network failure keeps the last confirmed controls and focus');
    for (const [d, status] of [[{detail:'unavailable'}, 502], [{}, 200], [{agent: {}}, 200], [{agent: []}, 200]]) {
        await f.read(d, status);
        assert.equal(f.button('pause'), current, 'error or malformed status is not proof of retirement');
        assert.equal(f.document.activeElement, current);
    }
    const delayed = await f.holdRead();
    await f.advance(8000);
    assert.equal(f.button('pause'), current, 'status timeout keeps the controls');
    await delayed(result(active('ignored-timeout')));
    assert.equal(f.button('pause').dataset.stream, 'fixture-A', 'a reply after the read budget cannot change the view');
    f.setNext(result(active('fixture-A', { paused: true, paused_by: 'Fixture' })));
    await f.advance(20000);
    assert.equal(f.button('pause').textContent, 'Resume');
    assert.equal(f.document.activeElement, f.button('pause'));
    f.outside.focus();
    await f.read(result(active('fixture-A', { paused: true })));
    assert.equal(f.document.activeElement, f.outside, 'ordinary repaint does not grab outside focus');
    f.button('pause').focus();
    await f.read(result(null));
    assert.equal(f.button('pause'), null, 'an explicit empty status retires the controls');
    assert.equal(f.document.activeElement, f.panel, 'retirement returns focus to the containing region');
    assert.equal(f.countTimers(), 0, 'confirmed empty should not keep a retry running');
    f.destroy();

    const cold = mounted(direct, answer({}, 502));
    await settle();
    assert.equal(cold.button('pause'), null);
    assert.equal(cold.countTimers(), 1, 'failed first read may recover without remounting');
    cold.setNext(result(active()));
    await cold.advance(20000);
    assert.equal(cold.button('pause').textContent, 'Pause');
    await cold.read({}, 403);
    assert.equal(cold.button('pause'), null, 'explicit refusal does not retain a previous view');
    cold.destroy();
}

async function concurrent(direct, reverse) {
    const f = mounted(direct);
    await settle();
    assert.match(source, /const WIPE_ENABLED = false;/, 'the release gate is hard off');
    assert.equal(f.button('wipe'), null, 'the released component has no reset control even for this view mode');
    const poll = await f.holdRead();
    await f.click('pause');
    await f.click('mute');
    await f.click('pause', false);
    const writes = f.calls.filter((c) => c.action);
    assert.deepEqual(writes.map(({ action, body }) => [action, body]),
        [['pause', {paused:true, stream_id:'fixture-A'}], ['mute',{muted:true, stream_id:'fixture-A'}]], 'every control names the stream on screen');
    const [pause, mute] = writes;
    const finish = async (write) => {
        write.reply(result(active('fixture-A', write.action === 'pause'
            ? {paused: true, paused_by: 'Fixture'} : {voice_muted: true})));
        await settle();
    };
    await finish(reverse ? mute : pause);
    assert.equal(f.button(reverse ? 'pause' : 'mute').getAttribute('aria-disabled'), 'true', 'sibling paint retains pending action');
    await f.click(reverse ? 'pause' : 'mute', false);
    assert.equal(f.calls.filter((c) => c.action).length, 2, 'a sibling paint cannot re-enable a pending action');
    await finish(reverse ? pause : mute);
    assert.equal(f.button('pause').textContent, 'Resume', 'pause survives the stale sibling fields');
    assert.equal(f.button('mute').textContent, 'Unmute', 'mute survives the stale sibling fields');
    assert.equal(f.document.activeElement, f.button('mute'), 'focus follows the same ordinary control');
    await poll(result(active('fixture-A', { curtain: {up: true} })));
    assert.equal(f.button('pause').textContent, 'Resume', 'overlapping older poll cannot roll back pause');
    assert.equal(f.button('mute').textContent, 'Unmute', 'overlapping older poll cannot roll back mute');
    assert.match(f.view(), /Private screen/, 'the same poll still carries independent confirmed status');
    await f.read(result(active('fixture-A', { voice_muted: 'unavailable' })));
    assert.equal(f.button('mute').textContent, 'Unmute', 'an incomplete read is not evidence of an unmute');
    await f.read(result(active()));
    assert.equal(f.button('mute').textContent, 'Mute', 'a fresh valid read may confirm a later change');
    f.destroy();
}

async function retirement(direct, next, nextId) {
    const f = mounted(direct);
    await settle();
    const poll = await f.holdRead();
    await f.click('pause');
    const older = f.calls.at(-1);
    await f.click('mute');
    f.calls.at(-1).reply(result(active('fixture-A', {voice_muted: true})));
    await settle();
    await poll(result(next));
    older.reply(result(active('fixture-A', {paused: true})));
    await settle();
    if (nextId) {
        assert.equal(f.button('pause').dataset.stream, nextId);
        assert.equal(f.button('pause').textContent, 'Pause');
    } else {
        assert.equal(f.button('pause'), null, 'retired controls are not brought back by a late action');
    }
    assert.notEqual(f.document.activeElement, f.button('pause'), 'new stream never inherits old action focus');
    f.destroy();
}

async function retry(direct) {
    const f = mounted(direct);
    await settle();
    await f.click('pause');
    await f.click('mute');
    const [pause,mute] = f.calls.filter((c) => c.action);
    mute.reply(result(active('fixture-A', {voice_muted:true})));
    await settle();
    pause.reply({detail:'Please retry'}, 403);
    await settle();
    assert.equal(f.button('pause').title, 'Pause did not work: Please retry', 'late refusal is named on the current ordinary button');
    // A phone never shows a title: the failure is words on the panel, announced, naming the control pressed.
    assert.ok(f.note(), 'a failed control has a visible line on the panel');
    assert.equal(f.note().getAttribute('role'), 'status');
    assert.equal(f.note().textContent, 'Pause did not work: Please retry');
    assert.equal(f.button('pause').textContent, 'Pause');
    assert.equal(f.button('mute').textContent, 'Unmute');
    await f.click('pause');
    assert.equal(f.note().textContent, '', 'pressing again clears the old failure');
    f.calls.at(-1).reply(result(active('fixture-unexpected', {paused:true})));
    await settle();
    assert.equal(f.button('pause').dataset.stream, 'fixture-A', 'a mismatched action reply cannot install another view');
    assert.equal(f.button('pause').textContent, 'Pause');
    f.setNext(result(active('fixture-A', {paused:true, voice_muted:true})));
    await f.advance(20000);
    assert.equal(f.button('pause').textContent, 'Resume');
    await f.click('mute');
    f.calls.at(-1).reply({detail:'OpenVibe.Live did not answer. Try again in a moment.'}, 502);
    await settle();
    // Codes answers 502 when Live applied the mute but the view it reads again failed: not confirmed, never "did not work".
    assert.equal(f.note().textContent, 'Unmute could not be confirmed: OpenVibe.Live did not answer. Try again in a moment.');
    await f.read(result(active('fixture-B')));
    assert.equal(f.note().textContent, '', 'another stream does not carry the old failure');
    f.destroy();
}

async function timeoutAndClose(direct) {
    let tokenArrives;
    const token = new Promise((resolve) => { tokenArrives = resolve; });
    const f = mounted(direct, answer(result(active())), () => token);
    await f.advance(8000);
    assert.equal(f.countTimers(), 1, 'a held token cannot lock the status refresh forever');
    tokenArrives('inert-fixture');
    await settle();
    assert.equal(f.calls.length, 0, 'the timed-out request never starts after its token arrives');
    await f.advance(20000);
    assert.equal(f.button('pause').textContent, 'Pause');
    const read = await f.holdRead();
    f.destroy();
    await read(result(active('never-mounted')));
    assert.equal(f.button('pause'), null);
    assert.equal(f.countTimers(), 0, 'closing during an ordinary read leaves no poll or late repaint');
}

// Codes applies End, reads the view again, and answers 502 when that read fails (Codes server/http/agent-view.js act):
// a 5xx or no answer is "not confirmed", only a 4xx refusal is "did not work", and the stream is read again at once.
const NO_ANSWER = 'OpenVibe.Live did not answer. Try again in a moment.';
async function endUnconfirmed(direct) {
    const f = mounted(direct);
    await settle();
    await f.click('end');
    assert.deepEqual(f.actions('end').map((c) => c.body), [{stream_id:'fixture-A'}], 'End names the stream on screen');
    await f.click('end', false);
    assert.equal(f.actions('end').length, 1, 'a double press sends one End');
    const recheck = f.holdNext(), reads = f.calls.filter((c) => c.read).length;
    f.actions('end')[0].reply({detail: NO_ANSWER}, 502);
    await settle();
    assert.equal(f.note().textContent, `End could not be confirmed: ${NO_ANSWER}`, 'an End Live may have applied is not called a failure');
    assert.equal(f.calls.filter((c) => c.read).length, reads + 1, 'the stream is read again at once, not at the next poll');
    await recheck(result(active('fixture-A', {state:'ended'})));
    assert.match(f.view(), /^Ended/, 'the read again shows the End that did happen');
    assert.equal(f.note().textContent, '', 'and no failure is left on the panel');
    f.destroy();

    const kept = mounted(direct);
    await settle();
    await kept.click('end');
    kept.actions('end')[0].reply({detail: NO_ANSWER}, 502);
    await settle();
    assert.match(kept.view(), /^Live/, 'a read again that still shows it live keeps it live');
    assert.equal(kept.note().textContent, `End could not be confirmed: ${NO_ANSWER}`);
    assert.ok(kept.button('end'), 'and End can be pressed again');
    await kept.click('end');
    kept.actions('end')[1].reject(new TypeError('Failed to fetch'));
    await settle();
    assert.equal(kept.note().textContent, 'End could not be confirmed: Failed to fetch', 'no answer at all is not a failure either');
    await kept.click('end');
    kept.actions('end')[2].reply({detail:'the side panel shows the agent; its buttons open openvibe.codes'}, 403);
    await settle();
    assert.equal(kept.note().textContent, 'End did not work: the side panel shows the agent; its buttons open openvibe.codes',
        'a refusal is still a definite failure');
    // The twin path: Curtain, Pause and Mute go through the same Codes read again.
    await kept.click('curtain');
    kept.actions('curtain')[0].reply({detail: NO_ANSWER}, 502);
    await settle();
    assert.equal(kept.note().textContent, `Curtain now could not be confirmed: ${NO_ANSWER}`);
    kept.destroy();
}

// Codes ends whichever stream is current. End reads it again first and goes only to the stream on screen.
async function endOnScreen(direct) {
    const f = mounted(direct);
    await settle();
    f.setNext(result(active('fixture-B')));
    await f.click('end');
    assert.equal(f.actions('end').length, 0, 'End is not sent when another stream started meanwhile');
    assert.equal(f.button('end').dataset.stream, 'fixture-B', 'the panel shows the stream that is current now');
    assert.equal(f.note().textContent, 'End was not sent: another stream is current now. Check it before you end it.');
    f.failNext(new TypeError('offline'));
    await f.click('end');
    assert.equal(f.actions('end').length, 0, 'a failed check is not taken as "still the same stream"');
    assert.equal(f.note().textContent, 'End was not sent: your stream could not be checked. Try again.');
    f.setNext({detail: NO_ANSWER}, 502);
    await f.click('end');
    f.setNext({agent: {}});
    await f.click('end');
    assert.equal(f.actions('end').length, 0, 'an error or malformed read sends nothing');
    // The stream changes while the check is out: the late answer sends nothing.
    const check = f.holdNext();
    await f.click('end');
    await f.read(result(active('fixture-C')));
    await check(result(active('fixture-B')));
    assert.equal(f.actions('end').length, 0, 'a check that comes back after the panel moved on sends nothing');
    assert.equal(f.button('end').dataset.stream, 'fixture-C');
    // The current stream: End goes, naming it; a refusal for a changed stream reads it again.
    f.setNext(result(active('fixture-C')));
    await f.click('end');
    assert.deepEqual(f.actions('end').map((c) => c.body), [{stream_id:'fixture-C'}]);
    const reads = f.calls.filter((c) => c.read).length;
    f.actions('end')[0].reply({detail:'the stream on screen is no longer your current stream'}, 409);
    await settle();
    assert.equal(f.note().textContent, 'End did not work: the stream on screen is no longer your current stream');
    assert.equal(f.calls.filter((c) => c.read).length, reads + 1, 'a changed stream is read again at once');
    f.setNext(result(null));
    await f.click('end');
    assert.equal(f.button('end'), null, 'no current stream: the panel retires and nothing is sent');
    assert.equal(f.actions('end').length, 1);
    f.destroy();
}

// Float is a control on the same row: a phone never shows its title either, so its failure is the same panel line.
async function floatFailure(direct) {
    const embed = 'https://openvibe.live/embed/agent/ags_0123456789ABCDEFGHJKMNPQRS?vt=wvt_fixture';
    const f = mounted(direct, answer(result(active('fixture-A', {embed_url: embed}))));
    await settle();
    await f.click('float');
    assert.equal(f.note().textContent, 'Float did not work: floating is not available on this page.',
        'a page without floating cards says so on the panel');
    assert.equal(f.button('float').title, 'Float did not work: floating is not available on this page.');
    let settleOverlay, closed = 0;
    f.root.OpenVibeDock = { close() { closed++; } };
    f.root.OpenVibeNavbar = { overlay: () => new Promise((yes, no) => { settleOverlay = { yes, no }; }) };
    await f.click('float');
    assert.equal(f.note().textContent, '', 'pressing Float again clears its old failure');
    settleOverlay.no(new Error('overlay script failed'));
    await settle();
    assert.equal(f.note().textContent, 'Float did not work: try again.', 'a refused floating card is words on the panel');
    await f.click('float');
    settleOverlay.yes(null);
    await settle();
    assert.equal(f.note().textContent, 'Float did not work: try again.', 'an overlay that opened no card is a failure too');
    assert.equal(closed, 0);
    await f.click('float');
    settleOverlay.yes({});
    await settle();
    assert.equal(f.note().textContent, '', 'a floating card that opened leaves no failure');
    assert.equal(f.button('float').title, 'Keep watching in a small window that follows you', 'and the button keeps its own title');
    f.root.OpenVibeNavbar = { overlay: () => { throw new Error('overlay broke'); } };
    await f.click('float');
    assert.equal(f.note().textContent, 'Float did not work: try again.', 'an overlay that throws is a failure on the panel');
    f.root.OpenVibeNavbar = { overlay: () => new Promise((yes, no) => { settleOverlay = { yes, no }; }) };
    assert.equal(closed, 1, 'the Dock closes once the card is up');
    await f.click('float');
    await f.read(result(active('fixture-B', {embed_url: embed})));
    settleOverlay.no(new Error('late'));
    await settle();
    assert.equal(f.note().textContent, '', 'a late failure from the old stream is not shown on another stream');
    await f.click('float');
    f.destroy();
    settleOverlay.no(new Error('after close'));
    await settle();
}

(async () => {
    const cases = {
        failures,
        'pause-first': (direct) => concurrent(direct, false),
        'mute-first': (direct) => concurrent(direct, true),
        'empty': (direct) => retirement(direct, null),
        'ended': (direct) => retirement(direct, active('fixture-A', {state:'ended'})),
        'replacement': (direct) => retirement(direct, active('fixture-B'), 'fixture-B'),
        retry,
        timeoutAndClose,
        floatFailure,
        endUnconfirmed,
        endOnScreen,
    };
    let passed = 0;
    for (const direct of [false, true]) {
        for (const [name, run] of Object.entries(cases)) {
            try { await run(direct); }
            catch (error) { throw new Error(`${direct ? 'direct' : 'relay'} ${name}: ${error.message}`, { cause: error }); }
            passed++;
        }
    }
    console.log(`dock ordinary status: ${passed} mounted direct/relay cases passed; reset hard off`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
