'use strict';
// Your own Home groups (plan 214) and Network's copy of them: ov-home.js's home() in a linkedom page, with Network's
// answers, the clock, the timers and the grid's geometry held by the test.
//   stale-unsent-copy: a copy that never reached Network (its PUT answered 5xx) does not overwrite a newer arrangement
//     another device saved after it; it is still sent when Network has nothing newer, even on a slow device clock.
//   empty-network-copy: an unsent copy is sent again when Network has none at all (a person with no copy yet).
//   drag-keeps-remote: Network's copy that answers while an app is held comes in when the drop changes nothing.
//   many-groups-wire: with more folders than network.home-screen@1 holds (40), the ones on Home go up first, so none
//     of the groups on Home is cut from Network's copy.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const { validate } = require('openvibe-contracts');

const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const T = (iso) => Date.parse(iso);
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const fits = (body) => validate('network.home-screen@1', Object.assign({ updated_at: '2026-12-22T10:00:00.000Z' }, body));

/** One menu page on a device (`store` is that device's localStorage), signed in as u1. */
function page(store, { apps, tools = [], clock }) {
    const { document: doc, window: win } = parseHTML('<html><body><div id="m"></div></body></html>');
    // The grid's geometry: four 100 px places a row, from the grid's top left corner at (0, 0).
    const grid = (n) => n && n.classList && n.classList.contains('ovh-grid');
    const slot = (n) => { const i = [...n.parentElement.children].indexOf(n); return { x: (i % 4) * 100, y: Math.floor(i / 4) * 100 }; };
    const proto = Object.getPrototypeOf(doc.createElement('div'));
    Object.defineProperty(proto, 'offsetLeft', { configurable: true, get() { return grid(this.parentElement) ? slot(this).x : 0; } });
    Object.defineProperty(proto, 'offsetTop', { configurable: true, get() { return grid(this.parentElement) ? slot(this).y : 0; } });
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get() { return grid(this.parentElement) ? 100 : 0; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return grid(this.parentElement) ? 100 : 0; } });
    proto.getBoundingClientRect = function () {
        if (grid(this)) { const h = Math.ceil(this.children.length / 4) * 100; return { left: 0, top: 0, right: 400, bottom: h, width: 400, height: h }; }
        if (grid(this.parentElement)) { const s = slot(this); return { left: s.x, top: s.y, right: s.x + 100, bottom: s.y + 100, width: 100, height: 100 }; }
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    };
    const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const reqs = [];
    const net = (u, o) => new Promise((ok) => reqs.push({ u: String(u), m: (o && o.method) || 'GET', body: o && o.body,
        answer: (body, status = 200) => ok({ ok: status < 300, status, json: async () => body }) }));
    const timers = [];
    const later = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    const stop = (id) => { if (timers[id - 1]) timers[id - 1].fn = null; };
    class Clock extends Date { static now() { return clock.now; } }
    delete win.OpenVibeHome;
    const here = { href: 'https://openvibe.network/', origin: 'https://openvibe.network', pathname: '/' };
    const css = () => ({ overflowY: 'visible', gridTemplateColumns: '1fr 1fr 1fr 1fr' });
    new Function('globalThis', 'window', 'document', 'localStorage', 'fetch', 'setTimeout', 'clearTimeout', 'location', 'Date', 'CSS', 'getComputedStyle', 'requestAnimationFrame', 'navigator', src)(
        win, win, doc, ls, net, later, stop, here, Clock, { escape: (s) => String(s) }, css, () => 0, {});
    const el = doc.getElementById('m');
    win.OpenVibeHome.home(el, { apps, yours: [], tools, token: 't', user: { id: 'u1' }, only: 'apps' });
    const pointer = (type, x, y) => { const e = new win.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'mouse' }); return e; };
    return {
        el,
        click: (sel) => el.querySelector(sel).dispatchEvent(new win.Event('click', { bubbles: true, cancelable: true })),
        rename: (v) => { const i = el.querySelector('.ovh-gname'); i.value = v; i.dispatchEvent(new win.Event('input', { bubbles: true })); },
        kept: () => JSON.parse(store.get('ovs-home')),
        home: (m) => reqs.filter((r) => r.u.endsWith('/api/v1/me/home-screen') && r.m === m),
        debounce: () => timers.filter((t) => t.ms === 600 && t.fn).forEach((t) => { const f = t.fn; t.fn = null; f(); }),
        press: (sel, x, y) => el.querySelector(sel).dispatchEvent(pointer('pointerdown', x, y)),
        move: (x, y) => win.dispatchEvent(pointer('pointermove', x, y)),
        lift: (x, y) => win.dispatchEvent(pointer('pointerup', x, y)),
    };
}

