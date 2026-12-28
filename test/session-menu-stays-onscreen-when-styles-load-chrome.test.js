'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { findChrome } = require('../browser-harness');
let pw;
try { pw = require('playwright'); } catch {}
if (!pw || !findChrome() || process.env.OV_SKIP_BROWSER === '1') {
    if (process.env.OV_REQUIRE_CHROME === '1') throw Error('Chrome and Playwright are required');
    console.log('session menu placement: skipped (browser unavailable)'); process.exit(0);
}
let releaseStyle;
const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://test').pathname;
    if (file === '/ov-picker.js' || file === '/ov-picker.css') {
        res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : 'text/javascript');
        const send = () => res.end(fs.readFileSync(file.endsWith('.js') && process.env.OV_PICKER_SCRIPT || path.join(__dirname, '..', file)));
        if (file.endsWith('.css')) releaseStyle = send; else send();
        return;
    }
    res.end(`<!doctype html><meta charset="utf-8"><style>body{margin:0}button{display:block}#more{position:fixed;right:20px;top:65px}</style>
<button id="more">More</button><script src="/ov-picker.js"></script><script>
more.onclick=()=>OpenVibePicker.open({anchor:more,title:'This session',search:false,rows:['New session','All your sessions','Rename','Usage','Read aloud','What it changed','Copy the link'].map(name=>({id:name,name,svg:'<svg viewBox="0 0 24 24"><path d="M4 4L20 20"/></svg>'})),onPick:row=>window.picked=row.id});
</script>`);
});
(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        for (const engine of process.env.OV_SESSION_ENGINE ? [process.env.OV_SESSION_ENGINE] : process.env.OV_SESSION_FIREFOX === '1' ? ['chromium', 'firefox'] : ['chromium']) {
            const browser = await pw[engine].launch(engine === 'chromium' ? { executablePath: findChrome(), args: ['--no-sandbox'] } : {});
            try {
                const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
                page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(90000);
                await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' });
                await page.getByRole('button', { name: 'More', exact: true }).click();
                await page.locator('.ovp').waitFor({ state: 'attached' });
                while (!releaseStyle) await new Promise(resolve => setTimeout(resolve, 10));
                assert.ok((await page.locator('.ovp').boundingBox()).height > 900, 'the unstyled icons make the first measurement taller than the viewport');
                releaseStyle(); releaseStyle = null;
                await page.waitForFunction(() => document.getElementById('ov-picker-style').sheet);
                await page.waitForTimeout(300);
                const box = await page.locator('.ovp').boundingBox();
                assert.ok(box.y >= 12 && box.x >= 12 && box.x + box.width <= 1268 && box.y + box.height <= 888, 'the first menu stays inside the viewport after its stylesheet arrives: ' + JSON.stringify(box));
                await page.getByText('Rename', { exact: true }).click();
                assert.equal(await page.evaluate(() => picked), 'Rename', 'a native click reaches the menu action');
                console.log(engine + ': the first session menu remains onscreen when its stylesheet loads late');
            } finally { await browser.close(); }
        }
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
