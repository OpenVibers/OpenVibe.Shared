'use strict';
const serveCss = require('./helpers/serve-css');
// kit-web.js and kit-data-web.js in a real headless Chrome (4.55.0). Until 4.55.0 its once() marked an element as wired under the same
// dataset name as the attribute that asks for the behaviour (data-ovk-copy="#id" is dataset.ovkCopy), so the markup had
// already "marked" it: copy buttons stayed hidden, sheet buttons opened nothing, and a form with data-ovk-confirm was
// sent without asking. This checks each of those, and the tool frame's clear button and "Try" examples, in the page.
// Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-web-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const BODY = kit.snippet({ code: 'hello', id: 'sn' })
    + kit.card({ href: '/card', title: 'Card title' }) + kit.stats([[3, 'things', '/things']])
    + '<nav class="sc-room-chips"><a href="/try">Try it</a></nav>'
    + kit.sheetButton({ sheet: 'sh', label: 'Filters', iconOnly: false }) + kit.sheet({ id: 'sh', title: 'Filters', body: '<p>x</p>' })
    + kit.action({ action: '/gone', label: 'Delete', confirm: 'Delete it?' })
    + kit.tool({ head: kit.toolHead({ title: 'Whois Lookup', crumb: { label: 'Network tools' } }),
        input: kit.toolInput({ name: 'q', label: 'Domain', button: 'Look up', tries: { items: [{ value: 'openvibe.network' }] } }) });
// Tabs far below the fold, the open one off to the right of a narrow strip (4.77.1: scrollIntoView moved the page).
const LOW_TABS = `<div style="height:2400px"></div><div style="width:240px"><style>.ovk-tabs{display:flex;overflow-x:auto;white-space:nowrap}.ovk-tabs a{flex:none;padding:0 18px}</style>${
    kit.tabs({ base: '/s', active: 'h', items: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k) => ({ key: k, label: `Section ${k}` })) })}</div>`;
