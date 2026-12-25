'use strict';
// The wallet sheet's checkout and Billing's payments (the review of Shared #1012): a reopened sheet starts from what the
// tab kept, but only this opening's own answer may offer anything for sale. A checkout opened from the kept copy is drawn
// again when the fresh answer says closed, does not say, fails or says open; the balances stay. A closed checkout says
// so at once, before ov-payments-note.js arrives (slow) and where it never does (missing), and that file takes no focus.
// (3) focus-on-fresh-redraw: focus on a card's control (Add Vibes, How to earn, What are Vibes?) when the fresh answer, or
// the store after it, draws the cards again goes to the same control in the new cards, or to the Wallet heading when that
// control is disabled now (adding paused); focus outside the cards (the window's Close) is left alone.
// (4) dismiss-after-freeze: Got it in a notice that a freeze drew after the tap sends focus to the Wallet heading, since
// Add Vibes is disabled. (5) chosen-provider: a Card purchase does not follow another listed provider's checkout host.
// (6) closed-after-read: a purchase Billing refuses because payments closed after the read shows Billing's notice instead.
// (7) providers-vanish: providers gone from a fresh read while the person types in the form leave focus on its Got it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const { eventually } = h;
const { fixture, openWalletPage } = require('./helpers/wallet-fixture');
if (!h.findChrome()) { console.log('wallet-payments-fresh-chrome: skipped (Chrome unavailable)'); process.exit(0); }
const WALLET = '/api/v1/me/wallet';
const words = { title: 'We\u2019re not taking your money yet', message: 'Until we get it right, payments are off.' };
const UNSURE = 'We can\u2019t check payments right now';
const CONTROLS = `document.querySelectorAll('.ov-wallet-checkout :is(input, select, [type=submit], .ov-wallet-pack)').length`;
const TITLE = `(document.querySelector('.ov-wallet-checkout :is(.ov-paynote-title, h3)') || {}).textContent`;
const addVibes = `[...document.querySelectorAll('.ov-wallet-balance.is-vibes button')].find((b) => b.textContent === 'Add Vibes')`;
const STORE = '/api/v1/store';
const CONTROL = {
    add: addVibes,
    earn: `document.querySelector('.ov-wallet-balance.is-coins a.ov-wallet-button')`,
    facts: `document.querySelector('.ov-wallet-balance.is-vibes .ov-wallet-facts summary')`,
    // The open window's Close: a closed one stays in the page, empty, while it goes out (is-out).
    close: `document.querySelector('.ovw:not(.is-out) .ovw-x, dialog.ov-wallet[open] .ov-wallet-close')`,
};
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-wallet-payments-'));
    const browser = await h.launch({ tmpDir });
    const page = async (base, width) => {
        const p = await openWalletPage(browser, await browser.newContext(), { width, height: 900 });
        await p.goto(base, { maxMs: 5000 });
        return p;
    };
    // Opens the sheet and waits for this opening's own answer (the store drawn after it); the tab keeps what it showed.
    const openFresh = async (p) => {
        await p.evaluate(`OpenVibeNavbar.openWallet(); true`);
        await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-item') && !!(${addVibes})`), 'the wallet answered'), { timeout: 15000 });
    };
    try {
        // (1) Kept open, then Billing's fresh answer: closed, not saying, failing, and kept closed, then open.
        const cases = [
            { name: 'closed', width: 390, before: null, after: (f) => f.setPayments({ open: false, ...words }), title: words.title },
            { name: 'unknown', width: 390, before: null, after: (f) => f.setPayments({}), title: UNSURE },
            { name: 'failure', width: 1280, before: null, after: (f) => f.failWallet(true), title: UNSURE },
            { name: 'open', width: 1280, before: { open: false, ...words }, after: (f) => f.setPayments(null), title: null },
        ];
        for (const c of cases) {
            const f = fixture({ v2: true, payments: c.before });
            const p = await page(await f.start(), c.width);
            await openFresh(p);
            await p.evaluate(`OpenVibeWallet.close(); true`);
            f.hold(WALLET); c.after(f);
            // Reopened: the kept balances at once, the fresh answer held back.
            await p.evaluate(`OpenVibeNavbar.openWallet(); true`);
            await eventually(async () => assert.ok(await p.evaluate(`!!(${addVibes})`), `${c.name}: the kept sheet`), { timeout: 15000 });
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout')`), `${c.name}: the checkout opened`));
            assert.strictEqual(await p.evaluate(CONTROLS), 0, `${c.name}: nothing for sale from the kept copy`);
            assert.strictEqual(await p.evaluate(TITLE), 'Checking payments', `${c.name}: it says it is checking`);
            assert.ok(await p.evaluate(`document.querySelector('.ov-wallet-checkout').contains(document.activeElement)`), `${c.name}: the tap moved focus into it`);
            f.release(WALLET);
            if (c.title) {
                await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), c.title, `${c.name}: the fresh words`), { timeout: 15000 });
                assert.strictEqual(await p.evaluate(CONTROLS), 0, `${c.name}: still nothing to fill in or send`);
            } else {
                await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout input[type=number]')`), 'open: the purchase form'), { timeout: 15000 });
                assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-wallet-checkout.is-closed, .ov-wallet-checkout .ov-paynote').length`), 0, 'open: no closed note left');
                assert.strictEqual(await p.evaluate(`document.activeElement === document.querySelector('.ov-wallet-checkout input[type=number]')`), true, 'open: focus follows into the form it was in');
            }
            assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-wallet-checkout').length`), 1, `${c.name}: one checkout`);
            assert.ok(await p.evaluate(`(() => { const v = document.querySelector('.ov-wallet-balance.is-vibes .ov-wallet-value'); return !!v && v.getBoundingClientRect().height > 0; })()`), `${c.name}: the balance stays`);
            if (c.name === 'failure') assert.ok(await p.evaluate(`document.querySelector('.ov-wallet-status').classList.contains('is-error')`), 'failure: the sheet says the read failed');
            assert.ok(await p.evaluate(`document.documentElement.scrollWidth - innerWidth`) <= 0, `${c.name}: nothing sideways`);
            await f.close();
        }
        // (2) The words at once while ov-payments-note.js is slow; its note later takes no focus. Missing: the words stay.
        for (const [mode, width] of [['slow', 390], ['missing', 1280]]) {
            const f = fixture({ v2: true, payments: { open: false, ...words } });
            if (mode === 'slow') f.hold('ov-payments-note.js'); else f.missing('ov-payments-note.js');
            const p = await page(await f.start(), width);
            await openFresh(p);
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout')`), `${mode}: the checkout opened`));
            assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-checkout :is(h3, p)')].map((n) => n.textContent)`), [words.title, words.message], `${mode}: Billing's words at once`);
            assert.strictEqual(await p.evaluate(CONTROLS), 0, `${mode}: nothing to fill in or send`);
            assert.strictEqual(await p.evaluate(`document.activeElement.textContent`), 'Got it', `${mode}: the tap moved focus to its button`);
            // The person moves on before the note's file comes.
            await p.evaluate(`document.querySelector('.ov-wallet-facts summary').focus(); true`);
            if (mode === 'slow') {
                f.release('ov-payments-note.js');
                await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout .ov-paynote')`), 'slow: the note arrives'), { timeout: 15000 });
                assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-checkout :is(h3, h3 + p)')].map((n) => n.textContent)`), [words.title, words.message], 'slow: the words once, in the note');
            } else {
                await eventually(async () => assert.ok(await p.evaluate(`[...document.scripts].some((s) => s.src.includes('ov-payments-note.js'))`), 'missing: it was asked for'));
                await p.evaluate(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))`);
                assert.strictEqual(await p.evaluate(TITLE), words.title, 'missing: the words stay');
            }
            assert.strictEqual(await p.evaluate(`document.activeElement.textContent`), 'What are Vibes?', `${mode}: focus stays where the person put it`);
            await p.evaluate(`[...document.querySelectorAll('.ov-wallet-checkout button')].at(-1).click()`);
            assert.deepStrictEqual(await p.evaluate(`[document.querySelectorAll('.ov-wallet-checkout').length, document.activeElement.textContent]`), [0, 'Add Vibes'], `${mode}: Got it returns to Add Vibes`);
            await f.close();
        }
        // (3) focus-on-fresh-redraw. fresh: the kept cards had focus when this opening's answer drew them again; later: the
        // fresh cards had it when the store's answer did.
        const answer = {
            closed: (f) => { f.freeze(false); f.setPayments({ open: false, ...words }); },
            unknown: (f) => { f.freeze(false); f.setPayments({}); },
            open: (f) => { f.freeze(false); f.setPayments(null); },
            frozen: (f) => { f.freeze(true); f.setPayments(null); },
        };
        const rounds = {
            390: [['fresh', 'closed', 'add'], ['fresh', 'unknown', 'facts'], ['later', 'open', 'earn'], ['later', 'closed', 'add'], ['fresh', 'open', 'close']],
            1280: [['fresh', 'open', 'earn'], ['later', 'closed', 'facts'], ['later', 'unknown', 'add'], ['fresh', 'frozen', 'add']],
        };
        for (const [width, list] of Object.entries(rounds)) {
            const f = fixture({ v2: true });
            const p = await page(await f.start(), Number(width));
            await openFresh(p);
            for (const [when, said, control] of list) {
                const name = `focus-on-fresh-redraw ${width} ${when} ${said} ${control}`;
                await p.evaluate(`OpenVibeWallet.close(); true`);
                answer[said](f); f.hold(WALLET); if (when === 'later') f.hold(STORE);
                await p.evaluate(`OpenVibeNavbar.openWallet(); true`);
                await eventually(async () => assert.ok(await p.evaluate(`!!(${addVibes}) && !document.querySelector('.ov-wallet-item')`), `${name}: the kept sheet`), { timeout: 15000 });
                if (when === 'later') {
                    await p.evaluate(`window._kept = ${addVibes}; true`);
                    f.release(WALLET);
                    await eventually(async () => assert.ok(await p.evaluate(`!window._kept.isConnected && !!(${addVibes})`), `${name}: the fresh cards`), { timeout: 15000 });
                }
                // The fold is open when its summary has focus, so the redraw must keep it open too.
                await p.evaluate(`(() => { const c = ${CONTROL[control]}; if (c.tagName === 'SUMMARY') c.parentElement.open = true; c.focus(); window._was = document.activeElement; return true; })()`);
                assert.ok(await p.evaluate(`document.activeElement === ${CONTROL[control]}`), `${name}: focus on it`);
                f.release(when === 'later' ? STORE : WALLET);
                await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-item')`), `${name}: the store drawn`), { timeout: 15000 });
                if (control === 'close') {
                    assert.strictEqual(await p.evaluate(`document.activeElement === window._was`), true, `${name}: focus outside the cards stays`);
                } else if (said === 'frozen') {
                    assert.strictEqual(await p.evaluate(`(${addVibes}).disabled`), true, `${name}: adding is paused`);
                    assert.strictEqual(await p.evaluate(`document.activeElement === document.getElementById('ov-wallet-title')`), true, `${name}: the Wallet heading has focus`);
                } else {
                    assert.strictEqual(await p.evaluate(`window._was.isConnected`), false, `${name}: the cards were drawn again`);
                    assert.strictEqual(await p.evaluate(`document.activeElement === ${CONTROL[control]}`), true, `${name}: focus on the same control in the new cards`);
                    if (control === 'facts') assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-facts').open`), true, `${name}: its fold still open`);
                }
                assert.ok(await p.evaluate(`document.documentElement.scrollWidth - innerWidth`) <= 0, `${name}: nothing sideways`);
            }
            await f.close();
        }
        // (4) dismiss-after-freeze (the review of #1012 (2)): Add Vibes tapped on the kept sheet, then the fresh answer says
        // adding is paused. Enter on Got it takes the notice away with focus in it; Add Vibes is disabled now, so focus goes to
        // the Wallet heading and stays in the sheet.
        for (const width of [390, 1280]) {
            const name = `dismiss-after-freeze ${width}`;
            const f = fixture({ v2: true });
            const p = await page(await f.start(), width);
            await openFresh(p);
            await p.evaluate(`OpenVibeWallet.close(); true`);
            f.freeze(true); f.hold(WALLET);
            await p.evaluate(`OpenVibeNavbar.openWallet(); true`);
            await eventually(async () => assert.ok(await p.evaluate(`!!(${addVibes}) && !document.querySelector('.ov-wallet-item')`), `${name}: the kept sheet`), { timeout: 15000 });
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), 'Checking payments', `${name}: it says it is checking`));
            f.release(WALLET);
            await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), 'Adding Vibes is paused', `${name}: the fresh words`), { timeout: 15000 });
            assert.strictEqual(await p.evaluate(`(${addVibes}).disabled`), true, `${name}: Add Vibes is disabled now`);
            assert.strictEqual(await p.evaluate(`document.activeElement.textContent`), 'Got it', `${name}: focus followed into the notice`);
            for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-wallet-checkout').length`), 0, `${name}: the notice is gone`));
            assert.strictEqual(await p.evaluate(`document.activeElement === document.getElementById('ov-wallet-title')`), true, `${name}: the Wallet heading has focus`);
            await f.close();
        }
        // (5) chosen-provider (the review of #1012 (4)): Billing lists Card and PayPal; the person keeps Card, and the purchase
        // answers with PayPal's host. The sheet refuses it and stays. Cancel, like Got it, returns focus to Add Vibes.
        {
            const f = fixture({ v2: true });
            f.setProviders([{ name: 'stripe', hosts: ['checkout.stripe.test'] }, { name: 'paypal', hosts: ['www.paypal.test'] }]);
            f.checkoutAt('https://www.paypal.test/checkoutnow?token=1');
            const base = await f.start();
            const p = await page(base, 390);
            await openFresh(p);
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout select')`), 'chosen-provider: the purchase form'), { timeout: 15000 });
            await p.evaluate(`[...document.querySelectorAll('.ov-wallet-checkout button')].find((b) => b.textContent === 'Cancel').click()`);
            assert.deepStrictEqual(await p.evaluate(`[document.querySelectorAll('.ov-wallet-checkout').length, document.activeElement === (${addVibes})]`), [0, true], 'chosen-provider: Cancel returns to Add Vibes');
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout select')`), 'chosen-provider: the form again'));
            assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-checkout select').value`), 'stripe', 'chosen-provider: Card is chosen');
            await p.evaluate(`document.querySelector('.ov-wallet-checkout [type=submit]').click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-status').textContent`), 'Checkout is unavailable.', 'chosen-provider: PayPal\'s host is refused for Card'), { timeout: 15000 });
            const buy = f.calls.filter((c) => c.path === '/api/v1/me/vibes/buy');
            assert.deepStrictEqual(buy.map((c) => c.body.provider), ['stripe'], 'chosen-provider: one purchase, with Card');
            assert.strictEqual(await p.evaluate(`location.origin`), base, 'chosen-provider: the page did not leave');
            await f.close();
        }
        // (6) closed-after-read: the sheet read payments open, then Billing closed them; the purchase answers 409
        // billing.payments_closed with its words (details.payments). The form gives way to Billing's notice, nothing to fill
        // in or press but Got it, focus in it; the refusal stays in the status. Before: the form kept its prices and its button.
        for (const width of [390, 1280]) {
            const name = `closed-after-read ${width}`;
            const f = fixture({ v2: true });
            const refusal = 'We\u2019re not taking payments yet: OpenVibe is still being built. Nothing was charged.';
            f.refuseBuy({ type: 'https://openvibe.network/problems/billing.payments_closed', title: 'Conflict', status: 409, code: 'billing.payments_closed',
                detail: refusal, error: refusal, details: { payments: { open: false, ...words } } });
            const p = await page(await f.start(), width);
            await openFresh(p);
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout [type=submit]')`), `${name}: the purchase form`), { timeout: 15000 });
            await p.evaluate(`document.querySelector('.ov-wallet-checkout [type=submit]').click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet-status').textContent`), refusal, `${name}: the refusal is said`), { timeout: 15000 });
            await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), words.title, `${name}: Billing's words in place of the form`), { timeout: 15000 });
            assert.strictEqual(await p.evaluate(CONTROLS), 0, `${name}: nothing left to buy with`);
            assert.strictEqual(await p.evaluate(`document.activeElement.textContent`), 'Got it', `${name}: focus on Got it`);
            assert.strictEqual(f.calls.filter((c) => c.path === '/api/v1/me/vibes/buy').length, 1, `${name}: one purchase asked`);
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(TITLE), words.title, `${name}: Add Vibes again shows the notice`));
            assert.strictEqual(await p.evaluate(CONTROLS), 0, `${name}: still nothing to buy with`);
            assert.ok(await p.evaluate(`document.documentElement.scrollWidth - innerWidth`) <= 0, `${name}: nothing sideways`);
            await f.close();
        }
        // (7) providers-vanish (the review of #1012 (4)): the person types in the open Vibes form while a store purchase's
        // wallet read is out; that answer lists no provider. The form is drawn again as "not available" with Got it, and
        // focus goes to Got it in it, never out of the sheet. Before: the redrawn form had no control and focus fell out.
        for (const width of [390, 1280]) {
            const name = `providers-vanish ${width}`;
            const f = fixture({ v2: true });
            const p = await page(await f.start(), width);
            await openFresh(p);
            f.hold(WALLET);
            await p.evaluate(`document.querySelector('.ov-wallet-item .ov-wallet-price:not(:disabled)').click()`);
            await eventually(async () => assert.ok(f.calls.some((c) => /^\/api\/v1\/store\/[^/]+\/buy$/.test(c.path)), `${name}: the item bought`), { timeout: 15000 });
            await p.evaluate(`(${addVibes}).click()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-checkout input[type=number]')`), `${name}: the purchase form`), { timeout: 15000 });
            await p.evaluate(`(() => { const i = document.querySelector('.ov-wallet-checkout input[type=number]'); i.focus(); i.select(); return true; })()`);
            await p.send('Input.insertText', { text: '25' });
            assert.strictEqual(await p.evaluate(`document.activeElement === document.querySelector('.ov-wallet-checkout input[type=number]')`), true, `${name}: typing in the form`);
            f.setProviders([]); f.release(WALLET);
            await eventually(async () => assert.strictEqual(await p.evaluate(`(document.querySelector('.ov-wallet-checkout p') || {}).textContent`), 'Checkout is not available right now. Please try again later.', `${name}: the form gives way`), { timeout: 15000 });
            assert.strictEqual(await p.evaluate(CONTROLS), 0, `${name}: nothing left to buy with`);
            assert.deepStrictEqual(await p.evaluate(`[document.querySelector('.ov-wallet-checkout').contains(document.activeElement), document.activeElement.textContent]`), [true, 'Got it'], `${name}: focus on Got it in the form`);
            await p.evaluate(`document.activeElement.click()`);
            assert.deepStrictEqual(await p.evaluate(`[document.querySelectorAll('.ov-wallet-checkout').length, document.activeElement === (${addVibes})]`), [0, true], `${name}: Got it returns to Add Vibes`);
            await f.close();
        }
        console.log('wallet-payments-fresh-chrome: a kept checkout follows the fresh answer (closed, unknown, failure, open) with the balance kept; the words at once, no focus taken; focus kept through a redraw (focus-on-fresh-redraw); dismissal after a freeze keeps focus in the sheet; a purchase follows only the chosen provider\'s host; a purchase refused as closed shows Billing\'s notice; providers gone while typing leave focus on Got it');
    } finally {
        await browser.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
