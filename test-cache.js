'use strict';
/**
 * The test-result cache (12-18, the owner: "add caching and other speed optimizations"). With OV_TEST_CACHE_DIR set,
 * test-runner.js runs each file under test-trace.js, which records what it read. A file that passed is remembered with
 * a fingerprint of each of those files; the next run skips it when every fingerprint still matches, so a push that
 * changes two files re-runs only the tests that read them (Live's suite took 15 minutes on every FIX push).
 *
 * The key also holds Node's version, the lockfile (node_modules is not traced), the runner's node arguments and the
 * environment that shapes a run (OV_*, NODE_ENV, TZ, *_TEST*). Only a clean pass is kept: a failure, a skip, or a test
 * that started a child process or a worker (test-trace.js "dirty") always runs. OV_TEST_CACHE=off turns it off;
 * OV_TEST_CACHE=record runs everything and keeps the passes (CI on main: the full suite catches anything a trace could
 * miss, and a new branch starts from main's record).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERSION = 2;   // 2: stat hashes content, resolution candidates, package.json loading fields
const TRACER = path.join(__dirname, 'test-trace.js');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const ENV_KEY = /^(OV_|NODE_ENV$|TZ$|LANG$|[A-Z0-9_]*_TEST[A-Z0-9_]*$)/;
const ENV_SKIP = /^OV_TEST_(CACHE|CACHE_DIR|TRACE_OUT|TRACE_ROOT|TIMEOUT_SCALE|STRICT|ALLOW_EMPTY)$/;

function create({ dir, cwd, nodeArgs = [], env = process.env }) {
    fs.mkdirSync(dir, { recursive: true });
    const lock = ['package-lock.json', 'pnpm-lock.yaml'].map((f) => path.join(cwd, f)).find((f) => fs.existsSync(f));
    const envPart = Object.keys(env).filter((k) => ENV_KEY.test(k) && !ENV_SKIP.test(k)).sort().map((k) => `${k}=${env[k]}`);
    const base = sha(JSON.stringify([VERSION, process.version, lock ? sha(fs.readFileSync(lock)) : 'no-lock', nodeArgs, envPart]));
    const memo = new Map();

    const fingerprint = (rel, kind) => {
        const key = `${kind}:${rel}`;
        if (memo.has(key)) return memo.get(key);
        const abs = path.join(cwd, rel);
        let v;
        try {
            const st = fs.statSync(abs);
            // A stat of a file is its content (the dot's review: a test that checks statSync().size must see a size change).
            if (kind === 'stat') v = st.isDirectory() ? 'dir' : sha(fs.readFileSync(abs));
            else if (kind === 'pkg') {
                const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
                v = sha(JSON.stringify([j.type, j.exports, j.imports, j.main]));
            }
            else if (kind === 'dir') v = st.isDirectory() ? sha(fs.readdirSync(abs).sort().join('\n')) : 'not-a-dir';
            else v = st.isDirectory() ? 'dir' : sha(fs.readFileSync(abs));
        } catch { v = 'missing'; }
        memo.set(key, v);
        return v;
    };
    const entryPath = (file) => path.join(dir, `${sha(file).slice(0, 32)}.json`);

    return {
        base,
        /** The remembered pass for this file when nothing it read has changed, else null. */
        lookup(file) {
            let e;
            try { e = JSON.parse(fs.readFileSync(entryPath(file), 'utf8')); } catch { return null; }
            if (!e || e.base !== base || e.file !== file || !Array.isArray(e.deps)) return null;
            for (const [rel, kind, fp] of e.deps) if (fingerprint(rel, kind) !== fp) return null;
            return e;
        },
        /** runOne's cfg for a traced run of this file, and where its trace lands. */
        traced(cfg, file) {
            const out = path.join(os.tmpdir(), `ov-test-trace-${process.pid}-${sha(file).slice(0, 12)}-${Date.now()}.json`);
            return { cfg: { ...cfg, nodeArgs: ['--require', TRACER, ...cfg.nodeArgs], env: { ...cfg.env, OV_TEST_TRACE_OUT: out, OV_TEST_TRACE_ROOT: cwd } }, out };
        },
        /** Keep a clean pass with its fingerprints; anything else is not kept. Returns why not, or null when kept. */
        store(file, result, out) {
            let trace = null;
            try { trace = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* no trace */ }
            try { fs.rmSync(out, { force: true }); } catch { /* gone */ }
            if (result.state !== 'pass') return 'not a pass';
            if (!trace) return 'no trace';
            if (trace.dirty) return trace.dirty;
            for (const [rel, kind] of trace.files) memo.delete(`${kind}:${rel}`);   // re-read: the test may have written them
            const deps = trace.files.map(([rel, kind]) => [rel, kind, fingerprint(rel, kind)]);
            const tmp = `${entryPath(file)}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify({ v: VERSION, base, file, ms: result.ms, at: new Date().toISOString(), deps }));
            fs.renameSync(tmp, entryPath(file));
            return null;
        },
    };
}

module.exports = { create, TRACER, VERSION };
