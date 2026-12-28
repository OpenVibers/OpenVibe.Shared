'use strict';
/**
 * The not-found page (kit.gone) in a real browser, 12-28: its buttons cut the lower part of their letters ("Every model" read
 * "Everv", "Rankings" read "Rankinas"), because a label trimmed to its capitals was also cut at its box; and on a site whose own
 * CSS gives every input a margin, the search field stood above the middle of its box.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const kit = require('../kit');

if (!h.findChrome || !h.findChrome()) { console.log('kit-gone-letters-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const css = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
const body = kit.gone({
    status: 404, title: 'Not found', text: 'Nothing lives here.',
    actions: [{ label: 'Every model', href: '/', primary: true }, { label: 'Browse my long page', href: '/a' }, { label: 'Rankings', href: '/b' }],
    search: { action: '/search', placeholder: 'Search pages' },
});
// A site's own rules for every input, as OpenVibe.Exchange has them.
const site = 'body{margin:0;padding:16px;font:16px/1.6 system-ui,sans-serif}input[type=search],input{margin:0 0 17px;min-height:44px;padding:8px 13px}';
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title><style>${css}</style><style>${site}</style><body>${body}</body></html>`;

const measure = `(() => {
    const labels = [...document.querySelectorAll('.ovk-gone-ways > .ovk-btn > span')].filter((e) => e.textContent.trim() && !e.querySelector('svg'));
    const below = (e) => { // how far the letters reach under the baseline, and how much room the box leaves there
        const c = getComputedStyle(e), k = document.createElement('canvas').getContext('2d'); k.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
        const m = k.measureText(e.textContent.trim()); return { text: e.textContent.trim(), needs: m.actualBoundingBoxDescent, room: parseFloat(c.paddingBottom), overflow: c.overflowY };
    };
    const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
    const box = document.querySelector('.ovk-gone-find-box'), input = box.querySelector('input');
    return { labels: labels.map(below), off: Math.abs(mid(box) - mid(input)), height: box.getBoundingClientRect().height, wide: document.documentElement.scrollWidth, w: innerWidth };
})()`;

(async () => {
    const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page); });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-gone-letters-'));
    let browser;
    try {
        await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
        browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'] });
        for (const width of [390, 1280]) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 844 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 7000 });
            const m = await p.evaluate(measure);
            const at = `${width}: ${JSON.stringify(m)}`;
            assert.equal(m.labels.length, 3, at);
            for (const l of m.labels) if (l.overflow !== 'visible') assert.ok(l.room >= l.needs, `"${l.text}" keeps its letters whole, ${at}`);
            assert.ok(m.off <= 1, `the search field stands in the middle of its box, ${at}`);
            assert.ok(m.height <= 52, `and does not stretch it, ${at}`);
            assert.ok(m.wide <= m.w, at);
            await context.dispose();
        }
        console.log('kit-gone-letters-chrome: whole letters and a centred search field at 390 and 1280 px');
    } finally {
        if (browser) await browser.close();
        await new Promise((ok) => server.close(ok));
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
