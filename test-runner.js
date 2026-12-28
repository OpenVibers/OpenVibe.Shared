'use strict';
// ═══════════════════════════════════════════════════════════════
// openvibe-shared/test-runner — the `npm test` runner every service uses (test/run.js), with no fake green
// (roadmap WS-Q task 7: "skipped counts as yellow; nothing may be marked green by being synthesised from
// skipped parts").
//
//   // test/run.js
//   require('openvibe-shared/test-runner').main({ dir: __dirname, timeoutMs: 120000, hide: /^\[DB\] / });
//
//   npm test                     # every *.test.js in dir, each in its own process, a few at a time
//   npm test -- quota cache      # only files whose name contains one of the words
//   npm test -- --strict         # a skip fails the run too (or OV_TEST_STRICT=1)
//   npm test -- page --allow-empty   # exit 0 when no file matches (or OV_TEST_ALLOW_EMPTY=1):
//                                # the pin-only CI subset on a repository without those files
//
// With OV_REQUIRE_CHROME=1 (set on the browser-provisioned CI lane), a skipped *-chrome test is a failure that names
// the file: a browser test that proves nothing may not look green. Elsewhere (including generic CI=true on jobs that do
// not provision Chrome) a skip stays SKIPPED (○), never counted as passed.
//
// Each test file runs in its own process and owns its database: openvibe-sdk/testing `createTestDb` gives it its
// own PGlite, or under `test:pg` its own PostgreSQL schema, roles and port. Files therefore parallelize safely and
// a repo needs no `parallel: 1` pin. `parallel` is a number (a pin), `'auto'` (min(8, cpus-1), at least 1) or unset
// (min(4, cpus-1), at least 1).
//
// A test that cannot run something (no ffmpeg, no Chrome, no git history) prints one line per thing it
// skipped, `<label>: skipped (<why>)`, and still exits 0. Such a file is listed with ○ and its reasons,
// and is NOT counted as passed: the summary reads `148/150 test files passed, 2 skipped (…)`. Only a run
// with nothing skipped prints `N/N test files passed`. Exit status: 1 when a file failed (or, strict, when
// one skipped), else 0.
// ═══════════════════════════════════════════════════════════════
const { fork, spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** `<label>: skipped` or `<label>: skipped (<why>)` on a line of its own (the convention OpenVibe.Host reads too). */
const SKIP_RE = /^[ \t]*[\w .,'()/+#-]{1,120}: skipped(?: \((.+)\))?[ \t]*$/gm;

/** The reasons a test's output gives for what it skipped, in order, without repeats. */
function skipsIn(output) {
    const out = [];
    for (const m of String(output || '').matchAll(SKIP_RE)) {
        const line = m[0].trim();
        if (!out.includes(line)) out.push(line);
    }
    return out;
}

/** How many files run at once: a numeric pin as given (at least 1), 'auto' by CPUs (1..8), else the default (1..4). */
function resolveParallel(parallel, env = process.env) {
    // 12-18: a CI runner sharing one machine among several runs says how many files each may run at once
    // (OV_TEST_PARALLEL, 1-32); it wins over the repository's own choice. Three runs each starting 7 files flooded an
    // 8-CPU node (load 66) and tests timed out.
    const pinned = Math.floor(Number(env && env.OV_TEST_PARALLEL));
    if (Number.isFinite(pinned) && pinned >= 1) return Math.min(32, pinned);
    const cpus = os.cpus().length;
    if (parallel === 'auto') return Math.max(1, Math.min(8, cpus - 1));
    const n = Math.floor(Number(parallel));
    if (Number.isFinite(n) && n >= 1) return n;
    return Math.max(1, Math.min(4, cpus - 1));
}

// A runner may explicitly overlap serial files (usually Chrome). Don't infer slots from host CPUs:
// an isolated job may have a smaller CPU quota or memory limit than the host.
function resolveSerialParallel(env = process.env) {
    const slots = Number(env.OV_SERIAL_PARALLEL);
    return Number.isInteger(slots) && slots >= 1 ? Math.min(8, slots) : 1;
}

// A test runs in its own process group, so everything it started ends with it. Killing the test alone left its children
// holding the output pipes, and the runner waited for them forever: Network's suite stood 70 minutes behind a file whose
// limit was 5 (2026-12-22). A group of its own misses what is sent to the runner's group, so the runner passes it on:
// - Ctrl-C, a stop or a hang-up goes to every test's group as it came, so a test still cleans up (and a test that calls
//   run() passes it on to its own tests); what has not ended STOP_GRACE_MS later is killed, and the runner exits.
// - A SIGKILL cannot be caught: a small detached reaper holds the other end of an IPC channel, and when the runner is
//   gone (killed, a fatal error, a test that calls run() killed at its limit) it kills the groups still running.
const GROUPS = process.platform !== 'win32';
const LEFT_BEHIND_MS = 3000;   // how long a finished test's children may keep its output open
const STOP_GRACE_MS = 2000;    // how long the tests have to end once the runner is stopped
const REAPER_ARG = '--ov-test-reaper';
const running = new Map();   // a test's process → when it began
let passingOn = false;
let stopping = null;         // { code } once the runner got a stop: nothing new starts
let reaper = null;

// Windows has no process groups. A living test's tree ends with taskkill; one that has ended left children that still name it as their
// parent. A process id is used again there, so only those started since the test began are its own.
const WIN_LIST = 'Get-CimInstance Win32_Process | Where-Object CreationDate | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $(([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds())" }';

function descendants(listing, pid, since) {
    const rows = String(listing || '').split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((r) => r.length === 3 && r.every(Number.isFinite));
    const own = [];
    for (let from = [pid]; from.length;) {
        const next = rows.filter(([id, parent, at]) => from.includes(parent) && at >= since && id !== pid && !own.includes(id)).map(([id]) => id);
        own.push(...next); from = next;
    }
    return own;
}

function killTree(child, since) {
    if (GROUPS && child.pid) { try { process.kill(-child.pid, 'SIGKILL'); return; } catch { /* the group is gone */ } }
    if (!GROUPS && child.pid) {
        const o = { encoding: 'utf8', windowsHide: true, timeout: 20000 };
        if (child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], o);
        else {
            const left = descendants(spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_LIST], o).stdout, child.pid, since);
            for (const pid of left) { try { process.kill(pid, 'SIGKILL'); } catch { /* it ended by itself */ } }
        }
    }
    child.kill('SIGKILL');
}

