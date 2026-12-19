'use strict';

const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const harness = require('../browser-harness');
const { alive, waitUntil } = require('./fixtures/browser-process-checks');

if (process.argv[2] === '--bystander') {
    process.once('disconnect', () => process.exit(0));
    setInterval(() => {}, 60_000);
} else if (process.argv[2] === '--owner') {
    process.once('disconnect', () => process.exit(1));
    (async () => {
        const chrome = await harness.launch({ tmpDir: process.argv[3] });
        const context = await chrome.newContext();
        await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId: context.id });
        const { processInfo } = await chrome.send('SystemInfo.getProcessInfo');
        process.send({ pid: chrome.pid, helperPids: processInfo.map((entry) => entry.id) });
    })().catch((error) => { console.error(error); process.exit(1); });
} else if (process.env.OV_SKIP_BROWSER === '1' || !harness.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1' && process.env.OV_SKIP_BROWSER !== '1') throw new Error('Chrome is required for orphan cleanup proof');
    console.log('browser-orphan-chrome: skipped (no Chrome)');
} else {
    test('hard-killing the harness reaps its real Chrome tree and only its temporary profile', { timeout: 25_000 }, async (t) => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-orphan-proof-'));
        const neighbor = fs.mkdtempSync(path.join(root, 'unrelated-profile-'));
        const bystander = fork(__filename, ['--bystander'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
        const bystanderExit = once(bystander, 'exit');
        const owner = fork(__filename, ['--owner', root], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true });
        const ownerExit = once(owner, 'exit');
        try {
            const { pid, helperPids } = await Promise.race([
                once(owner, 'message').then(([value]) => value),
                ownerExit.then(([code]) => { throw new Error(`harness exited before it owned Chrome: ${code}`); }),
            ]);
            const pids = [...new Set([pid, ...helperPids])].filter((id) => Number.isSafeInteger(id) && id > 1 && alive(id));
            assert.ok(pids.includes(pid) && pids.length > 1, 'real Chrome and at least one real helper started');
            const profiles = fs.readdirSync(root).filter((name) => name.startsWith('ov-harness-'));
            assert.equal(profiles.length, 1, 'the real browser had one owned temporary profile');
            const profile = path.join(root, profiles[0]);
            assert.ok(fs.existsSync(path.join(profile, 'DevToolsActivePort')), 'the owned profile started its real debugger');

            // SIGKILL runs no Node cleanup handlers in the owner. The detached keeper
            // must see the broken IPC channel and clean up without the owner.
            const since = performance.now(), deadline = since + 5000;
            assert.ok(owner.kill('SIGKILL'));
            const [code, signal] = await ownerExit;
            if (process.platform !== 'win32') assert.deepEqual([code, signal], [null, 'SIGKILL']);
            await waitUntil(() => !pids.some(alive) && !fs.existsSync(profile),
                'Chrome, a Chrome helper, or the owned profile survived five seconds', deadline);
            assert.ok(performance.now() <= deadline, 'cleanup completed within five seconds');
            assert.ok(alive(bystander.pid) && fs.existsSync(neighbor), 'unrelated process and profile were not touched');
            t.diagnostic(`real Chrome and ${pids.length - 1} helpers gone, profile removed in ${Math.round(performance.now() - since)} ms`);
        } finally {
            if (owner.exitCode == null && owner.signalCode == null) owner.kill('SIGKILL');
            if (bystander.exitCode == null && bystander.signalCode == null) bystander.kill('SIGKILL');
            await Promise.all([ownerExit.catch(() => {}), bystanderExit.catch(() => {})]);
            fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 });
        }
    });
}
