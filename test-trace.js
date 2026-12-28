'use strict';
/**
 * Observe ordinary local Node inputs for the optional test-result cache. The
 * hooks deliberately leave unsupported access (children, worker, advanced
 * filesystem operations and external modules) ineligible for a cached pass.
 */
const out = process.env.OV_TEST_TRACE_OUT;
if (out && require('node:worker_threads').isMainThread) {
    const fs = require('node:fs');
    const path = require('node:path');
    const url = require('node:url');
    const Module = require('node:module');
    const { fingerprint, testRootIdentity, hasOuterPackageScope } = require('./test-cache');
    const root = path.resolve(process.env.OV_TEST_TRACE_ROOT || process.cwd());
    const wt = require('node:worker_threads');
    const cp = require('node:child_process');
    const nativeWrite = fs.writeFileSync;
    const nativeExists = fs.existsSync;
    const deps = new Map();
    let dirty = typeof Module.registerHooks !== 'function' ? 'Node cannot observe modules' : null;
    const mark = (why) => { if (!dirty) dirty = why; };
    // macOS (12-18, the macOS CI of #845): the temp folder is /var/..., a link to /private/var/..., and module paths come
    // back real. The repository is recognised by either form; a file is keyed relative to the one it is under.
    const rootReal = testRootIdentity(root);
    if (!rootReal) mark('unobserved test root');
    const baseOf = (s) => (s === root || s.startsWith(root + path.sep) ? root
        : (rootReal && (s === rootReal || s.startsWith(rootReal + path.sep))) ? rootReal : null);
    const underRoot = (s) => baseOf(s) !== null;
    let checkOuterScope = false;
    let observing = false;
    const observed = (p, kind) => {
        if (observing) return;
        observing = true;
        try {
            const s = typeof p === 'string' ? p : p instanceof URL && p.protocol === 'file:' ? url.fileURLToPath(p) : null;
            const abs = s && path.resolve(s);
            const base = abs && baseOf(abs);
            if (!abs || !base || path.relative(base, abs).split(path.sep).some((v) => v === 'node_modules' || v === '.git')) {
                return mark('unobserved external, generated, or non-path input');
            }
            if (!rootReal || (base === root && root !== rootReal && testRootIdentity(root) !== rootReal)) return mark('test root changed');
            const rel = path.relative(base, abs) || '.';
            const id = `${kind}:${rel}`;
            const fp = fingerprint(rootReal, rel, kind);
            if (fp == null) return mark('unobserved file kind, metadata, or read error');
            if (deps.has(id) && deps.get(id)[2] !== fp) return mark('input changed during the test');
            deps.set(id, [rel, kind, fp]);
        } catch { mark('unobserved input path'); }
        finally { observing = false; }
    };
    const custom = require('node:util').promisify.custom;
    const wrap = (obj, names, before) => {
        for (const name of names) {
            const orig = obj[name];
            if (typeof orig !== 'function') continue;
            const traced = Object.assign(function traced(...args) {
                if (!observing) before(name, args);
                return orig.apply(this, args);
            }, orig);
            // Object.assign skips the non-enumerable symbols util.promisify reads (execFile, exec, setTimeout,
            // fs.exists: util.promisify.custom; fs.read, fs.write: the names of the values). Without them a traced
            // test's promisify(execFile) resolved with stdout alone, not { stdout, stderr } (MediaHub, 12-28).
            for (const key of Object.getOwnPropertySymbols(orig)) {
                if (Object.prototype.hasOwnProperty.call(traced, key)) continue;
                const d = Object.getOwnPropertyDescriptor(orig, key);
                if (key === custom && typeof d.value === 'function') {
                    const promised = d.value;
                    d.value = function tracedPromise(...args) {
                        if (!observing) before(name, args);
                        return promised.apply(this, args);
                    };
                }
                Object.defineProperty(traced, key, d);
            }
            obj[name] = traced;
        }
    };
    const readOnlyFlag = (flags) => flags === undefined || flags === 'r' || flags === 'rs' || flags === fs.constants.O_RDONLY;
    function readOnlyOptions(options) {
        if (options === undefined) return true;
        if (typeof options === 'string') return Buffer.isEncoding(options);
        if (!options || Object.getPrototypeOf(options) !== Object.prototype) return false;
        const fields = Object.getOwnPropertyDescriptors(options);
        if (Reflect.ownKeys(fields).some((k) => (k !== 'encoding' && k !== 'flag') || !Object.hasOwn(fields[k], 'value'))) return false;
        const encoding = fields.encoding?.value;
        return readOnlyFlag(fields.flag?.value) && (encoding == null || (typeof encoding === 'string' && Buffer.isEncoding(encoding)));
    }
    wrap(fs, ['openSync'], (_name, [file, flags]) => {
        if (readOnlyFlag(flags)) observed(file, 'file');
        else mark('fs.openSync with unobserved flags');
    });
    wrap(fs, ['readFileSync'], (_name, [file, options]) => {
        // Node's buffered read can open via an internal binding rather than fs.openSync.
        // A writable flag depends on permission state a content-only fingerprint cannot prove.
        let readOnly = false;
        try { readOnly = readOnlyOptions(options); } catch { /* unobserved options */ }
        if (readOnly) observed(file, 'file');
        else mark('fs.readFileSync with unobserved options');
    });
    wrap(fs, ['existsSync', 'realpathSync'], (_name, [file]) => observed(file, 'exists'));
    wrap(fs.realpathSync, ['native'], (_name, [file]) => observed(file, 'exists'));
    wrap(fs, ['readdirSync'], (name, [dir, mode]) => {
        if (mode && (typeof mode === 'string' ? mode !== 'utf8' : mode.recursive || mode.withFileTypes || (mode.encoding && mode.encoding !== 'utf8'))) {
            mark(`fs.${name} with unobserved options`);
        } else observed(dir, 'dir');
    });
    const mutable = ['appendFile', 'chmod', 'chown', 'copyFile', 'cp', 'fchmod', 'fchown', 'ftruncate', 'futimes',
        'lchmod', 'lchown', 'link', 'lutimes', 'mkdir', 'mkdtemp', 'mkdtempDisposable', 'rename', 'rm', 'rmdir', 'symlink',
        'truncate', 'unlink', 'utimes', 'write', 'writeFile', 'writev'];
    const unobserved = ['access', 'lstat', 'stat', 'statfs', 'readlink', 'glob', 'opendir', 'open', 'read', 'readv', ...mutable];
    wrap(fs, unobserved.flatMap((n) => n === 'open' ? [n] : [n, `${n}Sync`]).concat(['exists', 'watch', 'watchFile', 'createReadStream',
        'createWriteStream', 'readFile', 'readdir', 'realpath', 'readFileAsBlob']),
    (name) => mark(`fs.${name}`));
    wrap(fs.promises, [...unobserved, 'readFile', 'readdir', 'watch', 'realpath'], (name) => mark(`fs.promises.${name}`));
    Module.syncBuiltinESMExports();

    if (!dirty) {
        const candidates = (base) => [base, `${base}.js`, `${base}.json`, `${base}.node`, path.join(base, 'package.json'),
            path.join(base, 'index.js'), path.join(base, 'index.json'), path.join(base, 'index.node')];
        const builtins = new Set(['assert', 'assert/strict', 'buffer', 'events', 'fs', 'fs/promises', 'path', 'path/win32',
            'path/posix', 'querystring', 'string_decoder', 'url', 'util', 'util/types']);
        Module.registerHooks({
            resolve(spec, ctx, next) {
                let paths = null;
                if (typeof spec === 'string' && (spec.startsWith('./') || spec.startsWith('../') || path.isAbsolute(spec))
                    && ctx?.parentURL?.startsWith('file:')) {
                    paths = candidates(path.resolve(path.dirname(url.fileURLToPath(ctx.parentURL)), spec));
                }
                let resolved;
                try { resolved = next(spec, ctx); }
                catch (err) {
                    // A failed lookup can become resolvable via an existing package's
                    // metadata or search rules we do not fully observe.
                    mark('module resolution failed');
                    throw err;
                }
                if (resolved.url.startsWith('node:')) {
                    if (!builtins.has(resolved.url.slice(5))) mark('unsupported Node module');
                } else if (paths && resolved.url.startsWith('file:')) {
                    const got = url.fileURLToPath(resolved.url);
                    if (!paths.includes(got) || (got !== paths[0] && nativeExists(path.join(paths[0], 'package.json')))) {
                        mark('module resolved via unsupported package entry');
                    }
                    for (const p of paths) { if (p === got) break; observed(p, 'exists'); }
                } else if (ctx?.parentURL || !resolved.url.startsWith('file:')) {
                    mark('unsupported module resolution');
                }
                return resolved;
            },
            load(u, ctx, next) {
                if (u.startsWith('file:')) {
                    const abs = url.fileURLToPath(u);
                    observed(abs, 'file');
                    if (abs.endsWith('.node')) mark('native addon');
                    for (let dir = path.dirname(abs); underRoot(dir); dir = path.dirname(dir)) {
                        const pkg = path.join(dir, 'package.json');
                        observed(pkg, 'exists');
                        if (fs.existsSync(pkg)) { observed(pkg, 'pkg'); break; }
                        if (dir === root || dir === rootReal) {
                            // Node may resolve a package boundary above either spelling. If none exists, a
                            // cached pass must still prove it has not appeared by the next lookup.
                            if (!checkOuterScope && hasOuterPackageScope(root, rootReal)) mark('package scope outside test root');
                            checkOuterScope = true;
                            break;
                        }
                    }
                }
                return next(u, ctx);
            },
        });
    }

    // Direct and indirect child processes, including read-only Git and browsers,
    // observe inputs this process cannot know about.
    wrap(cp, ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'],
        (name) => mark(`child_process.${name}`));
    const Worker = wt.Worker;
    wt.Worker = class TracedWorker extends Worker {
        constructor(...args) { mark('worker_threads'); super(...args); }
    };
    wrap(globalThis, ['fetch', 'setTimeout', 'setInterval', 'setImmediate'], (name) => mark(`global.${name}`));
    wrap(Math, ['random'], () => mark('Math.random'));
    wrap(Date, ['now'], () => mark('Date.now'));
    // Date() always ignores its arguments and reads now. Construction reads now
    // only with no arguments; even new Date(undefined) is fixed (an invalid date).
    const nativeDate = Date;
    const tracedDate = new Proxy(nativeDate, {
        apply(target, receiver, args) {
            if (!observing) mark('Date() reads the clock');
            return Reflect.apply(target, receiver, args);
        },
        construct(target, args, newTarget) {
            if (!observing && args.length === 0) mark('new Date() reads the clock');
            return Reflect.construct(target, args, newTarget);
        },
    });
    // Keep the native prototype/statics and cover date.constructor() and subclass super().
    globalThis.Date = tracedDate;
    Object.defineProperty(nativeDate.prototype, 'constructor', { value: tracedDate });

    // Both format and formatToParts use now when their first argument is undefined.
    // format is a getter for a stable bound function, including when later detached.
    const dateTimeFormat = Intl.DateTimeFormat.prototype;
    const nativeGetFormat = Object.getOwnPropertyDescriptor(dateTimeFormat, 'format').get;
    const boundFormats = new WeakMap();
    const traceImplicitNow = (fn, reason) => new Proxy(fn, {
        apply(target, receiver, args) {
            if (!observing && args[0] === undefined) mark(reason);
            return Reflect.apply(target, receiver, args);
        },
    });
    Object.defineProperty(dateTimeFormat, 'format', {
        get() {
            const fn = Reflect.apply(nativeGetFormat, this, []);
            let traced = boundFormats.get(fn);
            if (!traced) {
                traced = traceImplicitNow(fn, 'Intl.DateTimeFormat.format reads the clock');
                boundFormats.set(fn, traced);
            }
            return traced;
        },
    });
    Object.defineProperty(dateTimeFormat, 'formatToParts', {
        value: traceImplicitNow(dateTimeFormat.formatToParts, 'Intl.DateTimeFormat.formatToParts reads the clock'),
    });
    wrap(process, ['chdir', 'uptime', 'hrtime', 'dlopen'], (name) => mark(`process.${name}`));
    wrap(process.hrtime, ['bigint'], () => mark('process.hrtime.bigint'));
    Module.syncBuiltinESMExports();

    process.on('exit', () => {
        try {
            if (testRootIdentity(root) !== rootReal) mark('test root changed');
            nativeWrite(out, JSON.stringify({ rootReal, checkOuterScope, dirty, files: [...deps.values()] }));
        } catch { /* absent trace cannot be reused */ }
    });
}
