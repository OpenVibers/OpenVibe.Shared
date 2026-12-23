'use strict';
// navbar.js loads ov-mark.js, ov-glyphs.js and the brand face from beside itself by content hash (4.61.0): a release
// gives each a new URL, so no edge serves the copy it cached before the deploy (the old mark showed some minutes after
// 4.59.0). The constant must match the files: node scripts/sibling-revs.js rewrites it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { revs, line, OWN, table, writeOwn } = require('../scripts/sibling-revs');

const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
assert.ok(src.includes(line(revs())), 'SIBLING_REV is current: run node scripts/sibling-revs.js');
// 4.369.0: for a crawler a script costs no request; for everyone else the address and its hash as before
assert.ok(/const siblingV = \(name\) => \(CRAWLER && [^?]+ \? 'data:text\/javascript,' : `\$\{sibling\(name\)\}\$\{SIBLING_REV\[name\] \? `\?v=\$\{SIBLING_REV\[name\]\}` : ''\}`\);/.test(src), 'siblingV adds the hash');
assert.ok(src.includes("sc.src = siblingV('ov-mark.js')") && src.includes("sc.src = siblingV('ov-glyphs.js')") && src.includes("siblingV('navbar.css')"), 'the mark, the glyphs and the navbar sheet load by hash');
const navCss = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
assert.ok(navCss.includes(`url(ov-brand.woff2?v=${revs()['ov-brand.woff2']})`), 'navbar.css names the brand face with its current hash');
assert.ok(/GLYPH_ICONS = '\[data-ov-icon\],\[data-ov-brand\],i\[class\*="fa-"\]/.test(src), 'the glyphs load where an icon is shown (data-ov-icon, data-ov-brand, or a Font Awesome name), unless a site says glyphs: false');
assert.ok(/glyphWatch = new MutationObserver[\s\S]{0,300}glyphWatch\.disconnect\(\)/.test(src), 'and when the page adds its first icon later, then the watch ends');
assert.ok(/_config\.glyphs !== false\) watchGlyphs\(\)/.test(src), 'the render only asks; the one watch lives outside it (a Boost page move re-renders the bar)');
// 4.137.0 (2026-11-07): every script the navbar, the Dock and the notifications load from beside themselves goes by its
// content hash. Without it a release reached phones up to a day late (max-age=300, stale-while-revalidate=86400).
assert.strictEqual((src.match(/[^V]sibling\('[a-z0-9-]+\.(js|css)'\)/g) || []).filter((m) => !/nav-icons\.js/.test(m)).length, 0, 'no sibling script loads without its hash (use siblingV)');
for (const [file, { name, files }] of Object.entries(OWN)) {
    const own = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.ok(own.includes(table(name, files).trimStart()), `${file}'s ${name} is current: run node scripts/sibling-revs.js`);
}
// 12-22 (Shared#821): a merge took main's revision lines and one run of the script left dock.js's DOCK_REV naming the
// dock-vibe.js it had hashed before rewriting dock-vibe.js's own VIBE_REV (the composer changed under it). One run now
// settles every table, whatever order OWN lists them in.
{
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sibling-revs-'));
    try {
        const names = new Set();
        for (const [file, { files }] of Object.entries(OWN)) { names.add(file); files.forEach((f) => names.add(f)); }
        for (const f of names) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
        // The state after the merge: every line of a chain is main's, so each names an older hash.
        const stale = (file, name) => {
            const p = path.join(tmp, file);
            fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(new RegExp(`(const ${name} = \\{[^\\n]*?: ')[0-9a-f]{12}'`), '$1000000000000\''));
        };
        stale('dock.js', 'DOCK_REV'); stale('dock-vibe.js', 'VIBE_REV'); stale('ov-thread.js', 'THREAD_REV'); stale('ov-composer.js', 'COMPOSER_REV');
        fs.appendFileSync(path.join(tmp, 'ov-composer.css'), '\n/* the composer changed on the branch */\n');
        assert.ok(!fs.readFileSync(path.join(tmp, 'dock.js'), 'utf8').includes(table('DOCK_REV', OWN['dock.js'].files, tmp).trimStart()), 'the copy starts stale');
        writeOwn(tmp);
        for (const [file, { name, files }] of Object.entries(OWN)) {
            assert.ok(fs.readFileSync(path.join(tmp, file), 'utf8').includes(table(name, files, tmp).trimStart()), `one run settles ${file}'s ${name}`);
        }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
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
