'use strict';
// A test that says it skipped its Chrome part says so in the line the runner reads, `<label>: skipped (<why>)`
// (test-runner.js SKIP_RE). Any other shape ("x: browser part skipped (no Chrome)") exits 0 unread and the file is
// counted as passed where Chrome is absent: a green ✓ for a browser test that proved nothing (12-30 review, #1422).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { skipsIn } = require('../test-runner');

const dir = __dirname;
const LINE = /console\.\w+\(\s*(['"`])((?:(?!\1)[^\n])*\bno Chrome\b(?:(?!\1)[^\n])*)\1/g;
const found = [];
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const m of source.matchAll(LINE)) found.push({ name, text: m[2] });
}
assert.ok(found.length > 100, `the scan finds the no-Chrome lines (${found.length})`);
assert.ok(found.some((f) => f.name === 'icon-audit-evidence-chrome.test.js'), 'the ink evidence test is among them');
const unread = found.filter((f) => !skipsIn(f.text).length).map((f) => `${f.name}: ${f.text}`);
assert.deepEqual(unread, [], 'every no-Chrome line is read as a skip');
console.log(`skip-lines: ${found.length} no-Chrome lines, each read by the runner as a skip`);
