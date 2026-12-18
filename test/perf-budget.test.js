'use strict';
const serveCss = require('./helpers/serve-css');
// openvibe-shared/perf-budget (WS-T task 1): what a page's first load names and weighs, from a live server.
const assert = require('assert');
const http = require('http');
const { measure, check, format, assetsOf } = require('../perf-budget');

(async () => {
    // The HTML parser: scripts with src (not JSON/LD), stylesheets (not print, not disabled), comments ignored.
    const found = assetsOf(`<head><!-- <script src="/old.js"></script> -->
        <script src="/a.js" defer></script><script type="application/ld+json">{}</script><script>inline()</script>
        <script src='https://cdn.example/lib.js'></script><script type="module" src=/m.js></script>
        <link rel="stylesheet" href="/s.css"><link rel="preload stylesheet" href="/p.css"><link rel=stylesheet href="/print.css" media="print">
        <link rel="icon" href="/f.ico"><link rel="stylesheet" href="/off.css" disabled></head>`);
    assert.deepStrictEqual(found, { js: ['/a.js', 'https://cdn.example/lib.js', '/m.js'], css: ['/s.css', '/p.css'] });

    const files = {
        '/': `<!doctype html><html><head><link rel="stylesheet" href="/s.css"><script src="/a.js" defer></script><script src="https://openvibe.network/shared/navbar.js" defer></script></head><body>${'<p>hello</p>'.repeat(200)}</body></html>`,
        '/a.js': 'console.log(1);'.repeat(500),
        '/s.css': 'body{color:red}'.repeat(300),
    };
    const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
        const body = files[req.url];
        if (body == null) { res.statusCode = 404; return res.end('no'); }
        res.end(body);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const m = await measure({ base });
    assert.deepStrictEqual([m.js.files, m.css.files, m.external], [2, 1, ['https://openvibe.network/shared/navbar.js']], 'the other origin is listed, not fetched');
    assert.strictEqual(m.js.rawKB, Math.round(files['/a.js'].length / 1024 * 10) / 10);
    assert.ok(m.js.brotliKB < m.js.rawKB && m.html.brotliKB < m.html.rawKB, 'brotli is smaller');
    assert.deepStrictEqual(check(m, { jsFiles: 2, cssFiles: 1, externalFiles: 1 }), []);
    assert.deepStrictEqual(check(m, { jsFiles: 1 }), [{ name: 'jsFiles', value: 2, budget: 1 }]);
    assert.match(format(m, check(m, { jsFiles: 1 })), /over budget: jsFiles 2 > 1/);
    assert.throws(() => check(m, { jsKb: 1 }), /unknown budget/);
    assert.strictEqual(m.cwv, undefined, 'no browser, no vitals');

    // Core Web Vitals budgets read m.cwv (from measure({ browser }), Chrome-backed in perf-budget-chrome.test.js).
    for (const name of ['lcpMs', 'inpMs', 'cls']) assert.throws(() => check(m, { [name]: 1 }), new RegExp(`perf-budget: ${name} needs measure\\(\\{ browser \\}\\)`));
    const v = { ...m, cwv: { lcpMs: 1800, inpMs: 120, cls: 0.05 } };
    assert.deepStrictEqual(check(v, { lcpMs: 2500, inpMs: 200, cls: 0.1, jsFiles: 2 }), [], 'under every budget');
    assert.deepStrictEqual(check(v, { lcpMs: 1500, inpMs: 100, cls: 0.01 }), [
        { name: 'lcpMs', value: 1800, budget: 1500 }, { name: 'inpMs', value: 120, budget: 100 }, { name: 'cls', value: 0.05, budget: 0.01 },
    ]);
    assert.match(format(v), /\n {2}cwv: lcp 1800 ms, inp 120 ms, cls 0\.05$/);
    assert.doesNotMatch(format(m), /cwv/);

    // A named asset that is missing fails the measurement (a broken page is not a small page).
    files['/'] = files['/'].replace('/a.js', '/gone.js');
    await assert.rejects(measure({ base }), /gone\.js .*answered 404/);
    server.close();
    console.log('perf-budget: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
