'use strict';
const serveCss = require('./helpers/serve-css');
// OVConnectors, the 12-22 recheck of #954: a card's note button (YouTube's "Retry") and the add tile run once per tap.
// A double click ran Retry twice (two POSTs to the place's retry), and a slow Retry took a second tap, also after a
// status poll redrew the card while the first was out. Now: the second click of a double click runs nothing; while a
// run's promise is out its button is busy (aria-busy) and a tap runs nothing, on every card drawn for that place
// meanwhile; when it settles (kept or refused) a tap runs again. Round 2: a card the Retry redrew before its first await,
// an add tile a poll redrew while add was out, and a ⋯ action (Reconnect) run again from a reopened menu each ran a
// second time; now each is busy and runs nothing until the first settles. Real pointer in headless Chrome, 390 and 1280.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('connectors-once-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const page = `<!doctype html><html lang="en" data-theme-mode="dark"><head><meta charset="utf-8"><title>Connectors</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{--bg-primary:#0b0f19;--bg-secondary:#131c2e;--bg-tertiary:#182238;--bg-card:#131c2e;--text-primary:#e6edf7;--text-secondary:#96a7c2;--border:#26344d;--accent:#2dd4bf}</style></head>
<body style="margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:14px system-ui"><div id="list"></div>
<script src="/ov-connectors.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (u.pathname === '/ov-connectors.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-connectors.js'))); }
    res.writeHead(404); return res.end();
});

const SETUP = `(async () => {
    window.calls = [];
    // each Retry's answer waits until the test settles it (ok or refused)
    window.answers = [];
    window.mode = 'sync';
    const retry = (it) => { calls.push('retry:' + it.id); if (mode === 'sync') return undefined; if (mode === 'redraw') draw(); return new Promise((ok, no) => answers.push({ ok, no })); };
    // round 2: the add tile and a menu action can be slow too
    window.addMode = 'sync';
    const add = () => { calls.push('add'); if (addMode === 'sync') return undefined; return new Promise((ok, no) => answers.push({ ok, no })); };
    const reconnect = (it) => { calls.push('reconnect:' + it.id); return new Promise((ok, no) => answers.push({ ok, no })); };
    window.items = () => [
        { id: 13, connector: 'youtube', title: 'YouTube', account: '@someone', state: 'bad', on: true,
          note: { tone: 'bad', text: 'YouTube has not enabled live streaming on this channel yet.', action: { label: 'Retry', run: retry } },
          actions: [{ id: 'reconnect', label: 'Reconnect', run: reconnect }] },
    ];
    window.draw = () => OVConnectors.render(document.getElementById('list'), items(), { onToggle: () => Promise.resolve(), add: { label: 'Add a platform', connectors: ['twitch'], run: add } });
    draw();
    for (let i = 0; i < 200 && !document.getElementById('ov-connectors-css')?.sheet; i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 450));
    return true;
})()`;

