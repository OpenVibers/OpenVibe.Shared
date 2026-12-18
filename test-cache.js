'use strict';
/**
 * Optional test-result cache, limited to stable, observed local inputs. Uncertain
 * operations are ineligible; the full suite on main remains the authoritative run.
 * A lookup never relies on a prior file fingerprint memo from this invocation.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERSION = 3;
const TRACER = path.join(__dirname, 'test-trace.js');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const { lstatSync, readdirSync, readFileSync } = fs; // Originals also used inside the observing process.
const KINDS = new Set(['exists', 'pkg', 'dir', 'file']);
const unavailable = (err) => err && ['ENOENT', 'ENOTDIR'].includes(err.code);

function fingerprint(root, rel, kind) {
    if (!KINDS.has(kind) || typeof rel !== 'string' || path.isAbsolute(rel)) return null;
    const parts = rel.split(path.sep);
    if (parts.includes('..')) return null;
    try {
        let abs = root;
        let st = lstatSync(root);
        for (const part of parts) {
            if (part === '.') continue;
            if (st.isSymbolicLink()) return null;
            abs = path.join(abs, part);
            st = lstatSync(abs);
        }
        if (st.isSymbolicLink() || !(st.isDirectory() || st.isFile())) return null;
        if (kind === 'exists') return st.isDirectory() ? 'dir' : 'file';
        if (kind === 'dir') return st.isDirectory() ? sha(JSON.stringify(readdirSync(abs, 'buffer').map((v) => v.toString('base64')))) : null;
        if (!st.isFile()) return null;
        const bytes = readFileSync(abs);
        if (kind === 'pkg') {
            const j = JSON.parse(bytes.toString('utf8'));
            return sha(JSON.stringify([j.name, j.type, j.exports, j.imports, j.main]));
        }
        return sha(bytes);
    } catch (err) { return unavailable(err) ? 'missing' : null; }
}

function create({ dir, cwd, testDir, nodeArgs = [], timeoutMs, env = process.env }) {
    const root = path.resolve(cwd);
    fs.mkdirSync(dir, { recursive: true });
    const locks = ['package-lock.json', 'pnpm-lock.yaml'].map((f) => fingerprint(root, f, 'file'));
    const envPart = Object.keys(env).sort().map((k) => [k, String(env[k])]);
    // Raw environment stays in memory; only this digest is stored. In particular a main
    // run's environment must not be assumed equivalent to another run or checkout.
    const base = sha(JSON.stringify([VERSION, root, path.resolve(testDir || root), process.execPath, process.versions,
        process.platform, process.arch, locks, timeoutMs, nodeArgs, envPart, sha(readFileSync(TRACER)),
        sha(readFileSync(__filename)), sha(readFileSync(path.join(__dirname, 'test-runner.js')))]));
    const entryPath = (file) => path.join(dir, `${sha(file).slice(0, 32)}.json`);
    const current = ([rel, kind, fp]) => typeof fp === 'string' && fingerprint(root, rel, kind) === fp;
    const self = (file, deps) => {
        const entry = path.relative(root, path.resolve(testDir || root, file));
        return deps.some(([rel, kind, fp]) => rel === entry && kind === 'file' && fp !== 'missing');
    };
    // Startup preloads and flags may read outside the trace before it is installed.
    const eligible = !env.NODE_OPTIONS && nodeArgs.length === 0 && locks.every((v) => v != null);

    return {
        base,
        lookup(file) {
            if (!eligible) return null;
            let e;
            try { e = JSON.parse(fs.readFileSync(entryPath(file), 'utf8')); } catch { return null; }
            if (!e || e.v !== VERSION || e.base !== base || e.file !== file || !Array.isArray(e.deps)
                || !self(file, e.deps) || !e.deps.every(current)) return null;
            return e;
        },
        traced(cfg, file) {
            if (!eligible) return { cfg, out: null };
            const out = path.join(os.tmpdir(), `ov-test-trace-${process.pid}-${sha(file).slice(0, 12)}-${Date.now()}.json`);
            return { cfg: { ...cfg, nodeArgs: ['--require', TRACER, ...cfg.nodeArgs],
                env: { ...cfg.env, OV_TEST_TRACE_OUT: out, OV_TEST_TRACE_ROOT: root } }, out };
        },
        store(file, result, out) {
            const target = entryPath(file);
            // A real failure or an unclassified execution supersedes a prior pass.
            fs.rmSync(target, { force: true });
            if (!out) return 'unobserved startup configuration';
            let trace = null;
            try { trace = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* no trace */ }
            try { fs.rmSync(out, { force: true }); } catch { /* gone */ }
            if (result.state !== 'pass') return 'not a pass';
            if (!trace) return 'no trace';
            if (trace.dirty) return trace.dirty;
            if (!Array.isArray(trace.files) || !self(file, trace.files) || !trace.files.every(current)) return 'inputs changed during the test';
            const tmp = `${target}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, JSON.stringify({ v: VERSION, base, file, ms: result.ms, at: new Date().toISOString(), deps: trace.files }));
            fs.renameSync(tmp, target);
            return null;
        },
    };
}

module.exports = { create, TRACER, VERSION, fingerprint };
