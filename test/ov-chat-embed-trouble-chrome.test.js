'use strict';
// An inert local frame announces that its display is waiting. The host reveals its own neutral Try again UI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-chat-embed-trouble-chrome: skipped (no Chrome)'); process.exit(0); }
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let hostPort, framePort;
const frameServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    const query = new URL(req.url, 'http://fixture').searchParams;
    const room = query.get('path') || '/room';
    const host = `http://127.0.0.1:${hostPort}`;
    if (room === '/silent') return res.end('<!doctype html><p>Silent fixture</p>');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;font:16px system-ui;color:CanvasText;background:Canvas}button{min-width:44px;min-height:44px}</style><div id="trouble" hidden><p>Chat is not answering.</p><button id="retry">Try again</button></div><script>const host=${JSON.stringify(host)};const tell=m=>parent.postMessage(m,host);tell({type:'ov-chat-hello',path:'/embed/app'});if(${JSON.stringify(room)}!=='/waiting')setTimeout(()=>{document.querySelector('#trouble').hidden=false;const b=document.querySelector('#retry').getBoundingClientRect();tell({type:'fixture-button',x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height});tell({type:'ov-chat-trouble'});},100);document.querySelector('#retry').addEventListener('click',()=>{document.querySelector('#trouble').hidden=true;tell({type:'fixture-click'});tell({type:'ov-chat-hello',path:'/room'});});</script>`);
});
const hostServer = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-chat-embed.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-chat-embed.js'))); }
    const theme = new URL(req.url, 'http://fixture').searchParams.get('theme') || 'paper';
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><html data-ov-motion="off"><style>:root{color-scheme:${theme === 'vibe' ? 'dark' : 'light'}}body{margin:0}#box{width:100%;height:460px}</style><button id="open">Open</button><button id="other">Other</button><div id="box"></div><script src="/ov-chat-embed.js"></script><script>window.ready=0;window.fallback=0;window.clicked=0;window.button=null;window.addEventListener('message',e=>{if(e.data?.type==='fixture-button')window.button=e.data;if(e.data?.type==='fixture-click')window.clicked++});window.embed=OpenVibeChatEmbed.mount(document.querySelector('#box'),{base:'http://127.0.0.1:${framePort}',path:'/room',timeoutMs:1800,onReady:()=>ready++,onFallback:()=>fallback++});document.querySelector('#open').focus();embed.focus();</script>`);
});
(async () => {
    await new Promise(ok => frameServer.listen(0,'127.0.0.1',ok)); framePort=frameServer.address().port;
    await new Promise(ok => hostServer.listen(0,'127.0.0.1',ok)); hostPort=hostServer.address().port;
    let chrome;
    try {
        chrome = await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        for (const width of [390,1280]) for (const theme of ['paper','vibe']) {
            const context=await chrome.newContext(); const p=await h.openPage(chrome,context,{width,height:650});
            try {
                await p.send('Emulation.setTouchEmulationEnabled',{enabled:width===390});
                await p.goto(`http://127.0.0.1:${hostPort}/?theme=${theme}`);
                await h.eventually(async()=>assert.equal(await p.evaluate('!!window.button'),true));
                const state=await p.evaluate(`(() => {const f=embed.frame,r=f.getBoundingClientRect(),w=embed.wrap.querySelector('.ov-chat-embed-wait');return {visible:getComputedStyle(f).opacity,inert:f.hasAttribute('inert'),wait:getComputedStyle(w).display,ready,focus:document.activeElement===f,wide:document.documentElement.scrollWidth>innerWidth,hit:document.elementFromPoint(r.left+button.x,r.top+button.y)===f,x:r.left+button.x,y:r.top+button.y,w:button.w,h:button.h};})()`);
                assert.deepEqual([state.visible,state.inert,state.wait,state.ready,state.focus],['1',false,'none',0,true],`${width} ${theme}: reveal the frame's existing retry UI, not a ready room`);
                assert.ok(state.hit && state.w>=44 && state.h>=44 && !state.wide, 'actual child target fits');
                await pause(1900);
                assert.equal(await p.evaluate('fallback'),0,'trouble keeps the existing UI past the opening deadline');
                if(width===390){await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:state.x,y:state.y}]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
                else {await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});}
                await h.eventually(async()=>assert.deepEqual(await p.evaluate(`[clicked,ready,embed.wrap.classList.contains('is-ready'),embed.wrap.classList.contains('is-trouble')]`),[1,1,true,false]));
                assert.equal(await p.evaluate(`(() => {const w=embed.wrap.querySelector('.ov-chat-embed-wait');w.hidden=false;const hidden=getComputedStyle(w).opacity==='0';w.hidden=true;return hidden;})()`),true,'an older script with the new stylesheet still hides the ready wait');
                await p.evaluate(`embed.open('/waiting'); document.querySelector('#other').focus()`);
                assert.deepEqual(await p.evaluate(`[embed.frame.hasAttribute('inert'),embed.wrap.querySelector('.ov-chat-embed-wait').hidden,embed.wrap.classList.contains('is-trouble'),document.activeElement.id]`),[true,false,false,'other']);
                await h.eventually(async()=>assert.equal(await p.evaluate('fallback'),1),{timeout:4000});
            } finally { await p.close(); await context.dispose(); }
        }
        console.log('ov-chat-embed-trouble-chrome: 4/4 frame revealed, actual local Retry target touch/keyboard, room-ready once, silent replacement still times out');
    } finally { if(chrome)await chrome.close(); await Promise.all([new Promise(r=>hostServer.close(r)),new Promise(r=>frameServer.close(r))]); }
})().catch(err=>{console.error(err);process.exitCode=1});
