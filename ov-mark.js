/**
 * ov-mark.js — the OpenVibe mark as a drop-in.
 *   <span class="ov-mark"></span>                 → a 32px mark (the box is square, the mark centred in it)
 *   <span class="ov-mark" data-size="56">         → any size (the box's width); add data-static="1" for no motion
 *   <span class="ov-mark" data-wide>              → the box hugs the mark (92 × 56) instead of a square
 *   <span class="ov-mark" data-variant="live">    → the site's own touch (Live's record light in the O, see below)
 *   <span class="ov-mark" data-tone="ink|white">  → one colour: the text's (stamps, UI) or white (on a colour tile)
 *   <span class="ov-mark" data-form="heavy">      → force a form (default: heavy up to 22px wide, the pair above)
 *   data-state="busy|ok|error|no|notify|live|sleep" → what it shows (island.js sets busy/ok/error on the navbar's)
 *   data-progress="0.4" with style="--ovm-p:.4"    → a known progress: the ring draws round to that much
 * OVMark.busy(button) → { done, fail, reset }: a button at work shows the mark busy, then the tick or the "!". A form
 *   posted the old way (POST) does this by itself until the next page; data-ov-busy="off" on a form opts out.
 * Self-contained: injects its own CSS once, works on any page (Live, Network, static pages). The same mark as static
 * SVG, for servers and icons: openvibe-shared/mark (mark.js), whose numbers this file draws.
 *
 * The mark is the Pair (the owner, 2026-10-31: "Pair, halo … this should be our new logo"): a ring O and a round V,
 * with a gap of the ground around the V where it crosses the ring. The gap is a mask, so the mark sits on any ground.
 * The V is as tall as the O, so it sits level beside a word in the navbar and centred in a tile. Two forms: the pair,
 * and the heavy (thicker strokes) for 22px and under, where the pair's gap would close.
 *
 * Everything it does means something, and nothing spins:
 *   - intro: the O rises and draws itself round, the V drops in on a spring, then a glint of light crosses the mark;
 *   - hover: the V leans back, the O hops, a glint crosses and a soft glow of its two colours comes up behind it;
 *   - press: it gives a little and springs back;
 * Each stroke runs light to deep in its own colour (data-glow keeps the glow on, for heroes and brand pages).
 *   - a page on its way (navbar): the ring empties and draws itself round again as the next page loads, paced by how
 *     long this site's pages usually take in this browser (learned per site, boost moves and full loads apart); the
 *     V nods while it waits and hops when the page is here (window.OVMark.navStart/navEnd for single-page apps);
 *   - busy (working): the O stays the logo's own ring, a faint track, and a bright arc runs round it, growing as it
 *     goes and drawing in behind, while the V lifts in time and the glow breathes (4.236.0; it was eight thinner dots,
 *     2026-11-10, which sat inside the ring's line: "improve the O so it actually looks like the original"); think (your agent is thinking or writing): three dots rise in turn
 *     inside the O and the V's two strokes glimmer one after the other, the one sign used wherever tokens are on
 *     their way; ok: the V becomes a tick, green, and hops (the tick only ever
 *     means "done"); error: the V becomes "!", red, and the mark shakes; no: the V becomes "×", grey, and the O
 *     shakes its head; notify: a dot pops up by the V and the O bounces; live: the O is the record light, red, and
 *     ripples go out from it; sleep: the O closes like an eye and the V sinks.
 *
 * Motion budget: SVG animations restyle and re-lay-out on the main thread every frame, so an endlessly moving mark kept
 * idle pages 12-29% busy (browser check, OpenVibe.Host). A mark moves only for its intro (the first INTRO_MS of a
 * visit, from the first time a mark is on screen in this tab; later pages of a multi-page site open with the mark at
 * rest), while it or its link is hovered or focused (and LINGER_MS after), and while it shows a state, a page load or
 * progress. Otherwise its CSS animations are paused where they are. It never moves while the page is hidden, while it
 * is off-screen (IntersectionObserver), with data-static, or with motion off (html[data-ov-motion=off],
 * theme-loader.js); its colours and shapes still change. Calm (html[data-ov-motion=reduced]: the person's choice, or
 * the device asking for less motion) keeps the intro, the hover and every state, drops the linger after a hover and
 * lets fewer leaves fall a shorter way.
 *
 * The season (theme-loader.js sets <html data-ov-season-mark="halloween|winter|new-year"> for anyone who has not turned
 * seasonal themes off, on any theme): the mark wears it, the O a pumpkin with its stem and leaf in October, caps of snow
 * in December, a sparkler at New Year (below). Now and then (every 4 to 8 minutes) a mark on screen flickers for a
 * moment, and on the first visit of the day a few leaves (snowflakes in December) drift down from the first mark seen:
 * seven in full, three under Calm, none with motion off.
 *
 * New Year (12-31 and 01-01, "new-year", winter's colours): a sparkler stands on the O instead of the snow, and the flakes
 * are slow sparks. When the visitor's clock passes midnight into 01-01 with a page open and visible, the bar's mark sets
 * off one firework of about 4 s in the bar (four bursts, one clock, transform and opacity only) and "Happy New Year 2027"
 * shows for a moment where the site's name is, said once to screen readers. Once per site on a device (localStorage is
 * per origin, like the day's drift: somebody on two of our sites that day meets it on each, by design, with nothing sent
 * anywhere to count it). Somebody who comes later on 01-01 (or whose device slept over midnight) gets three small bursts
 * and the words for screen readers only. Calm: no bursts but the day's three slow sparks, a slow sparkler, the words.
 * Motion off: the mark and the words. Never in a frame, in full screen, on a pop-out, embed, overlay or studio page, or
 * in OBS. Seasonal themes off: none of it.
 */
