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
const held = [];
let heldAsked = () => {};
const heldAsk = new Promise((ok) => { heldAsked = ok; });
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
  if (req.url === '/machines.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'machines.js'))); }
  // No computer can run this (12-11, UI note #473): an empty list for the /none page.
  if (req.url.startsWith('/none-api/api/v1/machines')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ machines: [] })); }
  if (req.url === '/none') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><meta charset="utf-8"><form><div data-ov-machines data-needs="browser" data-name="machine" data-api-base="http://127.0.0.1:${server.address().port}/none-api"></div><button class="oc-button" type="submit">Start the party</button></form><script>window.OpenVibeNavbar={session:{token:"fixture"}}</script><script src="/machines.js"></script>`); }
  if (req.url.startsWith('/api/v1/machines')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ machines: [{ id: 'dev_1', principal_id: 'lnk_01J8Z4N0A1B2C3D4E5F6G7H8J0', name: 'Studio', kind: 'onboard', system: 'Linux', online: true, roles: ['ai.host'] }] })); }
  // A shared node the site offers beside the person's own computer (plan new 269), and one with no computer at all.
  if (req.url.startsWith('/offers')) {
    const offers = JSON.stringify([{ id: 'shared', name: 'OpenVibe shared node', sub: 'Free time today · resets 00:00 UTC', badge: '42 min left' }]).replace(/"/g, '&quot;');
    const api = req.url === '/offers-none' ? `/none-api` : '';
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/kit.css"><form><div data-ov-machines data-needs="${api ? 'browser' : 'models'}" data-name="machine" data-principal-name="principal" data-offers="${offers}" data-api-base="http://127.0.0.1:${server.address().port}${api}"></div><button type="submit">Start a task</button></form><script>window.OpenVibeNavbar={session:{token:"fixture"}}</script><script src="/machines.js"></script>`);
  }
  // A computer of the person's own whose id is also a used-up offer's, named by data-value (review of #1107): its list
  // is held back until the test lets it go, so the first paints happen before the picker knows it is theirs.
  if (req.url.startsWith('/held-api/api/v1/machines')) { heldAsked(); held.push(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ machines: [{ id: 'shared', principal_id: 'lnk_01J8Z4N0A1B2C3D4E5F6G7H8J1', name: 'Den', system: 'Linux', online: true, roles: ['ai.host'] }] })); }); return; }
  if (req.url.startsWith('/down-api/api/v1/machines')) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{}'); }
  if (req.url === '/held-own' || req.url === '/held-down') {
    const offers = JSON.stringify([{ id: 'shared', name: 'OpenVibe shared node', badge: 'Used up today', held: true }]).replace(/"/g, '&quot;');
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(`<!doctype html><meta charset="utf-8"><form><div data-ov-machines data-needs="models" data-name="machine" data-principal-name="principal" data-value="shared" data-offers="${offers}" data-api-base="http://127.0.0.1:${server.address().port}${req.url === '/held-down' ? '/down-api' : '/held-api'}"></div></form><script>window.OpenVibeNavbar={session:{token:"fixture"}};window.__ovmcChanges=[];document.addEventListener('change',function(e){if(e.detail)window.__ovmcChanges.push(e.detail.id);});</script><script src="/machines.js"></script>`);
  }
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
    // A shared node with its free minutes left, chosen though the person has a computer of their own (plan new 269).
    const offer = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
    await offer.goto(`http://127.0.0.1:${server.address().port}/offers`, { maxMs: 5000 });
    const untilOffer = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await offer.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilOffer(`Array.from(document.querySelectorAll('.ovk-row strong')).some((n) => n.textContent === 'Studio')`), 'the own computer is listed');
    assert.deepEqual(JSON.parse(await offer.evaluate(`JSON.stringify(Array.from(document.querySelectorAll('.ovk-row strong')).map((n) => n.textContent))`)), ['Studio', 'OpenVibe shared node'], 'the shared node comes after the own computer');
    assert.equal(await offer.evaluate(`document.querySelector('.ovmc-offer .ovmc-badge').textContent`), '42 min left');
    assert.ok(await offer.evaluate(`document.querySelector('.ovmc-offer').textContent.includes('resets 00:00 UTC')`));
    await offer.evaluate(`document.querySelector('input[type=radio][value="shared"]').click()`);
    assert.equal(await offer.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'shared', 'the shared node can be chosen');
    assert.equal(await offer.evaluate(`document.querySelector('input[type=hidden][name=principal]').value`), '', 'an offer carries no computer of the person');
    assert.ok(await offer.evaluate(`document.querySelector('.ovmc-offer').getBoundingClientRect().height >= 44`), 'a 44 px target');
    assert.ok(await offer.evaluate(`document.documentElement.scrollWidth <= window.innerWidth`), 'no sideways scroll at 390 px');
    // Minutes used up, learned later: the row stays, held, and cannot be chosen.
    await offer.evaluate(`window.__ovmcChanges = []; document.querySelector('[data-ov-machines]').addEventListener('change', (e) => { if (e.detail) window.__ovmcChanges.push(e.detail.id); })`);
    await offer.evaluate(`document.querySelector('[data-ov-machines]').setAttribute('data-offers', JSON.stringify([{ id: 'shared', name: 'OpenVibe shared node', badge: 'Used up today', held: true }]))`);
    assert.ok(await untilOffer(`document.querySelector('.ovmc-offer .ovmc-badge') && document.querySelector('.ovmc-offer .ovmc-badge').textContent === 'Used up today'`), 'a late update repaints the row');
    assert.equal(await offer.evaluate(`document.querySelector('input[type=radio][value="shared"]').disabled`), true, 'a used-up shared node cannot be chosen');
    // It was chosen before its minutes ran out: it is let go, not sent with the form, and the page hears it.
    assert.equal(await offer.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), '', 'a used-up shared node is not the form\'s choice');
    assert.equal(await offer.evaluate(`document.querySelector('input[type=radio][value="shared"]').checked`), false, 'the held row is not ticked');
    assert.deepEqual(JSON.parse(await offer.evaluate(`JSON.stringify(window.__ovmcChanges)`)), [''], 'one change event lets the held choice go');
    // No computer of their own: the shared node is a choice, so Start does not rest.
    const offerNone = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
    await offerNone.goto(`http://127.0.0.1:${server.address().port}/offers-none`, { maxMs: 5000 });
    const untilOfferNone = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await offerNone.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilOfferNone(`document.querySelector('[data-ov-machines]').dataset.state === 'none'`), 'no computer of their own');
    assert.ok(await offerNone.evaluate(`!!document.querySelector('input[type=radio][value="shared"]')`), 'the shared node is offered');
    assert.equal(await offerNone.evaluate(`document.querySelector('button[type=submit]').disabled`), false, 'Start stays on with a shared node to run on');
    // held-offer-own-id-pending: the person's own computer shares its id with a used-up offer and its list has not
    // come back yet. The choice is kept while the picker cannot tell them apart, and stays theirs once the list says so.
    const heldOwn = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
    await heldOwn.goto(`http://127.0.0.1:${server.address().port}/held-own`, { maxMs: 5000 });
    await heldAsk;
    assert.equal(await heldOwn.evaluate(`document.querySelector('[data-ov-machines]').dataset.state`), 'loading', 'the list is still on its way');
    assert.equal(await heldOwn.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'shared', 'the own choice is kept while the list is pending');
    assert.deepEqual(JSON.parse(await heldOwn.evaluate(`JSON.stringify(window.__ovmcChanges)`)), [], 'no change event while the list is pending');
    held.splice(0).forEach((send) => send());
    const untilHeldOwn = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await heldOwn.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilHeldOwn(`Array.from(document.querySelectorAll('.ovk-row strong')).some((n) => n.textContent === 'Den')`), 'the own computer is listed');
    assert.equal(await heldOwn.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'shared', 'the own choice is still the form\'s choice');
    assert.equal(await heldOwn.evaluate(`document.querySelector('input[type=radio][value="shared"]').checked`), true, 'the own computer is ticked');
    assert.equal(await heldOwn.evaluate(`document.querySelector('input[type=radio][value="shared"]').disabled`), false, 'the own computer can be chosen');
    assert.equal(await heldOwn.evaluate(`document.querySelector('input[type=hidden][name=principal]').value`), 'lnk_01J8Z4N0A1B2C3D4E5F6G7H8J1', 'it carries the own computer');
    assert.deepEqual(JSON.parse(await heldOwn.evaluate(`JSON.stringify(window.__ovmcChanges)`)), [], 'the page never heard the choice let go');
    // Link fails: an error is not "none of your computers", so the choice is kept, as the note says.
    const heldDown = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
    await heldDown.goto(`http://127.0.0.1:${server.address().port}/held-down`, { maxMs: 5000 });
    const untilHeldDown = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await heldDown.evaluate(expr); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await untilHeldDown(`document.querySelector('[data-ov-machines]').dataset.state === 'unreachable'`), 'Link could not be reached');
    assert.equal(await heldDown.evaluate(`document.querySelector('input[type=hidden][name=machine]').value`), 'shared', 'a failed list lets nothing go');
    assert.deepEqual(JSON.parse(await heldDown.evaluate(`JSON.stringify(window.__ovmcChanges)`)), [], 'no change event on a failed list');
    console.log('machines-chrome: ok');
  } finally { held.splice(0).forEach((send) => send()); await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
