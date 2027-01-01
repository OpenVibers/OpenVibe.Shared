'use strict';
// test-runner.js: each file in its own process; a file that prints `<label>: skipped` (with or without a reason) and
// exits 0 is skipped (○), never counted as passed (roadmap WS-Q task 7); only a run with nothing skipped says N/N
// passed; failures exit 1, --strict makes skips fail too, and OV_REQUIRE_CHROME=1 makes skipped *-chrome tests fail.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
// This file runs in its own process. Its nested fixture runs set cache and Chrome concurrency
// explicitly; they must not inherit the forge runner's settings (or write to its cache).
for (const key of ['OV_TEST_CACHE_DIR', 'OV_TEST_CACHE', 'OV_SERIAL_PARALLEL', 'OV_TEST_PARALLEL']) delete process.env[key];
const { run, skipsIn, resolveParallel, resolveSerialParallel, descendants } = require('../test-runner');

(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-test-runner-'));
    const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);
    write('a-pass.test.js', "console.log('a: all checks passed');\n");
    write('b-skip.test.js', "console.log('transcript via AI: skipped (no ffmpeg/ffprobe)'); process.exit(0);\n");
    write('c-partial.test.js', "console.log('check B: skipped (no local model)'); console.log('check B: skipped (no local model)'); console.log('c: all checks passed');\n");
    write('d-fail.test.js', "console.log('[DB] noise');\nconsole.log('d: skipped (never read on a failure)');\nthrow new Error('boom');\n");
    // This fixture uses no explicit options: outer CI controls must not leak to a nested run.
    write('e-mention.test.js', `const assert = require('node:assert/strict');
for (const key of ['OV_TEST_CACHE_DIR', 'OV_TEST_CACHE', 'OV_SERIAL_PARALLEL']) assert.equal(process.env[key], undefined, key);
console.log('[Jobs] run skipped: overlapping'); console.log('e: all checks passed');\n`);
    write('h-chrome.test.js', "console.log('h-chrome: skipped'); process.exit(0);\n");
    write('i-bare-skip.test.js', "console.log('i: skipped'); process.exit(0);\n");
    write('not-a-test.js', 'process.exit(1);\n');
    const lines = [];
    const log = (l) => lines.push(String(l));

    let r = await run({ dir, argv: [], log, hide: /^\[DB\] /, requireChrome: false });
    assert.deepStrictEqual(r.results.map((x) => [x.file, x.state]), [['a-pass.test.js', 'pass'], ['b-skip.test.js', 'skip'], ['c-partial.test.js', 'skip'], ['d-fail.test.js', 'fail'], ['e-mention.test.js', 'pass'], ['h-chrome.test.js', 'skip'], ['i-bare-skip.test.js', 'skip']]);
    assert.deepStrictEqual([r.passed, r.skipped, r.failed, r.exitCode], [2, 4, 1, 1]);
    assert.deepStrictEqual(r.results[2].skips, ['check B: skipped (no local model)'], 'repeats once');
    assert.match(r.summary, /^2\/7 test files passed, 4 skipped \(b-skip\.test\.js: transcript via AI: skipped \(no ffmpeg\/ffprobe\) \| c-partial/);
    assert.ok(lines.some((l) => l.startsWith('○ b-skip.test.js')), 'skips are marked ○');
    assert.ok(lines.some((l) => l.startsWith('✗ d-fail.test.js')));
    assert.ok(!lines.join('\n').includes('[DB] noise'), 'hidden lines stay out of a failure');
    assert.ok(lines.join('\n').includes('boom'));

    // Only the passing files: N/N, exit 0.
    lines.length = 0;
    r = await run({ dir, argv: ['a-pass', 'e-mention'], log });
    assert.deepStrictEqual([r.summary, r.exitCode], ['2/2 test files passed', 0]);

    // Skips alone exit 0 (yellow), and not with --strict.
    r = await run({ dir, argv: ['b-skip', 'a-pass'], log });
    assert.deepStrictEqual([r.passed, r.skipped, r.exitCode], [1, 1, 0]);
    assert.match(r.summary, /^1\/2 test files passed, 1 skipped/);
    r = await run({ dir, argv: ['b-skip', 'a-pass', '--strict'], log });
    assert.strictEqual(r.exitCode, 1);
    assert.match(r.summary, /strict: skips fail the run$/);

    // parallel: 'auto' resolves by CPU to a number >= 1 and still runs every matched file; pins and the default hold.
    const cpus = os.cpus().length;
    assert.strictEqual(resolveParallel('auto'), Math.max(1, Math.min(8, cpus - 1)));
    assert.strictEqual(resolveParallel(undefined), Math.max(1, Math.min(4, cpus - 1)));
    assert.strictEqual(resolveParallel(1), 1);
    assert.strictEqual(resolveParallel(3), 3);
    assert.strictEqual(resolveParallel('nonsense'), Math.max(1, Math.min(4, cpus - 1)));
    // 12-18: OV_TEST_PARALLEL (a CI runner's share of the machine) wins over the repository's choice; 1-32.
    assert.strictEqual(resolveParallel('auto', { OV_TEST_PARALLEL: '2' }), 2);
    assert.strictEqual(resolveParallel(6, { OV_TEST_PARALLEL: '1' }), 1);
    assert.strictEqual(resolveParallel(undefined, { OV_TEST_PARALLEL: '99' }), 32);
    assert.strictEqual(resolveParallel(3, { OV_TEST_PARALLEL: '' }), 3, 'unset: the repository decides');
    r = await run({ dir, argv: ['a-pass', 'e-mention'], log, parallel: 'auto', env: { OV_TEST_PARALLEL: '1' } });
    assert.strictEqual(r.parallel, 1, 'run() honours it');
    r = await run({ dir, argv: ['a-pass', 'e-mention'], log, parallel: 'auto' });
    assert.ok(Number.isInteger(r.parallel) && r.parallel >= 1);
    assert.deepStrictEqual([r.results.length, r.summary, r.exitCode], [2, '2/2 test files passed', 0]);
    r = await run({ dir, argv: ['a-pass', 'e-mention'], log, parallel: 1 });
    assert.deepStrictEqual([r.parallel, r.results.length], [1, 2]);

    // The explicit job env is the only way to overlap Chrome files; the tests below never inherit its outer value.
    for (const value of [undefined, '', '0', '-2', '2.5', 'auto']) {
        assert.strictEqual(resolveSerialParallel({ OV_SERIAL_PARALLEL: value }), 1);
    }
    for (const [value, slots] of [['1', 1], ['2', 2], ['3', 3], ['50', 8]]) {
        assert.strictEqual(resolveSerialParallel({ OV_SERIAL_PARALLEL: value }), slots);
    }
    const phaseDone = path.join(dir, 'regular-phase-done');
    const peers = ['m1', 'm2', 'm3'];
    write('m0-meet.test.js', `setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(phaseDone)}, '1'), 180);`);
    for (const me of peers) {
        write(`${me}-meet-chrome.test.js`, `
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const d = ${JSON.stringify(dir)};
assert(fs.existsSync(${JSON.stringify(phaseDone)}), 'ordinary phase finishes before any Chrome file starts');
const names = process.env.MEET_PEERS.split(',');
fs.writeFileSync(path.join(d, '${me}.started'), '1');
const end = Date.now() + Number(process.env.MEET_MS);
(function wait() {
    if (names.every(n => fs.existsSync(path.join(d, n + '.started')))) return;
    if (Date.now() > end) throw new Error('ran alone');
    setTimeout(wait, 10);
})();
`);
    }
    const chrome = /-chrome\.test\.js$/;
    // Peers that should meet wait for each other as long as a busy machine takes to start them (30 s); one that must run
    // alone (the rollback) waits 3 s, the time in which it shows that nobody came.
    const cohort = async (slots, selected, meetMs = 30000) => {
        for (const file of [phaseDone, ...peers.map(me => path.join(dir, `${me}.started`))]) fs.rmSync(file, { force: true });
        return run({ dir, argv: ['m0-meet', ...selected.map(me => `${me}-meet`)], log, serial: chrome,
            env: { OV_SERIAL_PARALLEL: slots, MEET_PEERS: selected.join(','), MEET_MS: String(meetMs) } });
    };
    r = await cohort('', ['m1']);
    assert.deepStrictEqual([r.serialParallel, r.summary, r.exitCode], [1, '2/2 test files passed', 0], 'the default remains serial');
    r = await cohort('2', ['m1', 'm2']);
    assert.deepStrictEqual([r.serialParallel, r.summary, r.exitCode], [2, '3/3 test files passed', 0], 'two Chrome files overlap after the ordinary phase');
    r = await cohort('3', peers);
    assert.deepStrictEqual([r.serialParallel, r.summary, r.exitCode], [3, '4/4 test files passed', 0], 'three Chrome files overlap after the ordinary phase');
    r = await cohort('1', ['m1', 'm2'], 3000);
    assert.deepStrictEqual([r.serialParallel, r.passed, r.exitCode], [1, 2, 1], 'the rollback makes a two-peer fixture run one at a time');
    for (const file of [phaseDone, ...peers.flatMap(me => [path.join(dir, `${me}.started`), path.join(dir, `${me}-meet-chrome.test.js`)]), path.join(dir, 'm0-meet.test.js')]) fs.rmSync(file, { force: true });

    r = await run({ dir, argv: ['nothing-matches'], log });
    assert.strictEqual(r.exitCode, 1);
    // --allow-empty (the pin-only CI subset): no match is a pass, not a failure.
    r = await run({ dir, argv: ['nothing-matches', '--allow-empty'], log });
    assert.deepStrictEqual([r.summary, r.exitCode], ['no test files matched (allowed)', 0]);
    process.env.OV_TEST_ALLOW_EMPTY = '1';
    try {
        r = await run({ dir, argv: ['nothing-matches'], log });
        assert.strictEqual(r.exitCode, 0);
    } finally { delete process.env.OV_TEST_ALLOW_EMPTY; }
    assert.deepStrictEqual(skipsIn('x\n  ACK test: skipped (ffmpeg not installed)  \nrollback with newer writes: skipped (no git history)\nOK B: skipped — old style'),
        ['ACK test: skipped (ffmpeg not installed)', 'rollback with newer writes: skipped (no git history)']);
    assert.deepStrictEqual(skipsIn('not llms: skipped\n'), ['not llms: skipped'], 'a bare : skipped with no reason is still a skip');

    // A bare `: skipped` is SKIPPED locally (never PASS); in strict it fails. Generic CI=true stays SKIPPED on jobs
    // without Chrome; only OV_REQUIRE_CHROME=1 makes a skipped *-chrome test a failure naming the file.
    lines.length = 0;
    r = await run({ dir, argv: ['h-chrome', 'a-pass'], log, requireChrome: false });
    assert.deepStrictEqual(r.results.map((x) => [x.file, x.state]), [['a-pass.test.js', 'pass'], ['h-chrome.test.js', 'skip']]);
    assert.deepStrictEqual([r.passed, r.skipped, r.failed, r.exitCode], [1, 1, 0, 0]);
    assert.match(r.summary, /^1\/2 test files passed, 1 skipped \(h-chrome\.test\.js: h-chrome: skipped\)/);
    assert.ok(lines.some((l) => l.startsWith('○ h-chrome.test.js') && l.includes('SKIPPED')), 'local skip is visible as SKIPPED');
    assert.ok(!lines.some((l) => l.startsWith('✓ h-chrome.test.js')), 'a skipped Chrome test is never PASS locally');
    r = await run({ dir, argv: ['h-chrome', 'a-pass', '--strict'], log, requireChrome: false });
    assert.strictEqual(r.exitCode, 1);
    assert.match(r.summary, /strict: skips fail the run$/);

    r = await run({ dir, argv: ['h-chrome', 'a-pass'], log, env: { CI: 'true', OV_REQUIRE_CHROME: '' } });
    assert.equal(r.results.find((x) => x.file === 'h-chrome.test.js').state, 'skip', 'generic CI=true without Chrome still skips');
    assert.deepStrictEqual([r.skipped, r.exitCode], [1, 0]);
    for (const env of [{ OV_REQUIRE_CHROME: '1' }, { OV_REQUIRE_CHROME: '1', CI: 'true' }]) {
        lines.length = 0;
        r = await run({ dir, argv: ['h-chrome', 'a-pass'], log, serial: chrome, env: { ...env, OV_SERIAL_PARALLEL: '3' } });
        const h = r.results.find((x) => x.file === 'h-chrome.test.js');
        assert.equal(h.state, 'fail', `${JSON.stringify(env)}: skipped Chrome test fails`);
        assert.equal(h.requiredChrome, true);
        assert.deepStrictEqual([r.passed, r.skipped, r.failed, r.exitCode], [1, 0, 1, 1]);
        assert.match(r.summary, /required Chrome tests skipped: h-chrome\.test\.js$/, `${JSON.stringify(env)}: names the test`);
        assert.ok(lines.some((l) => l.startsWith('✗ h-chrome.test.js') && l.includes('required Chrome test skipped')));
        assert.ok(lines.some((l) => l.includes('── h-chrome.test.js (required Chrome test skipped) ──')));
    }
    r = await run({ dir, argv: ['i-bare-skip', 'a-pass'], log, env: { OV_REQUIRE_CHROME: '1' } });
    assert.equal(r.results.find((x) => x.file === 'i-bare-skip.test.js').state, 'skip', 'non-Chrome bare skip stays skip with OV_REQUIRE_CHROME=1');
    assert.deepStrictEqual([r.skipped, r.exitCode], [1, 0]);
    // retry: a file that matches and fails is run once more. One that passes the second time counts as passed and is
    // named; one that fails twice is a failure; a file that does not match is not tried again.
    const flag = path.join(dir, 'ran-once');
    write('f-slow-chrome.test.js', `const fs = require('fs'); if (!fs.existsSync(${JSON.stringify(flag)})) { fs.writeFileSync(${JSON.stringify(flag)}, '1'); throw new Error('too slow the first time'); } console.log('f: all checks passed');\n`);
    write('g-broken-chrome.test.js', "throw new Error('wrong both times');\n");
    lines.length = 0;
    r = await run({ dir, argv: ['f-slow', 'g-broken', 'd-fail', 'a-pass'], log, serial: chrome, retry: chrome, env: { OV_SERIAL_PARALLEL: '3' } });
    assert.deepStrictEqual(r.results.map((x) => [x.file, x.state, Boolean(x.retried)]), [['a-pass.test.js', 'pass', false], ['d-fail.test.js', 'fail', false], ['f-slow-chrome.test.js', 'pass', true], ['g-broken-chrome.test.js', 'fail', true]]);
    assert.deepStrictEqual([r.passed, r.failed, r.exitCode, r.secondTry], [2, 2, 1, ['f-slow-chrome.test.js']]);
    assert.match(r.summary, /^2\/4 test files passed; passed on a second try: f-slow-chrome\.test\.js$/, 'the summary names what needed a second try');
    assert.ok(lines.some((l) => l.startsWith('↻ f-slow-chrome.test.js')) && lines.some((l) => l.startsWith('✓ f-slow-chrome.test.js')), 'the first failure is said, then the pass');
    assert.strictEqual(lines.filter((l) => l.startsWith('↻ d-fail')).length, 0, 'a file that does not match is not run again');
    fs.rmSync(flag, { force: true });
    r = await run({ dir, argv: ['f-slow'], log });
    assert.deepStrictEqual([r.failed, r.exitCode], [1, 1], 'without retry, the first failure stands');
    // OV_TEST_TIMEOUT_SCALE stretches each file's limit on a slower machine (our own CI): a file that never ends is stopped
    // at the 250 ms limit, at 750 ms times 3; nonsense and out-of-range values fall back to 1 and 10. The limit the runner
    // kept is read from what it says when it stops the file, not guessed from a file's own time (node starting up on a
    // busy machine took a 400 ms file past 750 ms).
    write('t-scaled.test.js', 'setInterval(() => {}, 1000);\n');
    const quiet = () => {};
    const scaled = async (value) => {
        if (value === undefined) delete process.env.OV_TEST_TIMEOUT_SCALE; else process.env.OV_TEST_TIMEOUT_SCALE = value;
        try {
            const x = await run({ dir, argv: ['t-scaled'], timeoutMs: 250, log: quiet });
            return [x.failed, (/timed out after (\d+)ms/.exec(x.results[0].output) || [])[1]];
        } finally { delete process.env.OV_TEST_TIMEOUT_SCALE; }
    };
    assert.deepStrictEqual(await scaled(undefined), [1, '250'], 'the limit as set');
    assert.deepStrictEqual(await scaled('3'), [1, '750'], 'times three');
    assert.deepStrictEqual(await scaled('nonsense'), [1, '250'], 'not a number: as set');
    assert.deepStrictEqual(await scaled('0.1'), [1, '250'], 'never shorter than set');
    // And a file that ends inside the longer limit passes: 1.2 s, where 300 ms would have stopped it.
    fs.writeFileSync(path.join(dir, 't-inside.test.js'), 'setTimeout(() => process.exit(0), 1200);\n');
    process.env.OV_TEST_TIMEOUT_SCALE = '40';
    try { assert.strictEqual((await run({ dir, argv: ['t-inside'], timeoutMs: 300, log: quiet })).failed, 0, 'inside the scaled limit it passes'); } finally { delete process.env.OV_TEST_TIMEOUT_SCALE; fs.rmSync(path.join(dir, 't-inside.test.js'), { force: true }); }
    // A test's children end with it. One that holds the output pipe used to keep the runner waiting after the test was
    // killed (or had simply finished), for as long as the child lived.
    const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const gone = async (pid) => { const end = Date.now() + 30000; while (alive(pid) && Date.now() < end) await new Promise((ok) => setTimeout(ok, 25)); return !alive(pid); };
    // On Windows a child that is not detached sits in its parent's job object and ends with it, so the one left behind
    // there is a detached one (and the runner's own listing has to find it).
    const childOf = (outlives) => `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000)'], { stdio: 'inherit'${outlives ? ", detached: process.platform === 'win32'" : ''} }); console.log('child', c.pid);`;
    write('t-hangs-with-child.test.js', `${childOf(false)}\nsetInterval(() => {}, 1000);\n`);
    write('t-leaves-child.test.js', `${childOf(true)}\nc.unref(); setTimeout(() => process.exit(0), 50);\n`);
    const childPid = (out) => Number(/child (\d+)/.exec(out)[1]);
    let began = Date.now();
    r = await run({ dir, argv: ['t-hangs-with-child'], timeoutMs: 600, log: quiet });
    assert.strictEqual(r.failed, 1, 'a test over its limit fails');
    assert.ok(Date.now() - began < 8000, `and the run goes on (${Date.now() - began} ms)`);
    assert.match(r.results[0].output, /timed out after 600ms/);
    assert.ok(await gone(childPid(r.results[0].output)), 'its child ended with it');
    began = Date.now();
    r = await run({ dir, argv: ['t-leaves-child'], timeoutMs: 20000, log: quiet });
    assert.strictEqual(r.failed, 0, 'a finished test keeps its result');
    assert.ok(Date.now() - began < 19000, `and does not wait for the child (${Date.now() - began} ms)`);
    assert.match(r.results[0].output, /stopped what this test left running/);
    assert.ok(await gone(childPid(r.results[0].output)), 'which is stopped');
    // Windows: what an ended test left is found by its parent's id, and an id used again there is not taken for it.
    assert.deepStrictEqual(descendants('10 1 500\r\n11 10 2000\r\n12 11 2100\r\n13 10 900\r\n14 7 2200\r\n\r\n', 10, 1000), [11, 12]);
    assert.deepStrictEqual(descendants('10 10 2000\n11 12 2000\n12 11 2000', 10, 1000), [], 'nothing of its own, and no endless walk');
    assert.deepStrictEqual(descendants(null, 10, 0), [], 'no listing');
    // What reaches the runner's own group reaches the tests in theirs. Each case starts a runner the way a terminal
    // does (a group of its own), with a test that writes its pid and its child's to a file, and one that runs a nested
    // run() whose test does the same; then the runner's group is signalled, or a test is killed at its limit.
    if (process.platform !== 'win32') {
        const { spawn } = require('child_process');
        const runnerPath = JSON.stringify(path.join(__dirname, '..', 'test-runner.js'));
        const until = async (fn, ms) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await new Promise((ok) => setTimeout(ok, 25)); return fn(); };
        const pidsIn = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split(' ').filter(Boolean).map(Number) : []);
        const stage = (name, timeoutMs, { hangs: outerHangs = true } = {}) => {
            const at = path.join(dir, name), inner = path.join(at, 'inner'), tests = path.join(at, 'tests');
            fs.mkdirSync(inner, { recursive: true }); fs.mkdirSync(tests, { recursive: true });
            const pids = { outer: path.join(at, 'outer-pids'), inner: path.join(at, 'inner-pids') };
            // Each one ends by itself a minute on, so a run that fails here leaves nothing running for long.
            const hangs = (file) => `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000)'], { stdio: 'inherit' });
require('fs').writeFileSync(${JSON.stringify(file)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000);\n`;
            fs.writeFileSync(path.join(inner, 'i-hangs.test.js'), hangs(pids.inner));
            if (outerHangs) fs.writeFileSync(path.join(tests, 'a-hangs.test.js'), `process.on('SIGINT', () => { require('fs').writeFileSync(${JSON.stringify(path.join(at, 'cleaned'))}, '1'); process.exit(1); });\n${hangs(pids.outer)}`);
            fs.writeFileSync(path.join(tests, 'b-nested.test.js'), `require('fs').writeFileSync(${JSON.stringify(path.join(at, 'nested-pid'))}, String(process.pid));
require(${runnerPath}).run({ dir: ${JSON.stringify(inner)}, argv: [], timeoutMs: 600000, log: () => {} });\n`);
            const runner = spawn(process.execPath, ['-e', `require(${runnerPath}).main({ dir: ${JSON.stringify(tests)}, argv: [], parallel: 2, timeoutMs: ${timeoutMs}, log: () => {} })`], { detached: true, stdio: 'ignore' });
            const ended = new Promise((ok) => runner.on('exit', (code, signal) => ok(code ?? signal)));
            return { at, pids, runner, ended, all: () => [...pidsIn(pids.outer), ...pidsIn(pids.inner)] };
        };
        const ready = (s, n) => until(() => s.all().length === n, 60000);
        const allGone = async (s, label) => {
            const pids = s.all();
            const left = (await until(() => pids.every((p) => !alive(p)), 30000)) ? [] : pids.filter(alive);
            for (const p of left) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
            assert.deepStrictEqual(left, [], `${label}: every test and child ended`);
        };
        // Ctrl-C: a test still gets its SIGINT and cleans up (it used to be SIGKILLed first), a nested run passes it on,
        // and the runner ends 130.
        let s = stage('sig-int', 600000);
        assert.ok(await ready(s, 4), 'Ctrl-C: the tests started');
        process.kill(-s.runner.pid, 'SIGINT');
        assert.strictEqual(await s.ended, 130, 'Ctrl-C: the runner ends 130');
        assert.ok(fs.existsSync(path.join(s.at, 'cleaned')), 'Ctrl-C: the test ran its own SIGINT cleanup');
        await allGone(s, 'Ctrl-C');
        // A SIGKILL to the runner's group, which nothing can catch (timeout -s KILL, a CI that kills the job): its tests,
        // in groups of their own, used to run on for ever.
        s = stage('sig-kill', 600000);
        assert.ok(await ready(s, 4), 'SIGKILL: the tests started');
        process.kill(-s.runner.pid, 'SIGKILL');
        await s.ended;
        await allGone(s, 'SIGKILL to the runner');
        // A test that calls run() itself, killed the way its limit kills it (SIGKILL to its group): the nested run's
        // tests used to run on for ever.
        s = stage('nested-limit', 600000, { hangs: false });
        assert.ok(await ready(s, 2), 'nested: the inner test started');
        const nested = Number(fs.readFileSync(path.join(s.at, 'nested-pid'), 'utf8'));
        process.kill(-nested, 'SIGKILL');
        assert.strictEqual(await s.ended, 1, 'nested: the killed test fails the run');
        await allGone(s, 'a nested run killed');
        // A test that ignores Ctrl-C, and a second Ctrl-C half a second on (npm passes one on too): the grace is not cut
        // short and not made longer, the test is killed when it ends, and the file waiting its turn never starts, not even
        // in the slot a test that did stop has freed.
        const at = path.join(dir, 'sig-twice'), tests = path.join(at, 'tests'), pidsFile = path.join(at, 'pids'), late = path.join(at, 'late-started');
        // Each child that ignores Ctrl-C says so once its handler is set; the runner writes how long its own stop took.
        const deaf = path.join(at, 'deaf'), grace = path.join(at, 'grace');
        const ignores = `process.on('SIGINT', () => {}); require('fs').appendFileSync(process.argv[1], 'x'); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000)`;
        fs.mkdirSync(tests, { recursive: true });
        fs.writeFileSync(path.join(tests, 'a-deaf.test.js'), `process.on('SIGINT', () => {}); const c = require('child_process').spawn(process.execPath, ['-e', "${ignores}", ${JSON.stringify(deaf)}], { stdio: 'inherit' });
require('fs').writeFileSync(${JSON.stringify(pidsFile)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000);\n`);
        // b-stops ends at Ctrl-C, and leaves a child that ignores it and holds none of its output: that goes too.
        const leftFile = path.join(at, 'left-pid');
        fs.writeFileSync(path.join(tests, 'b-stops.test.js'), `const c = require('child_process').spawn(process.execPath, ['-e', "${ignores}", ${JSON.stringify(deaf)}], { stdio: 'ignore' });
require('fs').writeFileSync(${JSON.stringify(leftFile)}, String(c.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000);\n`);
        fs.writeFileSync(path.join(tests, 'c-late.test.js'), `require('fs').writeFileSync(${JSON.stringify(late)}, '1');\n`);
        const timed = `let first = 0; process.on('SIGINT', () => { first = first || performance.now(); });
process.on('exit', () => require('fs').writeFileSync(${JSON.stringify(grace)}, String(Math.round(performance.now() - first))));`;
        const runner = spawn(process.execPath, ['-e', `${timed}\nrequire(${runnerPath}).main({ dir: ${JSON.stringify(tests)}, argv: [], parallel: 2, timeoutMs: 600000, log: () => {} })`], { detached: true, stdio: 'ignore' });
        const ended = new Promise((ok) => runner.on('exit', (code, signal) => ok(code ?? signal)));
        assert.ok(await until(() => pidsIn(pidsFile).length === 2, 60000), 'twice: the test started');
        assert.ok(await until(() => pidsIn(leftFile).length === 1, 60000), 'twice: b-stops started beside it');
        assert.ok(await until(() => fs.existsSync(deaf) && fs.readFileSync(deaf, 'utf8').length === 2, 60000), 'twice: both children set their handlers');
        process.kill(-runner.pid, 'SIGINT');
        await new Promise((ok) => setTimeout(ok, 500));
        process.kill(-runner.pid, 'SIGINT');
        assert.strictEqual(await ended, 130, 'twice: the runner ends 130');
        const took = Number(fs.readFileSync(grace, 'utf8'));   // by the runner's own clock, from the first Ctrl-C it got
        assert.ok(took >= 1900 && took < 5000, `twice: it gave the test its grace, once (${took} ms)`);
        await allGone({ all: () => [...pidsIn(pidsFile), ...pidsIn(leftFile)] }, 'a test that ignores Ctrl-C, and what one left');
        assert.ok(!fs.existsSync(late), 'twice: nothing new started while it stopped');
    }
    // A character split across two writes (and so two chunks), on stdout and stderr, passing and failing: kept whole.
    const split = (stream, fail) => `const b = Buffer.from('é ✓ 🎉\\n'); const s = process.${stream};
s.write(b.subarray(0, 1)); setTimeout(() => { s.write(b.subarray(1, 5)); setTimeout(() => { s.write(b.subarray(5));${fail ? ' process.exitCode = 1;' : ''} }, 30); }, 30);\n`;
    for (const [name, stream, fail] of [['u-out-pass', 'stdout', false], ['u-err-pass', 'stderr', false], ['u-out-fail', 'stdout', true], ['u-err-fail', 'stderr', true]]) {
        write(`${name}.test.js`, split(stream, fail));
        r = await run({ dir, argv: [name], log: quiet });
        assert.strictEqual(r.failed, fail ? 1 : 0, `${name}: its own exit code`);
        assert.ok(r.results[0].output.includes('é ✓ 🎉') && !r.results[0].output.includes('\ufffd'), `${name}: split characters stay whole: ${JSON.stringify(r.results[0].output)}`);
    }
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('test-runner: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
