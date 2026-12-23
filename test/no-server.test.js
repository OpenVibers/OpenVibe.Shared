'use strict';
// Plan card 73 (ID-06): proof that openvibe-shared runs without a server. test/fixtures/no-server.js loads every
// public export and runs the helpers' local recipes in a fresh process where listening, connecting, DNS, fetch and
// child processes all throw. It runs from an empty folder with a bare environment, and must exit on its own.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'no-server.js');

function sealed(...extra) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-no-server-'));
    try {
        // No OV_*, database or token variables reach the child: only PATH and a throwaway HOME.
        const run = spawnSync(process.execPath, [FIXTURE, ROOT, ...extra], {
            cwd: dir, env: { PATH: process.env.PATH || '', HOME: dir }, encoding: 'utf8', timeout: 30000,
        });
        assert.ok(!run.error, `the fixture exits on its own (nothing keeps it alive): ${run.error && run.error.message}`);
        assert.strictEqual(run.status, 0, `the fixture exits cleanly: ${run.stderr.slice(0, 400)}`);
        const line = run.stdout.trim().split('\n').pop();
        assert.ok(line && line.startsWith('{'), `the fixture reports once its event loop drains: ${run.stdout.slice(0, 400)}`);
        return { report: JSON.parse(line), left: fs.readdirSync(dir) };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// The package itself: no listen, connect, DNS, fetch or process; every server module loads; nothing written.
{
    const { report, left } = sealed();
    assert.deepStrictEqual(report.attempts, [], `nothing in the package reaches for a server: ${JSON.stringify(report.attempts)}`);
    assert.deepStrictEqual(report.failed, [], `every server module and recipe works offline: ${JSON.stringify(report.failed)}`);
    assert.ok(report.loaded > 100, `the public exports load (${report.loaded})`);
    assert.deepStrictEqual(left, [], 'loading the package writes nothing to the working folder');

    // Readiness with inert named checks: an unavailable required source is a 503 that names only that source, an
    // optional degraded one and a skipped one keep their own status, and the store recovering clears the outage.
    const { down, recovered } = report.recipes.ready;
    assert.deepStrictEqual(down, {
        code: 503, status: 'not_ready', failed: ['store'], degraded: ['cache'], skipped: ['mirror'],
        checked_at: '2026-01-01T00:00:00.000Z', store: 'fail',
    });
    assert.deepStrictEqual(recovered, {
        code: 200, status: 'degraded', failed: [], degraded: ['cache'], skipped: ['mirror'],
        checked_at: '2026-01-01T00:00:00.000Z', store: 'ok',
    });
    for (const name of ['metrics', 'robots', 'csp', 'glyph']) assert.strictEqual(report.recipes[name], true, `${name} recipe runs offline`);
}

// The trap is real: a module that listens, fetches or spawns is caught and named, and one that leaves a server open
// never reports at all.
{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-no-server-bad-'));
    try {
        const listens = path.join(dir, 'listens.js');
        fs.writeFileSync(listens, "require('net').createServer().listen(0);\n");
        const fetches = path.join(dir, 'fetches.js');
        fs.writeFileSync(fetches, "fetch('https://example.test/');\n");
        const spawns = path.join(dir, 'spawns.js');
        fs.writeFileSync(spawns, "require('child_process').spawn('true');\n");
        const { report } = sealed(listens, fetches, spawns);
        assert.deepStrictEqual(report.attempts, [
            { what: 'listen', module: 'listens.js' },
            { what: 'fetch', module: 'fetches.js' },
            { what: 'child_process spawn', module: 'spawns.js' },
        ]);
        assert.deepStrictEqual(report.failed.map((f) => f.module), ['listens.js', 'fetches.js', 'spawns.js']);

        const lingers = path.join(dir, 'lingers.js');
        fs.writeFileSync(lingers, 'setInterval(() => {}, 1000);\n');
        const run = spawnSync(process.execPath, [FIXTURE, ROOT, lingers], { cwd: dir, env: { PATH: process.env.PATH || '', HOME: dir }, encoding: 'utf8', timeout: 8000 });
        assert.ok(run.error && run.error.code === 'ETIMEDOUT', 'a module that keeps the process alive never lets it exit');
        assert.strictEqual(run.stdout.trim(), '', 'and the fixture never reports it as clean');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

console.log('no-server: the package loads and runs with no server, socket, DNS, fetch or process');
