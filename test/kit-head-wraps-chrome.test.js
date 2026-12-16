'use strict';
// The kit's page head on a phone (4.445.0; Codex's UI notes #1349 and #1350, Exchange at 390 px): a worded button beside
// the title left the line under it 157 px and cut it at "beside what each mod…", and a two-sentence line was cut at its
// third line. In a real headless Chrome at 390 px:
// - a head whose tools hold a worded button puts them on their own row under the title; the line shows whole;
// - a head with an icon button keeps one row;
// - a two-sentence line (143 characters) beside a small badge shows whole.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-head-wraps-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const heads = [
    kit.head({ title: 'Rankings', sub: 'What people prefer, by the kind of work asked, beside what each model costs and how fast it answers.', actions: ['<a class="ovk-btn ovk-btn--quiet" href="/arena">Enter the Arena</a>'], sticky: false }),
    kit.head({ title: 'Your machines', sub: 'Every computer you lent, and who uses it.', actions: [kit.iconButton({ href: '/new', icon: 'plus', label: 'Add a computer' })], sticky: false }),
    kit.head({ title: 'Uncensored', sub: 'Models that answer what filtered models refuse, through one OpenAI-compatible API. For adults who opt in, with the same floor on every request.', actions: ['<span class="ovk-badge ovk-badge--bad">18+</span>'], sticky: false }),
];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Heads</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css"></head>
<body style="margin:0;padding:0 16px">${heads.map((x, i) => `<section id="h${i}">${x}</section>`).join('')}</body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/kit.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'kit.css'))); }
    res.writeHead(404); return res.end();
});

const STATE = `[0, 1, 2].map((i) => { const s = document.getElementById('h' + i); const id = s.querySelector('.ovk-head-id').getBoundingClientRect(); const tools = s.querySelector('.ovk-head-tools').getBoundingClientRect(); const sub = s.querySelector('.ovk-sub');
    return { idTop: Math.round(id.top), idBottom: Math.round(id.bottom), idW: Math.round(id.width), toolsTop: Math.round(tools.top), whole: sub.scrollHeight <= sub.clientHeight + 1, subW: Math.round(sub.getBoundingClientRect().width) }; })`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kit-head-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await p.goto(`${base}/`);
        const [worded, icon, badge] = await p.evaluate(STATE);
        assert.ok(worded.toolsTop >= worded.idBottom - 1, `a worded button goes under the title (${JSON.stringify(worded)})`);
        assert.ok(worded.subW >= 300, `the line takes the row (${worded.subW} px)`);
        assert.ok(worded.whole, 'and shows whole');
        assert.ok(icon.toolsTop < icon.idBottom, `an icon button keeps one row (${JSON.stringify(icon)})`);
        assert.ok(badge.toolsTop < badge.idBottom, 'a small badge keeps one row');
        assert.ok(badge.whole, `a two-sentence line shows whole (${JSON.stringify(badge)})`);
        console.log('kit-head-wraps-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
