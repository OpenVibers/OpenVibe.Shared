'use strict';
// Real browser, held local stylesheet response; no network other than the fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-scroll-late-end-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname,'..');
const rows = n=>Array.from({length:n},(_,i)=>`<div class="row">Synthetic row ${i+1}</div>`).join('');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>body{margin:8px;font:14px system-ui}.list{width:min(320px,calc(100vw - 24px));height:220px;overflow:auto;display:flex;flex-direction:column;gap:6px}.row{flex:none;height:35px}</style></head><body><button id="before">Before</button><div class="list" id="fits" data-ov-scroll="overlay end">${rows(2)}</div><div class="list" id="long" data-ov-scroll="overlay end">${rows(30)}</div><button id="after">After</button></body></html>`;
let held;
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/ov-scroll.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(fs.readFileSync(path.join(root,'ov-scroll.js')));}if(u.pathname==='/ov-scroll.css'){held=res;return;}if(u.pathname==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end(html);}res.writeHead(404);res.end();});
const state = `(() => Object.fromEntries(['fits','long'].map(id=>{const l=document.getElementById(id),b=l.querySelector('.ovs-end'),s=getComputedStyle(b);return [id,{display:s.display,visibility:s.visibility,opacity:Number(s.opacity),tab:b.tabIndex,disabled:b.disabled,hidden:b.getAttribute('aria-hidden')==='true',away:l.classList.contains('ovs-away'),height:b.getBoundingClientRect().height,max:l.scrollHeight-l.clientHeight,focus:document.activeElement===b?'jump':document.activeElement.id,transition:s.transitionProperty}]})))()`;
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+server.address().port;let browser;try{browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 for(const width of [390,1280])for(const mode of ['light','dark']){const c=await browser.newContext();const p=await h.openPage(browser,c,{width,height:760});try{
  await p.goto(base+'/',{quietMs:50,maxMs:5000});await p.evaluate(`document.documentElement.dataset.themeMode=${JSON.stringify(mode)};document.documentElement.style.colorScheme=${JSON.stringify(mode)};const script=document.createElement('script');script.src='/ov-scroll.js';document.head.appendChild(script);true`);
  await h.eventually(async()=>{assert.ok(held);assert.ok(await p.evaluate("!!OpenVibeScroll?.handleOf(document.getElementById('long'))"));});
  const label=width+'/'+mode, before=await p.evaluate(state);
  for(const id of ['fits','long']){const r=before[id];assert.deepEqual([r.display,r.height,r.tab,r.disabled,r.hidden,r.away],['none',0,-1,true,true,false],label+' no naked Jump while CSS held '+id+' '+JSON.stringify(r));}
  assert.equal(before.fits.max,0,label+' no false overflow from unstyled Jump');
  held.writeHead(200,{'content-type':'text/css','cache-control':'no-store'});held.end(fs.readFileSync(path.join(root,'ov-scroll.css')));held=null;
  const frame=()=>p.evaluate(state);await h.eventually(async()=>{const r=await frame();assert.equal(r.fits.height,0,label+' fitting list never shows');assert.equal(r.fits.away,false);assert.ok(r.long.height>0&&r.long.away&&r.long.opacity>.95,label+' scrollable shown after CSS');assert.equal(r.long.tab,0);assert.match(r.long.transition,/opacity/);});
  const press=async(key,code,text)=>{await p.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:code,...(text?{text}:{})});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:code});};
  await p.evaluate("document.getElementById('before').focus()");await press('Tab',9);assert.equal((await frame()).long.focus,'jump',label+' Tab skips fitting list and enters Jump');
  await press('Enter',13,'\r');await h.eventually(async()=>{const r=(await frame()).long;assert.deepEqual([r.away,r.tab,r.disabled,r.hidden,r.focus],[false,-1,true,true,'long'],label+' click moves focus to list and disables Jump');assert.ok(r.opacity<.05,label+' fades out');});
  await p.evaluate("document.getElementById('long').scrollTop=0");await h.eventually(async()=>{const r=(await frame()).long;assert.ok(r.away&&r.opacity>.95&&r.tab===0,label+' reappears after scroll');});
  await p.evaluate("const l=document.getElementById('long');l.querySelector('.ovs-end').focus();l.style.height='1600px'");await h.eventually(async()=>{const r=(await frame()).long;assert.deepEqual([r.max,r.away,r.tab,r.disabled,r.hidden,r.focus],[0,false,-1,true,true,'long'],label+' resize to fit moves focus to list');});
  await p.evaluate("document.getElementById('long').style.height='220px'");await h.eventually(async()=>assert.equal((await frame()).long.away,true,label+' resize scrollable again'));
  console.log(label+' held CSS, fit and scrollable, fade/focus and resize');
 }finally{if(held){held.destroy();held=null;}await p.close();await c.dispose();}}
}finally{if(browser)await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
