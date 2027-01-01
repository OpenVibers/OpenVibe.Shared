'use strict';
// Real bell and row menu, with invented display-only notices. No account, outside fetch or mutation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (!h.findChrome() || process.env.OV_SKIP_BROWSER === '1') {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('notifications-floating-panel: skipped (no Chrome)'); process.exit(0);
}
const ROOT=path.join(__dirname,'..');
const files=new Set(['notification-ui.js','notification-ui.css','theme-loader.css']);
const now=new Date().toISOString();
const notes=[{id:1,type:'system',category:'system',title:'A new example',message:'A short notice.',is_read:0,created_at:now},{id:2,type:'system',category:'system',title:'An earlier example',message:'Another short notice.',is_read:1,created_at:now}];
const page=(theme)=>{
    const t=BUILTIN_THEMES.find(x=>x.id===theme);
    const vars=Object.entries(t.variables).map(([k,v])=>k+':'+v).join(';').replace(/"/g,'&quot;');
    return `<!doctype html><html data-theme="${theme}" data-theme-mode="${t.mode}" data-ov-motion="full" style="${vars};color-scheme:${t.mode}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';img-src data:;connect-src 'none'"><link rel="stylesheet" href="/theme-loader.css"><style>body{margin:0;padding:8px;background:linear-gradient(90deg,#fff 50%,#000 50%);font:16px system-ui}#bell{display:flex;justify-content:flex-end}#inbox{width:min(340px,100%);background:var(--bg-elevated,var(--bg-secondary));}</style></head><body><div id="bell"></div><div id="inbox"></div><script>window.fixtureWrites=0;const notes=${JSON.stringify(notes)};window.fetch=async(u,o={})=>{if(o.method&&o.method!=='GET'){fixtureWrites++;throw Error('No writes in this display fixture')}const p=new URL(typeof u==='string'?u:u.url,location.origin).pathname;if(p.endsWith('/unread-count'))return new Response('{"count":1}');if(p.endsWith('/unread-by-tab'))return new Response('{"tabs":{"all":1,"system":1}}');if(p.endsWith('/notifications'))return new Response(JSON.stringify({notifications:notes,total:2,has_more:false}));return new Response('{}',{status:404})};</script><script src="/notification-ui.js"></script><script>OpenVibeNotifications.init({token:'fixture',apiBase:location.origin});OpenVibeNotifications.createBell(document.querySelector('#bell'));OpenVibeNotifications.renderInbox(document.querySelector('#inbox'));</script></body></html>`;
};
const server=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://local');const f=u.pathname.slice(1);
    if(files.has(f)){res.writeHead(200,{'content-type':f.endsWith('.css')?'text/css':'application/javascript'});return res.end(fs.readFileSync(path.join(ROOT,f)));}
    if(u.pathname==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end(page(u.searchParams.get('theme')||'paper'));}
    res.writeHead(404);res.end();
});
// A box under a transform (the row menu's translateY(-50%)) comes back through float math: 44 px can read 43.99998.
// Round to Chrome's layout unit (1/64 px) so only a box a whole unit short fails.
const px=v=>Math.round(v*64)/64;
const measure=`(()=>{const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const rgb=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]};const style=el=>{const s=getComputedStyle(el);return {bg:rgb(s.backgroundColor),alpha:rgb(s.backgroundColor)[3],filter:s.backdropFilter,sheen:s.backgroundImage}};const panel=document.querySelector('.openvibe-notif-panel'), read=panel.querySelector('.openvibe-notif-item:not(.unread) .ovn-row'), unread=panel.querySelector('.openvibe-notif-item.unread .ovn-row'), menu=panel.querySelector('.ovn-menu:not([hidden])');const r=panel.getBoundingClientRect();return {panel:style(panel),read:style(read),unread:style(unread),menu:menu?style(menu):null,inbox:style(document.querySelector('#inbox .openvibe-notif-item:not(.unread) .ovn-row')),box:[r.left,r.top,r.right,r.bottom],width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth};})()`;
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-notif-float-'));
    const browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try{
        for(const width of [390,1280])for(const theme of ['paper','vibe']){
            const context=await browser.newContext();const p=await h.openPage(browser,context,{width,height:844,block:['https://*']});
            try{
                const label=width+' '+theme,ev=s=>p.evaluate(s),wait=fn=>h.eventually(fn,{timeout:5000,every:30});
                await p.goto('http://127.0.0.1:'+server.address().port+'/?theme='+theme);
                await wait(async()=>assert.equal(await ev("!!document.querySelector('.openvibe-bell')"),true));
                for(let i=0;i<8;i++){
                    if(await ev("document.activeElement.matches('.openvibe-bell')"))break;
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                }
                assert.equal(await ev("document.activeElement.matches('.openvibe-bell')"),true,label+' bell reachable');
                const rect=await ev("document.querySelector('.openvibe-bell').getBoundingClientRect().toJSON()");assert.ok(px(rect.width)>=44&&px(rect.height)>=44,label+' bell target 44px: '+JSON.stringify(rect));
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                await wait(async()=>assert.equal(await ev("document.querySelectorAll('.openvibe-notif-panel.open .ovn-row').length"),2,label+' actual panel rows'));
                let m=await ev(measure);assert.ok(m.panel.alpha>=210&&m.panel.alpha<=220&&m.panel.filter!=='none',label+' bell uses floating tint/backdrop: '+JSON.stringify(m.panel));
                assert.notEqual(m.panel.sheen,'none',label+' floating sheen');
                assert.ok(m.read.alpha<30&&m.unread.alpha<40&&m.unread.alpha>m.read.alpha,label+' transparent read/unread distinction: '+JSON.stringify(m));
                assert.equal(m.inbox.alpha,255,label+' full inbox still opaque');
                await wait(async()=>{m=await ev(measure);assert.ok(m.box[0]>=-1&&m.box[1]>=-1&&m.box[2]<=m.width+1&&m.box[3]<=m.height+1&&m.scroll<=m.width,label+' panel fits: '+JSON.stringify(m))});
                // Use the real row menu entry point, not a constructed fake menu. No command is selected.
                await ev("document.querySelector('.openvibe-notif-panel .openvibe-notif-item.unread .ovn-row').focus()");
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'F10',code:'F10',modifiers:8,windowsVirtualKeyCode:121});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'F10',code:'F10',modifiers:8,windowsVirtualKeyCode:121});
                await wait(async()=>assert.ok(await ev("document.querySelector('.openvibe-notif-panel .ovn-menu:not([hidden])')!==null"),label+' real row menu opens'));
                m=await ev(measure);assert.ok(m.menu.alpha>=210&&m.menu.alpha<=220&&m.menu.filter!=='none',label+' row menu uses floating tint/backdrop: '+JSON.stringify(m.menu));
                assert.notEqual(m.menu.sheen,'none');
                assert.ok(await ev("document.activeElement.matches('.ovn-menu button')"),label+' menu gets keyboard focus');
                const targets=await ev("[...document.querySelectorAll('.openvibe-notif-panel .ovn-menu:not([hidden]) button')].map(b=>{const r=b.getBoundingClientRect();return [r.width,r.height]})");
                assert.ok(targets.length>0&&targets.every(([w,hh])=>px(w)>=44&&px(hh)>=44),label+' menu targets 44px: '+JSON.stringify(targets));
                // Static swipe-presentation state: underlay must NOT shine through the moving row's text.
                await ev("document.querySelector('.openvibe-notif-panel .openvibe-notif-item.unread').setAttribute('data-swipe','read')");
                await wait(async()=>assert.equal((await ev(measure)).unread.alpha,255,label+' opaque moving row masks its underlay'));
                await ev("document.querySelector('.openvibe-notif-panel .openvibe-notif-item.unread').removeAttribute('data-swipe')");
                await wait(async()=>assert.ok((await ev(measure)).unread.alpha<40,label+' returns to glass tint'));
                for(const [attr,value] of [['data-ov-window','solid'],['data-ov-motion','reduced'],['data-ov-motion','off']]){
                    await ev(`document.documentElement.setAttribute('${attr}','${value}')`);m=await ev(measure);
                    assert.deepEqual([m.panel.alpha,m.panel.filter,m.menu.alpha,m.menu.filter],[255,'none',255,'none'],label+' '+value+' respects solid preference');
                    await ev(`document.documentElement.removeAttribute('${attr}')`);
                }
                await ev("document.documentElement.setAttribute('data-ov-motion','off')");
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
                await wait(async()=>assert.equal(await ev("document.querySelector('.openvibe-notif-panel.open')===null"),true,label+' Escape closes panel'));
                if(width===390){await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});const at={x:rect.x+rect.width/2,y:rect.y+rect.height/2};await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait(async()=>assert.equal(await ev("document.querySelector('.openvibe-notif-panel.open')!==null"),true,label+' touch opens bell'));}
                assert.equal(await ev('fixtureWrites'),0,label+' no notification mutation');
                console.log(label+': glass panel and row menu, see-through row states, solid fallback, inbox unchanged, keyboard/touch');
            }finally{await context.dispose();}
        }
    }finally{await browser.close();server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
