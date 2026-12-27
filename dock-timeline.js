// ═══════════════════════════════════════════════════════════════
// OpenVibe — the Dock's Agent panel (design 2026-11-07: one agent, one timeline behind the Dock), Shared 4.126.0
//
//   OpenVibeDockTimeline.mount(container, { token, base, active, focus })  → { refresh(), destroy() }
//
// `token` is the person's own Network token: a string, or the function the navbar hands over (which
// resolves it when it is needed). Nothing is asked without it: a signed-out page can never read the timeline.
// OpenVibe.Actor's API is GET /api/v1/agent/timeline (the person's own steps, newest first, with the cursor and the
// mode and needs-you filters), POST /api/v1/agent/approvals/:product/:id/decide (an approval is answered in the mode
// that owns it) and POST /api/v1/agent/kill-switch (stop what is open and pause the agent). On a site every call goes
// through Network's same-origin relay (/api/frame/agent…, /api/frame/tasks…) because every site's connect-src allows
// openvibe.network and refuses openvibe.actor; `base` reaches Actor itself in a test, and `frameBase` names the relay.
// `focus` is the id of the step to point at (the task id a site opened the Dock with): the entry that
// carries it is marked and brought into view.
//
// The panel is what the person reads:
//   Now       one card for what the agent is doing this moment: the mode's word, the step in plain words, how long,
//             and the mode's own controls (Stop, and Resume when it is paused). Nothing running: "Your agent is idle."
//   Needs you every approval or question from any mode, oldest first, with its buttons in place.
//   Timeline  one entry per step, newest first: the mode, the title, where it ran and why, the outcome, the time
//             and the cost, and a link to the step's own page. A mode change is a line of its own.
//   Folding   today's entries open; earlier days are counted folds ("Yesterday (14)"); a long run of one mode folds
//             into "12 more Code steps".
//   Filters   a chip for each mode and for "Needs you", in the URL of the panel; a filter never hides without a
//             count.
//
// Everything is set as text, never as markup: a title, a reason or a link label never becomes HTML.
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
    const CSS_REV = { 'dock-timeline.css': 'a13cc6db3da9' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockTimeline) return;

    const POLL_MS = 15000;
    const MODES = [
        { id: 'talk', word: 'Talk' }, { id: 'act', word: 'Act' }, { id: 'run', word: 'Run' },
        { id: 'code', word: 'Code' }, { id: 'browse', word: 'Browse' }, { id: 'watch', word: 'Watch' },
        { id: 'stream', word: 'Stream' },
    ];
    const word = (mode) => (MODES.find((m) => m.id === mode) || { word: 'Agent' }).word;
    const OUTCOME = { done: 'Done', failed: 'Failed', stopped: 'Stopped by you', running: 'Running', waiting: 'Waiting', needs_you: 'Needs you' };

    function el(doc, tag, cls, text) {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
    }

    function since(startedAt) {
        const t = Date.parse(String(startedAt || ''));
        if (!Number.isFinite(t)) return '';
        const s = Math.max(0, Math.round((Date.now() - t) / 1000));
        if (s < 60) return s + 's';
        if (s < 3600) return Math.round(s / 60) + ' min';
        return Math.round(s / 3600) + ' h';
    }

    function dayKey(iso) {
        const d = new Date(String(iso || ''));
        if (Number.isNaN(d.getTime())) return '';
        return d.toISOString().slice(0, 10);
    }

    function styles(doc) { cssLink('ovdt-styles', 'dock-timeline.css', CSS_REV['dock-timeline.css'], doc); }

    function mount(container, opts = {}) {
        const doc = container.ownerDocument || document;
        styles(doc);
        // Network's frame relay on a site; an explicit base reaches Actor itself (a test).
        const direct = opts.base ? String(opts.base).replace(/\/+$/, '') : '';
        const frameBase = String(opts.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const endpoint = (path) => (direct ? direct + path : frameBase + path.replace(/^\/api\/v1/, ''));
        const rawToken = opts.token;
        const active = typeof opts.active === 'function' ? opts.active : () => true;
        const focus = typeof opts.focus === 'function' ? opts.focus : () => opts.focus || null;
        const filters = new Set();
        let timer = null;
        let destroyed = false;

        // The navbar hands the Dock a function (the token may change when the person signs in again),
        // so it is resolved when a call is made, never read once at mount.
        async function bearer() {
            const t = typeof rawToken === 'function' ? await rawToken() : rawToken;
            return t ? 'Bearer ' + t : null;
        }

        const wrap = el(doc, 'div', 'ovdt');
        const nowHead = el(doc, 'h3', null, 'Now');
        const nowBox = el(doc, 'div', 'ovdt-now');
        const needsHead = el(doc, 'h3', null, 'Needs you');
        const needsBox = el(doc, 'div', 'ovdt-needs');
        const chips = el(doc, 'div', 'ovdt-chips');
        const list = el(doc, 'div', 'ovdt-list');
        wrap.append(nowHead, nowBox, needsHead, needsBox, chips, list);
        // 4.248.0, quiet (the menu's Vibe; the owner, 11-14: "Your agent's idle? You don't even need that"): only what is
        // happening shows (a timer, an agent at work, something that needs you); no idle line, no "Nothing needs you",
        // no timeline folds (those are History's). The Dock's own Agents panel keeps everything.
        const quiet = !!opts.quiet;
        // 4.259.0 (the owner, 11-15, circling a "Run (3)" chip above the conversations: "why … a waste of space"): the
        // chips' own display:flex beat the hidden attribute, so the mode filters showed in the menu. Gone means gone.
        if (quiet) { wrap.classList.add('is-quiet'); chips.hidden = true; list.hidden = true; chips.classList.add('ovdt-gone'); list.classList.add('ovdt-gone'); }
        // 4.249.0 (the owner crossed out Now / Needs you): quiet has no headings, and what needs you is in the list below.
        if (quiet) { nowHead.classList.add('ovdt-gone'); needsHead.classList.add('ovdt-gone'); needsBox.classList.add('ovdt-gone'); }
        container.appendChild(wrap);

        async function api(path, options = {}) {
            const auth = await bearer();
            if (!auth) throw new Error('Sign in to see your agent');
            const res = await fetch(endpoint(path), Object.assign({ headers: { Accept: 'application/json', Authorization: auth } }, options));
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error((body && (body.detail || body.title)) || ('HTTP ' + res.status));
            return body;
        }

        function chip(id, label, count) {
            const b = el(doc, 'button', 'ovdt-chip', label + (count === undefined || count === null ? '' : ' (' + count + ')'));
            b.type = 'button';
            b.setAttribute('aria-pressed', filters.has(id) ? 'true' : 'false');
            b.addEventListener('click', () => {
                if (filters.has(id)) filters.delete(id); else filters.add(id);
                refresh();
            });
            return b;
        }

        /** The step's state as a small pill; data-s lets a running step breathe and a failed one show red. */
        function outcome(status) {
            const o = el(doc, 'span', 'ovdt-outcome', OUTCOME[status] || status);
            o.setAttribute('data-s', String(status || '').toLowerCase());
            return o;
        }

        /** How long ago, in words: "17 h", "3 min". */
        function span(ms) {
            const m = Math.max(1, Math.round(ms / 60000));
            if (m < 60) return m + ' min';
            const hrs = Math.round(m / 60);
            return hrs < 48 ? hrs + ' h' : Math.round(hrs / 24) + ' days';
        }
        // A step that has said nothing for this long is not "running" to the reader: it says so, in amber, without the
        // breathing dot (the owner, 12-11: a Codes task showed RUNNING for 17 h while nothing ran).
        const STALE_MS = 2 * 3600 * 1000;
        function stopButton(className, label) {
            const stop = el(doc, 'button', className, label);
            stop.type = 'button';
            stop.addEventListener('click', async (e) => {
                e.preventDefault(); e.stopPropagation();
                stop.disabled = true;
                const auth = await bearer();
                try { await api('/api/v1/agent/kill-switch', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify({ action: 'stop' }) }); } catch (err) { /* the panel refreshes either way */ }
                refresh();
            });
            return stop;
        }
        /** The menu's Vibe (quiet): one slim live line; a tap opens the session (opts.onOpen), else the step's own page. */
        function renderLive(now) {
            const open = typeof opts.onOpen === 'function' ? opts.onOpen : null;
            const href = /^https:\/\//.test(String(now.link || '')) ? String(now.link) : '';
            const line = el(doc, href ? 'a' : 'div', 'ovdt-live');
            if (href) line.href = href;
            else { line.setAttribute('role', 'button'); line.tabIndex = 0; }
            const last = Date.parse(now.updated_at || now.started_at || '') || Date.now();
            const quietFor = Date.now() - last;
            const stale = quietFor > STALE_MS;
            if (stale) line.classList.add('is-stale');
            const dot = el(doc, 'span', 'ovdt-live-dot');
            dot.setAttribute('aria-hidden', 'true');
            const text = el(doc, 'span', 'ovdt-live-t');
            text.appendChild(el(doc, 'b', null, String(now.title || word(now.mode))));
            const started = Date.parse(now.started_at || '');
            text.appendChild(el(doc, 'small', null, stale
                ? word(now.mode) + ' · no news for ' + span(quietFor)
                : word(now.mode) + ' · running' + (Number.isFinite(started) ? ' for ' + span(Date.now() - started) : '')));
            const acts = el(doc, 'span', 'ovdt-live-acts');
            const stop = stopButton('ovdt-live-btn is-stop', '');
            stop.setAttribute('aria-label', 'Stop');
            stop.title = 'Stop';
            const NS = 'http://www.w3.org/2000/svg';
            const svg = doc.createElementNS(NS, 'svg');
            svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
            const sq = doc.createElementNS(NS, 'rect');
            [['x', '6.5'], ['y', '6.5'], ['width', '11'], ['height', '11'], ['rx', '2.5'], ['fill', 'currentColor']].forEach(([k, v]) => sq.setAttribute(k, v));
            svg.appendChild(sq);
            stop.appendChild(svg);
            acts.appendChild(stop);
            line.append(dot, text, acts);
            line.setAttribute('aria-label', (stale ? 'No news: ' : 'Running: ') + String(now.title || ''));
            const go = (e) => {
                if (!open) return;
                if (e) e.preventDefault();
                try { open(now); } catch (err) { if (href) doc.defaultView.location.assign(href); }
            };
            line.addEventListener('click', go);
            line.addEventListener('keydown', (e) => { if (!href && (e.key === 'Enter' || e.key === ' ')) go(e); });
            nowBox.appendChild(line);
        }

        function renderNow(now) {
            nowBox.textContent = '';
            nowHead.hidden = false;
            if (now && quiet) { nowHead.hidden = true; renderLive(now); return; }
            if (!now) {
                if (quiet) { nowHead.hidden = true; return; }
                nowBox.appendChild(el(doc, 'div', 'ovdt-card ovdt-empty', 'Your agent is idle. Ask it something in Talk.'));
                return;
            }
            const card = el(doc, 'div', 'ovdt-card');
            const row = el(doc, 'div', 'ovdt-row');
            row.appendChild(el(doc, 'span', 'ovdt-mode', word(now.mode)));
            row.appendChild(outcome(now.status));
            row.appendChild(el(doc, 'span', 'ovdt-title', now.title));
            row.appendChild(el(doc, 'span', 'ovdt-meta', since(now.started_at)));
            card.appendChild(row);
            if (now.placement && (now.placement.where || now.placement.why)) {
                card.appendChild(el(doc, 'div', 'ovdt-meta', [now.placement.where, now.placement.why].filter(Boolean).join(': ')));
            }
            // The Computer this step works on (plan 2026-11-07): the same machine and cost the task record carries.
            if (now.computer) card.appendChild(el(doc, 'div', 'ovdt-meta', [now.computer.machine, now.computer.cost_hint].filter(Boolean).join(' · ')));
            const buttons = el(doc, 'div', 'ovdt-buttons');
            // Take over / Give it back: one API on the task at Actor, the same hand-off the agent's own
            // hand_to_person tool uses. Only a step that names its task (ref) and its Computer offers it.
            if (now.computer && now.ref) {
                const driving = now.computer.driving === true || /^You took over/.test(String(now.title || ''));
                const take = el(doc, 'button', 'ovdt-btn is-primary', driving ? 'Give it back' : 'Take over');
                take.type = 'button';
                take.addEventListener('click', async () => {
                    take.disabled = true;
                    const auth = await bearer();
                    try {
                        await api('/api/v1/tasks/' + encodeURIComponent(now.ref) + (driving ? '/giveback' : '/takeover'), {
                            method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: '{}',
                        });
                    } catch (err) { /* the panel refreshes either way */ }
                    refresh();
                });
                buttons.appendChild(take);
            }
            const stop = el(doc, 'button', 'ovdt-btn is-stop', 'Stop');
            stop.type = 'button';
            stop.addEventListener('click', async () => {
                stop.disabled = true;
                const auth = await bearer();
                try { await api('/api/v1/agent/kill-switch', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify({ action: 'stop' }) }); } catch (err) { /* the panel refreshes either way */ }
                refresh();
            });
            buttons.appendChild(stop);
            card.appendChild(buttons);
            nowBox.appendChild(card);
        }

        function renderNeeds(needs) {
            needsBox.textContent = '';
            needsHead.hidden = false;
            if (!needs.length) {
                if (quiet) { needsHead.hidden = true; return; }
                needsBox.appendChild(el(doc, 'div', 'ovdt-empty', 'Nothing needs you.'));
                return;
            }
            for (const item of needs) {
                const card = el(doc, 'div', 'ovdt-card');
                card.appendChild(el(doc, 'div', 'ovdt-mode', word(item.mode) + ' needs you'));
                card.appendChild(el(doc, 'div', 'ovdt-title', item.title));
                if (item.reason) card.appendChild(el(doc, 'div', 'ovdt-meta', item.reason));
                const buttons = el(doc, 'div', 'ovdt-buttons');
                for (const [label, decision] of [['Approve', 'approve'], ['Decline', 'decline']]) {
                    const b = el(doc, 'button', decision === 'approve' ? 'ovdt-btn is-primary' : 'ovdt-btn', label);
                    b.type = 'button';
                    b.addEventListener('click', async () => {
                        b.disabled = true;
                        const approval = item.approval || {};
                        const auth = await bearer();
                        try {
                            await api('/api/v1/agent/approvals/' + encodeURIComponent(approval.product || item.product) + '/' + encodeURIComponent(approval.id) + '/decide', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
                                body: JSON.stringify({ decision }),
                            });
                        } catch (err) { /* the panel refreshes either way */ }
                        refresh();
                    });
                    buttons.appendChild(b);
                }
                card.appendChild(buttons);
                needsBox.appendChild(card);
            }
        }

        function entryNode(entry) {
            const card = el(doc, 'div', 'ovdt-card');
            const row = el(doc, 'div', 'ovdt-row');
            row.appendChild(el(doc, 'span', 'ovdt-mode', word(entry.mode)));
            row.appendChild(outcome(entry.status));
            row.appendChild(el(doc, 'span', 'ovdt-title', entry.title));
            const when = new Date(entry.started_at || 0);
            row.appendChild(el(doc, 'span', 'ovdt-meta', Number.isNaN(when.getTime()) ? '' : when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
            card.appendChild(row);
            if (entry.transition) card.appendChild(el(doc, 'div', 'ovdt-meta', entry.transition));
            else if (entry.placement && (entry.placement.where || entry.placement.why)) {
                card.appendChild(el(doc, 'div', 'ovdt-meta', [entry.placement.where, entry.placement.why].filter(Boolean).join(': ')));
            }
            if (entry.computer) card.appendChild(el(doc, 'div', 'ovdt-meta', [entry.computer.machine, entry.computer.cost_hint].filter(Boolean).join(' · ')));
            if (entry.reason) card.appendChild(el(doc, 'div', 'ovdt-meta', entry.reason));
            if (entry.cost_usd !== null && entry.cost_usd !== undefined) card.appendChild(el(doc, 'div', 'ovdt-meta', '$' + Number(entry.cost_usd).toFixed(2)));
            if (entry.link) {
                const a = el(doc, 'a', 'ovdt-link', 'Open');
                a.href = entry.link;
                a.rel = 'noopener noreferrer';
                a.target = '_blank';
                card.appendChild(a);
            }
            // The step a site opened the Dock at (its task id): it is marked, so the person sees where they landed.
            const wanted = focusId();
            if (wanted && (entry.id === wanted || entry.ref === wanted)) card.classList.add('ovdt-focus');
            return card;
        }

        /** The step to point at: the id (a task id) a site opened the Dock with, if it is still there. */
        function focusId() {
            try { return String(focus() || '').trim() || null; } catch (err) { return null; }
        }

        /** Bring the focused step into view (the Dock's panel is short; the step may be below the fold). */
        function scrollToFocus() {
            const wanted = focusId();
            if (!wanted) return;
            const node = list.querySelector('.ovdt-focus');
            if (!node || !node.scrollIntoView) return;
            try { node.scrollIntoView({ block: 'nearest' }); } catch (err) { node.scrollIntoView(); }
        }

        function renderList(entries) {
            list.textContent = '';
            if (!entries.length) {
                list.appendChild(el(doc, 'div', 'ovdt-empty', 'Nothing yet. The agent\u2019s steps show up here as it works.'));
                return;
            }
            // Today's entries are open; earlier days are counted folds.
            const today = new Date().toISOString().slice(0, 10);
            const groups = new Map();
            for (const entry of entries) {
                const key = dayKey(entry.started_at);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(entry);
            }
            for (const [key, group] of groups) {
                if (key === today) {
                    for (const entry of group) list.appendChild(entryNode(entry));
                    continue;
                }
                const fold = el(doc, 'button', 'ovdt-fold', labelOf(key, group.length));
                fold.type = 'button';
                fold.setAttribute('aria-expanded', 'false');
                fold.addEventListener('click', () => {
                    const open = fold.getAttribute('aria-expanded') === 'true';
                    fold.setAttribute('aria-expanded', open ? 'false' : 'true');
                    const shown = fold.nextElementSibling;
                    if (shown && shown.classList.contains('ovdt-fold-body')) shown.remove();
                    if (!open) {
                        const box = el(doc, 'div', 'ovdt-fold-body');
                        for (const entry of group) box.appendChild(entryNode(entry));
                        fold.after(box);
                    }
                });
                list.appendChild(fold);
            }
            // A long run of one mode folds into "12 more Code steps".
            let run = 0;
            let runMode = null;
            const runs = [];
            for (const entry of entries) {
                if (entry.mode === runMode) { run += 1; continue; }
                if (run >= 3) runs.push({ mode: runMode, count: run });
                runMode = entry.mode;
                run = 1;
            }
            if (run >= 3) runs.push({ mode: runMode, count: run });
            for (const r of runs) {
                const more = el(doc, 'div', 'ovdt-meta', r.count + ' more ' + word(r.mode) + ' steps');
                list.appendChild(more);
            }
        }

        function labelOf(day, count) {
            const today = new Date();
            const d = new Date(day + 'T00:00:00Z');
            const diff = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - d.getTime()) / 86400000);
            if (diff === 1) return 'Yesterday (' + count + ')';
            if (diff < 7) return 'This week (' + count + ')';
            return day + ' (' + count + ')';
        }

        function renderChips(counts) {
            chips.textContent = '';
            if (quiet) return;
            for (const m of MODES) {
                const n = counts && counts[m.id];
                if (!n) continue;
                chips.appendChild(chip(m.id, m.word, n));
            }
            if (counts && counts.needs_you) chips.appendChild(chip('needs_you', 'Needs you', counts.needs_you));
        }

        async function refresh() {
            if (destroyed || !active()) return;
            const mode = [...filters].find((f) => f !== 'needs_you');
            const query = [];
            if (mode) query.push('mode=' + encodeURIComponent(mode));
            if (filters.has('needs_you')) query.push('needs_you=1');
            const path = '/api/v1/agent/timeline' + (query.length ? '?' + query.join('&') : '');
            let data;
            try { data = await api(path); } catch (err) {
                if (destroyed) return;
                container.hidden = true;
                return;
            }
            if (destroyed) return;
            container.hidden = !data.now && !(data.needs_you || []).length && !(data.entries || []).length;
            renderNow(data.now);
            renderNeeds(data.needs_you || []);
            renderChips(data.counts || {});
            renderList(data.entries || []);
            scrollToFocus();
            writeUrl();
        }

        function writeUrl() {
            try {
                const url = new URL(doc.defaultView.location.href);
                url.searchParams.delete('mode');
                url.searchParams.delete('needs_you');
                for (const f of filters) {
                    if (f === 'needs_you') url.searchParams.set('needs_you', '1');
                    else url.searchParams.set('mode', f);
                }
                doc.defaultView.history.replaceState(null, '', url.toString());
            } catch (err) { /* the panel keeps its filters in memory */ }
        }

        function start() {
            if (timer) return;
            timer = setInterval(refresh, POLL_MS);
            if (timer.unref) timer.unref();
        }

        refresh();
        start();

        return {
            refresh,
            destroy() {
                destroyed = true;
                if (timer) clearInterval(timer);
                timer = null;
                wrap.remove();
            },
        };
    }

    root.OpenVibeDockTimeline = { mount };
}(typeof window !== 'undefined' ? window : globalThis));
