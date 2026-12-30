'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const h = require('../browser-harness');
const { items, thumb, silentVideo, mixedPictures, networkRun } = require('./helpers/feed-rich-cards');
const ROOT = path.join(__dirname,'..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-rich-cards-chrome: skipped (no Chrome)'); process.exit(0); }
const cols = ['light','dark','black'];
const grouped = {...items[4],id:'f:live:video:100',title:'Two recordings',group:{count:2,items:[
 {id:'f:live:video:101',visibility:'public',url:'https://openvibe.live/replay/101',title:'Recording one',media:thumb('group-video-1',16/9,{preview:'https://feed-pictures.test/group-video-1.mp4',length:15})},
 {id:'f:live:video:102',visibility:'public',url:'https://openvibe.live/replay/102',title:'Recording two',media:thumb('group-video-2',16/9,{preview:'https://feed-pictures.test/group-video-2.mp4',length:25})},
]}};
const play = [items[3], {...items[3], id:'f:live:live:99', title:'Second live', media:thumb('second-live',16/9,{preview:'https://feed-pictures.test/second-live.mp4'})}, items[4],items[5],grouped];
// Runs as Network folds them (groupItem: no visibility on a child), and one whose children say they are public.
const saidPublic = (() => { const r = networkRun('video', 2, { preview:true, followers:[] }), re = (v) => String(v).replace(':video:2', ':video:3').replace('/example/2', '/example/3').replace('run-public', 'said-public');
 return { ...r, id:re(r.id), url:re(r.url), title:'Two public recordings', media:{ ...r.media, thumb:re(r.media.thumb), preview:re(r.media.preview) },
  group:{ ...r.group, items:r.group.items.map((x) => ({ ...x, id:re(x.id), url:re(x.url), visibility:'public', media:{ ...x.media, thumb:re(x.media.thumb), preview:re(x.media.preview) } })) } }; })();
