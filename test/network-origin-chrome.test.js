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
const person = { username: 'fixturepersona', subject_id: 'usr_00000000000000000000000001', identity_version: 1, private: true };
const nameOnly = { username: 'fixturelegacy', private: true };
const network = http.createServer((req, res) => {
    received.push(req.method + ' ' + new URL(req.url, 'http://fixture').pathname);
    const origin = 'http://127.0.0.1:' + server.address().port;
    const pathname = new URL(req.url, 'http://fixture').pathname;
    if (pathname.startsWith('/avatar/')) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#369"/></svg>');
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'accept, content-type, authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' });
    if (req.method === 'OPTIONS') return res.end('{}');
    if (pathname.startsWith('/api/v1/profiles/')) return res.end(JSON.stringify({ profile: pathname.endsWith(nameOnly.username) ? nameOnly : person }));
    // Shape only, no real account data or operation. Public frame/appearance/history all have an empty answer.
    res.end(JSON.stringify({ nav: [], groups: [], footer: {}, items: [] }));
});
const html = (mode) => `<!doctype html><html lang="en"${mode.endsWith('named') ? ` data-ov-network="http://127.0.0.1:${network.address().port}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Local frame</title>
${mode !== 'default' ? '<script>window.OV_LOCAL_QUIET=true;</script>' : ''}
${mode === 'away' ? '<script>window.fetch = () => Promise.reject(new TypeError("Network unavailable"));</script>' : ''}
${mode === 'default' ? `<script>window.fixtureRequests=[]; const realFetch=window.fetch.bind(window); window.fetch=(input,...args)=>{const u=String(input?.url||input); if(u.startsWith('https://openvibe.network/')){window.fixtureRequests.push(u);return Promise.resolve(new Response(JSON.stringify({nav:[],groups:[],footer:{},items:[]}),{headers:{'Content-Type':'application/json'}}));}return realFetch(input,...args);};</script>` : ''}
<script src="/shared/theme-loader.js"></script><script src="/shared/navbar.js"></script><script src="/shared/footer.js"></script><script src="/shared/history.js"></script>${mode.startsWith('signed-') ? '<script src="/shared/profile-panel.js"></script>' : ''}
</head><body><div id="navbar-mount"></div><main><h1>Local fixture</h1><p>A page keeps reading when Network is away.</p></main><div id="ov-footer"></div>${mode.startsWith('signed-') ? '<div id="profile-subject"></div><div id="profile-name"></div>' : ''}<script>
OpenVibeNavbar.init({ service:'live', auth:'external', user:${mode.startsWith('signed-') ? JSON.stringify(person) : 'null'}, links:[{label:'Home',href:'/'}], countViews:false, notifications:false, wallet:false, messages:false, silentLogin:false${mode.startsWith('signed-') ? ', accounts:false, presence:false, dock:false, history:false' : ''} });
OpenVibeFooter.init({ service:'live', variant:'full', mount:'#ov-footer', pulse:true });
OpenVibeHistory.recent({ token:'fixture-only' }).then(items=>window.fixtureHistory=items);
${mode.startsWith('signed-') ? `
const fixturePerson=${JSON.stringify(person)}, fixtureLegacy=${JSON.stringify(nameOnly)};
if (${mode.endsWith('named')}) {
    Promise.all([OpenVibeProfilePanel.render(document.querySelector('#profile-subject'), fixturePerson.username),
        OpenVibeProfilePanel.render(document.querySelector('#profile-name'), fixtureLegacy.username)]).then(()=>window.fixtureProfiles=true);
} else {
    // A local integration can render an already received profile; the quiet policy must cover its image too.
    OpenVibeProfilePanel._draw(document.querySelector('#profile-subject'), fixturePerson);
    OpenVibeProfilePanel._draw(document.querySelector('#profile-name'), fixtureLegacy);
    window.fixtureProfiles=true;
}` : ''}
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
    const browser=await h.launch({tmpDir,args:['--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=2','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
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
                    const avatars = [];
                    if (mode.startsWith('signed-')) {
                        await h.eventually(async()=>assert.equal(await p.evaluate('window.fixtureProfiles===true'),true));
                        const pictures = () => p.evaluate(`[...document.querySelectorAll('#openvibe-avatar-btn, .ovpp-pic')].map(i=>({src:i.getAttribute('src'),retry:i.getAttribute('data-retry-src'),loaded:i.complete&&i.naturalWidth>0}))`);
                        await h.eventually(async()=>assert.ok((await pictures()).every(img=>img.loaded)));
                        avatars.push(...await pictures());
                        await p.evaluate(`OpenVibeNavbar.setUser(${JSON.stringify(nameOnly)});true`);
                        await p.settle({quietMs:400,maxMs:4500}).catch(()=>{});
                        await h.eventually(async()=>assert.ok((await pictures()).every(img=>img.loaded)));
                        avatars.push(...await pictures());
                    }
                    return {view:JSON.parse(visible),errors:p.state.errors,urls:p.state.urls,asked:await p.evaluate('window.fixtureRequests || []'),avatars};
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
            const signedNone=await observe('signed-none');
            received.length=0;
            const signedNamed=await observe('signed-named');
            for(const who of [person,nameOnly]) assert.ok(received.includes('GET /api/v1/profiles/'+who.username),'named fixture supplied profile '+who.username);
            // Assert the actual signed-in markup was reached, not a guest or a suppressed profile response.
            assert.equal(signedNone.avatars.length,6,'both signed-in navbar identities and both profile images were drawn');
            assert.equal(signedNamed.avatars.length,6,'named Network returned both profiles');
            const escaped = signedNone.urls.filter(u=>/^https?:/.test(u)&&new URL(u).origin!==own);
            assert.deepStrictEqual(escaped,[],`signed local ${width}: no external avatar attempt (navbar and profile): ${escaped.join(', ')}`);
            for(const img of signedNone.avatars) {
                assert.ok(img.src?.startsWith('data:image/'),`signed local ${width}: local placeholder, got ${img.src}`);
                assert.equal(img.retry,null,'no blocked Network avatar retry');
            }
            assert.deepStrictEqual(signedNone.errors,[],'signed quiet page has no console errors');
            assert.deepStrictEqual(signedNamed.urls.filter(u=>/^https?:/.test(u)&&![own,backend].includes(new URL(u).origin)),[],'signed named page contacts only loopback');
            for(const img of signedNamed.avatars) assert.ok(img.src?.startsWith(backend+'/avatar/'),'signed named image uses named Network');
            for(const suffix of ['/avatar/u/'+person.subject_id+'?s=64','/avatar/u/'+person.subject_id+'?s=96','/avatar/'+nameOnly.username+'?s=64','/avatar/'+nameOnly.username+'?s=96']) assert.ok(signedNamed.avatars.some(img=>img.src===backend+suffix),`named avatar ${suffix}`);
            assert.deepStrictEqual(signedNamed.errors,[],'signed named page has no console errors');
            console.log(`network-origin-chrome ${width}: unflagged mock received public URLs; flagged zero external requests/errors, same fallback; named loopback served frame/theme/history`);
        }
    }finally{await browser.close();server.close();network.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
