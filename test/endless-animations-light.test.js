'use strict';
// An animation without end runs for as long as the page is open, so it may only move or fade a thing (transform, opacity).
// One box-shadow that pulsed without end kept a page 10 to 37 % busy with nobody touching it (2026-12-28); the live dots,
// rings and glows of this library are now each a ring drawn once in a ::before or ::after that fades (openvibe-shared/
// endless-animations). ALLOWED is what still repaints, and why; it may shrink, never grow. The name effects left it on
// 12-28: each stands still on a good frame, and name-motion.js plays it while it is seen (test name-motion-chrome).
const path = require('path');
const { check } = require('../endless-animations');

const ALLOWED = [
    // 12-28: the loading shimmers are each a band drawn once in a ::after and moved (ov-band, test shimmers-end-chrome).
    // These two run the light through the letters themselves (background-clip: text), and a band moved with transform
    // cannot be clipped to letters. Each ends with what it says: the session's Thinking and Working with the run, the
    // thread's live line with the turn (data-open).
    'ov-session.css ovse-shim: background-position',
    'thread.css ovt-shimmer: background-position',
    // Three dots rise in turn in the agent's empty picture while the turn is open: three moves need three boxes, and the
    // picture has one ::before for them.
    'thread.css ovt-think: background-position',
    // Spinners: a stroke runs round a small SVG while something is on its way, and stops with it.
    'ov-icons.css oviSpin: stroke-dashoffset',
    'showcase.css oviSpin: stroke-dashoffset',
    'ov-mark.css ovmArc: stroke-dasharray, stroke-dashoffset',
];

check(path.join(__dirname, '..'), ALLOWED);
