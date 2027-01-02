'use strict';
// The finished file-view@1 model of one sample of every kind, kept in test/fixtures/file-view/<kind>.json for the
// drawing (ov-files.js) and the sites to build and test against. This test holds the reader to them, so a change in
// the model shows in the diff. After a deliberate change: OV_WRITE_FIXTURES=1 node test/files-fixtures.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { read } = require('../files');
const KINDS = require('../files/kinds');
const { SAMPLES } = require('./helpers/file-samples');

const DIR = path.join(__dirname, 'fixtures', 'file-view');
const write = process.env.OV_WRITE_FIXTURES === '1';
if (write) fs.mkdirSync(DIR, { recursive: true });
for (const k of KINDS) {
    const s = SAMPLES[k.kind]();
    const model = read(s.bytes, { name: s.name, id: `med_sample_${k.kind}` });
    assert.strictEqual(model.kind, k.kind, `${s.name} is ${k.kind}`);
    const file = path.join(DIR, `${k.kind}.json`);
    if (write) fs.writeFileSync(file, `${JSON.stringify(model, null, 2)}\n`);
    assert.ok(fs.existsSync(file), `${k.kind}.json is kept`);
    assert.deepStrictEqual(model, JSON.parse(fs.readFileSync(file, 'utf8')), `${k.kind}: the reader gives the kept model`);
}
assert.deepStrictEqual(fs.readdirSync(DIR).sort(), KINDS.map((k) => `${k.kind}.json`).sort(), 'one fixture a kind, none left over');
console.log(`files-fixtures: ${KINDS.length} models${write ? ' written' : ' match'}`);
