'use strict';
// Real Chromium; every page, bar, scroll position and focus change is local synthetic markup.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('appbar-page-clearance-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

function page(kind, theme) {
    const own = kind === 'own', innernear = kind === 'innernear', inner = kind === 'inner' || innernear, short = kind === 'short', near = kind === 'near' || innernear;
    const filler = short ? '80px' : kind === 'button' ? '840px' : near ? '0px' : '1600px';
    const last = kind === 'button' || near ? '<button id="end">Send the report</button>' : '<p id="end">Last lines of the page.</p>'
        + (kind === 'fold' ? '<div style="height:0;overflow:hidden"><p style="height:760px;margin:0">A folded part of the footer</p></div>' : '');
    return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phone page clearance</title><link rel="icon" href="data:,">
<link id="ovb-styles" rel="stylesheet" href="/shared/bottom.css"><link id="openvibe-appbar-styles" rel="stylesheet" href="/shared/appbar.css">
<style>
:root{--bg-secondary:${theme === 'dark' ? '#202634' : '#f1f4f8'};--text-primary:${theme === 'dark' ? '#e6edf7' : '#18212e'};--text-muted:${theme === 'dark' ? '#bcc7da' : '#47566b'}}
*{box-sizing:border-box} body{margin:0;background:var(--bg-secondary);color:var(--text-primary);font:15px system-ui;padding-bottom:0!important}
main{display:block;margin:0;padding:16px 16px ${own ? '72px' : '0px'};background:${theme === 'dark' ? '#141922' : '#fff'}}
${inner ? 'html,body{height:100%;overflow:hidden}main{height:100%;overflow-y:auto}' : ''}
${near && !inner ? 'body{min-height:100vh}' : ''}${innernear ? '.wrap{min-height:100%}' : ''}
.filler{height:${filler};background:color-mix(in srgb,var(--text-primary) 4%,transparent)}#end{margin:0;display:block;min-height:44px}
</style><script src="/shared/bottom.js"></script><script src="/shared/appbar.js"></script></head><body>
<main id="main">${innernear ? '<div class="wrap">' : ''}<a href="#end">Jump to the end</a><input id="text" aria-label="Type a note"><div class="filler"></div>${last}${innernear ? '</div>' : ''}</main>
<script>${near ? "{const f=document.querySelector('.filler'),e=document.querySelector('#end');f.style.height=Math.max(0,innerHeight-44-e.getBoundingClientRect().bottom)+'px';}" : ''}
OpenVibeAppBar.render({config:{appBar:[{label:'Experts',icon:'fa-house',href:'/'},{label:'Chat',icon:'fa-comment',href:'/chat'},{label:'Settings',icon:'fa-gear',href:'/settings'}]},links:[],navIcon:()=>'<span aria-hidden="true">●</span>',escapeAttr:String,escapeHtml:String,flatLinks:x=>x});
</script></body></html>`;
}
const server = http.createServer((req,res) => {
    const u = new URL(req.url,'http://fixture');
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT,m[1]))) { res.writeHead(200,{'Content-Type':m[2]==='js'?'application/javascript':'text/css'}); return res.end(fs.readFileSync(path.join(ROOT,m[1]))); }
    if (u.pathname === '/') { res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); return res.end(page(u.searchParams.get('kind'),u.searchParams.get('theme'))); }
    res.writeHead(404);res.end();
});
const state = `(() => {
    const de=document.documentElement, body=document.body, main=document.querySelector('main'), end=document.querySelector('#end'), bar=document.querySelector('.ovnav-appbar');
    const port=getComputedStyle(main).overflowY==='auto'?main:document.scrollingElement;
    const r=end.getBoundingClientRect(), b=bar.getBoundingClientRect(), vis=getComputedStyle(bar);
    return {bottom:r.bottom,barTop:b.top,barHeight:b.height,barVisible:vis.visibility==='visible'&&vis.display!=='none'&&b.height>0,
      clearance:getComputedStyle(de).getPropertyValue('--ovb-page-clearance').trim(),legacy:getComputedStyle(de).getPropertyValue('--ovnav-appbar-h').trim(),
      scrollPad:parseFloat(getComputedStyle(port).scrollPaddingBottom)||0,bodyPad:parseFloat(getComputedStyle(body).paddingBottom),mainPad:parseFloat(getComputedStyle(main).paddingBottom),
      overflow:de.scrollWidth>innerWidth,scrollTop:port.scrollTop,scrollHeight:port.scrollHeight,clientHeight:port.clientHeight};
})()`;
async function measure(p){return await p.evaluate(state)}
async function end(p) { await p.evaluate("document.scrollingElement.scrollTop=1e7;document.querySelector('main').scrollTop=1e7;true"); }
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-page-clearance-'));
    const browser=await h.launch({tmpDir});
    let count=0;
    try{
      for(const [width,height] of [[390,844],[360,640],[1280,800]]) for(const theme of ['light','dark']){
        const ctx=await browser.newContext();
        const p=await h.openPage(browser,ctx,{width,height});
        for(const kind of ['long','short','button','own','inner','near','innernear','fold']){
          await p.goto(`http://127.0.0.1:${server.address().port}/?kind=${kind}&theme=${theme}`,{maxMs:6000});
          await h.eventually(async()=>assert.ok(await p.evaluate("!!document.querySelector('.ovnav-appbar')")));
          await h.eventually(async()=>{
            await end(p);
            const v=await measure(p);
            const label=`${width}x${height} ${theme} ${kind}: ${JSON.stringify(v)}`;
            assert.ok(!v.overflow,label);
            if(width<=760){
                assert.ok(v.barVisible&&v.barHeight>=44,label);
                assert.ok(v.bottom<=v.barTop+1,label+' last element not hidden');
                assert.ok(v.bodyPad<=v.barHeight+2,label+' never more room than the bar takes: '+v.bodyPad);   // a folded part made it 870 px (2026-12-27)
                assert.ok(Math.abs(parseFloat(v.clearance)-v.barHeight)<=1,label+' measured variable');
                assert.ok(Math.abs(v.scrollPad-v.barHeight)<=1,label+' scroll padding');
                if(kind!=='short'){
                    const expected=kind==='own'?72-v.barHeight:0;
                    assert.ok(Math.abs(v.barTop-v.bottom-expected)<=2,label+' once, not twice');
                }
            }else{
                assert.ok(!v.barVisible,label);
                assert.equal(parseFloat(v.clearance)||0,0,label);
                assert.equal(v.bodyPad,0,label);
                assert.equal(v.mainPad,kind==='own'?72:0,label);
                assert.equal(v.scrollPad,0,label);
            }
          });
          // near: a border-box body of min-height 100vh whose last button ends 44 px above the bottom, under the bar
          // (innernear: the same in a scrolling main whose wrapper has min-height 100%). The min-height absorbs a padding
          // that only counts the slack below the button; the end must still scroll clear.
          if(width<=760&&(kind==='near'||kind==='innernear')){
            const v=await measure(p);
            assert.ok(v.scrollHeight>v.clientHeight,'near: the page scrolls to clear the bar: '+JSON.stringify(v));
            const pad=kind==='near'?v.bodyPad:v.mainPad;
            await p.evaluate("OpenVibeBottom.refresh();OpenVibeBottom.refresh();true");
            await p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
            await end(p);
            const w=await measure(p);
            assert.equal(kind==='near'?w.bodyPad:w.mainPad,pad,'near: measuring twice does not stack padding');
            assert.ok(w.bottom<=w.barTop+1,'near: still clear after measuring again');
            // The correction writes the padding a second time; hiding the bar still gives back the page's own padding.
            await p.evaluate("document.body.classList.add('ov-panel-open');true");
            await h.eventually(async()=>{const x=await measure(p);assert.equal(kind==='near'?x.bodyPad:x.mainPad,0,'near: own padding back: '+JSON.stringify(x));});
            await p.evaluate("document.body.classList.remove('ov-panel-open');true");
            await h.eventually(async()=>{await end(p);const x=await measure(p);assert.ok(x.bottom<=x.barTop+1,'near: reserve again after the panel');});
          }
          if(width<=760&&kind==='long'){
            const y=(await measure(p)).scrollTop;
            await p.evaluate("OpenVibeBottom.refresh();true");
            await p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
            assert.equal((await measure(p)).scrollTop,y,'measuring again does not pull the page up');
          }
          count++; console.log(`ok ${width}x${height} ${theme} ${kind}`);
        }
        if(width<=760){
          await p.goto(`http://127.0.0.1:${server.address().port}/?kind=long&theme=${theme}`,{maxMs:6000});
          await h.eventually(async()=>assert.ok((await measure(p)).barVisible));
          await p.evaluate("document.querySelector('a[href=\"#end\"]').click();true");
          await h.eventually(async()=>{const v=await measure(p);assert.ok(v.bottom<=v.barTop+1,'anchor visible');});
          await p.evaluate("document.querySelector('#text').focus();true");
          await h.eventually(async()=>{const v=await measure(p);assert.ok(!v.barVisible&&parseFloat(v.clearance)===0&&v.scrollPad===0,'typing removes room: '+JSON.stringify(v))});
          await p.evaluate("document.querySelector('#text').blur();true");
          await h.eventually(async()=>{const v=await measure(p);assert.ok(v.barVisible&&parseFloat(v.clearance)>0,'blur restores room')});
          await p.evaluate("document.body.classList.add('ov-panel-open');true");
          await h.eventually(async()=>{const v=await measure(p);assert.ok(!v.barVisible&&parseFloat(v.clearance)===0&&v.scrollPad===0,'panel removes room')});
          await p.evaluate("document.body.classList.remove('ov-panel-open');document.querySelector('.ovnav-appbar').style.height='82px';true");
          await h.eventually(async()=>{await end(p);const v=await measure(p);assert.equal(v.barHeight,82,JSON.stringify(v));assert.equal(parseFloat(v.clearance),82,JSON.stringify(v));assert.equal(v.scrollPad,82,JSON.stringify(v));assert.ok(Math.abs(v.bottom-v.barTop)<=2,'measured expanded bar clearance')});
          console.log('  measured height passed '+width+' '+theme);
          // Fullscreen uses a real top-layer element (no video network or playback).
          await p.evaluate(`(()=>{const v=document.createElement('video');v.id='fullscreen-test';v.style.cssText='position:fixed;top:4px;left:4px;width:120px;height:60px;z-index:99999';document.body.appendChild(v);v.addEventListener('click',()=>v.requestFullscreen().catch(()=>{}));return true})()`);
          await p.send('Input.dispatchMouseEvent',{type:'mousePressed',x:24,y:24,button:'left',clickCount:1});
          await p.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:24,y:24,button:'left',clickCount:1});
          await h.eventually(async()=>{const v=await measure(p);assert.equal(await p.evaluate("!!document.fullscreenElement"),true);assert.ok(!v.barVisible&&parseFloat(v.clearance)===0&&v.scrollPad===0,'fullscreen removes reserve')});
          console.log('  fullscreen entered '+width+' '+theme);
          await p.evaluate("(document.exitFullscreen().catch(()=>{}),true)");
          await h.eventually(async()=>{const v=await measure(p);assert.ok(v.barVisible&&parseFloat(v.clearance)===82,'fullscreen exit restores reserve')});
          await p.evaluate(`(()=>{const f=document.createElement('iframe');f.id='embed-test';f.src='/?kind=long&theme=${theme}';f.style.cssText='width:320px;height:300px';document.body.appendChild(f);return true})()`);
          await h.eventually(async()=>assert.equal(await p.evaluate("(()=>{const d=document.querySelector('#embed-test').contentDocument;return !!d?.querySelector('#end')&&!d.querySelector('.ovnav-appbar')&&parseFloat(getComputedStyle(d.documentElement).getPropertyValue('--ovb-page-clearance'))===0})()"),true,'embedded page has no bar reserve'));
        }
        await p.close(); await ctx.dispose();
      }
      assert.equal(count,48);
      console.log('appbar-page-clearance-chrome: 42 actual mounted page geometries, anchor, focus, panel, measured-height, fullscreen and embed visibility');
    }finally{await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
