// ═══════════════════════════════════════════════════════════════
// OpenVibe — the Dock's Actor block (Actor v3 plan, stage A3; redrawn 2026-11-10)
//
// Your Actor at the top of the Dock's Agents tab, on every OpenVibe site. dock.js loads this file the first time that
// tab opens:
//   OpenVibeDockActor.mount(container, { token, base, active })  → { refresh(), destroy() }
//
// It reads OpenVibe.Actor's GET /api/v1/me/actor with the person's Network token (scope actor.me.read); the answers,
// pause, resume and tell are POSTs with actor.me.write. On a site every call goes through Network's same-origin relay
// (/api/frame/actor…) because every site's connect-src allows openvibe.network and refuses openvibe.actor; `base`
// reaches Actor itself in a test, and `frameBase` names the relay. Nothing is asked without a token.
//
// The look (the owner, 2026-11-10: "more intuitive, minimalist, elegant"): one row and one line to type in.
//   - Who: the face with a ring in the colour of its state, the name, and one quiet line (the state, today's spend
//     against the cap). The row is the way to the Actor's page; there is no separate "Open".
//   - One action beside it, the one that fits: "Resume" in the accent when it is paused, a quiet pause when it runs.
//   - What it does, only when there is something to say: the step it is on (a soft pulse), what it looks at, the
//     steps before it, and what comes next, as a short line of dots. A paused Actor shows none of this: the row says it.
//   - What it asks you, with its own buttons, in the warning tone (a lean and a glow, never a bar).
//   - One field to tell it something, with send inside the field.
// A person with no Actor sees nothing here. Everything people or the Actor wrote is set as text, never markup. The
// block is built once: a refresh repaints what changed and never touches the line being typed. Every control is 44 px.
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

    if (typeof document === 'undefined' || root.OpenVibeDockActor) return;

    const POLL_MS = 15000;
    const ACTOR_REV = { 'ov-window.js': '2bdef0b671fe', 'agent-sheet.js': '92d7b91a52db', 'dock-actor.css': '0850016249f9' };
    const SCRIPT_BASE = document.currentScript && document.currentScript.src ? new URL('.', document.currentScript.src).href : '/shared/';
    const STATE = { working: 'Working', resting: 'Resting', paused: 'Paused', waiting: 'Waiting for you' };
    // The lines Actor sends as "the current step" when there is none: the state already says them.
    const NOT_A_STEP = /^(paused|resting\b.*)\.?$/i;
    const ICON = {
        play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.6v12.8a.9.9 0 0 0 1.37.77l10.3-6.4a.9.9 0 0 0 0-1.54l-10.3-6.4a.9.9 0 0 0-1.37.77z" fill="currentColor"/></svg>',
        pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/></svg>',
        go: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>',
        send: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5.5M6 11l6-6 6 6"/></svg>',
        ask: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 9.3a2.9 2.9 0 1 1 4.4 2.5c-.9.6-1.6 1.2-1.6 2.3"/><path d="M12 17.6v.1"/></svg>',
        past: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 5v3.6h3.6"/><path d="M12 8.2V12l2.6 1.7"/></svg>',
    };

    function styles(doc) { cssLink('ovdac-styles', 'dock-actor.css', ACTOR_REV['dock-actor.css'], doc); }

    const money = (n) => { const v = Number(n) || 0; return v < 0.01 && v > 0 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`; };
    /** "in 40 min", "in 3 h", "tomorrow": when the next goal is due; '' when unknown or already due. */
    function due(at, now = Date.now()) {
        const t = Date.parse(at || '');
        if (!Number.isFinite(t)) return '';
        const min = Math.round((t - now) / 60000);
        if (min < 1) return '';
        if (min < 60) return `in ${min} min`;
        if (min < 24 * 60) return `in ${Math.round(min / 60)} h`;
        return min < 48 * 60 ? 'tomorrow' : `in ${Math.round(min / 1440)} days`;
    }

    function mount(container, opts = {}) {
        const d = container.ownerDocument || document;
        styles(d);
        const o = { ...opts };
        const h = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
        const icon = (name) => { const t = d.createElement('template'); t.innerHTML = ICON[name]; return t.content.firstChild; };
        const tip = (n, text) => { if (root.OVTip) n.setAttribute('data-ov-tip', text); else n.title = text; };
        let gone = false, timer = 0, busy = false, shown = false, last = '', actor = null, noteTimer = 0;
        container.replaceChildren();
        container.classList.add('ovdac');
        // Network's frame relay on a site; an explicit base reaches Actor itself (a test).
        const direct = o.base ? String(o.base).replace(/\/+$/, '') : '';
        const frameBase = String(o.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const endpoint = (path) => (direct ? direct + '/api/v1/me/actor' + path : frameBase + '/actor' + path);
        // The way to the Actor's page is a navigation, never a fetch: Actor's own site, wherever the API is.
        const openBase = direct || 'https://openvibe.actor';

        async function api(path, init = {}) {
            const t = typeof o.token === 'function' ? await o.token() : o.token;
            if (!t) throw Object.assign(new Error('Sign in to use your Actor'), { status: 401 });
            const headers = { accept: 'application/json', ...(init.json ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${t}` };
            const r = await fetch(endpoint(path), { method: init.method || 'GET', headers, credentials: 'omit', body: init.json ? JSON.stringify(init.body || {}) : undefined });
            const b = await r.json().catch(() => ({}));
            if (!r.ok) throw Object.assign(new Error(b.detail || `HTTP ${r.status}`), { status: r.status });
            return b;
        }

        function stateOf(a) {
            if (Array.isArray(a.asks) && a.asks.length) return 'waiting';
            return STATE[a.status] ? a.status : 'paused';
        }

        // ── The parts, built once ────────────────────────────────────────────────────────────────────────────────
        const head = h('div', 'ovdac-head');
        const id = h('a', 'ovdac-id'); id.href = openBase + '/you'; id.target = '_blank'; id.rel = 'noopener';
        function loadScript(file, ready) {
            if (ready()) return Promise.resolve(true);
            return new Promise((resolve) => {
                const sid = `ovdac-${file}`;
                let script = d.getElementById(sid);
                if (!script) { script = d.createElement('script'); script.id = sid; script.src = SCRIPT_BASE + file + (ACTOR_REV[file] ? `?v=${ACTOR_REV[file]}` : ''); script.async = true; d.head.appendChild(script); }
                script.addEventListener('load', () => resolve(!!ready()), { once: true });
                script.addEventListener('error', () => resolve(false), { once: true });
            });
        }
        // The row opens its sheet (agent-sheet.js in the one window: now, asks, work, schedule, memory, computer); the
        // Actor's page is the sheet's "Open". A modified click, or a sheet that cannot load, goes to the page as before.
        id.addEventListener('click', async (e) => {
            if (!actor || !(actor.agent_id || actor.id) || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
            e.preventDefault();
            const ok = (await Promise.all([loadScript('ov-window.js', () => !!root.OVWindow), loadScript('agent-sheet.js', () => !!root.OVAgentSheet)])).every(Boolean);
            if (!ok) { d.defaultView.open(id.href, '_blank', 'noopener'); return; }
            root.OVAgentSheet.open({ kind: 'actor', id: actor.agent_id || actor.id, name: actor.name || 'Your Actor', token: o.token,
                frameBase: o.frameBase, base: direct || null, from: id, openHref: openBase + '/you' });
        });
        const face = h('span', 'ovdac-face');
        const who = h('span', 'ovdac-who');
        const name = h('span', 'ovdac-name'); const nameText = h('span'); name.append(nameText, icon('go'));
        const line = h('span', 'ovdac-line'); const stateText = h('span', 'ovdac-state'); const spend = h('span', 'ovdac-spend'); line.append(stateText, spend);
        who.append(name, line); id.append(face, who);
        const go = h('button', 'ovdac-go'); go.type = 'button';
        go.addEventListener('click', () => {
            if (!actor) return;
            const paused = actor.status === 'paused';
            act(paused ? '/resume' : '/pause', {}, go, paused ? 'Resumed.' : 'Paused.');
        });
        head.append(id, go);

        const rail = h('ul', 'ovdac-rail'); rail.hidden = true;
        const askBox = h('div', 'ovdac-ask'); askBox.hidden = true;

        const form = h('form', 'ovdac-tell');
        const input = h('input'); input.type = 'text'; input.maxLength = 2000; input.autocomplete = 'off'; input.enterKeyHint = 'send';
        input.placeholder = 'Tell your Actor something'; input.setAttribute('aria-label', 'Tell your Actor something');
        const send = h('button', 'ovdac-send'); send.type = 'submit'; send.setAttribute('aria-label', 'Send'); send.append(icon('send'));
        input.addEventListener('input', () => form.classList.toggle('has-text', !!input.value.trim()));
        form.append(input, send);
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const text = input.value.trim();
            if (!text) { input.focus(); return; }
            const paused = actor && actor.status === 'paused';
            act('/tell', { text }, send, paused ? 'Sent. Your Actor reads it once you resume it.' : 'Sent. Your Actor reads it at its next step.')
                .then((ok) => { if (ok) { input.value = ''; form.classList.remove('has-text'); } });
        });

        const foot = h('div', 'ovdac-foot');
        // 4.238.0 (the owner, 11-13: a "Recent history" line was a waste of space): a clock in the Actor's own row.
        const past = h('button', 'ovdac-past'); past.type = 'button'; past.setAttribute('aria-expanded', 'false'); past.append(icon('past'));
        past.setAttribute('aria-label', 'Your Actor\'s recent steps'); past.setAttribute('data-ov-tip', 'Recent steps');
        head.insertBefore(past, go);
        const note = h('div', 'ovdac-note'); note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
        const hist = h('ul', 'ovdac-hist'); hist.hidden = true;
        foot.append(note);
        // The button that opens the list closes it.
        past.addEventListener('click', async () => {
            if (!hist.hidden) { hist.hidden = true; past.setAttribute('aria-expanded', 'false'); return; }
            past.disabled = true; past.classList.add('is-busy');
            const one = (text) => { hist.replaceChildren(h('li', '', text)); };
            try {
                const t = typeof o.token === 'function' ? await o.token() : o.token;
                if (!t) throw new Error('Sign in to read history.');
                const url = String(o.networkBase || 'https://openvibe.network').replace(/\/+$/, '') + '/api/v1/history/agents/recent?limit=10';
                const response = await fetch(url, { headers: { accept: 'application/json', authorization: `Bearer ${t}` }, credentials: 'omit' });
                const result = await response.json().catch(() => null);
                if (gone) return;
                // Network refuses with 403 { error: 'paused' } while the person's history is paused and
                // { error: 'not_allowed' } while the agent setting is off; a pause is not a setting to turn on. The same
                // lines as the Companion's copy (OpenVibe.Extensions browser/shared/dock-actor.js).
                if (response.status === 403 && result && result.error === 'paused') one('Your history is paused. Turn it back on in My settings to allow this read.');
                else if (response.status === 403) one('Your agent history setting is off. Turn it on in My settings to allow this read.');
                else if (!response.ok || !result || !Array.isArray(result.items)) one('Recent history is unavailable.');
                else {
                    // A 200 that is not a list is a failure, never "No recent history".
                    const items = result.items.slice(0, 10);
                    if (!items.length) one('No recent history.');
                    else hist.replaceChildren(...items.map((x) => { const li = h('li'); li.append(h('b', '', String(x.type || '')), d.createTextNode(String(x.title || ''))); return li; }));
                }
            } catch { if (gone) return; one('Recent history is unavailable.'); }
            finally { past.disabled = false; past.classList.remove('is-busy'); }
            if (gone) return;
            hist.hidden = false; past.setAttribute('aria-expanded', 'true');
        });

        /** One line under the field: what just happened. A good word goes by itself after a moment; a problem stays. */
        function say(text, tone) {
            clearTimeout(noteTimer);
            note.textContent = text || '';
            note.className = 'ovdac-note' + (tone ? ` is-${tone}` : '');
            if (text && tone === 'ok') noteTimer = setTimeout(() => { note.textContent = ''; note.className = 'ovdac-note'; }, 6000);
        }

        // ── A refresh repaints the row, the steps and the ask; the field and the history stay as they are ────────
        function paint(a) {
            if (!a || (a.enabled === false && !a.id)) {
                actor = null; shown = false; last = '';
                container.replaceChildren(); container.classList.remove('on'); container.removeAttribute('data-state');
                return;
            }
            actor = a;
            if (!shown) { container.replaceChildren(head, rail, askBox, form, foot, hist); container.classList.add('on'); shown = true; }
            const sig = JSON.stringify([a.name, a.status, a.avatar, a.brain, a.caps, a.now, a.asks]);
            if (sig === last) return;
            last = sig;
            const state = stateOf(a), now = a.now || {};
            container.setAttribute('data-state', state);

            // Who, and the one line about it.
            const label = String(a.name || 'Your Actor');
            const pic = a.avatar && typeof a.avatar.url === 'string' && /^https:\/\//.test(a.avatar.url) ? a.avatar.url : '';
            if (pic) { const img = h('img'); img.alt = ''; img.src = pic; face.replaceChildren(img); } else face.replaceChildren(d.createTextNode(label.trim().charAt(0).toUpperCase() || 'A'));
            nameText.textContent = label;
            id.setAttribute('aria-label', `${label}, ${STATE[state]}. Open your Actor's page`);
            stateText.textContent = STATE[state];
            const cap = a.caps && Number(a.caps.usd) > 0 ? ` of ${money(a.caps.usd)}` : '';
            spend.textContent = `${money(now.cost_today)}${cap} today`;
            tip(spend, `Model: ${a.brain && a.brain !== 'auto' ? a.brain : 'Auto'}`);

            // The one action that fits.
            const paused = a.status === 'paused';
            go.className = 'ovdac-go' + (paused ? ' is-main' : '');
            go.replaceChildren(icon(paused ? 'play' : 'pause'), h('span', paused ? '' : 'sr', paused ? 'Resume' : 'Pause'));
            tip(go, paused ? 'Your Actor does nothing until you resume it' : 'Pause your Actor');

            // What it does: the step it is on, the steps before it, what comes next. Nothing when there is nothing to say.
            const asks = Array.isArray(a.asks) ? a.asks : [];
            const ask = asks[0];
            const step = String(now.current_step || '').trim();
            const live = a.status === 'working' && step && !NOT_A_STEP.test(step) && !(ask && step === String(ask.text || '').trim()) ? step : '';
            const items = [];
            if (live) {
                const li = h('li', 'is-live'); li.append(d.createTextNode(live));
                const looking = now.looking_at && (now.looking_at.title || now.looking_at);
                if (looking) li.append(h('span', 'ovdac-look', `Looking at ${String(looking)}`));
                items.push(li);
            }
            const before = (Array.isArray(now.last_three_steps) ? now.last_three_steps : []).map((x) => String((x && x.text) || x || '').trim()).filter((t) => t && t !== live).slice(0, 3);
            if (!paused) before.forEach((t) => items.push(h('li', '', t)));
            if (!paused && now.next && (now.next.text || typeof now.next === 'string')) {
                const li = h('li', 'is-next'); const when = due(now.next.at);
                li.append(h('b', '', 'Next: '), d.createTextNode(String(now.next.text || now.next) + (when ? `, ${when}` : '')));
                items.push(li);
            }
            rail.replaceChildren(...items); rail.hidden = !items.length;

            // The first thing it asks, with its own buttons.
            if (ask) {
                const k = h('div', 'ovdac-ask-k'); const chip = h('i'); chip.append(icon('ask')); k.append(chip, d.createTextNode(`${label} asks`));
                const row = h('div', 'row');
                const options = Array.isArray(ask.options) && ask.options.length ? ask.options : [{ id: 'yes', label: 'Yes' }];
                options.slice(0, 3).forEach((op, i) => {
                    const b = h('button', `ovdac-btn${i === 0 ? ' is-yes' : ''}`, String(op.label || op)); b.type = 'button';
                    b.addEventListener('click', () => act(`/asks/${encodeURIComponent(ask.id)}/answer`, { option: op.id || op }, b, 'Answered.'));
                    row.append(b);
                });
                const no = h('button', 'ovdac-btn is-quiet', 'Not now'); no.type = 'button';
                no.addEventListener('click', () => act(`/asks/${encodeURIComponent(ask.id)}/decline`, {}, no));
                row.append(no);
                askBox.replaceChildren(k, h('p', '', String(ask.text || '')), row);
                if (asks.length > 1) { const more = h('a', 'ovdac-more', `${asks.length - 1} more on your Actor's page`); more.href = openBase + '/you'; more.target = '_blank'; more.rel = 'noopener'; askBox.append(more); }
            } else askBox.replaceChildren();
            askBox.hidden = !ask;
        }

        async function act(path, body, btn, done) {
            if (busy) return false;
            busy = true; if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
            say('');
            try {
                await api(path, { method: 'POST', json: true, body });
                last = '';
                await refresh();
                if (done) say(done, 'ok');
                return true;
            } catch (err) { say(`That did not go through: ${err.message}`, 'bad'); return false; }
            finally { busy = false; if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); } }
        }

        async function refresh() {
            if (gone) return;
            if (o.active && !o.active()) return;
            try { const data = await api(''); if (!gone) paint(data); }
            catch (err) { if (!gone && (err.status === 401 || err.status === 403 || err.status === 404)) paint(null); }
        }
        refresh();
        timer = setInterval(refresh, POLL_MS);
        return { refresh, destroy() { gone = true; clearInterval(timer); clearTimeout(noteTimer); container.replaceChildren(); container.classList.remove('on'); container.removeAttribute('data-state'); } };
    }

    root.OpenVibeDockActor = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
