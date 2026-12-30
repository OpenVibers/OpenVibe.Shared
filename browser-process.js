'use strict';

// The launcher owns a separate, detached keeper. The IPC channel is its parent-liveness pipe:
// a fatal error, signal, test timeout or even SIGKILL in the caller closes the writer in the OS.
const { execFile, fork, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function waitFor(promise, ms) {
    let timer;
    try { await Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]); }
    finally { clearTimeout(timer); }
}
const WINDOWS = process.platform === 'win32';
// The keeper's exit says what was left (12-29: the macOS leg ended 13 to 17 files a run on a bare "(1)").
const LEFT = { 1: 'Chrome could not be signalled', 2: 'Chrome still running', 3: 'its profile not removed' };

async function start(exe, args, tmpDir) {
    const keeper = fork(__filename, [], {
        detached: true, windowsHide: true, execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let stopped = false, closing;
    const done = new Promise((resolve) => {
        const finish = (result) => { stopped = true; resolve(result); };
        keeper.once('error', (error) => finish({ error }));
        keeper.once('exit', (code, signal) => finish({ code, signal }));
    });
    function close() {
        if (!closing) {
            // Wait for the keeper to actually reap its browser and remove the profile.
            keeper.ref();
            if (keeper.connected) keeper.disconnect();
            closing = done.then(({ code, signal, error }) => {
                if (error || code || signal) throw error || new Error(`Chrome watchdog cleanup failed (${signal || code}${LEFT[code] ? ': ' + LEFT[code] : ''})`);
            });
        }
        return closing;
    }
    let timer;
    try {
        const started = await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Chrome watchdog did not start')), 15_000);
            keeper.once('message', (message) => {
                if (message.error) reject(new Error(message.error)); else resolve(message);
            });
            done.then(({ error }) => reject(error || new Error('Chrome watchdog exited before launch')));
            keeper.send({ exe, args, tmpDir }, (error) => { if (error) reject(error); });
        });
        // A forgotten build helper must not keep the caller alive just to keep its browser alive.
        keeper.unref();
        keeper.channel?.unref();
        return { ...started, close, get exited() { return stopped; } };
    } catch (error) {
        await close().catch(() => {});
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

function killGroup(browser, signal) {
    if (!browser?.pid) return;
    try { process.kill(-browser.pid, signal); } catch (error) {
        if (error.code === 'ESRCH') return;
        // macOS leaves zombies out of killpg and answers EPERM, not ESRCH, when nobody else is left: Chrome's helpers have
        // all exited and wait for launchd to reap them. Nothing in the group can run any more (12-30: the macOS leg ended
        // 14 files on that "(1)", each after its own checks had passed).
        if (error.code === 'EPERM' && process.platform === 'darwin') return;
        throw error;
    }
}

function killWindowsTree(browser) {
    // Only a PID we spawned below, never an image name or another profile.
    if (!browser?.pid || browser.exitCode != null || browser.signalCode != null) return Promise.resolve();
    const system = process.env.SystemRoot || process.env.WINDIR;
    const taskkill = system ? path.join(system, 'System32', 'taskkill.exe') : 'taskkill.exe';
    return new Promise((resolve) => {
        execFile(taskkill, ['/PID', String(browser.pid), '/T', '/F'], { windowsHide: true, timeout: 1400 }, (error) => {
            if (error && browser.exitCode == null && browser.signalCode == null) {
                try { browser.kill('SIGKILL'); } catch { /* it may already be gone */ }
            }
            resolve();
        });
    });
}

function keep() {
    if (!process.send) return;
    let browser, profile, exited, stopping;
    const send = (message) => {
        if (process.connected) process.send(message, (error) => { if (error) stop(); });
    };

    function stop() {
        if (stopping) return;
        stopping = true;
        void (async () => {
            try {
                if (browser?.pid) {
                    if (WINDOWS) await killWindowsTree(browser);
                    else {
                        // Give the browser a chance to collect children, then kill any remaining
                        // members of the detached process group even if the root already exited.
                        if (browser.exitCode == null && browser.signalCode == null) {
                            browser.kill('SIGTERM');
                            await waitFor(exited, 350);
                        }
                        killGroup(browser, 'SIGKILL');
                    }
                    await waitFor(exited, 1000);
                    if (browser.exitCode == null && browser.signalCode == null) process.exitCode = 2;
                }
            } catch {
                process.exitCode = 1;
            } finally {
                if (profile) {
                    try { await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 90 }); }
                    catch { process.exitCode ||= 3; }
                }
                if (process.connected) process.disconnect();
            }
        })();
    }

    process.once('disconnect', stop);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('message', ({ exe, args, tmpDir }) => {
        if (stopping || !process.connected) return;
        try {
            // Create the profile in the keeper, not its caller: there is no parent-death
            // window between making a directory and starting the process that can remove it.
            profile = fs.mkdtempSync(path.join(path.resolve(tmpDir || os.tmpdir()), 'ov-harness-'));
            browser = spawn(exe, [...args, '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], {
                stdio: 'ignore', detached: !WINDOWS, windowsHide: true,
            });
            exited = new Promise((resolve) => {
                browser.once('exit', resolve);
                browser.once('error', (error) => { send({ error: error.message }); resolve(); });
            });
            browser.once('spawn', () => send({ pid: browser.pid, profile }));
            exited.then(stop);
        } catch (error) {
            send({ error: error.message });
            stop();
        }
    });
}

if (require.main === module) keep();
module.exports = { start };
