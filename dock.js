/**
 * openvibe-shared/dock.js — the panels behind the menu's Chat and Vibe tabs: your conversations (Chat), and Vibe, your
 * coding tasks and your agents (Vibe's three parts). 4.220.0 (the owner, 11-12: "there should only be the one unified
 * UI … delete … the old tab system"): the floating Dock — its pill, its card and tab bar, corners, the phone sheet and
 * the window of its own — is gone. The menu (search.js) places these panels with mountInto on every screen.
 *
 *   OpenVibeDock.mount(opts)          a signed-in person's state and counts (navbar.js; null when signed out)
 *   OpenVibeDock.mountInto(host, { tab })   the panel body in the menu ('vibe' | 'code' | 'agent' | 'chats')
 *   OpenVibeDock.mountInto(host, { tab: 'agent', part: 'top' })   4.225.0: only the top of Agents (Now and the
 *                                            timeline, your Actor, the live agent view), for the menu's Vibe, which
 *                                            draws the runs and the Action Center's work itself (ov-run.js)
 *   OpenVibeDock.open({ tab }) / ask({ text }) / share({ text, title })   open the menu there (opts.openMenu)
 * What the old pill said (an agent needs you, agents working, a timer's minutes) goes to opts.status, which navbar.js
 * paints on the bar's menu button.
 */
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
    function ovNetworkAsset(input) {
        return ovNetworkQuiet() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    function ovMentionText(node, raw, refs) {
        const doc = node.ownerDocument || document;
        if (!Array.isArray(refs) || !refs.length || !raw.includes('@')) {
            node.appendChild(doc.createTextNode(raw));
            return;
        }
        const map = new Map();
        for (const r of refs) {
            if (typeof r?.username !== 'string' || !/^[a-z0-9_]{3,24}$/.test(r.username)) continue;
            const id = r.subject_id;
            const valid = typeof id === 'string' && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(id);
            map.set(r.username, valid && (!map.has(r.username) || map.get(r.username) === id) ? id : null);
        }
        let at = 0;
        for (const m of raw.matchAll(/(?:^|[\s(\[{"'“])@([a-zA-Z0-9_]{3,24})(?=$|[\s!?,:;)\]}"'”]|\.(?:\s|$))/g)) {
            const id = map.get(m[1].toLowerCase());
            if (!id) continue;
            const end = m.index + m[0].length, start = end - m[1].length - 1;
            node.appendChild(doc.createTextNode(raw.slice(at, start)));
            const a = doc.createElement('a');
            a.href = 'https://openvibe.network/@' + m[1].toLowerCase();
            a.textContent = raw.slice(start, end);
            node.appendChild(a);
            at = end;
        }
        node.appendChild(doc.createTextNode(raw.slice(at)));
    }
    // END username helpers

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

    if (typeof document === 'undefined' || root.OpenVibeDock) return;

    const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
    const G = {
        clip: '<path d="M19.5 11.3l-7.6 7.6a4.9 4.9 0 0 1-6.9-6.9l7.9-7.9a3.3 3.3 0 0 1 4.6 4.6l-7.9 7.9a1.6 1.6 0 0 1-2.3-2.3l7.3-7.3"/>',
        personAdd: '<circle cx="10" cy="8" r="3.4"/><path d="M3.8 19.5c.7-3.5 3.1-5.4 6.2-5.4 1.4 0 2.6.4 3.6 1.1"/><path d="M18 13.5v6M15 16.5h6"/>',
        people: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3.2 19.5c.7-3.4 3-5.3 5.8-5.3s5.1 1.9 5.8 5.3"/><circle cx="17.2" cy="9.4" r="2.6"/><path d="M16 14.4c2.4.2 4.2 1.8 4.8 5"/>',
        server: '<rect x="4" y="4" width="7" height="7" rx="2.2"/><rect x="13" y="4" width="7" height="7" rx="2.2"/><rect x="4" y="13" width="7" height="7" rx="2.2"/><rect x="13" y="13" width="7" height="7" rx="2.2"/>',
        globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.6 5.4 3.6 8.5s-1.2 5.9-3.6 8.5c-2.4-2.6-3.6-5.4-3.6-8.5s1.2-5.9 3.6-8.5z"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.4-4.4"/>',
        code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
        spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.4 15.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
        bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
        close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
        open: '<path d="M13.5 5.5h5v5M18.5 5.5l-8 8M16.5 13.5v4a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h4"/>',
        chat: '<path d="M5 6.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7l-4 3v-3H5A1.5 1.5 0 0 1 3.5 16V8A1.5 1.5 0 0 1 5 6.5z"/>',
        back: '<path d="M14.5 6.5L9 12l5.5 5.5"/>',
        down: '<path d="M12 4.5v14.5M6 13l6 6 6-6"/>',
        check: '<path d="M5.5 12.6l4.2 4.2 8.8-9.4"/>',
        send: '<path d="M12 20.7V4.2M3.7 12.4l8.3-8.3l8.3 8.3"/>',   // 4.220.0: the registry's (openvibe-shared/glyphs), as Vibe's box
        vibe: '<path d="M12 4.5a7.5 7.5 0 0 1 6.4 11.4L19.5 19.5l-3.6-1.1A7.5 7.5 0 1 1 12 4.5z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/>',
        clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 1.5M9.5 3h5"/>',
        report: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4M9.5 12.5h6M9.5 16h6"/>',
        // 4.220.0: the registry's pencil (openvibe-shared/glyphs), for a message's Edit.
        pencil: '<path d="M11.9 19.6h8.4M16.1 4.2a2 2 0 0 1 2.8 2.8L7.2 18.7l-3.7 0.9l0.9-3.7Z"/>',
    };
    // Vibe first (L48 V2): the person's AI, on every site.
    const ROBOT = '<rect x="5" y="8" width="14" height="10" rx="3"/><path d="M12 8V4.5M9.5 13h.01M14.5 13h.01M3 12.5v2M21 12.5v2"/>';   // as in the menu's row
    const TABS = [['vibe', 'Vibe', G.spark], ['code', 'Code', G.code], ['agent', 'Agents', ROBOT], ['chats', 'Chat', G.chat]];
    const DEFAULT_STATE = { tab: 'vibe', agent: null, chat: null, vibe: null };

    let bodyEl = null, inline = null, panelEpoch = 0, o = {}, doc = null, tab = 'vibe', saveT = 0, pending = {}, stateGen = 0;
    let part = null;   // 'top': only the top of the Agents panel is lent (mountInto … part: 'top', 4.225.0)
    let partOpen = null;   // 4.405.0: what a tap on the live line opens (the menu's Vibe opens the session)
    const mounts = {};

    const state = () => (doc && doc.state) || DEFAULT_STATE;
    const counts = () => (doc && doc.counts) || {};
    const sibling = (name) => (typeof o.sibling === 'function' ? o.sibling(name) : ovNetworkAsset(`https://openvibe.network/shared/${name}`));
    // 12-23 (plan 46): every file the Dock fetches from beside itself goes by its content hash (DOCK_REV), the Chat look,
    // the picker and the composer too; without it a release reached a phone from a day-old edge copy.
    const siblingRev = (name) => sibling(name) + (DOCK_REV[name] ? `?v=${DOCK_REV[name]}` : '');
    // K-D3: the agent stream is OpenVibe.Codes' (it mints the view ticket with the person's own token) and the one
    // timeline behind the Dock is OpenVibe.Actor's (design 2026-11-07). On a site both go through Network's frame
    // relay: every site's connect-src allows openvibe.network and refuses openvibe.codes and openvibe.actor. A test
    // or the extension passes agentBase/actorBase and reaches the product itself; actorBase also names the Actor's
    // pages in the run list.
    const frameBase = () => String(o.frameBase || (String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '') + '/api/frame')).replace(/\/+$/, '');
    const directBase = (v) => (v ? String(v).replace(/\/+$/, '') : '');
    const actorBase = () => String(o.actorBase || 'https://openvibe.actor').replace(/\/+$/, '');

    async function call(path, init = {}) {
        const base = String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '');
        const t = await tokenOf();
        const headers = { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t}` } : {}) };
        const r = await ovFetch(base + path, { ...init, headers, credentials: 'omit' });
        return r.ok ? r.json() : null;
    }
    /** A token may be a string, a sync function or an async function (the extension refreshes it). */
    async function tokenOf() { return typeof o.token === 'function' ? await o.token() : o.token; }
    const notify = () => { store(doc); paintStatus(); };

    /** A change to the state: painted now, sent to the Network a beat later (several changes go as one PUT). */
    function save(patch) {
        const st = state();
        const next = { ...st, ...patch };
        doc = { ...(doc || {}), state: next, counts: counts() };
        pending = { ...pending, ...patch };
        notify();
        clearTimeout(saveT);
        saveT = setTimeout(flush, 700);
    }
    async function flush() {
        // gen: forgetState advances it, so an answer to a PUT sent before a switch (even a switch back to the same
        // account, whose fresh read is newer) is dropped; the identity alone would let it overwrite that read.
        const body = pending, who = reader(), gen = stateGen; pending = {};
        if (!Object.keys(body).length) return;
        try {
            const r = await call('/api/v1/me/dock', { method: 'PUT', body: JSON.stringify(body) });
            if (r && r.state && !Object.keys(pending).length && who === reader() && gen === stateGen) { doc = { ...doc, state: r.state, counts: r.counts || counts() }; notify(); }
        } catch { /* offline, or no route yet: the copy stands and the next change tries again */ }
    }

    // Each sibling's content hash (scripts/sibling-revs.js writes it), so a release gives each a new URL.
    const DOCK_REV = { 'ov-chat-cards.js': '3e5da6ed4354', 'ov-tabs.js': 'bbf1fe8ebd07', 'dock-vibe.js': '8adf1b3b56a6', 'dock-code.js': 'e94e0f7579a7', 'dock-mount.js': 'c5fca805030f', 'dock-runs.js': 'ef15ae7335d0', 'ai-marks-client.js': 'f4a880a9f206', 'action-center.js': 'db16a8e9672a', 'dock-timeline.js': 'e51bb55c87c7', 'dock-actor.js': 'a97482f290e5', 'dock-agent.js': '5a3b26ae33b8', 'dock-timer.js': 'ad50f65c80e6', 'dock-share.js': 'b4a37eaf16c0', 'dock-card.js': '40e27865adb6', 'dock-chat-edits.js': '6cf8c6b6daa5', 'ov-linkcard.js': 'd1b1a744bc75', 'dock.css': '66cc76fcbed8', 'ov-chat-embed.js': '3aafec8f54ad', 'ov-picker.js': '38d9abc082e4', 'ov-composer.js': '064e734924d2' };
    function load(src, test) {
        return new Promise((ok) => {
            if (test()) return ok(true);
            const id = `ov-dock-${src.replace(/\W/g, '')}`;
            let sc = document.getElementById(id);
            if (!sc) { sc = document.createElement('script'); sc.id = id; sc.src = sibling(src) + (DOCK_REV[src] ? `?v=${DOCK_REV[src]}` : ''); sc.async = true; document.head.appendChild(sc); }
            sc.addEventListener('load', () => ok(test()));
            sc.addEventListener('error', () => ok(false));
        });
    }
    // Chat's event cards (ov-chat-cards.js), loaded with Global; a pane's own load() shadows the name inside it.
    const loadCards = () => load('ov-chat-cards.js', () => !!root.OVChatCards);

    function styles() { cssLink('ovdk-styles', 'dock.css', DOCK_REV['dock.css']); }

    /** The panels' body, once: the menu (search.js) places it with mountInto. */
    function build() {
        styles();
        bodyEl = document.createElement('div');
        bodyEl.className = 'ovdk-body';
        bodyEl.innerHTML = TABS.map(([id, label]) => `<div class="ovdk-panel" role="region" aria-label="${label}" id="ovdk-panel-${id}" data-panel="${id}" hidden></div>`).join('');
    }


    // ── Tabs ─────────────────────────────────────────────────
    function setTab(id, remember) {
        if (id === 'agents') id = 'agent';
        if (inline && tab !== id) disposePanel();
        tab = TABS.some(([t]) => t === id) ? id : 'vibe';
        if (tab !== 'vibe' && vibe.api) vibe.api.pause();
        bodyEl.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
        if (remember && state().tab !== tab) save({ tab });
        fill(tab);
        if (inline && tab === 'chats') readUnread();
    }
    const panelActive = (id) => tab === id && !!inline;
    function disposePanel() {
        panelEpoch++;
        leaveChat(); clearTimeout(chats.unreadT);
        if (vibe.api) { vibe.api.pause(); vibe.api = null; }
        for (const k of Object.keys(mounts)) { if (mounts[k] && mounts[k].destroy) mounts[k].destroy(); delete mounts[k]; }
        chats.panel = null; vibe.panel = null;
        if (bodyEl) bodyEl.querySelectorAll('[data-panel]').forEach((p) => { p.replaceChildren(); p.hidden = true; });
    }

    async function fill(id) {
        const epoch = panelEpoch;
        const panel = bodyEl.querySelector(`[data-panel="${id}"]`);
        if (id === 'vibe') {
            vibe.panel = panel;
            if (vibe.api) return vibe.api.refresh();
            panel.innerHTML = '<div class="ovdk-wait"><span></span></div>';
            const ok = await load('dock-vibe.js', () => !!(root.OpenVibeDockVibe && root.OpenVibeDockVibe.mount));
            if (epoch !== panelEpoch || !panelActive(id)) return;
            if (!ok) { panel.innerHTML = '<div class="ovdk-none">Vibe did not load. Check your connection, then open it again.</div>'; return; }
            vibe.api = root.OpenVibeDockVibe.mount(panel, { chatCall, active: () => panelActive('vibe'), state, save, wantList: () => { const v = vibeOnList; vibeOnList = false; return v; }, styles: () => document.getElementById('ovdk-styles'), icons: { vibe: G.vibe, send: G.send, clock: G.clock, bell: G.bell }, refresh: () => read() });
            return;
        }
        if (id === 'chats') { chats.panel = panel; mounts.chats = mounts.chats || { refresh: null }; if (chats.draft) return chatList(); if (chatAppOk()) { leaveChat(); return chatApp(panel); } const thread = chats.asked || chats.view?.id; chats.asked = null; return thread ? openChat(thread, false) : chatList(); }
        // The Agent panel reads the step.
        if (mounts[id]) { if (mounts[id].refresh) mounts[id].refresh(); if (mounts[id + 'Timeline']) mounts[id + 'Timeline'].refresh(); if (mounts[id + 'Report']) mounts[id + 'Report'].refresh(); return; }
        mounts[id] = { refresh: null };
        panel.innerHTML = '<div class="ovdk-wait"><span></span></div>';
        if (id === 'agent' && (part === 'top' || part === 'live')) {
            // 4.225.0: only the top is lent (the menu's Vibe draws the runs and the Action Center's work itself). 4.240.0,
            // part 'live': Now (timers, what is on) and the live view of an agent at work, without the Actor card (the
            // menu's Vibe draws your agent itself).
            panel.innerHTML = part === 'live' ? '<div class="ovdk-timeline"></div><div class="ovdk-report" hidden></div><div class="ovdk-agent"></div>' : '<div class="ovdk-actor"></div><div class="ovdk-timeline"></div><div class="ovdk-report" hidden></div><div class="ovdk-agent"></div>';
            agentTop(id, panel, epoch);
            mounts[id] = { refresh() { ['Timeline', 'Actor', 'View'].forEach((k) => { const m = mounts[id + k]; if (m && m.refresh) m.refresh(); }); } };
            return;
        }
        if (id === 'code') {
            const ok = await load('dock-code.js', () => !!(root.OpenVibeDockCode && root.OpenVibeDockCode.mount));
            if (epoch !== panelEpoch || !panelActive(id)) { delete mounts[id]; return; }
            if (!ok) return failed(panel, id);
            mounts[id] = root.OpenVibeDockCode.mount(panel, { token: o.token, frameBase: frameBase(), active: () => panelActive('code') });
            return;
        }
        if (id === 'agent') {
            const ok = await load('dock-runs.js', () => !!(root.OpenVibeDockRuns && root.OpenVibeDockRuns.mount));
            if (epoch !== panelEpoch || !panelActive(id)) { delete mounts[id]; return; }
            if (!ok) return failed(panel, id);
            // K-D3: the person's own agent stream above the list; it hides itself when there is none.
            panel.innerHTML = '<div class="ovdk-actor"></div><div class="ovdk-timeline"></div><div class="ovdk-report" hidden></div><div class="ovdk-agent"></div><div class="ovdk-scroll"></div><div class="ovdk-runs-foot ovdk-foot"></div>';
            agentTop(id, panel, epoch);
            const m = root.OpenVibeDockRuns.mount(panel.querySelector('.ovdk-scroll'), {
                call, state, save, scopes: o.scopes, active: () => panelActive('agent'), actorBase: actorBase(), loadMarks: () => load('ai-marks-client.js', () => !!root.OpenVibeAIMarks),
                styles: () => document.getElementById('ovdk-styles'),
                foot: panel.querySelector('.ovdk-runs-foot'),
                onCounts: (c) => { doc = { ...(doc || {}), state: state(), counts: { ...counts(), running: c.running || 0, waiting: c.waiting || 0 } }; notify(); },
            });
            mounts[id] = m;
            return;
        }
        delete mounts[id];
    }
    /** The top of the Agents panel: Now and the one timeline (design 2026-11-07, first, so on a phone Now and Needs you
     * are on screen before anything else), your Actor (Actor v3 A3; nothing for a person without one) and your own
     * agent's live view (K-D3; it hides itself when there is none). Each loads on its own. */
    function agentTop(id, panel, epoch) {
        mounts[id + 'Report'] = { refresh: () => reportTop(id, panel, epoch) };
        reportTop(id, panel, epoch);
        load('dock-timeline.js', () => !!(root.OpenVibeDockTimeline && root.OpenVibeDockTimeline.mount)).then((on) => {
            if (on && epoch === panelEpoch && !mounts[id + 'Timeline'] && panel.isConnected && panelActive(id)) mounts[id + 'Timeline'] = root.OpenVibeDockTimeline.mount(panel.querySelector('.ovdk-timeline'), { quiet: part === 'live', onOpen: part === 'live' ? partOpen : null, token: o.token, base: directBase(o.actorBase), frameBase: frameBase(), active: () => panelActive('agent'), focus: () => o.task || null });
        });
        if (panel.querySelector('.ovdk-actor')) load('dock-actor.js', () => !!(root.OpenVibeDockActor && root.OpenVibeDockActor.mount)).then((on) => {
            if (on && epoch === panelEpoch && !mounts[id + 'Actor'] && panel.isConnected && panelActive(id)) mounts[id + 'Actor'] = root.OpenVibeDockActor.mount(panel.querySelector('.ovdk-actor'), { token: o.token, base: directBase(o.actorBase), frameBase: frameBase(), networkBase: o.apiBase || 'https://openvibe.network', active: () => panelActive('agent') });
        });
        load('dock-agent.js', () => !!(root.OpenVibeDockAgent && root.OpenVibeDockAgent.mount)).then((on) => {
            if (on && epoch === panelEpoch && !mounts[id + 'View'] && panel.isConnected && panelActive(id)) mounts[id + 'View'] = root.OpenVibeDockAgent.mount(panel.querySelector('.ovdk-agent'), { token: o.token, base: directBase(o.agentBase), frameBase: frameBase(), meSubject: o.meSubject, active: () => panelActive('agent') });
        });
    }
    // DESK-04: your one unread session report. OpenVibe.Report keeps the mark and clears it when you open the report;
    // the Dock reads it through Network's frame relay (a site may only call openvibe.network). Following the link drops
    // the row at once, and a read that still names that report (Report has not seen the visit yet) keeps it dropped. An
    // answer that comes after the panel closed, after a newer read, or after the account changed is thrown away.
    const followedReports = new Set();
    let reportSeq = 0;
    const OUTCOME_WORD = { done: 'Done', stopped: 'Stopped', failed: 'Failed' };
    const onReport = (u) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' && (x.hostname === 'openvibe.report' || x.hostname.endsWith('.openvibe.report')) ? x.href : ''; } catch { return ''; } };
    /** One read of the unread report: { t, refused, missing, body } (body null: Report or Network away, or not Report's
     *  answer). A token that changed while it waited is read once more with the token there is now; t is '' when the
     *  answer belongs to no token that is still here. */
    async function askReport(again) {
        const t = await tokenOf();
        if (!t) return { t: '', refused: true };
        let body = null, refused = false, missing = false;
        try {
            const r = await ovFetch(`${frameBase()}/session-reports/unread`, { headers: { accept: 'application/json', authorization: `Bearer ${t}` }, credentials: 'omit', cache: 'no-store' });
            refused = r.status === 401 || r.status === 403; missing = r.status === 404;
            body = r.ok ? await r.json() : null;
        } catch { body = null; }
        const now = await tokenOf();
        if (now !== t) return now && !again ? askReport(true) : { t: '' };
        return { t, refused, missing, body: body && typeof body.unread === 'number' ? body : null };
    }
    // The badge (DESK-04, o.reportBadge, off unless the site turns it on): the same unread mark on the bar's menu button
    // while the menu is closed. The row and the badge keep one mark: whichever read began last decides it, so an older
    // answer that arrives late never brings back what a newer one cleared; following the row clears it at once.
    const mark = { seq: 0, at: 0, who: null, id: '', n: 0 };
    let markSeq = 0;
    // A Network without the route (a 404) is not asked again for an hour, on any page of this site.
    const reportOff = (v) => { try { if (v) localStorage.setItem('ov-dock-report-off', String(v)); return Number(localStorage.getItem('ov-dock-report-off')) || 0; } catch { return 0; } };
    // keep: an answer that says nothing (failed, not Report's, or no longer for this panel) changes no mark, but it still
    // ends every read that began before it, so an older count arriving later cannot take its place.
    function noteReport(seq, rep, n, keep) {
        if (seq < mark.seq) return;
        mark.seq = seq;
        if (keep) return;
        const id = rep && n > 0 && onReport(rep.url) && !followedReports.has(String(rep.id)) ? String(rep.id) : '';
        const was = `${mark.id}/${mark.n}`;
        mark.id = id; mark.n = id ? n : 0;
        if (was !== `${mark.id}/${mark.n}` && o.reportBadge) paintStatus();
    }
    function forgetReport() { mark.seq = ++markSeq; mark.who = null; mark.at = 0; mark.id = ''; mark.n = 0; }
    async function readBadge() {
        if (!o.reportBadge || document.hidden) return;
        const who = reader();
        if (reportOff() > Date.now() || (mark.who === who && Date.now() - mark.at < 20000)) return;
        mark.who = who; mark.at = Date.now();
        const seq = ++markSeq, x = await askReport();
        // The switch turned off, or the token changed and is gone. Another account's late answer is dropped by the mark
        // (mount forgets it at the switch, so an older read no longer decides it).
        if (!o.reportBadge || (!x.t && !x.refused)) return noteReport(seq, null, 0, true);
        if (x.missing) { reportOff(Date.now() + 36e5); return noteReport(seq, null, 0, true); }
        if (x.refused) return noteReport(seq, null, 0);
        if (x.body) noteReport(seq, x.body.report, Number(x.body.unread) || 0);
        else noteReport(seq, null, 0, true);
    }
    async function reportTop(id, panel, epoch) {
        const slot = panel.querySelector('.ovdk-report');
        if (!slot) return;
        const seq = ++reportSeq, mseq = ++markSeq;
        const live = () => seq === reportSeq && epoch === panelEpoch && slot.isConnected && panelActive(id);
        const clear = () => { slot.hidden = true; slot.replaceChildren(); };
        const x = await askReport();
        if (!live()) return noteReport(mseq, null, 0, true);
        // Signed out, refused, or the token changed while it waited and is gone now: nothing is painted.
        if (!x.t || x.refused) { clear(); noteReport(mseq, null, 0, !x.refused); return; }
        // Report or Network away, or an answer that is not Report's: what is on screen stays, never "nothing unread".
        const body = x.body;
        if (!body) return noteReport(mseq, null, 0, true);
        const rep = body.report, n = Number(body.unread) || 0, href = rep && n > 0 ? onReport(rep.url) : '';
        noteReport(mseq, rep, n);
        if (!href || followedReports.has(String(rep.id))) { clear(); return; }
        const title = String(rep.title || 'Your session').slice(0, 140);
        const a = h('a', 'ovdk-row ovdk-report-row'); a.href = href;
        const icon = h('span', 'ovdk-report-i'); icon.innerHTML = svg(G.report);
        const text = h('span', 'ovdk-row-b'); text.append(h('b', '', title), h('span', 'ovdk-row-p', `New report · ${OUTCOME_WORD[rep.outcome] || 'Finished'}`));
        a.append(icon, text);
        if (n > 1) a.append(h('b', 'ovdk-unread', n > 99 ? '99+' : String(n)));
        a.setAttribute('aria-label', `New report: ${title}${n > 1 ? `, ${n} unread` : ''}`);
        const drop = (e) => { if (e.type === 'auxclick' && e.button !== 1) return; followedReports.add(String(rep.id)); reportSeq++; slot.hidden = true; noteReport(++markSeq, null, 0); };
        a.addEventListener('click', drop); a.addEventListener('auxclick', drop);
        slot.replaceChildren(a); slot.hidden = false;
    }
    function failed(panel, id) {
        mounts[id] = null;
        panel.innerHTML = `<div class="ovdk-none">That part did not load. Check your connection, then open it again.</div>`;
    }

    // ── Chats (Dock plan K-D2) ───────────────────────────────
    // The person's conversations and DMs, from OpenVibe.Chat's own API with their Network token (Chat checks they are
    // in each one). Everything people wrote is set as text, never markup; only https pictures are shown. A thread polls
    // for new messages every 5 s while it is open in the Dock, and is marked read as it is shown.
    /** The last Global post you have read on this device: read with a number, written with one (never moved back). */
    function globalSeen(id) {
        try {
            if (id != null) { const was = Number(localStorage.getItem('ovdk-global-seen')) || 0; if (Number(id) > was) localStorage.setItem('ovdk-global-seen', String(id)); return Math.max(was, Number(id) || 0); }
            return Number(localStorage.getItem('ovdk-global-seen')) || 0;
        } catch { return 0; }
    }
    // ── Where you stopped reading Global (4.293.0; the owner, 11-17: "remember where you were in the chat last and …
    // save it locally and on the server … do it intelligently") ──
    // This device's mark (above) and Chat's (GET and POST /api/chat/global/read: the same on every site and device). The
    // later of the two wins; reading moves this device's at once and Chat's a moment later, or as the page goes away.
    const glRead = { at: 0, job: null, server: 0, want: 0, timer: 0, signedIn: false };
    /** { id, unread, more }: the mark, and what came after it when Chat counted it (null: count it from the history). */
    function readMark() {
        if (glRead.job && Date.now() - glRead.at < 15000) {
            return glRead.job.then((mk) => { const local = globalSeen(); return local > mk.id ? { id: local, unread: null, more: false } : mk; });
        }
        glRead.at = Date.now();
        glRead.job = tokenOf().catch(() => null).then((t) => (t ? chatCall('/api/chat/global/read').catch(() => null) : null)).then((r) => {
            const local = globalSeen();
            const server = r && Number.isFinite(Number(r.last_read_id)) ? Number(r.last_read_id) : 0;
            glRead.signedIn = !!r;
            glRead.server = Math.max(glRead.server, server);
            if (server > local) globalSeen(server);
            if (r && local > server) markRead(local);   // this device read further: Chat hears of it
            return { id: Math.max(local, server), unread: r && server >= local ? Number(r.unread) || 0 : null, more: !!(r && r.more && server >= local) };
        });
        return glRead.job;
    }
    /** Read up to a post: this device now, Chat after a short pause (at once with now, or when the page goes away). */
    function markRead(id, now = false) {
        id = Number(id) || 0;
        if (id <= 0) return;
        globalSeen(id);
        if (id > glRead.want) glRead.want = id;
        clearTimeout(glRead.timer);
        if (glRead.want <= glRead.server) return;
        if (now) flushRead(false); else glRead.timer = setTimeout(() => flushRead(false), 1500);
    }
    function flushRead(leaving) {
        clearTimeout(glRead.timer);
        const id = glRead.want;
        if (!glRead.signedIn || !id || id <= glRead.server) return;
        const prev = glRead.server; glRead.server = id;
        chatCall('/api/chat/global/read', { method: 'POST', body: JSON.stringify({ id }), keepalive: !!leaving })
            .then((r) => { if (r && Number(r.last_read_id) > glRead.server) glRead.server = Number(r.last_read_id); })
            .catch(() => { if (glRead.server === id) glRead.server = prev; });
    }
    window.addEventListener('pagehide', () => flushRead(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushRead(true); });
    /** The Global segment's count, live: it falls as you read and comes back as people talk (4.293.0). */
    function setGlobalCount(n, more) {
        chats.globalNew = n; chats.globalMore = !!more;
        const text = n > 99 || (more && n >= 99) ? '99+' : more ? `${n}+` : String(n);
        document.querySelectorAll('.ovdk-seg[data-seg="global"]').forEach((b) => {
            let c = b.querySelector('.ovdk-seg-n');
            if (!n) {
                if (c && !c.classList.contains('is-gone')) { const gone = c; gone.classList.add('is-gone'); setTimeout(() => { if (gone.classList.contains('is-gone')) gone.remove(); }, 220); }
                b.setAttribute('aria-label', 'Global');
                return;
            }
            if (!c) { c = h('b', 'ovdk-seg-n is-quiet'); b.append(c); }
            c.classList.remove('is-gone');
            if (c.textContent !== text) { c.textContent = text; c.classList.remove('is-tick'); void c.offsetWidth; c.classList.add('is-tick'); }
            b.setAttribute('aria-label', `Global, ${text} new`);
        });
    }
    const chats = { panel: null, list: null, view: null, unread: 0, unreadT: 0, draft: null, vibeSummary: null, filter: '' };
    const chatActive = (view) => chats.view === view && panelActive('chats') && view.list.isConnected;
    function leaveChat() {
        const view = chats.view;
        if (!view) return;
        chats.view = null;
        clearTimeout(view.timer);
        if (view.edits) view.edits.stop();
        if (view.cancelUploads) view.cancelUploads();
    }
    const chatBase = () => String(o.chatBase || 'https://openvibe.chat').replace(/\/+$/, '');
    const me = () => String(o.me || '');
    // Who reads a DM thread: another tab can switch accounts while this one is hidden, and the navbar mounts the Dock again
    // with the new person's token; messages drawn for the first account are never acknowledged as the next one.
    const reader = () => String(o.meSubject || o.me || '');
    const scopes = () => Array.isArray(o.scopes) ? o.scopes : null;
    const canWriteChat = () => !scopes() || scopes().includes('chat.write');
    const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

    /*
     * Chat is OpenVibe.Chat's own app (4.405.0; the owner, 12-11: "Just use openvibe.chat, like use the interface from
     * there … make sure that it just uses the same code unified from openvibe.chat … the left sidebar … call people and
     * all the other features"). The panel frames Chat's /embed/app (OpenVibe.Chat server/web/app-embed-pages.js); every
     * page there says hello, and the answer is this person's token, posted only to Chat's origin and only to that frame,
     * which keeps it as a Partitioned cookie. A frame that cannot keep it (a browser that keeps no cookie in a frame), or
     * never answers, gives way to the list of conversations below, as before. opts.chatApp === false keeps the list.
     */
    const CHAT_APP_WAIT_MS = 12000;
    const chatApp_ = { wrap: null, frame: null, origin: '', sent: false, failed: false, timer: 0, listening: false };
    const chatAppOk = () => o.chatApp !== false && !chatApp_.failed && typeof window !== 'undefined' && typeof window.postMessage === 'function';
    function chatApp(panel) {
        // Chat opens at its start. A conversation opens only when somebody asked for that one just now ("Message @name"):
        // one remembered on the account once was opened on every visit from then on, for everybody at the screen to read
        // (the owner, 01-01: "why does chat always automatically open to this private DM").
        const asked = /^\d{1,12}$/.test(String(chats.asked || '')) ? `/messages/${chats.asked}` : '';
        chats.asked = null;
        if (state().chat) save({ chat: null });
        if (chatApp_.wrap && chatApp_.wrap.isConnected && chatApp_.wrap.parentElement === panel) {
            if (asked) chatApp_.frame.src = `${chatBase()}/embed/app?path=${encodeURIComponent(asked)}`;
            return;
        }
        let origin = '';
        try { origin = new URL(chatBase()).origin; } catch { chatApp_.failed = true; return chatList(); }
        // On OpenVibe.Chat itself the site is the app: the panel keeps the list.
        if (origin === location.origin) { chatApp_.failed = true; return chatList(); }
        const wrap = h('div', 'ovdk-chatapp');
        const frame = document.createElement('iframe');
        frame.title = 'OpenVibe.Chat';
        frame.setAttribute('allow', 'microphone; camera; display-capture; autoplay; clipboard-write; fullscreen');
        frame.referrerPolicy = 'origin';
        // A conversation is Chat's /messages/<id> (a whole number); /inbox/<id> is a support inbox (12-12).
        const open = asked || '/';
        // A site whose CSP leaves Chat out of frame-src refuses the frame before it is asked for (12-11: most sites); the
        // browser says so at once, and the list shows then, not after the 12-second wait.
        if (!chatApp_.csp) {
            chatApp_.csp = true;
            document.addEventListener('securitypolicyviolation', (e) => {
                if (/^(frame|child|default)-src/.test(String(e.effectiveDirective || e.violatedDirective || '')) && chatApp_.origin && String(e.blockedURI || '').indexOf(chatApp_.origin) === 0) chatAppFallback();
            });
        }
        chatApp_.origin = origin;
        // 4.454.0: the frame takes this page's look (OpenVibeChatEmbed.look: its theme's colours, light or dark, blend), so
        // the menu's Chat reads as part of the menu, not a page in a box; the module comes with the first open.
        if (!root.OpenVibeChatEmbed && root.OpenVibeNavbar && typeof root.OpenVibeNavbar.sibling === 'function' && !document.getElementById('ov-chat-embed-loader')) {
            try { const sc = document.createElement('script'); sc.id = 'ov-chat-embed-loader'; sc.src = siblingRev('ov-chat-embed.js'); sc.async = true; document.head.appendChild(sc); } catch { /* Chat keeps its own look */ }
        }
        frame.src = `${chatBase()}/embed/app?path=${encodeURIComponent(open)}`;
        const wait = h('div', 'ovdk-wait'); wait.append(h('span'));
        wrap.append(frame, wait);
        panel.textContent = '';
        panel.append(wrap);
        Object.assign(chatApp_, { wrap, frame, origin, sent: false });
        clearTimeout(chatApp_.timer);
        // The deadline is this frame's: one the menu threw away (another place, the menu closed, the list drawn over it) can
        // never answer, and its deadline passing is no reason to keep Chat's app away; Chat opened again is a new frame
        // with its own clock.
        chatApp_.timer = setTimeout(() => { if (chatApp_.wrap === wrap && wrap.isConnected) chatAppFallback('no answer'); }, CHAT_APP_WAIT_MS);
        if (!chatApp_.listening) { chatApp_.listening = true; window.addEventListener('message', chatAppMessage); }
    }
    function chatAppTrouble(c) {
        const wrap = c.wrap, frame = c.frame, origin = c.origin;
        const wait = wrap && wrap.querySelector('.ovdk-wait');
        if (!wait || wait.classList.contains('is-trouble')) return;
        clearTimeout(c.timer); // the frame answered; keep its existing retry path visible
        wrap.classList.remove('is-ready');
        wait.classList.add('is-trouble');
        wait.textContent = '';
        const notice = h('div', 'ovdk-chat-trouble');
        const text = h('p', '', 'Chat is not answering. It keeps trying by itself.');
        text.setAttribute('role', 'status');
        const retry = h('button', 'ovdk-chat-retry', 'Try again');
        retry.type = 'button';
        retry.addEventListener('click', () => {
            if (!retry.isConnected || c.failed || c.wrap !== wrap || c.frame !== frame) return;
            try { frame.contentWindow.postMessage({ type: 'ov-chat-retry' }, origin); } catch { /* the frame went away */ }
        });
        notice.append(text, retry);
        wait.append(notice);
    }
    function chatAppReady(c) {
        if (!c.wrap) return;
        const wait = c.wrap.querySelector('.ovdk-wait.is-trouble');
        if (wait) {
            wait.classList.remove('is-trouble');
            wait.textContent = '';
            wait.append(h('span'));
        }
        c.wrap.classList.add('is-ready');
    }
    async function chatAppMessage(e) {
        const c = chatApp_;
        if (c.failed || !c.frame || e.origin !== c.origin || e.source !== c.frame.contentWindow || !e.data || typeof e.data !== 'object') return;
        if (e.data.type === 'ov-chat-hello') {
            // Chat's own page (not its /embed/ sign-in step) stops the no-answer clock: a sign-in that said hello and never
            // opens the room still gives way to the list, as ov-chat-embed.js does, instead of the wait for good.
            const room = !!e.data.path && !/^\/embed\//.test(String(e.data.path));
            // 4.422.0 (the owner, 12-13: "Why do we have vibe chat and then vibe chat tab in the same menu … it should just
            // bring you to the vibe tab"): Chat's own Vibe page opened in the frame is the menu's Vibe instead (the one
            // session surface, with Codes and Actor), and the frame goes back to Chat's start.
            if (/^\/vibe(\/|$)/.test(String(e.data.path || ''))) {
                let moved = false;
                try { moved = !!(root.OpenVibeSearch && typeof root.OpenVibeSearch.door === 'function' && root.OpenVibeSearch.door('vibe')); } catch { moved = false; }
                if (!moved) { try { setTab('vibe', true); moved = true; } catch { moved = false; } }
                // Back to Chat's start, through its sign-in step again: the clock still runs until that room says hello.
                if (moved && c.frame) { try { c.frame.src = `${chatBase()}/embed/app?path=${encodeURIComponent('/')}`; } catch { /* it stays */ } return; }
            }
            if (room) clearTimeout(c.timer);
            if (root.OpenVibeChatEmbed) { try { e.source.postMessage(root.OpenVibeChatEmbed.look({ shell: 'app', blend: true }), c.origin); } catch { /* the frame went away */ } }
            let token = null;
            try { token = (await tokenOf()) || null; } catch { token = null; }
            c.sent = !!token;
            try { e.source.postMessage({ type: 'ov-chat-token', token }, c.origin); } catch { /* the frame went away */ }
            // Chat's own page (not its sign-in step) is up: it shows.
            if (room) chatAppReady(c);
        } else if (e.data.type === 'ov-chat-ready') {
            if (c.sent && !e.data.signed_in) return chatAppFallback('not signed in');
            chatAppReady(c);
        } else if (e.data.type === 'ov-chat-trouble') {
            chatAppTrouble(c);
        }
    }
    function chatAppFallback() {
        const c = chatApp_;
        if (c.failed) return;
        c.failed = true;
        clearTimeout(c.timer);
        if (c.wrap) c.wrap.remove();
        c.wrap = null; c.frame = null;
        if (chats.panel && chats.panel.isConnected) { chats.panel.textContent = ''; chatList(); }
    }
    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the data carries is what is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    // Carry the profile visibility flags into sheet identities made from a message or card; unknown stays unknown.
    const profileFlags = (data) => {
        const out = {};
        if (!data || typeof data !== 'object') return out;
        for (const key of ['profile_public', 'public_profile', 'profile_private', 'private', 'is_private']) {
            if (data[key] !== undefined) out[key] = data[key];
            else if (data.profile && typeof data.profile === 'object' && data.profile[key] !== undefined) out[key] = data.profile[key];
        }
        return out;
    };
    const subjectOf = (data) => {
        if (!data || typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject', 'sender_subject', 'sender_subject_id']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    // Network's /u/<subject> profile route is public-profile only; private profiles keep the minimal /@handle page.
    const profileIsPublic = (data) => {
        if (!data || typeof data !== 'object') return false;
        const v = data.profile_public !== undefined ? data.profile_public
            : data.public_profile !== undefined ? data.public_profile
            : data.profile && typeof data.profile === 'object' ? data.profile.profile_public : undefined;
        if (v !== undefined && v !== null && v !== '') return v === true || v === 1 || v === '1' || v === 't' || String(v).toLowerCase() === 'true';
        if (typeof data.profile_private === 'boolean') return !data.profile_private;
        if (typeof data.private === 'boolean') return !data.private;
        if (typeof data.is_private === 'boolean') return !data.is_private;
        if (data.profile && typeof data.profile === 'object' && typeof data.profile.private === 'boolean') return !data.profile.private;
        return true;
    };
    // The attribute a name wears, when the data carries a subject. Never invented.
    /** A person's name for a list row: one line, so a hat or a badge (items.js puts them before the name) sits beside it. */
    const named = (text, data) => { const line = h('span', 'ovdk-row-n'); line.append(setSubject(h('b', '', String(text || '')), data)); return line; };
    const setSubject = (node, data) => { const s = subjectOf(data); if (s && node && node.setAttribute) node.setAttribute('data-ov-subject', s); return node; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };
    const icon = (path) => { const s = h('span', 'ovdk-i'); s.innerHTML = svg(path); return s; };
    const toChat = (href) => { const a = h('a', 'ovdk-ib ovdk-away'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Open in Chat'; a.setAttribute('aria-label', 'Open in Chat'); a.setAttribute('data-ov-tip', 'Open in Chat'); a.innerHTML = svg('<path d="M13.5 5.5h5v5M18.5 5.5l-7.5 7.5M17 13.5v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 17.5v-9A1.5 1.5 0 0 1 6.5 7h4"/>'); return a; };
    async function chatCall(path, init = {}, renewed = false) {
        const { type: _type, active, ...rest } = init;
        const t = await tokenOf();
        if (active && !active()) return null;
        const headers = { accept: 'application/json', ...(init.body ? { 'content-type': init.type || 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t}` } : {}) };
        return ovFetch(chatBase() + path, { ...rest, headers, credentials: 'omit' }).then(async (r) => {
            // 4.260.0: a refused token is renewed once and asked again (the owner, 11-15: "All my chat messages
            // disappeared": the token ran out during a Network deploy and the tab said "Sign in to Chat").
            if (r.status === 401 && !renewed && t && typeof o.renew === 'function' && (!active || active())) {
                const fresh = await Promise.resolve(o.renew()).catch(() => null);
                if (fresh && fresh !== t) return chatCall(path, init, true);
            }
            const b = await r.json().catch(() => ({}));
            if (!r.ok) { const e = new Error(b.error || `HTTP ${r.status}`); e.status = r.status; e.code = b.code || null; throw e; }
            return b;
        });
    }
    function readUnread() {
        clearTimeout(chats.unreadT);
        chatCall('/api/dm/unread').then((b) => { chats.unread = Number(b && b.unread) || 0; }).catch(() => { /* Chat away: no count */ });
        if (panelActive('chats')) chats.unreadT = setTimeout(readUnread, 30000);
    }
    const when = (iso) => {
        const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return '';
        const m = Math.max(0, Math.round((Date.now() - t) / 60000));
        return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
    };
    // "answered 4 min ago", and "answered just now" when it was this minute.
    const answered = (iso) => { const w = when(iso); return !w ? '' : w === 'now' ? 'answered just now' : `answered ${w} ago`; };
    function avatar(p, group) {
        const a = h('span', 'ovdk-av');
        const url = p && /^https:\/\//.test(String(p.avatar_url || '')) ? p.avatar_url : '';
        const first = () => String((p && (ovAccountLabel(p))) || '?').trim().charAt(0).toUpperCase() || '?';
        // A picture that does not load (a moved or deleted file) shows the initial, never an empty circle.
        // Item 124: or the drawing their name makes, where the page has faces 'names' (navbar.js OV.face; faces.js).
        const face = (broken) => root.OV && typeof root.OV.face === 'function' && root.OV.face(a, p, 0, broken);
        if (url && !group) { const img = h('img'); img.src = url; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.onerror = () => { img.remove(); a.textContent = first(); a.classList.add('is-initial'); face(true); }; a.append(img); }
        else { a.textContent = group ? '#' : first(); if (!group) face(false); }
        if (!url || group) { let hue = 0; for (const c of String((p && (p.username || '')) || '')) hue = (hue * 31 + c.charCodeAt(0)) % 360; a.classList.add('is-initial'); a.style.setProperty('--ovdk-hue', String(hue)); }
        return a;
    }
    function groupAvatar(c) {
        const people = others(c).slice(0, 3);
        if (!people.length) return avatar({}, false);
        const stack = h('span', 'ovdk-av ovdk-av-group');
        people.forEach((p) => stack.append(avatar(p, false)));
        return stack;
    }
    // Legacy spelling is presentation only. It must never choose a recipient or grant an edit.
    const isMe = p => o.meSubject ? subjectOf(p) === o.meSubject : !subjectOf(p) && !!me() && p.username === me();
    const others = c => (c.participants || []).filter(p => !isMe(p));
    const titleOf = (c) => c.name || others(c).map((p) => ovAccountLabel(p)).join(', ') || 'Just you';
    // §Z.3: the conversation's title with each person's name in a span of its own, so every name wears its effect.
    const titleInto = (el, c) => {
        if (!c) { el.textContent = 'Conversation'; return el; }
        if (c.name) { el.textContent = c.name; return el; }
        const people = others(c);
        if (!people.length) { el.textContent = 'Just you'; return el; }
        el.textContent = '';
        people.forEach((p, i) => {
            if (i) el.appendChild(document.createTextNode(', '));
            const s = setSubject(h('span', ''), p); s.textContent = ovAccountLabel(p) || '';
            el.appendChild(s);
        });
        return el;
    };
    const titleEl = (c) => titleInto(h('b', ''), c);
    // The Dock's own thread and list (not Chat's framed app, which keeps its own session) are drawn again for a new account.
    function accountChanged() {
        leaveChat();
        chats.list = null;
        const panel = chats.panel;
        if (!panel || !panel.isConnected || (chatApp_.wrap && chatApp_.wrap.parentElement === panel)) return;
        panel.textContent = '';
        if (panelActive('chats')) chatList();
    }
    async function chatList() {
        leaveChat();
        const panel = chats.panel; if (!panel) return;
        const who = reader();
        if (!chats.list) { panel.innerHTML = '<div class="ovdk-wait"><span></span></div>'; }
        const sharing = chats.draft && canWriteChat() ? load('dock-share.js', () => !!(root.OpenVibeDockShare && root.OpenVibeDockShare.bar)) : null;
        try {
            // 4.293.0: Global's count is what came after where you stopped (Chat counts it; else this device's mark).
            const markJob = readMark();
            const [dm, ai, people, srv, glob] = await Promise.all([chatCall('/api/dm/conversations'), Promise.resolve(null), friendsCall('').catch(() => chatCall('/api/dm/contacts').catch(() => null)), chatCall('/api/chat/servers?limit=30').catch(() => null),
                markJob.then((mk) => (mk.unread != null || !mk.id ? null : chatCall(`/api/chat/global/history?after_id=${mk.id}&limit=100`).catch(() => null)))]);
            const mark = await markJob;
            if (who !== reader()) return; // fetched for the account before: the next one's list is drawn instead
            chats.globalMore = !!mark.more || !!(glob && glob.complete === false);
            chats.globalNew = mark.unread != null ? mark.unread
                : glob && Array.isArray(glob.messages) ? glob.messages.filter((m) => m && !m.is_deleted && m.message && Number(m.id) > mark.id && !isMe(m)).length : 0;
            chats.servers = srv && Array.isArray(srv.mine) ? srv.mine.slice(0, 12) : [];
            chats.publicServers = srv && Array.isArray(srv.public) ? srv.public.slice(0, 30) : [];
            chats.people = people && Array.isArray(people.mutual) ? { friends: people.mutual, requests: people.requests || [], asked: people.asked || [], network: true } : people && Array.isArray(people.friends) ? people : null;
            chats.list = dm.conversations || [];
            chats.vibeSummary = ai && ai.count ? { kind: 'vibe', count: ai.count, latest: ai.conversations && ai.conversations[0], last_message_at: ai.conversations && ai.conversations[0] && ai.conversations[0].last_message_at } : null;
        } catch (e) { if (panel !== chats.panel || !panelActive('chats') || chats.view || who !== reader()) return; panel.textContent = ''; panel.append(h('div', 'ovdk-none', e.status === 401 ? 'Sign in to Chat to see your conversations.' : 'Your chats did not load. Check your connection, then open them again.')); return; }   // chatFoot went in 4.200.0; its call here threw after the words (11-28)
        if (sharing) await sharing;
        if (panel !== chats.panel || !panelActive('chats') || chats.view || who !== reader()) return;
        panel.textContent = '';
        if (chats.draft && canWriteChat() && root.OpenVibeDockShare) panel.append(root.OpenVibeDockShare.bar({ draft: chats.draft, h, chatCall, host: inline, cancel: () => { chats.draft = null; chatList(); }, open: (id) => { chats.list = null; return openChat(String(id), true); } }));
        // 4.263.0: no row of its own for "Open in Chat" (it held one icon over the segments); Messages ends with the way there.
        // 4.263.0 (the owner, 11-15: "segments Messages · Friends · Global · Servers; Friends Discord-style … no add field
        // over the DMs; no Vibe row"): one segment at a time, the last one remembered; each says what waits in it.
        const SEGS = [['messages', 'Messages', G.chat], ['friends', 'Friends', G.people], ['global', 'Global', G.globe], ['servers', 'Servers', G.server]];
        let seg = chats.seg || (() => { try { return localStorage.getItem('ovdk-chat-seg') || 'messages'; } catch { return 'messages'; } })();
        if (!SEGS.some(([id]) => id === seg)) seg = 'messages';
        const waiting = {
            messages: chats.list.reduce((n, c) => n + (Number(c.unread_count) || 0), 0),
            friends: chats.people ? (chats.people.requests || []).filter((p) => !ignoredRequests().has(personKey(p))).length : 0,
            servers: (chats.servers || []).reduce((n, sv) => n + (sv.muted ? 0 : Number(sv.unread) || 0), 0),
            global: chats.globalNew || 0,
        };
        const segBar = h('div', 'ovdk-segs'); segBar.setAttribute('role', 'tablist'); segBar.setAttribute('aria-label', 'Chat');
        const scroll = h('div', 'ovdk-scroll');
        const messagesPane = () => {
            const box = h('div', 'ovdk-pane');
            if (!chats.list.length) {
                const none = h('div', 'ovdk-none');
                none.append(h('b', '', 'No conversations yet'), document.createTextNode('A message to someone on OpenVibe starts one, and it shows here on every site.'));
                const go = h('button', 'ovdk-none-go', 'Find your friends'); go.type = 'button'; go.addEventListener('click', () => pick('friends'));
                none.append(go); box.append(none); return box;
            }
            const scroll = box;
                const ul = h('ul', 'ovdk-chats');
                chats.list.filter((c) => !chats.filter || titleOf(c).toLowerCase().includes(chats.filter)).sort((a, b) => String(b.last_message_at || b.updated_at || '').localeCompare(String(a.last_message_at || a.updated_at || ''))).forEach((c) => {
                    const li = h('li'), b = h('button', 'ovdk-chat');
                    b.type = 'button';
                    const unread = Number(c.unread_count) || 0;
                    const mine = (c.participants || []).some((p) => p.id === c.last_sender_id && isMe(p));
                    const body = h('span', 'ovdk-chat-b');
                    body.append(titleEl(c), h('span', 'ovdk-chat-p', c.last_message ? `${mine ? 'You: ' : ''}${String(c.last_message).replace(/\s+/g, ' ').slice(0, 140)}` : 'No messages yet'));
                    const meta = h('span', 'ovdk-chat-m');
                    meta.append(h('time', '', when(c.last_message_at || c.updated_at)));
                    if (unread) meta.append(h('b', 'ovdk-unread', unread > 99 ? '99+' : String(unread)));
                    b.append(c.is_group ? groupAvatar(c) : avatar(others(c)[0] || {}, false), body, meta);
                    b.setAttribute('aria-label', `${titleOf(c)}${unread ? `, ${unread} unread` : ''}`);
                    if (unread) li.className = 'is-unread';
                    b.addEventListener('click', () => openChat(String(c.id), true));
                    li.append(b); ul.append(li);
                });
            scroll.append(ul);
            const all = h('a', 'ovdk-gl-open'); all.href = 'https://openvibe.chat/messages'; all.append(icon(G.chat), h('span', '', 'All your messages on Chat'), icon(G.open || G.chat));
            box.append(all);
            return box;
        };
        const paint = () => {
            segBar.querySelectorAll('[data-seg]').forEach((b) => { const on = b.dataset.seg === seg; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
            scroll.textContent = ''; scroll.dataset.seg = seg; scroll.scrollTop = 0;
            scroll.append(seg === 'friends' ? friendsPane(chats.people, () => { chats.list = chats.list || []; paint(); })
                : seg === 'global' ? globalPane() : seg === 'servers' ? serversPane(chats.servers || [], chats.publicServers || [], () => paint()) : messagesPane());
            wearNames(scroll);
        };
        const pick = (id) => { seg = id; chats.seg = id; try { localStorage.setItem('ovdk-chat-seg', id); } catch { /* private mode */ } paint(); };
        for (const [id, label, glyph] of SEGS) {
            const b = h('button', 'ovdk-seg'); b.type = 'button'; b.dataset.seg = id; b.setAttribute('role', 'tab');
            b.append(icon(glyph), h('span', 'ovdk-seg-l', label));
            const n = waiting[id] || 0;
            // Red asks for you (a message to you, a friend request, a server you have not muted); Global's new posts are a
            // quiet blue, like the feed's: there to see, never urgent (the owner, 11-16).
            if (n) { b.append(h('b', `ovdk-seg-n${id === 'global' ? ' is-quiet' : ''}`, n > 99 || (id === 'global' && chats.globalMore && n >= 99) ? '99+' : id === 'global' && chats.globalMore ? `${n}+` : String(n))); b.setAttribute('aria-label', `${label}, ${n} ${id === 'global' ? 'new' : 'waiting'}`); }
            b.addEventListener('click', () => pick(id));
            segBar.append(b);
        }
        segBar.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const i = SEGS.findIndex(([id]) => id === seg), next = SEGS[(i + (e.key === 'ArrowRight' ? 1 : SEGS.length - 1)) % SEGS.length][0];
            e.preventDefault(); pick(next); const nb = segBar.querySelector(`[data-seg="${next}"]`); if (nb) nb.focus();
        });
        panel.append(segBar, scroll);
        paint();
        // The segments' ink (4.284.0, ov-tabs.js): it glides to the chosen one, from where it was when the panel is drawn again.
        load('ov-tabs.js', () => !!root.OVTabs).then((ok) => { if (ok && segBar.isConnected) root.OVTabs.ink(segBar, { key: 'ovdk-chat' }); });
    }
    /**
     * Your friends, on top of your conversations (4.249.0; the owner, 11-14: "our entire OpenVibe.chat product should be a
     * part of the chat tab in the menu … add friends on there … that's where your friends should be"): a row of their
     * faces (a press opens your conversation with them, or starts one), the requests waiting for you with Accept, and
     * Add a friend by username. Chat's /api/dm/contacts.
     */
    /** Friends are the account's (Network, 4.249.0): /api/v1/me/friends with the person's token. */
    async function friendsCall(path, init = {}) {
        const t = await tokenOf();
        if (!t) throw new Error('signed out');
        const r = await ovFetch(`https://openvibe.network/api/v1/me/friends${path}`, { ...init, credentials: 'omit', headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${t}` } });
        const b = await r.json().catch(() => ({}));
        if (!r.ok) { const e = new Error(b.detail || b.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
        return b;
    }
    // ── 4.263.0: the Chat tab's Friends, Global and Servers (the owner, 11-15) ──
    const CHAT_SITE = 'https://openvibe.chat';
    const personKey = p => subjectOf(p) || (p.id != null ? 'chat:' + p.id : '');
    /** Requests you ignored stay out of the list on this device (the Network keeps no request inbox to decline). */
    function ignoredRequests() { if (!o.meSubject) return new Set(); try { return new Set(JSON.parse(localStorage.getItem('ovdk-fr-ignored:' + o.meSubject) || '[]')); } catch { return new Set(); } }
    function ignoreRequest(p) { try { if (!o.meSubject || !personKey(p)) return; const s0 = ignoredRequests(); s0.add(personKey(p)); localStorage.setItem('ovdk-fr-ignored:' + o.meSubject, JSON.stringify([...s0].slice(-200))); } catch { /* private mode */ } }
    /** Your conversation with a friend, or a new one. */
    async function talkTo(p, people) {
        const sub = subjectOf(p), local = !people.network && p.id != null;
        if (!sub && !local) return;
        const one = (chats.list || []).find(c => !c.is_group && others(c).some(x =>
            sub ? subjectOf(x) === sub : Number(x.id) === Number(p.id)));
        if (one) { openChat(String(one.id), true); return; }
        try { const out = await chatCall('/api/dm/conversations', { method: 'POST', body: JSON.stringify(sub ? { subject_ids: [sub] } : { user_ids: [p.id] }) }); const id = out && (out.conversation ? out.conversation.id : out.id); if (id != null) openChat(String(id), true); }
        catch { /* the list stays */ }
    }
    /** Friends, Discord-style: add someone at the top, then the requests waiting for you (Accept or Ignore), the ones
     *  online now (where), the rest, and the ones you asked. A press on a friend opens your conversation. */
    function friendsPane(people, repaint) {
        const box = h('div', 'ovdk-pane ovdk-fr');
        if (!people) { const none = h('div', 'ovdk-none'); none.append(h('b', '', 'Your friends show here'), document.createTextNode('Sign in to OpenVibe to see them and add someone.')); box.append(none); return box; }
        const add = h('form', 'ovdk-addfriend');
        const input = h('input'); input.type = 'text'; input.name = 'username'; input.placeholder = 'Add a friend by username'; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', 'Add a friend by username');
        // 4.275.0 (the owner's phone, 11-15: "auto fill", "icon"): a person-plus button, and names offered as you type.
        const go = h('button', 'ovdk-addfriend-go'); go.type = 'submit'; go.append(icon(G.personAdd)); go.setAttribute('aria-label', 'Add friend'); go.title = 'Add friend';
        const note = h('p', 'ovdk-addfriend-note'); note.hidden = true; note.setAttribute('role', 'status');
        add.append(input, go);
        const sug = h('ul', 'ovdk-suggest'); sug.id = `ovdk-sug-${Math.random().toString(36).slice(2, 8)}`; sug.setAttribute('role', 'listbox'); sug.setAttribute('aria-label', 'People'); sug.hidden = true;
        input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', sug.id); input.setAttribute('aria-expanded', 'false');
        const known = new Set([...(people.friends || []), ...(people.asked || [])].map((x) => String(x.username || '').toLowerCase()).filter(Boolean));
        let sugTimer = 0, sugSeq = 0, active = -1, picked = null;
        const closeSug = () => { sug.hidden = true; sug.textContent = ''; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
        const pickSug = (u) => { picked = subjectOf(u); input.value = u.username; closeSug(); if (typeof add.requestSubmit === 'function') add.requestSubmit(); else add.dispatchEvent(new Event('submit', { cancelable: true })); };
        const mark = (i) => {
            const opts = [...sug.children]; if (!opts.length) return;
            active = (i + opts.length) % opts.length;
            opts.forEach((o, k) => o.setAttribute('aria-selected', String(k === active)));
            input.setAttribute('aria-activedescendant', opts[active].id);
        };
        input.addEventListener('input', () => {
            picked = null; sugSeq++; clearTimeout(sugTimer);
            const q = input.value.trim().replace(/^@/, '');
            if (q.length < 2) { closeSug(); return; }
            sugTimer = setTimeout(async () => {
                const seq = ++sugSeq;
                let users = [];
                try { const d = await chatCall(`/api/dm/users/search?q=${encodeURIComponent(q.slice(0, 40))}`); users = d && Array.isArray(d.users) ? d.users : []; } catch { users = []; }
                if (seq !== sugSeq) return;
                sug.textContent = ''; active = -1;
                users.filter((u) => u && u.username && !known.has(String(u.username).toLowerCase())).slice(0, 6).forEach((u, k) => {
                    const li = h('li', 'ovdk-sug'); li.id = `${sug.id}-${k}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
                    const body = h('span', 'ovdk-row-b'); body.append(named(String(ovAccountLabel(u)).slice(0, 60), u), h('span', 'ovdk-row-p', `@${u.username}`));
                    const plus = icon(G.personAdd); plus.classList.add('ovdk-row-go');
                    li.append(avatar(u, false), body, plus);
                    li.addEventListener('pointerdown', (e) => e.preventDefault());   // the field keeps the focus
                    li.addEventListener('click', () => pickSug(u));
                    sug.append(li);
                });
                sug.hidden = !sug.children.length; input.setAttribute('aria-expanded', String(!sug.hidden));
            }, 180);
        });
        input.addEventListener('keydown', (e) => {
            if (sug.hidden) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); mark(active + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); mark(active - 1); }
            else if (e.key === 'Escape') { e.preventDefault(); closeSug(); }
            else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); const o = sug.children[active]; if (o) o.click(); }
        });
        input.addEventListener('blur', () => setTimeout(closeSug, 150));
        add.addEventListener('submit', async (e) => {
            e.preventDefault();
            const u = input.value.replace(/^@/, '');
            if (go.disabled || !/^[A-Za-z0-9_]{3,24}$/.test(u)) return;
            go.disabled = true; note.hidden = false; note.textContent = 'Sending…';
            try {
                let mutual = false;
                if (people.network) { const out = await friendsCall(`/${encodeURIComponent(picked || u)}`, { method: 'PUT', body: '{}' }); mutual = !!(out && out.friend && out.friend.state === 'friends'); }
                else { const out = await chatCall('/api/dm/contacts', { method: 'POST', body: JSON.stringify({ username: u }) }); mutual = !!(out && out.status === 'friend'); }
                note.textContent = mutual ? `You and @${u} are friends.` : `Asked @${u} to be your friend.`; input.value = ''; closeSug();
                known.add(u.toLowerCase()); picked = null;
            }
            catch (err) { note.textContent = (err && err.message) || 'That did not send.'; }
            finally { go.disabled = false; }
        });
        const addBox = h('div', 'ovdk-fr-add'); addBox.append(add, sug, note); box.append(addBox);
        const section = (title, list, row) => { if (!list.length) return; box.append(h('p', 'ovdk-sec', `${title} · ${list.length}`)); const ul = h('ul', 'ovdk-rows'); list.forEach((p, i) => { const li = row(p); li.style.setProperty('--i', String(Math.min(i, 12))); ul.append(li); }); box.append(ul); };
        const face = (p) => { const f = avatar(p, false); if (p.online) { f.classList.add('is-online'); f.title = p.site ? `Online on ${p.site}` : 'Online'; } return f; };
        const nameOf = (p) => String(ovAccountLabel(p) || 'Someone').slice(0, 60);
        const ign = ignoredRequests();
        section('Pending', (people.requests || []).filter((p) => !ign.has(personKey(p))), (p) => {
            const li = h('li', 'ovdk-row is-request');
            const body = h('span', 'ovdk-row-b'); body.append(named(nameOf(p), p), h('span', 'ovdk-row-p', 'Wants to be your friend'));
            const acts = h('span', 'ovdk-row-acts');
            const ok = h('button', 'ovdk-request-ok', 'Accept'); ok.type = 'button';
            const no = h('button', 'ovdk-request-no', 'Ignore'); no.type = 'button';
            ok.addEventListener('click', async () => {
                ok.disabled = true; no.disabled = true;
                try {
                    if (people.network && !subjectOf(p)) throw new Error('Reopen this request in Network.');
                    if (people.network) await friendsCall(`/${subjectOf(p)}/accept`, { method: 'POST', body: '{}' });
                    else await chatCall('/api/dm/contacts', { method: 'POST', body: JSON.stringify({ username: p.username }) });
                    people.requests = (people.requests || []).filter((x) => personKey(x) !== personKey(p));
                    people.friends = [{ ...p, online: !!p.online }, ...(people.friends || [])];
                    repaint();
                } catch { ok.disabled = false; no.disabled = false; ok.textContent = 'Try again'; }
            });
            no.addEventListener('click', () => { ignoreRequest(p); repaint(); });
            acts.append(ok, no);
            li.append(face(p), body, acts);
            return li;
        });
        const friend = (p) => {
            const li = h('li'), b = h('button', 'ovdk-row'); b.type = 'button';
            const body = h('span', 'ovdk-row-b'); body.append(named(nameOf(p), p), h('span', 'ovdk-row-p', p.online ? (p.site ? `Online on ${p.site}` : 'Online') : `@${p.username || ''}`));
            const go = icon(G.chat); go.classList.add('ovdk-row-go');
            b.append(face(p), body, go); b.setAttribute('aria-label', `Message ${nameOf(p)}${p.online ? ', online' : ''}`);
            b.addEventListener('click', () => talkTo(p, people));
            li.append(b); return li;
        };
        const all = people.friends || [];
        section('Online', all.filter((p) => p.online), friend);
        section('Offline', all.filter((p) => !p.online), friend);
        section('Asked', people.asked || [], (p) => {
            const li = h('li', 'ovdk-row is-asked');
            const body = h('span', 'ovdk-row-b'); body.append(named(nameOf(p), p), h('span', 'ovdk-row-p', 'Waiting for them to add you back'));
            li.append(face(p), body); return li;
        });
        // 4.275.0 (the owner, 11-15: "improve"): the people you already talk to, each one tap from a friend. 4.288.0 (the
        // owner, 11-16: "how come the suggested friends goes away when you add someone"): always, not only while the list
        // is empty; anyone already a friend, asked or asking you is left out.
        const asking = new Set((people.requests || []).map((x) => String(x.username || '').toLowerCase()));
        const seen = new Set();
        const talk = [];
        for (const c of chats.list || []) {
            if (c.is_group) continue;
            for (const x of others(c)) {
                const k = String(x.username || '').toLowerCase();
                if (!k || seen.has(k) || known.has(k) || asking.has(k)) continue;
                seen.add(k); talk.push(x);
            }
        }
        const empty = !all.length && !(people.requests || []).length && !(people.asked || []).length;
        if (talk.length || empty) {
            if (talk.length) {
                section('People you talk to', talk.slice(0, empty ? 8 : 6), (p) => {
                    const li = h('li', 'ovdk-row is-request is-suggest');
                    const body = h('span', 'ovdk-row-b'); body.append(named(nameOf(p), p), h('span', 'ovdk-row-p', `@${p.username}`));
                    const ask = h('button', 'ovdk-add-q ovdk-ask'); ask.type = 'button'; ask.append(icon(G.personAdd), h('span', '', 'Add')); ask.setAttribute('aria-label', `Add ${nameOf(p)} as a friend`);
                    ask.setAttribute('aria-label', `Add ${nameOf(p)} as a friend`);
                    ask.addEventListener('click', async () => {
                        ask.disabled = true;
                        try {
                            if (people.network && !subjectOf(p)) throw new Error('Reopen this request in Network.');
                            if (people.network) await friendsCall(`/${subjectOf(p)}`, { method: 'PUT', body: '{}' });
                            else await chatCall('/api/dm/contacts', { method: 'POST', body: JSON.stringify({ username: p.username }) });
                            people.asked = [...(people.asked || []), p]; repaint();
                        } catch { ask.disabled = false; ask.lastChild.textContent = 'Try again'; }
                    });
                    li.append(face(p), body, ask);
                    return li;
                });
            } else if (empty) {
                const none = h('div', 'ovdk-none ovdk-none-soft'); none.append(icon(G.people), h('b', '', 'No friends yet'), document.createTextNode('Type a name above: people show as you type. When they add you back, you are friends on every OpenVibe site.'));
                box.append(none);
            }
        }
        return box;
    }
    /** Global, built in (4.275.0; the owner's phone, 11-15: "Global chat did not load … improve"): what everyone is saying,
     *  newest last, new lines every few seconds while it is open, and a box to say something (Chat's /api/chat/send, as the
     *  person). A quiet link still opens the full room on openvibe.chat.
     *  4.293.0 (the owner, 11-17: "remember where you were in the chat last … new messages … in the middle of the chat
     *  wherever you last read so that you can scroll through and read them all, and then that should actually mark these
     *  down as you scroll through them … animated … smart and fast"): Global opens where you stopped, at a New messages
     *  line with what you read just above it. A line counts as read once it has been on screen a moment; the Global count
     *  falls as you go, and the mark is kept on this device and on Chat, the same on every site. A pill says how many
     *  wait below you and takes you there (or marks them all read); older lines come as you scroll up; the last lines
     *  stay in memory, so coming back to Global paints at once. */
    function globalPane() {
        const box = h('div', 'ovdk-pane ovdk-gl');
        const top = h('div', 'ovdk-gl-top');
        const full = h('a', 'ovdk-gl-full'); full.href = `${CHAT_SITE}/`; full.target = '_blank'; full.rel = 'noopener'; full.append(icon(G.open || G.chat)); full.setAttribute('aria-label', 'Open Global chat on openvibe.chat'); full.title = 'Open on openvibe.chat';
        top.append(icon(G.globe), h('span', 'ovdk-gl-title', 'Everyone on OpenVibe'), full);
        const older = h('div', 'ovdk-gl-older');
        const list = h('ul', 'ovdk-gl-list'); list.setAttribute('aria-label', 'Global chat'); list.setAttribute('aria-live', 'polite');
        const wait = h('div', 'ovdk-wait'); wait.append(h('span'));
        const quiet = h('p', 'ovdk-gl-quiet', 'It is quiet in Global. Say the first thing.'); quiet.hidden = true;
        // The pill: what waits below the screen, and a way to say it is all read.
        const jump = h('div', 'ovdk-gl-jump'); jump.hidden = true;
        const pill = h('span', 'ovdk-gl-jump-c');
        const jumpGo = h('button', 'ovdk-gl-jump-go'); jumpGo.type = 'button';
        const jumpN = h('span', 'ovdk-gl-jump-n', '');
        jumpGo.append(icon(G.down), jumpN);
        const jumpRead = h('button', 'ovdk-gl-jump-read'); jumpRead.type = 'button'; jumpRead.append(icon(G.check));
        jumpRead.setAttribute('aria-label', 'Mark all as read'); jumpRead.title = 'Mark all as read'; jumpRead.append(h('span', 'ovdk-gl-jump-w', 'Mark read'));
        pill.append(jumpGo, jumpRead); jump.append(pill);
        const say = h('form', 'ovdk-gl-say');
        const field = h('input'); field.type = 'text'; field.maxLength = 500; field.placeholder = 'Say something to everyone'; field.setAttribute('aria-label', 'Message to Global chat'); field.autocomplete = 'off'; field.enterKeyHint = 'send';
        const send = h('button', 'ovdk-gl-send'); send.type = 'submit'; send.append(icon(G.send)); send.setAttribute('aria-label', 'Send');
        const sayNote = h('p', 'ovdk-gl-note'); sayNote.hidden = true; sayNote.setAttribute('role', 'status');
        say.append(field, send);
        box.append(top, wait, older, list, quiet, jump, say, sayNote);

        let lastId = 0, firstId = 0, timer = 0, readTo = 0, divider = null, io = null, topIo = null, dwell = 0, frame = 0;
        let moreAfter = false, noOlder = false, busyOlder = false, busyAfter = false;
        const unread = new Map();       // id → a line after the mark, not yet on screen long enough
        const onScreen = new Set();     // the unread lines the screen shows now
        const sc = () => box.closest('.ovdk-scroll');
        const motionOff = () => document.documentElement.getAttribute('data-ov-motion') === 'off';
        const nearEnd = () => { const el = sc(); return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120; };
        const scrollTo = (topPx, smooth) => { const el = sc(); if (el) el.scrollTo({ top: topPx, behavior: smooth && !motionOff() ? 'smooth' : 'auto' }); };
        const toEnd = (smooth) => requestAnimationFrame(() => { const el = sc(); if (el) scrollTo(el.scrollHeight, smooth); });
        const shown = (m) => m && !m.is_deleted && m.message;
        const mine = isMe;
        const byId = (a, b2) => Number(a.id) - Number(b2.id) || String(a.timestamp || '').localeCompare(String(b2.timestamp || ''));

        /** 4.312.0 (the owner's phone, 11-18: "tap don't open user menu"): a press on a name or a face opens the person's
         *  sheet: their profile, a message, a mention in the box, their channel (Watch when they are live). */
        async function personSheet(who, anchor) {
            const P = root.OpenVibePicker || await new Promise((ok) => { const sc2 = document.createElement('script'); sc2.src = siblingRev('ov-picker.js'); sc2.onload = () => ok(root.OpenVibePicker || null); sc2.onerror = () => ok(null); document.head.append(sc2); });
            // A rename rebind during the load wins (04:08): the sheet opens for whoever the
            // anchor points at NOW, never the identity captured when the tap began.
            if (anchor && anchor._ovdkWho && anchor._ovdkWho !== who) who = anchor._ovdkWho;
            const u = String((who && who.username) || '');
            if (!/^[A-Za-z0-9_.-]{1,40}$/.test(u)) return;
            const name = String(ovAccountLabel(who)).slice(0, 40);
            const sub = subjectOf(who);
            const publicSub = sub && profileIsPublic(who) ? sub : null;
            const profile = publicSub ? 'https://openvibe.network/u/' + publicSub : `https://openvibe.network/@${encodeURIComponent(u.toLowerCase())}`;
            if (!P) { window.open(profile, '_blank', 'noopener'); return; }
            const self = isMe(who);
            const rows = [
                { id: 'profile', name: self ? 'Your profile' : 'Profile', line: publicSub ? `openvibe.network/u/${publicSub}` : `openvibe.network/@${u}`, svg: svg(G.people) },
                ...(!self && me() && sub ? [{ id: 'message', name: 'Message', line: `A conversation with ${name}`, svg: svg(G.chat) }] : []),
                ...(!self ? [{ id: 'mention', name: 'Mention', line: `Put @${u} in your message`, svg: svg(G.pencil) }] : []),
                who.live && who.url ? { id: 'watch', name: 'Watch', line: `${name} is live now`, svg: svg(G.vibe) } : { id: 'channel', name: 'Channel', line: `openvibe.live/${u}`, svg: svg(G.globe) },
            ];
            const handle = P.open({ anchor, title: name, intro: `@${u}`, search: false, rows, onClose: () => { if (anchor && anchor._ovdkPicker === handle) anchor._ovdkPicker = null; }, onPick: (row) => {
                if (row.id === 'profile') window.open(profile, '_blank', 'noopener');
                else if (row.id === 'channel') window.open('https://openvibe.live/' + (sub ? 'u/' + sub : encodeURIComponent(u)), '_blank', 'noopener');
                else if (row.id === 'watch') window.open(who.url, '_blank', 'noopener');
                else if (row.id === 'message') talkTo(who, { network: true });
                else if (row.id === 'mention') { const at = `@${u} `; if (!field.value.includes(at)) field.value = `${at}${field.value}`; field.focus(); try { field.setSelectionRange(field.value.length, field.value.length); } catch { /* not a text field */ } }
            } });
            if (anchor) anchor._ovdkPicker = handle;
        }
        /** A name or a face that opens its person's sheet, by press or by Enter. */
        // Rebindable (03:48): a folded rename re-points the SAME nodes at the new identity;
        // one listener reads whoever the node currently points at, so a tap can never open
        // the first announcement's sheet from a card that now shows its successor.
        const asPerson = (node, who) => {
            if (!node || !who || !who.username) return node;
            // A picker already open on this node still shows the OLD identity (04:08):
            // close it when a rename rebinds the node underneath it.
            const prevWho = node._ovdkWho;
            if (prevWho && node._ovdkPicker && (prevWho.username !== who.username || prevWho.subject !== who.subject || prevWho.url !== who.url || prevWho.name !== who.name)) {
                try { node._ovdkPicker.close(); } catch { /* already gone */ }
                node._ovdkPicker = null;
            }
            node._ovdkWho = who;
            if (!node._ovdkPersonBound) {
                node._ovdkPersonBound = true;
                node.classList.add('ovdk-person'); node.setAttribute('role', 'button'); node.tabIndex = 0;
                const go = (e) => { e.preventDefault(); e.stopPropagation(); personSheet(node._ovdkWho, node); };
                node.addEventListener('click', go);
                node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
            }
            node.setAttribute('aria-label', `${ovAccountLabel(who)}: profile, message, mention`);
            return node;
        };
        const liveWhoOf = (card) => ({ username: card.username, subject: card.subject, name: card.name, display_name: card.name, live: true, url: card.url, ...profileFlags(card) });
        function rowOf(m) {
            // An event (someone went live, a Rundown episode, a run of deploys, a widget) is a card, as on Live (4.284.0,
            // ov-chat-cards.js; the owner: Global "is missing all the styles that exist when you're out").
            const C = root.OVChatCards; const card = C && C.of(m);
            if (card) return C.render(card);
            const li = h('li', 'ovdk-gl-row');
            const who = { username: m.username, display_name: ovAccountLabel(m), avatar_url: m.avatar_url, subject: subjectOf(m), ...profileFlags(m) };
            const head = h('span', 'ovdk-gl-h'); head.append(asPerson(setSubject(h('b', '', String(ovAccountLabel(m) || 'Someone').slice(0, 40)), who), who), h('time', '', when(m.timestamp)));
            const body = h('span', 'ovdk-gl-b'), line = h('span', 'ovdk-gl-t');
            const raw = String(m.message).replace(/\s+/g, ' ');
            ovMentionText(line, raw.slice(0, 500), raw.length <= 500 ? m.mentions : null);
            body.append(head, line);
            li.append(asPerson(avatar(who, false), who), body);
            return li;
        }
        /** The last lines, kept for the next time Global opens in this page (it paints from them at once). */
        function remember(rows) {
            const all = new Map((chats.glMsgs || []).map((m) => [Number(m.id), m]));
            for (const m of rows) if (shown(m)) all.set(Number(m.id), m);
            chats.glMsgs = [...all.values()].sort(byId).slice(-300);
            chats.glAt = Date.now();
        }
        function newLine() {
            const d = h('li', 'ovdk-gl-new'); d.setAttribute('role', 'separator'); d.setAttribute('aria-label', 'New messages below');
            d.append(h('span', 'ovdk-gl-new-l', 'New messages'));
            return d;
        }
        /** A line after the mark that is not the person's own is new: lit until it has been on screen. */
        function track(el, m) {
            const id = Number(m.id) || 0;
            if (id <= readTo || mine(m)) return;
            el.classList.remove('is-read'); el.classList.add('is-unread');
            unread.set(id, el);
            if (io) io.observe(el);
        }
        function addRows(rows, { scroll = false, initial = false } = {}) {
            const keep = nearEnd();
            const fresh = (rows || []).filter((m) => shown(m) && Number(m.id) > lastId).sort(byId);
            for (const m of fresh) {
                const isNew = Number(m.id) > readTo && !mine(m);
                // The line goes where you stopped: on opening, or when lines come while you are reading further up.
                if (isNew && !divider && (initial || !keep)) { divider = newLine(); list.append(divider); }
                const C = root.OVChatCards; const card = C && C.of(m);
                let el;
                if (card && C.fold(list.lastElementChild, card)) {
                    el = list.lastElementChild;
                    if (card.kind === 'live') { const w = liveWhoOf(card); asPerson(el.querySelector('.ovcc-l b'), w); asPerson(el.querySelector('.ovcc-ic'), w); }
                }
                else {
                    el = card ? C.render(card) : rowOf(m); list.append(el);
                    if (card && card.kind === 'live') { const w = liveWhoOf(card); asPerson(el.querySelector('.ovcc-l b'), w); asPerson(el.querySelector('.ovcc-ic'), w); }
                }
                el.dataset.id = String(m.id);
                track(el, m);
                lastId = Math.max(lastId, Number(m.id) || 0);
                if (!firstId || Number(m.id) < firstId) firstId = Number(m.id);
            }
            remember(fresh);
            // A long tail is trimmed from the top only while you are at the end (never under what you are reading).
            if (keep && !initial && list.children.length > 400) {
                while (list.children.length > 300) { const f = list.firstElementChild; if (f === divider) divider = null; f.remove(); }
                const f = list.querySelector('[data-id]'); firstId = f ? Number(f.dataset.id) : firstId; noOlder = false;
            }
            quiet.hidden = list.children.length > 0;
            if (fresh.length && !initial && (scroll || keep)) toEnd(true);
            return fresh.length;
        }
        /** Older lines above the first one, the scroll kept where it was. */
        async function loadOlder() {
            if (busyOlder || noOlder || !firstId) return;
            busyOlder = true; older.classList.add('is-busy');
            try {
                const d = await chatCall(`/api/chat/global/history?limit=30&before=${firstId}`);
                const rows = (d && Array.isArray(d.messages) ? d.messages : []).filter(shown).sort(byId);
                if (!d || !d.more || !rows.length) noOlder = true;
                const el = sc(); const h0 = el ? el.scrollHeight : 0, t0 = el ? el.scrollTop : 0;
                const frag = document.createDocumentFragment();
                for (const m of rows) { if (Number(m.id) >= firstId) continue; const r = rowOf(m); r.dataset.id = String(m.id); frag.append(r); }
                list.insertBefore(frag, list.firstChild);
                if (rows.length) firstId = Math.min(firstId, ...rows.map((m) => Number(m.id)));
                remember(rows);
                if (el) el.scrollTop = t0 + (el.scrollHeight - h0);
            } catch { /* the next scroll up tries again */ }
            busyOlder = false; older.classList.remove('is-busy');
        }
        /** More of what came after (a long absence: a hundred at a time, as you reach the end). */
        async function loadAfter() {
            if (busyAfter || !lastId) return;
            busyAfter = true;
            try {
                const d = await chatCall(`/api/chat/global/history?after_id=${lastId}&limit=100`);
                addRows(d && d.messages);
                moreAfter = !!(d && d.complete === false);
            } catch { /* the next tick tries again */ }
            busyAfter = false;
            update();
        }
        /** Read down to a line: it and everything above it stop being new, here and in the Global count. */
        function readUpTo(id) {
            if (id > readTo) { readTo = id; markRead(id); }
            for (const [k, el] of unread) {
                if (k > readTo) continue;
                el.classList.remove('is-unread'); el.classList.add('is-read');
                unread.delete(k); onScreen.delete(el); if (io) io.unobserve(el);
            }
            update();
        }
        /** Every line still lit, read: the map is emptied whatever it holds (4.316.0, the owner's phone, 11-18: "Mark read"
         *  left "1 new message" up, and it came back on the next look). */
        function clearUnread() {
            for (const el of unread.values()) { el.classList.remove('is-unread'); el.classList.add('is-read'); if (io) io.unobserve(el); }
            unread.clear(); onScreen.clear();
        }
        async function markAll() {
            if (divider) { const d = divider; divider = null; d.classList.add('is-done'); setTimeout(() => d.remove(), motionOff() ? 0 : 360); }
            if (!moreAfter) { const top = Math.max(lastId, ...[...unread.keys()].map(Number).filter(Number.isFinite)); readUpTo(top); markRead(top, true); clearUnread(); update(); return; }
            // More waited than one page holds: read is the present. Global starts again from its newest lines.
            const d = await chatCall('/api/chat/global/history?limit=30').catch(() => null);
            const rows = d && Array.isArray(d.messages) ? d.messages : [];
            const top = Math.max(lastId, Number(d && d.latest_id) || 0, ...rows.map((m) => Number(m.id) || 0));
            for (const el of unread.values()) if (io) io.unobserve(el);
            unread.clear(); onScreen.clear();
            list.textContent = ''; lastId = 0; firstId = 0; moreAfter = false; noOlder = false;
            readTo = top; markRead(top, true);
            addRows(rows, { initial: true });
            update(); toEnd(false);
        }
        /** What is seen counts once the screen has held still a moment (a fast flick past is not reading). */
        function settle() {
            clearTimeout(dwell);
            if (!onScreen.size) return;
            dwell = setTimeout(() => {
                if (document.visibilityState !== 'visible' || !box.isConnected) return;
                let best = 0;
                for (const el of onScreen) best = Math.max(best, Number(el.dataset.id) || 0);
                if (best) readUpTo(best);
            }, 450);
        }
        function watch() {
            const el = sc();
            if (!el || io || typeof IntersectionObserver !== 'function') return;
            // The box at the bottom and the pill cover the last 64 px: a line under them is not on screen yet.
            io = new IntersectionObserver((entries) => {
                for (const e of entries) { if (e.isIntersecting && e.intersectionRatio >= 0.5) onScreen.add(e.target); else onScreen.delete(e.target); }
                settle();
            }, { root: el, rootMargin: '0px 0px -64px 0px', threshold: [0, 0.5, 1] });
            for (const r of unread.values()) io.observe(r);
            topIo = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadOlder(); }, { root: el, rootMargin: '240px 0px 0px 0px' });
            topIo.observe(older);
            // 4.316.0 (the owner's phone, 11-18: the pill did not "clear on scroll"): reaching the end reads what is there,
            // once the list holds still a moment, as the screen does for each line.
            let endT = 0;
            const atEnd = () => el.scrollHeight - el.scrollTop - el.clientHeight < 8;
            const onScroll = () => {
                if (!box.isConnected) { el.removeEventListener('scroll', onScroll); el.removeEventListener('touchend', onScroll); el.removeEventListener('wheel', onScroll); return; }
                cancelAnimationFrame(frame); frame = requestAnimationFrame(update);
                if (moreAfter && nearEnd()) loadAfter();
                clearTimeout(endT);
                if (!moreAfter && unread.size && atEnd()) {
                    endT = setTimeout(() => {
                        if (!box.isConnected || moreAfter || !atEnd() || document.visibilityState !== 'visible') return;
                        const top = Math.max(lastId, ...[...unread.keys()].map(Number).filter(Number.isFinite));
                        readUpTo(top); clearUnread(); update();
                    }, 450);
                }
            };
            el.addEventListener('scroll', onScroll, { passive: true });
            // A drag or a wheel at the very end moves nothing, so no scroll event comes: they ask the same question.
            el.addEventListener('touchend', onScroll, { passive: true });
            el.addEventListener('wheel', onScroll, { passive: true });
            const onShow = () => {
                if (!box.isConnected) { document.removeEventListener('visibilitychange', onShow); return; }
                if (document.visibilityState === 'visible') settle();
            };
            document.addEventListener('visibilitychange', onShow);
        }
        /** The Global count and the pill, from what is still new. */
        function update() {
            const n = unread.size;
            setGlobalCount(n, moreAfter);
            const el = sc();
            // The pill shows while a new line is still under the box at the bottom (or more wait to load), and counts
            // every line not read yet, the same number as the Global count.
            let first = null;
            if (el && n) {
                const edge = el.getBoundingClientRect().bottom - 64;
                for (const r of unread.values()) if (r.getBoundingClientRect().bottom > edge) { first = r; break; }
            }
            const wantPill = n > 0 && (!!first || moreAfter);
            if (wantPill) {
                const text = `${n}${moreAfter ? '+' : ''} new message${n === 1 && !moreAfter ? '' : 's'}`;
                if (jumpN.textContent !== text) { const was = jumpN.textContent; jumpN.textContent = text; if (was) { jumpN.classList.remove('is-tick'); void jumpN.offsetWidth; jumpN.classList.add('is-tick'); } }
                jumpGo.setAttribute('aria-label', `${text}: go to them`);
            }
            if (wantPill !== !jump.hidden) jump.hidden = !wantPill;
            jump.dataset.first = first ? first.dataset.id : '';
        }
        jumpGo.addEventListener('click', () => {
            const el = sc(); if (!el) return;
            const r = jump.dataset.first ? list.querySelector(`[data-id="${CSS.escape(jump.dataset.first)}"]`) : null;
            if (r) scrollTo(el.scrollTop + r.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight * 0.2, true);
            else { toEnd(true); if (moreAfter) loadAfter(); }
        });
        jumpRead.addEventListener('click', () => { markAll(); jump.hidden = true; });
        function poll() {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                if (!box.isConnected) { flushRead(false); return; }   // the pane was left: stop
                if (document.visibilityState === 'visible' && lastId && !busyAfter) {
                    busyAfter = true;
                    try {
                        const d = await chatCall(`/api/chat/global/history?after_id=${lastId}&limit=100`);
                        if (addRows(d && d.messages)) update();
                        if (d && d.complete === false) moreAfter = true;
                    } catch { /* the next tick tries again */ }
                    busyAfter = false;
                }
                poll();
            }, 5000);
        }
        /** Open where you stopped: the line under what you read last, a little of that above it. */
        function place() {
            const el = sc(); if (!el) return;
            if (divider) {
                const want = el.scrollTop + divider.getBoundingClientRect().top - el.getBoundingClientRect().top - Math.min(el.clientHeight * 0.22, 140);
                el.scrollTop = Math.max(0, want);
            } else el.scrollTop = el.scrollHeight;
        }
        // The cards' module loads with the pane (a run of deploys folds into one card).
        const cardsJob = loadCards();
        async function load() {
            if (!wait.isConnected) box.insertBefore(wait, older);
            const failed = box.querySelector('.ovdk-gl-fail'); if (failed) failed.remove();
            const cached = chats.glMsgs && chats.glMsgs.length && Date.now() - (chats.glAt || 0) < 10 * 60000 ? chats.glMsgs.slice() : null;
            try {
                const [mk] = await Promise.all([readMark(), cardsJob.catch(() => false)]);
                readTo = mk.id || 0;
                let rows;
                if (cached && (!readTo || readTo >= Number(cached[0].id))) rows = cached;
                else if (!readTo) rows = ((await chatCall('/api/chat/global/history?limit=30')) || {}).messages || [];
                else {
                    const [b, a] = await Promise.all([chatCall(`/api/chat/global/history?limit=15&before=${readTo + 1}`), chatCall(`/api/chat/global/history?after_id=${readTo}&limit=100`)]);
                    rows = [...((b && b.messages) || []), ...((a && a.messages) || [])];
                    moreAfter = !!(a && a.complete === false);
                }
                wait.remove();
                // Never read here before: nothing is new yet (the newest lines, the end in view; from now on, the mark).
                if (!readTo) { const ids = rows.filter(shown).map((m) => Number(m.id)); readTo = ids.length ? Math.max(...ids) : 0; if (readTo) markRead(readTo); }
                addRows(rows, { initial: true });
                quiet.hidden = list.children.length > 0;
                requestAnimationFrame(() => { place(); watch(); update(); requestAnimationFrame(update); });
                if (cached && rows === cached) loadAfter();
                poll();
            } catch {
                wait.remove();
                if (list.children.length) { poll(); return; }
                const none = h('div', 'ovdk-none ovdk-gl-fail'); none.append(h('b', '', 'Global chat did not load'), document.createTextNode('Check your connection and try again.'));
                const again = h('button', 'ovdk-none-go', 'Try again'); again.type = 'button'; again.addEventListener('click', load);
                none.append(again); box.insertBefore(none, list);
            }
        }
        say.addEventListener('submit', async (e) => {
            e.preventDefault();
            const text = field.value.trim(); if (!text) return;
            send.disabled = true; sayNote.hidden = true;
            try {
                await chatCall('/api/chat/send', { method: 'POST', body: JSON.stringify({ message: text }) });
                field.value = '';
                const d = await chatCall(`/api/chat/global/history?after_id=${lastId}&limit=100`).catch(() => null);
                addRows(d && d.messages, { scroll: true });
                markAll();   // saying something is being caught up
            } catch (err) {
                sayNote.hidden = false;
                sayNote.textContent = err && err.status === 401 ? 'Sign in to say something.' : (err && err.message) || 'That did not send.';
            } finally { send.disabled = false; field.focus(); }
        });
        tokenOf().then((t) => { if (!t) { say.hidden = true; sayNote.hidden = false; sayNote.textContent = 'Sign in to OpenVibe to say something.'; } }).catch(() => {});
        load();
        return box;
    }
    /** Servers, built in (4.275.0; the owner's phone, 11-15: "built in", "down"): yours (unread marked), a box to start
     *  one right here, and the public ones below to join with one press. A server opens on openvibe.chat. */
    function serverTile(sv) {
        const slug = String(sv.slug || ''), name = String(sv.name || slug).slice(0, 60);
        let hue = 0; for (let k = 0; k < slug.length; k++) hue = (hue * 31 + slug.charCodeAt(k)) % 360;
        const pic = typeof sv.picture_url === 'string' && /^https:\/\//.test(sv.picture_url) ? sv.picture_url : '';
        const tile = h('span', 'ovdk-rail-t is-server'); tile.style.setProperty('--rh', String(hue));
        if (pic) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.src = pic; tile.append(img); } else tile.append(h('b', '', name.charAt(0).toUpperCase()));
        return tile;
    }
    const okSlug = (slug) => /^[a-z0-9][a-z0-9-]{0,63}$/i.test(String(slug || ''));
    function serversPane(servers, publicServers = [], repaint = () => {}) {
        const box = h('div', 'ovdk-pane ovdk-sv');
        const ul = h('ul', 'ovdk-rows');
        servers.forEach((sv, i) => {
            const slug = String(sv.slug || ''); if (!okSlug(slug)) return;
            const name = String(sv.name || slug).slice(0, 60);
            const li = h('li'); li.style.setProperty('--i', String(Math.min(i, 12)));
            const a = h('a', 'ovdk-row'); a.href = `${CHAT_SITE}/s/${encodeURIComponent(slug)}`;
            const n = Number(sv.unread) || 0;
            const body = h('span', 'ovdk-row-b'); body.append(h('b', '', name), h('span', 'ovdk-row-p', n ? `${n > 99 ? '99+' : n} unread` : (sv.member_count || sv.members ? `${sv.member_count || sv.members} members` : 'Your server')));
            a.append(serverTile(sv), body); if (n) { a.append(h('b', 'ovdk-unread', n > 99 ? '99+' : String(n))); a.setAttribute('aria-label', `${name}, ${n} unread`); }
            li.append(a); ul.append(li);
        });
        if (ul.children.length) box.append(h('p', 'ovdk-sec', `Your servers · ${ul.children.length}`), ul);

        // Start one, right here: a name, and it is made (with #general and a voice Lounge) and listed above.
        const start = h('form', 'ovdk-sv-new');
        const name = h('input'); name.type = 'text'; name.maxLength = 60; name.placeholder = ul.children.length ? 'Start another server: name it' : 'Start a server for your people: name it'; name.setAttribute('aria-label', 'Name a new server'); name.autocomplete = 'off';
        const make = h('button', 'ovdk-sv-make'); make.type = 'submit'; make.append(icon(G.plus)); make.setAttribute('aria-label', 'Start the server');
        const startNote = h('p', 'ovdk-addfriend-note'); startNote.hidden = true; startNote.setAttribute('role', 'status');
        start.append(icon(G.server), name, make);
        start.addEventListener('submit', async (e) => {
            e.preventDefault();
            const n = name.value.replace(/\s+/g, ' ').trim(); if (!n) return;
            make.disabled = true; startNote.hidden = false; startNote.textContent = 'Starting it…';
            try {
                const out = await chatCall('/api/chat/servers', { method: 'POST', body: JSON.stringify({ name: n }) });
                const sv = out && out.server;
                if (sv && okSlug(sv.slug)) { servers.unshift({ ...sv, unread: 0 }); chats.servers = servers; repaint(); return; }
                startNote.textContent = 'Started.';
            } catch (err) { startNote.textContent = err && err.status === 401 ? 'Sign in to start a server.' : (err && err.message) || 'That did not work.'; }
            finally { make.disabled = false; }
        });
        // 4.284.0 (the owner, 11-16: "start another server … move that to the corner … float … every server on openvibe.chat
        // … fixed to the bottom"): with servers of your own, starting one is a button in the corner of the foot and the
        // name field rises above it when pressed; with none yet, the field leads the pane (it is what to do first).
        const haveOwn = ul.children.length > 0;
        if (!haveOwn) box.append(start, startNote);

        // The public ones, below: join with one press (then it is yours above), or open it.
        const mine = new Set(servers.map((sv) => String(sv.slug || '').toLowerCase()));
        const open = (publicServers || []).filter((sv) => sv && okSlug(sv.slug) && !mine.has(String(sv.slug).toLowerCase()));
        if (open.length) {
            box.append(h('p', 'ovdk-sec', `Find servers · ${open.length}`));
            const list = h('ul', 'ovdk-rows ovdk-sv-find');
            let filter = null;
            if (open.length > 8) {
                filter = h('input', 'ovdk-sv-filter'); filter.type = 'search'; filter.placeholder = 'Find a server'; filter.setAttribute('aria-label', 'Find a server');
                box.append(filter);
            }
            open.forEach((sv, i) => {
                const slug = String(sv.slug), nm = String(sv.name || slug).slice(0, 60);
                const li = h('li', 'ovdk-row is-request'); li.style.setProperty('--i', String(Math.min(i, 12))); li.dataset.find = `${nm} ${sv.description || ''} ${slug}`.toLowerCase();
                const a = h('a', 'ovdk-row-b'); a.href = `${CHAT_SITE}/s/${encodeURIComponent(slug)}`;
                const members = Number(sv.members || sv.member_count) || 0;
                a.append(h('b', '', nm), h('span', 'ovdk-row-p', [sv.official ? 'Official' : '', members ? `${members} ${members === 1 ? 'member' : 'members'}` : '', String(sv.description || '').slice(0, 90)].filter(Boolean).join(' · ')));
                const join = h('button', 'ovdk-request-ok'); join.type = 'button'; join.textContent = 'Join'; join.setAttribute('aria-label', `Join ${nm}`);
                join.addEventListener('click', async () => {
                    join.disabled = true; join.textContent = 'Joining…';
                    try {
                        await chatCall(`/api/chat/servers/${encodeURIComponent(slug)}/join`, { method: 'POST', body: '{}' });
                        servers.push({ ...sv, unread: 0 }); chats.servers = servers; repaint();
                    } catch (err) { join.disabled = false; join.textContent = err && err.status === 401 ? 'Sign in' : 'Try again'; }
                });
                li.append(serverTile(sv), a, join);
                list.append(li);
            });
            box.append(list);
            if (filter) filter.addEventListener('input', () => {
                const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
                for (const li of list.children) li.hidden = !words.every((w) => li.dataset.find.includes(w));
            });
        }
        const more = h('a', 'ovdk-gl-more'); more.href = `${CHAT_SITE}/servers`; more.append(h('span', '', 'Every server on openvibe.chat'), icon(G.open || G.chat));
        // The foot stays at the bottom of the pane: every server on Chat, and (with servers of your own) New server.
        const foot = h('div', 'ovdk-sv-foot');
        foot.append(more);
        if (haveOwn) {
            start.hidden = true; start.classList.add('is-float');
            const fab = h('button', 'ovdk-fab'); fab.type = 'button'; fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-label', 'Start a server');
            fab.append(icon(G.plus), h('span', '', 'New server'));
            fab.addEventListener('click', () => {
                const opening = start.hidden;
                start.hidden = !opening; startNote.hidden = !opening || !startNote.textContent;
                fab.setAttribute('aria-expanded', String(opening));
                if (opening) { start.classList.remove('is-rising'); void start.offsetWidth; start.classList.add('is-rising'); try { name.focus({ preventScroll: true }); } catch { /* */ } }
            });
            name.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !start.hidden) { e.stopPropagation(); start.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.focus(); } });
            box.append(start, startNote);
            foot.append(fab);
        }
        box.append(foot);
        return box;
    }
    /** "edited", one quiet word after a message's words; when, in its title. */
    function editedMark(at) {
        const mark = h('small', 'ovdk-edited', 'edited');
        const d = new Date(String(at || '').replace(' ', 'T'));
        if (!Number.isNaN(d.getTime())) mark.title = `Edited ${d.toLocaleString()}`;
        return mark;
    }
    /** An edit arrived (mine, saved here, or another of my devices'): the words in place, marked, the card again. */
    function applyEdit(view, m) {
        if (!chatActive(view) || !m || !m.edited_at) return;
        const { list } = view, id = Number(m.id);
        const old = view.msgs.find((x) => Number(x.id) === id);
        const li = old && list.querySelector(`[data-id="${id}"]`);
        // Not drawn yet, while the page above is on its way: its answer may predate this edit, so the latest one waits for it.
        if (!li) { const held = view.heldEdits, was = held && held.get(id); if (held && id < view.first && (!was || was.edited_at < m.edited_at)) held.set(id, m); return; }
        if (old.edited_at && old.edited_at >= m.edited_at) return;
        Object.assign(old, edited(old, m));
        const words = li.querySelector('.ovdk-text');
        words.textContent = ''; ovMentionText(words, String(m.message || ''), m.mentions); words.append(editedMark(m.edited_at));
        // Chat drops the old words' previews with the edit: their card and link cards go, the edit's own (if any) are drawn.
        for (const x of li.querySelectorAll(':scope > .ovdk-card, :scope > .ovdk-links')) x.remove();
        drawLinks(li, old);
    }
    /** A message with an edit's words: its card and link previews are the edit's (none when it carries none), never the old words'. */
    const edited = (row, m) => ({ ...row, message: m.message, card: m.card, mentions: m.mentions, edited_at: m.edited_at, embeds: Array.isArray(m.embeds) ? m.embeds : [] });
    /**
     * A message's card (dock-card.js) and the cards Chat read for any other address it carries (ov-linkcard.js, two at
     * most), each loaded the first time one shows; one that arrives after the message was edited again is dropped.
     */
    function drawLinks(li, m) {
        const at = li.ovdkAt = String(m.edited_at || '');
        const now = () => li.ovdkAt === at;
        if (m.card) load('dock-card.js', () => !!root.OpenVibeDockCard).then((ok) => { const c = ok && now() && root.OpenVibeDockCard(m.card, h); if (c) li.append(c); });
        if (Array.isArray(m.embeds) && m.embeds.length) load('ov-linkcard.js', () => !!root.OVLinkCard).then((ok) => {
            if (!ok || !now()) return;
            const box = h('div', 'ovdk-links');
            if (root.OVLinkCard.render(box, m.embeds, { max: 2 })) li.append(box);
        });
    }
    /** When a message was sent, as a number (0 when it does not say). */
    const sentAt = (m) => { const t = Date.parse(String((m && m.created_at) || '')); return Number.isFinite(t) ? t : 0; };
    /** The day line over a thread's first message of a day (4.259.0; the owner, 11-15: "missing dates and timestamps"). */
    function dayLine(t) {
        const d = new Date(t), now = new Date();
        const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
        const ago = Math.round((day(now) - day(d)) / 86400000);
        const words = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago < 7 ? d.toLocaleDateString(undefined, { weekday: 'long' })
            : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
        const li = h('li', 'ovdk-day'); li.setAttribute('role', 'separator'); li.append(h('span', '', words));
        return li;
    }
    const sameDay = (a, b) => { const x = new Date(a), y = new Date(b); return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate(); };
    /** One sender's run of messages: a new one starts with another sender, or after ten quiet minutes. */
    const senderKey = m => subjectOf(m) || m.sender_id || m.user_id;
    const sameRun = (m, prev) => !!prev && !!senderKey(m) && senderKey(m) === senderKey(prev) && sentAt(m) - sentAt(prev) < 10 * 60000 && sameDay(sentAt(m), sentAt(prev));
    const MEDIA = /^https:\/\/openvibe\.media\//;
    const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
    function filesOf(m) {
        const list = (Array.isArray(m.attachments) ? m.attachments : []).filter((a) => a && MEDIA.test(String(a.url || ''))).slice(0, 4);
        if (!list.length) return null;
        const box = h('span', 'ovdk-files');
        for (const a of list) {
            const play = a.playback && a.playback.ready && MEDIA.test(String(a.playback.url || '')) ? a.playback.url : a.url;
            if (a.kind === 'image') {
                const link = h('a', 'ovdk-pic'); link.href = a.url; link.target = '_blank'; link.rel = 'noopener';
                const img = h('img'); img.src = a.url; img.alt = a.name || 'A picture'; img.loading = 'lazy'; img.decoding = 'async';
                if (a.width && a.height) { img.width = a.width; img.height = a.height; }
                link.append(img); box.append(link);
            } else if (a.kind === 'video') {
                const v = h('video', 'ovdk-vid'); v.controls = true; v.preload = 'none'; v.playsInline = true; v.src = play;
                if (a.poster && MEDIA.test(a.poster)) v.poster = a.poster;
                v.setAttribute('aria-label', a.name || 'A video'); box.append(v);
            } else if (a.kind === 'audio') {
                const s = h('audio', 'ovdk-aud'); s.controls = true; s.preload = 'none'; s.src = play; s.setAttribute('aria-label', a.name || 'A sound'); box.append(s);
            } else {
                const f = h('a', 'ovdk-fileref'); f.href = a.url; f.target = '_blank'; f.rel = 'noopener';
                f.append(icon(G.clip), h('span', 'ovdk-fileref-n', a.name || 'A file'), h('small', '', size(Number(a.size) || 0)));
                box.append(f);
            }
        }
        return box;
    }
    function bubble(m, prev) {
        const mine = isMe(m);
        const cont = sameRun(m, prev);
        const li = h('li', `ovdk-msg${mine ? ' is-mine' : ''}${cont ? ' is-cont' : ''}`);
        if (!cont) {
            // A run's head: the sender (not you) and the time it was sent (4.259.0).
            const head = h('span', 'ovdk-who-row');
            if (!mine) {
                // §Z.3: the name wears its effect, hat and badge (the message's subject, when it carries one).
                const who = setSubject(h('span', 'ovdk-who'), m); who.textContent = ovAccountLabel(m) || '';
                head.append(who);
            }
            const at = sentAt(m);
            if (at) { const tm = h('time', 'ovdk-time', new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })); tm.dateTime = new Date(at).toISOString(); head.append(tm); }
            if (head.childNodes.length) li.append(head);
        }
        li.dataset.id = String(m.id);
        const words = h('span', 'ovdk-text'); ovMentionText(words, String(m.message || ''), m.mentions);
        if (m.edited_at) words.append(editedMark(m.edited_at));
        li.append(words);
        // 4.267.0 (plan §AD.8 step 5: DMs with files in the Chat tab): the files a message carries, drawn from
        // Chat's references (Media addresses only): a picture, a video or a sound that plays here, a file to open.
        const files = filesOf(m);
        if (files) { li.append(files); if (!String(m.message || '').trim()) words.hidden = true; }
        if (mine && o.meSubject && canWriteChat()) {
            const acts = h('span', 'ovdk-acts');
            const edit = h('button', 'ovdk-act ovdk-edit'); edit.type = 'button'; edit.setAttribute('aria-label', 'Edit message'); edit.setAttribute('data-ov-tip', 'Edit'); edit.append(icon(G.pencil));
            acts.append(edit); li.append(acts); li.classList.add('has-acts');
        }
        // A known OpenVibe link's card (Chat's link cards) and, 4.320.0 (plan §Y.1 A8), the cards for any other address.
        drawLinks(li, m);
        li.title = new Date(m.created_at).toLocaleString();
        return li;
    }
    async function openChat(id) {
        const panel = chats.panel; if (!panel || !panelActive('chats')) return;
        leaveChat();
        const list = h('ol', 'ovdk-msgs'); list.setAttribute('aria-live', 'polite');
        // 12-31: older messages above the newest 50, as the person scrolls up (or presses the button), read once shown.
        const older = h('button', 'ovdk-older', 'Older messages'); older.type = 'button'; older.hidden = true;
        const scroll = h('div', 'ovdk-scroll ovdk-thread'); scroll.append(older, list);
        // Each opening gets its own cursor, messages and receipts, even when the same DM is reopened.
        // Its receipts belong to the account it was opened for (owner), not to one the Dock is mounted for later.
        const view = { id: String(id), list, scroll, older, msgs: [], seen: new Set(), last: 0, first: 0, more: false, initial: true, pending: new Set(), owner: reader() };
        chats.view = view;
        const active = () => chatActive(view);
        const request = (suffix, init) => chatCall(`/api/dm/conversations/${encodeURIComponent(view.id)}${suffix}`, { ...init, active });
        view.request = request;
        older.addEventListener('click', () => void loadOlder(view, request));
        // Only a scroll up: the jump to the newest message when the thread opens never loads (nor reads) what is above.
        let lastTop = 0;
        scroll.addEventListener('scroll', () => { const t = scroll.scrollTop, up = t < lastTop; lastTop = t; if (up && t < 240) void loadOlder(view, request); }, { passive: true });
        const draft = chats.draft && canWriteChat() ? chats.draft.text : '';
        chats.draft = null;
        const conv = (chats.list || []).find((c) => String(c.id) === view.id);
        panel.textContent = '';
        const head = h('div', 'ovdk-thread-h');
        // 4.260.0 (the owner, 11-15: "make the back button easier to see"): a pill with its word, in the accent.
        const back = h('button', 'ovdk-back is-pill'); back.type = 'button'; back.setAttribute('aria-label', 'Back to your chats'); back.append(icon(G.back), h('span', '', 'Chats'));
        back.addEventListener('click', () => { save({ chat: null }); chatList(); });
        // §Z.3: the title's names wear their effect, hat and badge (each person's name in a span of its own).
        const title = titleInto(h('b', ''), conv);
        head.append(back, title, toChat('https://openvibe.chat/messages'));
        // Opened from the Dock's state on another page: the list is not here yet, so the title comes with it.
        if (!conv) chatCall('/api/dm/conversations', { active }).then((b) => {
            if (!active()) return;
            chats.list = b.conversations || [];
            const c = chats.list.find((x) => String(x.id) === view.id);
            if (c) titleInto(title, c);
        }).catch(() => { /* the title stays */ });
        const form = h('form', 'ovdk-send');
        const box = h('textarea'); box.rows = 1; box.maxLength = 4000; box.placeholder = 'Message'; box.setAttribute('aria-label', 'Message');
        const go = h('button', 'ovdk-go'); go.type = 'submit'; go.setAttribute('aria-label', 'Send'); go.append(icon(G.send));
        const err = h('p', 'ovdk-err'); err.hidden = true;
        // 4.267.0: files. Each goes to Media as it is picked (the composer's own upload, loaded beside the Dock the
        // first time), shows as a chip with its progress, and goes with the message by its id; a file alone is a message.
        const attach = h('button', 'ovdk-attach'); attach.type = 'button'; attach.setAttribute('aria-label', 'Attach a picture, a video, a sound or a file'); attach.setAttribute('data-ov-tip', 'Attach'); attach.append(icon(G.clip));
        const picker = h('input'); picker.type = 'file'; picker.multiple = true; picker.hidden = true; picker.accept = 'image/*,video/*,audio/*,application/pdf,text/*';
        const pending = h('div', 'ovdk-pending'); pending.hidden = true;
        const sent = [];   // { chip, id?, job, ctl }
        const paintPending = () => { pending.hidden = !sent.length; };
        view.cancelUploads = () => sent.forEach((item) => item.ctl?.abort());
        attach.addEventListener('click', () => picker.click());
        picker.addEventListener('change', async () => {
            const picked = [...(picker.files || [])].slice(0, Math.max(0, 4 - sent.length));
            picker.value = '';
            if (!active() || !picked.length) return;
            let C = root.OpenVibeComposer;
            if (!C || !C.uploadToMedia) C = await new Promise((ok) => { const sc = document.createElement('script'); sc.src = siblingRev('ov-composer.js'); sc.onload = () => ok(root.OpenVibeComposer || null); sc.onerror = () => ok(null); document.head.appendChild(sc); });
            if (!active()) return;
            if (!C || !C.uploadToMedia) { err.textContent = 'Files cannot be attached right now. Try again in a moment.'; err.hidden = false; return; }
            for (const file of picked) {
                const chip = h('span', 'ovdk-chip is-up'); const prog = h('i'); const x = h('button'); x.type = 'button'; x.setAttribute('aria-label', `Remove ${file.name}`); x.append(icon(G.close));
                chip.append(h('span', '', file.name || 'file'), prog, x);
                const ctl = typeof AbortController === 'function' ? new AbortController() : null;
                const item = { chip, ctl };
                x.addEventListener('click', () => { ctl?.abort(); sent.splice(sent.indexOf(item), 1); chip.remove(); paintPending(); });
                sent.push(item); pending.append(chip); paintPending();
                item.job = C.uploadToMedia(file, (p) => { if (active()) prog.style.width = `${Math.round(p * 100)}%`; }, ctl && ctl.signal)
                    .then((r) => { if (active()) { item.id = r.id; chip.classList.remove('is-up'); } })
                    .catch((e) => { if (!active() || (e && e.cancelled)) return; chip.classList.remove('is-up'); chip.classList.add('is-bad'); chip.title = (e && e.message) || 'It did not upload'; });
            }
        });
        form.append(attach, picker, box, go);
        panel.append(head, scroll, err);
        // Editing one of mine: the box holds its words, a slim bar over it says so, Escape or × lets go.
        const bar = h('div', 'ovdk-edit-bar'); bar.hidden = true;
        const stopX = h('button'); stopX.type = 'button'; stopX.setAttribute('aria-label', 'Stop editing'); stopX.setAttribute('data-ov-tip', 'Stop editing'); stopX.append(icon(G.close));
        bar.append(icon(G.pencil), h('span', '', 'Editing your message'), stopX);
        let editing = null, busy = false;
        const stopEditing = () => {
            if (!editing) return;
            if (editing.li) editing.li.classList.remove('is-editing');
            editing = null; bar.hidden = true; form.classList.remove('is-editing');
            box.value = ''; box.dispatchEvent(new Event('input')); go.setAttribute('aria-label', 'Send');
        };
        const startEditing = (li) => {
            const old = li && view.msgs.find((m) => Number(m.id) === Number(li.dataset.id));
            if (!old) return;
            if (editing && editing.li) editing.li.classList.remove('is-editing');
            list.querySelectorAll('.is-acting').forEach((x) => x.classList.remove('is-acting'));
            editing = { id: old.id, was: String(old.message || ''), li };
            li.classList.add('is-editing'); bar.hidden = false; form.classList.add('is-editing'); go.setAttribute('aria-label', 'Save');
            box.value = editing.was; box.dispatchEvent(new Event('input'));
            try { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } catch { /* */ }
        };
        stopX.addEventListener('click', () => { stopEditing(); box.focus(); });
        list.addEventListener('click', (e) => {
            const edit = e.target.closest && e.target.closest('.ovdk-edit');
            if (edit) { e.preventDefault(); startEditing(edit.closest('[data-id]')); return; }
            // A finger: a tap on my bubble shows its actions (a second tap, or a tap on another, puts them away).
            const li = e.target.closest && e.target.closest('.ovdk-msg.has-acts');
            if (!li || !(typeof matchMedia === 'function' && matchMedia('(hover: none)').matches) || (e.target.closest('a, button'))) return;
            const was = li.classList.contains('is-acting');
            list.querySelectorAll('.is-acting').forEach((x) => x.classList.remove('is-acting'));
            if (!was) li.classList.add('is-acting');
        });
        if (canWriteChat()) {
            panel.append(bar, pending, form);
            const fit = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight, 140)}px`; };
            box.addEventListener('input', fit);
            if (draft && root.OpenVibeDockShare) root.OpenVibeDockShare.ready({ draft, h, panel, form, box, fit });
            box.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && editing) { e.preventDefault(); e.stopPropagation(); stopEditing(); return; }
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true })); }
            });
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (!active() || busy) return;
                const text = box.value.trim(), ed = editing;
                const submitted = ed ? [] : sent.slice();
                if (!text && !submitted.length) return;
                if (ed && text === ed.was.trim()) { stopEditing(); return; }
                busy = true; go.disabled = true; err.hidden = true;
                try {
                    if (ed) {
                        const out = await request(`/messages/${encodeURIComponent(ed.id)}`, { method: 'PATCH', body: JSON.stringify({ message: text }) });
                        if (!active()) return;
                        if (out && out.message) applyEdit(view, out.message);
                        if (editing === ed) stopEditing();
                        return;
                    }
                    await Promise.all(submitted.map((x) => x.job));
                    if (!active()) return;
                    const files = submitted.filter((x) => x.id && sent.includes(x));
                    const ids = files.map((x) => x.id);
                    if ((!text && !ids.length) || editing) return;
                    await request('/messages', { method: 'POST', body: JSON.stringify({ message: text, ...(ids.length ? { attachments: ids } : {}) }) });
                    if (!active()) return;
                    if (box.value.trim() === text) { box.value = ''; fit(); }
                    // Clear only the files that belonged to this submit, not anything picked meanwhile.
                    submitted.forEach((x) => { const i = sent.indexOf(x); if (i !== -1) sent.splice(i, 1); x.chip.remove(); });
                    paintPending();
                    if (view.pull) await view.pull;
                    await pull(view, request);
                } catch (x) {
                    if (!active()) return;
                    err.textContent = ed
                        ? (x.status === 429 ? 'Slow down a little, then save it again.' : x.status === 403 ? 'That message can no longer be edited.' : 'The edit did not save. Try again.')
                        : (x.status === 429 ? 'Slow down a little, then send it again.' : x.status === 403 ? 'You can’t send messages in this conversation.' : 'That did not send. Try again.');
                    err.hidden = false;
                } finally {
                    busy = false;
                    if (active()) { go.disabled = false; box.focus(); }
                }
            });
        } else {
            panel.append(h('div', 'ovdk-none', 'Reading only. Answer in OpenVibe.Chat.'));
        }
        list.append(h('li', 'ovdk-wait', null));
        list.firstChild.innerHTML = '<span></span>';
        await pull(view, request);
        if (!active()) return;
        load('dock-chat-edits.js', () => !!root.OpenVibeDockChatEdits).then((ok) => {
            if (ok && active()) view.edits = root.OpenVibeDockChatEdits({ id: view.id, apply: (m) => applyEdit(view, m), tokenOf, chatBase, active });
        });
        if (canWriteChat() && !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)) setTimeout(() => {
            if (active()) { try { box.focus({ preventScroll: true }); if (draft) box.setSelectionRange(box.value.length, box.value.length); } catch { /* */ } }
        }, 0);
        // §Z.3: every name in the room (the title and the messages) wears its effect, hat and badge.
        wearNames(panel);
    }
    function pull(view, request) {
        if (!chatActive(view)) return;
        clearTimeout(view.timer);
        if (!view.pull) view.pull = pullMessages(view, request).finally(() => {
            view.pull = null;
            if (chatActive(view)) view.timer = setTimeout(() => pull(view, request), 5000);
        });
        return view.pull;
    }
    // A message that came while the page was hidden is drawn but not read yet: the sender would see it seen and the
    // person would lose its unread mark (the Global tab waits the same way). Shown again, the thread acks what it holds.
    const shown = () => document.visibilityState !== 'hidden';
    const mayAck = (view) => chatActive(view) && shown() && view.owner === reader();
    document.addEventListener('visibilitychange', () => { const view = chats.view; if (view && shown()) void acknowledge(view, view.request); });
    /** Retry even after a failed GET. One in-flight receipt, bounded to Chat's accepted size. */
    async function acknowledge(view, request, empty = false) {
        if (!mayAck(view) || view.acking || (!view.pending.size && !empty)) return;
        view.acking = true;
        try {
            do {
                const ids = [];
                for (const id of view.pending) { ids.push(id); if (ids.length === 500) break; }
                const out = await request('/read', { method: 'POST', body: JSON.stringify({ message_ids: ids }) });
                if (!chatActive(view) || !out?.ok || !Array.isArray(out.accepted)) return;
                const accepted = new Set(out.accepted);
                for (const id of ids) if (accepted.has(id)) view.pending.delete(id);
                readUnread();
                if (!ids.every((id) => accepted.has(id))) return; // retry the remainder on the next pull
            } while (view.pending.size && mayAck(view));
        } catch { /* keep this batch, including failures after an earlier batch was accepted */ }
        finally { view.acking = false; }
    }
    /** Ids Chat gave, as numbers; anything else is 0 and is never drawn or read. */
    const msgId = (m) => (typeof m.id === 'number' || (typeof m.id === 'string' && /^\d+$/.test(m.id)) ? Number(m.id) : 0);
    const oldestFirst = (rows) => rows.filter(Boolean).sort((a, b) => (sentAt(a) - sentAt(b)) || (Number(a.id) - Number(b.id)));
    /**
     * The page of 50 above the first message shown, drawn above it with the scroll kept where it was, then read as the
     * newest are (the same receipts: only once drawn, the page shown, for the account the view was opened for). One at a
     * time; a failed or malformed answer keeps the button to try again (never read as "nothing older"); an answer that
     * comes after the view left draws and reads nothing.
     */
    async function loadOlder(view, request) {
        const { list, scroll, older } = view;
        if (!view.more || view.olderBusy || !view.first || !chatActive(view)) return;
        view.olderBusy = true; older.disabled = true; older.textContent = 'Loading…';
        const before = view.first, edits = view.heldEdits = new Map();
        let got = null;
        try { const b = await request(`/messages?limit=50&before=${before}`, { cache: 'no-store' }); if (b && Array.isArray(b.messages)) got = b; }
        catch { /* the button stays to try again */ }
        view.olderBusy = false; view.heldEdits = null;
        if (!chatActive(view)) return;
        older.disabled = false;
        if (!got) { older.textContent = 'Older messages did not load. Try again.'; return; }
        older.textContent = 'Older messages';
        const h0 = scroll.scrollHeight, t0 = scroll.scrollTop;
        const frag = document.createDocumentFragment(), add = [];
        for (const row of oldestFirst(got.messages)) {
            const id = msgId(row), e = edits.get(id);
            if (!Number.isSafeInteger(id) || id <= 0 || id >= before || view.seen.has(id)) continue;
            // An edit that came while this page was on its way, unless the page already carries it (or a later one).
            const m = e && (!row.edited_at || row.edited_at < e.edited_at) ? edited(row, e) : row;
            const prev = add[add.length - 1];
            if (sentAt(m) && (!prev || !sameDay(sentAt(m), sentAt(prev)))) frag.append(dayLine(sentAt(m)));
            frag.append(bubble(m, prev));
            view.seen.add(id); add.push(m); view.first = Math.min(view.first, id); view.pending.add(id);
        }
        // The first message already shown keeps its place; its day line goes when the page above ends on that day.
        const top = list.firstElementChild, last = add[add.length - 1];
        if (last && top && top.classList.contains('ovdk-day') && view.msgs[0] && sameDay(sentAt(last), sentAt(view.msgs[0]))) top.remove();
        list.insertBefore(frag, list.firstChild);
        view.msgs.unshift(...add);
        view.more = add.length > 0 && (typeof got.more === 'boolean' ? got.more : got.messages.length >= 50);
        older.hidden = !view.more;
        wearNames(list);
        scroll.scrollTop = t0 + (scroll.scrollHeight - h0);
        void acknowledge(view, request);
    }
    /** New messages in this view, read only after they were added to its live list. */
    async function pullMessages(view, request) {
        const { list, scroll, initial } = view;
        const newest = !view.last;
        let got;
        try {
            const b = await request(`/messages?limit=50${view.last ? `&after=${view.last}` : ''}`, { cache: 'no-store' });
            got = b?.messages;
            // Chat says whether a page lies above the newest 50 (an older Chat that does not: a full page may have one).
            if (newest && Array.isArray(got)) view.more = typeof b.more === 'boolean' ? b.more : got.length >= 50;
        }
        catch (e) {
            if (!chatActive(view)) return;
            if (initial) { list.textContent = ''; list.append(h('li', 'ovdk-none', e.status === 403 ? 'This conversation is not yours.' : 'The messages did not load. Try again.')); }
            void acknowledge(view, request);
            return;
        }
        if (!chatActive(view)) return;
        if (initial || !view.msgs.length) list.textContent = '';
        const atEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 40;
        // Oldest first, whatever order the page came in (Chat answers the latest 50 newest first).
        for (const m of oldestFirst(Array.isArray(got) ? got : [])) {
            const id = msgId(m);
            if (!Number.isSafeInteger(id) || id <= 0 || view.seen.has(id)) continue;
            const prev = view.msgs[view.msgs.length - 1];
            if (sentAt(m) && (!prev || !sameDay(sentAt(m), sentAt(prev)))) list.append(dayLine(sentAt(m)));
            list.append(bubble(m, prev));
            view.seen.add(id); view.msgs.push(m); view.last = Math.max(view.last, id); view.first = view.first ? Math.min(view.first, id) : id; view.pending.add(id);
        }
        view.older.hidden = !view.more || !view.msgs.length;
        wearNames(list);
        if (!view.msgs.length) list.append(h('li', 'ovdk-none', 'No messages yet. Say hello.'));
        if (initial || atEnd) scroll.scrollTop = scroll.scrollHeight;
        view.initial = false;
        void acknowledge(view, request, initial);
    }

    // ── Vibe (plan L48 V2): the person's Vibe, in dock-vibe.js, loaded the first time the tab opens (the Dock is on
    // every page for signed-in people; Vibe's conversation and mic are not needed until then). Alt+V talks to Vibe from
    // any page: it opens the Dock on Vibe and starts listening (only where the browser can listen).
    const vibe = { panel: null, api: null };
    // The Chats tab's AI chats row opens the Vibe tab on its list, not on the last conversation.
    let vibeOnList = false;
    const canListen = () => !!(root.SpeechRecognition || root.webkitSpeechRecognition);
    document.addEventListener('keydown', (e) => {
        if (!e.altKey || e.ctrlKey || e.metaKey || String(e.key).toLowerCase() !== 'v' || !canListen() || !o || typeof o.token !== 'function') return;
        e.preventDefault();
        const talk = (n = 0) => { if (vibe.api && vibe.api.talk && panelActive('vibe')) vibe.api.talk(); else if (n < 40) setTimeout(() => talk(n + 1), 100); };
        if (!panelActive('vibe')) open({ tab: 'vibe' });
        talk();
    });

    // ── The timer (plan L48 R2): dock-timer.js, loaded when the state carries one or the person opens its menu ──
    let timerMod = null, timerLoading = null;
    function withTimer(fn) {
        if (timerMod) return fn(timerMod);
        timerLoading = timerLoading || load('dock-timer.js', () => !!(root.OpenVibeDockTimer && root.OpenVibeDockTimer.attach)).then((ok) => {
            if (ok && !timerMod) timerMod = root.OpenVibeDockTimer.attach({ state, save, host: () => inline, repaint: () => paintStatus() });
            return timerMod;
        });
        return timerLoading.then((m) => (m ? fn(m) : null));
    }

    // ── Status (4.220.0): what the pill used to say rides on the bar's menu button (navbar.js passes o.status) ──
    let readT = 0, readSeq = 0, bound = false, off = false;
    // The copy is this browser's, so it names its account (who): another person signing in here never sees it painted.
    function store(v) {
        try { if (v === undefined) return JSON.parse(localStorage.getItem('ov-dock') || 'null'); localStorage.setItem('ov-dock', JSON.stringify({ ...v, who: reader() })); } catch { /* */ }
        return null;
    }
    /** An agent needs you (first), a timer's minutes, or agents working; null when there is nothing to say. */
    function status() {
        if (off || !doc) return null;
        const c = counts(), st = state(), w = c.waiting || 0, r = c.running || 0;
        if (st.timer && !timerMod) withTimer((m) => m.sync());
        const tm = timerMod && !w ? timerMod.pillText() : null;
        // 4.295.0 (the owner's phone, 11-17: "What is this yellow dot trying to indicate? … it's not clear what it's trying
        // to do"): the dot carries the number, and says once, in words, what is waiting.
        if (w) return { tone: 'waiting', text: w > 9 ? '9+' : String(w), count: w, label: `${w === 1 ? 'An agent is' : `${w} agents are`} waiting for your answer: tap to answer`, part: 'agent' };
        if (tm) return { tone: tm.tone, text: tm.text, label: tm.label, part: 'vibe' };
        // DESK-04: a new session report waits to be read (only where the site turned the badge on); its number, in the accent.
        if (mark.id && o.reportBadge) return { tone: 'report', text: mark.n > 9 ? '9+' : String(mark.n), count: mark.n, label: mark.n === 1 ? 'A new session report: tap to see it' : `${mark.n} new session reports: tap to see them`, part: 'agent' };
        if (r) return { tone: 'running', text: r > 1 ? `${r} working` : 'Working', label: `${r} working`, part: 'agent' };
        return null;
    }
    /** The status on the bar's menu button, for a bar that asked (navbar.js passes o.status): a dot while agents work, an
     * amber one when one needs you, a timer's minutes in a small label under it; the tooltip and the name say it in words. */
    function paintBar(s) {
        document.querySelectorAll('.openvibe-navbar #openvibe-search-btn, .openvibe-navbar #openvibe-burger.ovnav-orb').forEach((b) => {
            let chip = b.querySelector('.ovnav-st');
            if (!s) { if (chip) chip.remove(); b.removeAttribute('data-ov-status'); if (b.dataset.ovLabel) { b.setAttribute('aria-label', b.dataset.ovLabel); b.setAttribute('data-ov-tip', b.dataset.ovTip || b.dataset.ovLabel); } return; }
            // An i, not a span: the old burger draws its spans as lines.
            if (!chip) { chip = document.createElement('i'); chip.className = 'ovnav-st'; chip.setAttribute('aria-hidden', 'true'); b.appendChild(chip); }
            chip.textContent = /^timer/.test(s.tone) ? (s.tone === 'timer-done' ? 'Done' : s.text) : s.tone === 'waiting' || s.tone === 'report' ? s.text : '';
            b.setAttribute('data-ov-status', s.tone);
            if (!b.dataset.ovLabel) { b.dataset.ovLabel = b.getAttribute('aria-label') || 'Menu'; b.dataset.ovTip = b.getAttribute('data-ov-tip') || ''; }
            b.setAttribute('aria-label', `${b.dataset.ovLabel}: ${s.label}`);
            b.setAttribute('data-ov-tip', s.label);
        });
    }
    /** Once per new wait (more waiting than last time, this tab): a bubble under the menu button says it in words; a tap
     *  on it opens what waits. It leaves by itself after a few seconds. */
    let saidWaiting = (() => { try { return Number(sessionStorage.getItem('ov-dock-said-waiting')) || 0; } catch { return 0; } })();
    function sayWaiting(s) {
        const w = s && s.tone === 'waiting' ? Number(s.count) || 1 : 0;
        if (w <= saidWaiting) { if (!w) saidWaiting = 0; return; }
        // 4.310.0 (the owner's phone, 11-18: "wrong position", over the open menu's search and tabs): with the menu open
        // the person is already where agents wait; the bubble waits until it is closed.
        if (document.querySelector('.ovs.is-open')) return;
        saidWaiting = w;
        try { sessionStorage.setItem('ov-dock-said-waiting', String(w)); } catch { /* private mode */ }
        const b = [...document.querySelectorAll('.openvibe-navbar #openvibe-search-btn, .openvibe-navbar #openvibe-burger.ovnav-orb')].find((x) => x.getBoundingClientRect().width > 0);
        if (!b) return;
        const old = document.querySelector('.ovnav-callout'); if (old) old.remove();
        const r = b.getBoundingClientRect();
        // 4.313.0 (the owner's phone on openvibe.bot, 11-18: the bubble over the bar's coins and face, "buggy looks"): it
        // sits under the whole bar, never on it; a bar scrolled out of sight says nothing.
        const bar = b.closest('.openvibe-navbar'); const br = bar ? bar.getBoundingClientRect() : r;
        if (br.bottom <= 0 || r.bottom <= 0) return;
        const tip = document.createElement('button'); tip.type = 'button'; tip.className = 'ovnav-callout'; tip.setAttribute('role', 'status');
        tip.textContent = w === 1 ? 'An agent is waiting for your answer' : `${w} agents are waiting for your answer`;
        tip.style.top = `${Math.round(Math.max(r.bottom, br.bottom) + 8)}px`;
        tip.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right - 4))}px`;
        tip.addEventListener('click', () => { tip.remove(); try { root.__ovNeedsYou = Date.now(); if (typeof o.openMenu === 'function') o.openMenu('agent'); } catch { /* */ } });
        document.body.appendChild(tip);
        setTimeout(() => { tip.classList.add('is-going'); setTimeout(() => tip.remove(), 300); }, 6500);
    }
    function paintStatus() {
        if (typeof o.status !== 'function') return;
        const s = status();
        try { o.status(s); } catch { /* the bar is optional */ }
        paintBar(s);
        sayWaiting(s);
    }
    async function read() {
        clearTimeout(readT);
        if (off || !o.token || document.hidden) return;
        const seq = ++readSeq, who = reader();
        const t = await tokenOf();
        if (!t) return;
        try {
            const r = await ovFetch(`${String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '')}/api/v1/me/dock`, { headers: { authorization: `Bearer ${t}`, accept: 'application/json' }, credentials: 'omit' });
            if (r.status === 404) { off = true; store({ off: Date.now() + 864e5 }); paintStatus(); return; }
            const next = r.ok ? await r.json() : null;
            if (!next || !next.state || seq !== readSeq || who !== reader()) return; // a later read, or another account's
            update(next);
            const c = next.counts || {};
            if (c.running || c.waiting || next.state.timer) readT = setTimeout(read, 30000);
        } catch { /* offline: the copy stands */ }
    }
    /** Another account: the one before's state, its unsent change, its read still out and its timer's "time's up" go. */
    function forgetState() {
        doc = null; pending = {}; clearTimeout(saveT); clearTimeout(readT); readSeq += 1; stateGen += 1;
        if (timerMod) { timerMod.stop(); timerMod = null; timerLoading = null; }
    }
    /** A signed-in person's state and counts (navbar.js), or none (null: signed out, or the site turned it off). */
    function mount(opts) {
        if (!opts) {
            if (mountHandle) mountHandle.destroy();
            clearTimeout(readT);
            const was = o.status; o = {}; forgetState();
            if (typeof was === 'function') { try { was(null); } catch { /* */ } paintBar(null); }
            return;
        }
        const before = reader();
        o = { ...o, ...opts };
        // Another account (a switch in another tab mounts the Dock again with the new person's token): the open thread and
        // the list were fetched for the one before, so they go and the chats are drawn again for this one. Each account
        // acknowledges only the messages it fetched itself.
        if ((before && before !== reader()) || (chats.view && chats.view.owner !== reader())) accountChanged();
        if (before !== reader()) { forgetReport(); forgetState(); }
        styles();
        offerSearchRows();
        const kept = store();
        off = !!(kept && kept.off > Date.now());
        if (kept && kept.state && !doc && kept.who && kept.who === reader()) doc = kept;
        paintStatus();
        if (!bound) { bound = true; document.addEventListener('visibilitychange', () => { if (!document.hidden) { read(); readBadge(); } }); }
        read(); readBadge();
    }

    // ── The top bar's rows for Chat (4.263.0; the owner, 11-15: "add a friend … from the top bar"): typed @name, the menu
    //    offers Message @name and Add @name as a friend. Offered once, for a signed-in Dock. ──
    let searchRowsOn = false;
    function offerSearchRows() {
        if (searchRowsOn) return; searchRowsOn = true;
        const provider = {
            id: 'chat',
            rows(q) {
                const m = /^@([a-z0-9_.-]{2,40})$/i.exec(String(q || '').trim());
                if (!m || !o.token || m[1].toLowerCase() === me().toLowerCase()) return [];
                const u = m[1];
                return [
                    { title: `Message @${u}`, meta: 'Your conversation with them, in Chat', icon: 'send', run: () => chatWith(u) },
                    { title: `Add @${u} as a friend`, meta: 'Friends once they add you back, on every OpenVibe site', icon: 'plus', run: () => befriend(u) },
                ];
            },
        };
        const S = root.OpenVibeSearch;
        if (S && typeof S.provide === 'function') S.provide(provider);
        else (root.OVSearchProviders = root.OVSearchProviders || []).push(provider);
    }
    async function chatWith(username) {
        try {
            const out = await chatCall('/api/dm/conversations', { method: 'POST', body: JSON.stringify({ usernames: [username] }) });
            const id = out && (out.conversation ? out.conversation.id : out.id);
            if (id != null) chats.asked = String(id);
        } catch { /* Chat's start shows; the person can try again there */ }
        if (!panelActive('chats') || !chats.panel) return open({ tab: 'chats' });
        // Chat is open already: that conversation comes up in it.
        if (chatAppOk()) return chatApp(chats.panel);
        const id = chats.asked; chats.asked = null; if (id) openChat(id);
    }
    async function befriend(username) {
        chats.seg = 'friends'; try { localStorage.setItem('ovdk-chat-seg', 'friends'); } catch { /* private mode */ }
        try { await friendsCall(`/${encodeURIComponent(username)}`, { method: 'PUT', body: '{}' }); } catch { /* the Friends list says what is so */ }
        open({ tab: 'chats' });
        if (chats.panel && panelActive('chats')) chatList();
    }

    // ── Open: the menu, on one of its places ──
    // Ask your agent (4.135.0): Vibe opens with the question in its box, unsent.
    function ask({ text = '' } = {}, n = 0, since = Date.now()) {
        // 4.240.0: the menu's Vibe is one agent with one box (ov-run.js): the words wait there, unsent.
        // `since`: when it was asked, so the menu drops it once the person closed the menu after that (they walked away).
        const S = root.OpenVibeSearch;
        if (S && typeof S.prefill === 'function') {
            if (!n) open({ tab: 'vibe' });
            if (S.prefill(text, { since })) return;
            if (n < 40) setTimeout(() => ask({ text }, n + 1, since), 100);
            return;
        }
        if (!n && !panelActive('vibe')) open({ tab: 'vibe' }); if (vibe.api && vibe.api.ask && panelActive('vibe')) vibe.api.ask(text); else if (n < 40) setTimeout(() => ask({ text }, n + 1, since), 100); }
    function isOpen() { return !!inline; }
    function share({ text = '', title = '' } = {}) {
        const t = String(text || '').trim().slice(0, 4000);
        if (!t) return;
        chats.draft = { text: t, title: String(title || '').trim().slice(0, 140) }; leaveChat();
        // A bar left from an earlier share would show the old words until the list reloads: it goes now.
        const stale = chats.panel && chats.panel.querySelector('.ovdk-share'); if (stale) stale.remove();
        if (panelActive('chats')) { chatList(); return; }
        open({ tab: 'chats' });
    }
    /** The menu opens on that place (navbar.js passes o.openMenu), and the menu mounts the panel with mountInto. */
    function open(opts = {}) {
        const { tab: want, doc: given, ...rest } = opts || {};
        o = { ...o, ...rest };
        if (given) doc = given;
        const c = counts();
        let id = want || (c.waiting || c.running ? 'agent' : state().tab || 'vibe');
        if (id === 'agents') id = 'agent';
        if (!TABS.some(([t]) => t === id)) id = 'vibe';
        if (inline && id === tab && part !== 'top') return;
        if (typeof o.openMenu === 'function') o.openMenu(id);
    }
    function close() { if (typeof o.closeMenu === 'function') o.closeMenu(); }
    /** A fresh copy from the Network: counts, and anything changed elsewhere (the timer, the open chat). */
    function update(next) {
        if (!next || !next.state) return;
        doc = Object.keys(pending).length ? { ...next, state: state() } : next;
        store(doc);
        if (timerMod) timerMod.sync();
        paintStatus();
    }

    let mountHandle = null;
    /** Place the same panel body under another sheet's head. The helper and its layout load on first use. */
    function mountInto(host, { tab: first = 'vibe', part: lend = null, open: lendOpen = null } = {}) {
        if (!(host instanceof Element)) throw new TypeError('mountInto needs a host element');
        if (mountHandle) mountHandle.destroy();
        let api = null, gone = false, wanted = first;
        const handle = {
            show(id) { if (gone) return; wanted = id; if (api) api.show(id); },
            destroy() { if (gone) return; gone = true; if (api) api.destroy(); if (mountHandle === handle) mountHandle = null; },
        };
        mountHandle = handle;
        load('dock-mount.js', () => !!root.OpenVibeDockMount).then((ok) => {
            if (ok && !gone) api = root.OpenVibeDockMount.mount(host, wanted, {
                start(wrap) { if (!bodyEl) build(); part = lend === 'top' || lend === 'live' ? lend : null; partOpen = typeof lendOpen === 'function' ? lendOpen : null; wrap.classList.toggle('ovdk-part-top', !!part); inline = wrap; wrap.append(bodyEl); },
                // A lent top is not a place the person chose: the menu's Vibe remembers its own (remember()).
                show(id) { setTab(id, part !== 'top'); },
                end() { disposePanel(); inline = null; part = null; partOpen = null; if (bodyEl) bodyEl.remove(); paintStatus(); },
            });
        });
        return handle;
    }

    root.OpenVibeDock = { mount, mountInto, open, close, isOpen, update, ask, share,
        // The menu's search box filters the conversations. The menu redraws when its own loads arrive (and calls this with the
        // same words): an unchanged filter does nothing, so an open chat is never swapped for the list under the person.
        filterChats: (v) => { const f = String(v || '').toLowerCase(); if (f === chats.filter) return; chats.filter = f; chatList(); },
        // The timer's menu (the menu's Vibe tab has its button): presets, a focus round, your own.
        timer: (anchor) => withTimer((t) => t.menu(anchor || null)), more: (a) => { if (a === 'timer') withTimer((t) => t.menu(null)); },
        status, canSend: () => canWriteChat(), _state: () => ({ doc, tab, pending }) };
})(typeof window !== 'undefined' ? window : globalThis);
