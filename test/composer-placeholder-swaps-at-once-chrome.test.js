'use strict';
// Only a local empty draft field: no account, send, upload, or remote service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('Chrome required');
    console.log('composer-placeholder-swaps-at-once-chrome: skipped (no Chrome)');
    process.exit(0);
}
const root = path.join(__dirname,'..');
const css = ['kit.css','ov-composer.css'].map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n');
const source = fs.readFileSync(path.join(root,'ov-composer.js'),'utf8');
const page = (theme, mode) => '<!doctype html><html data-theme="'+theme+'" data-ov-motion="'+mode+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body style="margin:0;padding:16px"><form class="ovt-composer" data-ovc data-ovc-no-files data-ovc-examples=\'[&quot;First idea&quot;,&quot;Next idea&quot;,&quot;Third idea&quot;]\'><textarea data-ovt-text placeholder="First idea" aria-label="Draft"></textarea><div data-ovt-note></div></form><button id="outside" type="button">Outside</button></body></html>';
const spot = p=>p.evaluate(`(() => { const t=document.querySelector('textarea'), s=getComputedStyle(t,'::placeholder'); return { text:t.placeholder, opacity:Number(s.opacity), animation:s.animationName, value:t.value, classes:t.classList.contains('ovc-ph-swap')||t.classList.contains('ovc-ph-in'), overflow:document.documentElement.scrollWidth-innerWidth }; })()`);
(async()=>{
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-examples-'));
    const browser=await h.launch({tmpDir,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
    let n=0;
    try{
        for(const width of [390,1280]) for(const theme of ['paper','vibe']) for(const mode of ['full','reduced','off']){
            const p=await h.openPage(browser,await browser.newContext(),{width,height:800,block:['http://*','https://*']});
            await p.goto('data:text/html;charset=utf-8,'+encodeURIComponent(page(theme,mode)),{maxMs:5000});
            // Use the real enhance entry point, but capture its example interval to sample the very same task deterministically.
            await p.evaluate(`window.fetch=()=>Promise.reject(new Error('offline fixture'));window.__turn=null;const nativeInterval=window.setInterval;window.setInterval=(fn,ms,...args)=>{if(ms===4200||ms===8000){window.__turn={fn,ms};return 987654;}return nativeInterval(fn,ms,...args)};`);
            await p.evaluate(source);
            await h.eventually(async()=>assert.ok(await p.evaluate('!!document.querySelector("form").__ovc && !!window.__turn')),2000);
            const first=await spot(p);
            assert.equal(first.text,'First idea');
            assert.equal(await p.evaluate('window.__turn.ms'),mode==='reduced'?8000:4200);
            await p.evaluate('window.__turn.fn()');
            const now=await spot(p);
            assert.deepEqual([now.text,now.opacity,now.animation,now.classes],[mode==='off'?'First idea':'Next idea',first.opacity,'none',false],width+' '+theme+' '+mode+': same-task swap');
            assert.ok(now.overflow<=0);
            // Sample across the old blank interval and its rise; no delayed change or fading remains.
            const frames=await p.evaluate(`(async()=>{const t=document.querySelector('textarea'), seen=[];for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,40));seen.push([t.placeholder,Number(getComputedStyle(t,'::placeholder').opacity),getComputedStyle(t,'::placeholder').animationName]);}return seen})()`);
            assert.ok(frames.every(x=>x[0]===now.text&&x[1]===first.opacity&&x[2]==='none'),JSON.stringify(frames));
            // Keyboard focus and typing protect a draft; no submission.
            await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
            await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
            assert.equal(await p.evaluate('document.activeElement.tagName'),'TEXTAREA');
            await p.evaluate('window.__turn.fn()');assert.equal((await spot(p)).text,now.text,'focused');
            await p.send('Input.insertText',{text:'Local draft'});
            await p.evaluate("document.querySelector('#outside').focus();window.__turn.fn()");assert.equal((await spot(p)).value,'Local draft');
            assert.equal((await spot(p)).text,now.text,'nonempty blur');
            // A separately owned suggestion line is not changed; leaving Off resumes on next turn.
            await p.evaluate("const t=document.querySelector('textarea');t.value='';t.setAttribute('data-ovt-on','');window.__turn.fn()");
            assert.equal((await spot(p)).text,now.text);
            await p.evaluate("document.querySelector('textarea').removeAttribute('data-ovt-on');document.documentElement.dataset.ovMotion='full';window.__turn.fn()");
            const next=mode==='off'?'Next idea':'Third idea';assert.equal((await spot(p)).text,next);
            const xy=await p.evaluate("(()=>{const r=document.querySelector('textarea').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");
            await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
            await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[xy]});
            await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
            await h.eventually(async()=>assert.equal(await p.evaluate('document.activeElement.tagName'),'TEXTAREA'),2000);
            await p.evaluate('window.__turn.fn()');assert.equal((await spot(p)).text,next,'touch focus');
            await p.close();n++;
        }
        console.log('composer-placeholder-swaps-at-once-chrome: '+n+'/12 cells passed');
    }finally{await browser.close();fs.rmSync(tmpDir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
