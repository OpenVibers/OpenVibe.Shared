'use strict';
const assert = require('node:assert/strict');
assert.deepEqual(require('../scripts/build-control-glyphs').run(true), [], 'standalone player and composer drawings match the registry');
assert.deepEqual(require('../scripts/icon-button-css').run(true), [], 'standalone controls share the generated grid recipe');
console.log('control glyphs and icon cells match their single sources');
