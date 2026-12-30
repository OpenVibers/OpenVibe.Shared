'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function alive(pid) {
    try {
        // A minimal Linux PID 1 may not reap already-dead grandchildren. Zombies
        // cannot run or keep a profile open; do not mistake them for live Chrome.
        if (process.platform === 'linux' &&
            /\)\s+Z\s/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'))) return false;
        // macOS has no /proc, and an exited grandchild launchd has not reaped yet still answers kill(0) (12-30 review).
        if (process.platform === 'darwin' && /^\s*Z/.test(spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout || '')) return false;
        process.kill(pid, 0);
        return true;
    } catch (error) {
        if (error.code === 'ESRCH' || error.code === 'ENOENT') return false;
        throw error;
    }
}

async function waitUntil(read, description, deadline) {
    do {
        const value = read();
        if (value) return value;
        await pause(30);
    } while (performance.now() < deadline);
    throw new Error(description);
}

module.exports = { alive, waitUntil };
