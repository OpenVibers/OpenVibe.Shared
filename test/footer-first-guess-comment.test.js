'use strict';
// Keep the first-visit height explanation beside all the rules, including the 12-31 wide-pointer split.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const css = fs.readFileSync(path.join(__dirname, '..', 'footer.css'), 'utf8');
const selector = '\\.ovf\\[data-ov-fold\\]\\{--ov-fold-guess:(\\d+)px\\}';
const prefixes = ['', '@media\\(min-width:561px\\)\\{', '@media\\(min-width:561px\\) and \\(pointer:fine\\)\\{', '@media\\(min-width:1100px\\)\\{', '@media\\(min-width:1200px\\)\\{', '@media\\(min-width:1200px\\) and \\(pointer:coarse\\)\\{'];
const guesses = prefixes.map(prefix => {
    const match = new RegExp(prefix + selector).exec(css);
    assert.ok(match, 'the first-visit rule still exists');
    return Number(match[1]);
});
const [phone, medium, fine, wide, desktop, touch] = guesses;
const first = css.indexOf('.ovf[data-ov-fold]{--ov-fold-guess:');
const before = css.slice(0, first);
const comment = before.slice(before.lastIndexOf('/*'));
assert.match(comment, new RegExp(`Below 561px: ${phone}px for every pointer`));
assert.match(comment, new RegExp(`561px to below 1100px: ${fine}px for fine pointers, ${medium}px otherwise`));
assert.match(comment, new RegExp(`1100px to below 1200px: ${wide}px for every pointer`));
assert.match(comment, new RegExp(`1200px and wider: ${desktop}px unless the pointer is coarse, then ${touch}px`), 'the desktop and touch values are both in the introductory comment, not a separate note');
assert.match(comment, /12-31.*1280px.*454–515px/s);
assert.match(comment, /After one visit the height last seen is used instead/);
assert.deepEqual(guesses, [1060, 1330, 1070, 620, 485, 520]);
console.log('footer-first-guess-comment: all six rules explained in one comment');
