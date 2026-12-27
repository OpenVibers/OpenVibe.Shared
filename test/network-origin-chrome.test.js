'use strict';
// Actual standalone scripts served locally. All off-machine hostnames are denied by Chromium;
// CDP still counts an attempted request, so a former production fetch fails the test.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('network-origin-chrome: skipped (no Chrome)'); process.exit(0); }
const old = process.env.OV_NETWORK_BASELINE_SHA;
function bytes(file) {
    if (old && /\.js$/.test(file)) return execFileSync('git', ['show', old + ':' + file], { cwd: root });
    return fs.readFileSync(path.join(root, file));
}
const received = [];
const network = http.createServer((req, res) => {
    received.push(req.method + ' ' + new URL(req.url, 'http://fixture').pathname);
    const origin = 'http://127.0.0.1:' + server.address().port;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'accept, content-type, authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' });
    if (req.method === 'OPTIONS') return res.end('{}');
    // Shape only, no real account data or operation. Public frame/appearance/history all have an empty answer.
    res.end(JSON.stringify({ nav: [], groups: [], footer: {}, items: [] }));
});
const html = (mode) => `<!doctype html><html lang="en"${mode === 'named' ? ` data-ov-network="http://127.0.0.1:${network.address().port}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Local frame</title>
${mode !== 'default' ? '<script>window.OV_LOCAL_QUIET=true;</script>' : ''}
${mode === 'away' ? '<script>window.fetch = () => Promise.reject(new TypeError("Network unavailable"));</script>' : ''}
${mode === 'default' ? `<script>window.fixtureRequests=[]; const realFetch=window.fetch.bind(window); window.fetch=(input,...args)=>{const u=String(input?.url||input); if(u.startsWith('https://openvibe.network/')){window.fixtureRequests.push(u);return Promise.resolve(new Response(JSON.stringify({nav:[],groups:[],footer:{},items:[]}),{headers:{'Content-Type':'application/json'}}));}return realFetch(input,...args);};</script>` : ''}
<script src="/shared/theme-loader.js"></script><script src="/shared/navbar.js"></script><script src="/shared/footer.js"></script><script src="/shared/history.js"></script>
</head><body><div id="navbar-mount"></div><main><h1>Local fixture</h1><p>A page keeps reading when Network is away.</p></main><div id="ov-footer"></div><script>
OpenVibeNavbar.init({ service:'live', auth:'external', user:null, links:[{label:'Home',href:'/'}], countViews:false, notifications:false, wallet:false, messages:false, silentLogin:false });
OpenVibeFooter.init({ service:'live', variant:'full', mount:'#ov-footer', pulse:true });
OpenVibeHistory.recent({ token:'fixture-only' }).then(items=>window.fixtureHistory=items);
</script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://fixture');
    if (u.pathname.startsWith('/page')) {
        res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' });
        return res.end(html(u.pathname.slice('/page-'.length)));
    }
    const m = /^\/shared\/([a-zA-Z0-9_.-]+)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(root,m[1])) && fs.statSync(path.join(root,m[1])).isFile()) {
        const type = {js:'application/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml',png:'image/png'}[m[1].split('.').pop()] || 'application/octet-stream';
        res.writeHead(200, {'Content-Type':type}); return res.end(bytes(m[1]));
    }
    // A fixture must not create unrelated failed-resource console entries.
    res.writeHead(204); return res.end();
});
(async () => {
    await new Promise(ok => network.listen(0,'127.0.0.1',ok));
    await new Promise(ok => server.listen(0,'127.0.0.1',ok));
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-local-network-'));
    const browser=await h.launch({tmpDir,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
    const own = 'http://127.0.0.1:' + server.address().port, backend='http://127.0.0.1:' + network.address().port;
    try {
        for (const width of [390,1280]) {
            const observe=async mode=>{
                const context=await browser.newContext();
                const p=await h.openPage(browser,context,{width,height:800,block:['*://openvibe.network/*']});
                try{
                    await p.goto(own+'/page-'+mode,{maxMs:10000});
                    await p.settle({quietMs:400,maxMs:4500}).catch(()=>{});
                    const visible=await p.evaluate(`JSON.stringify({nav:!!document.querySelector('nav.openvibe-navbar'),footer:!!document.querySelector('#ov-footer'),brand:OpenVibeNavbar.brand().site,theme:OpenVibeThemeLoader.getCurrent().id,history:window.fixtureHistory,main:document.querySelector('main').innerText,body:getComputedStyle(document.body).backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth})`);
                    return {view:JSON.parse(visible),errors:p.state.errors,urls:p.state.urls,asked:await p.evaluate('window.fixtureRequests || []')};
                }finally{await context.dispose();}
            };
            // The page has an explicit fixture interceptor but no quiet opt-in. Public addresses
            // still reach that interceptor, never the real site (CDP and the resolver block it).
            const normal=await observe('default');
            for(const api of ['/api/frame','/api/themes/me/active','/api/history']) assert.ok(normal.asked.some(u=>new URL(u).pathname===api), `unflagged ${width}: mock received ${api}: ${normal.asked.join(', ')}`);
            assert.equal(normal.view.nav,true);
            const away=await observe('away');
            const none=await observe('none');
            assert.deepStrictEqual(none.urls.filter(u=>/^https?:/.test(u)&&new URL(u).origin!==own),[],`local ${width}: no request to another host`);
            assert.deepStrictEqual(none.errors,[],`local ${width}: no console errors`);
            assert.deepStrictEqual(none.view,away.view,'same page state as a fixture with Network away');
            assert.equal(none.view.nav,true); assert.equal(none.view.brand,'OpenVibe.Live'); assert.deepStrictEqual(none.view.history,[]);
            received.length=0;
            const named=await observe('named');
            assert.deepStrictEqual(named.urls.filter(u=>/^https?:/.test(u)&&![own,backend].includes(new URL(u).origin)),[],'only the named loopback Network is contacted');
            assert.deepStrictEqual(named.errors,[],'named loopback also has no console errors');
            for(const api of ['GET /api/frame','GET /api/themes/me/active','GET /api/history']) assert.ok(received.includes(api),`named Network received ${api}: ${received.join(',')}`);
            console.log(`network-origin-chrome ${width}: unflagged mock received public URLs; flagged zero external requests/errors, same fallback; named loopback served frame/theme/history`);
        }
    }finally{await browser.close();server.close();network.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
