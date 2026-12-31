'use strict';
// A chat line looks the same when the server draws it, in a real page: at 390 and 1280 px, dark and light, the thirty
// lines messages-server.js prints are shown with no script, then messages.js and ov-linkcard.js take them over
// (OVMessages.adopt): no line moves or changes size, nothing scrolls sideways, and render() of the same lines in the
// same page is the same HTML. OV_MESSAGE_ROW_SHOTS=<dir> saves the four pictures (message-row-<width>-<theme>.png).
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness'), server = require('../messages-server');
const fixture = require('./fixtures/message-rows');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('required Chrome missing');
    console.log('message-row-chrome: skipped (no Chrome)');
    process.exit(0);
}
const root = path.resolve(__dirname, '..');
// The emotes' pictures come from this page (a test reaches no other site).
const emotes = fixture.emotes.map((e, i) => (i < 2 ? { ...e, url: `/e/${i}.svg` } : e));
const FACE = (hue) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="hsl(${hue} 80% 55%)"/><circle cx="10" cy="11" r="2"/><circle cx="18" cy="11" r="2"/><path d="M8 17q6 6 12 0" stroke="#000" stroke-width="2" fill="none"/></svg>`;
const THEMES = {
    light: 'background:#f7f8fa;color:#1d2330;--bg-secondary:#eef0f4;--bg-tertiary:#e3e7ee;--bg-card:#fff;--text-primary:#1d2330;--text-secondary:#3c4657;--text-muted:#566173;--border:rgba(15,23,42,.14);--accent:#2563eb;--warning-text:#92400e;--success-text:#166534',
    dark: 'background:#0f131b;color:#e8ecf3;--bg-secondary:#151b26;--bg-tertiary:#232b3a;--bg-card:#151c2b;--text-primary:#e8ecf3;--text-secondary:#bcc8de;--text-muted:#9aa6b8;--border:rgba(255,255,255,.12);--accent:#3b82f6;--warning-text:#fbbf24;--success-text:#86efac',
};
const app = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://fixture');
    if (u.pathname.startsWith('/shared/')) {
        const f = path.basename(u.pathname);
        if (/^[a-z0-9-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(root, f))) { res.setHeader('Content-Type', f.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(path.join(root, f))); }
    }
    const face = /^\/e\/(\d)\.svg$/.exec(u.pathname);
    if (face) { res.setHeader('Content-Type', 'image/svg+xml'); return res.end(FACE(face[1] === '0' ? 280 : 40)); }
    if (u.pathname !== '/') { res.statusCode = 404; return res.end(); }
    const theme = u.searchParams.get('theme');
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html lang="en" data-ov-motion="off" data-theme-mode="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/shared/messages.css"><link rel="stylesheet" href="/shared/ov-linkcard.css">
<style>body{margin:0;${THEMES[theme]};font:16px system-ui,sans-serif}main{max-width:900px;margin:0 auto}h1{font-size:18px;margin:12px 16px 0}</style></head>
<body><main><h1>Global, 30 December</h1>${server.listHtml(fixture.messages, { emotes, label: 'Global, 30 December' })}<ol id="drawn" hidden></ol></main>
<script>window.__shifts=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)__shifts.push(e.value)})).observe({type:'layout-shift',buffered:true});</script></body></html>`);
});
function measure() {
    const rows = [...document.querySelectorAll('main > .ovm-messages > li')];
    return {
        rows: rows.map((r) => { const b = r.getBoundingClientRect(); return [b.top, b.left, b.width, b.height].map(Math.round); }),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        wide: rows.filter((r) => r.scrollWidth > r.clientWidth + 1).map((r) => r.dataset.id),
        shift: __shifts.reduce((a, b) => a + b, 0),
    };
}
// One element as plain data: its tag, its attributes in name order (a style as its properties), its children: an
// attribute's order, a style's spacing or the classes the actions add are no difference.
function shape(el, skip) {
    const walk = (n) => (n.nodeType === 3 ? n.nodeValue : n.nodeType !== 1 || (skip && n.matches(skip)) ? null
        : [n.tagName.toLowerCase(), [...n.attributes].map((a) => (a.name === 'style' ? `style=${[...n.style].map((k) => `${k}:${n.style.getPropertyValue(k).trim()}`).sort().join(';')}` : a.name === 'class' ? `class=${a.value.split(' ').filter((c) => c !== 'ovm-has-actions' && c !== 'is-acting').join(' ')}` : `${a.name}=${a.value}`)).sort().join(' '), [...n.childNodes].map(walk).filter((x) => x !== null)]);
    return JSON.stringify(walk(el));
}
const load = (src) => `new Promise((ok,no)=>{const s=document.createElement('script');s.src=${JSON.stringify(src)};s.onload=ok;s.onerror=no;document.head.append(s)})`;
const frames = 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,150))))';
const wait = (page, expr) => h.eventually(async () => assert.ok(await page.evaluate(expr), expr), { timeout: 12000, every: 50 });

