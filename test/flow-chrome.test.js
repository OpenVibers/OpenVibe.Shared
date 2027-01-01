'use strict';
const serveCss = require('./helpers/serve-css');
// OVFlow (ov-flow.js, 2027-01-01; the owner: "configure the bandwidth limits and preview … easily with nice visuals"):
// the stream in on the left, the machine, one line to each place as thick as it uses in the platform's colour; from 8
// places on the ones that need a look come first and the rest are one group. Dragging the limit, the arrow keys and the
// number field all send `limit` and show at once what would happen; a press on a place sends `place`, its switch
// `toggle`. 1, 3, 12 and 40 places at 390 and 1280, dark and light: no sideways scroll, 44 px targets, 12 px type or
// more. Nothing moves while the page is hidden, Off stops the lines, and 12 places cost a throttled phone-like main
// thread under 2 %. Real headless Chrome. OV_FLOW_SHOTS=<dir> keeps a screenshot of each picture.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('flow-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const exp = require(path.join(ROOT, 'package.json')).exports || {};
assert.strictEqual(exp['./ov-flow'], './ov-flow.js');
assert.strictEqual(exp['./ov-flow.css'], './ov-flow.css');
const files = require('../files');
assert.ok(files.BROWSER.includes('ov-flow.js') && files.STYLES.includes('ov-flow.css'), 'both files are served');

