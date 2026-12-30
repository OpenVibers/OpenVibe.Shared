'use strict';
// A red icon audit leaves its pictures (ICON_AUDIT_RED, the macOS leg): the screenshots and findings of a misaligned
// state, the two captures that differed for an unstable one, and nothing for a state that passed on its second try.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { auditPage, writeEvidence, keepRed } = require('../scripts/icon-alignment');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ink-red-'));
const list = (folder) => fs.readdirSync(folder).sort();

(async () => {
    try {
        const audit = { measured: 3, findings: [{ what: 'icon-text-middle', amount: -1.05 }], unmeasured: [],
            captures: [{ capture: { x: 0, y: 0, width: 390, height: 900 }, screenshot: PNG }, { capture: { x: 0, y: 708, width: 390, height: 900 }, screenshot: PNG }] };
        const misaligned = writeEvidence(dir, 'footer-390-dark-default', { audit, error: new Error('footer-390-dark-default: 3 measured, 0 blank, 1 misaligned') });
        assert.deepEqual(list(misaligned), ['found.json', 'tile-1.png', 'tile-2.png']);
        const found = JSON.parse(fs.readFileSync(path.join(misaligned, 'found.json'), 'utf8'));
        assert.equal(found.findings[0].amount, -1.05);
        assert.equal(found.tiles[1].y, 708, 'each tile says where on the page it was taken');
        assert.match(found.error, /1 misaligned/);
        assert.deepEqual(fs.readFileSync(path.join(misaligned, 'tile-2.png')), Buffer.from(PNG, 'base64'));

        writeEvidence(dir, 'footer-390-dark-default', { keep: false });
        assert.ok(!fs.existsSync(misaligned), 'a state that passes on its second try leaves nothing');
        assert.equal(writeEvidence(dir, 'never-red', { keep: false }), null);

        // A label names a folder inside dir and nothing else: "..", "." or none must not remove dir or its parent.
        const inner = path.join(dir, 'inner');
        fs.mkdirSync(inner);
        fs.writeFileSync(path.join(dir, 'sentinel'), 'kept');
        fs.writeFileSync(path.join(inner, 'sentinel'), 'kept');
        for (const label of ['..', '.', '', '../..', 'a/../..']) {
            writeEvidence(inner, label, { keep: false });
            assert.ok(fs.existsSync(path.join(dir, 'sentinel')) && fs.existsSync(path.join(inner, 'sentinel')), `label ${JSON.stringify(label)} removed nothing outside its folder`);
            assert.equal(path.dirname(writeEvidence(inner, label, { audit })), inner, `label ${JSON.stringify(label)} keeps its pictures inside dir`);
        }

        // keepRed, the one way an ink check keeps its pictures: a red state keeps the audit it saw and throws its own
        // error, a green one keeps nothing, and without ICON_AUDIT_RED nothing is written at all.
        const red = path.join(dir, 'red');
        const quiet = console.error;
        console.error = () => {};
        try {
            const misalignedError = new Error('rail links 390 dark hover: 8 measured, 0 blank, 1 misaligned');
            await assert.rejects(keepRed(red, 'rail-links-390-dark-hover', async (seen) => { seen(audit); throw misalignedError; }), (e) => e === misalignedError);
            assert.deepEqual(list(path.join(red, 'rail-links-390-dark-hover')), ['found.json', 'tile-1.png', 'tile-2.png']);
            assert.equal(await keepRed(red, 'rail-links-390-dark-hover', async (seen) => seen(audit).measured), 3);
            assert.ok(!fs.existsSync(path.join(red, 'rail-links-390-dark-hover')), 'its second, green try leaves nothing');
            assert.equal(await keepRed(undefined, 'off', async (seen) => seen(audit)), audit);
            assert.deepEqual(list(red), [], 'without a folder nothing is written');
            // Keeping the pictures can fail (here dir is a file); the state's own error is still the one thrown.
            await assert.rejects(keepRed(path.join(dir, 'sentinel'), 'x', async () => { throw misalignedError; }), (e) => e === misalignedError);
        } finally { console.error = quiet; }

        // Every test that asserts ink alignment measures through keepRed, so a red run on the Mac leaves its pictures.
        const tests = path.join(__dirname);
        const files = [...fs.readdirSync(tests).map((f) => path.join(tests, f)), ...fs.readdirSync(path.join(tests, 'helpers')).map((f) => path.join(tests, 'helpers', f))]
            .filter((f) => f.endsWith('.js') && f !== __filename);
        const asserting = files.filter((f) => /\bassertAligned\(/.test(fs.readFileSync(f, 'utf8')));
        assert.ok(asserting.length >= 3, 'the ink checks are found');
        assert.deepEqual(asserting.filter((f) => !/\bkeepRed\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(tests, f)), [], 'each one keeps its red pictures');

        if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
            console.log('icon-audit-evidence-chrome: skipped (the writer checked; no Chrome; set CHROME_BIN)');
            return;
        }
        // A label repainted by a timer (no CSS animation: the audit pauses those) is unstable on both tries.
        const page = `<!doctype html><html><body style="margin:16px;font:16px Arial;background:#fff">
<button id="b" style="display:flex;align-items:center;gap:8px;width:120px;height:44px"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="8"/></svg><span id="t">Read</span></button>
<script>let n = 0; setInterval(() => { document.getElementById('t').style.color = 'hsl(' + (++n * 47 % 360) + ' 90% 35%)'; }, 16);</script></body></html>`;
        const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(page); });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        let browser;
        try {
            browser = await h.launch({});
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 300 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`);
            const error = await auditPage(p, { root: '#b' }).then(() => null, (e) => e);
            assert.ok(error && /^Icon capture unstable/.test(error.message), String(error && error.message));
            assert.deepEqual(error.captures.map((c) => c.name), ['before', 'restored']);
            const unstable = writeEvidence(dir, 'kit-composer-390-light-default', { error });
            assert.deepEqual(list(unstable), ['before.png', 'found.json', 'restored.png']);
            for (const name of ['before.png', 'restored.png']) {
                assert.deepEqual([...fs.readFileSync(path.join(unstable, name)).subarray(1, 4)].map((c) => String.fromCharCode(c)).join(''), 'PNG');
            }
            assert.ok(JSON.parse(fs.readFileSync(path.join(unstable, 'found.json'), 'utf8')).region.width > 0, 'the region that changed is named');
            await p.close();
        } finally {
            try { if (browser) await browser.close(); } finally { await new Promise((resolve) => server.close(resolve)); }
        }
        console.log('icon-audit-evidence-chrome: a red state keeps its tiles or its two differing captures; a passing one keeps none');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exitCode = 1; });
