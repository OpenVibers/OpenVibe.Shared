'use strict';
// The wallet's lines follow the theme (12-13, the owner's shot of the Wallet in Abyss: "the bright white borders on this
// theme are kinda ugly"). --wallet-line read only --border-color, which no theme sets, so it fell back to a fixed colour,
// and on a device in light mode that is the light one (#d7dee4) drawn on Abyss's black. Now it is the theme's own
// --border-light / --border. In real Chrome with the wallet fixture, prefers-color-scheme light, Abyss painted: every
// wallet line is dark; and a light theme still gets its own light line.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const { fixture, openWalletPage } = require('./helpers/wallet-fixture');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('wallet-theme-lines-chrome: skipped'); process.exit(0); }

const theme = (id) => BUILTIN_THEMES.find((t) => t.id === id || t.slug === id);
const lum = (rgb) => {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(rgb) || [];
    const c = [m[1], m[2], m[3]].map((x) => Number(x) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

async function lines(browser, base, id) {
    const p = await openWalletPage(browser, await browser.newContext(), { width: 960, height: 900 });
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await p.goto(base, { maxMs: 5000 });
    await p.evaluate(`(() => { const v = ${JSON.stringify(theme(id).variables)}; for (const k in v) document.documentElement.style.setProperty(k, v[k]); return 1; })()`);
    await p.evaluate(`document.querySelector('[data-chip-id]').click()`);
    let got = null;
    await h.eventually(async () => {
        got = await p.evaluate(`(() => { const e = document.querySelector('.ov-wallet-act') || document.querySelector('.ov-wallet-button'); return e ? getComputedStyle(e).borderTopColor : null; })()`);
        assert.ok(got, 'the wallet is open');
    });
    return got;
}

(async () => {
    const f = fixture(), base = await f.start();
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-lines-')) });
    try {
        const dark = await lines(browser, base, 'abyss');
        assert.ok(lum(dark) < 0.05, `Abyss on a light-mode device: a dark line, not ${dark}`);
        assert.strictEqual(dark, 'rgb(37, 37, 37)', 'Abyss\'s own --border-light');
        const light = await lines(browser, base, 'daylight');
        assert.ok(lum(light) > 0.4, `a light theme keeps a light line: ${light}`);
        console.log(`wallet-theme-lines-chrome: Abyss ${dark}, Daylight ${light}: passed`);
    } finally {
        await browser.close();
        if (f.stop) await f.stop();
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
