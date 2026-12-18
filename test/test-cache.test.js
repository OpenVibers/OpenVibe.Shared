'use strict';
// The test-result cache (12-18, the owner: "add caching and other speed optimizations"): a file that passed and read
// nothing that changed is not run again; a change to anything it read (a module, a data file, a folder listing, an ES
// module's named fs import) runs it again; child processes, failures and OV_TEST_CACHE=off are never cached.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../test-runner');

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-test-cache-'));
const cacheDir = path.join(repo, '.cache');
const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); };
w('package-lock.json', '{"lockfileVersion":3}');
w('lib.js', "module.exports = { two: () => 2 };\n");
w('data.txt', 'hello\n');
w('esm/read.mjs', "import { readFileSync } from 'node:fs';\nexport const text = () => readFileSync(new URL('./esm-data.txt', import.meta.url), 'utf8');\n");
w('esm/esm-data.txt', 'esm\n');
w('items/a.txt', 'a');
w('test/reads.test.js', "const assert = require('assert'); const fs = require('fs'); const path = require('path');\n"
    + "assert.strictEqual(require('../lib').two(), 2);\nassert.ok(fs.readFileSync(path.join(__dirname, '..', 'data.txt'), 'utf8').startsWith('hello'));\n");
w('test/child.test.js', "require('child_process').execFileSync(process.execPath, ['-e', '1']);\n");
w('test/esm.test.js', "import('../esm/read.mjs').then((m) => { if (!m.text().startsWith('esm')) process.exit(1); });\n");
w('test/lists.test.js', "const fs = require('fs'); const path = require('path');\nif (!fs.readdirSync(path.join(__dirname, '..', 'items')).length) process.exit(1);\n");
w('test/fails.test.js', "process.exit(1);\n");
// The dot's review of #845: a size check through statSync, and a new file that wins module resolution next time.
w('budget/app.css', 'a{}\n');
w('test/size.test.js', "const fs = require('fs'); const path = require('path');\n"
    + "if (fs.statSync(path.join(__dirname, '..', 'budget', 'app.css')).size > 100) process.exit(1);\n");
w('shadow/index.js', "module.exports = 'index';\n");
w('test/shadow.test.js', "if (require('../shadow') !== 'index') process.exit(1);\n");
w('pkgtype/package.json', '{"name":"pkgtype","version":"1.0.0"}');
w('pkgtype/lib.js', "module.exports = 1;\n");
w('test/pkgtype.test.js', "if (require('../pkgtype/lib.js') !== 1) process.exit(1);\n");
w('worker-data.txt', 'w1\n');
w('work/reader.js', "const fs = require('fs'); const path = require('path'); const { parentPort } = require('worker_threads');\n"
    + "parentPort.postMessage(fs.readFileSync(path.join(__dirname, '..', 'worker-data.txt'), 'utf8'));\n");
w('test/worker.test.js', "const { Worker } = require('worker_threads'); const path = require('path');\n"
    + "const wk = new Worker(path.join(__dirname, '..', 'work', 'reader.js'));\n"
    + "wk.on('message', (m) => { if (!m.startsWith('w')) process.exit(1); });\n");
w('test/bare-worker.test.js', "const { Worker } = require('worker_threads'); const path = require('path');\n"
    + "new Worker(path.join(__dirname, '..', 'work', 'reader.js'), { execArgv: [] }).on('message', () => {});\n");

const lines = [];
const go = async (env = {}) => {
    lines.length = 0;
    const r = await run({ dir: path.join(repo, 'test'), argv: [], parallel: 2, env: { OV_TEST_CACHE_DIR: cacheDir, ...env }, log: (s) => lines.push(s) });
    const cached = new Set(r.results.filter((x) => x.cached).map((x) => x.file));
    return { r, cached };
};