/** The centre of the element `sel` once it stands still (the cards rise in). */
async function centre(p, sel) {
    return p.evaluate(`(async () => {
        const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const place = () => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
        let was = place(), still = 0;
        for (let i = 0; i < 120 && still < 3; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const now = place(); still = now[0] === was[0] && now[1] === was[1] ? still + 1 : 0; was = now;
        }
        return was;
    })()`);
}
/** A real pointer click; `count` 2 is the second click of a double click (what a browser sends for it). */
async function click(p, sel, count) {
    const at = await centre(p, sel);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await p.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: count || 1, pointerType: 'mouse' });
    }
}
const dbl = async (p, sel) => { await click(p, sel, 1); await click(p, sel, 2); };
const settle = (p) => p.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))');
const RETRY = '.ovcx-note-act';
const count = (p, what) => p.evaluate(`calls.filter((c) => c === ${JSON.stringify(what)}).length`);
const busy = (p) => p.evaluate(`document.querySelector('${RETRY}').getAttribute('aria-busy') === 'true'`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-connectors-once-')) });
    try {
        for (const width of [390, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            await p.goto(base + '/', { maxMs: 6000 });
            assert.ok(await p.evaluate(SETUP));

            // a double click on Retry (a run that returns nothing) and on the add tile: each runs once
            await dbl(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 1, `${width}: a double click on Retry runs it once`);
            await dbl(p, '.ovcx-add'); await settle(p);
            assert.strictEqual(await count(p, 'add'), 1, `${width}: a double click on the add tile runs it once`);
            // a later single tap runs again
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 2, `${width}: a later tap on Retry runs it`);

            // a slow Retry: busy until its answer, a second tap runs nothing, also on the card a poll redrew meanwhile
            await p.evaluate(`calls.length = 0; mode = 'slow'`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 1, `${width}: a tap on a slow Retry runs it`);
            assert.ok(await busy(p), `${width}: Retry is busy while its answer is out`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 1, `${width}: a second tap while Retry is out runs nothing`);
            await p.evaluate('draw()'); await settle(p);
            assert.ok(await busy(p), `${width}: the card a poll redrew while Retry is out is busy too`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 1, `${width}: a tap on the redrawn card while Retry is out runs nothing`);
            await p.evaluate('answers.shift().ok()'); await settle(p);
            assert.ok(!(await busy(p)), `${width}: Retry is idle once its answer came`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 2, `${width}: a tap after the answer runs Retry again`);
            // a refused Retry frees its button too
            await p.evaluate('answers.shift().no(new Error("refused"))'); await settle(p);
            assert.ok(!(await busy(p)), `${width}: a refused Retry frees its button`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 3, `${width}: a tap after a refused Retry runs it again`);
            await p.evaluate('answers.shift().ok()'); await settle(p);

            // round 2: a Retry that redraws its card (Connecting…) before its first await: the card it drew is busy
            await p.evaluate(`calls.length = 0; mode = 'redraw'`);
            await click(p, RETRY); await settle(p);
            assert.ok(await busy(p), `${width}: the card a Retry redrew while it starts is busy`);
            await click(p, RETRY); await settle(p);
            assert.strictEqual(await count(p, 'retry:13'), 1, `${width}: a tap on the card a Retry redrew runs nothing`);
            await p.evaluate('answers.shift().ok()'); await settle(p);
            assert.ok(!(await busy(p)), `${width}: that card is idle once the answer came`);

            // round 2: a slow add tile, a poll redraws the list: the new tile is busy and a tap runs nothing
            await p.evaluate(`calls.length = 0; mode = 'sync'; addMode = 'slow'`);
            await click(p, '.ovcx-add'); await settle(p);
            await p.evaluate('draw()'); await settle(p);
            assert.strictEqual(await p.evaluate(`document.querySelector('.ovcx-add').getAttribute('aria-busy')`), 'true', `${width}: the add tile a poll redrew while add is out is busy`);
            await click(p, '.ovcx-add'); await settle(p);
            assert.strictEqual(await count(p, 'add'), 1, `${width}: a tap on the redrawn add tile while add is out runs nothing`);
            await p.evaluate('answers.shift().ok()'); await settle(p);
            await click(p, '.ovcx-add'); await settle(p);
            assert.strictEqual(await count(p, 'add'), 2, `${width}: a tap after add settled runs it again`);
            await p.evaluate(`answers.shift().ok(); addMode = 'sync'`); await settle(p);

            // round 2, the twin path: a slow ⋯ action (Reconnect), the menu opened again (on a redrawn card too): it runs once
            const ITEM = '.ovcx-menu [data-ovcx-action="reconnect"]';
            await click(p, '.ovcx-more'); await settle(p);
            await click(p, ITEM); await settle(p);
            assert.strictEqual(await count(p, 'reconnect:13'), 1, `${width}: a tap on Reconnect runs it`);
            await p.evaluate('draw()'); await settle(p);
            await click(p, '.ovcx-more'); await settle(p);
            assert.strictEqual(await p.evaluate(`document.querySelector('${ITEM}').getAttribute('aria-busy')`), 'true', `${width}: Reconnect is busy while it is out, on the redrawn card`);
            await click(p, ITEM); await settle(p);
            assert.strictEqual(await count(p, 'reconnect:13'), 1, `${width}: a second Reconnect while the first is out runs nothing`);
            await p.evaluate('answers.shift().ok()'); await settle(p);
            assert.ok(await p.evaluate(`!document.querySelector('${ITEM}').hasAttribute('aria-busy')`), `${width}: Reconnect is idle once its answer came`);
            await click(p, ITEM); await settle(p);
            assert.strictEqual(await count(p, 'reconnect:13'), 2, `${width}: a tap after the answer runs Reconnect again`);
            await p.evaluate('answers.shift().ok()'); await settle(p);
            // nothing spills past a phone's screen
            assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= innerWidth`), `${width}: no sideways scroll`);
            await p.close();
        }
        console.log('connectors-once-chrome: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
