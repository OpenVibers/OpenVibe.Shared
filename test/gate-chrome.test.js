'use strict';
const serveCss = require('./helpers/serve-css');
// ov-gate.js (4.418.0; the owner 12-12: 18+ shown everywhere, blurred until a one-time confirmation that saves to the
// account and the device; modular for other gates), in a real headless Chrome against a fake Network:
//   1. an 18+ label (ov-labels) becomes the 18+ gate: blurred, loaded through the navbar's sibling address;
//   2. tapping the title asks in a popover; Not now keeps it covered and goes nowhere;
//   3. tapping the covered picture, Yes: saved on the account (PUT with the navbar's token) and the device, every 18+
//      thing on the page opens, and the tap carries on to the card's link;
//   4. the next page knows: nothing 18+ is covered; another gate (flashing lights) still is;
//   5. spoilers are one at a time; signed out it is this device only (no request); Escape answers Not now;
//   6. before Network serves confirmations (404), 18+ goes to the account's own flag (PUT /api/v1/me/adult);
//   7. on a phone the prompt is a sheet from the bottom.
//
//   node test/gate-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('gate-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const st = { confirmations: {}, puts: [], adultPuts: 0, old: false };
const card = (n, attrs) => `<a class="card" href="/s/${n}" ${attrs}><div class="thumb" data-ov-labels-media><img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='9'%3E%3Crect width='16' height='9' fill='%23e11d48'/%3E%3C/svg%3E" style="display:block;width:100%;aspect-ratio:16/9"></div><span class="title" id="t${n}">Stream ${n}</span></a>`;
function page({ signed }) {
    const session = signed ? `window.OpenVibeNavbar = { session: { token: 'tok', user: { subject_id: 'usr_x', username: 'me' }, apiBase: location.origin }, sibling: (n) => '/' + n };` : `window.OpenVibeNavbar = { sibling: (n) => '/' + n };`;
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{font:15px system-ui;background:#0b1220;color:#e6edf7;margin:0;padding:16px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}.card{display:grid;gap:6px;color:inherit;text-decoration:none}.thumb{border-radius:12px;overflow:hidden}</style>
<div class="grid">${card(1, 'data-ov-labels="18+"')}${card(2, 'data-ov-labels="nudity,18+"')}${card(3, 'data-ov-gate="flashing"')}${card(4, 'data-ov-gate="spoilers"')}${card(5, 'data-ov-gate="spoilers"')}${card(6, '')}</div>
<script>${session}</script><script src="/ov-labels.js"></script>`;
}
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/ov-labels.js' || u.pathname === '/ov-gate.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    if (u.pathname === '/' || u.pathname === '/out') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page({ signed: u.pathname === '/' })); }
    if (u.pathname.startsWith('/s/')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<h1>stream ${u.pathname.slice(3)}</h1>`); }
    if (u.pathname === '/api/v1/me/label-prefs') return json(200, { prefs: { nudity: 'show', language: 'show', graphic: 'show', '18+': 'show', flashing: 'show', spoilers: 'show' } });
    const authed = req.headers.authorization === 'Bearer tok';
    if (u.pathname === '/api/v1/me/confirmations' && req.method === 'GET') return st.old ? json(404, {}) : json(authed ? 200 : 401, { confirmations: st.confirmations });
    let m = /^\/api\/v1\/me\/confirmations\/([a-z0-9.-]+)$/.exec(u.pathname);
    if (m && req.method === 'PUT') {
        if (st.old) return json(404, {});
        st.puts.push({ kind: m[1], auth: req.headers.authorization || '' });
        st.confirmations[m[1]] = { confirmed_at: new Date().toISOString() };
        return json(200, { kind: m[1], confirmed: true });
    }
    if (u.pathname === '/api/v1/me/adult' && req.method === 'PUT') { st.adultPuts++; return json(200, { adult: true }); }
    if (u.pathname === '/api/v1/me/adult') return json(200, { adult: false });
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
    const browser = await h.launch({ tmpDir });
    const until = async (p, fn, ms = 10000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 80)); } };
    const states = (p) => p.evaluate(`[...document.querySelectorAll('.card')].map((c) => c.getAttribute('data-ov-gate-state') || '-').join(' ')`);
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await p.goto(base + '/', { maxMs: 5000 });

        // 1. Covered, from the label, through the navbar's sibling address.
        await until(p, `document.querySelectorAll('[data-ov-gate-state="locked"]').length === 5`);
        assert.equal(await states(p), 'locked locked locked locked locked -');
        assert.match(await p.evaluate(`getComputedStyle(document.querySelector('#t1').closest('.card').querySelector('img')).filter`), /blur/);
        assert.equal(await p.evaluate(`document.querySelector('#t1').closest('.card').querySelector('.ov-gate-badge').textContent`), '18+');

        // 2. The title: a popover beside it; Not now keeps it covered and stays here.
        await p.evaluate(`document.querySelector('#t1').click()`);
        const pop = await until(p, `(() => { const l = document.querySelector('.ov-gate-layer.is-open'); return l ? { title: l.querySelector('.ov-gate-title').textContent, foot: l.querySelector('.ov-gate-foot').textContent, sheet: l.classList.contains('is-sheet'), side: l.dataset.side || '', focus: document.activeElement && document.activeElement.className } : null; })()`);
        assert.equal(pop.title, 'Are you 18 or older?');
        assert.match(pop.foot, /this device and your OpenVibe account/);
        assert.equal(pop.sheet, false);
        assert.ok(['below', 'above', 'over'].includes(pop.side), 'beside the card');
        assert.equal(pop.focus, 'ov-gate-yes');
        await p.evaluate(`document.querySelector('.ov-gate-no').click()`);
        await until(p, `!document.querySelector('.ov-gate-layer')`);
        assert.equal(await p.evaluate('location.pathname'), '/');
        assert.match(await states(p), /^locked locked/);

        // 3. The covered picture, Yes: account + device, every 18+ thing opens, then on to the link.
        await p.evaluate(`document.querySelector('#t2').closest('.card').querySelector('.ov-gate-cover').click()`);
        await until(p, `!!document.querySelector('.ov-gate-layer.is-open')`);
        await p.evaluate(`document.querySelector('.ov-gate-yes').click()`);
        await until(p, `location.pathname === '/s/2'`);
        assert.deepEqual(st.puts, [{ kind: 'adult', auth: 'Bearer tok' }]);

        // 4. The next page knows; the other gate still asks.
        await p.goto(base + '/', { maxMs: 5000 });
        await until(p, `document.querySelectorAll('[data-ov-gate-state]').length === 5 && !!window.OVGate`);
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(await states(p), 'open open locked locked locked -');
        assert.equal(await p.evaluate(`JSON.parse(localStorage.getItem('ov_gates_v1')).adult.v`), 1);
        assert.equal(await p.evaluate(`document.querySelector('#t3').closest('.card').querySelector('.ov-gate-badge svg') ? 'bolt' : ''`), 'bolt');

        // 5. Spoilers: this one only. Escape is Not now.
        await p.evaluate(`document.querySelector('#t4').click()`);
        await until(p, `!!document.querySelector('.ov-gate-layer.is-open')`);
        assert.equal(await p.evaluate(`document.querySelector('.ov-gate-foot').textContent`), 'Only this one.');
        await p.evaluate(`document.querySelector('.ov-gate-yes').click()`);
        await until(p, `location.pathname === '/s/4'`);
        await p.goto(base + '/', { maxMs: 5000 });
        await until(p, `!!window.OVGate && document.querySelectorAll('[data-ov-gate-state]').length === 5`);
        await new Promise((r) => setTimeout(r, 200));
        assert.equal(await states(p), 'open open locked locked locked -', 'a spoiler is shown one at a time, never remembered');
        await p.evaluate(`document.querySelector('#t3').click()`);
        await until(p, `!!document.querySelector('.ov-gate-layer.is-open')`);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await until(p, `!document.querySelector('.ov-gate-layer')`);
        assert.equal(await p.evaluate('location.pathname'), '/');

        // 5b. Signed out, a fresh device: this device only, no request.
        const q = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await q.goto(base + '/out', { maxMs: 5000 });
        await until(q, `document.querySelectorAll('[data-ov-gate-state="locked"]').length === 5`);
        await q.evaluate(`document.querySelector('#t1').click()`);
        await until(q, `!!document.querySelector('.ov-gate-layer.is-open')`);
        assert.match(await q.evaluate(`document.querySelector('.ov-gate-foot').textContent`), /this device\. Sign in/);
        await q.evaluate(`document.querySelector('.ov-gate-yes').click()`);
        await until(q, `location.pathname === '/s/1'`);
        assert.equal(st.puts.length, 1, 'nothing sent for a signed-out visitor');

        // 6. Network without confirmations yet: 18+ goes to the account's own flag.
        st.old = true; st.confirmations = {};
        const r = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await r.goto(base + '/', { maxMs: 5000 });
        await until(r, `document.querySelectorAll('[data-ov-gate-state="locked"]').length === 5`);
        await r.evaluate(`document.querySelector('#t1').click()`);
        // 7. On a phone: a sheet.
        const sheet = await until(r, `(() => { const l = document.querySelector('.ov-gate-layer.is-open'); return l ? (l.classList.contains('is-sheet') ? 'sheet' : 'popover') : null; })()`);
        assert.equal(sheet, 'sheet');
        await r.evaluate(`document.querySelector('.ov-gate-yes').click()`);
        await until(r, `location.pathname === '/s/1'`);
        await new Promise((res) => setTimeout(res, 200));
        assert.equal(st.adultPuts, 1, 'the account flag, before confirmations exist');
        console.log('gate-chrome: 18+ label covered via the sibling address; Not now stays; Yes saves to the account and device, opens all 18+, carries on to the link; the next page knows; spoilers one at a time; signed out device-only; Escape; the old account flag; a sheet on phones');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
