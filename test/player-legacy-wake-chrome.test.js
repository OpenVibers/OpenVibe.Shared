'use strict';
// A legacy host's ordinary display wake signal must not disappear in a future Shared release.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('player-legacy-wake-chrome: skipped (no Chrome)'); process.exit(0);
}
const root = path.join(__dirname,'..');
const player = fs.readFileSync(path.join(root,'player.js'),'utf8').replace(/<\/script/gi,'<\\/script');
const css = fs.readFileSync(path.join(root,'player.css'),'utf8');
const fixture = `
const v = document.querySelector('video');
let playing = true;
window.pauses = 0;
Object.defineProperties(v,{paused:{get:()=>!playing},ended:{get:()=>false},duration:{get:()=>100}});
v.play=()=>{playing=true;v.dispatchEvent(new Event('playing'));return Promise.resolve();};
v.pause=()=>{window.pauses++;playing=false;v.dispatchEvent(new Event('pause'));};
window.api=OpenVibePlayer.enhance(v,{inPlace:true,live:true,mount:document.querySelector('#mount'),idleMs:900});
window.idle=()=>api.root.classList.contains('is-idle');
window.nudge=()=>{const ev=new Event('pointermove');api.root.dispatchEvent(ev);return {plain:ev.constructor===Event,trusted:ev.isTrusted,hasX:'clientX'in ev,idle:idle(),pauses};};
window.hostPresses=0;
document.querySelector('#taps').addEventListener('pointerdown',e=>{e.stopPropagation();window.hostPresses++;nudge();});
v.dispatchEvent(new Event('playing'));
`;
(async()=>{
    const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-legacy-wake-'));
    const browser=await h.launch({tmpDir,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try{
        for(const width of [390,1280])for(const theme of ['light','dark']){
            const p=await h.openPage(browser,await browser.newContext(),{width,height:800});
            try{
                const html=`<!doctype html><html data-ov-motion="off" data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline'"><style>${css}\n:root{color-scheme:${theme}}body{margin:0;background:${theme==='light'?'#fff':'#0b0f19'}}#stage{position:relative;width:100%;aspect-ratio:16/9;background:#123}#stage video,#taps,#mount{position:absolute;inset:0;width:100%;height:100%}#taps{z-index:1}#mount{z-index:2;pointer-events:none}</style></head><body><div id="stage" tabindex="0"><video playsinline preload="none"></video><div id="taps"></div><div id="mount"></div></div><script>${player}</script><script>${fixture}</script></body></html>`;
                await p.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'));
                const label=`${width} ${theme}`;
                const untilIdle=()=>h.eventually(async()=>assert.equal(await p.evaluate('idle()'),true),{timeout:4000});
                const whole=()=>h.eventually(async()=>assert.ok(await p.evaluate("parseFloat(getComputedStyle(api.root.querySelector('.ov-player-bar')).opacity)>0.98")),{timeout:3000});
                const touch=async sel=>{const point=await p.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
                await untilIdle();
                assert.deepEqual(await p.evaluate("api.root.dispatchEvent(new Event('fixture-other')), [idle(),pauses]"),[true,0],label+' unrelated event stays idle');
                assert.deepEqual(await p.evaluate('nudge()'),{plain:true,trusted:false,hasX:false,idle:false,pauses:0},label+' plain legacy wake only');
                await whole();await untilIdle();
                if(width===390){
                    await touch('#taps');
                    assert.deepEqual(await p.evaluate('[hostPresses,idle(),pauses]'),[1,false,0],label+' first host tap wakes only');
                    await whole();await touch('.ov-player-play');
                }else{
                    await p.evaluate('api.wake(), true');await whole();
                    await p.evaluate("api.root.querySelector('.ov-player-play').focus()");
                    assert.equal(await p.evaluate("document.activeElement===api.root.querySelector('.ov-player-play')"),true);
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
                    await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                }
                await h.eventually(async()=>assert.deepEqual(await p.evaluate('[v.paused,pauses,idle()]'),[true,1,false],label+' next deliberate input pauses once'));
                assert.ok(await p.evaluate('document.documentElement.scrollWidth<=innerWidth'),label+' no sideways overflow');
                console.log(label+': plain event wakes, next input works, unrelated control unchanged');
            }finally{await p.close();}
        }
    }finally{await browser.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
