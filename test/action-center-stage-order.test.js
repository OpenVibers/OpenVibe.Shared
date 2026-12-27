'use strict';
/**
 * Plan 61, one queue for work that needs you: the merged Action Center feed (Network GET /api/v1/me/actions, Actor,
 * Codes and AI together) reads in Actor's stage order everywhere it is one list: what waits on you, then what runs,
 * then what failed or was stopped, then what is coming up, then what is done. The Dock's Agents list (dock-runs.js,
 * "All") and the ✦ popover's tabs (action-center.js) both follow it, and the popover opens on the first stage with
 * something in it. The real files run against a stubbed Network answer.
 *   node test/action-center-stage-order.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const linkedom = require('linkedom');

const ROOT = path.join(__dirname, '..');
const STAGE_ORDER = ['waiting', 'running', 'failed', 'scheduled', 'done'];
const at = (h) => new Date(Date.parse('2026-12-23T12:00:00Z') - h * 3600_000).toISOString();
let n = 0;
const item = (service, bucket, hoursAgo, extra = {}) => ({
    service, id: `${service}_${++n}`, kind: service === 'codes' ? 'code_task' : service === 'ai' ? 'ai_run' : 'agent_task',
    title: `${service} ${bucket} ${n}`, summary: null, bucket, state: bucket, agent: null, cost_usd: null, steps: null,
    error: null, created_at: at(hoursAgo + 1), updated_at: at(hoursAgo), next_run_at: null,
    href: `https://openvibe.${service === 'ai' ? 'ai' : service}/x/${n}`, actions: ['open'], ...extra,
});
const emptyBuckets = () => Object.fromEntries(STAGE_ORDER.map((b) => [b, []]));
const docOf = (buckets) => ({
    buckets: { ...emptyBuckets(), ...buckets },
    counts: Object.fromEntries(STAGE_ORDER.map((b) => [b, (buckets[b] || []).length])),
    sources: { network: 'ok', actor: 'ok', codes: 'ok', ai: 'ok' }, partial: false, generated_at: at(0),
});

function sandbox() {
    const { window: lw, document } = linkedom.parseHTML('<!doctype html><html><head></head><body></body></html>');
    const ctx = {
        document, console, URL, JSON, Promise, Math, Date, Map, Set,
        Event: lw.Event, CustomEvent: lw.CustomEvent,
        location: { href: 'https://openvibe.live/', origin: 'https://openvibe.live' }, navigator: {},
        setTimeout: () => 0, clearTimeout: () => {},
    };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    return { ctx, document };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

(async () => {
    // ── the Dock's one list ─────────────────────────────────────────────────────
    {
        const { ctx, document } = sandbox();
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'dock-runs.js'), 'utf8'), ctx, { filename: 'dock-runs.js' });
        // Network's answer: each bucket newest first across the services, as server/actions/index.js sorts it. The done
        // and scheduled items are newer than the failed ones, so a time order would put them above.
        const doc = docOf({
            waiting: [item('actor', 'waiting', 30, { kind: 'approval', actions: ['approve', 'decline', 'open'] }), item('network', 'waiting', 50, { kind: 'approval' })],
            running: [item('codes', 'running', 2), item('ai', 'running', 40)],
            failed: [item('ai', 'failed', 60), item('codes', 'failed', 70)],
            scheduled: [item('actor', 'scheduled', 1, { next_run_at: at(-3) })],
            done: [item('codes', 'done', 0.5), item('ai', 'done', 1), item('actor', 'done', 3)],
        });
        const asked = [];
        const panel = document.createElement('div');
        document.body.appendChild(panel);
        ctx.OpenVibeDockRuns.mount(panel, {
            call: async (p) => { asked.push(p); return p === '/api/v1/me/actions' ? doc : { listings: [] }; },
            state: () => ({}), save: () => {}, active: () => true, actorBase: 'https://openvibe.actor',
        });
        await settle();
        assert.ok(asked.includes('/api/v1/me/actions'), 'the Dock reads the merged feed');
        const rows = [...panel.querySelectorAll('li.ovdk-run')];
        assert.strictEqual(rows.length, 10, 'every item of every service is listed');
        const stages = rows.map((r) => r.dataset.bucket);
        assert.deepStrictEqual([...new Set(stages)], STAGE_ORDER, 'waiting, running, failed, scheduled, done');
        assert.deepStrictEqual(stages, [...stages].sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b)), 'no stage comes back later');
        const titles = rows.map((r) => r.querySelector('b').textContent);
        const want = STAGE_ORDER.flatMap((b) => doc.buckets[b].map((it) => it.title));
        assert.deepStrictEqual(titles, want, 'inside a stage, Network\'s newest-first order across Actor, Codes and AI is kept');
        const filters = [...panel.querySelectorAll('.ovdk-run-filters button')].map((b) => b.textContent);
        assert.deepStrictEqual(filters, ['All', 'Waiting', 'Running', 'Failed', 'Scheduled', 'Done today'], 'the filters read in the same order');
    }

    // ── the ✦ popover's tabs, and the tab it opens on ──────────────────────────
    {
        const { ctx, document } = sandbox();
        // Nothing waits or runs: something failed, and an agent runs later. The failure is the one to see first.
        const doc = docOf({
            failed: [item('codes', 'failed', 48)],
            scheduled: [item('actor', 'scheduled', 1, { next_run_at: at(-2) })],
            done: [item('ai', 'done', 0.2)],
        });
        ctx.fetch = async () => ({ ok: true, status: 200, json: async () => doc });
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'action-center.js'), 'utf8'), ctx, { filename: 'action-center.js' });
        ctx.OpenVibeActionCenter.open({ token: 't', apiBase: 'https://openvibe.network' });
        await settle();
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        assert.deepStrictEqual(tabs.map((t) => t.dataset.tab), STAGE_ORDER, 'the tabs read in stage order');
        assert.deepStrictEqual(tabs.filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.dataset.tab), ['failed'], 'it opens on what failed, before what is scheduled or done');
        const shown = [...document.querySelectorAll('.ovac-list .ovac-item')];
        assert.deepStrictEqual(shown.map((el) => el.dataset.service), ['codes'], 'and lists the failed Codes task');
    }

    // ── an answer that failed or came back partial does not choose the tab ─────
    // The first open while Network answers 503 (or the person is signed out) shows the error; the next answer, from the
    // refresh button, must still open on the first stage with something in it, not on the Running the error left.
    const popover = (answers) => {
        const { ctx, document } = sandbox();
        ctx.fetch = async () => { const a = answers.shift(); return { ok: a.status === 200, status: a.status, json: async () => a.body }; };
        vm.runInContext(fs.readFileSync(path.join(ROOT, 'action-center.js'), 'utf8'), ctx, { filename: 'action-center.js' });
        const selected = () => [...document.querySelectorAll('[role="tab"]')].filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.dataset.tab);
        const refresh = async () => { document.querySelector('[data-act="refresh"]').dispatchEvent(new ctx.Event('click')); await settle(); };
        return { ctx, document, selected, refresh };
    };
    {
        const p = popover([
            { status: 503, body: { title: 'Service unavailable' } },
            { status: 200, body: docOf({ failed: [item('codes', 'failed', 5)], done: [item('ai', 'done', 1)] }) },
        ]);
        p.ctx.OpenVibeActionCenter.open({ token: 't', apiBase: 'https://openvibe.network' });
        await settle();
        assert.match(p.document.querySelector('.ovac-list').textContent, /Could not load your agents/, 'the 503 is said');
        await p.refresh();
        assert.deepStrictEqual(p.selected(), ['failed'], 'after a 503, the next answer opens on what failed, not on an empty Running');
    }
    {
        // Actor timed out, so its wait is missing: the pick from that answer is not final. When Actor answers, what
        // waits on the person is shown first. A tab the person picked is kept.
        const partial = docOf({ done: [item('ai', 'done', 1)] });
        partial.sources.actor = 'timeout'; partial.partial = true;
        const full = docOf({ waiting: [item('actor', 'waiting', 2, { kind: 'approval' })], done: [item('ai', 'done', 1)] });
        const p = popover([{ status: 200, body: partial }, { status: 200, body: full }, { status: 200, body: full }]);
        p.ctx.OpenVibeActionCenter.open({ token: 't', apiBase: 'https://openvibe.network' });
        await settle();
        assert.deepStrictEqual(p.selected(), ['done'], 'from the partial answer: the first stage it has');
        await p.refresh();
        assert.deepStrictEqual(p.selected(), ['waiting'], 'when Actor answers, its wait comes first');
        p.document.querySelector('[role="tab"][data-tab="done"]').dispatchEvent(new p.ctx.Event('click'));
        await p.refresh();
        assert.deepStrictEqual(p.selected(), ['done'], 'a tab the person picked stays picked');
    }
    {
        // The person picks a tab while the first answer is an error: their pick is kept when the feed answers.
        const p = popover([
            { status: 401, body: { title: 'sign in' } },
            { status: 200, body: docOf({ waiting: [item('actor', 'waiting', 2, { kind: 'approval' })] }) },
        ]);
        p.ctx.OpenVibeActionCenter.open({ token: 't', apiBase: 'https://openvibe.network' });
        await settle();
        p.document.querySelector('[role="tab"][data-tab="scheduled"]').dispatchEvent(new p.ctx.Event('click'));
        await p.refresh();
        assert.deepStrictEqual(p.selected(), ['scheduled'], 'the person\'s pick during an error is kept');
    }

    console.log('action-center-stage-order: ok');
})().catch((err) => { console.error(err); process.exit(1); });
