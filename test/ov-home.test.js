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
assert.ok(/prefers-reduced-motion: reduce/.test(src), 'the wiggle and the pulse stop for reduced motion');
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
console.log('ov-home: text only, safe links, kept here and on Network, no cookies, the composer and wall, long-press and keys, the default Home');
