// ═══════════════════════════════════════════════════════════════
// OpenVibe — the Dock's agent view (Dock plan 2026-10-30, K-D3; Agent Streams S1), Shared 4.120.0; Float 4.154.0
//
// The person's own agent desk stream at the top of the Dock's Agents tab. dock.js loads this file the first time that
// tab opens:
//   OpenVibeDockAgent.mount(container, { token, base, active })  → { refresh(), destroy() }
//
// The read is OpenVibe.Codes' GET /api/v1/me/agent-view (the same POST for pause, Curtain now, mute and End, and the
// frame). It asks Network's same-origin relay (/api/frame/agent-view…) because every site's connect-src allows
// openvibe.network and refuses openvibe.codes; `frameBase` overrides the relay, and `base` reaches Codes itself in a
// test or the extension (an explicit base wins). Nothing is asked when there is no token: a signed-out page can never
// read the view. Agent Streams S5 adds the four controls: a moderator cannot resume the owner's pause on Live, and the
// Dock is the owner's own view, so it may always resume.
// Codes mints the view ticket server-side with the person's own token — an iframe on another site has no Live cookie —
// so the frame it answers is already Live's /embed/agent/<ags_id>?vt=wvt_…: the picture, the "AI agent" label, the
// curtain state and the viewer count. The embed renews its own ticket while it plays.
//
// Nothing live: the last frame through the same API (an <img> cannot carry a token), with the task and the worked time.
// Live's S2 current step comes through Codes when available; an older stream simply has no step line.
// Everything is set as text, never markup; the frame's address is the one Codes answered, as an https Live address.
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
    const CSS_REV = { 'dock-agent.css': '4bd70734253c' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockAgent) return;

    const POLL_MS = 20000;
    const WIPE_POLL_MS = 1200;
    const WIPE_ID = /^wrq_[0-9a-f]{12}$/;
    const WIPE_STREAM = /^ags_[0-9A-HJKMNP-TV-Z]{26}$/;
    // Do not turn on before verified Live, Codes and Link receipt support is deployed.
    // A partial API response, mount option or URL flag cannot activate this control.
    const WIPE_ENABLED = false;
    const FLOAT_TITLE = 'Keep watching in a small window that follows you';
    const wipeBooks = new Map();
    const streamId = (a) => String(a && a.id || '');
    const wipeId = (value) => typeof value === 'string' && WIPE_ID.test(value) ? value : null;
    const EMBED = /^https:\/\/openvibe\.live\/embed\/agent\/ags_[0-9A-HJKMNP-TV-Z]{26}\?vt=wvt_[A-Za-z0-9_-]+$/;
    const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
    const G = {
        eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
        pause: '<rect x="7" y="5" width="3.5" height="14" rx="1"/><rect x="13.5" y="5" width="3.5" height="14" rx="1"/>',
        play: '<path d="M8 5.5v13l10-6.5z"/>',
        mute: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M17 9l4 4m0-4l-4 4"/>',
        sound: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M17 9.5a4 4 0 0 1 0 5"/>',
        stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/>',
        wipe: '<path d="M4.5 6h15M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M6.5 6l1 13.5A1.5 1.5 0 0 0 9 21h6a1.5 1.5 0 0 0 1.5-1.5L17.5 6M10 10v5M14 10v5"/>',
        open: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5H10"/>',
        float: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><rect x="11.5" y="11" width="7" height="6" rx="1.2" fill="currentColor" stroke="none"/>',
    };

    // The style goes into the document the view lives in: the page, or the Dock's own window when it is popped out.
    function styles(doc) { cssLink('ovda-styles', 'dock-agent.css', CSS_REV['dock-agent.css'], doc); }

    const mins = (s) => {
        const m = Math.max(0, Math.round((Number(s) || 0) / 60));
        return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    };

    function wipeBook(owner) {
        if (!/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(owner || '')) return null;
        if (wipeBooks.has(owner)) return wipeBooks.get(owner);
        const entries = new Map(), listeners = new Set();
        const key = (stream) => 'ovda-wipe:v1:' + owner + ':' + stream;
        const get = (stream) => {
            if (!WIPE_STREAM.test(stream)) return null;
            if (entries.has(stream)) return entries.get(stream);
            let saved;
            try { saved = JSON.parse(root.sessionStorage.getItem(key(stream))); } catch { return null; }
            if (!saved || !['sending', 'accepted', 'unknown', 'legacy', 'refused', 'completed'].includes(saved.state)
                    || !Number.isFinite(saved.deadline) || !Number.isFinite(saved.stallAt)) return null;
            const receipt = wipeId(saved.receipt);
            // A new document cannot know how the old document's in-flight request ended.
            const state = saved.state === 'sending' || (!receipt && ['accepted', 'completed'].includes(saved.state)) ? 'unknown' : saved.state;
            const a = { stream, receipt, state, deadline: saved.deadline, stallAt: saved.stallAt,
                timedOut: saved.timedOut === true };
            entries.set(stream, a);
            return a;
        };
        function save(a) {
            entries.set(a.stream, a);
            let durable = false;
            try {
                root.sessionStorage.setItem(key(a.stream), JSON.stringify({
                    receipt: a.receipt, state: a.state, deadline: a.deadline, stallAt: a.stallAt, timedOut: a.timedOut === true,
                }));
                durable = true;
            } catch { /* only start if Back can retain evidence of the request */ }
            for (const notify of listeners) notify();
            return durable;
        }
        const book = { get, save, listen(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
        wipeBooks.set(owner, book);
        return book;
    }
    const tracking = (a) => a && (a.state === 'sending' || a.state === 'accepted');
    function messageOf(a) {
        if (!a) return '';
        const stalled = Date.now() >= a.stallAt;
        switch (a.state) {
        case 'sending': return stalled ? 'Still waiting for the wipe request to be accepted…' : 'Sending wipe request…';
        case 'accepted': return stalled ? 'Wipe stalled — still waiting for the reset.' : 'Wipe requested — waiting for the reset.';
        case 'completed': return 'Sandbox wiped.';
        case 'legacy': return 'Wipe accepted, but this server cannot confirm it. Check the sandbox.';
        case 'refused': return a.message || 'Wipe was rejected. No retry was sent.';
        default: return a.timedOut ? 'Wipe not confirmed: timed out. Check the sandbox.' : 'Wipe outcome unknown. Check the sandbox.';
        }
    }

    function mount(container, opts = {}) {
        const d = container.ownerDocument || document;
        styles(d);
        const o = { ...opts };
        const h = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
        // Network's frame relay on a site; an explicit base reaches Codes itself (a test, or the extension's panel).
        const direct = o.base ? String(o.base).replace(/\/+$/, '') : '';
        const frameBase = String(o.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const endpoint = (path) => (direct ? direct + path : frameBase + path.replace(/^\/api\/v1\/me\/agent-view/, '/agent-view'));
        let gone = false, timer = 0, busy = false, agent = null, frameUrl = null, lastFrame = '';
        // One poll at a time. Full control replies can include stale values for other controls.
        const controls = {
            pause: { keys: ['paused', 'paused_by', 'paused_by_role'], known: (a) => typeof a.paused === 'boolean' },
            mute: { keys: ['voice_muted'], known: (a) => typeof a.voice_muted === 'boolean' },
            curtain: { keys: ['curtain'], known: (a) => typeof a.curtain?.up === 'boolean' },
        };
        const pending = new Set(), errors = new Map(), acknowledged = new Map();
        let generation = 0, revision = 0, viewRead = null, needsRead = true;
        let controlSent = 0, controlApplied = 0; // Keep the disabled reset path's existing read fence.
        const dataOf = (doc) => {
            const value = doc?.agent;
            if (value === null) return null;
            if (typeof value?.id === 'string' && value.id && typeof value.state === 'string' && value.state) return value;
            return undefined;
        };
        const wipes = WIPE_ENABLED ? wipeBook(o.meSubject) : null;
        const attempt = () => wipes?.get(streamId(agent));
        const canWipe = () => !!wipes && WIPE_STREAM.test(streamId(agent)) && agent.state === 'live' && agent.mode === 'chatplays';
        let wipeClock = 0;
        container.innerHTML = '';
        container.classList.add('ovda');
        const stage = h('div', 'ovda-stage');
        const line = h('div', 'ovda-line');
        const step = h('div', 'ovda-meta ovda-step');
        const meta = h('div', 'ovda-meta');
        meta.tabIndex = -1;
        // A control that failed says so in words on the panel: a button's title never shows on a phone.
        const note = h('div', 'ovda-meta ovda-note');
        note.setAttribute('role', 'status');
        const wipeStatus = h('div', 'ovda-meta ovda-wipe-status');
        wipeStatus.setAttribute('role', 'status');
        wipeStatus.tabIndex = -1;
        const acts = h('div', 'ovda-acts');
        const head = h('div', 'ovda-head');
        head.append(line, meta, note, wipeStatus, step, acts);
        const body = h('div');
        body.append(stage, head);
        container.append(body);

        async function api(path, init = {}) {
            const t = typeof o.token === 'function' ? await o.token() : o.token;
            if (!t) throw Object.assign(new Error('Sign in to see your agent'), { status: 401 });
            init.signal?.throwIfAborted();
            const headers = { accept: 'application/json', ...(init.json ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${t}` };
            const r = await fetch(endpoint(path), { ...init, headers, credentials: 'omit', body: init.json ? JSON.stringify(init.body || {}) : undefined });
            const b = await r.json().catch(() => ({}));
            if (!r.ok) throw Object.assign(new Error(b.detail || `HTTP ${r.status}`), { status: r.status, code: b.code || b.error, outcome: b.outcome });
            return b;
        }

        /** The still is behind the person's token, so it is read here and shown as a local object URL. */
        function still(url) {
            if (!url || frameUrl === url) return;
            frameUrl = url;
            Promise.resolve(typeof o.token === 'function' ? o.token() : o.token).then((t) => (t
                ? fetch(endpoint('/api/v1/me/agent-view/frame'), { headers: { authorization: `Bearer ${t}`, accept: 'image/jpeg, image/webp' }, credentials: 'omit' })
                : null))
                .then((r) => (r && r.ok ? r.blob() : null))
                .then((blob) => {
                    if (!blob || gone || frameUrl !== url) return;
                    const next = URL.createObjectURL(blob);
                    const img = h('img', 'ovda-still');
                    img.alt = 'The last frame of your agent';
                    img.src = next;
                    img.decoding = 'async';
                    const old = stage.querySelector('img.ovda-still');
                    if (old) { stage.removeChild(old); }
                    stage.append(img);
                    if (lastFrame) URL.revokeObjectURL(lastFrame);
                    lastFrame = next;
                })
                .catch(() => { /* no still: the line says enough */ });
        }

        function paint() {
            if (gone) return;
            const has = !!agent;
            const focus = acts.contains(d.activeElement) ? d.activeElement : null;
            const focusedAction = focus && focus.getAttribute('data-act');
            const a = attempt();
            const notice = messageOf(a);
            if (wipeStatus.textContent !== notice) wipeStatus.textContent = notice;
            const failure = has ? [...errors.values()].at(-1) || '' : '';
            if (note.textContent !== failure) note.textContent = failure;
            container.classList.toggle('on', has || !!notice);
            // Hand off before removal; the browser may choose another button if a focused action disappears.
            if (focusedAction === 'wipe' && (!canWipe() || focus.dataset.stream !== streamId(agent))) {
                if (notice) wipeStatus.focus({ preventScroll: true });
                else if (has) meta.focus({ preventScroll: true });
            }
            const restoreFocus = () => {
                if (!focus || (d.activeElement && d.activeElement !== d.body && d.activeElement !== d.documentElement)) return;
                const replacement = focusedAction && [...acts.querySelectorAll('[data-act]')].find((b) =>
                    b.dataset.act === focusedAction && b.dataset.stream === focus.dataset.stream);
                if (replacement) replacement.focus({ preventScroll: true });
                else if (notice) wipeStatus.focus({ preventScroll: true });
                else if (has) meta.focus({ preventScroll: true });
                else {
                    const panel = container.closest('[role="region"]');
                    if (panel) {
                        if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
                        panel.focus({ preventScroll: true });
                    }
                }
            };
            if (!has) { stage.innerHTML = ''; stage.hidden = true; line.innerHTML = ''; meta.textContent = ''; step.hidden = true; acts.innerHTML = ''; restoreFocus(); return; }

            const live = agent.state === 'live';
            const ended = agent.state === 'ended';
            container.classList.toggle('is-ended', ended);
            // The picture: the live embed when there is one, else the still.
            const embed = typeof agent.embed_url === 'string' && EMBED.test(agent.embed_url) ? agent.embed_url : null;
            const shown = stage.querySelector('iframe');
            if (embed && (!shown || shown.getAttribute('src') !== embed)) {
                stage.innerHTML = '';
                const f = h('iframe', 'ovda-frame');
                f.src = embed;
                f.title = 'Your agent\'s screen';
                f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
                f.setAttribute('referrerpolicy', 'no-referrer');
                stage.append(f);
            } else if (!embed) {
                if (shown) stage.innerHTML = '';
                if (agent.last_frame_url) still(agent.last_frame_url);
                else if (!ended && !stage.querySelector('img, .ovda-wait')) stage.append(h('div', 'ovda-wait', 'Waiting for the desk'));
            }
            // A session that ended and left no picture has no stage: a black box saying "Nothing to show" told nobody
            // anything (the owner, 2026-11-10). The line under it still says what it was and how long it worked.
            stage.hidden = ended && !embed && !agent.last_frame_url && !stage.querySelector('img');

            // The line: what it is doing, one row.
            line.innerHTML = '';
            line.append(h('span', `dot ${live ? 'live' : 'off'}`));
            const title = h('b');
            const url = agent.task && /^https:\/\//.test(String(agent.task.url || '')) ? agent.task.url : (/^https:\/\//.test(String(agent.page_url || '')) ? agent.page_url : null);
            const text = (agent.task && agent.task.title) || agent.title || 'Your agent';
            if (url) { const a = h('a', null, text); a.href = url; a.rel = 'noopener'; a.target = '_blank'; title.append(a); }
            else title.textContent = text;
            line.append(title);

            const current = agent.current_step;
            step.textContent = current && typeof current.title === 'string' && current.title.trim()
                ? `Step: ${current.title} · ${current.status || 'started'}` : '';
            step.hidden = !step.textContent;

            // The meta: the state, the viewers, the curtain, the worked time.
            meta.textContent = '';
            const bits = [live ? 'Live' : ended ? 'Ended' : 'Waiting for the desk'];
            if (live && agent.viewers > 0) bits.push(`${agent.viewers} watching`);
            if (agent.paused) bits.push(agent.paused_by ? `Paused by @${agent.paused_by}` : 'Paused');
            if (live && agent.curtain && agent.curtain.up) bits.push('Private screen');
            bits.push(`worked ${mins(agent.worked_seconds)}`);
            meta.textContent = bits.join(' · ');

            // S5: the controls, for the owner (the Dock is their own view, so resume is always theirs).
            // Wipe (S6) joins them for a chatplays stream: it stops the run and resets its sandbox (item 31
            // parity; the Live matrix records it as the Dock's missing control until Codes#772 + this button).
            // Don't detach the focused Wipe button just to update its label or a neighboring control.
            const existingWipe = acts.querySelector('button[data-act="wipe"]');
            const keepWipe = canWipe() && existingWipe && existingWipe.dataset.stream === streamId(agent)
                ? existingWipe : null;
            for (const child of [...acts.children]) if (child !== keepWipe) child.remove();
            const addAction = (b, before = null) => {
                b.dataset.stream = streamId(agent);
                if (pending.has(b.dataset.act)) b.setAttribute('aria-disabled', 'true');
                if (errors.has(b.dataset.act)) b.title = errors.get(b.dataset.act);
                acts.insertBefore(b, before);
            };
            const beforeWipe = (b) => addAction(b, keepWipe);
            if (!ended) {
                const pause = h('button', null);
                pause.type = 'button';
                pause.dataset.act = 'pause';
                pause.innerHTML = `${svg(agent.paused ? G.play : G.pause)}${agent.paused ? 'Resume' : 'Pause'}`;
                pause.title = agent.paused && agent.paused_by ? `Paused by @${agent.paused_by}` : 'Pause the agent at the next safe point';
                beforeWipe(pause);
            }
            if (live && !(agent.curtain && agent.curtain.up)) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'curtain';
                b.innerHTML = `${svg(G.eye)}Curtain now`;
                b.title = 'Hide the screen now; your desk lifts it when it is clear';
                beforeWipe(b);
            }
            if (!ended) {
                const mute = h('button', null);
                mute.type = 'button';
                mute.dataset.act = 'mute';
                mute.innerHTML = `${svg(agent.voice_muted ? G.sound : G.mute)}${agent.voice_muted ? 'Unmute' : 'Mute'}`;
                mute.title = agent.voice_muted ? 'Let the agent speak again' : 'Mute the agent\'s voice';
                beforeWipe(mute);
            }
            if (!ended) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'end';
                b.innerHTML = `${svg(G.stop)}End`;
                beforeWipe(b);
            }
            if (canWipe()) {
                const b = keepWipe || h('button', null);
                b.type = 'button';
                b.dataset.act = 'wipe';
                b.dataset.stream = streamId(agent);
                const waiting = tracking(a);
                const complete = a?.state === 'completed';
                const uncertain = a?.state === 'unknown' || a?.state === 'legacy';
                const retry = a?.state === 'refused';
                b.innerHTML = svg(G.wipe) + (waiting ? 'Wiping…' : complete ? 'Wiped' : uncertain ? 'Wipe unconfirmed' : retry ? 'Wipe retry' : 'Wipe');
                if (waiting || complete || uncertain) b.setAttribute('aria-disabled', 'true'); // Keep the keyboard's place.
                else b.removeAttribute('aria-disabled');
                b.title = notice || 'Stop the chat-plays run now and reset its sandbox';
                if (!keepWipe) acts.append(b);
            }
            // 4.154.0: Float puts the agent's screen in a floating card (overlay.js) that stays on screen as the person
            // moves around this site and on to other OpenVibe sites, so the Dock can close while they watch.
            if (embed && !ended) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'float';
                b.innerHTML = `${svg(G.float)}Float`;
                b.title = FLOAT_TITLE;
                addAction(b);
            }
            if (agent.page_url && /^https:\/\/openvibe\.live\//.test(agent.page_url)) {
                const a = h('a');
                a.href = agent.page_url;
                a.target = '_blank';
                a.rel = 'noopener';
                a.setAttribute('aria-label', 'Open the stream on OpenVibe.Live');
                a.title = 'Open the stream on OpenVibe.Live';
                a.innerHTML = svg(G.open);
                a.dataset.act = 'open-stream';
                addAction(a);
            }
            restoreFocus();
        }

        function updateView(next, beforeRead = revision) {
            if (gone || next === undefined) return;
            const sameRun = next && agent && streamId(next) === streamId(agent)
                && (next.state === 'ended') === (agent.state === 'ended');
            if (sameRun) {
                next = { ...next };
                for (const [action, { keys, known }] of Object.entries(controls)) {
                    // Keep changes acknowledged since this read started; a later read can report a new state.
                    if ((acknowledged.get(action) || 0) > beforeRead || (!known(next) && known(agent))) {
                        for (const key of keys) next[key] = agent[key];
                    }
                }
            } else {
                generation++;
                pending.clear();
                errors.clear();
                acknowledged.clear();
            }
            agent = next;
            needsRead = false;
            reconcileWipe();
            syncWipe();
        }

        function reconcileWipe() {
            const a = attempt();
            if (a?.receipt && (tracking(a) || a.state === 'unknown')
                    && wipeId(agent.wipe_request_id) === a.receipt && agent.wipe_requested_at === null
                    && typeof agent.wiped_at === 'string' && Number.isFinite(Date.parse(agent.wiped_at))) {
                finishWipe(a, 'completed');
            }
        }

        function syncWipe() {
            clearTimeout(wipeClock);
            if (gone) return;
            const a = attempt(), now = Date.now();
            if (tracking(a) && now >= a.deadline) {
                a.timedOut = true;
                finishWipe(a, 'unknown');
                return;
            }
            paint();
            if (tracking(a)) wipeClock = setTimeout(syncWipe, Math.max(0, Math.min(a.deadline, a.stallAt > now ? a.stallAt : Infinity) - now));
            schedule();
        }

        async function refresh() {
            if (gone || busy) return;
            if (typeof o.active === 'function' && !o.active()) { schedule(); return; }
            busy = true;
            clearTimeout(timer);
            const beforeRead = revision, run = generation, priorReset = controlApplied;
            const read = viewRead = new AbortController();
            let budget;
            try {
                const timeout = new Promise((_, reject) => {
                    budget = setTimeout(() => { read.abort(); reject(new Error('Agent status timed out')); }, 8000);
                });
                const doc = await Promise.race([api('/api/v1/me/agent-view', { signal: read.signal }), timeout]);
                if (gone || read.signal.aborted || run !== generation || priorReset !== controlApplied) return;
                const next = dataOf(doc);
                if (next === undefined) needsRead = true;
                else updateView(next, beforeRead);
            } catch (e) {
                if (gone || run !== generation || priorReset !== controlApplied) return;
                if (e?.status === 401 || e?.status === 403) updateView(null);
                else needsRead = true; // A temporary failure is not proof the active stream went away.
            } finally {
                clearTimeout(budget);
                viewRead = null;
                busy = false;
                schedule();
            }
        }
        function schedule() {
            clearTimeout(timer);
            const a = attempt();
            if (!gone && (needsRead || (agent && (agent.state !== 'ended' || tracking(a) || (a?.state === 'unknown' && a.receipt))))) {
                timer = setTimeout(refresh, tracking(a) ? WIPE_POLL_MS : POLL_MS);
            }
        }

        // Only a refusal (a 4xx) says a control did not work. No answer, a timeout or a 5xx may come after Live applied it:
        // Codes answers 502 when the view it reads again after the control fails, so that is "not confirmed".
        const unconfirmed = (e) => !(e?.status >= 400 && e.status < 500 && e.status !== 408);

        async function control(what, btn, body = {}) {
            if (!agent || agent.state === 'ended' || !btn || btn.disabled
                    || btn.dataset.stream !== streamId(agent) || pending.has(what)) return;
            const run = generation, priorReset = controlApplied, label = btn.textContent.trim() || what, stream = streamId(agent);
            const current = () => !gone && run === generation && priorReset === controlApplied;
            pending.add(what);
            errors.delete(what);
            note.textContent = [...errors.values()].at(-1) || '';
            btn.setAttribute('aria-disabled', 'true');
            let recheck = false;
            try {
                // End cannot be undone, and Codes ends whichever stream is current: read it again first, and send End only
                // while the stream on screen is still the current one. Every control also names that stream (stream_id).
                if (what === 'end') {
                    let now;
                    try { now = dataOf(await api('/api/v1/me/agent-view')); } catch { now = undefined; }
                    if (!current()) return;
                    if (now === undefined) { errors.set(what, 'End was not sent: your stream could not be checked. Try again.'); return; }
                    if (!now || streamId(now) !== stream || now.state === 'ended') {
                        const moved = now && streamId(now) !== stream && now.state !== 'ended';
                        if (now && streamId(now) === stream) frameUrl = '';
                        updateView(now);
                        if (moved) { errors.set(what, 'End was not sent: another stream is current now. Check it before you end it.'); paint(); }
                        return;
                    }
                }
                const doc = await api(`/api/v1/me/agent-view/${what}`, { method: 'POST', json: true, body: { ...body, stream_id: stream } });
                if (!current()) return;
                const next = dataOf(doc);
                if (next && streamId(next) === streamId(agent)) {
                    if (what === 'end' && next.state === 'ended') {
                        frameUrl = '';
                        updateView(next);
                        return;
                    }
                    const fields = controls[what];
                    if (fields && next.state !== 'ended' && fields.known(next)) {
                        for (const key of fields.keys) agent[key] = next[key];
                        acknowledged.set(what, ++revision);
                        return;
                    }
                }
                // An empty, mismatched or partial action reply cannot retire or replace this view.
                // Let the next status read settle it rather than borrowing another snapshot.
                needsRead = true;
            } catch (e) {
                if (!gone && run === generation) {
                    recheck = unconfirmed(e) || e?.status === 409;
                    errors.set(what, unconfirmed(e)
                        ? `${label} could not be confirmed: ${e?.message || 'no answer.'}`
                        : `${label} did not work: ${e?.message || 'try again.'}`);
                }
            } finally {
                if (!gone && run === generation) {
                    pending.delete(what);
                    paint();
                    // What happened is what the stream reports now: read it at once rather than at the next poll.
                    if (recheck) needsRead = true;
                    if (recheck && !busy) refresh();
                    else schedule();
                }
            }
        }

        function finishWipe(a, state, message) {
            if (wipes.get(a.stream) !== a || a.state === 'completed') return;
            Object.assign(a, { state, message });
            wipes.save(a);
        }

        async function wipe(btn) {
            const stream = btn?.dataset.stream;
            const prior = attempt();
            // A stream can be retried only after a definite refusal; never retarget or retry an ambiguous request.
            if (gone || !canWipe() || !btn || !acts.contains(btn) || btn.getAttribute('aria-disabled') === 'true'
                    || stream !== streamId(agent) || (prior && prior.state !== 'refused')) return;
            const confirmMs = Number(o.wipeConfirmMs) > 0 ? Number(o.wipeConfirmMs) : 20000;
            const stallMs = Number(o.wipeStallMs) > 0 ? Number(o.wipeStallMs) : 6000;
            controlApplied = ++controlSent; // A GET or control already in flight isn't the outcome of this request.
            const now = Date.now();
            const a = { stream, state: 'sending', receipt: null, deadline: now + confirmMs, stallAt: now + stallMs };
            if (!wipes.save(a)) {
                finishWipe(a, 'refused', 'Wipe is unavailable because this page cannot keep its request status.');
                return;
            }
            try {
                const doc = await api('/api/v1/me/agent-view/wipe', { method: 'POST', redirect: 'error', json: true, body: { stream_id: stream } });
                // The response belongs to the recorded request, not whatever panel or stream is visible now.
                if (wipes.get(stream) !== a || a.state === 'completed') return;
                const returnedStream = doc.stream_id == null ? streamId(doc.agent) : doc.stream_id;
                if (returnedStream !== stream || doc.outcome === 'unknown') return finishWipe(a, 'unknown');
                const receipt = doc.outcome === 'accepted' && wipeId(doc.wipe_request_id);
                if (!receipt) return finishWipe(a, doc.wipe_request_id == null && (doc.outcome === 'accepted' || doc.outcome == null) ? 'legacy' : 'unknown');
                a.receipt = receipt;
                if (a.state !== 'unknown') a.state = 'accepted';
                wipes.save(a);
                if (!gone) { reconcileWipe(); refresh(); }
            } catch (e) {
                if (e?.status === 404 && !direct && (!e.code || e.code === 'not found')) {
                    finishWipe(a, 'refused', 'Wipe is not available through this site. No retry was sent.');
                } else if (e?.status >= 400 && e.status < 500 && e.status !== 408 && e.outcome !== 'unknown') {
                    finishWipe(a, 'refused', 'Wipe rejected: ' + e.message);
                } else finishWipe(a, 'unknown');
            }
        }

        acts.addEventListener('click', (e) => {
            const b = e.target.closest('button[data-act]');
            if (!b) return;
            if (b.dataset.act === 'pause') control('pause', b, { paused: !(agent && agent.paused) });
            else if (b.dataset.act === 'curtain') control('curtain', b);
            else if (b.dataset.act === 'mute') control('mute', b, { muted: !(agent && agent.voice_muted) });
            else if (b.dataset.act === 'end') control('end', b);
            else if (b.dataset.act === 'wipe') wipe(b);
            else if (b.dataset.act === 'float') floatIt(b);
        });

        function floatIt(btn) {
            const embed = agent && typeof agent.embed_url === 'string' && EMBED.test(agent.embed_url) ? agent.embed_url : null;
            const nav = root.OpenVibeNavbar, run = generation;
            // Like the other controls, a failed Float is words on the panel (a phone never shows a title), for this stream only.
            const failed = (why) => {
                if (gone || run !== generation) return;
                errors.set('float', `Float did not work: ${why}`);
                paint();
            };
            errors.delete('float');
            note.textContent = [...errors.values()].at(-1) || '';
            btn.title = FLOAT_TITLE;
            if (!embed || !nav || typeof nav.overlay !== 'function') { failed('floating is not available on this page.'); return; }
            const pageUrl = agent.page_url && /^https:\/\/openvibe\.live\//.test(agent.page_url) ? agent.page_url : null;
            new Promise((ok) => ok(nav.overlay({ id: 'agent', src: embed, title: (agent.task && agent.task.title) || agent.title || 'Your agent', live: agent.state === 'live', href: pageUrl || undefined })))
                .then((card) => {
                    if (!card) { failed('try again.'); return; }
                    if (root.OpenVibeDock && typeof root.OpenVibeDock.close === 'function') root.OpenVibeDock.close();
                })
                .catch(() => failed('try again.'));
        }

        const unlisten = wipes?.listen(syncWipe);
        refresh();
        return { refresh, destroy() { gone = true; unlisten?.(); clearTimeout(timer); clearTimeout(wipeClock); if (viewRead) viewRead.abort(); if (lastFrame) URL.revokeObjectURL(lastFrame); container.innerHTML = ''; container.classList.remove('ovda'); } };
    }

    root.OpenVibeDockAgent = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
