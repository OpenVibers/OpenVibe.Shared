/* openvibe-shared/live-mode.js — Live mode: while you are live (on OpenVibe, Twitch, Kick or YouTube), every OpenVibe site
 * covers what its pages mark data-ov-private="mail|message|key|code|address|money|name". <html data-ov-live-mode> is the
 * one signal and theme-loader.css the look, so a cover kept from the last visit is on before the first paint (theme-first.js
 * reads ov_live_cover). The choice is the display setting `cover` (auto: while live; always; never), kept with the others.
 * Live or not is asked from Network at most once a minute for every tab of a site; a page with a realtime connection can
 * push it sooner: document.dispatchEvent(new CustomEvent('ov:live-now', { detail: { live: true } })).
 * A quiet mark beside your picture says so and holds the choice; a tap on a covered thing shows that one for 15 seconds.
 * navbar.js loads this for a signed-in person when a site sets liveMode: true.
 *   OVLiveMode.start({ apiBase, token, subject }) · stop() · choose('auto'|'always'|'never') · state() */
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
    if (typeof document === 'undefined' || root.OVLiveMode) return;
    const ASK_MS = 60000, QUIET_MS = 10 * 60000, SHOW_MS = 15000;
    const NOW_KEY = 'ov_live_now', FLAG_KEY = 'ov_live_cover', ATTR = 'data-ov-live-mode';
    const SAY = 'Live: private things are covered';
    const CHOICES = [['auto', 'While I am live'], ['always', 'Always'], ['never', 'Never']];
    const html = document.documentElement;
    const CSS_SELF = (document.currentScript && document.currentScript.src) || '';
    const CSS_REV = { 'live-mode.css': '67a341028506', 'theme-loader.css': '836e1c109ed1' };
    let o = null, live = false, timer = null, pop = null, watch = null, shown = null;

    const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
    const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };
    const display = () => root.OpenVibeThemeLoader && root.OpenVibeThemeLoader.display;

    function choice() {
        const d = display() ? display().get() : (read('ov_display') || {});
        return d.cover === 'always' || d.cover === 'never' ? d.cover : 'auto';
    }
    function choose(c) {
        if (!CHOICES.some((x) => x[0] === c)) return;
        if (display()) display().set({ cover: c });
        else { const at = Date.now(); write('ov_display', Object.assign(read('ov_display') || {}, { cover: c, at, cat: at })); }
        apply();
    }
    /** Network's answer, or Live's shape ({ openvibe, twitch, kick, youtube }): live anywhere. null when the body says
     *  neither (null, an array, a string, an object without one of them): no answer, so the last state stays. */
    const PLACES = ['live', 'openvibe', 'twitch', 'kick', 'youtube'];
    const liveIn = (b) => (b && typeof b === 'object' && !Array.isArray(b) && PLACES.some((k) => typeof b[k] === 'boolean')
        ? PLACES.some((k) => b[k] === true) : null);

    function apply() {
        const c = choice();
        const why = c === 'always' ? 'always' : c === 'auto' && o && live ? 'live' : null;
        if (why) { html.setAttribute(ATTR, why); cssOnce('ov-display-css', 'theme-loader.css'); } else html.removeAttribute(ATTR);
        write(FLAG_KEY, why ? 1 : 0);   // 0: not covered here, so theme-first.js holds no first-visit cover (nobody's data)
        if (!why && shown) hide(shown);
        reach(!!why);
        paintMark();
    }
    // A covered thing that is not a control gets a tab stop while covered, so a key shows it too.
    function reach(on) {
        const all = document.querySelectorAll(on ? '[data-ov-private]:not(a,button,input,textarea,select,[tabindex])' : '[data-ov-lm-tab]');
        for (const el of all) { if (on) { el.setAttribute('tabindex', '0'); el.setAttribute('data-ov-lm-tab', ''); } else { el.removeAttribute('tabindex'); el.removeAttribute('data-ov-lm-tab'); } }
        if (on && !watch && root.MutationObserver && document.body) {
            let queued = false;
            watch = new root.MutationObserver(() => { if (!queued) { queued = true; root.setTimeout(() => { queued = false; if (html.hasAttribute(ATTR)) reach(true); }, 50); } });
            watch.observe(document.body, { childList: true, subtree: true });
        } else if (!on && watch) { watch.disconnect(); watch = null; }
    }

    function show(el) {
        if (shown && shown !== el) hide(shown);
        shown = el;
        el.setAttribute('data-ov-shown', '');
        root.clearTimeout(el.__ovLm);
        el.__ovLm = root.setTimeout(() => hide(el), SHOW_MS);
    }
    function hide(el) { root.clearTimeout(el.__ovLm); el.removeAttribute('data-ov-shown'); if (shown === el) shown = null; }
    const covered = (t) => {
        const el = html.hasAttribute(ATTR) && t && t.closest ? t.closest('[data-ov-private]') : null;
        return el && !el.hasAttribute('data-ov-shown') ? el : null;
    };
    // The first tap on a covered thing shows it and does nothing else (a covered link opens on the next tap); a field
    // still takes the focus, so a covered draft can be written in.
    document.addEventListener('click', (e) => {
        const el = covered(e.target);
        if (!el) return;
        show(el);
        if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = covered(e.target);
        if (!el || el !== e.target || /^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
        e.preventDefault();
        show(el);
    }, true);

    // ── Live or not: one question a minute for every tab of this site, a quiet ten minutes when Network has no answer ──
    function heard(on) { if (live !== on) { live = on; apply(); } }
    function ask() {
        root.clearTimeout(timer); timer = null;
        if (!o || !o.ask || document.hidden) return;   // a hidden tab asks again when it is seen
        const s = o.subject, k = read(NOW_KEY), mine = k && k.s === s, age = mine ? Date.now() - Number(k.at || 0) : Infinity;
        const wait = mine && k.quiet ? QUIET_MS : ASK_MS;
        if (age < wait) { if (mine) heard(!!k.live); timer = root.setTimeout(ask, Math.max(1000, wait - age + 50)); return; }
        // No answer for this person here yet: a cover already on (kept, carried, a signed-in first visit) holds until one.
        const last = mine ? !!k.live : live;
        write(NOW_KEY, { s, at: Date.now(), live: last });   // the minute is taken: another tab waits for this answer
        const tok = typeof o.token === 'function' ? o.token() : o.token;
        const asked = o;
        ovFetch(o.apiBase + '/api/v1/me/live-now', { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, credentials: 'omit', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
            .then((b) => { if (o !== asked) return; const on = liveIn(b); if (on === null) return heard(last); write(NOW_KEY, { s, at: Date.now(), live: on }); heard(on); },
                (st) => {
                    if (o !== asked) return;
                    // Network cannot answer yet: what it last said stands, a cover only held for an answer is lifted.
                    if (st === 404 || st === 501) { const was = !!(mine && k.live); write(NOW_KEY, { s, at: Date.now(), live: was, quiet: 1 }); return heard(was); }
                    heard(last);
                })
            .finally(() => { if (o === asked && !timer) timer = root.setTimeout(ask, ASK_MS); });
    }
    document.addEventListener('ov:live-now', (e) => {
        if (!o || !e.detail || typeof e.detail.live !== 'boolean') return;
        write(NOW_KEY, { s: o.subject, at: Date.now(), live: e.detail.live });
        heard(e.detail.live);
    });
    root.addEventListener('storage', (e) => {
        if (!o) return;
        if (e.key === NOW_KEY) { const k = read(NOW_KEY); if (k && k.s === o.subject) heard(!!k.live); }
        if (e.key === 'ov_display') apply();
    });
    root.addEventListener('ov:display', () => { if (o) apply(); });
    document.addEventListener('visibilitychange', () => { if (o && !document.hidden) ask(); });

    // ── The mark beside your picture, and its three choices ──
    // The cover is theme-loader.css's (in force before the first paint where shell.firstPaint() or theme-first.js put
    // it); a page whose loader has not linked it yet gets it here. The mark's own look is live-mode.css.
    function cssOnce(id, file) {
        if (document.getElementById(id)) return;
        const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (CSS_REV[file] ? '?v=' + CSS_REV[file] : '');
        document.head.appendChild(l);
    }
    function paintMark() {
        const why = html.getAttribute(ATTR), pic = document.querySelector('.ovnav-avatar-wrap');
        let m = document.getElementById('ov-live-mark');
        if (!why || !pic) { if (m) m.remove(); closePop(); return; }
        cssOnce('ov-live-mode-css', 'live-mode.css');
        if (!m) {
            m = document.createElement('button');
            m.type = 'button'; m.id = 'ov-live-mark'; m.className = 'ovlm-mark';
            m.setAttribute('aria-label', SAY); m.setAttribute('aria-haspopup', 'dialog'); m.setAttribute('aria-expanded', 'false');
            m.setAttribute('data-ov-tip', SAY);
            const G = root.OVGlyphs;
            if (G && G.icon) m.appendChild(G.icon('eye-off')); else m.innerHTML = '<i data-ov-icon="eye-off" aria-hidden="true"></i>';
            m.addEventListener('click', () => (pop ? closePop() : openPop(m)));
        }
        if (m.nextElementSibling !== pic) pic.parentNode.insertBefore(m, pic);
    }
    function openPop(m) {
        pop = document.createElement('div');
        pop.className = 'ovlm-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Live mode');
        pop.innerHTML = '<p class="ovlm-say"></p><p class="ovlm-how">Tap a covered thing to see it for 15 seconds.</p><div class="ovlm-opts" role="radiogroup" aria-label="Cover private things"></div>';
        pop.querySelector('.ovlm-say').textContent = SAY;
        const box = pop.querySelector('.ovlm-opts'), c = choice();
        for (const [v, label] of CHOICES) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ovlm-opt'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(v === c));
            b.textContent = label;
            b.addEventListener('click', () => { choose(v); closePop(); });
            box.appendChild(b);
        }
        document.body.appendChild(pop);
        const r = m.getBoundingClientRect();
        pop.style.top = Math.round(r.bottom + 8) + 'px';
        m.setAttribute('aria-expanded', 'true');
        (box.querySelector('[aria-checked="true"]') || box.firstChild).focus();
        root.setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
        document.addEventListener('keydown', onKey, true);
    }
    function closePop() {
        if (!pop) return;
        pop.remove(); pop = null;
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', onKey, true);
        const m = document.getElementById('ov-live-mark');
        if (m) { m.setAttribute('aria-expanded', 'false'); m.focus(); }
    }
    const outside = (e) => { if (pop && !pop.contains(e.target) && e.target.id !== 'ov-live-mark' && !(e.target.closest && e.target.closest('#ov-live-mark'))) closePop(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closePop(); } };

    const api = {
        /** Idempotent: navbar.js calls it on every render of the bar. Another person starts again. */
        start(opts) {
            const next = opts && typeof opts.subject === 'string' && opts.subject ? opts : null;
            if (!next) return api.stop();
            const base = String(next.apiBase || 'https://openvibe.network').replace(/\/+$/, '');
            if (o && o.subject === next.subject && o.ask === (next.ask !== false)) { o.apiBase = base; o.token = next.token; }
            else {
                o = { apiBase: base, token: next.token, subject: next.subject, ask: next.ask !== false };
                // What Network said for this person, or, before it has said anything here, a cover already on holds.
                const k = read(NOW_KEY);
                live = !!(o.ask && (k && k.s === o.subject ? k.live : html.getAttribute(ATTR) === 'on' || read(FLAG_KEY) === 1));
                ask();
            }
            apply();
            return api;
        },
        /** Signed out: nothing of the last person's is kept (ov_live_cover 0 says only "not covered"); Always still covers. */
        stop() { o = null; live = false; root.clearTimeout(timer); timer = null; write(NOW_KEY, null); apply(); return api; },
        choose,
        state: () => ({ choice: choice(), live, on: html.getAttribute(ATTR) }),
    };
    root.OVLiveMode = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
