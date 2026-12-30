'use strict';
// Row palettes are an all-or-nothing opt-in, tested in actual Chromium without a live site.
const assert = require('node:assert/strict');
const http = require('node:http');
const h = require('../browser-harness');
const kit = require('../kit');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('small-actions-row-chrome: skipped (no Chrome)'); process.exit(0); }
const css = ['theme-loader.css','ov-small-actions.css','kit.css','ov-save.css','ov-views.css','ov-user.css','user-card.css'];
const icon = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor"/></svg>';
const pair = { paper: '#223344', ink: '#edf4fb', line: '#596b7d' };
const vars = (values) => Object.entries(values).map(([k,v])=>`--ov-row-${k}:${v}`).join(';');
const cases = [ ['none',{}], ['line',{line:pair.line}], ['paper',{paper:pair.paper}], ['ink',{ink:pair.ink}], ['pair',{paper:pair.paper,ink:pair.ink}], ['reverse',{ink:pair.ink,paper:pair.paper,line:pair.line}], ['light',{paper:'#f5f5ff',ink:'#28293a'}], ['borderline',{paper:'#ffffff',ink:'#767676'}] ];
const markup = () => `<button class="ov-save" data-control="save">${icon}Save</button>${kit.share({title:'Fixture',small:true}).replace('<button ','<button data-control="share" ')}<span class="ov-view-count" role="button" tabindex="0" data-control="views">${icon}12</span><span class="ovu-more"><button data-ov-small-action="follow" data-control="follow">Follow</button></span><span class="openvibe-usercard-actions"><button data-act="follow" data-control="legacy">Follow</button></span>`;
const page = mode => { const theme = BUILTIN_THEMES.find(x => x.slug === (mode==='dark'?'vibe':'paper'));
return `<!doctype html><html data-theme-mode="${mode}" data-ov-motion="off" style="color-scheme:${mode};${Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';')}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">${css.map(x=>`<link rel="stylesheet" href="/${x}">`).join('')}<style>body{margin:8px;font:14px system-ui}.case{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0}.case>div{display:flex;flex-wrap:wrap;gap:5px}.case button{white-space:nowrap}.unrelated{--bg-card:#123456;--text-primary:#345678}</style></head><body><div class="unrelated">${cases.map(([id,v])=>`<section class="case" id="${id}" style="${vars(v)}"><div>${markup()}</div></section>`).join('')}</div></body></html>`; };
const server = http.createServer((req,res)=>{if(serveCss(req,res))return;const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(page(u.searchParams.get('mode')));}else{res.writeHead(404);res.end();}});
const collect = `(() => { const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const rgb=v=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3)}; const lum=a=>a.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0); const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);return Object.fromEntries([...document.querySelectorAll('.case')].map(row=>[row.id,[...row.querySelectorAll('[data-control]')].map(b=>{const s=getComputedStyle(b), bg=rgb(s.backgroundColor),ink=rgb(s.color),border=rgb(s.borderTopColor), r=b.getBoundingClientRect();return {kind:b.dataset.control,raw:[s.backgroundColor,s.color,s.borderTopColor],bg,ink,border,contrast:ratio(bg,ink),width:r.width,height:r.height,outline:parseFloat(s.outlineWidth),outlineColor:rgb(s.outlineColor),outlineContrast:ratio(bg,rgb(s.outlineColor)),focus:s.boxShadow};})]));})()`;
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const mix = (paper,ink) => paper.map((v,i)=>Math.round(.76*v+.24*ink[i]));
const close = (a,b,msg)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=1),msg+': '+JSON.stringify({a,b}));
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+server.address().port;let browser;try{
 browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 for(const width of [390,1280])for(const mode of ['light','dark']){const c=await browser.newContext();const p=await h.openPage(browser,c,{width,height:1000});try{
  await p.goto(base+'/?mode='+mode,{quietMs:80,maxMs:5000});let normal=await p.evaluate(collect);const label=width+'/'+mode;
  assert.equal(normal.none.length,5);
  for(const id of ['line','paper','ink']) normal[id].forEach((r,i)=>assert.deepEqual([r.bg,r.ink,r.border],[normal.none[i].bg,normal.none[i].ink,normal.none[i].border],label+' lone '+id+' ignored'));
  const ink=normal.none[0].ink;
  // The Canvas ground differs by platform. Query it inside the button's forced colour scheme.
  const actualPaper=await p.evaluate(`(() => {const b=document.querySelector('#none [data-control]'),t=document.createElement('span');t.style.backgroundColor='Canvas';b.appendChild(t);const v=getComputedStyle(t).backgroundColor;t.remove();return v.match(/[0-9]+/g).slice(0,3).map(Number)})()`);
  normal.none.forEach(r=>close(r.border,mix(actualPaper,ink),label+' quiet default line 24%'));
  for(const [id,v] of cases.filter(([,v])=>v.paper&&v.ink)) normal[id].forEach(r=>{close(r.bg,rgb(v.paper),label+' '+id+' paper');close(r.ink,rgb(v.ink),label+' '+id+' ink');close(r.border,v.line?rgb(v.line):mix(rgb(v.paper),rgb(v.ink)),label+' '+id+' line');});
  const verify=(rows,state)=>{for(const [id,rs] of Object.entries(rows))for(const r of rs){assert.ok(r.contrast>=4.5,label+' '+state+' '+id+'/'+r.kind+' contrast '+r.contrast+' '+JSON.stringify(r.raw));if(width===390)assert.ok(r.width>=43.9&&r.height>=43.9,label+' '+r.kind+' touch');}};
  verify(normal,'normal');await p.send('DOM.enable');await p.send('CSS.enable');const {root}=await p.send('DOM.getDocument');const {nodeIds}=await p.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'[data-control]'});
  for(const state of [['hover'],['hover','active'],['focus','focus-visible']]){for(const nodeId of nodeIds)await p.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:state});const rows=await p.evaluate(collect);verify(rows,state.join('/'));if(state.includes('focus-visible'))for(const rs of Object.values(rows))for(const r of rs)assert.ok(r.outline>=2&&r.outlineContrast>=3&&r.focus!=='none',label+' strong focus '+r.kind);}
  await p.evaluate(`document.querySelectorAll('[data-control]').forEach(b=>b.setAttribute('aria-pressed','true'))`);let selected=await p.evaluate(collect);verify(selected,'pressed focus');for(const [id,v] of cases.filter(([,v])=>v.paper&&v.ink))selected[id].forEach(r=>{close(r.bg,rgb(v.ink),label+' inverse paper');close(r.ink,rgb(v.paper),label+' inverse ink');});
  await p.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});const forced=await p.evaluate(collect);verify(forced,'forced colors');for(const rs of Object.values(forced))for(const r of rs)assert.ok(r.outline>=2&&r.outlineContrast>=3,label+' forced focus');
  await p.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'none'}]});
  for(const nodeId of nodeIds)await p.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
  await p.evaluate(`document.querySelectorAll('[data-control]').forEach(b=>b.removeAttribute('aria-pressed'));document.getElementById('pair').style.removeProperty('--ov-row-ink')`);
  const after=await p.evaluate(collect);after.pair.forEach((r,i)=>assert.deepEqual([r.bg,r.ink,r.border],[after.none[i].bg,after.none[i].ink,after.none[i].border],label+' removing one restores the pair'));
  console.log(label+' row pair, individual/line-only, inverse, contrast, focus and forced colors; minimum normal contrast '+Math.min(...Object.values(normal).flat().map(r=>r.contrast)).toFixed(2));
 }finally{await p.close();await c.dispose();}}
 }finally{if(browser)await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
