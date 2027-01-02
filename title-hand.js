/**
 * openvibe-shared/title-hand — titles made by hand (the owner, 2026-12-23: "the same plain Jane boring shit every single
 * time … make it feel like there's a human touch with every single one. Make them unique").
 *
 * A post's title as a thing somebody made for that post: a ransom note, graded homework, a cassette, a chalkboard, a
 * receipt, a taped photo, a shipping box, a sheet of stickers. Everything is drawn here, as one SVG string, the same in
 * Node and in the browser: our own marker alphabet (strokes, no font file), paper, tape, labels, scribbles. The seed is
 * the title, so a post keeps its look and no two posts share one.
 *
 *   OVTitleHand.art({ scene, words, title, image?, seed?, label?, crop?, live? })   -> '<svg …>', or '' when the scene cannot be drawn
 *                                                                       (crop: a card's window onto its top; live: a post's
 *                                                                       own page, where it is made in front of you once)
 *   OVTitleHand.SCENES                                                 -> { name: { about, slots: { slot: { max, about, needed? } } } }
 *   OVTitleHand.clean(scene, words)                                    -> only known slots, trimmed to their length, or null
 *
 * Loaded beside devblog.js (in Node: require('openvibe-shared/title-hand') once), it draws the posts that name a scene.
 * `words` are the scene's own short lines (never the whole summary); every one is optional but the `needed` ones. A | in the
 * big words is a line break.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root && typeof root === 'object') root.OVTitleHand = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const n = (x) => +Number(x).toFixed(2);
    const W = 400;

    function hash(text) {
        let x = 2166136261;
        for (const ch of String(text || '')) { x ^= ch.codePointAt(0); x = Math.imul(x, 16777619) >>> 0; }
        return x >>> 0;
    }
    /** The same numbers for the same seed, 0 to 1. */
    function rng(seed) {
        let h = hash(seed);
        return () => { h = (h + 0x6D2B79F5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }

    // ── Coming alive (live: a post's own page, 12-23) ───────────
    // While a live picture is drawn, L holds its cues: the pen writes stroke by stroke, cut-outs and stickers land one
    // after another, tape sticks, and the red pen (RED) comes last. A cue is a start and a length in its lane; they are
    // written as placeholders and set in seconds once the whole picture is known, so it all fits in BUDGET. Everything
    // drawn live is drawn still as well: the still copy is the finished picture (no script, no CSS, Calm and Off show
    // it), the moving copy has no filter and gives way to it when it is done, so no filter is redrawn while it moves.
    // The drawing never asks the dice for anything extra here, so a live title ends as exactly the picture it always is.
    let L = null;
    const BUDGET = 1.6, RED = new Set(['#d3271b', '#b3170f', '#e8261a']);
    const cue = (len, step, red) => { const lane = red ? L.red : L.main; L.cues.push({ red, t: lane.t, l: len }); lane.t += step; return L.cues.length - 1; };
    const tok = (i, k) => `\u0001${i}${k}\u0002`;
    const timed = (i, extra = '') => ` style="--t:${tok(i, 't')};--l:${tok(i, 'l')}${extra}"`;
    /** A stroke that writes itself. */
    const writes = (len, step, red) => ` class="ovth-w" pathLength="1"${timed(cue(len, step, red))}`;
    /** The still copy waits, hidden, until the moving copy made since `from` is done, then takes its place. */
    function swap(still, moving, from) {
        if (L.cues.length === from) return still;
        const end = ` style="--t:${tok(L.cues.length - 1, 'e')}"`;
        return still.replace(/^<(\w+)/, `<$1 class="ovth-sw"${end}`) + moving.replace(/^<(\w+)/, `<$1 class="ovth-mv" opacity="0"${end}`);
    }
    /** A thing that lands (a cut-out letter, a sticker, a label; tape sticks): `svg` is one element. */
    const lands = (svg, len, step, turn, kind = 'ovth-in') => (L ? `<g class="${kind}"${timed(cue(len, step), `;--r:${turn}deg`)}>${svg}</g>` : svg);
    const still = (draw) => { const keep = L; L = null; try { return draw(); } finally { L = keep; } };
    /** The placeholders in seconds: the red lane after the rest, the whole squeezed into BUDGET. */
    function settle(svg) {
        const main = Math.max(0, ...L.cues.filter((c) => !c.red).map((c) => c.t + c.l));
        const end = Math.max(main, ...L.cues.filter((c) => c.red).map((c) => main + c.t + c.l)), k = end > BUDGET ? BUDGET / end : 1;
        return svg.replace(/\u0001(\d+)([tle])\u0002/g, (_, i, f) => { const c = L.cues[i], t = (c.red ? main : 0) + c.t; return `${+((f === 't' ? t : f === 'l' ? c.l : t + c.l) * k).toFixed(3)}s`; });
    }

    // ── The hand ──────────────────────────────────────────────
    // One marker alphabet, capitals as people print them: [width, stroke, stroke …] on a height of 14.
    const G = {
        A: [10, 'M.2 14 Q3 6 5 0 Q7.4 7 9.8 14', 'M1.9 9.4 Q5 8.6 8.6 9'], B: [9.4, 'M1 .4 Q1.2 7 1 14', 'M.6 .4 Q8.6 -.6 8 3.4 Q7.4 6.6 1.4 6.7 Q9.8 6.4 9.2 10.6 Q8.4 14.4 .6 14'],
        C: [9, 'M8.8 2.4 Q6 -1 3 1 Q-.6 4 .4 9 Q1.6 14.6 5.6 14 Q8 13.6 9 11.6'], D: [9.6, 'M1 .2 Q1.4 7 1 14', 'M.2 .3 Q9.6 .4 9.4 7 Q9 14 .6 13.9'],
        E: [8.8, 'M8.4 .2 Q4 .6 1 .3 Q.7 7 1 13.9 Q5 14.2 8.8 13.6', 'M1 7 Q4 6.4 7.2 6.7'], F: [8.6, 'M8.6 0 Q4 .6 1 .3 Q.8 7 1.2 14', 'M1 7 Q4 6.5 7 6.7'],
        G: [9.6, 'M8.8 2.6 Q6 -1 3 1 Q-.6 4 .4 9 Q1.6 14.6 5.8 14 Q9.2 13.2 9 8.2 Q7 8.6 5.2 8.4'], H: [10, 'M1 .2 Q1.3 7 .9 14', 'M9 0 Q8.7 7 9.1 13.8', 'M1 7.3 Q5 6.5 9 6.8'],
        I: [3, 'M1.5 .1 Q1.8 7 1.5 14'], J: [7.4, 'M6.2 0 Q6.5 6 6 10.4 Q5.4 14.4 2.8 14 Q.8 13.7 .3 11'], K: [9.4, 'M1 0 Q1.3 7 1 14', 'M8.6 .2 Q5 4.6 1.3 7.8 Q5.6 10 9.2 14'],
        L: [8.4, 'M1 0 Q1.2 7 .9 13.8 Q5 14.2 8.4 13.5'], M: [12.4, 'M.6 14 Q1 6 1.8 .2 Q4 5 6.2 9.4 Q8.4 4.4 10.6 0 Q11.4 7 11.8 14'], N: [10, 'M1 14 Q1.2 6 1 .2 Q5 7 9 13.8 Q8.8 7 9.1 0'],
        O: [10.2, 'M5.6 .2 Q0 -.4 .4 7.2 Q.8 14.4 5.2 14 Q10 13.4 9.8 6.6 Q9.4 0 4.2 .3'], P: [9, 'M1 .2 Q1.4 7 1.1 14', 'M.4 .4 Q9.4 -.8 8.8 4 Q8.2 8 1.4 7.6'],
        Q: [10.4, 'M5.6 .2 Q0 -.4 .4 7.2 Q.8 14.4 5.2 14 Q10 13.4 9.8 6.6 Q9.4 0 4.2 .3', 'M6 10 Q8 12 10.4 15.2'], R: [9.6, 'M1 .2 Q1.4 7 1.1 14', 'M.4 .4 Q9.4 -.8 8.6 4 Q8 7.6 1.4 7.4 Q5 9.6 9.4 14'],
        S: [9, 'M8.4 2.2 Q6.4 -.6 3.6 .2 Q.4 1.4 1.4 4.2 Q2.4 6.2 5.4 7 Q9.2 8.4 8.4 11.2 Q7.2 14.6 3.4 14 Q1.2 13.6 .3 11.6'], T: [10, 'M.2 .5 Q5 .1 9.8 .3', 'M5 .4 Q5.3 7 4.9 14'],
        U: [10, 'M1 0 Q.8 5 1 9 Q1.4 14.2 5.2 14 Q9 13.8 9 9 Q9.3 4 9 .2'], V: [10, 'M.2 .2 Q3 7 5 14 Q7.2 6 9.8 0'], W: [13.4, 'M.2 0 Q1.6 7 3.6 13.8 Q5.2 8 6.8 4 Q8.2 9 10 13.8 Q12 7 13.2 .2'],
        X: [9.6, 'M.6 .2 Q5 7 9 14', 'M9 0 Q4.6 7 .4 14'], Y: [9.8, 'M.2 0 Q2.6 4 5 7 Q7.4 3.6 9.6 .2', 'M5 7 Q5.1 10 4.7 14'], Z: [9.6, 'M.6 .5 Q5 .1 9 .2 Q5 7 .5 13.8 Q5 14.1 9.4 13.4'],
        0: [9.4, 'M5 .1 Q.2 .2 .4 7.2 Q.8 14.2 4.8 14 Q9.2 13.6 9 6.8 Q8.6 .2 4.4 .3'], 1: [5, 'M.6 3 Q2.2 1.6 3.2 0 Q3.4 7 3.1 14'], 2: [9, 'M.8 3.2 Q2 -.4 5.2 .2 Q8.8 1.2 7.6 4.8 Q5.6 9 .6 13.8 Q5 14 9 13.5'],
        3: [8.6, 'M.8 1.6 Q4 -1 6.8 1 Q8.6 3.6 4 6.6 Q9.4 7.2 8.2 11 Q6.6 14.8 .6 13'], 4: [9.4, 'M6.6 14 Q6.8 6 6.6 0 Q3.4 5 .4 9.6 Q5 9.8 9.4 9.4'], 5: [8.8, 'M8 .2 Q4 .6 1.6 .3 Q1.2 3 1 6 Q5 4.4 7.6 7 Q9.4 10.6 6 13.4 Q3 14.8 .4 12.8'],
        6: [9, 'M7.4 .2 Q1.6 3 .6 9 Q.8 14.4 5 14 Q9 13 8.4 9.4 Q6.8 6 1 8.6'], 7: [8.8, 'M.4 .4 Q5 .2 8.6 .3 Q5 7 3.4 14'], 8: [9, 'M5 6.6 Q.6 5 1.6 2 Q3.6 -.8 6.8 .8 Q9 3.4 5 6.6 Q.2 8.4 .8 11.6 Q3 15 7 13.4 Q9.6 10 5 6.6'],
        9: [9, 'M8 5.4 Q2.6 8 1 4.6 Q.8 .8 4.8 .2 Q8.8 .6 8.2 6 Q7.8 11 4.6 14'],
        '.': [2.4, 'M1.2 13.4 L1.3 13.9'], ',': [2.6, 'M1.6 13 Q1.6 15.6 .5 16.6'], "'": [2.4, 'M1.4 0 Q1.4 2.4 .8 4'], '“': [5.4, 'M1.8 0 Q.4 1.6 .8 3.6', 'M4.6 0 Q3.2 1.6 3.6 3.6'], '”': [5.4, 'M1.4 0 Q2 2 .8 3.8', 'M4.2 0 Q4.8 2 3.6 3.8'],
        ':': [2.8, 'M1.4 4.6 L1.5 5.2', 'M1.4 11.6 L1.5 12.2'], ';': [2.8, 'M1.4 4.6 L1.5 5.2', 'M1.6 12 Q1.6 14.6 .5 15.6'], '!': [3, 'M1.6 0 Q1.6 5 1.4 9.4', 'M1.4 13.4 L1.5 13.9'], '?': [8, 'M.6 2.8 Q2.4 -.8 5.8 .4 Q8.6 2.6 5.6 5.8 Q3.6 7.4 3.8 9.8', 'M3.8 13.4 L3.9 13.9'],
        '-': [6, 'M.6 7.6 Q3 7 5.6 7.3'], '—': [11, 'M.6 7.6 Q5 7 10.4 7.4'], '/': [7, 'M6.6 -.4 Q3 7 .4 14.6'], '(': [4, 'M3.6 -.4 Q-.4 7 3.6 14.6'], ')': [4, 'M.4 -.4 Q4.4 7 .4 14.6'],
        '&': [10, 'M9.6 14 Q3 6 2.6 3 Q3 -.4 5.4 .4 Q7.4 2 4 5.6 Q-.6 9 .8 12 Q4 16 8.6 8.6'], '+': [8, 'M4 3.6 Q4.2 7 4 10.8', 'M.4 7.4 Q4 7 7.8 7.2'], '=': [8, 'M.6 5.2 Q4 4.8 7.6 5', 'M.6 9.6 Q4 9.2 7.6 9.4'],
        '#': [10, 'M3.6 1 Q3 7 2.2 13', 'M7.6 1 Q7 7 6.2 13', 'M.6 4.8 Q5 4.4 9.8 4.6', 'M.2 9.4 Q5 9 9.2 9.2'], '%': [11, 'M9.6 .4 Q5 7 1.4 13.6', 'M2.8 .6 Q.4 1 .8 3.4 Q3 5.6 4.6 3 Q4.8 .6 2.6 .6', 'M8.6 9 Q6.2 9.6 6.6 12 Q8.8 14.4 10.4 11.6 Q10.4 9 8.4 9'],
        '@': [13, 'M9 9.4 Q5 11 4.4 7.4 Q5 4 8.6 5 Q8.4 9.6 10.4 9.4 Q13 8 12 4 Q9.6 -.6 5 .6 Q-.4 3 .6 8.6 Q2.6 14.8 10 13.4'], '$': [9, 'M8.4 3.2 Q6.4 .8 3.6 1.4 Q.4 2.4 1.4 4.8 Q2.4 6.4 5.4 7 Q9.2 8.2 8.4 10.6 Q7.2 13.4 3.4 12.8 Q1.2 12.4 .3 10.8', 'M4.8 -.8 Q4.9 7 4.6 14.8'],
        '*': [7, 'M3.5 1 L3.5 7', 'M.8 2.4 L6.2 5.6', 'M6.2 2.4 L.8 5.6'],
    };
    // Marks are part of a glyph's strokes, not a transliteration or a font. Lower a marked capital's top
    // (or lift its bottom for a cedilla), keeping the whole letter in the hand's existing 14-unit line.
    // The base paths above use absolute coordinate pairs, so the transformed base has the same pen shape.
    const marks = {
        '\u0300': (x) => [`M${n(x - 1.5)} .4 Q${n(x - .6)} 1.7 ${n(x + 1)} 2.6`],
        '\u0301': (x) => [`M${n(x - 1)} 2.6 Q${n(x + .3)} 1.7 ${n(x + 1.5)} .4`],
        '\u0302': (x) => [`M${n(x - 2.1)} 2.6 Q${n(x - 1)} 1 ${n(x)} .4 Q${n(x + 1)} 1.3 ${n(x + 2.1)} 2.6`],
        '\u0303': (x) => [`M${n(x - 2.3)} 1.8 Q${n(x - 1.2)} -.1 ${n(x)} 1.5 Q${n(x + 1.2)} 3.1 ${n(x + 2.3)} 1.2`],
        '\u0308': (x) => [`M${n(x - 1.8)} 1.1 L${n(x - 1.7)} 1.4`, `M${n(x + 1.7)} 1.1 L${n(x + 1.8)} 1.4`],
        '\u030a': (x) => [`M${n(x)} .15 Q${n(x - 1.9)} .1 ${n(x - 1.75)} 1.8 Q${n(x - 1.7)} 3.5 ${n(x)} 3.4 Q${n(x + 1.9)} 3.3 ${n(x + 1.75)} 1.7 Q${n(x + 1.6)} .1 ${n(x)} .15`],
        '\u0327': (x) => [`M${n(x)} 10.4 Q${n(x - 1.1)} 11.5 ${n(x + .2)} 12 Q${n(x + 2)} 12.9 ${n(x + .6)} 14 Q${n(x - .8)} 14.6 ${n(x - 1.6)} 13.8`],
    };
    function marked(g, mark) {
        // Even the narrow I gets room for two dots: its measured advance is the width of the new letter.
        const width = Math.max(g[0], 6), dx = (width - g[0]) / 2, under = mark === '\u0327';
        const top = under ? 0 : 4.9, bottom = under ? 10.6 : 14;
        const base = g.slice(1).map((p) => {
            let coord = 0;
            return p.replace(/-?\d*\.?\d+/g, (v) => ` ${n(coord++ % 2 ? top + +v * (bottom - top) / 14 : +v + dx)}`);
        });
        return [width, ...base, ...marks[mark](width / 2)];
    }
    const handLetters = new Set();
    // Precomposed Latin capitals with one of the marks above (and only those); no folding another script.
    for (const [first, last] of [[0x00c0, 0x024f], [0x1e00, 0x1eff]]) {
        for (let code = first; code <= last; code++) {
            const letter = String.fromCharCode(code);
            if (letter !== letter.toUpperCase()) continue;
            const parts = [...letter.normalize('NFD')];
            if (parts.length !== 2 || !/^[A-Z]$/.test(parts[0]) || !marks[parts[1]]) continue;
            G[letter] = marked(G[parts[0]], parts[1]);
            handLetters.add(letter);
        }
    }
    // Letters with strokes of their own. All widths are the same units used by inkW and by the pen's advance.
    Object.assign(G, {
        'Ø': [G.O[0], ...G.O.slice(1), 'M.7 13.5 Q5.1 7 9.7 .5'],
        'Æ': [15, 'M.4 14 Q3.5 6.4 7.1 .3 Q7.4 7 7.2 13.8 Q11 14.2 14.6 13.6',
            'M7.1 .3 Q11 .6 14.4 .2', 'M2.6 8.6 Q6.8 7.8 13.2 8'],
        'Œ': [15.2, 'M8.3 .3 Q2.5 -.7 .8 4.5 Q-.7 10.3 3.5 13.6 Q5.9 14.5 8.3 13.8',
            'M14.8 .2 Q11 .6 8.2 .3 Q7.9 7 8.2 13.9 Q11.5 14.2 15 13.6', 'M8.2 7 Q11.4 6.4 13.5 6.7'],
        'ẞ': [10, 'M1 14 Q.7 7 1 3.4 Q1.3 -.2 5 .4 Q8.7 .2 9 3.4 Q8.9 5.3 5.4 6.7 Q9.8 7.4 9.2 10.9 Q8.6 14.4 4.5 13.7'],
        'Þ': [9.6, 'M1 .2 Q1.3 7 .9 14', 'M1.1 3.7 Q9.2 2.8 9 7.1 Q8.7 11.1 1.2 10.4'],
        'Ð': [G.D[0], ...G.D.slice(1), 'M.1 7.1 Q2.3 6.6 4.6 6.9'],
    });
    for (const letter of 'ØÆŒẞÞÐ') handLetters.add(letter);

    // Javascript uppercases ß as two S's; use the capital sharp S, a single letter in this hand and the other scenes.
    const upper = (s) => String(s).replace(/ß/g, 'ẞ').toUpperCase();
    // Compose supported decomposed marks before trimming or drawing a name; other scripts keep their old behaviour.
    const composeLetters = (s) => String(s).replace(/[A-Za-z][\u0300\u0301\u0302\u0303\u0308\u030a\u0327]/g, (pair) => {
        const letter = pair.normalize('NFC');
        return handLetters.has(upper(letter)) ? letter : pair;
    });
    const FOLD = { '’': "'", '‘': "'", '–': '-', '…': '...', '·': '-', '"': '”' };
    const fold = (s) => [...upper(composeLetters(s == null ? '' : s).replace(/(^|[\s(])"/g, '$1“'))].map((c) => FOLD[c] || c).join('');
    /** Can every letter of this be written by hand? (Another script is drawn by the plain treatments instead.) */
    const writable = (s) => [...fold(s)].every((c) => c === ' ' || c === '|' || G[c]);
    const LEAD = 2.6, SPACE = 6;
    const inkW = (s, cap) => [...fold(s)].reduce((w, c) => w + (c === ' ' ? SPACE : (G[c] || G['-'])[0] + LEAD), -LEAD) * cap / 14;
    /** Handwriting on the baseline y at cap height `cap`: no letter comes out the same twice. */
    function ink(s, x, y, cap, o) {
        const k = cap / 14, w = o.w || cap * 0.14;
        let cx = x, out = '', live = '';
        const from = L ? L.cues.length : 0, red = RED.has(o.c);
        for (const c of fold(s)) {
            if (c === ' ') { cx += SPACE * k; continue; }
            const g = G[c] || G['-'], r = o.r, rot = (r() - 0.5) * (o.wild == null ? 6 : o.wild), sc = 1 + (r() - 0.5) * 0.11;
            const parts = g.slice(1).map((p) => p.replace(/-?\d*\.?\d+/g, (v) => ` ${n(+v + (r() - 0.5) * 0.5)}`));
            const at = `transform="translate(${n(cx)} ${n(y - cap + (r() - 0.5) * cap * 0.1)}) rotate(${n(rot)} ${n(g[0] * k / 2)} ${n(cap / 2)}) scale(${n(k * sc)})" stroke-width="${n(w / k / sc * (1 + (r() - 0.5) * 0.16))}"`;
            out += `<path d="${parts.join('')}" ${at}/>`;
            if (L) live += `<g ${at}>${parts.map((d) => `<path d="${d}"${writes(0.14, 0.055, red)}/>`).join('')}</g>`;
            cx += (g[0] + LEAD) * k;
        }
        const head = `fill="none" stroke="${o.c}" stroke-linecap="round" stroke-linejoin="round"`, done = `<g ${head}${o.f ? ` filter="url(#${o.f})"` : ''}>${out}</g>`;
        if (!L) return done;
        (red ? L.red : L.main).t += 0.12;
        return swap(done, `<g ${head}>${live}</g>`, from);
    }
    /** The cap height at which one line fits `width`, at most `max`. */
    const fit = (s, width, max) => Math.min(max, max * width / Math.max(1, inkW(s, max)));
    /** Words into lines no wider than `width` at cap height `cap`, in the hand's own widths; a | is a line break the writer chose. */
    function wrap(text, width, cap) {
        const out = [];
        for (const part of String(text || '').split('|')) {
            let fresh = true;
            for (const w of part.trim().split(/\s+/).filter(Boolean)) {
                const last = out[out.length - 1];
                if (!fresh && inkW(`${last} ${w}`, cap) <= width) out[out.length - 1] = `${last} ${w}`; else out.push(w);
                fresh = false;
            }
        }
        return out;
    }
    /** The largest writing that puts the text into `rows` lines of `width`: { cap, lines }. */
    function block(text, width, rows, max, min = 9) {
        for (let cap = max; cap > min; cap -= 0.5) {
            const l = wrap(text, width, cap);
            if (l.length <= rows && l.every((x) => inkW(x, cap) <= width)) return { cap, lines: l };
        }
        return { cap: min, lines: wrap(text, width, min).slice(0, rows) };
    }
    /** One line in pen (`fill` for a drawing that is filled, `more` for its last attributes). */
    function pen(d, c, w, f, fill = 'none', more = '') {
        const line = `<path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`, done = `${line}${f ? ` filter="url(#${f})"` : ''}${more}/>`;
        if (!L) return done;
        const from = L.cues.length;
        return swap(done, `<g>${line}${more}${writes(RED.has(c) ? 0.42 : 0.3, RED.has(c) ? 0.36 : 0.16, RED.has(c))}/></g>`, from);
    }

    // ── Things on the desk ────────────────────────────────────
    const wob = (r, j) => (r() - 0.5) * j;
    const patch = (r, x, y, w, h, j) => [[x, y], [x + w / 2, y], [x + w, y], [x + w, y + h / 2], [x + w, y + h], [x + w / 2, y + h], [x, y + h], [x, y + h / 2]].map(([a, b]) => `${n(a + wob(r, j))},${n(b + wob(r, j))}`).join(' ');
    const tape = (x, y, a, w = 46) => lands(tapeOf(x, y, a, w), 0.26, 0.1, a > 0 ? 4 : -4, 'ovth-in ovth-tp');
    const tapeOf = (x, y, a, w) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})"><path d="M0 0 L${w} 0 L${w - 2} 4 L${w} 8 L${w - 2} 12 L${w} 15 L0 15 L2 11 L0 7 L2 3 Z" fill="#f3ebc2" fill-opacity=".62"/></g>`;
    /** An embossed strip out of a label maker. */
    function strip(text, x, y, h, c, rot, f) {
        const s = upper(text).slice(0, 30), w = n(s.length * h * 0.56 + h * 0.9);
        return { w, svg: lands(`<g transform="rotate(${n(rot)} ${n(x + w / 2)} ${n(y + h / 2)})" filter="url(#${f}sh)"><rect x="${n(x)}" y="${n(y)}" width="${w}" height="${h}" rx="1.4" fill="${c}"/><rect x="${n(x)}" y="${n(y)}" width="${w}" height="${n(h * 0.3)}" fill="#fff" fill-opacity=".13"/><text x="${n(x + w / 2)}" y="${n(y + h * 0.72)}" text-anchor="middle" textLength="${n(w - h * 0.9)}" font-family="'Courier New','Droid Sans Mono',monospace" font-weight="700" font-size="${n(h * 0.64)}" fill="#fff" stroke="#fff" stroke-width=".35">${esc(s)}</text></g>`, 0.3, 0.1, rot > 0 ? 5 : -5) };
    }
    const STRIPS = ['#b3170f', '#0f766e', '#1d4ed8', '#23252e', '#7c2d92', '#a16207'];
    const ring = (x, y, k) => `<g fill="none" stroke="#7a4b1d"><ellipse cx="${x}" cy="${y}" rx="${n(27 * k)}" ry="${n(25 * k)}" stroke-opacity=".2" stroke-width="4.5"/><ellipse cx="${x + 1.5}" cy="${y + 1}" rx="${n(28 * k)}" ry="${n(25 * k)}" stroke-opacity=".14" stroke-width="1.4"/></g>`;

    const PAPERS = [['#f6f0e2', '#1b1714'], ['#17151a', '#f7f2e8'], ['#c4281c', '#fff4e2'], ['#f2c230', '#1c1608'], ['#ece6d8', '#a3160f'], ['#23407f', '#f5f2ea'], ['#fbf8f1', '#17151a'], ['#2c2a2f', '#f2c230'], ['#7fb8a4', '#10241c'], ['#e7d9bd', '#23407f'], ['#d98a94', '#2a0a16']];
    const FACES = [["'OV Brand','Nunito',sans-serif", 900], ["Georgia,'Noto Serif',serif", 700], ["'Courier New','Droid Sans Mono',monospace", 700], ["Georgia,'Noto Serif',serif", 700, 'italic'], ["Impact,'Arial Narrow','Roboto Condensed',sans-serif", 900], ['system-ui,sans-serif', 800]];
    const cutCW = (c) => (/[IJ1'.,:;!“”’]/.test(c) ? 0.5 : /[MW]/.test(c) ? 1.12 : 0.82);
    const cutW = (word, size) => [...word].reduce((w, c) => w + (/[“”’'.,:;]/.test(c) ? size * 0.42 : size * cutCW(upper(c)) + size * 0.045), 0);
    /** One word cut letter by letter out of magazines. */
    function cut(word, x, y, size, r, f, last) {
        let cx = x, out = '';
        for (const ch of word) {
            if (/[“”’'.,:;]/.test(ch)) {
                const q = /[“”]/.test(ch), w = size * 0.42;
                out += lands(`<text x="${n(cx + w / 2)}" y="${n(y + size * (q ? 1.02 : 0.92))}" text-anchor="middle" font-family="Georgia,'Noto Serif',serif" font-weight="900" font-size="${n(size * (q ? 1.4 : 1.15))}" fill="#c4281c">${esc(ch)}</text>`, 0.3, 0.05, 8);
                cx += w; continue;
            }
            const up = upper(ch), low = r() < 0.22 && /[A-Z]/.test(up) && !/[IJL]/.test(up), w = size * cutCW(up), h = size * (1.08 + r() * 0.16);
            let i; do i = Math.floor(r() * PAPERS.length); while (i === last.i); last.i = i;
            const [bg, fg] = PAPERS[i], [fam, wt, st] = FACES[Math.floor(r() * FACES.length)], fs = size * (0.92 + r() * 0.16);
            out += lands(`<g transform="translate(0 ${n(wob(r, size * 0.16))}) rotate(${n(wob(r, 13))} ${n(cx + w / 2)} ${n(y + h / 2)})"><polygon points="${patch(r, cx, y, w, h, size * 0.13)}" fill="${bg}" filter="url(#${f}sh)"/>${r() < 0.24 ? `<path d="M${n(cx + 2)} ${n(y + h * 0.26)}h${n(w - 4)}M${n(cx + 2)} ${n(y + h * 0.52)}h${n(w - 4)}M${n(cx + 2)} ${n(y + h * 0.78)}h${n(w - 4)}" stroke="${fg}" stroke-opacity=".16"/>` : ''}<text x="${n(cx + w / 2)}" y="${n(y + h / 2 + fs * 0.345)}" text-anchor="middle" textLength="${n(w * 0.74)}" lengthAdjust="spacingAndGlyphs" font-family="${fam}" font-weight="${wt}"${st ? ` font-style="${st}"` : ''} font-size="${n(fs)}" fill="${fg}">${esc(low ? ch.toLowerCase() : up)}</text></g>`, 0.34, 0.075, L && L.cues.length % 2 ? 7 : -6);
            cx += w + size * 0.045;
        }
        return out;
    }

    // Small drawings, 60 x 46, one pen.
    const DOODLES = { __proto__: null,
        spooked: (c, p) => `${pen('M2 2 Q30 -1 58 1 Q60 18 58 35 Q30 37 1 35 Q-1 18 2 2Z', c, 2.4, '', p)}${pen('M22 36 Q22 42 17 45 Q30 46 43 45 Q38 42 38 36', c, 2.4)}<path d="M10 9 Q30 5 50 9 Q53 20 48 29 Q30 33 12 29 Q7 20 10 9" fill="${c}"/><ellipse cx="22" cy="17" rx="5.4" ry="4" fill="${p}"/><ellipse cx="38" cy="17" rx="5.4" ry="4" fill="${p}"/><circle cx="23.6" cy="17.4" r="1.7" fill="${c}"/><circle cx="39.6" cy="17.4" r="1.7" fill="${c}"/>${pen('M24 25 Q30 22.6 36 25', p, 1.8)}`,
        chart: (c) => `${pen('M4 44 L4 2', c, 2.6)}${pen('M2 42 L58 41', c, 2.6)}${pen('M8 36 L18 27 L26 31 L37 16 L43 21 L54 5', c, 3.2)}${pen('M45 5 L55 4 L55 14', c, 3.2)}`,
        bug: (c) => `${pen('M30 12 Q16 12 16 26 Q18 42 30 42 Q42 42 44 26 Q44 12 30 12Z', c, 2.6)}${pen('M30 13 L30 41 M17 22 L6 17 M16 30 L4 31 M19 37 L9 44 M43 22 L54 17 M44 30 L56 31 M41 37 L51 44', c, 2.2)}${pen('M23 12 Q22 4 17 3 M37 12 Q38 4 43 3', c, 2.2)}`,
        eye: (c) => `${pen('M3 24 Q30 -2 57 24 Q30 48 3 24Z', c, 2.6)}<circle cx="30" cy="23" r="9" fill="${c}"/>`,
        rocket: (c) => `${pen('M30 2 Q44 14 40 32 L20 32 Q16 14 30 2Z', c, 2.6)}${pen('M20 26 L10 38 L21 35 M40 26 L50 38 L39 35 M26 38 L24 46 M31 38 L31 45 M36 38 L38 46', c, 2.4)}<circle cx="30" cy="17" r="4" fill="${c}"/>`,
        phone: (c) => `${pen('M18 2 L42 2 Q45 2 45 5 L45 42 Q45 45 42 45 L18 45 Q15 45 15 42 L15 5 Q15 2 18 2Z', c, 2.6)}${pen('M26 40 L34 40 M22 14 Q30 8 38 14 M25 19 Q30 15 35 19', c, 2.4)}`,
        camera: (c) => `${pen('M4 12 L38 11 L38 38 L4 39Z', c, 2.6)}${pen('M39 20 L56 12 L56 38 L39 30', c, 2.6)}<circle cx="13" cy="19" r="3" fill="${c}"/>`,
        coffee: (c) => `${pen('M10 16 L44 16 Q43 42 34 44 L20 44 Q11 42 10 16Z', c, 2.6)}${pen('M44 20 Q56 20 53 30 Q50 36 41 35 M18 10 Q14 6 18 1 M27 10 Q23 6 27 1 M36 10 Q32 6 36 1', c, 2.2)}`,
        lock: (c) => `${pen('M14 21 L46 21 L46 44 L14 44Z', c, 2.6)}${pen('M20 21 Q18 3 30 3 Q42 3 40 21', c, 2.6)}<circle cx="30" cy="31" r="3.4" fill="${c}"/>`,
        star: (c) => pen('M30 3 L37 18 L54 20 L41 30 L46 45 L30 36 L14 45 L19 30 L6 20 L23 18Z', c, 2.6),
    };
    const doodle = (name, x, y, k, rot, c, p) => (DOODLES[name] ? `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(rot)}) scale(${n(k)})">${DOODLES[name](c, p || 'none')}</g>` : '');

    // ── The scenes ────────────────────────────────────────────
    const S = Object.create(null);
    const label = (w, k, r, x, y, right) => { if (!w.label) return ''; const c = STRIPS[Math.floor(r() * STRIPS.length)], len = String(w.label).slice(0, 30).length * 15 * 0.56 + 13.5; return strip(w.label, right ? W - len - x : x, y, 15, c, right ? 2 : -2, k).svg; };

    /** His own words, cut out of magazines under a jab in marker. */
    S.ransom = { about: 'a ransom note: somebody\'s own words cut out of magazines, under a jab in marker', slots: {
        quote: { max: 60, needed: true, about: 'the words cut out, exactly as said' }, jab: { max: 16, about: 'marker above it' }, struck: { max: 12, about: 'a gold word crossed out' }, gold: { max: 14, about: 'gold words that stay, with a crown on (instead of struck)' },
        sticky: { max: 8, about: 'on a yellow note' }, aside: { max: 32, about: 'a pen note with an arrow at the words' }, when: { max: 18, about: 'day and time on a label' }, doodle: { max: 12, about: 'one drawing' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        let s = label(w, f, r, 12, 8), y = 26;
        if (w.jab) { const cap = fit(w.jab, w.sticky ? 262 : 366, 34); s += `<g transform="rotate(-3 120 70)">${ink(w.jab, 14, y + 52, cap, { c: '#f7f1e4', f: `${f}mk`, r, w: cap * 0.17 })}</g>`; }
        if (w.sticky) s += `<g transform="rotate(4 330 60)"><g filter="url(#${f}sh)"><path d="M286 30 L372 27 L375 84 Q340 92 289 88 Z" fill="#ffe066"/></g><path d="M286 30 L372 27 L372.6 39 L286.4 42 Z" fill-opacity=".07"/>${ink(w.sticky, 330 - inkW(w.sticky, fit(w.sticky, 70, 22)) / 2, 73, fit(w.sticky, 70, 22), { c: '#1d1a12', w: 4, r, wild: 4 })}</g>`;
        if (w.jab || w.sticky) y = 88; else if (w.gold) y = 46;
        const plate = w.struck || w.gold;
        if (plate) {
            const t = upper(plate), tw = Math.min(336, t.length * 46);
            s += `<defs><linearGradient id="${f}au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".3" stop-color="#e2ab2f"/><stop offset=".5" stop-color="#fff0a6"/><stop offset=".72" stop-color="#b87a12"/><stop offset="1" stop-color="#f6d365"/></linearGradient></defs><g transform="translate(0 ${y - 88}) rotate(-2 200 130)"><rect x="14" y="96" width="${tw + 22}" height="62" fill="#1a1620" filter="url(#${f}tn)"/><text x="${n(25 + tw / 2)}" y="149" text-anchor="middle" textLength="${n(tw)}" lengthAdjust="spacingAndGlyphs" font-family="'OV Brand','Nunito',sans-serif" font-weight="900" font-size="64" fill="url(#${f}au)" stroke="#5d3c06">${esc(t)}</text>${w.struck ? `${pen(`M8 134 Q${n(tw * 0.3)} 116 ${n(tw * 0.55)} 130 T${n(tw + 34)} 118`, '#e8261a', 7, `${f}mk`)}${pen(`M${n(tw + 30)} 140 Q${n(tw * 0.7)} 124 ${n(tw * 0.45)} 142 T10 118`, '#e8261a', 7, `${f}mk`)}` : ''}</g>`;
            // struck: the crown slides off; gold: it still sits on the first letter, a little too large
            s += `<g transform="${w.struck ? `translate(${n(tw + 24)} ${y + 4}) rotate(34) scale(1.12)` : `translate(12 ${y - 10}) rotate(-17) scale(1.25)`}"><path d="M0 26 L-3 4 L9 14 L17 -2 L26 13 L38 2 L35 26 Z" fill="#ffd23f" stroke="#1a1408" stroke-width="2.6" stroke-linejoin="round" filter="url(#${f}mk)"/><circle cx="17" cy="-4" r="2.6" fill="#e8261a"/></g>`; y += 82;
        }
        const words = String(w.quote).replace(/'/g, '’').replace(/\|/g, ' ').split(/\s+/).filter(Boolean); let size = 50, rows;
        for (; size > 16; size -= 1) { // as big as the note allows, in at most five rows
            rows = []; let x = 0;
            for (const word of words) { const ww = cutW(word, size); if (!rows.length || x + ww > 356) { rows.push([]); x = 0; } rows[rows.length - 1].push(word); x += ww + size * 0.34; }
            if (rows.length <= (words.length > 9 ? 6 : 4) && words.every((q) => cutW(q, size) <= 356)) break;
        }
        const wide = (row) => row.reduce((a, q) => a + cutW(q, size), 0) + size * 0.34 * (row.length - 1), rh = size * 1.3, top = y + 6, h = rows.length * rh + 34;
        s += `<g filter="url(#${f}sh)"><path d="M6 ${top} L392 ${top + 6} L388 ${n(top + h - 2)} L250 ${n(top + h + 2)} L120 ${n(top + h - 4)} L10 ${n(top + h)} Z" fill="#d9c7a3" filter="url(#${f}tn)"/></g>${pen(`M10 ${n(top + h / 2)} Q200 ${n(top + h / 2 - 7)} 388 ${n(top + h / 2 + 1)}`, '#6b5530', 1.4, '', 'none', ' stroke-opacity=".22"')}${pen(`M203 ${top + 6} Q197 ${n(top + h / 2)} 202 ${n(top + h - 3)}`, '#fff', 1.8, '', 'none', ' stroke-opacity=".28"')}${ring(338, n(top + h - 30), 1)}`;
        const last = { i: -1 }, free = rows.map((row, i) => [372 - wide(row), i]).sort((a, b) => b[0] - a[0])[0];
        rows.forEach((row, i) => { let x = i === free[1] && free[0] > 120 ? 20 : (W - wide(row)) / 2; for (const word of row) { s += cut(word, x, top + 14 + i * rh, size, r, f, last); x += cutW(word, size) + size * 0.34; } });
        const at = 20 + wide(rows[free[1]]) + 12, fy = top + 14 + free[1] * rh, red = '#b3170f';
        if (free[0] > 120) {
            const room = 384 - at, dw = w.doodle && DOODLES[w.doodle] ? Math.min(62, room * 0.4) : 0;
            if (dw) s += doodle(w.doodle, 384 - dw, fy + 2, dw / 60, 5, '#1d1a12', '#f7f1e4');
            if (w.aside) { const a = block(w.aside, room - dw - 24, 2, 13, 7); a.lines.forEach((l, i) => { s += `<g transform="rotate(-4 ${n(at)} ${n(fy)})">${ink(l, at + 14, fy + a.cap + 4 + i * a.cap * 1.5, a.cap, { c: red, w: a.cap * 0.165, r, wild: 5 })}</g>`; }); s += pen(`M${n(at + 12)} ${n(fy + 22)} Q${n(at - 3)} ${n(fy + 27)} ${n(at)} ${n(fy + rh * 0.82)} M${n(at - 6)} ${n(fy + rh * 0.68)} L${n(at)} ${n(fy + rh * 0.84)} L${n(at + 7)} ${n(fy + rh * 0.68)}`, red, 2); }
        } else if (w.aside) { const cap = fit(w.aside, 220, 12); s += ink(w.aside, 160, top + h + 20, cap, { c: '#ffb4a4', w: cap * 0.165, r, wild: 5 }); }
        if (w.when) s += strip(w.when, 24, top + h - 12, 14, '#23252e', -2, f).svg;
        s += tape(-6, top + 16, -38) + tape(362, top - 10, 40) + tape(352, top + h + 2, -36);
        return [s, top + h + (w.aside && free[0] <= 120 ? 30 : 16)];
    } };

    /** Graded: the title in blue pen, the teacher in red. */
    S.homework = { about: 'homework on lined paper, marked in red pen by a teacher', slots: {
        text: { max: 70, needed: true, about: 'the title, written by the pupil' }, wrong: { max: 20, about: 'the word of it the teacher circles' }, right: { max: 24, about: 'the correction' }, remark: { max: 44, about: 'the teacher\'s question beside it' },
        name: { max: 24, about: 'after "name:"' }, subject: { max: 22, about: 'after "class:"' }, grade: { max: 2, about: 'F, A+ …' }, aside: { max: 12, about: 'see me' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const blue = '#24408e', red = '#d3271b', b = block(w.text, 312, 5, 31, 13), lh = Math.max(27, Math.ceil(b.cap * 1.75 / 27) * 27) > 54 ? 54 : b.cap > 15 ? 48 : 34, head = w.name || w.subject ? 84 : 40;
        const tail = w.right || w.remark ? 62 : 14, h = head + b.lines.length * lh + tail + 26; let s = `<g filter="url(#${f}sh)"><path d="M6 14 L394 8 L396 ${h} L10 ${h + 6} Z" fill="#fbf9f1"/></g>`;
        for (let y = 74; y < h - 6; y += lh / 2) s += `<path d="M9 ${n(y + 1)} L394 ${n(y - 3)}" stroke="#9db7dd" stroke-opacity=".7"/>`;
        s += `<path d="M52 13 L56 ${h + 5}" stroke="#e58a8a" stroke-width="1.4"/>${[0.16, 0.5, 0.84].map((q) => `<circle cx="27" cy="${n(q * h)}" r="8" fill="#0d0d10"/>`).join('')}`;
        if (w.name) s += ink(`name: ${w.name}`, 66, 44, fit(`name: ${w.name}`, 220, 12.5), { c: blue, r, wild: 5, w: 1.6 });
        if (w.subject) s += ink(`class: ${w.subject}`, 66, 64, fit(`class: ${w.subject}`, 220, 10.5), { c: '#4a63a8', r, wild: 5, w: 1.4 });
        const bad = [...fold(w.wrong || '')].filter((c) => /[A-Z0-9' ]/.test(c) || handLetters.has(c)).join('').trim(); let hit = null;
        b.lines.forEach((l, i) => {
            const y = head + b.cap + 12 + i * lh; s += ink(l, 64, y, b.cap, { c: blue, r, wild: 5, w: b.cap * 0.125 });
            const at = bad ? fold(l).indexOf(bad) : -1; if (at >= 0 && !hit) hit = { x: 64 + (at ? inkW(`${fold(l).slice(0, at)}`, b.cap) + (LEAD + SPACE / 9) * b.cap / 14 : 0), w: inkW(bad, b.cap), y };
        });
        const foot = head + b.lines.length * lh + 34;
        if (hit) { const { x, y } = hit, a = x - 9, z = x + hit.w + 9, t = y - b.cap - 9, u = y + 10, m = (a + z) / 2; s += pen(`M${n(z - 4)} ${n(t + 3)} Q${n(m)} ${n(t - 8)} ${n(a + 14)} ${n(t + 2)} Q${n(a - 9)} ${n((t + u) / 2)} ${n(a + 6)} ${n(u - 2)} Q${n(m)} ${n(u + 7)} ${n(z - 6)} ${n(u - 2)} Q${n(z + 13)} ${n((t + u) / 2)} ${n(z)} ${n(t + 2)} Q${n(z - 28)} ${n(t - 5)} ${n(m + 6)} ${n(t - 4)}`, red, 3, `${f}mk`); if (w.right) s += pen(`M${n(m)} ${n(u + 5)} Q${n(m - 2)} ${n(u + 15)} ${n(m - 16)} ${n(foot - 18)}`, red, 2.2, `${f}mk`); }
        let rx = 70; if (w.right) { const cap = fit(w.right, w.remark ? 140 : 300, 20); s += ink(w.right, rx, foot + 12, cap, { c: red, r, w: cap * 0.14, f: `${f}mk` }); rx += inkW(w.right, cap) + 20; }
        if (w.remark) { const m = block(w.remark, 382 - rx, 2, 12.5, 7); m.lines.forEach((l, i) => { s += ink(l, rx, foot + (m.lines.length > 1 ? 0 : 10) + i * m.cap * 1.55, m.cap, { c: red, r, wild: 5, w: m.cap * 0.16, f: `${f}mk` }); }); }
        if (w.grade) s += `<g transform="rotate(9 348 52)">${ink(w.grade, 352 - inkW(w.grade, 40) / 2, 72, 40, { c: red, r, w: 6, f: `${f}mk` })}${pen('M376 30 Q350 8 324 32 Q308 60 332 82 Q362 92 382 68 Q390 46 372 26', red, 3.2, `${f}mk`)}</g>`;
        if (w.aside) s += `<g transform="rotate(-5 330 112)">${ink(w.aside, 384 - inkW(w.aside, 13), 112, 13, { c: red, r, w: 2.1, f: `${f}mk` })}</g>`;
        if (w.label) s += label(w, f, r, 16, h - 6, true); s += tape(168, 2, -2, 70);
        return [s, h + 18];
    } };

    /** A fridge door covered in moulded plastic letter magnets, and a little note held under a round magnet. */
    S.fridge = { about: 'a fridge door: colourful letter magnets land one at a time, beside a note held by a magnet', slots: {
        text: { max: 48, needed: true, about: 'the big magnet letters' }, note: { max: 30, about: 'a little handwritten note under a magnet' } },
    draw(w, r, f) {
        const title = upper(w.text), room = 270;
        const advance = (c, size) => size * (c === ' ' ? .42 : cutCW(c) + .14);
        const width = (line, size) => [...line].reduce((sum, c) => sum + advance(c, size), 0);
        // Keep words together where there is room, and break a long word into magnets instead of losing its end.
        function arrange(size, breaks) {
            const rows = []; let row = '';
            const next = () => { if (row) rows.push(row); row = ''; };
            for (const segment of (breaks ? title.split('|') : [title.replace(/\|/g, ' ')])) {
                for (const word of segment.trim().split(/\s+/).filter(Boolean)) {
                    if (row && width(row + ' ' + word, size) > room) next();
                    if (row) row += ' ';
                    for (const c of word) { if (row && width(row + c, size) > room) next(); row += c; }
                }
                next();
            }
            return rows;
        }
        let size = 46, rows;
        for (; size > 18; size -= 2) { rows = arrange(size, true); if (rows.length <= 5) break; }
        rows = arrange(size, true);
        if (rows.length > 5) rows = arrange(size, false); // an excessive number of manual breaks still keeps every letter
        const step = size + 12, noteY = 76 + rows.length * step, h = Math.max(240, noteY + 111);
        const enamels = ['#d8e6df', '#ead9c8', '#cbdee8'], enamel = enamels[Math.floor(r() * enamels.length)];
        let s = `<g data-ov-fridge-door=""><rect x="19" y="13" width="362" height="${h - 20}" rx="23" fill="#263b40" opacity=".47"/><rect x="24" y="8" width="350" height="${h - 16}" rx="20" fill="${enamel}" stroke="#86999a" stroke-width="1.6"/><path d="M44 18 H354 Q365 18 365 31 V${h - 32}" fill="none" stroke="#fff" stroke-opacity=".63" stroke-width="3" stroke-linecap="round"/><path d="M24 53 H374" stroke="#647b7d" stroke-width="2.5"/><path d="M24 56 H374" stroke="#fff" stroke-opacity=".7"/><rect x="302" y="28" width="48" height="8" rx="4" fill="#9bb0b0"/><rect x="341" y="76" width="14" height="84" rx="7" fill="#91a5a4"/><rect x="341" y="73" width="9" height="82" rx="4.5" fill="#f6f4ec"/></g>`;
        const colours = ['#bc332c', '#2459a3', '#0e786d', '#b75b16', '#74509c', '#51792c'];
        let colour = Math.floor(r() * colours.length);
        for (const [i, row] of rows.entries()) {
            let x = 188 - width(row, size) / 2;
            for (const c of row) {
                const a = advance(c, size);
                if (c !== ' ') {
                    const cx = x + a / 2, y = 66 + size + i * step + wob(r, 3), turn = wob(r, 9), ink = colours[colour++ % colours.length], tw = a * .76;
                    // Two moulded faces, the deeper one offset like a solid plastic magnet, without a moving filter.
                    const glyph = `text-anchor="middle" textLength="${n(tw)}" lengthAdjust="spacingAndGlyphs" font-family="'OV Brand','Nunito',system-ui,sans-serif" font-weight="900" font-size="${n(size)}" stroke-linejoin="round"`;
                    s += lands(`<g data-ov-fridge-letter="${esc(c)}" transform="rotate(${n(turn)} ${n(cx)} ${n(y - size / 2)})"><text x="${n(cx + 1.4)}" y="${n(y + 2.3)}" ${glyph} fill="#253b42" stroke="#253b42" stroke-width="1.4" opacity=".42">${esc(c)}</text><text x="${n(cx)}" y="${n(y)}" ${glyph} fill="${ink}" stroke="${ink}" stroke-width=".8">${esc(c)}</text></g>`, .32, .065, turn > 0 ? 7 : -7);
                }
                x += a;
            }
        }
        const turn = -4 + wob(r, 5), noteX = 112 + wob(r, 12), noteW = 164, noteH = 79;
        let paper = `<g data-ov-fridge-note="" transform="rotate(${n(turn)} ${n(noteX + noteW / 2)} ${n(noteY)})"><path d="M${n(noteX + 2)} ${noteY + 4} H${n(noteX + noteW + 3)} V${noteY + noteH + 4} H${n(noteX + 2)}Z" fill="#253b42" opacity=".18"/><path d="M${n(noteX)} ${noteY} H${n(noteX + noteW)} V${noteY + noteH - 11} L${n(noteX + noteW - 12)} ${noteY + noteH} H${n(noteX)}Z" fill="#fff1b6" stroke="#c7ab68"/><path d="M${n(noteX + noteW - 12)} ${noteY + noteH} V${noteY + noteH - 11} H${n(noteX + noteW)}" fill="#e5c980"/>`;
        for (let i = 0; i < 3; i++) paper += `<path d="M${n(noteX + 12)} ${noteY + 28 + i * 16} H${n(noteX + noteW - 12)}" stroke="#b9a571" stroke-opacity=".36"/>`;
        s += lands(`${paper}</g>`, .26, .26, 5);
        if (w.note && writable(w.note)) {
            // The paper lands first, then the pen writes on the still paper, then the magnet holds the note.
            const lines = wrap(w.note.replace(/\|/g, ' '), noteW - 26, 12);
            s += `<g transform="rotate(${n(turn)} ${n(noteX + noteW / 2)} ${n(noteY)})">`;
            for (const [i, line] of lines.entries()) s += ink(line, noteX + 12, noteY + 26 + i * 16, fit(line, noteW - 24, 12), { c: '#28445b', r, wild: 3, w: 1.5 });
            s += '</g>';
        }
        const pinX = noteX + noteW / 2;
        s += lands(`<g data-ov-fridge-pin=""><circle cx="${n(pinX + 1.4)}" cy="${noteY + 5}" r="10.5" fill="#253b42" opacity=".25"/><circle cx="${n(pinX)}" cy="${noteY + 2}" r="10" fill="#c4281c"/><circle cx="${n(pinX - 2)}" cy="${noteY - 1}" r="3.1" fill="#fff" opacity=".48"/></g>`, .28, .12, -4);
        return [s, h];
    } };

    /** A mixtape. */
    S.cassette = { about: 'a cassette with a handwritten label: sound, speech, music, recordings', slots: { text: { max: 56, needed: true, about: 'on the label' }, side: { max: 8, about: 'side A' }, aside: { max: 30, about: 'a note under it with an arrow' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const b = block(w.text, 296, 2, 25, 10), three = [['#e8622c', '#f2b632', '#2aa198'], ['#c4281c', '#23407f', '#f2c230'], ['#7c2d92', '#d9487a', '#f2b632'], ['#0f766e', '#7fb8a4', '#e8622c']][Math.floor(r() * 4)];
        let s = `<g filter="url(#${f}sh)"><rect x="10" y="22" width="380" height="246" rx="16" fill="#26292f"/><rect x="14" y="26" width="372" height="238" rx="13" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="1.5"/><path d="M88 268 L104 224 H296 L312 268 Z" fill="#1c1e23" stroke="#fff" stroke-opacity=".1"/></g>`;
        for (const [x, y] of [[26, 38], [374, 38], [26, 252], [374, 252], [200, 246]]) s += `<circle cx="${x}" cy="${y}" r="5.4" fill="#14161a" stroke="#fff" stroke-opacity=".2"/><path d="M${x - 3} ${y - 2} l6 4" stroke="#fff" stroke-opacity=".35" stroke-width="1.4"/>`;
        s += `<g transform="rotate(${n(wob(r, 2.4))} 200 120)"><path d="M32 44 H368 V206 H32 Z" fill="#f4ecd8" filter="url(#${f}tn)"/>${three.map((c, i) => `<path d="M33 ${174 + i * 10.5} H367 v7.6 H33 Z" fill="${c}"/>`).join('')}${[80, 114].map((y) => `<path d="M46 ${y} H354" stroke="#8a7f68" stroke-opacity=".5"/>`).join('')}`;
        b.lines.forEach((l, i) => { s += ink(l, 50, 76 + i * 34 - (b.lines.length === 1 ? -17 : 0), b.cap, { c: '#1f2430', r, wild: 5, w: b.cap * 0.143 }); });
        s += `<rect x="104" y="124" width="192" height="44" rx="22" fill="#15171b"/><rect x="166" y="131" width="68" height="30" rx="4" fill="#3a2c22"/><path d="M166 161 A40 40 0 0 0 ${n(186 + r() * 30)} 131 H166 Z" fill="#1c1410"/>${[132, 268].map((x) => `<g transform="rotate(${n(r() * 60)} ${x} 146)"><circle cx="${x}" cy="146" r="16" fill="#f4ecd8"/>${[0, 60, 120, 180, 240, 300].map((a) => `<rect x="${x - 2.4}" y="131.6" width="4.8" height="7" fill="#15171b" transform="rotate(${a} ${x} 146)"/>`).join('')}<circle cx="${x}" cy="146" r="6" fill="#15171b"/></g>`).join('')}${w.side ? ink(w.side, 360 - inkW(w.side, 10), 60, 10, { c: '#b3170f', r, w: 1.7 }) : ''}</g>`;
        if (w.aside) { const cap = fit(w.aside, 250, 13); s += ink(w.aside, 338 - inkW(w.aside, cap), 293, cap, { c: '#7ee8da', r, w: cap * 0.165 }) + pen('M350 252 Q376 266 372 288 M364 280 L372 289 L380 279', '#7ee8da', 2.6, `${f}mk`); }
        return [s + label(w, f, r, 24, 10), w.aside ? 304 : 282];
    } };

    /** A chalkboard. */
    S.chalk = { about: 'a chalkboard: how something works, a number, a plan', slots: { text: { max: 48, needed: true, about: 'the big words' }, small: { max: 24, about: 'above them' }, struck: { max: 12, about: 'crossed out after the small words' }, more: { max: 60, about: 'two or three small lines under them' }, doodle: { max: 12, about: 'one drawing (chart, rocket …)' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const cl = '#f2efe6', yel = '#ffe08a', dim = '#c9d6cd', ch = `${f}ch`, b = block(w.text, w.doodle && !w.more ? 230 : 336, 3, 38, 12), top = w.small ? 78 : 50, more = w.more ? block(w.more, w.doodle ? 200 : 336, 3, 14, 8) : null;
        const h = top + b.lines.length * b.cap * 1.4 + (more ? 22 + more.lines.length * more.cap * 1.7 : 14) + 20; const H = Math.max(200, h);
        let s = `<g filter="url(#${f}sh)"><rect x="4" y="16" width="392" height="${n(H)}" rx="5" fill="#8a5a30" stroke="#5b3818" stroke-width="2"/><rect x="16" y="28" width="368" height="${n(H - 24)}" fill="${r() < 0.5 ? '#20352c' : '#23282f'}"/></g><g fill="none" stroke="#fff" stroke-width="36"><path d="M34 70 Q160 44 300 78 Q356 92 366 66" stroke-opacity=".06"/><path d="M44 ${n(H - 60)} Q200 ${n(H - 92)} 350 ${n(H - 40)}" stroke-opacity=".05"/></g>`;
        if (w.small) { const cap = fit(`${w.small} ${w.struck || ''}`, 336, 16); s += ink(w.small, 34, 62, cap, { c: dim, r, f: ch }); if (w.struck) { const x = 34 + inkW(`${w.small} `, cap) + 12, xw = inkW(w.struck, cap); s += ink(w.struck, x, 62, cap, { c: '#e6a8a0', r, f: ch }) + pen(`M${n(x - 6)} ${n(62 - cap * 0.4)} Q${n(x + xw / 2)} ${n(62 - cap)} ${n(x + xw + 6)} ${n(62 - cap * 0.5)} M${n(x - 3)} ${n(64)} Q${n(x + xw / 2)} ${n(62 - cap * 0.5)} ${n(x + xw + 4)} ${n(62 - cap)}`, '#e6a8a0', 3, ch); } }
        b.lines.forEach((l, i) => { const y = top + b.cap + i * b.cap * 1.4, key = i === b.lines.length - 1; s += ink(l, 34, y, b.cap, { c: key ? yel : cl, r, wild: 5, f: ch }); if (key) s += pen(`M36 ${n(y + 9)} Q${n(36 + inkW(l, b.cap) / 2)} ${n(y + 4)} ${n(34 + inkW(l, b.cap))} ${n(y + 8)} M44 ${n(y + 15)} Q${n(40 + inkW(l, b.cap) / 2)} ${n(y + 10)} ${n(18 + inkW(l, b.cap))} ${n(y + 14)}`, yel, 3, ch); });
        if (more) more.lines.forEach((l, i) => { s += ink(l, 34, top + b.lines.length * b.cap * 1.4 + 26 + more.cap + i * more.cap * 1.7, more.cap, { c: i ? dim : cl, r, wild: 5, f: ch }); });
        if (w.doodle && DOODLES[w.doodle]) { const k = more ? 1.9 : 1.7; const at = [370 - 60 * k, H - 6 - 46 * k, k, wob(r, 5), '#9fe0b8'], done = `<g filter="url(#${ch})">${still(() => doodle(w.doodle, ...at))}</g>`; const from = L ? L.cues.length : 0; s += L ? swap(done, `<g>${doodle(w.doodle, ...at)}</g>`, from) : done; }
        s += `<rect x="40" y="${n(H + 9)}" width="34" height="8" rx="3.4" fill="#f7f4ea"/><rect x="82" y="${n(H + 10)}" width="22" height="7" rx="3" fill="${yel}"/><rect x="300" y="${n(H + 4)}" width="58" height="14" rx="3" fill="#5a4a3e"/><rect x="300" y="${n(H + 13)}" width="58" height="6" rx="2" fill="#d8d2c4"/>`;
        return [s + label(w, f, r, 12, 5, true), H + 30];
    } };

    /** A till receipt: a list of changes and what they cost (nothing). */
    S.receipt = { about: 'a till receipt: a list of changes, each with its price, usually nothing', slots: { text: { max: 34, needed: true, about: 'the shop name on top' }, items: { max: 150, about: 'up to five things, separated by |, a price after = if any' }, total: { max: 16, about: 'the total, "$0.00"' }, aside: { max: 26, about: 'in pen across it' }, when: { max: 22, about: 'date and time' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const items = String(w.items || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 5).map((x) => x.split('=').map((v) => v.trim())), mono = "font-family=\"'Courier New','Droid Sans Mono',monospace\"", b = block(w.text, 226, 2, 25, 10);
        const y0 = 42 + b.lines.length * b.cap * 1.45, h = y0 + 26 + items.length * 21 + 92; let zig = ''; for (let x = 322; x >= 78; x -= 11) zig += ` L${x - 5.5} ${n(h + 8)} L${x - 11} ${n(h)}`;
        let s = `<g transform="rotate(${n(-1.6 + wob(r, 1.6))} 200 ${n(h / 2)})"><g filter="url(#${f}sh)"><path d="M67 20 L327 16 L328 ${n(h)}${zig} Z" fill="#fcfbf6"/></g><path d="M69 ${n(h * 0.46)} Q200 ${n(h * 0.46 - 5)} 326 ${n(h * 0.46 + 1)}" fill="none" stroke="#000" stroke-opacity=".08" stroke-width="2"/>`;
        b.lines.forEach((l, i) => { s += ink(l, 198 - inkW(l, b.cap) / 2, 34 + b.cap + i * b.cap * 1.45, b.cap, { c: '#17151a', r, wild: 4, w: b.cap * 0.16 }); });
        s += `<g fill="#26231f" font-size="12.5" ${mono}><text x="198" y="${n(y0 + 12)}" text-anchor="middle" font-size="10">${esc(w.when || 'THANK YOU, COME AGAIN')}</text><path d="M84 ${n(y0 + 20)} H312" stroke="#26231f" stroke-dasharray="4 3"/>`;
        items.forEach(([t, p], i) => { const y = n(y0 + 38 + i * 21); s += `<text x="84" y="${y}" font-weight="700"${t.length > 23 ? ' textLength="168" lengthAdjust="spacingAndGlyphs"' : ''}>${esc(upper(t).slice(0, 30))}</text><text x="312" y="${y}" text-anchor="end">${esc((p || '$0.00').slice(0, 8))}</text>`; });
        const ty = y0 + 34 + items.length * 21; s += `<path d="M84 ${n(ty - 6)} H312" stroke="#26231f" stroke-dasharray="4 3"/><text x="84" y="${n(ty + 16)}" font-size="19" font-weight="700">TOTAL</text><text x="312" y="${n(ty + 16)}" text-anchor="end" font-size="19" font-weight="700">${esc(w.total || '$0.00')}</text></g>`;
        let bx = 112; while (bx < 282) { const bw = 1 + Math.floor(r() * 4); s += `<rect x="${bx}" y="${n(ty + 28)}" width="${bw}" height="24" fill="#17151a"/>`; bx += bw + 1 + Math.floor(r() * 3); }
        if (w.aside) { const cap = fit(w.aside, 190, 17), aw = inkW(w.aside, cap), ay = ty + 24; s += `<g transform="rotate(-9 200 ${n(ay)})">${ink(w.aside, 306 - aw, ay + 40, cap, { c: '#d3271b', r, w: cap * 0.15, f: `${f}mk` })}${pen(`M${n(300 - aw)} ${n(ay + 48)} Q${n(306 - aw / 2)} ${n(ay + 42)} 310 ${n(ay + 47)}`, '#d3271b', 2.6, `${f}mk`)}</g>`; }
        return [`${s}</g>${label(w, f, r, 20, 8)}`, h + 22];
    } };

    /** The post's own picture, taped up as a print with a caption. */
    S.photo = { about: 'the post\'s own picture as a print, taped up with a caption in marker', slots: { text: { max: 52, needed: true, about: 'the caption' }, aside: { max: 26, about: 'a pen note with an arrow into the picture' }, label: { max: 30, about: 'the label strip' } }, picture: true,
    draw(w, r, f, image) {
        const b = block(w.text, 318, 2, 24, 10), a = -2.4 + wob(r, 3), h = 246 + b.lines.length * b.cap * 1.5;
        let s = `<g transform="rotate(${n(a)} 200 160)"><g filter="url(#${f}sh)"><path d="M26 18 H374 V${n(h)} H26 Z" fill="#f8f5ec"/></g><rect x="40" y="32" width="320" height="188" fill="#15171b"/><image href="${esc(image)}" x="40" y="32" width="320" height="188" preserveAspectRatio="xMidYMid slice"/><rect x="40" y="32" width="320" height="188" fill="none" stroke="#000" stroke-opacity=".25"/>`;
        b.lines.forEach((l, i) => { s += ink(l, 200 - inkW(l, b.cap) / 2, 236 + b.cap + i * b.cap * 1.5, b.cap, { c: '#1f2430', r, wild: 5, w: b.cap * 0.15 }); });
        s += '</g>'; if (w.aside) { const cap = fit(w.aside, 200, 13); s += `<g transform="rotate(-4 200 200)">${ink(w.aside, 60, 206, cap, { c: '#ffe066', r, w: cap * 0.18, f: `${f}mk` })}${pen(`M${n(66 + inkW(w.aside, cap))} 200 Q${n(100 + inkW(w.aside, cap))} 194 ${n(108 + inkW(w.aside, cap))} 166 M${n(99 + inkW(w.aside, cap))} 174 l9.5 -9 l7 11`, '#ffe066', 2.8, `${f}mk`)}</g>`; }
        return [s + tape(4, 40, -42, 62) + tape(344, 2, 38, 62) + label(w, f, r, 14, h - 2, true), h + 24];
    } };

    /** Shipped. */
    S.box = { about: 'a cardboard box with the title stencilled on it: something shipped, moved or delivered', slots: { text: { max: 44, needed: true, about: 'stencilled on the side' }, to: { max: 22, about: 'on the address label after "to:"' }, from: { max: 22, about: 'after "from:"' }, aside: { max: 22, about: 'in marker, "handle with vibes"' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const l = wrap(w.text, 330, 24).slice(0, 3), long = Math.max(...l.map((x) => x.length)), fs = Math.min(54, 560 / Math.max(long, 6)), h = Math.max(210, 116 + l.length * fs * 1.02 + 84);
        let s = `<g filter="url(#${f}sh)"><path d="M8 58 L392 52 L394 ${n(h)} L6 ${n(h + 5)} Z" fill="#c2935b"/><path d="M8 58 L46 22 L356 18 L392 52 Z" fill="#a97b45"/></g><path d="M172 20 L230 19.4 L236 100 L166 101 Z" fill="#e8d7a8" fill-opacity=".75"/><path d="M8 58 L392 52" stroke="#7d5628" stroke-opacity=".6" stroke-width="1.6"/>${[70, 118, 166, 214].map((y) => `<path d="M8 ${y} L392 ${y - 5}" stroke="#7d5628" stroke-opacity=".08" stroke-width="7"/>`).join('')}`;
        l.forEach((x, i) => { const y = 100 + fs + i * fs * 1.02, tw = Math.min(350, x.length * fs * 0.62); s += `<g transform="rotate(-.8 200 ${n(y)})" filter="url(#${f}ch)"><text x="26" y="${n(y)}" textLength="${n(tw)}" lengthAdjust="spacingAndGlyphs" font-family="'OV Brand','Nunito',sans-serif" font-weight="900" font-size="${n(fs)}" fill="#3a2410">${esc(upper(x))}</text></g>`; });
        const ly = h - 74; if (w.to || w.from) s += `<g transform="rotate(${n(wob(r, 5))} 110 ${n(ly + 28)})"><g filter="url(#${f}sh)"><rect x="24" y="${n(ly)}" width="176" height="58" rx="2" fill="#fbf9f1"/></g>${w.from ? ink(`from: ${w.from}`, 34, ly + 22, fit(`from: ${w.from}`, 156, 10), { c: '#23407f', r, w: 1.5 }) : ''}${w.to ? ink(`to: ${w.to}`, 34, ly + 45, fit(`to: ${w.to}`, 156, 13), { c: '#1f2430', r, w: 2 }) : ''}</g>`;
        s += `<g transform="translate(330 ${n(ly - 2)})" fill="none" stroke="#3a2410" stroke-width="3" stroke-linejoin="round" filter="url(#${f}ch)"><path d="M10 26 L10 4 M4 11 L10 3 L16 11 M34 26 L34 4 M28 11 L34 3 L40 11 M2 32 L42 32"/></g>`;
        if (w.aside) { const cap = fit(w.aside, 158, 13); s += `<g transform="rotate(-5 300 ${n(ly + 48)})">${ink(w.aside, 378 - inkW(w.aside, cap), ly + 54, cap, { c: '#b3170f', r, w: cap * 0.17, f: `${f}mk` })}</g>`; }
        return [s + label(w, f, r, 14, 4, true), h + 14];
    } };

    /** A sheet of die-cut stickers, one word or two on each. */
    S.stickers = { about: 'die-cut stickers slapped over each other: something playful, new for people', slots: { text: { max: 48, needed: true, about: 'the title, a word or two a sticker' }, doodle: { max: 12, about: 'one drawing' }, aside: { max: 26, about: 'in marker beside them' }, label: { max: 30, about: 'the label strip' } },
    draw(w, r, f) {
        const sets = [['#ff5a3c', '#ffe066', '#2aa198', '#fbf8f1', '#7c3aed'], ['#f2c230', '#23407f', '#e8622c', '#7fb8a4', '#fbf8f1'], ['#d9487a', '#fbf8f1', '#22d3ee', '#f2c230', '#17151a']][Math.floor(r() * 3)], words = String(w.text).replace(/\|/g, ' ').split(/\s+/).filter(Boolean), group = [];
        for (const x of words) { const last = group[group.length - 1]; if (last && (last.length + x.length < 9 || x.length < 3 || last.length < 3)) group[group.length - 1] = `${last} ${x}`; else group.push(x); }
        const long = Math.max(...group.map((g) => g.length)), fs = Math.max(26, Math.min(62, 480 / Math.max(5, long))), rows = []; let x = 0;
        for (const g of group) { const gw = g.length * fs * 0.64 + fs * 0.62; if (!rows.length || x + gw > 384) { rows.push([]); x = 0; } rows[rows.length - 1].push([g, gw]); x += gw - 6; }
        let s = '', i = Math.floor(r() * 5), y = 30; const lum = (c) => { const v = parseInt(c.slice(1), 16); return ((v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11); };
        for (const row of rows) {
            const total = row.reduce((a, g) => a + g[1] - 6, 6), start = Math.max(6, (W - total) / 2 + wob(r, 30)); let sx = Math.min(start, 394 - total); if (sx < 4) sx = 4;
            for (const [g, gw] of row) { const c = sets[i++ % 5], ty = y + wob(r, 8), pill = r() < 0.45, rx = pill ? fs * 0.62 : 9, dark = lum(c) > 130 ? '#17151a' : '#fbf8f1'; s += lands(`<g transform="rotate(${n(wob(r, 11))} ${n(sx + gw / 2)} ${n(ty + fs * 0.6)})"><g filter="url(#${f}sh)"><rect x="${n(sx - 4)}" y="${n(ty - 4)}" width="${n(gw + 8)}" height="${n(fs * 1.24 + 8)}" rx="${n(rx + 4)}" fill="#fff"/></g><rect x="${n(sx)}" y="${n(ty)}" width="${n(gw)}" height="${n(fs * 1.24)}" rx="${n(rx)}" fill="${c}"/><path d="M${n(sx + rx)} ${n(ty + 4)} H${n(sx + gw - rx)}" stroke="#fff" stroke-opacity=".45" stroke-width="3" stroke-linecap="round"/><text x="${n(sx + gw / 2)}" y="${n(ty + fs * 0.96)}" text-anchor="middle" textLength="${n(gw - fs * 0.6)}" lengthAdjust="spacingAndGlyphs" font-family="'OV Brand','Nunito',sans-serif" font-weight="900" font-size="${n(fs)}" fill="${dark}">${esc(upper(g))}</text></g>`, 0.36, 0.13, L && L.cues.length % 2 ? 12 : -10); sx += gw - 6; }
            y += fs * 1.24 + 8;
        }
        if (w.doodle && DOODLES[w.doodle]) s += `<g transform="rotate(8 340 ${n(y + 24)})"><g filter="url(#${f}sh)"><circle cx="344" cy="${n(y + 26)}" r="35" fill="#fff"/></g><circle cx="344" cy="${n(y + 26)}" r="31" fill="${sets[(i + 2) % 5]}"/>${doodle(w.doodle, 321, y + 8, 0.76, 0, lum(sets[(i + 2) % 5]) > 130 ? '#17151a' : '#fbf8f1', '#fff')}</g>`;
        if (w.aside) { const cap = fit(w.aside, w.doodle ? 270 : 360, 15); s += `<g transform="rotate(-3 150 ${n(y + 30)})">${ink(w.aside, 16, y + 34, cap, { c: '#f7f1e4', r, w: cap * 0.165, f: `${f}mk` })}</g>`; }
        return [s + label(w, f, r, 12, 4), y + (w.doodle ? 66 : w.aside ? 46 : 14)];
    } };

    const SCENES = Object.fromEntries(Object.entries(S).map(([k, v]) => [k, { about: v.about, slots: v.slots, ...(v.picture ? { picture: true } : {}) }]));
    /** Only the scene's own slots, one line each, cut to their length; null when a needed one is missing or cannot be written. */
    function clean(scene, words) {
        const sc = S[scene]; if (!sc || !words || typeof words !== 'object' || Array.isArray(words)) return null;
        const out = {};
        for (const [k, rule] of Object.entries(sc.slots)) {
            const v = composeLetters(words[k] == null ? '' : words[k]).replace(/\s+/g, ' ').trim().slice(0, rule.max).trim();
            if (v && (k !== 'doodle' || DOODLES[v])) out[k] = v;
            // A | is only a line break: a needed line of nothing but breaks has no words to draw (the ransom note had no rows).
            if (rule.needed && (!out[k] || !/[^\s|]/.test(out[k]) || !writable(out[k]))) return null;
        }
        if (out.struck) delete out.gold;   // one plate: crossed out wins
        return out;
    }
    const DEFS = (f, seed) => `<filter id="${f}sh" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx=".8" dy="2" stdDeviation="1.3" flood-color="#000" flood-opacity=".55"/></filter><filter id="${f}mk" x="-6%" y="-12%" width="112%" height="124%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="${seed % 97}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.1"/></filter><filter id="${f}tn" x="-4%" y="-12%" width="108%" height="124%"><feTurbulence type="fractalNoise" baseFrequency=".07" numOctaves="3" seed="${seed % 89}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7"/></filter><filter id="${f}ch" x="-4%" y="-10%" width="108%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="${seed % 83}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.6 2.7" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>`;

    /** The scene as one SVG, or '' (unknown scene, a needed line missing, a photo without a picture): the caller draws its plain title then. */
    function art(opts) {
        const o = opts || {}, sc = S[o.scene], words = clean(o.scene, o.words);
        // The addresses devblog.js's safeUrl keeps for the post's cover (http, https, protocol-relative, same site), so a post
        // whose cover shows also gets its print; anything else (javascript:, data:) has no picture.
        const src = String(o.image || '').trim(), image = /^(https?:)?\/\//i.test(src) || (src.startsWith('/') && !src.startsWith('//')) ? src : '';
        if (!sc || !words || (sc.picture && !image)) return '';
        const seed = hash(`${o.seed || o.title || ''}|${o.scene}|${JSON.stringify(words)}`), f = `ovth${seed.toString(36)}`;
        L = o.live ? { cues: [], main: { t: 0 }, red: { t: 0 } } : null;
        try {
            const [body, h] = sc.draw(words, rng(seed), f, image);
            const svg = `<svg class="ovth ovth-${o.scene}${L ? ' ovth-live' : ''}" viewBox="-8 0 416 ${Math.ceil(h)}"${o.crop ? ' preserveAspectRatio="xMidYMin slice"' : ''}${o.decorative ? ' aria-hidden="true"' : ` role="img" aria-label="${esc(o.label || o.title || '')}"`} xmlns="http://www.w3.org/2000/svg"><defs>${DEFS(f, seed)}</defs>${body}</svg>`;
            return L ? settle(svg) : svg;
        } finally { L = null; }
    }

    return { art, clean, SCENES, DOODLES: Object.keys(DOODLES), writable };
}));
