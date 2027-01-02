'use strict';
// openvibe-shared/files: read() and cover() in a worker thread with a hard stop. The reader's own clock is looked at
// between steps; this one ends a file whatever it is doing, so one file never holds up a service's other requests.
// At most two files are read at once in a process; the others wait their turn.
const path = require('path');
const { Worker } = require('worker_threads');

const MS = 8000, AT_ONCE = 2, MEMORY_MB = 512;
let running = 0;
const waiting = [];

function run(job, bytes, opts, ms) {
    return new Promise((resolve) => {
        const go = () => {
            running++;
            let worker, timer, done = false;
            const end = (answer) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                if (worker) worker.terminate().catch(() => {});
                running--;
                if (waiting.length) waiting.shift()();
                resolve(answer);
            };
            try {
                worker = new Worker(path.join(__dirname, 'safe-worker.js'), { workerData: { job, bytes, opts }, env: {}, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB } });
                worker.once('message', end);
                worker.once('error', () => end(null));
                worker.once('exit', () => end(null));
                timer = setTimeout(() => end('late'), ms);
            } catch { end(null); }
        };
        if (running < AT_ONCE) go(); else waiting.push(go);
    });
}
const clean = (opts) => { const o = opts && typeof opts === 'object' ? opts : {}; return { name: o.name, mime: o.mime, limits: o.limits, id: o.id, what: o.what }; };
const limit = (opts) => { const n = Number(opts && opts.stopAfterMs); return n > 0 && n < MS ? n : MS; };
const buffer = (b) => (typeof b === 'string' ? Buffer.from(b, 'utf8') : b instanceof ArrayBuffer ? new Uint8Array(b) : b);

/** read() with a hard stop ({ stopAfterMs } at most 8 s). Always answers with a model. */
async function readSafe(bytes, opts) {
    const b = buffer(bytes), o = clean(opts);
    const got = await run('read', b, o, limit(opts));
    if (got && got !== 'late') return got;
    const empty = require('./index').read(new Uint8Array(0), o);
    const n = b && b.length ? b.length : 0;
    return { ...empty, kind: 'binary', code: undefined, bytes: n, facts: [{ label: 'Size', value: require('./util').size(n) }],
        problem: got === 'late' ? 'This file took too long to read. It can still be downloaded.' : 'This file could not be read. It can still be downloaded.' };
}
/** cover() with a hard stop: { bytes, covered, problem }; bytes is null when it did not finish, never half covered. */
async function coverSafe(bytes, opts) {
    const got = await run('cover', buffer(bytes), clean(opts), limit(opts));
    if (!got || got === 'late') return { bytes: null, covered: [], problem: 'A covered copy could not be made of this file.' };
    return { ...got, bytes: got.bytes ? Buffer.from(got.bytes) : null };
}
module.exports = { readSafe, coverSafe };
