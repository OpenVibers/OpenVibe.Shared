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
console.log('machines fixture: ok');
