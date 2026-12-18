'use strict';
// The menu's colours, readable (12-12, the owner's phone on the menu's row of places and a DM in it: "font improve,
// colorize, revamp"):
// - your own bubbles in the Dock were white on the theme's accent: 1.9:1 on Actor's teal. With no strong accent from the
//   theme, they are the accent deepened in OKLab; white on the lighter end of that gradient must reach 4.5:1 on every
//   built-in theme's accent;
// - the row's places: Chat and Vibe hashed to two yellows side by side (63 and 69); in the row they wear their own hues,
//   at least 30 degrees from each other and from Feed's; the glyph on a tile is white; the chosen place is tinted in its
//   own hue.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dockCss = fs.readFileSync(path.join(root, 'dock.css'), 'utf8');
const search = fs.readFileSync(path.join(root, 'search.js'), 'utf8');
const searchCss = fs.readFileSync(path.join(root, 'search.css'), 'utf8');
const themes = fs.readFileSync(path.join(root, 'builtin-themes.js'), 'utf8');

const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const delin = (x) => { const v = Math.max(0, Math.min(1, x)); return Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255); };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function oklab([R, G, B]) {
    const [r, g, b] = [R, G, B].map(lin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function rgb([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(delin);
}
const lum = (c) => { const [r, g, b] = c.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrastWithWhite = (c) => 1.05 / (lum(c) + 0.05);

let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${e && e.stack}`); } };

check('your own bubbles: white reaches 4.5:1 on every built-in theme\'s accent, its lightness capped', () => {
    const rule = /@supports \(color: oklch\(from red l c h\)\) \{ \.ovdk-msg\.is-mine \.ovdk-text \{ background: var\(--accent-strong, linear-gradient\(160deg, oklch\(from var\(--accent, #[0-9a-f]{6}\) min\(l, ([\d.]+)\) c h\), oklch\(from var\(--accent, #[0-9a-f]{6}\) min\(l, ([\d.]+)\) c h\)\)\); \} \}/.exec(dockCss);
    assert.ok(rule, 'the capped-lightness rule is in dock.css');
    const cap = Math.max(Number(rule[1]), Number(rule[2]));
    const accents = [...new Set([...themes.matchAll(/'--accent': '(#[0-9a-fA-F]{6})'/g)].map((m) => m[1].toLowerCase()))];
    assert.ok(accents.length >= 20, `the themes' accents (${accents.length})`);
    const low = accents.map((a) => { const [L, A, B] = oklab(hex(a)); return [a, contrastWithWhite(rgb([Math.min(L, cap), A, B]))]; }).filter(([, c]) => c < 4.5);
    assert.deepStrictEqual(low.map(([a, c]) => `${a} ${c.toFixed(2)}`), [], 'every accent readable');
    assert.ok(contrastWithWhite(hex('#2dd4bf')) < 2, 'the old bubble on Actor\'s teal was not');
    // Without relative colours, the fallback deepens the accent in OKLab: dark enough for the usual accents.
    const fb = /\.ovdk-msg\.is-mine \.ovdk-text \{ background: var\(--accent-strong, linear-gradient\(160deg, color-mix\(in oklab, var\(--accent, #[0-9a-f]{6}\) (\d+)%, (#[0-9a-f]{6})\)/.exec(dockCss);
    assert.ok(fb, 'the fallback');
    const deep = oklab(hex(fb[2]));
    for (const a of ['#2dd4bf', '#3b82f6', '#22c55e', '#eab308']) {
        const mix = oklab(hex(a)).map((v, i) => v * Number(fb[1]) / 100 + deep[i] * (1 - Number(fb[1]) / 100));
        assert.ok(contrastWithWhite(rgb(mix)) >= 4.5, `fallback on ${a}`);
    }
});

check('the row\'s places: Chat and Vibe in their own hues, apart from each other and from Feed\'s', () => {
    const hueOf = (id) => { let x = 7; const t = String(id || 'ov'); for (let i = 0; i < t.length; i++) x = (x * 31 + t.charCodeAt(i)) % 360; return x; };
    const m = /const DOOR_HUE = \{ chats: (\d+), vibe: (\d+) \};/.exec(search);
    assert.ok(m, 'DOOR_HUE');
    const gap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
    const [chat, vibe, feed] = [Number(m[1]), Number(m[2]), hueOf('feeds')];
    assert.ok(gap(hueOf('chat'), hueOf('vibe')) < 10, 'hashed, they were nearly the same');
    for (const [a, b, name] of [[chat, vibe, 'Chat and Vibe'], [chat, feed, 'Chat and Feed'], [vibe, feed, 'Vibe and Feed']]) assert.ok(gap(a, b) >= 30, `${name}: ${gap(a, b)} degrees`);
    assert.match(search, /tabTile\(DOOR_TILE\[id\], DOOR_HUE\[id\], b\)/);
});

check('a tile\'s glyph is white in both themes; the chosen place is tinted in its own hue', () => {
    assert.match(searchCss, /\.ovs-starttabs \.ovs-tab \.ovs-tab-ic \.ovs-tab-tile \.ov-icon, :root\[data-theme-mode="light"\] \.ovs-starttabs \.ovs-tab \.ovs-tab-ic \.ovs-tab-tile \.ov-icon \{ --ovi-glyph: #fff; color: #fff; \}/);
    assert.match(searchCss, /\.ovs-starttabs \.ovs-tab\.has-hue\[aria-selected="true"\] \{ background: hsl\(var\(--ovh-h, 215\)/);
    assert.match(search, /if \(tab\) \{ tab\.style\.setProperty\('--ovh-h', String\(hue\)\); tab\.classList\.add\('has-hue'\); \}/);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('menu-colour-readable: ok');
