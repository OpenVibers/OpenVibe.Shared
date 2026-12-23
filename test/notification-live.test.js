'use strict';
// notification-live.js and the bell (roadmap WS-E task 3, WS-F task 1; ADR-005 amendment 2), in a linkedom page
// with a fake EventSource, fetch and timers:
//   - it asks Network for a realtime ticket (Bearer, no cookies across sites) and opens Events' stream with it,
//     topics=network.notification.*, never with credentials; the ticket is never kept;
//   - the person's own network.notification.created calls onNotification; another person's (a guessed topic),
//     other types and a replayed event (its event_id again) do nothing;
//   - a disconnect reconnects with a fresh ticket and last_event_id; a gap is reported; hidden 5 min closes and
//     showing resumes; 401/403, 503 and a CSP refusal stop it; ten failures in a row stop it, `online` revives it;
//   - notification-ui with realtime on loads it from beside itself, re-reads the count on an event (once per burst,
//     and again when a poll was already in flight), re-reads the lists on a gap, and polls every 2 min while the
//     stream is open, every 15 s otherwise (CSP-blocked included); with realtime off nothing of it runs.
const assert = require('assert');
// Events' opaque cursor for a position (the format Events emits; the client never parses it).
const cur = (seq) => `c1.0.${Buffer.from(String(seq), 'utf8').toString('base64url')}`;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const linkedom = require('linkedom');

const ROOT = path.join(__dirname, '..');
const LIVE_SRC = fs.readFileSync(path.join(ROOT, 'notification-live.js'), 'utf8');
const UI_SRC = fs.readFileSync(path.join(ROOT, 'notification-ui.js'), 'utf8');
const AC_SRC = fs.readFileSync(path.join(ROOT, 'action-center.js'), 'utf8');
const ALICE = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';
const BOB = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPR';
const API = 'https://openvibe.network';
const STREAM = 'https://openvibe.events/realtime/stream';

