'use strict';
const assert = require('node:assert/strict');
const machines = require('../machines');
const files = require('../files');

const sample = [
  { id: 'dev_1', roles: ['codes.worker', 'ai.host'] },
  { id: 'dev_2', roles: ['desks.host'] },
];
assert.equal(machines.needsMachine(sample[0], 'models'), true);
assert.equal(machines.needsMachine(sample[1], 'models'), false);
assert.equal(machines.needsMachine(sample[1], 'desktop'), true);
assert.equal(machines.canRun(sample[0]), 'coding jobs, your AI models');
assert.equal(files.isBrowserFile('machines.js'), true);
// Places a site offers beside the person's computers (plan new 269): kept only when well formed, never guessed.
assert.deepEqual(machines.offersFrom('[{"id":"shared","name":"OpenVibe shared node","sub":"Free time today","badge":"42 min left"}]'),
  [{ id: 'shared', name: 'OpenVibe shared node', sub: 'Free time today', badge: '42 min left', held: false }]);
assert.deepEqual(machines.offersFrom('not json'), [], 'a broken list is no offers');
assert.deepEqual(machines.offersFrom('{"id":"shared"}'), [], 'not a list');
assert.deepEqual(machines.offersFrom([{ id: '', name: 'Auto twin' }, { id: 'x', name: ' ' }, { id: 7, name: 'n' }, null]), [], 'no id or no name is left out');
assert.deepEqual(machines.offersFrom([{ id: 'a', name: 'A', held: 'yes' }, { id: 'a', name: 'A again' }]).map((o) => [o.id, o.name, o.held]), [['a', 'A', false]], 'one row per id; held only when true');
assert.equal(machines.offersFrom([{ id: 'a', name: 'A', held: true }])[0].held, true);

// 12-29 review of #1360: only the newest load paints. A reload (after a sign-in, on another account) supersedes the load
// still out: its token call failing late said "Link could not be reached" over the newer list, and an older account's
// list answering late replaced the newer account's computers, so a person could choose a computer that is not theirs.
(async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const { parseHTML } = require('linkedom');
  const src = fs.readFileSync(path.join(__dirname, '..', 'machines.js'), 'utf8');
  const defer = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
  const settle = () => new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setImmediate(r)));
  const list = (id) => ({ ok: true, json: async () => ({ machines: [{ id, name: `Desk ${id}`, roles: ['ai.host'], online: true }] }) });
  const picker = (getToken) => {
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><form><div id="pick" data-needs="models"></div></form></body></html>');
    const location = { href: 'https://openvibe.actor/you' };
    window.location = location;
    const fetches = [];
    const ctx = { window, document, location, CustomEvent: window.CustomEvent, setTimeout, clearTimeout, URL, console };
    vm.runInNewContext(src, ctx);
    const host = document.getElementById('pick');
    const api = window.OpenVibeMachines.mount(host, { getToken, fetch: (u, init) => { const d = defer(); fetches.push({ d, auth: init.headers.authorization }); return d.p; } });
    const shown = () => [host.dataset.state, (host.innerHTML.match(/value="dev_[^"]*"/g) || []).join(' ')];
    return { api, host, fetches, shown };
  };

  // The first load's token call is still out when the page reloads; the reload lists the computers, then the first
  // token call fails.
  {
    const calls = [];
    const p = picker(() => { const d = defer(); calls.push(d); return d.p; });
    p.api.reload();
    calls[1].res('tok');
    await settle();
    p.fetches[0].d.res(list('dev_1'));
    await settle();
    assert.deepEqual(p.shown(), ['ready', 'value="dev_1"'], 'the reload lists the computers');
    calls[0].rej(new Error('the old session call timed out'));
    await settle();
    assert.deepEqual(p.shown(), ['ready', 'value="dev_1"'], 'an older token call failing late leaves the newer list');
  }
  // The newest load's own failed token call still says so.
  {
    const p = picker(() => Promise.reject(new Error('the session did not answer')));
    await settle();
    assert.equal(p.host.dataset.state, 'unreachable', 'a failed token call ends the wait');
  }
  // Another account: the page reloads with B's token while A's list is still on its way, and A's answers last.
  {
    let token = 'tok-A';
    const p = picker(async () => token);
    await settle();
    token = 'tok-B';
    p.api.reload();
    await settle();
    assert.deepEqual(p.fetches.map((f) => f.auth), ['Bearer tok-A', 'Bearer tok-B']);
    p.fetches[1].d.res(list('dev_of_B'));
    await settle();
    p.fetches[0].d.res(list('dev_of_A'));
    await settle();
    assert.deepEqual(p.shown(), ['ready', 'value="dev_of_B"'], "the older account's late list never replaces the newer one");
    // A retry while the last question is still out: the older question failing last does not say Link could not be
    // reached over the list.
    p.api.reload();
    await settle();
    p.api.reload();
    await settle();
    assert.equal(p.fetches.length, 4, 'both questions went out');
    p.fetches[3].d.res(list('dev_of_B'));
    await settle();
    p.fetches[2].d.rej(new TypeError('Failed to fetch'));
    await settle();
    assert.deepEqual(p.shown(), ['ready', 'value="dev_of_B"'], 'an older question failing late leaves the newer list');
  }
  console.log('machines fixture: ok');
})().catch((e) => { console.error(e); process.exit(1); });
