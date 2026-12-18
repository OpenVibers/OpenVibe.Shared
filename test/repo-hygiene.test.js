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
function run(dir, args = []) {
    const r = spawnSync(process.execPath, [SCRIPT, dir, ...args], { encoding: 'utf8' });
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
        git(repo, 'add', '-f', 'README.md', 'node_modules/pkg/index.js');
        git(repo, 'commit', '-q', '-m', 'bad dependencies');
        const r = run(repo);
        assert.strictEqual(r.status, 1, r.out);
        assert.match(r.out, /node_modules\/pkg\/index\.js:1: error \[rule 1\].*node_modules.*fix:.*untrack/i, r.out);
        assert.match(r.out, /abs-link:1: error \[rule 1\].*absolute symlink.*fix:.*relative/i, r.out);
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
    }

    // Rule 3: unused selectors are reported only, the allowlist silences a dynamic one, and JS/markup count as uses.
    {
        const repo = initRepo();
        write(repo, 'public/css/site.css', [
            '.used-class { color: var(--text-primary); }',
            '.unused-selector .inner { padding: 4px; }',
            '#gone-id { margin: 0; }',
            '#js-only { margin: 0; }',
            '.allowed-dynamic { display: none; }',
            '.allowed-file { display: none; }',
            '',
        ].join('\n'));
        write(repo, 'public/index.html', '<div class="used-class"></div>\n');
        write(repo, 'public/app.js', "document.querySelector('#js-only');\n");
        write(repo, 'repo-hygiene-allowlist.txt', '# dynamic classes\n.allowed-dynamic\npublic/css/site.css .allowed-file\n');
        const r = run(repo);
        assert.strictEqual(r.status, 0, 'unused selectors are report-only: ' + r.out);
        assert.match(r.out, /public\/css\/site\.css:2: warning \[rule 3\] selector \.unused-selector \.inner matches no class or id.*fix:.*repo-hygiene-allowlist\.txt/i, r.out);
        assert.match(r.out, /public\/css\/site\.css:3: warning \[rule 3\] selector #gone-id matches no class or id/i, r.out);
        assert.doesNotMatch(r.out, /used-class/, 'a class in markup is used');
        assert.doesNotMatch(r.out, /js-only/, 'an id used in JS is used');
        assert.doesNotMatch(r.out, /allowed-dynamic/, 'a global allowlist entry silences the selector');
        assert.doesNotMatch(r.out, /allowed-file/, 'a file-prefixed allowlist entry silences the selector');
        assert.match(r.out, /0 errors, 2 reports/);
    }

    // Rule 4: literal #hex and rgb() text colours fail; token definitions, var(), background and border colours do not.
    {
        const repo = initRepo();
        write(repo, 'public/css/colour.css', [
            ':root { --on-accent: #ffffff; --accent: rgb(40, 100, 200); }',
            '.ok { color: var(--text-primary); }',
            '.hex { color: #fff; }',
            '.rgb { color: rgb(10, 20, 30); }',
            '.bg { background: #fff; border-color: #000; }',
            '.tokened { color: rgb(var(--accent-rgb) / 50%); }',
            '',
        ].join('\n'));
        const r = run(repo);
        assert.strictEqual(r.status, 1, r.out);
        assert.match(r.out, /public\/css\/colour\.css:3: error \[rule 4\] literal text colour #fff.*fix:.*token/i, r.out);
        assert.match(r.out, /public\/css\/colour\.css:4: error \[rule 4\] literal text colour rgb\(10, 20, 30\).*fix:.*token/i, r.out);
        assert.doesNotMatch(r.out, /colour\.css:1: error \[rule 4\]/, 'custom property values are token definitions');
        assert.doesNotMatch(r.out, /colour\.css:2: error \[rule 4\]/, 'var() is not a literal');
        assert.doesNotMatch(r.out, /colour\.css:5: error \[rule 4\]/, 'background and border colours are not text colours');
        assert.doesNotMatch(r.out, /colour\.css:6: error \[rule 4\]/, 'rgb(var(...)) uses a token');
    }

    console.log('repo hygiene: rules 1-4 and the selector allowlist hold on fixture repositories');
} finally {
    for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
}
