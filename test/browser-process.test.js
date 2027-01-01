'use strict';

const assert = require('node:assert/strict');
const { fork, spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { start } = require('../browser-process');

const { alive, waitUntil } = require('./fixtures/browser-process-checks');
const fixture = path.join(__dirname, 'fixtures', 'owned-browser-process.js');
// What each case waits for is a process: started, or gone with its profile. It is polled for, so the ceiling is wide (a
// busy machine starts and reaps processes late); a case that passes is as fast as before.
const LIMIT = 30000;

if (process.argv[2] === '--owner') {
    process.once('disconnect', () => process.exit(1));
    (async () => {
        const owned = await start(process.execPath, [fixture], process.argv[3]);
        const child = await waitUntil(() => {
            const marker = path.join(owned.profile, 'descendant');
            if (!fs.existsSync(marker)) return null;
            const id = Number(fs.readFileSync(marker, 'utf8'));
            return Number.isSafeInteger(id) && id > 0 && alive(id) ? id : null;
        }, 'stand-in descendant did not start', performance.now() + LIMIT);
        process.once('message', async (kind) => {
            if (kind === 'exit') process.exit(0);
            if (kind === 'closed') { await Promise.all([owned.close(), owned.close()]); process.exit(0); }
            if (kind === 'uncaught') setImmediate(() => { throw new Error('synthetic owner failure'); });
        });
        process.send({ pid: owned.pid, profile: owned.profile, child });
    })().catch((error) => { console.error(error); process.exit(1); });
} else {
    test('a browser spawn failure also removes the owned profile', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-owned-unit-'));
        try {
            await assert.rejects(start(path.join(root, 'nonexistent-chrome'), [], root), /ENOENT/);
            assert.deepEqual(fs.readdirSync(root), []);
        } finally { fs.rmSync(root, { recursive: true, force: true }); }
    });

    // A failed cleanup says what was left, not a bare "(1)" (the macOS leg, 12-29). Its folder made read-only: the
    // profile inside cannot be unlinked. Root ignores the mode, so the case needs an ordinary user.
    if (process.platform !== 'win32' && process.getuid && process.getuid() !== 0) {
        test('a profile the keeper cannot remove is named in the error', { timeout: LIMIT * 2 }, async () => {
            const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-owned-unit-'));
            try {
                const owned = await start(process.execPath, [fixture], root);
                fs.chmodSync(root, 0o555);
                await assert.rejects(owned.close(), /Chrome watchdog cleanup failed \(3: its profile not removed\)/);
            } finally {
                fs.chmodSync(root, 0o755);
                fs.rmSync(root, { recursive: true, force: true });
            }
        });
    }

    // An exited process not yet reaped answers kill(0). On Linux alive() reads /proc; on macOS (no /proc) it asks ps, or
    // a descendant launchd has not reaped yet reads as live Chrome (12-30 review). A real zombie: `true` exits under a
    // parent that never waits for it.
    if (process.platform !== 'win32') {
        test('a zombie is not counted as alive on darwin', { timeout: LIMIT * 2 }, async () => {
            const holder = spawn('sh', ['-c', 'true & echo $!; exec tail -f /dev/null'], { stdio: ['ignore', 'pipe', 'ignore'] });
            const platform = Object.getOwnPropertyDescriptor(process, 'platform');
            try {
                const [line] = await once(holder.stdout, 'data');
                const zombie = Number(String(line).trim());
                const stat = () => spawnSync('ps', ['-o', 'stat=', '-p', String(zombie)], { encoding: 'utf8' }).stdout || '';
                await waitUntil(() => /^\s*Z/.test(stat()), 'the child did not become a zombie', performance.now() + LIMIT);
                Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
                assert.equal(alive(zombie), false, 'a zombie cannot run or keep a profile open');
                assert.equal(alive(holder.pid), true, 'its live parent still counts');
            } finally {
                Object.defineProperty(process, 'platform', platform);
                holder.kill('SIGKILL');
            }
        });
    }

    // macOS answers a group kill with EPERM once Chrome's helpers have all exited but are not reaped (12-30: 14 files of the
    // macOS leg ended on "(1)" after their own checks passed). There it means nothing is left; anywhere else it stays a failure.
    if (process.platform !== 'win32') {
        for (const [platform, expected] of [['darwin', 0], ['linux', 1]]) {
            test(`a group kill answered with EPERM on ${platform} exits ${expected}`, { timeout: LIMIT * 2 }, async () => {
                const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-owned-unit-'));
                const keeper = fork(path.join(__dirname, '..', 'browser-process.js'), [], {
                    execArgv: ['--require', path.join(__dirname, 'fixtures', 'killpg-eperm.js')],
                    env: { ...process.env, OV_KILLPG_PLATFORM: platform }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
                });
                const exited = once(keeper, 'exit');
                try {
                    keeper.send({ exe: process.execPath, args: [fixture], tmpDir: root });
                    const [started] = await once(keeper, 'message');
                    const child = await waitUntil(() => {
                        try { return Number(fs.readFileSync(path.join(started.profile, 'descendant'), 'utf8')) || null; } catch { return null; }
                    }, 'stand-in descendant did not start', performance.now() + LIMIT);
                    const deadline = performance.now() + LIMIT;
                    keeper.disconnect();
                    const [code] = await exited;
                    assert.equal(code, expected);
                    // SIGKILL is sent, not waited for: the descendant may take a moment to die and be reaped (12-30 review).
                    await waitUntil(() => !alive(started.pid) && !alive(child) && !fs.existsSync(started.profile),
                        `the stand-in, its descendant or the profile survived after ${LIMIT / 1000} seconds`, deadline);
                } finally {
                    if (keeper.exitCode == null && keeper.signalCode == null) keeper.kill('SIGKILL');
                    await exited.catch(() => {});
                    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 40 });
                }
            });
        }
    }

    const kinds = ['closed', 'exit', 'uncaught', 'SIGTERM', 'SIGINT', 'SIGKILL'];
    for (const kind of process.platform === 'win32' ? kinds.filter((k) => k !== 'SIGINT') : kinds) {
        test(`keeper removes the owned process tree and profile after ${kind}`, { timeout: LIMIT * 2 }, async () => {
            const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-owned-unit-'));
            const owner = fork(__filename, ['--owner', root], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
            const exited = once(owner, 'exit');
            try {
                const p = await Promise.race([
                    once(owner, 'message').then(([value]) => value),
                    exited.then(([code]) => { throw new Error(`owner left before readiness: ${code}`); }),
                ]);
                assert.ok(alive(p.pid) && alive(p.child) && fs.existsSync(p.profile), 'both owned processes and the profile existed');
                const deadline = performance.now() + LIMIT;
                if (kind.startsWith('SIG')) assert.ok(owner.kill(kind));
                else owner.send(kind);
                const [code, signal] = await exited;
                if (kind === 'uncaught') assert.notEqual(code, 0, 'the keeper does not suppress the failing owner');
                if (kind === 'closed' || kind === 'exit') assert.equal(code, 0);
                if (process.platform !== 'win32' && kind.startsWith('SIG')) assert.equal(signal, kind);
                await waitUntil(() => !alive(p.pid) && !alive(p.child) && !fs.existsSync(p.profile),
                    `owned processes or profile survived after ${LIMIT / 1000} seconds`, deadline);
            } finally {
                if (owner.exitCode == null && owner.signalCode == null) owner.kill('SIGKILL');
                await exited.catch(() => {});
                fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 40 });
            }
        });
    }
}
