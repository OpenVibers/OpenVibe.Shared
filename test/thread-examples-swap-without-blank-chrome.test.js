'use strict';
// Only the real example timer and thread CSS, mounted on a neutral local textarea.
// No composer submission, thread reads, user/session, or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const src = read('ov-thread.js');
const begin = src.indexOf('                // The examples:');
const end = src.indexOf('                f.__ovtWired', begin);
assert.ok(begin >= 0 && end > begin, 'the real example timer block');
const css = read('thread.css');
const script = `(() => {
    const text=document.querySelector('textarea');
    let tick,delay,cleared=false,hidden=false;
    const later=[];
    const setInterval=(fn,ms)=>{tick=fn;delay=ms;return 1;};
    const clearInterval=()=>{cleared=true;};
    const setTimeout=(fn,ms)=>{later.push({fn,ms});};
    Object.defineProperty(document,'hidden',{get:()=>hidden});
    ${src.slice(begin,end)}
    window.fixture={
        tick:()=>tick(), hidden:x=>{hidden=x;},
        state:()=>({placeholder:text.placeholder,opacity:Number(getComputedStyle(text,'::placeholder').opacity),
            out:text.classList.contains('is-ph-out'),queued:later.length,delay,cleared,focus:document.activeElement===text,
            width:text.getBoundingClientRect().width,height:text.getBoundingClientRect().height,
            overflow:document.documentElement.scrollWidth>innerWidth}),
    };
})();`;
(async()=>{
    if(!h.findChrome()){
        if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('Chrome required');
        console.log('thread-examples-swap-without-blank: skipped (no Chrome)'); return;
    }
    const browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
    let cases=0;
    try {
        for(const width of [390,1280]) for(const slug of ['paper','vibe']){
            const theme=BUILTIN_THEMES.find(t=>t.slug===slug), vars=Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';');
            const html=`<!doctype html><html data-theme-mode="${theme.mode}" data-ov-motion="full" style="${vars}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline'"><style>body{margin:8px}main{width:min(100%,720px)}textarea{box-sizing:border-box;width:100%;min-height:44px}${css}</style><main class="ovt-composer"><textarea aria-label="Local example" placeholder="One sample" data-ovt-examples='["One sample","Two samples","Three samples"]'></textarea><button id="other" type="button">Other</button></main><script>${script}</script></html>`;
            const ctx=await browser.newContext();
            const p=await h.openPage(browser,ctx,{width,height:800,block:['http://*','https://*']});
            try {
                await p.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'));
                const state=()=>p.evaluate('fixture.state()'), tick=()=>p.evaluate('fixture.tick()');
                let before=await state();
                assert.equal(before.placeholder,'One sample');assert.equal(before.delay,3600);
                assert.ok(before.opacity>0&&before.height>=44&&!before.overflow);
                for(const mode of ['full','reduced','off']){
                    await p.evaluate(`document.documentElement.dataset.ovMotion=${JSON.stringify(mode)}`);
                    for(const expected of ['Two samples','Three samples','One sample']){
                        await tick(); const after=await state();
                        assert.equal(after.placeholder,expected,`${width} ${slug} ${mode}: swap at the interval, without waiting for a fade`);
                        assert.equal(after.out,false);assert.equal(after.queued,0);
                        assert.equal(after.opacity,before.opacity,'placeholder stays visible');
                    }
                }
                // Native focus and typed value keep the example still.
                if(width===390){
                    await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                    const point=await p.evaluate(`(()=>{const r=document.querySelector('textarea').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                } else {
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                    await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                }
                assert.equal((await state()).focus,true);
                await tick();assert.equal((await state()).placeholder,'One sample');
                await p.send('Input.insertText',{text:'Own words'});
                await p.evaluate("document.querySelector('#other').focus()");
                await tick();assert.equal((await state()).placeholder,'One sample');
                assert.equal(await p.evaluate("document.querySelector('textarea').value"),'Own words');
                await p.evaluate("document.querySelector('textarea').value='';fixture.hidden(true)");
                await tick();assert.equal((await state()).placeholder,'One sample');
                await p.evaluate("fixture.hidden(false);document.querySelector('textarea').setAttribute('data-ovt-examples','invalid')");
                await tick();assert.equal((await state()).placeholder,'One sample');
                await p.evaluate("document.querySelector('textarea').setAttribute('data-ovt-examples','[]')");
                await tick();assert.equal((await state()).placeholder,'One sample');
                await p.evaluate("document.querySelector('textarea').setAttribute('data-ovt-examples','[\"One sample\",\"Two samples\",\"Three samples\"]')");
                await tick();assert.equal((await state()).placeholder,'Two samples');
                await p.evaluate("document.querySelector('textarea').remove()");
                await tick();assert.equal((await state()).cleared,true);
                cases++;
            }finally{await p.close();await ctx.dispose();}
        }
    }finally{await browser.close();}
    assert.equal(cases,4);
    console.log('thread-examples-swap-without-blank: 4 viewport/theme cells, 36 immediate swaps and pause/cleanup controls passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
