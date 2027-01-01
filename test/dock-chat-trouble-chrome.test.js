'use strict';
// Rendered status/button only: a dummy in-memory receipt, no iframe, sign-in or service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');
const src = fs.readFileSync(path.join(__dirname, '../dock.js'), 'utf8');
const fn = name => (src.match(new RegExp('^    (?:async )?function '+name+'\\([^\\n]+\\) \\{[\\s\\S]*?^    \\}', 'm')) || [])[0];
assert.ok(fn('chatAppMessage'), 'actual menu status receiver');
assert.match(src, /window\.addEventListener\('message', chatAppMessage\)/);
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-chat-trouble-chrome: skipped (no Chrome)');
    if (process.env.OV_REQUIRE_BROWSER === '1') process.exit(1);
    process.exit(0);
}
const handlers = ['chatAppTrouble', 'chatAppReady', 'chatAppMessage'].map(fn).filter(Boolean).join('\n');
function page(theme) {
    const vars = BUILTIN_THEMES.find(t => t.id === theme).variables;
    const css = Object.entries({...vars,...deriveTokens(vars)}).map(([k,v])=>k+':'+v).join(';');
    return `<!doctype html><html data-theme="${theme}" data-theme-mode="${theme==='paper'?'light':'dark'}" data-ov-motion="off"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-src 'none'; form-action 'none'">
<link rel="stylesheet" href="/dock.css"><style>:root{${css};color-scheme:${theme==='paper'?'light':'dark'}}body{margin:0;padding:16px;background:var(--bg-primary);font:16px system-ui;color:var(--text-primary)}.ovdk{height:420px;max-width:640px;margin:auto}.fixture-frame{min-height:0;flex:1}</style>
</head><body><main class="ovdk"><div class="ovdk-chatapp"><div class="fixture-frame">Neutral page</div><div class="ovdk-wait"><span></span></div></div></main>
<script>
const root=window,receipts=[];
function h(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n}
const receiver={postMessage(value,origin){receipts.push({value,origin})}};
const chatApp_={wrap:document.querySelector('.ovdk-chatapp'),frame:{contentWindow:receiver},origin:'https://fixture.invalid',failed:false,sent:false,timer:0};
function chatAppFallback(){throw Error('unexpected fallback in status-only fixture')}
${handlers}
window.__state=()=>({receipts:[...receipts],ready:chatApp_.wrap.classList.contains('is-ready'),notice:chatApp_.wrap.querySelector('[role=status]')?.textContent||'',buttons:[...chatApp_.wrap.querySelectorAll('button')].map(b=>b.textContent)});
window.__deliver=(type)=>chatAppMessage({origin:chatApp_.origin,source:receiver,data:{type,signed_in:true}});
</script></body></html>`;
}
const server=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://local');
    if(u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(page(u.searchParams.get('theme')||'paper'));}
    if(u.pathname==='/dock.css'){res.writeHead(200,{'Content-Type':'text/css'});return res.end(fs.readFileSync(path.join(__dirname,'../dock.css')));}
    res.writeHead(404);res.end();
});
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try{
        for(const width of [390,1280])for(const theme of ['paper','vibe']){
            const context=await browser.newContext();
            try{
                const p=await h.openPage(browser,context,{width,height:844,block:['https://*']});
                await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`,{maxMs:6000});
                const state=()=>p.evaluate('window.__state()');
                assert.deepEqual((await state()).buttons,[]);
                await p.evaluate('__deliver("ov-chat-trouble")');
                let s=await state();
                assert.match(s.notice,/Chat is not answering/,`${width} ${theme}: status visible`);
                assert.deepEqual(s.buttons,['Try again']);assert.equal(s.ready,false);
                await p.evaluate('__deliver("ov-chat-trouble")');
                assert.deepEqual((await state()).buttons,['Try again'],'repeated status does not duplicate the control');
                const m=await p.evaluate(`(()=>{const b=document.querySelector('.ovdk-chatapp button'),r=b.getBoundingClientRect(),w=document.querySelector('.ovdk-chatapp').getBoundingClientRect();return{width:r.width,height:r.height,left:r.left,right:r.right,outerLeft:w.left,outerRight:w.right,wide:document.documentElement.scrollWidth>innerWidth}})()`);
                assert.ok(m.width>=44&&m.height>=44&&m.left>=m.outerLeft&&m.right<=m.outerRight&&!m.wide,JSON.stringify(m));
                const contrast=await p.evaluate(`(()=>{const s=getComputedStyle(document.querySelector('.ovdk-chatapp button')),L=c=>{const rgb=c.match(/[0-9.]+/g).slice(0,3).map(n=>Number(n)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};const a=L(s.color),b=L(s.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()`);
                assert.ok(contrast>=4.5,`retry label contrast ${contrast}`);
                if(width===390){
                    await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                    const pt=await p.evaluate(`(()=>{const r=document.querySelector('.ovdk-chatapp button').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                }else{
                    await p.evaluate('document.querySelector(".ovdk-chatapp button").focus()');
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'});
                    await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                }
                assert.deepEqual((await state()).receipts,[{value:{type:'ov-chat-retry'},origin:'https://fixture.invalid'}],'one dummy receipt only');
                await p.evaluate('window.__old=document.querySelector(".ovdk-chatapp button");__deliver("ov-chat-ready")');
                s=await state();assert.equal(s.ready,true);assert.equal(s.notice,'');assert.deepEqual(s.buttons,[],'ready removes control');
                assert.equal(await p.evaluate('getComputedStyle(document.querySelector(".ovdk-wait")).pointerEvents'),'none','ready wait does not cover the page with an invisible hit target');
                await p.evaluate('__old.click()');assert.equal((await state()).receipts.length,1,'removed control has no additional receipt');
                await p.evaluate('__deliver("ov-chat-trouble")');
                s=await state();assert.equal(s.ready,false);assert.deepEqual(s.buttons,['Try again'],'new status after ready');
                console.log(`dock-chat-trouble: ${width} ${theme} status/geometry/local receipt passed`);
            }finally{await context.dispose();}
        }
    }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
