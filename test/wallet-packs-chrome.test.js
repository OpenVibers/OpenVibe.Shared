'use strict';
// Vibes v2 in the wallet sheet (12-11, the owner: "you never migrated the vibes back"): Add Vibes shows Billing's packs,
// each with its one price whichever way you pay; a pack fills the box and is marked; the total says what is in the price
// (the credit it holds and the rest, as information, never added). At par (one tier) there are no packs.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const { eventually } = h;
const { fixture, openWalletPage } = require('./helpers/wallet-fixture');
// 12-11: the sheet and its checkout load their parts on demand; on a busy runner (the Forge, two Chrome tests at once)
// that took past the 5 s default twice, so the first waits get 15 s.
if (!h.findChrome()) { console.log('wallet-packs-chrome: skipped (Chrome unavailable)'); process.exit(0); }
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-wallet-packs-'));
    const browser = await h.launch({ tmpDir });
    const open = async (base, width) => {
        const p = await openWalletPage(browser, await browser.newContext(), { width, height: 900 });
        await p.goto(base, { maxMs: 5000 });
        await p.evaluate(`document.querySelector('[data-chip-id]').click()`);
        await eventually(async () => assert.ok(await p.evaluate(`!![...document.querySelectorAll('.ov-wallet button')].find(b=>b.textContent==='Add Vibes')`), 'the wallet opened'), { timeout: 15000 });
        await p.evaluate(`[...document.querySelectorAll('.ov-wallet button')].find(b=>b.textContent==='Add Vibes').click()`);
        await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout')`), 'Buy Vibes opened'), { timeout: 15000 });
        return p;
    };
    try {
        const f = fixture({ v2: true });
        const base = await f.start();
        for (const width of [390, 1280]) {
            const p = await open(base, width);
            await eventually(async () => assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-pack')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`),
                ['500 Vibes $5.99', '1,000 Vibes $11.49', '2,500 Vibes $27.99', '5,000 Vibes $54.99', '10,000 Vibes $105.49', '25,000 Vibes $263.49'], `the six packs at ${width}`), { timeout: 15000 });
            assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-checkout input[type=number]').value`), '500', 'the smallest pack to start');
            await p.evaluate(`[...document.querySelectorAll('.ov-wallet-pack')][1].click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-checkout input[type=number]').value`), '1000', 'a pack fills the box'));
            assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-pack')].map((b) => b.getAttribute('aria-pressed'))`), ['false', 'true', 'false', 'false', 'false', 'false'], 'and is marked');
            const cost = await p.evaluate(`document.querySelector('.ov-wallet-checkout .ov-wallet-muted').textContent`);
            assert.strictEqual(cost, 'Total $11.49: $10.00 of credit + $1.49 for payment processing and running OpenVibe. One price, whichever way you pay.', cost);
            const overflow = await p.evaluate(`document.documentElement.scrollWidth - innerWidth`);
            assert.ok(overflow <= 0, 'nothing sideways');
            if (process.env.WALLET_SCREENSHOT_DIR) {
                const shot = await p.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.WALLET_SCREENSHOT_DIR, `wallet-packs-${width}.png`), Buffer.from(shot.data, 'base64'));
            }
        }
        await f.close();
        // At par there are no packs: a box is all there is.
        const par = fixture();
        const p = await open(await par.start(), 390);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-wallet-pack').length`), 0, 'no packs at par');
        await par.close();
        // Billing takes no payments for now: its words in place of the form, nothing to pay with, and focus comes back.
        const words = { title: 'We\u2019re not taking your money yet', message: 'Until we get it right, payments are off.', note: 'No one has bought any Vibes yet, so nothing changes for you.' };
        const shut = fixture({ v2: true, payments: { open: false, ...words } });
        const shutBase = await shut.start();
        for (const width of [390, 1280]) {
            const c = await open(shutBase, width);
            assert.deepStrictEqual(await c.evaluate(`[...document.querySelectorAll('.ov-wallet-checkout > *')].map((n) => n.textContent)`), [words.title, words.message, words.note, 'Got it'], `the words, at ${width}`);
            assert.strictEqual(await c.evaluate(`document.querySelectorAll('.ov-wallet-checkout :is(input, select, [type=submit])').length`), 0, 'nothing to fill in or send');
            assert.ok(await c.evaluate(`document.documentElement.scrollWidth - innerWidth`) <= 0, 'nothing sideways');
            if (process.env.WALLET_SCREENSHOT_DIR) {
                const shot = await c.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.WALLET_SCREENSHOT_DIR, `wallet-closed-${width}.png`), Buffer.from(shot.data, 'base64'));
            }
            await c.evaluate(`document.querySelector('.ov-wallet-checkout button').click()`);
            assert.deepStrictEqual(await c.evaluate(`[document.querySelectorAll('.ov-wallet-checkout').length, document.activeElement.textContent]`), [0, 'Add Vibes'], 'it closes back to the button');
        }
        await shut.close();
        console.log('wallet-packs-chrome: six packs with one price each, a pack fills the box, what is in the price; none at par; Billing\'s words when it takes no payments');
    } finally {
        await browser.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
