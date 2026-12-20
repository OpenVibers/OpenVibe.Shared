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
    const CSS_REV = { 'dock-agent.css': '3aec3320baa5' };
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
        // Wipe confirmation, bound to the stream the button was painted for: requested on click,
        // completed only when the view reports a wiped_at past the one on screen at press time.
        let wipeFor = null, wipeState = null, wipeBefore = null, wipeError = '', wipeNoticeFor = null;
        container.innerHTML = '';
        container.classList.add('ovda');
        const stage = h('div', 'ovda-stage');
        const line = h('div', 'ovda-line');
        const step = h('div', 'ovda-meta ovda-step');
        const meta = h('div', 'ovda-meta');
        const acts = h('div', 'ovda-acts');
        const head = h('div', 'ovda-head');
        head.append(line, meta, step, acts);
        const body = h('div');
        body.append(stage, head);
        container.append(body);

        async function api(path, init = {}) {
            const t = typeof o.token === 'function' ? await o.token() : o.token;
            if (!t) throw Object.assign(new Error('Sign in to see your agent'), { status: 401 });
            const headers = { accept: 'application/json', ...(init.json ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${t}` };
            const r = await fetch(endpoint(path), { ...init, headers, credentials: 'omit', body: init.json ? JSON.stringify(init.body || {}) : undefined });
            const b = await r.json().catch(() => ({}));
            if (!r.ok) throw Object.assign(new Error(b.detail || `HTTP ${r.status}`), { status: r.status });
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
            container.classList.toggle('on', has);
            if (!has) { stage.innerHTML = ''; line.innerHTML = ''; meta.textContent = ''; acts.innerHTML = ''; return; }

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
                else if (!ended && !stage.querySelector('img')) stage.append(h('div', 'ovda-wait', 'Waiting for the desk'));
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
            if (wipeFor === agent.id && wipeState === 'requested') bits.push('Wipe requested…');
            else if (wipeFor === agent.id && wipeState === 'stalled') bits.push('Wipe stalled — waiting for the reset');
            else if (wipeFor === agent.id && wipeState === 'completed') bits.push('Sandbox wiped');
            else if (wipeState === 'failed' && (wipeFor === agent.id || wipeNoticeFor === agent.id)) bits.push('Wipe not confirmed');
            bits.push(`worked ${mins(agent.worked_seconds)}`);
            meta.textContent = bits.join(' · ');

            // S5: the controls, for the owner (the Dock is their own view, so resume is always theirs).
            // Wipe (S6) joins them for a chatplays stream: it stops the run and resets its sandbox (item 31
            // parity; the Live matrix records it as the Dock's missing control until Codes#772 + this button).
            acts.innerHTML = '';
            if (!ended) {
                const pause = h('button', null);
                pause.type = 'button';
                pause.dataset.act = 'pause';
                pause.innerHTML = `${svg(agent.paused ? G.play : G.pause)}${agent.paused ? 'Resume' : 'Pause'}`;
                pause.title = agent.paused && agent.paused_by ? `Paused by @${agent.paused_by}` : 'Pause the agent at the next safe point';
                acts.append(pause);
            }
            if (live && !(agent.curtain && agent.curtain.up)) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'curtain';
                b.innerHTML = `${svg(G.eye)}Curtain now`;
                b.title = 'Hide the screen now; your desk lifts it when it is clear';
                acts.append(b);
            }
            if (!ended) {
                const mute = h('button', null);
                mute.type = 'button';
                mute.dataset.act = 'mute';
                mute.innerHTML = `${svg(agent.voice_muted ? G.sound : G.mute)}${agent.voice_muted ? 'Unmute' : 'Mute'}`;
                mute.title = agent.voice_muted ? 'Let the agent speak again' : 'Mute the agent\'s voice';
                acts.append(mute);
            }
            if (!ended) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'end';
                b.innerHTML = `${svg(G.stop)}End`;
                acts.append(b);
            }
            if (live && agent.mode === 'chatplays') {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'wipe';
                b.dataset.stream = String(agent.id || '');
                if (wipeFor === agent.id && wipeState === 'requested') {
                    b.disabled = true;
                    b.innerHTML = `${svg(G.wipe)}Wiping…`;
                    b.title = 'Wipe requested — waiting for the sandbox reset to confirm';
                } else if (wipeFor === agent.id && wipeState === 'stalled') {
                    b.disabled = true;
                    b.innerHTML = `${svg(G.wipe)}Wiping…`;
                    b.title = 'Wipe stalled — the reset has not confirmed yet';
                } else if (wipeFor === agent.id && wipeState === 'completed') {
                    b.disabled = true;
                    b.innerHTML = `${svg(G.wipe)}Wiped`;
                    b.title = 'The sandbox reset is confirmed';
                } else if (wipeFor === agent.id && wipeState === 'failed') {
                    b.innerHTML = `${svg(G.wipe)}Wipe retry`;
                    b.title = wipeError || 'The wipe was not confirmed. Try again.';
                } else {
                    b.innerHTML = `${svg(G.wipe)}Wipe`;
                    b.title = 'Stop the chat-plays run now and reset its sandbox';
                }
                acts.append(b);
            }
            // 4.154.0: Float puts the agent's screen in a floating card (overlay.js) that stays on screen as the person
            // moves around this site and on to other OpenVibe sites, so the Dock can close while they watch.
            if (embed && !ended) {
                const b = h('button', null);
                b.type = 'button';
                b.dataset.act = 'float';
                b.innerHTML = `${svg(G.float)}Float`;
                b.title = 'Keep watching in a small window that follows you';
                acts.append(b);
            }
            if (agent.page_url && /^https:\/\/openvibe\.live\//.test(agent.page_url)) {
                const a = h('a');
                a.href = agent.page_url;
                a.target = '_blank';
                a.rel = 'noopener';
                a.setAttribute('aria-label', 'Open the stream on OpenVibe.Live');
                a.title = 'Open the stream on OpenVibe.Live';
                a.innerHTML = svg(G.open);
                acts.append(a);
            }
        }

        async function refresh() {
            if (gone || busy) return;
            if (typeof o.active === 'function' && !o.active()) { schedule(); return; }
            busy = true;
            clearTimeout(timer);
            try {
                const doc = await api('/api/v1/me/agent-view');
                if (gone) return;
                agent = doc && doc.agent && typeof doc.agent === 'object' ? doc.agent : null;
                paint();
            } catch (e) {
                // Codes away, or Live away: no stream, and the rest of the tab is untouched.
                if (!gone) { agent = null; paint(); }
            } finally {
                busy = false;
                schedule();
            }
        }
        function schedule() {
            clearTimeout(timer);
            if (!gone && agent && agent.state !== 'ended') timer = setTimeout(refresh, POLL_MS);
        }

        async function control(what, btn, body = {}) {
            if (!btn || btn.disabled) return;
            btn.disabled = true;
            try {
                const doc = await api(`/api/v1/me/agent-view/${what}`, { method: 'POST', json: true, body });
                agent = doc && doc.agent ? doc.agent : agent;
                if (what === 'end') frameUrl = '';
                paint();
            } catch (e) {
                btn.disabled = false;
                btn.title = e.message || 'That did not work. Try again.';
                return;
            }
            if (agent && agent.state !== 'ended') schedule();
        }

        async function wipe(btn) {
            const stream = btn && btn.dataset ? String(btn.dataset.stream || '') : '';
            // Bound to the displayed stream: if the view has moved on (another run selected, ended, or
            // no longer chatplays), wipe nothing — repainting for the current stream is the safe answer.
            if (!agent || !stream || String(agent.id || '') !== stream || agent.state !== 'live' || agent.mode !== 'chatplays') {
                paint();
                return;
            }
            wipeFor = stream;
            wipeState = 'requested';
            wipeError = '';
            wipeBefore = agent.wiped_at || null;
            const pressedAt = Date.now();
            const beforeMs = wipeBefore ? Date.parse(wipeBefore) : NaN;
            const confirmMs = Number(o.wipeConfirmMs) > 0 ? Number(o.wipeConfirmMs) : 20000;
            const stallMs = Number(o.wipeStallMs) > 0 ? Number(o.wipeStallMs) : 6000;
            paint();
            try {
                const doc = await api('/api/v1/me/agent-view/wipe', { method: 'POST', json: true, body: { stream_id: stream } });
                if (doc && doc.agent) agent = doc.agent;
            } catch (e) {
                wipeState = 'failed';
                wipeError = `Wipe rejected: ${(e && e.message) || 'That did not work. Try again.'}`;
                paint();
                return;
            }
            // Requested is not done: the reset is done only when the view reports a wiped_at that is
            // bound to THIS request's receipt — strictly newer than the stamp on screen at press time
            // and not stamped before the press (an older stamp on the stream must never read as this
            // wipe completing). Pending turns stalled, then timed out; a stream change aborts.
            const deadline = pressedAt + confirmMs;
            paint();
            while (!gone && Date.now() < deadline) {
                if (!agent || String(agent.id || '') !== stream) {
                    wipeState = 'failed';
                    wipeError = 'The stream changed — the wipe was not confirmed for the stream on screen.';
                    wipeNoticeFor = agent ? String(agent.id || '') : null;
                    paint();
                    return;
                }
                const t = agent.wiped_at ? Date.parse(agent.wiped_at) : NaN;
                if (Number.isFinite(t) && t >= pressedAt - 2000 && (!Number.isFinite(beforeMs) || t > beforeMs)) {
                    wipeState = 'completed';
                    paint();
                    schedule();
                    return;
                }
                if (wipeState === 'requested' && Date.now() - pressedAt > stallMs) {
                    wipeState = 'stalled';
                    paint();
                }
                await new Promise((ok) => setTimeout(ok, 1200));
                if (gone) return;
                try {
                    const doc = await api('/api/v1/me/agent-view');
                    if (doc && doc.agent) agent = doc.agent;
                } catch { /* keep polling until the deadline */ }
                paint();
            }
            if (wipeFor === stream && (wipeState === 'requested' || wipeState === 'stalled')) {
                wipeState = 'failed';
                wipeError = 'Wipe timed out waiting for the reset confirmation.';
                paint();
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
            const nav = root.OpenVibeNavbar;
            if (!embed || !nav || typeof nav.overlay !== 'function') { btn.title = 'Floating is not available on this page.'; return; }
            const pageUrl = agent.page_url && /^https:\/\/openvibe\.live\//.test(agent.page_url) ? agent.page_url : null;
            nav.overlay({ id: 'agent', src: embed, title: (agent.task && agent.task.title) || agent.title || 'Your agent', live: agent.state === 'live', href: pageUrl || undefined })
                .then((card) => { if (card && root.OpenVibeDock && typeof root.OpenVibeDock.close === 'function') root.OpenVibeDock.close(); })
                .catch(() => { btn.title = 'That did not work. Try again.'; });
        }

        refresh();
        return { refresh, destroy() { gone = true; clearTimeout(timer); if (lastFrame) URL.revokeObjectURL(lastFrame); container.innerHTML = ''; container.classList.remove('ovda'); } };
    }

    root.OpenVibeDockAgent = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