function tellReaper(message) {
    try { if (reaper && reaper.connected) reaper.send(message, () => {}); } catch { /* no reaper: the signal handlers still stop the tests */ }
}

function startReaper() {
    if (reaper || !GROUPS) return;
    try {
        reaper = fork(__filename, [REAPER_ARG], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [] });
        reaper.on('error', () => { /* no reaper: the signal handlers still stop the tests */ });
        // Neither it nor its channel keeps the runner (or a test that calls run()) alive.
        reaper.unref();
        if (reaper.channel) reaper.channel.unref();
    } catch { reaper = null; }
}

// The reaper's side: it knows the groups still running, and kills them when the runner's end of the channel closes.
function reap() {
    const groups = new Set();
    process.on('message', (m) => {
        if (m && Number.isInteger(m.add) && m.add > 1) groups.add(m.add);
        if (m && Number.isInteger(m.done)) groups.delete(m.done);
    });
    process.once('disconnect', () => {
        for (const g of groups) { try { process.kill(-g, 'SIGKILL'); } catch { /* the group is gone */ } }
        process.exit(0);
    });
}

function passSignalsOn() {
    if (passingOn) return;
    passingOn = true;
    process.on('exit', () => { for (const [c, since] of running) killTree(c, since); });
    for (const [name, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
        // Windows has no groups: a test there shares the console and gets its Ctrl-C itself.
        if (!GROUPS) { process.once(name, () => process.exit(code)); continue; }
        // npm passes a terminal's Ctrl-C on too, so the same stop may come twice: the grace is not cut short.
        process.on(name, () => {
            if (stopping) return;
            stopping = { code };
            if (!running.size) process.exit(code);
            for (const c of running.keys()) { try { process.kill(-c.pid, name); } catch { /* the group is gone */ } }
            setTimeout(() => process.exit(code), STOP_GRACE_MS);
        });
    }
}

function runOne(file, { dir, cwd, env, timeoutMs, nodeArgs, leftBehindMs = LEFT_BEHIND_MS }) {
    return new Promise((resolve) => {
        const started = Date.now();
        if (stopping) return;   // the runner is stopping: nothing new starts, and it exits on its own
        passSignalsOn();
        startReaper();
        const child = spawn(process.execPath, [...nodeArgs, path.join(dir, file)], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: GROUPS });
        running.set(child, started);
        if (GROUPS && child.pid) tellReaper({ add: child.pid });
        let left = null;
        // What still holds the pipes after this is no longer in the group: stop listening, so 'close' comes.
        const letGo = () => { killTree(child, started); left = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); }, 500); };
        let output = '';
        // Each stream decodes its own bytes: a character split across two chunks stays whole (12-21: Inventory #483's
        // failure output turned "é" into two U+FFFD when a chunk ended inside it).
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (c) => { output += c; });
        child.stderr.on('data', (c) => { output += c; });
        const timer = setTimeout(() => { output += `\n[run] timed out after ${timeoutMs}ms`; letGo(); }, timeoutMs);
        child.on('exit', () => {
            clearTimeout(timer);
            if (!left) left = setTimeout(() => { output += '\n[run] stopped what this test left running'; letGo(); }, leftBehindMs);
        });
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            clearTimeout(left);
            running.delete(child);
            if (GROUPS && child.pid) tellReaper({ done: child.pid });
            if (stopping) {
                killTree(child, started);   // what it left in its group goes too
                if (!running.size) process.exit(stopping.code);
            }
            const ok = code === 0;
            const skips = ok ? skipsIn(output) : [];
            resolve({ file, ok, state: !ok ? 'fail' : skips.length ? 'skip' : 'pass', skips, code: code ?? signal, ms: Date.now() - started, output });
        });
    });
}

