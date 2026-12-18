'use strict';
// The test-result cache (12-18, the owner: "add caching and other speed optimizations"): a file that passed and read
// for ordinary observed inputs; writes, advanced enumeration, metadata, workers and child processes always run.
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
    + "assert.strictEqual(require('../lib').two(), 2);\nassert.ok(fs.readFileSync(path.join(__dirname, '..', 'data.txt'), 'utf8').startsWith('hello'));\n"
    + "assert.ok(fs.readFileSync(path.join(__dirname, '..', 'data.txt'), { encoding: 'utf8', flag: 'r' }).startsWith('hello'));\n");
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

w('items/nested/a.txt', 'a');
w('flagged.txt', 'same bytes');
w('test/read-write-option.test.js', "const fs=require('node:fs');fs.readFileSync('flagged.txt',{flag:'r+'});\n");
w('mutable.txt', 'before');
w('test/recursive.test.js', "const fs = require('node:fs'); const path = require('node:path');\n"
    + "if (fs.readdirSync('items', {recursive:true}).includes(path.join('nested', 'added.txt'))) process.exit(1);\n");
w('test/ambient.test.js', "if (process.env.FEATURE_SWITCH !== 'original') process.exit(1);\n");
w('test/mutates.test.js', "const fs=require('node:fs');\n"
    + "if (fs.readFileSync('mutable.txt','utf8') !== 'before') process.exit(1);fs.writeFileSync('mutable.txt','after');\n");
const { execFileSync } = require('node:child_process');
const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=OpenVibe fixture',
    '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgsign=false',
    '-c', `core.hooksPath=${path.join(repo, 'no-hooks')}`, ...args], { stdio: 'ignore' });
git('init', '-q');
git('commit', '--allow-empty', '-qm', 'initial');
w('test/git-head.test.js', "const cp=require('node:child_process');\n"
    + "if (cp.execFileSync('git',['log','-1','--format=%s'],{encoding:'utf8'}).trim()!=='initial') process.exit(1);\n");
w('test/async-io.test.js', "require('node:fs/promises').readFile('data.txt').then((data)=>{if(!data.length)process.exit(1);});\n");
w('test/negative-require.test.js', "try { require('../absent'); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') process.exit(0); throw e; } process.exit(1);\n");
w('fallback/package.json', '{"main":"preferred.js"}');
w('fallback/index.js', "module.exports = 'fallback';");
w('test/package-fallback.test.js', "if (require('../fallback') !== 'fallback') process.exit(1);\n");

const lines = [];
const go = async (env = {}) => {
    lines.length = 0;
    const r = await run({ dir: path.join(repo, 'test'), argv: [], parallel: 2, env: { OV_TEST_CACHE_DIR: cacheDir, FEATURE_SWITCH: 'original', CI: 'true', ...env }, log: (s) => lines.push(s) });
    const cached = new Set(r.results.filter((x) => x.cached).map((x) => x.file));
    return { r, cached };
};

(async () => {
    let { r, cached } = await go();
    assert.strictEqual(r.failed, 1, 'fails.test.js fails');
    assert.strictEqual(cached.size, 0, 'nothing cached on the first run');

    ({ r, cached } = await go());
    assert.deepStrictEqual([...cached].sort(), ['ambient.test.js', 'lists.test.js', 'pkgtype.test.js', 'reads.test.js', 'shadow.test.js'], 'clean passes come from the cache');

    assert.strictEqual(r.results.find((x) => x.file === 'mutates.test.js').state, 'fail', 'a post-read write cannot seed a pass for its new bytes');
    const flaggedPath = path.join(repo, 'flagged.txt');
    fs.chmodSync(flaggedPath, 0o444);
    let writeDenied = false;
    try { fs.readFileSync(flaggedPath, { flag: 'r+' }); }
    catch (err) { if (err.code !== 'EACCES' && err.code !== 'EPERM') throw err; writeDenied = true; }
    try {
        const current = await go();
        const flagged = current.r.results.find((item) => item.file === 'read-write-option.test.js');
        assert.ok(!flagged.cached, 'a buffered read with write flags is never reusable on any host');
        assert.equal(flagged.state, writeDenied ? 'fail' : 'pass', 'honor current permissions without changing the file bytes');
        assert.ok(current.cached.has('reads.test.js'), 'ordinary UTF-8 reads keep their warm hit');
    } finally { fs.chmodSync(flaggedPath, 0o644); }
    w('items/nested/added.txt', 'new nested entry');
    w('absent.js', 'module.exports = 1;');
    w('fallback/preferred.js', "module.exports = 'new priority';");
    git('commit', '--allow-empty', '-qm', 'changed');
    ({ r, cached } = await go({ FEATURE_SWITCH: 'changed' }));
    for (const name of ['ambient', 'mutates', 'recursive', 'git-head', 'negative-require', 'package-fallback']) {
        const current = r.results.find((item) => item.file === `${name}.test.js`);
        assert.strictEqual(current.state, 'fail', `${name} must observe the changed inputs`);
        assert.ok(!current.cached);
    }
    assert.strictEqual(cached.size, 0, 'a normal environment variable changes the key, even on CI');
    ({ r, cached } = await go());
    for (const name of ['mutates', 'recursive', 'git-head', 'negative-require', 'package-fallback']) {
        assert.strictEqual(r.results.find((item) => item.file === `${name}.test.js`).state, 'fail', `${name} is safe independently of env changes`);
    }
    assert.ok(!cached.has('async-io.test.js'), 'unobserved async I/O runs normally');
    ({ r, cached } = await go());
    assert.ok(cached.has('reads.test.js'), 'simple unchanged file/module tests still have verified warm hits');
    fs.rmSync(path.join(repo, 'items/nested/added.txt'));
    fs.rmSync(path.join(repo, 'absent.js'));
    // A changed size and new module precedence cannot be hidden by an old pass.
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
    assert.ok(cached.has('reads.test.js'));
    assert.ok(!cached.has('worker.test.js'), 'inside a worker, input observation is not guaranteed');

    w('worker-data.txt', 'w2\n');
    ({ cached } = await go());
    assert.ok(!cached.has('worker.test.js') && cached.has('reads.test.js'), 'changing worker data still leaves ordinary tests eligible');
    assert.ok(lines.some((l) => /reads\.test\.js.*\(cached: nothing it reads changed\)/.test(l)), 'the log says why it did not run');

    w('data.txt', 'hello again\n');
    ({ cached } = await go());
    assert.ok(!cached.has('reads.test.js') && cached.has('lists.test.js'), 'a changed data file invalidates the test that read it');

    w('esm/esm-data.txt', 'esm 2\n');
    ({ cached } = await go());
    assert.ok(!cached.has('esm.test.js') && cached.has('reads.test.js'), 'async ESM loading executes; unchanged ordinary reads stay cached');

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

    // Record mode itself is part of the effective environment; it does not seed a different mode or branch.
    w('data.txt', 'hello record\n');
    ({ cached } = await go({ OV_TEST_CACHE: 'record' }));
    assert.strictEqual(cached.size, 0, 'record runs everything');
    ({ cached } = await go());
    assert.ok(!cached.has('reads.test.js'), 'a different effective environment cannot borrow a record-mode pass');
    ({ cached } = await go());
    assert.ok(cached.has('reads.test.js'), 'a normal run still warms the next matching run');

    fs.rmSync(repo, { recursive: true, force: true });
    console.log('test cache: all checks passed');
})().catch((err) => { console.error(err); fs.rmSync(repo, { recursive: true, force: true }); process.exit(1); });
