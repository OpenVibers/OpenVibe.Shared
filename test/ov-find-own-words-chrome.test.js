'use strict';
// Real Shared Find and Trending together, on synthetic same-origin pages. The ordinary search is
// the opposite control: the overlay really mounts there, not merely a stub that never draws.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness'), Find = require('../ov-find').OpenVibeFind;
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-find-own-words-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), EXACT = 'Find a model or a provider';
const opts = { action: '/models', label: 'Search models', placeholder: EXACT, resultLabel: 'models', count: 42,
    fields: [{id:'provider',label:'Provider',kind:'many',options:['Acme','Beta']},
        {id:'vision',label:'Can see pictures',kind:'switch'}] };
const assets = new Set(['ov-find.js','ov-find.css','ov-trending.js','ov-trending.css','surfaces.js','surfaces.css','ov-glyphs.js','ov-glyphs.css','ov-glyphs-font.css','ov-glyphs.svg','ov-glyphs.woff2','ov-glyphs-light.woff2','ov-glyphs-thin.woff2','ov-glyphs-bold.woff2','ov-glyphs-solid.woff2','ov-mark.js']);
function page(url) {
    const theme = BUILTIN_THEMES.find(t=>t.id===(url.searchParams.get('theme')==='light'?'paper':'vibe'));
    const tokens = Object.entries(deriveTokens(theme.variables,theme.mode)).map(([k,v])=>k+':'+v).join(';');
    const native = url.searchParams.has('native'), after = url.searchParams.has('after');
    return `<!doctype html><html data-theme-mode="${theme.mode}" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<link id="ov-find-css" rel="stylesheet" href="/ov-find.css"><link id="ov-trending-css" rel="stylesheet" href="/ov-trending.css"><style>
:root{${tokens};background:var(--bg-primary);color:var(--text-primary);font:16px/1.4 system-ui,sans-serif}body{margin:0;padding:16px}main{max-width:1100px;margin:auto}#results{margin:0}#ordinary{margin-top:32px}#ordinary input{font:inherit;width:100%;max-width:320px;box-sizing:border-box;height:48px}
</style></head><body><main id="fixture"><div id="find">${Find.form(opts)}</div><p id="results">Fixture result list</p>
<form id="ordinary" role="search" action="/search"><input type="search" name="q" placeholder="Search the site" data-ov-trending-items='["Actual site suggestion"]'></form></main>
<script>window.OV_TRENDING_API='/fixture';window.calls=[];window.answer=null;</script>
${after?'':'<script src="/ov-trending.js"></script>'}
${native?'':'<script src="/ov-glyphs.js"></script><script src="/surfaces.js"></script><script src="/ov-find.js"></script><script>window.api=OpenVibeFind.mount(document.querySelector("#find form"),{history:false,onChange(v){calls.push(v);return new Promise(resolve=>window.answer=resolve);}});</script>'}
${after?'<script src="/ov-trending.js"></script>':''}</body></html>`;
}
const server = http.createServer((req,res)=>{
    const url = new URL(req.url,'http://local'), name = path.basename(url.pathname);
    if(assets.has(name)){res.writeHead(200,{'content-type':name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.woff2')?'font/woff2':'image/svg+xml'});return res.end(fs.readFileSync(path.join(ROOT,name)));}
    if(url.pathname==='/models'){res.writeHead(200,{'content-type':'text/html','content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"});return res.end(page(url));}
    if(url.pathname==='/fixture/trending'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({trending:[{query:'Unrelated fixture trend'}]}));}
    res.writeHead(404);res.end();
});
const inspect = `(()=>{const f=document.querySelector('#find form'),q=f.querySelector('input[type=search]'),b=f.querySelector('.ov-find-toolbar>.ov-find-chip'),live=f.querySelector('.ov-find-live'),r=e=>e.getBoundingClientRect();
return {mark:q.getAttribute('data-ov-trending'),placeholder:q.getAttribute('placeholder'),value:q.value,ghost:f.querySelectorAll('.ovt-ghost').length,overlay:OVTrending.siteSearch(q),ordinaryGhost:!!document.querySelector('#ordinary .ovt-ghost'),ordinary:OVTrending.siteSearch(document.querySelector('#ordinary input')),more:b?.textContent,live:live?.textContent,role:live?.getAttribute('role'),selected:f.querySelectorAll('.ov-find-chip-set[data-set=true]').length,buttonW:b&&r(b).width,buttonX:b&&r(b).x,buttonH:b&&r(b).height,listY:r(document.getElementById('results')).y,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,theme:document.documentElement.dataset.themeMode};})()`;
(async()=>{
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-find-own-words-'));
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const base='http://127.0.0.1:'+server.address().port;
    let browser;
    try {
        browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        for(const width of [390,1280])for(const theme of ['light','dark']){
            const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width,height:800,block:['https://*']});
            try{
                await p.goto(base+'/models?theme='+theme+(width===1280?'&after':''),{maxMs:6000});
                await h.eventually(async()=>assert.ok((await p.evaluate(inspect)).ordinaryGhost));
                const initial=await p.evaluate(inspect);
                assert.deepEqual([initial.mark,initial.placeholder,initial.ghost,initial.overlay],['off',EXACT,0,false],'own Find never inherits the global suggestion overlay');
                assert.ok(initial.ordinary&&initial.ordinaryGhost,'the ordinary site search still owns a real overlay');
                assert.deepEqual([initial.more,initial.live,initial.role,initial.selected],['More filters','42 models','status',0]);
                assert.equal(initial.theme,theme);assert.equal(initial.scroll,initial.client);assert.ok(initial.buttonH>=44);
                await p.evaluate('api.setCount(12345)');
                const larger=await p.evaluate(inspect);
                assert.equal(larger.more,'More filters');assert.equal(larger.live,'12,345 models');
                assert.deepEqual([larger.buttonW,larger.buttonX,larger.listY],[initial.buttonW,initial.buttonX,initial.listY],'count changes do not shift the filter button or result list');
                await p.evaluate("document.querySelector('#find .ov-find-query').focus()");
                await p.send('Input.insertText',{text:'Alpha'});
                await h.eventually(async()=>assert.ok(await p.evaluate('window.answer && calls.length===1'),{timeout:3500}));
                const pending=await p.evaluate(inspect);
                assert.deepEqual([pending.value,pending.more,pending.live,pending.ghost],['Alpha','More filters','',0]);
                assert.equal(pending.listY,initial.listY,'pending count does not collapse the result-count row');
                await p.evaluate('window.answer(0)');
                await h.eventually(async()=>assert.equal((await p.evaluate(inspect)).live,'0 models'));
                const empty=await p.evaluate(inspect);assert.equal(empty.listY,initial.listY);assert.equal(empty.more,'More filters');
                await p.evaluate("api.set({q:'Alpha',vision:true})");
                await h.eventually(async()=>assert.ok(await p.evaluate('calls.length===2')));
                await p.evaluate('window.answer(7)');
                await h.eventually(async()=>assert.equal((await p.evaluate(inspect)).live,'7 models'));
                const filtered=await p.evaluate(inspect);
                assert.equal(filtered.more,'More filters');assert.equal(filtered.selected,1,'filter selection is independent of result count');
                assert.equal(filtered.scroll,filtered.client);assert.equal(filtered.placeholder,EXACT);
                console.log(width,theme,'overlay off, ordinary on; more width',initial.buttonW,'count row stable',initial.listY);
                await p.goto(base+'/models?theme='+theme+'&native',{maxMs:6000});
                await h.eventually(async()=>assert.ok((await p.evaluate(inspect)).ordinaryGhost));
                const native=await p.evaluate(inspect);assert.deepEqual([native.mark,native.placeholder,native.ghost,native.overlay],['off',EXACT,0,false],'native SSR form also opts out before enhancement');
            }finally{await p.close();await ctx.dispose();}
        }
    }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
