/* One task's model chip and choice sheet. Server rendering (ai-choice.js) keeps the control named before hydration.
 *
 * 4.419.0 (the owner 12-12 on Vibe's picker: "model selector sucks and needs complete overhaul and needs to function
 * properly"; "always use shared systems"): every site's model picker is this one. Added:
 *   search        a field over every list (name, model, maker), the cursor kept while typing;
 *   compare       data-compare="3": a Compare switch; on, a tap adds or removes a concrete model (up to 3),
 *                 the chip says "3 models", the value is a JSON list and 'ai-choice' carries { choices: […] };
 *                 until the first model is picked, both still carry the one route the chip names;
 *   sources       data-sources="openvibe" shows only the lists the page can run (openvibe, keys, machines).
 * Kept: the maker marks, one list in the order the person picks (Recommended, Fastest, Cheapest, Best quality), the
 * owner's recommendation badged, Your keys, Your machines, Uncensored 18+ only where the person confirmed, each row's
 * cost and speed, "Use this for every <task>" (single choice, once a row is picked here), an outside tap closes.
 */
(function (root, factory) {
    root.OpenVibeAiChoice = factory(); root.OpenVibeAiChoice.init();
}(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';
    const MAKERS = [[/anthropic|claude/i, 'Anthropic'], [/gpt|openai/i, 'OpenAI'], [/gemini|google/i, 'Google'], [/deepseek/i, 'DeepSeek'], [/qwen/i, 'Qwen'],
        [/llama|meta/i, 'Meta'], [/mistral/i, 'Mistral'], [/minimax/i, 'MiniMax'], [/kimi|moonshot/i, 'Kimi'], [/glm|zai/i, 'GLM']];
    const makerOf = (model) => (MAKERS.find(([re]) => re.test(String(model || ''))) || [null, 'Other'])[1];
    // The picker has used both names for each routing mode. They aren't comparable model lanes.
    const routingModes = new Map([['openvibe/auto', 'Auto'], ['openvibe', 'Auto'],
        ['openvibe/cheapest', 'Cheapest'], ['openvibe/economy', 'Economy']]);
    const mode = (c) => c?.source === 'openvibe' ? routingModes.get(String(c.model).toLowerCase()) : undefined;
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    // 4.452.0: small line icons for the order tabs and Manage (theme colour through currentColor).
    const ICON = { recommended: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', fastest: 'M13 2 4 14h7l-1 8 9-12h-7z',
        cheapest: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6', quality: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z',
        manage: 'M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5' };
    const icon = (name) => { const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ov-ai-ico');
        path.setAttribute('d', ICON[name]); svg.append(path); return svg; };

    function init(scope) {
        (scope || document).querySelectorAll('[data-ai-choice]').forEach((host) => {
            if (host.dataset.ready) return; host.dataset.ready = '1';
            const chip = host.querySelector('[data-ai-open]'), value = host.querySelector('[data-ai-value]');
            const max = Math.max(1, Math.min(3, Number(host.dataset.compare) || 1));
            const sources = String(host.dataset.sources || 'openvibe,keys,machines').split(',').map((x) => x.trim());
            let parsed = null;
            try { parsed = value.value ? JSON.parse(value.value) : null; } catch { parsed = null; }
            const same = (a, b) => a && b && a.model === b.model && a.source === b.source && a.machine === b.machine;
            const slim = (row) => ({ model: row.model, source: row.source, ...(row.machine ? { machine: row.machine } : {}) });
            let picked = Array.isArray(parsed) ? parsed.filter((c) => c && !mode(c)).slice(0, max) : [];
            let selected = Array.isArray(parsed) ? (picked[0] || parsed[0] || null) : parsed;
            let compare = max > 1 && picked.length > 1;
            // Normalize the control's initial value without dispatching a user edit on mount.
            if (Array.isArray(parsed)) value.value = JSON.stringify(compare ? picked : selected);
            let localChoice = !!selected, editId = 0, singleEditId = 0, savedEditId = 0, loadId = 0;
            let saveRequest = null, saveFeedback = null;
            let updateSave = () => {};
            let data = null, dialog = null, oldOverflow = '', order = 'recommended', query = '';
            const isPicked = (row) => (compare ? picked.some((p) => same(p, row)) : same(selected, row));
            const nameOf = (c) => { const all = data ? [...(data.options.openvibe || []), ...(data.options.keys || []), ...(data.options.machines || [])] : []; const r = all.find((x) => same(x, c)); return mode(c) || (r && (r.name || r.model)) || (c && (c.name || c.model)) || ''; };

            function mark(model) {
                // The server render carries one template per maker. A page that placed the chip by hand has none: the
                // chip still names the model, with a neutral mark, rather than breaking on the first click.
                const template = host.querySelector(`template[data-maker="${makerOf(model)}"]`) || host.querySelector('template[data-maker="Other"]');
                if (template) return template.content.cloneNode(true);
                const span = el('span', 'ov-aim ov-aim--other'); span.setAttribute('aria-hidden', 'true'); return span;
            }
            function paintChip() {
                const label = host.querySelector('[data-ai-label]');
                chip.querySelector('.ov-aim')?.remove();
                if (compare && picked.length > 1) { label.textContent = `${picked.length} models`; chip.prepend(mark(picked[0].model)); return; }
                const one = (compare && picked[0]) || selected;
                label.textContent = one ? nameOf(one) : 'Choose model';
                if (one) chip.prepend(mark(one.model));
            }
            function emit() {
                // Compare before its first model still answers with the one route the chip names (Auto, Economy…):
                // an empty list would make the room fall back to ordinary Vibe while the chip says otherwise.
                const lanes = compare && picked.length > 0;
                // The page (Chat's room) now runs this answer: a reopen keeps it instead of redrawing the account
                // default. It is not an edit, so Save still waits for a picked row.
                localChoice = true;
                value.value = JSON.stringify(lanes ? picked : selected);
                host.dispatchEvent(new CustomEvent('ai-choice', { bubbles: true, detail: lanes ? { choices: picked.slice() } : selected }));
            }
            function choose(row) {
                localChoice = true;
                editId++;
                saveFeedback = null;
                if (compare) {
                    const i = picked.findIndex((p) => same(p, row));
                    if (i >= 0) { if (picked.length > 1) picked.splice(i, 1); }
                    else if (picked.length < max) picked.push(slim(row));
                    selected = picked[0] || null;
                } else {
                    selected = slim(row);
                    singleEditId = editId;
                }
                paintChip();
                emit();
            }
            async function load() {
                const id = ++loadId;
                // Reopening during Save must read after that write, not draw its older default.
                if (saveRequest) await saveRequest;
                if (id !== loadId) return;
                const response = await fetch(`${host.dataset.endpoint}?task=${encodeURIComponent(host.dataset.task)}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
                const body = await response.json(); if (!response.ok) throw new Error(body.detail || body.error || 'Models are unavailable. Try again.');
                if (id !== loadId) return;
                data = body; data.options = data.options || {};
                // The concrete example is not a pin. Refresh saved defaults on every open unless
                // the caller supplied a per-run choice or this picker already handed the page one.
                const current = data.picked || data.choice;
                if (!localChoice) selected = current ? slim(current) : null;
                saveFeedback = null;
                data.recommended = data.recommended_pick || data.recommended || current;
                // Some endpoints list only concrete models. Include the selected/recommended modes
                // once so their checkmark and recommendation don't move to the example model.
                const models = data.options.openvibe || [];
                // A legacy zero is a placeholder, not a free offer or a reason to rank Auto cheapest.
                for (const row of models) if (mode(row)) row.price_estimate_usd = null;
                if (models.length) for (const c of [selected, current, data.recommended]) {
                    if (mode(c) && !models.some((row) => same(c, row))) models.unshift({ ...slim(c), name: mode(c) });
                }
                paintChip();
            }
            function close() { if (!dialog) return; dialog.close(); dialog.remove(); dialog = null; updateSave = () => {}; document.documentElement.style.overflow = oldOverflow; chip.focus(); }
            const matches = (row) => !query || `${row.name || ''} ${row.model || ''} ${row.maker || makerOf(row.model)}`.toLowerCase().includes(query);
            function rows(parent, title, list, empty, rec) {
                const shown = list.filter(matches);
                if (!shown.length && query) return;
                const section = el('section'); section.append(el('h3', null, title));
                if (!shown.length) section.append(el('p', 'ov-ai-muted', empty || 'No measured options yet.'));
                shown.forEach((row) => {
                    const on = isPicked(row);
                    const full = compare && !on && picked.length >= max;
                    const b = el('button', 'ov-ai-option'); b.type = 'button'; b.setAttribute('aria-pressed', String(on));
                    if (full) b.setAttribute('aria-disabled', 'true');
                    const tile = el('span', 'ov-ai-mark'); tile.append(mark(row.maker || row.model)); b.append(tile);
                    const text = el('span'), name = el('strong', null, row.name || row.model);
                    // 4.452.0: what it costs and how fast it answers as two small pills; a speed nobody measured is not
                    // said at all (it was "Speed not measured" on most rows).
                    const detail = el('small', 'ov-ai-meta');
                    const cost = mode(row) ? 'Price varies' : row.price_estimate_usd == null ? null : row.price_estimate_usd === 0 ? (row.source === 'openvibe' ? 'Free' : 'Your capacity') : `$${row.price_estimate_usd.toFixed(4)} a run`;
                    detail.append(el('span', cost ? 'ov-ai-pill' : 'ov-ai-pill ov-ai-pill--quiet', cost || 'Price not measured'));
                    if (row.speed_ms) detail.append(el('span', 'ov-ai-pill', `~${Math.max(1, Math.round(row.speed_ms / 1000))} s`));
                    if (row.machine_name) detail.append(el('span', 'ov-ai-pill', row.machine_name));
                    if (rec && same(rec, row)) { name.append(' ', el('em', 'ov-ai-rec', 'Recommended')); }
                    text.append(name, detail); b.append(text);
                    const tick = el('span', compare ? 'ov-ai-tick ov-ai-tick--box' : 'ov-ai-tick', on ? '✓' : ''); tick.setAttribute('aria-hidden', 'true'); b.append(tick);
                    b.addEventListener('click', () => { if (full) return; choose(row); drawList(); });
                    section.append(b);
                });
                parent.append(section);
            }
            function ordered(list) {
                const known = (k, desc) => { const a = list.filter((x) => x[k] != null).sort((x, y) => (desc ? y[k] - x[k] : x[k] - y[k])); return a.concat(list.filter((x) => x[k] == null)); };
                if (order === 'fastest') return known('speed_ms');
                if (order === 'cheapest') return known('price_estimate_usd');
                if (order === 'quality') return known('quality', true);
                const rec = list.find((x) => same(x, data.recommended || data.choice));
                return rec ? [rec, ...list.filter((x) => x !== rec)] : list;
            }
            let content = null, footer = null, total = null;
            function drawList() {
                if (!dialog || !content) return;
                const scrollTop = content.scrollTop;
                content.replaceChildren();
                // Auto and Cheapest choose one route; they are not additional answer lanes.
                const all = (data.options.openvibe || []).filter((x) => !compare || !mode(x)), standard = all.filter((x) => !x.adult);
                if (sources.includes('openvibe')) rows(content, 'Models', ordered(standard), 'No models are available right now.', data.recommended || data.choice);
                if (sources.includes('keys')) rows(content, 'Your keys', data.options.keys || [], 'Add your own provider key on Exchange.');
                if (sources.includes('machines')) rows(content, 'Your machines', data.options.machines || [], 'Connect a computer with OpenVibe Link.');
                if (data.adult && sources.includes('openvibe')) rows(content, 'Uncensored 18+', all.filter((x) => x.adult));
                if (!content.children.length) content.append(el('p', 'ov-ai-muted ov-ai-none', 'Nothing matches that.'));
                // A routing mode adds a choice, not another model.
                if (total) {
                    const all2 = [...(sources.includes('openvibe') ? all.filter((x) => !x.adult || data.adult) : []), ...(sources.includes('keys') ? data.options.keys || [] : []), ...(sources.includes('machines') ? data.options.machines || [] : [])];
                    const shown = all2.filter(matches).length;
                    const noun = all2.some(mode) ? 'choice' : 'model';
                    total.textContent = query ? `${shown} of ${all2.length}` : `${all2.length} ${noun}${all2.length === 1 ? '' : 's'}`;
                }
                content.scrollTop = scrollTop;
                drawFooter();
            }
            function drawFooter() {
                if (!footer) return;
                footer.replaceChildren();
                updateSave = () => {};
                if (compare) {
                    footer.append(el('p', 'ov-ai-count', `${picked.length} of ${max} chosen · answers side by side`));
                    const done = el('button', 'ovk-btn ovk-btn--primary', 'Done'); done.type = 'button'; done.addEventListener('click', close); footer.append(done);
                    return;
                }
                const save = el('button', 'ovk-btn ovk-btn--primary', `Use this for every ${host.dataset.taskLabel || 'task'}`), manage = el('a', 'ov-ai-manage'), status = el('p', 'ov-ai-status');
                status.setAttribute('role', 'status'); save.type = 'button'; manage.href = 'https://openvibe.exchange/console';
                updateSave = () => {
                    // Only a row picked here since the last save may become the account default. A per-room
                    // choice, a Compare toggle or the default as read is not approval, even if the read looked
                    // identical: a proxy can hide its source (Chat shows an own-key default as OpenVibe's), or
                    // it could have changed.
                    const stale = singleEditId !== editId || editId === savedEditId;
                    save.disabled = !selected || !!saveRequest || stale;
                    status.classList.toggle('is-error', !saveRequest && !!saveFeedback?.error);
                    status.textContent = saveRequest ? 'Saving…' : saveFeedback?.error
                        || (saveFeedback ? (same(selected, saveFeedback.choice) ? 'Saved for this task.'
                            : 'Saved the previous choice. Save again to use this one.')
                            : stale ? 'Choose a model to change the saved default.' : '');
                };
                updateSave();
                manage.target = '_blank'; manage.rel = 'noopener'; manage.setAttribute('aria-label', 'Manage your models on Exchange'); manage.title = 'Manage on Exchange'; manage.append(icon('manage'));
                save.addEventListener('click', async () => {
                    if (saveRequest || save.disabled) return;
                    const saving = selected, editing = editId;
                    saveFeedback = null;
                    // One write even if picking, sorting, searching or reopening replaces the button.
                    saveRequest = Promise.resolve().then(async () => {
                        try {
                            const r = await fetch(`${host.dataset.saveEndpoint}/${encodeURIComponent(host.dataset.task)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saving) });
                            if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.detail || e.error || 'Sign in on Exchange to save your choice.'); }
                            savedEditId = editing;
                            saveFeedback = { choice: saving };
                        } catch (e) { saveFeedback = { error: e.message }; }
                    });
                    updateSave();
                    await saveRequest;
                    saveRequest = null;
                    updateSave();
                });
                footer.append(save, manage, status);
            }
            function draw() {
                dialog.replaceChildren();
                const header = el('header'), titles = el('div'), title = el('h2', null, 'Choose a model'), sub = el('p', 'ov-ai-sub', `For ${host.dataset.taskLabel || 'this task'}`), x = el('button', 'ov-ai-x', '×');
                title.id = 'ov-ai-title';
                const titleRow = el('div', 'ov-ai-title-row'); total = el('span', 'ov-ai-total'); total.setAttribute('aria-live', 'polite');
                titleRow.append(title, total);
                titles.append(titleRow, sub);
                x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', close);
                header.append(titles, x); dialog.append(header); dialog.setAttribute('aria-labelledby', title.id);
                // The tools: search, then Compare (where the page allows it), then the order.
                const tools = el('div', 'ov-ai-tools');
                const find = el('input', 'ov-ai-find'); find.type = 'search'; find.placeholder = 'Search models'; find.setAttribute('aria-label', 'Search models'); find.autocomplete = 'off'; find.value = query;
                let typing = 0;
                find.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { query = find.value.trim().toLowerCase(); drawList(); }, 60); });
                tools.append(find);
                if (max > 1) {
                    const sw = el('button', 'ov-ai-switch'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(compare));
                    sw.append(el('span', 'ov-ai-switch-track'), el('span', 'ov-ai-switch-label', `Compare up to ${max}`));
                    sw.addEventListener('click', () => {
                        compare = !compare;
                        if (compare) picked = selected && !mode(selected) ? [selected] : [];
                        else { selected = picked[0] || selected; picked = []; }
                        sw.setAttribute('aria-checked', String(compare));
                        paintChip(); emit(); drawList();
                    });
                    tools.append(sw);
                }
                dialog.append(tools);
                const sorter = el('div', 'ov-ai-order'); sorter.setAttribute('role', 'group'); sorter.setAttribute('aria-label', 'Order the models');
                [['recommended', 'Recommended'], ['fastest', 'Fastest'], ['cheapest', 'Cheapest'], ['quality', 'Best quality']].forEach(([id, label]) => {
                    const b = el('button'); b.type = 'button'; b.setAttribute('aria-pressed', String(order === id));
                    b.append(icon(id), el('span', null, label));
                    b.addEventListener('click', () => { order = id; sorter.querySelectorAll('button').forEach((o) => o.setAttribute('aria-pressed', String(o === b))); drawList(); });
                    sorter.append(b);
                });
                dialog.append(sorter);
                content = el('div', 'ov-ai-options'); dialog.append(content);
                footer = el('footer'); dialog.append(footer);
                drawList();
                setTimeout(() => { try { find.focus({ preventScroll: true }); } catch { /* */ } }, 30);
            }
            chip.addEventListener('click', async () => {
                if (dialog) return;
                const opened = dialog = el('dialog', 'ov-ai-sheet'); dialog.innerHTML = '<div class="ov-ai-skeleton" role="status" aria-label="Loading models"></div>';
                document.body.append(dialog); oldOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; dialog.showModal();
                dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
                dialog.addEventListener('click', (e) => { if (e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } });
                try { await load(); if (dialog === opened) draw(); }
                catch (e) { if (dialog === opened) { dialog.textContent = e.message; const b = el('button', 'ovk-btn ovk-btn--quiet', 'Close'); b.type = 'button'; b.addEventListener('click', close); dialog.append(b); } }
            });
            load().catch(() => {});
        });
    }
    return { init };
}));
