'use strict';
const serveCss = require('./helpers/serve-css');
// 4.443.0 (the owner, 12-15: "improve resource usage overall on any pages"): OVForms reads what every new select's
// button copies first, then builds the buttons, so a batch costs one layout, not one per select. Live's phone channel
// page held five hidden selects; each size read after the previous button went in forced a full layout of a
// 5,700-element page, and phones logged multi-second hangs inside ov-forms.js. In a real headless Chrome, a page with
// five selects (two hidden) records, while ov-forms.js enhances them, every size read and every button inserted: all
// the reads come before the first insert, and the buttons still take each select's size and hide with a hidden one.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-forms-one-layout-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Forms</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/ov-forms.css"></head><body style="font:15px system-ui;padding:16px">
<script>
  // Record the order of size reads and button inserts while ov-forms.js runs.
  window.__seq = [];
  const read = (proto, name) => { const d = Object.getOwnPropertyDescriptor(proto, name); Object.defineProperty(proto, name, { configurable: true, get() { window.__seq.push('r'); return d.get.call(this); } }); };
  read(HTMLElement.prototype, 'offsetWidth'); read(HTMLElement.prototype, 'offsetHeight'); read(Element.prototype, 'clientWidth');
  const ins = Element.prototype.insertAdjacentElement;
  Element.prototype.insertAdjacentElement = function (where, el) { if (el && el.classList && el.classList.contains('ov-sel')) window.__seq.push('w'); return ins.call(this, where, el); };
</script>
<p><select id="a" style="width:220px"><option>One</option><option>Two</option></select></p>
<p><select id="b"><option>Three</option></select></p>
<div style="width:300px"><select id="c" style="width:100%"><option>Full</option></select></div>
<div hidden><select id="d"><option>Hidden</option></select></div>
<div><select id="e" style="display:none"><option>Itself not shown</option></select></div>
<script src="/surfaces.js"></script><script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (['/ov-forms.js', '/ov-forms.css', '/surfaces.js'].includes(u.pathname)) {
        res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1))));
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-forms-one-')) });
    let failed = 0;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 800, height: 600 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        let got;
        await h.eventually(async () => {
            got = await p.evaluate(`({ seq: window.__seq.join(''), buttons: document.querySelectorAll('button.ov-sel').length,
                a: (document.getElementById('a').nextElementSibling || {}).style ? document.getElementById('a').nextElementSibling.style.minWidth : null,
                cFull: document.getElementById('c').nextElementSibling.classList.contains('is-full'),
                dHidden: document.getElementById('d').nextElementSibling.hidden, eHidden: document.getElementById('e').nextElementSibling.hidden,
                aHidden: document.getElementById('a').nextElementSibling.hidden })`);
            assert.strictEqual(got.buttons, 5, `five buttons (${got.buttons})`);
        }, { timeout: 6000 });
        const firstWrite = got.seq.indexOf('w');
        assert.ok(firstWrite > 0, `reads, then writes (${got.seq})`);
        assert.ok(!got.seq.slice(firstWrite).includes('r'), `no size read after the first button went in: one layout for the batch (${got.seq})`);
        assert.strictEqual(got.a, '220px', 'a button still takes its select\'s width');
        assert.strictEqual(got.cFull, true, 'a full-width select\'s button is full width');
        assert.strictEqual(got.aHidden, false, 'a shown select\'s button shows');
        assert.strictEqual(got.eHidden, true, 'a select that is itself display:none: its button hides (the display read with the batch)');
        console.log(`ov-forms-one-layout-chrome: ${got.seq.split('r').length - 1} reads before ${got.seq.split('w').length - 1} inserts: one layout for the batch`);
    } catch (err) {
        failed = 1;
        console.error('ov-forms-one-layout-chrome FAILED:', err && err.message);
    } finally {
        await browser.close().catch(() => {});
        server.close();
        process.exit(failed);
    }
})();
