'use strict';
// While one of the bar's menus is open the bar is solid (4.436.0). The owner, on Live with the OpenVibe menu open at the
// top of the home: "weird overly clear transparency bg". At the top of a page the bar is clear (ovnav-top), and the
// page's words showed through it beside the open menu (production 12-15: background rgba(0, 0, 0, 0) with .ovs.is-open;
// with this rule rgb(13, 25, 38)).
//   node test/navbar-solid-menu-open.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');

const rule = /\.openvibe-navbar\.openvibe-navbar\.ovs-on\.ovs-on, \.openvibe-navbar\.openvibe-navbar:has\(\.open, \[aria-expanded="true"\]\) \{ background-color: var\(--bg-secondary, #252530\); border-bottom-color: var\(--border, #333340\); \}/;
assert.match(src, rule, 'the OpenVibe menu (which marks the bar) or one of the bar\'s own menus: a solid bar');
// It comes after the clear top state and beats it: the bar with .ovs-on is (0,4,0), the doubled class (0,3,0),
// the top state (0,2,0).
assert.ok(src.search(rule) > src.indexOf('.openvibe-navbar.ovnav-top { background-color: transparent;'), 'after the clear top state');
assert.match(src, /\.openvibe-navbar\.openvibe-navbar\.ovs-on\.ovs-on::before, \.openvibe-navbar\.openvibe-navbar:has\(\.open, \[aria-expanded="true"\]\)::before \{ opacity: 0; \}/, 'no hero scrim over the solid bar');
console.log('navbar: solid while a menu is open');
