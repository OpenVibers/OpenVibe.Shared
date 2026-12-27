/* purse.js — the balances in the bar as one pill (4.189.0). The owner, 2026-11-10: "we just show one, but it can
   animate between all three, especially when you spend some … first load it should scroll through them all, or every once
   in a while … a custom animation for gaining and losing, with coins coming out of it … nice icons that are animated,
   designed for the three currencies … it only needs to show the things you have."

   navbar.js draws the pill (#openvibe-chips-all: one .ovnav-chip-mini per balance the person has, the first one showing)
   and loads this file beside itself. This file gives each currency its own drawn icon, rolls the pill through the
   balances on the first page of a visit and now and then after, and, when a balance changes, turns to it, counts the
   number up or down and sends a few of its pieces in or out. catchUp reads the person's change window.

   OpenVibePurse.mount(button)   the pill, after each draw of the bar
   OpenVibePurse.set(id, value)  a balance changed ('coins', '1,234')
   OpenVibePurse.icon(id, size)  the currency's icon as SVG text ('coins' | 'vibes' | 'balance'), for other surfaces
   OpenVibePurse.play(id, delta) the gain or spend effect at the bar's pill
   OpenVibePurse.burst(el, id, delta)        the same effect at any element: a buy button, a card, a tip
   OpenVibePurse.count(el, from, to, format) count a number from one value to another
   A holder with data-purse="coins|vibes|balance" has the currency's colour as --pc; .ovp-play plays its icon's move. */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    // END network origin policy
    const CSS_REV = { 'purse.css': '44c76662b4e4' };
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

    if (!root || !root.document || root.OpenVibePurse) return;
    const doc = root.document;
    const svg = (size, body) => `<svg class="ovp-ic" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
    // Each icon: the currency's colour as its body (--pc), the detail cut in a darker mix of it, one light edge.
    const ICONS = {
        // OpenCoins: a coin with the network's ring struck in it.
        coins: '<g class="ovp-spin"><circle cx="12" cy="12" r="9.6" fill="var(--pc)"/><circle cx="12" cy="12" r="9.6" fill="none" stroke="var(--pd)" stroke-width="1.3" opacity=".55"/><circle cx="12" cy="12" r="4.4" fill="none" stroke="var(--pd)" stroke-width="2.5"/><path d="M5.6 9.2a7 7 0 0 1 4.6-4.1" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".7"/></g>',
        // Vibes: a cut gem (bought, then given).
        vibes: '<g class="ovp-gem"><path d="M7.2 3.6h9.6l4.4 5.6L12 21 2.8 9.2z" fill="var(--pc)" stroke="var(--pc)" stroke-width="1.6" stroke-linejoin="round"/><path d="M2.8 9.2h18.4M8.9 9.2 12 20.4l3.1-11.2M7.2 3.6l1.7 5.6L12 3.6l3.1 5.6 1.7-5.6" fill="none" stroke="var(--pd)" stroke-width="1.25" stroke-linejoin="round" opacity=".8"/><path class="ovp-glint" d="M6.3 7.3 8 5.2" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".75"/></g>',
        // The money balance: a note with a round seal.
        balance: '<g class="ovp-note"><rect x="2.2" y="5.6" width="19.6" height="12.8" rx="3.2" fill="var(--pc)"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="var(--pd)" stroke-width="2.1"/><path d="M5.6 9.2v.01M18.4 14.8v.01" stroke="var(--pd)" stroke-width="2.2" stroke-linecap="round"/><path d="M5 8.4h3.4" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity=".6"/></g>',
        'channel-points': '<path d="m12 2.5 2.8 6.6 7.1.6-5.4 4.7 1.7 7-6.2-3.7-6.2 3.7 1.7-7-5.4-4.7 7.1-.6z" fill="var(--pc)" stroke="var(--pd)" stroke-width="1.2"/>',
    };

    const num = (v) => { const s = v == null ? '' : String(v).trim(); if (!/^-?[\d,]+(\.\d+)?$/.test(s)) return null; const n = Number(s.replace(/,/g, '')); return isFinite(n) ? n : null; };
    /** 160774 → "161k" (the same short form the bar writes). */
    function short(n) {
        const a = Math.abs(n);
        if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
        if (a >= 1e4) return `${Math.round(n / 1e3)}k`;
        if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
        return String(Math.round(n));
    }
    const motion = () => { const m = doc.documentElement.getAttribute('data-ov-motion'); return m === 'off' ? 0 : m === 'reduced' ? .35 : 1; };
    const seen = () => { try { return root.sessionStorage.getItem('ovp-toured') === '1'; } catch { return true; } };
    const markSeen = () => { try { root.sessionStorage.setItem('ovp-toured', '1'); } catch { /* a private window: it tours again */ } };

    let btn = null, minis = [], home = 0, at = 0, timers = [], last = {}, busy = false;
    const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const visible = () => btn && btn.isConnected && !doc.hidden && btn.getClientRects().length > 0;

    function style() { cssLink('ovp-style', 'purse.css', CSS_REV['purse.css'], doc); }
    /** Turn the pill to one balance: the one showing leaves upward, the next comes up from below. */
    function show(i) {
        if (!minis.length) return; i = ((i % minis.length) + minis.length) % minis.length;
        if (i === at && minis[i].classList.contains('is-on')) return;
        const out = minis[at];
        minis.forEach((m) => m.classList.remove('is-out'));
        if (out && out !== minis[i]) { out.classList.remove('is-on'); out.classList.add('is-out'); later(() => out.classList.remove('is-out'), 520); }
        minis[i].classList.add('is-on'); at = i;
    }
    /** Now and then the pill turns to the next balance for a few seconds, then back to the largest. */
    function idle() {
        if (minis.length < 2) return;
        let next = home;
        const tick = () => {
            if (!btn || !btn.isConnected) return;
            if (!busy && visible()) { next = (next + 1) % minis.length; if (next === home) next = (next + 1) % minis.length; show(next); later(() => { if (!busy) show(home); }, 3600); }
            later(tick, 42000);
        };
        later(tick, 42000);
    }
    /** The first page of a visit: each balance in turn, ending on the largest. */
    function tour() {
        if (minis.length < 2 || seen()) return idle();
        markSeen();
        let i = 0;
        const step = () => { if (busy) return idle(); i += 1; if (i < minis.length) { show(i); later(step, 2300); } else { show(home); idle(); } };
        later(step, 2600);
    }
    function mount(el) {
        if (!el || !el.querySelectorAll) return;
        style(); clear(); busy = false;
        btn = el; minis = Array.from(el.querySelectorAll('.ovnav-chip-mini')); home = 0; at = 0; last = {};
        el.classList.add('is-purse');
        minis.forEach((m, i) => {
            const id = m.getAttribute('data-chip-mini');
            last[id] = num(m.getAttribute('data-v'));
            if (ICONS[id]) {
                m.setAttribute('data-purse', id);
                const old = m.querySelector('.ovnav-ic, .ovp-ic'); const holder = doc.createElement('span'); holder.innerHTML = svg(19, ICONS[id]);
                if (old) old.replaceWith(holder.firstChild); else m.insertBefore(holder.firstChild, m.firstChild);
            }
            m.classList.toggle('is-on', i === 0); m.classList.remove('is-out');
        });
        tour();
    }
    /** A few of the currency's pieces: into the pill from below on a gain, out of it and down on a spend. */
    function pieces(id, rect, gain, k, at) {
        if (!ICONS[id] || typeof doc.body.animate !== 'function' || k === 0) return;
        // at: { x, y } where the pieces meet (the pill's icon by default), host: the layer they are drawn in, up: they fly above it.
        const cx = at && at.x != null ? at.x : rect.left + 14, cy = at && at.y != null ? at.y : rect.top + rect.height / 2, n = k < 1 ? 3 : 7, host = (at && at.host) || doc.body, sign = at && at.up ? -1 : 1;
        for (let i = 0; i < n; i += 1) {
            const b = doc.createElement('span'); b.className = 'ovp-bit'; b.setAttribute('data-purse', id); b.innerHTML = svg(13, ICONS[id]);
            host.appendChild(b);
            const spread = ((i / (n - 1)) - .5) * 2, dx = spread * 34 * k + (Math.random() - .5) * 10, dy = sign * (38 + Math.random() * 26) * k, turn = (Math.random() - .5) * 260 * k;
            const far = `translate(${cx - 6 + dx}px, ${cy - 6 + dy}px) rotate(${turn}deg) scale(.9)`, near = `translate(${cx - 6}px, ${cy - 6}px) rotate(0deg) scale(.55)`;
            const mid = `translate(${cx - 6 + dx * .7}px, ${cy - 6 + dy * (gain ? .75 : .25) - (gain ? 0 : 9 * k)}px) rotate(${turn / 2}deg) scale(1)`;
            const frames = gain ? [{ transform: far, opacity: 0 }, { transform: mid, opacity: 1, offset: .3 }, { transform: near, opacity: .9, offset: .92 }, { transform: near, opacity: 0 }]
                : [{ transform: near, opacity: 0 }, { transform: mid, opacity: 1, offset: .28 }, { transform: far, opacity: 0 }];
            const a = b.animate(frames, { duration: gain ? 760 : 900, delay: i * (gain ? 55 : 40), easing: gain ? 'cubic-bezier(.5,0,.3,1)' : 'cubic-bezier(.2,.6,.5,1)', fill: 'both' });
            const done = () => b.remove(); a.onfinish = done; a.oncancel = done; setTimeout(done, 2200);
        }
    }
    /** "+15" or "−200" under the pill: it rises into the pill on a gain and falls away on a spend. */
    function delta(id, rect, d, k, at) {
        if (typeof doc.body.animate !== 'function') return;
        const host = (at && at.host) || doc.body, up = !!(at && at.up);
        const t = doc.createElement('span'); t.className = 'ovp-delta'; t.setAttribute('data-purse', id);
        t.textContent = `${d > 0 ? '+' : '−'}${Math.abs(d) >= 1e4 ? short(Math.abs(d)) : Math.abs(d).toLocaleString()}`;
        host.appendChild(t);
        const x = Math.max(6, Math.min(root.innerWidth - t.offsetWidth - 6, rect.left + rect.width / 2 - t.offsetWidth / 2)), y = up ? rect.top - t.offsetHeight - 6 : rect.bottom + 6, m = (up ? -16 : 16) * (k || .01);
        const frames = d > 0 ? [{ transform: `translate(${x}px, ${y + m}px)`, opacity: 0 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: .22 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: .78 }, { transform: `translate(${x}px, ${y - m * .6}px) scale(.9)`, opacity: 0 }]
            : [{ transform: `translate(${x}px, ${y - m * .5}px)`, opacity: 0 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: .22 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: .75 }, { transform: `translate(${x}px, ${y + m}px)`, opacity: 0 }];
        const a = t.animate(frames, { duration: 1900, easing: 'ease-out', fill: 'both' });
        const done = () => t.remove(); a.onfinish = done; a.oncancel = done; setTimeout(done, 2600);
    }
    function play(id, d) {
        if (!btn || !visible() || !d || motion() === 0) return false;
        const i = minis.findIndex((m) => m.getAttribute('data-chip-mini') === id);
        const k = motion(), rect = btn.getBoundingClientRect();
        busy = true; clear(); if (i >= 0) show(i);
        btn.style.setProperty('--pf', i >= 0 ? root.getComputedStyle(minis[i]).getPropertyValue('--pc') || 'currentColor' : 'currentColor');
        btn.classList.remove('is-gain', 'is-loss'); void btn.offsetWidth; btn.classList.add(d > 0 ? 'is-gain' : 'is-loss');
        if (k === 1) pieces(id, rect, d > 0, k); delta(id, rect, d, k);
        later(() => { btn.classList.remove('is-gain', 'is-loss'); }, 1500);
        later(() => { busy = false; show(home); idle(); }, 3400);
        return true;
    }
    /**
     * The gain or spend effect at any element (4.190.0): the currency's pieces fly into it (a gain) or out of it (a
     * spend) and the amount shows beside it. It works inside an open dialog, and goes upward near the bottom of the
     * screen. burst(button, 'coins', -200) when someone spends; burst(card, 'vibes', 50) when they receive.
     */
    function burst(el, id, d) {
        if (!el || !el.getBoundingClientRect || !d || !ICONS[id]) return;
        style();
        const rect = el.getBoundingClientRect(); if (!rect.width) return;
        const icon = el.querySelector && el.querySelector('.ovp-ic'), ir = icon ? icon.getBoundingClientRect() : rect;
        const at = { x: ir.left + ir.width / 2, y: ir.top + ir.height / 2, host: (el.closest && el.closest('dialog[open]')) || doc.body, up: rect.bottom > root.innerHeight - 110 };
        const k = motion();
        pieces(id, rect, d > 0, k, at); delta(id, rect, d, k, at);
    }
    /** Count a number from what it was to what it is: in the bar's short form, or with the format given. */
    function count(el, from, to, fmt) {
        if (!el || typeof root.requestAnimationFrame !== 'function') return;
        if (motion() === 0) { el.textContent = (fmt || short)(to); return; }
        const t0 = root.performance.now(), ms = 800;
        const step = (t) => { const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3); if (!el.isConnected) return; el.textContent = (fmt || short)(p < 1 ? from + (to - from) * e : to); if (p < 1) root.requestAnimationFrame(step); };
        root.requestAnimationFrame(step);
    }
    function set(id, value) {
        const n = num(value), was = last[id];
        last[id] = n;
        if (!btn || n == null || was == null || n === was) return;
        const m = minis.find((x) => x.getAttribute('data-chip-mini') === id); if (!m) return;
        m.setAttribute('data-v', String(value));
        play(id, n - was); count(m.querySelector('.ovnav-chip-mv'), was, n);
    }
    let recent = null, recentUser = null, running = null, runningUser = null;
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    function recentChanges(user) {
        const id = user || recentUser;
        if (!id) return null;
        if (recent && id === recentUser) return recent;
        try { return JSON.parse(root.sessionStorage.getItem(`ovp-changes:${id}`) || 'null'); } catch { return null; }
    }
    async function catchUp(options = {}) {
        const { frameBase = 'https://openvibe.network/api/frame', token, user, streamer, valid } = options;
        if (!user || typeof root.fetch !== 'function') return;
        if (recentUser !== user) recent = null;
        recentUser = user;
        if (running) return runningUser === user ? running : running.then(() => catchUp(options));
        runningUser = user;
        // 4.341.0: a null frameBase (the navbar's default) skipped the default above, and "null/wallet/changes" was
        // asked of the page's own site (Live, Restream, Network: ~40 404s a day). Only an absolute address is used.
        const base = (/^https?:\/\//.test(String(frameBase || '')) ? String(frameBase) : 'https://openvibe.network/api/frame').replace(/\/+$/, '');
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const credentials = token ? 'omit' : 'include';
        const channel = /^[1-9]\d{0,15}$/.test(String(streamer || '')) ? String(streamer) : '';
        const url = `${base}/wallet/changes${channel ? `?streamer=${channel}` : ''}`;
        running = (async () => {
            let answer;
            try {
                const response = await ovNetworkFetch((...args) => root.fetch(...args), url, { headers, credentials });
                if (!response.ok) return;
                answer = await response.json();
            } catch { return; }
            if (!answer || typeof answer !== 'object' || (valid && !valid())) return;
            const order = [['opencoins', 'coins'], ['vibes', 'vibes'], ['channel_points', 'channel-points']];
            const changed = order.filter(([name]) => answer[name] && Number.isSafeInteger(Number(answer[name].net)) && Number(answer[name].net) !== 0 && answer[name].cursor != null);
            if (!changed.length) return;
            recent = answer; recentUser = user;
            try { root.sessionStorage.setItem(`ovp-changes:${user}`, JSON.stringify(answer)); } catch { /* closed storage */ }
            for (const [name, id] of changed) {
                const part = answer[name], cursor = String(part.cursor);
                const guard = `ovp-read:${user}:${name}:${name === 'channel_points' ? channel : ''}`;
                let previous = null; try { previous = root.sessionStorage.getItem(guard); } catch { /* closed storage */ }
                if ((valid && !valid()) || previous === cursor || (motion() !== 0 && !visible())) continue;
                if (motion() !== 0) play(id, Number(part.net));
                try { root.sessionStorage.setItem(guard, cursor); } catch { /* closed storage */ }
                try {
                    await ovNetworkFetch((...args) => root.fetch(...args), `${base}/wallet/changes/read`, { method: 'PUT', credentials, headers: { ...headers, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ currency: id === 'coins' ? 'opencoins' : id, cursor: part.cursor, ...(id === 'channel-points' ? { streamer: Number(channel) } : {}) }) });
                } catch { /* the server's read state will be retried on the next visit */ }
                if (changed.at(-1)[0] !== name) await pause(700);
            }
        })().finally(() => { running = null; runningUser = null; });
        return running;
    }
    root.OpenVibePurse = { mount, set, play, burst, count, catchUp, recentChanges, icon: (id, size) => { style(); return ICONS[id] ? svg(size || 20, ICONS[id]) : ''; }, ids: Object.keys(ICONS) };
    if (root.__ovPursePending) { const pending = root.__ovPursePending; delete root.__ovPursePending; catchUp(pending); }
    const now = doc.getElementById('openvibe-chips-all'); if (now) mount(now);
})(typeof window !== 'undefined' ? window : null);
