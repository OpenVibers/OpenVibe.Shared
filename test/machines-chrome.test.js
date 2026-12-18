'use strict';
const serveCss = require('./helpers/serve-css');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('machines-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
  if (req.url === '/machines.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'machines.js'))); }
  // No computer can run this (12-11, UI note #473): an empty list for the /none page.
  if (req.url.startsWith('/none-api/api/v1/machines')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ machines: [] })); }
  if (req.url === '/none') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><meta charset="utf-8"><form><div data-ov-machines data-needs="browser" data-name="machine" data-api-base="http://127.0.0.1:${server.address().port}/none-api"></div><button class="oc-button" type="submit">Start the party</button></form><script>window.OpenVibeNavbar={session:{token:"fixture"}}</script><script src="/machines.js"></script>`); }
  if (req.url.startsWith('/api/v1/machines')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ machines: [{ id: 'dev_1', principal_id: 'lnk_01J8Z4N0A1B2C3D4E5F6G7H8J0', name: 'Studio', kind: 'onboard', system: 'Linux', online: true, roles: ['ai.host'] }] })); }
  // The bar signs in a moment after the page (4.261.0: openvibe.actor/you said "Sign in to choose a computer" while signed in).
  if (req.url === '/late') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><meta charset="utf-8"><form><div data-ov-machines data-needs="models" data-name="machine" data-api-base="http://127.0.0.1:${server.address().port}"></div></form><script>window.OpenVibeNavbar={session:{token:null}};setTimeout(function(){window.OpenVibeNavbar.session.token='late';document.dispatchEvent(new CustomEvent('openvibe-navbar-auth',{detail:{}}));},700);</script><script src="/machines.js"></script>`); }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/kit.css"><form><div data-ov-machines data-needs="models" data-name="machine" data-principal-name="principal" data-auto-label="Auto" data-value="dev_old" data-api-base="http://127.0.0.1:${server.address().port}"></div></form><script>window.OpenVibeNavbar={session:{token:"fixture"}}</script><script src="/machines.js"></script>`);
});
(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-machines-'));
  const browser = await h.launch({ tmpDir });
  try {
    const page = await h.openPage(browser, await browser.newContext(), { width: 800, height: 700 });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
    const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await until(`Array.from(document.querySelectorAll('.ovk-row strong')).some((n) => n.textContent === 'Studio')`));
    assert.equal(await page.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'dev_old', 'initial choice is preserved');
    assert.equal(await page.evaluate(`document.querySelector('input[type=hidden][name=principal]').value`), '', 'unlisted selections keep a blank mapped value');
    assert.ok(await until(`Array.from(document.querySelectorAll('.ovk-row strong')).some((n) => n.textContent === 'Auto')`));
    await page.evaluate(`document.querySelector('input[type=radio][value="dev_1"]').click()`);
    assert.equal(await page.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'dev_1');
    assert.equal(await page.evaluate(`document.querySelector('input[type=hidden][name=principal]').value`), 'lnk_01J8Z4N0A1B2C3D4E5F6G7H8J0');
    // Signed in a moment late: the picker waits for the bar, then lists the computers; never "Sign in" for a person.
    const late = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
    await late.goto(`http://127.0.0.1:${server.address().port}/late`, { maxMs: 5000 });
    const untilLate = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await late.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilLate(`Array.from(document.querySelectorAll('.ovk-row strong')).some((n) => n.textContent === 'Studio')`), 'the computers, once the bar signed in');
    assert.ok(!(await late.evaluate(`document.body.textContent.includes('Sign in to choose a computer')`)), 'no "Sign in" for a person signed in late');
    // No computer can run this and nothing picks: Start rests, quiet; Add a computer is the action (UI note #473).
    const none = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
    await none.goto(`http://127.0.0.1:${server.address().port}/none`, { maxMs: 5000 });
    const untilNone = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await none.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilNone(`document.querySelector('[data-ov-machines]').dataset.state === 'none'`), 'the picker says none');
    assert.equal(await none.evaluate(`document.querySelector('button[type=submit]').disabled`), true, 'Start rests while no computer can run it');
    assert.equal(await none.evaluate(`document.querySelector('button[type=submit]').classList.contains('is-quiet')`), true);
    assert.equal(await none.evaluate(`document.querySelector('.ovmc-add a').classList.contains('ovk-btn--primary')`), true, 'Add a computer is the main action');
    console.log('machines-chrome: ok');
  } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
