'use strict';

// The aliased parent models macOS /var -> /private/var; the repository itself is not a symlink.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../test-runner');

const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ov-test-cache-alias-')));
const put = (rel, body) => {
    const p = path.join(fixture, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
};
const alias = (link, dest) => fs.symlinkSync(path.join(fixture, dest), path.join(fixture, link), 'junction');
async function testAt(parent, cacheName) {
    const cwd = path.join(fixture, parent, 'repo');
    const { results } = await run({
        cwd, dir: path.join(cwd, 'test'), argv: [], parallel: 1, log() {},
        env: { OV_TEST_CACHE_DIR: path.join(fixture, cacheName), CI: 'true' },
    });
    assert.equal(results.length, 1);
    return results[0];
}

async function scope() {
    put('physical/repo/test/case.test.js', "require('node:assert/strict').ok(true);\n");
    put('physical/package.json', '{"type":"commonjs"}');
    alias('lexical', 'physical');
    assert.equal((await testAt('lexical', 'scope-cache')).state, 'pass');
    put('physical/package.json', '{"type":"module"}');
    const changed = await testAt('lexical', 'scope-cache');
    assert.equal(changed.state, 'fail', 'the canonical parent package scope is outside the test root');
    assert.ok(!changed.cached);
}

async function scopeCreated() {
    put('unscoped/repo/test/case.test.js', "require('node:assert/strict').ok(true);\n");
    alias('unscoped-link', 'unscoped');
    assert.equal((await testAt('unscoped-link', 'created-cache')).state, 'pass');
    put('unscoped/package.json', '{"type":"module"}');
    const changed = await testAt('unscoped-link', 'created-cache');
    assert.equal(changed.state, 'fail', 'a previously absent external package scope must stay absent for a warm hit');
    assert.ok(!changed.cached);
}

async function retarget() {
    const data = path.join(fixture, 'old/repo/input.txt');
    for (const parent of ['old', 'new']) {
        put(parent + '/repo/package.json', '{"type":"commonjs"}');
        put(parent + '/repo/input.txt', 'original');
        put(parent + '/repo/lib.js', 'module.exports = 42;\n');
        put(parent + '/repo/test/case.test.js', "const assert = require('node:assert/strict');\n"
            + "assert.equal(require('../lib'), 42);\n"
            + `assert.equal(require('node:fs').readFileSync(${JSON.stringify(data)}, 'utf8'), 'original');\n`);
    }
    alias('selected', 'old');
    const cold = await testAt('selected', 'retarget-cache');
    assert.equal(cold.state, 'pass');
    assert.ok(!cold.cached);
    const warm = await testAt('selected', 'retarget-cache');
    assert.ok(warm.cached, 'ordinary relative imports and file reads through the aliased root remain reusable');

    fs.rmSync(path.join(fixture, 'selected'), { recursive: true, force: true });
    alias('selected', 'new');
    put('old/repo/input.txt', 'changed');
    const changed = await testAt('selected', 'retarget-cache');
    assert.equal(changed.state, 'fail', 'a new canonical root cannot validate the old root\'s physical input');
    assert.ok(!changed.cached);
}

(async () => {
    const only = process.argv[2];
    if (!only || only === 'scope') await scope();
    if (!only || only === 'scope-created') await scopeCreated();
    if (!only || only === 'retarget') await retarget();
    console.log('test cache: alias warm reuse, external package scope, and canonical root identity');
})().catch((err) => { console.error(err); process.exitCode = 1; })
    .finally(() => fs.rmSync(fixture, { recursive: true, force: true }));