const STRIPS = `<div style="width:200px;display:flex;overflow-x:auto" data-ovk-strip>${'<span style="flex:none;padding:0 30px">chip</span>'.repeat(6)}</div><div id="fits" style="width:400px;display:flex;overflow-x:auto" data-ovk-strip><span>one</span></div>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kit</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head>
<body>${BODY}${STRIPS}${LOW_TABS}<script>
  // scrollY reads by the page's scripts (the head's shadow used to read it at start, forcing a layout).
  window.__scrollYReads = 0;
  { const d = Object.getOwnPropertyDescriptor(window, 'scrollY'); if (d && d.get) Object.defineProperty(window, 'scrollY', { configurable: true, get() { window.__scrollYReads++; return d.get.call(window); } }); }
  window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return false; };
  window.__sent = [];
  document.addEventListener('submit', (e) => { if (!e.defaultPrevented) { e.preventDefault(); window.__sent.push([e.target.getAttribute('action'), new FormData(e.target).get('q')]); } });
</script><script src="/kit-web.js"></script><script src="/kit-data-web.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/kit.css' || u.pathname === '/room.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    if (u.pathname === '/kit-web.js' || u.pathname === '/kit-data-web.js' || u.pathname === '/surfaces.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kitweb-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await wait(200);
        // The head's shadow (4.332.0): html.ovk-scrolled follows the page's scroll without kit-web reading scrollY.
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__scrollYReads'), 0, 'kit-web reads no scrollY at start'));
        await eventually(async () => assert.strictEqual(await p.evaluate("document.documentElement.classList.contains('ovk-scrolled')"), false, 'at the top: no shadow'));
        await p.evaluate('window.scrollTo(0, 300)');
        await eventually(async () => assert.strictEqual(await p.evaluate("document.documentElement.classList.contains('ovk-scrolled')"), true, 'scrolled: the shadow'));
        await p.evaluate('window.scrollTo(0, 0)');
        await eventually(async () => assert.strictEqual(await p.evaluate("document.documentElement.classList.contains('ovk-scrolled')"), false, 'back at the top: none'));
        assert.strictEqual(await p.evaluate('window.__scrollYReads'), 0, 'and none while scrolling');
        await eventually(async () => assert.strictEqual(await p.evaluate('Math.round(scrollY)'), 0, 'tabs below the fold never scroll the page to themselves'));
        await eventually(async () => assert.ok(await p.evaluate("document.querySelector('.ovk-tabs').scrollLeft") > 0, 'but their strip shows the open tab'));
        // The edge that hides more fades (12-09, UI notes #276 #283 #275 #293), and follows the strip as it scrolls.
        const more = (sel) => p.evaluate(`document.querySelector(${JSON.stringify(sel)}).getAttribute('data-ovk-more')`);
        await eventually(async () => assert.strictEqual(await more('.ovk-tabs'), 'start', 'scrolled to the open tab at the end: more to the left'));
        await p.evaluate("document.querySelector('.ovk-tabs').scrollLeft = 0");
        await eventually(async () => assert.strictEqual(await more('.ovk-tabs'), 'end', 'at the start: more to the right'));
        await p.evaluate("{ const s = document.querySelector('.ovk-tabs'); s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2; }");
        await eventually(async () => assert.strictEqual(await more('.ovk-tabs'), 'both', 'in the middle: both sides'));
        assert.match(await p.evaluate("getComputedStyle(document.querySelector('.ovk-tabs')).maskImage || getComputedStyle(document.querySelector('.ovk-tabs')).webkitMaskImage"), /linear-gradient/, 'kit.css fades it');
        await eventually(async () => {
            // The first strip starts at its left edge (a touch-screen nudge can leave it mid-scroll for a moment).
            await p.evaluate("(() => { const s = document.querySelector('[data-ovk-strip]'); if (s.scrollLeft !== 0) { s.scrollLeft = 0; s.dispatchEvent(new Event('scroll')); } })()");
            assert.strictEqual(await more('[data-ovk-strip]'), 'end', 'a site\'s own strip marked data-ovk-strip gets the same cue');
        });
        assert.strictEqual(await more('#fits'), null, 'a strip that fits says nothing');
        const hasClipboard = await p.evaluate('!!navigator.clipboard');
        if (hasClipboard) assert.strictEqual(await p.evaluate("document.querySelector('[data-ovk-copy]').hidden"), false, 'the copy button shows where the clipboard works');
        await p.evaluate("document.querySelector('[data-ovk-sheet]').click()");
        await wait(100);
        await eventually(async () => assert.strictEqual(await p.evaluate("document.getElementById('sh').open"), true, 'the sheet button opens its sheet'));
        await p.evaluate("document.querySelector('#sh [data-ovk-close]').click()");
        await p.evaluate("document.querySelector('form[data-ovk-confirm] button').click()");
        await wait(100);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__asked'), ['Delete it?'], 'a form that asks first asks'));
        await eventually(async () => assert.ok(!(await p.evaluate("window.__sent.some(([a]) => a === '/gone')")), 'and is not sent when the answer is no'));
        // The tool frame: the clear button follows the box; a Try example fills the box and runs the tool.
        await eventually(async () => assert.strictEqual(await p.evaluate("document.querySelector('.ovk-tool-clear').hidden"), true, 'an empty box hides its clear button'));
        await p.evaluate("document.querySelector('a[data-ovk-try]').click()");
        await wait(100);
        await eventually(async () => assert.strictEqual(await p.evaluate("document.getElementById('ovk-tool-q').value"), 'openvibe.network', 'the example fills the box'));
        await eventually(async () => assert.ok(await p.evaluate("window.__sent.some(([, q]) => q === 'openvibe.network')"), 'and runs the tool (its form is sent)'));
        await eventually(async () => assert.strictEqual(await p.evaluate("document.querySelector('.ovk-tool-clear').hidden"), false, 'a box with text shows its clear button'));
        await p.evaluate("document.querySelector('.ovk-tool-clear').click()");
        await eventually(async () => assert.strictEqual(await p.evaluate("document.getElementById('ovk-tool-q').value"), '', 'which empties it'));
        // Shared focus rings: a card link's stretched overlay draws a 2 px ring inside the card (offset -2px, radius
        // of the card), so overflow: hidden cannot clip it; stats links and room chips draw their own 2 px rings.
        const card = await p.evaluate(`(() => {
            const a = document.querySelector('.ovk-card-link');
            a.focus({ focusVisible: true });
            const s = getComputedStyle(a, '::after');
            return { focused: a.matches(':focus-visible'), style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset, radius: s.borderRadius, content: s.content };
        })()`);
        assert.ok(card.focused, 'the card link takes keyboard focus');
        assert.strictEqual(card.style, 'solid', 'a focused card link draws an outline');
        assert.strictEqual(card.width, '2px', 'the card link\'s computed outline is 2 px');
        assert.strictEqual(card.offset, '-2px', 'it draws inside the card so overflow: hidden cannot clip it');
        assert.ok(parseFloat(card.radius) > 0, `the ring follows the card radius (${card.radius})`);
        const stats = await p.evaluate(`(() => {
            const a = document.querySelector('.ovk-stats a');
            a.focus({ focusVisible: true });
            const s = getComputedStyle(a);
            return { focused: a.matches(':focus-visible'), style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset, radius: s.borderRadius };
        })()`);
        assert.ok(stats.focused && stats.style === 'solid' && stats.width === '2px' && stats.offset === '2px', `a stats link shows a 2 px ring (${JSON.stringify(stats)})`);
        const chip = await p.evaluate(`(() => {
            const a = document.querySelector('.sc-room-chips a');
            a.focus({ focusVisible: true });
            const s = getComputedStyle(a);
            return { focused: a.matches(':focus-visible'), style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset, radius: s.borderRadius };
        })()`);
        assert.ok(chip.focused && chip.style === 'solid' && chip.width === '2px' && chip.offset === '2px' && chip.radius === '999px', `a room chip shows a 2 px pill ring (${JSON.stringify(chip)})`);
        await p.close();
        console.log(`kit-web-chrome: ${hasClipboard ? 'copy shows, ' : ''}sheets open, confirms ask, the tool frame's clear and Try work ok, focus rings show`);
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
