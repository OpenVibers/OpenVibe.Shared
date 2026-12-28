'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-preview-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const scripts = new Set(['ov-preview.js', 'ov-tip.js', 'agent-session.js']);
const server = http.createServer((req, res) => {
    if (req.url === '/preview-image.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#577ca8"/></svg>'); }
    if (serveCss(req, res)) return;
    const name = String(req.url).split('?')[0].replace(/^\/shared\//, '/').slice(1);
    if (scripts.has(name)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, name))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html data-ov-motion="calm"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html{--bg-primary:#0c1526;--bg-card:#18243a;--text-primary:#f2f6ff;--text-secondary:#bbcae5;--border:#425574;--accent:#83b8ff;--success-text:#7de5b0;--warning-text:#ffd582}html.light{--bg-primary:#f7f9ff;--bg-card:#fff;--text-primary:#19253b;--text-secondary:#40516c;--border:#9dacc2;--accent:#1455ad;--success-text:#176b42;--warning-text:#805200}body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px system-ui;padding:18px;box-sizing:border-box}main{max-width:1060px;margin:auto}h1{font-size:22px}#grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:14px}.card{padding:0;border:0;background:transparent;text-align:left;min-width:0;height:150px;cursor:pointer}</style>
<main><h1>Paste previews</h1><div id="grid"></div></main><script>
// Every address a picture is given: a refused one may never reach src, even for the moment before its onerror removes it.
const srcOf=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');window.imgSrcs=[];
Object.defineProperty(HTMLImageElement.prototype,'src',{configurable:true,get(){return srcOf.get.call(this)},set(v){window.imgSrcs.push(new URL(String(v),location.href).href);srcOf.set.call(this,v)}});
</script><script src="/shared/ov-preview.js"></script><script>
const items=[
 {kind:'code',title:'Function example',language:'js',highlight:[12,14],lines:['function hello(name) {','  return "Hello " + name;','}']},
 {kind:'markdown',title:'Project notes',lines:['# Getting started','A short introduction to the project.','- One clear step']},
 {kind:'text',title:'Plain writing',lines:['A longer excerpt that gives the reader a sense of what is inside this paste.']},
 {kind:'list',title:'Things to do',lines:['- Set up a room','- Invite people','- Share the result']},
 {kind:'table',title:'Example CSV',language:'csv',lines:['Name,Count','Apples,14','Oranges,9']},
 {kind:'log',title:'Service log',lines:['2026-12-27 10:00 INFO Started','2026-12-27 10:01 WARN Waiting']},
 {kind:'image',title:'Picture',image:'/preview-image.svg',lines:[]},
 {kind:'unknown',title:'Unknown file',lines:['Useful words still appear here.']},
 {kind:'code',title:'Untrusted markup',language:'html',lines:['<img src=x onerror="window.pasteRan=1">','<script>window.pasteRan=2<\\/script>']},
 {kind:'image',title:'Backslash host',image:'/\\\\evil.example/x.png'},
 {kind:'image',title:'Tab host',image:'/\\t/evil.example/x.png'},
 {kind:'image',title:'Other host',image:'//evil.example/x.png'},
 {kind:'image',title:'Script address',image:'javascript:window.pasteRan=3'},
 {kind:'image',title:'Look-alike host',image:'https://openvibe.media.evil.example/x.png'},
 {kind:'image',title:'User-info host',image:'https://openvibe.media@evil.example/x.png'}
];
for(const item of items){const button=document.createElement('button');button.className='card';button.setAttribute('aria-label',item.title);const picture=document.createElement('div');button.append(picture);document.getElementById('grid').append(button);OvPreview.card(picture,item);OvPreview.tip(button,item)}
</script></html>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-preview-'));
    const browser = await h.launch({ tmpDir });
    try {
        const shotDir = process.env.OV_PREVIEW_SHOTS_DIR;
        if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 900, mobile: width === 390 });
            await page.goto(`http://127.0.0.1:${server.address().port}/`);
            if (theme === 'light') await page.evaluate("document.documentElement.classList.add('light')");
            await h.eventually(async () => assert.equal(await page.evaluate("document.querySelectorAll('.ovprev').length"), 15));
            await h.eventually(async () => assert.ok(await page.evaluate("document.querySelector('.ovas-tok-kw')")));
            const state = await page.evaluate(`(() => ({ overflow:document.documentElement.scrollWidth > innerWidth,
                empty:[...document.querySelectorAll('.ovprev-body')].some(x=>!x.textContent.trim()&&!x.querySelector('img')),
                code:document.querySelector('.ovprev-code').textContent,
                markup:document.querySelectorAll('.ovprev-body img').length,
                offOrigin:window.imgSrcs.filter(x=>new URL(x).origin!==location.origin),
                refused:['Backslash host','Tab host','Other host','Script address','Look-alike host','User-info host'].map(t=>[...document.querySelectorAll('.ovprev')].find(x=>x.querySelector('.ovprev-title').textContent===t)).filter(x=>x&&!x.querySelector('img')&&x.querySelector('.ovprev-empty')).length,
                ran:window.pasteRan||0,
                minFont:Math.min(...[...document.querySelectorAll('.ovprev *')].map(x=>parseFloat(getComputedStyle(x).fontSize))) }))()`);
            assert.equal(state.overflow, false, `${width} ${theme}: no horizontal overflow`);
            assert.equal(state.empty, false, 'fallback fills every card');
            assert.equal(state.ran, 0, 'paste markup never runs');
            assert.equal(state.markup, 1, 'only the expected picture becomes an image node');
            assert.deepEqual(state.offOrigin, [], 'no picture from another host: a backslash, a tab, //, javascript: or a look-alike of openvibe.media is refused');
            assert.equal(state.refused, 6, 'each refused picture shows its title instead');
            assert.ok(state.minFont >= 12, `text at least 12px: ${state.minFont}`);
            if (shotDir) {
                const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
                fs.writeFileSync(path.join(shotDir, `preview-${width}-${theme}.png`), Buffer.from(shot.data, 'base64'));
            }
            if (width === 1280 && theme === 'dark') {
                const rect = await page.evaluate(`(() => {const r=document.querySelector('.card').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
                await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y, pointerType: 'mouse' });
                await h.eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovtip.is-on .ovprev-large')"), true));
                await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5, pointerType: 'mouse' });
                await h.eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovtip.is-on')"), false));
                await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                await h.eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovtip.is-on .ovprev-large')"), true));
            }
            if (width === 390 && theme === 'dark') {
                await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 100, id: 1 }] });
                await new Promise((r) => setTimeout(r, 650));
                assert.equal(await page.evaluate("!!document.querySelector('.ovtip.is-on')"), false, 'long touch does not open a tip');
                await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            }
        }
        console.log('ov-preview-chrome: nine kinds, safe text, six refused picture addresses, rich hover/focus, no long-touch tip, 390/1280 dark/light');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
