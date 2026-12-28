'use strict';
// An animation without end runs for as long as the page is open, so it may only move or fade a thing (transform, opacity).
// One box-shadow that pulsed without end kept a page 10 to 37 % busy with nobody touching it (2026-12-28); the live dots,
// rings and glows of this library are now each a ring drawn once in a ::before or ::after that fades (openvibe-shared/
// endless-animations). ALLOWED is what still repaints, and why; it may shrink, never grow. The name effects left it on
// 12-28: each stands still on a good frame, and name-motion.js plays it while it is seen (test name-motion-chrome).
const path = require('path');
const { check } = require('../endless-animations');

const ALLOWED = [
    // Shimmers while something loads: they end when it is there or has failed. Next: a light band moved with transform.
    'kit.css ovkShimmer: background-position',
    'loading.css ovld-shimmer: background-position',
    'loading.css ovld-sweep: left',
    'machines.css ovmc-wait: background-position',
    'ov-combo.css ovcombo-shine: background-position',
    'ov-forms.css ov-btn-busy: background-position',
    'ov-fx.css ovfxShim: background-position',
    'ov-home.css ovfd-shimmer: background-position',
    'ov-session.css ovse-shim: background-position',
    'search.css ovs-scan: background-position',
    'search.css ovs-shimmer: background-position',
    'thread.css ovt-shimmer: background-position',
    'thread.css ovt-think: background-position',
    // Spinners: a stroke runs round a small SVG while something is on its way, and stops with it.
    'ov-icons.css oviSpin: stroke-dashoffset',
    'showcase.css oviSpin: stroke-dashoffset',
    'ov-mark.css ovmArc: stroke-dasharray, stroke-dashoffset',
];

check(path.join(__dirname, '..'), ALLOWED);
