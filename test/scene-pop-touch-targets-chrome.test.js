'use strict';
// The actual shared scene and pop-menu CSS, only local inert markup; no app, network or account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('scene-pop-touch-targets-chrome: skipped (no Chrome)'); process.exit(0); }
const css = ['room.css','kit.css'].map(f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8')).join('\n');
function html(theme) {
    return '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><style>'+css+
    'body{margin:0;padding:16px;font:15px system-ui;background:'+(theme==='dark'?'#101827;color:#e6edf7':'#fff;color:#171717')+';} .pop-host{position:relative;width:250px;max-width:100%;height:170px}</style>'+
    '<div class="sc-scene-text"><h2>A scene</h2><a id="scene" class="sc-scene-go" href="#none"><span>Try the demo</span><i aria-hidden="true">›</i></a></div>'+
    '<div class="pop-host"><div class="ovk-pop"><button id="pop" class="ovk-pop-item">Rename</button><a id="link" class="ovk-pop-item" href="#none">Details</a></div></div>';
}
const measure = `(() => ({coarse:matchMedia('(pointer: coarse)').matches,fine:matchMedia('(pointer: fine)').matches,
    width:document.documentElement.scrollWidth,viewport:innerWidth,boxes:['scene','pop','link'].map(id=>{
        const e=document.getElementById(id),r=e.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2;
        const hit=(yy)=>{const a=document.elementFromPoint(x,yy); return a===e||e.contains(a)};
        return {id,h:r.height,reach:hit(y-21)&&hit(y+21)};
    })}))()`;
(async()=>{
    const browser=await h.launch({args:['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4']});
    const results=[];
    try {
        for (const [width,touch] of [[390,true],[1280,false]]) for(const theme of ['dark','light']) {
            const ctx=await browser.newContext(), page=await h.openPage(browser,ctx,{width,height:844,block:['http://*','https://*']});
            try {
                await page.send('Emulation.setTouchEmulationEnabled',{enabled:touch,maxTouchPoints:1});
                await page.goto('data:text/html,'+encodeURIComponent(html(theme)),{maxMs:8000});
                const r=await page.evaluate(measure);
                assert.equal(r.coarse,touch,'actual coarse pointer media'); assert.equal(r.fine,!touch,'actual fine pointer media');
                assert.ok(r.width<=r.viewport+1,'no sideways scroll');
                results.push([width,theme,r.boxes.map(b=>b.h)]);
                if(touch) assert.ok(r.boxes.every(b=>b.h>=44&&b.reach),JSON.stringify(r.boxes));
                else assert.ok(r.boxes.every(b=>b.h===40),JSON.stringify(r.boxes));
            } finally { await page.close(); await ctx.dispose(); }
        }
    } finally { await browser.close(); }
    console.log('scene-pop-touch-targets-chrome:', JSON.stringify(results), 'passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
