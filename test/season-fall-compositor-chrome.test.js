'use strict';
// Local-only diagnostic of the seasonal fall. A 390 CSS-pixel viewport with Chrome's 4x CPU throttle is
// not a physical phone. Run: CHROME_BIN=/path/to/chrome node test/season-fall-compositor-chrome.test.js
// On a real phone: run this file with --serve-only to print the loopback-only fixture URL. Use the owner's
// authorized local DevTools connection to reach that same fixture, with external requests blocked. Record
// Performance at native rate and at 4x where the device supports it; compare the same settled fall window.
// Do not enable a hard ceiling unless repeated physical-phone and CI runs support it.
// Add --repeat for the longer paired experiment, --trace-only for animation IDs and trace failure fields.
// will-change is an experimental fixture override, not a production fix. No style reads in the counted window.
// 12-31 local HeadlessChrome 159.0.8154.112: 390/4x settled passes 12 for the fall, 8 with the fall omitted
// (same mark/intro); 1280/1x light was 16. Earlier three paired 390/4x trials gave 14→16, 13→12, 19→12
// with will-change. Trace-only matched 7/7 leaf animation IDs in both variants, no reported leaf failures;
// other SVG animation failures were not the leaves. LayerTree did not map any leaf layers. These samples
// do not reproduce the intermittent high-count case, establish its cause, or justify a numeric regression cap.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (!process.argv.includes('--serve-only') && (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome())) { console.log('season-fall-compositor-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// The fall starts 0.9 s after the mark is first seen and its box goes 5.2 s later (ov-mark.js); the mark's intro is over
// 1.7 s after it starts. Counted from the fall and the intro, not the clock: on a busy machine either can start late.
const SETTLED = 900, INTRO = 1800, GONE = 5300, MS = 6500;
const ROOT = path.join(__dirname, '..');
// A bar whose links do not fit in one row at 390 or at 1280 px until fitLinks sends some to the menu.
const MANY = Array.from({ length: 14 }, (_, i) => ({ label: `Topic number ${i + 1}`, href: `/topics/${i + 1}` }));
const CARD = '<article class="card"><h2>A story</h2><p>Something <b>new</b> with <i>a picture</i> and <a href="/x">a link</a>.</p></article>';
const PAGE = (q) => `<!doctype html><html lang="en" data-ov-season-mark="winter" data-theme-mode="${q.theme === 'light' ? 'light' : 'dark'}"${q.motion === 'off' ? ' data-ov-motion="off"' : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>The bar · OpenVibe.News</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/shared/navbar.css">
<style>*,*::before,*::after{box-sizing:border-box}html[data-theme-mode=light]{--bg-primary:#fff;--text-primary:#182638;--bg-card:#f5f7fa;--border:#b9c3cf}html,body{background:var(--bg-primary,#0b0f17);color:var(--text-primary,#e6edf7)}body{margin:0;font:16px/1.5 system-ui}${q.promote ? ".ovm-fall i{will-change:transform,opacity}" : ""}main{display:grid;gap:12px;padding:16px}
.card{padding:12px;border:1px solid var(--border,#334);border-radius:12px;background:var(--bg-card,#111827)}.card a{color:var(--accent,#60a5fa)}</style>
<script>
  localStorage.clear();${q.noFall ? "localStorage.setItem('ov-season-fall','winter:'+new Date().toDateString());" : ''}
  window.OV_LOCAL_QUIET = true;
  // Repeat the same leaves in paired cases. A fixed seed is confined to this test page.
  let seed=1234; Math.random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);${q.fonts === 'held' ? `
  { const held = new Promise((ok) => { window.__fontsGo = ok; }); Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => held }); }` : ''}
  window.fetch = async () => new Response('{}', { status: 404 });
  window.__early = null;
  window.__leaves = { seen: 0, at: 0, intro: 0, shape: [] };
  new MutationObserver((list) => { for (const m of list) {
    for (const n of m.addedNodes) if (n.classList && n.classList.contains('ovm-fall')) { __leaves.seen += n.children.length; __leaves.shape = Array.from(n.children, x=>[x.style.getPropertyValue('--x'),x.style.getPropertyValue('--y'),x.style.getPropertyValue('--r'),x.style.animationDelay,x.style.animationDuration]); __leaves.at = __leaves.at || performance.now(); }
    if (m.attributeName === 'data-ovm-intro' && m.target.hasAttribute('data-ovm-intro')) __leaves.intro = __leaves.intro || performance.now(); } })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ovm-intro'] });
</script>
</head><body><div id="navbar-mount"></div><main>${CARD.repeat(60)}</main>
<script src="/shared/navbar.js"></script>
<script>
  window.__early = getComputedStyle(document.documentElement).getPropertyValue('--ovnav-real-h').trim();
  OpenVibeNavbar.init({ service: 'news', mount: '#navbar-mount', brandName: 'OpenVibe.News', links: ${q.links === 'many' ? JSON.stringify(MANY) : `[{ label: 'Home', href: '/' }, { label: 'Topics', href: '/topics' }]`},
    user: null, speculate: false, countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false });
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(js|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'js' ? 'application/javascript' : 'font/woff2' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(Object.fromEntries(u.searchParams))); }
    res.writeHead(404); res.end();
});

// Chrome's own count of style passes (RecalcStyleCount): from navigation until the fall's box is gone, and while it falls.
// The page is asked the time by a timer of its own, which styles nothing.
async function passes(p, url, noFall = false) {
    const at = async () => (await p.metrics()).RecalcStyleCount || 0;
    const until = (when) => p.evaluate(`new Promise((ok) => { const go = () => (performance.now() >= ${when} ? ok(true) : setTimeout(go, 20)); go(); })`, MS + 8000);
    const t0 = await at();
    await p.send('Page.navigate', { url });
    await h.eventually(async () => { if (!(await p.evaluate(noFall ? '!!(window.__leaves && __leaves.intro)' : '!!(window.__leaves && __leaves.at)'))) throw new Error('no fall or intro clock'); }, { timeout: 15000 });
    await until(noFall ? `__leaves.intro + ${INTRO}` : `Math.max(__leaves.at + ${SETTLED}, __leaves.intro ? __leaves.intro + ${INTRO} : 0)`);
    const t1 = await at();
    await until(noFall ? `__leaves.intro + ${900 + GONE}` : `__leaves.at + ${GONE}`);
    const t2 = await at();
    return { all: t2 - t0, settled: t2 - t1 };
}

(async () => {
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    const base = 'http://127.0.0.1:' + server.address().port;
    if (process.argv.includes('--serve-only')) {
        console.log(base + '/page?theme=dark (baseline), add &promote=1 for the experimental control or &noFall=1 for the same mark without its fall; Ctrl-C to stop');
        return;
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-season-compositor-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const v = await browser.send('Browser.getVersion');
        console.log(JSON.stringify({chrome:v.product,load:os.loadavg().map(x=>Number(x.toFixed(2))),cpuCount:os.cpus().length,measurement:'ordinary neutral fixture; not a physical phone'}));
        const repeat = process.argv.includes('--repeat'), traceOnly = process.argv.includes('--trace-only');
        const matrix = repeat ? [
            [390,844,4,'dark',false,false], [390,844,4,'dark',true,false],
            [390,844,4,'light',false,false], [390,844,4,'light',true,false],
            [390,844,4,'dark',false,false], [390,844,4,'dark',true,false],
            [1280,860,1,'dark',false,false], [1280,860,1,'dark',true,false],
            [390,844,4,'dark',false,true],
        ] : [[390,844,4,'dark',false,false], [390,844,4,'dark',false,true], [1280,860,1,'light',false,false]];
        for (const [width,height,rate,theme,promote,noFall] of (traceOnly ? [] : matrix)) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, {width,height,block:['https://*']});
            try {
                await p.send('Emulation.setCPUThrottlingRate', {rate});
                const m = await passes(p, base + '/page?theme=' + theme + (promote ? '&promote=1' : '') + (noFall ? '&noFall=1' : ''), noFall);
                const end = await p.evaluate(`({seen:__leaves.seen,left:document.querySelectorAll('.ovm-fall').length,wide:document.documentElement.scrollWidth>innerWidth,bg:getComputedStyle(document.body).backgroundColor,shape:__leaves.shape})`);
                assert.deepEqual([end.seen,end.left,end.wide,end.bg], [noFall?0:7,0,false,theme==='light'?'rgb(255, 255, 255)':'rgb(11, 15, 23)']);
                console.log(JSON.stringify({width,rate,theme,promote,noFall,...m,shape:end.shape}));
            } finally { await p.close(); await context.dispose(); }
        }
        // Separate diagnostic pages: don't mix LayerTree queries into counted style passes.
        for (const promote of (traceOnly || repeat ? [false,true] : [])) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, {width:390,height:844,block:['https://*']});
            try {
                let layers=[];
                p.on('LayerTree.layerTreeDidChange', ({layers: next})=>{if(next)layers=next;});
                await p.send('LayerTree.enable');
                const events=[], started=[];
                p.on('Animation.animationStarted', ({animation})=>{if(animation)started.push(animation);});
                await p.send('Animation.enable');
                p.on('Tracing.dataCollected', ({value})=>{for(const e of value||[]) if (/animation/i.test(e.name||'') && e.args?.data) events.push({name:e.name,data:e.args.data});});
                const done = new Promise(ok=>p.on('Tracing.tracingComplete',ok));
                await p.send('Tracing.start', {categories:'devtools.timeline,disabled-by-default-devtools.timeline,blink.animations',transferMode:'ReportEvents'});
                await p.send('Emulation.setCPUThrottlingRate',{rate:4});
                await p.send('Page.navigate',{url:base+'/page'+(promote?'?promote=1':'')});
                await h.eventually(async()=>assert.ok(await p.evaluate('!!(window.__leaves && __leaves.at)')), {timeout:15000});
                await p.evaluate('new Promise(ok=>setTimeout(ok,1000))');
                const {root}=await p.send('DOM.getDocument');
                const {nodeIds}=await p.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'.ovm-fall i'});
                const backends=new Set();
                for(const nodeId of nodeIds) {const {node}=await p.send('DOM.describeNode',{nodeId});backends.add(node.backendNodeId);}
                const matching=layers.filter(l=>backends.has(l.backendNodeId));
                const reasons=[];
                for(const layer of matching){const r=await p.send('LayerTree.compositingReasons',{layerId:layer.layerId}).catch(()=>null);if(r)reasons.push(r.compositingReasons);}
                await p.send('Tracing.end');
                let timer;
                const traceCompleted = await Promise.race([done.then(()=>true), new Promise(ok=>{timer=setTimeout(()=>ok(false),5000);})]);
                clearTimeout(timer);
                const leafAnimations=started.filter(a=>backends.has(a.source?.backendNodeId));
                const ids=new Set(leafAnimations.map(a=>String(a.id)));
                const traceIds=new Set(events.map(e=>String(e.data.id ?? '')));
                const leafFailures=events.filter(e=>ids.has(String(e.data.id)) && (e.data.compositeFailed || e.data.unsupportedProperties)).map(e=>({compositeFailed:e.data.compositeFailed,unsupportedProperties:e.data.unsupportedProperties}));
                const failures=events.filter(e=>e.data.compositeFailed || e.data.unsupportedProperties).map(e=>({name:e.name,compositeFailed:e.data.compositeFailed,unsupportedProperties:e.data.unsupportedProperties})).slice(0,10);
                console.log(JSON.stringify({promote,layerCount:matching.length,totalLayers:layers.length,backendMappedLayers:layers.filter(l=>l.backendNodeId).length,leafCount:nodeIds.length,reasons,traceCompleted,animationTraceEvents:events.length,leafAnimationIds:ids.size,traceMatchedLeafIds:[...ids].filter(id=>traceIds.has(id)).length,leafFailures,failures,traceDataKeys:[...new Set(events.flatMap(e=>Object.keys(e.data)))]}));
            } finally {await p.close(); await context.dispose();}
        }
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, {width:390,height:844,block:['https://*']});
        try {
            await p.send('Emulation.setCPUThrottlingRate',{rate:4});
            await p.goto(base+'/page?motion=off', {maxMs:10000});
            await p.evaluate('new Promise(ok=>setTimeout(ok,2200))');
            assert.equal(await p.evaluate('__leaves.seen'),0,'Motion Off draws no leaves');
            console.log('Motion Off: no seasonal leaves');
        } finally {await p.close(); await context.dispose();}
    } finally { if (browser) await browser.close(); server.close(); fs.rmSync(tmpDir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
