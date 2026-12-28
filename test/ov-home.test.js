'use strict';
// ov-home.js, read as source (the Chrome test, menu-home-screen-chrome.test.js, drives it): what it must never do and
// the shapes it keeps. Text is set as text; links are https or same-site; the arrangement is kept on the device and on
// Network; the composer only posts to Community with the person's bearer and no cookies; the wall reads the pulse.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
assert.ok(/root\.OpenVibeHome = \{ home, wallTop, timeline, feed, loadPulse/.test(src), 'it exposes the home screen, the wall and the feed');
assert.ok(!/\.innerHTML\s*=/.test(src) && !/insertAdjacentHTML/.test(src), 'it never writes markup');
assert.ok(/const safe = \(u\) =>/.test(src) && /x\.protocol === 'https:' \|\| x\.origin === location\.origin/.test(src), 'links are https or this site only');
assert.ok(/localStorage\.setItem\(HOME_KEY/.test(src) && /\/api\/v1\/me\/home-screen/.test(src), 'the arrangement is kept here and on Network');
assert.ok(/credentials: 'omit'/.test(src) && !/credentials: 'include'/.test(src), 'no cookies go with any call');
assert.ok(/\/status`/.test(src) && /viewer\.can_post/.test(src), 'the composer posts (through Network to Community) only when Community says the person can');
assert.ok(/\/wall\?/.test(src) && /for', 'me'/.test(src), 'the wall reads the pulse (through Network), personal when signed in');
assert.ok(/const FRAME = 'https:\/\/openvibe\.network\/api\/frame'/.test(src) && !/openvibe\.community\/api/.test(src), 'the menu reaches Community only through Network (every site allows openvibe.network)');
assert.ok(/LONG_MS = 450/.test(src) && /ArrowLeft/.test(src) && /Delete/.test(src), 'long-press, and keys for people who cannot drag');
assert.ok(/html\[data-ov-motion=reduced\] \.ovh\.is-edit \.ovh-grid:not\(\.ovh-recent\) \.ovh-ic \{ animation-name: ovh-wiggle-calm/.test(fs.readFileSync(path.join(__dirname, '..', 'ov-home.css'), 'utf8')), 'the wiggle calms down under Calm (ov-home.css; the feed previews\' still is ov-card-preview.js)');
assert.ok(!/@keyframes [a-z-]*spin|ovh-spin|rotate\(360deg\)/i.test(src), 'no spinners');

// The default Home without the network's frame: the person's places first, then the popular places, then the folders.
global.window = undefined;
const sandbox = {};
new Function('globalThis', 'document', src.replace("if (typeof document === 'undefined' || root.OpenVibeHome) return;", 'if (root.OpenVibeHome) return;'))(sandbox, {});
const H = sandbox.OpenVibeHome;
const apps = [
    ...['live', 'video', 'pics', 'stream', 'cam'].map((id) => ({ id, group: 'watch' })),
    ...['community', 'chat', 'tips', 'mail'].map((id) => ({ id, group: 'talk' })),
    ...['games', 'quest', 'surf', 'fun'].map((id) => ({ id, group: 'play' })),
    ...['news', 'today', 'report', 'wiki'].map((id) => ({ id, group: 'read' })),
    ...['deals', 'coupons', 'rent', 'work'].map((id) => ({ id, group: 'shop' })),
    ...['tools', 'design', 'domains', 'host'].map((id) => ({ id, group: 'tools' })),
    ...['space', 'codes', 'bot', 'actor'].map((id) => ({ id, group: 'make' })),
    ...['services', 'exchange', 'run'].map((id) => ({ id, group: 'build' })),
];
// Ten popular singles (one left in every group for its folder), then the menu's eight groups in its order.
assert.deepStrictEqual(H._defaultHome({ apps, yours: [] }), ['live', 'video', 'pics', 'stream', 'community', 'chat', 'tips', 'games', 'quest', 'surf', 'folder:g-watch', 'folder:g-talk', 'folder:g-play', 'folder:g-read', 'folder:g-shop', 'folder:g-tools', 'folder:g-make', 'folder:build', 'folder:tools'], 'signed out: ten popular places and one folder per group, in the menu\'s order');
assert.deepStrictEqual(H._defaultHome({ apps, yours: [{ id: 'you:vibe' }, { id: 'you:files' }, { id: 'you:account' }] }).slice(0, 3), ['you:vibe', 'you:files', 'live'], 'signed in: their own places first');
// Your own groups (plan 214): an app dropped on an app makes a named group in its place; on your group it joins it; an
// app taken out goes back after the group, and an empty group goes. Network's groups take no drops.
{
    const G = H._groups;
    const l = { home: ['live', 'video', 'pics', 'folder:g-watch'], folders: [{ id: 'g-watch', name: 'Watch & stream', apps: ['cam'] }] };
    assert.strictEqual(G.groupInto(l, 'live', 'live', 1), null, 'not onto itself');
    assert.strictEqual(G.groupInto(l, 'live', 'folder:g-watch', 1), null, "not into the network's own groups");
    assert.strictEqual(G.groupInto(l, 'folder:g-watch', 'pics', 1), null, 'a folder does not go into a group');
    const made = G.groupInto(l, 'live', 'pics', 36);
    assert.deepStrictEqual(made, { id: 'my-10', made: true });
    assert.deepStrictEqual(l.home, ['video', 'folder:my-10', 'folder:g-watch'], 'the new group takes the place it was dropped on');
    assert.deepStrictEqual(l.folders[1], { id: 'my-10', name: 'New group', apps: ['pics', 'live'], mine: true, glyph: 'grid' });
    assert.deepStrictEqual(G.groupInto(l, 'video', 'folder:my-10', 36), { id: 'my-10', made: false }, 'held over your group, it joins it');
    assert.deepStrictEqual(l.home, ['folder:my-10', 'folder:g-watch']);
    assert.deepStrictEqual(l.folders[1].apps, ['pics', 'live', 'video']);
    l.home.push('cam', 'news');
    assert.strictEqual(G.groupInto(l, 'cam', 'news', 36).id, 'my-10-1', 'two groups made in one moment keep their own ids');
    assert.strictEqual(l.folders[2].name, 'New group 2', 'and their own names');
    assert.ok(G.takeOut(l, 'my-10', 'live') && l.home.join() === 'folder:my-10,live,folder:g-watch,folder:my-10-1', 'taken out, it is back on Home after the group');
    G.takeOut(l, 'my-10', 'pics'); G.takeOut(l, 'my-10', 'video');
    assert.ok(!l.folders.some((f) => f.id === 'my-10') && !l.home.includes('folder:my-10') && l.home.includes('pics') && l.home.includes('video'), 'an empty group goes');
    assert.strictEqual(G.takeOut(l, 'g-watch', 'cam'), false, "the network's groups are not changed");
    const byId = new Map(['live', 'pics'].map((id) => [id, { id }]));
    assert.deepStrictEqual(G.mineOf([{ id: 'my-1', name: '  Daily  ', apps: ['live', 'gone', 'live', 'pics'] }, { id: 'g-watch', name: 'x', apps: ['live'] }, { id: 'my-2', name: 'Empty', apps: ['gone'] }, { id: 'my-3', name: '', apps: ['pics'] }, null], byId),
        [{ id: 'my-1', name: 'Daily', mine: true, glyph: 'grid', apps: ['live', 'pics'] }, { id: 'my-3', name: 'Group', mine: true, glyph: 'grid', apps: ['pics'] }], 'a saved group is read back: yours only, known apps once, never empty or nameless');
    assert.ok(/const mine = mineOf\(l && l\.folders, byId\);\s+const folders = folderDefs\(o\)\.concat\(mine\)/.test(src), 'your groups come back when the menu opens again');
    assert.ok(/e\.shiftKey\) \{ grouped\(groupInto\(/.test(src) && /MERGE_MS = 450/.test(src) && /data-merge/.test(src), 'a drag holds to preview the group; Shift and an arrow does it from the keys');
}
// full-layout-removal (review of 12-22): taking an app out of a group on a full Home (40) changes nothing rather than push
// the last app off the end; the last app out takes the group's own place, so that one always works.
{
    const G = H._groups;
    const full = () => ({ home: ['folder:my-a'].concat(Array.from({ length: 39 }, (_, i) => `a${i}`)), folders: [{ id: 'my-a', name: 'Daily', apps: ['x', 'y'], mine: true }] });
    const l = full();
    assert.strictEqual(G.takeOut(l, 'my-a', 'x'), false, 'Home is full: x stays in the group');
    assert.deepStrictEqual(G.storeOf(l), { home: full().home, folders: [{ id: 'my-a', name: 'Daily', apps: ['x', 'y'] }] }, 'and no app on Home is lost');
    const one = full(); one.folders[0].apps = ['x'];
    assert.ok(G.takeOut(one, 'my-a', 'x'), 'the last app out');
    assert.deepStrictEqual(one.home, ['x'].concat(full().home.slice(1)), 'takes the group\'s place, and nothing falls off');
    // Kept ids count: a Home of 39 shown and one this menu cannot show is full too.
    const L2 = { home: full().home.filter((id) => id !== 'a0'), folders: full().folders, kept: { home: [[1, 'a0']], apps: new Map(), folders: [] } };
    assert.strictEqual(G.takeOut(L2, 'my-a', 'x'), false, 'Home is still full');
    assert.deepStrictEqual(G.storeOf(L2).home, full().home, 'and a0 keeps its place');
}

// complete-revision-and-pinned-id-roundtrip (review of 12-22): home() in a page, with Network's answers held until the test
// gives them. A save keeps ids the menu cannot show yet; a late GET does not replace a newer change made here; two PUTs
// never fly at once, so the newest lands last; a rename made elsewhere comes in though the order is the same; a copy
// that never reached Network is sent again, but only for the person it belongs to.
(async () => {
    const { parseHTML: parse } = require('linkedom');
    const { validate } = require('openvibe-contracts');
    const APPS = ['live', 'video', 'pics', 'news'].map((id) => ({ id, title: id, url: `https://openvibe.${id}/`, group: 'watch' }));
    // More quick tools than a folder of network.home-screen@1 holds (40), with the menu's tool:… ids.
    const TOOLS = Array.from({ length: 45 }, (_, i) => ({ id: `tool:t${i}`, title: `T${i}`, url: `https://openvibe.tools/t${i}` }));
    const tick = () => new Promise((r) => setImmediate(r));
    function mount(stored, user = { id: 'u1' }) {
        const { document: doc, window: win } = parse('<html><body><div id="m"></div></body></html>');
        const store = new Map(stored ? [['ovs-home', JSON.stringify(stored)]] : []);
        const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
        const reqs = [];
        const net = (u, o) => new Promise((ok) => reqs.push({ u: String(u), m: (o && o.method) || 'GET', body: o && o.body, answer: (body, okay = true) => ok({ ok: okay, status: okay ? 200 : 500, json: async () => body }) }));
        const timers = [];
        const later = (fn, ms) => timers.push({ fn, ms });
        const stop = (id) => { if (timers[id - 1]) timers[id - 1].fn = null; };
        delete win.OpenVibeHome;   // linkedom hands every page the same window: each page runs its own copy of the script
        const here = { href: 'https://openvibe.network/', origin: 'https://openvibe.network', pathname: '/' };
        new Function('globalThis', 'document', 'localStorage', 'fetch', 'setTimeout', 'clearTimeout', 'location', src)(win, doc, ls, net, later, stop, here);
        const el = doc.getElementById('m');
        win.OpenVibeHome.home(el, { apps: APPS, yours: [], tools: TOOLS, token: 't', user, only: 'apps' });
        const click = (sel) => el.querySelector(sel).dispatchEvent(new win.Event('click', { bubbles: true, cancelable: true }));
        const rename = (v) => { const i = el.querySelector('.ovh-gname'); i.value = v; i.dispatchEvent(new win.Event('input', { bubbles: true })); };
        return {
            el, click, rename,
            kept: () => JSON.parse(store.get('ovs-home')),
            home: (m) => reqs.filter((r) => r.u.endsWith('/api/v1/me/home-screen') && r.m === m),
            debounce: () => timers.filter((t) => t.ms === 600 && t.fn).forEach((t) => { const f = t.fn; t.fn = null; f(); }),
        };
    }
    // Pinned ids roundtrip, a late GET, a late PUT.
    const saved = { home: ['you:files', 'live', 'folder:my-a', 'gone'], folders: [{ id: 'my-a', name: 'Daily', apps: ['video', 'you:wallet', 'pics'] }] };
    const A = mount(saved);
    assert.strictEqual(A.home('GET').length, 1, 'it asks Network');
    A.click('[data-id="folder:my-a"]'); A.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
    A.rename('Morning');
    assert.deepStrictEqual(A.kept().home, saved.home, 'a save keeps your places and sites this menu does not list yet, each in its place');
    assert.deepStrictEqual(A.kept().folders.find((f) => f.id === 'my-a'), { id: 'my-a', name: 'Morning', apps: ['video', 'you:wallet', 'pics'] }, 'and the group keeps them too');
    A.home('GET')[0].answer({ home: ['folder:my-a', 'live'], folders: [{ id: 'my-a', name: 'Daily', apps: ['video', 'pics'] }], updated_at: '2026-12-21T10:00:00Z' });
    await tick(); await tick();
    assert.strictEqual(A.kept().folders.find((f) => f.id === 'my-a').name, 'Morning', 'a GET that answers after a change here does not replace it');
    assert.strictEqual(A.kept().home.join(), saved.home.join());
    A.debounce();
    assert.strictEqual(A.home('PUT').length, 1, 'the change goes to Network');
    // Whole, and in network.home-screen@1's own words (Network refuses a body that does not fit, 400): your places as
    // you-…, Network's groups by name (their apps are the catalogue's), yours with every app.
    const wire = JSON.parse(A.home('PUT')[0].body);
    assert.deepStrictEqual(wire.home, ['you-files', 'live', 'folder:my-a', 'gone'], 'Home whole');
    assert.deepStrictEqual(wire.folders.find((f) => f.id === 'my-a'), { id: 'my-a', name: 'Morning', apps: ['video', 'you-wallet', 'pics'] }, 'your group whole');
    const fits = (body) => validate('network.home-screen@1', Object.assign({ updated_at: '2026-12-22T10:00:00.000Z' }, body));
    assert.ok(wire.folders.some((f) => f.id === 'tools') && wire.folders.filter((f) => !f.id.startsWith('my-')).every((f) => !f.apps.length), "Network's groups go by name: their apps are the catalogue's");
    assert.ok(fits(wire).valid, `the contract takes it (${JSON.stringify(fits(wire).errors)})`);
    A.rename('Evening');
    A.debounce();
    assert.strictEqual(A.home('PUT').length, 1, 'a second PUT waits for the first (they could land in the wrong order)');
    assert.strictEqual(A.kept().dirty, 'u1', 'not on Network yet');
    A.home('PUT')[0].answer({ ok: true }); await tick(); await tick();
    assert.strictEqual(A.home('PUT').length, 2, 'then it goes');
    assert.strictEqual(JSON.parse(A.home('PUT')[1].body).folders.find((f) => f.id === 'my-a').name, 'Evening', 'the newest last');
    assert.strictEqual(A.kept().dirty, 'u1', 'the first answer is not the newest revision');
    A.home('PUT')[1].answer({ ok: true }); await tick(); await tick();
    assert.ok(!('dirty' in A.kept()), 'once Network has the newest, the copy here is no longer ahead');
    // The round trip: what went up comes back down, on another device, as it was.
    const up = JSON.parse(A.home('PUT')[1].body);
    assert.ok(fits(up).valid);
    const F = mount(null);
    F.home('GET')[0].answer(Object.assign({ updated_at: '2026-12-22T10:00:00.000Z' }, up));
    await tick(); await tick();
    assert.deepStrictEqual(F.kept().home, saved.home, 'your places and the sites this menu does not list come back in their places');
    assert.deepStrictEqual(F.kept().folders.find((f) => f.id === 'my-a').apps, ['video', 'you:wallet', 'pics'], 'and in your group');

    // A rename on another device, same order: Network's revision comes in whole.
    const same = { home: ['live', 'folder:my-a'], folders: [{ id: 'my-a', name: 'Daily', apps: ['video', 'pics'] }] };
    const B = mount(same);
    B.home('GET')[0].answer({ home: same.home, folders: [{ id: 'my-a', name: 'Weekend', apps: ['video', 'pics'] }], updated_at: '2026-12-22T09:00:00Z' });
    await tick(); await tick();
    assert.strictEqual(B.kept().folders.find((f) => f.id === 'my-a').name, 'Weekend', 'a rename made elsewhere comes in, though Home\'s order is the same');
    assert.strictEqual(B.el.querySelector('[data-id="folder:my-a"] .ovh-name').textContent, 'Weekend', 'and shows');

    // A copy that never reached Network (the page closed before the PUT answered) is newer: it is sent, not replaced.
    const C = mount(Object.assign({}, same, { home: ['folder:my-a', 'live'], dirty: 'u1' }));
    C.home('GET')[0].answer({ home: same.home, folders: same.folders, updated_at: '2026-12-20T09:00:00Z' });
    await tick(); await tick();
    assert.deepStrictEqual(C.kept().home, ['folder:my-a', 'live'], 'the unsent copy stays');
    C.debounce();
    assert.deepStrictEqual(JSON.parse((C.home('PUT')[0] || {}).body || '{}').home, ['folder:my-a', 'live'], 'and is sent again');
    // Another person's unsent copy is not theirs to send: Network's copy for this person comes in.
    const D = mount(Object.assign({}, same, { home: ['folder:my-a', 'live'], dirty: 'u2' }));
    D.home('GET')[0].answer({ home: same.home, folders: same.folders, updated_at: '2026-12-20T09:00:00Z' });
    await tick(); await tick();
    assert.deepStrictEqual(D.kept().home, same.home, 'someone else\'s copy is replaced by this person\'s');
    D.debounce();
    assert.strictEqual(D.home('PUT').length, 0, 'and never sent under this person');

    // full-layout-removal, in the page: a full Home keeps every app when one is taken out of a group, and says why.
    const many = Array.from({ length: 41 }, (_, i) => ({ id: `s${i}`, title: `S${i}`, url: `https://openvibe.live/${i}`, group: 'watch' }));
    APPS.splice(0, APPS.length, ...many);
    const fullHome = ['folder:my-a'].concat(many.slice(2).map((a) => a.id));
    const E = mount({ home: fullHome, folders: [{ id: 'my-a', name: 'Daily', apps: ['s0', 's1'] }] }, null);
    E.click('[data-id="folder:my-a"]'); E.click('.ovh-tray .ovh-link');   // it opens where it stands; its name and places change behind "Rename or change\"
    E.click('.ovh-grid .ovh-app[data-id="s0"] .ovh-badge');
    assert.match(E.el.querySelector('.ovh-toast').textContent, /^Home is full/, 'it says Home is full');
    assert.deepStrictEqual(E.kept().home, fullHome, 'and no app falls off Home');
    console.log('ov-home: complete revisions, kept ids, ordered PUTs, full Home');
})().catch((e) => { console.error(e); process.exit(1); });

// The old and new feed displays (including history) use one minute/half-minute ticker and show the reader's clock.
const { parseHTML } = require('linkedom');
const { document } = parseHTML('<html><body></body></html>');
const timers = new Map();
let nextTimer = 0;
let now = Date.parse('2026-12-18T23:05:10.000Z');
let zone = 'UTC';
class Clock extends Date { static now() { return now; } }
const queueTimer = (fn, delay) => { timers.set(++nextTimer, { fn, delay }); return nextTimer; };
const clearTimer = id => timers.delete(id);
const feed = Object.assign(new EventTarget(), {
    OpenVibeThemeLoader: { time: { format: (value, kind) => `${kind} ${zone} ${new Date(value).toISOString()}` } },
});
new Function('globalThis', 'document', 'Date', 'setTimeout', 'clearTimeout',
    src.replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { timeEl, timeRange, joinMeta,'))
    (feed, document, Clock, queueTimer, clearTimer);
const { timeEl, timeRange, joinMeta } = feed.OpenVibeHome;
const time = timeEl('2026-12-18 23:05:00', { relative: true, site: 'OpenVibe.Deals' });
const older = timeEl('2026-12-18T11:06:00Z');
const future = timeEl('2026-12-18T23:06:15Z');
document.body.append(time, older, future);
assert.strictEqual(time.tagName, 'TIME');
assert.strictEqual(time.getAttribute('datetime'), '2026-12-18T23:05:00.000Z');
assert.strictEqual(time.getAttribute('data-ov-tip'), 'full UTC 2026-12-18T23:05:00.000Z');
assert.strictEqual(time.getAttribute('data-ov-tip-sub'), 'OpenVibe.Deals');
assert.strictEqual(older.getAttribute('data-ov-tip-sub'), 'posted');
assert.strictEqual(time.textContent, 'now');
assert.strictEqual(future.getAttribute('datetime'), '2026-12-18T23:06:15.000Z');
assert.strictEqual(future.textContent, 'now', 'a slightly fast publisher clock never produces a negative age');
for (const bad of [null, undefined, '', 'invalid', Infinity, 1e20]) assert.strictEqual(timeEl(bad), null);
assert.strictEqual(timeRange('2026-12-18 23:05:00', '2026-12-19T08:05:00+09:00').filter(Boolean).length, 1);
assert.strictEqual(timeRange('2026-12-18 23:05:00', '2026-12-18T23:05:05Z').filter(Boolean).length, 2);
assert.strictEqual(timeRange('bad', '2026-12-18T23:05:05Z').filter(Boolean).length, 1);
assert.strictEqual(timers.size, 1);

function tick(at, delay) {
    const [id, queued] = timers.entries().next().value;
    assert.strictEqual(queued.delay, delay);
    timers.delete(id);
    now = Date.parse(at);
    queued.fn();
}
tick('2026-12-18T23:05:30Z', 20000);
assert.strictEqual(time.textContent, 'now');
tick('2026-12-18T23:06:00Z', 30000);
assert.strictEqual(time.textContent, '1 min ago');
assert.strictEqual(older.textContent, 'day UTC 2026-12-18T11:06:00.000Z');

zone = 'Tokyo';
feed.dispatchEvent(new Event('ov:display'));
assert.strictEqual(time.textContent, '1 min ago');
assert.strictEqual(time.getAttribute('data-ov-tip'), 'full Tokyo 2026-12-18T23:05:00.000Z');
assert.strictEqual(older.textContent, 'day Tokyo 2026-12-18T11:06:00.000Z');
assert.strictEqual(timers.size, 1);

document.hidden = true;
document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
assert.strictEqual(timers.size, 0);
now += 120000;
document.hidden = false;
document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
assert.strictEqual(time.textContent, '3 min ago');
assert.strictEqual(timers.size, 1);
document.body.replaceChildren();
tick('2026-12-18T23:08:30Z', 30000);
assert.strictEqual(timers.size, 0, 'no ticker after unmount');
const remounted = timeEl('2026-12-18T23:08:20Z');
document.body.append(remounted);
assert.strictEqual(timers.size, 1, 'a newly mounted surface restarts the same ticker');
assert.strictEqual(remounted.getAttribute('data-ov-tip'), 'full Tokyo 2026-12-18T23:08:20.000Z');
// A run's two ends that say the same words show them once ("now", never "now · now"), and part again as they age.
const shown = (el) => [...el.childNodes].filter((n) => !(n.nodeType === 1 && n.hidden)).map((n) => n.textContent).join('');
const range = document.createElement('small');
joinMeta(range, ['OpenVibe.Live', ...timeRange('2026-12-18T23:08:00Z', '2026-12-18T23:08:25Z', { relative: true })]);
document.body.append(range);
assert.strictEqual(shown(range), 'OpenVibe.Live · now', 'equal words are said once');
assert.strictEqual(range.querySelectorAll('time').length, 2, 'both instants stay to age on their own');
tick('2026-12-18T23:09:00Z', 30000);
assert.strictEqual(shown(range), 'OpenVibe.Live · 1 min ago · now', 'the ends part once their words differ');
now = Date.parse('2026-12-18T23:12:00Z');
document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
assert.strictEqual(shown(range), 'OpenVibe.Live · 4 min ago', 'and join again when they say the same');
console.log('ov-home: text only, safe links, kept here and on Network, no cookies, the composer and wall, long-press and keys, the default Home, your own groups');
   // it opens where it stands; its name and places change behind "Rename or change"