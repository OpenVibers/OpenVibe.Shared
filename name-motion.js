/**
 * openvibe-shared/name-motion.js — animated names move while somebody looks at them (12-28).
 *
 * In a chat dozens of names wear an effect (items.css's name-fx-*, the warp hat, the old card's rainbow), and each one
 * repainted 60 times a second for as long as the page was open. Their stylesheets now give each effect one paused run
 * that stands on a good frame (its negative delay). This file plays them only while the name is on the screen and
 * somebody is there (a pointer, touch, wheel, scroll or key in the last few seconds, as the footer's dots and the app
 * row): at most the newest twelve on the screen at a time, and always the name under the pointer or with the focus.
 * Left alone, each plays on to its still frame and stops there; off the screen it stops at once (nobody sees it).
 * Starting again goes on from the frame it stands on, so nothing jumps.
 *
 * One IntersectionObserver and one listener for the page. A new name announces itself: its paused run still starts
 * (animationstart), so the page's changes are never looked at. navbar.js (or items.js, on a page without the navbar)
 * loads this file the first time a page draws such a name. Motion Off: they stand still. Calm: they play slower
 * (theme-loader's rate). A print stands still. An OBS browser source is watched by its stream: somebody is always there.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined' || window.__ovNameMotion || typeof IntersectionObserver !== 'function'
        || typeof Element === 'undefined' || typeof Element.prototype.getAnimations !== 'function') return;
    window.__ovNameMotion = true;
    const RUNS = /^(nameFx[A-Za-z]+|ovHatWarp|openvibe-rainbow|openvibe-glitch)$/;
    const SEL = '.ov-fx, .ov-hat-warp, .openvibe-name-fx-rainbow, .openvibe-name-fx-glitch';
    const MOST = 12, AWAKE = 5000, CALM = 0.6;
    const SIGNS = ['mousemove', 'pointerdown', 'touchstart', 'wheel', 'scroll', 'keydown'];
    const html = document.documentElement;
    const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    // Each name: when it came (newest first), whether it is on the screen, the rate it plays at (0: it stands), and
    // whether it is playing on to its still frame.
    const names = new Map();
    let count = 0, here = 0, timer = 0, pointed = null, focused = null, printing = false;

    const present = () => Date.now() - here < AWAKE;
    // An OBS browser source (Live's chat over a stream) is watched by the stream's audience, and nobody there ever moves
    // a pointer: its names on the screen move as if somebody were there.
    const watched = () => !!window.obsstudio;
    const motion = () => html.getAttribute('data-ov-motion') || (reduce && reduce.matches ? 'reduced' : '');
    // A warp hat goes with the name after it; anything else is its own.
    function unitOf(el) {
        const next = el.classList.contains('ov-hat-warp') && el.nextElementSibling;
        return next && next.matches(SEL) ? next : el;
    }
    function runs(u) {
        const list = u.getAnimations({ subtree: true });
        const hat = u.previousElementSibling;
        if (hat && hat.classList.contains('ov-hat-warp')) list.push(...hat.getAnimations());
        return list.filter((a) => RUNS.test(a.animationName || ''));
    }

    // again: set the rate even when it reads right. theme-loader's pacing goes through updatePlaybackRate, which is
    // pending: playbackRate still reads the old rate, and the slower one lands a moment later.
    function play(u, rate, again) {
        for (const a of runs(u)) {
            if (a.effect.getTiming().iterations !== Infinity) a.effect.updateTiming({ iterations: Infinity });
            if (again || a.playbackRate !== rate) a.updatePlaybackRate(rate);
            if (a.playState !== 'running') a.play();
        }
    }
    // On the screen: each run plays on to the next time it shows its still frame, and holds it (the stylesheet's fill).
    function rest(u) {
        for (const a of runs(u)) {
            if (a.playState !== 'running') continue;
            const t = a.effect.getTiming(), at = Math.max(0, -t.delay || 0);
            const round = /alternate/.test(t.direction) ? 2 * t.duration : t.duration;
            if (!(round > 0)) { still([a]); continue; }
            const k = Math.ceil((a.effect.getComputedTiming().localTime || 0) / round), n = (k * round + at) / t.duration;
            // A whole number of rounds ends on the last frame (100 %), not the first: a hair more ends on the first.
            a.effect.updateTiming({ iterations: Number.isInteger(n) ? n + 1e-6 : n });
        }
    }
    // Off the screen, motion Off, a print: back on the still frame at once.
    function still(list) {
        for (const a of list) {
            a.pause();
            a.currentTime = 0;
            a.effect.updateTiming({ iterations: 1 });
            if (a.playbackRate !== 1) a.updatePlaybackRate(1);
        }
    }

    // again: play every moving one anew (a display change: theme-loader may have paced the runs itself).
    function update(again) {
        const m = motion(), off = printing || m === 'off', rate = m === 'reduced' ? CALM : 1;
        const want = new Set();
        const seen = [];
        for (const [u, s] of names) {
            if (!u.isConnected) { names.delete(u); io.unobserve(u); continue; }
            if (s.seen) seen.push([s.n, u]);
        }
        if (!off) {
            if (watched() || present()) for (const [, u] of seen.sort((x, y) => y[0] - x[0]).slice(0, MOST)) want.add(u);
            // The name under the pointer or with the focus moves too, but only while it is on the screen: a focused name
            // scrolled away would otherwise repaint unseen for as long as it keeps the focus.
            for (const u of [pointed, focused]) if (u && names.has(u) && names.get(u).seen) want.add(u);
        }
        for (const [u, s] of names) {
            if (want.has(u)) { if (s.rate !== rate || again) { s.rate = rate; s.resting = false; play(u, rate, again); } }
            else if (s.rate || s.resting) {
                // One playing out its last round stops at once too, when it leaves the screen, for Off or a print.
                if (off || !s.seen) { still(runs(u)); s.resting = false; } else if (s.rate) { rest(u); s.resting = true; }
                s.rate = 0;
            }
        }
    }

    function add(el) {
        const u = unitOf(el);
        const s = names.get(u);
        if (!s) { names.set(u, { n: ++count, seen: false, rate: 0, resting: false }); io.observe(u); }
        else if (s.rate) play(u, s.rate);   // a new run on a moving name (its look changed): it moves on
    }
    // theme-loader.js slows every endless run under an element whose animation starts, under Calm (paceLoops). A name that
    // moves here already plays at Calm's rate, so it would play slower still: it gets its rate back (this listener comes
    // after theme-loader's, on the same document).
    function keep(t) {
        if (t && t.contains) for (const [u, s] of names) if (s.rate && t.contains(u)) play(u, s.rate, true);
    }
    function sign() {
        const was = present();
        here = Date.now();
        if (!timer) timer = setTimeout(idle, AWAKE);
        if (!was) update();
    }
    function idle() {
        timer = 0;
        // Somebody came back since this was set: wait for the rest. Checked with present() itself, so a sign a hair before
        // the deadline still gets its own end (a cut-off here left the names playing with no timer to stop them).
        if (present()) { timer = setTimeout(idle, Math.max(1, here + AWAKE - Date.now())); return; }
        update();
    }
    const nameAt = (t) => { const el = t && t.closest ? t.closest(SEL) : null; return el ? unitOf(el) : null; };

    const io = new IntersectionObserver((entries) => {
        for (const e of entries) { const s = names.get(e.target); if (s) s.seen = e.isIntersecting; }
        update();
    });
    const listener = {
        handleEvent(e) {
            switch (e.type) {
                case 'animationstart': if (RUNS.test(e.animationName || '')) add(e.target); else keep(e.target); return;
                case 'pointerover': case 'pointerout': {
                    const u = e.type === 'pointerover' ? nameAt(e.target) : (pointed && pointed.contains(e.relatedTarget) ? pointed : null);
                    if (u !== pointed) { pointed = u; update(); }
                    break;
                }
                case 'focusin': case 'focusout': {
                    const u = e.type === 'focusin' ? nameAt(e.target) : null;
                    if (u !== focused) { focused = u; update(); }
                    break;
                }
                case 'beforeprint': case 'afterprint': printing = e.type === 'beforeprint'; update(); return;
                // The device's motion setting changed: a page without theme-loader (Chat's room embed, which sets Off
                // itself then) sends no ov:display.
                case 'ov:display': case 'change': update(true); return;
            }
            sign();
        },
    };
    for (const type of ['animationstart', 'pointerover', 'pointerout', 'focusin', 'focusout']) document.addEventListener(type, listener, true);
    for (const type of SIGNS) window.addEventListener(type, listener, { capture: true, passive: true });
    for (const type of ['beforeprint', 'afterprint', 'ov:display']) window.addEventListener(type, listener);
    if (reduce && reduce.addEventListener) reduce.addEventListener('change', listener);
    for (const el of document.querySelectorAll(SEL)) add(el);
})();
