'use strict';
// openvibe-shared/home-paths: the one check that no test loads or starts something from a developer's home folder.
// The examples are every one the site copies held (Codes and its eight followers, MediaHub, Actor), plus the
// comments and page text that OpenVibe.Food #639 found reported although nothing is loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { homeLoads, scanHomeLoads, assertNoHomeLoads, linksHome } = require('../home-paths');

const ROOTS = ['home', 'Users'];
const home = (root) => ['', root, 'dev', 'work', 'Other', 'node_modules', 'lib'].join('/');
const p = (...parts) => ['', ...parts].join('/');
const q = (s) => `'${s}'`;
const mod = p(ROOTS[0], 'fixture-dev', 'work', 'node_modules', 'some-browser-lib');
const homedir = 'os.homedir()';
const envHome = 'process.env.HOME';
const envHomeIndex = `process.env[${q('HOME')}]`;

// Must be caught.
const caught = [
    // The Codes copy (Codes, News, Wiki, Space, Blog, Tours, Food).
    `let lib; try { lib = require('lib'); } catch { lib = require(process.env.LIB_MODULE || '${home('home')}'); }`,
    `const lib = require('${home('Users')}');`,
    `import lib from '${home('home')}';`,
    `const lib = await import('${home('home')}/index.js');`,
    `const page = fs.readFileSync('${home('home')}/page.html', 'utf8');`,
    `child_process.spawn('${home('home')}/chrome', ['--headless']);`,
    `const out = execFileSync("${home('home')}/bin/tool");`,
    `const browser = await chromium.launch({ executablePath: '${home('Users')}/Chrome' });`,
    `const CHROME = process.env.CHROME_BIN || '${home('home')}/chrome';`,
    `const CHROME = process.env['CHROME_BIN'] ?? \`${home('home')}/chrome\`;`,
    `const LIB = '${home('home')}'; const lib = require(LIB);`,
    `const page = fs.readFileSync(path.join('${home('home')}', 'page.html'), 'utf8');`,
    // The MediaHub copy.
    `const { chromium } = require(${q(mod)});`,
    `try { lib = require(process.env.LIB_MODULE || ${q(mod)}); } catch { lib = null; }`,
    `const where = process.env.LIB_PATH ?? ${q(mod)};`,
    `const LIBS = ['some-browser-lib', ${q(mod)}];\nfunction lib() {\n    for (const w of LIBS) { try { return require(w); } catch { /* next */ } }\n}`,
    `for (const where of [process.env.LIB_PATH, 'some-browser-lib', ${q(mod)}]) {\n    try { return require(where); } catch { /* next */ }\n}`,
    `const b = await chromium.launch({ executablePath: ${q(p(ROOTS[1], 'fixture-dev', 'bin', 'chrome'))} });`,
    `const data = fs.readFileSync(${q(p(ROOTS[0], 'fixture-dev', 'clip.webm'))});`,
    `spawn(${q(p(ROOTS[0], 'fixture-dev', 'bin', 'tool'))}, ['--version']);`,
    `const { x } = await import(${q(mod + '/index.mjs')});`,
    `const { chromium } = require(\n    ${q(mod)}\n);`,
    `try {\n    lib = require(process.env.LIB_MODULE ||\n        ${q(mod)});\n} catch { lib = null; }`,
    `const { chromium } = require(path.join(${homedir}, 'work/node_modules/some-browser-lib'));`,
    `const lib = require(\`\${${envHome}}/work/node_modules/some-browser-lib\`);`,
    `const b = await chromium.launch({ executablePath: path.join(${homedir}, 'bin', 'chrome') });`,
    `const where = path.join(${homedir}, 'work', 'node_modules', 'some-browser-lib');\nconst lib = require(where);`,
    `const lib = require(process.env.LIB_MODULE || path.join(${envHomeIndex}, 'work/node_modules/some-browser-lib'));`,
    // The Actor copy.
    `require("${p(ROOTS[0], 'example', 'browser.js')}")`,
    // New: a slash pair in a string or a regular expression is not a comment, so the load after it still counts.
    `const url = 'https://example.com/x'; const lib = require('${home('home')}');`,
    `const lib = require('${home('home')}'); // see https://example.com`,
    `const re = /\\/\\/x/; const lib = require('${home('home')}');`,
    `const lib = require(\`${home('home')}\` /* the old place */);`,
    // New: code inside a template's \${ } is code; child_process's exec; a Windows home; require.resolve.
    `const page = \`<p>\${require('${home('home')}').name}</p>\`;`,
    `child_process.exec('${home('home')}/bin/tool --version');`,
    `const lib = require('C:\\\\Users\\\\kim\\\\work\\\\lib');`,
    `const where = require.resolve('${home('Users')}/index.js');`,
    `import '${home('home')}/side-effect.js';`,
    // #1423 review: where a loader is given its place in an object, a shell's home, Windows in any case, the homes' folder.
    `await page.addScriptTag({ path: '${home('home')}/axe.min.js' });`,
    `await page.addStyleTag({ content: 'b{}', path: path.join(${homedir}, 'a.css') });`,
    `const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), '${home('home')}'] }));`,
    `execSync('$HOME/bin/tool --version');`,
    `execSync(\`~/bin/tool \${flag}\`);`,
    `exec('%USERPROFILE%\\\\bin\\\\tool.exe');`,
    `require('child_process').exec('${home('home')}/bin/tool');`,
    `const lib = require('c:\\\\users\\\\kim\\\\work\\\\lib');`,
    `const lib = require(path.join('/${ROOTS[0]}', os.userInfo().username, 'work/lib'));`,
    `const lib = require(path.join('/${ROOTS[1]}/', 'kim', 'work/lib'));`,
];
// Only text: must not be caught.
const textOnly = [
    // The Codes copy.
    `post('/api/v1/conductor', { folder: '${home('home')}', machine: NODE });`,
    `assert.strictEqual(env.HOME, '${home('home')}');`,
    `assert.ok(!r.text.includes('/${ROOTS[0]}/'), 'no local filesystem path on the page');`,
    `const OLD = '${home('home')}'; assert.strictEqual(moved(OLD), NEW);`,
    `const ls = await next.exec(['sh', '-c', 'ls -A /workspace ${home('home')} /tmp']);`,
    `const lib = require('./helpers/boot'); const cwd = '${home('home')}';`,
    `const cwd = '${home('home')}'; execFileSync(process.execPath, [file, '--cwd', cwd], { cwd: tmp });`,
    `execFileSync(process.execPath, [file, '--cwd', '${home('home')}']);`,
    `/^(.*)$/.exec('${home('home')}');`,
    // The MediaHub copy.
    `assert.match(out, /Saved to \\/home\\/kim\\/notes\\.md/);`,
    `const sample = ${q(p(ROOTS[0], 'alex', 'project', 'README.md'))}; // what the page shows`,
    `assert.equal(render({ cwd: ${q(p(ROOTS[1], 'sam', 'code'))} }), 'in ~/code');`,
    `const fixture = { path: ${q(p(ROOTS[0], 'kim', 'photos', 'a.jpg'))}, size: 3 };\nassert.equal(name(fixture), 'a.jpg');`,
    `const r = await t.get(${q(p(ROOTS[0], 'filter-bar'))});`,
    `require('openvibe-shared/browser-harness');`,
    `const r = spawnSync(process.execPath, ['x.js'], { env: { HOME: ${envHome}, PATH: process.env.PATH } });`,
    `assert.equal(render({ cwd: ${homedir} }), '~');`,
    `assert.deepEqual(parse([\n    ${q(p(ROOTS[0], 'kim', 'notes.md'))},\n]), ['notes.md']);`,
    // The Actor copy.
    `require("./helpers/browser.js")`,
    `require("openvibe-shared/browser-harness")`,
    `browser home page`,
    // New (OpenVibe.Food #639): a load that stands only in a comment or in text a page shows loads nothing.
    `// const lib = require('${home('home')}');`,
    `/* spawn('${home('home')}/chrome', ['--headless']); */`,
    `/**\n * Before: const { chromium } = require('${home('home')}');\n * which skipped everywhere else.\n */\nconst h = require('openvibe-shared/browser-harness');`,
    `const lib = require('lib'); // was require(process.env.LIB || '${home('home')}')`,
    `const html = '<pre>require("${home('home')}")</pre>';`,
    `const page = \`<code>fs.readFileSync('${home('home')}/a.txt')</code>\`;`,
    `res.end('<p>Run: import x from "${home('Users')}/x.js"</p>');`,
    `const url = 'https://example.com/a'; // require('${home('home')}')`,
    `const re = /require\\('\\/home\\/kim'\\)/; assert.match(out, re);`,
    `const r = await t.get('/home'); assert.equal(r.status, 200);`,
    // #1423 review: the new forms leave text alone.
    `await page.addScriptTag({ url: 'https://example.com/a.js', id: '${home('home')}' });`,
    `require.resolve('playwright', { paths: [__dirname] }); const where = { paths: ['${home('home')}'] };`,
    `assert.equal(path.join('/${ROOTS[0]}', 'kim'), '${home('home')}');`,
    `execFileSync('ssh', ['host', '~/bin/tool']);`,
    `const re = /x/; re.exec('~/bin/tool');`,
    `require(path.join('/${ROOTS[0]}'));`,
];
for (const src of caught) assert.ok(homeLoads(src).length >= 1, 'caught: ' + src);
for (const src of caught.slice(0, 12)) assert.equal(homeLoads(src).length, 1, 'caught once: ' + src);
for (const src of textOnly) assert.deepEqual(homeLoads(src), [], 'only text: ' + src);