(async () => {
    const APPS = ['live', 'video', 'pics', 'news'].map((id) => ({ id, title: id, url: `https://openvibe.${id}/`, group: 'watch' }));
    const start = { home: ['live', 'folder:my-a'], folders: [{ id: 'my-a', name: 'Daily', apps: ['video', 'pics'] }] };
    const nameOf = (p) => p.kept().folders.find((f) => f.id === 'my-a').name;
    const sentName = (r) => JSON.parse(r.body).folders.find((f) => f.id === 'my-a').name;

    // ── stale-unsent-copy ──
    {
        const clock = { now: T('2026-12-22T10:00:00Z') };
        const dev1 = new Map([['ovs-home', JSON.stringify(start)]]);
        const A = page(dev1, { apps: APPS, clock });
        A.home('GET')[0].answer(Object.assign({ updated_at: '2026-12-22T09:00:00.000Z' }, start));
        await settle();
        A.click('[data-id="folder:my-a"]'); A.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        A.rename('Morning');
        A.debounce();
        A.home('PUT')[0].answer({ error: 'home-screen.error' }, 503);
        await settle();
        assert.strictEqual(A.kept().dirty, 'u1', 'the 503 left Morning unsent');
        // Another device renames the group to Evening at 11:00; Network keeps that. This device opens the menu at 12:00.
        clock.now = T('2026-12-22T12:00:00Z');
        const A2 = page(dev1, { apps: APPS, clock });
        A2.home('GET')[0].answer({ home: start.home, folders: [{ id: 'my-a', name: 'Evening', apps: ['video', 'pics'] }], updated_at: '2026-12-22T11:00:00.000Z' });
        await settle();
        A2.debounce();
        assert.strictEqual(A2.home('PUT').length, 0, 'the older unsent copy is not sent over the newer one on Network');
        assert.strictEqual(nameOf(A2), 'Evening', 'the newer arrangement made on the other device comes in');
        assert.ok(!('dirty' in A2.kept()), 'and the copy here is no longer ahead of Network');
        assert.strictEqual(A2.el.querySelector('[data-id="folder:my-a"] .ovh-name').textContent, 'Evening', 'and shows');

        // Nothing newer on Network (it still has the revision the change was made on): the unsent copy is sent, even when
        // this device's clock is two hours slow (its change reads as older than Network's revision).
        const slow = { now: T('2026-12-22T07:00:00Z') };
        const dev2 = new Map([['ovs-home', JSON.stringify(start)]]);
        const B = page(dev2, { apps: APPS, clock: slow });
        B.home('GET')[0].answer(Object.assign({ updated_at: '2026-12-22T09:00:00.000Z' }, start));
        await settle();
        B.click('[data-id="folder:my-a"]'); B.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        B.rename('Morning');
        B.debounce();
        B.home('PUT')[0].answer({ error: 'home-screen.error' }, 503);
        await settle();
        const B2 = page(dev2, { apps: APPS, clock: slow });
        B2.home('GET')[0].answer(Object.assign({ updated_at: '2026-12-22T09:00:00.000Z' }, start));
        await settle();
        B2.debounce();
        assert.strictEqual(nameOf(B2), 'Morning', 'Network has nothing newer: the unsent copy stays');
        assert.strictEqual(B2.home('PUT').length, 1, 'and is sent again');
        assert.strictEqual(sentName(B2.home('PUT')[0]), 'Morning');
        // Its answer is the revision a next change is made on.
        B2.home('PUT')[0].answer(Object.assign({ updated_at: '2026-12-22T12:30:00.000Z' }, JSON.parse(B2.home('PUT')[0].body)));
        await settle();
        assert.ok(!('dirty' in B2.kept()), 'Network has it now');
        B2.click('[data-id="folder:my-a"]'); B2.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        B2.rename('Noon');
        B2.debounce();
        B2.home('PUT')[1].answer({ error: 'home-screen.error' }, 503);
        await settle();
        const B3 = page(dev2, { apps: APPS, clock: slow });
        B3.home('GET')[0].answer({ home: start.home, folders: [{ id: 'my-a', name: 'Morning', apps: ['video', 'pics'] }], updated_at: '2026-12-22T12:30:00.000Z' });
        await settle();
        B3.debounce();
        assert.strictEqual(nameOf(B3), 'Noon', 'made on the revision Network still has: the change here is newer');
        assert.strictEqual(sentName(B3.home('PUT')[0]), 'Noon');

        // A copy saved by an earlier release (no time on it) is sent, as before.
        const dev3 = new Map([['ovs-home', JSON.stringify(Object.assign({}, start, { home: ['folder:my-a', 'live'], dirty: 'u1' }))]]);
        const C = page(dev3, { apps: APPS, clock });
        C.home('GET')[0].answer(Object.assign({ updated_at: '2026-12-22T11:00:00.000Z' }, start));
        await settle();
        C.debounce();
        assert.deepStrictEqual(C.kept().home, ['folder:my-a', 'live'], 'an unsent copy without a time stays');
        assert.deepStrictEqual(JSON.parse(C.home('PUT')[0].body).home, ['folder:my-a', 'live'], 'and is sent');
    }

    // ── empty-network-copy ──
    // Network answers { home: [], folders: [], updated_at: null } to a person it has no copy for (server/home-screen
    // read()). A change made here that never reached it (its PUT answered 503, or the page was left inside the PUT's
    // 600 ms) is sent again when the menu opens next; before, the empty answer returned before the unsent copy was
    // looked at, so the group stayed on this device until some other change was made.
    {
        const clock = { now: T('2026-12-22T10:00:00Z') };
        const none = { home: [], folders: [], updated_at: null };
        const dev = new Map([['ovs-home', JSON.stringify(start)]]);
        const G = page(dev, { apps: APPS, clock });
        G.home('GET')[0].answer(none);
        await settle();
        G.click('[data-id="folder:my-a"]'); G.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        G.rename('Morning');
        G.debounce();
        G.home('PUT')[0].answer({ error: 'home-screen.error' }, 503);
        await settle();
        assert.strictEqual(G.kept().dirty, 'u1', 'the 503 left Morning unsent');
        const G2 = page(dev, { apps: APPS, clock });
        G2.home('GET')[0].answer(none);
        await settle();
        G2.debounce();
        assert.strictEqual(G2.home('PUT').length, 1, 'Network has no copy: the unsent one is sent again');
        assert.strictEqual(sentName(G2.home('PUT')[0]), 'Morning');
        G2.home('PUT')[0].answer(Object.assign({}, JSON.parse(G2.home('PUT')[0].body), { updated_at: '2026-12-22T10:05:00.000Z' }));
        await settle();
        assert.ok(!('dirty' in G2.kept()), 'and once Network has it, it is no longer waiting');
        // Left inside the 600 ms: the PUT never left this page (its timer died with it).
        const H = page(dev, { apps: APPS, clock });
        H.home('GET')[0].answer(none);
        await settle();
        H.click('[data-id="folder:my-a"]'); H.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        H.rename('Noon');
        const H2 = page(dev, { apps: APPS, clock });
        H2.home('GET')[0].answer(none);
        await settle();
        H2.debounce();
        assert.strictEqual(H2.home('PUT').length, 1, 'a change whose PUT never left is sent when the menu opens next');
        assert.strictEqual(sentName(H2.home('PUT')[0]), 'Noon');
        // Nothing waits here (no change was made): an empty Network copy sends nothing and replaces nothing.
        const K = page(new Map([['ovs-home', JSON.stringify(start)]]), { apps: APPS, clock });
        K.home('GET')[0].answer(none);
        await settle();
        K.debounce();
        assert.strictEqual(K.home('PUT').length, 0, 'an arrangement nobody changed here is not sent');
        assert.deepStrictEqual(K.kept(), start, 'nor replaced by the empty copy');
    }

    // ── drag-keeps-remote ──
    {
        const clock = { now: T('2026-12-22T10:00:00Z') };
        const D = page(new Map([['ovs-home', JSON.stringify(start)]]), { apps: APPS, clock });
        D.click('.ovh-edit:not(.ovh-set)');
        assert.ok(D.el.classList.contains('is-edit') || D.el.querySelector('.ovh.is-edit') || /is-edit/.test(D.el.className), 'Edit is on');
        // Take Live (the first place, 0..100 × 0..100) and move it a little, within its own place.
        D.press('.ovh-grid:not(.ovh-recent) [data-id="live"]', 50, 50);
        D.move(62, 52);
        assert.ok(D.el.ownerDocument.querySelector('.ovh-ghost'), 'Live is held');
        // Network answers now: the group was renamed on another device.
        D.home('GET')[0].answer({ home: start.home, folders: [{ id: 'my-a', name: 'Weekend', apps: ['video', 'pics'] }], updated_at: '2026-12-22T09:30:00.000Z' });
        await settle();
        D.move(64, 52);
        D.lift(64, 52);
        await settle();
        D.debounce();
        assert.ok(!D.el.ownerDocument.querySelector('.ovh-ghost'), 'dropped');
        assert.strictEqual(nameOf(D), 'Weekend', "a drop that changes nothing does not throw away Network's newer copy");
        assert.strictEqual(D.home('PUT').length, 0, 'nor sends the older one over it');
        assert.strictEqual(D.el.querySelector('[data-id="folder:my-a"] .ovh-name').textContent, 'Weekend', 'and the new name shows');

        // A drop that does move the app is a change made here: it is kept and sent.
        const E = page(new Map([['ovs-home', JSON.stringify(start)]]), { apps: APPS, clock });
        E.click('.ovh-edit:not(.ovh-set)');
        E.press('.ovh-grid:not(.ovh-recent) [data-id="live"]', 50, 50);
        E.move(62, 52);
        E.home('GET')[0].answer({ home: start.home, folders: [{ id: 'my-a', name: 'Weekend', apps: ['video', 'pics'] }], updated_at: '2026-12-22T09:30:00.000Z' });
        await settle();
        E.move(140, 50);   // over the group, beside its middle: the band, not the core
        E.lift(140, 50);
        await settle();
        E.debounce();
        assert.deepStrictEqual(E.kept().home, ['folder:my-a', 'live'], 'the move is kept');
        assert.strictEqual(E.home('PUT').length, 1, 'and sent');
    }

    // ── many-groups-wire ──
    {
        const clock = { now: T('2026-12-22T10:00:00Z') };
        // Eight network groups (six sites each) and the quick tools: nine of Network's folders; 32 groups of your own,
        // all on Home: 41 folders, one more than network.home-screen@1 holds.
        const groups = ['watch', 'talk', 'play', 'read', 'shop', 'tools', 'make', 'build'];
        const many = groups.flatMap((g) => Array.from({ length: 6 }, (_, i) => ({ id: `${g}${i}`, title: `${g}${i}`, url: `https://openvibe.${g}/${i}`, group: g })));
        const tools = [{ id: 'tool:pdf', title: 'PDF', url: 'https://openvibe.tools/pdf' }];
        const mine = Array.from({ length: 32 }, (_, i) => ({ id: `my-g${i}`, name: `G${i}`, apps: [many[i].id] }));
        const stored = { home: mine.map((f) => `folder:${f.id}`).concat(many.slice(32, 36).map((a) => a.id)), folders: mine };
        const F = page(new Map([['ovs-home', JSON.stringify(stored)]]), { apps: many, tools, clock });
        F.click('[data-id="folder:my-g31"]'); F.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
        F.rename('Last');
        F.debounce();
        const wire = JSON.parse(F.home('PUT')[0].body);
        assert.ok(fits(wire).valid, `the contract takes it (${JSON.stringify(fits(wire).errors)})`);
        assert.deepStrictEqual(wire.home.filter((x) => x.startsWith('folder:')), stored.home.filter((x) => x.startsWith('folder:')), 'every group on Home goes to Network');
        assert.deepStrictEqual(wire.folders.find((f) => f.id === 'my-g31'), { id: 'my-g31', name: 'Last', apps: [many[31].id] }, 'the newest group too');
    }
    console.log('ov-home groups sync: a stale unsent copy yields to a newer one, a held app keeps Network\'s answer, every group on Home goes up');
})().catch((e) => { console.error(e); process.exit(1); });
   // it opens where it stands; its name and places change behind "Rename or change"