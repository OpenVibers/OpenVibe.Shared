'use strict';
// Real shared list and SSR footer; Tips' fold shape from server/render/short.js.
// All changelog/blog answers are in-memory; no public site is contacted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const h = require('../browser-harness');
const frame = require('../frame');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('shipped-no-version-lines-chrome: skipped (no Chrome)'); process.exit(0); }
const TITLE = 'Recently shipped on OpenVibe.Tips';
const row = (subject, i, extra = {}) => ({ service: 'tips', subject, kind: 'better', deployed_at: '2026-12-27T08:00:00Z', url: 'https://example.test/change/' + i, ...extra });
const noise = [
    row('openvibe-shared v4.547.0 (was v4.546.0) (#1)', 1),
    row('openvibe-sdk v0.512.0 (was v0.511.0)', 2),
    row('openvibe-contracts v0.512.0 (was v0.511.0)', 3),
    row('openvibe-publishing v1.1.0 (was v1.0.0)', 4),
    row('Release 4.547.0 (#5)', 5, { plain: 'Library version update' }),
    row('Pin Shared to 4.547.0 (#6)', 6),
    row('Tips: Pin openvibe-sdk v0.512.0', 7),
];
const real = [
    row('Pin your favorite creator on client 2.3.4', 11),
    row('Pin your favorite creator', 8),
    row('Release a clearer payment receipt', 9),
    row('A better phone layout', 10),
];
const footer = frame.footer({ service: 'tips', variant: 'compact', updates: '/updates' });
const block = frame.shipped({ service: 'tips', title: TITLE, limit: 5 });
function page(mode, theme) {
    const entries = mode === 'empty' ? [] : mode === 'only' ? noise : [...noise, ...real];
    const split = mode.startsWith('split');
    const content = split ? '<section class="shipped-strip"><div id="ov-shipped" data-ov-shipped="list" data-limit="5" data-title="Recently shipped across OpenVibe" data-more="/updates" hidden></div></section>'
        : mode === 'standalone' ? block : '<details id="shipped" class="tp-fold tp-fold-block" open><summary><h2>' + TITLE + '</h2><span>latest 5</span></summary>' + block + '</details>';
    const data = { entries: split && mode !== 'split-mixed' ? noise : entries };
    return '<!doctype html><html data-theme-mode="' + theme + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shipped fixture</title><link rel="icon" href="data:,"><style>body{margin:0;padding:16px;font:15px system-ui;background:' + (theme === 'dark' ? '#121212;color:#fff' : '#fff;color:#171717') + '}summary{min-height:48px}main{max-width:1100px;margin:auto}</style></head><body><main>' + content + '</main>' + (split ? '' : footer)
        + '<script>window.__reads=0;window.fetch=async url=>({ok:true,json:async()=>{window.__reads++;return String(url).includes("/api/v1/blogs/")?{total:0,posts:[]}:' + JSON.stringify(data) + '}});</script><script src="/shared/shipped.js" defer></script></body></html>';
}
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/shared/shipped.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'shipped.js'))); }
    if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'" });
    res.end(page(u.searchParams.get('mode'),u.searchParams.get('theme')));
});
const read = `(() => {
    const list=document.querySelector('[data-ov-shipped=list]'), foot=document.querySelector('.ovf-shipped'), fold=document.querySelector('#shipped'), section=document.querySelector('.ov-shipped-home');
    const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).display!=='none';
    return {rows:[...list.querySelectorAll('.ov-shipped-subject,.ov-shipped-code-title')].map(n=>n.textContent), pill:foot?.querySelector('b')?.textContent||'', heading:[...document.querySelectorAll('h2,h3')].filter(n=>n.textContent===${JSON.stringify(TITLE)}&&visible(n)).length,
        list:visible(list), foot:visible(foot), fold:visible(fold), section:visible(section), width:document.documentElement.scrollWidth, viewport:document.documentElement.clientWidth};
})()`;
(async () => {
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-shipped-versions-'));
    let browser;
    try {
        browser=await h.launch({tmpDir});
        for (const width of [390,1280]) for (const theme of ['dark','light']) {
            for (const mode of ['mixed','only','empty','standalone','split-mixed','split-only']) {
                const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width,height:900});
                try {
                    await p.goto('http://127.0.0.1:'+server.address().port+'/?mode='+mode+'&theme='+theme,{maxMs:8000});
                    await h.eventually(async()=>assert.ok(await p.evaluate('window.__reads >= 2')));
                    await p.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
                    const got=await p.evaluate(read);
                    if (mode==='mixed'||mode==='standalone'||mode==='split-mixed') {
                        assert.deepEqual(got.rows,real.map(e=>e.subject),'version lines leave room for real changes, including non-version Pin/Release titles');
                        assert.ok(got.list,'real list visible');
                        if (!mode.startsWith('split')) { assert.equal(got.pill,real[0].subject,'footer picks real change'); assert.ok(got.foot); assert.equal(got.heading,1,'exactly one Tips heading'); }
                    } else {
                        assert.deepEqual(got.rows,[],'no version lines drawn'); assert.equal(got.list,false,'nothing real: hide list'); assert.equal(got.foot,false,'nothing real: hide footer chip');
                        if (!mode.startsWith('split')) { assert.equal(got.fold,false,'empty Tips fold hidden'); assert.equal(got.section,false,'empty shared wrapper hidden'); assert.equal(got.heading,0); }
                    }
                    assert.ok(got.width<=got.viewport+1);
                } finally { await p.close(); await ctx.dispose(); }
            }
        }
        console.log('shipped-no-version-lines-chrome: 24 synthetic cases, 390/1280 light/dark, no duplicate heading, empty list/fold/footer hidden');
    } finally { if(browser)await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
