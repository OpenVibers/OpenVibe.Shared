/* openvibe-shared/ov-emotes.js: OpenVibe's emotes on every site (plan 2.4, 2026-12-09).
 *
 * The global set is OpenVibe.Chat's /api/emotes/global (the drawn ovVibe… set first, then the network's own). A page
 * marks where people's words are shown with data-ov-emotes (a post, a comment list, a reply): every code there that
 * stands as a whole word, as in chat ("ovVibe"), is drawn as its picture. Links, code, inputs and editable text are
 * left as they are, and nothing changes for a code the set does not have. The navbar loads this file the first time
 * such an element appears (navbar.js, like ov-labels.js); the composer's Emoji panel loads it for its OpenVibe row.
 *   window.OVEmotes: { list() → Promise<[{ code, url, title, animated }]>, sets() → Promise<{ openvibe, mine, '7tv', bttv, ffz }> (mine is the signed-in viewer's own emotes, picker-only, never cached),
 *                      render(root) }
 * The list is read once a tab and kept for an hour (sessionStorage), without credentials.
 * 4.455.0 (the owner, 12-16: "all the same emotes shared across all sites"): the 7TV, BTTV and FFZ sets Chat caches
 * (GET /api/emotes/7tv|bttv|ffz) come too: render() draws their codes after OpenVibe's own, and sets() gives the emoji
 * panel each set under its name. Their codes may carry punctuation (BTTV's ":tf:"), never spaces or markup.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-emotes.css': '94d25f95d57a' };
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

    if (root.OVEmotes) return;
    const API = 'https://openvibe.chat/api/emotes/global';
    const MINE_API = 'https://openvibe.chat/api/emotes/mine';
    const SET_API = (name) => `https://openvibe.chat/api/emotes/${name}`;
    const SETS = ['7tv', 'bttv', 'ffz'];
    const SET_KEY = 'ov_emotes_sets_v1';
    let setting = null;
    const KEY = 'ov_emotes_v1';
    const KEEP_MS = 60 * 60 * 1000;
    const SEL = '[data-ov-emotes]';
    const SKIP = 'a,code,pre,kbd,samp,textarea,input,select,script,style,[contenteditable],.ovem';
    let listing = null;

    function clean(list, loose) {
        return (Array.isArray(list) ? list : []).map((e) => {
            if (!e || !(loose ? /^[^\s<>"'&]{2,32}$/ : /^[A-Za-z0-9_]{2,32}$/).test(String(e.code || ''))) return null;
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

    // The viewer's own uploaded emotes (Chat's /api/emotes/mine, signed in only): picker-only, fetched fresh
    // on every sets() call and NEVER written to sessionStorage — a cached copy would outlive the account in a
    // shared-browser tab. Anonymous, cross-site without CORS, or any failure answers [] (fail-soft).
    function mine() {
        return fetch(MINE_API, { credentials: 'include', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => clean(d && d.emotes))
            .catch(() => []);
    }

    // The other sets, each under its name (the emoji panel's sections); kept an hour like the list.
    function setsBase() {
        if (setting) return setting;
        let have = null;
        try { const c = JSON.parse(root.sessionStorage.getItem(SET_KEY) || 'null'); if (c && c.sets && Date.now() - c.at < KEEP_MS) have = c.sets; } catch { /* read them again */ }
        setting = (have ? Promise.resolve(have) : Promise.all(SETS.map((n) => fetch(SET_API(n), { credentials: 'omit', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : null)).then((d) => clean(d && d.emotes, true)).catch(() => []))).then((lists) => {
            const out = {}; SETS.forEach((n, i) => { out[n] = lists[i]; });
            if (lists.some((l) => l.length)) { try { root.sessionStorage.setItem(SET_KEY, JSON.stringify({ at: Date.now(), sets: out })); } catch { /* */ } }
            return out;
        })).then((others) => list().then((own) => Object.assign({ openvibe: own }, others)));
        return setting;
    }

    function sets() {
        return Promise.all([setsBase(), mine()]).then(([base, own]) => Object.assign({}, base, { mine: own }));
    }

    function styles() { cssLink('ovem-css', 'ov-emotes.css', CSS_REV['ov-emotes.css']); }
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
        const all = await setsBase().catch(() => null);
        const emotes = all ? ['openvibe'].concat(SETS).reduce((a, n) => a.concat(all[n] || []), []) : await list();
        if (!emotes.length) return;
        styles();
        const map = new Map();
        emotes.forEach((e) => { if (!map.has(e.code)) map.set(e.code, e); });   // OpenVibe's own first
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

    root.OVEmotes = { list, sets, setsBase, mine, render };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true });
    else watch();
}(typeof window !== 'undefined' ? window : globalThis));