/**
 * Run the tests; resolves { results, passed, skipped, failed, strict, exitCode, summary } and prints as it goes.
 * opts: dir (required: the test directory), argv (default process.argv.slice(2)), cwd (default dir/..),
 * timeoutMs (60000; times OV_TEST_TIMEOUT_SCALE, 1-10, when set), parallel (a number, 'auto' = min(8, cpus-1), default min(4, cpus-1); resolved value returned), env (added to process.env; NODE_ENV=test by default),
 * hide (a RegExp: output lines of a failed file left out, e.g. /^\[DB\] /), pad (file-name column, 44),
 * match (which files, default /\.test\.js$/), serial (files to run alone after parallel files),
 * retry (a RegExp: a failed file that matches is run once more; a pass on the second try counts, and is named in the summary),
 * nodeArgs ([]), log (console.log).
 * OV_TEST_CACHE_DIR enables optional reuse for stable, observed local inputs (test-cache.js). Unknown inputs run again.
 * Keep authoritative main runs uncached or in record mode.
 */
async function run(opts = {}) {
    const dir = opts.dir;
    if (!dir) throw new TypeError('test-runner: dir required');
    const argv = opts.argv || process.argv.slice(2);
    const log = opts.log || console.log;
    const strict = argv.includes('--strict') || process.env.OV_TEST_STRICT === '1';
    const allowEmpty = argv.includes('--allow-empty') || process.env.OV_TEST_ALLOW_EMPTY === '1';
    const filters = argv.filter((a) => !a.startsWith('-'));
    const match = opts.match || /\.test\.js$/;
    const files = fs.readdirSync(dir).filter((f) => match.test(f))
        .filter((f) => !filters.length || filters.some((w) => f.includes(w))).sort();
    if (!files.length) {
        if (allowEmpty) {
            log('no test files matched (allowed)');
            return { results: [], passed: 0, skipped: 0, failed: 0, strict, exitCode: 0, summary: 'no test files matched (allowed)' };
        }
        log('no test files matched');
        return { results: [], passed: 0, skipped: 0, failed: 0, strict, exitCode: 1, summary: 'no test files matched' };
    }
    // OV_TEST_TIMEOUT_SCALE (1 to 10): a slower or busier machine than the one the limit was set for stretches every
    // file's limit (2026-11-19: our own CI on the shared node runs two suites side by side on four cores, and Live's
    // 120 s crawl test passed on GitHub but not there). Each file still has a limit.
    const scale = Math.min(10, Math.max(1, Number(process.env.OV_TEST_TIMEOUT_SCALE) || 1));
    const env = { ...process.env, NODE_ENV: 'test', ...(opts.env || {}) };
    const cfg = {
        dir, cwd: opts.cwd || path.join(dir, '..'), timeoutMs: Math.round((opts.timeoutMs || 60000) * scale), nodeArgs: opts.nodeArgs || [],
        env,
    };
    // Only the browser-provisioned lane asks for Chrome strictly (OV_REQUIRE_CHROME=1). Generic CI=true is not
    // enough: Windows/macOS jobs have no Chrome, and a skipped Chrome test there stays SKIPPED, never PASS.
    const requireChrome = opts.requireChrome !== undefined
        ? Boolean(opts.requireChrome)
        : String(env.OV_REQUIRE_CHROME || '') === '1';
    const isChromeTest = (file) => /-chrome\.test\.js$/.test(file);
    const parallel = resolveParallel(opts.parallel, env);
    const pad = opts.pad || 44;
    const queue = [], serial = [];
    for (const file of files) (opts.serial && opts.serial.test(file) ? serial : queue).push(file);
    const results = [];
    // The test-result cache (test-cache.js, 12-18): OV_TEST_CACHE_DIR set and OV_TEST_CACHE not 'off'.
    const cacheDir = env.OV_TEST_CACHE === 'off' ? '' : (env.OV_TEST_CACHE_DIR || '');
    let cache = null;
    if (cacheDir) {
        try { cache = require('./test-cache').create({ dir: cacheDir, cwd: cfg.cwd, testDir: cfg.dir, nodeArgs: cfg.nodeArgs, timeoutMs: cfg.timeoutMs, env }); }
        catch (err) { log(`test cache off: ${err.message}`); }
    }
    // A file the caller marks as worth a second try (browser tests on a slow machine) gets one.
    const runFile = async (file) => {
        // OV_TEST_CACHE=record runs every test; differing environments cannot reuse its passes.
        // From the dot's review (12-18): the cache can only skip a verified pass; any error in it runs the test normally,
        // and nothing it writes can change a result.
        const safely = (fn, fallback) => { try { return fn(); } catch (err) { log(`test cache: ${file}: ${err.message}`); return fallback; } };
        if (cache && env.OV_TEST_CACHE !== 'record' && safely(() => cache.lookup(file), null)) return { file, ok: true, state: 'pass', skips: [], code: 0, ms: 0, output: '', cached: true };
        const t = cache ? safely(() => cache.traced(cfg, file), null) : null;
        let r = await runOne(file, t ? t.cfg : cfg);
        if (t) {
            const why = safely(() => cache.store(file, r, t.out), 'not stored');
            if (why && r.state === 'pass') r = { ...r, uncached: why };
        }
        if (r.state === 'fail' && opts.retry && opts.retry.test(file)) {
            log(`↻ ${file.padEnd(pad)} failed once (exit ${r.code}); a second try`);
            const again = await runOne(file, cfg);
            r = { ...again, ms: r.ms + again.ms, retried: true };
        }
        if (r.state === 'skip' && requireChrome && isChromeTest(file)) {
            r = { ...r, state: 'fail', requiredChrome: true, code: 'skipped' };
        }
        return r;
    };
    await Promise.all(Array.from({ length: parallel }, async () => {
        while (queue.length) {
            const r = await runFile(queue.shift());
            results.push(r);
            const mark = r.state === 'pass' ? '✓' : r.state === 'skip' ? '○' : '✗';
            const note = r.state === 'skip' ? `  SKIPPED${r.skips.length ? ` — ${r.skips.join('; ')}` : ''}` : r.requiredChrome ? '  required Chrome test skipped' : r.cached ? '  (cached: nothing it reads changed)' : '';
            log(`${mark} ${r.file.padEnd(pad)} ${String(r.ms).padStart(6)}ms${note}`);
        }
    }));
    // The serial files still run after the parallel ones (alone with each other), serialParallel at a time.
    const serialParallel = resolveSerialParallel(env);
    await Promise.all(Array.from({ length: Math.min(serialParallel, serial.length) }, async () => {
        while (serial.length) {
            const r = await runFile(serial.shift());
            results.push(r);
            const mark = r.state === 'pass' ? '✓' : r.state === 'skip' ? '○' : '✗';
            const note = r.state === 'skip' ? `  SKIPPED${r.skips.length ? ` — ${r.skips.join('; ')}` : ''}` : r.requiredChrome ? '  required Chrome test skipped' : r.cached ? '  (cached: nothing it reads changed)' : '';
            log(`${mark} ${r.file.padEnd(pad)} ${String(r.ms).padStart(6)}ms${note}`);
        }
    }));
    results.sort((a, b) => a.file.localeCompare(b.file));
    const failed = results.filter((r) => r.state === 'fail');
    const skipped = results.filter((r) => r.state === 'skip');
    for (const r of failed) {
        log(`\n── ${r.file} (${r.requiredChrome ? 'required Chrome test skipped' : `exit ${r.code}`}) ──`);
        log(r.output.split('\n').filter((l) => !(opts.hide && opts.hide.test(l))).slice(-40).join('\n'));
    }
    const passed = results.length - failed.length - skipped.length;
    const second = results.filter((r) => r.retried && r.state === 'pass').map((r) => r.file);
    const requiredSkipped = results.filter((r) => r.requiredChrome).map((r) => r.file);
    const summary = (skipped.length
        ? `${passed}/${results.length} test files passed, ${skipped.length} skipped (${skipped.map((r) => `${r.file}: ${r.skips.join('; ') || 'skipped'}`).join(' | ')})${strict ? ' — strict: skips fail the run' : ''}`
        : `${passed}/${results.length} test files passed`)
        + (requiredSkipped.length ? `; required Chrome tests skipped: ${requiredSkipped.join(', ')}` : '')
        + (second.length ? `; passed on a second try: ${second.join(', ')}` : '')
        + (cache ? `; ${results.filter((r) => r.cached).length} from the test cache` : '');
    log(`\n${summary}`);
    const exitCode = failed.length || (strict && skipped.length) ? 1 : 0;
    return { results, passed, skipped: skipped.length, failed: failed.length, strict, requireChrome, exitCode, summary, parallel, serialParallel, secondTry: second,
        cached: results.filter((r) => r.cached).length };
}

/** run(), then exit with its status: what a test/run.js calls. */
function main(opts) {
    run(opts).then((r) => process.exit(r.exitCode), (err) => { console.error(err); process.exit(1); });
}

module.exports = { run, main, skipsIn, resolveParallel, resolveSerialParallel, descendants, SKIP_RE };

if (require.main === module && process.argv[2] === REAPER_ARG && process.send) reap();
