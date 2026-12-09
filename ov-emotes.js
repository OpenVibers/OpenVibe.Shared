/* openvibe-shared/ov-emotes.js: OpenVibe's emotes on every site (plan 2.4, 2026-12-09).
 *
 * The global set is OpenVibe.Chat's /api/emotes/global (the drawn ovVibe… set first, then the network's own). A page
 * marks where people's words are shown with data-ov-emotes (a post, a comment list, a reply): every code there that
 * stands as a whole word, as in chat ("ovVibe"), is drawn as its picture. Links, code, inputs and editable text are
 * left as they are, and nothing changes for a code the set does not have. The navbar loads this file the first time
 * such an element appears (navbar.js, like ov-labels.js); the composer's Emoji panel loads it for its OpenVibe row.
 *   window.OVEmotes: { list() → Promise<[{ code, url, title, animated }]>, render(root) }
 * The list is read once a tab and kept for an hour (sessionStorage), without credentials.
 */
(function (root) {
    'use strict';
    if (root.OVEmotes) return;
    const API = 'https://openvibe.chat/api/emotes/global';
    const KEY = 'ov_emotes_v1';
    const KEEP_MS = 60 * 60 * 1000;
    const SEL = '[data-ov-emotes]';
    const SKIP = 'a,code,pre,kbd,samp,textarea,input,select,script,style,[contenteditable],.ovem';
    let listing = null;

    function clean(list) {
        return (Array.isArray(list) ? list : []).map((e) => {
            if (!e || !/^[A-Za-z0-9_]{2,32}$/.test(String(e.code || ''))) return null;
            let url = '';
            try { url = new URL(String(e.url || ''), 'https://openvibe.chat').href; } catch { /* no picture */ }
            return /^https:\/\//.test(url) ? { code: e.code, url, title: String(e.title || e.code).slice(0, 60), animated: e.animated === true } : null;
        }).filter(Boolean);
    }
    function kept() {
        try {
            const c = JSON.parse(root.sessionStorage.getItem(KEY) || 'null');
            if (c && Array.isArray(c.emotes) && Date.now() - c.at < KEEP_MS) return c.emotes;
        } catch { /* private mode: read it again */ }
        return null;
    }
    function list() {
        if (listing) return listing;
        const have = kept();
        if (have) return (listing = Promise.resolve(have));
        listing = fetch(API, { credentials: 'omit', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
                const out = clean(d && d.emotes);
                if (out.length) { try { root.sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), emotes: out })); } catch { /* */ } }
                return out;
            })
            .catch(() => { listing = null; return []; });
        return listing;
    }

    function styles() {
        if (document.getElementById('ovem-css')) return;
        const s = document.createElement('style');
        s.id = 'ovem-css';
        s.textContent = '.ovem{height:1.6em;width:auto;max-width:4.8em;vertical-align:middle;margin:-.25em .05em;object-fit:contain}';
        document.head.appendChild(s);
    }
    function picture(e) {
        const img = document.createElement('img');
        img.className = 'ovem';
        img.src = e.url;
        img.alt = e.code;
        img.title = e.title === e.code ? e.code : `${e.code} (${e.title})`;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.draggable = false;
        return img;
    }
    // One text node: its whole-word codes become pictures, everything else stays the same text.
    function drawText(node, map) {
        const parts = node.nodeValue.split(/(\s+)/);
        if (!parts.some((p) => map.has(p))) return;
        const frag = document.createDocumentFragment();
        let words = '';
        for (const p of parts) {
            const e = map.get(p);
            if (!e) { words += p; continue; }
            if (words) { frag.appendChild(document.createTextNode(words)); words = ''; }
            frag.appendChild(picture(e));
        }
        if (words) frag.appendChild(document.createTextNode(words));
        node.parentNode.replaceChild(frag, node);
    }
    async function render(scope) {
        if (!scope || !scope.nodeType) return;
        const emotes = await list();
        if (!emotes.length) return;
        styles();
        const map = new Map(emotes.map((e) => [e.code, e]));
        const walker = document.createTreeWalker(scope, 4 /* NodeFilter.SHOW_TEXT */);
        const nodes = [];
        while (walker.nextNode()) {
            const n = walker.currentNode;
            if (n.parentElement && !n.parentElement.closest(SKIP)) nodes.push(n);
        }
        nodes.forEach((n) => drawText(n, map));
    }

    function renderAll() { document.querySelectorAll(SEL).forEach((el) => { render(el); }); }
    // Later words (a reply posted, the next page of comments): one look 200 ms after something is added inside a marked
    // element. Drawing adds only pictures, which have no codes left to draw, so it settles.
    function watch() {
        renderAll();
        if (typeof MutationObserver !== 'function' || !document.body) return;
        let soon = 0;
        new MutationObserver((records) => {
            if (soon) return;
            const inside = records.some((r) => Array.prototype.some.call(r.addedNodes, (n) => {
                const el = n.nodeType === 1 ? n : n.parentElement;
                return !!(el && (el.closest(SEL) || (el.querySelector && el.querySelector(SEL))));
            }));
            if (inside) soon = setTimeout(() => { soon = 0; renderAll(); }, 200);
        }).observe(document.body, { childList: true, subtree: true });
    }

    root.OVEmotes = { list, render };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true });
    else watch();
}(typeof window !== 'undefined' ? window : globalThis));