const network = [networkRun('avatar', 4), networkRun('video', 2, { preview:true }), saidPublic];
const bytes = new Map();
// The touch hold is the one 350 ms timer of the shared card preview (ov-card-preview.js): the page keeps it so the
// test moves the clock on by running what is still pending, never by waiting. __hold puts a finger on a picture. The
// mouse's 250 ms rest is kept the same way on a page asked with rests=1 (__runRests).
const HOLDS = `window.__holds=new Map();window.__rests=new Map();{const st=setTimeout,ct=clearTimeout;let n=1e6;const kept={350:window.__holds,250:/[?&]rests=/.test(location.search)?window.__rests:null};window.setTimeout=function(f,ms,...a){if(kept[ms]&&typeof f==='function'){const id=++n;kept[ms].set(id,f);return id;}return st.call(window,f,ms,...a);};window.clearTimeout=function(id){window.__holds.delete(id);window.__rests.delete(id);return ct.call(window,id);};const run=(m)=>{const f=[...m.values()];m.clear();f.forEach(x=>x());return f.length;};window.__runHolds=()=>run(window.__holds);window.__runRests=()=>run(window.__rests);}window.__hold=(el)=>{const r=el.getBoundingClientRect(),t=new Touch({identifier:Date.now(),target:el,clientX:r.left+r.width/2,clientY:r.top+r.height/2});el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[t],targetTouches:[t],changedTouches:[t]}));};`;
function page(list, theme, restore = false, holds = false) {
 const light=theme==='light', black=theme==='black';
 const color=light?'#f8f9fb':black?'#000':'#0d1420', text=light?'#20242a':'#e8ecf3';
 return `<!doctype html><html data-theme-mode="${theme}" data-ov-motion="full" data-ov-data="full"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>:root{--text-primary:${text};--text-secondary:${light?'#384250':'#a8b3c4'};--text-muted:${light?'#4b5563':'#a0aabc'};--bg-primary:${color};--bg-card:${color};--bg-tertiary:${light?'#e3e7ed':'#202836'};--accent:#3370c6;color-scheme:${light?'light':'dark'}}body{margin:0;background:${color};color:${text};font:15px/1.5 system-ui}#feed{width:100%;max-width:100%;box-sizing:border-box;padding:8px}</style><script>
 window.__shifts=[]; new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__shifts.push({t:e.startTime,value:e.value})}).observe({type:'layout-shift',buffered:true});
 ${holds ? HOLDS : ''}
 window.__list=${JSON.stringify(list).replace(/</g, '\\u003c')};window.__apiBytes=0; navigator.sendBeacon=()=>true;
 window.fetch=(url)=>{const u=String(url); const j=u.includes('/feed/examples')?{examples:[]} : u.startsWith('/api/v1/feed/search?')?{items:[]} : u.startsWith('/api/v1/feed?')?{items:window.__list,next_cursor:null}:{};window.__apiBytes+=new TextEncoder().encode(JSON.stringify(j)).length;return Promise.resolve({ok:true,json:async()=>j});};
 </script><script src="/ov-home.js"></script><script src="/ov-card-preview.js"></script></head><body><main id="feed"></main><script>window.__feed=OpenVibeHome.feed(document.getElementById('feed'),{frameBase:'/api/v1',siteLines:false,${restore ? "kinds:['live','video','clip'],glimpse:1" : 'masonry:302'}});</script></body></html>`;
}
let activeKey='';
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://local'); let body,type,code=200;
 if(u.pathname==='/') { body=Buffer.from(page(u.searchParams.has('network')?network:u.searchParams.has('mixed')?['avatar','banner','pic','meme'].map(kind=>mixedPictures(kind,'first')):u.searchParams.has('restore')?play.filter(x=>x.id!=='f:live:live:99'):u.searchParams.has('play')?play:items,u.searchParams.get('theme')||'dark',u.searchParams.has('restore'),u.searchParams.has('holds')));type='text/html'; }
 else if(['/ov-home.js','/ov-home.css','/shared/ov-home.css','/ov-embeds.js','/ov-card-preview.js','/ov-card-preview.css'].includes(u.pathname)) {const f=path.basename(u.pathname);body=fs.readFileSync(path.join(ROOT,f));type=f.endsWith('.js')?'application/javascript':'text/css';}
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
  // Clearing a search in an expanded scoped feed restores its original card nodes.
  // Their live preview must resume even though the observer stopped watching the
  // detached card while the search was open.
  {
   const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width:390,height:700});
   activeKey='search-restore'; await intercept(p,activeKey);
   try {
    await p.goto(`${base}/?restore=1`,{maxMs:8000});
    await h.eventually(async()=>assert.ok(await p.evaluate("!!document.querySelector('.ovfd-glimpse-more')")));
    await p.evaluate("document.querySelector('.ovfd-glimpse-more').click()");
    await p.evaluate(`window.__original=document.querySelector('[data-feed-id="f:live:live:4"] [data-ov-preview]');window.__original.scrollIntoView({block:'center'});`);
    const playing=`(() => {const v=window.__original.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&!!v&&!v.paused&&v.muted&&v.readyState>=2})()`;
    await h.eventually(async()=>assert.ok(await p.evaluate(playing),'live plays before search'));
    // Five rounds: the browser's observer lost a card that came back only half the time (12-29).
    for (let round=1;round<=5;round++) {
      await p.evaluate("window.__feed.search('no matching cards')");
      await h.eventually(async()=>assert.ok(await p.evaluate("!window.__original.isConnected && !window.__original.querySelector('.ovcp-media') && document.querySelector('.ovfd-results').textContent.includes('0 results')"),'search detaches the playing card and stops it'));
      await p.evaluate(`document.querySelector('[aria-label="Clear feed search"]').click()`);
      await h.eventually(async()=>assert.ok(await p.evaluate(`window.__original.isConnected && document.querySelector('[data-feed-id="f:live:live:4"] [data-ov-preview]')===window.__original`),'clear restores the same card'));
      await p.evaluate("window.scrollTo(0,document.documentElement.scrollHeight)");
      await h.eventually(async()=>assert.ok(await p.evaluate("window.__original.getBoundingClientRect().bottom<0 && !window.__original.querySelector('.ovcp-media')"),'scroll away stops the preview'));
      await p.evaluate("window.__original.scrollIntoView({block:'center'})");
      await h.eventually(async()=>assert.ok(await p.evaluate(playing),`restored card plays again after scrolling back (round ${round})`));
    }
   } finally {await p.close();await ctx.dispose();}
  }
  // restored-recording-requires-fresh-intent: a recording hovered (or held by touch) before a search detached it
  // gets no pointerleave; restored by clearing the search, it stays still until a fresh hover or hold.
  {
   const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width:390,height:700});
   activeKey='search-restore-intent'; await intercept(p,activeKey);
   try {
    await p.goto(`${base}/?restore=1&holds=1`,{maxMs:8000});
    await h.eventually(async()=>assert.ok(await p.evaluate("!!document.querySelector('.ovfd-glimpse-more')")));
    await p.evaluate("document.querySelector('.ovfd-glimpse-more').click()");
    await p.evaluate(`window.__rec=document.querySelector('[data-feed-id="f:live:video:5"] [data-ov-preview]');window.__rec.scrollIntoView({block:'center'});`);
    const recPlays=`(() => {const v=window.__rec.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&!!v&&!v.paused&&v.muted})()`;
    // The player's observer was made first, so it has seen the frame by the time a new one reports it.
    const settled=`(() => {window.__rec.scrollIntoView({block:'center'});return new Promise(r=>{const io=new IntersectionObserver(()=>{io.disconnect();requestAnimationFrame(()=>r(!window.__rec.querySelector('.ovcp-media')));});io.observe(window.__rec);});})()`;
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))");
    await h.eventually(async()=>assert.ok(await p.evaluate(recPlays),'hover plays the recording before search'));
    await p.evaluate("window.__feed.search('no matching cards')");
    await h.eventually(async()=>assert.ok(await p.evaluate("!window.__rec.isConnected && !document.querySelector('.ovcp-media')"),'search detaches and stops the hovered recording'));
    await p.evaluate("window.__feed.search('')");
    assert.ok(await p.evaluate("window.__rec.isConnected && document.querySelector('[data-feed-id=\"f:live:video:5\"] [data-ov-preview]')===window.__rec"),'clear restores the same recording');
    assert.equal(await p.evaluate(settled),true,'a restored recording does not resume the old hover');
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))");
    await h.eventually(async()=>assert.ok(await p.evaluate(recPlays),'a fresh hover plays the restored recording'));
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))");
    assert.equal(await p.evaluate(settled),true,'leaving stops it');
    // A touch hold still pending when the search detaches the card must not fire into the restored one.
    await p.evaluate("window.__hold(window.__rec);window.__feed.search('no matching cards');window.__feed.search('')");
    assert.ok(await p.evaluate("window.__rec.isConnected"),'restored after the hold began');
    await p.evaluate("window.__runHolds()");
    assert.equal(await p.evaluate(settled),true,'a pending hold from before the search does not play the restored recording');
    await p.evaluate("window.__hold(window.__rec)");
    assert.equal(await p.evaluate("window.__runHolds()"),1,'a fresh hold is pending');
    await h.eventually(async()=>assert.ok(await p.evaluate(recPlays),'a fresh touch hold plays the restored recording'));
   } finally {await p.close();await ctx.dispose();}
  }
  // pending-hover-restore: under Calm a recording hovered, then taken off the page by a search and put back before its
  // 250 ms were up, gets no pointerleave; the ask still pending must not start it. Before, the timer read only
  // isConnected when due, so the restored card showed its still with no hover. A hover that stays on the page, and a fresh
  // hover after the restore, start it; leaving, or a card that stays removed, start nothing.
  for(const width of [390,1280]){
   const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width,height:700});
   activeKey=`pending-hover-restore-${width}`; await intercept(p,activeKey);
   try {
    await p.goto(`${base}/?restore=1&holds=1&rests=1`,{maxMs:8000});
    await h.eventually(async()=>assert.ok(await p.evaluate("!!document.querySelector('.ovfd-glimpse-more') && !!document.getElementById('ov-card-preview-css').sheet")));
    await p.evaluate("document.querySelector('.ovfd-glimpse-more').click()");
    await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','reduced');window.dispatchEvent(new Event('ov:display'));window.__rec=document.querySelector('[data-feed-id="f:live:video:5"] [data-ov-preview]');window.__rec.scrollIntoView({block:'center'});`);
    const enter="window.__rec.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'})),window.__rests.size";
    const shows="(() => {const v=window.__rec.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&!!v&&v.paused})()";
    const none="document.querySelectorAll('.ovcp-media').length===0";
    // Connected: a hover that rests its 250 ms shows the still.
    assert.equal(await p.evaluate(enter),1,`${width}: a hover is pending`);
    await p.evaluate("window.__runRests()");
    assert.ok(await p.evaluate(shows),`${width}: a hover on a card that stays shows its still under Calm`);
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))");
    assert.ok(await p.evaluate(none),`${width}: leaving ends it`);
    // Leave before the 250 ms: nothing.
    assert.equal(await p.evaluate(enter),1,`${width}: a second hover is pending`);
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))");
    await p.evaluate("window.__runRests()");
    assert.ok(await p.evaluate(none),`${width}: a hover that left before its moment starts nothing`);
    // Removed and restored before the 250 ms, no fresh hover: nothing.
    assert.equal(await p.evaluate(enter),1,`${width}: a third hover is pending`);
    await p.evaluate("window.__feed.search('no matching cards')");
    await h.eventually(async()=>assert.ok(await p.evaluate("!window.__rec.isConnected"),'search detaches the hovered recording'));
    await p.evaluate("window.__feed.search('')");
    assert.ok(await p.evaluate("window.__rec.isConnected && document.querySelector('[data-feed-id=\"f:live:video:5\"] [data-ov-preview]')===window.__rec"),`${width}: clear restores the same recording`);
    await p.evaluate("window.__runRests()");
    assert.ok(await p.evaluate(none),`${width}: the hover pending before the search does not start the restored recording`);
    // A fresh hover after the restore starts it.
    assert.equal(await p.evaluate(enter),1,`${width}: a fresh hover is pending`);
    await p.evaluate("window.__runRests()");
    assert.ok(await p.evaluate(shows),`${width}: a fresh hover shows the restored recording's still`);
    await p.evaluate("window.__rec.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))");
    // Removed for good before the 250 ms: nothing, and nothing later.
    assert.equal(await p.evaluate(enter),1,`${width}: a last hover is pending`);
    await p.evaluate("window.__feed.search('no matching cards')");
    await h.eventually(async()=>assert.ok(await p.evaluate("!window.__rec.isConnected"),'search detaches it again'));
    await p.evaluate("window.__runRests()");
    assert.ok(await p.evaluate(none),`${width}: a card that stays removed starts nothing`);
    console.log(`feed-rich-cards pending-hover-restore ${width}: a hover pending when its card is removed and restored starts nothing; a fresh or staying hover does`);
   } finally {await p.close();await ctx.dispose();}
  }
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
      replies:q('f:chat:chat:12').querySelector('.ovfd-rich-reply').textContent, privateReply:!!q('f:wiki:wiki:24').querySelector('.ovfd-rich-reply'), explicit:!!q('f:live:video:25').querySelector('[data-ov-preview]'),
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
  // A follower reading Network's runs: three rows of profile pictures (never the fourth, followers-only one, never even
  // fetched) and a still for each grouped recording of unknown visibility; a run whose children say public still plays.
  for (const [width, theme] of [[390, 'light'], [1280, 'dark']]) {
   const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width,height:900}), asked=[];
   try {
    activeKey=`network-${width}`; p.on('Fetch.requestPaused',e=>asked.push(e.request.url)); await intercept(p,activeKey);
    await p.goto(`${base}/?network=1&theme=${theme}`,{maxMs:8000});
    await h.eventually(async()=>assert.equal(await p.evaluate("document.querySelectorAll('#feed [data-feed-id]').length"),3,'the three runs are drawn'));
    const shape=await p.evaluate(`(() => {const a=document.querySelector('[data-feed-id="f:network:avatar:200"]');return {rows:a.querySelectorAll('.ovfd-group-i').length,tiles:a.querySelectorAll('.ovfd-reel-i').length,width:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth};})()`);
    assert.equal(shape.tiles,0,`${width}: no grid of four profile pictures`); assert.equal(shape.rows,3,`${width}: the three rows a run showed before`);
    assert.ok(shape.width<=shape.viewport+1,`${width}: no sideways scroll`);
    const hover=(id,i)=>p.evaluate(`(() => {const t=document.querySelector('[data-feed-id="${id}"] .ovfd-reel-i:nth-child(${i}) .ovfd-reel-pic');t.scrollIntoView({block:'center'});return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(()=>{t.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));r();},300))));})()`);
    await hover('f:live:video:300',2);
    await h.eventually(async()=>assert.ok(await p.evaluate("(() => {const v=document.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&!!v&&v.src.endsWith('/said-public-1.mp4')&&!v.paused})()"),`${width}: a child that says public plays its preview`));
    await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:300"] .ovfd-reel-i:nth-child(2) .ovfd-reel-pic').dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))`);
    for (const i of [1, 2]) {
     await hover('f:live:video:200',i);
     assert.equal(await p.evaluate("document.querySelectorAll('[data-feed-id=\"f:live:video:200\"] [data-ov-preview], .ovcp-media').length"),0,`${width}: tile ${i} of unknown visibility stays a still`);
    }
    assert.ok(!asked.some(url=>/followers-only-3\.svg|run-public-\d\.mp4|followers-only-\d\.mp4/.test(url)),`${width}: the hidden picture and the unknown previews are never requested`);
   } finally {await p.close(); await ctx.dispose();}
  }
  console.log('feed-rich-cards network runs: three rows, no fourth picture, no preview of unknown visibility, 390 light and 1280 dark');
  const ctx=await browser.newContext();const p=await h.openPage(browser,ctx,{width:1280,height:900});activeKey='playback';bytes.set(activeKey,0);await intercept(p,activeKey);
  try{
   await p.goto(`${base}/?play=1&theme=dark`,{maxMs:8000});
   await h.eventually(async()=>assert.equal(await p.evaluate(`document.querySelectorAll('.ovcp-media').length`),1,'only one live preview selected'));
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovcp-media');return !!v&&!v.paused&&v.muted&&v.readyState>=2})()`),'real synthetic muted video playing'));
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').scrollIntoView({block:'center'});`);
   await p.evaluate(`document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));`);
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&v?.closest('[data-feed-id]')?.dataset.feedId==='f:live:video:5'&&!v.paused})()`),'hover claims one recording preview'));
   // A finger on a computer with a touch screen: holding the clip's picture plays it.
   await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
   const clip=await p.evaluate(`(() => {document.querySelector('[data-feed-id="f:live:video:5"] .ovfd-media').dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}));const m=document.querySelector('[data-feed-id="f:live:clip:6"] .ovfd-media');m.scrollIntoView({block:'center'});const r=m.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
   await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[clip]});
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&v?.closest('[data-feed-id]')?.dataset.feedId==='f:live:clip:6'})()`),'touch hold selects the clip'));
   await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await p.evaluate(`const group=document.querySelector('[data-feed-id="f:live:video:100"] .ovfd-reel-i:last-child .ovfd-reel-pic');group.scrollIntoView({block:'center'});group.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));`);
   await h.eventually(async()=>assert.ok(await p.evaluate(`(() => {const v=document.querySelector('.ovcp-media');return document.querySelectorAll('.ovcp-media').length===1&&v?.src.endsWith('/group-video-2.mp4')&&!v.paused})()`),'grouped recording uses its own supplied preview'));
   await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','reduced');window.dispatchEvent(new Event('ov:display'));`);
   await h.eventually(async()=>assert.equal(await p.evaluate(`document.querySelectorAll('.ovcp-media').length`),0,'Calm stops current preview'));
   await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','full');document.documentElement.setAttribute('data-ov-data','saver');window.dispatchEvent(new Event('ov:display'));`);
   assert.equal(await p.evaluate(`document.querySelectorAll('.ovcp-media').length`),0,'Saver stops previews');
   console.log('feed-rich-cards playback: actual muted media, one active, recording hover, clip hold, grouped recording hover, Calm and Saver stop');
  }finally{await p.close();await ctx.dispose();}
 }finally{if(browser)await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
