'use strict';
// Standalone, legacy name styling: no navbar, profile lookup, collector, or real person.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const h = require('../browser-harness');
if (!h.findChrome() || process.env.OV_SKIP_BROWSER === '1') {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('user-card-name-motion: skipped (no Chrome)'); process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const files = new Set(['user-card.js', 'user-card.css', 'name-motion.js', 'items.js']);
const page = (before, inline, light, inlineItems) => `<!doctype html><html data-ov-motion="full"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';connect-src 'none';img-src data:"><link rel="stylesheet" href="/shared/user-card.css"><style>body{margin:0;padding:12px;background:${light?'#fafafa':'#111827'};color:${light?'#111827':'#fff'};font:600 18px system-ui}#name{display:inline-flex;align-items:center;min-height:44px;padding:0 12px}</style></head><body><main><a id="name" href="#fixture"${before ? ' class="openvibe-name-fx-'+before+'"' : ''}>Example</a></main>${inlineItems ? `<script>${fs.readFileSync(path.join(ROOT,'items.js'),'utf8')}</script>` : ''}${inline ? `<script>${fs.readFileSync(path.join(ROOT,'user-card.js'),'utf8')}</script>` : '<script src="/shared/user-card.js"></script>'}<script>window.clicks=0;document.addEventListener('click',e=>{e.preventDefault();if(e.target.id==='name')clicks++});window.nameReady=()=>{const a=document.querySelector('#name');return a.getAnimations().map(x=>({name:x.animationName,time:x.currentTime,state:x.playState,rate:x.playbackRate}))};window.requests=()=>[...document.scripts].filter(s=>/\\/name-motion\\.js(?:\\?|$)/.test(s.src)).map(s=>new URL(s.src).pathname+new URL(s.src).search);</script></body></html>`;
const server = http.createServer((req,res)=>{
    const u=new URL(req.url,'http://local');
    if(u.pathname==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end(page(u.searchParams.get('before'),u.searchParams.has('inline'),u.searchParams.has('light'),u.searchParams.has('inline-items')));}
    const f=u.pathname.replace(/^\/shared\//,'');
    if(files.has(f)){res.writeHead(200,{'content-type':f.endsWith('.css')?'text/css':'application/javascript'});return res.end(fs.readFileSync(path.join(ROOT,f)));}
    res.writeHead(404);res.end();
});
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-legacy-name-'));
    const browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const base='http://127.0.0.1:'+server.address().port;
    try{
        for(const width of [390,1280])for(const light of [false,true]){
            const ctx=await browser.newContext();
            const p=await h.openPage(browser,ctx,{width,height:844,block:['https://*']});
            try{
                const label=width+(light?' light':' dark');
                const ev=s=>p.evaluate(s);
                const wait=fn=>h.eventually(fn,{timeout:4500,every:25});
                await p.goto(base+'/?'+(light?'light&':'')+(width===390?'inline':'inline-items'));
                assert.equal(await ev('requests().length'),0,label+' plain names do not load motion');
                await ev(`OpenVibeUserCard.applyNameEffect(document.querySelector('#name'),'rainbow')`);
                await wait(async()=>assert.equal(await ev('requests().length'),1,label+' a late legacy rainbow loads its player once'));
                assert.match(await ev('requests()[0]'),/^\/shared\/name-motion\.js\?v=[0-9a-f]{12}$/);
                await wait(async()=>assert.equal(await ev('!!window.__ovNameMotion'),true));
                await wait(async()=>assert.equal(await ev('nameReady()[0].state'),'paused',label+' stands still without activity'));
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                assert.equal(await ev('document.activeElement.id'),'name');
                await wait(async()=>assert.equal(await ev('nameReady()[0].state'),'running',label+' keyboard focus starts the visible rainbow'));
                const t=await ev('nameReady()[0].time');await wait(async()=>assert.ok(await ev('nameReady()[0].time')>t,label+' advances while active'));
                await ev(`document.documentElement.setAttribute('data-ov-motion','reduced');dispatchEvent(new Event('ov:display'))`);
                await wait(async()=>assert.equal(await ev('nameReady()[0].rate'),0.6,label+' Calm slows down'));
                await ev(`document.documentElement.setAttribute('data-ov-motion','off');dispatchEvent(new Event('ov:display'))`);
                await wait(async()=>assert.equal(await ev('nameReady()[0].state'),'paused',label+' Off stops the rainbow'));
                const still=await ev('nameReady()[0].time');
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                assert.equal(await ev('clicks'),1,label+' Enter still works');
                if(width===390){const a=await ev(`(()=>{const r=document.querySelector('#name').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(async()=>assert.equal(await ev('clicks'),2,label+' touch still works'));}
                assert.equal(await ev('nameReady()[0].time'),still,label+' input does not move Off');
                assert.equal(await ev('document.documentElement.scrollWidth<=innerWidth'),true,label+' no overflow');
                // A later items.js may also discover the name. It must share the same request.
                await ev(`new Promise(ok=>{const s=document.createElement('script');s.src='/shared/items.js';s.onload=ok;document.head.append(s)})`);
                assert.equal(await ev('requests().length'),1,label+' one loader when items arrives later');
                await p.goto(base+'/?before=rainbow'+(light?'&light':''));
                await wait(async()=>assert.equal(await ev('requests().length'),1,label+' an already drawn rainbow also loads its player'));
                // The sibling glitch-rest repair makes this same loader play glitch. Here verify discovery, not its CSS policy.
                await p.goto(base+'/?before=glitch'+(light?'&light':''));
                await wait(async()=>assert.equal(await ev('requests().length'),1,label+' an already drawn glitch also loads the player'));
                await p.goto(base+'/?inline-items'+(light?'&light':''));
                assert.equal(await ev('requests().length'),0,label+' inlined items on a plain page remains lazy');
                await ev(`OpenVibeUserCard.applyNameEffect(document.querySelector('#name'),'glitch')`);
                await wait(async()=>assert.equal(await ev('requests().length'),1,label+' a late glitch with inlined items discovers the player'));
                console.log(label+': standalone late and early legacy names, full/Calm/Off, keyboard/touch and one request');
            }finally{await ctx.dispose();}
        }
    }finally{await browser.close();server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
