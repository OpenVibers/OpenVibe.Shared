'use strict';
// The real navbar dropdown over a local striped page: a single floating backdrop, no real site or account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');
const links = [{ label: 'Home', href: '/' }, { label: 'Explore', href: '/explore' }, ...Array.from({ length: 8 }, (_, i) => ({ label: `Example place with a long name ${i + 1}`, href: `/example/${i}`, more: true }))];
if (!h.findChrome() || process.env.OV_SKIP_BROWSER === '1') { if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required'); console.log('navbar-dd-floating-chrome: skipped (no Chrome)'); process.exit(0); }
const fixture = (mode, motion) => {
    const palette = mode === 'dark' ? '--bg-primary:#0a1425;--bg-secondary:#111a2c;--bg-elevated:#162034;--text-primary:#e6edf7;--text-secondary:#96a7c2;--border:#1f2d47;--accent:#3b82f6' : '--bg-primary:#fff;--bg-secondary:#f2f5fa;--bg-elevated:#e2e8f0;--text-primary:#0f172a;--text-secondary:#334155;--border:#d5dde8;--accent:#2563eb';
    return `<!doctype html><html lang="en" data-theme-mode="${mode}" data-ov-motion="${motion}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/theme-loader.css"><style>:root{${palette}}body{margin:0;min-height:180vh;background:repeating-linear-gradient(90deg,#fff 0 20px,#101010 20px 40px)}#float-reference{position:fixed;left:-100px;top:0;background:var(--ov-glass-float) var(--ov-glass-float-sheen,none);backdrop-filter:var(--ov-glass-float-backdrop,none);border:1px solid var(--ov-glass-line);color:var(--ov-glass-float-text)}</style></head><body><div id="navbar-mount"></div><div id="float-reference"></div><script>const J=(b,ok=true,status=200)=>Promise.resolve({ok,status,json:async()=>b,text:async()=>JSON.stringify(b)});window.fetch=u=>String(u).includes('/api/frame?')?J({nav:[],groups:[],soon:[],footer:{}}):J({},false,404);window.localClicks=[];document.addEventListener('click',e=>{const a=e.target.closest('.ovnav-dd-menu a');if(a){e.preventDefault();localClicks.push(a.textContent.trim())}},true);</script><script src="/shared/navbar.js"></script><script>OpenVibeNavbar.init({mount:'#navbar-mount',service:'codes',auth:'external',apiBase:location.origin,user:null,presence:false,dock:false,notifications:false,countViews:false,autoHide:false,search:false,links:${JSON.stringify(links)}})</script><main style="height:160vh"><button id="outside">Outside</button></main></body></html>`;
};
const server = http.createServer((req,res) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'");
    const u = new URL(req.url,'http://localhost');
    if (u.pathname === '/') { res.setHeader('Content-Type','text/html'); return res.end(fixture(u.searchParams.get('theme'),u.searchParams.get('motion'))); }
    const m = /^\/shared\/([a-z0-9.-]+\.(js|css|woff2))$/i.exec(u.pathname);
    if (m && fs.existsSync(path.join(root,m[1]))) { res.setHeader('Content-Type',m[2]==='css'?'text/css':m[2]==='js'?'application/javascript':'font/woff2'); return res.end(fs.readFileSync(path.join(root,m[1]))); }
    res.writeHead(404);res.end();
});
const sample = `(()=>{const nav=document.querySelector('.openvibe-navbar'),d=nav.querySelector('.ovnav-dd'),m=d?.querySelector('.ovnav-dd-menu'),a=m?.querySelector('a'),r=a?.getBoundingClientRect(),b=m?.getBoundingClientRect(),o=d?.querySelector(':scope>a')?.getBoundingClientRect(),ref=getComputedStyle(document.getElementById('float-reference')),s=m?getComputedStyle(m):null;return{top:nav.classList.contains('ovnav-top'),bar:getComputedStyle(nav).backdropFilter,shown:!!m?.getClientRects().length,menu:s?.backdropFilter,bg:s?.backgroundColor,sheen:s?.backgroundImage,border:s?.borderTopColor,want:ref.backdropFilter,wantBg:ref.backgroundColor,wantSheen:ref.backgroundImage,wantBorder:ref.borderTopColor,rect:b?.toJSON(),opener:o?.toJSON(),row:r?.toJSON(),rowHit:!!r&&!!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.ovnav-dd-menu'),overflow:document.documentElement.scrollWidth-innerWidth,focus:!!m?.contains(document.activeElement)}})()`;
const key = async(p,name,code) => {const a={key:name,code:name,windowsVirtualKeyCode:code};await p.send('Input.dispatchKeyEvent',{type:'keyDown',...a,...(name==='Enter'?{text:'\r'}:{})});await p.send('Input.dispatchKeyEvent',{type:'keyUp',...a});};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-dd-glass-'));
    const browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try {
        for(const theme of ['dark','light'])for(const width of [1280,390])for(const motion of ['full','off']){
            const p=await h.openPage(browser,await browser.newContext(),{width,height:840,block:['https://*','http://openvibe.*']});
            try {
                await p.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
                await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&motion=${motion}`);
                const read=()=>p.evaluate(sample),label=`${width} ${theme} ${motion}`;
                await h.eventually(async()=>assert.ok(await p.evaluate('!!document.querySelector(".openvibe-navbar.ovnav-top")')));
                assert.equal((await read()).bar,'none',label+' top is clear');
                await p.evaluate('scrollTo(0,220)');
                await h.eventually(async()=>{const s=await read();assert.equal(s.top,false);assert.notEqual(s.bar,'none');});
                const closed=await read();assert.equal(closed.shown,false,label+' shut');
                if(width===390){
                    assert.ok(closed.overflow<=1,label+' phone no overflow');
                    // A desktop menu state retained at a breakpoint must not stop the phone bar blurring.
                    await p.evaluate(`document.querySelector('.ovnav-dd')?.classList.add('open')`);
                    await sleep(500);const phone=await read();assert.equal(phone.shown,false);assert.notEqual(phone.bar,'none');
                    console.log(label+' native phone layout: no dropdown, scrolled blur intact');continue;
                }
                await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:640,y:600});
                await p.evaluate(`document.querySelector('.ovnav-dd > a').focus({preventScroll:true})`);
                assert.equal((await read()).shown,false,label+' focus alone does not open');
                await key(p,'ArrowDown',40);
                await h.eventually(async()=>{const s=await read();assert.equal(s.shown,true);assert.equal(s.top,false,label+' scrolled when menu opens');assert.equal(s.bar,'none',label+' open menu leaves no bar backdrop');assert.equal(s.menu,s.want,label+' menu takes floating blur');assert.equal(s.bg,s.wantBg,label+' floating tint');assert.equal(s.sheen,s.wantSheen,label+' floating sheen');assert.equal(s.border,s.wantBorder,label+' floating border');assert.equal(s.focus,true);});
                await sleep(240);const open=await read();assert.ok(open.row.height>=44&&open.rowHit&&open.rect.left>=0&&open.rect.right<=width&&open.rect.top>=open.opener.bottom-1&&open.overflow<=1,label+' whole hit-testable anchored menu '+JSON.stringify(open));
                await key(p,'Escape',27);await h.eventually(async()=>assert.equal((await read()).shown,false));
                // The existing Escape focus can return the page to its top. At the top the bar must remain clear; on scroll its blur returns.
                if((await read()).top){assert.equal((await read()).bar,'none');await p.evaluate('scrollTo(0,220)');}
                await h.eventually(async()=>assert.notEqual((await read()).bar,'none',label+' closed scrolled blur returns'));
                assert.ok(await p.evaluate(`document.activeElement===document.querySelector('.ovnav-dd > a')`));
                // Hover reopens from outside; Escape while still hovered must not leave blur disabled.
                const op=(await read()).opener;await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.round(op.x+op.width/2),y:Math.round(op.y+op.height/2)});
                await h.eventually(async()=>{const s=await read();assert.equal(s.shown,true);assert.equal(s.bar,'none');});
                await key(p,'Escape',27);await h.eventually(async()=>assert.equal((await read()).shown,false));
                if((await read()).top) await p.evaluate('scrollTo(0,220)');
                await h.eventually(async()=>assert.notEqual((await read()).bar,'none',label+' dismissed hovered menu restores blur'));
                // A retained open state on a desktop dropdown the fitter hides is not a visible menu.
                await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:640,y:600});
                await p.evaluate(`document.querySelector('.ovnav-dd').classList.add('ovnav-out','open')`);
                const fitted=await read();assert.equal(fitted.shown,false);assert.notEqual(fitted.bar,'none',label+' fitted-out menu leaves blur');
                await p.evaluate(`document.querySelector('.ovnav-dd').classList.remove('ovnav-out','open')`);
                // Use a real touch on the desktop-width tablet layout.
                await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                const pt={x:Math.round(op.x+op.width/2),y:Math.round(op.y+op.height/2)};
                await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                await h.eventually(async()=>{const s=await read();assert.equal(s.shown,true);assert.equal(s.bar,'none');});
                const row=(await read()).row;const rp={x:Math.round(row.x+row.width/2),y:Math.round(row.y+row.height/2)};
                await sleep(240);await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[rp]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                await h.eventually(async()=>assert.equal(await p.evaluate('localClicks.length'),1));
                console.log(label+' floating tokens, one backdrop, anchor, keyboard, Escape focus, hover and touch');
            }finally{await p.close();}
        }
    }finally{await browser.close();server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
