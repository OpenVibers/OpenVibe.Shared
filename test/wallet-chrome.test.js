'use strict';
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const { avatarUrl, fixture, openWalletPage } = require('./helpers/wallet-fixture');
if (!h.findChrome()) { console.log('wallet-chrome: skipped (Chrome unavailable)'); process.exit(0); }
const escape = async (p) => {
    const key = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
};
async function look(p, scheme) {
    const t = BUILTIN_THEMES.find(({ id }) => id === (scheme === 'light' ? 'paper' : 'vibe'));
    await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        const apply = () => {
            document.documentElement.dataset.theme = ${JSON.stringify(t.id)};
            for (const [k, v] of Object.entries(${JSON.stringify(t.variables)})) document.documentElement.style.setProperty(k, v);
        };
        if (document.documentElement) apply(); else addEventListener('DOMContentLoaded', apply, { once: true });
    ` });
}
(async () => {
    const f = fixture(), base = await f.start();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-wallet-test-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) for (const scheme of ['dark', 'light']) {
            const context = await browser.newContext(), p = await openWalletPage(browser, context, { width, height: 900 });
            await look(p, scheme);
            await p.goto(base, { maxMs: 5000 });
            assert.equal(await p.evaluate('document.documentElement.dataset.theme'), scheme === 'light' ? 'paper' : 'vibe');
            assert(!p.state.urls.some((u) => u.includes('ov-wallet.js')), 'sheet is lazy');
            await eventually(async () => {
                assert(p.walletAvatarUrls.includes(`${avatarUrl}?s=64`), 'the fixture served the canonical subject avatar request');
                assert(await p.evaluate(`[...document.images].some(img => img.currentSrc === ${JSON.stringify(avatarUrl + '?s=64')} && img.complete && img.naturalWidth === 7)`),
                    'Chrome decoded the fixture response rather than the fallback avatar');
            });
            await p.evaluate(`document.querySelector('[data-chip-id]').click()`);
            await eventually(async () => assert.ok(await p.evaluate(`document.querySelector('.ov-wallet')?.innerText.includes('Add Vibes') &&
                !!document.querySelector('.ov-wallet-act-t strong')`), 'the real wallet and its activity are painted'));
            await eventually(async () => assert.ok(await p.evaluate(`[...document.styleSheets].some(s => (s.href || '').includes('ov-wallet.css')) &&
                [...document.styleSheets].some(s => (s.href || '').includes('ov-window.css'))`), 'both wallet styles applied'));
            // The wallet opens with a scale animation; sizes are read once it has settled (a measurement mid-animation read
            // 40 px buttons as smaller, about one run in four). Only the wallet's own: 4.344.0's orb and sign-in turns are
            // finite now (three, ~30 s), and waiting for every finite animation on the page waited for them.
            await p.evaluate(`Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.ovw, .ov-wallet') && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => true)`);
            const metrics = await p.evaluate(`(() => { const d=document.querySelector('.ov-wallet'); return {open:!!(d&&(d.open||d.closest('.ovw'))), width:document.documentElement.scrollWidth, inner:d&&d.scrollWidth, box:d&&d.clientWidth, lock:document.documentElement.style.overflow, text:d&&d.innerText, buttons:[...d.querySelectorAll('button,a')].map(b=>b.getBoundingClientRect().height)} })()`);
            assert(metrics.open, 'first chip tap opens wallet'); assert.strictEqual(metrics.width, width); assert(metrics.inner <= metrics.box + 1);
            assert.strictEqual(metrics.lock, 'hidden'); assert(metrics.text.includes('Add Vibes'));
            // What each one is (the owner, 12-11: "a virtual account credit balance to be spent on our goods and services"):
            // Vibes say they are the credit balance, in dollars of credit, with the facts a tap away; OpenCoins are free points.
            for (const said of ['Your credit balance', '$4.00 of credit', 'What are Vibes?', 'Free points']) assert(metrics.text.includes(said), said);
            // A Vibes line is in hundredths at par: the 25 of a tip read 0.25 Vibes, never 25 (12-11).
            assert(/-0\.25 Vibes/.test(metrics.text) && !/-25 Vibes/.test(metrics.text), 'a Vibes line at its scale');
            // UI note #500 (12-11): an activity reason was one cut line on a phone ("For the quest …"); it wraps, whole.
            assert(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-act-t strong')].every((s) => s.scrollHeight <= s.clientHeight + 1 && s.scrollWidth <= s.clientWidth + 1)`), 'activity reasons are whole');
            assert(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-facts li')].some(li => /not a bank account/i.test(li.textContent))`), 'the facts say what Vibes are not');
            assert(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-facts li')].some(li => /never expire/i.test(li.textContent))`), 'the facts promise Vibes never expire (the owner, 12-11)'); assert(!metrics.text.includes('Top up') && !metrics.text.includes('Real money for AI'), 'Vibes are the balance: no second Balance card (4.378.0)'); assert(!(await p.evaluate(`!!document.querySelector('.ov-wallet-balance.is-balance')`))); assert(/−?-?0\.0042 Vibes/.test(metrics.text) && !/\$0\.00/.test(metrics.text), 'an AI charge in dollars reads as Vibes at par');
            assert(/for the quest Publish a video/i.test(metrics.text), 'a money reason is a sentence, not a key (4.221.0: drawn with its first letter up)');
            assert(!/quest:publish|Daily quest completed/.test(metrics.text));
            assert(await p.evaluate(`[...document.querySelectorAll('.ov-wallet-event a')].some(a=>a.getAttribute('href')==='https://openvibe.quest/quests/publish-a-video')`), 'the reason links to its subject');
            assert(metrics.buttons.every((height) => height >= 44), '44px controls');
            if (process.env.WALLET_SCREENSHOT_DIR) {
                fs.mkdirSync(process.env.WALLET_SCREENSHOT_DIR, { recursive: true });
                const shot = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
                fs.writeFileSync(path.join(process.env.WALLET_SCREENSHOT_DIR, `wallet-${width}-${scheme}.png`), Buffer.from(shot.data, 'base64'));
            }
            const wasWorn = await p.evaluate(`document.querySelector('.ov-wallet').innerText.includes('Unequip')`);
            await p.evaluate(`[...document.querySelectorAll('.ov-wallet button')].find(b=>/^(Equip|Unequip)$/.test(b.textContent)).click()`);
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('.ov-wallet').innerText.includes('Unequip')`), !wasWorn));
            await p.evaluate(`[...document.querySelectorAll('.ov-wallet button')].find(b=>b.textContent==='Add Vibes').click()`);
            assert(await p.evaluate(`document.querySelector('.ov-wallet-checkout').innerText.includes('Continue to checkout')`));
            await escape(p);
            await eventually(async () => assert.strictEqual(await p.evaluate(`!!document.querySelector('.ov-wallet')`), false));
            await eventually(async () => assert.strictEqual(await p.evaluate(`document.documentElement.style.overflow`), ''));
            // why it opened (Live's Donate with no Vibes): plain text at the top, the dialog's description, Close uncovered
            await p.evaluate(`OpenVibeNavbar.openWallet({ note: 'Donating needs Vibes: you have <b>0.00</b>.' })`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet-reason')`), 'the reason shows'));
            // the window slides in from below on a phone: measure once its Close is on screen. Its own Close: the window
            // Escape closed is still fading out in the page for a moment, under this one (CI, 12-21)
            await eventually(async () => assert.ok(await p.evaluate(`(() => { const x = document.querySelector('.ov-wallet-reason').closest('dialog, [role="dialog"]').querySelector('.ov-wallet-close, .ovw-x'); if (!x) return true; const r = x.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; })()`), 'the wallet has settled on screen'));
            const why = await p.evaluate(`(() => { const n = document.querySelector('.ov-wallet-reason'), d = n.closest('dialog, [role="dialog"]'), x = d && d.querySelector('.ov-wallet-close, .ovw-x');
                const r = x ? x.getBoundingClientRect() : null; const at = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
                return { text: n.textContent, html: n.innerHTML.includes('<b>'), described: !!d && d.getAttribute('aria-describedby') === n.id, focused: !!d && d.contains(document.activeElement), close: !x || at === x || x.contains(at) }; })()`);
            // (the review of Live #1674: the note described an inner div, not the dialog that holds focus)
            assert.deepStrictEqual(why, { text: 'Donating needs Vibes: you have <b>0.00</b>.', html: false, described: true, focused: true, close: true }, 'the note is plain text, the focused dialog\'s description, and Close stays clear');
            await escape(p);
            await eventually(async () => assert.strictEqual(await p.evaluate(`!!document.querySelector('.ov-wallet')`), false, 'Escape still closes it'));
            await p.evaluate(`OpenVibeNavbar.openWallet()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ov-wallet') &&
                !document.querySelector('.ov-wallet-reason')`), 'a new ordinary wallet has no old reason'));
            await p.evaluate(`OpenVibeNavbar.setUser(null,null)`);
            await eventually(async () => assert.strictEqual(await p.evaluate(`!!document.querySelector('.ov-wallet')`), false, 'signout closes private content'));
            const exceptions = p.state.errors || [];
            assert.strictEqual(exceptions.length, 0, JSON.stringify(exceptions));
            await p.close(); await context.dispose();
        }
        // A cold load must not leave the earlier, reasonless request underneath a later Donate request.
        for (const width of [390, 1280]) for (const scheme of ['dark', 'light']) {
            const cold = fixture(), coldBase = await cold.start();
            const context = await browser.newContext();
            const p = await openWalletPage(browser, context, { width, height: 900 });
            try {
                await look(p, scheme);
                await p.goto(coldBase, { maxMs: 5000 });
                assert.equal(await p.evaluate('document.documentElement.dataset.theme'), scheme === 'light' ? 'paper' : 'vibe');
                cold.holdWindow();
                await p.evaluate(`window.walletRequests = [OpenVibeNavbar.openWallet(),
                    OpenVibeNavbar.openWallet({ note: 'A later Donate reason' })]; true`);
                await eventually(() => assert.ok(cold.windowRequests.length, 'the window script reached the held response'));
                cold.releaseWindow();
                await p.evaluate('Promise.all(window.walletRequests).then(() => true)');
                const settled = await p.evaluate(`(() => {
                    const top = window.OVWindow.top().el, why = top.querySelector('.ov-wallet-reason');
                    return { windows: document.querySelectorAll('.ov-wallet').length, note: why?.textContent,
                        description: top.getAttribute('aria-describedby') === why?.id, focused: top.contains(document.activeElement) };
                })()`);
                assert.deepStrictEqual(settled, { windows: 1, note: 'A later Donate reason', description: true, focused: true },
                    `${width}px ${scheme}: only the latest Wallet opening owns the note and focus`);
                await escape(p);
                await eventually(async () => assert.ok(await p.evaluate(`!document.querySelector('.ov-wallet') &&
                    document.documentElement.style.overflow === ''`), 'one Escape closes the only wallet and unlocks the page'));
            } finally { cold.releaseWindow(); await context.dispose(); await cold.close(); }
        }
        assert(f.calls.filter((c) => c.path.includes('/me/')).every((c) => c.authorization === 'Bearer wallet-fixture' && !c.cookie));
        console.log('wallet Chrome: phone/desktop, both themes, lazy loading, zeros, equip, checkout, Escape, account change and no overflow');
    } finally { await browser.close(); await f.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
