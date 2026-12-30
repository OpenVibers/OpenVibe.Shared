'use strict';
// A red icon audit leaves its pictures (ICON_AUDIT_RED, the macOS leg): the screenshots and findings of a misaligned
// state, the two captures that differed for an unstable one, and nothing for a state that passed on its second try.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { auditPage, writeEvidence } = require('../scripts/icon-alignment');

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

        if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
            console.log('icon-audit-evidence-chrome: the writer checked; the Chrome part skipped (no Chrome; set CHROME_BIN)');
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
