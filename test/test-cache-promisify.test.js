'use strict';

// With the test-result cache on, every test runs under test-trace.js, which wraps child_process, timers and fs.
// util.promisify must see the same functions it sees without the tracer: promisify(execFile) resolving with stdout
// alone, not { stdout, stderr }, failed MediaHub's video-openapi test on the test machines only (12-28).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../test-runner');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-cache-promisify-'));
const dir = path.join(root, 'test');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(root, 'input.txt'), 'abc');
const write = (name, body) => fs.writeFileSync(path.join(dir, `${name}.test.js`), body);
const go = (argv) => run({ dir, cwd: root, argv, timeoutMs: 10000, parallel: 2, log: () => {}, env: {
    OV_TEST_CACHE: '', OV_TEST_CACHE_DIR: path.join(root, '.cache'), NODE_OPTIONS: '',
} });

const head = `'use strict';
const assert = require('node:assert/strict');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
`;

(async () => {
    write('children', `${head}(async () => {
    const file = await promisify(cp.execFile)(process.execPath, ['-e', 'process.stdout.write("1")'], { encoding: 'utf8' });
    assert.deepEqual(file, { stdout: '1', stderr: '' });
    // exec goes through the platform's shell: cmd.exe's echo ends its line with \\r\\n, sh's with \\n.
    const shell = await promisify(cp.exec)('echo 2', { encoding: 'utf8' });
    assert.deepEqual(shell, { stdout: \`2\${require('node:os').EOL}\`, stderr: '' });
})().catch((e) => { console.error(e); process.exit(1); });
`);
    write('timers-fs', `${head}(async () => {
    assert.equal(await promisify(setTimeout)(1, 'later'), 'later');
    assert.equal(await promisify(setImmediate)('soon'), 'soon');
    assert.equal(await promisify(fs.exists)(path.join(__dirname, '..', 'input.txt')), true);
    const fd = fs.openSync(path.join(__dirname, '..', 'input.txt'), 'r');
    const read = await promisify(fs.read)(fd, Buffer.alloc(3), 0, 3, 0);
    fs.closeSync(fd);
    assert.equal(read.bytesRead, 3);
    assert.equal(read.buffer.toString(), 'abc');
})().catch((e) => { console.error(e); process.exit(1); });
`);

    for (const round of [1, 2]) {
        const { results } = await go(['children', 'timers-fs']);
        assert.equal(results.length, 2);
        for (const r of results) {
            assert.equal(r.state, 'pass', `${r.file} round ${round}: ${r.output}`);
            // The promisified forms still count as a child process / timer: such a file always runs again.
            assert.ok(!r.cached, `${r.file} round ${round} must not come from the cache`);
        }
    }
    fs.rmSync(root, { recursive: true, force: true });
    console.log('ok test-cache promisify');
})().catch((e) => { console.error(e); process.exit(1); });
