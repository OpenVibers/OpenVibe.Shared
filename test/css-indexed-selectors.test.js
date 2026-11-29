'use strict';
// Selectors Chrome can index (4.349.0). A selector whose last part is only a multi-argument :is()/:where() is tried on
// every element of every restyle (Chrome 156: 3,006 tries on a 3,000-element page, against 0 for `:is(.a), :is(.b)`);
// on a Live channel's load such selectors were 386 of 578 ms of selector matching. The hand-written stylesheets wrote
// them out as lists of one-argument :is()/:where(): same weight, same forgiving parsing. The count left (an :is() whose
// arguments weigh differently cannot be split without changing which rule wins) may fall, never rise.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LIMIT = 1;    // 4.349.0: agent-session.css's motion-off :is(.ovas-now, .ovas-working i)::before (unequal weights)

function splitTop(s, sep) {
    const out = []; let depth = 0, cur = '';
    for (const c of s) {
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        if (depth === 0 && sep.includes(c)) { out.push(cur); cur = ''; continue; }
        cur += c;
    }
    out.push(cur);
    return out;
}
function subject(sel) {
    let depth = 0, last = 0;
    for (let i = 0; i < sel.length; i++) {
        const c = sel[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (depth === 0 && /[\s>+~]/.test(c)) last = i + 1;
    }
    return sel.slice(last);
}
/** The subject is only multi-argument :is()/:where() (and pseudo-classes): nothing for Chrome to index it by. */
function unindexed(sel) {
    const subj = subject(sel.trim());
    let outside = subj, prev = null;
    const groups = [];
    while (prev !== outside) { prev = outside; outside = outside.replace(/:(is|where|not|has|nth-[a-z-]+|lang|dir)\(([^()]*)\)/, (m, name, inner) => { groups.push([name, inner]); return ''; }); }
    outside = outside.replace(/::?[a-zA-Z-]+/g, '');
    if (/[#.[]/.test(outside) || /^[a-zA-Z]/.test(outside) || subj.startsWith(':root')) return false;
    if (groups.some(([n, inner]) => (n === 'is' || n === 'where') && splitTop(inner, ',').length === 1)) return false;
    return groups.some(([n, inner]) => (n === 'is' || n === 'where') && splitTop(inner, ',').length > 1);
}
/** Every style rule's selectors in a stylesheet (comments and @keyframes left out). */
function selectors(css) {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    let i = 0, start = 0, depth = 0, frames = -1;
    for (; i < src.length; i++) {
        const c = src[i];
        if (c === '{') {
            const prelude = src.slice(start, i).trim();
            if (prelude.startsWith('@')) { if (/^@(-webkit-)?keyframes/.test(prelude)) frames = depth; }
            else if (frames < 0) out.push(...splitTop(prelude, ',').map((s) => s.trim()).filter(Boolean));
            depth++; start = i + 1;
        } else if (c === '}') { depth--; if (depth === frames) frames = -1; start = i + 1; }
        else if (c === ';' && depth >= 0) start = i + 1;
    }
    return out;
}

const generated = new Set(['showcase.css', 'ov-parts.css', 'devblog.css']);
const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.css') && !generated.has(f));
const found = [];
for (const f of files) for (const s of selectors(fs.readFileSync(path.join(ROOT, f), 'utf8'))) if (unindexed(s)) found.push(`${f}: ${s}`);
assert.ok(unindexed('body :is(.a, .b)') && !unindexed('body :is(.a), body :is(.b)'.split(', ')[0]) && !unindexed('.x:is(.a, .b)') && !unindexed('#p :is(#a, #b) > .c'), 'the check itself');
assert.ok(found.length <= LIMIT, `${found.length} selectors Chrome tries on every element (at most ${LIMIT}); write :is(.a), :is(.b) instead of :is(.a, .b):\n${found.slice(0, 20).join('\n')}`);
if (process.env.OV_LIST) console.log(found.join('\n'));
console.log(`css-indexed-selectors: ${found.length} of at most ${LIMIT} selectors without an index left in ${files.length} stylesheets`);
