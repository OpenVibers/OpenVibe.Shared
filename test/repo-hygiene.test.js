'use strict';
// scripts/repo-hygiene.js (Task SC): each of the four rules on its own throwaway repository fixture, plus the
// selector allowlist. Proves the exit code (reports alone do not fail), the file:line messages and each rule's fix.
const assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'repo-hygiene.js');
const tmp = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-hygiene-')); tmp.push(d); return d; };
const write = (dir, rel, body) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
function initRepo() {
    const dir = mk();
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'config', 'user.email', 'test@example.com');
    git(dir, 'config', 'user.name', 'Test');
    return dir;
}
function run(dir, args = [], env = {}) {
    const r = spawnSync(process.execPath, [SCRIPT, dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
    return { status: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}

try {
    // Rule 1: a tracked node_modules file and a tracked absolute symlink (created in the index, works on every OS).
    {
        const repo = initRepo();
        write(repo, 'README.md', '# fixture\n');
        write(repo, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
        const target = '/home/test/.somewhere/node_modules';
        const blob = execFileSync('git', ['-C', repo, 'hash-object', '-w', '--stdin'], { input: target, encoding: 'utf8' }).trim();
        git(repo, 'update-index', '--add', '--cacheinfo', `120000,${blob},abs-link`);
        const unc = '\\\\server\\share\\file';
        const uncBlob = execFileSync('git', ['-C', repo, 'hash-object', '-w', '--stdin'], { input: unc, encoding: 'utf8' }).trim();
        git(repo, 'update-index', '--add', '--cacheinfo', `120000,${uncBlob},unc-link`);
        git(repo, 'add', '-f', 'README.md', 'node_modules/pkg/index.js');
        git(repo, 'commit', '-q', '-m', 'bad dependencies');
        const r = run(repo);
        assert.strictEqual(r.status, 1, r.out);
        assert.match(r.out, /node_modules\/pkg\/index\.js:1: error \[rule 1\].*node_modules.*fix:.*untrack/i, r.out);
        assert.match(r.out, /abs-link:1: error \[rule 1\].*absolute symlink.*fix:.*relative/i, r.out);
        assert.match(r.out, /unc-link:1: error \[rule 1\].*absolute symlink.*\\server\\share\\.*fix:.*relative/i, r.out);
    }

    // Rule 2: a migration at/below main's highest and a number another open pull request adds (current PR skipped).
    {
        const repo = initRepo();
        write(repo, 'migrations/0001_first.sql', 'CREATE TABLE first (id bigint);\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'main migration');
        write(repo, 'migrations/0001_late.sql', 'CREATE TABLE late (id bigint);\n');
        write(repo, 'migrations/0002_mine.sql', 'CREATE TABLE mine (id bigint);\n');
        write(repo, 'migrations/0003_good.sql', 'CREATE TABLE good (id bigint);\n');
        write(repo, 'migrations/0004_a.sql', 'CREATE TABLE dup_a (id bigint);\n');
        write(repo, 'migrations/0004_b.sql', 'CREATE TABLE dup_b (id bigint);\n');
        const open = path.join(repo, 'open-prs.json');
        fs.writeFileSync(open, JSON.stringify([
            { number: 12, files: [{ filename: 'migrations/0002_mine.sql', status: 'added' }] },
            { number: 55, files: [{ filename: 'migrations/0002_other.sql', status: 'added' }] },
            { number: 56, files: [{ filename: 'migrations/0004_removed.sql', status: 'removed' }] },
            { number: 57, files: [{ filename: 'migrations/0003_good.sql', status: 'added' }] },
        ]));
        const r = run(repo, ['--base', 'main', '--open-prs-json', open, '--pr', '12']);
        assert.strictEqual(r.status, 1, r.out);
        assert.match(r.out, /migrations\/0001_late\.sql:1: error \[rule 2\].*not above main's highest migration \(0001\).*fix:.*renumber/i, r.out);
        assert.match(r.out, /migrations\/0002_mine\.sql:1: error \[rule 2\].*also added by open pull request #55.*migrations\/0002_other\.sql.*fix:.*renumber/i, r.out);
        assert.match(r.out, /migrations\/0003_good\.sql:1: error \[rule 2\].*open pull request #57/i, r.out);
        assert.doesNotMatch(r.out, /#12\b/, 'the current pull request does not conflict with itself');
        assert.doesNotMatch(r.out, /0004_removed/, 'a removed file is not an added migration');
        assert.match(r.out, /migrations\/0004_a\.sql:1: error \[rule 2\].*more than one migration.*0004_b\.sql.*fix:.*unique number/i, r.out);
        assert.match(r.out, /migrations\/0004_b\.sql:1: error \[rule 2\].*more than one migration.*0004_a\.sql/i, r.out);
    }

    // Rule 2 (no additions): a repository with only main's migrations never asks GitHub about open PRs.
    {
        const repo = initRepo();
        write(repo, 'migrations/0001_first.sql', 'CREATE TABLE first (id bigint);\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'main migration');
        const r = run(repo, [], { GITHUB_REPOSITORY: 'OpenVibers/FixtureNoSuchRepo', GITHUB_TOKEN: 'not-a-token' });
        assert.strictEqual(r.status, 0, r.out);
        assert.doesNotMatch(r.out, /open pull request/i);
    }

    // Rule 3: unused selectors are reported only, existing baseline debt is ignored, the allowlist silences a
    // dynamic class and a #id (comments are "# "), and JS/markup count as uses.
    {
        const repo = initRepo();
        write(repo, 'public/css/site.css', '.used-class { color: var(--text-primary); }\n.old-unused { color: var(--text-primary); }\n.removed-use { color: var(--text-primary); }\n.legacy-allowed { color: var(--text-primary); }\n');
        write(repo, 'public/index.html', '<div class="used-class removed-use"></div>\n');
        write(repo, 'repo-hygiene-allowlist.txt', '.legacy-allowed\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'base styles');
        write(repo, 'public/css/site.css', [
            '.used-class { color: var(--text-primary); }',
            '.old-unused { color: var(--text-primary); }',
            '.removed-use { color: var(--text-primary); }',
            '.unused-selector .inner { padding: 4px; }',
            '#gone-id { margin: 0; }',
            '#js-only { margin: 0; }',
            '.allowed-dynamic { display: none; }',
            '.allowed-file { display: none; }',
            '#allowed-id { display: none; }',
            '.legacy-allowed { display: none; }',
            '',
        ].join('\n'));
        write(repo, 'public/index.html', '<div class="used-class"></div>\n');
        write(repo, 'public/app.js', "document.querySelector('#js-only');\n");
        write(repo, 'repo-hygiene-allowlist.txt', '# dynamic classes and ids\n.allowed-dynamic\npublic/css/site.css .allowed-file\n#allowed-id\n');
        const r = run(repo);
        assert.strictEqual(r.status, 0, 'unused selectors are report-only: ' + r.out);
        assert.match(r.out, /public\/css\/site\.css:3: warning \[rule 3\] selector \.removed-use matches no class or id/i, r.out);
        assert.match(r.out, /public\/css\/site\.css:4: warning \[rule 3\] selector \.unused-selector \.inner matches no class or id.*fix:.*repo-hygiene-allowlist\.txt/i, r.out);
        assert.match(r.out, /public\/css\/site\.css:5: warning \[rule 3\] selector #gone-id matches no class or id/i, r.out);
        assert.match(r.out, /public\/css\/site\.css:10: warning \[rule 3\] selector \.legacy-allowed matches no class or id/i, r.out);
        assert.doesNotMatch(r.out, /old-unused/, 'existing debt in unchanged CSS is compared with base and not reported');
        assert.doesNotMatch(r.out, /used-class/, 'a class in markup is used');
        assert.doesNotMatch(r.out, /js-only/, 'an id used in JS is used');
        assert.doesNotMatch(r.out, /allowed-dynamic/, 'a global allowlist entry silences the selector');
        assert.doesNotMatch(r.out, /allowed-file/, 'a file-prefixed allowlist entry silences the selector');
        assert.doesNotMatch(r.out, /allowed-id/, 'a #id allowlist entry is not mistaken for a comment');
        assert.match(r.out, /0 errors, 4 reports/);
    }

    // Rule 4: literal #hex and rgb() text colours fail only when new against base; token definitions, var(),
    // background and border colours do not.
    {
        const repo = initRepo();
        write(repo, 'public/css/colour.css', '.legacy { color: #aaa; }\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'existing colour debt');
        write(repo, 'public/css/colour.css', [
            ':root { --on-accent: #ffffff; --accent: rgb(40, 100, 200); }',
            '.ok { color: var(--text-primary); }',
            '.legacy { color: #aaa; }',
            '.hex { color: #fff; }',
            '.rgb { color: rgb(10, 20, 30); }',
            '.bg { background: #fff; border-color: #000; }',
            '.tokened { color: rgb(var(--accent-rgb) / 50%); }',
            '',
        ].join('\n'));
        const r = run(repo);
        assert.strictEqual(r.status, 1, r.out);
        assert.match(r.out, /public\/css\/colour\.css:4: error \[rule 4\] literal text colour #fff.*fix:.*token/i, r.out);
        assert.match(r.out, /public\/css\/colour\.css:5: error \[rule 4\] literal text colour rgb\(10, 20, 30\).*fix:.*token/i, r.out);
        assert.doesNotMatch(r.out, /#aaa|legacy/, 'existing debt in unchanged CSS is compared with base and not failed');
        assert.doesNotMatch(r.out, /colour\.css:1: error \[rule 4\]/, 'custom property values are token definitions');
        assert.doesNotMatch(r.out, /colour\.css:2: error \[rule 4\]/, 'var() is not a literal');
        assert.doesNotMatch(r.out, /colour\.css:6: error \[rule 4\]/, 'background and border colours are not text colours');
        assert.doesNotMatch(r.out, /colour\.css:7: error \[rule 4\]/, 'rgb(var(...)) uses a token');
    }

    // Shared workflow: the pinned package script (not a mutable main download), read access for private PRs, and a
    // base fetch that fails instead of silently skipping the comparison.
    {
        const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'test.yml'), 'utf8');
        assert.match(yml, /pull-requests: read/, 'pull-requests: read is granted');
        assert.match(yml, /job\.workflow_sha/, 'the checker comes from the reusable workflow\'s own pinned Shared commit');
        assert.match(yml, /job\.workflow_repository/, 'the checker comes from the workflow repository');
        assert.match(yml, /raw\.githubusercontent\.com\/\$\{CHECKER_REPO:-OpenVibers\/OpenVibe\.Shared\}\/\$\{CHECKER_SHA\}\/scripts\/repo-hygiene\.js/, 'the checker URL is pinned to that commit');
        assert.doesNotMatch(yml, /OpenVibe\.Shared\/main\/scripts\/repo-hygiene\.js/, 'no mutable main download for repo hygiene');
        assert.doesNotMatch(yml, /node_modules\/openvibe-shared\/scripts\/repo-hygiene\.js/, 'callers do not need Shared installed');
        assert.match(yml, /set -euo pipefail[\s\S]*curl -fsSL --retry 3 --retry-all-errors[^\n]*repo-hygiene\.js" -o "\$checker"/, 'a failed checker download fails the step');
        assert.doesNotMatch(yml, /repo-hygiene\.js" -o "\$checker"[^\n]*\|\|/, 'the checker download is not swallowed');
        assert.match(yml, /git fetch -q --depth 1 origin "\$HYGIENE_BASE"\n\s+args\+=\(--base "\$HYGIENE_BASE"\)/, 'a failed base fetch fails the step');
        assert.doesNotMatch(yml, /if git fetch[^\n]*HYGIENE_BASE/, 'the base fetch is not swallowed');
    }

    // Open-PR lookup is bounded and needs no network for repositories that add no migration.
    {
        const repo = initRepo();
        write(repo, 'README.md', '# fixture\n');
        git(repo, 'add', '.');
        git(repo, 'commit', '-q', '-m', 'base');
        const code = [
            `const h = require(${JSON.stringify(SCRIPT)});`,
            "process.env.GITHUB_REPOSITORY = 'OpenVibers/Fixture';",
            "delete process.env.GITHUB_TOKEN; delete process.env.GITHUB_REF; delete process.env.GITHUB_EVENT_PATH;",
            'let calls = 0;',
            'global.fetch = (url, opts = {}) => { calls++; return new Promise((resolve, reject) => { const sig = opts && opts.signal; if (!sig) return; if (sig.aborted) return reject(new Error("aborted")); sig.addEventListener("abort", () => reject(new Error("aborted")), { once: true }); }); };',
            "(async () => { const t0 = Date.now(); let err = null; try { await h.githubOpenPrs({ pr: 7, apiTimeoutMs: 30, openPrsBudgetMs: 150 }, []); } catch (e) { err = e; } if (!err || !/did not answer|budget/i.test(err.message)) throw new Error('expected a bounded timeout, got ' + (err && err.message)); if (Date.now() - t0 > 1500 || calls > 3) throw new Error('not bounded: ' + calls + ' calls in ' + (Date.now() - t0) + ' ms'); process.stdout.write('bounded-ok'); })().catch((e) => { process.stderr.write(String(e.stack || e) + String.fromCharCode(10)); process.exit(1); });",
        ].join('\n');
        const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 5000 });
        assert.strictEqual(r.status, 0, String(r.stdout || '') + String(r.stderr || ''));
        assert.match(String(r.stdout || ''), /bounded-ok/, 'the timeout assertions actually ran');
    }

    // Paging that stops early says the open-PR migration scan is incomplete instead of reporting clean.
    {
        const code = [
            `const h = require(${JSON.stringify(SCRIPT)});`,
            "process.env.GITHUB_REPOSITORY = 'OpenVibers/Fixture';",
            "delete process.env.GITHUB_TOKEN; delete process.env.GITHUB_REF; delete process.env.GITHUB_EVENT_PATH;",
            'const ok = (body) => ({ ok: true, status: 200, json: async () => body });',
            'global.fetch = async (url) => {',
            '    const u = String(url);',
            "    if (/\\/pulls\\?/.test(u)) return ok([{ number: 11, created_at: '1' }, { number: 12, created_at: '2' }]);",
            "    if (/\\/pulls\\/11\\/files\\?/.test(u)) return ok(Array.from({ length: 100 }, (_, i) => ({ filename: `f${i}.txt`, status: 'modified' })));",
            '    return ok([]);',
            '};',
            "(async () => { const w = []; const out = await h.githubOpenPrs({ pr: 7, maxOpenPrs: 1, filePages: 1, apiTimeoutMs: 500, openPrsBudgetMs: 3000 }, w); if (!w.some((x) => /scan incomplete/.test(x))) throw new Error('no incomplete warning: ' + JSON.stringify(w)); if (out.length !== 1) throw new Error('expected one checked PR, got ' + out.length); process.stdout.write('incomplete-ok'); })().catch((e) => { process.stderr.write(String(e.stack || e) + String.fromCharCode(10)); process.exit(1); });",
        ].join('\n');
        const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 5000 });
        assert.strictEqual(r.status, 0, String(r.stdout || '') + String(r.stderr || ''));
        assert.match(String(r.stdout || ''), /incomplete-ok/, 'incomplete scan warnings are asserted');
    }

    {
    }

    console.log('repo hygiene: rules 1-4, baseline CSS comparison, allowlist #ids, bounded open-PR reads and pinned workflow hold on fixture repositories');
} finally {
    for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
}
