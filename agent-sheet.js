// ═══════════════════════════════════════════════════════════════
// OpenVibe — an agent's sheet (openvibe-shared 4.211.0; Opus, 2026-11-11)
//
// One window (ov-window.js: a panel beside what opened it on a computer, a sheet on a phone) that says everything about
// one agent: who it is and its state, what it is doing now, what it asks you, the work it did, when it runs, what it
// remembers (Edit, Forget), what it may always do (Access, Take back) and its computer. The data is the agent's sheet (Contracts actor.agent-sheet@1 / codes.agent-sheet@1),
// read through Network's same-origin relay with the person's token:
//   OVAgentSheet.open({ kind: 'actor' | 'codes', id, name, token, frameBase, base, from, openHref })  → { close() }
// The parts are tabs (a segmented row; arrow keys move between them); a part with nothing in it says so in its own
// words (asks_empty) rather than disappearing. While it reads, the window shows the mark's wait; a failed read says so
// with Retry. Everything an agent or a person wrote is set as text, never markup.
// ═══════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;
    // END network origin policy
    const CSS_REV = { 'agent-sheet.css': '8ca8e666ae41' };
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

    if (typeof document === 'undefined' || root.OVAgentSheet) return;


    function styles(d) { cssLink('ovas-css', 'agent-sheet.css', CSS_REV['agent-sheet.css'], d); }
    const money = (n) => (Number(n) > 0 ? `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Number(n) < 0.1 ? 4 : 2 })}` : '$0');
    function when(iso) {
        const t = Date.parse(iso || '');
        if (!Number.isFinite(t)) return '';
        const s = (t - Date.now()) / 1000;
        const a = Math.abs(s);
        const unit = a < 3600 ? [Math.max(1, Math.round(a / 60)), 'min'] : a < 86400 ? [Math.round(a / 3600), 'h'] : [Math.round(a / 86400), a < 172800 ? 'day' : 'days'];
        if (a < 60) return s > 0 ? 'in a moment' : 'just now';
        return s > 0 ? `in ${unit[0]} ${unit[1]}` : `${unit[0]} ${unit[1]} ago`;
    }
    const tone = (state) => (/^(done|succeeded|ok|passed|completed)$/i.test(state) ? 'is-ok' : /^(failed|error|refused|stopped)$/i.test(state) ? 'is-bad' : /^(running|working|started)$/i.test(state) ? 'is-run' : '');
    const STATE_WORD = { working: 'Working', idle: 'Resting', paused: 'Paused', ready: 'Ready' };

    function open(opts = {}) {
        const W = root.OVWindow;
        if (!W) throw new Error('ov-window.js is not loaded');
        const d = document;
        styles(d);
        const h = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
        const kind = opts.kind === 'codes' ? 'codes' : 'actor';
        const frameBase = String(opts.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const aid = encodeURIComponent(String(opts.id || ''));
        // Through Network's relay on a site; `base` reaches the service itself (its own site, or a test).
        const direct = opts.base ? String(opts.base).replace(/\/+$/, '') : '';
        const url = direct ? (kind === 'codes' ? `${direct}/api/v1/me/agents/${aid}/sheet` : `${direct}/api/v1/me/agents/${aid}?view=sheet`)
            : `${frameBase}/${kind === 'codes' ? 'codes-agents' : 'agents'}/${aid}/sheet`;
        const body = h('div', 'ovas');
        // The window's title names what it is; the agent's own name leads the sheet under it (said once).
        const win = W.open({ id: `agent-sheet-${kind}`, title: kind === 'codes' ? 'Coding agent' : 'Your Actor', body, kind: 'panel', size: 'md', from: opts.from || null,
            onClose: () => { gone = true; } });
        let gone = false;

        function wait() {
            const box = h('div', 'ovas-wait');
            const mark = h('span', 'ov-mark');
            mark.setAttribute('data-state', 'busy'); mark.setAttribute('data-size', '34'); mark.setAttribute('aria-hidden', 'true');
            box.append(mark, h('span', '', 'Reading your agent…'));
            body.replaceChildren(box);
        }
        function failed(text) {
            const box = h('div', 'ovas-wait');
            const retry = h('button', 'ovas-retry', 'Retry'); retry.type = 'button';
            retry.addEventListener('click', load);
            box.append(h('span', '', text), retry);
            body.replaceChildren(box);
        }

        function card(cls, title, line, more) {
            const c = h('div', `ovas-card${cls ? ` ${cls}` : ''}`);
            c.append(h('b', '', title));
            if (more) c.append(h('p', '', more));
            if (line && line.childNodes.length) c.append(line);
            return c;
        }
        function workCard(w, isNow) {
            const line = h('div', 'ovas-line');
            if (w.state) line.append(h('span', `ovas-chip ${tone(w.state)}`, w.state));
            if (Number.isFinite(Number(w.cost_usd))) line.append(h('span', '', money(w.cost_usd)));
            if (w.updated_at || w.started_at || w.at) line.append(h('span', '', when(w.updated_at || w.started_at || w.at)));
            const result = typeof w.result === 'string' ? w.result : w.result && (w.result.summary || w.result.text) ? (w.result.summary || w.result.text) : '';
            return card(isNow ? 'is-now' : '', w.task || 'A task', line, result ? String(result).slice(0, 400) : '');
        }

        // Memory and Access change where they are read (plan 57), only on an Actor agent (Codes has no such routes) and only
        // for a row with an id. Each write asks for the token at that moment (the account may have changed since the read),
        // one write per row at a time, and anything but a 2xx keeps the row as it was and says so: a 404 is never "gone".
        const agentAt = direct ? `${direct}/api/v1/me/agents/${aid}` : `${frameBase}/agents/${aid}`;
        const canChange = (row) => kind === 'actor' && row && typeof row.id === 'string' && row.id.length > 0;
        async function send(method, path, json) {
            try {
                const t = typeof opts.token === 'function' ? await opts.token() : opts.token;
                if (!t) return { ok: false, status: 401 };
                const headers = { accept: 'application/json', authorization: `Bearer ${t}` };
                if (json) headers['content-type'] = 'application/json';
                const r = await fetch(path, { method, headers, credentials: 'omit', body: json ? JSON.stringify(json) : undefined });
                return { ok: r.ok, status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
            } catch { return { ok: false, status: 0 }; }
        }
        // A 404 is not read as "gone" (a route that is not deployed yet says 404 too), but it is not left unread either: a
        // retry after an answer that was lost (the relay's timeout, the window's network) or a second tab finds the row
        // already gone, and saying "Try again" for ever would be untrue. So the sheet is read again with the token of now:
        // true when the row is still there, false when it is gone, null when that cannot be known (any failed read).
        async function listed(find) {
            try {
                const t = typeof opts.token === 'function' ? await opts.token() : opts.token;
                if (!t) return null;
                const r = await fetch(url, { headers: { accept: 'application/json', authorization: `Bearer ${t}` }, credentials: 'omit' });
                if (!r.ok) return null;
                const b = await r.json().catch(() => null);
                const s = b && (b.sheet || b);
                return s && typeof s === 'object' ? find(s) : null;
            } catch { return null; }
        }
        const goneNow = async (r, find) => r.status === 404 && (await listed(find)) === false;
        const btn = (text, cls) => { const b = h('button', `ovas-btn${cls ? ` ${cls}` : ''}`, text); b.type = 'button'; return b; };
        // One row that can change: its title, its line, a row of buttons and a note for what went wrong.
        function changeable(title, line) {
            const c = card('', title, line, '');
            const acts = h('div', 'ovas-acts');
            const msg = h('p', 'ovas-msg'); msg.setAttribute('role', 'status');
            c.append(acts, msg);
            let busy = false;
            const run = async (job) => {
                if (busy) return; busy = true;
                c.querySelectorAll('button, textarea').forEach((n) => { n.disabled = true; });
                msg.textContent = '';
                try { await job(); } finally { busy = false; if (c.isConnected) c.querySelectorAll('button, textarea').forEach((n) => { n.disabled = false; }); }
            };
            return { c, acts, msg, run };
        }
        // `more` is how many rows the pane did not show (it shows the first 30 notes or 50 rules): with some left, an empty
        // pane says so rather than "Nothing remembered yet.".
        function removeRow(c, emptyText, more) {
            const pane = c.parentNode;
            c.remove();
            if (pane && !pane.querySelector('.ovas-card')) pane.append(h('p', 'ovas-empty', more > 0 ? `${more} more not shown here. Open the sheet again to see them.` : emptyText));
            if (pane) { pane.tabIndex = -1; pane.focus(); }
        }
        const fail = (r, what) => (r.status === 401 ? 'Sign in again to change this.' : `${what} Try again.`);
        // Actor's 422 says why a note was refused (a secret, too long, an instruction that widens): that reason, as text.
        const refused = (r) => (r.body && typeof r.body.detail === 'string' && r.body.detail.trim() ? r.body.detail.trim().slice(0, 300) : 'Write a few words, or Forget it.');

        function noteCard(m, more) {
            let text = String(m.text || '');
            const line = h('div', 'ovas-line');
            if (m.source) line.append(h('span', '', m.source));
            if (!canChange(m)) return card('', text.slice(0, 300), line, '');
            const row = changeable(text.slice(0, 300), line);
            const { c, acts, msg, run } = row;
            const path = `${agentAt}/memory/${encodeURIComponent(m.id)}`;
            const noteIn = (s) => (Array.isArray(s.memory) ? s.memory.some((n) => n && n.id === m.id) : null);
            function view() {
                c.querySelector('b').textContent = text.slice(0, 300);
                c.querySelector('b').hidden = false;
                const edit = btn('Edit'); const forget = btn('Forget', 'is-bad');
                edit.addEventListener('click', editing);
                forget.addEventListener('click', () => {
                    const yes = btn('Forget it', 'is-bad'); const keep = btn('Keep');
                    keep.addEventListener('click', () => { view(); acts.querySelector('.ovas-btn').focus(); });
                    yes.addEventListener('click', () => run(async () => {
                        const r = await send('DELETE', path);
                        if (gone || !c.isConnected) return;
                        if (r.ok || await goneNow(r, noteIn)) { if (!gone && c.isConnected) removeRow(c, 'Nothing remembered yet.', more); return; }
                        if (!gone && c.isConnected) msg.textContent = fail(r, 'Not forgotten.');
                    }));
                    acts.replaceChildren(h('span', 'ovas-ask', 'Forget this for good?'), yes, keep);
                    yes.focus();
                });
                c.querySelector('textarea')?.remove();
                acts.replaceChildren(edit, forget);
            }
            function editing() {
                const field = h('textarea', 'ovas-field');
                field.value = text; field.maxLength = 500; field.rows = 3; field.setAttribute('aria-label', 'What it remembers');
                c.querySelector('b').hidden = true;
                c.querySelector('b').after(field);
                const save = btn('Save', 'is-main'); const cancel = btn('Cancel');
                cancel.addEventListener('click', () => { msg.textContent = ''; view(); acts.querySelector('.ovas-btn').focus(); });
                save.addEventListener('click', () => {
                    const next = field.value.trim();
                    if (!next) { msg.textContent = 'Write a few words, or Forget it.'; return; }
                    if (next === text) { view(); return; }
                    run(async () => {
                        const r = await send('PATCH', path, { text: next });
                        if (gone || !c.isConnected) return;
                        if (!r.ok && await goneNow(r, noteIn)) { if (!gone && c.isConnected) removeRow(c, 'Nothing remembered yet.', more); return; }
                        if (gone || !c.isConnected) return;
                        if (!r.ok) { msg.textContent = r.status === 422 ? refused(r) : fail(r, 'Not saved.'); return; }
                        text = r.body && typeof r.body.text === 'string' ? r.body.text : next;
                        view(); msg.textContent = 'Saved.';
                    });
                });
                acts.replaceChildren(save, cancel);
                field.focus();
            }
            view();
            return c;
        }

        function ruleCard(x, more) {
            const line = h('div', 'ovas-line');
            if (x.since && when(x.since)) line.append(h('span', '', `Given ${when(x.since)}`));
            if (!canChange(x)) return card('', String(x.what || 'A step it may always take'), line, '');
            const { c, acts, msg, run } = changeable(String(x.what || 'A step it may always take'), line);
            const back = btn('Take back', 'is-bad');
            back.addEventListener('click', () => run(async () => {
                const r = await send('DELETE', `${agentAt}/access/${encodeURIComponent(x.id)}`);
                if (gone || !c.isConnected) return;
                const ruleIn = (s) => (s.agent && Array.isArray(s.agent.access) ? s.agent.access.some((y) => y && y.id === x.id) : null);
                if (r.ok || await goneNow(r, ruleIn)) { if (!gone && c.isConnected) removeRow(c, 'It asks before each step. Nothing is always allowed.', more); return; }
                if (!gone && c.isConnected) msg.textContent = fail(r, 'Not taken back.');
            }));
            acts.append(back);
            return c;
        }

        function render(sheet) {
            const a = sheet.agent || {};
            body.dataset.state = a.state || '';
            const who = h('div', 'ovas-who');
            const face = h('span', 'ovas-face');
            if (a.face && /^https:\/\//.test(a.face)) { const img = h('img'); img.src = a.face; img.alt = ''; face.append(img); } else face.textContent = String(a.name || opts.name || 'A').trim().charAt(0).toUpperCase();
            const name = h('span', 'ovas-name');
            name.append(h('b', '', a.name || opts.name || 'Your agent'), h('span', 'ovas-state', STATE_WORD[a.state] || a.state || 'Ready'));
            if (a.instructions) name.append(h('small', '', String(a.instructions).slice(0, 160)));
            else if (a.kind) name.append(h('small', '', a.kind));
            who.append(face, name);
            if (opts.openHref) { const go = h('a', 'ovas-open', 'Open'); go.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14" style="margin-left:5px;vertical-align:-2px"><path d="M14 3.8h6.3v6.3M20.2 3.8l-9.4 9.4M18.2 14.2v4.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4.2"/></svg>'); go.href = opts.openHref; go.target = '_blank'; go.rel = 'noopener'; who.append(go); }

            const asks = Array.isArray(sheet.asks) ? sheet.asks : [];
            const work = Array.isArray(sheet.work) ? sheet.work : [];
            const parts = [
                ['now', 'Now', () => (sheet.now ? [workCard(sheet.now, true)] : [h('p', 'ovas-empty', a.state === 'paused' ? 'Paused. Nothing runs until you resume it.' : 'Nothing running right now.')])],
                ['asks', 'Asks', () => (asks.length ? asks.map((x) => {
                    const line = h('div', 'ovas-line');
                    if (x.state) line.append(h('span', 'ovas-chip', x.state));
                    if (x.touch && typeof x.touch === 'string') line.append(h('span', '', x.touch));
                    return card('is-ask', x.what || 'A request', line, x.why || '');
                }) : [h('p', 'ovas-empty', sheet.asks_empty || 'Nothing to approve.')]), asks.length],
                ['work', 'Work', () => (work.length ? work.map((w) => workCard(w, false)) : [h('p', 'ovas-empty', 'No work yet.')])],
                ['when', 'Schedule', () => {
                    const rows = (Array.isArray(sheet.schedules) ? sheet.schedules : []).filter((s) => s && s.schedule !== 'off');
                    if (!rows.length) return [h('p', 'ovas-empty', 'It runs when you ask, on no schedule.')];
                    return rows.map((s) => {
                        const line = h('div', 'ovas-line');
                        if (s.next_run_at) line.append(h('span', '', `Next ${when(s.next_run_at)}`));
                        if (s.last_run_at) line.append(h('span', '', `Last ${when(s.last_run_at)}`));
                        if (s.last_result) line.append(h('span', `ovas-chip ${tone(s.last_result)}`, s.last_result));
                        return card('', String(s.schedule || 'On a schedule'), line, '');
                    });
                }],
                ['memory', 'Memory', () => {
                    const rows = Array.isArray(sheet.memory) ? sheet.memory : [];
                    return rows.length ? rows.slice(0, 30).map((m) => noteCard(m, rows.length - 30)) : [h('p', 'ovas-empty', 'Nothing remembered yet.')];
                }],
                ['access', 'Access', () => {
                    // A sheet from before Access was listed has no `agent.access`: that is "not known", never "nothing allowed".
                    if (!Array.isArray(a.access)) return [h('p', 'ovas-empty', 'Its permissions are not listed here.')];
                    return a.access.length ? a.access.slice(0, 50).map((x) => ruleCard(x, a.access.length - 50)) : [h('p', 'ovas-empty', 'It asks before each step. Nothing is always allowed.')];
                }],
                ['computer', 'Computer', () => {
                    const c = sheet.computer;
                    if (!c) return [h('p', 'ovas-empty', 'No computer is attached to this agent.')];
                    const out = [card('', c.name || 'Its computer', null, c.state || c.status || '')];
                    const href = [c.url, c.open].find((u) => typeof u === 'string' && /^https:\/\//.test(u));
                    if (href) { const go = h('a', 'ovas-go', 'Watch its computer'); go.href = href; go.target = '_blank'; go.rel = 'noopener'; out.push(go); }
                    return out;
                }],
            ];
            const tabs = h('div', 'ovas-tabs');
            tabs.setAttribute('role', 'tablist');
            tabs.setAttribute('aria-label', 'About this agent');
            const panes = [];
            const first = asks.length ? 'asks' : 'now';
            parts.forEach(([id, label, build, count]) => {
                const tab = h('button', 'ovas-tab', label);
                tab.type = 'button';
                tab.setAttribute('role', 'tab');
                tab.id = `ovas-t-${id}`;
                tab.setAttribute('aria-controls', `ovas-p-${id}`);
                if (count) tab.append(h('em', '', count));
                const pane = h('div', 'ovas-part');
                pane.id = `ovas-p-${id}`;
                pane.setAttribute('role', 'tabpanel');
                pane.setAttribute('aria-labelledby', tab.id);
                pane.append(...build());
                const on = id === first;
                tab.setAttribute('aria-selected', on ? 'true' : 'false');
                tab.tabIndex = on ? 0 : -1;
                pane.hidden = !on;
                tab.addEventListener('click', () => select(id));
                tabs.append(tab);
                panes.push([id, tab, pane]);
            });
            function select(id) {
                panes.forEach(([pid, tab, pane]) => { const on = pid === id; tab.setAttribute('aria-selected', on ? 'true' : 'false'); tab.tabIndex = on ? 0 : -1; pane.hidden = !on; if (on && tab.scrollIntoView) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
            }
            tabs.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const i = panes.findIndex(([, tab]) => tab.getAttribute('aria-selected') === 'true');
                const next = panes[(i + (e.key === 'ArrowRight' ? 1 : panes.length - 1)) % panes.length];
                select(next[0]); next[1].focus(); e.preventDefault();
            });
            body.replaceChildren(who, tabs, ...panes.map(([, , pane]) => pane));
        }

        async function load() {
            wait();
            try {
                const t = typeof opts.token === 'function' ? await opts.token() : opts.token;
                if (!t) { failed('Sign in to see your agent.'); return; }
                const r = await fetch(url, { headers: { accept: 'application/json', authorization: `Bearer ${t}` }, credentials: 'omit' });
                const b = await r.json().catch(() => null);
                if (gone) return;
                if (!r.ok || !b) { failed(r.status === 404 ? 'This agent is not there any more.' : 'Its sheet could not be read just now.'); return; }
                render(b.sheet || b);
            } catch { if (!gone) failed('Its sheet could not be read just now.'); }
        }
        load();
        return { close: () => win.close() };
    }

    root.OVAgentSheet = { open };
})(typeof window !== 'undefined' ? window : globalThis);
