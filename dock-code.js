// ═══════════════════════════════════════════════════════════════
// OpenVibe — the Code part (openvibe-shared 4.201.0). Ask 350, the owner: openvibe.codes "should be better interconnected
// and shared … so that you can do chat, codes, and agents all in the same place and in one area". The menu's Vibe place
// is Chat · Code · Agents, and the Dock has the same Code tab. dock.js loads this file the first time it opens:
//   OpenVibeDockCode.mount(container, { token, frameBase, base, codes, active, take }) → { refresh(), focus(), destroy() }
// take() → the words another part handed over (Vibe's "Build it in Code"), which go in the box.
//
// One box to start a coding task (Make or change: something new or a project of yours, worked out from the words;
// OpenVibe: a change to an OpenVibe site), and your latest tasks under it, running ones first,
// each with its state, its repository, how long ago, and Stop while it runs. The reads go through Network's same-origin
// relay (/api/frame/codes-tasks…), because every site's connect-src allows openvibe.network and refuses openvibe.codes;
// `base` reaches Codes itself in a test. While a task runs the list is read again every 8 seconds, only while the part
// is on screen. When Codes cannot be reached, the box still works: it opens openvibe.codes with what you wrote in it.
// Everything is set as text, never markup; a task's address is used only when it is on openvibe.codes.
// DESK-04 (plan card 24): a finished task (Done, Failed) also links its session report, by the same task id, at
// openvibe.report/s/codes/<task id>. Report answers the same 404 to anyone the report is not for, so the link says nothing
// a person could not already see; an id that is not a plain task id gets no link. A Stopped task gets none: Codes writes
// no report for a task a person stopped (its afterEnd ends there), so that link would only ever open Not found.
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
    const CSS_REV = { 'dock-code.css': 'de9cd51efc0f' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockCode) return;

    const CODES = 'https://openvibe.codes';
    const REPORT = 'https://openvibe.report';
    const FINISHED = new Set(['done', 'failed']);   // the states Codes writes a session report for; never 'stopped'
    const SCRIPT_BASE = document.currentScript && document.currentScript.src ? new URL('.', document.currentScript.src).href : '/shared/';
    const POLL_MS = 8000;
    // 4.238.0 (the owner, 11-13: "combine … create and my code … infer that information based on the prompt"): two ways.
    // Make or change: something new, or a project of yours, worked out by Codes from the words (mode make); OpenVibe: a
    // change to an OpenVibe site.
    const MODES = [['make', 'Make or change', 'Something new, or a project of yours: name it in your words'], ['openvibe', 'OpenVibe', 'Fix or improve an OpenVibe site']];
    const STATE = { queued: 'Waiting', running: 'Running', 'needs-you': 'Needs you', done: 'Done', failed: 'Failed', stopped: 'Stopped' };
    const PLACEHOLDER = { make: 'A goal bar for my stream, or: fix the login in my-site', openvibe: 'Make the menu remember my last tab' };
    const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
    const G = {
        send: 'M5 12h13M13 6l6 6-6 6',
        stop: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.5 9.5h5v5h-5z',
        open: 'M14 4h6v6M20 4l-9 9M19 14v5a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5H10',
        code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
        report: 'M5 20V12M12 20V5M19 20v-5M3 20h18',
    };

    function styles(d) { cssLink('ovdc-styles', 'dock-code.css', CSS_REV['dock-code.css'], d); }

    const ago = (t) => {
        const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
        if (!isFinite(s)) return '';
        return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
    };
    const onCodes = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'openvibe.codes' || x.hostname.endsWith('.openvibe.codes')) ? x.href : null; } catch { return null; } };
    const reportUrl = (base, id) => (/^[A-Za-z0-9_-]{1,80}$/.test(String(id || '')) ? `${base}/s/codes/${id}` : null);
    const repoName = (r) => String(r || '').replace(/^https?:\/\/[^/]+\//, '').replace(/\.git$/, '');

    function mount(container, opts = {}) {
        const d = container.ownerDocument || document;
        styles(d);
        const o = { ...opts };
        const tok = () => (typeof o.token === 'function' ? o.token() : o.token) || null;
        const codes = String(o.codes || CODES).replace(/\/+$/, '');
        const report = String(o.report || REPORT).replace(/\/+$/, '');
        const direct = o.base ? String(o.base).replace(/\/+$/, '') : '';
        const relay = String(o.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const url = (what, id) => (direct
            ? direct + ({ list: '/api/v1/me/tasks?limit=8', start: '/api/v1/tasks', stop: `/api/v1/tasks/${encodeURIComponent(id)}/stop` })[what]
            : relay + ({ list: '/codes-tasks?limit=8', start: '/codes-tasks', stop: `/codes-tasks/${encodeURIComponent(id)}/stop` })[what]);
        const h = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
        let gone = false, timer = 0, mode = 'make', tasks = null, reachable = true;

        function loadScript(file, ready) {
            if (ready()) return Promise.resolve(true);
            return new Promise((resolve) => {
                const id = `ovdc-${file}`;
                let script = d.getElementById(id);
                if (!script) { script = d.createElement('script'); script.id = id; script.src = SCRIPT_BASE + file; script.async = true; d.head.appendChild(script); }
                script.addEventListener('load', () => resolve(!!ready()), { once: true });
                script.addEventListener('error', () => resolve(false), { once: true });
            });
        }
        function runUrl(id) {
            return (direct ? direct + '/api/v1/runs/' : relay + '/codes-runs/') + encodeURIComponent(id);
        }
        async function openRun(task, from) {
            const href = onCodes(task.url);
            if (!href || !tok()) return;
            const loaded = await Promise.all([
                loadScript('ov-window.js', () => !!root.OVWindow),
                loadScript('agent-session.js', () => !!root.OpenVibeAgentSession)
            ]);
            if (loaded.some((ok) => !ok)) { d.defaultView.location.assign(href); return; }
            const body = h('div');
            let stopped = false, controller = null, view = null;
            const win = root.OVWindow.open({ id: `codes-run-${task.id}`, title: task.title || 'Coding task', body, kind: 'dialog', size: 'md', from,
                onClose: () => { stopped = true; if (controller) controller.abort(); if (view) view.destroy(); } });
            body.appendChild(h('p', 'ovdc-none', 'Loading the run…'));
            const headers = () => ({ Authorization: `Bearer ${tok()}`, Accept: 'application/json' });
            try {
                const res = await fetch(runUrl(task.id), { headers: headers(), credentials: 'omit' });
                if (!res.ok) throw new Error('The run could not be read.');
                const run = await res.json();
                if (stopped) return;
                body.replaceChildren();
                view = root.OpenVibeAgentSession.mount(body, { title: run.title || task.title || 'Coding task',
                    status: run.status || task.status || 'running', mode: 'card', href });
                let last = 0;
                while (!stopped) {
                    controller = new AbortController();
                    const events = await fetch(runUrl(task.id) + '/events', { credentials: 'omit',
                        headers: { ...headers(), Accept: 'text/event-stream', 'Last-Event-ID': String(last) }, signal: controller.signal });
                    if (!events.ok || !events.body) break;
                    const reader = events.body.getReader();
                    const decoder = new TextDecoder();
                    let buffer = '', terminal = false;
                    while (!stopped) {
                        const part = await reader.read();
                        if (part.done) break;
                        buffer = (buffer + decoder.decode(part.value, { stream: true })).replace(/\r\n/g, '\n');
                        let cut;
                        while ((cut = buffer.indexOf('\n\n')) !== -1) {
                            const frame = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
                            const id = /^id: *(\d+)$/m.exec(frame), data = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
                            if (id) last = Number(id[1]);
                            if (!data) continue;
                            try { const event = JSON.parse(data); view.push(event); if (event.type === 'RUN_FINISHED' || event.type === 'RUN_ERROR') terminal = true; } catch { /* skip one malformed event */ }
                        }
                    }
                    if (terminal || !/running|queued|placed/.test(run.status || '')) break;
                    await new Promise((resolve) => setTimeout(resolve, 1500));
                }
            } catch (err) {
                if (!stopped) { body.replaceChildren(); const a = h('a', 'ovk-btn ovk-btn--quiet', 'Open on Codes'); a.href = href; body.appendChild(a); }
            }
            return win;
        }

        container.innerHTML = '';
        container.classList.add('ovdc');
        const box = h('form', 'ovdc-box');
        box.setAttribute('aria-label', 'Start a coding task');
        const text = h('textarea', 'ovdc-text');
        text.rows = 2; text.maxLength = 16000; text.placeholder = PLACEHOLDER.make;
        text.setAttribute('aria-label', 'What should we make?');
        const row = h('div', 'ovdc-row');
        const modes = h('div', 'ovdc-modes');
        modes.setAttribute('role', 'radiogroup'); modes.setAttribute('aria-label', 'Where it works');
        for (const [id, label, hint] of MODES) {
            const b = h('button', 'ovdc-mode', label);
            b.type = 'button'; b.dataset.mode = id; b.title = hint;
            b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(id === mode));
            modes.appendChild(b);
        }
        const go = h('button', 'ovdc-go'); go.type = 'submit'; go.innerHTML = svg(G.send); go.setAttribute('aria-label', 'Start'); go.disabled = true;
        row.append(modes, go);
        const note = h('p', 'ovdc-note'); note.setAttribute('role', 'status');
        box.append(text, row, note);
        const head = h('div', 'ovdc-head');
        const all = h('a', 'ovdc-all'); all.href = `${codes}/`; all.innerHTML = `<span>Open Codes</span>${svg(G.open)}`;
        head.append(h('b', null, 'Your tasks'), all);
        const list = h('ul', 'ovdc-list');
        container.append(box, head, list);

        const ready = () => { go.disabled = !text.value.trim(); };
        text.addEventListener('input', () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, d.defaultView.innerHeight * 0.3) + 'px'; ready(); });
        text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !go.disabled) { e.preventDefault(); box.requestSubmit ? box.requestSubmit() : start(); } });
        modes.addEventListener('click', (e) => {
            const b = e.target.closest && e.target.closest('[data-mode]'); if (!b) return;
            mode = b.dataset.mode;
            modes.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
            text.placeholder = PLACEHOLDER[mode];

            ready();
            text.focus();
        });

        const fallback = () => `${codes}/?${new URLSearchParams({ prompt: text.value.trim(), mode })}`;
        async function call(what, id, body) {
            const t = tok(); if (!t) throw new Error('signed out');
            const r = await fetch(url(what, id), { method: body || what === 'stop' ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'omit' });
            if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; try { e.body = await r.json(); } catch { /* */ } throw e; }
            return r.json().catch(() => ({}));
        }
        async function start() {
            if (go.disabled) return;
            if (!reachable) { d.defaultView.location.assign(fallback()); return; }
            go.disabled = true; note.textContent = 'Starting…';
            try {
                const r = await call('start', null, { text: text.value.trim(), mode });
                text.value = ''; text.dispatchEvent(new Event('input'));
                note.textContent = '';
                const there = onCodes(r && r.url);
                if (there) { const a = h('a', null, 'Follow it on openvibe.codes'); a.href = there; note.textContent = 'Started. '; note.appendChild(a); }
                // Something new: Codes answers where to build it (OpenVibe AI on openvibe.space).
                const space = r && !r.id && /^https:\/\/([a-z0-9-]+\.)?openvibe\.space\//.test(String(r.url || '')) ? r.url : null;
                if (space) { const a = h('a', null, 'Build it in OpenVibe AI'); a.href = space; note.textContent = 'Something new. '; note.appendChild(a); a.focus(); }
                read();
            } catch (e) {
                ready();
                if (e.status === 404 || e.status === 502 || e.status === 503 || e.message === 'Failed to fetch') { d.defaultView.location.assign(fallback()); return; }
                note.textContent = (e.body && (e.body.message || e.body.error)) || 'It did not start. Try again in a moment.';
            }
        }
        box.addEventListener('submit', (e) => { e.preventDefault(); start(); });

        function paint() {
            list.replaceChildren();
            if (!tok()) { list.appendChild(h('li', 'ovdc-none', 'Sign in to start coding tasks and follow them here.')); return; }
            if (!reachable) {
                const li = h('li', 'ovdc-none');
                li.append('Your tasks are on ');
                const a = h('a', null, 'openvibe.codes'); a.href = `${codes}/`; li.append(a, '. Starting one here opens it there.');
                list.appendChild(li); return;
            }
            if (!tasks) return;
            if (!tasks.length) { list.appendChild(h('li', 'ovdc-none', 'Nothing yet. Say what to make, and an agent builds it while you watch.')); return; }
            for (const t of tasks) {
                const li = h('li', 'ovdc-task');
                const there = onCodes(t.url);
                const a = h(there ? 'a' : 'div', 'ovdc-a');
                if (there) { a.href = there; a.addEventListener('click', (event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault(); openRun(t, a);
                }); }
                a.appendChild(h('span', 'ovdc-t', t.title || 'A coding task'));
                const m = h('span', 'ovdc-m');
                const s = h('span', 'ovdc-s', STATE[t.status] || t.status || ''); s.dataset.s = t.status || '';
                m.appendChild(s);
                const bits = [t.mode === 'repo' && t.repo ? repoName(t.repo) : t.mode === 'openvibe' ? 'OpenVibe' : null, t.steps ? `${t.steps} steps` : null, ago(t.updated_at || t.started_at)].filter(Boolean);
                if (bits.length) m.appendChild(h('span', null, bits.join(' · ')));
                a.appendChild(m);
                li.appendChild(a);
                if (t.status === 'running' || t.status === 'queued' || t.status === 'needs-you') {
                    const x = h('button', 'ovdc-stop'); x.type = 'button'; x.innerHTML = svg(G.stop); x.setAttribute('aria-label', `Stop: ${t.title || 'this task'}`); x.title = 'Stop';
                    x.addEventListener('click', async () => { x.disabled = true; try { await call('stop', t.id); } catch { /* the next read says */ } read(); });
                    li.appendChild(x);
                }
                const rep = FINISHED.has(t.status) ? reportUrl(report, t.id) : null;
                if (rep) {
                    const r = h('a', 'ovdc-report'); r.href = rep; r.innerHTML = svg(G.report);
                    r.setAttribute('aria-label', `Report: ${t.title || 'this task'}`); r.title = 'Report';
                    li.appendChild(r);
                }
                list.appendChild(li);
            }
        }
        async function read() {
            clearTimeout(timer);
            if (gone || !tok()) { paint(); return; }
            try {
                const j = await call('list');
                reachable = true;
                tasks = (Array.isArray(j) ? j : j.tasks || []).slice(0, 8);
                tasks.sort((a, b) => (/running|queued|needs-you/.test(b.status) ? 1 : 0) - (/running|queued|needs-you/.test(a.status) ? 1 : 0));
            } catch (e) {
                if (e.status === 401 || e.status === 403) tasks = [];
                else reachable = false;
            }
            if (gone) return;
            paint();
            if (reachable && tasks && tasks.some((t) => /running|queued/.test(t.status)) && (!o.active || o.active())) timer = setTimeout(read, POLL_MS);
        }
        // What another part handed over (Vibe's Build it in Code) goes in the box, ready to start.
        const take = () => { const t = typeof o.take === 'function' ? o.take() : ''; if (!t) return; text.value = t; text.dispatchEvent(new Event('input')); text.focus(); note.textContent = 'From your chat with Vibe. Start it, or change it first.'; };
        paint();
        read();
        take();
        return {
            refresh: () => { take(); read(); },
            focus: () => text.focus(),
            destroy() { gone = true; clearTimeout(timer); container.replaceChildren(); container.classList.remove('ovdc'); },
        };
    }

    root.OpenVibeDockCode = { mount };
    if (typeof module === 'object' && module.exports) module.exports = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
