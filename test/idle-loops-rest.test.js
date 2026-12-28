'use strict';
// 4.344.0: a page that sits still costs nothing. On Live's channel page, idle at 4x CPU, the main thread was busy 8.5 s of
// every 10 s: five small loops (a box-shadow pulse, the footer's online dot, the orb's walking light, the sign-in icon's
// turn) each repainted and re-layered the whole page every frame. A box-shadow, or anything inside an SVG, cannot be
// drawn by the compositor; a transform or opacity on its own element can.
// - The footer's online dot pulses as a ring of its own that only grows and fades (transform, opacity).
// - The orb's walk and the sign-in icon's turn play three times after the page opens, then rest; hover still plays them.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const footer = read('footer.css');
const dot = /\.ovf-who-dot\{[^}]*\}/.exec(footer)[0];
assert.ok(!/animation/.test(dot), 'the dot itself does not animate (its box-shadow would repaint the page)');
assert.ok(/\.ovf-who-dot::after\{[^}]*animation:ovf-on [^;}]*infinite/.test(footer), 'its ring does, forever');
const ring = /@keyframes ovf-on\{([^@]*?)\}\}/.exec(footer)[1];
assert.ok(!/box-shadow|background|width|height|border/.test(ring), `the ring's keyframes change only transform and opacity: ${ring}`);
assert.ok(/transform:scale\(/.test(ring) && /opacity:0/.test(ring), 'it grows and fades');
assert.ok(footer.includes('html[data-ov-motion=off] .ovf-who-dot::after{animation:none;opacity:0}'), 'motion off: no ring');
// 12-28 (heroes-hold-still): the live dot's halo, the bar's status breath and the bell's firing beat were box-shadow
// keyframes, restyled and repainted every frame (on openvibe.tips, below the fold, most of 15.9 % at rest). Each is now a
// ring of its own that only grows and fades; the footer's two move only while the footer is seen (footer-rests-chrome).
for (const [file, name] of [['footer.css', 'ovfLive'], ['dock.css', 'ovnav-st-breathe'], ['notification-ui.css', 'ovn-sev-beat']]) {
    const frames = new RegExp(`@keyframes ${name} ?\\{(.*)`).exec(read(file))[1].split('@keyframes')[0];
    assert.ok(!/box-shadow|width|height|background|border|inset|top|left/.test(frames), `${file} ${name} changes only transform and opacity: ${frames}`);
}
assert.ok(/\[data-ovf-awake\] \.ovf-who-dot::after\{animation:ovf-on/.test(footer) && /\[data-ovf-awake\] \.ovf-dot::after\{animation:ovfLive/.test(footer), 'the footer\'s rings move only while it is awake');
assert.ok(/\.ovf-who-dot::after\{[^}]*opacity:0\}/.test(footer) && /\.ovf-dot::after\{[^}]*opacity:0\}/.test(footer), 'at rest each ring is on its last frame, faded out');

const nav = read('navbar.css');
// The menu's button rests still (2026-12-26): it moves when a hand is on it, while it opens, once when it is new, and while
// something is under way.
assert.ok(!/\.ovmb[^{}]*\{[^}]*animation:[^;}]*\b(infinite|\d+s \d+)\b/.test(nav.replace(/\.is-(busy|working)[^{}]*\{[^}]*\}/g, '')), 'the menu button has no loop at rest');
assert.ok(nav.includes('.ovsi-p { animation: ovsi-p 6s ease-in-out 2s 3; }') && nav.includes('.ovsi-a { opacity: 0; animation: ovsi-a 6s ease-in-out 2s 3; }'), 'the sign-in icon turns three times');
// Its last keyframe is the resting look: the person shown and the arrow hidden.
assert.ok(/@keyframes ovsi-p \{ 0%, 62%, 100% \{ opacity: 1; transform: none; \}/.test(nav) && /@keyframes ovsi-a \{ 0%, 62%, 100% \{ opacity: 0;/.test(nav), 'the turn ends on the person');
// The network showcase's dot (on a dozen homes) pulses the same way; Live's record light blinks four times, then stays lit.
const sc = read('showcase.js');
assert.ok(!/\.sc-onenet-dot\{[^}]*animation/.test(sc), 'the showcase dot itself does not animate');
const ping = /@keyframes scOnenetPing\{(.*?)\}\}/.exec(sc)[1];
assert.ok(!/box-shadow/.test(ping) && /transform:scale/.test(ping), `its ring only grows and fades: ${ping}`);
assert.ok(read('ov-mark.css').includes('.cd{animation:ovmOnAir 1.4s ease-in-out 4}'), 'the record light blinks four times');
assert.ok(/@keyframes ovmOnAir\{0%,100%\{transform:scale\(1\);opacity:\.8\}/.test(read('ov-mark.css')), 'and rests lit');
console.log('idle-loops-rest: the online dot rings on the compositor; the orb and the sign-in icon rest after three turns');