(async () => {
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mrow-'));
    const shots = process.env.OV_MESSAGE_ROW_SHOTS || '';
    if (shots) fs.mkdirSync(shots, { recursive: true });
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const label = `${width} ${theme}`;
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            if (width < 768) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await page.goto(`http://127.0.0.1:${app.address().port}/?theme=${theme}`, { maxMs: 8000 });
            await wait(page, '[...document.styleSheets].length >= 2 && [...document.images].every((i) => i.complete)');
            await page.evaluate(frames);
            const before = await page.evaluate(`(${measure})()`);
            assert.equal(before.rows.length, 30, `${label}: thirty lines before any script`);
            assert.equal(before.overflow, false, `${label}: no sideways scroll before the script`);
            assert.deepEqual(before.wide, [], `${label}: no line is wider than the list`);
            if (shots) {
                const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: await page.evaluate('document.documentElement.scrollHeight'), scale: 1 } });
                fs.writeFileSync(path.join(shots, `message-row-${width}-${theme}.png`), Buffer.from(data, 'base64'));
            }

            await page.evaluate(`window.__shifts=[];Promise.all([${load('/shared/brands.js')},${load('/shared/ov-linkcard.js')},${load('/shared/messages.js')}])`);
            await page.evaluate(`OVMessages.adopt(document.querySelector('main > .ovm-messages'), { messages: ${JSON.stringify(fixture.messages)}, me: 1, actions: ['reply', 'copy', 'edit', 'delete'] })`);
            await page.evaluate(frames);
            const after = await page.evaluate(`(${measure})()`);
            assert.deepEqual(after.rows, before.rows, `${label}: no line moves or changes size when the script takes over`);
            assert.equal(after.overflow, false, `${label}: no sideways scroll after the script`);
            assert.ok(after.shift <= 0.001, `${label}: no layout shift (${after.shift})`);
            assert.equal(await page.evaluate("document.querySelectorAll('main > .ovm-messages .ovm-actions').length"), 28, `${label}: every line but the deleted and the hostile id has its actions`);
            // A keyboard reaches Reply: the cluster was display: none until hover or focus-within, and no line takes focus, so
            // Tab passed every line's actions by. Tab from the top of the page lands on the first line's Reply, which shows.
            await page.evaluate('document.activeElement && document.activeElement.blur(); scrollTo(0, 0)');
            let focused = '';
            for (let i = 0; i < 6 && !focused; i++) {
                for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                focused = await page.evaluate("document.activeElement && document.activeElement.matches('.ovm-act') ? document.activeElement.closest('li').dataset.id + ':' + document.activeElement.dataset.action : ''");
            }
            assert.equal(focused, '1:reply', `${label}: Tab lands on the first line's Reply`);
            const shown = await page.evaluate("(()=>{const b=document.activeElement,r=b.getBoundingClientRect();return {opacity:getComputedStyle(b.parentNode).opacity,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('.ovm-act')===b,w:r.width}})()");
            assert.deepEqual(shown, { opacity: '1', hit: true, w: shown.w }, `${label}: the focused Reply is shown and takes a press`);
            assert.ok(shown.w >= 28, `${label}: Reply is its full size`);
            const unseen = await page.evaluate("(()=>{const box=document.querySelector('li[data-id=\"5\"] > .ovm-actions'),r=box.getBoundingClientRect();return [getComputedStyle(box).opacity,document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('.ovm-actions')===box]})()");
            assert.deepEqual(unseen, ['0', false], `${label}: another line's actions stay out of sight and out of the way`);
            await page.evaluate('document.activeElement.blur()');
            if (width < 768) {
                await page.evaluate("document.querySelector('main > .ovm-messages > li[data-id=\"17\"] .ovm-room-text').click()");
                const sizes = await page.evaluate("[...document.querySelectorAll('li[data-id=\"17\"] .ovm-act')].map((b)=>{const r=b.getBoundingClientRect();return [r.width,r.height]})");
                assert.ok(sizes.length === 4 && sizes.every(([w, hh]) => w >= 44 && hh >= 40), `${label}: a tap shows the actions, thumb-sized ${JSON.stringify(sizes)}`);
            }
            // The browser's own drawing of the same lines is the same HTML as the server's (cards and actions aside).
            await page.evaluate(`OVMessages.render(document.getElementById('drawn'), { view: 'room', messages: ${JSON.stringify(fixture.messages)}, emotes: ${JSON.stringify(emotes)}, locale: 'en-GB', timeZone: 'UTC' })`);
            const pairs = await page.evaluate(`(()=>{const shape=${shape};const a=[...document.querySelectorAll('main > .ovm-messages:not(#drawn) > li')],b=[...document.querySelectorAll('#drawn > li')];return a.map((r,i)=>[shape(r,'.ovm-actions, .ovm-cards'),b[i]&&shape(b[i],'.ovm-actions, .ovm-cards')])})()`);
            pairs.forEach(([s, b], i) => assert.equal(b, s, `${label}: line ${i + 1} drawn by the browser is the server's`));
            console.log(label, JSON.stringify({ lines: before.rows.length, height: before.rows.reduce((a, r) => a + r[3], 0), shift: after.shift }));
            await page.close();
        }
        if (shots) console.log(`pictures in ${shots}`);
        console.log('message-row-chrome: 390 and 1280, dark and light: the server\'s lines, taken over with no jump, are the browser\'s');
    } finally {
        await browser.close();
        app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
