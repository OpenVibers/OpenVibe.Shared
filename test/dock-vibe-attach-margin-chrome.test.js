'use strict';
// Real Dock/Vibe CSS and the composer's two-row DOM shape (dock-vibe.js:284–286).
// No Vibe/Chat/Code scripts, file chooser, network service, or real actions.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const h=require('../browser-harness');
const { BUILTIN_THEMES }=require('../builtin-themes');
const css=['dock.css','dock-vibe.css'].map(f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8')).join('\n');
const buttons=`<button type="button" class="ovdk-attach" aria-label="Attach example">A</button><input hidden type="file"><button type="button" class="ovdk-attach ovdk-build" aria-label="Second example">B</button><button type="button" class="ovdk-mic">C</button><button type="button" class="ovdk-go">D</button>`;
const form=(id,extra)=>`<div id="${id}" class="ovdk-send ovdk-send--two"><textarea aria-label="Local example"></textarea><div class="ovdk-send-tools">${extra?'<button type="button" class="ovdk-mic">Add</button>':''}${buttons}</div></div>`;
(async()=>{
    if(!h.findChrome()){if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('Chrome required');console.log('dock-vibe-attach-margin: skipped (no Chrome)');return;}
    const browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    let cases=0;
    try{
        for(const width of [390,1280])for(const slug of ['paper','vibe'])for(const coarse of [false,true]){
            const theme=BUILTIN_THEMES.find(t=>t.slug===slug);assert.ok(theme);
            const vars=Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';');
            const html=`<!doctype html><html data-theme-mode="${theme.mode}" data-ov-motion="off" style="${vars}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline'"><style>body{margin:0}main{width:min(100%,400px)}${css}</style><main>${form('plain',false)}${form('preceding',true)}<div id="ordinary" class="ovdk-send"><button class="ovdk-attach">Ordinary</button><textarea></textarea></div></main><script>window.hit=[];document.querySelectorAll('button').forEach(b=>b.onclick=()=>hit.push(b.textContent))</script></html>`;
            const context=await browser.newContext(),page=await h.openPage(browser,context,{width,height:900,block:['http://*','https://*']});
            const label=`${width} ${slug} ${coarse?'touch':'mouse'}`;
            try{
                await page.send('Emulation.setTouchEmulationEnabled',{enabled:coarse,maxTouchPoints:1});
                await page.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'));
                assert.equal(await page.evaluate("matchMedia('(pointer: coarse)').matches"),coarse);
                const actual=await page.evaluate(`(()=>({rows:['plain','preceding'].map(id=>{const t=document.querySelector('#'+id+' .ovdk-send-tools'),r=t.getBoundingClientRect(),bs=[...t.querySelectorAll('button')];const edges=bs.map(b=>{const x=b.getBoundingClientRect(),hit=(px,py)=>{const e=document.elementFromPoint(px,py);return e===b||b.contains(e)};return {left:x.left,right:x.right,w:x.width,h:x.height,margin:getComputedStyle(b).marginLeft,hit:hit(x.left+1,x.top+x.height/2)&&hit(x.right-1,x.top+x.height/2)}});return {inset:edges[0].left-r.left,edges,gaps:edges.slice(1).map((b,i)=>b.left-edges[i].right),overflow:t.scrollWidth>t.clientWidth}}),ordinary:getComputedStyle(document.querySelector('#ordinary .ovdk-attach')).marginLeft,overflow:document.documentElement.scrollWidth>innerWidth}))()`);
                assert.deepEqual(actual.rows.map(r=>r.inset),[0,0],label+' Vibe tools start at the row edge');
                for(const row of actual.rows){assert.ok(row.gaps.every(x=>x>=0),label+' adjacent tools cannot overlap');assert.ok(row.edges.every(e=>e.w===(coarse?44:40)&&e.h===(coarse?44:40)&&e.hit),label+' each full tool target is reachable');assert.equal(row.overflow,false);}
                assert.equal(actual.ordinary,'-8px',label+' ordinary channel attach retains its own offset');assert.equal(actual.overflow,false);
                if(coarse){const point=await page.evaluate(`(()=>{const r=document.querySelector('#plain .ovdk-attach').getBoundingClientRect();return {x:r.left+1,y:r.y+r.height/2}})()`);await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
                else{await page.evaluate(`document.querySelector('#plain .ovdk-attach').focus()`);await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});}
                await h.eventually(async()=>assert.deepEqual(await page.evaluate('hit'),['A'],label+' inert tool activation'),{timeout:1000});cases++;
            }finally{await page.close();await context.dispose();}
        }
    }finally{await browser.close();}
    assert.equal(cases,8);console.log('dock-vibe-attach-margin: '+cases+' viewport/theme/pointer fixtures, both tool arrangements and ordinary control passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
