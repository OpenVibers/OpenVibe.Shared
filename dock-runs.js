/** The Dock's content-aware run list. All content comes from Network's action feed and Actor's skill catalogue. */
(function (root) {
    'use strict';
    const CSS_REV = { 'dock-runs.css': 'cd512d8b95b1' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockRuns) return;
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; };
    const ago = (at) => { const n = Date.parse(at || ''); if (!Number.isFinite(n)) return ''; const m = Math.max(0, Math.round((Date.now() - n) / 60000)); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };
    const until = (at) => { const m = Math.max(0, Math.ceil((Date.parse(at || '') - Date.now()) / 60000)); return m < 1 ? 'now' : m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.ceil(m / 60)} h` : `in ${Math.ceil(m / 1440)} d`; };
    const cash = (n) => n == null ? '' : Number(n) < .01 ? `$${Number(n).toFixed(4)}` : `$${Number(n).toFixed(2)}`;
    const iconOf = (it) => { const s = String(it.skill || it.subject && it.subject.kind || it.kind || ''); return /post|blog|write|changelog|draft|patch/.test(s) ? ['fa-pen','#d7974d'] : /wiki|article|research/.test(s) ? ['fa-book','#9875d8'] : /image|pic|meme/.test(s) ? ['fa-image','#d66bad'] : /chat|thread/.test(s) ? ['fa-comments','#61a9d7'] : /code|repo/.test(s) ? ['fa-code','#63b89c'] : /clip|stream|video/.test(s) ? ['fa-film','#dc866a'] : /quest/.test(s) ? ['fa-flag','#b9a74b'] : ['fa-sparkles','#8b92d9']; };
    const dots = () => { const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
        [5.5, 12, 18.5].forEach((x) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', String(x)); c.setAttribute('cy', '12'); c.setAttribute('r', '1.7'); s.append(c); }); return s; };
    const isUrl = (u) => /^https:\/\//.test(String(u || ''));
    // Where a person picks the model a run uses, or adds their own key.
    const MODEL_PAGE = 'https://openvibe.actor/chat/model';
    // Plan 61: the one list reads in Actor's stage order (OpenVibe.Actor server/actions/items.js STAGE_ORDER): what waits
    // on you first, then what runs, then what failed or was stopped, then what is coming up, then what is done. Network
    // keeps each stage newest first across Actor, Codes and AI; this order joins them.
    const STAGES = [['waiting','Waiting'],['running','Running'],['failed','Failed'],['scheduled','Scheduled'],['done','Done today']];
    function mount(panel, o) {
        cssLink('ovdk-runs-styles', 'dock-runs.css', CSS_REV['dock-runs.css'], panel && panel.ownerDocument);
        // A site's Dock passes no scopes (full behaviour); the extension passes its read-only set.
        const canDecide = !Array.isArray(o.scopes) || o.scopes.includes('actions.decide');
        let doc = null, busy = false, clearing = false, revision = 0, timer = 0, gone = false, filter = o.state().agent_filter || 'all';
        const retrying = new Set();
        const request = async (path, init) => o.call(path, init);
        const all = () => doc ? STAGES.flatMap(([b]) => doc.buckets[b] || []) : [];
        function row(it) {
            const li = h('li', 'ovdk-run ovac-item'); li.dataset.state = it.bucket; li.dataset.bucket = it.bucket; li.dataset.service = it.service; li.dataset.id = it.id;
            const [glyph, color] = iconOf(it); li.style.setProperty('--run-color', color);
            const ic = h('span', 'ovdk-run-ic'); const i = h('i', `fa-solid ${glyph}`); i.setAttribute('aria-hidden', 'true'); ic.append(i);
            const body = h('div', 'ovdk-run-sub');
            const title = it.subject && it.subject.title || it.title || 'Agent run';
            const url = it.subject && it.subject.url || it.href;
            if (isUrl(url)) { const t = h('a', 'ovdk-run-title'); t.href = url; t.target = '_blank'; t.rel = 'noopener'; t.append(h('b', '', title)); body.append(t); } else body.append(h('b', '', title));
            const error = it.run_error; let st = 'Done', line = '';
            if (it.bucket === 'running') { st = 'Running'; line = it.step || it.summary || 'Working'; }
            else if (it.bucket === 'waiting') { st = 'Waiting'; line = it.summary || 'Your answer is needed'; }
            else if (it.bucket === 'scheduled') { st = 'Scheduled'; line = it.next_run_at ? until(it.next_run_at) : 'Time pending'; }
            // A failure says why in run_error (Network), else error, else the summary an older Network or a service gave.
            else if (it.bucket === 'failed') { st = 'Failed'; line = (error && error.words ? [error.words, error.next].filter(Boolean).join(' ') : it.error || it.summary) || 'This run could not finish. Open it for details.'; }
            else line = [it.summary, cash(it.cost_usd), it.duration_ms != null ? `${Math.round(it.duration_ms / 1000)}s` : ''].filter(Boolean).join(' · ');
            const ln = h('span', 'ovdk-run-line'); ln.append(h('span', 'ovdk-run-st', st), document.createTextNode(line)); body.append(ln);
            if (it.model) { const model = h('span', 'ovdk-run-model'); const mark = root.OpenVibeAIMarks && root.OpenVibeAIMarks.mark(it.maker, it.model); if (mark) model.append(mark); model.append(String(it.model)); body.append(model); }
            if (it.bucket === 'running') body.append(h('span', 'ovdk-run-bar'));
            const acts = h('div', 'ovdk-run-actions'); let more = null;
            if (canDecide && it.bucket === 'waiting' && (it.actions || []).includes('approve')) for (const action of ['approve','decline']) {
                const b = h('button', action === 'approve' ? 'primary' : '', action === 'approve' ? 'Approve' : 'Decline'); b.type = 'button'; b.dataset.do = action;
                b.addEventListener('click', async () => { b.disabled = true; try { await request(`/api/v1/me/actions/${encodeURIComponent(it.service)}/${encodeURIComponent(it.id)}/${action}`, { method: 'POST', body: '{}' }); b.textContent = action === 'approve' ? 'Approved' : 'Declined'; } catch { b.disabled = false; b.textContent = 'Try again'; } }); acts.append(b);
            }

            // The error's own action says what the person can do about it: pick a model, add a key, or wait.
            const what = error && error.action;
            if (it.bucket === 'failed' && (what === 'pick_model' || what === 'add_key')) { const a = h('a', '', what === 'pick_model' ? 'Pick a model' : 'Add a key'); a.href = MODEL_PAGE; a.target = '_blank'; a.rel = 'noopener'; acts.append(a); }
            if (canDecide && it.bucket === 'running' && (it.actions || []).includes('cancel')) { const b = h('button', '', 'Stop'); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; try { await request(`/api/v1/me/actions/${encodeURIComponent(it.service)}/${encodeURIComponent(it.id)}/cancel`, { method: 'POST', body: '{}' }); refresh(); } catch { b.disabled = false; } }); acts.append(b); }
            if (canDecide && it.bucket === 'failed' && (it.actions || []).includes('retry')) {
                // Keyed by service and id, not the node: a repaint while the retry is out draws this row anew, still busy.
                const key = `${it.service}\n${it.id}`;
                const b = h('button', '', 'Try again'); b.type = 'button'; b.dataset.do = 'retry';
                if (retrying.has(key)) { b.disabled = true; b.setAttribute('aria-busy', 'true'); }
                b.addEventListener('click', async () => {
                    if (retrying.has(key)) return;
                    retrying.add(key); b.disabled = true;
                    let ok = false;
                    try { await request(`/api/v1/me/actions/${encodeURIComponent(it.service)}/${encodeURIComponent(it.id)}/retry`, { method: 'POST', body: '{}' }); ok = true; }
                    catch { /* the row's button comes back below */ }
                    finally { retrying.delete(key); }
                    if (ok) { refresh(); return; }
                    const live = b.isConnected ? b : [...panel.querySelectorAll('.ovdk-run')].find((r) => r.dataset.service === it.service && r.dataset.id === it.id)?.querySelector('[data-do="retry"]');
                    if (live) { live.disabled = false; live.removeAttribute('aria-busy'); }
                });
                acts.append(b);
            }
            if (canDecide && it.service === 'actor' && (it.kind === 'agent_task') && ['done', 'failed'].includes(it.bucket)) { const menu = h('details', 'ovdk-run-more'); const summary = h('summary'); summary.setAttribute('aria-label', 'More'); summary.title = 'More'; summary.append(dots()); menu.append(summary); const list = h('menu');
                const choose = h('li'); const a = h('a', '', 'Run again with another model'); a.href = MODEL_PAGE; a.target = '_blank'; a.rel = 'noopener'; choose.append(a); list.append(choose);
                const rerun = h('li'); const b = h('button', '', 'Run again'); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; try { await request(`/api/v1/me/actions/actor/${encodeURIComponent(it.id)}/retry`, { method: 'POST', body: '{}' }); menu.open = false; refresh(); } catch { b.disabled = false; b.textContent = 'Try again'; } }); rerun.append(b); list.append(rerun); menu.append(list); more = menu; }
            if (it.failure_count > 1) {
                const details = h('details', 'ovdk-run-repeats');
                details.append(h('summary', '', `${it.failure_count} times · last ${ago(it.updated_at)}`));
                const attempts = h('ul');
                for (const failure of it.failures || []) { const li = h('li'); const a = h('a', '', ago(failure.at)); a.href = failure.href; a.dataset.receipt = failure.id || failure.href || ''; li.append(a); attempts.append(li); }
                details.append(attempts); body.append(details);
            }
            if (acts.childNodes.length) body.append(acts); li.append(ic, body); if (more) li.append(more); if (root.OVGlyphs) root.OVGlyphs.swap(li); return li;
        }
        function grouped(items) { const map = new Map(); for (const it of items) { const day = String(it.updated_at || it.created_at || '').slice(0,10); const key = it.bucket === 'failed' ? it.service + ':' + it.id : [it.skill || it.kind, it.subject && it.subject.kind || '', it.bucket, day].join('|'); if (!map.has(key)) map.set(key, []); map.get(key).push(it); } return [...map.values()]; }
        function rows(items, target) { const list = h('ul', 'ovdk-runs'); grouped(items).forEach((group) => { if (group.length === 1) list.append(row(group[0])); else { const li = row(group[0]); const b = h('button', 'ovdk-run-repeat', `×${group.length} similar runs · Show all`); const details = h('ul', 'ovdk-runs'); details.hidden = true; group.slice(1).forEach((it) => details.append(row(it))); b.addEventListener('click', () => { details.hidden = !details.hidden; b.textContent = details.hidden ? `×${group.length} similar runs · Show all` : 'Hide repeats'; }); li.querySelector('.ovdk-run-sub').append(b, details); list.append(li); } }); target.append(list); }
        async function skills(box) {
            try {
                // Through Network (every site's connect-src reaches openvibe.network and refuses openvibe.actor).
                const data = await request('/api/v1/me/actions/skills');
                const available = (data.listings || []).filter((x) => x && x.skill && x.scan && x.scan.state === 'passed' && x.curator && x.curator.state === 'active').slice(0, 6);
                if (gone || !available.length) return;
                box.append(h('h3', '', 'Things agents can do for you'));
                const grid = h('div', 'ovdk-skills');
                available.forEach((s) => {
                    const b = h('button', '', s.skill.name); b.type = 'button'; b.setAttribute('aria-label', `Start ${s.skill.name}`);
                    b.addEventListener('click', async () => {
                        b.disabled = true;
                        try {
                            const out = await request(`/api/v1/me/actions/skills/${encodeURIComponent(s.id)}/run`, { method: 'POST', body: JSON.stringify({ input: {}, choice: { mode: 'balanced' } }) });
                            if (out.run && out.run.id) root.location.href = `${o.actorBase}/tasks/${encodeURIComponent(out.run.id)}`;
                            else refresh();
                        } catch { b.disabled = false; b.textContent = `${s.skill.name} · Try again`; }
                    });
                    grid.append(b);
                });
                box.append(grid);
            } catch { /* catalogue unavailable */ }
        }
        function overview() { const box = h('section', 'ovdk-overview'); const tiles = h('div', 'ovdk-tiles'); const now = Date.now(); const items = all(); const next = (doc.buckets.scheduled || []).find((x) => x.next_run_at); const periods = [[1,'Today']];
            const first = h('div', 'ovdk-tile ovdk-tile-next'); first.append(h('small', '', 'Next'), h('b', '', next ? next.title : 'Nothing scheduled')); if (next) first.append(h('span', '', until(next.next_run_at))); tiles.append(first);
            periods.forEach(([days,label]) => { const recent = items.filter((x) => Date.parse(x.updated_at || x.created_at) >= new Date(now).setUTCHours(0, 0, 0, 0)); const done = recent.filter((x) => x.bucket === 'done').length, failed = recent.filter((x) => x.bucket === 'failed').length; const cost = recent.reduce((n, x) => n + (Number(x.cost_usd) || 0), 0);
                const tile = h('div', 'ovdk-tile'); const n = h('b', '', String(recent.length)); n.append(h('em', '', recent.length === 1 ? 'run' : 'runs')); const sub = h('span');
                if (done) { sub.append(h('i', 'ovdk-dot'), document.createTextNode(`${done}  `)); } if (failed) { sub.append(h('i', 'ovdk-dot is-bad'), document.createTextNode(`${failed}  `)); } if (cost) sub.append(document.createTextNode(cash(cost))); if (!recent.length) sub.textContent = 'None yet';
                tile.setAttribute('aria-label', `${label}: ${recent.length} runs, ${done} done, ${failed} failed${cost ? `, ${cash(cost)}` : ''}`); sub.title = `${done} done · ${failed} failed`;
                tile.append(h('small', '', label), n, sub); tiles.append(tile); }); box.append(tiles);
            const recent = [...(doc.buckets.done || []), ...(doc.buckets.failed || [])].sort((a,b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,3); if (recent.length) { box.append(h('h3', '', 'Last results')); rows(recent, box); }
            skills(box); return box; }
        // What a repaint keeps: which repeats are open and which control has focus. A row is known by service and id (two
        // services may share an id); a control inside it by what it is: the repeats summary, an action, one dated
        // receipt or the title. Only a row's own controls count, never those of the repeats folded under it.
        const rowKey = (r) => `${r.dataset.service}\n${r.dataset.id}`;
        const controlKey = (n) => n.tagName === 'SUMMARY' ? (n.parentNode.classList.contains('ovdk-run-more') ? 'more' : 'summary') : n.dataset.do ? `do\n${n.dataset.do}` : n.dataset.receipt != null ? `receipt\n${n.dataset.receipt}` : n.classList.contains('ovdk-run-title') ? 'title' : null;
        const own = (r, sel) => [...r.querySelectorAll(sel)].filter((n) => n.closest('.ovdk-run') === r);
        function keepState() {
            const opened = new Set([...panel.querySelectorAll('.ovdk-run-repeats[open]')].map((d) => rowKey(d.closest('.ovdk-run'))));
            const f = document.activeElement, from = f && f !== panel && panel.contains(f) ? f.closest('.ovdk-run') : null;
            const fromKey = from && rowKey(from), what = from && controlKey(f);
            return () => { for (const r of panel.querySelectorAll('.ovdk-run')) { const key = rowKey(r); if (opened.has(key)) own(r, '.ovdk-run-repeats')[0]?.setAttribute('open', ''); if (what && key === fromKey) own(r, 'summary, [data-do], [data-receipt], .ovdk-run-title').find((n) => controlKey(n) === what)?.focus(); } };
        }
        function paint() { if (gone || !doc) return; const restore = keepState(); panel.textContent = ''; const items = all(); const filters = h('div', 'ovdk-run-filters'); for (const [id,label] of [['all','All'], ...STAGES]) { const b = h('button', '', label); b.type='button'; b.setAttribute('aria-pressed', String(filter===id)); b.addEventListener('click', () => { filter=id; o.save({agent_filter:id}); paint(); }); filters.append(b); } panel.append(filters);
            if (canDecide && (doc.buckets.failed || []).length) {
                const clear = h('button', 'ovdk-run-clear', 'Clear failures'); clear.type = 'button';
                clear.addEventListener('click', async () => {
                    if (clearing) return;
                    clearing = true; clear.disabled = true; clearTimeout(timer);
                    const current = ++revision;
                    try {
                        const next = await request('/api/v1/me/actions/clear', { method: 'POST', body: '{}' });
                        if (gone || current !== revision) return;
                        doc = next; paint(); if (o.onCounts) o.onCounts(doc.counts);
                    } catch { clear.disabled = false; clear.textContent = 'Try clear again'; }
                    finally { clearing = false; schedule(); }
                });
                panel.append(clear);
            }
            if (filter==='all' && !(doc.counts.running || doc.counts.waiting)) panel.append(overview());
            else { const shown = filter==='all' ? items : (doc.buckets[filter] || []); if (shown.length) rows(shown,panel); else panel.append(h('p','ovdk-none','No runs in this view.')); }
            restore();
            const foot = o.foot || h('div','ovdk-foot'); foot.textContent=''; const allLink = h('a','','All runs'); allLink.href='https://openvibe.actor/tasks'; const give = h('a','','Give an agent a task'); give.href='https://openvibe.actor/skills'; foot.append(allLink,give); if (!o.foot) panel.append(foot); }
        function schedule() { clearTimeout(timer); if (!gone && !clearing && o.active() && doc && doc.counts) timer = setTimeout(refresh, 15000); }
        async function refresh() {
            if (gone || busy || clearing || !o.active()) return;
            busy = true; clearTimeout(timer);
            const current = ++revision;
            try {
                const next = await request('/api/v1/me/actions');
                if (gone || current !== revision) return;
                doc = next;
                if (doc && doc.buckets) { paint(); if (o.onCounts) o.onCounts(doc.counts || {}); }
            } catch {
                if (!gone && current === revision) { panel.textContent = ''; panel.append(h('div', 'ovdk-none', 'Your runs did not load. Open Agents again to retry.')); }
            } finally { busy = false; schedule(); }
        }
        refresh(); if (o.loadMarks) o.loadMarks().then((ok) => { if (!gone && ok && doc) paint(); });
        return { refresh, destroy: () => { gone = true; clearTimeout(timer); } };
    }
    root.OpenVibeDockRuns = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
