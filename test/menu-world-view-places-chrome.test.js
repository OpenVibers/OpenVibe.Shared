'use strict';
// The real menu's public card rows, from the same title/meta/url shape Games and Network publish.
// No view collector, account, external calls or actual world content is loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');
const WORLD = 'https://openvibe.games/worlds/';
const row = (title, url) => ({ title, url, meta: 'by Fixture · just now' });
const worlds = [row('Fixture one', WORLD + 'wk3j9x0a2bq'), row('Fixture two', WORLD + 'a'),
    row('Old list link', 'https://openvibe.games/worlds'), row('Other site', 'https://openvibe.example/worlds/one'),
    row('Extra path', WORLD + 'one/edit'), row('Missing id', WORLD)];
const frame = { nav: [], groups: [], soon: [], footer: {}, cards: [
    { id: 'new-worlds', site: 'games', title: 'New worlds', kind: 'rows', items: worlds },
    { id: 'other-list', site: 'games', title: 'Other games', kind: 'rows', items: [row('Other game card', WORLD + 'one')] },
    { id: 'new-worlds', site: 'news', title: 'Other site card', kind: 'rows', items: [row('Other publisher', WORLD + 'one')] },
] };
const edgeFrame = { ...frame, cards: [{ ...frame.cards[0], items: [row('N minus one', WORLD+'w'.repeat(199)), row('N', WORLD+'w'.repeat(200)), row('N plus one', WORLD+'w'.repeat(201)), row('Query', WORLD+'one?mode=1'), row('Fragment', WORLD+'one#part'), row('Trailing slash', WORLD+'one/')] }] };
const assets = new Set(['search.js', 'search.css', 'kit.css', 'theme-loader.css']);
const ROOT = path.join(__dirname, '..');
const page = (theme, edge = false) => {
    const t = BUILTIN_THEMES.find(x => x.id === theme);
    const css = Object.entries({ ...t.variables, ...deriveTokens(t.variables, t.mode) }).map(([k,v]) => k+':'+v).join(';');
    return `<!doctype html><html data-theme-mode="${theme==='paper'?'light':'dark'}" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';img-src data:;connect-src 'none';form-action 'none'"><link rel="stylesheet" href="/shared/kit.css"><style>:root{${css};color-scheme:${theme==='paper'?'light':'dark'}}body{margin:0;padding:16px;color:var(--text-primary);background:var(--bg-primary);font:16px system-ui}</style>
<script>window.fetch=async()=>new Response('{}',{status:404});window.OpenVibeHome={loadPulse:()=>Promise.resolve({}),wallTop:(host,opts)=>{const b=document.createElement('button');b.id='reveal-search';b.textContent='Search';b.onclick=opts.searchButton;host.append(b);return{}},feed:()=>({})};</script></head><body><button id="opener">Menu</button><script src="/shared/search.js"></script><script>document.getElementById('opener').addEventListener('click',()=>OpenVibeSearch.open({service:'games',frame:${JSON.stringify(edge ? edgeFrame : frame)},tab:'feed',sibling:n=>'/shared/'+n}));</script></body></html>`;
};
const server = http.createServer((req,res) => {
    const u = new URL(req.url,'http://local');
    if (u.pathname === '/') { res.writeHead(200,{'Content-Type':'text/html'});return res.end(page(u.searchParams.get('theme')||'paper', u.searchParams.has('edge'))); }
    const name = u.pathname.replace(/^\/shared\//,'');
    if (assets.has(name)) {res.writeHead(200,{'Content-Type':name.endsWith('.css')?'text/css':'application/javascript'});return res.end(fs.readFileSync(path.join(ROOT,name)));}
    res.writeHead(404);res.end();
});
if (process.env.OV_SKIP_BROWSER==='1'||!h.findChrome()) {console.log('menu-world-view-places: skipped (no Chrome)');if(process.env.OV_REQUIRE_BROWSER==='1')process.exit(1);process.exit(0);}
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const browser=await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try {
        for(const width of [390,1280])for(const theme of ['paper','vibe']){
            const context=await browser.newContext();
            try {
                const p=await h.openPage(browser,context,{width,height:844,block:['https://*']});
                await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`,{maxMs:6000});
                await p.evaluate("document.getElementById('opener').click()");
                await h.eventually(async()=>assert.equal(await p.evaluate("document.querySelectorAll('.ovs-item[data-sec=\"net:new-worlds\"] .ovs-opt').length"),7));
                const main=await p.evaluate(`Array.from(document.querySelectorAll('.ovs-item[data-sec^="net:"] .ovs-opt')).map(a=>({title:a.querySelector('.ovs-title').textContent,ref:a.getAttribute('data-ov-view'),slots:a.querySelectorAll('[data-ov-view-count]').length,url:a.getAttribute('href')}))`);
                const byTitle=Object.fromEntries(main.map(a=>[a.title,a]));
                assert.deepEqual(main.filter(a=>a.ref).map(a=>[a.title,a.ref,a.slots]),[['Fixture one','games:world:wk3j9x0a2bq',1],['Fixture two','games:world:a',1]]);
                for(const title of ['Old list link','Other site','Extra path','Missing id','Other game card','Other publisher'])assert.deepEqual([byTitle[title].ref,byTitle[title].slots],[null,0],title);
                assert.equal(byTitle['Fixture one'].url,WORLD+'wk3j9x0a2bq');
                const state=await p.evaluate(`(()=>{const picked=[...document.querySelectorAll('.ovs-opt[data-ov-view]')];picked[0].querySelector('[data-ov-view-count]').textContent='0 views';picked[1].querySelector('[data-ov-view-count]').textContent='1,234 views';const g=picked.map(a=>{const r=a.getBoundingClientRect();return [r.width,r.height,r.left,r.right]});return {g,wide:document.documentElement.scrollWidth,viewport:innerWidth,counts:picked.map(a=>a.querySelector('[data-ov-view-count]').textContent),index:Number(picked[0].getAttribute('data-i'))}})()`);
                assert.deepEqual(state.counts,['0 views','1,234 views']);
                assert.ok(state.wide<=state.viewport&&state.g.every(([w,h,left,right])=>w>=44&&h>=44&&left>=-1&&right<=width+1),JSON.stringify(state));
                // Native search keyboard selection via the inert Home search-button interface. Never navigate.
                await p.evaluate("document.getElementById('reveal-search').click()");
                await h.eventually(async()=>assert.equal(await p.evaluate("document.activeElement.matches('.ovs-input')"),true,'existing search reveal focuses its field'));
                const key=async()=>{for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});};
                for(let i=0;i<state.index+1;i++) {if(await p.evaluate("document.querySelector('.ovs-opt[data-ov-view]')?.getAttribute('aria-selected')==='true'"))break;await key();}
                assert.equal(await p.evaluate("document.querySelector('.ovs-opt[data-ov-view]')?.getAttribute('aria-selected')"),'true','keyboard selects the real link');
                if(width===390){
                    await p.evaluate(`window.taps=0;document.addEventListener('click',e=>{if(e.target.closest('.ovs-opt[data-ov-view]')){window.taps++;e.preventDefault();e.stopImmediatePropagation();}},true)`);
                    await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                    const pt=await p.evaluate(`(()=>{const r=document.querySelector('.ovs-opt[data-ov-view]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                    await h.eventually(async()=>assert.equal(await p.evaluate('window.taps'),1));
                }
                assert.equal(await p.evaluate('typeof window.OpenVibeViews'),'undefined','collector is not loaded');
                console.log(`menu-world-view-places: ${width} ${theme}, ${JSON.stringify(state.g)}; keyboard/touch/ordinary controls passed`);
                if(width===390&&theme==='paper'){
                    await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&edge`,{maxMs:6000});
                    await p.evaluate("document.getElementById('opener').click()");
                    await h.eventually(async()=>assert.equal(await p.evaluate("document.querySelectorAll('.ovs-item[data-sec=\"net:new-worlds\"] .ovs-opt').length"),6));
                    const edges=await p.evaluate(`Array.from(document.querySelectorAll('.ovs-item[data-sec=\"net:new-worlds\"] .ovs-opt')).map(a=>[a.querySelector('.ovs-title').textContent,a.getAttribute('data-ov-view'),a.querySelectorAll('[data-ov-view-count]').length])`);
                    assert.deepEqual(edges,[['N minus one','games:world:'+'w'.repeat(199),1],['N','games:world:'+'w'.repeat(200),1],['N plus one',null,0],['Query',null,0],['Fragment',null,0],['Trailing slash',null,0]]);
                    console.log('menu-world-view-places: 199/200/201 and noncanonical URL controls passed');
                }
            }finally{await context.dispose();}
        }
    }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