(function () {
    'use strict';
    const CSS_REV = { 'ov-mark.css': 'f241bdaf828e' };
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

    if (window.__ovMark) return; window.__ovMark = true;
    let n = 0;
    const f = (v) => +v.toFixed(2);
    // The ground around the V where it crosses the O: the wide gap (the owner's pick, 2026-11-10, the Arena's P07:
    // "more ground around the V where it crosses"); it was 7.
    const HALO = 14;
    // The Pair in a 100-unit box, centred on (50, 50) (openvibe-shared/mark: the same numbers; test/mark.test.js).
    function pair(r, sw, vsw, a = 0.86, t = 1.5, b = 2.16) {
        const R = r + sw / 2, right = b * R + vsw / 2, cx = 50 - (right - R) / 2, cy = 50;
        const A = [f(cx + a * R), f(cy - R + vsw / 2)], T = [f(cx + t * R), f(cy + R - vsw / 2)], B = [f(cx + b * R), f(cy - R + vsw / 2)];
        const ring = `M${f(cx)} ${f(cy - r)}A${r} ${r} 0 1 1 ${f(cx)} ${f(cy + r)}A${r} ${r} 0 1 1 ${f(cx)} ${f(cy - r)}`;
        const x0 = f(cx - R), x1 = f(B[0] + vsw / 2), pad = 2, w = f(x1 - x0 + 2 * pad);
        const box = `${f(50 - w / 2)} ${f(50 - w / 2)} ${w} ${w}`, wideBox = `${f(50 - w / 2)} ${f(50 - R - pad)} ${w} ${f(2 * R + 2 * pad)}`;
        // The V's two strokes, each from its first point, for every shape it takes.
        const vw = B[0] - A[0], vh = T[1] - A[1], mx = A[0] + vw / 2, my = A[1] + vh * 0.55, s = Math.min(vw, vh) * 0.42, tick = [A[0] + vw * 0.46, T[1]];
        const shapes = {
            v: [T[0], T[1], A[0], A[1], T[0], T[1], B[0], B[1]],
            tip: [T[0], T[1], T[0], T[1], T[0], T[1], T[0], T[1]],
            ok: [tick[0], tick[1], A[0] + vw * 0.16, A[1] + vh * 0.52, tick[0], tick[1], B[0] + vw * 0.06, A[1]],
            no: [mx - s + vw * 0.1, my - s, mx + s + vw * 0.1, my + s, mx - s + vw * 0.1, my + s, mx + s + vw * 0.1, my - s],
            err: [mx, A[1], mx, T[1] - vsw * 1.28, mx, T[1], mx, T[1] + 0.01],
        };
        for (const k in shapes) shapes[k] = shapes[k].map(f);
        return { cx: f(cx), cy, r, sw, R: f(R), vsw, halo: vsw + HALO, A, T, B, ring, box, wideBox, shapes };
    }
    const FORMS = { pair: pair(20, 13, 13), heavy: pair(19, 15.5, 15) };
    const formOf = (v) => (v === 'heavy' || v === 'solid' ? 'heavy' : 'pair');
    const seg = (p, i) => `M${f(p[i])} ${f(p[i + 1])}L${f(p[i + 2])} ${f(p[i + 3])}`;
    function svg(id, G, wide, size) {
        const p = G.shapes.v, oc = `transform-origin:${G.cx}px ${G.cy}px`, vc = `transform-origin:${G.T[0]}px ${G.T[1]}px`;
        const ri = G.r - G.sw / 2, top = G.cy - G.R;
        // The season: a pumpkin's stem and leaf on the O; snow on the O and on the V's caps. In the decor layer the caps
        // keep an .og / .vg group of their own (same origin, same halo mask), so they rise, drop and sleep with their letter.
        const stem = `M${f(G.cx + 0.6)} ${f(top + 2.5)}c.3-4.6 1.6-8 5-10.6`, leaf = `M${f(G.cx + 5.2)} ${f(top - 7.4)}c4.4-4.8 11-5.2 15.8-2.4-3.6 5.2-10.4 6.8-15.8 2.4z`;
        const capR = f(G.r + G.sw / 2 - 1.6), at = (deg) => [f(G.cx + capR * Math.cos(deg * Math.PI / 180)), f(G.cy + capR * Math.sin(deg * Math.PI / 180))];
        const c0 = at(-150), c1 = at(-40);
        // New Year: a sparkler planted in the O's top, its star at the tip.
        const sx = G.cx + 10.5, sy = top - 8, star = (x, y, r, q = r * 0.3) => `M${f(x)} ${f(y - r)}L${f(x + q)} ${f(y - q)}L${f(x + r)} ${f(y)}L${f(x + q)} ${f(y + q)}L${f(x)} ${f(y + r)}L${f(x - q)} ${f(y + q)}L${f(x - r)} ${f(y)}L${f(x - q)} ${f(y - q)}Z`;
        const height = wide ? f(size * 57 / 94) : size;
        return `<svg viewBox="${wide ? G.wideBox : G.box}" width="${size}" height="${height}" aria-hidden="true"><defs>
<mask id="${id}h" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><rect x="-20" y="-20" width="140" height="140" fill="#fff"/><g class="vg" style="${vc}"><path class="ha" fill="none" stroke="#000" stroke-linecap="round" d="${seg(p, 0)}" stroke-width="${G.halo}"/><path class="hb" fill="none" stroke="#000" stroke-linecap="round" d="${seg(p, 4)}" stroke-width="${G.halo}"/></g></mask>
<linearGradient id="${id}go" gradientUnits="userSpaceOnUse" x1="${f(G.cx - G.R)}" y1="${f(G.cy - G.R)}" x2="${f(G.cx + G.R)}" y2="${f(G.cy + G.R)}"><stop class="g1" offset="0" stop-color="#87a6ff"/><stop class="g2" offset="1" stop-color="#4268d6"/></linearGradient>
<linearGradient id="${id}gv" gradientUnits="userSpaceOnUse" x1="0" y1="${G.A[1]}" x2="0" y2="${G.T[1]}"><stop class="g3" offset="0" stop-color="#ae8df9"/><stop class="g4" offset="1" stop-color="#784fd4"/></linearGradient>
<linearGradient id="${id}gg"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="${id}s" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><g mask="url(#${id}h)"><g class="og" style="${oc}"><path d="${G.ring}" fill="none" stroke="#fff" stroke-width="${G.sw}"/></g></g><g class="vg" style="${vc}"><path class="ma" d="${seg(p, 0)}" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="${G.vsw}"/><path class="mb" d="${seg(p, 4)}" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="${G.vsw}"/></g></mask></defs>
<g class="m">
<g mask="url(#${id}h)"><g class="og" style="${oc}"><path class="ot" opacity="0" d="${G.ring}" pathLength="100" stroke-width="${G.sw}"/><path class="o" fill="none" d="${G.ring}" pathLength="100" stroke-width="${G.sw}" style="stroke:url(#${id}go)"/><circle class="cd" display="none" cx="${G.cx}" cy="${G.cy}" r="${f(ri * 0.62)}"/>${[-1, 0, 1].map((k, n) => `<circle class="td${n ? ` td${n + 1}` : ''}" display="none" cx="${f(G.cx + k * ri * 0.52)}" cy="${G.cy}" r="${f(ri * 0.21)}"/>`).join('')}</g></g>
<g class="vg" style="${vc}"><path class="va" fill="none" stroke-linecap="round" d="${seg(p, 0)}" stroke-width="${G.vsw}" style="stroke:url(#${id}gv)"/><path class="vb" fill="none" stroke-linecap="round" d="${seg(p, 4)}" stroke-width="${G.vsw}" style="stroke:url(#${id}gv)"/></g></g></svg><svg class="ovm-decor" viewBox="${wide ? G.wideBox : G.box}" width="0" height="0" aria-hidden="true"><g class="m"><circle class="rp" opacity="0" cx="${G.cx}" cy="${G.cy}" r="${G.R}"/><circle class="rp rp2" opacity="0" cx="${G.cx}" cy="${G.cy}" r="${G.R}"/>
<g mask="url(#${id}h)"><g class="og" style="${oc}"><g class="sw2" display="none"><path class="sc" d="M${c0[0]} ${c0[1]}A${capR} ${capR} 0 0 1 ${c1[0]} ${c1[1]}"/></g></g></g>
<g class="vg" style="${vc}"><g class="sw2" display="none"><circle class="sd" cx="${G.A[0]}" cy="${f(G.A[1] - G.vsw * 0.18)}" r="${f(G.vsw * 0.36)}"/><circle class="sd" cx="${G.B[0]}" cy="${f(G.B[1] - G.vsw * 0.18)}" r="${f(G.vsw * 0.36)}"/></g></g>
<g mask="url(#${id}s)"><rect class="gr" display="none" x="38" y="-10" width="24" height="120" fill="url(#${id}gg)"/></g>
<circle class="nd" opacity="0" cx="${f(G.B[0] + 5.5)}" cy="${f(G.B[1] - 9)}" r="${f(G.vsw * 0.55)}"/>
<g class="sh" display="none"><path class="ss" d="${stem}"/><path class="sl" d="${leaf}"/></g>
<g class="sny" display="none"><path class="sks" d="M${f(G.cx + 2)} ${f(top + 3)}L${f(sx - 1.5)} ${f(sy + 2)}"/><path class="sk" d="${star(sx, sy, 5.5)}"/><circle class="skd" cx="${f(sx + 6)}" cy="${f(sy - 4)}" r="1.2"/><circle class="skd" cx="${f(sx - 5)}" cy="${f(sy - 5)}" r="1"/></g>
<g class="sw2" display="none"><circle class="sd" cx="${f(G.cx - 12)}" cy="${f(top - 6)}" r="1.8"/><circle class="sd" cx="${f(G.B[0] - 6)}" cy="${f(G.B[1] - 12)}" r="1.5"/></g></g></svg>`;
    }

    // ── The V's shapes: a state turns it into a tick, a cross or "!" and back, the gap in the ring following it ──
    const SHAPE_OF = { ok: 'ok', error: 'err', no: 'no' };
    const backOut = (p) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
    function drawV(q, p) {
        q.pts = p;
        const a = seg(p, 0), b = seg(p, 4);
        q.va.setAttribute('d', a); q.ha.setAttribute('d', a); q.vb.setAttribute('d', b); q.hb.setAttribute('d', b);
        if (q.ma) { q.ma.setAttribute('d', a); q.mb.setAttribute('d', b); }
    }
    function shape(el, animate) {
        const q = el.__ovm; if (!q) return;
        const name = SHAPE_OF[el.getAttribute('data-state')] || 'v';
        if (q.name === name) return;
        q.name = name;
        const to = FORMS[q.form].shapes[name], from = q.pts.slice();
        const raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : null;
        if (q.raf && window.cancelAnimationFrame) window.cancelAnimationFrame(q.raf);
        if (!animate || !raf) { drawV(q, to); return; }
        const t0 = Date.now(), ms = 420;
        const step = () => { const t = Math.min(1, (Date.now() - t0) / ms), e = backOut(t); drawV(q, from.map((v, i) => v + (to[i] - v) * e)); q.raf = t < 1 ? raf(step) : 0; };
        q.raf = raf(step);
    }

    const INTRO_MS = 8000, LINGER_MS = 1200;
    const state = new WeakMap();
    let io = null, rm = null;
    let introOnPage;
    const stylesReady = (el) => window.getComputedStyle?.(el).getPropertyValue('--ovm-styles-ready').trim() === '1';
    // One intro per visit (tab): the deadline is kept in sessionStorage so the next page of a
    // multi-page site finishes the same intro instead of starting another.
    const INTRO_KEY = 'ov-mark-intro-end';
    function introDeadline(now) {
        let end = 0;
        try { end = Number(sessionStorage.getItem(INTRO_KEY)) || 0; } catch { /* no storage */ }
        if (!end || end > now + INTRO_MS) { end = now + INTRO_MS; try { sessionStorage.setItem(INTRO_KEY, String(end)); } catch { /* */ } }
        return end;
    }
    // Inside [data-fx-demo] (ov-fx.js: a motion page's own container, set when the person asks) a mark plays in full.
    // 'full' | 'calm' | 'off': <html data-ov-motion> is the signal (theme-loader.js, the device's setting counted in);
    // a page without the loader asks the device.
    function motion(el) {
        if (el && el.closest && el.closest('[data-fx-demo]')) return 'full';
        const m = document.documentElement.getAttribute('data-ov-motion');
        if (m === 'off') return 'off';
        return m === 'reduced' || (!m && rm && rm.matches) ? 'calm' : 'full';
    }
    const off = (el) => motion(el) === 'off';
    function stopFlourish(el, st) {
        clearTimeout(st.flourishTimer); st.flourishTimer = 0;
        el.removeAttribute('data-ovm-flourish');
    }
    function update(el) {
        const st = state.get(el); if (!st) return;
        const svgEl = el.querySelector('svg');
        if (!el.isConnected || !svgEl) { forget(el); return; }
        const now = Date.now();
        const may = !el.hasAttribute('data-static') && !document.hidden && st.onScreen === true;
        if (may && !off(el) && !st.firstVisible) {
            st.firstVisible = true;
            if (season()) setTimeout(() => { if (stylesReady(el) && !nyMoment(0)) fallOnce(el); }, 900);
        } else if (may && off(el) && !st.nyLook && season() === 'new-year') {
            // Motion off: no drift, but 01-01's words still come at the first look (nyMoment draws nothing under Off).
            st.nyLook = true;
            setTimeout(() => { if (stylesReady(el)) nyMoment(0); }, 900);
        }
        if (introOnPage && st.firstVisible && !st.introEnd) st.introEnd = introDeadline(now);
        const s = el.getAttribute('data-state');
        // Anything the mark is showing keeps it moving: a state, a page on its way, a known progress.
        const showing = (s && s !== 'idle') || el.hasAttribute('data-nav') || el.hasAttribute('data-progress');
        const intro = now < st.introEnd;
        // Calm plays the intro and answers a hover or focus, and rests as soon as that ends (no linger).
        // The seasonal flourish is another short reason to wake a resting mark, but not to keep one
        // moving when it leaves the screen, turns static or the person turns motion or the season off.
        if (el.hasAttribute('data-ovm-flourish') && (!may || off(el) || !season())) stopFlourish(el, st);
        const run = may && (showing || (!off(el) && (intro || st.hover || st.focus || el.hasAttribute('data-ovm-flourish') || (motion(el) === 'full' && now < st.lingerEnd))));
        if (run !== el.hasAttribute('data-ovm-run')) { if (run) el.setAttribute('data-ovm-run', ''); else el.removeAttribute('data-ovm-run'); }
        // The intro's pop and growth are on only inside the intro (paused with the rest while the mark cannot move).
        if ((may && intro) !== el.hasAttribute('data-ovm-intro') && (may || !intro)) { if (may && intro) el.setAttribute('data-ovm-intro', ''); else el.removeAttribute('data-ovm-intro'); }
        shape(el, run);
        try { if (run) svgEl.unpauseAnimations(); else svgEl.pauseAnimations(); } catch { /* no SMIL */ }
        clearTimeout(st.timer); st.timer = 0;
        const next = Math.min(...[st.introEnd, st.lingerEnd].filter((t) => t > now));
        if (run && next !== Infinity) st.timer = setTimeout(() => update(el), next - now + 20);
    }
    // A mark taken out of the page stops and is let go (a navbar re-render replaces its mark);
    // mount() picks it up again if it comes back.
    function forget(el) {
        const st = state.get(el); if (!st) return;
        clearTimeout(st.timer); stopFlourish(el, st); state.delete(el);
        if (io) try { io.unobserve(el); } catch { /* */ }
        el.removeAttribute('data-ovm-run');
        try { el.querySelector('svg').pauseAnimations(); } catch { /* */ }
    }
    function updateAll() { document.querySelectorAll('.ov-mark[data-ov]').forEach(update); }
    // ── The season ──
    const season = () => document.documentElement.getAttribute('data-ov-season-mark');
    let flourishTimer = 0;
    function scheduleFlourish() {
        clearTimeout(flourishTimer); flourishTimer = 0;
        nyArm();
        if (!season()) return;
        flourishTimer = setTimeout(() => {
            if (season() && !off() && !document.hidden) {
                document.querySelectorAll('.ov-mark[data-ov]:not([data-static])').forEach((el) => {
                    const st = state.get(el); if (!st || st.onScreen !== true || off(el)) return;
                    clearTimeout(st.flourishTimer);
                    el.setAttribute('data-ovm-flourish', '');
                    st.flourishTimer = setTimeout(() => {
                        if (state.get(el) !== st) return;
                        stopFlourish(el, st); update(el);
                    }, 1700);
                    update(el);
                });
            }
            scheduleFlourish();
        }, (4 + Math.random() * 4) * 60000);
    }
    const FALL_KEY = 'ov-season-fall';
    function fallOnce(el) {
        const id = season(); if (!id || off() || document.hidden || !el.isConnected) return;
        const calm = motion() === 'calm';
        const day = id + ':' + new Date().toDateString();
        try { const ls = window.localStorage; if (ls.getItem(FALL_KEY) === day) return; ls.setItem(FALL_KEY, day); } catch { return; }
        const r = el.getBoundingClientRect(); if (!r.width || !document.body) return;
        const box = document.createElement('div'); box.className = 'ovm-fall'; box.setAttribute('aria-hidden', 'true');
        const x0 = r.left + r.width / 2, y0 = r.top + r.height * 0.6;
        box.style.left = x0 + 'px'; box.style.top = y0 + 'px';
        // The leaves land on the bottom edge of the bar the mark sits in and fade there, so they never cross a page's
        // heading (they fell 120-280 px over it on phones, 10-30). A mark outside a bar gets a short fall.
        const bar = el.closest('.openvibe-navbar,header,nav');
        const rb = bar && bar.getBoundingClientRect();
        const floor = rb && rb.bottom > y0 + 8 ? rb.bottom - y0 - 4 : 0;
        const colors = id === 'winter' ? ['#f4fbff', '#d8f3ff', '#ffffff'] : id === 'new-year' ? ['#ffd76a', '#fff3c4', '#ffb347'] : ['#ff7a1a', '#f5a524', '#d9481f', '#7fd04e'];
        const slow = id === 'new-year' ? 1.4 : 1;   // sparks drift down slower than leaves
        const leaves = [];
        for (let i = 0; i < (calm ? 3 : 7); i++) {
            const s = document.createElement('i');
            const dx = Math.max(8 - x0, Math.min((window.innerWidth || 0) - 8 - x0, Math.round((Math.random() - 0.3) * (calm ? 70 : 200))));
            const dy = floor ? Math.round(floor - Math.random() * 3) : Math.round(36 + Math.random() * 28);
            const r = Math.round((Math.random() * 540 - 270) * (calm ? 0.35 : 1)), d = +(i * 0.18 + Math.random() * 0.2).toFixed(2), u = +((2.4 + Math.random() * 1.2) * slow).toFixed(2);
            s.style.cssText = `--x:${dx}px;--y:${dy}px;--r:${r}deg;animation-delay:${d}s;animation-duration:${u}s;background:${colors[i % colors.length]}`;
            leaves.push({ s, to: `translate(${dx}px,${dy}px) rotate(${r}deg)`, d, u });
            box.appendChild(s);
        }
        document.body.appendChild(box);
        // 12-30: one clock for every leaf. With its own delay and length each, Chrome restyled the page on every frame while
        // leaves started and ended (about 70 of the bar's 200 style passes in a phone's first 8 s at 4x). The same fall, as
        // ovmFall draws it (each step eased the same), is each leaf's delay and length placed inside one shared animation.
        if (typeof box.animate === 'function') {
            const all = Math.max(...leaves.map((l) => l.d + l.u)), E = 'cubic-bezier(.3,.1,.5,1)';
            for (const { s, to, d, u } of leaves) {
                const at = (p) => Math.min(1, (d + p * u) / all);
                s.style.animation = 'none';
                s.animate([{ offset: 0, opacity: 0, transform: 'none' }, { offset: at(0), opacity: 0, transform: 'none', easing: E }, { offset: at(0.12), opacity: 1, easing: E },
                    { offset: at(0.72), opacity: 1, transform: to, easing: E }, { offset: at(1), opacity: 0, transform: to }, { offset: 1, opacity: 0, transform: to }], { duration: all * 1000, fill: 'forwards' });
            }
        }
        setTimeout(() => box.remove(), 5200 * slow);
    }
    // ── New Year's midnight ──
    // Once per site on this device: localStorage is per origin, so each of our sites plays it once (no network-wide
    // signal on purpose: nothing about who saw it leaves the device).
    const NY_KEY = 'ov-new-year';
    let nyTimer = 0, nyAt = 0, nyPlayed = false;
    // On 12-31 one timer waits for the visitor's own midnight; a timer that wakes early waits again. Once midnight has
    // passed, a timer still waiting for it (it wakes 50 ms late) is kept: a flourish rescheduled then must not drop it.
    function nyArm() {
        const d = new Date();
        if (nyTimer && d.getTime() >= nyAt) return;
        clearTimeout(nyTimer); nyTimer = 0;
        if (season() !== 'new-year' || d.getMonth() !== 11) return;
        nyAt = new Date(d.getFullYear() + 1, 0, 1).getTime();
        nyTimer = setTimeout(() => { nyTimer = 0; nyMoment(nyAt); }, nyAt - d.getTime() + 50);
    }
    // Never over what somebody watches or reads: a frame, full screen, picture in picture, OBS, a pop-out, embed, overlay
    // or studio page.
    function nyPlace() {
        try { if (window.top !== window.self) return false; } catch { return false; }
        if (document.fullscreenElement || document.webkitFullscreenElement || document.pictureInPictureElement || window.obsstudio) return false;
        return !/^\/(?:popout|embed|overlay|studio|obs)(?:[/.]|$)/i.test(loc().pathname || '/');
    }
    // `at`: the midnight a timer waited for (0 for a page opened or shown on 01-01). → true when the moment played.
    function nyMoment(at) {
        // This page had its moment: every later caller skips the day's drift too.
        if (nyPlayed) return true;
        const d = new Date();
        if (season() !== 'new-year') return false;
        if (d.getMonth() === 11) { nyArm(); return false; }
        // 01-01 only: a season mark kept from then (a paint record, a tab never hidden) is not New Year on another 1st.
        if (document.hidden || d.getMonth() !== 0 || d.getDate() !== 1) return false;
        // A first look or a tab shown in the 50 ms before the midnight timer wakes is that timer's call: the full moment.
        if (!at && nyTimer && d.getTime() >= nyAt) { clearTimeout(nyTimer); nyTimer = 0; at = nyAt; }
        const el = navMarks().find((m) => m.isConnected && stylesReady(m));
        if (!el || !nyPlace()) return false;
        const year = String(d.getFullYear());
        try { const ls = window.localStorage; if (ls.getItem(NY_KEY) === year) return false; ls.setItem(NY_KEY, year); } catch { return false; }
        // There at midnight (not a device that slept over it, not a later visit): the full moment, the words shown.
        const live = at > 0 && Date.now() - at < 60000;
        const bar = el.closest('.openvibe-navbar,header,nav') || el, rb = bar.getBoundingClientRect();
        const inView = rb.bottom > 0 && rb.height > 0;
        const m = motion(el);
        if (m === 'full' && inView) nyBurst(rb, !live);
        // Calm reduces, only Off removes: no bursts, but the day's three slow sparks, as on every other day of the season
        // (the callers skip the drift when the moment played).
        else if (m === 'calm' && inView) fallOnce(el);
        nySay(el, `Happy New Year ${year}`, live && inView);
        nyPlayed = true;
        return true;
    }
    function nyBurst(rb, small) {
        const box = document.createElement('div'); box.className = 'ovm-fw'; box.setAttribute('aria-hidden', 'true');
        document.body.appendChild(box);
        // Inside the bar's own band (never over the page below it), one shared clock: every spark one animation of the same
        // length, its burst's start placed inside it.
        const all = small ? 3 : 4, R = small ? 13 : Math.min(24, rb.height * 0.4), y = rb.top + rb.height / 2, E = 'cubic-bezier(.2,.7,.3,1)';
        const colors = ['#ffd76a', '#fff3c4', '#ff9ec7', '#9be7ff'];
        (small ? [0.3, 0.62, 0.46] : [0.24, 0.52, 0.78, 0.38]).forEach((fx, b) => {
            const t0 = b * 0.75, at = (p) => Math.min(1, (t0 + p * 1.6) / all), x = Math.round(rb.left + fx * rb.width);
            for (let k = 0; k < 10; k++) {
                const a = (k / 10 + b * 0.05) * 2 * Math.PI, dx = Math.round(Math.cos(a) * R), dy = Math.round(Math.sin(a) * R * 0.8);
                const s = document.createElement('i');
                s.style.cssText = `left:${x}px;top:${Math.round(y)}px;background:${colors[(b + k) % colors.length]}`;
                box.appendChild(s);
                if (typeof s.animate === 'function') s.animate([{ offset: 0, opacity: 0, transform: 'scale(.3)' }, { offset: at(0), opacity: 0, transform: 'scale(.3)', easing: E },
                    { offset: at(0.12), opacity: 1 }, { offset: at(0.7), opacity: 1, transform: `translate(${dx}px,${dy}px)` },
                    { offset: at(1), opacity: 0, transform: `translate(${dx}px,${dy + 4}px) scale(.5)` }, { offset: 1, opacity: 0, transform: `translate(${dx}px,${dy + 4}px) scale(.5)` }], { duration: all * 1000, fill: 'forwards' });
            }
        });
        setTimeout(() => box.remove(), all * 1000 + 200);
    }
    // The words: shown for a moment where the site's name is, or for screen readers only; said once (a live region whose
    // text arrives after it is in the page).
    function nySay(el, text, show) {
        const p = document.createElement('div'); p.className = show ? 'ovm-ny' : 'ovm-sr'; p.setAttribute('role', 'status');
        if (show) {
            const r = el.getBoundingClientRect(), left = Math.round(r.right + 6);
            p.style.cssText = `left:${left}px;top:${Math.round(r.top + r.height / 2)}px;max-width:calc(100vw - ${left + 8}px)`;
        }
        document.body.appendChild(p);
        setTimeout(() => { p.textContent = text; }, 100);
        setTimeout(() => p.remove(), 6500);
    }
    const bound = new WeakSet();
    function track(el) {
        // Decide when the first mark can paint. A late stylesheet must never restart the page with a partial mark.
        // 12-29: in the Frame's read phase with the other parts' reads (OpenVibeFrame.measure, navbar.js), not while the
        // navbar draws the mark: that read restyled the whole page once per signed-out start. The intro waits for it.
        const F = window.OpenVibeFrame;
        if (introOnPage === undefined && F && F.measure) { introOnPage = null; F.measure('ov-mark', () => { const ready = stylesReady(el); return () => { introOnPage = ready; updateAll(); }; }); }
        if (introOnPage === undefined) introOnPage = stylesReady(el);
        state.set(el, { firstVisible: false, introEnd: 0, lingerEnd: 0, hover: false, focus: false, onScreen: io ? null : true, timer: 0 });
        if (!bound.has(el)) {
            bound.add(el);
            const host = el.closest('a,button') || el;
            const set = (k, v) => () => {
                const st = state.get(el); if (!st) return;
                st[k] = v; if (!v) st.lingerEnd = Date.now() + LINGER_MS;
                update(el);
            };
            host.addEventListener('pointerenter', set('hover', true)); host.addEventListener('pointerleave', set('hover', false));
            host.addEventListener('focusin', set('focus', true)); host.addEventListener('focusout', set('focus', false));
        }
        if (io) io.observe(el);
        update(el);
    }
    function mount(root) {
        (root || document).querySelectorAll('.ov-mark').forEach(el => {
            // The server's mark (frame.inlineIcons, openvibe-shared/mark) is a still picture with none of the V's strokes
            // a state moves: it is drawn here like any other, at the same size, so busy, ok, no and error can show.
            if (el.getAttribute('data-ov') === 'server' && !el.__ovm) el.removeAttribute('data-ov');
            if (!el.hasAttribute('data-ov')) {
                el.setAttribute('data-ov', '1');
                const size = Math.max(0, parseInt(el.getAttribute('data-size'), 10) || 0);
                if (size) { el.style.width = size + 'px'; if (!el.hasAttribute('data-wide')) el.style.height = size + 'px'; }
                // The form follows the size unless the page names one: under 22px the pair's gap closes, the heavy holds.
                if (!el.hasAttribute('data-form')) {
                    let px = size;
                    if (!px) { try { px = Math.round(el.getBoundingClientRect().width); } catch { px = 0; } }
                    el.setAttribute('data-form', px && px <= 22 ? 'heavy' : 'pair');
                }
                const form = formOf(el.getAttribute('data-form'));
                el.innerHTML = svg('ovm' + (++n) + '_', FORMS[form], el.hasAttribute('data-wide'), size || 32);
                const pick = (c) => el.querySelector(c);
                el.__ovm = { form, name: 'v', pts: FORMS[form].shapes.v.slice(), raf: 0, va: pick('.va'), vb: pick('.vb'), ha: pick('.ha'), hb: pick('.hb'), ma: pick('.ma'), mb: pick('.mb') };
            }
            if (!state.has(el) && el.isConnected) track(el);
        });
    }
    function init() {
        cssLink('ov-mark-css', 'ov-mark.css', CSS_REV['ov-mark.css']);
        try {
            io = new IntersectionObserver((entries) => entries.forEach((e) => {
                const st = state.get(e.target); if (!st) return;
                st.onScreen = e.isIntersecting; update(e.target);
            }));
        } catch { io = null; }
        try { rm = window.matchMedia('(prefers-reduced-motion: reduce)'); rm.addEventListener('change', updateAll); } catch { rm = null; }
        document.addEventListener('visibilitychange', () => { updateAll(); if (!document.hidden && season() === 'new-year') nyMoment(0); });
        mount();
        hookNav();
        scheduleFlourish();
        try {
            new MutationObserver((records) => {
                let added = false;
                for (const r of records) {
                    if (r.type === 'attributes') { if (r.attributeName === 'data-fx-demo') { updateAll(); continue; } if (r.target === document.documentElement) { updateAll(); if (r.attributeName === 'data-ov-season-mark') scheduleFlourish(); } else if (state.has(r.target)) update(r.target); continue; }
                    if (r.addedNodes.length) added = true;
                    r.removedNodes.forEach((node) => {
                        if (node.nodeType !== 1) return;
                        if (state.has(node) && !node.isConnected) forget(node);
                        if (node.querySelectorAll) node.querySelectorAll('.ov-mark[data-ov]').forEach((m) => { if (!m.isConnected) forget(m); });
                    });
                }
                if (added) mount();
            }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'data-static', 'data-nav', 'data-progress', 'data-ov-motion', 'data-ov-season-mark', 'data-fx-demo'] });
        } catch { /* */ }
    }
    // ── A page on its way: the navbar's mark draws its ring round as the next page loads ──
    // The pace is learned: the usual time of this site's boost moves and full page loads in this browser (a running
    // average in localStorage). The ring reaches about four fifths at the usual time and never closes before the page
    // is really here; then it closes, the V hops, and the track fades on the new page.
    const loc = () => window.location || { host: '', href: 'http://localhost/', origin: 'http://localhost', pathname: '/', search: '' };
    const NAV_KEY = 'ov-nav-ms', NAV_FLAG = 'ov-nav-click', NAV_DEFAULT = { boost: 450, page: 1600 };
    const navMarks = () => [...document.querySelectorAll('.openvibe-navbar-brand .ov-mark, .navbar .nav-brand .ov-mark, .ov-mark[data-ov-nav]')].filter((m) => !m.closest('.openvibe-network-badge'));
    const navStore = () => { try { return JSON.parse(window.localStorage.getItem(NAV_KEY) || '{}') || {}; } catch { return {}; } };
    function usual(kind) { const v = Number(navStore()[`${loc().host}:${kind}`]); return v > 0 ? v : NAV_DEFAULT[kind] || 1000; }
    function learn(kind, ms) {
        if (!(ms > 30 && ms < 30000)) return;
        try {
            const all = navStore(), k = `${loc().host}:${kind}`;
            all[k] = Math.round(all[k] > 0 ? all[k] * 0.7 + ms * 0.3 : ms);
            window.localStorage.setItem(NAV_KEY, JSON.stringify(all));
        } catch { /* no storage: the default pace */ }
    }
    let nav = null;
    function setFill(marks, p) { marks.forEach((m) => { m.setAttribute('data-nav', ''); m.style.setProperty('--ovm-fill', String(p)); }); }
    function navStart(kind = 'page') {
        navStop();
        const marks = navMarks(); if (!marks.length) return;
        marks.forEach((m) => m.removeAttribute('data-ovm-arrive'));
        const t0 = Date.now(), avg = usual(kind);
        const me = { kind, t0, timer: 0 };
        const tick = () => {
            if (nav !== me) return;
            const t = Date.now() - t0;
            setFill(navMarks(), Math.min(0.94, 0.08 + 0.86 * (1 - Math.exp(-1.6 * t / avg))).toFixed(3));
            me.timer = setTimeout(tick, 120);
        };
        nav = me;
        tick();
    }
    function navStop() { if (nav) { clearTimeout(nav.timer); nav = null; } }
    /** The page is here: the ring closes and the V hops. A navbar re-rendered by the move gets the same ending. */
    // The ending runs after every other listener of the arrival (the navbar re-renders on it), and no timer keeps a mark:
    // each step looks the marks up again, so a replaced navbar is never held in memory.
    const clearNav = () => { if (!nav) navMarks().forEach((m) => { m.removeAttribute('data-nav'); m.removeAttribute('data-ovm-arrive'); m.style.removeProperty('--ovm-fill'); }); };
    function navEnd(kind) {
        const was = nav; navStop();
        if (was && kind) learn(kind, Date.now() - was.t0);
        setTimeout(() => {
            if (nav) return; mount();
            const marks = navMarks(); setFill(marks, 1); marks.forEach((m) => m.setAttribute('data-ovm-arrive', ''));
            setTimeout(clearNav, 520);
        }, 0);
    }
    function hookNav() {
        document.addEventListener('ov:boost:before', () => navStart('boost'));
        document.addEventListener('ov:boost:load', () => navEnd('boost'));
        // A full page load: a plain click on a link that leaves this page, in this tab, not taken by boost or the app.
        document.addEventListener('click', (e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target && e.target.closest && e.target.closest('a[href]');
            if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
            const here = loc(); let u; try { u = new URL(a.href, here.href); } catch { return; }
            if (!/^https?:$/.test(u.protocol) || (u.origin === here.origin && u.pathname === here.pathname && u.search === here.search)) return;
            navStart('page');
            try { if (u.origin === here.origin) sessionStorage.setItem(NAV_FLAG, String(Date.now())); } catch { /* */ }
        });
        // Back to a page from the back/forward cache: nothing is loading any more.
        window.addEventListener('pageshow', (e) => { if (e.persisted) { navStop(); clearNav(); } });
        // This page came from a click on the last one: learn how long it took, and finish the ring here.
        let t = 0; try { t = Number(sessionStorage.getItem(NAV_FLAG)) || 0; sessionStorage.removeItem(NAV_FLAG); } catch { /* */ }
        // soft.js ends the ring itself at the arriving page's first paint (it starts at the press, not the click); the
        // pace is still learned here, from the click's marker, before soft.js's ending takes over.
        if (t && Date.now() - t < 20000) {
            learn('page', Date.now() - t);
            if (window.__ovSoftNavEnded) return;
            const finish = () => { if (window.__ovSoftNavEnded) return true; const marks = navMarks(); if (!marks.length) return false; setFill(marks, 0.9); setTimeout(() => navEnd(null), 60); return true; };
            let tries = 0; const again = () => { if (!finish() && ++tries <= 20) setTimeout(again, 100); }; again();
        }
    }
    /** Replay the intro on one mark (a brand page, a splash): the O draws itself round, the V drops in, a glint crosses. */
    function intro(el) {
        const st = el && state.get(el); if (!st || !introOnPage || !stylesReady(el)) return;
        el.removeAttribute('data-ovm-intro');
        try { void el.getBoundingClientRect(); } catch { /* */ }
        st.introEnd = Date.now() + 2000; update(el);
    }
    // ── Busy buttons (the plan: "buttons' busy, then done or failed, from the mark's states", 2026-11-01) ──
    // A button that starts work shows the mark at work beside its label, keeps its width and takes no second press.
    // Script work ends it with done (the tick, and "Done" or a word) or fail (the "!", and a word), then the label
    // comes back; a form posted the old way stays busy until the next page arrives. The button is never disabled:
    // a disabled submitter's name and value would drop out of the form it posts.
    //   OVMark.busy(button) → { done(text?), fail(text?), reset() }
    const BUSY = new Map();
    function busy(btn) {
        if (!btn || !btn.isConnected) return null;
        if (BUSY.has(btn)) return BUSY.get(btn);
        const isInput = btn.tagName === 'INPUT';
        const before = isInput ? btn.value : btn.innerHTML;
        const width = btn.offsetWidth;
        if (width) btn.style.minWidth = width + 'px';
        btn.setAttribute('aria-busy', 'true');
        btn.classList.add('ov-busy');
        let mark = null;
        if (!isInput) {
            mark = document.createElement('span');
            mark.className = 'ov-mark ov-busy-mark';
            mark.setAttribute('data-size', '18'); mark.setAttribute('data-tone', 'ink'); mark.setAttribute('data-state', 'busy'); mark.setAttribute('aria-hidden', 'true');
            btn.insertBefore(mark, btn.firstChild);
            mount(btn);
        }
        let timer = 0;
        const reset = () => {
            clearTimeout(timer);
            if (!BUSY.has(btn)) return;
            BUSY.delete(btn);
            if (isInput) btn.value = before; else btn.innerHTML = before;
            btn.style.minWidth = '';
            btn.removeAttribute('aria-busy');
            btn.classList.remove('ov-busy');
            const form = btn.form || (btn.closest && btn.closest('form'));
            if (form) delete form.__ovBusy;
        };
        const end = (st, text, ms) => {
            if (!BUSY.has(btn)) return;
            if (mark) {
                mark.setAttribute('data-state', st);
                // The label after the mark says what happened, in the button's own place.
                while (mark.nextSibling) btn.removeChild(mark.nextSibling);
                btn.appendChild(document.createTextNode(text));
            } else btn.value = text;
            btn.setAttribute('aria-busy', 'false');
            clearTimeout(timer); timer = setTimeout(reset, ms);
        };
        const api = { done: (text) => end('ok', text || 'Done', 1400), fail: (text) => end('error', text || 'Failed', 2600), reset };
        BUSY.set(btn, api);
        return api;
    }
    // A form posted the old way (POST, no script of the page's own took the submit): its button shows the mark at work
    // until the next page arrives, and a second submit does nothing. data-ov-busy="off" on a form opts out.
    document.addEventListener('submit', (e) => {
        const form = e.target;
        if (!form || form.tagName !== 'FORM' || form.getAttribute('data-ov-busy') === 'off') return;
        if (String(form.getAttribute('method') || 'get').toLowerCase() !== 'post') return;
        if (form.__ovBusy) { e.preventDefault(); return; }
        if (e.defaultPrevented) return;
        const btn = e.submitter || form.querySelector('button[type=submit],button:not([type]),input[type=submit]');
        if (!btn) return;
        form.__ovBusy = true;
        busy(btn);
    });
    // Back to a page from the back/forward cache: nothing is busy any more.
    window.addEventListener('pageshow', (e) => { if (e.persisted) [...BUSY.values()].forEach((b) => b.reset()); });
    window.OVMark = { mount, navStart, navEnd, usual, intro, busy, FORMS };
    window.ovMarkMount = mount;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