// Where it is reported: the call's first line; a name at the line it was given the home path.
assert.deepEqual(homeLoads(`const x = 1;\nconst lib = require(\n    '${home('home')}',\n);`), [{ line: 2, why: 'loaded or started' }]);
assert.deepEqual(homeLoads(`const LIB =\n    '${home('home')}';\n\nconst lib = require(LIB);`), [{ line: 1, why: 'named, then loaded or started' }]);
assert.deepEqual(homeLoads(`/*\n require('${home('home')}')\n*/\nconst b = process.env.B || '${home('home')}';`), [{ line: 4, why: 'an environment default' }]);
assert.deepEqual(homeLoads(`#!/usr/bin/env node\nimport x from '${home('home')}';`), [{ line: 2, why: 'imported' }], 'a module with a hash-bang');
assert.throws(() => homeLoads('const s = `never closed'), SyntaxError);

// A link's target as fs.readlinkSync gives it back. On Windows Node stores a link to /home/<name> as \\?\D:\home\<name>
// and reads it back as D:\home\<name> (the windows-latest leg on #1423): still a home folder, on every system.
for (const target of [home('home'), home('Users'), 'D:\\home\\dev\\work\\Other\\node_modules\\lib',
    '\\\\?\\D:\\home\\dev\\lib', '\\home\\dev\\lib', 'C:\\Users\\kim\\lib', 'c:/Users/kim', 'D:/home/dev/lib',
    '\\\\?\\C:\\Users\\kim\\lib']) assert.ok(linksHome(target), 'links home: ' + target);
