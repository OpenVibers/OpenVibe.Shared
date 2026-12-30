'use strict';
// The composer's emoji picker draws about 90 emoji each time it opens (ov-composer.js), each through glyphs.emojiCanvas:
// a 128 px canvas, its pixels read back and scanned for the painted box (PR #1253's review, follow-up 2). Each emoji is
// drawn and scanned once per size; later calls copy the kept drawing into a canvas of their own. A canvas with no 2D
// context, or an emoji that paints nothing, is never kept, so a later call tries again.
//   node test/emoji-canvas-cache.test.js
const assert = require('assert');
const glyphs = require('../glyphs');

const reads = { image: 0, text: 0, copies: 0 };
function fakeDoc({ blank = false, noContext = false } = {}) {
    return {
        createTextNode: (text) => ({ text }),
        createElement() {
            const el = {
                width: 0, height: 0, style: {}, attrs: {},
                setAttribute(k, v) { this.attrs[k] = v; },
                getContext() {
                    if (noContext) return null;
                    return {
                        fillText() { reads.text++; },
                        getImageData() {
                            reads.image++;
                            const data = new Uint8ClampedArray(128 * 128 * 4);
                            if (!blank) for (let y = 40; y < 90; y++) for (let x = 30; x < 100; x++) data[(y * 128 + x) * 4 + 3] = 255;
                            return { data };
                        },
                        drawImage(src) { if (src.attrs && src.attrs['data-icon'] === 'emoji') reads.copies++; el.drewFrom = src; },
                    };
                },
            };
            return el;
        },
    };
}

const doc = fakeDoc();
const a = glyphs.emojiCanvas(doc, '🔥');
const b = glyphs.emojiCanvas(doc, '🔥');
assert.strictEqual(reads.image, 1, 'the second picker opening reads no pixels back for an emoji it has drawn');
assert.strictEqual(reads.text, 1, 'nor draws its text again');
assert.notStrictEqual(a, b, 'each button gets a canvas of its own');
assert.strictEqual(a.drewFrom, b.drewFrom, 'both are copies of the one kept drawing');
assert.strictEqual(reads.copies, 2, 'each call copies the kept drawing');
assert.deepStrictEqual([b.width, b.height, b.style.width, b.attrs['data-icon'], b.attrs['aria-hidden']], [52, 52, '26px', 'emoji', 'true'], 'the copy is the same 26 px drawing at 2x');

glyphs.emojiCanvas(doc, '🔥', 32);
assert.strictEqual(reads.image, 2, 'another size is drawn for itself');
glyphs.emojiCanvas(doc, '🎉');
assert.strictEqual(reads.image, 3, 'another emoji is drawn for itself');

const blank = fakeDoc({ blank: true });
assert.deepStrictEqual(glyphs.emojiCanvas(blank, '🫠'), { text: '🫠' }, 'an emoji that paints nothing stays text');
glyphs.emojiCanvas(blank, '🫠');
assert.strictEqual(reads.image, 5, 'and is not kept: a later call measures it again');
assert.deepStrictEqual(glyphs.emojiCanvas(fakeDoc({ noContext: true }), '🙂'), { text: '🙂' }, 'no 2D context: text');

// The composer embeds the same function (scripts/build-control-glyphs.js), so it keeps the same memory.
const composer = require('fs').readFileSync(require('path').join(__dirname, '..', 'ov-composer.js'), 'utf8');
assert.ok(composer.includes(glyphs.emojiCanvas.toString()), 'ov-composer.js carries the registry emojiCanvas');
console.log('emoji-canvas-cache: each emoji is drawn and scanned once per size; buttons get copies');
