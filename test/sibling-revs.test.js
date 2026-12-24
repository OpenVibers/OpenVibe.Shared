'use strict';
// navbar.js loads ov-mark.js, ov-glyphs.js and the brand face from beside itself by content hash (4.61.0): a release
// gives each a new URL, so no edge serves the copy it cached before the deploy (the old mark showed some minutes after
// 4.59.0). The release rewrites the hashes (node scripts/sibling-revs.js) and notes its version in scripts/sibling-revs.json.
// A pull request leaves them alone (2026-12-22): only a tag is served, and one line that every pull request rewrote made any
// two of them conflict or go red together. So a version that nobody made the hashes for is red; a stale hash between two
// releases is not.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { OWN, stale } = require('../scripts/sibling-revs');
const made = require('../scripts/sibling-revs.json');
const { version } = require('../package.json');

const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
assert.strictEqual(made.version, version, `the hashes were made for ${made.version}: a release runs node scripts/sibling-revs.js after its version`);
if (process.env.OV_RELEASE || /^release-/.test(process.env.GITHUB_HEAD_REF || '')) assert.deepStrictEqual(stale(), [], 'a release carries current hashes: run node scripts/sibling-revs.js');
// every table is still there for the release to fill, and no file it names is missing
assert.ok(/^ {4}const SIBLING_REV = \{[^\n]*\};$/m.test(src), 'navbar.js keeps its SIBLING_REV line');
// 2026-12-24 (#1097, merged six times for one line): git calls a change touching the line beside a release's rewrite a
// conflict. So code sits at least one comment away from SIBLING_REV, and a release merges beside any pull request.
{
    const lines = src.split('\n');
    const at = lines.findIndex((l) => /^ {4}const SIBLING_REV = \{/.test(l));
    for (const n of [at - 1, at + 1]) assert.ok(/^\s*(\/\/|\/?\*|$)/.test(lines[n]), `the line beside SIBLING_REV is a comment, not code (line ${n + 1}: ${lines[n].trim().slice(0, 80)})`);
}
// 4.369.0: for a crawler a script costs no request; for everyone else the address and its hash as before
assert.ok(/const siblingV = \(name\) => \(CRAWLER && [^?]+ \? 'data:text\/javascript,' : `\$\{sibling\(name\)\}\$\{SIBLING_REV\[name\] \? `\?v=\$\{SIBLING_REV\[name\]\}` : ''\}`\);/.test(src), 'siblingV adds the hash');
assert.ok(src.includes("sc.src = siblingV('ov-mark.js')") && src.includes("sc.src = siblingV('ov-glyphs.js')") && src.includes("siblingV('navbar.css')"), 'the mark, the glyphs and the navbar sheet load by hash');
const navCss = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
assert.ok(/url\(ov-brand\.woff2\?v=[0-9a-f]{12}\)/.test(navCss), 'navbar.css names the brand face with a hash');
assert.ok(/GLYPH_ICONS = '\[data-ov-icon\],\[data-ov-brand\],i\[class\*="fa-"\]/.test(src), 'the glyphs load where an icon is shown (data-ov-icon, data-ov-brand, or a Font Awesome name), unless a site says glyphs: false');
assert.ok(/glyphWatch = new MutationObserver[\s\S]{0,300}glyphWatch\.disconnect\(\)/.test(src), 'and when the page adds its first icon later, then the watch ends');
assert.ok(/_config\.glyphs !== false\) watchGlyphs\(\)/.test(src), 'the render only asks; the one watch lives outside it (a Boost page move re-renders the bar)');
// 4.137.0 (2026-11-07): every script the navbar, the Dock and the notifications load from beside themselves goes by its
// content hash. Without it a release reached phones up to a day late (max-age=300, stale-while-revalidate=86400).
assert.strictEqual((src.match(/[^V]sibling\('[a-z0-9-]+\.(js|css)'\)/g) || []).filter((m) => !/nav-icons\.js/.test(m)).length, 0, 'no sibling script loads without its hash (use siblingV)');
for (const [file, { name, files }] of Object.entries(OWN)) {
    const own = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const row = (own.match(new RegExp(`^ *const ${name} = \\{([^\\n]*)\\};$`, 'm')) || [])[1] || '';
    for (const f of files) assert.ok(new RegExp(`'${f.replace(/\./g, '\\.')}': '[0-9a-f]{12}'`).test(row), `${file}'s ${name} names ${f} with a hash: run node scripts/sibling-revs.js`);
}
const dock = fs.readFileSync(path.join(__dirname, '..', 'dock.js'), 'utf8');
assert.ok(dock.includes("sc.src = sibling(src) + (DOCK_REV[src] ? `?v=${DOCK_REV[src]}` : '');"), 'the Dock loads its siblings by hash');
// 4.138.0: the footer, Boost and the glyphs load theirs by hash too; the footer's shipped.js and the glyphs' brands.js
// wait until the footer (or a logo) comes near the screen.
const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
assert.ok(/if \(_cfg\.shipped !== false\) shippedWhenNear\(_mounted\);/.test(footer), 'the footer fetches shipped.js when it nears the screen');
assert.ok(footer.includes("sc.src = src + (FOOTER_REV['shipped.js'] ? `?v=${FOOTER_REV['shipped.js']}` : '');"), 'and by its hash');
const glyphsOut = fs.readFileSync(path.join(__dirname, '..', 'ov-glyphs.js'), 'utf8');
assert.ok(/const BRANDS_REV = '[0-9a-f]{12}';/.test(glyphsOut) && glyphsOut.includes('waiting.add(el); wantBrands(el);'), 'brands.js by hash, when a logo nears the screen');
const boost = fs.readFileSync(path.join(__dirname, '..', 'boost.js'), 'utf8');
assert.ok(/BOOST_REV\['route-transition\.js'\]/.test(boost), 'route-transition.js by hash');
console.log('sibling revs: every script the navbar, the Dock, the notifications, the footer, Boost and the glyphs load goes by its content hash');
