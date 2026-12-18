'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../test-runner');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-cache-clock-'));
const dir = path.join(root, 'test');
fs.mkdirSync(dir);
const write = (name, body) => fs.writeFileSync(path.join(dir, `${name}.test.js`), body);
const go = (argv) => run({ dir, argv, timeoutMs: 5000, parallel: 3, log: () => {}, env: {
    OV_TEST_CACHE: '', OV_TEST_CACHE_DIR: path.join(root, '.cache'), NODE_OPTIONS: '',
} });

(async () => {
    // Two actual test processes with identical inputs, on opposite sides of a
    // real deadline. Caching the first pass would conceal the second failure.
    const deadline = Date.now() + 1800;
    write('deadline', `require('node:assert/strict').ok(+new Date() < ${deadline}, 'deadline already passed');`);
    const [before] = (await go(['deadline'])).results;
    assert.equal(before.state, 'pass', before.output);
    assert.ok(!before.cached);
    while (Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    const [after] = (await go(['deadline'])).results;
    assert.equal(after.state, 'fail', 'a previously passing real-clock test must run again after its deadline');
    assert.ok(!after.cached);
    assert.match(after.output, /deadline already passed/);

    const formatter = "new Intl.DateTimeFormat('en', { timeZone: 'UTC', second: 'numeric' })";
    const clockReads = {
        'date-call': "Date('these arguments are ignored by native Date()')",
        'date-alias': 'new (new Date(0).constructor)()',
        'date-subclass': 'new (class Clock extends Date {})()',
        'intl-format': `${formatter}.format()`,
        'intl-bound-format': `(${formatter}.format)(undefined)`,
        'intl-parts': `${formatter}.formatToParts(undefined)`,
    };
    for (const [name, expr] of Object.entries(clockReads)) write(name, `require('node:assert/strict').ok(${expr});`);
    write('explicit', `
        const a = require('node:assert/strict');
        const d = new Date(0);
        a.ok(d instanceof Date);
        a.equal(d.constructor, Date);
        a.equal(Date.prototype.constructor, Date);
        a.equal(Object.prototype.toString.call(d), '[object Date]');
        a.equal(Date.parse('1970-01-01T00:00:00Z'), Date.UTC(1970, 0, 1));
        a.ok(Number.isNaN(+new Date(undefined)), 'an explicit undefined is not the clock');
        a.equal(+(new (class Fixed extends Date {})(0)), 0);
        const f = ${formatter};
        a.equal(f.format, f.format, 'the bound format getter keeps native identity');
        a.equal(f.format(d), f.format(0));
        a.deepEqual(f.formatToParts(0), f.formatToParts(d));
        a.equal(Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format').enumerable, false);
    `);
    const names = [...Object.keys(clockReads), 'explicit'];
    const cold = await go(names);
    assert.equal(cold.failed, 0, cold.results.map((r) => r.output).join('\n'));
    const warm = await go(names);
    assert.equal(warm.failed, 0, warm.results.map((r) => r.output).join('\n'));
    assert.deepEqual(warm.results.filter((r) => r.cached).map((r) => r.file), ['explicit.test.js'],
        'only the explicit date/format values are independent of the clock');
    console.log('test cache clock: elapsed deadline, clock reads and deterministic dates passed');
})().catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => fs.rmSync(root, { recursive: true, force: true }));
