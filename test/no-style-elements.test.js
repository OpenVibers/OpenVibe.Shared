'use strict';
// 12-16: no Shared browser file creates a <style> element. A page whose style-src is 'self' refuses inline styles, so
// every script's look lives in its own stylesheet (files.js STYLES) linked from beside the script by its sibling hash.
// The check reads the browser files as text, comments stripped, and catches every way a script used to make one:
// createElement('style'), a helper called with 'style' (el('style'), h('style')), and <style> inserted as markup.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const files = require('../files');

const ROOT = path.join(__dirname, '..');
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const BANNED = [
    [/createElement\s*\(\s*['"`]style['"`]\s*\)/, 'createElement(\'style\')'],
    [/\b(?:el|h|e|n|part|node|tag)\s*\(\s*['"`]style['"`]/, 'an element helper given \'style\''],
    [/insertAdjacentHTML\s*\([^)]*['"`]<style/i, 'insertAdjacentHTML of a <style>'],
    [/\.innerHTML\s*=\s*['"`]<style/i, 'innerHTML of a <style>'],
];
const bad = [];
for (const name of files.BROWSER) {
    const code = stripComments(fs.readFileSync(path.join(ROOT, name), 'utf8'));
    for (const [re, what] of BANNED) {
        if (re.test(code)) bad.push(`${name}: ${what}`);
    }
}
assert.deepStrictEqual(bad, [], 'no Shared browser file creates a <style> element');
// Each script that links its own look serves it as a stylesheet (the helper's quoted file name is checked too).
assert.ok(files.STYLES.includes('ov-picker.css') && files.STYLES.includes('nav-slots.css') && files.STYLES.includes('ov-composer.css'), 'the scripts\' looks are served as stylesheets');
console.log('no-style-elements: no Shared browser file creates a <style> element');
