/*
 * ov-gate.js (4.418.0): one-time confirmations, for any OpenVibe site. The owner (12-12): "show 18+ streams on homepage
 * and elsewhere … just blur thumbnail if user hasn't confirmed they are 18 … a one time confirmation upon opening
 * something 18+ which saves to your account and local device … modular and reusable across sites and sdk/api enabled …
 * so it can be used for all sorts of things … a nice popover prompt … customized style, animations, and effects."
 *
 * A gate is a question asked once: "Are you 18 or older?", "Flashing lights ahead", "Graphic content", "Spoilers".
 * A page marks what sits behind one, and the person sees it blurred with the gate's badge until they pass it:
 *
 *   <a href="/@sam" data-ov-gate="adult"><img data-ov-gate-media …>…</a>   blurred until the person is past "adult"
 *   data-ov-gate="adult,flashing"     both, asked one after the other
 *   data-ov-gate-media                on the child to blur (the thumbnail, the <video>), else the element itself
 *   data-ov-gate-opened               the thing's own page (a player): ask at once, without waiting for a tap
 *
 * Tapping a covered thing asks in a popover beside it (a sheet from the bottom on a phone); "yes" uncovers every
 * thing behind that gate on the page and carries on where the tap was going (a link opens). The answer is kept on
 * this device at once and, when the person is signed in, on their OpenVibe account (Network
 * PUT /api/v1/me/confirmations/<kind>, network.confirmations@1), so one answer counts on every site and device.
 * Signed out, it is this device only; nothing made on a shared device is attached to an account later.
 *
 *   OVGate.define(kind, { badge, title, text, yes, no, cue, tone, remember, version })   a gate of your own
 *   OVGate.passed(kind[, el]) → boolean          OVGate.ask(kind, { anchor }) → Promise<boolean>
 *   OVGate.need(kind, { target }) → Promise<boolean>      cover `target` and ask now (a page that opens gated)
 *   OVGate.apply(root?)   OVGate.forget(kind)   OVGate.kinds()   events: 'ov-gate:pass' { kind } on document
 *
 * remember: 'account' (device and account; the default), 'device', 'session' (this tab), 'item' (this one thing only).
 * Words are the site's to change; the look follows the theme tokens (--bg-card, --text-primary, --accent …) and the
 * motion follows html[data-ov-motion] (calm moves less, off stops it).
 */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVGate) return;
    const doc = root.document;
    const STORE = 'ov_gates_v1';
    const ACCOUNT = 'ov_gates_account';
    const ACCOUNT_MS = 5 * 60 * 1000;
    const KINDS = new Map();
    let started = false;   // define() re-applies once the page is running
    const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>';
    const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const ALERT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/></svg>';
    const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

    function define(kind, spec) {
        if (!/^[a-z][a-z0-9-]{1,31}(\.[a-z0-9-]{1,40})?$/.test(String(kind))) throw new TypeError('OVGate.define: a kind is lower-case letters, digits and dashes');
        KINDS.set(kind, Object.assign({ badge: '!', title: 'Before you look', text: '', yes: 'Show it', no: 'Not now', cue: 'Tap to show', tone: 'warn', remember: 'account', version: 1 }, KINDS.get(kind) || {}, spec || {}));
        if (started) apply();
        return KINDS.get(kind);
    }
    define('adult', {
        badge: '18+', tone: 'adult', remember: 'account',
        title: 'Are you 18 or older?',
        text: 'This is marked 18+, for adults only. Confirm once and OpenVibe remembers it.',
        yes: 'Yes, I’m 18 or older', no: 'Not now', cue: 'Tap to confirm your age',
    });
    define('flashing', {
        badge: BOLT, tone: 'warn', remember: 'account',
        title: 'Flashing lights ahead',
        text: 'This has flashing or strobing light, which can affect people with photosensitive epilepsy.',
        yes: 'Show it', no: 'Not now', cue: 'Tap to show',
    });
    define('graphic', {
        badge: ALERT, tone: 'warn', remember: 'account',
        title: 'Graphic content',
        text: 'This shows graphic violence or injury.',
        yes: 'Show it', no: 'Not now', cue: 'Tap to show',
    });
    define('spoilers', {
        badge: EYE, tone: 'calm', remember: 'item',
        title: 'Spoilers ahead',
        text: 'This gives away a story. Show this one?',
        yes: 'Show it', no: 'Keep it hidden', cue: 'Spoilers · tap to show',
    });

    // ── what is remembered ───────────────────────────────────────────────────
    const read = (store, key) => { try { return JSON.parse(store.getItem(key) || 'null') || {}; } catch { return {}; } };
    const write = (store, key, v) => { try { store.setItem(key, JSON.stringify(v)); } catch { /* private mode: this page only */ } };
    let session = null;          // the navbar's { token, user, apiBase }
    let account = null;          // { kind: { confirmed_at } } from the account, when signed in
    const thisPage = new Set();  // passed on this page (when storage refuses)
    function passed(kind, el) {
        const spec = KINDS.get(kind);
        if (!spec) return true;   // an unknown gate is not a wall
        if (spec.remember === 'item') return !!(el && el.getAttribute('data-ov-gate-passed') === kind) || thisPage.has(kind + '@' + itemKey(el));
        if (thisPage.has(kind)) return true;
        if (spec.remember === 'session') return !!read(root.sessionStorage, STORE)[kind];
        const mine = read(root.localStorage, STORE)[kind];
        if (mine && (mine.v || 1) >= spec.version) return true;
        return !!(spec.remember === 'account' && account && account[kind]);
    }
    const itemKey = (el) => (el && (el.getAttribute('data-ov-gate-id') || el.getAttribute('href') || '')) || '';
    function remember(kind, el) {
        const spec = KINDS.get(kind);
        if (spec.remember === 'item') { if (el) el.setAttribute('data-ov-gate-passed', kind); thisPage.add(kind + '@' + itemKey(el)); return; }
        thisPage.add(kind);
        const store = spec.remember === 'session' ? root.sessionStorage : root.localStorage;
        const all = read(store, STORE);
        all[kind] = { at: new Date().toISOString(), v: spec.version };
        write(store, STORE, all);
        if (spec.remember === 'account') saveToAccount(kind);
    }
    function forget(kind) {
        thisPage.delete(kind);
        for (const store of [root.localStorage, root.sessionStorage]) { const all = read(store, STORE); delete all[kind]; write(store, STORE, all); }
        if (account) delete account[kind];
        const s = session;
        if (s && s.token) fetch(`${apiBase()}/api/v1/me/confirmations/${encodeURIComponent(kind)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${s.token}` }, credentials: 'omit' }).catch(() => {});
        try { root.sessionStorage.removeItem(ACCOUNT); } catch { /* */ }
        apply();
    }
    const apiBase = () => String((session && session.apiBase) || 'https://openvibe.network').replace(/\/+$/, '');
    async function saveToAccount(kind) {
        const s = session;
        if (!s || !s.token) return false;
        const headers = { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' };
        const body = JSON.stringify({ confirm: true, site: root.location ? root.location.hostname : '' });
        try {
            let r = await fetch(`${apiBase()}/api/v1/me/confirmations/${encodeURIComponent(kind)}`, { method: 'PUT', headers, body, credentials: 'omit' });
            // Before Network serves confirmations, 18+ goes to the account's own flag (the one OpenVibe.AI reads).
            if (r.status === 404 && kind === 'adult') r = await fetch(`${apiBase()}/api/v1/me/adult`, { method: 'PUT', headers, body: JSON.stringify({ confirm: true }), credentials: 'omit' });
            if (r.ok) { account = Object.assign(account || {}, { [kind]: { confirmed_at: new Date().toISOString() } }); cacheAccount(); }
            return r.ok;
        } catch { return false; }
    }
    function cacheAccount() {
        const subject = session && session.user && (session.user.subject_id || session.user.subject);
        write(root.sessionStorage, ACCOUNT, { subject, at: Date.now(), kinds: account || {} });
    }
    async function loadAccount(s) {
        session = s && s.token ? s : null;
        if (!session) { account = null; apply(); return; }
        const subject = session.user && (session.user.subject_id || session.user.subject);
        const c = read(root.sessionStorage, ACCOUNT);
        if (c && c.subject === subject && Date.now() - c.at < ACCOUNT_MS) { account = c.kinds || {}; settle(); return; }
        const headers = { Authorization: `Bearer ${session.token}` };
        try {
            const r = await fetch(`${apiBase()}/api/v1/me/confirmations`, { headers, credentials: 'omit' });
            if (r.ok) account = ((await r.json()) || {}).confirmations || {};
            else if (r.status === 404) {
                const a = await fetch(`${apiBase()}/api/v1/me/adult`, { headers, credentials: 'omit' });
                const body = a.ok ? await a.json() : null;
                account = body && body.adult ? { adult: { confirmed_at: body.confirmed_at } } : {};
            } else account = account || {};
        } catch { account = account || {}; }
        cacheAccount();
        settle();
    }
    /** What the account says counts on this device too (so a later signed-out visit still knows). */
    function settle() {
        if (account) {
            const all = read(root.localStorage, STORE);
            let changed = false;
            for (const kind of Object.keys(account)) {
                const spec = KINDS.get(kind);
                if (spec && spec.remember === 'account' && !all[kind]) { all[kind] = { at: account[kind].confirmed_at || new Date().toISOString(), v: spec.version, from: 'account' }; changed = true; }
            }
            if (changed) write(root.localStorage, STORE, all);
        }
        apply();
    }

    // ── covers ───────────────────────────────────────────────────────────────
    const SEL = '[data-ov-gate]';
    const kindsOf = (el) => String(el.getAttribute('data-ov-gate') || '').split(',').map((k) => k.trim()).filter((k) => KINDS.has(k));
    const mediaOf = (el) => el.querySelector('[data-ov-gate-media]') || el.querySelector('[data-ov-labels-media]') || el;
    function cover(el, kind) {
        const media = mediaOf(el);
        const had = media.querySelector(':scope > .ov-gate-cover');
        if (had && had.dataset.kind === kind) return;
        if (had) had.remove();
        const spec = KINDS.get(kind);
        media.classList.add('ov-gated');
        media.classList.remove('ov-gate-opening');
        if (root.getComputedStyle(media).position === 'static') media.style.position = 'relative';
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'ov-gate-cover';
        b.dataset.kind = kind;
        b.dataset.tone = spec.tone;
        const badge = doc.createElement('span');
        badge.className = 'ov-gate-badge';
        badge.innerHTML = /^</.test(spec.badge) ? spec.badge : '';
        if (!/^</.test(spec.badge)) badge.textContent = spec.badge;
        const cue = doc.createElement('span');
        cue.className = 'ov-gate-cue';
        cue.textContent = spec.cue;
        b.append(badge, cue);
        b.setAttribute('aria-label', `${spec.title} ${spec.cue}`);
        b.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            // Tapping the covered picture is opening it: once confirmed, go where the thing links (a card's link).
            const link = el.matches('a[href]') ? el : el.querySelector('a[href]');
            openFor(el, b, link && link.href && !e.metaKey && !e.ctrlKey ? link.href : null);
        });
        media.prepend(b);
        // A player under the cover stays still (a live stream that starts later included), sound and all.
        const v = media.tagName === 'VIDEO' ? media : media.querySelector('video');
        if (v) {
            if (!v.paused) { try { v.pause(); v.dataset.ovGatePaused = '1'; } catch { /* */ } }
            if (!v.__ovGateHold) {
                v.__ovGateHold = () => { if (el.getAttribute('data-ov-gate-state') === 'locked') { try { v.pause(); v.dataset.ovGatePaused = '1'; } catch { /* */ } } };
                v.addEventListener('play', v.__ovGateHold);
            }
        }
    }
    function uncover(el, animate) {
        const media = mediaOf(el);
        const b = media.querySelector(':scope > .ov-gate-cover');
        if (!b && !media.classList.contains('ov-gated')) return;
        // What the cover held still plays on once the gate opens.
        const v = media.tagName === 'VIDEO' ? media : media.querySelector('video');
        if (v && v.dataset.ovGatePaused === '1') { delete v.dataset.ovGatePaused; try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch { /* */ } }
        if (animate && !motionOff()) {
            media.classList.add('ov-gate-opening');
            if (b) b.classList.add('is-leaving');
            setTimeout(() => { if (b) b.remove(); media.classList.remove('ov-gated', 'ov-gate-opening'); }, 520);
        } else { if (b) b.remove(); media.classList.remove('ov-gated', 'ov-gate-opening'); }
    }
    const motionOff = () => doc.documentElement.getAttribute('data-ov-motion') === 'off' || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches && !doc.documentElement.getAttribute('data-ov-motion'));
    const asked = new WeakSet();
    function apply(scope, animate) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        const list = base.matches && base.matches(SEL) ? [base] : [...base.querySelectorAll(SEL)];
        for (const el of list) {
            const locked = kindsOf(el).filter((k) => !passed(k, el));
            el.setAttribute('data-ov-gate-state', locked.length ? 'locked' : 'open');
            if (locked.length) {
                cover(el, locked[0]);
                if (el.hasAttribute('data-ov-gate-opened') && !asked.has(el) && !current) { asked.add(el); setTimeout(() => openFor(el, null, null), 60); }
            } else uncover(el, animate);
        }
    }
    // A tap anywhere on a locked thing (its title link, its card) asks first, then carries on.
    doc.addEventListener('click', (e) => {
        const el = e.target && e.target.closest ? e.target.closest('[data-ov-gate-state="locked"]') : null;
        if (!el || e.defaultPrevented) return;
        if (e.target.closest('.ov-gate-cover')) return;
        e.preventDefault();
        e.stopPropagation();
        const link = e.target.closest('a[href]') || (el.matches('a[href]') ? el : null);
        openFor(el, el, link && link.href && !e.metaKey && !e.ctrlKey ? link.href : null);
    }, true);

    async function openFor(el, anchor, href) {
        for (const kind of kindsOf(el)) {
            if (passed(kind, el)) continue;
            const ok = await ask(kind, { anchor: anchor || mediaOf(el), el });
            if (!ok) return false;
        }
        if (href) root.location.assign(href);
        return true;
    }

    // ── the prompt ───────────────────────────────────────────────────────────
    let current = null;
    function ask(kind, opts) {
        opts = opts || {};
        const spec = KINDS.get(kind);
        if (!spec || passed(kind, opts.el)) return Promise.resolve(true);
        if (current) return current.kind === kind ? current.promise : current.promise.then(() => ask(kind, opts));
        injectCSS();
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        const before = doc.activeElement;
        const phone = root.matchMedia && root.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 900px)').matches;
        const layer = doc.createElement('div');
        layer.className = 'ov-gate-layer' + (phone ? ' is-sheet' : '');
        layer.dataset.tone = spec.tone;
        const id = 'ov-gate-' + Math.random().toString(36).slice(2, 8);
        const signed = !!(session && session.token);
        const where = spec.remember === 'account' ? (signed ? 'Remembered on this device and your OpenVibe account, on every OpenVibe site.' : 'Remembered on this device. Sign in and it counts on every device.')
            : spec.remember === 'device' ? 'Remembered on this device.' : spec.remember === 'session' ? 'Remembered until you close this tab.' : 'Only this one.';
        layer.innerHTML = '<div class="ov-gate-scrim"></div>'
            + `<div class="ov-gate-pop" role="dialog" aria-modal="true" aria-labelledby="${id}-t" aria-describedby="${id}-d">`
            + '<span class="ov-gate-arrow" aria-hidden="true"></span>'
            + '<div class="ov-gate-mark" aria-hidden="true"><span class="ov-gate-ring"></span><span class="ov-gate-ring is-2"></span><span class="ov-gate-sigil"></span></div>'
            + `<h2 class="ov-gate-title" id="${id}-t"></h2><p class="ov-gate-text" id="${id}-d"></p>`
            + '<div class="ov-gate-acts"><button type="button" class="ov-gate-yes"></button><button type="button" class="ov-gate-no"></button></div>'
            + '<p class="ov-gate-foot"></p></div>';
        const pop = layer.querySelector('.ov-gate-pop');
        const sigil = layer.querySelector('.ov-gate-sigil');
        if (/^</.test(spec.badge)) sigil.innerHTML = spec.badge; else sigil.textContent = spec.badge;
        layer.querySelector('.ov-gate-title').textContent = spec.title;
        layer.querySelector('.ov-gate-text').textContent = spec.text;
        const yes = layer.querySelector('.ov-gate-yes');
        const no = layer.querySelector('.ov-gate-no');
        yes.textContent = spec.yes;
        no.textContent = spec.no;
        layer.querySelector('.ov-gate-foot').textContent = where;
        doc.body.appendChild(layer);
        place(layer, pop, opts.anchor, phone);
        const onResize = () => place(layer, pop, opts.anchor, phone);
        root.addEventListener('resize', onResize);
        root.addEventListener('scroll', onResize, { passive: true, capture: true });
        requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('is-open')));
        try { yes.focus({ preventScroll: true }); } catch { yes.focus(); }
        const done = (ok) => {
            if (!current || current.layer !== layer) return;
            current = null;
            root.removeEventListener('resize', onResize);
            root.removeEventListener('scroll', onResize, { capture: true });
            doc.removeEventListener('keydown', onKey, true);
            const close = () => {
                layer.classList.remove('is-open');
                layer.classList.add('is-closing');
                setTimeout(() => layer.remove(), motionOff() ? 0 : 260);
                try { if (before && before.focus && before.isConnected) before.focus({ preventScroll: true }); } catch { /* */ }
            };
            if (ok) {
                remember(kind, opts.el);
                layer.classList.add('is-passed');
                sigil.innerHTML = CHECK;
                setTimeout(close, motionOff() ? 0 : 420);
                apply(null, true);
                doc.dispatchEvent(new CustomEvent('ov-gate:pass', { detail: { kind } }));
            } else close();
            resolve(ok);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); done(false); }
            if (e.key === 'Tab') {   // keep the focus on the two buttons
                const f = [yes, no];
                const i = f.indexOf(doc.activeElement);
                e.preventDefault();
                f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
            }
        };
        doc.addEventListener('keydown', onKey, true);
        yes.addEventListener('click', () => done(true));
        no.addEventListener('click', () => done(false));
        layer.querySelector('.ov-gate-scrim').addEventListener('click', () => done(false));
        current = { kind, layer, promise };
        return promise;
    }
    /** Beside the thing on a wide screen (below it, else above), centred without one, a bottom sheet on a phone. */
    function place(layer, pop, anchor, phone) {
        if (phone) return;
        const vw = root.innerWidth, vh = root.innerHeight;
        const w = Math.min(380, vw - 32);
        pop.style.width = w + 'px';
        const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
        if (!r || r.width === 0 || r.bottom < 0 || r.top > vh) { layer.classList.add('is-center'); pop.style.left = pop.style.top = ''; return; }
        layer.classList.remove('is-center');
        const h = pop.offsetHeight || 300;
        const below = r.bottom + 14 + h <= vh - 12;
        const above = r.top - 14 - h >= 12;
        let top = below ? r.bottom + 14 : above ? r.top - 14 - h : Math.max(12, (vh - h) / 2);
        const cx = r.left + r.width / 2;
        const left = Math.max(16, Math.min(vw - w - 16, cx - w / 2));
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
        layer.dataset.side = below ? 'below' : above ? 'above' : 'over';
        pop.style.setProperty('--ov-gate-arrow-x', Math.max(22, Math.min(w - 22, cx - left)) + 'px');
    }
    function need(kind, opts) {
        opts = opts || {};
        const target = opts.target || doc.body;
        if (target && target !== doc.body) {
            const kinds = new Set(kindsOf(target)); kinds.add(kind);
            target.setAttribute('data-ov-gate', [...kinds].join(','));
            apply(target);
        }
        return ask(kind, { anchor: null, el: target });
    }

    // ── look and motion ──────────────────────────────────────────────────────
    const CSS = `
.ov-gated{position:relative;overflow:hidden;isolation:isolate}
.ov-gated>:not(.ov-gate-cover){filter:blur(24px) saturate(.65) brightness(.8);transform:scale(1.06);transition:filter .5s cubic-bezier(.2,.8,.2,1),transform .5s cubic-bezier(.2,.8,.2,1)}
.ov-gated.ov-gate-opening>:not(.ov-gate-cover){filter:none;transform:none}
.ov-gate-cover{all:unset;box-sizing:border-box;position:absolute;inset:0;z-index:4;display:grid;place-content:center;justify-items:center;gap:8px;padding:12px;cursor:pointer;text-align:center;
  font:600 .82rem/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;background:radial-gradient(120% 90% at 50% 40%,rgba(8,10,18,.18),rgba(8,10,18,.62));transition:opacity .4s ease}
.ov-gate-cover.is-leaving{opacity:0}
.ov-gate-cover:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:-4px}
.ov-gate-badge{display:grid;place-items:center;min-width:46px;height:46px;padding:0 10px;border-radius:999px;font:800 1rem/1 system-ui,sans-serif;letter-spacing:.02em;color:#fff;
  background:var(--ov-gate-grad);box-shadow:0 0 0 1px rgba(255,255,255,.22) inset,0 8px 24px -6px var(--ov-gate-glow);transition:transform .2s cubic-bezier(.3,1.4,.5,1),box-shadow .2s ease}
.ov-gate-badge svg,.ov-gate-sigil svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.ov-gate-cue{max-width:22ch;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.34);font-size:.76rem;font-weight:600;letter-spacing:.01em;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.ov-gate-cover:hover .ov-gate-badge,.ov-gate-cover:focus-visible .ov-gate-badge{transform:scale(1.08);box-shadow:0 0 0 1px rgba(255,255,255,.3) inset,0 10px 30px -4px var(--ov-gate-glow)}
.ov-gate-cover,.ov-gate-layer{--ov-gate-grad:linear-gradient(135deg,#f59e0b,#ef4444);--ov-gate-glow:rgba(245,158,11,.55)}
.ov-gate-cover[data-tone=adult],.ov-gate-layer[data-tone=adult]{--ov-gate-grad:linear-gradient(135deg,#fb3b6b 0%,#c026d3 55%,#7c3aed 100%);--ov-gate-glow:rgba(217,70,239,.55)}
.ov-gate-cover[data-tone=calm],.ov-gate-layer[data-tone=calm]{--ov-gate-grad:linear-gradient(135deg,#38bdf8,#6366f1);--ov-gate-glow:rgba(99,102,241,.5)}
@media (max-width:420px){.ov-gate-badge{min-width:40px;height:40px;font-size:.9rem}.ov-gate-cue{font-size:.7rem}}
.ov-gate-layer{position:fixed;inset:0;z-index:2147483000;font:400 15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text-primary,#e8edf6)}
.ov-gate-scrim{position:absolute;inset:0;background:rgba(4,6,12,.5);-webkit-backdrop-filter:blur(6px) saturate(1.1);backdrop-filter:blur(6px) saturate(1.1);opacity:0;transition:opacity .26s ease}
.ov-gate-pop{position:absolute;box-sizing:border-box;width:min(380px,calc(100vw - 32px));padding:26px 22px 18px;border-radius:22px;text-align:center;
  background:radial-gradient(130% 70% at 50% -10%,color-mix(in srgb,var(--ov-gate-glow) 26%,transparent),transparent 62%),var(--bg-card,var(--bg-secondary,#0f1522));
  border:1px solid color-mix(in srgb,var(--text-primary,#e8edf6) 12%,transparent);box-shadow:0 30px 70px -20px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.03) inset;
  opacity:0;transform:translateY(var(--ov-gate-from,10px)) scale(.94);transform-origin:var(--ov-gate-arrow-x,50%) 0;transition:opacity .22s ease,transform .42s cubic-bezier(.2,1.25,.32,1)}
.ov-gate-layer[data-side=above] .ov-gate-pop{transform-origin:var(--ov-gate-arrow-x,50%) 100%;--ov-gate-from:-10px}
.ov-gate-layer.is-center .ov-gate-pop{left:50%;top:50%;translate:-50% -50%}
.ov-gate-layer.is-open .ov-gate-scrim{opacity:1}
.ov-gate-layer.is-open .ov-gate-pop{opacity:1;transform:none}
.ov-gate-layer.is-closing .ov-gate-pop{transition-duration:.18s,.22s;transform:scale(.97)}
.ov-gate-arrow{position:absolute;left:var(--ov-gate-arrow-x,50%);top:-7px;width:14px;height:14px;margin-left:-7px;rotate:45deg;background:inherit;border-left:1px solid color-mix(in srgb,var(--text-primary,#e8edf6) 12%,transparent);border-top:1px solid color-mix(in srgb,var(--text-primary,#e8edf6) 12%,transparent);display:none}
.ov-gate-layer[data-side=below] .ov-gate-arrow{display:block;background:var(--bg-card,var(--bg-secondary,#0f1522))}
.ov-gate-layer[data-side=above] .ov-gate-arrow{display:block;top:auto;bottom:-7px;rotate:225deg;background:var(--bg-card,var(--bg-secondary,#0f1522))}
.ov-gate-mark{position:relative;width:76px;height:76px;margin:0 auto 14px;display:grid;place-items:center}
.ov-gate-sigil{position:relative;z-index:2;display:grid;place-items:center;width:64px;height:64px;border-radius:50%;color:#fff;font:800 1.32rem/1 system-ui,sans-serif;letter-spacing:.01em;
  background:var(--ov-gate-grad);box-shadow:0 0 0 1px rgba(255,255,255,.25) inset,0 12px 32px -8px var(--ov-gate-glow);transition:transform .35s cubic-bezier(.3,1.6,.5,1)}
.ov-gate-sigil svg{width:28px;height:28px}
.ov-gate-ring{position:absolute;inset:6px;border-radius:50%;border:2px solid var(--ov-gate-glow);opacity:0;animation:ov-gate-ring 2.6s cubic-bezier(.2,.7,.3,1) infinite}
.ov-gate-ring.is-2{animation-delay:1.3s}
@keyframes ov-gate-ring{0%{transform:scale(.85);opacity:.7}100%{transform:scale(1.55);opacity:0}}
.ov-gate-layer.is-open .ov-gate-sigil{animation:ov-gate-pop .5s cubic-bezier(.3,1.6,.5,1) .06s both}
@keyframes ov-gate-pop{0%{transform:scale(.6) rotate(-8deg)}100%{transform:none}}
.ov-gate-layer.is-passed .ov-gate-sigil{transform:scale(1.12);background:linear-gradient(135deg,#22c55e,#10b981);box-shadow:0 0 0 1px rgba(255,255,255,.3) inset,0 0 36px -2px rgba(34,197,94,.65)}
.ov-gate-layer.is-passed .ov-gate-sigil svg path{stroke-dasharray:24;stroke-dashoffset:24;animation:ov-gate-check .34s ease-out forwards}
@keyframes ov-gate-check{to{stroke-dashoffset:0}}
.ov-gate-title{margin:0 0 6px;font-size:1.22rem;font-weight:750;line-height:1.25;letter-spacing:-.01em;text-wrap:balance;color:inherit}
.ov-gate-text{margin:0 auto 18px;max-width:32ch;color:var(--text-secondary,#a3afc2);font-size:.95rem}
.ov-gate-acts{display:grid;gap:8px}
.ov-gate-acts button{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;min-height:48px;padding:0 18px;border-radius:14px;font:700 .98rem/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;text-align:center;transition:transform .14s ease,filter .14s ease,background-color .14s ease}
.ov-gate-acts .ov-gate-yes{color:#fff;background:var(--ov-gate-grad);box-shadow:0 10px 24px -10px var(--ov-gate-glow),0 0 0 1px rgba(255,255,255,.16) inset}
.ov-gate-acts .ov-gate-yes:hover{filter:brightness(1.08)}
.ov-gate-acts .ov-gate-no{color:inherit;background:color-mix(in srgb,var(--text-primary,#e8edf6) 7%,transparent)}
.ov-gate-acts .ov-gate-no:hover{background:color-mix(in srgb,var(--text-primary,#e8edf6) 12%,transparent)}
.ov-gate-acts button:active{transform:scale(.97)}
.ov-gate-acts button:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:2px}
.ov-gate-foot{margin:14px 0 0;font-size:.78rem;color:var(--text-muted,var(--text-secondary,#8592a6))}
.ov-gate-layer.is-sheet .ov-gate-pop{left:0;right:0;bottom:0;top:auto;width:auto;max-width:none;margin:0 auto;padding:12px 20px calc(18px + env(safe-area-inset-bottom,0px));border-radius:24px 24px 0 0;
  transform:translateY(100%);transition:transform .44s cubic-bezier(.2,1,.3,1),opacity .2s ease;opacity:1}
.ov-gate-layer.is-sheet .ov-gate-pop::before{content:"";display:block;width:40px;height:5px;margin:0 auto 14px;border-radius:99px;background:color-mix(in srgb,var(--text-primary,#e8edf6) 22%,transparent)}
.ov-gate-layer.is-sheet.is-open .ov-gate-pop{transform:none}
.ov-gate-layer.is-sheet.is-closing .ov-gate-pop{transform:translateY(100%)}
html[data-ov-motion=calm] .ov-gate-pop{--ov-gate-from:4px}
html[data-ov-motion=calm] .ov-gate-ring{animation-iteration-count:2}
html[data-ov-motion=off] .ov-gate-pop,html[data-ov-motion=off] .ov-gate-scrim,html[data-ov-motion=off] .ov-gated>*{transition:none!important}
html[data-ov-motion=off] .ov-gate-ring,html[data-ov-motion=off] .ov-gate-sigil{animation:none!important}
@media (prefers-reduced-motion:reduce){html:not([data-ov-motion]) .ov-gate-ring{animation:none}html:not([data-ov-motion]) .ov-gate-pop{transition-duration:.01s}}
@media (forced-colors:active){.ov-gate-pop{border:2px solid CanvasText}.ov-gate-yes{border:2px solid ButtonText}}`;
    function injectCSS() {
        if (doc.getElementById('ov-gate-css')) return;
        const st = doc.createElement('style');
        st.id = 'ov-gate-css';
        st.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(st);
    }

    // ── start ────────────────────────────────────────────────────────────────
    function start() {
        started = true;
        injectCSS();
        const N = root.OpenVibeNavbar;
        const s = N && N.session;
        if (s && s.token) loadAccount(s); else apply();
        doc.addEventListener('openvibe-navbar-auth', (e) => {
            const d = (e && e.detail) || {};
            try { root.sessionStorage.removeItem(ACCOUNT); } catch { /* */ }
            loadAccount({ token: d.token, user: d.user, apiBase: N && N.session && N.session.apiBase });
        });
        // Another tab passed a gate: this one follows.
        root.addEventListener('storage', (e) => { if (e.key === STORE) apply(null, true); });
        if (typeof MutationObserver === 'function' && doc.body) {
            let soon = false;
            const own = (n) => n.nodeType !== 1 || (n.classList && (n.classList.contains('ov-gate-cover') || n.classList.contains('ov-gate-layer')));
            new MutationObserver((records) => {
                if (records.every((r) => r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(own))) return;
                if (soon) return;
                soon = true;
                setTimeout(() => { soon = false; apply(); }, 100);
            }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-gate'] });
        }
    }

    root.OVGate = { define, passed, ask, need, apply: (scope) => apply(scope), forget, kinds: () => [...KINDS.keys()], spec: (k) => (KINDS.get(k) ? { ...KINDS.get(k) } : null) };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : globalThis);
