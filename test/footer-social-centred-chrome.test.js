'use strict';
// The owner, 12-25 ("Bad alignment", openvibe.video on a phone): a site's own touch rule (#ov-footer a { display: inline-flex })
// beat the footer's grid and the GitHub, Discord and map glyphs stood at the left edge of their tiles. In a real Chrome:
// the glyph is in the middle of its tile as the footer draws it, and with such a rule on the page.
// Shared#935: each tile is a 44px target, in footer.css and in the server-rendered copy (footer.js CSS) alike.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-social-centred-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const LOOKS = [['footer.css', fs.readFileSync(path.join(__dirname, '..', 'footer.css'), 'utf8')], ['the server-rendered footer', require('../footer-server').CSS]];
const glyph = '<svg class="ovf-ic" viewBox="0 0 24 24"><rect width="24" height="24"/></svg>';

(async () => {
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-footer-centred-')) });
    const pages = {};
    try {
        // 390 is a phone (a coarse pointer, where the touch rule also asks 44px); 1280 a mouse, where the tile's own size counts.
        for (const width of [390, 1280]) for (const [look, css] of LOOKS) for (const [what0, own] of [['as the footer draws it', ''], ['with a site\'s own touch rule', '#ov-footer a{display:inline-flex;align-items:center;min-height:44px}'], ['with a site\'s own flex', '#ov-footer a{display:flex}']]) {
            const what = `${width}px ${look} ${what0}`;
            const p = pages[width] || (pages[width] = await h.openPage(browser, await browser.newContext(), { width, height: 780 }));
            const at = await p.evaluate(`(() => { document.open(); document.write(${JSON.stringify(`<!doctype html><style>${css}${own}</style><footer id="ov-footer"><div class="ovf-col"><div class="ovf-social"><a href="#">${glyph}</a><a href="#">${glyph}</a></div></div></footer>`)}); document.close();
                return [...document.querySelectorAll('.ovf-social a')].map((a) => { const t = a.getBoundingClientRect(), g = a.firstElementChild.getBoundingClientRect(); return [t.width, g.width, Math.abs((g.left - t.left) - (t.right - g.right)), Math.abs((g.top - t.top) - (t.bottom - g.bottom))]; }); })()`);
            assert.strictEqual(at.length, 2);
            for (const [tile, g, dx, dy] of at) { assert.ok(tile >= 44 && g > 20 && g < tile, `${what}: a glyph in a 44px tile (${g} in ${tile})`); assert.ok(dx <= 1 && dy <= 1, `${what}: in the middle (off by ${dx}, ${dy})`); }
        }
        console.log('footer-social-centred-chrome: the glyphs stand in the middle of their 44px tiles (footer.css and the server-rendered copy), also under a site\'s own link rule');
    } finally { await browser.close().catch(() => {}); }
})().catch((err) => { console.error(err); process.exit(1); });
