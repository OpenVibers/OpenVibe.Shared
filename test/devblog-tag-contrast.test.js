'use strict';
// 12-29 (OpenVibe.Host's browser check, axe color-contrast on openvibe.blog's home): a category tag is white words on its
// hue, hsl(h 78% 46%), and a yellow or green tag measured 1.6:1. The tag now does what Read more does: its hue's colour no
// lighter than OKLCH .5 (.52 on hover) where relative colour works, and a dark shade of the hue where it does not. This
// reads the rules from devblog.js and the generated devblog.css and measures white on every hue, at rest and on hover.
//   node test/devblog-tag-contrast.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');

// ── colour: hsl → sRGB, sRGB ⇄ OKLab, WCAG contrast ────────────────────────────────────────────────────────────────
const hsl = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
};
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.sign(c) * Math.abs(c) ** (1 / 2.4) - 0.055);
const luminance = (rgb) => { const [r, g, b] = rgb.map((c) => lin(Math.min(1, Math.max(0, c)))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const onWhite = (rgb) => 1.05 / (luminance(rgb) + 0.05);
function toOklab(rgb) {
    const [r, g, b] = rgb.map(lin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam);
}
const inGamut = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);
// oklch(from <rgb> min(l,max) c h), shown two ways a browser may bring it back into sRGB: each channel clipped, or the
// chroma lowered until it fits (CSS Color 4's mapping). Both must read.
function capped(rgb, max) {
    const [L, a, b] = toOklab(rgb);
    const l = Math.min(L, max), C = Math.hypot(a, b), H = Math.atan2(b, a);
    const clipped = fromOklab([l, a, b]);
    if (inGamut(clipped)) return [clipped];
    let lo = 0, hi = C;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (inGamut(fromOklab([l, mid * Math.cos(H), mid * Math.sin(H)]))) lo = mid; else hi = mid; }
    return [clipped, fromOklab([l, lo * Math.cos(H), lo * Math.sin(H)])];
}

// ── the rules ───────────────────────────────────────────────────────────────────────────────────────────────────────
const HSL = String.raw`hsl\(var\(--ovdb-th\) (\d+(?:\.\d+)?)% (\d+(?:\.\d+)?)%\)`;
const OK = String.raw`oklch\(from ${HSL} min\(l,(\.\d+)\) c h\)`;
const hues = [...Array(360).keys()];
const sources = { 'devblog.js': require(path.join(ROOT, 'devblog.js')).CSS, 'devblog.css': fs.readFileSync(path.join(ROOT, 'devblog.css'), 'utf8') };
for (const [file, css] of Object.entries(sources)) {
    assert.equal(typeof css, 'string', `${file}: the devblog CSS`);
    const rest = new RegExp(String.raw`(?:^|\n)\.ovdb-tag\{[^}]*background:${HSL}`).exec(css);
    const hover = new RegExp(String.raw`(?:^|\n)a\.ovdb-tag:hover\{background:${HSL}`).exec(css);
    const okRest = new RegExp(String.raw`@supports \(color:oklch\(from red l c h\)\)\{\.ovdb-tag\{background:${OK}\}`).exec(css);
    const okHover = new RegExp(String.raw`@supports \(color:oklch\(from red l c h\)\)\{[^\n]*a\.ovdb-tag:hover\{background:${OK}\}`).exec(css);
    assert.ok(rest && hover, `${file}: the tag's own colour, at rest and on hover`);
    assert.ok(okRest && okHover, `${file}: the tag's colour is capped where relative colour works, at rest and on hover`);
    const looks = [
        ['at rest, without relative colour', (h) => [hsl(h, +rest[1], +rest[2])]],
        ['on hover, without relative colour', (h) => [hsl(h, +hover[1], +hover[2])]],
        ['at rest', (h) => capped(hsl(h, +okRest[1], +okRest[2]), +okRest[3])],
        ['on hover', (h) => capped(hsl(h, +okHover[1], +okHover[2]), +okHover[3])],
    ];
    for (const [when, colours] of looks) {
        const low = hues.flatMap((h) => colours(h).map((c) => ({ h, ratio: onWhite(c) }))).filter((x) => x.ratio < 4.5);
        assert.deepEqual(low.map((x) => `${x.h}: ${x.ratio.toFixed(2)}`).slice(0, 8), [], `${file}: white words on every hue at 4.5:1 or more, ${when}`);
    }
    // Both themes: the tag keeps its own colours on a light theme (it sits on the post's art or the theme's card), so no
    // light-theme rule may give it another background that this measure does not see.
    const themed = css.split('\n').filter((line) => /data-theme-mode/.test(line) && /\.ovdb-tag/.test(line) && /background/.test(line));
    assert.deepEqual(themed, [], `${file}: no theme gives the tag another background`);
}
console.log('devblog-tag-contrast: a tag\'s white words read at 4.5:1 on every hue, at rest and on hover, in both themes');
