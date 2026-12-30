'use strict';
// Preloaded into a keeper (node --require): its process-group kill does its work, then answers as macOS does when the
// group's members have all exited and wait to be reaped: EPERM. OV_KILLPG_PLATFORM names the platform it reports.
Object.defineProperty(process, 'platform', { value: process.env.OV_KILLPG_PLATFORM, configurable: true });
const kill = process.kill.bind(process);
process.kill = (pid, signal) => {
    if (pid >= 0) return kill(pid, signal);
    try { kill(pid, signal); } catch { /* the stand-in group may already be gone */ }
    throw Object.assign(new Error('kill EPERM'), { code: 'EPERM', errno: -1, syscall: 'kill' });
};
