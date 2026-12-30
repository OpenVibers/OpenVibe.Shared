'use strict';
/**
 * openvibe-shared/endless-animations: an animation without end may only move or fade a thing.
 *
 * It runs for as long as the page is open, so it must be one the browser plays beside the page (transform, opacity).
 * One box-shadow that pulsed without end kept a page 10 to 37 % busy with nobody touching it (2026-12-28). The repair
 * is the shared ring: draw the ring or glow once in a ::before or ::after and animate only its opacity and transform,
 * with one of the keyframes below (the same text in every stylesheet that uses them):
 *
 *   ov-ring    the ring breathes: at the middle of a beat it is at --ov-ring-o (opacity, 1) and --ov-ring-s (scale, 1);
 *              at the ends it is what the pseudo-element is at rest (usually opacity: 0).
 *   ov-ripple  the ring goes out: from opacity 1 at its own size to --ov-ring-s and opacity 0 at 70 % of the beat (at rest
 *              it has opacity: 0, so a page with motion Off shows no ring).
 *   ov-band    a light crosses a placeholder while it loads: a ::after three times as wide as its box (inset: 0 -100%)
 *              carries the band in its middle third, and goes from a third of its width left to a third right. The box
 *              clips it (position: relative; overflow: hidden). At rest it is at translateX(-33.333%), the band out of
 *              sight, so motion Off shows the placeholder still. The band replaces what it passes, as a moving
 *              background did: the outer thirds carry the box's own colour, or nothing when the box keeps its own.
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
 * list may shrink, never grow), and on a stylesheet that uses or defines ov-ring, ov-ripple or ov-band without their one text
 * (keyframes are the page's, not the sheet's: another text in any sheet changes every ring on the page).
 * Within one rule it reads animation, animation-name and animation-iteration-count (and their -webkit- names, which
 * Chrome plays as the same) in order, as the browser does; a name and a count set in two different rules for the same
 * element are not joined.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const LIGHT = new Set(['transform', 'opacity', 'translate', 'scale', 'rotate', 'offset-distance', 'animation-timing-function', 'visibility']);
const KEYFRAMES = Object.freeze({
    'ov-ring': '@keyframes ov-ring { 50% { opacity: var(--ov-ring-o, 1); transform: scale(var(--ov-ring-s, 1)); } }',
    'ov-ripple': '@keyframes ov-ripple { from { opacity: 1; } 70%, to { opacity: 0; transform: scale(var(--ov-ring-s, 1)); } }',
    'ov-band': '@keyframes ov-band { from { transform: translateX(-33.333%); } to { transform: translateX(33.333%); } }',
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
// An iteration count is endless when one of its words is the keyword (in any case, also as a var() fallback); a name
// that only contains the word, such as glow-infinite, is not.
const endless = (v) => v.split(/[\s(),]+/).some((w) => w.toLowerCase() === 'infinite');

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
            // The block's names and counts as the browser ends up with them: declarations in order, the later one wins
            // unless the earlier is !important; a shorthand sets both (its count is 1 when it names none).
            const known = (text) => text.split(/\s+/).find((w) => props.has(w) || KEYFRAMES[w]);
            const set = { names: { list: [], important: false }, counts: { list: [], important: false } };
            const put = (key, list, important) => { if (important || !set[key].important) set[key] = { list, important }; };
            for (const d of m[1].split(';')) {
                const i = d.indexOf(':');
                if (i <= 0) continue;
                const prop = d.slice(0, i).trim().toLowerCase().replace(/^-webkit-(?=animation)/, '');
                let value = d.slice(i + 1).trim();
                const important = /!\s*important\s*$/i.test(value);
                value = value.replace(/!\s*important\s*$/i, '').trim();
                if (prop === 'animation') {
                    const items = splitTop(value);
                    put('names', items.map(known), important);
                    put('counts', items.map(endless), important);
                } else if (prop === 'animation-name') put('names', splitTop(value).map(known), important);
                else if (prop === 'animation-iteration-count') put('counts', splitTop(value).map(endless), important);
                else continue;
                for (const n of splitTop(value).map(known)) if (n && KEYFRAMES[n]) used.add(n);
            }
            const counts = set.counts.list;
            const list = set.names.list.map((name, i) => [name, counts.length ? counts[i % counts.length] : false]);
            for (const [name, forever] of list) {
                if (!name) continue;
                if (!forever || !props.has(name)) continue;
                const h = [...props.get(name)].filter((p) => !LIGHT.has(p));
                if (h.length) heavy.add(`${s.file} ${name}: ${h.sort().join(', ')}`);
            }
        }
        for (const k of s.frames) if (KEYFRAMES[k.name]) used.add(k.name);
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
