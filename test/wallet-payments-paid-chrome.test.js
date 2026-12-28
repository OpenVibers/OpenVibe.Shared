'use strict';
// The wallet sheet's checkout when the same purchase is sent again after Billing closed payments (the review of Shared
// #1012). The first answer is lost (503), the person presses Continue again with the same key, and Billing answers from
// what that key did: paid and booked (intent settled, no checkout_url, its closed words). The form gives way to Billing's
// words, with nothing left to fill in or send, the balance is read again and the status says the payment went through.
// Before, it said "Checkout is unavailable." over the purchase form. One whose balance read then fails says to open Wallet
// again; an answer that is not settled never says it went through; a retry refused as not confirmed shows the words too.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const { eventually } = h;
const { fixture, openWalletPage } = require('./helpers/wallet-fixture');
if (!h.findChrome()) { console.log('wallet-payments-paid-chrome: skipped (Chrome unavailable)'); process.exit(0); }
const WALLET = '/api/v1/me/wallet';
const BUY = '/api/v1/me/vibes/buy';
const words = { title: 'We\u2019re not taking your money yet', message: 'Until we get it right, payments are off.' };
const closed = { open: false, ...words };
const PAID = 'This payment went through: what you bought is in your balance.';
const PAID_UNREAD = 'This payment went through. Open Wallet again to see your new balance.';
const REFUSAL = 'We\u2019re not taking payments right now. This checkout was opened before we turned them off: if you finished paying, it is credited as soon as the provider confirms it. Do not start another payment.';
const CONTROLS = `document.querySelectorAll('.ov-wallet-checkout :is(input, select, [type=submit], .ov-wallet-pack)').length`;
const TITLE = `(document.querySelector('.ov-wallet-checkout :is(.ov-paynote-title, h3)') || {}).textContent`;
const STATUS = `[document.querySelector('.ov-wallet-status').textContent, document.querySelector('.ov-wallet-status').classList.contains('is-error')]`;
const addVibes = `[...document.querySelectorAll('.ov-wallet-balance.is-vibes button')].find((b) => b.textContent === 'Add Vibes')`;
const lost = { status: 503, body: { detail: 'This is temporarily unavailable. Please try again.' } };
const replay = (status) => ({ status: 200, body: { intent: { id: 'int_1', status }, checkout_url: null, payments: closed } });
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-wallet-paid-'));
    const browser = await h.launch({ tmpDir });
    try {
        const cases = [
            { name: 'paid', width: 390, answers: [lost, replay('settled')], status: [PAID, false], reread: true },
            { name: 'paid, read fails', width: 1280, answers: [lost, replay('settled')], failRead: true, status: [PAID_UNREAD, false] },
            { name: 'not settled', width: 390, answers: [lost, replay('created')], status: ['Checkout is unavailable.', true], open: true },
            { name: 'not confirmed', width: 1280, status: [REFUSAL, true],
                answers: [lost, { status: 409, body: { code: 'billing.payments_closed', detail: REFUSAL, details: { payments: closed, intent: { id: 'int_1', status: 'created' } } } }] },
        ];
        for (const c of cases) {
            const f = fixture({ v2: true });
            f.answerPurchases(...c.answers);
            const p = await openWalletPage(browser, await browser.newContext(), { width: c.width, height: 900 });
            await p.goto(await f.start(), { maxMs: 5000 });
            await p.evaluate(`OpenVibeNavbar.openWallet(); true`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-item') && !!(${addVibes})`), `${c.name}: the wallet answered`), { timeout: 15000 });
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout [type=submit]')`), `${c.name}: the purchase form`));
            // The first answer is lost; the form stays, and Continue sends the same purchase again.
            await p.evaluate(`document.querySelector('.ov-wallet-checkout [type=submit]').click(); true`);
            await eventually(async () => assert.deepStrictEqual(await p.evaluate(STATUS), [lost.body.detail, true], `${c.name}: the lost answer is said`));
            await eventually(async () => assert.ok(await p.evaluate(`!document.querySelector('.ov-wallet-checkout [type=submit]').disabled`), `${c.name}: Continue again`));
            // Billing closed payments meanwhile: its wallet answers say so from now on.
            f.setPayments(closed); if (c.failRead) f.failWallet(true);
            const reads = f.calls.filter((x) => x.path === WALLET).length;
            await p.evaluate(`document.querySelector('.ov-wallet-checkout [type=submit]').click(); true`);
            await eventually(async () => assert.deepStrictEqual(await p.evaluate(STATUS), c.status, `${c.name}: what Billing said of this purchase`), { timeout: 15000 });
            const buys = f.calls.filter((x) => x.path === BUY);
            assert.strictEqual(buys.length, 2, `${c.name}: asked twice`);
            assert.strictEqual(buys[1].body.idempotency_key, buys[0].body.idempotency_key, `${c.name}: with the same key`);
            if (c.open) {
                assert.ok(await p.evaluate(CONTROLS) > 0, `${c.name}: the form stays as it was`);
                assert.strictEqual(f.calls.filter((x) => x.path === WALLET).length, reads, `${c.name}: no balance read`);
            } else {
                await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), words.title, `${c.name}: Billing's words in place of the form`), { timeout: 15000 });
                assert.strictEqual(await p.evaluate(CONTROLS), 0, `${c.name}: nothing left to fill in or send`);
                assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-wallet-checkout').length`), 1, `${c.name}: one checkout`);
                assert.strictEqual(await p.evaluate(`document.activeElement.textContent`), 'Got it', `${c.name}: focus on Got it`);
            }
            if (c.reread) assert.ok(f.calls.filter((x) => x.path === WALLET).length > reads, `${c.name}: the balance read again`);
            assert.ok(await p.evaluate(`document.documentElement.scrollWidth - innerWidth`) <= 0, `${c.name}: nothing sideways`);
            await f.close();
        }
        console.log('wallet-payments-paid-chrome: a purchase sent again after payments closed says it went through when Billing booked it, shows Billing\'s words in place of the form, and never says paid when it was not');
    } finally {
        await browser.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