(async () => {
    let { r, cached } = await go();
    assert.strictEqual(r.failed, 1, 'fails.test.js fails');
    assert.strictEqual(cached.size, 0, 'nothing cached on the first run');

    ({ r, cached } = await go());
    assert.deepStrictEqual([...cached].sort(), ['esm.test.js', 'lists.test.js', 'pkgtype.test.js', 'reads.test.js', 'shadow.test.js', 'size.test.js', 'worker.test.js'], 'clean passes come from the cache');

    // The dot's findings: a size checked through stat, a new file that takes precedence, package.json's loading fields.
    w('budget/app.css', `a{}\n${'b{}'.repeat(60)}\n`);
    w('shadow.js', "module.exports = 'shadowed';\n");
    w('pkgtype/package.json', '{"name":"pkgtype","version":"1.0.1"}');
    ({ r, cached } = await go());
    assert.ok(!cached.has('size.test.js'), 'a file whose size a test checks, grown: the test runs again');
    assert.ok(r.results.find((x) => x.file === 'size.test.js').state === 'fail', '...and fails, as it should');
    assert.ok(!cached.has('shadow.test.js'), 'a new shadow.js now wins over shadow/index.js: the test runs again');
    assert.ok(cached.has('pkgtype.test.js'), 'a version bump in package.json changes nothing a module loads by');
    w('pkgtype/package.json', '{"name":"pkgtype","version":"1.0.1","type":"module"}');
    ({ cached } = await go());
    assert.ok(!cached.has('pkgtype.test.js'), 'a package.json "type" change runs the test again');
    w('budget/app.css', 'a{}\n');
    fs.rmSync(path.join(repo, 'shadow.js'));
    w('pkgtype/package.json', '{"name":"pkgtype","version":"1.0.1"}');
    ({ r, cached } = await go());
    ({ r, cached } = await go());
    assert.ok(!cached.has('child.test.js'), 'a test with a child process always runs');
    assert.ok(!cached.has('bare-worker.test.js'), 'a worker started without the tracer always runs');
    assert.ok(!cached.has('fails.test.js'), 'a failure always runs');
    assert.match(r.summary, /7 from the test cache/);

    w('worker-data.txt', 'w2\n');
    ({ cached } = await go());
    assert.ok(!cached.has('worker.test.js') && cached.has('reads.test.js'), 'a file read inside a worker thread is traced too');
    assert.ok(lines.some((l) => /reads\.test\.js.*\(cached: nothing it reads changed\)/.test(l)), 'the log says why it did not run');

    w('data.txt', 'hello again\n');
    ({ cached } = await go());
    assert.ok(!cached.has('reads.test.js') && cached.has('esm.test.js'), 'a changed data file runs only the test that read it');

    w('esm/esm-data.txt', 'esm 2\n');
    ({ cached } = await go());
    assert.ok(!cached.has('esm.test.js') && cached.has('reads.test.js'), 'an ES module named fs import is traced too');

    w('items/b.txt', 'b');
    ({ cached } = await go());
    assert.ok(!cached.has('lists.test.js'), 'a new file in a listed folder runs the test that listed it');

    w('lib.js', "module.exports = { two: () => 1 + 1 };\n");
    ({ cached } = await go());
    assert.ok(!cached.has('reads.test.js'), 'a changed module runs the tests that loaded it');

    w('package-lock.json', '{"lockfileVersion":3,"x":1}');
    ({ cached } = await go());
    assert.strictEqual(cached.size, 0, 'a new lockfile runs everything');

    ({ cached } = await go({ OV_TEST_CACHE: 'off' }));
    assert.strictEqual(cached.size, 0, 'OV_TEST_CACHE=off runs everything');

    // record (CI on main): runs everything and keeps the passes; the next normal run uses them.
    w('data.txt', 'hello record\n');
    ({ cached } = await go({ OV_TEST_CACHE: 'record' }));
    assert.strictEqual(cached.size, 0, 'record runs everything');
    ({ cached } = await go());
    assert.ok(cached.has('reads.test.js'), 'record kept the passes for the next run');

    fs.rmSync(repo, { recursive: true, force: true });
    console.log('test cache: all checks passed');
})().catch((err) => { console.error(err); fs.rmSync(repo, { recursive: true, force: true }); process.exit(1); });
