'use strict';
// A room hero's pills are a finger's target on a touch screen (4.388.0; UI note #427, Codex's 360 px walk of 12-09:
// Tours' Live tours, Routes, Stays and Flights hit at 39 px). With a mouse they keep their 38 px.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'room.css'), 'utf8');
assert.match(css, /\.sc-room-chips a\{[^}]*min-height:38px/, 'with a mouse, 38 px as before');
assert.match(css, /@media \(pointer:coarse\)\{\.sc-room-chips a,\.sc-scene-go\{min-height:44px;box-sizing:border-box\}\}/, 'on a touch screen, 44 px, the scenes\' links too (UI note #426)');
console.log('room-chips-touch-target: a room hero\'s pills are 44 px on a touch screen: passed');
