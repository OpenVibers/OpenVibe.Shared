'use strict';
// The thread behind files/safe.js: one file, one answer, then it ends.
const { parentPort, workerData } = require('worker_threads');
const files = require('./index');
const bytes = workerData.bytes ? Buffer.from(workerData.bytes.buffer || workerData.bytes, workerData.bytes.byteOffset || 0, workerData.bytes.byteLength) : Buffer.alloc(0);
parentPort.postMessage(files[workerData.job === 'cover' ? 'cover' : 'read'](bytes, workerData.opts));
