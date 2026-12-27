'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const h = require('../browser-harness');
const { items, thumb, silentVideo, mixedPictures } = require('./helpers/feed-rich-cards');
const ROOT = path.join(__dirname,'..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-rich-cards-chrome: skipped (no Chrome)'); process.exit(0); }
const cols = ['light','dark','black'];
const grouped = {...items[4],id:'f:live:video:100',title:'Two recordings',group:{count:2,items:[
 {id:'f:live:video:101',visibility:'public',url:'https://openvibe.live/replay/101',title:'Recording one',media:thumb('group-video-1',16/9,{preview:'https://feed-pictures.test/group-video-1.mp4',length:15})},
 {id:'f:live:video:102',visibility:'public',url:'https://openvibe.live/replay/102',title:'Recording two',media:thumb('group-video-2',16/9,{preview:'https://feed-pictures.test/group-video-2.mp4',length:25})},
]}};
const play = [items[3], {...items[3], id:'f:live:live:99', title:'Second live', media:thumb('second-live',16/9,{preview:'https://feed-pictures.test/second-live.mp4'})}, items[4],items[5],grouped];
const bytes = new Map();
function page(list, theme, feed = {}) {
 const light=theme==='light', black=theme==='black';
 const color=light?'#f8f9fb':black?'#000':'#0d1420', text=light?'#20242a':'#e8ecf3';
 return `<!doctype html><html data-theme-mode="${theme}" data-ov-motion="full" data-ov-data="full"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>:root{--text-primary:${text};--text-secondary:${light?'#384250':'#a8b3c4'};--text-muted:${light?'#4b5563':'#a0aabc'};--bg-primary:${color};--bg-card:${color};--bg-tertiary:${light?'#e3e7ed':'#202836'};--accent:#3370c6;color-scheme:${light?'light':'dark'}}body{margin:0;background:${color};color:${text};font:15px/1.5 system-ui}#feed{width:100%;max-width:100%;box-sizing:border-box;padding:8px}</style><script>
 window.__shifts=[]; new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__shifts.push({t:e.startTime,value:e.value})}).observe({type:'layout-shift',buffered:true});
 window.__list=${JSON.stringify(list).replace(/</g, '\\u003c')};window.__apiBytes=0; navigator.sendBeacon=()=>true;
 window.fetch=(url)=>{const u=String(url); const j=u.includes('/feed/examples')?{examples:[]} : u.startsWith('/api/v1/feed?')?{items:window.__list,next_cursor:null}:{};window.__apiBytes+=new TextEncoder().encode(JSON.stringify(j)).length;return Promise.resolve({ok:true,json:async()=>j});};
 </script><script src="/ov-home.js"></script></head><body><main id="feed"></main><div style="height:4000px"></div><script>window.__ui=OpenVibeHome.feed(document.getElementById('feed'),Object.assign({frameBase:'/api/v1',siteLines:false,masonry:302},${JSON.stringify(feed)}));</script></body></html>`;
}
let activeKey='';
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://local'); let body,type,code=200;
 if(u.pathname==='/') { const scoped=u.searchParams.has('scoped'); body=Buffer.from(page(scoped?[items[3],items[4],items[5]]:u.searchParams.has('mixed')?['avatar','banner','pic','meme'].map(kind=>mixedPictures(kind,'first')):u.searchParams.has('play')?play:items,u.searchParams.get('theme')||'dark',scoped?{kinds:['live','video','clip'],glimpse:2,masonry:0}:{}));type='text/html'; }
 else if(['/ov-home.js','/ov-home.css','/shared/ov-home.css','/ov-embeds.js'].includes(u.pathname)) {const f=path.basename(u.pathname);body=fs.readFileSync(path.join(ROOT,f));type=f.endsWith('.js')?'application/javascript':'text/css';}
 else {body=Buffer.alloc(0);type='text/plain';code=404;}
 bytes.set(activeKey,(bytes.get(activeKey)||0)+body.length);
 res.writeHead(code,{'Content-Type':type,'Content-Length':body.length});res.end(body);
});
function imageOf(name){
 const ratio=/portrait/.test(name)?.6 : /avatar|badge/.test(name)?1 : /grid-/.test(name)?[.75,1.4,1,1.8][(Number(name.match(/\d+/)?.[0])||0)%10%4]:16/9;
 const w=Math.round(900*ratio), ht=900;
 // Representative 12 KiB thumbnail response; valid SVG dimensions are known
 // before it arrives. Count actual bytes fulfilled, not an estimate of URLs.
 return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}"><rect width="100%" height="100%" fill="#28759b"/><!--${'thumbnail fixture '.repeat(700)}--></svg>`);
}
async function intercept(p,key,{hold=false}={}){
 const held=[]; let released=!hold;
 const give=async(e)=>{
  const u=new URL(e.request.url); if(u.hostname!=='feed-pictures.test')return p.send('Fetch.failRequest',{requestId:e.requestId,errorReason:'BlockedByClient'}).catch(()=>{});
  const video=u.pathname.endsWith('.mp4'); const data=video?silentVideo:imageOf(u.pathname);
  bytes.set(key,(bytes.get(key)||0)+data.length);
  return p.send('Fetch.fulfillRequest',{requestId:e.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:video?'video/webm':'image/svg+xml'},{name:'Content-Length',value:String(data.length)},{name:'Access-Control-Allow-Origin',value:'*'}],body:data.toString('base64')}).catch(()=>{});
 };
 p.on('Fetch.requestPaused',e=>{if(!released&&new URL(e.request.url).hostname==='feed-pictures.test'&&new URL(e.request.url).pathname.endsWith('.svg'))held.push(e);else give(e);});
 await p.send('Fetch.enable',{patterns:[{urlPattern:'https://*'}]});
 return {release:async()=>{released=true;await Promise.all(held.splice(0).map(give));}, held};
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-rich-feed-'));let browser;
 try{
  browser=await h.launch({tmpDir});
  for(const width of [390,720,1280]) for(const theme of cols){
   const ctx=await browser.newContext();const p=await h.openPage(browser,ctx,{width,height:900});const key=`${width}/${theme}`; activeKey=key;bytes.set(key,0);
   const held=await intercept(p,key,{hold:true});
   try{
    await p.goto(`${base}/?theme=${theme}`,{maxMs:8000});
    await h.eventually(async()=>assert.ok(await p.evaluate(`document.querySelectorAll('[data-feed-id]').length >= 25 && !!document.querySelector('.ovfd-rich-facts') && !!document.querySelector('.ovfd-card .ovfd-media')`),'all mixed public cards rendered before photos'));
    await p.evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))`);
    const measure=`(() => { const cards=[...document.querySelectorAll('[data-feed-id]')];const q=id=>cards.find(c=>c.dataset.feedId===id);return { theme:document.documentElement.dataset.themeMode, count:cards.length, width:document.documentElement.scrollWidth, viewport:document.documentElement.clientWidth,
      grid:[...document.querySelectorAll('.ovfd-reel.is-pictures')].map(x=>({n:x.querySelectorAll('a').length,more:x.querySelector('.ovfd-reel-more')?.textContent||'',width:x.clientWidth})),
      hero:q('f:pics:pic:7').querySelector('.ovfd-media').getBoundingClientRect().height,
      shape:q('f:pics:pic:7').querySelector('.ovfd-media').getBoundingClientRect().width / q('f:pics:pic:7').querySelector('.ovfd-media').getBoundingClientRect().height,
      empty:!!q('f:wiki:wiki:22').querySelector('.ovfd-media'),blogEmpty:!!q('f:blog:update:26').querySelector('.ovfd-media'),
      source:q('f:wiki:wiki:1').querySelector('.ovfd-rich-facts').textContent, excerpt:q('f:news:news:2').querySelector('.ovfd-text').textContent,
      plain:q('f:community:post:11').querySelector('.ovfd-text').textContent, html:!!q('f:community:post:11').querySelector('.ovfd-text b,.ovfd-rich-reply script'),
      replies:q('f:chat:chat:12').querySelector('.ovfd-rich-reply').textContent, privateReply:!!q('f:wiki:wiki:24').querySelector('.ovfd-rich-reply'), explicit:!!q('f:live:video:25').querySelector('[data-preview]'),
      missingTrack:!q('f:music:track:17').querySelector('audio'), sizes:[...document.querySelectorAll('.ovfd-media,.ovfd-reel-pic')].map(x=>Math.round(x.getBoundingClientRect().height)),api:window.__apiBytes};})()`;
    const before=await p.evaluate(measure);assert.equal(before.theme,theme);assert.equal(before.count,26);assert.ok(before.width<=before.viewport+1);assert.deepEqual(before.grid.map(x=>x.n),[2,3,4]);assert.equal(before.grid[2].more,'+1');
    assert.ok(before.hero>100&&Math.abs(before.shape-.6)<.005,'portrait frame retains supplied shape before load');assert.equal(before.empty,false);assert.equal(before.blogEmpty,false);
    assert.match(before.source,/4 min read/);assert.match(before.excerpt,/plain excerpt/);assert.match(before.plain,/<b>as text<\/b>/);assert.equal(before.html,false);assert.match(before.replies,/Newest chat reply/);assert.equal(before.privateReply,false);assert.equal(before.explicit,false);assert.equal(before.missingTrack,true);
    const mark=await p.evaluate('performance.now()'); await held.release();
    await h.eventually(async()=>assert.ok(await p.evaluate(`[...document.querySelectorAll('.ovfd-media img,.ovfd-reel-pic img')].some(i=>i.complete&&i.naturalWidth>0)`),'some first-view thumbnails arrive'));
    await p.evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    const after=await p.evaluate(measure), shifts=await p.evaluate(`window.__shifts.filter(x=>x.t>=${mark}).reduce((sum,x)=>sum+x.value,0)`);
    assert.deepEqual(after.sizes,before.sizes,'reserved boxes do not resize as images arrive');assert.ok(shifts<=.02,`${key}: image-load CLS ${shifts}`);
    const total=bytes.get(key)+after.api; assert.ok(total<600000,`${key}: ${total} B before any scroll`);
    const links=await p.evaluate(`(() => {const a=document.querySelector('.ovfd-reel.is-pictures a');a.focus();return {active:document.activeElement===a,href:a.href,nested:!!document.querySelector('.ovfd-reel.is-pictures a a')};})()`);
    assert.ok(links.active&&!links.nested&&links.href==='https://openvibe.pics/p/80','each gallery target is a genuine focusable link');
    console.log(`feed-rich-cards: ${key}, ${before.count} cards, ${total} B uncompressed responded incl page/JS/CSS/API/pics before scroll, CLS ${shifts.toFixed(4)}, no sideways scroll`);
   }finally{await p.close();await ctx.dispose();}
  }
  { const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width:390,height:900});
    try {
     activeKey='mixed'; const asked=[]; p.on('Fetch.requestPaused',e=>asked.push(e.request.url)); await intercept(p,activeKey);
     await p.goto(`${base}/?mixed=1`,{maxMs:8000});
     await h.eventually(async()=>assert.equal(await p.evaluate("document.querySelectorAll('#feed .ovfd-reel a').length"),12));
     assert.doesNotMatch(await p.evaluate("document.getElementById('feed').innerHTML"),/withheld-marker|Posted 4 pictures|4 people/);
     assert.ok(!asked.some(url=>url.includes('withheld-marker')),'hidden media never requested');
    } finally {await p.close(); await ctx.dispose();}
  }
  const ctx=await browser.newContext();const p=await h.openPage(browser,ctx,{width:1280,height:900});activeKey='playback';bytes.set(activeKey,0);await intercept(p,activeKey);
  try{
   await p.goto(`${base}/?play=1&theme=dark`,{maxMs:8000});
   await h.eventually(async()=>assert.equal(await p.evaluate(`document.querySelectorAll('.ovfd-video').length`),1,'only one live preview selected'));
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovfd-video');return !!v&&!v.paused&&v.muted&&v.readyState>=2})()`),'real synthetic muted video playing'));
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').scrollIntoView({block:'center'});`);
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));`);
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovfd-video');return document.querySelectorAll('.ovfd-video').length===1&&v?.closest('[data-feed-id]')?.dataset.feedId==='f:live:video:5'&&!v.paused})()`),'hover claims one recording preview'));
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}));document.querySelector('[data-feed-id="f:live:clip:6"] .ovfd-media').scrollIntoView({block:'center'});document.querySelector('[data-feed-id="f:live:clip:6"] .ovfd-media').dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch'}));`);
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovfd-video');return document.querySelectorAll('.ovfd-video').length===1&&v?.closest('[data-feed-id]')?.dataset.feedId==='f:live:clip:6'})()`),'touch hold selects the clip'));
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:clip:6"] .ovfd-media').dispatchEvent(new PointerEvent('pointerup',{pointerType:'touch'}));const group=document.querySelector('[data-feed-id="f:live:video:100"] .ovfd-reel-i:last-child .ovfd-reel-pic');group.scrollIntoView({block:'center'});group.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));`);
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovfd-video');return document.querySelectorAll('.ovfd-video').length===1&&v?.src.endsWith('/group-video-2.mp4')&&!v.paused})()`),'grouped recording uses its own supplied preview'));
   await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','reduced');window.dispatchEvent(new Event('ov:display'));`);
   await h.eventually(async()=>assert.equal(await p.evaluate(`document.querySelectorAll('.ovfd-video').length`),0,'Calm stops current preview'));
   await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','full');document.documentElement.setAttribute('data-ov-data','saver');window.dispatchEvent(new Event('ov:display'));`);
   assert.equal(await p.evaluate(`document.querySelectorAll('.ovfd-video').length`),0,'Saver stops previews');
   console.log('feed-rich-cards playback: actual muted media, one active, recording hover, clip hold, grouped recording hover, Calm and Saver stop');
  }finally{await p.close();await ctx.dispose();}
  // A scoped feed expanded, searched while its live preview plays, then cleared: the search takes the card out (the
  // preview stops, its box is no longer watched) and the clear puts the same card back. It plays again, and again after
  // being scrolled away and back.
  { const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width:1280,height:900});
    try {
     activeKey='scoped'; await intercept(p,activeKey);
     await p.goto(`${base}/?scoped=1&theme=dark`,{maxMs:8000});
     const live=`document.querySelector('[data-feed-id="f:live:live:4"] .ovfd-media')`;
     const playing=`(() => {const v=${live}?.querySelector('.ovfd-video');return document.querySelectorAll('.ovfd-video').length===1&&!!v&&!v.paused})()`;
     await h.eventually(async()=>assert.ok(await p.evaluate(`!!document.querySelector('.ovfd-glimpse-more')`),'the glimpse offers more'));
     await p.evaluate(`document.querySelector('.ovfd-glimpse-more').click()`);
     await h.eventually(async()=>assert.ok(await p.evaluate(playing),'the live preview plays in the expanded feed'));
     const box=await p.evaluate(`(window.__box=${live}, !!window.__box)`); assert.ok(box);
     await p.evaluate(`window.__ui.search('nothing matches this')`);
     await h.eventually(async()=>assert.ok(await p.evaluate(`!window.__box.isConnected&&document.querySelectorAll('.ovfd-video').length===0`),'the search takes the card out and stops its preview'));
     await p.evaluate(`window.__ui.search('')`);
     await h.eventually(async()=>assert.ok(await p.evaluate(`${live}===window.__box`),'the clear puts the same card back'));
     await h.eventually(async()=>assert.ok(await p.evaluate(playing),'the restored live preview plays again'));
     await p.evaluate(`window.scrollTo(0,document.documentElement.scrollHeight)`);
     await h.eventually(async()=>assert.equal(await p.evaluate(`document.querySelectorAll('.ovfd-video').length`),0,'scrolled away: stopped'));
     await p.evaluate(`window.scrollTo(0,0)`);
     await h.eventually(async()=>assert.ok(await p.evaluate(playing),'scrolled back: it plays again'));
     console.log('feed-rich-cards scoped search: the restored card is watched again, plays, stops away, plays back');
    } finally {await p.close(); await ctx.dispose();}
  }
 }finally{if(browser)await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
