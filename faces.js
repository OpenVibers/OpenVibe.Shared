/**
 * openvibe-shared/faces.js — somebody without a picture wears the one their name draws (item 124, 12-31).
 *
 * One rule for every place that shows a person: their own picture when they have one; else, where the page has faces
 * 'names', the drawing their name makes (name-art.js), the same one everywhere; else today's letter. Anons keep their
 * letter, bots, agents and services their marks, and somebody's own picture is never touched. A picture that does not
 * load falls back the same way ({ broken: true }).
 *
 *   OV.face(box, person, size, broken)          navbar.js: the one call of every place; loads this file when it is needed
 *   OVFaces.paint(box, person, { size, broken }) the caller's box (or <img>) keeps its letter until the drawing is here
 *   OVFaces.nameOf(person, { broken })           the name that draws, or null (a picture, an anon, a bot, no username)
 *   OVFaces.svg(person, { size, faces })         the drawing as markup, or '' (Node: a server-drawn page puts it in the box
 *                                                with data-ov-face="<name>" data-ov-face-drawn, and the page never draws it again)
 *   OVFaces.mode()                               'letters' | 'names': html[data-ov-faces] (navbar.js writes it), else DEFAULT
 *
 * names.js and name-art.js are fetched once, from beside this file, the first time a face to draw is on the screen: a
 * page without one fetches nothing. The box keeps its size, so the drawing replaces the letter without a jump. Faces
 * under 64 px (lists) stand still; the living one is only large (a profile, the person card). No dependency.
 */
(function (root) {
    'use strict';
    const ART_REV = { 'names.js': 'aa041d4995d5', 'name-art.js': '574631ff2e15' };
    const SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const nodeArt = typeof module !== 'undefined' && module.exports && typeof module.require === 'function' ? module.require('./name-art') : null;
    // The library's setting: 'names' since 4.599.0 (2027-01-01), on every site together (navbar.js holds the same default).
    const DEFAULT = 'names', MODES = ['letters', 'names'], LIVE = 64;
    const USERNAME = /^[A-Za-z0-9_]{3,24}$/, ANON = /^anon(_?\d*)$/i;
    const MARKS = /^(bot|agent|service|app|system)$/i, MARKED_ID = /^(agt_|bot_|svc[_:]|app[_:]|agent:|mod[_:])/;
    const art = () => (root && root.OVNameArt) || nodeArt;
    const https = (v) => typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v);
    const sizeOf = (n) => Math.max(16, Math.min(512, Math.round(Number(n) || 40)));

    function mode() {
        const d = typeof document !== 'undefined' && document.documentElement;
        const m = d && d.getAttribute('data-ov-faces');
        return MODES.includes(m) ? m : DEFAULT;
    }
    /** The name whose drawing this person wears, or null when they keep what they have. */
    function nameOf(p, o = {}) {
        if (!p || typeof p !== 'object') return null;
        if (!o.broken && (https(p.avatar_url) || https(p.avatar))) return null;
        if (p.is_anon || p.anon_number != null || ANON.test(String(p.id || ''))) return null;
        if (p.is_bot || p.bot === true || p.is_agent || p.is_service) return null;
        if (['kind', 'type', 'account_type', 'actor_type'].some((k) => MARKS.test(String(p[k] || '')))) return null;
        if (MARKED_ID.test(String(p.subject || p.id || ''))) return null;
        const n = String(p.username || '').replace(/^@/, '');
        return USERNAME.test(n) && !ANON.test(n) ? n : null;
    }
    /** The drawing as markup: still under 64 px, living (its own motion, no script) from there. */
    function svg(p, o = {}) {
        const A = art(), name = nameOf(p, o), size = sizeOf(o.size);
        if (!A || !name || (MODES.includes(o.faces) ? o.faces : mode()) !== 'names') return '';
        return A.art(name, { size, still: !(size >= LIVE) });
    }

    const waiting = new Set();
    let io = null, loading = null;
    function paint(el, p, o = {}) {
        const name = nameOf(p, o);
        if (!el || typeof el.setAttribute !== 'function' || !name || mode() !== 'names') return false;
        if (el.getAttribute('data-ov-face') === name && el.hasAttribute('data-ov-face-drawn')) return true;
        el.setAttribute('data-ov-face', name);
        el.removeAttribute('data-ov-face-drawn');
        el.__ovFace = { name, size: Number(o.size) || 0 };
        if (root && root.OVNameArt) draw(el); else watch(el);
        return true;
    }
    function draw(el) {
        const f = el.__ovFace, A = root && root.OVNameArt;
        waiting.delete(el);
        if (!f || !A || el.getAttribute('data-ov-face') !== f.name) return;
        const size = sizeOf(f.size || el.clientWidth);
        if (el.tagName === 'IMG') el.src = 'data:image/svg+xml,' + encodeURIComponent(A.art(f.name, { size, still: true }));
        else {
            if (size >= LIVE) A.mount(el, f.name, { size }); else el.innerHTML = A.art(f.name, { size, still: true });
            const s = el.querySelector('svg');
            if (s) s.style.cssText = 'display:block;width:100%;height:100%;border-radius:inherit';
        }
        el.setAttribute('data-ov-face-drawn', '');
    }
    // Late: only once a face to draw is on the screen, and only once.
    function watch(el) {
        waiting.add(el);
        if (typeof root.IntersectionObserver !== 'function') { load(); return; }
        if (!io) io = new root.IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) load(); });
        io.observe(el);
    }
    function load() {
        if (loading) return loading;
        const at = /^(https?:\/\/[^?#]*\/)/.exec(SELF), base = at ? at[1] : '/shared/';
        const one = (file, have) => have ? null : new Promise((ok, no) => {
            const s = document.createElement('script');
            s.src = base + file + (ART_REV[file] ? '?v=' + ART_REV[file] : '');
            s.async = true; s.onload = ok; s.onerror = no;
            document.head.appendChild(s);
        });
        loading = Promise.all([one('names.js', root.OVNames), one('name-art.js', root.OVNameArt)]).then(() => {
            if (io) io.disconnect();
            io = null;
            for (const el of [...waiting]) draw(el);
        }, () => { /* the letters stay */ });
        return loading;
    }

    const api = { paint, nameOf, svg, mode, load, DEFAULT, LIVE };
    if (root) root.OVFaces = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