function page({ url = 'https://openvibe.live/', eventSource = true, random = 0.5 } = {}) {
    const { window: lw, document } = linkedom.parseHTML('<!doctype html><html><head></head><body></body></html>');
    const origin = new URL(url).origin;
    const out = { requests: [], es: [], timers: new Map(), intervals: [], scripts: [], now: Date.parse('2026-09-26T18:00:00Z') };
    const state = { ticketStatus: 200, subject: ALICE, count: 0, tickets: 0, newest: '2026-09-26 17:00:00', fresh: [], slow: null, tabs: null, list: [], actions: null, decided: [] };
    let hidden = false; let tid = 0; let currentSrc = null;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'currentScript', { configurable: true, get: () => (currentSrc ? { src: currentSrc } : null) });
    class FakeEventSource {
        constructor(u, init) { this.url = u; this.init = init; this.closed = false; this.listeners = {}; out.es.push(this); }
        addEventListener(type, f) { (this.listeners[type] = this.listeners[type] || []).push(f); }
        close() { this.closed = true; }
        opened() { if (this.onopen) this.onopen({}); }
        send(seq, event) { if (this.onmessage) this.onmessage({ data: JSON.stringify({ seq, event }), lastEventId: cur(seq) }); }
        emit(type, data) { (this.listeners[type] || []).forEach((f) => f({ data: JSON.stringify(data) })); }
        fail() { if (this.onerror) this.onerror({}); }
    }
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
    const listeners = {};
    class FakeDate extends Date {
        constructor(...a) { if (a.length) super(...a); else super(out.now); }
        static now() { return out.now; }
    }
    const ctx = {
        document, console, URL, URLSearchParams, JSON, Promise, Math: Object.assign(Object.create(Math), { random: () => random }), Date: FakeDate,
        Event: lw.Event || linkedom.Event, CustomEvent: lw.CustomEvent || linkedom.CustomEvent,
        location: { href: url, origin }, navigator: {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setTimeout: (f, ms) => { out.timers.set(++tid, { f, ms: Number(ms) || 0 }); return tid; },
        clearTimeout: (id) => { out.timers.delete(id); },
        setInterval: (f, ms) => { out.intervals.push({ f, ms }); return out.intervals.length; },
        clearInterval: (id) => { if (out.intervals[id - 1]) out.intervals[id - 1].f = () => {}; },
        addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
        removeEventListener: () => {},
        dispatchEvent: (e) => { for (const f of listeners[e.type] || []) f(e); return true; },
        fetch: async (u, init = {}) => {
            const abs = new URL(String(u), url).href;
            const req = { url: abs, method: (init.method || 'GET').toUpperCase(), headers: init.headers || {}, credentials: init.credentials };
            out.requests.push(req);
            const p = new URL(abs);
            if (p.pathname === '/api/v1/realtime/ticket') {
                if (state.ticketStatus !== 200) return json(state.ticketStatus, { code: 'x' });
                state.tickets++;
                return json(200, { ticket: `hdr.T${state.tickets}.sig`, expires_at: '2026-09-26T18:02:00.000Z', expires_in: 120, stream_url: STREAM, topics: ['network.notification.*'], subject: state.subject });
            }
            if (p.pathname === '/api/notifications/unread-count') {
                if (state.slow) { const s = state.slow; state.slow = null; await s; }
                return json(200, { ok: true, count: state.count });
            }
            if (p.pathname === '/api/notifications/newest') return json(200, { ok: true, notification: { created_at: state.newest } });
            if (p.pathname === '/api/v1/me/actions') return state.actions ? json(200, state.actions) : json(401, { title: 'sign in' });
            if (p.pathname.startsWith('/api/v1/me/actions/') && req.method === 'POST') { state.decided.push(p.pathname); return json(200, { item: {} }); }
            if (p.pathname === '/api/notifications/unread-by-tab') return state.tabs ? json(200, { ok: true, tabs: state.tabs }) : json(404, {});
            if (p.pathname === '/api/notifications') return json(200, { ok: true, notifications: p.searchParams.get('since') ? state.fresh : state.list, has_more: false, total: state.list.length });
            return json(404, {});
        },
    };
    if (eventSource) ctx.EventSource = FakeEventSource;
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    // A script the page appends "loads": notification-live.js runs, then onload fires.
    const append = document.head.appendChild.bind(document.head);
    document.head.appendChild = (node) => {
        const r = append(node);
        const src = node && node.tagName === 'SCRIPT' ? String(node.src || node.getAttribute('src') || '') : '';
        if (src) {
            out.scripts.push(src);
            setImmediate(() => {
                if (/action-center\.js(\?|$)/.test(src)) { vm.runInContext(AC_SRC, ctx, { filename: 'action-center.js' }); if (node.onload) node.onload(new ctx.Event('load')); return; }
                if (!/notification-live\.js(\?|$)/.test(src)) { if (node.onerror) node.onerror(new ctx.Event('error')); return; }
                vm.runInContext(LIVE_SRC, ctx, { filename: 'notification-live.js' });
                if (node.onload) node.onload(new ctx.Event('load'));
            });
        }
        return r;
    };
    return {
        ctx, document, out, state,
        get es() { return out.es[out.es.length - 1]; },
        run(src, file, as) { currentSrc = as || null; try { vm.runInContext(src, ctx, { filename: file }); } finally { currentSrc = null; } },
        async settle(turns = 12) { for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r)); },
        timeouts() { return [...out.timers.values()].map((x) => x.ms); },
        fire(filter) { const due = [...out.timers].filter(([, x]) => !filter || filter(x.ms)); for (const [id] of due) out.timers.delete(id); due.forEach(([, x]) => x.f()); return due.length; },
        tick(ms = 15000) { out.now += ms; out.intervals.filter((i) => i.ms === 15000).forEach((i) => i.f()); },
        setHidden(h) { hidden = !!h; document.dispatchEvent(new ctx.Event('visibilitychange')); },
        dispatch(type) { ctx.dispatchEvent(new ctx.Event(type)); },
        csp(blockedURI) { const e = new ctx.Event('securitypolicyviolation'); e.blockedURI = blockedURI; document.dispatchEvent(e); },
        tickets() { return out.requests.filter((r) => r.url === `${API}/api/v1/realtime/ticket`); },
        counts() { return out.requests.filter((r) => r.url === `${API}/api/notifications/unread-count`).length; },
    };
}

let seq = 0;
const created = (subject, over = {}) => ({
    event_id: `evt_01JAB2C3D4E5F6G7H8J9K0M${String(++seq).padStart(3, '0')}`, event_type: 'network.notification.created', version: 1, source: 'network',
    actor: { type: 'system', id: 'network' }, visibility: 'subject', subject: { type: 'user', id: subject },
    payload: { notification_id: `n${seq}`, type: 'STREAM_LIVE', category: 'stream', priority: 'normal', service: 'live', created_at: '2026-09-26T18:00:00.000Z', unread_count: seq },
    ...over,
});

