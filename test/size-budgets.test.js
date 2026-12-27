'use strict';
// The release preflight (scripts/size-budgets.js, `npm run size -- --budgets`): one table of brotli budgets that the
// size tests and the preflight both read, a "raise by N" line for each budget a change outgrew, a file that could not
// be measured counted as a failure (never as within budget), and no size test keeping its own copy of a number.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { BUDGETS, check, format, report } = require('../scripts/size-budgets');
const { BROWSER, STYLES } = require('../files');

const ROOT = path.join(__dirname, '..');
const KB = 1024;

// ── the table names real browser files with real numbers ──
{
    const files = Object.keys(BUDGETS);
    assert.ok(files.length >= 8, 'every budget a size test asserts is in the table');
    for (const f of files) {
        assert.ok(BROWSER.includes(f) || STYLES.includes(f), `${f} is a served browser file or stylesheet (files.js)`);
        assert.ok(Number.isFinite(BUDGETS[f]) && BUDGETS[f] > 0, `${f} has a budget in bytes`);
    }
    assert.ok(Object.isFrozen(BUDGETS), 'a test cannot raise a budget at run time');
}

// ── within, at and over a budget ──
{
    const budgets = { 'a.js': 7 * KB, 'b.js': 3 * KB, 'c.js': 5 * KB };
    const r = check({ 'a.js': 7 * KB + 300, 'b.js': 3 * KB, 'c.js': 4 * KB }, budgets);
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(r.over.map((o) => o.file), ['a.js'], 'exactly at the budget holds; one byte over does not');
    assert.strictEqual(r.over[0].raiseTo, 7.3, 'the next tenth of a KB that holds 7.29 KB');
    assert.strictEqual(r.over[0].raiseBy, 0.3);
    assert.strictEqual(r.rows.find((x) => x.file === 'c.js').room, KB);
    const text = format(r).join('\n');
    assert.match(text, /^over budget: a\.js 7\.29 KB > 7\.00 KB: raise by 0\.30 KB to 7\.3 KB, or trim it$/m);
    assert.doesNotMatch(text, /over budget: [bc]\.js/);
    assert.match(text, /1 of 3 budgets fail$/);

    const green = check({ 'a.js': 1, 'b.js': 2, 'c.js': 3 }, budgets);
    assert.strictEqual(green.ok, true);
    assert.match(format(green).join('\n'), /all 3 budgets hold$/);
}

// ── an error is a failure, not "within budget" ──
{
    const budgets = { 'a.js': 7 * KB, 'gone.js': 3 * KB, 'nan.js': 3 * KB };
    const r = check({ 'a.js': 100, 'gone.js': new Error('ENOENT: no such file'), 'nan.js': NaN }, budgets);
    assert.strictEqual(r.ok, false, 'a file that could not be measured fails the preflight');
    assert.deepStrictEqual(r.missing.map((m) => m.file), ['gone.js', 'nan.js']);
    assert.match(format(r).join('\n'), /could not measure: gone\.js \(ENOENT: no such file\)/);
    assert.strictEqual(check(null, budgets).ok, false, 'no sizes at all is not a pass');

    // The bounded run: only the budgeted files are read, and a read that throws fails it with code 1.
    const read = [];
    const out = report({
        dir: '/x', budgets: { 'a.js': 10, 'b.js': 10 }, brotli: (buf) => buf.length,
        readFile: (p) => { read.push(path.basename(p)); if (p.endsWith('b.js')) throw new Error('EACCES'); return Buffer.alloc(4); },
    });
    assert.deepStrictEqual(read, ['a.js', 'b.js']);
    assert.strictEqual(out.code, 1);
    assert.match(out.lines.join('\n'), /could not measure: b\.js \(EACCES\)/);
}

// ── every size test's budget is in the preflight: a grown ov-app-row.js fails it, as CI would ──
{
    const sizesOf = { 'ov-app-row.js': 6001, 'ov-app-row.css': 3001 };
    const out = report({ brotli: (buf) => buf.length, readFile: (p) => Buffer.alloc(sizesOf[path.basename(p)] || 1) });
    assert.strictEqual(out.code, 1, 'the preflight fails when the app row outgrew its budget');
    assert.deepStrictEqual(out.result.over.map((o) => o.file), ['ov-app-row.js', 'ov-app-row.css']);
}

// ── the preflight on this tree agrees with the size tests ──
{
    const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/size-report.js'), '--budgets'], { encoding: 'utf8' });
    for (const f of Object.keys(BUDGETS)) assert.match(out, new RegExp(`^${f.replace('.', '\\.')} `, 'm'), `the preflight lists ${f}`);
    assert.match(out, new RegExp(`all ${Object.keys(BUDGETS).length} budgets hold`));

    // Over a budget, the command exits 1 and says by how much (the real file, a budget one byte too small).
    const probe = `const b = require(${JSON.stringify(path.join(ROOT, 'scripts/size-budgets.js'))});
const { brotli } = require(${JSON.stringify(path.join(ROOT, 'scripts/size-report.js'))});
const real = brotli(require('fs').readFileSync(${JSON.stringify(path.join(ROOT, 'navbar.js'))}));
const r = b.report({ budgets: { 'navbar.js': real - 1 } });
console.log(r.lines.join('\\n')); process.exitCode = r.code;`;
    const over = spawnSync(process.execPath, ['-e', probe], { encoding: 'utf8' });
    assert.strictEqual(over.status, 1, over.stderr);
    assert.match(over.stdout, /^over budget: navbar\.js [\d.]+ KB > [\d.]+ KB: raise by [\d.]+ KB to [\d.]+ KB/m);
}

// ── one table: no size test keeps its own copy of a budget number ──
{
    const literal = /(<=\s*\d[\d.]*\s*(\*\s*1024)?\s*,|_BROTLI_BUDGET\s*=\s*\d)/;
    for (const f of fs.readdirSync(path.join(ROOT, 'test')).filter((n) => n.endsWith('.test.js'))) {
        const lines = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8').split('\n');
        lines.forEach((line, i) => {
            if (!/brotli/i.test(line) || /^\s*\/\//.test(line)) return;
            assert.ok(!literal.test(line), `${f}:${i + 1} asserts a brotli budget of its own; put it in scripts/size-budgets.js`);
        });
    }
    // A test that measures a shipped file's brotli size takes its budget from the table, however it spells the
    // number (ov-app-row-chrome kept `[['ov-app-row.js', 6000], …]` and `bytes < budget`, which no line rule above
    // sees, so the preflight said "all budgets hold" over a budget CI would still fail).
    const measures = /require\((['"])\.\.\/scripts\/size-report\1\)|brotliCompressSync\(\s*fs\.readFileSync/;
    for (const f of fs.readdirSync(path.join(ROOT, 'test')).filter((n) => n.endsWith('.test.js') && n !== 'size-budgets.test.js')) {
        const src = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8');
        if (!measures.test(src)) continue;
        assert.ok(/require\((['"])\.\.\/scripts\/size-budgets\1\)/.test(src), `${f} measures brotli sizes but not against scripts/size-budgets.js`);
    }
}

console.log('size budgets: all checks passed');
