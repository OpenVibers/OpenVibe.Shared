'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path').posix;
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../scripts/pin-bump'), 'utf8');

// Run the real CLI entry point without touching any clone, caller directory, or external service.
function cli(args, { cloneFails, cleanupFails, allocationFails, list } = {}) {
    const operations = [];
    const output = [];
    const errors = [];
    const module = {};
    const process = { argv: ['node', 'pin-bump', 'openvibe-shared', 'v4.467.0', '--github', ...args] };
    let nextScratch = 0;
    const mocks = {
        path,
        os: { tmpdir: () => '/tmp/fixture', homedir: () => '/home/fixture' },
        fs: {
            mkdtempSync(prefix) {
                const dir = prefix + ++nextScratch;
                operations.push(['allocate', dir]);
                if (nextScratch === allocationFails) throw new Error('no space');
                return dir;
            },
            rmSync(dir, opts) {
                operations.push(['cleanup', dir, opts.recursive, opts.force]);
                if (dir === cleanupFails) throw new Error('busy');
            },
        },
        child_process: {
            execFileSync(cmd, args) {
                if (cmd === 'git' && args[0] === 'ls-remote') {
                    operations.push(['tags']);
                    return 'f'.repeat(40) + '\trefs/tags/v4.467.0';
                }
                if (cmd === 'gh' && args[0] === 'api') {
                    operations.push(['workflow']);
                    return 'd'.repeat(40);
                }
                if (cmd === 'gh' && args[0] === 'repo' && args[1] === 'list' && list) {
                    operations.push(['list']);
                    return JSON.stringify(list);
                }
                if (cmd === 'gh' && args[0] === 'repo' && args[1] === 'clone') {
                    operations.push(['clone', args[2], args[3]]);
                    if (args[2] === cloneFails) throw new Error('clone failed');
                    return '';
                }
                if (cmd === 'git' && args[2] === 'ls-files') return '';
                throw new Error(`unexpected subprocess: ${cmd} ${args.join(' ')}`);
            },
        },
    };
    const requireMock = Object.assign((name) => {
        assert.ok(Object.hasOwn(mocks, name), `unexpected import ${name}`);
        return mocks[name];
    }, { main: module });
    vm.runInNewContext(source, {
        require: requireMock, module, process,
        console: { log: (line) => output.push(line), error: (line) => errors.push(line) },
    });
    return { operations, output: output.join('\n'), errors: errors.join('\n'), exit: process.exitCode };
}

for (const args of [['--repos', 'OpenVibe.Live, Other/Example'], ['--repos', '..'],
    ['--repos', '   ,   '], ['--repos', '--apply'], ['--workdir', '--apply']]) {
    const run = cli(args);
    assert.deepEqual(run.operations, [], 'reject an invalid selection before repository or filesystem I/O');
    assert.match(run.errors, /invalid repository name|--repos requires|--workdir requires/);
    assert.equal(run.exit, 1);
}

{
    const run = cli([], { list: [{ name: 'OpenVibe.Live' }, { name: 'invalid name' }] });
    assert.deepEqual(run.operations, [['tags'], ['workflow'], ['list']], 'reject an invalid listed name before cloning');
    assert.match(run.errors, /invalid repository name/);
    assert.equal(run.exit, 1);
}

{
    const run = cli(['--repos', 'OpenVibe.Live,AFResume,OpenVibe-Git,.github', '--ship'], {
        cloneFails: 'OpenVibers/OpenVibe.Live',
        cleanupFails: '/tmp/fixture/pin-bump-2',
        allocationFails: 3,
    });
    assert.deepEqual(run.operations.slice(2), [
        ['allocate', '/tmp/fixture/pin-bump-1'],
        ['clone', 'OpenVibers/OpenVibe.Live', '/tmp/fixture/pin-bump-1/repo'],
        ['cleanup', '/tmp/fixture/pin-bump-1', true, true],
        ['allocate', '/tmp/fixture/pin-bump-2'],
        ['clone', 'OpenVibers/AFResume', '/tmp/fixture/pin-bump-2/repo'],
        ['cleanup', '/tmp/fixture/pin-bump-2', true, true],
        ['allocate', '/tmp/fixture/pin-bump-3'],
        ['allocate', '/tmp/fixture/pin-bump-4'],
        ['clone', 'OpenVibers/.github', '/tmp/fixture/pin-bump-4/repo'],
        ['cleanup', '/tmp/fixture/pin-bump-4', true, true],
    ], 'only owned allocations are removed, after both successful and failed clones and before the next repository');
    assert.match(run.output, /OpenVibe\.Live: FAILED clone failed/);
    assert.match(run.output, /AFResume: CLONE CLEANUP FAILED .*busy/);
    assert.match(run.output, /OpenVibe-Git: FAILED no space/);
    assert.match(run.output, /\.github: current/);
    assert.match(run.output, /ship plan \(dry run\)/);
    assert.equal(run.errors, '');
    assert.equal(run.exit, 1);
}

{
    const run = cli(['--repos', 'OpenVibe.Live,OpenVibe-Git', '--workdir', '/user/kept'], {
        cloneFails: 'OpenVibers/OpenVibe.Live',
    });
    assert.deepEqual(run.operations.slice(2), [
        ['clone', 'OpenVibers/OpenVibe.Live', '/user/kept/OpenVibe.Live'],
        ['clone', 'OpenVibers/OpenVibe-Git', '/user/kept/OpenVibe-Git'],
    ], 'no automatic allocation or cleanup for caller-owned paths, even after clone failure');
    assert.match(run.output, /OpenVibe-Git: current/);
    assert.equal(run.exit, 1);
}

{
    const run = cli(['--repos', 'OpenVibe.Live']);
    assert.match(run.output, /OpenVibe\.Live: current/);
    assert.match(run.operations.at(-1)[1], /pin-bump-1$/);
    assert.equal(run.exit, 0);
}

console.log('pin-bump CLI: name validation, independent scratch clones, cleanup failures and --workdir passed');
