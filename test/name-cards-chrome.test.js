'use strict';
const serveCss = require('./helpers/serve-css');
// Three names dealt as living cards (name-cards.js, item 124): real headless Chrome on docs/names-demo.html, the page
// that stands in for the server (a fixed seed, a few names taken, answers after 150 ms).
// 390 px, touch, dark: three cards dealt one after another in a radio group, the first in front and the other two peeping
// out behind it; each figure wakes once its card has landed; a swipe brings the next card forward and the button says
// "I'm …"; Deal again gathers them and deals three others; Type my own turns the middle card into a field whose picture
// changes with every letter, says taken and offers three joined names without digits, and a free one can be taken;
// closing keeps the first card, as the page said before. 1280 px, light, keyboard: three side by side, arrows choose,
// Enter takes it, Say it reads the two words. 420 x 640 (the sign-in popup): the button in sight, nothing sideways.
// Off deals without motion, Calm fades. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('name-cards-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/docs/names-demo.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(path.join(ROOT, 'docs', 'names-demo.html'))); }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const hand = `(() => { const cs = [...document.querySelectorAll('.ovnc-card')]; return { role: document.querySelector('.ovnc-hand').getAttribute('role'),
    cards: cs.map((c) => { const r = c.getBoundingClientRect(); return { name: (c.querySelector('.ovnc-name') || {}).textContent, from: c.querySelector('.ovnc-from').textContent,
        role: c.getAttribute('role'), checked: c.getAttribute('aria-checked'), pos: c.dataset.pos, tab: c.tabIndex, cls: c.className, left: r.left, right: r.right, top: r.top, x: r.left + r.width / 2, y: r.top + r.height / 2,
        still: !c.querySelector('.ovnc-art svg style') }; }),
    go: document.querySelector('.ovnc-go').textContent, goOff: document.querySelector('.ovnc-go').disabled, keep: document.querySelector('.ovnc-keep').textContent,
    status: document.querySelector('.ovnc-status').textContent, chips: [...document.querySelectorAll('.ovnc-chip')].map((c) => c.textContent) }; })()`;
const touch = (p, type, x, y) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }] });
async function tap(p, sel) {
    const b = await p.evaluate(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await touch(p, 'touchStart', b.x, b.y);
    await touch(p, 'touchEnd');
}
async function swipe(p, x, y, dx) {
    await touch(p, 'touchStart', x, y);
    for (let k = 1; k <= 5; k++) await touch(p, 'touchMove', x + (dx * k) / 5, y + k);
    await touch(p, 'touchEnd');
}
const key = async (p, k, code, vk) => { for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk }); };
const noSideways = async (p, what) => assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what}: no sideways scroll`);
const small = (p) => p.evaluate(`[...document.querySelectorAll('.ovnc button:not([hidden]), .ovnc-card, .ovnc-field')].map((b) => [b.className, Math.round(b.getBoundingClientRect().height), Math.round(b.getBoundingClientRect().width)]).filter(([, hh, w]) => hh < 44 || w < 44)`);
// How the cards were dealt, seen the moment the page has them (the landing takes under a second).
const DEALT = "new MutationObserver((l, mo) => { const cs = document.querySelectorAll('.ovnc-card'); if (cs.length !== 3) return; mo.disconnect(); window.__dealt = [...cs].map((c) => [c.className, c.style.getPropertyValue('--i'), !c.querySelector('.ovnc-art svg style')]); window.__looked = !!document.getElementById('ov-name-cards-css').sheet; }).observe(document, { childList: true, subtree: true });";
// The cards have stopped moving (their transitions ended).
const settled = (p) => p.evaluate("Promise.all(document.getAnimations().filter((x) => x instanceof CSSTransition).map((x) => x.finished.catch(() => 0))).then(() => 1)");
const awake = (p) => eventually(async () => { const s = await p.evaluate(hand); assert.ok(s.cards.length === 3 && s.cards.every((c) => /is-awake/.test(c.cls) && !c.still), `every figure wakes once its card has landed: ${JSON.stringify(s.cards.map((c) => [c.cls, c.still]))}`); }, { timeout: 4000 });

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-name-cards-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        // ── 390 px, touch, dark ──
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
        await p.send('Page.addScriptToEvaluateOnNewDocument', { source: DEALT });
        await p.goto(`${base}/docs/names-demo.html`, { maxMs: 5000 });
        let s = await p.evaluate(hand);
        assert.strictEqual(s.role, 'radiogroup', 'the hand is a radio group');
        assert.strictEqual(s.cards.length, 3, 'three cards are dealt');
        assert.deepStrictEqual(s.cards.map((c) => c.role), ['radio', 'radio', 'radio'], 'each card is a radio with its name');
        assert.deepStrictEqual(s.cards.map((c) => c.from), ['from OpenVibe.Live', 'New Year\'s', 'from anywhere'], 'one short line says where each name comes from');
        assert.deepStrictEqual(await p.evaluate('window.__dealt'), [['ovnc-card is-dealing', '0', true], ['ovnc-card is-dealing', '1', true], ['ovnc-card is-dealing', '2', true]],
            'they are dealt one after another (--i staggers the landing), figures asleep');
        assert.strictEqual(await p.evaluate('window.__looked'), true, 'and only once their look is here');
        assert.ok((await p.evaluate("[...document.styleSheets].flatMap((x) => { try { return [...x.cssRules]; } catch (e) { return []; } }).map((r) => r.cssText).join(' ')")).includes('animation-delay: calc(var(--i, 0) * 140ms)'), 'each card lands 140 ms after the one before');
        await awake(p);
        s = await p.evaluate(hand);
        const [a, b, c] = s.cards;
        assert.deepStrictEqual(s.cards.map((x) => [x.checked, x.pos, x.tab]), [['true', '0', 0], ['false', '1', -1], ['false', '-1', -1]], 'the first is chosen and in front');
        assert.strictEqual(s.go, `I'm ${a.name}`, 'the button says the name in front');
        assert.strictEqual(s.keep, `Closing this keeps ${a.name}.`, 'the page says what closing keeps');
        assert.strictEqual(await p.evaluate(`document.elementFromPoint(${a.x}, ${a.y}).closest('.ovnc-card') === document.querySelectorAll('.ovnc-card')[0]`), true, 'the first card is in front');
        assert.ok(b.right > a.right + 20 && b.right <= 390 && c.left < a.left - 20 && c.left >= 0, `the other two peep out behind it: ${JSON.stringify([c.left, a.left, a.right, b.right])}`);
        assert.deepStrictEqual(await small(p), [], 'every target is at least 44 px');
        await noSideways(p, '390');
        const goBox = await p.evaluate("document.querySelector('.ovnc-go').getBoundingClientRect().bottom");
        assert.ok(goBox <= 844, 'the button is in reach without scrolling');

        // A swipe to the left brings the next card forward; to the right, the one before.
        await swipe(p, a.x + 60, a.y, -140);
        await eventually(async () => { const t = await p.evaluate(hand); assert.deepStrictEqual([t.cards.map((x) => x.pos), t.go], [['-1', '0', '1'], `I'm ${b.name}`], 'the swipe brought the second card forward'); });
        await swipe(p, a.x - 60, a.y, 140);
        await eventually(async () => assert.strictEqual((await p.evaluate(hand)).go, `I'm ${a.name}`, 'the swipe back brings the first again'));
        // A tap on a card that peeps out brings it forward; the button takes it.
        await settled(p);
        const peek = [b.right - 30, b.y];
        assert.ok(await p.evaluate(`document.elementFromPoint(${peek}).closest('.ovnc-card') === document.querySelectorAll('.ovnc-card')[1]`), 'the second card shows beside the first');
        // A person lifts the finger, then taps: Chrome drops a tap that comes straight after a swipe ends (it stops the swipe).
        await new Promise((r) => setTimeout(r, 800));
        await touch(p, 'touchStart', ...peek); await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(hand)).go, `I'm ${b.name}`, 'a tap on the card behind brings it forward'));
        await tap(p, '.ovnc-go');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('window.demo.picked'), [[b.name, { own: false, kept: false }]], 'the button takes the name'));

        // Deal again: three others.
        await tap(p, '.ovnc-again');
        await eventually(async () => { const t = await p.evaluate(hand); assert.ok(t.cards.length === 3 && t.cards.every((x) => ![a.name, b.name, c.name].includes(x.name)), `three others are dealt: ${JSON.stringify(t.cards.map((x) => x.name))}`); });
        await awake(p);
        s = await p.evaluate(hand);
        let first = s.cards[0].name;
        assert.deepStrictEqual([s.go, s.keep], [`I'm ${first}`, `Closing this keeps ${first}.`], 'the new first card is in front, and closing keeps it');

        // Deal again and Type my own in one go: the field stays and works; the three dealt meanwhile wait behind it.
        await p.evaluate("document.querySelector('.ovnc-again').click(); document.querySelector('.ovnc-own').click()");
        await p.send('Input.insertText', { text: 'zorbex' });
        await new Promise((r) => setTimeout(r, 900));
        await eventually(async () => { const t = await p.evaluate(hand); assert.ok(t.go === "I'm zorbex" && !t.goOff, `the field stays usable while a deal comes in: ${JSON.stringify([t.go, t.goOff])}`); });
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovnc-field').length"), 1, 'one field');
        await p.evaluate("document.querySelector('.ovnc-own').click()");
        await awake(p);
        s = await p.evaluate(hand);
        assert.ok(s.cards.length === 3 && s.cards[0].name !== first && s.go === `I'm ${s.cards[0].name}` && s.keep === `Closing this keeps ${s.cards[0].name}.`, `back to the cards shows the newer three: ${JSON.stringify(s.cards.map((x) => x.name))}`);
        first = s.cards[0].name;

        // And back at the cards before the deal came in: what is shown is what the button says and what is kept.
        await p.evaluate("document.querySelector('.ovnc-again').click(); document.querySelector('.ovnc-own').click(); document.querySelector('.ovnc-own').click()");
        await new Promise((r) => setTimeout(r, 900));
        await awake(p);
        s = await p.evaluate(hand);
        assert.ok(s.cards.length === 3 && s.cards[0].name !== first && s.go === `I'm ${s.cards[0].name}` && s.keep === `Closing this keeps ${s.cards[0].name}.`, `the shown card is the one meant: ${JSON.stringify([s.go, s.keep, s.cards.map((x) => x.name)])}`);
        first = s.cards[0].name;

        // Type my own: the middle card becomes a field; its picture follows every letter.
        await tap(p, '.ovnc-own');
        await eventually(async () => assert.ok(await p.evaluate("document.activeElement && document.activeElement.classList.contains('ovnc-field') && !!document.activeElement.closest('.ovnc-card[aria-checked=true]')"), 'the middle card is a field, in front and focused'));
        const pic = () => p.evaluate("document.querySelector('.ovnc-card.is-own .ovnc-art svg').innerHTML.replace(/id=\"[^\"]*\"|#[A-Za-z0-9_-]+-|url\\(#[^)]*\\)/g, '')");
        const pics = [];
        for (const ch of 'alex') { await p.send('Input.insertText', { text: ch }); pics.push(await pic()); }
        assert.strictEqual(new Set(pics).size, 4, 'the picture changes with every letter');
        await eventually(async () => { const t = await p.evaluate(hand); assert.strictEqual(t.status, 'alex is taken. These are free:', 'taken is said as they type'); });
        s = await p.evaluate(hand);
        assert.ok(s.goOff && s.go === 'I\'m alex', 'a taken name cannot be taken');
        assert.strictEqual(s.chips.length, 3, 'three joined names stand ready');
        assert.ok(s.chips.every((n) => /^[A-Za-z]+$/.test(n) && /alex/i.test(n)), `joined with a word, no digits: ${s.chips}`);
        assert.deepStrictEqual(await small(p), [], 'the field and chips are 44 px targets');
        await noSideways(p, '390, own');
        await tap(p, '.ovnc-chip');
        await eventually(async () => { const t = await p.evaluate(hand); assert.deepStrictEqual([t.status, t.goOff, t.go], [`${s.chips[0]} is free`, false, `I'm ${s.chips[0]}`], 'a chip fills the field, and it is free'); });
        await tap(p, '.ovnc-go');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('window.demo.owned'), [s.chips[0]], 'their own name is taken'));
        // Back to the cards, then closed without choosing: the first card is kept.
        await tap(p, '.ovnc-own');
        await eventually(async () => assert.strictEqual((await p.evaluate(hand)).go, `I'm ${first}`, 'back to the cards'));
        assert.strictEqual(await p.evaluate('window.demo.cards.close()'), first, 'closing keeps the first card');
        assert.deepStrictEqual((await p.evaluate('window.demo.picked')).slice(-1), [[first, { own: false, kept: true }]], 'and tells the page');
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovnc').length"), 0, 'and the cards are gone');
        await p.close();

        // ── 1280 px, light, keyboard ──
        const d = await h.openPage(browser, context, { width: 1280, height: 860 });
        await d.goto(`${base}/docs/names-demo.html?theme=light`, { maxMs: 5000 });
        await awake(d);
        s = await d.evaluate(hand);
        assert.ok(s.cards[0].right < s.cards[1].left && s.cards[1].right < s.cards[2].left, 'three lie side by side');
        assert.ok(s.cards[0].top < s.cards[1].top, 'the chosen one stands forward');
        await noSideways(d, '1280');
        await d.evaluate("window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); document.querySelector('.ovnc-card[aria-checked=true]').focus(), 1");
        await key(d, 'ArrowRight', 'ArrowRight', 39);
        s = await d.evaluate(hand);
        assert.deepStrictEqual(s.cards.map((x) => x.checked), ['false', 'true', 'false'], 'the arrow chooses the next');
        assert.ok(await d.evaluate("document.activeElement === document.querySelectorAll('.ovnc-card')[1]"), 'and moves the focus with it');
        await eventually(async () => { const t = (await d.evaluate(hand)).cards; assert.ok(t[1].top < t[0].top && t[1].top < t[2].top, 'it comes forward, the others step back'); });
        await d.evaluate("document.querySelector('.ovnc-say').click(), 1");
        const words = await d.evaluate(`window.OVNames.read(${JSON.stringify(s.cards[1].name)})`);
        assert.deepStrictEqual(await d.evaluate('window.__said'), [`${words.first.word} ${words.second.word}`], 'Say it reads the two words');
        await key(d, 'ArrowLeft', 'ArrowLeft', 37);
        await key(d, 'ArrowLeft', 'ArrowLeft', 37);
        assert.strictEqual((await d.evaluate(hand)).go, `I'm ${s.cards[2].name}`, 'the arrows go round');
        await key(d, 'Enter', 'Enter', 13);
        assert.deepStrictEqual(await d.evaluate('window.demo.picked'), [[s.cards[2].name, { own: false, kept: false }]], 'Enter takes it');
        // The name their sign-in gave goes into the field, where its picture and "free" are seen first.
        await d.evaluate("document.querySelector('.ovnc-suggested').click(), 1");
        await eventually(async () => { const t = await d.evaluate(hand); assert.deepStrictEqual([t.status, t.go, await d.evaluate("document.querySelector('.ovnc-field').value")], ['alexf is free', "I'm alexf", 'alexf'], 'the sign-in name is offered in the field'); });
        assert.ok((await d.evaluate("document.querySelector('.ovnc-sign').textContent")).includes('only you see this'), 'and says only they see it');
        await d.close();

        // ── 420 x 640, the sign-in popup; Off and Calm ──
        const w = await h.openPage(browser, context, { width: 420, height: 640 });
        await w.send('Page.addScriptToEvaluateOnNewDocument', { source: DEALT });
        await w.goto(`${base}/docs/names-demo.html?motion=off`, { maxMs: 5000 });
        s = await w.evaluate(hand);
        assert.ok(s.cards.every((x) => /is-awake/.test(x.cls) && !/is-dealing|is-fading/.test(x.cls)), 'Off: dealt without motion');
        assert.ok(await w.evaluate("document.querySelector('.ovnc-go').getBoundingClientRect().bottom <= 640"), 'the popup shows the button');
        await noSideways(w, '420');
        await w.goto(`${base}/docs/names-demo.html?motion=reduced`, { maxMs: 5000 });
        assert.deepStrictEqual((await w.evaluate('window.__dealt')).map((x) => x[0]), ['ovnc-card is-fading', 'ovnc-card is-fading', 'ovnc-card is-fading'], 'Calm: the cards fade in where they lie');
        await awake(w);
        await w.close();
        console.log('name-cards-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
