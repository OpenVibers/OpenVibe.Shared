'use strict';
// Plan new 194: a Follow on the one person card (ov-user.js, what user-card.js opens on every site) offers alerts on this
// device, with Live#332's checks: push supported, not already on, not blocked, and no "Not now" in the last 30 days. The
// browser's prompt opens only from the button, through the bar's notification layer.
const assert = require('assert');
const { parseHTML } = require('linkedom');
const OVUser = require('../ov-user');
const { document, window } = parseHTML('<html><body><div id="host"></div></body></html>');
const host = document.getElementById('host');
const subject = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';
const KEY = 'ov_live_alerts_declined_at';
const DAY = 24 * 3600 * 1000;
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
const tick = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
let status = { supported: true, permission: 'default', subscribed: false }, enabled = 0, failWith = null;
globalThis.OpenVibeNotifications = {
    pushStatus: async () => status,
    enablePush: async () => { enabled++; if (failWith) throw new Error(failWith); return true; },
};

const card = (following) => ({ username: 'Example', display_name: 'Example', subject, identity_version: 1, profile_url: 'https://openvibe.network/@Example',
    actions: [following ? { id: 'unfollow', label: 'Unfollow', method: 'DELETE', path: '/api/v1/me/follows/channel/' + subject }
        : { id: 'follow', label: 'Follow', method: 'PUT', path: '/api/v1/me/follows/channel/' + subject },
    { id: 'mute', label: 'Mute', method: 'PUT', path: '/api/v1/me/mutes/' + subject }] });

async function open() {
    let following = false;
    const fetchImpl = async (url, options) => {
        if (options && options.method === 'PUT' && /follows/.test(url)) following = true;
        return { ok: true, json: async () => card(following) };
    };
    const mounted = OVUser.card(host, { username: 'Example', fetchImpl, token: () => 'tok_viewer' });
    await mounted.ready;
    return mounted;
}
async function press(mounted, label) {
    const b = [...host.querySelectorAll('.ovu-more button')].find((x) => x.textContent === label);
    assert.ok(b, label + ' is on the card');
    click(b);
    await tick();
    await mounted.ready;
    return mounted.offer ? mounted.offer : null;
}

