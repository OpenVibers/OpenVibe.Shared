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
    function follow({ url, headers, after, onEvent, signal }) {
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
            const r = await fetch(url, { headers: { ...headers, Accept: 'text/event-stream', 'Last-Event-ID': last }, signal, credentials: 'omit' });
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
                    try { const how = await once(); failures = 0; if (how === 'end') return; }
                    catch { if (stopped || (signal && signal.aborted)) return; failures++; }
                    if (stopped || (signal && signal.aborted)) return;
                    await new Promise((resolve) => { wake = resolve; timer = setTimeout(resolve, Math.min(30000, 800 * 2 ** Math.min(failures, 5))); });
                    wake = null; timer = null;
                }
            } finally { stop(); if (signal) signal.removeEventListener('abort', stop); }
        })();
        return stop;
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
            const r = await fetch(`${base}/runs${path}`, { ...init, credentials: 'omit', headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...headers(), ...(init.headers || {}) } });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) { const e = new Error(j.error || `The runs did not answer (${r.status})`); e.status = r.status; e.code = j.code; throw e; }
            return j;
        };
        const box = el('div', 'ovr');
        host.textContent = ''; host.append(box);
        /** 4.250.0: the files picked in the box, stored as the person (Frame POST /runs/files → Chat → Media), as ai.file@1
         *  references for `attachments`. At most 10, 10 MB each; a refusal says why in plain words. */
        async function uploadFiles(files) {
            const out = [];
            for (const f of (Array.isArray(files) ? files : []).slice(0, 10)) {
                if (!f || typeof f.size !== 'number') continue;
                if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name || 'That file'} is over 10 MB`);
                const r = await fetch(`${base}/runs/files`, { method: 'POST', credentials: 'omit', body: f,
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
                const r = await fetch(`${actionsBase}/api/v1/me/actions`, { headers: { Accept: 'application/json', ...headers() }, credentials: 'omit' });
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
        const state = { view: 'list', filter: FILTER_IDS.includes(o.filter) ? o.filter : 'all', runs: [], run: null, steps: new Map(), stopStream: null, abort: null, gen: 0 };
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
            try { const r = await fetch(`${base}/actor`, { credentials: 'omit', headers: { Accept: 'application/json', ...headers() } }); agent = r.ok ? await r.json() : null; }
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
                    try { const r = await fetch(`${base}/actor/${paused ? 'resume' : 'pause'}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' }); if (r.ok) { agentAt = 0; await loadAgent(); } }
                    catch { /* the row stays as it was */ }
                    if (slot.isConnected) paintAgent(slot);
                });
                card.append(go);
            }
            slot.append(card);
        }

        function clearStream() { if (state.stopStream) state.stopStream(); state.stopStream = null; if (state.abort) state.abort.abort(); state.abort = null; }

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
            try { const attachments = files && files.length ? await uploadFiles(files) : []; run = await api('', { method: 'POST', headers: { 'Idempotency-Key': `ovr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }, body: JSON.stringify({ ...(o.start || {}), ...how, ...(attachments.length ? { attachments } : {}), text: words }) }); }
            catch (err) {
                // It did not start: back to the list, the words back in the box, and why, in plain words.
                if (gen0 !== state.gen) return null;
                await list();
                const foot = box.querySelector('.ovr-list-note'); if (foot) foot.prepend(el('p', 'ovr-note is-err', err.status === 401 ? 'Sign in to talk to your agent.' : (err && err.message) || 'That did not start. Try again.'));
                const ta = box.querySelector('.ovr-compose textarea'); if (ta && !ta.value) { ta.value = words; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); }
                return null;
            }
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
                    const r = await fetch(`${base}/actor`, { method: 'PATCH', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify({ name: nameIn.value.trim().slice(0, 80), ...(touched || !wornUrl() ? { avatar: { blob: { hue: pick.hue, shape: pick.shape } } } : {}) }) });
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
                    try { await fetch(`${base}/actor/${paused ? 'resume' : 'pause'}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' }); agentAt = 0; await loadAgent(); }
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
                    const r = await fetch(`${base}/actor/agents`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify({ name: nm, instructions }) });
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
                    const r = await fetch(`${base}/actor/face`, { method: 'POST', credentials: 'omit', headers: json(), body: JSON.stringify({ face: id }) });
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
                    const r = await fetch(`${base}/actor/pictures/generate`, { method: 'POST', credentials: 'omit', headers: json(),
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
            fetch(`${base}/actor/pictures`, { credentials: 'omit', headers: { Accept: 'application/json', ...headers() } })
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
                            const res = await fetch(`${actionsBase}/api/v1/me/actions/${encodeURIComponent(it.service)}/${encodeURIComponent(it.id)}/${id}`, { method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers() }, body: '{}' });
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
            const sendNow = async (text, node, files) => {
                const attachments = files && files.length ? await uploadFiles(files) : [];
                const step = await api(`/${encodeURIComponent(ref)}/messages`, { method: 'POST', body: JSON.stringify({ text, ...(attachments.length ? { attachments } : {}) }) });
                if (node) node.remove();
                add(step);
                // The step comes back as words; the files the person picked show under them.
                const fc = fileChips(files);
                if (fc) { const mine = [...thread.querySelectorAll('.ovr-step.is-you')].pop(); if (mine) mine.append(fc); }
            };
            const flushQueue = () => {
                if (!queue.length || !state.run || ['running', 'planning'].includes(state.run.status)) return;
                const next = queue.shift();
                sendNow(next.text, next.node, next.files).catch((err) => { next.node.classList.add('is-failed'); next.node.querySelector('.ovr-queued').textContent = (err && err.message) || 'That did not send'; });
            };
            composer(box, { placeholder: how.home ? `Message ${agentName()}` : 'Say the next thing', onSend: async (v) => {
                if (state.run && ['running', 'planning'].includes(state.run.status)) {
                    const q = el('div', 'ovr-step is-you is-queued'); const b = el('div', 'ovr-bubble'); b.append(document.createTextNode(v.text)); q.append(b, el('small', 'ovr-queued', 'Queued: it reads this after the step it is on'));
                    { const fc = fileChips(v.files); if (fc) q.append(fc); }
                    thread.append(q); queue.push({ text: v.text, node: q, files: v.files });
                    requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
                    return;
                }
                await sendNow(v.text, null, v.files);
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
                requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
                if (!(page.steps || []).length && !how.said) thread.append(el('p', 'ovr-note ovr-none', 'Nothing here yet.'));
                if (wait) thread.append(wait);   // still writing: the dots stay last
            } catch (err) { if (gen !== state.gen) return; thread.append(empty('This run did not load', err.message)); return; }
            if (isEnd(state.run)) return;
            const last = Math.max(0, ...state.steps.keys());
            state.abort = new AbortController();
            state.stopStream = follow({ url: `${base}/runs/${encodeURIComponent(ref)}/events`, headers: headers(), after: last, signal: state.abort.signal,
                onEvent(event, d) {
                    if (gen !== state.gen) return 'end';
                    if (event === 'step' && d && d.step) add(d.step);
                    else if (event === 'delta' && d && state.steps.has(d.seq)) { const w = state.steps.get(d.seq).querySelector('.ovr-words'); if (w) w.append(document.createTextNode(String(d.text || ''))); }
                    else if (event === 'run' && d && d.run) { paintHead(d.run); flushQueue(); }
                    else if (event === 'end') { if (state.run) paintHead({ ...state.run, status: (d && d.status) || 'done' }); flushQueue(); return 'end'; }
                    return null;
                } });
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
            const n = el(s.text && s.kind === 'tool' ? 'details' : 'div', `ovr-step is-row is-${s.kind}${s.status === 'running' ? ' is-running' : s.status === 'failed' ? ' is-failed' : ''}`);
            const line = el(s.text && s.kind === 'tool' ? 'summary' : 'div', 'ovr-row-step');
            const glyph = G[s.glyph] ? s.glyph : s.kind === 'child' ? 'child' : s.kind === 'file' ? 'file' : 'tool';
            line.append(svg(glyph), el('span', '', s.title || (s.tool_call && s.tool_call.name) || (s.kind === 'file' ? s.text : s.kind === 'child' ? 'A helper took part of the work' : 'A step')));
            if (s.status === 'running') line.append(el('i', 'ovr-pulse'));
            if (s.status === 'failed') line.append(svg('x', 'ovr-fail'));
            n.append(line);
            if (s.text && s.kind === 'tool') n.append(words(s.text));
            if (s.kind === 'child' && s.child_run) { n.classList.add('is-link'); n.addEventListener('click', () => open(s.child_run)); }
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
    function styles() {
        if (styled || document.getElementById('ovr-styles')) { styled = true; return; }
        styled = true;
        const st = document.createElement('style'); st.id = 'ovr-styles';
        st.textContent = `
.ovr-files { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: 6px; max-width: min(100%, 420px); }
.ovr-file { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 32px; padding: 4px 10px; border-radius: 10px; font-size: 13px; color: var(--text-secondary, #96a7c2); background: var(--bg-tertiary, rgba(255,255,255,.06)); }
.ovr-file > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovr-file.is-pic { padding: 0; overflow: hidden; background: none; }
.ovr-file.is-pic img { display: block; max-width: 220px; max-height: 180px; border-radius: 12px; object-fit: cover; }
.ovr-page { display: grid; grid-template-columns: minmax(280px, 360px) minmax(0, 1fr); height: 100%; min-height: 0; }
.ovr-page-list { min-height: 0; overflow: hidden; display: flex; flex-direction: column; border-right: 1px solid var(--border, rgba(255,255,255,.08)); padding: 10px 10px 0; }
.ovr-page-main { min-height: 0; overflow: hidden; display: flex; flex-direction: column; padding: 10px clamp(10px, 3vw, 28px) 0; }
.ovr-page-main > .ovr { max-width: 860px; width: 100%; margin-inline: auto; }
.ovr-page .ovr .ovr-rows .ovr-row.is-open { background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); box-shadow: inset 3px 0 0 var(--accent, #3b82f6); }
@media (min-width: 900px) { .ovr-page-main .ovr-thead > .ovr-ib:first-child { display: none; } }
/* 4.449.0 (Codex's UI notes #1451/#1460, Chat's Vibe at 2024 px: two boxes, the list's and the new conversation's): on
   a computer a new conversation on the right has its own box, so the list's steps aside while it shows; with a
   conversation open on the right, the list's box is the one that starts a new one. */
@media (min-width: 900px) { .ovr-page.has-blank .ovr-page-list .ovr.is-list > .ovr-compose, .ovr-page.has-blank .ovr-page-list .ovr.is-list > .ovr-starters { display: none; } }
@media (max-width: 899px) {
  .ovr-page { grid-template-columns: minmax(0, 1fr); }
  .ovr-page-list { border-right: 0; }
  .ovr-page-main { display: none; }
  .ovr-page.is-open .ovr-page-list { display: none; }
  .ovr-page.is-open .ovr-page-main { display: flex; }
}
.ovr.is-blank { justify-content: flex-end; }
.ovr-blank { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 24px 12px; }
.ovr-blank-n { font-size: 22px; font-weight: 800; letter-spacing: -.01em; }
.ovr-blank-s { margin: 0; max-width: 46ch; color: var(--text-secondary, #96a7c2); font-size: 14.5px; line-height: 1.5; }
.ovr-blank-face { display: grid; place-items: center; margin-bottom: 4px; }
.ovr-blank-icon { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 20px; background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); color: var(--accent-light, #93c5fd); }
.ovr .ovr-blank-icon svg { width: 30px; height: 30px; }
.ovr { --ovr-gap: 12px; display: flex; flex-direction: column; min-height: 0; height: 100%; font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: var(--text-primary, #e6edf7); }
.ovr svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.ovr-head { padding: 4px 4px 8px; }
.ovr-filters { display: flex; gap: 6px; overflow-x: auto; overflow-y: hidden; padding: 2px 2px 4px; scrollbar-width: none; }
.ovr-filters::-webkit-scrollbar { display: none; }
.ovr-filter { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 42px; border-radius: 12px; cursor: pointer; font-family: 'OV Brand', Nunito, Inter, sans-serif; font-weight: 800; font-size: 14px; color: var(--text-secondary, #a8b3c4); transition: background-color .18s, color .18s; }
.ovr-filter[aria-selected="true"] { color: var(--text-primary, #e6edf7); background: var(--bg-secondary, #121826); box-shadow: 0 1px 2px rgba(0,0,0,.3), inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 35%, transparent); }
.ovr-filter[aria-selected="true"] svg { color: var(--accent-light, var(--accent, #60a5fa)); }
.ovr-filter:focus-visible, .ovr-row:focus-visible, .ovr-ib:focus-visible, .ovr-btn:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (max-width: 380px) { .ovr-filter { font-size: 13px; gap: 5px; } .ovr-filter svg { width: 16px; height: 16px; } }
.ovr-rows { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: grid; align-content: start; gap: 6px; margin: 0; padding: 2px 4px 10px; list-style: none; }
.ovr-rows > li { display: grid; min-width: 0; }
.ovr-rows > li.has-acts { border-radius: 16px; background: color-mix(in srgb, #f59e0b 7%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, #f59e0b 50%, transparent); }
.ovr-rows > li.has-acts > .ovr-row { background: transparent; box-shadow: none; }
.ovr-row-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 12px 12px 72px; }
.ovr-row-acts .ovr-btn { min-height: 38px; font-size: 13.5px; }
.ovr-row-acts .ovr-note { margin: 0; }
@media (max-width: 380px) { .ovr-row-acts { padding-left: 12px; } }
.ovr-rows:empty { display: none; } .ovr-list-note:empty { display: none; } .ovr-list-note { padding: 0 4px; }
.ovr.is-list > .ovr-compose, .ovr.is-list > .ovr-starters:not([hidden]) { margin-top: auto; }
.ovr.is-list > .ovr-starters:not([hidden]) + .ovr-compose { margin-top: 0; }
/* On a wide screen the list, the thread and the box keep a reading column. */
.ovr-head, .ovr-top, .ovr-rows, .ovr-list-note, .ovr-starters, .ovr-compose, .ovr-thead { width: 100%; max-width: 780px; margin-inline: auto; box-sizing: border-box; }
.ovr-thread { padding-inline: max(4px, calc((100% - 772px) / 2)); }
.ovr-row { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; min-height: 72px; padding: 10px 12px; border-radius: 16px; cursor: pointer; background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.07)); transition: background-color .15s, transform .15s; animation: ovr-rise .3s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i, 0) * 18ms); }
.ovr-row.is-needs { box-shadow: inset 0 0 0 1px color-mix(in srgb, #f59e0b 50%, transparent); background: color-mix(in srgb, #f59e0b 7%, transparent); }
.ovr-row:active { transform: scale(.985); }
@media (hover: hover) and (pointer: fine) { .ovr-row:hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 8%, transparent); } }
.ovr-row.is-ghost { min-height: 72px; animation: ovr-shimmer 1.4s ease-in-out infinite; cursor: default; }
.ovr-row-t { flex: 1; min-width: 0; display: grid; gap: 3px; }
.ovr-row-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ovr-row-top b { flex: 1; min-width: 0; font-family: 'OV Brand', Nunito, Inter, sans-serif; font-size: 15px; font-weight: 800; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.ovr-row-top time { flex: none; font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovr-row-line { font-size: 13.5px; color: var(--text-secondary, #a8b3c4); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; line-height: 1.35; }
.ovr-row-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovr-row-meta svg { width: 14px; height: 14px; }
.ovr-pill { font-style: normal; font-size: 12px; font-weight: 750; padding: 1px 8px; border-radius: 999px; margin-left: auto; }
.ovr-pill.is-needs { color: var(--warning-text, #fbbf24); background: color-mix(in srgb, #f59e0b 16%, transparent); }
.ovr-pill.is-working { color: var(--accent-light, #60a5fa); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); }
.ovr-pill.is-failed { color: var(--danger-text, #f87171); background: color-mix(in srgb, #ef4444 14%, transparent); }
.ovr-face { position: relative; flex: none; display: grid; place-items: center; border-radius: 30%; color: hsl(var(--ovr-h, 215) 92% 84%); background: linear-gradient(150deg, hsl(var(--ovr-h, 215) 72% 58% / .4), hsl(var(--ovr-h, 215) 70% 38% / .22)); box-shadow: inset 0 0 0 1px hsl(var(--ovr-h, 215) 70% 64% / .3); }
:root[data-theme-mode="light"] .ovr-face { color: hsl(var(--ovr-h, 215) 70% 30%); }
@media (prefers-color-scheme: light) { :root:not([data-theme-mode="dark"]) .ovr-face { color: hsl(var(--ovr-h, 215) 70% 30%); } }
.ovr-face.is-m { width: 48px; height: 48px; } .ovr-face.is-m > svg { width: 26px; height: 26px; }
/* 4.238.0 (the owner, 11-13: "waste of space … only a tiny bit of space between"): the list is tight, its rows one
   line of title and time, one of what came back, their face a size down. */
.ovr-rows { gap: 4px; padding: 0 2px 8px; }
.ovr-row { min-height: 60px; gap: 10px; padding: 8px 10px; border-radius: 14px; }
.ovr-row-t { gap: 1px; }
.ovr-row-line { -webkit-line-clamp: 1; }
.ovr-rows .ovr-face.is-m { width: 40px; height: 40px; border-radius: 12px; } .ovr-rows .ovr-face.is-m > svg { width: 22px; height: 22px; }
.ovr-row-acts { padding-left: 60px; }
.ovr-face.is-s { width: 38px; height: 38px; } .ovr-face.is-s > svg { width: 21px; height: 21px; }
.ovr-face img { width: 100%; height: 100%; border-radius: inherit; object-fit: cover; }
.ovr-face.is-needs { box-shadow: 0 0 0 2px #f59e0b; }
/* 4.249.0, the messenger of agents: a row of faces, blobs with eyes, a card for your agent, rows like messages. */
.ovr-people { display: flex; gap: 14px; overflow-x: auto; overflow-y: hidden; padding: 8px 4px 10px; margin: 0; scrollbar-width: none; }
.ovr-people::-webkit-scrollbar { display: none; }
.ovr-person { all: unset; box-sizing: border-box; flex: none; display: grid; justify-items: center; gap: 6px; width: 66px; cursor: pointer; text-decoration: none; color: inherit; -webkit-tap-highlight-color: transparent; }
.ovr-person .ovr-face { transition: transform .22s cubic-bezier(.34, 1.56, .64, 1), box-shadow .2s ease; }
.ovr-person:hover .ovr-face, .ovr-person:focus-visible .ovr-face { transform: translateY(-2px) scale(1.04); }
.ovr-person:active .ovr-face { transform: scale(.94); }
.ovr-person:focus-visible { outline: none; }
.ovr-person:focus-visible .ovr-face { box-shadow: 0 0 0 3px var(--accent, #3b82f6); }
.ovr-person.is-on .ovr-face { box-shadow: 0 0 0 2.5px var(--bg-card, #131c2e), 0 0 0 4.5px var(--accent, #3b82f6); }
.ovr-person-n { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; color: var(--text-secondary, #96a7c2); }
.ovr-face.is-l { width: 56px; height: 56px; } .ovr-face.is-l > svg { width: 26px; height: 26px; }
.ovr-face.is-xl { width: 88px; height: 88px; }
.ovr-face-new { border: 1.5px dashed color-mix(in srgb, var(--text-secondary, #96a7c2) 55%, transparent); background: transparent !important; color: var(--text-secondary, #96a7c2) !important; }
/* Messenger rows: lines, not boxes. */
.ovr.is-agent .ovr-rows .ovr-row:not(.is-needs) { border-color: transparent; background: transparent; box-shadow: none; }
.ovr.is-agent .ovr-rows .ovr-row:not(.is-needs):hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
html[data-ov-motion="off"] .ovr-person .ovr-face { animation: none; transition: none; }
.ovr-sheet { position: absolute; inset: 0; z-index: 6; display: grid; align-content: start; justify-items: center; gap: 14px; padding: 28px 18px 18px; background: var(--bg-card, #131c2e); animation: ovr-sheet-in .24s cubic-bezier(.2, .8, .2, 1); overflow-y: auto; }
@keyframes ovr-sheet-in { from { opacity: 0; transform: translateY(10px); } }
.ovr-sheet > .ovr-sheet-x { position: absolute; top: 10px; right: 10px; margin: 0; }
.ovr-sheet-top { display: grid; justify-items: center; gap: 6px; text-align: center; }
.ovr-sheet-n { font-size: 20px; }
/* 4.260.0, the card's editing: the name is a field, the face a shape and a hue, the links Actor's site. */
.ovr-sheet-name { all: unset; box-sizing: border-box; width: min(100%, 260px); padding: 6px 10px; border-radius: 10px; text-align: center; font-size: 21px; font-weight: 800; color: var(--text-primary, #e6edf7); border: 1px dashed transparent; }
.ovr-sheet-name:hover { border-color: color-mix(in srgb, var(--text-primary, #e6edf7) 22%, transparent); }
.ovr-sheet-name:focus { border-style: solid; border-color: var(--accent, #3b82f6); background: color-mix(in srgb, var(--text-primary, #e6edf7) 5%, transparent); }
.ovr-sheet-face { display: grid; place-items: center; }
.ovr-sheet-sec { display: grid; gap: 8px; justify-items: center; width: min(100%, 340px); padding: 12px; border-radius: 16px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); }
.ovr-sheet-h { justify-self: start; font-size: 12px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted, #7f8ea3); }
.ovr-pick { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.ovr-pick-shape, .ovr-pick-hue { all: unset; box-sizing: border-box; cursor: pointer; display: grid; place-items: center; border-radius: 14px; -webkit-tap-highlight-color: transparent; }
.ovr-pick-shape { width: 48px; height: 48px; }
.ovr-pick-shape[aria-checked="true"] { box-shadow: 0 0 0 2px var(--accent, #3b82f6); }
.ovr-pick-hue { width: 30px; height: 30px; border-radius: 50%; background: linear-gradient(150deg, hsl(var(--ovr-h) 85% 66%), hsl(var(--ovr-h) 75% 46%)); }
.ovr-pick-hue[aria-checked="true"] { box-shadow: 0 0 0 2px var(--bg-card, #131c2e), 0 0 0 4px var(--text-primary, #e6edf7); }
.ovr-pick-shape:focus-visible, .ovr-pick-hue:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovr-sheet-btn.is-save { background: var(--accent-strong, var(--accent, #3b82f6)); color: var(--on-accent-strong, #fff); }
.ovr-sheet-note { margin: 0; min-height: 1em; font-size: 13px; color: var(--text-secondary, #96a7c2); }
.ovr-pic-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.ovr-pic { all: unset; box-sizing: border-box; cursor: pointer; width: 56px; height: 56px; border-radius: 16px; overflow: hidden; -webkit-tap-highlight-color: transparent;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 12%, transparent);
  transition: transform .2s cubic-bezier(.2,.8,.2,1), box-shadow .2s ease; }
.ovr-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ovr-pic:active { transform: scale(calc(1 - .06 * var(--ov-move, 1))); }
.ovr-pic[aria-checked="true"] { box-shadow: 0 0 0 2px var(--bg-card, #131c2e), 0 0 0 4px var(--accent, #3b82f6); }
.ovr-pic:focus-visible, .ovr-draw-style:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovr-draw { display: grid; gap: 8px; width: 100%; }
.ovr-new-form { justify-items: stretch; }
.ovr-new-what { resize: vertical; min-height: 88px; line-height: 1.4; }
.ovr-draw-in { box-sizing: border-box; width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px; font: inherit; font-size: 15px; color: var(--text-primary, #e6edf7);
  background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); border: 1px solid color-mix(in srgb, var(--text-primary, #e6edf7) 12%, transparent); }
.ovr-draw-in:focus { outline: none; border-color: var(--accent, #3b82f6); }
.ovr-draw-styles { display: flex; flex-wrap: wrap; gap: 6px; }
.ovr-draw-style { all: unset; box-sizing: border-box; cursor: pointer; min-height: 32px; padding: 6px 12px; border-radius: 999px; font-size: 13px; font-weight: 650;
  color: var(--text-secondary, #96a7c2); background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
.ovr-draw-style[aria-checked="true"] { color: var(--accent, #3b82f6); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); }

html[data-ov-motion="off"] .ovr-pic { transition: none; }
.ovr-sheet-note:empty { display: none; }
.ovr-sheet-links { display: grid; gap: 4px; width: min(100%, 320px); }
.ovr-sheet-link { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px; border-radius: 12px; color: var(--text-secondary, #a8b3c4); text-decoration: none; font-size: 14px; font-weight: 650; }
.ovr-sheet-link > span { flex: 1; }
.ovr-sheet-link svg { width: 18px; height: 18px; }
.ovr-sheet-link:hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); color: var(--text-primary, #e6edf7); }
/* 4.260.0, the welcome: your agent's face, what it does, the starters as cards, Actor's site. */
.ovr-welcome { display: grid; justify-items: center; gap: 10px; padding: 18px 6px 10px; text-align: center; }
/* 4.261.0, the welcome reworked (the owner, 11-15: "redo rework", the things to ask "Animate"). */
.ovr-welcome-stage { position: relative; display: grid; place-items: center; width: 132px; height: 132px; margin-bottom: 2px; }
.ovr-welcome-stage > .ovr-face { position: relative; z-index: 1; animation: ovr-float 5.5s ease-in-out infinite; }
.ovr-welcome-halo { position: absolute; inset: 6px; border-radius: 50%; background: radial-gradient(closest-side, color-mix(in srgb, hsl(var(--ovr-h, 300) 85% 60%) 45%, transparent), transparent);
  filter: blur(6px); animation: ovr-halo 5.5s ease-in-out infinite; }
@keyframes ovr-float { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(calc(-7px * var(--ov-move, 1))) rotate(calc(-2deg * var(--ov-move, 1))); } }
@keyframes ovr-halo { 0%, 100% { opacity: .55; transform: scale(.92); } 50% { opacity: .95; transform: scale(1.06); } }
.ovr-welcome-n { animation: ovr-rise .5s cubic-bezier(.2, .8, .2, 1) both; }
.ovr-welcome-s { animation: ovr-rise .5s .06s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes ovr-rise { from { opacity: 0; transform: translateY(calc(10px * var(--ov-move, 1))); } }
.ovr-welcome-n { font-size: 19px; font-weight: 800; }
.ovr-welcome-s { margin: 0; max-width: 34ch; font-size: 14px; line-height: 1.5; color: var(--text-secondary, #96a7c2); }
.ovr-welcome-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr)); gap: 8px; width: 100%; margin-top: 4px; }
.ovr-welcome-card { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 10px 12px; border-radius: 14px; cursor: pointer; text-align: start; font-size: 13.5px; font-weight: 600; line-height: 1.3; color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--text-primary, #e6edf7) 5%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 8%, transparent); transition: background-color .15s, transform .12s; }
.ovr-welcome-card svg { flex: none; width: 20px; height: 20px; color: var(--accent-light, var(--accent, #60a5fa)); }
.ovr-welcome-card:hover { background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); }
.ovr-welcome-card:active { transform: scale(.98); }
.ovr-welcome-card:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovr-welcome-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 14px; margin-top: 2px; }
.ovr-welcome-a { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; font-size: 13px; font-weight: 650; color: var(--accent-light, var(--accent, #60a5fa)); text-decoration: none; }
.ovr-welcome-a svg { width: 15px; height: 15px; }
.ovr-welcome-a:hover span { text-decoration: underline; }
/* The things to ask, alive: each rises in turn, wears its own colour, and a light passes over them now and then. */
.ovr-welcome-cards { grid-template-columns: repeat(auto-fill, minmax(min(160px, 100%), 1fr)); gap: 10px; margin-top: 8px; }
.ovr-welcome-card { position: relative; overflow: hidden; min-height: 60px; padding: 12px 12px 12px 10px; border-radius: 16px; isolation: isolate;
  background: linear-gradient(135deg, color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 14%, var(--bg-secondary, #141a24)), color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 4%, var(--bg-secondary, #141a24)));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 22%, transparent);
  animation: ovr-card-in .55s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(.12s + var(--i, 0) * 70ms);
  transition: transform .18s cubic-bezier(.3, 1.4, .4, 1), box-shadow .2s; }
.ovr-welcome-card::after { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background: linear-gradient(105deg, transparent 35%, color-mix(in srgb, #fff 9%, transparent) 50%, transparent 65%); transform: translateX(-120%);
  animation: ovr-card-shine 7s ease-in-out infinite; animation-delay: calc(1.4s + var(--i, 0) * .35s); }
@keyframes ovr-card-in { from { opacity: 0; transform: translateY(calc(14px * var(--ov-move, 1))) scale(.97); } }
@keyframes ovr-card-shine { 0%, 72% { transform: translateX(-120%); } 88%, 100% { transform: translateX(120%); } }
.ovr-welcome-ic { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: 11px; color: hsl(var(--ovr-h, 215) 85% 72%);
  background: color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 20%, transparent); }
.ovr-welcome-ic svg { width: 18px; height: 18px; color: inherit; }
.ovr-welcome-w { flex: 1; min-width: 0; }
.ovr-welcome-go { display: grid; place-items: center; flex: none; width: 22px; height: 22px; opacity: 0; transform: translateX(calc(-6px * var(--ov-move, 1))); transition: opacity .18s, transform .22s cubic-bezier(.2, .8, .2, 1); color: hsl(var(--ovr-h, 215) 85% 72%); }
.ovr-welcome-go svg { width: 16px; height: 16px; }
.ovr-welcome-card:hover { transform: translateY(calc(-2px * var(--ov-move, 1))); box-shadow: inset 0 0 0 1px color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 45%, transparent), 0 10px 24px -14px hsl(var(--ovr-h, 215) 80% 40%); background: linear-gradient(135deg, color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 20%, var(--bg-secondary, #141a24)), color-mix(in srgb, hsl(var(--ovr-h, 215) 80% 60%) 6%, var(--bg-secondary, #141a24))); }
.ovr-welcome-card:hover .ovr-welcome-go, .ovr-welcome-card:focus-visible .ovr-welcome-go { opacity: 1; transform: none; }
.ovr-welcome-card:active { transform: scale(.97); }
.ovr-welcome-card[disabled] { opacity: .6; }
.ovr-welcome-links { gap: 8px; margin-top: 8px; }
.ovr-welcome-a { min-height: 44px; padding: 0 16px; border-radius: 999px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); color: var(--text-secondary, #96a7c2); font-weight: 650; }
.ovr-welcome-a:hover { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--text-primary, #e6edf7) 10%, transparent); }
.ovr-welcome-a:hover span { text-decoration: none; }
html[data-ov-motion=off] .ovr-welcome-stage > .ovr-face, html[data-ov-motion=off] .ovr-welcome-halo, html[data-ov-motion=off] .ovr-welcome-card, html[data-ov-motion=off] .ovr-welcome-card::after,
html[data-ov-motion=off] .ovr-welcome-n, html[data-ov-motion=off] .ovr-welcome-s { animation: none; }
/* 4.260.0: how many work now, as a badge on the face that runs them (was the "Run (3)" chip). */
.ovr-person .ovr-face { position: relative; }
.ovr-person-badge { position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 999px; display: grid; place-items: center; font-style: normal; font-size: 12px; font-weight: 800; color: #fff; background: var(--accent-strong, var(--accent, #3b82f6)); box-shadow: 0 0 0 2px var(--bg-card, #131c2e); }
/* 4.260.0 (the owner, 11-15: "fixed float"): the box floats over the end of the list, which scrolls under it. */
.ovr.is-list > .ovr-compose { position: sticky; bottom: 0; z-index: 5; padding-top: 10px; padding-bottom: max(6px, env(safe-area-inset-bottom, 0px)); background: linear-gradient(to bottom, transparent, var(--bg-card, var(--bg-secondary, #121826)) 14px); }
.ovr-sheet-s { font-size: 13.5px; color: var(--text-secondary, #96a7c2); }
.ovr-sheet-acts { display: grid; gap: 8px; width: min(100%, 320px); }
.ovr-sheet-btn { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 46px; border-radius: 14px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 8%, transparent); color: var(--text-primary, #e6edf7); font-weight: 650; cursor: pointer; text-decoration: none; transition: background-color .15s ease, transform .12s ease; }
.ovr-sheet-btn:hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 13%, transparent); }
.ovr-sheet-btn:active { transform: scale(.98); }
.ovr-sheet-btn svg { width: 18px; height: 18px; }
/* 4.287.0: a sheet's hidden parts stay hidden (the display above outranked the hidden attribute: Save showed with
   nothing to save, and a section still loading showed empty). */
.ovr-sheet-btn[hidden], .ovr-sheet-sec[hidden], .ovr-pic-row[hidden] { display: none; }
.ovr-sheet-btn.ovr-draw-go { justify-self: stretch; background: var(--accent-strong, var(--accent, #3b82f6)); color: var(--on-accent-strong, #fff); }
.ovr-sheet-btn.ovr-draw-go:hover { background: color-mix(in srgb, var(--accent-strong, var(--accent, #3b82f6)) 86%, #fff); }
.ovr-sheet-btn.ovr-draw-go:disabled { opacity: .7; cursor: progress; }
.ovr.is-list { position: relative; }
.ovr-face.is-working { animation: ovr-breathe 2.4s ease-in-out infinite; }
.ovr-doing { position: absolute; right: -4px; bottom: -4px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; color: #fff; background: linear-gradient(140deg, var(--accent, #3b82f6), color-mix(in srgb, var(--accent, #3b82f6) 45%, #a855f7)); box-shadow: 0 0 0 2px var(--bg-secondary, #121826); }
.ovr-doing svg { width: 12px; height: 12px; stroke-width: 2.3; }
.ovr-empty { display: flex; align-items: center; gap: 14px; margin: 6px 0; padding: 16px; border-radius: 16px; border: 1px dashed color-mix(in srgb, var(--text-muted, #93a0b4) 45%, transparent); }
.ovr-empty > svg { width: 24px; height: 24px; color: var(--accent-light, #60a5fa); }
.ovr-empty > div { display: grid; gap: 2px; } .ovr-empty b { font-size: 14.5px; } .ovr-empty span { font-size: 13px; color: var(--text-muted, #93a0b4); }
.ovr-note { margin: 6px 4px; font-size: 13px; color: var(--text-muted, #93a0b4); } .ovr-note.is-err { color: var(--danger-text, #f87171); }
.ovr-compose { flex: none; padding: 8px 4px 4px; }
.ovr-top { flex: none; }
.ovr-pane { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; } .ovr-pane[hidden] { display: none; }
.ovr.has-pane > .ovr-rows, .ovr.has-pane > .ovr-list-note, .ovr.has-pane > .ovr-compose { display: none; } .ovr-top[hidden], .ovr-starters[hidden] { display: none; } .ovr-top:empty { display: none; }
.ovr-starters { flex: none; display: flex; gap: 6px; overflow-x: auto; overflow-y: hidden; padding: 8px 4px 0; scroll-padding-inline: 4px 12%; scrollbar-width: none; -webkit-mask-image: linear-gradient(90deg, #000 92%, transparent); mask-image: linear-gradient(90deg, #000 92%, transparent); }
.ovr-starters::-webkit-scrollbar { display: none; }
.ovr-starter { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 13px 0 10px; border-radius: 999px; cursor: pointer; font-size: 13.5px; white-space: nowrap; color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.07)); transition: background-color .15s, color .15s; }
/* 4.377.0 (UI note #95, Chat /vibe at 390 px: the first suggestion filled the row and hid the rest): on a phone the starters wrap and their words wrap too, every one in view. */
@media (max-width: 560px) { .ovr-starters { flex-wrap: wrap; overflow: visible; -webkit-mask-image: none; mask-image: none; } .ovr-starter { white-space: normal; max-width: 100%; text-align: start; min-height: 40px; padding-block: 6px; } }
.ovr-starter svg { width: 16px; height: 16px; color: var(--accent-light, #60a5fa); }
.ovr-starter:disabled { opacity: .5; cursor: default; } .ovr-starter:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) { .ovr-starter:hover { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); } }
a.ovr-row { color: inherit; text-decoration: none; }
.ovr-plain { display: flex; align-items: flex-end; gap: 8px; padding: 8px; border-radius: 18px; border: 1px solid var(--border, rgba(148,163,184,.2)); background: var(--bg-primary, rgba(0,0,0,.2)); }
.ovr-plain textarea { flex: 1; min-height: 40px; max-height: 160px; resize: none; border: 0; outline: 0; background: transparent; color: inherit; font: inherit; font-size: 15px; }
.ovr-send { all: unset; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; color: #fff; background: var(--accent-strong, var(--accent, #2563eb)); }
.ovr-thead { flex: none; display: flex; align-items: center; gap: 10px; padding: 4px 4px 10px; border-bottom: 1px solid var(--border, rgba(255,255,255,.07)); }
.ovr-ib { all: unset; box-sizing: border-box; flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); transition: background-color .15s, transform .12s; }
.ovr-ib[hidden] { display: none; } .ovr-ib:active { transform: scale(.92); }
.ovr-ib.ovr-back { width: auto; display: inline-flex; align-items: center; gap: 2px; padding: 0 14px 0 6px; border-radius: 999px; font-size: 14px; font-weight: 750;
    color: var(--accent-light, var(--accent, #93c5fd)); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 28%, transparent); }
.ovr-ib.ovr-back svg { width: 22px; height: 22px; }
@media (hover: hover) { .ovr-ib.ovr-back:hover { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--accent, #3b82f6) 26%, transparent); } }
@media (hover: hover) { .ovr-ib:hover { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--text-primary, #e6edf7) 13%, transparent); } }
.ovr-who { flex: 1; min-width: 0; display: grid; gap: 1px; }
.ovr-who b { font-family: 'OV Brand', Nunito, Inter, sans-serif; font-size: 15.5px; font-weight: 800; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ovr-who small { font-size: 12.5px; color: var(--text-secondary, #a8b3c4); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ovr.is-needs .ovr-who small { color: var(--warning-text, #fbbf24); }
.ovr-thread { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 10px; padding: 12px 4px; }
.ovr-step { max-width: min(640px, 92%); animation: ovr-rise .26s cubic-bezier(.2,.8,.2,1) both; }
.ovr-step.is-you { align-self: flex-end; }
.ovr-bubble { padding: 9px 13px; border-radius: 18px 18px 6px 18px; color: var(--on-accent-strong, #fff); background: var(--accent-strong, var(--accent, #2563eb)); }
.ovr-bubble .ovr-a { color: inherit; text-decoration-color: color-mix(in srgb, currentColor 55%, transparent); text-underline-offset: 2px; }
.ovr-step.is-agent { align-self: flex-start; padding: 10px 14px; border-radius: 18px 18px 18px 6px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
.ovr-step.is-writing .ovr-words > :last-child::after { content: ''; display: inline-block; width: .5em; height: 1em; margin-left: 2px; vertical-align: -2px; border-radius: 2px; background: currentColor; opacity: .5; animation: ovr-caret 1s steps(2) infinite; }
.ovr-author { display: block; margin-bottom: 3px; font-size: 12px; font-weight: 750; color: var(--text-muted, #93a0b4); }
.ovr-words { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.ovr-words p { margin: 0; } .ovr-words p + p, .ovr-words p + ul, .ovr-words ul + p, .ovr-words ol + p, .ovr-words p + ol { margin-top: 8px; }
.ovr-words ul, .ovr-words ol { margin: 0; padding-left: 20px; } .ovr-words li + li { margin-top: 3px; }
.ovr-a { color: var(--accent-light, #60a5fa); text-decoration: underline; text-underline-offset: 2px; }
.ovr-ic { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .9em; padding: 1px 5px; border-radius: 6px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 9%, transparent); }
.ovr-cite { display: inline-grid; place-items: center; min-width: 18px; height: 18px; margin: 0 2px; padding: 0 4px; border-radius: 6px; font-size: 12px; font-weight: 800; text-decoration: none; vertical-align: 2px; color: var(--accent-light, #60a5fa); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); }
.ovr-code { margin: 8px 0 0; padding: 10px 12px; border-radius: 12px; overflow-x: auto; overflow-y: auto; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: color-mix(in srgb, #000 30%, transparent); }
.ovr-sources { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.ovr-source { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 4px 10px 4px 4px; border-radius: 999px; font-size: 12.5px; color: var(--text-secondary, #a8b3c4); text-decoration: none; background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
.ovr-source i { font-style: normal; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; font-size: 11px; font-weight: 800; color: var(--accent-light, #60a5fa); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); }
.ovr-source span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 220px; }
.ovr-card { margin-top: 10px; }
.ovr-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ovr-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px 5px 8px; border-radius: 999px; font-size: 13px; background: color-mix(in srgb, var(--accent, #3b82f6) 13%, transparent); }
.ovr-chip svg { width: 15px; height: 15px; color: var(--accent-light, #60a5fa); } .ovr-chip.is-undone { opacity: .5; text-decoration: line-through; }
.ovr-table-wrap { overflow-x: auto; overflow-y: auto; } .ovr-table { border-collapse: collapse; font-size: 13.5px; min-width: 100%; }
.ovr-table th, .ovr-table td { padding: 6px 10px; text-align: left; border-bottom: 1px solid var(--border, rgba(255,255,255,.08)); } .ovr-table th { font-weight: 750; color: var(--text-secondary, #a8b3c4); }
.ovr-linkcard { display: flex; gap: 10px; align-items: center; padding: 8px; border-radius: 14px; color: inherit; text-decoration: none; background: color-mix(in srgb, var(--text-primary, #e6edf7) 5%, transparent); }
.ovr-linkcard img { width: 64px; height: 48px; object-fit: cover; border-radius: 10px; } .ovr-linkcard-t { display: grid; min-width: 0; } .ovr-linkcard-t b { font-size: 14px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .ovr-linkcard-t small { font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovr-step.is-row, .ovr-step.is-think { align-self: flex-start; max-width: 100%; }
.ovr-row-step, .ovr-step.is-think > summary { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 2px 8px; border-radius: 10px; font-size: 13.5px; color: var(--text-secondary, #a8b3c4); cursor: default; list-style: none; }
.ovr-step.is-think > summary, details.ovr-step > .ovr-row-step { cursor: pointer; }
.ovr-step.is-think > summary::-webkit-details-marker, details.ovr-step > summary::-webkit-details-marker { display: none; }
.ovr-row-step svg, .ovr-step.is-think > summary svg { width: 16px; height: 16px; color: var(--text-muted, #93a0b4); }
.ovr-step.is-row.is-running .ovr-row-step { color: var(--text-primary, #e6edf7); }
.ovr-step.is-row.is-failed .ovr-row-step { color: var(--danger-text, #f87171); }
.ovr-step.is-row.is-link { cursor: pointer; }
.ovr-step.is-think .ovr-words, details.ovr-step.is-row .ovr-words { margin: 4px 0 2px 32px; font-size: 13.5px; color: var(--text-secondary, #a8b3c4); }
.ovr-pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--accent-light, #60a5fa); animation: ovr-pulse 1.2s ease-in-out infinite; }
.ovr-fail { width: 15px; height: 15px; color: var(--danger-text, #f87171); }
.ovr-step.is-approval { align-self: stretch; max-width: 100%; padding: 12px 14px; border-radius: 16px; background: color-mix(in srgb, #f59e0b 8%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, #f59e0b 40%, transparent); }
.ovr-approval-h { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; } .ovr-approval-h svg { color: var(--warning-text, #fbbf24); }
.ovr-approval-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.ovr-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 999px; cursor: pointer; font-weight: 750; font-size: 14px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 9%, transparent); }
.ovr-btn.is-primary { color: var(--on-accent-strong, #fff); background: var(--accent-strong, var(--accent, #2563eb)); } .ovr-btn:disabled { opacity: .5; cursor: default; }
.ovr-files { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; } .ovr-step.is-you .ovr-files { justify-content: flex-end; }
.ovr-thumb { width: 120px; height: 90px; object-fit: cover; border-radius: 12px; }
/* 4.240.0: one agent. The filters are chips over one list; your agent heads it; the thread opens at once. */
.ovr-filter { flex: none; min-height: 36px !important; padding: 0 13px 0 11px; border-radius: 999px !important; font-size: 13.5px !important; gap: 6px !important; border: 1px solid color-mix(in srgb, var(--text-primary, #e6edf7) 12%, transparent); background: transparent !important; box-shadow: none !important; transition: background-color .2s, color .2s, border-color .2s, transform .18s cubic-bezier(.3,1.4,.4,1); }
.ovr-filter svg { width: 16px !important; height: 16px !important; }
.ovr-filter[aria-selected="true"] { color: var(--accent-light, #93c5fd) !important; border-color: color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent); background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent) !important; }
.ovr-filter:active { transform: scale(.94); }
.ovr-agent-slot { flex: none; width: 100%; max-width: 780px; margin-inline: auto; box-sizing: border-box; }
/* 4.248.0: the filters, then your agent, fixed at the top of Vibe while the conversation scrolls under them. */
.ovr-home { position: sticky; top: 0; z-index: 4; flex: none; display: grid; gap: 6px; width: 100%; max-width: 780px; margin-inline: auto; padding: 2px 0 8px; box-sizing: border-box;
  background: linear-gradient(to bottom, var(--ovs-sheet-bg, var(--bg-primary, #0b1220)) 82%, transparent); }
.ovr-home .ovr-head { padding: 0 2px; }
.ovr-home .ovr-agent { padding: 6px 6px 6px 4px; border-radius: 18px; }
.ovr-home .ovr-agent-who { min-height: 46px; gap: 10px; }
.ovr-home .ovr-face.is-m { width: 40px; height: 40px; border-radius: 50%; }
.ovr-agent-hist.is-on { background: color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); color: var(--text-primary, #e6edf7); }
.ovr.is-home > .ovr-thread { padding-top: 4px; width: 100%; max-width: 780px; margin-inline: auto; box-sizing: border-box; }
.ovr-agent-slot[hidden] { display: none; }
.ovr-agent { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 6px; border-radius: 20px; background: linear-gradient(135deg, color-mix(in srgb, hsl(var(--ovr-ah, 220) 70% 55%) 14%, transparent), color-mix(in srgb, var(--text-primary, #e6edf7) 3%, transparent)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 9%, transparent); animation: ovr-rise .32s cubic-bezier(.2,.9,.3,1.1) both; }
.ovr-agent-who { all: unset; box-sizing: border-box; flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 2px 6px; border-radius: 14px; cursor: pointer; }
.ovr-agent-who:focus-visible, .ovr-agent-go:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovr-agent-t { min-width: 0; display: grid; gap: 2px; }
.ovr-agent-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ovr-agent-top b { font: 800 16px/1.2 'OV Brand', Nunito, Inter, sans-serif; color: var(--text-primary, #e6edf7); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovr-agent-tag { font-style: normal; font-size: 12px; font-weight: 650; color: var(--text-muted, #8b98ad); white-space: nowrap; }
.ovr-agent-line { font-size: 13px; color: var(--text-secondary, #a8b3c4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovr-agent.is-asks .ovr-agent-line { color: var(--warning-text, #fbbf24); }
.ovr-agent-go { all: unset; box-sizing: border-box; flex: none; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; cursor: pointer; color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); transition: transform .18s cubic-bezier(.3,1.4,.4,1), background-color .2s; }
.ovr-agent-go svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
.ovr-agent-go.is-main { color: var(--on-accent, #fff); background: var(--accent, #3b82f6); box-shadow: 0 6px 18px -6px color-mix(in srgb, var(--accent, #3b82f6) 70%, transparent); }
.ovr-agent-go:active { transform: scale(.9); }
.ovr-agent-go:disabled { opacity: .5; }
.ovr-face.ovr-me { position: relative; }
.ovr-face.ovr-me.is-working { animation: ovr-breathe 2.2s ease-in-out infinite; }
.ovr-typing { align-self: flex-start; display: inline-flex; gap: 5px; padding: 12px 14px; margin: 2px 0 6px; border-radius: 18px 18px 18px 6px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); animation: ovr-rise .25s ease both; }
.ovr-typing i { width: 7px; height: 7px; border-radius: 50%; background: var(--text-secondary, #a8b3c4); animation: ovr-dot 1.1s ease-in-out infinite; }
.ovr-typing i:nth-child(2) { animation-delay: .15s; } .ovr-typing i:nth-child(3) { animation-delay: .3s; }
@keyframes ovr-dot { 0%, 60%, 100% { transform: translateY(0); opacity: .45; } 30% { transform: translateY(-4px); opacity: 1; } }
.ovr.is-pending .ovr-step.is-you, .ovr-step.is-said { animation: ovr-send .32s cubic-bezier(.2,.9,.3,1.1) both; }
@keyframes ovr-send { from { opacity: 0; transform: translateY(18px) scale(.96); } }
.ovr-went { display: flex; align-items: center; gap: 8px; align-self: center; max-width: 92%; margin: 4px auto 8px; padding: 7px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 650; color: var(--accent-light, #93c5fd); background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); animation: ovr-rise .3s ease both; }
.ovr-went svg { flex: none; width: 15px; height: 15px; }
html[data-ov-motion=reduced] .ovr-typing i, html[data-ov-motion=reduced] .ovr-face.ovr-me.is-working { animation-duration: 3s; }
html[data-ov-motion=off] :is(.ovr-agent, .ovr-typing, .ovr-typing i, .ovr-went, .ovr-step.is-said, .ovr-face.ovr-me, .ovr-face.ovr-me::after) { animation: none !important; }
/* 4.242.0: quiet steps fold into one line; words said while it works wait as queued; what is working now, counted. */
.ovr-tools { align-self: stretch; max-width: 100%; border-radius: 14px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); }
.ovr-tools-h { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 12px; border-radius: 14px; cursor: pointer; list-style: none; font-size: 13.5px; color: var(--text-secondary, #a8b3c4); }
.ovr-tools-h::-webkit-details-marker { display: none; }
.ovr-tools-h > svg { flex: none; width: 16px; height: 16px; color: var(--text-muted, #93a0b4); }
.ovr-tools-n { flex: none; font-weight: 750; color: var(--text-primary, #e6edf7); }
.ovr-tools-last { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-muted, #93a0b4); }
.ovr-tools-h > .ovr-pulse { margin-left: auto; }
.ovr-tools:not(.is-running) .ovr-tools-h > .ovr-pulse { display: none; }
.ovr-tools-h::after { content: ""; flex: none; width: 8px; height: 8px; margin-left: auto; border-right: 2px solid currentColor; border-bottom: 2px solid currentColor; transform: rotate(45deg); opacity: .6; transition: transform .2s; }
.ovr-tools.is-running .ovr-tools-h::after { margin-left: 6px; }
.ovr-tools[open] > .ovr-tools-h::after { transform: rotate(225deg); }
.ovr-tools-list { display: grid; gap: 2px; padding: 0 6px 8px 22px; border-left: 2px solid color-mix(in srgb, var(--text-primary, #e6edf7) 10%, transparent); margin-left: 18px; animation: ovr-rise .2s ease both; }
.ovr-tools-h:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovr-step.is-queued { opacity: .75; }
.ovr-step.is-queued .ovr-bubble { border: 1px dashed color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent); background: transparent; }
.ovr-queued { display: block; margin-top: 4px; text-align: right; font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovr-step.is-queued.is-failed .ovr-queued { color: var(--danger-text, #f87171); }
.ovr-busy { display: inline-flex; align-items: center; gap: 8px; align-self: flex-start; width: auto; margin: 2px 0 0; padding: 4px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 700; color: var(--accent-light, #93c5fd); background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); }
@keyframes ovr-rise { from { opacity: 0; transform: translateY(6px); } }
@keyframes ovr-shimmer { 50% { opacity: .55; } }
@keyframes ovr-breathe { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); } }
@keyframes ovr-pulse { 50% { opacity: .35; transform: scale(.7); } }
@keyframes ovr-caret { 50% { opacity: 0; } }
html[data-ov-motion=reduced] .ovr-row, html[data-ov-motion=reduced] .ovr-step { animation-name: ovr-fade; animation-delay: 0s; }
@keyframes ovr-fade { from { opacity: 0; } }
html[data-ov-motion=reduced] .ovr-face.is-working { animation-duration: 5s; }
html[data-ov-motion=off] .ovr-row, html[data-ov-motion=off] .ovr-step, html[data-ov-motion=off] .ovr-face.is-working, html[data-ov-motion=off] .ovr-pulse, html[data-ov-motion=off] .ovr-row.is-ghost { animation: none; }
`;
        document.head.appendChild(st);
    }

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
