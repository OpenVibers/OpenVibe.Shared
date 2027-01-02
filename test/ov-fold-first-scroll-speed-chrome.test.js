'use strict';
// The real fold scripts and a neutral page with known block positions. Control
// only the clock and scroll coordinate, so no real-time wait or outside page
// can affect the first sample of a new swipe.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('required Chrome missing');
    console.log('ov-fold-first-scroll-speed-chrome: skipped (no Chrome)'); process.exit(0);
}

const root = path.join(__dirname, '..');
const scripts = new Map(['/shared/ov-fold-first.js', '/shared/ov-fold.js'].map(url => [url, fs.readFileSync(path.join(root, path.basename(url)), 'utf8')]));
const html = '<!doctype html><html data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<link rel="icon" href="data:,"><style>html{color-scheme:light dark}body{margin:0}section{height:400px;--ov-fold-guess:400px}section>div{height:400px}</style>' +
    '<script>window.__clock=0;performance.now=()=>window.__clock;</script><script src="/shared/ov-fold-first.js"></script></head><body>' +
    '<main data-ov-fold-root="">' + Array.from({length:24}, (_, n) => '<section data-ov-fold="part-'+n+'"><div>Part '+n+'</div></section>').join('') + '</main></body></html>';
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'");
    if (scripts.has(url.pathname)) { res.setHeader('Content-Type', 'application/javascript'); return res.end(scripts.get(url.pathname)); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html);
});
const frames = 'new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))';
const state = `(() => ({ y:scrollY, open:n=>document.querySelector('[data-ov-fold="part-'+n+'"]').hasAttribute('data-ov-open') }))()`;
const check = (n) => `(${state}).open(${n})`;

(async () => {
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    const url = 'http://127.0.0.1:' + server.address().port + '/fixture';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-first-scroll-'));
    let browser;
    let passed = 0, failed = 0, seq = 0;
    try {
        browser = await h.launch({tmpDir,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking']});
        const cases = [
            { name:'first fast', steps:[[5000,120]], target:6, expected:true },
            { name:'first fast at 200ms', steps:[[200,120]], target:6, expected:true },
            { name:'first 600 stays bounded', steps:[[5000,600]], target:9, expected:false },
            { name:'first 23', steps:[[5000,23]], target:5, expected:false },
            { name:'first 24', steps:[[5000,24]], target:5, expected:true },
            { name:'first 25', steps:[[5000,25]], target:5, expected:true },
            { name:'249ms between', steps:[[100,1],[349,25]], target:5, expected:false },
            { name:'250ms between', steps:[[100,1],[350,25]], target:5, expected:false },
            { name:'251ms new swipe', steps:[[100,1],[351,25]], target:5, expected:true },
        ];
        for (const width of [390,1280]) for (const theme of ['dark','light']) {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, {width,height:800,block:['https://*']});
            try {
                await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
                if (width === 390) await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                for (const c of cases) {
                    const label = width+' '+theme+' '+c.name;
                    try {
                        await page.goto(url+'?case='+ ++seq,{maxMs:6000,quietMs:100,minMs:50});
                        await h.eventually(async()=>assert.ok(await page.evaluate('document.readyState==="complete" && OVFold.watching')));
                        await page.evaluate(frames);
                        assert.equal(await page.evaluate(check(c.target)),false,label+' starts folded');
                        for (const [at,y] of c.steps) {
                            await page.evaluate(`window.__clock=${at};scrollTo(0,${y})`);
                            await page.evaluate(frames);
                            assert.equal(await page.evaluate('scrollY'),y,label+' moved');
                        }
                        const got=await page.evaluate(check(c.target));
                        assert.equal(got,c.expected,label+' opens only the predicted part');
                        assert.equal(await page.evaluate(check(15)),false,label+' far part stays folded');
                        assert.equal(await page.evaluate('document.documentElement.scrollWidth>innerWidth'),false,label+' no overflow');
                        console.log(label, 'part-'+c.target, got, 'far',false);
                        passed++;
                    } catch (err) { console.error('FAIL',label,err.message); failed++; }
                }
            } finally { await page.close(); await browser.send('Target.disposeBrowserContext',{browserContextId:ctx.id}); }
        }
    } finally {
        if (browser) await browser.close();
        await new Promise(ok=>server.close(ok));
        fs.rmSync(tmpDir,{recursive:true,force:true});
    }
    console.log(passed+'/36 cells passed; '+failed+' failed'); if (failed) process.exitCode=1;
})().catch(err=>{ console.error(err); process.exitCode=1; });
