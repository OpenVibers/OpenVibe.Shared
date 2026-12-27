'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path'), http=require('node:http');
const h=require('../browser-harness'), footer=require('../footer-server'), directory=require('../crawl-sites.json');
const root=path.resolve(__dirname,'..'), cfg={service:'report',brandName:'OpenVibe.Report',variant:'full',structuredData:false,links:[{heading:'On this site',items:[{name:'Own page',url:'/own'}]}]};
const sites=directory.sites.map(s=>({...s,tagline:s.description,icon:s.id}));
const frame={nav:sites,groups:directory.groups,footer:{blurb:'',discover:[{name:'New recordings',url:'https://openvibe.video/recordings',tagline:'Recordings to watch'},{name:'Community discussion',url:'https://openvibe.community/topics',tagline:'Talk about it'},{name:'Tools for your page',url:'https://openvibe.tools/',tagline:'Tools for this page'},{name:'Unknown',url:'https://example.invalid/unknown'}],popular:[],legal:{terms:'https://openvibe.report/terms',privacy:'https://openvibe.report/privacy',dmca:'https://openvibe.report/dmca'}}};
const online={total:25,members:4,guests:21,people:[{username:'fixture',name:'Fixture member',site:'Report'}],live:{channels:1,watching:3,first:[{name:'Fixture stream',url:'https://openvibe.live/@fixture'}]},counts:[{id:'people',label:'People today',value:105,series:[90,101,105],url:'https://openvibe.report/'},{id:'views',label:'Views this week',value:900,series:[500,880,900],url:'https://openvibe.report/'},{id:'joined',label:'Joined this week',series:[20,30,42],value:42,icon:'members',url:'https://openvibe.network/stats'},{id:'posts',label:'Threads and pastes today',series:[3,9],value:9,icon:'clipboard',url:'https://openvibe.community/'},{id:'money',label:'Money',value:99,url:'https://openvibe.report/money'}],today:{people:105,peak:30,peak_at:'2026-12-26T08:00:00Z'},views_7d:900,guests_list:[{label:'Guest 4821',site:'Report',doing:'reading stats',url:'https://openvibe.report/'}],guest_sites:[{name:'Report',n:12,url:'https://openvibe.report/',doing:'reading stats'},{name:'Live',n:9,url:'https://openvibe.live/',doing:'watching streams'}]};
const ssr=footer.buildHTML(cfg);
if (!process.env.OV_FOOTER_BASELINE) {
 // 12-27: the whole look and 55 drawings stood in the HTML of every page of every site (64 KB, 10 KB on the wire). A server prints the links only.
 const page=footer.ssr({service:'news',variant:'full'}), wire=require('node:zlib').brotliCompressSync(page).length;
 assert.ok(page.length<24*1024&&wire<3.5*1024,'the printed footer is its links: '+page.length+' bytes, '+wire+' on the wire');
 assert.ok(!/<style/.test(page)&&/^<link id="ovf-css" rel="stylesheet" href="\/shared\/footer\.css\?v=[0-9a-f]{12}"><footer /.test(page),'its look comes from the cache, asked for right before it');
 for(const site of sites) assert.ok(ssr.includes('href="'+site.url+'"'), 'SSR contains '+site.id);
 assert.equal((ssr.match(/>How OpenVibe works<\/a>/g)||[]).length,1,'legal once');
}
if(process.env.OV_SKIP_BROWSER==='1'||!h.findChrome()){if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('required Chrome missing');console.log('footer-network-chrome: skipped (no Chrome)');process.exit(0);}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://fixture');
 if(u.pathname.startsWith('/shared/')){const f=path.basename(u.pathname);if(/^[a-z0-9-]+\.(js|css|woff2)$/.test(f)&&fs.existsSync(path.join(root,f))){res.setHeader('Content-Type',f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'font/woff2');return res.end(fs.readFileSync(path.join(root,f)));}res.statusCode=404;return res.end();}
 if(u.pathname==='/late'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><footer id="ov-footer"></footer><script src="/shared/footer.js"></script><script>OpenVibeFooter.init({service:"report",variant:"full",pulse:false,shipped:false,structuredData:false})</script>');}
 const member=u.searchParams.get('member')==='yes'; const noData=u.searchParams.get('data')==='none';
 const theme=u.searchParams.get('theme');
 const strip=u.searchParams.get('strip')==='yes';
 const big=u.searchParams.get('big')==='yes';
 const bigData={...online,today:{...online.today,people:100000000},views_7d:12345678,counts:online.counts.map(c=>c.id==='joined'?{...c,value:99999999}:c.id==='posts'?{...c,value:1234567890}:c)};
 const pulseData=big?bigData:strip?{...online,live:{channels:0,watching:0,first:[]},counts:online.counts.filter(c=>c.id!=='posts')}:online;
 const shippedData={entries:[{service:'report',subject:'A deliberately long shipped title that must stay on one line while all the footer numbers remain visible on a narrow phone',deployed_at:'2026-12-26T08:00:00Z'}]};
 const args={...cfg,user:member?{username:'fixture',id:5}:null};
 res.setHeader('Content-Type','text/html');
 res.end('<!doctype html><html data-ov-motion="off" data-theme-mode="'+(theme==='paper'?'light':'dark')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/shared/shipped.css"><style>body{margin:0;background:'+(theme==='paper'?'#fafafa;color:#202020;--bg-secondary:#eee;--text-primary:#202020;--text-secondary:#343434;--text-muted:#505050':'#10131b;color:#eee;--bg-secondary:#171a22;--text-primary:#eee;--text-secondary:#bcc8de;--text-muted:#a7b0c2')+';font:16px system-ui}main{height:1100px}#bar{position:fixed;bottom:0;left:0;right:0;height:40px;background:#222;z-index:10}html{--ov-footer-clearance:40px}</style></head><body><main>Fixture</main>'+footer.ssr(args)+'<div id="bar" aria-hidden="true"></div><script>'+
 'window.OpenVibeFrame={get:()=>('+JSON.stringify(frame)+')};window.__asked=[];window.__shifts=[];new PerformanceObserver(list=>list.getEntries().forEach(e=>{if(!e.hadRecentInput)window.__shifts.push(e.value)})).observe({type:"layout-shift",buffered:true});window.fetch=(u)=>{const s=String(u);if(s.includes("/api/frame/online")){__asked.push("online");return new Promise(r=>window.__reply=()=>r({ok:'+(noData?'false':'true')+',json:async()=>('+JSON.stringify(pulseData)+')}));}if(s.includes("/api/frame/pulse")){__asked.push("pulse");return Promise.resolve({ok:false})}if(s.includes("/api/v1/changelog"))return new Promise(r=>window.__shipReply=()=>r({ok:true,json:async()=>('+JSON.stringify(shippedData)+')}));return Promise.resolve({ok:false})};'+(!strip?'window.OpenVibeShipped={scan(){document.querySelectorAll("[data-ov-shipped]").forEach(e=>{e.hidden=false;e.classList.add("ov-shipped-latest");e.textContent="Shipped: fixture"})}};':'')+'</script>'+(strip?'<script src="/shared/shipped.js"></script>':'')+''+
 '<script>window.__preFooter=('+glyphGeometry.toString()+')()</script><script src="/shared/ov-icons.js"></script><script src="/shared/ov-glyphs.js"></script><script src="/shared/navbar.js"></script><script src="/shared/ov-mark.js"></script><script src="/shared/footer.js"></script><script>OpenVibeFooter.init('+JSON.stringify(args)+')</script></body></html>');
});
// Check real ink as well as its SVG viewport. Temporarily open folded groups so a hidden
// rectangle cannot pass as a zero-size drawing. The badge previews are phone-only.
function glyphGeometry() {
 const footer=document.querySelector('#ov-footer'), folds=[...footer.querySelectorAll('details')].filter(d=>!d.open);
 folds.forEach(d=>d.open=true);
 try {
  let waiting=0; const failures=[], ids=new Set(), marks=[...footer.querySelectorAll('.ovf-glyph')];
  const fits=(r,b)=>r.width>0&&r.height>0&&r.left>=b.left-.05&&r.right<=b.right+.05&&r.top>=b.top-.05&&r.bottom<=b.bottom+.05&&Math.abs((r.left+r.right-b.left-b.right)/2)<=1&&Math.abs((r.top+r.bottom-b.top-b.bottom)/2)<=1;
  for(const el of marks){
   const box=el.getBoundingClientRect(); if (!box.width||!box.height)continue;
   if(el.hasAttribute('data-ovf-pending')){if(el.closest('[data-ovf-site]'))ids.add(el.dataset.icon);waiting++;if(Math.abs(box.width-18)>.05||Math.abs(box.height-18)>.05)failures.push(el.dataset.icon+': its place is '+box.width+'x'+box.height);continue;}
   const svg=el.querySelector('svg'),ink=svg?.querySelector('.ovi-glyph'),r=svg?.getBoundingClientRect(),g=ink?.getBoundingClientRect();
   if(el.closest('[data-ovf-site]'))ids.add(el.dataset.icon);
   if(Math.abs(box.width-18)>.05||Math.abs(box.height-18)>.05||!r||!g||!fits(r,box)||!fits(g,box))
    failures.push(el.dataset.icon+': box '+box.width+'x'+box.height+' svg '+(r?r.width+'x'+r.height:'missing')+' ink '+(g?JSON.stringify([g.left-box.left,g.top-box.top,g.width,g.height].map(v=>+v.toFixed(2))):'missing'));
  }
  const art=[...footer.querySelectorAll('[data-ovf-site]')].map(a=>a.querySelector('.ovi-glyph')?.innerHTML||'');
  const clipped=[...footer.querySelectorAll('[data-ovf-site]>span:last-child')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent);
  return {count:ids.size,failures,clipped,art,waiting};
 } finally {folds.forEach(d=>d.open=false);}
}
function measure(){const f=document.querySelector('#ov-footer'),r=f.getBoundingClientRect(),pulse=f.querySelector('[data-ovf-pulse]'),vis=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&(!e.closest('details:not([open])')||e===e.closest('details:not([open])').querySelector(':scope>summary'));return {height:r.height,pulse:pulse?.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth+1,links:[...f.querySelectorAll('[data-ovf-site]')].map(e=>e.getAttribute('data-ovf-site')),all:f.querySelectorAll('a[href]').length,guest:!!f.querySelector('[data-ovf-guest]:not([hidden])'),account:f.querySelectorAll('.ovf-account-links a').length,targets:[...f.querySelectorAll('a,summary,button')].filter(vis).filter(e=>e.tabIndex>=0).map(e=>({name:e.textContent.trim().slice(0,70),h:e.getBoundingClientRect().height,w:e.getBoundingClientRect().width})),stats:[...f.querySelectorAll('[data-ovf-stat]')].map(e=>e.dataset.ovfStat),shift:window.__shifts.reduce((a,b)=>a+b,0),asked:__asked.slice()};}
// The real shipped renderer receives a delayed long title alongside three supplied
// counts. Measure the rows and their content, not merely the footer's outer height.
function topGeometry(){
 const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
 const get=q=>document.querySelector(q), status=get('.ovf-status'), who=get('.ovf-who>summary'), dot=get('.ovf-who-dot'), name=get('.ovf-who-n'), numbers=get('.ovf-numbers'), shipped=get('.ovf-status>.ovf-shipped'), title=get('.ov-shipped-txt b'), icon=get('.ov-shipped-ic'), tc=getComputedStyle(title), ic=getComputedStyle(icon);
 return {status:rect(status),who:rect(who),gap:rect(name).left-rect(dot).right,numbers:rect(numbers),figures:[...numbers.querySelectorAll('.ovf-stat')].map(rect),ship:rect(shipped),title:rect(title),titleScroll:title.scrollWidth,titleClient:title.clientWidth,titleLine:parseFloat(tc.lineHeight),ellipsis:tc.textOverflow,nowrap:tc.whiteSpace,icon:rect(icon),radius:parseFloat(ic.borderRadius),overflow:document.documentElement.scrollWidth>innerWidth+1};
}
async function topStrip(browser){
 for(const width of [320,390,430,1280])for(const theme of ['paper','vibe']){
  const label='top strip '+width+' '+theme,page=await h.openPage(browser,await browser.newContext(),{width,height:900});
  if(width<768)await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await page.goto('http://127.0.0.1:'+server.address().port+'/?strip=yes&theme='+theme,{maxMs:8000});
  await wait(page,'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
  await page.evaluate('document.querySelector("#ov-footer").scrollIntoView()');
  await wait(page,'!!window.__reply && !!window.__shipReply');
  const before=await page.evaluate('('+measure.toString()+')()');
  // Reverse the independent arrival order in the dark fixture.
  const shippedReady='!!document.querySelector(".ovf-shipped .ov-shipped-ic")',pulseReady='!document.querySelector("[data-ovf-pulse]").classList.contains("is-waiting")';
  await page.evaluate('window.__shifts=[];'+(theme==='paper'?'window.__shipReply()':'window.__reply()'));
  await wait(page,theme==='paper'?shippedReady:pulseReady);
  const mid=await page.evaluate('('+measure.toString()+')()');
  await page.evaluate(theme==='paper'?'window.__reply()':'window.__shipReply()');
  await wait(page,theme==='paper'?pulseReady:shippedReady);
  await page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const after=await page.evaluate('('+measure.toString()+')()'),g=await page.evaluate('('+topGeometry.toString()+')()');
  assert.equal(g.figures.length,3,label+' three supplied numbers');
  assert.ok(g.figures.every((f,i)=>Math.abs(f.top-g.figures[0].top)<1&&f.width>=44&&f.height>=44&&(!i||g.figures[i-1].right<=f.left+1)),label+' figures in one row '+JSON.stringify(g.figures));
  assert.ok(g.gap>=6,label+' dot gap '+g.gap);
  assert.ok(Math.abs(g.icon.width-g.icon.height)<.5&&g.icon.width>=28&&g.radius>=g.icon.width/2,label+' round shipped mark '+JSON.stringify(g.icon)+' radius '+g.radius);
  assert.ok(g.title.height<=g.titleLine+1&&g.titleScroll>g.titleClient&&g.ellipsis==='ellipsis'&&g.nowrap==='nowrap',label+' title is one ellipsized line');
  if(width<=430) {
   assert.ok(g.who.width>=g.status.width-1&&g.who.bottom<=g.numbers.top+1,label+' presence owns the first row');
   assert.ok(g.ship.width>=g.status.width-1&&g.numbers.bottom<=g.ship.top+1,label+' shipped owns the last row '+JSON.stringify(g));
   await page.evaluate('document.querySelector(".ovf-who").open=true');
   const opened=await page.evaluate('('+topGeometry.toString()+')()');
   assert.ok(opened.numbers.bottom<=opened.ship.top+1,label+' expanded presence does not overlap shipped '+JSON.stringify(opened));
  } else assert.ok(Math.abs(g.numbers.top-g.who.top)<1&&g.who.right<=g.ship.left+1&&g.ship.right<=g.numbers.left+1,label+' desktop stays in one strip');
  assert.equal(g.overflow,false,label+' no horizontal scroll');
  assert.ok(Math.abs(before.height-mid.height)<=1&&Math.abs(before.height-after.height)<=1&&after.shift<=.02,label+' delayed loads reserve height '+before.height+' -> '+mid.height+' -> '+after.height+' CLS '+after.shift);
  console.log(label,JSON.stringify({before:before.height,mid:mid.height,after:after.height,shift:after.shift,icon:g.icon.width,rows:g.figures.map(f=>f.top)}));await page.close();
 }
}
// 12-27 review: eight-figure counts read "100000k" in a quarter-width phone cell, so the number ran over its cell, the
// graph beside it had no width left and the label overlapped the next count. Each part stays inside its own link.
function statGeometry(){
 const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
 return [...document.querySelectorAll('.ovf-numbers .ovf-stat')].map(a=>{const b=a.querySelector('b'),label=a.querySelector('span'),svg=a.querySelector('svg');return {id:a.dataset.ovfStat,text:b.textContent,a:rect(a),b:rect(b),label:rect(label),svg:rect(svg),bFull:b.scrollWidth<=b.clientWidth+1};});
}
async function bigCounts(browser){
 const inside=(p,c)=>c.left>=p.left-.5&&c.right<=p.right+.5&&c.top>=p.top-.5&&c.bottom<=p.bottom+.5;
 for(const width of [320,390])for(const theme of ['paper','vibe']){
  const label='big counts '+width+' '+theme,page=await h.openPage(browser,await browser.newContext(),{width,height:900});
  await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await page.goto('http://127.0.0.1:'+server.address().port+'/?big=yes&theme='+theme,{maxMs:8000});
  await wait(page,'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
  await page.evaluate('document.querySelector("#ov-footer").scrollIntoView()');
  await wait(page,'!!window.__reply');await page.evaluate('window.__reply()');
  await wait(page,'!document.querySelector("[data-ovf-pulse]").classList.contains("is-waiting")');
  await page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const s=await page.evaluate('('+statGeometry.toString()+')()'),g=JSON.stringify(s);
  assert.deepEqual(s.map(x=>x.id+' '+x.text),['people 100m','joined 100m','views 12m','posts 1.2b'],label+' compact large counts');
  assert.ok(s.every(x=>Math.abs(x.a.top-s[0].a.top)<1),label+' four counts in one row '+g);
  for(const [i,x] of s.entries()){
   assert.ok(inside(x.a,x.b)&&x.bFull,label+' '+x.id+' number whole and inside its link '+g);
   assert.ok(inside(x.a,x.label),label+' '+x.id+' label inside its link '+g);
   assert.ok(x.svg.width>=16&&inside(x.a,x.svg),label+' '+x.id+' graph keeps a width '+g);
   if(i)assert.ok(s[i-1].a.right<=x.a.left+.5,label+' '+x.id+' does not overlap its neighbour '+g);
  }
  // Whatever a number says, the cell cuts it rather than spilling it: a figure wider than any compact count.
  await page.evaluate('document.querySelectorAll(".ovf-numbers .ovf-stat b").forEach(b=>b.textContent="1,234,567,890");new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const w=await page.evaluate('('+statGeometry.toString()+')()'),wg=JSON.stringify(w);
  for(const [i,x] of w.entries()){
   assert.ok(inside(x.a,x.b)&&inside(x.a,x.label),label+' '+x.id+' a wide number stays in its link '+wg);
   assert.ok(x.svg.width>=16&&inside(x.a,x.svg),label+' '+x.id+' a wide number leaves its graph '+wg);
   if(i)assert.ok(w[i-1].a.right<=x.a.left+.5,label+' '+x.id+' a wide number does not overlap its neighbour '+wg);
  }
  assert.equal(await page.evaluate('document.documentElement.scrollWidth>innerWidth+1'),false,label+' no horizontal scroll');
  await page.close();
 }
}
const wait=(page,expr)=>h.eventually(async()=>assert.ok(await page.evaluate(expr),expr),{timeout:12000,every:50});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-fnet-'));const browser=await h.launch({tmpDir,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
try{await bigCounts(browser);await topStrip(browser);for(const width of (process.env.OV_FOOTER_BASELINE?[1280]:(process.env.OV_FOOTER_WIDTHS?process.env.OV_FOOTER_WIDTHS.split(',').map(Number):[320,390,768,1280,1900])))for(const theme of ['paper','vibe'])for(const member of [false,true])for(const noData of (process.env.OV_FOOTER_BASELINE?[false]:[false,true])){
 const page=await h.openPage(browser,await browser.newContext(),{width,height:900});if(width<=768)await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await page.goto('http://127.0.0.1:'+server.address().port+'/?theme='+theme+'&member='+(member?'yes':'no')+'&data='+(noData?'none':'yes'),{maxMs:8000});await wait(page,'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
 await page.evaluate('document.querySelector("#ov-footer").scrollIntoView();');await wait(page,'!!window.__reply');
 const label=width+' '+theme+' '+(member?'member':'guest')+(noData?' no-data':'');const before=await page.evaluate('('+measure.toString()+')()');await page.evaluate('window.__shifts=[];window.__reply()');
 await wait(page,'!document.querySelector("[data-ovf-pulse]").classList.contains("is-waiting")');await page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const after=await page.evaluate('('+measure.toString()+')()');if(process.env.OV_FOOTER_LAYOUT_DEBUG)console.log(label,JSON.stringify({before,after}));
 if(process.env.OV_FOOTER_BASELINE){console.log(label,JSON.stringify({before:before.height,after:after.height,links:after.all,shift:after.shift}));await page.close();throw Error('baseline has no site directory');}
 assert.equal(before.overflow,false,label+' before data');assert.equal(after.overflow,false,label+' after data');if(!noData)assert.ok(await page.evaluate(`(()=>{const a=document.querySelector('.ovf-who>summary').getBoundingClientRect(),b=document.querySelector('.ovf-live-note').getBoundingClientRect();return a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1})()`),label+' separate status and live targets');assert.equal(new Set(after.links).size,sites.length,label+' each site once');assert.equal(after.links.length,sites.length,label+' no duplicate site links');assert.equal(after.account,0,label+' no old account row');assert.equal(after.guest,!member,label+' guest CTA');assert.ok(await page.evaluate(`document.querySelector('[data-ovf-site=report][aria-current=true]')!==null`),label+' current site marked');if(noData)assert.equal(after.stats.length,0,label+' no invented numbers');else assert.ok(after.stats.includes('people')&&after.stats.includes('joined')&&after.stats.includes('views')&&after.stats.includes('posts')&&!after.stats.includes('money'),label+' four known stats only');
 const scripts=await page.evaluate('Boolean(window.OpenVibeIcons && window.OVGlyphs && window.OpenVibeNavbar)');assert.ok(scripts,label+' real icon, glyph and navbar scripts ran');
 const pre=await page.evaluate('window.__preFooter'),post=await page.evaluate('('+glyphGeometry.toString()+')()');
 for(const [phase,m] of [['hydrated',post],['first paint',pre]]){assert.equal(m.count,sites.length,label+' '+phase+' measured every site');assert.deepEqual(m.failures.slice(0,4),[],label+' '+phase+' every drawing fits and is centred');if(width===1280)assert.deepEqual(m.clipped,[],label+' '+phase+' every full site name fits');}
 const canonical=await page.evaluate(`[...document.querySelectorAll('[data-ovf-site]')].map(a=>{const t=document.createElement('template');t.innerHTML=OpenVibeIcons.svg(a.dataset.ovfSite);return t.content.querySelector('.ovi-glyph').innerHTML})`);assert.ok(pre.waiting>=sites.length&&post.waiting===0,label+' the places wait for their marks, and none is left waiting: '+pre.waiting+' '+post.waiting);assert.deepEqual(post.art,canonical,label+' exact menu art after scripts');
 assert.ok(await page.evaluate(`(()=>{const links=[...document.querySelectorAll('[data-ovf-site]')],marks=links.map(a=>a.querySelector('.ovf-glyph'));return marks.every((m,i)=>m.dataset.icon===links[i].dataset.ovfSite&&OpenVibeIcons.resolve(m.dataset.icon)!=='ov')&&new Set(marks.map(m=>getComputedStyle(m).color)).size>20})()`),label+' site keys and distinct colours');

 if(width>=1200){assert.ok(await page.evaluate(`(()=>{const css=q=>getComputedStyle(document.querySelector(q)),g=css('.ovf-grid'),a=css('[data-ovf-site]'),head=css('.ovf-site-group h2');return g.rowGap==='24px'&&g.columnGap==='28px'&&a.columnGap==='8px'&&a.fontSize==='13.5px'&&head.fontSize==='12px'&&css('[data-ovf-site][aria-current]').backgroundColor==='rgba(0, 0, 0, 0)'})()`),label+' desktop spacing and unplated current place');}
 assert.equal(await page.evaluate("document.querySelector('.ovf-tagline').textContent.trim()"),'Open source and community run',label+' short end line');
 if(width<=560)assert.ok(await page.evaluate(`(()=>{const groups=[...document.querySelectorAll('.ovf-site-group')],rows=[...document.querySelectorAll('.ovf-related a')];return groups.every(g=>[...g.querySelectorAll('summary .ovf-glyph')].map(x=>x.dataset.icon).join() === [...g.querySelectorAll('[data-ovf-site]')].slice(0,4).map(a=>a.dataset.ovfSite).join())&&rows.length===3&&rows.every((r,i)=>r.querySelector('.ovf-glyph')&&r.querySelector('b')&&r.querySelector('small')&&r.offsetHeight>=44&&(!i||rows[i-1].getBoundingClientRect().bottom<=r.getBoundingClientRect().top+1))})()`),label+' four preview glyphs and three reason rows');
 if(!noData){assert.equal(await page.evaluate("document.querySelectorAll('.ovf-stat svg polyline').length"),4,label+' actual four supplied histories');if(width>=1100||width<=560)assert.ok(await page.evaluate("new Set([...document.querySelectorAll('.ovf-stat b')].map(e=>e.getBoundingClientRect().top)).size===1"),label+' four figures share a baseline');}
 else assert.ok(await page.evaluate("(()=>{const e=document.querySelector('.ovf-shipped'),s=getComputedStyle(e);return e.offsetHeight>0&&s.borderTopWidth==='0px'&&s.boxShadow==='none'&&s.backgroundColor==='rgba(0, 0, 0, 0)'})()"),label+' shipped note visible and frameless');
 assert.ok(after.shift<=.02,label+' CLS '+after.shift);assert.ok(Math.abs(before.height-after.height)<=1,label+' held height '+before.height+' -> '+after.height);
 if(width===1280)assert.ok(after.height<520,label+' folded desktop height '+after.height);
 if(width<=768)assert.ok(after.targets.every(t=>t.w>=44&&t.h>=44),label+' touch targets '+JSON.stringify(after.targets.filter(t=>t.w<44||t.h<44)));
 if(!noData){await page.evaluate('document.querySelector(".ovf-who>summary").focus()');assert.ok(await page.evaluate('document.activeElement===document.querySelector(".ovf-who>summary")'),label+' keyboard focus');await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await wait(page,'document.querySelector(".ovf-who").open');assert.equal(await page.evaluate('document.documentElement.scrollWidth>innerWidth+1'),false,label+' open no overflow');assert.ok(await page.evaluate(`(()=>{const d=document.querySelector('.ovf-who');const copy=[d.textContent,...[...d.querySelectorAll('[title],[aria-label],[data-ov-tip],[data-ov-tip-sub]')].flatMap(e=>['title','aria-label','data-ov-tip','data-ov-tip-sub'].map(k=>e.getAttribute(k)||''))].join(' ');return /21 anons/i.test(copy)&&/Anons by site/.test(copy)&&/Anon 4821/.test(copy)&&!/\\bguests?\\b/i.test(copy)})()`),label+' visible and accessible anon copy');if(width<=768){const expanded=await page.evaluate('('+measure.toString()+')()');assert.ok(expanded.targets.every(t=>t.w>=44&&t.h>=44),label+' open touch targets '+JSON.stringify(expanded.targets.filter(t=>t.w<44||t.h<44)));}}
 if(width<=768){await page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)');await page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');assert.ok(await page.evaluate('Math.max(...[...document.querySelectorAll("#ov-footer a")].filter(a=>!a.closest("details:not([open])")&&a.getClientRects().length).map(a=>a.getBoundingClientRect().bottom))<=innerHeight-40+1'),label+' bottom bar clearance');}
 console.log(label,JSON.stringify({before:before.height,after:after.height,links:after.all,shift:after.shift}));await page.close();
}
 const late=await h.openPage(browser,await browser.newContext(),{width:1280,height:900});
 await late.goto('http://127.0.0.1:'+server.address().port+'/late',{maxMs:8000});
 await wait(late,'document.querySelector("#ovf-css")?.sheet && document.querySelector("[data-ovf-site=community] .ovf-glyph[data-ovf-pending]")');
 await late.evaluate("window.keptLink=document.querySelector('[data-ovf-site=community]');keptLink.focus();new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/shared/ov-icons.js';s.onload=resolve;s.onerror=reject;document.head.append(s)})");
 await wait(late,'!document.querySelector(".ovf-glyph[data-ovf-pending]") && document.querySelector(".ovf-glyph svg")');
 const fresh=await late.evaluate('('+glyphGeometry.toString()+')()');assert.equal(fresh.count,sites.length);assert.deepEqual(fresh.failures,[]);assert.deepEqual(fresh.clipped,[]);assert.ok(await late.evaluate('document.activeElement===keptLink && keptLink.isConnected'),'loading the icons late keeps the focused link');
 console.log('client-only: late icons paint every place without replacing the focused link');
 // A page that puts a printed footer in after the icons have loaded (a page change without a reload) gets its marks too.
 await late.evaluate('document.querySelector("#ov-footer").remove();document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(footer.ssr({...cfg,structuredData:false}))+')');
 await wait(late,'document.querySelectorAll("#ov-footer [data-ovf-site] .ovf-glyph svg").length==='+sites.length+' && !document.querySelector("#ov-footer [data-ovf-pending]")');
 await late.close();
}finally{await browser.close();fs.rmSync(tmpDir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