(async () => {
    // Supported, off, not blocked: Follow offers it, and only the button asks the browser.
    {
        const m = await open();
        assert.strictEqual(host.querySelector('.ovu-offer'), null, 'nothing is offered before a Follow');
        const box = await press(m, 'Follow');
        assert.ok(box && host.querySelector('.ovu-offer') === box, 'a Follow offers alerts on this device');
        assert.ok(/Turn on alerts on this device\?/.test(box.textContent) && box.textContent.includes('Example goes live'));
        assert.strictEqual(enabled, 0, 'the browser is never asked by itself');
        const [later, on] = box.querySelectorAll('button');
        assert.deepStrictEqual([later.textContent, on.textContent], ['Not now', 'Turn on alerts']);
        click(on); await tick();
        assert.strictEqual(enabled, 1, 'Turn on alerts subscribes through the notification layer');
        assert.ok(box.textContent.includes('Alerts are on for this device') && !box.querySelector('button'));
        m.destroy();
    }
    // Any other action offers nothing.
    {
        const m = await open();
        assert.strictEqual(await press(m, 'Mute'), null);
        assert.strictEqual(host.querySelector('.ovu-offer'), null, 'only a Follow offers alerts');
        m.destroy();
    }
    // A failure says why and leaves a way to close.
    {
        failWith = 'Notifications are blocked for this site in your browser settings';
        const m = await open();
        const box = await press(m, 'Follow');
        click(box.querySelectorAll('button')[1]); await tick();
        assert.ok(box.textContent.includes(failWith));
        const close = box.querySelector('button');
        assert.strictEqual(close.textContent, 'Close');
        click(close);
        assert.strictEqual(host.querySelector('.ovu-offer'), null);
        assert.ok(store.has(KEY), 'Close counts as Not now, as on Live');
        store.delete(KEY); failWith = null;
        m.destroy();
    }
    // Not offered where push is unsupported, already on, or blocked.
    for (const [why, st] of [['unsupported', { supported: false, permission: 'unsupported', subscribed: false }],
        ['already on', { supported: true, permission: 'granted', subscribed: true }],
        ['blocked', { supported: true, permission: 'denied', subscribed: false }]]) {
        status = st;
        const m = await open();
        assert.strictEqual(await press(m, 'Follow'), null, 'no offer when push is ' + why);
        assert.strictEqual(host.querySelector('.ovu-offer'), null);
        m.destroy();
    }
    status = { supported: true, permission: 'default', subscribed: false };
    // "Not now" keeps it quiet for 30 days, then it may ask again.
    {
        const m = await open();
        const box = await press(m, 'Follow');
        const before = enabled;
        click(box.querySelector('button'));
        assert.strictEqual(host.querySelector('.ovu-offer'), null, 'Not now closes it');
        assert.strictEqual(enabled, before, 'Not now never asks the browser');
        assert.ok(Date.now() - Number(store.get(KEY)) < 5000, 'the dismissal is remembered on this device');
        m.destroy();
        const again = await open();
        assert.strictEqual(await press(again, 'Follow'), null, 'within 30 days of Not now, nothing is offered');
        again.destroy();
        store.set(KEY, String(Date.now() - 31 * DAY));
        const later = await open();
        assert.ok(await press(later, 'Follow'), 'after 30 days it may be offered again');
        later.destroy();
    }
    // No notification layer on the page: no offer, and the Follow still works.
    {
        const N = globalThis.OpenVibeNotifications; delete globalThis.OpenVibeNotifications;
        const m = await open();
        assert.strictEqual(await press(m, 'Follow'), null);
        assert.ok([...host.querySelectorAll('.ovu-more button')].some((b) => b.textContent === 'Unfollow'), 'the follow went through');
        assert.equal([...host.querySelectorAll('.ovu-more button')].find(b => b.textContent === 'Unfollow').getAttribute('data-ov-small-action'), 'following', 'the selected Follow uses the inverse readable pair');
        m.destroy();
        globalThis.OpenVibeNotifications = N;
    }
    // A card closed before the status answers shows nothing.
    {
        let release; status = new Promise((r) => { release = r; });
        const N = globalThis.OpenVibeNotifications;
        globalThis.OpenVibeNotifications = { pushStatus: () => status, enablePush: N.enablePush };
        const m = await open();
        const b = [...host.querySelectorAll('.ovu-more button')].find((x) => x.textContent === 'Follow');
        click(b); await tick(); await m.ready;
        const pending = m.offer;
        m.destroy();
        release({ supported: true, permission: 'default', subscribed: false });
        assert.strictEqual(await pending, null, 'a closed card is never given an offer');
        globalThis.OpenVibeNotifications = N;
    }
    // Two requests at once: Mute pressed, then Follow before Mute answers (a slow Network). Mute's late re-read redraws the
    // card; the unanswered offer stays (also when the redraw lands before the push status answers), an Unfollow takes it
    // away, and an offer closed with Not now never comes back on a redraw.
    for (const statusFirst of [true, false]) {
        let following = false, muted = false, releaseMute, releaseStatus;
        const N = globalThis.OpenVibeNotifications;
        const gate = statusFirst ? null : new Promise((r) => { releaseStatus = r; });
        globalThis.OpenVibeNotifications = { pushStatus: () => gate || Promise.resolve(status), enablePush: N.enablePush };
        const two = (following2, muted2) => {
            const c = card(following2);
            c.actions[1] = muted2 ? { id: 'unmute', label: 'Unmute', method: 'DELETE', path: '/api/v1/me/mutes/' + subject } : c.actions[1];
            return c;
        };
        const fetchImpl = async (url, options) => {
            const m = options && options.method;
            if (m === 'PUT' && /mutes/.test(url)) { await new Promise((r) => { releaseMute = r; }); muted = true; return { ok: true }; }
            if (m === 'PUT' && /follows/.test(url)) { following = true; return { ok: true }; }
            if (m === 'DELETE' && /follows/.test(url)) { following = false; return { ok: true }; }
            return { ok: true, json: async () => two(following, muted) };
        };
        const mounted = OVUser.card(host, { username: 'Example', fetchImpl, token: () => 'tok_viewer' });
        await mounted.ready;
        const btn = (label) => [...host.querySelectorAll('.ovu-more button')].find((x) => x.textContent === label);
        click(btn('Mute')); await tick();
        click(btn('Follow')); await tick(); await mounted.ready;
        if (statusFirst) assert.ok(await mounted.offer, 'the Follow offers alerts');
        const pending = mounted.offer;
        releaseMute(); await tick(); await mounted.ready;
        if (!statusFirst) { releaseStatus(status); await pending; await tick(); }
        assert.ok(btn('Unmute') && btn('Unfollow'), 'both actions went through');
        assert.strictEqual(host.querySelectorAll('.ovu-offer').length, 1, `an unanswered offer survives a late redraw (${statusFirst ? 'status first' : 'redraw first'})`);
        click(btn('Unfollow')); await tick(); await mounted.ready;
        assert.strictEqual(host.querySelector('.ovu-offer'), null, 'an Unfollow takes the offer away');
        click(btn('Follow')); await tick(); await mounted.ready; await mounted.offer; await tick();
        const box = host.querySelector('.ovu-offer');
        assert.ok(box, 'a new Follow offers again');
        click(box.querySelector('button'));
        click(btn('Unmute')); await tick(); await mounted.ready;
        assert.strictEqual(host.querySelector('.ovu-offer'), null, 'Not now is not undone by a redraw');
        store.delete(KEY);
        mounted.destroy();
        globalThis.OpenVibeNotifications = N;
    }
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'ov-user.css'), 'utf8');
    assert.ok(/\.ovu-offer-acts button \{[^}]*min-height: 44px/.test(css), 'the offer\'s buttons are 44 px touch targets');
    console.log('ok - ov-user alerts offer after a Follow');
})().catch((err) => { console.error(err); process.exit(1); });
