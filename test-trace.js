'use strict';
/**
 * The test-result cache's tracer (12-18, the owner: "add caching and other speed optimizations"). test-runner.js loads it
 * with --require into each test process when OV_TEST_CACHE_DIR is set. It records every file under the repository the
 * test reads (modules through module.registerHooks, CommonJS and ES; data through fs: read, open, stream, listing,
 * existence), leaving node_modules to the lockfile. At exit it writes { dirty, files } to OV_TEST_TRACE_OUT.
 *
 * A test is "dirty" (never cached) when it can read things this process cannot see: a child process, a worker thread,
 * a file watcher, or a Node without module.registerHooks.
 */
const out = process.env.OV_TEST_TRACE_OUT;
if (out) {
    const fs = require('node:fs');
    const path = require('node:path');
    const url = require('node:url');
    const Module = require('node:module');
    const root = path.resolve(process.env.OV_TEST_TRACE_ROOT || process.cwd());
    const wt = require('node:worker_threads');
    // A worker thread inherits this file (--require) and the environment; it appends each new path to its own file as it
    // goes (a worker can end without its exit handlers), and the main thread merges those files at exit.
    const workerOut = wt.isMainThread ? null : `${out}.w${wt.threadId}`;
    const append = fs.appendFileSync;
    const emitW = (row) => { if (workerOut) { try { append(workerOut, `${JSON.stringify(row)}\n`); } catch { /* best effort */ } } };
    const markDirty = (why) => { if (!dirtyWhy) { dirtyWhy = why; emitW({ dirty: why }); } };
    const seen = new Map();   // absolute path -> 'file' | 'dir' | 'stat' (the strongest kind seen wins)
    const rank = { stat: 0, pkg: 1, dir: 2, file: 3 };
    let dirtyWhy = typeof Module.registerHooks === 'function' ? null : 'this Node has no module.registerHooks';

    const note = (p, kind) => {
        try {
            let s = null;
            if (typeof p === 'string') s = p.startsWith('file:') ? url.fileURLToPath(p) : p;
            else if (p instanceof URL) s = p.protocol === 'file:' ? url.fileURLToPath(p) : null;
            else if (Buffer.isBuffer(p)) s = p.toString();
            if (!s) return;
            s = path.resolve(s);
            if (s !== root && !s.startsWith(root + path.sep)) return;
            if (s.split(path.sep).includes('node_modules') || s.split(path.sep).includes('.git')) return;
            const was = seen.get(s);
            if (was === undefined || rank[kind] > rank[was]) { seen.set(s, kind); emitW([path.relative(root, s) || '.', kind]); }
        } catch { /* a path we cannot read is not ours to key on */ }
    };

    const wrap = (obj, names, kind) => {
        for (const name of names) {
            const orig = obj[name];
            if (typeof orig !== 'function') continue;
            obj[name] = function traced(p, ...rest) {
                if (kind === 'dirty') markDirty(`fs.${name}`);
                else note(p, kind);
                return orig.call(this, p, ...rest);
            };
        }
    };
    wrap(fs, ['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open'], 'file');
    wrap(fs, ['readdirSync', 'readdir', 'opendirSync', 'opendir'], 'dir');
    // (never realpathSync: the module loader uses its .native, which a wrapper would drop)
    wrap(fs, ['existsSync', 'statSync', 'stat', 'lstatSync', 'lstat', 'accessSync', 'access'], 'stat');
    wrap(fs, ['watch', 'watchFile'], 'dirty');
    wrap(fs.promises, ['readFile', 'open'], 'file');
    wrap(fs.promises, ['readdir', 'opendir'], 'dir');
    wrap(fs.promises, ['stat', 'lstat', 'access'], 'stat');
    // ES modules that import { readFileSync } from 'node:fs' see the wrappers only after this.
    Module.syncBuiltinESMExports();

    if (!dirtyWhy) {
        // The dot's review of #845 (12-18): tracing only the file a require loaded misses a new file that would win next
        // time (./mod resolved to mod/index.js; a new mod.js now comes first). For a relative request, every path Node
        // tries before the one it found is recorded as existence, so one appearing runs the test again. And a module's
        // nearest package.json decides how it loads (type, exports, imports, main): those fields are recorded too.
        const CANDIDATES = (base) => [base, `${base}.js`, `${base}.json`, `${base}.node`, path.join(base, 'package.json'),
            path.join(base, 'index.js'), path.join(base, 'index.json'), path.join(base, 'index.node')];
        const pkgOf = new Map();
        const nearestPkg = (dir) => {
            if (pkgOf.has(dir)) return pkgOf.get(dir);
            let found = null;
            if (dir === root || dir.startsWith(root + path.sep)) {
                const p = path.join(dir, 'package.json');
                found = fs.existsSync(p) ? p : (dir === root ? null : nearestPkg(path.dirname(dir)));
            }
            pkgOf.set(dir, found);
            return found;
        };
        Module.registerHooks({
            resolve(spec, ctx, next) {
                const r = next(spec, ctx);
                try {
                    if (typeof spec === 'string' && /^(\.{1,2}(\/|$)|\/)/.test(spec) && ctx && typeof ctx.parentURL === 'string'
                        && ctx.parentURL.startsWith('file:') && r && typeof r.url === 'string' && r.url.startsWith('file:')) {
                        const base = path.resolve(path.dirname(url.fileURLToPath(ctx.parentURL)), spec);
                        const got = url.fileURLToPath(r.url);
                        for (const c of CANDIDATES(base)) { if (c === got) break; note(c, 'stat'); }
                    }
                } catch { /* resolution still happened; only the record is lost */ }
                return r;
            },
            load(u, ctx, next) {
                if (typeof u === 'string' && u.startsWith('file:')) {
                    note(u, 'file');
                    try { const pj = nearestPkg(path.dirname(url.fileURLToPath(u))); if (pj) note(pj, 'pkg'); } catch { /* not ours */ }
                }
                return next(u, ctx);
            },
        });
    }

    // A browser the test starts reads pages over HTTP from the test's own server, whose reads are traced here; it stays
    // clean unless it is pointed at a file:// address. Any other child process can read anything: dirty.
    const BROWSER = /^(chrome|chromium|chromium-browser|chrome-headless-shell|headless_shell|google-chrome(-stable)?|msedge|firefox)(\.exe)?$/i;
    const isBrowser = (cmd, argv) => typeof cmd === 'string' && BROWSER.test(path.basename(cmd))
        && !(Array.isArray(argv) && argv.some((a) => /^file:|^\//.test(String(a)) && /file:/.test(String(a))));
    // Read-only git (Live's home reads `git log -1` for its "latest update"): what it reports is history, not a test input.
    const GIT_READ = new Set(['log', 'rev-parse', 'describe', 'show', 'ls-files', 'status', 'rev-list', 'cat-file', 'branch', 'tag']);
    const isGitRead = (cmd, argv) => typeof cmd === 'string' && /^git(\.exe)?$/.test(path.basename(cmd)) && Array.isArray(argv)
        && GIT_READ.has(String(argv.filter((a, i) => !String(a).startsWith('-') && !(i > 0 && /^-(c|C)$/.test(String(argv[i - 1]))))[0] || ''));
    const cp = require('node:child_process');
    for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
        const orig = cp[name];
        if (typeof orig !== 'function') continue;
        cp[name] = function traced(...args) {
            const direct = ['spawn', 'spawnSync', 'execFile', 'execFileSync'].includes(name);
            if (!(direct && (isBrowser(args[0], args[1]) || isGitRead(args[0], args[1])))) markDirty(`child_process.${name}`);
            return orig.apply(this, args);
        };
    }
    Module.syncBuiltinESMExports();
    // A worker is traced when it keeps this file and the trace address (the defaults); one started without them is not.
    const W = wt.Worker;
    wt.Worker = class TracedWorker extends W {
        constructor(file, options = {}) {
            const argv = options && options.execArgv;
            const env = options && options.env;
            if ((Array.isArray(argv) && !argv.some((a) => String(a).includes('test-trace')))
                || (env && env !== wt.SHARE_ENV && typeof env === 'object' && !env.OV_TEST_TRACE_OUT)
                || (options && options.eval)) markDirty('worker_threads (untraced worker)');
            super(file, options);
        }
    };

    if (wt.isMainThread) {
        process.on('exit', () => {
            try {
                const files = new Map([...seen].map(([p, k]) => [path.relative(root, p) || '.', k]));
                const dir = path.dirname(out), base = `${path.basename(out)}.w`;
                fs.readdirSync(dir).filter((n) => n.startsWith(base)).forEach((f) => {
                    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).forEach((line) => {
                        const row = JSON.parse(line);
                        if (row && row.dirty) markDirty(row.dirty);
                        else if (Array.isArray(row) && (!files.has(row[0]) || rank[row[1]] > rank[files.get(row[0])])) files.set(row[0], row[1]);
                    });
                    fs.rmSync(path.join(dir, f), { force: true });
                });
                fs.writeFileSync(out, JSON.stringify({ dirty: dirtyWhy, files: [...files] }));
            } catch { /* no trace: the result is simply not cached */ }
        });
    }
}