(async () => {
    // ── The feed on its own ──────────────────────────────────────────────────────────────
    {
        const p = page();
        p.run(LIVE_SRC, 'notification-live.js');
        const heard = []; const gaps = []; const states = [];
        const live = p.ctx.OVNotificationLive.create({
            ticketUrl: `${API}/api/v1/realtime/ticket`, token: () => 'jwt-alice', credentials: 'omit',
            onNotification: (payload, ev) => heard.push([payload.notification_id, ev.subject.id]), onGap: (g) => gaps.push(g), onState: (s) => states.push(s),
        });
        live.start();
        await p.settle();
        // A ticket from Network with the person's token, no cookies; then the stream, without credentials.
        const tk = p.tickets();
        assert.strictEqual(tk.length, 1);
        assert.deepStrictEqual([tk[0].method, tk[0].headers.Authorization, tk[0].credentials], ['POST', 'Bearer jwt-alice', 'omit']);
        assert.strictEqual(p.out.es.length, 1);
        const s1 = p.es;
        assert.strictEqual(s1.url.split('?')[0], STREAM);
        assert.strictEqual(new URL(s1.url).searchParams.get('topics'), 'network.notification.*');
        assert.strictEqual(new URL(s1.url).searchParams.get('ticket'), 'hdr.T1.sig');
        assert.strictEqual(new URL(s1.url).searchParams.get('last_event_id'), null, 'nothing to resume on the first open');
        assert.strictEqual(s1.init, undefined, 'never withCredentials: the ticket is the credential');
        assert.strictEqual(live.state().state, 'connecting');
        s1.opened();
        assert.strictEqual(live.state().state, 'open');

        // The person's own notification is heard; another person's (a guessed topic), other types and replays are not.
        const first = created(ALICE);
        s1.send(10, first);
        s1.send(11, created(BOB));
        s1.send(12, { ...created(ALICE), event_type: 'live.stream.started' });
        s1.send(13, { ...created(ALICE), subject: { type: 'stream', id: ALICE } });
        s1.send(10, first);
        assert.deepStrictEqual(heard.map((h) => h[1]), [ALICE]);
        assert.deepStrictEqual([live.state().events, live.state().ignored, live.state().lastId], [1, 3, cur(13)], 'the cursor is the last SSE id, as Events sent it');
        assert.ok(!JSON.stringify(live.state()).includes('T1'), 'the ticket is not kept');

        // A gap is reported.
        s1.emit('gap', { reason: 'retention', from_seq: 1, to_seq: 9 });
        assert.deepStrictEqual(gaps, [{ reason: 'retention', from_seq: 1, to_seq: 9 }]);

        // A disconnect: closed at once (the browser's own retry would reuse a spent ticket), then after 1-2 s a
        // fresh ticket and the cursor.
        s1.fail();
        assert.strictEqual(s1.closed, true);
        assert.strictEqual(live.state().state, 'backoff');
        assert.deepStrictEqual(p.timeouts(), [1500], 'the first retry after 1 to 2 s (jitter)');
        p.fire(); await p.settle();
        assert.strictEqual(p.tickets().length, 2, 'a new ticket for the reconnect');
        const s2 = p.es;
        assert.notStrictEqual(s2, s1);
        assert.deepStrictEqual([new URL(s2.url).searchParams.get('ticket'), new URL(s2.url).searchParams.get('last_event_id')], ['hdr.T2.sig', cur(13)]);
        s2.opened();
        s2.send(14, created(ALICE));
        assert.deepStrictEqual(heard.map((h) => h[0]).length, 2);

        // Failures back off (2 s doubling, jitter) and give up after ten in a row; `online` revives it.
        const delays = [];
        for (let i = 0; i < 10; i++) {
            p.es.fail();
            if (i < 9) { delays.push(p.timeouts()[0]); p.fire(); await p.settle(); }
        }
        assert.deepStrictEqual(delays, [1500, 3000, 6000, 12000, 24000, 48000, 96000, 192000, 384000]);
        assert.strictEqual(live.state().state, 'failed');
        assert.deepStrictEqual(p.timeouts(), [], 'nothing scheduled: the page polls');
        const n = p.out.es.length;
        p.dispatch('online'); await p.settle();
        assert.strictEqual(p.out.es.length, n + 1, 'back online: a new stream');
        assert.strictEqual(new URL(p.es.url).searchParams.get('last_event_id'), cur(14), 'from the cursor');
        p.es.opened();

        // Hidden for 5 minutes: closed; shown: resumed from the cursor with a fresh ticket.
        p.setHidden(true);
        assert.deepStrictEqual(p.timeouts(), [300000]);
        const s3 = p.es;
        p.fire(); assert.strictEqual(s3.closed, true);
        assert.strictEqual(live.state().state, 'hidden');
        const t3 = p.tickets().length;
        p.setHidden(false); await p.settle();
        assert.strictEqual(p.tickets().length, t3 + 1);
        assert.strictEqual(new URL(p.es.url).searchParams.get('last_event_id'), cur(14));
        p.es.opened();

        // A Content-Security-Policy refusal of Events: closed, and nothing reopens it.
        const s4 = p.es;
        p.csp('https://openvibe.events/realtime/stream');
        assert.deepStrictEqual([s4.closed, live.state().state], [true, 'blocked']);
        s4.fail(); p.dispatch('online'); await p.settle();
        assert.strictEqual(live.state().state, 'blocked');
        assert.deepStrictEqual(p.timeouts(), []);
        // A refusal of anything else is not ours.
        live.restart(); await p.settle(); p.es.opened();
        p.csp('https://cdn.example.test/x.js');
        assert.strictEqual(live.state().state, 'open');
        assert.strictEqual(new URL(p.es.url).searchParams.get('last_event_id'), null, 'restart (another account) forgets the cursor');
        live.stop();
        assert.strictEqual(p.es.closed, true);
        assert.ok(states.includes('ticket') && states.includes('connecting') && states.includes('hidden'));
    }

    // ── Refusals from Network: signed out, realtime off, a transient error ───────────────────
    for (const [status, want] of [[401, 'signed-out'], [403, 'signed-out'], [503, 'unavailable'], [404, 'unavailable'], [500, 'backoff'], [429, 'backoff']]) {
        const p = page();
        p.run(LIVE_SRC, 'notification-live.js');
        p.state.ticketStatus = status;
        const live = p.ctx.OVNotificationLive.create({ ticketUrl: `${API}/api/v1/realtime/ticket`, token: 'jwt' }).start();
        await p.settle();
        assert.strictEqual(live.state().state, want, `ticket ${status}`);
        assert.strictEqual(p.out.es.length, 0, `no stream after a ${status}`);
        assert.deepStrictEqual(p.timeouts(), want === 'backoff' ? [1500] : [], `ticket ${status}: retry only when it may pass`);
    }
    // A ticket for someone else than the stream sends is never believed over the event's subject.
    {
        const p = page();
        p.run(LIVE_SRC, 'notification-live.js');
        p.state.subject = BOB;
        const heard = [];
        p.ctx.OVNotificationLive.create({ ticketUrl: `${API}/api/v1/realtime/ticket`, token: 'jwt', onNotification: (x) => heard.push(x) }).start();
        await p.settle(); p.es.opened();
        p.es.send(1, created(ALICE));
        assert.deepStrictEqual(heard, []);
        p.es.send(2, created(BOB));
        assert.strictEqual(heard.length, 1);
    }

    // ── The bell with realtime on ─────────────────────────────────────────────────────────
    {
        const p = page();
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js?v=abc123');
        const N = p.ctx.OpenVibeNotifications;
        p.state.count = 2;
        N.init({ token: 'jwt-alice', apiBase: API, realtime: true });
        const bell = N.createBell(p.document.body);
        await p.settle();
        assert.strictEqual(p.out.scripts.length, 1, 'one script');
        assert.match(p.out.scripts[0], /^https:\/\/openvibe\.live\/shared\/notification-live\.js\?v=[0-9a-f]{12}$/, 'loaded from beside notification-ui.js, by its content hash (4.137.0)');
        assert.strictEqual(p.tickets().length, 1);
        assert.strictEqual(p.tickets()[0].headers.Authorization, 'Bearer jwt-alice');
        assert.strictEqual(p.tickets()[0].credentials, 'omit', 'cross-site: the token, never cookies');
        assert.strictEqual(bell.querySelector('.badge').textContent, '2');
        p.es.opened();
        assert.strictEqual(N.realtimeState().state, 'open');

        // An event: one re-read of the count 300 ms later, however many arrive; new items toast.
        const before = p.counts();
        p.state.count = 5;
        p.state.fresh = [{ id: 'n9', type: 'STREAM_LIVE', title: 'carol is live!', priority: 'normal', created_at: '2026-09-26 18:00:01', is_read: 0 }];
        p.es.send(20, created(ALICE)); p.es.send(21, created(ALICE)); p.es.send(22, created(ALICE));
        assert.deepStrictEqual(p.timeouts().filter((ms) => ms === 300), [300]);
        p.fire((ms) => ms === 300); await p.settle();
        assert.strictEqual(p.counts(), before + 1, 'a burst is one request');
        assert.strictEqual(bell.querySelector('.badge').textContent, '5');
        assert.ok(p.document.querySelector('.openvibe-toast, .ov-toast, [class*="toast"]'), 'the new item toasts');

        // Another person's event (a guessed topic) re-reads nothing.
        p.es.send(23, created(BOB));
        assert.deepStrictEqual(p.timeouts().filter((ms) => ms === 300), []);

        // The menu's Feed count: the same stream asks for the person's network.feed.seen and passes each on as
        // openvibe-feed-seen { seen_at }; another person's, or one without a time, never reaches the menu, and no
        // re-read of the bell's count follows.
        assert.strictEqual(new URL(p.es.url).searchParams.get('topics'), 'network.notification.*,network.feed.seen', 'one stream, the Feed look on it');
        const looks = []; p.document.addEventListener('openvibe-feed-seen', (e) => looks.push(e.detail));
        const look = (subject, payload) => ({ ...created(subject), event_type: 'network.feed.seen', actor: { type: 'user', id: subject }, payload });
        p.es.send(25, look(ALICE, { seen_at: '2026-09-26T18:00:05.000Z' }));
        p.es.send(26, look(BOB, { seen_at: '2026-09-26T18:00:06.000Z' }));
        p.es.send(27, look(ALICE, {}));
        p.es.send(28, { ...look(ALICE, { seen_at: '2026-09-26T18:00:07.000Z' }), event_type: 'network.feed.cleared' });
        assert.deepStrictEqual(looks.map((d) => d.seen_at), ['2026-09-26T18:00:05.000Z'], "only the person's own look, with its time");
        assert.deepStrictEqual(p.timeouts().filter((ms) => ms === 300), [], 'a Feed look is not a notice');

        // A poll already in flight when the event arrives may predate it: the re-read waits for it, then runs.
        let release; p.state.slow = new Promise((r) => { release = r; });
        p.tick(120000);                                   // the 2-min safety poll starts (and hangs)
        await p.settle(2);
        const inflight = p.counts();
        p.state.count = 6;
        p.es.send(24, created(ALICE));
        p.fire((ms) => ms === 300); await p.settle(2);
        assert.deepStrictEqual(p.timeouts().filter((ms) => ms === 300), [300], 're-armed behind the poll in flight');
        release(); await p.settle();
        p.fire((ms) => ms === 300); await p.settle();
        assert.strictEqual(p.counts(), inflight + 1);
        assert.strictEqual(bell.querySelector('.badge').textContent, '6');

        // While the stream is open, the 15 s tick polls only every 2 minutes.
        let c = p.counts();
        p.tick(15000); p.tick(15000); await p.settle();
        assert.strictEqual(p.counts(), c, 'no poll inside 2 minutes of the last one');
        p.tick(120000); await p.settle();
        assert.strictEqual(p.counts(), c + 1, 'the safety-net poll');

        // A gap re-reads the count and the open lists.
        const lists = p.out.requests.filter((r) => r.url.startsWith(`${API}/api/notifications?`)).length;
        N.togglePanel(); await p.settle();
        const listsOpen = p.out.requests.filter((r) => r.url.startsWith(`${API}/api/notifications?`)).length;
        assert.ok(listsOpen > lists, 'opening the panel lists');
        p.es.emit('gap', { reason: 'replay_limit' });
        p.fire((ms) => ms === 300); await p.settle();
        assert.ok(p.out.requests.filter((r) => r.url.startsWith(`${API}/api/notifications?`)).length > listsOpen, 'the gap reloaded the panel');

        // Blocked by CSP: polling every 15 s again.
        p.csp(`${STREAM}?topics=x`);
        assert.strictEqual(N.realtimeState().state, 'blocked');
        c = p.counts();
        p.tick(15000); await p.settle(); p.tick(15000); await p.settle();
        assert.strictEqual(p.counts(), c + 2, 'CSP-blocked: the 15 s poll is back');

        // Sign-out stops the feed; a new token starts it again with a new ticket and no cursor.
        N.setToken(null); await p.settle();
        assert.strictEqual(N.realtimeState().state, 'off');
        const t = p.tickets().length;
        N.setToken('jwt-bob'); await p.settle();
        assert.strictEqual(p.tickets().length, t + 1);
        assert.strictEqual(p.tickets()[t].headers.Authorization, 'Bearer jwt-bob');
        assert.strictEqual(new URL(p.es.url).searchParams.get('last_event_id'), null);
        N.destroy();
        assert.strictEqual(p.es.closed, true);
    }

    // ── Realtime off (the default), or no EventSource: nothing of it runs; on openvibe.network, cookies ──
    {
        const p = page();
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js');
        p.ctx.OpenVibeNotifications.init({ token: 'jwt', apiBase: API });
        await p.settle();
        assert.deepStrictEqual([p.out.scripts.length, p.tickets().length, p.out.es.length, p.ctx.OpenVibeNotifications.realtimeState()], [0, 0, 0, null]);
        const c = p.counts();
        p.tick(15000); await p.settle();
        assert.strictEqual(p.counts(), c + 1, 'polling every 15 s as before');
        const quiet = p.out.requests.filter((r) => r.url.endsWith('/api/notifications/quiet-hours'));
        assert.strictEqual(quiet.length, 1, 'quiet hours are read once when the layer starts (4.30.0), not per notice');
        assert.strictEqual(quiet[0].headers.Authorization, 'Bearer jwt', 'with the person\'s token');
    }
    {
        const p = page({ eventSource: false });
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js');
        p.ctx.OpenVibeNotifications.init({ token: 'jwt', apiBase: API, realtime: true });
        await p.settle();
        assert.deepStrictEqual([p.out.scripts.length, p.tickets().length], [0, 0], 'no EventSource: polling only');
    }
    {
        const p = page({ url: 'https://openvibe.network/my' });
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.network/shared/notification-ui.js');
        p.ctx.OpenVibeNotifications.init({ apiBase: API, realtime: true });
        await p.settle();
        assert.strictEqual(p.out.scripts.length, 1);
        assert.match(p.out.scripts[0], /^https:\/\/openvibe\.network\/shared\/notification-live\.js\?v=[0-9a-f]{12}$/, 'by its content hash (4.137.0)');
        assert.strictEqual(p.tickets()[0].credentials, 'include', 'on openvibe.network the session cookie asks for the ticket');
        assert.strictEqual(p.tickets()[0].headers.Authorization, undefined);
    }

    // ── The bell's tabs (4.30.0): Network's ?tab=, the Unread filter, counts from /unread-by-tab, thumbnails ──
    {
        const p = page();
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js');
        const N = p.ctx.OpenVibeNotifications;
        p.state.count = 4;
        p.state.tabs = { all: 4, mentions: 3, live: 0, alerts: 120, system: 1, agents: 0 };
        p.state.list = [
            { id: 'm1', type: 'MENTION', category: 'social', title: 'ana mentioned you', created_at: '2026-09-26 18:00:00', is_read: 0, sender_avatar: 'https://openvibe.media/a.png',
              rich_content: { thumbnail: 'https://openvibe.media/a.png' } },
            { id: 'd1', type: 'DEAL_WATCH_MATCH', category: 'service', title: 'Deal watch matched', created_at: '2026-09-26 17:59:00', is_read: 1,
              rich_content: { image: 'https://openvibe.deals/i/shoe.jpg' } },
        ];
        N.init({ token: 'jwt', apiBase: API });
        N.createBell(p.document.body);
        await p.settle();
        const lists = () => p.out.requests.filter((r) => r.url.startsWith(`${API}/api/notifications?`)).map((r) => new URL(r.url).searchParams);
        N.togglePanel(); await p.settle();
        const panel = p.document.querySelector('.openvibe-notif-panel');
        const tabs = [...panel.querySelectorAll('[role="tab"]')];
        // 4.260.0 (the owner, 11-15: "sorted by … which one has the most notifications"): All first, then the most unread,
        // then the rest in their own order.
        const ids = tabs.map((t) => t.dataset.tab);
        assert.strictEqual(ids[0], 'all', 'All first');
        assert.deepStrictEqual([...ids].sort(), ['agents', 'alerts', 'all', 'live', 'mentions', 'system'], 'six tabs');
        // The fixture's counts: alerts 120, mentions 3, system 1, live 0, agents 0.
        // 4.286.0: the default order is People, Agents, Live, Deals, System (Network's one-tab precedence), so the two
        // empty tabs keep it: Agents, then Live.
        assert.deepStrictEqual(ids.slice(1), ['alerts', 'mentions', 'system', 'agents', 'live'], 'then the most unread, then the default order');
        assert.strictEqual(lists().pop().get('tab'), null, 'All asks for no tab');
        const n = (id) => panel.querySelector(`[data-n="${id}"]`).textContent;
        assert.deepStrictEqual(['all', 'mentions', 'live', 'alerts', 'system'].map(n), ['', '3', '', '99+', '1'], 'counts on the tabs, none on All (the head has it), 99+ at most');
        assert.strictEqual(panel.querySelector('[data-tab="mentions"]').getAttribute('aria-label'), 'People, 3 unread');
        const rows = [...panel.querySelectorAll('.openvibe-notif-item .ovn-row')];
        assert.strictEqual(rows.length, 2);
        assert.strictEqual(rows[0].classList.contains('has-thumb'), false, 'a thumbnail that is the avatar is not shown twice');
        assert.strictEqual(rows[1].querySelector('img.thumb').getAttribute('src'), 'https://openvibe.deals/i/shoe.jpg', 'rich_content.image is the row\'s thumbnail');
        assert.ok(rows[0].querySelector('.ovn-sr') && !rows[1].querySelector('.ovn-sr'), 'the unread row says so (its edge bar is CSS, 4.249.0)');

        const tab = (id) => panel.querySelector(`[data-tab="${id}"]`);
        tab('mentions').dispatchEvent(new p.ctx.Event('click', { bubbles: true })); await p.settle();
        assert.strictEqual(lists().pop().get('tab'), 'mentions', 'a tab asks Network for that tab');
        assert.deepStrictEqual([...panel.querySelectorAll('[role="tab"]')].filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.dataset.tab), ['mentions']);
        // 4.249.0: Unread is on when the list opens (a phone's notifications); a press shows everything, a second only unread.
        assert.strictEqual(panel.querySelector('.openvibe-nv-unread').getAttribute('aria-pressed'), 'true', 'Unread first');
        panel.querySelector('.openvibe-nv-unread').dispatchEvent(new p.ctx.Event('click', { bubbles: true })); await p.settle();
        assert.strictEqual(lists().pop().get('unread_only'), null, 'everything');
        panel.querySelector('.openvibe-nv-unread').dispatchEvent(new p.ctx.Event('click', { bubbles: true })); await p.settle();
        const last = lists().pop();
        assert.deepStrictEqual([last.get('tab'), last.get('unread_only')], ['mentions', '1'], 'the Unread filter combines with the tab');

        p.state.list = [];
        tab('agents').dispatchEvent(new p.ctx.Event('click', { bubbles: true })); await p.settle();
        assert.match(panel.querySelector('.openvibe-nv-empty b').textContent, /caught up/, 'Unread on an empty tab: all caught up');
        panel.querySelector('.openvibe-nv-unread').dispatchEvent(new p.ctx.Event('click', { bubbles: true })); await p.settle();
        assert.strictEqual(panel.querySelector('.openvibe-nv-empty b').textContent, 'No agent work yet', 'each tab says what would be there');

        panel.querySelector('[data-act="close"]').dispatchEvent(new p.ctx.Event('click', { bubbles: true }));
        assert.strictEqual(panel.classList.contains('open'), false, 'the sheet\'s × closes it');
        N.destroy();
    }
    {
        // A Network without /unread-by-tab: the tabs work, with no counts.
        const p = page();
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js');
        const N = p.ctx.OpenVibeNotifications;
        N.init({ token: 'jwt', apiBase: API });
        N.createBell(p.document.body);
        N.togglePanel(); await p.settle();
        const counts = [...p.document.querySelectorAll('.openvibe-notif-panel [data-n]')].map((x) => x.textContent);
        assert.deepStrictEqual(counts, ['', '', '', '', '', ''], 'no route, no counts');
        N.destroy();
    }

    // ── The ✦ Action Center (4.31.0): beside the bell, loaded on the first click, five buckets, approve here ──
    {
        const p = page();
        p.run(UI_SRC, 'notification-ui.js', 'https://openvibe.live/shared/notification-ui.js');
        const N = p.ctx.OpenVibeNotifications;
        const at = '2026-09-26T18:00:00.000Z';
        const it = (o) => ({ service: 'actor', id: 'tsk_1', kind: 'agent_task', title: 'Find three cheap flights', summary: 'Read 4 pages', bucket: 'running', state: 'running', agent: 'deepseek-flash',
            cost_usd: 0.004, steps: 6, error: null, created_at: at, updated_at: at, next_run_at: null, href: 'https://openvibe.actor/tasks/tsk_1', actions: ['open', 'cancel'], ...o });
        p.state.actions = {
            buckets: { running: [it()], waiting: [it({ id: 'apr_1', kind: 'approval', title: 'Spend <b>$0.40</b> on a desk hour', bucket: 'waiting', state: 'pending', actions: ['approve', 'decline', 'open'] })], scheduled: [], done: [], failed: [] },
            counts: { running: 1, waiting: 1, scheduled: 0, done: 0, failed: 0 }, sources: { network: 'ok', actor: 'ok', codes: 'timeout', ai: 'ok' }, partial: true, generated_at: at,
        };
        N.init({ token: 'jwt-ac', apiBase: API });
        const mount = p.document.createElement('div');
        p.document.body.appendChild(mount);
        N.createBell(mount);
        const star = mount.querySelector('.openvibe-actions-btn');
        assert.ok(star && star.nextElementSibling && star.nextElementSibling.classList.contains('openvibe-bell'), 'the ✦ sits just before the bell');
        assert.ok(!p.out.scripts.some((s) => /action-center/.test(s)), 'nothing is loaded before the first click');
        star.dispatchEvent(new p.ctx.Event('click', { bubbles: true }));
        await p.settle(20);
        assert.ok(p.out.scripts.includes('https://openvibe.live/shared/action-center.js'), 'loaded from beside notification-ui.js');
        const req = p.out.requests.find((r) => r.url === `${API}/api/v1/me/actions`);
        assert.ok(req, 'it reads the person\'s actions');
        assert.deepStrictEqual([req.headers.authorization, req.credentials], ['Bearer jwt-ac', 'omit'], 'cross-site: the token, never cookies');
        const panel = p.document.querySelector('.ovac');
        assert.ok(panel && panel.classList.contains('open') && panel.getAttribute('aria-modal') === 'true', 'open, and modal so toasts wait');
        assert.strictEqual(star.getAttribute('aria-expanded'), 'true');
        assert.strictEqual(panel.querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'waiting', 'what needs the person comes first');
        assert.deepStrictEqual(['running', 'waiting', 'done'].map((b) => panel.querySelector(`[data-n="${b}"]`).textContent), ['1', '1', '']);
        assert.match(panel.querySelector('.ovac-note').textContent, /Codes did not answer/, 'a source that did not answer is named');
        const row = panel.querySelector('.ovac-item');
        assert.strictEqual(row.querySelector('.ovac-title').textContent, 'Spend <b>$0.40</b> on a desk hour', 'text, never markup');
        row.querySelector('button[data-do="approve"]').dispatchEvent(new p.ctx.Event('click', { bubbles: true }));
        await p.settle(20);
        assert.deepStrictEqual(p.state.decided, ['/api/v1/me/actions/actor/apr_1/approve'], 'approve goes to Network for the owning service');
        panel.querySelector('[data-tab="running"]').dispatchEvent(new p.ctx.Event('click', { bubbles: true }));
        const meta = panel.querySelector('.ovac-item .ovac-meta').textContent;
        assert.ok(/Actor · deepseek-flash/.test(meta) && /\$0\.004/.test(meta) && /6 steps/.test(meta), meta);
        panel.querySelector('[data-act="close"]').dispatchEvent(new p.ctx.Event('click', { bubbles: true }));
        assert.ok(!panel.classList.contains('open') && star.getAttribute('aria-expanded') === 'false', '× closes it');
        // Signed out: says so.
        p.state.actions = null;
        p.ctx.OpenVibeActionCenter.open({ anchor: star, token: () => 'jwt-ac', apiBase: API });
        await p.settle(20);
        assert.match(panel.querySelector('.ovac-empty b').textContent, /Sign in/);
        N.destroy();
    }

    // ── Size: loaded on demand, after sign-in ──────────────────────────────────────────────
    const { brotli } = require('../scripts/size-report');
    const size = (f) => brotli(fs.readFileSync(path.join(ROOT, f)));
    assert.ok(size('notification-live.js') <= 3 * 1024, `notification-live.js is ${(size('notification-live.js') / 1024).toFixed(2)} KB brotli, budget 3 KB`);
    // The Action Center loads on the ✦'s first click only.
    // 8.2 KB (4.238.0, 2026-11-13): its foot link's arrow became a drawn glyph (no text arrows).
    assert.ok(size('action-center.js') <= 8.2 * 1024, `action-center.js is ${(size('action-center.js') / 1024).toFixed(2)} KB brotli, budget 8.2 KB`);
    // 13 → 20 KB on 2026-10-28 (4.27.0, Notifications 2.0: line glyphs, System cards, grouping, layering, priority, the
    // bell's rich list). It loads only after sign-in, when the bell mounts, never on first paint; measured 19.16 KB.
    // 20 → 24 KB on 2026-10-28 (4.30.0, the bell center: tabs with counts, the Unread filter, thumbnails, swipe to read or
    // clear, the phone sheet; quiet hours); measured 22.56 KB.
    // 24 → 24.5 KB on 2026-11-07 (4.137.0): notification-live.js by its content hash (24.04 KB measured).
    // 24.5 → 25.5 KB on 2026-11-09 (4.172.0): service faces and readable agent and watch notices (25.24 KB measured).
    // 25.5 → 25.7 KB on 2026-11-10 (4.187.0): new messages are counted on the bell (25.51 KB measured).
    // 25.7 → 25.75 KB on 2026-11-10 (4.201.0): the one menu's notifications (the count event, the five-row preview
    // with its count, per-view page sizes; 25.72 KB measured). It cannot be trimmed: every line feeds the menu.
    // 25.75 → 25.9 KB on 2026-11-11 (4.211.0): the You tab's three-row preview (is-preview, its rule, Show all).
    // 25.9 → 26.1 KB on 2026-11-12 (4.225.0): inside the menu the list is part of the menu's one scroller (the owner: scrolling
    // in notifications did not work on a phone).
    // 26.1 → 26.5 KB on 2026-11-13 (4.238.0): in the menu, search and Unread are glyphs on the tabs' row and search opens over
    // them (the owner: the full-width search row was "a waste of space"; 26.43 KB measured).
    // 26.5 → 26.8 KB the same day (4.238.0): the menu's foot as two OV buttons and a compact empty state (26.52 KB measured).
    // 27.1 KB (4.238.0, 2026-11-13): the ringing bell (its drawing, the swing and the waves), the drawn arrow on Full inbox,
    // 44 px round buttons with centred glyphs.
    // 28.2 KB (4.248.0, 2026-11-14): the ⋯ menu instead of the X, the buttons a notice brings (rich_content.actions), the
    // social-feed rows (the owner: "no spacing … confusing to have an X … more like social media").
    // 28.7 KB (4.249.0): the Unread toggle that says what it does and one-field search (the owner, 11-14).
    // 31 KB (4.260.0, 2026-11-15): icons on the tabs, the slim bar pinned under them (Clear all, Inbox) instead of the foot,
    // pages that load themselves as the end comes near, lighter rows and capped chips (the owner: "more minimalist … more
    // icons … make those fixed on top … auto-load more as you scroll"; 30.52 KB measured).
    // 32.8 KB (4.274.0, 2026-11-15): the earlier ones past the unread (the owner's phone: "not loading"); budgets grow for a feature.
    // Before: 32 KB (4.261.0): Unread a disk, an arrow at each end of the tabs, the count on the line under a notice.
    // 35 KB (4.284.0, 2026-11-16): the search as a field of its own, Unread in words, and Edit (pick, mark read, delete,
    // delete all; the owner: "people want to completely delete their notifications … all three"). Measured 34.71.
    // 35.6 KB (4.289.0, 2026-11-16): repeats fold only when they come close together (the owner: "only consolidate if he
    // goes live within like the same minute"); measured 35.24; budgets grow for a feature.
    // 36.4 KB (4.304.0, 2026-11-17): a day's header goes with its last row, and Clear all folds the unread away (the
    // owner's phone: "These dates don't clear when you swipe everything away"); measured 35.96; budgets grow for a fix.
    // 37.6 KB (4.317.0, 2026-11-18): Unread on the slim bar, an operator alert's severity in its meta line, the AI label
    // (the owner's phone: "make a bit more compact", "update improve"); measured 37.18; budgets grow for a feature.
    // 37.9 KB (4.419.0, 2026-12-12): the menu's list on the menu's own colour, the swipe hint only for a finger (the owner's
    // desktop shot of Alerts: "bad sizing and padding etc weird card outline"); measured 37.73; budgets grow for a fix.
    // 38.5 KB (4.419.0, 2026-12-12, measured 38.44): "Read all" on a phone, so the Alerts bar fits 390 px.
    // 38.4 KB (4.419.0, 2026-12-12, later): the network's sound set and a made chime where it cannot load (Codex's
    // capture: GET /assets/sounds/notification.mp3 404 on Actor and Chat); measured 38.32; budgets grow for a fix.
    assert.ok(size('notification-ui.js') <= 38.5 * 1024, `notification-ui.js is ${(size('notification-ui.js') / 1024).toFixed(2)} KB brotli, budget 38.5 KB`);

    console.log('notification live: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
