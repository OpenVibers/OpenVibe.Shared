'use strict';
/**
 * openvibe-shared/endless-animations: an animation without end may only move or fade a thing.
 *
 * It runs for as long as the page is open, so it must be one the browser plays beside the page (transform, opacity).
 * One box-shadow that pulsed without end kept a page 10 to 37 % busy with nobody touching it (2026-12-28). The repair
 * is the shared ring: draw the ring or glow once in a ::before or ::after and animate only its opacity and transform,
 * with one of the two keyframes below (the same text in every stylesheet that uses them):
 *
 *   ov-ring    the ring breathes: at the middle of a beat it is at --ov-ring-o (opacity, 1) and --ov-ring-s (scale, 1);
 *              at the ends it is what the pseudo-element is at rest (usually opacity: 0).
 *   ov-ripple  the ring goes out: from opacity 1 at its own size to --ov-ring-s and opacity 0 at 70 % of the beat (at rest
 *              it has opacity: 0, so a page with motion Off shows no ring).
 *
 * The ring must not sit inside an element that is animated itself (a dot that grows): Chrome then plays both on the page.
 * Draw what grows in the same pseudo-element instead.
 *
 * A site's own test is three lines:
 *
 *   'use strict';
 *   const path = require('path');
 *   require('openvibe-shared/endless-animations').check(path.join(__dirname, '..', 'public'), [ ... what is still allowed ... ]);
 *
 * check() fails on an endless animation that repaints and is not on the list, on a name on the list that is gone (the
 * list may shrink, never grow), and on a stylesheet that uses ov-ring or ov-ripple without their one text.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const LIGHT = new Set(['transform', 'opacity', 'translate', 'scale', 'rotate', 'offset-distance', 'animation-timing-function', 'visibility']);
const KEYFRAMES = Object.freeze({
    'ov-ring': '@keyframes ov-ring { 50% { opacity: var(--ov-ring-o, 1); transform: scale(var(--ov-ring-s, 1)); } }',
    'ov-ripple': '@keyframes ov-ripple { from { opacity: 1; } 70%, to { opacity: 0; transform: scale(var(--ov-ring-s, 1)); } }',
});
const SKIP = /(^|\/)(node_modules|test|tests|vendor|dist|coverage)(\/|$)|(^|\/)\.|\.min\.css$/;
// A comma list split at its own commas, not those inside cubic-bezier() or var().
function splitTop(v) {
    const out = [];
    let depth = 0, cur = '';
    for (const c of v) {
        if (c === '(') depth++; else if (c === ')') depth--;
        if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}
const squash = (s) => s.replace(/\s+/g, '').replace(/;\}/g, '}');

function cssFiles(root) {
    const out = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            const rel = path.relative(root, path.join(dir, e.name)).split(path.sep).join('/');
            if (SKIP.test(rel)) continue;
            if (e.isDirectory()) walk(path.join(dir, e.name));
            else if (e.name.endsWith('.css')) out.push(rel);
        }
    };
    walk(root);
    return out;
}

// Every @keyframes block with its balanced body, so a block inside @media is found as well.
function keyframesIn(css) {
    const out = [];
    for (const m of css.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g)) {
        let depth = 1, i = m.index + m[0].length;
        while (i < css.length && depth) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
        out.push({ name: m[1], text: css.slice(m.index, i), body: css.slice(m.index + m[0].length, i - 1), start: m.index, end: i });
    }
    return out;
}

/** What repaints without end under `root`: one line `<file> <keyframes>: <properties>`, sorted, plus the shared-ring faults. */
function scan(root) {
    const sheets = cssFiles(root).map((file) => ({ file, css: fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '') }));
    const props = new Map();
    for (const s of sheets) {
        s.frames = keyframesIn(s.css);
        for (const k of s.frames) {
            const own = props.get(k.name) || new Set();
            for (const b of k.body.matchAll(/\{([^{}]*)\}/g)) for (const d of b[1].split(';')) if (d.includes(':')) own.add(d.split(':')[0].trim().toLowerCase());
            props.set(k.name, own);
        }
    }
    const heavy = new Set(), faults = [];
    for (const s of sheets) {
        let rest = s.css;
        for (const k of [...s.frames].reverse()) rest = rest.slice(0, k.start) + rest.slice(k.end);
        const used = new Set();
        for (const m of rest.matchAll(/\{([^{}]*)\}/g)) {
            const decl = new Map();
            for (const d of m[1].split(';')) { const i = d.indexOf(':'); if (i > 0) decl.set(d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()); }
            // Each animation of a list on its own: [name text, endless?].
            const list = splitTop(decl.get('animation') || '').map((a) => [a, /\binfinite\b/.test(a)]);
            const counts = splitTop(decl.get('animation-iteration-count') || '');
            splitTop(decl.get('animation-name') || '').forEach((n, i) => list.push([n, /\binfinite\b/.test(counts.length ? counts[i % counts.length] : '')]));
            for (const [text, endless] of list) {
                const name = text.split(/\s+/).find((w) => props.has(w) || KEYFRAMES[w]);
                if (!name) continue;
                if (KEYFRAMES[name]) used.add(name);
                if (!endless || !props.has(name)) continue;
                const h = [...props.get(name)].filter((p) => !LIGHT.has(p));
                if (h.length) heavy.add(`${s.file} ${name}: ${h.sort().join(', ')}`);
            }
        }
        for (const name of used) {
            const own = s.frames.filter((k) => k.name === name);
            if (!own.length || own.some((k) => squash(k.text) !== squash(KEYFRAMES[name]))) faults.push(`${s.file} ${name}: carry it as ${KEYFRAMES[name]}`);
        }
    }
    return { heavy: [...heavy].sort(), faults };
}

/** Asserts that `root` repaints without end only where `allowed` says so, and that every name on `allowed` is still there. */
function check(root, allowed = [], { quiet = false } = {}) {
    const { heavy, faults } = scan(root);
    assert.deepStrictEqual(heavy.filter((x) => !allowed.includes(x)), [], 'an endless animation moves or fades only: draw the ring once in a ::before or ::after and fade it (openvibe-shared/endless-animations)');
    assert.deepStrictEqual(allowed.filter((x) => !heavy.includes(x)), [], 'gone from the stylesheets: take it off the list');
    assert.deepStrictEqual(faults, [], 'a stylesheet that uses the shared ring carries its one text');
    if (!quiet) console.log(`endless-animations: every endless animation under ${path.basename(root)} moves or fades, ${heavy.length} still allowed`);
    return heavy;
}

module.exports = { LIGHT, KEYFRAMES, scan, check };
