'use strict';
// Diagnostic input recording must never manufacture a pass from a warm main/other branch record.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../test-runner');
const { create } = require('../test-cache');

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-test-cache-'));
const dir = path.join(repo, 'test');
const traceDir = path.join(repo, '.trace');
const w = (relative, text) => {
    const f = path.join(repo, relative);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
};
const localGit = (...args) => execFileSync('git', [
    '-C', repo, '-c', 'user.name=OpenVibe fixture', '-c', 'user.email=fixture@example.test',
    '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${path.join(repo, 'no-hooks')}`, ...args,
], { stdio: 'ignore' });
const fixture = (name, body) => w(`test/${name}.test.js`, "const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');\n" + body);
const go = ({ env = {}, ...opts } = {}) => run({ dir, argv: [], parallel: 2,
    env: { CI: 'true', FEATURE_SWITCH: 'original', OV_TEST_CACHE_DIR: traceDir, OV_TEST_CACHE: '', ...env },
    log: () => {}, ...opts });
const byName = (result) => Object.fromEntries(result.results.map((r) => [r.file, r.state]));
const records = () => Object.fromEntries(fs.readdirSync(traceDir).filter((f) => f.endsWith('.trace.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(traceDir, f), 'utf8'))).map((r) => [r.file, r]));
const state = (runResult, name) => byName(runResult)[`${name}.test.js`];
const noOldPasses = (r) => {
    assert.equal(r.cached, 0);
    assert.ok(r.results.every((x) => !x.cached));
};

(async () => {
    localGit('init', '-q');
    localGit('commit', '--allow-empty', '-qm', 'initial');
    w('payload.txt', 'ab');
    w('present.txt', 'present');
    w('mutable.txt', 'before');
    w('items/nested/a.txt', 'a');
    w('module/index.js', 'module.exports = "initial";');
    w('esm/read.mjs', "import { readFileSync } from 'node:fs';export default readFileSync(new URL('../watched.txt', import.meta.url),'utf8');");
    w('watched.txt', 'still here');
    w('alias-a.txt', 'same bytes');
    w('alias-b.txt', 'same bytes');
    let links = true;
    try { fs.symlinkSync('alias-a.txt', path.join(repo, 'alias.txt'), 'file'); }
    catch (err) { if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(err.code)) throw err; links = false; }
    if (links) fixture('symlink', "assert.equal(fs.lstatSync('alias.txt').isSymbolicLink(),true);assert.equal(fs.readlinkSync('alias.txt'),'alias-a.txt');");
    fixture('stat', "assert.equal(fs.statSync('payload.txt').size,2);");
    fixture('access', "fs.accessSync('present.txt',fs.constants.R_OK);assert.equal(fs.existsSync('new-file.txt'),false);");
    fixture('module', "assert.equal(require('../module'),'initial');");
    fixture('directory', "assert.equal(fs.readdirSync('items',{recursive:true}).length,2);");
    fixture('env', "assert.equal(process.env.FEATURE_SWITCH,'original');");
    fixture('cwd', "assert.equal(path.basename(process.cwd())," + JSON.stringify(path.basename(repo)) + ");");
    fixture('flags', "assert.ok(!process.execArgv.includes('--conditions=changed-fixture'));");
    fixture('mutates', "assert.equal(fs.readFileSync('mutable.txt','utf8'),'before');fs.writeFileSync('mutable.txt','after');");
    fixture('git-head', "const {execFileSync}=require('node:child_process');assert.equal(execFileSync('git',['log','-1','--format=%s'],{encoding:'utf8'}).trim(),'initial');");
    fixture('esm', "import('../esm/read.mjs').then((m)=>assert.equal(m.default,'still here'));");
    fixture('worker', "const {Worker}=require('node:worker_threads');new Worker(path.resolve('worker.cjs')).on('message',(v)=>assert.equal(v,'still here'));");
    w('worker.cjs', "const {parentPort}=require('node:worker_threads');parentPort.postMessage(require('node:fs').readFileSync('watched.txt','utf8'));");

    const first = await go({ env: { OV_TEST_CACHE: 'record' } });
    noOldPasses(first);
    assert.equal(first.failed, 0);
    assert.equal(first.recorded, first.passed, 'record mode still runs every matching test');
    assert.ok(!create({ dir: traceDir, cwd: repo }).lookup, 'there is no cache-hit interface');
    const initial = records();
    assert.equal(initial['stat.test.js'].state, 'pass');
    assert.equal(initial['stat.test.js'].diagnosticOnly, true);
    assert.ok(initial['stat.test.js'].observations.some(([file, kind]) => file === 'payload.txt' && kind === 'stat'));
    assert.ok(initial['esm.test.js'].observations.some(([file]) => file === 'watched.txt'));
    assert.ok(initial['worker.test.js'].observations.some(([file]) => file === 'watched.txt'));
    assert.match(initial['git-head.test.js'].unobserved, /child_process/);

    // Only normal inputs change; the warmed directory is otherwise the same. No network,
    // workstation credentials or remote git: the second receipt is a temporary local commit.
    w('payload.txt', 'longer');
    fs.rmSync(path.join(repo, 'present.txt'));
    w('new-file.txt', 'now exists');
    w('items/nested/b.txt', 'b');
    w('module.js', 'module.exports = "now selected";');
    localGit('commit', '--allow-empty', '-qm', 'branch changed');
    if (links) {
        fs.unlinkSync(path.join(repo, 'alias.txt'));
        fs.symlinkSync('alias-b.txt', path.join(repo, 'alias.txt'), 'file');
    }
    const warm = await go({ env: { FEATURE_SWITCH: 'changed' }, nodeArgs: ['--conditions=changed-fixture'] });
    noOldPasses(warm);
    assert.equal(warm.exitCode, 1, 'a warm diagnostics directory never suppresses a failing run');
    for (const name of ['stat', 'access', 'directory', 'module', 'env', 'flags', 'mutates', 'git-head', ...(links ? ['symlink'] : [])]) {
        assert.equal(state(warm, name), 'fail', `${name} executes against the current input`);
        assert.equal(records()[`${name}.test.js`].state, 'fail', `${name} replaces its previously recorded pass`);
    }
    for (const name of ['cwd', 'esm', 'worker']) {
        assert.equal(state(warm, name), 'pass');
        assert.equal(warm.results.find((v) => v.file === `${name}.test.js`).traceRecorded, true, 'a genuinely unchanged test also executed');
    }
    const moved = path.join(repo, 'other-cwd');
    fs.mkdirSync(moved);
    const newCwd = await go({ argv: ['cwd'], cwd: moved });
    assert.equal(state(newCwd, 'cwd'), 'fail');
    noOldPasses(newCwd);

    // A legacy entry copied in before a local or CI run is not even a result source.
    w('.trace/legacy-pass.json', '{"v":1,"state":"pass","file":"stat.test.js","deps":[]}');
    const legacy = await go({ argv: ['stat'], env: { CI: '', OV_TEST_CACHE: 'read' } });
    assert.equal(state(legacy, 'stat'), 'fail');
    noOldPasses(legacy);
    const off = await go({ env: { OV_TEST_CACHE: 'off' }, argv: ['stat'] });
    assert.equal(state(off, 'stat'), 'fail');
    assert.equal(off.recorded, 0);
    noOldPasses(off);

    // A failing recorder is not a test failure or pass override.
    w('not-a-directory', 'fixture');
    const broken = await go({ argv: ['stat'], env: { OV_TEST_CACHE_DIR: path.join(repo, 'not-a-directory') } });
    assert.equal(state(broken, 'stat'), 'fail');
    assert.equal(broken.recorded, 0);
    console.log('test-cache: diagnostic records never skip tests; warm failure checks for stat/access/symlink, module precedence, directories, env/cwd/Node flags, side effects and local Git history');
})().finally(() => fs.rmSync(repo, { recursive: true, force: true })).catch((err) => { console.error(err); process.exitCode = 1; });