for (const target of ['../scripts', '..\\scripts', 'D:\\a\\OpenVibe.Shared\\test', '/home', '/home/', 'D:\\home',
    'C:\\Users\\', '/tmp/ov-home-paths-x/scripts', 'helpers/home/kim', 'node_modules\\Users\\kim']) {
    assert.equal(linksHome(target), false, 'not a home: ' + target);
}

// The folder scan: relative paths, comments left out, links never followed, unreadable files counted, not read.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-home-paths-'));
try {
    const test = path.join(tmp, 'test');
    fs.mkdirSync(path.join(test, 'helpers'), { recursive: true });
    fs.mkdirSync(path.join(test, 'node_modules', 'x'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'scripts'));
    fs.writeFileSync(path.join(test, 'ok.test.js'), `// require('${home('home')}')\nconst h = require('openvibe-shared/browser-harness');\n`);
    fs.writeFileSync(path.join(test, 'helpers', 'chrome.js'), `\n\nconst { chromium } = require('${home('home')}');\n`);
    fs.writeFileSync(path.join(test, 'node_modules', 'x', 'index.js'), `require('${home('home')}');\n`);
    fs.writeFileSync(path.join(test, 'page.html'), `<script>require('${home('home')}')</script>`);
    fs.writeFileSync(path.join(test, 'broken.js'), 'const s = `never closed');
    fs.writeFileSync(path.join(test, 'binary.js'), Buffer.from([0, 1, 2]));
    // Node runs a script with a byte that is not UTF-8 (here Latin-1's é in a comment), so it is read, not skipped.
    fs.writeFileSync(path.join(test, 'latin1.js'), Buffer.concat([Buffer.from('// caf'), Buffer.from([0xe9]),
        Buffer.from(`\nconst lib = require('${home('home')}');\n`)]));
    fs.writeFileSync(path.join(tmp, 'scripts', 'tool.mjs'), `import x from '${home('Users')}';\n`);
    fs.symlinkSync(home('home'), path.join(test, 'lib'));
    fs.symlinkSync('../scripts', path.join(test, 'scripts'));

    const r = scanHomeLoads(test);
    assert.deepEqual(r.violations, ['test/helpers/chrome.js:3 loaded or started', 'test/latin1.js:2 loaded or started',
        'test/lib links to a home folder']);
    assert.equal(r.scanned, 3);
    assert.deepEqual(r.unreadable, ['test/binary.js', 'test/broken.js']);
    assert.equal(r.symlinks, 2);
    assert.deepEqual(scanHomeLoads([test, test + '/../scripts']).violations, ['test/helpers/chrome.js:3 loaded or started',
        'test/latin1.js:2 loaded or started', 'test/lib links to a home folder', 'scripts/tool.mjs:1 imported']);
    // A folder that is not there (a typo, a copied line) fails: a scan of nothing would pass.
    assert.throws(() => scanHomeLoads([test, path.join(tmp, 'gone')]), /no folder .*gone/);
    assert.throws(() => assertNoHomeLoads(path.join(tmp, 'tset')), /no folder .*tset/);
    assert.throws(() => scanHomeLoads(path.join(test, 'ok.test.js')), /is not a folder/);
    assert.deepEqual(scanHomeLoads(path.join(test, 'helpers'), { root: tmp }).violations, ['test/helpers/chrome.js:3 loaded or started']);

    const log = console.log;
    let said = '';
    console.log = (s) => { said += s; };
    try {
        assert.throws(() => assertNoHomeLoads(test), (err) => err instanceof assert.AssertionError
            && err.message.includes('test/helpers/chrome.js:3 loaded or started') && err.message.includes('browser-harness'));
        fs.rmSync(path.join(test, 'helpers'), { recursive: true });
        fs.rmSync(path.join(test, 'latin1.js'));
        fs.rmSync(path.join(test, 'lib'));
        assert.equal(assertNoHomeLoads(test).violations.length, 0);
    } finally { console.log = log; }
    assert.match(said, /home-path guard: 3 scripts, 2 not JavaScript, 2 symlinks; 3 loads from a home folder/);
    assert.match(said, /1 scripts, 2 not JavaScript, 1 symlinks; 0 loads from a home folder/);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// The scan with a link stored the Windows way: reported here as on the windows-latest leg.
const winTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-home-paths-win-'));
try {
    fs.mkdirSync(path.join(winTmp, 'test'));
    fs.symlinkSync('D:\\home\\dev\\work\\Other\\node_modules\\lib', path.join(winTmp, 'test', 'lib'));
    assert.deepEqual(scanHomeLoads(path.join(winTmp, 'test')).violations, ['test/lib links to a home folder']);
} finally { fs.rmSync(winTmp, { recursive: true, force: true }); }

// This library's own tests hold to the rule too.
assertNoHomeLoads(__dirname);
