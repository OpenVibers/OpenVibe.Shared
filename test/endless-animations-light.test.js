'use strict';
// An animation without end runs for as long as the page is open, so it may only move or fade a thing (transform, opacity).
// One box-shadow that pulsed without end kept a page 10 to 37 % busy with nobody touching it (2026-12-28); the live dots,
// rings and glows of this library are now each a ring drawn once in a ::before or ::after that fades (openvibe-shared/
// endless-animations). ALLOWED is what still repaints, and why; it may shrink, never grow.
const path = require('path');
const { check } = require('../endless-animations');

const ALLOWED = [
    // Name effects: a gradient that slides through the letters needs background-position (or text-shadow, filter, content).
    // Next: they move only while the name is on the screen and somebody is there, the newest twelve at a time.
    'items.css nameFxBlood: background-position',
    'items.css nameFxDivine: background-position',
    'items.css nameFxFire: background-position',
    'items.css nameFxGalaxy: background-position',
    'items.css nameFxGalaxyStars: filter',
    'items.css nameFxGlitch: text-shadow',
    'items.css nameFxGolden: background-position',
    'items.css nameFxHologram: background-position',
    'items.css nameFxIce: background-position',
    'items.css nameFxNeon: text-shadow',
    'items.css nameFxRainbow: background-position',
    'items.css nameFxShadow: text-shadow',
    'items.css nameFxToxic: background-position',
    'items.css nameFxTwofatEq: content',
    'items.css nameFxTwofatLights: background-position',
    'items.css nameFxTwofatThump: filter',
    'items.css nameFxVegasLights: filter',
    'items.css nameFxVegasReel: content',
    'items.css nameFxVegasShine: background-position',
    'items.css nameFxVoid: color, text-shadow',
    'items.css ovHatWarp: filter',
    'user-card.css openvibe-rainbow: background-position',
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
