'use strict';
// The scripts every repository's CI fetches from this repository and runs without the files beside them: piped
// (`curl …/scripts/<file> | node -`) or saved alone to $RUNNER_TEMP. None may require a file beside it, because there
// is no "beside" (4.288.0's pin-drift.js and docs-status.js required ./pins and every CI that ran them failed,
// 2026-11-16/17). The list is read from the workflows, so a new fetched script cannot be left out. Each one is run
// through stdin from another directory against a fixture, and each inline pin reader reads pins as openvibe-shared/pins
// does, on real specs. The last line says which ran to a verdict and which could only load.
//   node test/piped-scripts.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const pins = require('../scripts/pins');

const root = path.join(__dirname, '..');
const scriptSrc = (file) => fs.readFileSync(path.join(root, 'scripts', file), 'utf8');

// Every script a workflow fetches from OpenVibe.Shared (main, a ref input or the workflow's own commit).
const wfDir = path.join(root, '.github', 'workflows');
const fetched = new Set();
for (const wf of fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f))) {
    for (const m of fs.readFileSync(path.join(wfDir, wf), 'utf8').matchAll(/OpenVibe\.Shared\}?\/[^/\s"']+\/scripts\/([\w.-]+\.js)/g)) fetched.add(m[1]);
}

// Static: self-contained, and an inline pin reader is openvibe-shared/pins'.
assert.ok(fetched.has('pin-drift.js'), 'the workflows are read');
for (const file of fetched) {
    assert.ok(fs.existsSync(path.join(root, 'scripts', file)), `a workflow fetches scripts/${file} from Shared, and it is here`);
    const src = scriptSrc(file);
    const local = [...src.matchAll(/require\((['"])(\.{1,2}\/[^'"]+)\1\)/g)].map((m) => m[2]);
    assert.deepStrictEqual(local, [], `${file} requires nothing beside it (${local.join(', ')})`);
    const re = /const PIN_RE = (\/.*\/i);/.exec(src);
    if (/function parsePin\b/.test(src)) assert.ok(re, `${file} reads pins inline, so it names its PIN_RE for this check`);
    if (re) assert.strictEqual(re[1], String(pins.PIN), `${file} reads pins as openvibe-shared/pins does`);
}
// The same answers as openvibe-shared/pins on real specs: both forms, any case, a library under another's name.
{
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'piped-pins-'));
    const specs = [];
    for (const repo of [...Object.values(pins.LIBRARIES), 'OpenVibe.Unknown']) {
        for (const v of ['1.2.3', '1.2']) {
            specs.push(`https://codeload.github.com/OpenVibers/${repo}/tar.gz/refs/tags/v${v}`, `https://git.openvibe.codes/api/v1/repos/openvibers/${repo.toLowerCase()}/archive/v${v}.tar.gz`);
        }
        specs.push(`  https://CODELOAD.github.com/openvibers/${repo.toUpperCase()}/tar.gz/refs/tags/v2.0.0 `, `git+https://github.com/OpenVibers/${repo}.git#v1.0.0`, `^1.0.0`);
    }
    const docs = require('../scripts/docs-status');
    const drift = require('../scripts/pin-drift');
    for (const name of Object.keys(pins.LIBRARIES)) {
        for (const spec of specs) {
            const pkg = { dependencies: { [name]: spec } };
            const want = pins.pinsOf(pkg)[name] || null;
            assert.strictEqual(docs.pinsIn(pkg)[name] || null, want, `docs-status reads ${name}: ${spec}`);
            const file = path.join(tmp, 'package.json');
            fs.writeFileSync(file, JSON.stringify(pkg));
            const got = drift.pinsIn(file).find((p) => p.name === name);
            assert.strictEqual(got ? got.pin.join('.') : null, want, `pin-drift reads ${name}: ${spec}`);
        }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
}

// Execution: stdin is the script, the working directory is an empty one elsewhere, the repository is an argument.
const temps = [];
const tempDir = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `piped-${tag}-`)); temps.push(d); return d; };
const fixture = (files) => {
    const dir = tempDir('repo');
    for (const [rel, body] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), body);
    }
    return dir;
};
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + os.devNull, ...args], { cwd: dir, stdio: 'pipe' });
// The scripts word their findings for GitHub when GITHUB_ACTIONS is set, so a run says which reader it is for, and
// a test run in CI reads the same as one on a laptop.
const runEnv = (extra) => { const env = { ...process.env, ...extra }; for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k]; return env; };
const run = (file, args, cwd = tempDir('cwd'), env = { GITHUB_ACTIONS: undefined }) => {
    const r = spawnSync(process.execPath, ['-', ...args], { input: scriptSrc(file), cwd, encoding: 'utf8', timeout: 60000, env: runEnv(env) });
    return { code: r.status, out: String(r.stdout || '') + String(r.stderr || ''), stdout: String(r.stdout || '') };
};
const loaded = (file, r) => assert.doesNotMatch(r.out, /Cannot find module '\.|SyntaxError|ReferenceError/, `${file} loads piped (${r.out.slice(0, 300)})`);
const pinUrl = (v) => `https://codeload.github.com/OpenVibers/OpenVibe.Shared/tar.gz/refs/tags/v${v}`;
const ran = [];
const loadedOnly = [];

const RUNS = {
    // Offline (the forge's test sandbox, OV_SANDBOX_OFFLINE=1) it loads and then cannot read GitHub's tags.
    'pin-drift.js'() {
        const r = run('pin-drift.js', [root]);
        loaded('pin-drift.js', r);
        if (process.env.OV_SANDBOX_OFFLINE === '1' && r.code === 2) {
            assert.match(r.out, /pin-drift: could not read tags/);
            return false;
        }
        assert.match(r.out, /pin-drift: \d+ pin\(s\)/, `pin-drift.js runs piped (${r.out.slice(0, 300)})`);
        return true;
    },
    'docs-status.js'() {
        const r = run('docs-status.js', [root, '--check']);
        loaded('docs-status.js', r);
        assert.match(r.out, /^docs-status: (docs are current|\d+ drifted)$/m, `docs-status.js reaches its verdict piped (${r.out.slice(0, 300)})`);
        return true;
    },
    // CI installs its parsers first; here they may be absent, and then it must still load and say what to install.
    'floating-promises.js'() {
        const repo = fixture({ 'server/a.js': 'async function save() {}\nfunction h() {\n  save();\n}\nmodule.exports = { h };\n' });
        let parsers = true;
        try { require.resolve('acorn'); require.resolve('acorn-walk'); } catch { parsers = false; }
        if (!parsers) {
            const r = run('floating-promises.js', [repo]);
            loaded('floating-promises.js', r);
            assert.strictEqual(r.code, 2, r.out);
            assert.match(r.out, /floating-promises: cannot load acorn/);
            assert.doesNotMatch(r.out, /must be a file URL|absolute path/, `piped, each place it looks is a real one (${r.out.slice(0, 400)})`);
            return false;
        }
        const cwd = tempDir('cwd');
        fs.symlinkSync(path.join(root, 'node_modules'), path.join(cwd, 'node_modules'), 'junction');
        const r = run('floating-promises.js', [repo], cwd);
        assert.strictEqual(r.code, 1, `floating-promises.js finds the floating call piped (${r.out.slice(0, 300)})`);
        assert.match(r.out, /server[\\/]a\.js:3/);
        return true;
    },
    'browser-compat.js'() {
        const repo = fixture({ 'public/app.js': 'function f() { navigator.vibrate(5); }\nfunction g() { if (navigator.vibrate) navigator.vibrate(5); }\n' });
        const r = run('browser-compat.js', [repo, '--check']);
        loaded('browser-compat.js', r);
        assert.strictEqual(r.code, 1, `browser-compat.js --check fails on the bare call piped (${r.out.slice(0, 300)})`);
        assert.match(r.out, /public[\\/]app\.js:1: navigator\.vibrate/);
        assert.doesNotMatch(r.out, /app\.js:2/, 'the guarded call is not listed');
        // In GitHub Actions the same finding is an annotation on the file and line, and the guarded call is still left out.
        const gh = run('browser-compat.js', [repo, '--check'], tempDir('cwd'), { GITHUB_ACTIONS: 'true' });
        assert.strictEqual(gh.code, 1, `browser-compat.js --check fails on the bare call piped in Actions (${gh.out.slice(0, 300)})`);
        assert.match(gh.out, /^::warning file=public[\\/]app\.js,line=1,title=browser compat::navigator\.vibrate /m);
        assert.doesNotMatch(gh.out, /line=2/, 'the guarded call is not annotated');
        return true;
    },
    // Saved alone to $RUNNER_TEMP in CI; its own usage line pipes it. Silence here would read as "not pin-only".
    'pin-only.js'() {
        const repo = fixture({ 'package.json': `{\n  "name": "x",\n  "dependencies": {\n    "openvibe-shared": "${pinUrl('4.186.0')}"\n  }\n}\n` });
        git(repo, 'init', '-q');
        git(repo, 'add', 'package.json');
        git(repo, 'commit', '-q', '-m', 'one');
        fs.writeFileSync(path.join(repo, 'package.json'), fs.readFileSync(path.join(repo, 'package.json'), 'utf8').replace('4.186.0', '4.190.0'));
        git(repo, 'commit', '-q', '-am', 'pin');
        const bump = run('pin-only.js', ['--dir', repo, '--base', 'HEAD~1']);
        loaded('pin-only.js', bump);
        assert.strictEqual(bump.stdout.trim(), 'true', `pin-only.js answers piped (${bump.out.slice(0, 300)})`);
        fs.writeFileSync(path.join(repo, 'index.js'), 'module.exports = 1;\n');
        git(repo, 'add', 'index.js');
        git(repo, 'commit', '-q', '-m', 'code');
        assert.strictEqual(run('pin-only.js', ['--dir', repo, '--base', 'HEAD~1']).stdout.trim(), 'false', 'a code change is not pin-only');
        return true;
    },
    'repo-hygiene.js'() {
        const repo = fixture({ 'node_modules/left/index.js': 'module.exports = 1;\n', 'index.js': '' });
        git(repo, 'init', '-q');
        git(repo, 'add', '-f', '.');
        const r = run('repo-hygiene.js', [repo]);
        loaded('repo-hygiene.js', r);
        assert.strictEqual(r.code, 1, `repo-hygiene.js fails on a tracked node_modules piped (${r.out.slice(0, 300)})`);
        assert.match(r.out, /error \[rule 1\]/);
        return true;
    },
};

try {
    assert.deepStrictEqual([...fetched].sort(), Object.keys(RUNS).sort(), 'every script a workflow fetches from Shared has a piped run here');
    for (const [file, check] of Object.entries(RUNS)) (check() ? ran : loadedOnly).push(file);
} finally {
    for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
}
console.log(`piped-scripts: ${fetched.size} fetched scripts require nothing beside them; ran piped to a verdict: ${ran.join(', ')}${loadedOnly.length ? `; loaded piped only (no parsers or network here): ${loadedOnly.join(', ')}` : ''}`);
