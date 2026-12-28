/* A small, data-only picture for content cards. Load ov-tip.js for rich mouse/focus tips. */
(function (root) {
    'use strict';
    if (!root.document || root.OvPreview) return;
    const doc = root.document;
    // Each sibling by its content hash, so a release never meets a copy an edge cached before it (scripts/sibling-revs.js).
    const PREVIEW_REV = { 'ov-preview.css': '5da6c81598ac', 'ov-tip.js': '18dcaa86bcb0', 'agent-session.js': 'e9a61e5de647' };
    const own = (doc.currentScript && doc.currentScript.src) || '';
    const base = /^(https?:\/\/[^?#]*\/)/.exec(own)?.[1] || '/shared/';
    const at = (file) => base + file + (PREVIEW_REV[file] ? '?v=' + PREVIEW_REV[file] : '');
    const registry = new Map();
    let highlighterLoading = false;
    const highlighterPending = [];
    let tipLoading = false;
    const tipPending = [];

    function sibling(file, done) {
        const script = doc.createElement('script');
        script.src = at(file);
        script.onload = done;
        script.onerror = done;
        (doc.head || doc.documentElement).appendChild(script);
    }
    function style() {
        if (doc.getElementById('ov-preview-style')) return;
        const link = doc.createElement('link');
        link.id = 'ov-preview-style'; link.rel = 'stylesheet'; link.href = at('ov-preview.css');
        (doc.head || doc.documentElement).appendChild(link);
    }
    const str = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
    const node = (tag, cls, value) => {
        const result = doc.createElement(tag);
        if (cls) result.className = cls;
        if (value !== undefined) result.textContent = value;
        return result;
    };
    const linesOf = (item) => Array.isArray(item?.lines)
        ? item.lines.slice(0, 12).map((line) => str(line, 160))
        : str(item?.content || item?.description || '', 600).split(/\r?\n/).slice(0, 12);
    const titleOf = (item) => str(item?.title, 120).trim() || 'Preview';
    const kindOf = (item) => str(item?.kind, 32).toLowerCase();

    const plain = (body, item, ctx) => body.append(node('p', 'ovprev-excerpt', ctx.lines.join(' ').trim() || titleOf(item)));
    function register(kind, draw) {
        if (!/^[a-z][a-z0-9-]{0,31}$/.test(String(kind)) || typeof draw !== 'function') return false;
        registry.set(kind, draw);
        return true;
    }
    function render(host, item, large) {
        if (!host || !host.replaceChildren) return null;
        style();
        const kind = kindOf(item);
        const scene = node('div', 'ovprev ovprev-' + (registry.has(kind) ? kind : 'fallback'));
        if (large) scene.classList.add('ovprev-large');
        const head = node('div', 'ovprev-head');
        head.append(node('span', 'ovprev-kind', kind || 'preview'), node('strong', 'ovprev-title', titleOf(item)));
        const body = node('div', 'ovprev-body');
        scene.append(head, body);
        const draw = registry.get(kind) || registry.get('fallback');
        const ctx = { large, lines: linesOf(item), node };
        // A site's own renderer that throws leaves a plain card, never the old picture or an empty tip.
        try { draw(body, item || {}, ctx); } catch (err) {
            body.replaceChildren();
            plain(body, item || {}, ctx);
            if (typeof root.reportError === 'function') root.reportError(err);
        }
        if (!body.childNodes.length || !body.textContent.trim() && !body.querySelector('img')) {
            body.append(node('p', 'ovprev-empty', titleOf(item)));
        }
        host.replaceChildren(scene);
        return scene;
    }
    function card(el, item) { return render(el, item, false); }
    function tip(el, item) {
        if (!el || !el.setAttribute) return false;
        el.setAttribute('data-ov-tip', titleOf(item));
        const bind = () => { if (root.OVTip?.register) root.OVTip.register(el, (host) => render(host, item, true)); };
        if (root.OVTip?.register) bind();
        else {
            tipPending.push(bind);
            // A failed load is tried again by the next tip; what waits binds once one arrives.
            if (!tipLoading) {
                tipLoading = true;
                sibling('ov-tip.js', () => { tipLoading = false; if (root.OVTip?.register) tipPending.splice(0).forEach((ready) => ready()); });
            }
        }
        return true;
    }

    register('code', (body, item, ctx) => {
        const first = Number(item.highlight?.[0]) || 1;
        const language = str(item.language, 32).toLowerCase();
        const source = root.OpenVibeAgentSession;
        for (let i = 0; i < ctx.lines.length; i++) {
            const row = node('div', 'ovprev-line');
            row.append(node('span', 'ovprev-no', String(first + i)));
            const code = node('code', 'ovprev-code');
            if (source?.highlightText) code.append(source.highlightText(ctx.lines[i], language));
            else code.textContent = ctx.lines[i];
            row.append(code); body.append(row);
        }
        if (!source?.highlightText) {
            highlighterPending.push({ body, item, large: ctx.large });
            if (!highlighterLoading) {
                highlighterLoading = true;
                sibling('agent-session.js', () => {
                    highlighterLoading = false;
                    if (!root.OpenVibeAgentSession?.highlightText) { highlighterPending.length = 0; return; }
                    for (const pending of highlighterPending.splice(0)) {
                        if (pending.body.isConnected) render(pending.body.parentElement.parentElement, pending.item, pending.large);
                    }
                });
            }
        }
    });
    register('markdown', (body, item, ctx) => {
        const page = node('div', 'ovprev-page');
        const heading = ctx.lines.find((line) => /^\s*#{1,6}\s+/.test(line));
        page.append(node('strong', 'ovprev-page-title', heading ? heading.replace(/^\s*#{1,6}\s+/, '') : titleOf(item)));
        const prose = ctx.lines.filter((line) => line !== heading).map((line) => line.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean).join(' ');
        page.append(node('p', '', prose.slice(0, 450) || titleOf(item)));
        body.append(page);
    });
    register('text', (body, item, ctx) => body.append(node('p', 'ovprev-excerpt', ctx.lines.join(' ').trim() || titleOf(item))));
    register('list', (body, item, ctx) => {
        const list = node('ul', 'ovprev-list');
        ctx.lines.filter(Boolean).slice(0, 6).forEach((line) => list.append(node('li', '', line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''))));
        body.append(list);
    });
    register('table', (body, item, ctx) => {
        const table = node('table', 'ovprev-table');
        let rows = ctx.lines.slice(0, 5).map((line) => line.split(/\s*[,|\t]\s*/).slice(0, 4));
        if (str(item.language, 32).toLowerCase() === 'json') {
            try { const obj = JSON.parse(ctx.lines.join('\n')); if (obj && !Array.isArray(obj) && typeof obj === 'object') rows = Object.entries(obj).slice(0, 5).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]); } catch { /* show text rows */ }
        }
        rows.forEach((cells) => { const tr = node('tr'); cells.forEach((cell) => tr.append(node('td', '', str(cell, 90)))); table.append(tr); });
        body.append(table);
    });
    register('log', (body, item, ctx) => ctx.lines.slice(0, 8).forEach((line) => body.append(node('div', 'ovprev-log-line', line))));
    // A picture comes from this site or openvibe.media only: a backslash, a space or a control character can turn a path
    // into another host (/\evil.example), so none is taken, and the parsed address must still be one of the two origins.
    function imageSrc(src) {
        if (!src || /[\\\s\u0000-\u001f\u007f]/.test(src)) return '';
        if (!/^\/(?!\/)/.test(src) && !/^https:\/\/openvibe\.media\//i.test(src)) return '';
        let url;
        try { url = new URL(src, root.location.href); } catch { return ''; }
        return url.origin === root.location.origin || url.origin === 'https://openvibe.media' ? url.href : '';
    }
    register('image', (body, item) => {
        const src = imageSrc(str(item.image || item.url, 600));
        if (src) {
            const img = node('img', 'ovprev-image'); img.src = src; img.alt = titleOf(item); img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
            img.onerror = () => { img.remove(); body.append(node('p', 'ovprev-empty', titleOf(item))); };
            body.append(img);
        } else body.append(node('p', 'ovprev-empty', titleOf(item)));
    });
    register('fallback', plain);
    const api = { card, tip, register };
    root.OvPreview = api;
    root.OVPreview = api;
}(typeof window !== 'undefined' ? window : globalThis));
