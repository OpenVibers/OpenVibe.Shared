/**
 * ov-run.js (openvibe-shared 4.224.0): the one run thread. Everything a person asks an AI to do on OpenVibe is a run
 * with a thread of steps (a chat with Vibe, a task for an agent, a coding task); this draws every one of them the same
 * way, on every site, from the Frame's Run API (Network /api/frame/runs, Contracts `agents.run@1`, `agents.step@1`,
 * `agents.event@1`). The owner, 11-12, crossing out the menu's Chat · Code · Agents switch: "one new unified agent …
 * a shared UI … a full conversation with rich embedding … agent mode".
 *
 *   const view = OpenVibeRun.mount(host, {
 *     base: 'https://openvibe.network/api/frame',   // the Frame (default)
 *     token: () => token,                            // the person's Network token (or a string)
 *     me: { name, avatar_url },                      // the person, for their own bubbles
 *     sibling: (file) => url,                        // where ov-composer.js is (the navbar's sibling())
 *     examples: ['A goal bar for my stream', …],     // what people make, shown in turn in the empty box
 *     start: { kind, target, context },              // what a new run starts with (the box's defaults)
 *   });
 *   view.list('code'); view.open('chat:c_8f3k2m'); view.start('A goal bar for my stream'); view.prefill('Words, unsent');
 *   view.destroy();
 *   (o.filter: the list's first filter, all | chat | task | code; o.open: a run's ref to open first)
 *
 * 4.225.0, what the menu's Vibe needs to be the one place (the Dock's Vibe and Agents panels did all of it):
 *   o.starters: [[glyph, words], …]  things to ask, as chips above the box (All and Chats); a press starts that run
 *   o.actions: { base }               the Action Center's waiting and running work from every product (Network
 *                                     GET /api/v1/me/actions), merged into the list (All and Tasks) when a run does not
 *                                     already show it; approved or declined in place, and opened on its own page
 *   o.top(el) → { destroy }           something of the host's above the list (All and Tasks): the menu puts the Dock's
 *                                     Now, your Actor and the live agent view there
 *   o.panes: { chat, task, code }     a filter the host still draws itself: pane(el) → { destroy }. The menu's Vibe
 *                                     lends the Dock's Vibe, Agents and Code panels here until this view does all
 *                                     they do; the pane replaces the rows and the box under the filters
 *   o.onPlace({ filter } | { ref })   where the person is, for the host to remember
 *   view.prefill(text)                the words in the list's box, unsent (Ask your agent)
 *
 *   OpenVibeRun.card(type, (data, step, ctx) => Node)   a rich card for a step's `ui.type` (a site or a mod adds its
 *                                                       own); an unknown type shows the step's words.
 *
 * 4.242.0: quiet steps in a row fold into "Ran 6 steps · the last one", opening to each; words said while the run works
 * wait in the thread as queued and go at its next turn; the list says how many are working now.
 *
 * 4.240.0, one agent (the owner, 11-13: "all this separation of tasks and codes and chats … we shouldn't even have
 * that. It's just like filters … your actor is just your agent … it can orchestrate to openvibe.codes, or timer, task,
 * desktop, browser"):
 *   o.agent: true | { name }          your agent heads the list: its face, its state and today's spend (the Frame's
 *                                     /actor, Actor's GET /api/v1/me/actor), Pause or Resume; a tap on it shows its work
 *   the filters are chips over one list, never modes; one box starts everything (no kind: the Frame hands the words to
 *   chat, Codes, a task or a machine), and the thread opens at once with your words and your agent typing. A run your
 *   agent handed on says where it went ("Sent to Codes").
 *
 * The list: needs-you first, then newest, filtered All · Chats · Tasks · Code; each run is its agent's face (glyph and
 * hue, or its picture, with what it is doing), its title, its last line and when. The thread: your words on the right,
 * the agent's on the left (paragraphs, lists, links, code, numbered sources), thinking folded, each tool one quiet row,
 * an approval as a card with its buttons, child runs as rows, files as chips. It follows the run live (the stream,
 * resumed after its last step) and the composer below says the next thing, or starts a new run from the list.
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
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    const CSS_REV = { 'ov-run.css': '1ed11ef61ac8' };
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

    if (root.OpenVibeRun || typeof document === 'undefined') return;

    // ── glyphs (the registry's drawings, openvibe-shared/glyphs.js; 24-unit strokes) ──
    const G = {
        back: '<path d="M20.8 12H4M10.3 5.7l-6.3 6.3l6.3 6.3"/>',
        go: '<path d="M3.2 12H20M13.7 5.7l6.3 6.3l-6.3 6.3"/>',
        open: '<path d="M7 17L17 7M9 7h8v8"/>',
        gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/>',
        send: '<path d="M12 19.5V5M5.8 11.2L12 5l6.2 6.2"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        pause: '<path d="M9 6v12M15 6v12"/>',
        play: '<path d="M8 5.5v13l10.5-6.5z"/>',
        spark: '<path d="M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z"/>',
        chat: '<path d="M3.8 4.3h16.8v11.7H8l-4.2 4.2Z"/>',
        code: '<path d="M7.8 7.8l-4.2 4.2l4.2 4.2M16.2 7.8l4.2 4.2l-4.2 4.2M14.2 4.6l-4.2 14.8"/>',
        robot: '<rect x="5.4" y="8.3" width="13.2" height="10.4" rx="2.8"/><path d="M12 4.6v3.8M9.2 13.1h0M14.8 13.1h0M9.6 16.4h4.7"/>',
        tool: '<path d="M14.6 3.6a5.2 5.2 0 0 0-4.6 7.3L3.7 17.3V20.3h3.1l6.4-6.4a5.2 5.2 0 0 0 7.3-4.6l-3.2 1.2l-2.5-2.5l1.2-3.2Z"/>',
        think: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3Z"/>',
        file: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5"/>',
        check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        x: '<path d="M7 7l10 10M17 7L7 17"/>',
        pr: '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M6 8.2v7.6M18 15.8V9a3 3 0 0 0-3-3h-4M13 4l-2 2 2 2"/>',
        link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
        child: '<path d="M6 4v8a4 4 0 0 0 4 4h8M14 12l4 4-4 4"/>',
        clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
        book: '<path d="M12 6.3C10 4.8 7 4.3 3.5 4.9v13.2c3.5-0.6 6.5-0.1 8.5 1.4c2-1.5 5-2 8.5-1.4V4.9C17 4.3 14 4.8 12 6.3Z"/><path d="M12 6.3v13.2"/>',
        pencil: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>',
        live: '<circle cx="12" cy="11.8" r="2"/><path d="M8.6 8.4a4.9 4.9 0 0 0 0 7.1M15.4 8.4a4.9 4.9 0 0 1 0 7.1M6.3 6.1a8.1 8.1 0 0 0 0 11.9M17.7 6.1a8.1 8.1 0 0 1 0 11.9"/>',
        store: '<path d="M3.7 8.8L5.3 3.7h13.4L20.3 8.8M3.7 8.8h16.5v1.6a2.8 2.8 0 0 1-5.4 0a2.8 2.8 0 0 1-5.6 0A2.8 2.8 0 0 1 3.7 10.4ZM4.8 12.9v7.2h14.5v-7.2"/>',
        game: '<rect x="3.7" y="7.2" width="16.7" height="9.7" rx="4.4"/><path d="M7.6 10.7v2.7M6.4 12h2.7M15.1 11.6h0M17.4 12.9h0"/>',
        compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z"/>',
        page: '<path d="M6.5 3h7.5l4 4v14h-11.5Z"/><path d="M14 3v4h4M9.5 12h5M9.5 15.5h5"/>',
        timer: '<path d="M12 4.5a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4zM12 8.6v4.2l2.7 1.7M9.6 2.6h4.8"/>',
        bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15ZM10 20.5a2.2 2.2 0 0 0 4 0"/>',
        calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
        phone: '<path d="M6.5 3.8h3l1.5 4-2 1.3a10.5 10.5 0 0 0 5.9 5.9l1.3-2 4 1.5v3a1.8 1.8 0 0 1-2 1.8A15.5 15.5 0 0 1 4.7 5.8a1.8 1.8 0 0 1 1.8-2Z"/>',
    };
    const KIND_GLYPH = { chat: 'chat', ask: 'search', task: 'robot', code: 'code', machine: 'tool', goal: 'spark' };
    const KIND_WORD = { chat: 'Chat', ask: 'Answer', task: 'Task', code: 'Code', machine: 'Machine', goal: 'Goal' };
    const SERVICE_NAME = { actor: 'Actor', codes: 'Codes', ai: 'AI', network: 'OpenVibe', run: 'Run', domains: 'Domains' };
    const svg = (name, cls = '') => {
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
        s.innerHTML = G[name] || G.spark;   // the registry's constants above, never page text
        return s;
    };
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
    const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };
    const hueOf = (id) => { let x = 7; for (const c of String(id || 'ov')) x = (x * 31 + c.codePointAt(0)) % 360; return x; };
    const ago = (iso) => {
        const t = Date.parse(iso || ''); if (!t) return '';
        const s = Math.max(1, Math.round((Date.now() - t) / 1000));
        if (s < 60) return 'now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
        const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : `${d} days ago`;
    };
    const needsPerson = (r) => !!r && r.status === 'waiting' && !!r.waiting && r.waiting.for !== 'message';
    const isEnd = (r) => !!r && ['done', 'failed', 'stopped'].includes(r.status);
    // agents.step@1 1.4.0 (plan 126, Q9): a child step's CHILD in words; ov-session.js reads it the same way. Null when the
    // step has none, or a status agents.run@1 does not have.
    const CHILD = { planning: ['Starting', 'run'], running: ['Working', 'run'], waiting: ['Waiting for you', 'wait'], done: ['Done', 'ok'], failed: ['Did not finish', 'bad'], stopped: ['Stopped', 'off'] };
    const CHILD_WAIT = { approval: 'Needs your approval', message: 'Waits for your answer', takeover: 'Needs you to take over a step', payment: 'Needs a payment to go on' };
    const oneLine = (v, max) => (typeof v === 'string' && v.trim() ? v.split(/\s+/).join(' ').trim().slice(0, max) : '');
    function childOf(s) {
        const c = s && s.kind === 'child' && s.child && typeof s.child === 'object' ? s.child : null;
        if (!c || !Object.prototype.hasOwnProperty.call(CHILD, c.status) || !oneLine(c.run_id, 160)) return null;
        const ended = ['done', 'failed', 'stopped'].includes(c.status);
        const w = c.status === 'waiting' && c.waiting && typeof c.waiting === 'object' ? c.waiting : null;
        const wait = w ? [CHILD_WAIT[w.for] || 'Waits for you', oneLine(w.what, 200)].filter(Boolean).join(': ') + (w.for === 'approval' ? '. Open it to answer.' : '') : '';
        const k = c.cost && typeof c.cost === 'object' ? c.cost : {};
        const usd = Number(k.usd), steps = Number(k.steps), tokens = Number(k.tokens);
        const money = Number.isFinite(usd) && usd > 0 ? (usd < 0.01 ? 'under 1¢' : `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(0)}`) : '';
        const meta = [c.agent && oneLine(c.agent.name, 60), Number.isInteger(steps) && steps > 0 ? `${steps} step${steps === 1 ? '' : 's'}` : '',
            money || (Number.isInteger(tokens) && tokens > 0 ? `${tokens} tokens` : '')].filter(Boolean).join(' · ');
        return { run_id: oneLine(c.run_id, 160), ref: oneLine(c.ref, 200), title: oneLine(c.title, 200), status: c.status, word: CHILD[c.status][0], tone: CHILD[c.status][1],
            live: c.status === 'planning' || c.status === 'running', ended, doing: ended ? '' : oneLine(c.doing && c.doing.text, 200), wait, answer: oneLine(c.result_summary, 2000), meta };
    }
    // An ended child is final: a copy of the same step that does not end it the same way came late, and is dropped.
    const lateChild = (held, next) => { if (!held || !held.childEnd) return false; const c = childOf(next); return !c || (c.run_id === held.childRun && c.status !== held.childEnd); };

    // ── rich cards ──
    const CARDS = new Map();
    function card(type, render) { if (typeof type === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(type) && typeof render === 'function') CARDS.set(type, render); }
    card('results', (data) => {
        const row = el('div', 'ovr-chips');
        for (const r of (Array.isArray(data.results) ? data.results : []).slice(0, 12)) {
            const c = el('span', 'ovr-chip'); c.append(svg(r.kind === 'timer' ? 'timer' : r.kind === 'reminder' ? 'clock' : 'check'), el('span', '', r.label || r.text || r.kind || 'Done'));
            if (r.undone) c.classList.add('is-undone');
            row.append(c);
        }
        return row;
    });
    card('table', (data) => {
        const wrap = el('div', 'ovr-table-wrap'); const t = el('table', 'ovr-table');
        const cols = Array.isArray(data.columns) ? data.columns.slice(0, 8) : [];
        if (cols.length) { const tr = el('tr'); cols.forEach((c) => tr.append(el('th', '', c))); const th = el('thead'); th.append(tr); t.append(th); }
        const tb = el('tbody');
        for (const row of (Array.isArray(data.rows) ? data.rows : []).slice(0, 50)) { const tr = el('tr'); (Array.isArray(row) ? row : []).slice(0, 8).forEach((v) => tr.append(el('td', '', v))); tb.append(tr); }
        t.append(tb); wrap.append(t); return wrap;
    });
    card('link', (data) => {
        const url = httpsUrl(data.url); if (!url) return null;
        const a = el('a', 'ovr-linkcard'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        const img = httpsUrl(data.image); if (img) { const i = el('img'); i.src = img; i.alt = ''; i.loading = 'lazy'; a.append(i); }
        const t = el('span', 'ovr-linkcard-t'); t.append(el('b', '', data.title || url), el('small', '', data.site || new URL(url).hostname)); a.append(t);
        return a;
    });
    card('code', (data) => { const pre = el('pre', 'ovr-code'); pre.append(el('code', '', String(data.code || data.text || '').slice(0, 20000))); return pre; });

    // ── words: paragraphs, lists, links, inline code, numbered sources ──
    function words(text, sources) {
        const box = el('div', 'ovr-words');
        const raw = String(text || '').replace(/\r\n/g, '\n').slice(0, 65536);
        const blocks = raw.split(/\n{2,}/);
        for (const b of blocks) {
            const lines = b.split('\n');
            if (lines.every((l) => /^\s*[-*•]\s+/.test(l) || !l.trim())) {
                const ul = el('ul'); lines.filter((l) => l.trim()).forEach((l) => { const li = el('li'); inline(li, l.replace(/^\s*[-*•]\s+/, ''), sources); ul.append(li); }); box.append(ul);
            } else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l) || !l.trim())) {
                const ol = el('ol'); lines.filter((l) => l.trim()).forEach((l) => { const li = el('li'); inline(li, l.replace(/^\s*\d+[.)]\s+/, ''), sources); ol.append(li); }); box.append(ol);
            } else if (/^```/.test(b.trim())) {
                const pre = el('pre', 'ovr-code'); pre.append(el('code', '', b.trim().replace(/^```[a-z0-9]*\n?/i, '').replace(/```$/, ''))); box.append(pre);
            } else { const p = el('p'); lines.forEach((l, i) => { if (i) p.append(el('br')); inline(p, l, sources); }); box.append(p); }
        }
        return box;
    }
    function inline(node, text, sources) {
        const re = /(https?:\/\/[^\s<>"')\]]+)|`([^`]{1,200})`|\*\*([^*]{1,200})\*\*|\[(\d{1,2})\]/g;
        let last = 0, m;
        while ((m = re.exec(text))) {
            if (m.index > last) node.append(document.createTextNode(text.slice(last, m.index)));
            if (m[1]) { const a = el('a', 'ovr-a', m[1]); a.href = m[1]; a.target = '_blank'; a.rel = 'nofollow noopener noreferrer'; node.append(a); }
            else if (m[2]) node.append(el('code', 'ovr-ic', m[2]));
            else if (m[3]) node.append(el('strong', '', m[3]));
            else if (m[4]) {
                const src = (sources || []).find((s) => Number(s.n) === Number(m[4]));
                const url = src && httpsUrl(src.url);
                if (url) { const a = el('a', 'ovr-cite', m[4]); a.href = url; a.target = '_blank'; a.rel = 'nofollow noopener noreferrer'; a.title = src.title || src.site || url; node.append(a); }
                else node.append(document.createTextNode(m[0]));
            }
            last = m.index + m[0].length;
        }
        if (last < text.length) node.append(document.createTextNode(text.slice(last)));
    }

    // ── an agent's face (4.318.0): drawn by ov-face.js, the one face system (the menu's sessions draw with it too; the
    // owner, 11-18: "These should share the same universal shared system so they both have the faces"). A face asked for
    // before ov-face.js arrives is a tile of the agent's colour, filled in when it lands. ──
    const facesWaiting = [];
    let faceSibling = null, faceAsked = false;
    // A host that names no sibling() gets ov-face.js from beside this file (where ov-run.js itself was loaded from).
    const SELF_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const besideSelf = (file) => (SELF_SRC && /\/ov-run\.js(?:[?#].*)?$/.test(SELF_SRC) ? SELF_SRC.replace(/ov-run\.js(?:[?#].*)?$/, file) : '');
    const specOf = (F, spec) => (typeof spec === 'function' ? spec(F) : spec);
    function faceInto(f, spec) {
        const F = root.OVFace;
        if (F) return F.paint(f, specOf(F, spec));
        facesWaiting.push([f, spec]);
        askFace();
        return f;
    }
    function askFace() {
        if (faceAsked || typeof document === 'undefined') return;
        const src = typeof faceSibling === 'function' ? faceSibling('ov-face.js') : besideSelf('ov-face.js');
        if (!src) return;
        faceAsked = true;
        const done = () => { const F = root.OVFace; if (F) facesWaiting.splice(0).forEach(([f, spec]) => F.paint(f, specOf(F, spec))); };
        if (root.OVFace) { done(); return; }
        let sc = document.getElementById('ov-face-script') || document.querySelector('script[src*="/ov-face.js"]');
        if (!sc) { sc = document.createElement('script'); sc.id = 'ov-face-script'; sc.async = true; sc.src = src; document.head.appendChild(sc); }
        sc.addEventListener('load', done, { once: true });
    }
    /** A run's agent's face; what it is doing as a small badge. */
    function face(run, size = 'm') {
        const a = (run && run.agent) || {};
        const codes = isCodes(run) && !httpsUrl(a.avatar_url);
        if (codes) return coderFace(size, run);
        const f = el('span', `ovr-face is-${size}`);
        f.style.setProperty('--ovr-h', String(Number.isInteger(a.hue) ? a.hue : hueOf(a.id || (run && run.kind))));
        faceInto(f, (F) => F.forRun(run));
        if (run && run.doing && run.status === 'running') { const d = el('i', 'ovr-doing'); d.append(svg(G[run.doing.glyph] ? run.doing.glyph : 'spark')); f.append(d); f.classList.add('is-working'); }
        if (needsPerson(run)) f.classList.add('is-needs');
        return f;
    }
    /** A face without a picture (4.249.0, the owner's messenger of agents): a soft shape of the agent's own colour with
     *  two eyes; the shape follows from the agent, so the same agent is always the same blob (ov-face.js draws it). */
    const SHAPES = ['round', 'squircle', 'drop', 'leaf', 'pebble'];
    /** The agents every person has (4.259.0; the owner, 11-15: "the actor is what the actual agent … should be. Like the
     *  default, and then there was also codes"): your Actor, and Codes, the coding agent. A run with no name, Vibe (the
     *  chatbot's old name, Chat's conversations and Actor's first agent) and "My Actor" (Network's old default) are all
     *  your Actor's; a run of Codes, or any code run, is Codes'. Everything else is an agent of its own. */
    const OLD_NAMES = new Set(['vibe', 'my actor', 'actor', 'agent']);
    function isCodes(run) {
        const a = (run && run.agent) || {};
        return a.id === 'codes' || a.product === 'codes' || (!!run && run.kind === 'code' && !a.name);
    }
    function isYours(run, name) {
        const a = (run && run.agent) || {};
        if (isCodes(run)) return false;
        const n = String(a.name || '').trim().toLowerCase();
        return !n || a.id === 'vibe' || a.id === 'actor' || a.id === 'me' || OLD_NAMES.has(n) || (!!name && n === String(name).toLowerCase());
    }
    /** Codes' own face: a terminal with a prompt for eyes, its cursor blinking (it types while it works). */
    function coderFace(size = 'm', run) {
        const f = el('span', `ovr-face is-${size} ovr-coder`);
        f.style.setProperty('--ovr-h', '262');
        const working = !!(run && run.doing && run.status === 'running');
        faceInto(f, { codes: true, working });
        if (working) f.classList.add('is-working');
        if (run && needsPerson(run)) f.classList.add('is-needs');
        return f;
    }
    function statusLine(run) {
        if (!run) return '';
        if (needsPerson(run)) return (run.waiting && run.waiting.what) || 'Needs you';
        if (run.status === 'running') return (run.doing && run.doing.text) || 'Working';
        if (run.status === 'planning') return 'Starting';
        if (run.status === 'waiting') return 'Your turn';
        return { done: 'Done', failed: 'Did not finish', stopped: 'Stopped' }[run.status] || '';
    }

    // ── the stream: a fetch reader over server-sent events (EventSource cannot send a bearer) ──
    function follow({ url, headers, after, onEvent, signal, onClose }) {
        let last = String(after || 0);
        let stopped = false;
        let activeReader = null, timer = null, wake = null;
        const stop = () => {
            stopped = true;
            clearTimeout(timer);
            if (wake) wake();
            if (activeReader) activeReader.cancel().catch(() => {});
        };
        if (signal) signal.addEventListener('abort', stop, { once: true });
        const once = async () => {
            const r = await ovFetch(url, { headers: { ...headers, Accept: 'text/event-stream', 'Last-Event-ID': last }, signal, credentials: 'omit' });
            if (!r.ok || !r.body) throw new Error(`stream ${r.status}`);
            const reader = r.body.getReader(); activeReader = reader;
            const dec = new TextDecoder(); let buf = '', skipLF = false;
            let id = null, event = 'message', data = [];
            try {
                while (!stopped && !(signal && signal.aborted)) {
                    const { value, done } = await reader.read();
                    if (stopped || (signal && signal.aborted) || done) return 'closed';
                    let chunk = dec.decode(value, { stream: true });
                    if (!chunk) continue;
                    // SSE lines may end in CR, LF or CRLF, even across reads. Only one optional space after ':' is removed.
                    if (skipLF && chunk[0] === '\n') chunk = chunk.slice(1);
                    skipLF = chunk.endsWith('\r');
                    buf += chunk.replace(/\r\n?/g, '\n');
                    let i;
                    while ((i = buf.indexOf('\n')) >= 0) {
                        const line = buf.slice(0, i); buf = buf.slice(i + 1);
                        if (!line) {
                            let d = null; try { d = JSON.parse(data.join('\n')); } catch { /* incomplete or invalid JSON is not a step */ }
                            if (d !== null) {
                                if (event === 'step' && d.step && Number.isInteger(d.step.seq) && id && /^\d+$/.test(id) && Number(id) > Number(last)) last = id;
                                if (onEvent(event, d) === 'end') return 'end';
                            }
                            id = null; event = 'message'; data = [];
                        } else {
                            const colon = line.indexOf(':');
                            const field = colon < 0 ? line : line.slice(0, colon);
                            const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
                            if (field === 'id') id = value;
                            else if (field === 'event') event = value || 'message';
                            else if (field === 'data') data.push(value);
                        }
                    }
                }
            } finally {
                await reader.cancel().catch(() => {});
                reader.releaseLock();
                if (activeReader === reader) activeReader = null;
            }
        };
        (async () => {
            let failures = 0;
            try {
                while (!stopped && !(signal && signal.aborted)) {
                    try { const how = await once(); failures = 0; if (how === 'end') return;
                        // Server closed without an end event: same hang as ov-session's (12-11). Let the
                        // caller re-read the run; our own stop/abort never counts as such a close.
                        if (how === 'closed' && !stopped && !(signal && signal.aborted) && onClose) { try { onClose(); } catch { /* a failed re-read retries on the next close */ } }
                    }
                    catch { if (stopped || (signal && signal.aborted)) return; failures++; }
                    if (stopped || (signal && signal.aborted)) return;
                    await new Promise((resolve) => { wake = resolve; timer = setTimeout(resolve, Math.min(30000, 800 * 2 ** Math.min(failures, 5))); });
                    wake = null; timer = null;
                }
            } finally { stop(); if (signal) signal.removeEventListener('abort', stop); }
        })();
        return stop;
    }

    // One Idempotency-Key for one composed message (the owner, audit 12-24). When the answer to a start is lost (a
    // dropped connection, a 502 on the way back) and the same person sends the same words, files and choice again, the
    // same key goes with the files already stored, so the service answers with the run it started instead of starting
    // (and billing) a second one. A run that comes back, a plain refusal (4xx), or any change to what is sent makes a
    // new key. The person is the token's account (sub) when it reads as one, so a refreshed token keeps the key and
    // another account never gets it.
    const whoOf = (t) => { try { const p = JSON.parse(atob(String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (p && (p.sub || p.id)) return `u:${p.sub || p.id}`; } catch { /* not a JWT */ } return String(t || ''); };
    const filesSig = (files) => [...(files || [])].map((f) => (f ? [f.name, f.size, f.type, f.lastModified] : null));
    const refused = (err) => !!(err && err.status >= 400 && err.status < 500 && ![408, 409, 425, 429].includes(err.status));
    function sendOnce(slot, sig, prefix) {
        if (!slot.once || slot.once.sig !== sig) slot.once = { sig, key: `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, attachments: null };
        return slot.once;
    }

    const FILTERS = [['all', 'All', 'spark'], ['chat', 'Chats', 'chat'], ['task', 'Tasks', 'robot'], ['code', 'Code', 'code']];
    const FILTER_IDS = FILTERS.map(([id]) => id);

    function mount(host, o = {}) {
        if (typeof o.sibling === 'function' && !faceSibling) faceSibling = o.sibling;
        askFace();
        styles();
        const base = String(o.base || 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const tokenOf = () => (typeof o.token === 'function' ? o.token() : o.token) || '';
        const headers = () => { const t = tokenOf(); return t ? { Authorization: `Bearer ${t}` } : {}; };
        const api = async (path, init = {}) => {
            const r = await ovFetch(`${base}/runs${path}`, { ...init, credentials: 'omit', headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...headers(), ...(init.headers || {}) } });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) { const e = new Error(j.error || `The runs did not answer (${r.status})`); e.status = r.status; e.code = j.code; throw e; }
            return j;
        };
        const box = el('div', 'ovr');
        host.textContent = ''; host.append(box);
        /** 4.250.0: the files picked in the box, stored as the person (Frame POST /runs/files → Chat → Media), as ai.file@1
         *  references for `attachments`. At most 10, 10 MB each; a refusal says why in plain words. */
        async function uploadFiles(files, current = () => true) {
            const out = [];
            for (const f of (Array.isArray(files) ? files : []).slice(0, 10)) {
                if (!current()) break;
                if (!f || typeof f.size !== 'number') continue;
                if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name || 'That file'} is over 10 MB`);
                const r = await ovFetch(`${base}/runs/files`, { method: 'POST', credentials: 'omit', body: f,
                    headers: { Accept: 'application/json', 'Content-Type': f.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(String(f.name || 'file').slice(0, 200)), ...headers() } });
                const j = await r.json().catch(() => ({}));
                if (!r.ok || !j.file) { const e = new Error(j.error || `${f.name || 'A file'} did not upload`); e.status = r.status; throw e; }
                out.push(j.file);
            }
            return out;
        }
        /** What the person sent, beside their words: a picture as a small preview, any other file as its name. */
        function fileChips(files) {
            const list = (Array.isArray(files) ? files : []).filter(Boolean);
            if (!list.length) return null;
            const row = el('div', 'ovr-files');
            list.slice(0, 10).forEach((f) => {
                const isPic = /^image\//.test(String(f.type || f.media_type || ''));
                const chip = el('span', `ovr-file${isPic ? ' is-pic' : ''}`);
                if (isPic && typeof f.size === 'number' && typeof URL !== 'undefined' && URL.createObjectURL) { const img = el('img'); img.alt = String(f.name || 'Picture'); img.src = URL.createObjectURL(f); chip.append(img); }
                else { chip.append(svg(G.attach ? 'attach' : 'open'), el('span', '', String(f.name || 'file').slice(0, 60))); }
                row.append(chip);
            });
            return row;
        }
        const actionsBase = o.actions ? String(o.actions.base || 'https://openvibe.network').replace(/\/+$/, '') : '';
        const place = (p) => { try { if (typeof o.onPlace === 'function') o.onPlace(p); } catch { /* the host's */ } };
        let topHandle = null, paneHandle = null, paneId = null;
        const dropTop = () => { if (topHandle && typeof topHandle.destroy === 'function') { try { topHandle.destroy(); } catch { /* */ } } topHandle = null; };
        const dropPane = () => { if (paneHandle && typeof paneHandle.destroy === 'function') { try { paneHandle.destroy(); } catch { /* */ } } paneHandle = null; paneId = null; };
        const paneFor = (f) => (o.panes && typeof o.panes[f] === 'function' ? o.panes[f] : null);
        /** The Action Center's items (common.action-item@1) that need you or are working, as rows beside the runs. */
        async function actionRows(runs) {
            if (!actionsBase || !['all', 'task'].includes(state.filter)) return [];
            try {
                const r = await ovFetch(`${actionsBase}/api/v1/me/actions`, { headers: { Accept: 'application/json', ...headers() }, credentials: 'omit' });
                if (!r.ok) return [];
                const doc = await r.json();
                const shown = new Set(runs.map((x) => x.ref));
                runs.forEach((x) => { if (x.waiting && x.waiting.approval) shown.add(`approval:${x.waiting.approval}`); });
                const out = [];
                for (const bucket of ['waiting', 'running']) {
                    for (const it of (doc && doc.buckets && Array.isArray(doc.buckets[bucket]) ? doc.buckets[bucket] : []).slice(0, 30)) {
                        if (!it || typeof it.id !== 'string' || shown.has(`${it.service}:${it.id}`) || (it.kind === 'approval' && shown.has(`approval:${it.id}`))) continue;
                        out.push({
                            action: it, id: it.id, kind: it.kind === 'code_task' ? 'code' : 'task', title: it.title, url: it.href,
                            status: bucket === 'waiting' ? 'waiting' : 'running', updated_at: it.updated_at,
                            waiting: bucket === 'waiting' ? { for: 'approval', what: it.summary || it.title } : null,
                            doing: bucket === 'running' ? { text: it.step || it.summary || 'Working', glyph: it.kind === 'code_task' ? 'code' : 'robot' } : null,
                            preview: it.summary ? { text: it.summary } : null,
                            agent: { id: `${it.service}`, name: it.agent || SERVICE_NAME[it.service] || 'OpenVibe', glyph: it.kind === 'code_task' ? 'code' : it.kind === 'ai_run' ? 'spark' : 'robot' },
                        });
                    }
                }
                return out;
            } catch { return []; }
        }
        const state = { view: 'list', filter: FILTER_IDS.includes(o.filter) ? o.filter : 'all', runs: [], run: null, steps: new Map(), stopStream: null, stopRender: null, abort: null, gen: 0 };
        // Your agent (4.240.0): one, whatever it is doing. The Frame relays Actor's /api/v1/me/actor (every site's
        // connect-src allows openvibe.network); its name and picture are the person's choice, "Actor" until they choose
        // (4.259.0; the owner, 11-15: Actor is the default name, not "My Actor", and the old Vibe is gone).
        let agent = null, agentAt = 0;
        const agentName = () => { const n = String((agent && agent.name) || (o.agent && o.agent.name) || '').trim(); return (!n || /^(my actor|vibe)$/i.test(n) ? 'Actor' : n).slice(0, 40); };
        const agentState = () => { const a = agent; if (!a) return 'resting'; if (a.status === 'paused' || a.enabled === false) return 'paused'; if (Array.isArray(a.asks) && a.asks.length) return 'asks'; return a.status === 'working' ? 'working' : 'resting'; };
        function agentFace(size, st) {
            const now = st || agentState();
            const f = el('span', `ovr-face is-${size} ovr-me is-${now}`);
            const drawn = agent && agent.avatar && agent.avatar.blob && Number.isInteger(agent.avatar.blob.hue) ? agent.avatar.blob : null;
            f.style.setProperty('--ovr-h', String(drawn ? drawn.hue : hueOf(agentName())));
            return faceInto(f, (F) => ({ ...F.forActor(agent, agentName()), working: now === 'working', state: now }));
        }
        async function loadAgent() {
            if (!o.agent || !tokenOf()) return null;
            if (agentAt && Date.now() - agentAt < 20000) return agent;
            try { const r = await ovFetch(`${base}/actor`, { credentials: 'omit', headers: { Accept: 'application/json', ...headers() } }); agent = r.ok ? await r.json() : null; }
            catch { agent = null; }
            agentAt = Date.now();
            return agent;
        }
        /** A run's title; one still called by an old name of your agent ("Vibe", "My Actor") says its name now. */
        const titleOf = (r) => {
            const t = String((r && r.title) || '').trim();
            const named = t || String((r && r.agent && r.agent.name) || '').trim();
            return named && OLD_NAMES.has(named.toLowerCase()) && isYours(r, agentName()) ? agentName() : named;
        };
        const money = (v) => `$${(Number(v) || 0).toFixed(2)}`;
        const AGENT_WORD = { working: 'Working', asks: 'Asks you something', resting: 'Ready', paused: 'Paused' };
        /** The list's head: your agent, what it is doing, and the one action that fits. */
        function paintAgent(slot) {
            slot.textContent = '';
            if (!o.agent || !tokenOf()) { slot.hidden = true; return; }
            slot.hidden = false;
            const st = agentState();
            const card = el('div', `ovr-agent is-${st}`);
            const who = el('button', 'ovr-agent-who'); who.type = 'button';
            who.setAttribute('aria-label', `${agentName()}, your agent: ${AGENT_WORD[st]}. Show its work`);
            const now = (agent && agent.now) || {};
            const step = st === 'working' ? String(now.current_step || '').slice(0, 120) : st === 'asks' ? String((agent.asks[0] && agent.asks[0].text) || '').slice(0, 120) : '';
            const cap = agent && agent.caps && Number(agent.caps.usd) > 0 ? ` of ${money(agent.caps.usd)}` : '';
            const t = el('span', 'ovr-agent-t');
            const top = el('span', 'ovr-agent-top'); top.append(el('b', '', agentName()), el('i', 'ovr-agent-tag', 'your agent'));
            t.append(top, el('span', 'ovr-agent-line', [AGENT_WORD[st], step, agent ? `${money(now.cost_today)}${cap} today` : ''].filter(Boolean).join(' · ')));
            who.append(agentFace('m', st), t);
            who.addEventListener('click', () => list('task', { history: true }));
            card.append(who);
            // 4.248.0 (the owner, 11-14: "move this history … to a history button in the corner"): every conversation, task
            // and code run behind one button; the view itself is the conversation.
            const hist = el('button', `ovr-agent-go ovr-agent-hist${state.view === 'list' ? ' is-on' : ''}`); hist.type = 'button';
            hist.setAttribute('aria-label', 'History: your conversations, tasks and code'); hist.title = 'History';
            hist.append(svg('clock'));
            hist.addEventListener('click', () => { if (state.view === 'list') list('all'); else list(state.filter, { history: true }); });   // pressed again: back to the conversation
            card.append(hist);
            if (agent && agent.id) {
                const paused = st === 'paused';
                const go = el('button', `ovr-agent-go${paused ? ' is-main' : ''}`); go.type = 'button';
                go.setAttribute('aria-label', paused ? `Resume ${agentName()}` : `Pause ${agentName()}`); go.title = paused ? 'Resume' : 'Pause';
                go.innerHTML = paused ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13M15.5 5.5v13"/></svg>';
                go.addEventListener('click', async () => {
                    go.disabled = true;
                    try { const r = await ovFetch(`${base}/actor/${paused ? 'resume' : 'pause'}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' }); if (r.ok) { agentAt = 0; await loadAgent(); } }
                    catch { /* the row stays as it was */ }
                    if (slot.isConnected) paintAgent(slot);
                });
                card.append(go);
            }
            slot.append(card);
        }

        function clearStream() {
            if (state.stopRender) state.stopRender(); state.stopRender = null;
            if (state.stopStream) state.stopStream(); state.stopStream = null;
            if (state.abort) state.abort.abort(); state.abort = null;
        }

        // ── the composer: the shared one when it is there, else a plain box ──
        function composer(where, { placeholder, onSend }) {
            const slot = el('div', 'ovr-compose');
            where.append(slot);
            const plain = () => {
                const f = el('form', 'ovr-plain'); const ta = el('textarea'); ta.rows = 2; ta.placeholder = placeholder; ta.setAttribute('aria-label', placeholder);
                const go = el('button', 'ovr-send'); go.type = 'submit'; go.setAttribute('aria-label', 'Send'); go.append(svg('send'));
                f.append(ta, go);
                f.addEventListener('submit', async (e) => {
                    e.preventDefault(); const t = ta.value.trim(); if (!t) return; go.disabled = true;
                    const old = slot.querySelector('.ovr-note'); if (old) old.remove();
                    try { if (await onSend({ text: t }) !== false) ta.value = ''; }
                    catch (err) { slot.append(el('p', 'ovr-note is-err', (err && err.message) || 'That did not send')); }
                    finally { go.disabled = false; }
                });
                ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event('submit', { cancelable: true })); } });
                slot.append(f);
            };
            const C = root.OpenVibeComposer;
            const real = () => {
                try {
                    // The composer notes a failed send itself and keeps the words.
                    root.OpenVibeComposer.mount(slot, { preset: 'agent', placeholder, label: placeholder, examples: o.examples, user: o.me, noDraft: true, ...(o.composer && typeof o.composer === 'object' ? o.composer : {}),
                        onSubmit: (v) => onSend({ text: v.text, files: v.files, mode: v.mode, run: v.run }) });
                } catch { slot.textContent = ''; plain(); }
            };
            if (C && C.mount) real();
            else if (typeof o.sibling === 'function') {
                let sc = document.getElementById('ov-composer-script');
                if (!sc) { sc = document.createElement('script'); sc.id = 'ov-composer-script'; sc.async = true; sc.src = o.sibling('ov-composer.js'); document.head.appendChild(sc); }
                plain();
                sc.addEventListener('load', () => { if (slot.isConnected && root.OpenVibeComposer) { const was = (slot.querySelector('textarea') || {}).value || ''; slot.textContent = ''; real(); if (was) { const ta = slot.querySelector('textarea'); if (ta) { ta.value = was; ta.dispatchEvent(new Event('input', { bubbles: true })); } } } }, { once: true });   // words put in the plain box (Ask your agent) carry over
            } else plain();
        }

        /** A new run with these words (Vibe answers, or hands the work on), then its thread. */
        async function start(text, files, choice) {
            // The composer's choice (4.260.0): who does it, on what model, where (agents.run-start@1); Auto sends none.
            const how = choice && typeof choice === 'object' ? { ...(choice.agent && choice.agent !== 'auto' ? { agent: choice.agent } : {}), ...(choice.model ? { model: choice.model } : {}), ...(choice.where ? { where: choice.where } : {}) } : {};
            const words = String(text || '').slice(0, 16000);
            const gen0 = pending(words, files);
            let run;
            const once = sendOnce(state, JSON.stringify([whoOf(tokenOf()), o.start || {}, how, words, filesSig(Array.isArray(files) ? files : [])]), 'ovr');
            try { const attachments = once.attachments || (once.attachments = files && files.length ? await uploadFiles(files) : []); run = await api('', { method: 'POST', headers: { 'Idempotency-Key': once.key }, body: JSON.stringify({ ...(o.start || {}), ...how, ...(attachments.length ? { attachments } : {}), text: words }) }); }
            catch (err) {
                if (refused(err) && state.once === once) state.once = null;
                // It did not start: back to the list, the words back in the box, and why, in plain words.
                if (gen0 !== state.gen) return null;
                await list();
                const foot = box.querySelector('.ovr-list-note'); if (foot) foot.prepend(el('p', 'ovr-note is-err', err.status === 401 ? 'Sign in to talk to your agent.' : (err && err.message) || 'That did not start. Try again.'));
                const ta = box.querySelector('.ovr-compose textarea'); if (ta && !ta.value) { ta.value = words; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); }
                return null;
            }
            if (state.once === once) state.once = null;
            if (gen0 !== state.gen) return run;   // the person went elsewhere while it started
            open(run.ref || run.id, run, { said: words, files });
            return run;
        }
        /** The thread before the run exists: your words on the right, your agent typing on the left. */
        function pending(words, files) {
            clearStream(); dropTop(); dropPane();
            const gen = ++state.gen;
            state.view = 'thread'; state.run = null; state.steps = new Map();
            box.textContent = ''; box.className = 'ovr is-thread is-pending';
            const head = el('div', 'ovr-thead');
            // 4.262.0 (the owner: "back buttons easier to see"): the same Back pill as an open run's, from the first moment.
            const back = el('button', 'ovr-ib ovr-back'); back.type = 'button'; back.setAttribute('aria-label', 'Back to your runs'); back.title = 'Your runs'; back.append(svg('back'), el('span', '', 'Back'));
            back.addEventListener('click', () => { if (typeof o.onBack === 'function') o.onBack(); else list(); });
            const who = el('div', 'ovr-who'); who.append(el('b', '', agentName()), el('small', '', 'Starting'));
            head.append(back, agentFace('s', 'working'), who);
            const thread = el('div', 'ovr-thread'); thread.setAttribute('role', 'log'); thread.setAttribute('aria-live', 'polite');
            const me = el('div', 'ovr-step is-you'); const b = el('div', 'ovr-bubble'); b.append(document.createTextNode(words)); if (words) me.append(b);
            { const fc = fileChips(files); if (fc) me.append(fc); }
            thread.append(me, typing());
            box.append(head, thread);
            return gen;
        }
        function typing() { const t = el('div', 'ovr-typing'); t.setAttribute('aria-label', `${agentName()} is writing`); t.append(el('i'), el('i'), el('i')); return t; }


        // ── the home head (4.248.0; the owner, 11-14: the filters "need to be above the actor … the actor … a fixed thing
        // that's on top, kind of like how Muse is") ──
        /** The agents' row (4.249.0; the owner, 11-14, crossing out the head bar, the filters and Now / Needs you: "Remove
         *  this … remake", with a messenger of agents as the picture): your agent first, then each agent your
         *  conversations are with, then New. A press on yours opens its card; on another, its conversations alone. */
        function paintPeople(strip) {
            strip.textContent = '';
            const chip = (faceEl, name, label, onClick, on) => {
                const b = el('button', `ovr-person${on ? ' is-on' : ''}`); b.type = 'button'; b.setAttribute('role', 'listitem');
                b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(!!on));
                b.append(faceEl, el('span', 'ovr-person-n', name)); b.addEventListener('click', onClick); return b;
            };
            // 4.260.0 (the owner, 11-15, on "Run (3)": "move"): how many runs work now, as a badge on the face that runs them.
            const working = (r) => r && (r.status === 'running' || r.status === 'planning');
            const badge = (face, n) => { if (n > 0) { const b = el('i', 'ovr-person-badge', n > 9 ? '9+' : String(n)); b.setAttribute('aria-hidden', 'true'); face.append(b); } return face; };
            const mineBusy = state.runs.filter((r) => working(r) && isYours(r, agentName())).length;
            const codesBusyN = state.runs.filter((r) => working(r) && isCodes(r)).length;
            strip.append(chip(badge(agentFace('l'), mineBusy), agentName(), `${agentName()}, your agent: ${AGENT_WORD[agentState()]}${mineBusy ? `, ${mineBusy} working` : ''}`, () => profile(), false));
            // Codes is always beside it (4.259.0): the coding agent, whether or not you have a code run yet.
            const codesBusy = state.runs.some((r) => isCodes(r) && r.status === 'running');
            strip.append(chip(badge(coderFace('l', codesBusy ? { status: 'running', doing: { text: 'Working' } } : null), codesBusyN), 'Codes', `Codes, the coding agent: only its conversations${codesBusyN ? `, ${codesBusyN} working` : ''}`, () => { state.only = state.only === 'codes' ? null : 'codes'; list('all', { history: true }); }, state.only === 'codes'));
            const seen = new Set();
            for (const r of state.runs) {
                const a = r && r.agent; if (!a || !a.id || seen.has(a.id) || isCodes(r) || isYours(r, agentName())) continue;
                seen.add(a.id);
                strip.append(chip(face(r, 'l'), String(a.name || 'Agent').slice(0, 18), `${a.name || 'Agent'}: only its conversations`, () => { state.only = state.only === a.id ? null : a.id; list('all', { history: true }); }, state.only === a.id));
                if (seen.size >= 8) break;
            }
            const plus = el('a', 'ovr-person is-new'); plus.href = 'https://openvibe.actor/new'; plus.target = '_blank'; plus.rel = 'noopener';
            plus.setAttribute('role', 'listitem'); plus.setAttribute('aria-label', 'Make a new agent');
            // 4.287.0: made here, in a sheet (the link stays for a page without the Frame's relay).
            plus.addEventListener('click', (e) => { if (!agent || !agent.id) return; e.preventDefault(); newAgent(); });
            const pf = el('span', 'ovr-face is-l ovr-face-new'); pf.append(svg('plus')); plus.append(pf, el('span', 'ovr-person-n', 'New'));
            strip.append(plus);
        }
        /** Your agent's card (4.260.0; the owner, 11-15: editing your Actor "should be integrated in the menu itself", and
         *  "improve the design of this"): its face and name, changed here (a name, a shape and a hue: PATCH the Frame's
         *  /actor), what it is doing and today's spend, Pause or Resume, and Actor's site for its rules and what it does. */
        function profile() {
            const old = box.querySelector('.ovr-sheet'); if (old) { old.remove(); return; }
            const st = agentState();
            const sheet = el('div', 'ovr-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', `${agentName()}, your agent`);
            const close = el('button', 'ovr-ib ovr-sheet-x'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.append(svg('x'));
            close.addEventListener('click', () => sheet.remove());
            const now = (agent && agent.now) || {};
            const cap = agent && agent.caps && Number(agent.caps.usd) > 0 ? ` of ${money(agent.caps.usd)}` : '';
            const drawn = agent && agent.avatar && agent.avatar.blob && Number.isInteger(agent.avatar.blob.hue) ? agent.avatar.blob : null;
            const pick = { name: agentName(), hue: drawn ? drawn.hue : hueOf(agentName()), shape: drawn && SHAPES.includes(drawn.shape) ? drawn.shape : SHAPES[Math.abs(hueOf('vibe:' + agentName()) * 7) % SHAPES.length] };
            const faceSlot = el('div', 'ovr-sheet-face');
            // A picture it wears shows until a shape or a colour is pressed (then Save puts the drawn face on instead).
            let touched = false;
            const wornUrl = () => (agent && (httpsUrl(agent.avatar_url) || (agent.avatar && httpsUrl(agent.avatar.url)))) || null;
            const drawFace = () => {
                faceSlot.textContent = '';
                const f = el('span', `ovr-face is-xl ovr-me is-${st}`); f.style.setProperty('--ovr-h', String(pick.hue));
                const pic = !touched && wornUrl();
                faceInto(f, pic ? { pic } : { key: 'vibe:' + pick.name, hue: pick.hue, shape: pick.shape });
                faceSlot.append(f);
            };
            drawFace();
            const nameIn = el('input', 'ovr-sheet-name'); nameIn.type = 'text'; nameIn.value = pick.name; nameIn.maxLength = 80; nameIn.setAttribute('aria-label', 'Your agent\'s name'); nameIn.spellcheck = false;
            const sub = el('span', 'ovr-sheet-s', [AGENT_WORD[st], agent ? `${money(now.cost_today)}${cap} today` : ''].filter(Boolean).join(' · '));
            const top = el('div', 'ovr-sheet-top'); top.append(faceSlot, nameIn, sub);
            // The face: a shape and a hue, tried here as you press them.
            const shapes = el('div', 'ovr-pick'); shapes.setAttribute('role', 'radiogroup'); shapes.setAttribute('aria-label', 'Shape');
            const hues = el('div', 'ovr-pick'); hues.setAttribute('role', 'radiogroup'); hues.setAttribute('aria-label', 'Colour');
            const paintPick = () => {
                shapes.querySelectorAll('.ovr-pick-shape').forEach((b) => {
                    b.setAttribute('aria-checked', String(b.dataset.shape === pick.shape)); b.style.setProperty('--ovr-h', String(pick.hue));
                    const f = b.querySelector('.ovr-face'); if (f) faceInto(f, { key: b.dataset.shape, shape: b.dataset.shape, hue: pick.hue });
                });
                hues.querySelectorAll('[data-hue]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.hue) === pick.hue)));
            };
            SHAPES.forEach((sh) => {
                const b = el('button', 'ovr-pick-shape'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.shape = sh; b.setAttribute('aria-label', sh);
                const f = el('span', 'ovr-face is-s'); faceInto(f, { key: sh, shape: sh, hue: pick.hue }); b.append(f);
                b.addEventListener('click', () => { pick.shape = sh; touched = true; drawFace(); paintPick(); dirty(); });
                shapes.append(b);
            });
            [215, 258, 285, 320, 345, 12, 32, 48, 145, 175].forEach((hue) => {
                const b = el('button', 'ovr-pick-hue'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.hue = String(hue); b.setAttribute('aria-label', `Colour ${hue}`);
                b.style.setProperty('--ovr-h', String(hue));
                b.addEventListener('click', () => { pick.hue = hue; touched = true; drawFace(); paintPick(); dirty(); });
                hues.append(b);
            });
            paintPick();
            const note = el('p', 'ovr-sheet-note'); note.setAttribute('role', 'status');
            const save = el('button', 'ovr-sheet-btn is-save'); save.type = 'button'; save.append(svg('check'), el('span', '', 'Save')); save.hidden = true;
            function dirty() {
                const faceChanged = wornUrl() ? touched : (!drawn || drawn.hue !== pick.hue || drawn.shape !== pick.shape);
                save.hidden = !(nameIn.value.trim() && (nameIn.value.trim() !== agentName() || faceChanged));
            }
            nameIn.addEventListener('input', () => { pick.name = nameIn.value.trim() || agentName(); dirty(); });
            nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!save.hidden) save.click(); } });
            save.addEventListener('click', async () => {
                save.disabled = true; note.textContent = 'Saving…';
                try {
                    const r = await ovFetch(`${base}/actor`, { method: 'PATCH', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify({ name: nameIn.value.trim().slice(0, 80), ...(touched || !wornUrl() ? { avatar: { blob: { hue: pick.hue, shape: pick.shape } } } : {}) }) });
                    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || j.error || 'That did not save.'); }
                    agentAt = 0; await loadAgent();
                    sheet.remove();
                    const strip = box.querySelector('.ovr-people'); if (strip) paintPeople(strip);
                } catch (err) { note.textContent = (err && err.message) || 'That did not save.'; save.disabled = false; }
            });
            const acts = el('div', 'ovr-sheet-acts');
            acts.append(save);
            if (agent && agent.id) {
                const paused = st === 'paused';
                const go = el('button', 'ovr-sheet-btn'); go.type = 'button'; go.append(svg(paused ? 'play' : 'pause'), el('span', '', paused ? 'Resume' : 'Pause'));
                go.addEventListener('click', async () => {
                    go.disabled = true;
                    try { await ovFetch(`${base}/actor/${paused ? 'resume' : 'pause'}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' }); agentAt = 0; await loadAgent(); }
                    catch { /* it stays as it was */ }
                    sheet.remove(); const strip = box.querySelector('.ovr-people'); if (strip) paintPeople(strip);
                });
                acts.append(go);
            }
            const links = el('div', 'ovr-sheet-links');
            const link = (href, words, ic) => { const a = el('a', 'ovr-sheet-link'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.append(svg(ic), el('span', '', words), svg('open')); return a; };
            links.append(link('https://openvibe.actor/you', 'Rules, money and computer', 'gear'), link('https://openvibe.actor/', 'What Actor can do', 'spark'));
            const face = el('div', 'ovr-sheet-sec'); face.append(el('b', 'ovr-sheet-h', wornUrl() ? 'Or a drawn face' : 'Face'), shapes, hues);
            const pics = pictureSection(note, () => { drawFace(); dirty(); });
            sheet.append(close, top, ...(pics ? [pics] : []), face, acts, note, links);
            box.append(sheet);
            nameIn.addEventListener('focus', () => nameIn.select(), { once: true });
        }
        /** A name from what an agent should do: its first few words, capitalised ("find cheap flights …" → "Find cheap flights"). */
        function nameFrom(words) {
            const t = String(words || '').replace(/[^\p{L}\p{N}\s'-]+/gu, ' ').replace(/\s+/g, ' ').trim().split(' ')
                .filter((w) => !/^(a|an|the|me|my|for|to|and|of|please|that|which|who|i|you)$/i.test(w)).slice(0, 3).join(' ');
            return t ? (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 40) : '';
        }
        /** A new agent (4.287.0; the owner, 11-16: "add new actors in the UI"): what it does, a name from those words. */
        function newAgent() {
            const old = box.querySelector('.ovr-sheet'); if (old) old.remove();
            const sheet = el('div', 'ovr-sheet ovr-new'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'A new agent');
            const close = el('button', 'ovr-ib ovr-sheet-x'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.append(svg('x'));
            close.addEventListener('click', () => sheet.remove());
            const face = el('div', 'ovr-sheet-face'); const f = el('span', 'ovr-face is-xl ovr-face-new'); f.append(svg('plus')); face.append(f);
            const form = el('form', 'ovr-sheet-sec ovr-new-form');
            const what = el('textarea', 'ovr-draw-in ovr-new-what'); what.rows = 3; what.maxLength = 2000;
            what.placeholder = 'Find cheap flights to Lisbon every Friday and tell me the best three'; what.setAttribute('aria-label', 'What should it do?');
            const name = el('input', 'ovr-draw-in ovr-new-name'); name.type = 'text'; name.maxLength = 80; name.placeholder = 'Its name'; name.setAttribute('aria-label', 'Its name');
            let named = false;
            what.addEventListener('input', () => { if (!named) name.value = nameFrom(what.value); });
            name.addEventListener('input', () => { named = !!name.value.trim(); });
            const go = el('button', 'ovr-sheet-btn ovr-draw-go'); go.type = 'submit'; go.append(svg('plus'), el('span', '', 'Create'));
            const more = el('a', 'ovr-sheet-link'); more.href = 'https://openvibe.actor/new'; more.target = '_blank'; more.rel = 'noopener';
            more.append(svg('gear'), el('span', '', 'More choices on OpenVibe.Actor'), svg('open'));
            form.append(el('b', 'ovr-sheet-h', 'What should it do?'), what, el('b', 'ovr-sheet-h', 'Its name'), name, go);
            const note = el('p', 'ovr-sheet-note'); note.setAttribute('role', 'status');
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const instructions = what.value.trim(), nm = (name.value.trim() || nameFrom(instructions)).slice(0, 80);
                if (!instructions) { note.textContent = 'Say what it should do.'; what.focus(); return; }
                if (!nm) { note.textContent = 'Give it a name.'; name.focus(); return; }
                go.disabled = true; note.textContent = 'Making it…';
                try {
                    const r = await ovFetch(`${base}/actor/agents`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify({ name: nm, instructions }) });
                    const j = await r.json().catch(() => ({}));
                    if (!r.ok) throw new Error(j.detail || j.error || (r.status === 404 ? 'Make it on OpenVibe.Actor for now.' : 'It was not made.'));
                    sheet.remove();
                    const strip = box.querySelector('.ovr-people'); if (strip) paintPeople(strip);
                    flashMade(nm);
                } catch (err) { note.textContent = (err && err.message) || 'It was not made.'; go.disabled = false; }
            });
            sheet.append(close, face, form, note, more);
            box.append(sheet);
            what.focus();
        }
        /** A short word that the agent was made (in the list's note, gone after a moment). */
        function flashMade(nm) {
            const foot = box.querySelector('.ovr-list-note');
            if (!foot) return;
            const p0 = el('p', 'ovr-note', `${nm} is ready: tell it what to do, or it waits for you.`);
            foot.prepend(p0);
            setTimeout(() => p0.remove(), 6000);
        }
        /**
         * Your Actor's pictures (4.287.0; the owner, 11-16: "an avatar generator for agents … on the image models
         * configured in the admin's guided setup"): the ones you have, to wear with a tap, and three more drawn from a
         * few words in a style. Actor asks OpenVibe.AI as you, on your allowance; the Frame relays it (GET /actor/pictures,
         * POST /actor/pictures/generate, POST /actor/face). Without the relay the section stays away.
         */
        function pictureSection(note, repaint) {
            if (!agent || !agent.id) return null;
            const sec = el('div', 'ovr-sheet-sec ovr-pics'); sec.hidden = true;
            const row = el('div', 'ovr-pic-row'); row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', 'Your pictures');
            const form = el('form', 'ovr-draw'); form.setAttribute('aria-label', 'Draw new pictures');
            const words = el('input', 'ovr-draw-in'); words.type = 'text'; words.maxLength = 200; words.placeholder = 'A calm fox in a hoodie'; words.setAttribute('aria-label', 'Describe the picture'); words.enterKeyHint = 'go';
            const styles = el('div', 'ovr-draw-styles'); styles.setAttribute('role', 'radiogroup'); styles.setAttribute('aria-label', 'Style');
            const go = el('button', 'ovr-sheet-btn ovr-draw-go'); go.type = 'submit'; go.append(svg('spark'), el('span', '', 'Draw three'));
            form.append(words, styles, go);
            sec.append(el('b', 'ovr-sheet-h', 'Picture'), row, form);
            let list = [], style = 'openvibe';
            const json = () => ({ Accept: 'application/json', 'Content-Type': 'application/json', ...headers() });
            const worn = () => (agent && agent.avatar && typeof agent.avatar.face === 'string' ? agent.avatar.face : null);
            const paint = () => {
                row.textContent = '';
                list.slice(0, 8).forEach((p) => {
                    const on = p.id === worn();
                    const b = el('button', 'ovr-pic'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(on));
                    b.setAttribute('aria-label', on ? 'Wearing this picture' : 'Wear this picture');
                    const i = el('img'); i.src = p.url; i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; b.append(i);
                    b.addEventListener('click', () => wear(p.id));
                    row.append(b);
                });
                row.hidden = !row.childElementCount;
            };
            async function wear(id) {
                if (id === worn()) return;
                note.textContent = 'Putting it on…';
                try {
                    const r = await ovFetch(`${base}/actor/face`, { method: 'POST', credentials: 'omit', headers: json(), body: JSON.stringify({ face: id }) });
                    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || j.error || 'That picture did not go on.'); }
                    agentAt = 0; await loadAgent();
                    note.textContent = ''; paint(); repaint();
                    const strip = box.querySelector('.ovr-people'); if (strip) paintPeople(strip);
                } catch (err) { note.textContent = (err && err.message) || 'That picture did not go on.'; }
            }
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (go.disabled) return;
                go.disabled = true; note.textContent = 'Drawing three pictures…';
                const mark = root.OVMark && typeof root.OVMark.busy === 'function' ? (() => { try { return root.OVMark.busy(go); } catch { return null; } })() : null;
                try {
                    const r = await ovFetch(`${base}/actor/pictures/generate`, { method: 'POST', credentials: 'omit', headers: json(),
                        body: JSON.stringify({ name: agentName(), description: words.value.trim().slice(0, 200) || undefined, style, n: 3 }) });
                    const j = await r.json().catch(() => ({}));
                    if (!r.ok) throw new Error(j.detail || j.error || 'The pictures did not come. Try again in a moment.');
                    list = (j.faces || []).concat(list.filter((p) => !(j.faces || []).some((n) => n.id === p.id)));
                    paint();
                    note.textContent = `Three new pictures${Number(j.cost_usd) > 0 ? ` · ${money(j.cost_usd)}` : ''}: tap one to wear it.`;
                    if (mark && mark.done) mark.done();
                } catch (err) {
                    note.textContent = (err && err.message) || 'The pictures did not come.';
                    if (mark && mark.fail) mark.fail();
                } finally { go.disabled = false; }
            });
            ovFetch(`${base}/actor/pictures`, { credentials: 'omit', headers: { Accept: 'application/json', ...headers() } })
                .then((r) => (r.ok ? r.json() : null)).then((j) => {
                    if (!j || !sec.isConnected) return;
                    list = Array.isArray(j.faces) ? j.faces.filter((p) => p && httpsUrl(p.url)) : [];
                    (Array.isArray(j.styles) && j.styles.length ? j.styles : [{ id: 'openvibe', name: 'OpenVibe' }]).slice(0, 6).forEach((st0, k) => {
                        const c = el('button', 'ovr-draw-style', String(st0.name || st0.id)); c.type = 'button'; c.setAttribute('role', 'radio');
                        if (k === 0) style = st0.id;
                        c.setAttribute('aria-checked', String(k === 0));
                        c.addEventListener('click', () => { style = st0.id; styles.querySelectorAll('[role="radio"]').forEach((x) => x.setAttribute('aria-checked', String(x === c))); });
                        styles.append(c);
                    });
                    paint(); sec.hidden = false;
                }).catch(() => { /* no relay yet: the drawn face stays the way */ });
            return sec;
        }
        function homeHead(where) {
            const wrap = el('div', 'ovr-home');
            if (o.agent) {
                const strip = el('div', 'ovr-people'); strip.setAttribute('role', 'list'); strip.setAttribute('aria-label', 'Your agents');
                wrap.append(strip); where.append(wrap);
                paintPeople(strip);
                loadAgent().then(() => { if (strip.isConnected) paintPeople(strip); });
                return wrap;
            }
            const head = el('div', 'ovr-head');
            const tabs = el('div', 'ovr-filters'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Show');
            for (const [id, label, ic] of FILTERS) {
                const b = el('button', 'ovr-filter'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.filter = id;
                b.append(svg(ic), el('span', '', label));
                const on = id === state.filter; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
                b.addEventListener('click', () => list(id, { fromTab: true }));
                tabs.append(b);
            }
            tabs.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const all = [...tabs.children]; const k = all.indexOf(document.activeElement); if (k < 0) return;
                const next = all[(k + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
                e.preventDefault(); next.focus(); next.click();
            });
            head.append(tabs);
            wrap.append(head);
            const me = el('div', 'ovr-agent-slot'); me.hidden = true;
            if (o.agent) { wrap.append(me); paintAgent(me); loadAgent().then(() => { if (me.isConnected) paintAgent(me); }); }
            where.append(wrap);
            return wrap;
        }
        /** All, for your agent: the conversation itself (your latest chat with it), not a list; the list is History. */
        function latestChat(runs) {
            const day = Date.now() - 36 * 3600e3;
            return runs.find((r) => r && r.kind === 'chat' && Date.parse(r.updated_at || r.created_at || '') > day && !needsPerson(r)) || null;
        }

        // ── the list ──
        async function list(filter, how = {}) {
            if (filter && FILTER_IDS.includes(filter)) state.filter = filter;
            clearStream();
            const gen = ++state.gen;
            // The list's frame (filters, the box) is drawn once; a filter only reloads the rows, so the words being typed stay.
            if (state.view !== 'list' || !box.querySelector('.ovr-rows')) {
                state.view = 'list'; state.run = null;
                box.textContent = ''; box.className = `ovr is-list${o.agent ? ' is-agent' : ''}`;
                homeHead(box);
                const rows = el('ul', 'ovr-rows'); rows.setAttribute('aria-label', 'Your runs');
                const foot = el('div', 'ovr-list-note');
                const top = el('div', 'ovr-top');
                const pane = el('div', 'ovr-pane'); pane.hidden = true;
                box.append(top, rows, foot, pane);
                dropTop(); dropPane();
                if (Array.isArray(o.starters) && o.starters.length) {
                    const st = el('div', 'ovr-starters'); st.setAttribute('role', 'group'); st.setAttribute('aria-label', 'Things to ask');
                    o.starters.slice(0, 8).forEach((x) => {
                        const [ic, words] = Array.isArray(x) ? x : ['spark', String(x)];
                        const b = el('button', 'ovr-starter'); b.type = 'button'; b.append(svg(G[ic] ? ic : 'spark'), el('span', '', words));
                        b.addEventListener('click', async () => { b.disabled = true; try { await start(words); } catch (err) { b.disabled = false; foot.textContent = ''; foot.append(el('p', 'ovr-note is-err', err.message)); } });
                        st.append(b);
                    });
                    // A chip reached with Tab comes fully into sight, clear of the strip's faded edge (4.388.0; UI note #402,
                    // Codex's keyboard walk: the focused starter showed only its leftmost 59 px).
                    st.addEventListener('focusin', (e) => { const c = e.target && e.target.closest && e.target.closest('.ovr-starter'); if (c && typeof c.scrollIntoView === 'function') c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
                    box.append(st);
                }
                composer(box, { placeholder: o.placeholder || (o.agent ? `Message ${agentName()}` : 'Ask, or say what to make'), onSend: (v) => (typeof o.onStart === 'function' ? o.onStart(v.text, v.files, v.run) : start(v.text, v.files, v.run)) });
            }
            place({ filter: state.filter });
            box.querySelectorAll('.ovr-filter').forEach((b) => { const on = b.dataset.filter === state.filter; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
            { const h = box.querySelector('.ovr-agent-hist'); if (h) h.classList.add('is-on'); }
            // A filter the host draws itself (a pane): it takes the place of the rows, the starters and the box. The host's
            // pieces may share one owner (the Dock lends one panel at a time), so the old one goes before the new one comes.
            const pf = paneFor(state.filter);
            const topEl = box.querySelector('.ovr-top'), paneEl = box.querySelector('.ovr-pane');
            const wantTop = !pf && typeof o.top === 'function';   // 4.249.0: above your agent's conversations only what is happening (a timer, an agent at work), no headings (the owner crossed out Now / Needs you)
            if (!wantTop) { dropTop(); topEl.textContent = ''; }
            if (paneId !== (pf ? state.filter : null)) { dropPane(); paneEl.textContent = ''; }
            box.classList.toggle('has-pane', !!pf);
            paneEl.hidden = !pf; topEl.hidden = !wantTop;
            { const st = box.querySelector('.ovr-starters'); if (st) st.hidden = !!pf || !['all', 'chat'].includes(state.filter); }
            if (pf) {
                if (!paneHandle) { paneId = state.filter; try { paneHandle = pf(paneEl) || {}; } catch { paneHandle = {}; } }
                const rows0 = box.querySelector('.ovr-rows'); rows0.textContent = ''; rows0.removeAttribute('aria-busy'); box.querySelector('.ovr-list-note').textContent = '';
                return;
            }
            if (wantTop && !topHandle) { try { topHandle = o.top(topEl) || null; } catch { topHandle = null; } }
            const rows = box.querySelector('.ovr-rows'); const foot = box.querySelector('.ovr-list-note');
            rows.textContent = ''; foot.textContent = ''; rows.setAttribute('aria-busy', 'true');
            for (let i = 0; i < 3; i++) rows.append(el('li', 'ovr-row is-ghost'));
            let out;
            try { out = await api(`?limit=40${state.filter !== 'all' ? `&kind=${state.filter}` : ''}`); }
            catch (err) {
                if (gen !== state.gen) return;
                rows.textContent = ''; rows.removeAttribute('aria-busy');
                foot.append(empty(err.status === 401 ? 'Sign in to see your runs' : 'Your runs did not load', err.status === 401 ? 'Your chats, tasks and code are here once you sign in.' : 'Check your connection; they come back on their own.'));
                return;
            }
            if (gen !== state.gen) return;
            state.runs = Array.isArray(out.runs) ? out.runs : [];
            const extra = await actionRows(state.runs);
            if (gen !== state.gen) return;
            if (extra.length) {
                // What needs you first, then newest: the Action Center's rows join in that order.
                const needs = (r) => (needsPerson(r) ? 1 : 0);
                state.runs = state.runs.concat(extra).sort((x, y) => needs(y) - needs(x) || String(y.updated_at || '').localeCompare(String(x.updated_at || '')));
            }
            // All, for your agent, is the conversation (Muse, dots): today's chat opens in place; History shows the list.
            // Anything waiting on you (an approval, a question) keeps the list first, where it can be answered in place.
            if (false && o.agent && state.filter === 'all' && !how.history && !how.stay && !state.runs.some(needsPerson)) {   // 4.249.0: the home is the conversations
                const last = latestChat(state.runs);
                if (last) { open(last.ref || last.id, last, { home: true }); return; }
            }
            rows.textContent = ''; rows.removeAttribute('aria-busy');
            if (o.agent) {
                const strip = box.querySelector('.ovr-people'); if (strip) paintPeople(strip);
                const st0 = box.querySelector('.ovr-starters'); if (st0) st0.hidden = state.runs.length > 0 || (state.filter === 'all' && !state.only);
                if (state.only === 'codes') state.runs = state.runs.filter((r) => isCodes(r));
                else if (state.only) state.runs = state.runs.filter((r) => r.agent && r.agent.id === state.only);
            }
            // 4.242.0: how many are working right now (a coding agent's "2 running tasks"), above the rows.
            { const busy = state.runs.filter((r) => r.status === 'running' || r.status === 'planning').length; let pill = box.querySelector('.ovr-busy');
              if (busy) { if (!pill) { pill = el('p', 'ovr-busy'); rows.before(pill); } pill.textContent = ''; pill.append(el('i', 'ovr-pulse'), el('span', '', `${busy} working now`)); } else if (pill) pill.remove(); }
            // 4.260.0 (the owner, 11-15, on "Nothing here yet": "redesign … a link to openvibe.actor so you can see all the
            // features and how to use it"): your agent's list starts with a welcome: its face, what it does, the starters as
            // cards, and Actor's own site for the rest. Other lists keep their line.
            if (!state.runs.length && o.agent && state.filter === 'all' && !state.only) foot.append(welcome());
            else if (!state.runs.length) foot.append(empty('Nothing here yet', state.filter === 'code' ? 'Say what to build below: a page, a fix, controls for your stream. Your agent hands it to Codes.' : o.agent ? `Ask ${agentName()} anything below. It answers, sets timers and reminders, and hands coding and computer work on.` : 'Ask anything below. Chats, tasks and code you start show up here.'));
            state.runs.forEach((r, i) => { const li = el('li'); li.append(row(r, i)); const acts = answerRow(r); if (acts) { li.classList.add('has-acts'); li.append(acts); } rows.append(li); });
            if (Array.isArray(out.partial) && out.partial.length) foot.append(el('p', 'ovr-note', `Some of your runs did not load (${out.partial.join(', ')}).`));
        }
        function row(r, i) {
            const away = r.action ? httpsUrl(r.url) : '';
            const b = away ? el('a', `ovr-row${needsPerson(r) ? ' is-needs' : ''}`) : el('button', `ovr-row${needsPerson(r) ? ' is-needs' : ''}`);
            if (away) { b.href = away; b.target = '_blank'; b.rel = 'noopener'; } else b.type = 'button';
            b.style.setProperty('--i', String(Math.min(i, 12)));
            const t = el('span', 'ovr-row-t');
            const top = el('span', 'ovr-row-top'); top.append(el('b', '', titleOf(r) || KIND_WORD[r.kind] || 'Run'), el('time', '', ago(r.updated_at)));
            const line = el('span', 'ovr-row-line', needsPerson(r) || r.status === 'running' ? statusLine(r) : (r.preview && r.preview.text) || statusLine(r));
            const meta = el('span', 'ovr-row-meta'); meta.append(svg(KIND_GLYPH[r.kind] || 'spark'), el('span', '', [KIND_WORD[r.kind] || 'Task', r.agent && r.agent.name && r.agent.name !== r.title ? r.agent.name : ''].filter(Boolean).join(' · ')));
            if (needsPerson(r)) meta.append(el('i', 'ovr-pill is-needs', 'Needs you'));
            else if (r.status === 'running') meta.append(el('i', 'ovr-pill is-working', 'Working'));
            else if (r.status === 'failed') meta.append(el('i', 'ovr-pill is-failed', 'Did not finish'));
            if (o.agent && !meta.querySelector('.ovr-pill')) t.append(top, line); else t.append(top, line, meta);
            const mine = o.agent && isYours(r, agentName());
            b.append(mine ? agentFace('m', r.status === 'running' ? 'working' : undefined) : face(r), t);
            b.dataset.ref = String(r.ref || r.id || '');
            if (!away) b.addEventListener('click', () => { if (typeof o.onOpen === 'function') o.onOpen(r.ref || r.id, r); else open(r.ref || r.id, r); });
            return b;
        }
        /** A run that asks before it acts is answered from the list (the Action Center's approve in place). */
        function answerRow(r) {
            const w = r && r.waiting;
            const it = r && r.action;
            if (it && !(needsPerson(r) && Array.isArray(it.actions) && it.actions.includes('approve'))) return null;
            if (!it && (!needsPerson(r) || w.for !== 'approval' || !w.approval || !/^[A-Za-z0-9._~-]{1,160}$/.test(String(w.approval)))) return null;
            const box2 = el('div', 'ovr-row-acts');
            const say = (text, err) => { box2.textContent = ''; box2.append(el('p', `ovr-note${err ? ' is-err' : ''}`, text)); };
            [['approve', 'Approve', true], ['decline', 'Not now', false]].forEach(([id, label, primary]) => {
                const b = el('button', primary ? 'ovr-btn is-primary' : 'ovr-btn', label); b.type = 'button';
                b.setAttribute('aria-label', `${label}: ${r.title || 'this run'}`);
                b.addEventListener('click', async () => {
                    [...box2.querySelectorAll('button')].forEach((x) => { x.disabled = true; });
                    try {
                        if (it) {
                            const res = await ovFetch(`${actionsBase}/api/v1/me/actions/${encodeURIComponent(it.service)}/${encodeURIComponent(it.id)}/${id}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' });
                            if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.detail || j.error || j.title || `That did not go through (${res.status})`); }
                        } else await api(`/${encodeURIComponent(r.ref || r.id)}/approvals/${encodeURIComponent(w.approval)}`, { method: 'POST', body: JSON.stringify({ answer: id }) });
                        say(id === 'approve' ? 'Approved' : 'Declined');
                    }
                    catch (err) { [...box2.querySelectorAll('button')].forEach((x) => { x.disabled = false; }); box2.append(el('p', 'ovr-note is-err', err.message)); }
                });
                box2.append(b);
            });
            return box2;
        }
        /** Your agent's first screen (4.260.0): its face and name, one line of what it does, the starters as cards that
         *  start a run, and two links to Actor's site (what it can do, its settings). */
        function welcome() {
            const w = el('div', 'ovr-welcome');
            const stage = el('div', 'ovr-welcome-stage'); stage.setAttribute('aria-hidden', 'true');
            stage.append(el('i', 'ovr-welcome-halo'), agentFace('xl'));
            const hi = el('b', 'ovr-welcome-n', `Ask ${agentName()} anything`);
            const line = el('p', 'ovr-welcome-s', 'It answers, looks things up on OpenVibe and the web, sets timers and reminders, makes things, and hands code to Codes.');
            w.append(stage, hi, line);
            const starters = Array.isArray(o.starters) ? o.starters.slice(0, 6) : [];
            if (starters.length) {
                const grid = el('div', 'ovr-welcome-cards'); grid.setAttribute('role', 'list');
                starters.forEach((x, i) => {
                    const [ic, words] = Array.isArray(x) ? x : ['spark', String(x)];
                    const b = el('button', 'ovr-welcome-card'); b.type = 'button'; b.setAttribute('role', 'listitem');
                    b.style.setProperty('--i', String(i));
                    b.style.setProperty('--ovr-h', String((hueOf(String(words)) % 360 + 360) % 360));
                    const ico = el('span', 'ovr-welcome-ic'); ico.append(svg(G[ic] ? ic : 'spark'));
                    b.append(ico, el('span', 'ovr-welcome-w', words), el('i', 'ovr-welcome-go'));
                    b.querySelector('.ovr-welcome-go').append(svg('go'));
                    b.addEventListener('click', async () => { b.disabled = true; try { await start(words); } catch { b.disabled = false; } });
                    grid.append(b);
                });
                w.append(grid);
            }
            const links = el('div', 'ovr-welcome-links');
            const link = (href, words) => { const a = el('a', 'ovr-welcome-a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.append(el('span', '', words), svg('open')); return a; };
            links.append(link('https://openvibe.actor/', 'What Actor can do'), link('https://openvibe.actor/you', 'Its settings and rules'));
            w.append(links);
            return w;
        }
        function empty(title, sub) { const e = el('div', 'ovr-empty'); e.append(svg('spark')); const w = el('div'); w.append(el('b', '', title), el('span', '', sub)); e.append(w); return e; }

        // ── the thread ──
        async function open(ref, known, how = {}) {
            clearStream();
            dropTop(); dropPane();
            const gen = ++state.gen;
            state.view = 'thread'; state.run = known || null; state.steps = new Map();
            place({ ref });
            box.textContent = ''; box.className = `ovr is-thread${how.home ? ' is-home' : ''}`;
            const head = el('div', 'ovr-thead');
            // 4.260.0 (the owner, 11-15: "make the back button easier to see"): a pill with its word, in the accent.
            const back = el('button', 'ovr-ib ovr-back'); back.type = 'button'; back.setAttribute('aria-label', 'Back to your runs'); back.title = 'Your runs'; back.append(svg('back'), el('span', '', 'Back'));
            back.addEventListener('click', () => { if (typeof o.onBack === 'function') o.onBack(); else list(); });
            const who = el('div', 'ovr-who'); const title = el('b'); const sub = el('small');
            who.append(title, sub);
            const away = el('a', 'ovr-ib'); away.setAttribute('aria-label', 'Open on its own page'); away.title = 'Open on its own page'; away.target = '_blank'; away.rel = 'noopener'; away.append(svg('open'));
            const faceSlot = el('span', 'ovr-face-slot');
            head.append(back, faceSlot, who, away);
            const thread = el('div', 'ovr-thread'); thread.setAttribute('role', 'log'); thread.setAttribute('aria-live', 'polite');
            if (how.home && o.agent) { homeHead(box); box.append(thread); } else box.append(head, thread);
            const deltas = new Map();
            let deltaFrame = null;
            const cancelDeltaFrame = () => { if (deltaFrame !== null) cancelAnimationFrame(deltaFrame); deltaFrame = null; };
            const flushDeltas = () => {
                cancelDeltaFrame();
                if (gen !== state.gen) { deltas.clear(); return; }
                if (!deltas.size) return;
                const wasNear = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 160;
                for (const [seq, chunks] of deltas) {
                    const node = state.steps.get(seq), w = node && node.querySelector('.ovr-words');
                    if (!w) continue;
                    const text = chunks.join(''), tail = w.lastChild;
                    if (tail && tail.nodeType === 3) tail.data += text;
                    else w.append(document.createTextNode(text));
                }
                deltas.clear();
                if (wasNear) thread.scrollTop = thread.scrollHeight;
            };
            state.stopRender = () => { cancelDeltaFrame(); deltas.clear(); };
            const paintHead = (r) => {
                state.run = r;
                // The same face the list showed (4.260.0; the owner, 11-15: "it has the actor icon, but then it shows vibe
                // icon when you click on it"): your Actor's own face for a run of yours, whatever product answered it.
                const mineHead = o.agent && isYours(r, agentName());
                faceSlot.textContent = ''; faceSlot.append(mineHead ? agentFace('s', r.status === 'running' ? 'working' : undefined) : face(r, 's'));
                if (mineHead && !agent) loadAgent().then(() => { if (state.run === r && faceSlot.isConnected) { faceSlot.textContent = ''; faceSlot.append(agentFace('s', r.status === 'running' ? 'working' : undefined)); } });
                title.textContent = titleOf(r) || 'Run';
                sub.textContent = [KIND_WORD[r.kind] || 'Task', statusLine(r)].filter(Boolean).join(' · ');
                const url = httpsUrl(r.url); away.hidden = !url; if (url) away.href = url;
                box.classList.toggle('is-needs', needsPerson(r));
            };
            if (known) paintHead(known);
            // A run your agent handed on (it started from the one box and is not a chat) says where it went.
            const WENT = { code: ['code', 'Sent to Codes: it works on the code and shows you the change'], task: ['robot', `Sent to ${agentName()}'s tasks: it works on it and asks before anything that matters`], machine: ['tool', 'Sent to your computer: it runs there and shows you each step'], goal: ['spark', 'A goal: your agent plans the steps'] };
            if (how.said && known && WENT[known.kind]) { const w = el('p', 'ovr-went'); w.append(svg(WENT[known.kind][0]), el('span', '', WENT[known.kind][1])); thread.append(w); }
            let wait = null;
            if (how.said || (how.files && how.files.length)) { const me = el('div', 'ovr-step is-you is-said'); const b = el('div', 'ovr-bubble'); b.append(document.createTextNode(how.said)); if (how.said) me.append(b); { const fc = fileChips(how.files); if (fc) me.append(fc); } thread.append(me); wait = typing(); thread.append(wait); }
            // 4.242.0: say the next thing while it works. While the run is busy your words wait in the thread as queued
            // and go at its next turn (a coding agent's "Queue a message"); Stop stays beside them.
            const queue = [];
            const current = () => gen === state.gen;
            const busy = () => !state.run || ['running', 'planning'].includes(state.run.status);
            let sending = false, draining = false;
            const sendNow = async (text, node, files) => {
                if (!current()) return false;
                sending = true;
                try {
                    const attachments = files && files.length ? await uploadFiles(files, current) : [];
                    if (!current()) return false;
                    const step = await api(`/${encodeURIComponent(ref)}/messages`, { method: 'POST', body: JSON.stringify({ text, ...(attachments.length ? { attachments } : {}) }) });
                    // The POST may finish after another thread has reused the same step sequence.
                    if (!current()) return false;
                    if (node) node.remove();
                    add(step);
                    // The step comes back as words; the files the person picked show under them.
                    const fc = fileChips(files);
                    const mine = step && state.steps.get(step.seq);
                    if (fc && mine) mine.append(fc);
                } finally { sending = false; flushQueue(); }
            };
            const flushQueue = async () => {
                if (draining || sending || !current() || busy()) return;
                draining = true;
                try {
                    // Status notifications can repeat; one owner dispatches acknowledgements in FIFO order.
                    while (queue.length && current() && !busy()) {
                        const next = queue.shift();
                        try { await sendNow(next.text, next.node, next.files); }
                        catch (err) {
                            if (current()) { next.node.classList.add('is-failed'); next.node.querySelector('.ovr-queued').textContent = (err && err.message) || 'That did not send'; }
                            break;
                        }
                    }
                } finally { draining = false; }
            };
            composer(box, { placeholder: how.home ? `Message ${agentName()}` : 'Say the next thing', onSend: async (v) => {
                if (!current()) return false;
                if (busy() || sending || draining || queue.length) {
                    const q = el('div', 'ovr-step is-you is-queued'); const b = el('div', 'ovr-bubble'); b.append(document.createTextNode(v.text)); q.append(b, el('small', 'ovr-queued', 'Queued: it reads this after the step it is on'));
                    { const fc = fileChips(v.files); if (fc) q.append(fc); }
                    thread.append(q); queue.push({ text: v.text, node: q, files: v.files });
                    requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
                    flushQueue();
                    return;
                }
                return sendNow(v.text, null, v.files);
            } });
            // 4.242.0: quiet steps in a row fold into one line ("Ran 6 steps · the last one") that opens to each step, the
            // plain words first and the command one tap deeper.
            const isToolRow = (x) => !!x && x.classList && x.classList.contains('is-row') && x.classList.contains('is-tool');
            const paintGroup = (g) => {
                if (!g) return;
                const rows = [...g.querySelectorAll(':scope > .ovr-tools-list > .ovr-step')];
                const running = rows.find((x) => x.classList.contains('is-running'));
                const failed = rows.filter((x) => x.classList.contains('is-failed')).length;
                const last = running || rows[rows.length - 1];
                const word = (x) => ((x && x.querySelector('.ovr-row-step > span')) || {}).textContent || '';
                g.classList.toggle('is-running', !!running);
                g.querySelector('.ovr-tools-n').textContent = running ? `Working, step ${rows.indexOf(running) + 1} of ${rows.length}` : `Ran ${rows.length} steps`;
                g.querySelector('.ovr-tools-last').textContent = [word(last), failed ? `${failed} did not work` : ''].filter(Boolean).join(' · ');
            };
            const groupWith = (n) => {
                const prev = n.previousElementSibling;
                if (!prev) return;
                if (prev.classList.contains('ovr-tools')) { prev.querySelector('.ovr-tools-list').append(n); paintGroup(prev); return; }
                if (!isToolRow(prev)) return;
                const g = el('details', 'ovr-step ovr-tools');
                const sm = el('summary', 'ovr-tools-h'); sm.append(svg('tool'), el('b', 'ovr-tools-n'), el('span', 'ovr-tools-last'), el('i', 'ovr-pulse'));
                const list = el('div', 'ovr-tools-list');
                g.append(sm, list);
                prev.replaceWith(g); list.append(prev, n);
                paintGroup(g);
            };
            const add = (s) => {
                if (!s || !Number.isInteger(s.seq)) return;
                // Your words came back as a step: the stand-in goes. Your agent's first words: the typing goes.
                if (s.kind === 'message' && (s.from === 'person') && how.said) { const said = thread.querySelector(':scope > .is-said'); if (said) said.remove(); }
                if (wait && !(s.kind === 'message' && s.from === 'person')) { wait.remove(); wait = null; }
                if (state.steps.has(s.seq) && lateChild(state.steps.get(s.seq).dataset, s)) return;
                deltas.delete(s.seq); // A stored step replaces every earlier delta for that sequence.
                if (state.steps.has(s.seq)) { const old = state.steps.get(s.seq); const n = stepNode(s); const g = old.closest('.ovr-tools'); old.replaceWith(n); state.steps.set(s.seq, n); paintGroup(g); return; }
                const wasNear = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 160;
                const none = thread.querySelector(':scope > .ovr-none'); if (none) none.remove();
                const n = stepNode(s);
                state.steps.set(s.seq, n);
                const after = [...state.steps.keys()].filter((k) => k > s.seq).sort((a, b) => a - b)[0];
                if (after !== undefined && state.steps.get(after).parentNode === thread) thread.insertBefore(n, state.steps.get(after));
                else { thread.append(n); if (isToolRow(n)) groupWith(n); }
                // Queued words stay last, under what the agent is doing.
                thread.querySelectorAll(':scope > .is-queued').forEach((q) => thread.append(q));
                if (wasNear) requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
            };
            try {
                const [r, page] = await Promise.all([api(`/${encodeURIComponent(ref)}`), api(`/${encodeURIComponent(ref)}/steps?limit=200`)]);
                if (gen !== state.gen) return;
                paintHead(r);
                (page.steps || []).forEach(add);
                flushQueue();
                requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
                if (!(page.steps || []).length && !how.said) thread.append(el('p', 'ovr-note ovr-none', 'Nothing here yet.'));
                if (wait) thread.append(wait);   // still writing: the dots stay last
            } catch (err) { if (gen !== state.gen) return; thread.append(empty('This run did not load', err.message)); return; }
            if (isEnd(state.run)) return;
            const last = Math.max(0, ...state.steps.keys());
            state.abort = new AbortController();
            let rereading = false;
            let ended = false;
            state.stopStream = follow({ url: `${base}/runs/${encodeURIComponent(ref)}/events`, headers: headers(), after: last, signal: state.abort.signal,
                onClose() {
                    // Stream closed without an end: re-read the run and its stored steps (the open() read
                    // above), replaying any tail the stream missed before the one terminal transition;
                    // finished runs take the end event's path, running ones leave the reconnect loop alone.
                    if (gen !== state.gen || rereading || ended) return;
                    rereading = true;
                    Promise.all([api(`/${encodeURIComponent(ref)}`), api(`/${encodeURIComponent(ref)}/steps?limit=200`)]).then(([r, page]) => {
                        rereading = false;
                        if (gen !== state.gen || ended || !r || !isEnd(r)) return;
                        ended = true;
                        (page.steps || []).forEach(add);
                        flushDeltas(); paintHead(r); flushQueue();
                        const stop = state.stopStream; state.stopStream = null; if (stop) stop();
                    }).catch(() => { rereading = false; });
                },
                onEvent(event, d) {
                    if (gen !== state.gen) return 'end';
                    if (event === 'step' && d && d.step) add(d.step);
                    else if (event === 'delta' && d && state.steps.has(d.seq) && typeof d.text === 'string' && d.text) {
                        if (!deltas.has(d.seq)) deltas.set(d.seq, []);
                        deltas.get(d.seq).push(d.text);
                        if (deltaFrame === null) deltaFrame = requestAnimationFrame(flushDeltas);
                    }
                    else if (event === 'run' && d && d.run) { if (isEnd(d.run)) flushDeltas(); paintHead(d.run); flushQueue(); }
                    else if (event === 'end') { if (ended) return 'end'; ended = true; flushDeltas(); if (state.run) paintHead({ ...state.run, status: (d && d.status) || 'done' }); flushQueue(); return 'end'; }
                    return null;
                } });
        }

        // A sub-agent's own steps (plan 126): structured sub_steps on a step's result or itself, one nested row
        // each with its title and state (Done., Failed., or no result recorded: never a success it did not report).
        function subStepsOf(value) {
            if (!value || typeof value !== 'object' || !Array.isArray(value.list)) return null;
            const list = value.list.slice(0, 12).filter((st) => st && typeof st === 'object' && typeof st.title === 'string' && st.title.trim()).map((st) => {
                const title = String(st.title).replace(/\s+/g, ' ').trim().slice(0, 160);
                const full = typeof st.full === 'string' && st.full.trim() ? String(st.full).replace(/\s+/g, ' ').trim().slice(0, 1200) : title;
                return { title, full, ok: st.ok === true ? true : st.ok === false ? false : null };
            });
            const more = Number.isInteger(value.more) && value.more > 0 ? value.more : 0;
            return list.length || more ? { list, more } : null;
        }
        function paintSubSteps(n, s) {
            const raw = s && (s.sub_steps || (s.result && typeof s.result === 'object' ? s.result.sub_steps : null));
            const sub = subStepsOf(raw);
            if (!sub) return;
            const box = el('div', 'ovr-substeps');
            box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Sub-agent steps');
            for (const st of sub.list) {
                const state = st.ok === true ? 'ok' : st.ok === false ? 'fail' : 'none';
                const word = st.ok === true ? 'Done.' : st.ok === false ? 'Failed.' : 'No result was recorded for this step.';
                const row = el('details', `ovr-step is-row is-substep is-${state}`);
                const sm = el('summary', 'ovr-row-step');
                sm.append(svg('child'), el('span', 'ovr-substep-t', st.title));
                row.appendChild(sm);
                const body = el('p', 'ovr-substep-body');
                body.append(el('b', '', word), document.createTextNode(` ${st.full}`));
                row.appendChild(body);
                box.appendChild(row);
            }
            if (sub.more) box.appendChild(el('p', 'ovr-substep-more', `And ${sub.more} more step${sub.more === 1 ? '' : 's'} by the sub-agent`));
            n.appendChild(box);
        }

        // agents.step@1 1.4.0 (plan 126, Q9): the child run's state under its row, from CHILD and never from TEXT: where it
        // is, what it does or waits for (an approval says to open it), its answer, and who ran it, its steps and spend.
        function paintChild(n, line, c) {
            n.classList.add(`is-child-${c.status}`);
            n.dataset.childRun = c.run_id; n.dataset.childEnd = c.ended ? c.status : '';
            line.append(el('i', `ovr-child-st is-${c.tone}`, c.word));
            const box = el('div', 'ovr-child');
            if (c.doing) box.append(el('p', 'ovr-child-doing', c.doing));
            if (c.wait) box.append(el('p', 'ovr-child-wait', c.wait));
            if (c.answer) box.append(el('p', 'ovr-child-answer', c.answer));
            if (c.meta) box.append(el('small', 'ovr-child-meta', c.meta));
            if (box.childNodes.length) n.append(box);
        }

        function stepNode(s) {
            const from = s.from || (s.kind === 'message' ? 'agent' : 'agent');
            if (s.kind === 'message' && from === 'person') {
                const n = el('div', 'ovr-step is-you'); const b = el('div', 'ovr-bubble'); b.append(words(s.text)); n.append(b);
                attachments(n, s); return n;
            }
            if (s.kind === 'message' || (s.kind !== 'tool' && s.kind !== 'think' && s.kind !== 'approval' && s.kind !== 'child' && s.kind !== 'file' && s.text)) {
                const n = el('div', `ovr-step is-agent${s.status === 'running' ? ' is-writing' : ''}`);
                if (s.author && s.author.name) n.append(el('small', 'ovr-author', s.author.name));
                n.append(words(s.text, s.sources));
                cardFor(n, s);
                if (Array.isArray(s.sources) && s.sources.length) {
                    const src = el('div', 'ovr-sources');
                    s.sources.slice(0, 12).forEach((x) => { const url = httpsUrl(x.url); if (!url) return; const a = el('a', 'ovr-source'); a.href = url; a.target = '_blank'; a.rel = 'nofollow noopener noreferrer'; a.append(el('i', '', String(x.n)), el('span', '', x.title || x.site || new URL(url).hostname)); src.append(a); });
                    n.append(src);
                }
                attachments(n, s); return n;
            }
            if (s.kind === 'think') {
                const d = el('details', 'ovr-step is-think'); const sm = el('summary'); sm.append(svg('think'), el('span', '', s.title || 'Thinking'));
                d.append(sm); if (s.text) d.append(words(s.text)); return d;
            }
            if (s.kind === 'approval') {
                const n = el('div', 'ovr-step is-approval'); const head = el('div', 'ovr-approval-h'); head.append(svg('check'), el('b', '', s.title || 'It asks before it goes on'));
                n.append(head); if (s.text) n.append(words(s.text));
                const r = s.result && typeof s.result === 'object' ? s.result : {};
                const opts = Array.isArray(r.options) ? r.options : [{ id: 'approve', label: 'Approve' }, { id: 'decline', label: 'Not now' }];
                const row = el('div', 'ovr-approval-acts');
                opts.slice(0, 4).forEach((op, i) => {
                    const b = el('button', i === 0 ? 'ovr-btn is-primary' : 'ovr-btn', op.label || op.id); b.type = 'button';
                    b.addEventListener('click', async () => {
                        [...row.children].forEach((x) => { x.disabled = true; });
                        try { await api(`/${encodeURIComponent(state.run.ref || state.run.id)}/approvals/${encodeURIComponent(r.approval || r.id || String(s.seq))}`, { method: 'POST', body: JSON.stringify({ answer: op.id }) }); row.replaceWith(el('p', 'ovr-note', `You answered: ${op.label || op.id}`)); }
                        catch (err) { [...row.children].forEach((x) => { x.disabled = false; }); n.append(el('p', 'ovr-note is-err', err.message)); }
                    });
                    row.append(b);
                });
                if (!r.answer) n.append(row); else n.append(el('p', 'ovr-note', `Answered: ${r.answer}`));
                return n;
            }
            // tool, child, file: one quiet row
            const kid = childOf(s);
            const st = kid ? (kid.live ? 'running' : kid.status) : s.status;
            const n = el(s.text && s.kind === 'tool' ? 'details' : 'div', `ovr-step is-row is-${s.kind}${st === 'running' ? ' is-running' : st === 'failed' ? ' is-failed' : ''}`);
            const line = el(s.text && s.kind === 'tool' ? 'summary' : 'div', 'ovr-row-step');
            const glyph = G[s.glyph] ? s.glyph : s.kind === 'child' ? 'child' : s.kind === 'file' ? 'file' : 'tool';
            line.append(svg(glyph), el('span', '', s.title || (kid && kid.title) || (s.tool_call && s.tool_call.name) || (s.kind === 'file' ? s.text : s.kind === 'child' ? 'A helper took part of the work' : 'A step')));
            if (kid ? kid.live : s.status === 'running') line.append(el('i', 'ovr-pulse'));
            if (!kid && s.status === 'failed') line.append(svg('x', 'ovr-fail'));
            n.append(line);
            if (s.text && s.kind === 'tool') n.append(words(s.text));
            if (kid) paintChild(n, line, kid);
            const to = (kid && kid.ref) || (s.kind === 'child' && s.child_run);
            if (to) {
                n.classList.add('is-link'); n.setAttribute('role', 'button'); n.tabIndex = 0;
                // A sub-agent's own steps inside the row (paintSubSteps) open in place: a tap or a key on one is not the row's.
                n.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('.ovr-substeps')) return; open(to); });
                n.addEventListener('keydown', (e) => { if (e.target !== n) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(to); } });
            }
            paintSubSteps(n, s);
            return n;
        }
        function cardFor(n, s) {
            if (!s.ui || !s.ui.type) return;
            const render = CARDS.get(s.ui.type); if (!render) return;
            try { const c = render(s.ui.data || {}, s, { open }); if (c) { c.classList && c.classList.add('ovr-card'); n.append(c); } } catch { /* the words above say it */ }
        }
        function attachments(n, s) {
            const list = Array.isArray(s.attachments) ? s.attachments : []; if (!list.length) return;
            const row = el('div', 'ovr-files');
            list.slice(0, 8).forEach((a) => {
                const url = httpsUrl(a.url);
                if (a.kind === 'image' && url) { const i = el('img', 'ovr-thumb'); i.src = url; i.alt = a.alt || ''; i.loading = 'lazy'; row.append(i); }
                else { const c = el('span', 'ovr-chip'); c.append(svg('file'), el('span', '', a.name || a.kind)); row.append(c); }
            });
            n.append(row);
        }

        /** Words in the list's box, unsent, with the focus there (a page's "Ask your agent"). */
        function prefill(text) {
            if (state.view !== 'list' || paneFor(state.filter)) list(paneFor(state.filter) ? 'all' : undefined);
            const put = (n = 0) => {
                const ta = box.querySelector('.ovr-compose textarea');
                if (!ta) { if (n < 40) setTimeout(() => put(n + 1), 50); return; }
                ta.value = String(text || '').slice(0, 16000);
                ta.dispatchEvent(new Event('input', { bubbles: true }));
                try { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* */ }
            };
            put();
        }
        /** A new conversation with your agent before anything is said (4.250.0, the page's right side): its face and
         *  name, what it does, the starters, and the box. */
        function blank() {
            clearStream(); dropTop(); dropPane();
            state.gen++; state.view = 'blank'; state.run = null; state.steps = new Map();
            place({ blank: true });
            box.textContent = ''; box.className = 'ovr is-blank';
            const hello = el('div', 'ovr-blank');
            // 4.257.0: a host may say what a new run here is (ov-harness.js: a coding task on a project): its own title,
            // line, icon and placeholder in place of the agent's.
            const own = !!(o.blankTitle || o.blankIcon);
            const faceSlot = el('span', 'ovr-blank-face');
            if (o.blankIcon && G[o.blankIcon]) { const t = el('span', 'ovr-blank-icon'); t.append(svg(o.blankIcon)); faceSlot.append(t); } else faceSlot.append(agentFace('xl'));
            const name = el('b', 'ovr-blank-n', o.blankTitle ? String(o.blankTitle).slice(0, 80) : agentName());
            hello.append(faceSlot, name, el('p', 'ovr-blank-s', o.blankLine ? String(o.blankLine).slice(0, 300) : 'Ask anything. It answers, searches the web and OpenVibe, makes things, and hands bigger work to the right place: code to Codes, tasks to your agents.'));
            box.append(hello);
            if (Array.isArray(o.starters) && o.starters.length) {
                const st = el('div', 'ovr-starters'); st.setAttribute('role', 'group'); st.setAttribute('aria-label', 'Things to ask');
                o.starters.slice(0, 8).forEach((x) => {
                    const [ic, words] = Array.isArray(x) ? x : ['spark', String(x)];
                    const b = el('button', 'ovr-starter'); b.type = 'button'; b.append(svg(G[ic] ? ic : 'spark'), el('span', '', words));
                    b.addEventListener('click', () => { b.disabled = true; start(words); });
                    st.append(b);
                });
                box.append(st);
            }
            composer(box, { placeholder: o.placeholder || `Message ${agentName()}`, onSend: (v) => start(v.text, v.files, v.run) });
            if (o.agent && !own) loadAgent().then(() => { if (state.view !== 'blank' || !faceSlot.isConnected) return; faceSlot.textContent = ''; faceSlot.append(agentFace('xl')); name.textContent = agentName(); });
        }
        const view = { list, open, start, blank, prefill, destroy() { clearStream(); dropTop(); dropPane(); state.gen++; host.textContent = ''; }, get state() { return { view: state.view, run: state.run, filter: state.filter }; } };
        if (o.open) open(o.open); else if (o.blank) blank(); else list();
        return view;
    }

    let styled = false;
    function styles() { cssLink('ovr-styles', 'ov-run.css', CSS_REV['ov-run.css']); }

    /**
     * 4.250.0, the page (plan §AB.8/47; the owner: "the same conversation system everywhere … capable of everything"):
     * openvibe.chat/vibe, Codes' start page and Actor's console draw the menu's messenger full-page. A computer: your
     * agents and conversations on the left, the open conversation on the right. A phone: one at a time, Back between.
     *   const page = OpenVibeRun.page(host, { ...the mount options, open?: ref });   page.list, page.main, page.destroy()
     * The host gives `host` its height (the page under the navbar); the two sides scroll on their own.
     */
    function page(host, o = {}) {
        styles();
        host.textContent = '';
        const wrap = el('div', 'ovr-page');
        const left = el('div', 'ovr-page-list'), right = el('div', 'ovr-page-main');
        wrap.append(left, right); host.append(wrap);
        let main = null, list = null, openRef = '';
        const mark = (ref) => { openRef = String(ref || ''); left.querySelectorAll('.ovr-row').forEach((r) => r.classList.toggle('is-open', !!openRef && r.dataset.ref === openRef)); };
        const show = (on) => wrap.classList.toggle('is-open', !!on);
        const placed = (p) => {
            // 4.449.0: whether the right is a new conversation, which has its own box (the list's steps aside, below).
            if (p && (p.ref || p.blank)) wrap.classList.toggle('has-blank', !!p.blank);
            if (p && p.ref) { mark(p.ref); if (list && list.state.view === 'list' && !left.querySelector(`.ovr-row[data-ref="${CSS.escape(String(p.ref))}"]`)) list.list(undefined, { stay: true, history: true }); }
            if (p && p.blank) mark('');
            try { if (typeof o.onPlace === 'function') o.onPlace(p); } catch { /* the host's */ }
        };
        main = mount(right, { ...o, open: o.open || null, blank: !o.open, onBack: () => { show(false); mark(''); }, onPlace: placed });
        list = mount(left, { ...o, open: null,
            onOpen: (ref, r) => { main.open(ref, r); show(true); mark(ref); },
            onStart: (text, files) => { main.start(text, files); show(true); } });
        // The list repaints its rows on its own (a filter, a refresh): the open one stays marked.
        if (typeof MutationObserver === 'function') new MutationObserver(() => mark(openRef)).observe(left, { childList: true, subtree: true });
        if (o.open) show(true);
        const newer = () => { main.blank(); show(true); };
        return { list, main, blank: newer, destroy() { try { list.destroy(); } catch { /* */ } try { main.destroy(); } catch { /* */ } host.textContent = ''; } };
    }
    // 4.265.0: ov-session.js reads the same cards (a site's own, registered here, show in a session too).
    root.OpenVibeRun = { mount, page, card, cardFor: (type) => CARDS.get(type) || null, version: 1 };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.OpenVibeRun;
})(typeof window !== 'undefined' ? window : globalThis);
