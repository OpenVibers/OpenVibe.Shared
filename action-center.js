// ═══════════════════════════════════════════════════════════════
// OpenVibe — the Action Center (✦), every agent task in one place (plan 2026-10-28 §3.10; Shared 4.31.0)
//
// notification-ui.js draws the ✦ beside the bell and loads this file, from beside itself, on the first click.
//   OpenVibeActionCenter.toggle({ anchor, token: () => jwt, apiBase })   · open(opts) · close() · isOpen()
//   OpenVibeActionCenter.mount(container, { token, apiBase, buckets, onCounts })  → { refresh(), destroy() }
//       the Dock's Agent tab (dock.js): the items of some buckets in a container of the Dock's, waiting first, the
//       same rows and the same approve and decline, re-read every 15 s while something runs.
//
// Reads  GET  <apiBase>/api/v1/me/actions                     network.me-actions-result@1 (Bearer, or the cookie on
//                                                             openvibe.network itself)
// Writes POST <apiBase>/api/v1/me/actions/:service/:id/approve|decline
//
// Five tabs, in Actor's stage order (plan 61): Waiting for you (approve or decline here), Running (live: re-read every
// 15 s while open and something runs), Failed (why, and open it to try again), Scheduled, Done (a receipt: cost, steps,
// the page). It opens on the first of them with something in it. A service that did
// not answer is named under the tabs; the rest still show. Desktop: a 420 px popover under the bar. Phones: a full-height
// sheet with a handle (drag down, ×, or a tap outside closes it). Opaque, on the theme's raised surface, and while it is
// open toasts wait (aria-modal: notification-ui.js holds them).
// ═══════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    const CSS_REV = { 'action-center.css': '931c7da14511' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    if (typeof document === 'undefined' || root.OpenVibeActionCenter) return;

    // Plan 61: Actor's stage order (OpenVibe.Actor server/actions/items.js STAGE_ORDER), as the Dock's one list reads.
    const BUCKETS = [['waiting', 'Waiting for you'], ['running', 'Running'], ['failed', 'Failed'], ['scheduled', 'Scheduled'], ['done', 'Done today']];
    const SHORT = { running: 'Running', waiting: 'Waiting', scheduled: 'Scheduled', done: 'Done today', failed: 'Failed' };
    const EMPTY = {
        running: ['Nothing running', 'When an agent is working for you, its steps show here as they happen.'],
        waiting: ['Nothing needs you', 'When an agent asks before it spends, sends or deletes, you approve it here.'],
        scheduled: ['Nothing scheduled', 'Agents you set to run later, like a morning brief, show here.'],
        done: ['Nothing finished yet', 'Finished work shows here with what it cost and where it is.'],
        failed: ['Nothing failed', 'If a task fails, it shows here with why, so you can try again.'],
    };
    const SERVICE = { actor: 'Actor', codes: 'Codes', ai: 'AI', network: 'Network', run: 'Run' };
    /** The counts a person can check (AL12): a badge is the length of the list under it, never a number counted apart. */
    const countsOf = (doc) => Object.fromEntries(BUCKETS.map(([id]) => [id, doc && doc.buckets && Array.isArray(doc.buckets[id]) ? doc.buckets[id].length : 0]));
    const missingOf = (doc) => Object.entries((doc && doc.sources) || {}).filter(([, s]) => s === 'timeout' || s === 'unavailable').map(([k]) => k);
    const REFRESH_MS = 15000;
    const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
    const G = {
        spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.4 15.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
        code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13"/>',
        ai: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
        key: '<circle cx="8.2" cy="14.8" r="4"/><path d="M11.1 12l8.2-8.2M16.4 6.7l2.3 2.3M14.2 8.9l1.8 1.8"/>',
        desk: '<rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M9 19.5h6M12 15.5v4"/>',
        refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
        close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
        open: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5H10"/>',
    };
    const KIND_GLYPH = { agent_task: 'spark', code_task: 'code', ai_run: 'ai', approval: 'key', desk_session: 'desk' };
    const TONE = { running: 'var(--accent, #3b82f6)', waiting: 'var(--warning, #f5a524)', scheduled: 'var(--text-secondary, #a0a0ab)', done: 'var(--success, #30a46c)', failed: 'var(--live-red, #e5484d)' };

    let el = null, opts = null, data = null, tab = null, timer = null, loading = false, clearing = false, seq = 0;
    // The tab is settled once the person picks one, or once a whole answer picked it: an error or a partial answer (a
    // service that did not answer) never makes "nothing there" the final pick (plan 61).
    let settled = false;
    // The decisions in flight, by service and id. A repaint swaps a row for a new node; the key, not the node, says a
    // request is already out, so a click on the new row cannot send a second one. The popover and each mount own one.
    const pendingHere = new Set();
    const actionKey = (service, id) => `${service}\n${id}`;
    const rowFor = (list, service, id) => [...list.querySelectorAll('.ovac-item')].find((r) => r.dataset.service === service && r.dataset.id === id) || null;
    // What a repaint keeps: which repeats are open and which control has focus. A row is known by service and id (two
    // services may share an id); a control inside it by what it is: the repeats summary, an action, one dated receipt
    // or the title. The new nodes get the old state back, so a refresh neither closes a list nor drops the focus.
    const rowKey = (row) => actionKey(row.dataset.service, row.dataset.id);
    const controlKey = (n) => n.tagName === 'SUMMARY' ? 'summary' : n.dataset.do ? `do\n${n.dataset.do}` : n.dataset.receipt != null ? `receipt\n${n.dataset.receipt}` : n.classList.contains('ovac-title') ? 'title' : null;
    function keepState(list) {
        const opened = new Set([...list.querySelectorAll('.ovac-repeats[open]')].map((d) => rowKey(d.closest('.ovac-item'))));
        const f = document.activeElement, from = f && f !== list && list.contains(f) ? f.closest('.ovac-item') : null;
        const fromKey = from && rowKey(from), what = from && controlKey(f);
        return () => {
            for (const row of list.querySelectorAll('.ovac-item')) {
                const key = rowKey(row);
                if (opened.has(key)) row.querySelector('.ovac-repeats')?.setAttribute('open', '');
                if (what && key === fromKey) [...row.querySelectorAll('summary, [data-do], [data-receipt], .ovac-title')].find((n) => controlKey(n) === what)?.focus();
            }
        };
    }
    /** A site's Dock passes no scopes (full behaviour); the extension passes its read-only set. */
    const canDecide = (o = opts) => !Array.isArray(o && o.scopes) || o.scopes.includes('actions.decide');

    function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    const isPhone = () => { try { return root.matchMedia('(max-width: 640px)').matches; } catch { return false; } };
    async function apiWith(o, path, init = {}) {
        const base = String((o && o.apiBase) || 'https://openvibe.network').replace(/\/+$/, '');
        let cross = true; try { cross = new URL(base).origin !== root.location.origin; } catch { /* */ }
        const headers = { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) };
        const t = o && (typeof o.token === 'function' ? await o.token() : o.token);
        if (t) headers.authorization = `Bearer ${t}`;
        const r = await ovFetch(base + path, { ...init, headers, credentials: cross ? 'omit' : 'include' });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) { const e = new Error(body.detail || body.title || `HTTP ${r.status}`); e.status = r.status; throw e; }
        return body;
    }
    const api = (path, init) => apiWith(opts, path, init);
    function ago(iso) {
        const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return '';
        const s = (Date.now() - t) / 1000;
        if (s < 0) { const m = -s / 60; return m < 60 ? `in ${Math.max(1, Math.round(m))} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} d`; }
        if (s < 45) return 'just now';
        if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min ago`;
        if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
        return `${Math.floor(s / 86400)} d ago`;
    }
    const money = (v) => (typeof v === 'number' && v > 0 ? (v < 0.01 ? `$${v.toFixed(4).replace(/0+$/, '')}` : `$${v.toFixed(2)}`) : null);

    function styles() { cssLink('ovac-styles', 'action-center.css', CSS_REV['action-center.css']); }

    function build() {
        styles();
        el = document.createElement('div');
        el.className = 'ovac';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Agents');
        el.hidden = true;
        el.innerHTML = `
            <div class="ovac-head"><h3>${svg(G.spark)}Agents</h3>
                <div class="ovac-acts"><button type="button" data-act="clear" hidden>Clear</button><button type="button" data-act="refresh" title="Refresh" aria-label="Refresh">${svg(G.refresh)}</button><button type="button" data-act="close" title="Close" aria-label="Close">${svg(G.close)}</button></div></div>
            <div class="ovac-tabs" role="tablist" aria-label="Agents">${BUCKETS.map(([id]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="false" tabindex="-1">${SHORT[id]}<span class="n" data-n="${id}"></span></button>`).join('')}</div>
            <div class="ovac-note" hidden></div>
            <div class="ovac-list" role="tabpanel" aria-live="polite"></div>
            <div class="ovac-foot"><span data-role="when"></span><a href="https://openvibe.actor/">Give an agent a task<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14" style="margin-left:5px;vertical-align:-2px"><path d="M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3"/></svg></a></div>`;
        document.body.appendChild(el);
        const tabs = [...el.querySelectorAll('[role="tab"]')];
        const pick = (b, focus) => { settled = true; setTab(b.dataset.tab); if (focus) b.focus(); };
        tabs.forEach((b) => b.addEventListener('click', () => pick(b)));
        el.querySelector('.ovac-tabs').addEventListener('keydown', (e) => {
            const i = tabs.indexOf(document.activeElement); if (i < 0) return;
            const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
            if (j >= 0) { e.preventDefault(); pick(tabs[j], true); }
        });
        el.querySelector('[data-act="refresh"]').addEventListener('click', () => load());
        el.querySelector('[data-act="clear"]').addEventListener('click', async (event) => {
            if (clearing) return;
            const button = event.currentTarget; button.disabled = true;
            clearing = true;
            const my = ++seq;
            clearTimeout(timer);
            try {
                const doc = await api('/api/v1/me/actions/clear', { method: 'POST', body: '{}' });
                if (my !== seq) return;
                data = doc; paint();
            }
            catch { button.textContent = 'Try clear again'; }
            finally { clearing = false; button.disabled = false; schedule(); }
        });
        el.querySelector('[data-act="close"]').addEventListener('click', () => close());
        el.querySelector('.ovac-list').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-do]'); if (!b) return;
            decide(b.closest('.ovac-item'), b.dataset.do, b);
        });
        document.addEventListener('click', (e) => { if (isOpen() && !el.contains(e.target) && !(opts && opts.anchor && opts.anchor.contains(e.target))) close(); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(); });
        // Phones: the sheet's head drags down to close.
        const head = el.querySelector('.ovac-head');
        let y0 = null, dy = 0;
        head.addEventListener('pointerdown', (e) => { if (!isPhone() || e.pointerType === 'mouse' || e.target.closest('button')) return; y0 = e.clientY; dy = 0; el.style.transition = 'none'; });
        head.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); el.style.transform = `translateY(${dy}px)`; });
        const end = () => { if (y0 == null) return; y0 = null; el.style.transition = 'transform .2s ease'; if (dy > 110) close(); else el.style.transform = ''; setTimeout(() => { el.style.transition = ''; }, 220); };
        head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
        if (root.OpenVibePanels) { try { root.OpenVibePanels.register({ el, openClass: 'open', id: 'action-center', close: () => close() }); } catch { /* */ } }
    }

    function setTab(id) {
        tab = id;
        el.querySelectorAll('[role="tab"]').forEach((b) => { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
        el.querySelector('.ovac-list').setAttribute('aria-label', (BUCKETS.find(([b]) => b === id) || ['', ''])[1]);
        paint();
    }

    function itemHTML(it, o = opts, pending = pendingHere) {
        const tone = TONE[it.bucket] || TONE.running;
        const meta = [
            `<span class="ovac-state">${esc(it.bucket === 'waiting' ? 'Needs you' : SHORT[it.bucket] || it.state)}</span>`,
            `<span>${esc([SERVICE[it.service] || it.service, it.agent].filter(Boolean).join(' · '))}</span>`,
            money(it.cost_usd) ? `<span class="ovac-cost">${money(it.cost_usd)}</span>` : '',
            typeof it.steps === 'number' && it.steps > 0 ? `<span>${it.steps} step${it.steps === 1 ? '' : 's'}</span>` : '',
            `<span>${esc(it.bucket === 'scheduled' && it.next_run_at ? `runs ${ago(it.next_run_at)}` : ago(it.updated_at))}</span>`,
        ].join('');
        const decides = canDecide(o) && it.bucket === 'waiting' && it.actions.includes('approve');
        const btns = decides
            ? `<div class="ovac-btns"><button type="button" class="primary" data-do="approve">Approve</button><button type="button" data-do="decline">Decline</button><a href="${esc(it.href)}">${svg(G.open)}Details</a></div>`
            : canDecide(o) && it.bucket === 'failed' && it.actions.includes('retry') ? `<div class="ovac-btns"><button type="button" data-do="retry">${svg(G.refresh)}Try again</button></div>` : '';
        const busy = pending.has(actionKey(it.service, it.id));
        const shown = busy ? btns.replace(/<button type="button"/g, '<button type="button" disabled aria-busy="true"') : btns;
        // A failure says why in run_error (Network), else error, else the summary an older Network or a service gave.
        const text = it.bucket === 'failed' ? (it.run_error && it.run_error.words) || it.error || it.summary : it.summary;
        const repeats = it.failure_count > 1 ? `<details class="ovac-repeats"><summary>${it.failure_count} times · last ${esc(ago(it.updated_at))}</summary><ul>${(it.failures || []).map((f) => `<li><a href="${esc(f.href)}" data-receipt="${esc(f.id || f.href || '')}">${esc(ago(f.at))}</a></li>`).join('')}</ul></details>` : '';
        return `<article class="ovac-item" data-bucket="${esc(it.bucket)}" data-service="${esc(it.service)}" data-id="${esc(it.id)}" style="--ovac-tone:${tone}">
            <span class="ovac-glyph">${svg(G[KIND_GLYPH[it.kind]] || G.spark)}</span>
            <div class="ovac-body"><a class="ovac-title" href="${esc(it.href)}">${esc(it.title)}</a>${text ? `<p class="ovac-sum">${esc(text)}</p>` : ''}
            <div class="ovac-meta">${meta}</div>${repeats}${shown}</div></article>`;
    }

    function paint() {
        if (!el) return;
        const list = el.querySelector('.ovac-list');
        const restore = keepState(list);
        const note = el.querySelector('.ovac-note');
        if (!data) { list.innerHTML = '<div class="ovac-wait"><span></span></div>'; note.hidden = true; return; }
        if (data.error) {
            list.innerHTML = `<div class="ovac-empty">${svg(G.spark)}<b>${data.error.status === 401 ? 'Sign in to see your agents' : 'Could not load your agents'}</b>${data.error.status === 401 ? '' : 'Check your connection and try again.'}</div>`;
            note.hidden = true;
            return;
        }
        const counts = countsOf(data);
        el.querySelector('[data-act="clear"]').hidden = !(canDecide(opts) && tab === 'failed' && counts.failed);
        for (const [id] of BUCKETS) {
            const n = counts[id] || 0;
            const span = el.querySelector(`[data-n="${id}"]`);
            span.textContent = n ? (n > 99 ? '99+' : String(n)) : '';
            span.parentNode.setAttribute('aria-label', n ? `${SHORT[id]}, ${n}` : SHORT[id]);
        }
        const missing = missingOf(data).map((k) => SERVICE[k] || k);
        note.hidden = !missing.length;
        note.textContent = missing.length ? `${missing.join(' and ')} did not answer, so some items may be missing. Refresh to try again.` : '';
        const items = data.buckets[tab] || [];
        if (!items.length) {
            const [t, s] = EMPTY[tab] || EMPTY.running;
            list.innerHTML = `<div class="ovac-empty">${svg(G.spark)}<b>${esc(t)}</b>${esc(s)}</div>`;
        } else list.innerHTML = items.map((it) => itemHTML(it)).join('');
        restore();
        const when = el.querySelector('[data-role="when"]');
        when.textContent = data.generated_at ? `Updated ${ago(data.generated_at)}` : '';
    }

    async function load({ quiet = false } = {}) {
        if (loading || clearing) return;
        loading = true;
        const my = ++seq;
        const btn = el && el.querySelector('[data-act="refresh"]');
        if (btn) btn.classList.add('spin');
        if (!quiet && !data) paint();
        try {
            const doc = await api('/api/v1/me/actions');
            if (my !== seq) return;
            data = doc;
            // First open: the first tab, in stage order, with something in it. Picked again on the next answer while the
            // person has not picked one and no whole answer has come yet.
            if (!settled) {
                tab = (BUCKETS.find(([b]) => (countsOf(doc)[b] || 0) > 0) || ['running'])[0];
                settled = !doc.partial && !missingOf(doc).length;
            }
            setTab(tab);
        } catch (e) {
            if (my !== seq) return;
            data = { error: e };
            if (!tab) setTab('running'); else paint();
        } finally {
            loading = false;
            if (btn) btn.classList.remove('spin');
            schedule();
        }
    }
    function schedule() {
        clearTimeout(timer);
        if (!clearing && isOpen() && data && !data.error) timer = setTimeout(() => load({ quiet: true }), REFRESH_MS);
    }

    async function decide(item, what, btn, call = api, reload = () => load({ quiet: true }), pending = pendingHere, list = el && el.querySelector('.ovac-list')) {
        if (!item || !['approve', 'decline', 'retry'].includes(what)) return;
        const { service, id } = item.dataset;
        const key = actionKey(service, id);
        if (pending.has(key)) return;
        pending.add(key);
        item.querySelectorAll('.ovac-btns button').forEach((b) => { b.disabled = true; });
        const old = item.querySelector('.ovac-err'); if (old) old.remove();
        let failed = null;
        try {
            await call(`/api/v1/me/actions/${encodeURIComponent(service)}/${encodeURIComponent(id)}/${what}`, { method: 'POST', body: '{}' });
        } catch (e) { failed = e; } finally { pending.delete(key); }
        // The answer lands on the row on screen now, which a repaint may have put in place of the one clicked.
        const row = item.isConnected || !list ? item : rowFor(list, service, id);
        if (!failed) {
            const done = row === item ? btn : row && row.querySelector(`[data-do="${what}"]`);
            if (done) done.textContent = what === 'retry' ? 'Trying again' : what === 'approve' ? 'Approved' : 'Declined';
            setTimeout(reload, 600);
        } else if (row) {
            row.querySelectorAll('.ovac-btns button').forEach((b) => { b.disabled = false; b.removeAttribute('aria-busy'); });
            row.querySelector('.ovac-body').insertAdjacentHTML('beforeend', `<p class="ovac-err" role="alert">${esc(failed.message || 'That did not work. Try again.')}</p>`);
        }
    }

    function isOpen() { return !!(el && el.classList.contains('open')); }
    function open(o) {
        opts = { ...(opts || {}), ...(o || {}) };
        if (!el) build();
        if (root.OpenVibePanels) { try { root.OpenVibePanels.closeAll(el); } catch { /* */ } }
        let bottom = 56;
        try {
            const bar = opts.anchor && opts.anchor.closest && opts.anchor.closest('nav, header, .navbar');
            bottom = (bar || opts.anchor || null) ? (bar || opts.anchor).getBoundingClientRect().bottom : 56;
        } catch { /* no layout: under a 56 px bar */ }
        el.style.setProperty('--ovac-top', `${Math.max(8, Math.round(bottom) + 6)}px`);
        el.hidden = false;
        el.setAttribute('aria-modal', 'true');
        el.classList.add('open');
        el.style.transform = '';
        document.documentElement.classList.toggle('ovac-sheet-open', isPhone());
        if (opts.anchor) { opts.anchor.setAttribute('aria-expanded', 'true'); opts.anchor.classList.add('open'); }
        load();
        setTimeout(() => { try { el.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true }); } catch { /* */ } }, 0);
    }
    function close() {
        if (!el) return;
        const inside = el.contains(document.activeElement);
        el.classList.remove('open');
        el.removeAttribute('aria-modal');
        el.hidden = true;
        el.style.transform = '';
        clearTimeout(timer);
        document.documentElement.classList.remove('ovac-sheet-open');
        if (opts && opts.anchor) { opts.anchor.setAttribute('aria-expanded', 'false'); opts.anchor.classList.remove('open'); if (inside) { try { opts.anchor.focus({ preventScroll: true }); } catch { /* */ } } }
    }
    function toggle(o) { if (isOpen()) close(); else open(o); }

    /**
     * A list of some buckets in someone else's container (the Dock's Agent tab): waiting first, then running, each
     * bucket under a small heading when there is more than one. Its own data, timer and errors; the popover's are
     * untouched. onCounts(counts) hears every answer, so the Dock's tab and pill can follow it.
     */
    function mount(container, o = {}) {
        styles();
        const mo = { ...o };
        const want = Array.isArray(mo.buckets) && mo.buckets.length ? mo.buckets.filter((b) => SHORT[b]) : ['waiting', 'running'];
        const call = (path, init) => apiWith(mo, path, init);
        let doc = null, t = 0, gone = false, busy = false;
        const pending = new Set();
        container.classList.add('ovac-mounted');
        container.innerHTML = '<div class="ovac-list" aria-live="polite"><div class="ovac-wait"><span></span></div></div>';
        const list = container.firstChild;
        const draw = () => {
            if (gone) return;
            if (doc && doc.error) {
                list.innerHTML = `<div class="ovac-empty">${svg(G.spark)}<b>${doc.error.status === 401 ? 'Sign in to see your agents' : 'Could not load your agents'}</b>${doc.error.status === 401 ? '' : 'Check your connection and try again.'}</div>`;
                return;
            }
            if (!doc) return;
            const groups = want.map((b) => [b, (doc.buckets && doc.buckets[b]) || []]).filter(([, items]) => items.length);
            if (!groups.length) {
                const [h, p] = mo.empty || ['Nothing is running', 'When an agent works for you, it shows here with its steps, and anything it asks you shows first.'];
                list.innerHTML = `<div class="ovac-empty">${svg(G.spark)}<b>${esc(h)}</b>${esc(p)}</div>`;
                return;
            }
            const restore = keepState(list);
            list.innerHTML = groups.map(([b, items]) => (groups.length > 1 ? `<h4 class="ovac-group" data-bucket="${b}">${esc(b === 'waiting' ? 'Needs you' : SHORT[b])}<span>${items.length}</span></h4>` : '')
                + items.map((it) => itemHTML(it, mo, pending)).join('')).join('');
            restore();
        };
        const refresh = async () => {
            if (gone || busy) return;
            busy = true; clearTimeout(t);
            try { doc = await call('/api/v1/me/actions'); } catch (e) { doc = { error: e }; }
            busy = false;
            if (gone) return;
            draw();
            if (doc && !doc.error && typeof mo.onCounts === 'function') { try { mo.onCounts(countsOf(doc)); } catch { /* */ } }
            if (doc && !doc.error) t = setTimeout(refresh, REFRESH_MS);
        };
        list.addEventListener('click', (e) => {
            const b = e.target.closest('button[data-do]'); if (!b) return;
            decide(b.closest('.ovac-item'), b.dataset.do, b, call, refresh, pending, list);
        });
        refresh();
        return { refresh, destroy() { gone = true; clearTimeout(t); container.classList.remove('ovac-mounted'); container.innerHTML = ''; } };
    }

    root.OpenVibeActionCenter = { open, close, toggle, isOpen, mount, _state: () => ({ data, tab }) };
})(typeof window !== 'undefined' ? window : globalThis);