const TOKENS = {
    dark: '--bg-primary:#0b0f19;--bg-secondary:#131c2e;--bg-tertiary:#182238;--bg-card:#131c2e;--text-primary:#e6edf7;--text-secondary:#96a7c2;--text-muted:#6b7a93;--border:#26344d;--accent:#2dd4bf;--warning:#f59e0b',
    light: '--bg-primary:#f7f9fc;--bg-secondary:#ffffff;--bg-tertiary:#eef2f7;--bg-card:#ffffff;--text-primary:#0f172a;--text-secondary:#475569;--text-muted:#64748b;--border:#d5dde8;--accent:#0d9488;--warning:#b45309',
};
const page = (mode, motion) => `<!doctype html><html lang="en" data-theme-mode="${mode}"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><title>Flow</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>:root{${TOKENS[mode]}}</style></head>
<body style="margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:14px system-ui"><div id="flow"></div>
<script src="/ov-flow.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/(dark|light)(?:-(off))?$/.exec(u.pathname);
    if (m) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(m[1], m[2])); }
    if (u.pathname === '/ov-flow.js' || u.pathname === '/ov-connectors.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

// fake places: the OpenVibe feed, then the person's order; every fifth one retries, the last two wait
const SETUP = (n) => `(async () => {
    if (window.picture) window.picture.destroy();
    const icons = ['rtmp', 'twitch', 'kick', 'youtube', 'tiktok', 'facebook', 'x', 'srt'];
    const places = [{ id: 'feed', name: 'OpenVibe', icon: 'openvibe', state: 'live', mbps: 4, wants: 4 }];
    for (let i = 1; i < ${n}; i++) places.push({ id: 'p' + i, name: i === 2 ? 'A channel with a very long name that goes on' : icons[i % icons.length].replace(/^./, (c) => c.toUpperCase()) + ' ' + i, icon: icons[i % icons.length],
        state: i >= 10 && i >= ${n} - 2 ? 'waits' : i % 5 === 0 ? 'retry' : 'live', mbps: i >= 10 && i >= ${n} - 2 ? 0 : 2 + (i % 3), wants: 2 + (i % 3), why: i >= ${n} - 2 ? 'Over your limit' : '' });
    window.events = [];
    const host = document.getElementById('flow');
    if (!window.heard) for (const t of ['limit', 'place', 'toggle']) host.addEventListener(t, (e) => events.push([t, e.detail]));
    window.heard = true;
    window.picture = OVFlow.mount(host, { source: { name: 'OBS', icon: 'video' }, machine: { name: 'My PC', icon: 'computer' }, places, limit: 40, measured: 50, history: [10, 14, 12, 18, 20, 19, 22] });
    for (let i = 0; i < 200 && !(document.getElementById('ov-flow-css')?.sheet && window.OVConnectors); i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return places.length;
})()`;

const MEASURE = `(() => {
    const rows = [...document.querySelectorAll('.ovfl-stage .ovfl-row')];
    const text = [...document.querySelectorAll('.ovfl *:not(.ovfl-sr *)')].filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && e.getBoundingClientRect().width);
    const targets = [...document.querySelectorAll('.ovfl-place, .ovfl-sw, .ovfl-range, .ovfl-num')].map((b) => b.getBoundingClientRect()).filter((r) => r.width && (r.height < 44 || r.width < 44));
    const lines = [...document.querySelectorAll('.ovfl-out .ovfl-line')];
    return {
        docW: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        wide: [...document.querySelectorAll('.ovfl *:not(.ovfl-sr *)')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).slice(0, 3).map((e) => e.className),
        rows: rows.map((r) => r.dataset.id), lines: lines.length, group: (document.querySelector('.ovfl-group .ovfl-name') || {}).textContent || '',
        small: text.map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((s) => s < 12).length, targets: targets.length,
        twitch: (() => { const i = rows.findIndex((r) => r.dataset.id === 'p1'); return i < 0 ? null : getComputedStyle(lines[i].querySelector('path')).stroke; })(),
        widths: lines.map((l) => +l.querySelector('path').getAttribute('stroke-width')),
        lineH: document.querySelector('.ovfl-out').getBoundingClientRect().height, rowsH: document.querySelector('.ovfl-stage .ovfl-rows').getBoundingClientRect().height,
        words: document.querySelector('.ovfl-words').textContent, table: document.querySelectorAll('.ovfl-sr tr').length,
        runs: document.querySelectorAll('.ovfl-run').length,
    };
})()`;

// the beads' places now and 1.1 s later: [moved, ticks seen]
const MOVES = `(async () => {
    const at = () => [...document.querySelectorAll('.ovfl-run')].map((r) => getComputedStyle(r).strokeDashoffset).join();
    const a = at(); await new Promise((r) => setTimeout(r, 1100)); return a !== at();
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-flow-')) });
    const shots = process.env.OV_FLOW_SHOTS;
    try {
        for (const width of [390, 1280]) {
            for (const mode of ['dark', 'light']) {
                const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
                await p.goto(`${base}/${mode}`, { maxMs: 6000 });
                for (const n of [1, 3, 12, 40]) {
                    assert.strictEqual(await p.evaluate(SETUP(n)), n);
                    const m = await p.evaluate(MEASURE);
                    const at = `${width} ${mode} ${n}:`;
                    if (shots) fs.writeFileSync(path.join(shots, `flow-${width}-${mode}-${n}.png`), Buffer.from((await p.send('Page.captureScreenshot', { captureBeyondViewport: true })).data, 'base64'));
                    assert.ok(m.docW <= m.cw, `${at} no sideways scroll (${m.docW} > ${m.cw}) ${JSON.stringify(m.wide)}`);
                    assert.deepStrictEqual(m.wide, [], `${at} everything inside the screen`);
                    assert.strictEqual(m.small, 0, `${at} no type under 12 px`);
                    assert.strictEqual(m.targets, 0, `${at} every target 44 px`);
                    assert.strictEqual(m.rows[0], 'feed', `${at} the OpenVibe feed first`);
                    assert.strictEqual(m.table, n + 1, `${at} a table row for every place`);
                    assert.ok(Math.abs(m.lineH - m.rowsH) < 1, `${at} the lines are as tall as the places (${m.lineH} / ${m.rowsH})`);
                    if (n < 8) {
                        assert.strictEqual(m.rows.length, n, `${at} every place its own line`);
                        assert.strictEqual(m.group, '');
                    } else {
                        assert.strictEqual(m.rows.length, 7, `${at} six places and one group`);
                        assert.strictEqual(m.group, `${n - 6} more`);
                        // the ones that need a look on top: the retrying ones (5, 10 …) and the two that wait, after the feed
                        const look = [...new Set(['p5', 'p10', 'p15', 'p20', 'p25', 'p30', 'p35', `p${n - 2}`, `p${n - 1}`])].filter((id) => +id.slice(1) < n).slice(0, 5);
                        assert.deepStrictEqual(m.rows.slice(1, 1 + look.length), look, `${at} the ones that need a look come first`);
                    }
                    assert.strictEqual(m.lines, m.rows.length, `${at} one line a row`);
                    if (n === 3 || n === 12) assert.strictEqual(m.twitch, 'rgb(145, 70, 255)', `${at} a line in its platform's colour`);
                    assert.ok(m.widths[0] > 3 && m.widths.every((w) => w <= 16), `${at} lines as thick as they use, never wider than 16 px`);
                    assert.ok(m.runs > 0, `${at} a sending line has its beads`);
                }
                await p.close();
            }
        }

        // the limit: drag, arrow keys and the number field do the same; what would happen shows at once
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await p.goto(`${base}/dark`, { maxMs: 6000 });
        await p.evaluate(SETUP(12));
        const box = await p.evaluate(`(() => { const r = document.querySelector('.ovfl-range').getBoundingClientRect(); return [r.left, r.right, r.top + r.height / 2]; })()`);
        const mouse = (type, x) => p.send('Input.dispatchMouseEvent', { type, x, y: box[2], button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
        const thumbX = await p.evaluate(`(() => { const r = document.querySelector('.ovfl-range'); return ${box[0]} + 14 + (${box[1] - box[0]} - 28) * r.value / r.max; })()`);
        await mouse('mousePressed', thumbX);
        await mouse('mouseMoved', box[0] + (box[1] - box[0]) * 0.3);
        const mid = await p.evaluate(`({ events: events.slice(), words: document.querySelector('.ovfl-words').textContent, would: document.querySelectorAll('.ovfl-row.is-would').length, group: document.querySelector('.ovfl-group .ovfl-rate').textContent })`);
        await mouse('mouseReleased', box[0] + (box[1] - box[0]) * 0.3);
        const lim = await p.evaluate('events.filter((e) => e[0] === "limit")');
        assert.ok(mid.events.length && mid.events.every((e) => e[0] === 'limit' && e[1].done === false), 'while dragging: limit, not done');
        assert.ok(lim.length > mid.events.length && lim[lim.length - 1][1].done === true, 'at the end: limit, done');
        const v = lim[lim.length - 1][1].limit;
        assert.ok(v > 8 && v < 20, `the handle moved to about a third (${v})`);
        assert.ok(mid.words.startsWith(`${mid.events[mid.events.length - 1][1].limit} Mbit/s: `) && / wait/.test(mid.words), `the words say at once what would happen: ${mid.words}`);
        assert.ok(mid.would > 0 || /would wait/.test(mid.group), 'the places that would wait are marked');
        const both = () => p.evaluate(`[document.querySelector('.ovfl-range').value, document.querySelector('.ovfl-num').value].map(Number)`);
        assert.deepStrictEqual(await both(), [v, v], 'the field says what the handle was dragged to');
        const keys = await p.evaluate(`(() => { events.length = 0; const r = document.querySelector('.ovfl-range'); r.focus(); return r.value; })()`);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        const k = await p.evaluate('events.slice()');
        assert.ok(k.some((e) => e[0] === 'limit' && e[1].limit === +keys + 0.5), `an arrow key moves the limit by half a Mbit/s (${JSON.stringify(k)})`);
        const f = await p.evaluate(`(async () => { events.length = 0; const n = document.querySelector('.ovfl-num'); n.focus(); n.value = '6'; n.dispatchEvent(new Event('change', { bubbles: true }));
            return { ev: events.slice(), words: document.querySelector('.ovfl-words').textContent, h: n.getBoundingClientRect().height }; })()`);
        assert.deepStrictEqual(f.ev, [['limit', { limit: 6, done: true }]], 'the number field sends the limit');
        assert.ok(f.words.startsWith('6 Mbit/s: only the OpenVibe feed goes, '), `6 Mbit/s: only the feed goes (${f.words})`);
        assert.deepStrictEqual(await both(), [6, 6], 'the handle stands where the field says');
        await p.evaluate(`(() => { events.length = 0; document.querySelector('.ovfl-range').focus(); })()`);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        const after = await p.evaluate('events.slice()');
        assert.ok(after.length && after.every((e) => e[1].limit === 6.5), `the next step starts from the typed limit (${JSON.stringify(after)})`);
        assert.deepStrictEqual(await both(), [6.5, 6.5], 'both say the stepped limit');
        // a press on a place, its switch, and the group opens
        const r = await p.evaluate(`(async () => { events.length = 0; const row = document.querySelectorAll('.ovfl-stage .ovfl-row')[1];
            row.querySelector('.ovfl-place').click(); row.querySelector('.ovfl-sw').click();
            const g = document.querySelector('.ovfl-group .ovfl-place'); g.focus(); g.click();
            const more = document.querySelector('.ovfl-more');
            return { ev: events.slice(), id: row.dataset.id, open: document.querySelector('.ovfl-group .ovfl-place').getAttribute('aria-expanded'), more: more.hidden ? 0 : more.children.length,
                focus: document.activeElement.classList.contains('ovfl-place') && !!document.activeElement.closest('.ovfl-group') }; })()`);
        assert.deepStrictEqual(r.ev, [['place', { id: r.id }], ['toggle', { id: r.id, on: false }]], 'place and toggle events');
        assert.strictEqual(r.open, 'true');
        assert.strictEqual(r.more, 6, 'the group opens to the other six');
        assert.ok(r.focus, 'the focus stays on the group through the redraw');
        // the beads move while it sends; nothing moves while the page is hidden, and they go on when it is back
        assert.ok(await p.evaluate(MOVES), 'a sending line moves');
        const still = await p.evaluate(`(async () => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
            await new Promise((r) => setTimeout(r, 300)); return document.getElementById('flow').hasAttribute('data-ovfl-still'); })()`);
        assert.ok(still, 'hidden: the picture says it holds still');
        assert.strictEqual(await p.evaluate(MOVES), false, 'hidden: no line moves');
        await p.evaluate(`(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); })()`);
        assert.ok(await p.evaluate(MOVES), 'shown again: the lines move again');
        await p.close();

        // 12 places on a phone-like processor (4× slower): under 2 % of its main thread
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await q.goto(`${base}/dark`, { maxMs: 6000 });
        await q.evaluate(SETUP(12));
        await q.send('Performance.enable', {});
        await q.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await new Promise((ok) => setTimeout(ok, 500));
        // the lowest of three windows: another job on the same machine can only add to one of them
        const win = async () => { const a = await q.metrics(); await new Promise((ok) => setTimeout(ok, 3000)); const b = await q.metrics();
            return { share: (b.TaskDuration - a.TaskDuration) / (b.Timestamp - a.Timestamp), layouts: b.LayoutCount - a.LayoutCount, styles: b.RecalcStyleCount - a.RecalcStyleCount }; };
        const w1 = await win(), w2 = await win(), w3 = await win();
        const share = Math.min(w1.share, w2.share, w3.share);
        assert.ok(share < 0.02, `12 places use ${(share * 100).toFixed(2)} % of a phone-like main thread`);
        assert.ok(Math.min(w1.layouts, w2.layouts) <= 1, `moving lines lay nothing out (${w1.layouts}, ${w2.layouts})`);
        assert.ok(Math.min(w1.styles, w2.styles) <= 8, `two steps a second, not a restyle every frame (${w1.styles}, ${w2.styles} in 3 s)`);
        console.log(`flow-chrome: 12 places, ${(share * 100).toFixed(2)} % of a 4x-throttled main thread`);
        await q.close();

        // motion Off: the lines stand still, everything else is there
        const o = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await o.goto(`${base}/light-off`, { maxMs: 6000 });
        await o.evaluate(SETUP(3));
        const off = await o.evaluate(MEASURE);
        assert.strictEqual(await o.evaluate(MOVES), false, 'Off: no line moves');
        assert.ok(off.lines === 3 && off.runs > 0, 'Off: the lines and their beads are there');
        await o.close();
        console.log('flow-chrome: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
