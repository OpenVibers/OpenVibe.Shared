'use strict';
// Mounted presentation-only fixture. All data is invented; no run, device, consent, account or provider operation.
const assert = require('assert/strict');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const h = require('../browser-harness'), serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('vibe-panel-straight-chrome: skipped (browser part; no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const page = (theme) => `<!doctype html><html data-theme-mode="${theme === 'light' ? 'light' : 'dark'}" data-theme="${theme}" data-ov-motion="off"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>
:root{--text-primary:#e6edf7;--text-secondary:#a8b3c4;--text-muted:#93a0b4;--bg-primary:#111723;--bg-secondary:#192231;--bg-card:#1f2a3e;--border:#536176;--accent:#5b8cff;--on-accent:#081226}
html[data-theme=light]{--text-primary:#101827;--text-secondary:#475569;--text-muted:#58677a;--bg-primary:#f8fafc;--bg-secondary:#eef2f7;--bg-card:#fff;--border:#b6c4d6;--accent:#2457d6;--on-accent:#fff}
html[data-theme=black]{--bg-primary:#000;--bg-secondary:#000;--bg-card:#090909;--border:#444}
html,body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px system-ui;height:100%}#host{position:fixed;inset:0;overflow:hidden}
</style><script src="/ov-session.js"></script><div id="host"></div><script>
window.events=[]; window.session=OpenVibeSession.mount(document.querySelector('#host'), { base:location.origin+'/fixture', token:'synthetic', sibling:f=>'/'+f, actor:true,codes:true,navLead:false,title:'Vibe',
starters:[['clock','Plan a short break'],['search','Find a dinner idea'],['file','Write a note'],['spark','Explain a topic']],
onEvent:(type,detail)=>events.push([type,detail]) });
</script>`;
const json = (res, value, status=200) => { res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value)); };
let entries=5, nonGets=0;
const server=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://local'), p=u.pathname;
    if (req.method!=='GET') { nonGets++; return json(res,{error:'presentation fixture: no writes'},405); }
    if (serveCss(req,res)) return;
    if (p==='/') { res.writeHead(200,{'content-type':'text/html'});return res.end(page(u.searchParams.get('theme')||'dark')); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(ROOT,p.slice(1)))) {res.writeHead(200,{'content-type':'application/javascript'});return res.end(fs.readFileSync(path.join(ROOT,p.slice(1))));}
    if(p==='/fixture/run-options') return json(res,{agents:[{id:'auto',name:'Auto',kind:'auto'},{id:'actor',name:'Actor',kind:'actor'},{id:'codes',name:'Codes',kind:'codes'},...Array.from({length:entries},(_,i)=>({id:'test-'+i,name:'Option '+i,kind:'harness'}))],places:[{kind:'auto',name:'Auto'},...Array.from({length:entries},(_,i)=>({kind:'shared',id:'test-'+i,name:'Place '+i}))]});
    if(p==='/fixture/choices') return json(res,{groups:[{id:'test',title:'Examples',rows:Array.from({length:entries},(_,i)=>({model:'example/test-'+i,name:'Model '+i,maker:'Example'}))}]});
    if(p==='/fixture/actor') return json(res,{id:'fixture',name:'Juniper Long Name',status:'idle',now:{cost_today:0},caps:{usd:1}});
    if(p==='/fixture/runs') return json(res,{runs:[],partial:[]});
    return json(res,{},404);
});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const until=async(p,expr,ms=6000)=>{let v;await h.eventually(async()=>{v=await p.evaluate(expr);assert.ok(v,expr)},{timeout:ms,every:50});return v;};
const key=(p,name,n)=>p.send('Input.dispatchKeyEvent',{type:'keyDown',key:name,code:name,windowsVirtualKeyCode:n,...(name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})}).then(()=>p.send('Input.dispatchKeyEvent',{type:'keyUp',key:name,code:name,windowsVirtualKeyCode:n}));
const click=(p,s)=>p.evaluate(`document.querySelector(${JSON.stringify(s)}).click();true`);
async function tap(p,s,touch) {
    const at=await p.evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(s)});b.scrollIntoView({block:'nearest',inline:'nearest'});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,hit:b.contains(document.elementFromPoint(x,y))};})()`);
    assert.ok(at.hit, s+' is a physical hit target '+JSON.stringify(at));
    const {x,y}=at;
    if(touch){await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    else for(const type of ['mousePressed','mouseReleased']) await p.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
}
const rects=`(()=>{const r=x=>{const q=x.getBoundingClientRect();return {l:q.left,t:q.top,r:q.right,b:q.bottom,w:q.width,h:q.height}};return {hello:r(document.querySelector('.ovse-hello')),box:r(document.querySelector('.ovse-compose')),chip:r(document.querySelector('.ovse-ctx')),starts:[...document.querySelectorAll('.ovse-starter')].map(r),tiles:document.querySelectorAll('.ovse-how.is-tiles').length,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth};})()`;
const modes=`(()=>{const p=document.querySelector('.ovse-modes').getBoundingClientRect(), a=[...document.querySelectorAll('.ovse-mode')].map(b=>b.getBoundingClientRect()),first=a[0],last=a.at(-1);return {insets:[first.left-p.left,first.top-p.top,p.right-last.right,p.bottom-last.bottom],widths:a.map(r=>r.width),heights:a.map(r=>r.height)};})()`;
const ink=`(()=>[...document.querySelectorAll('.ovse-ib:not([hidden]),.ovse-new,.ovse .ovt-btn,.ovse .ovt-send--round,.ovp-x')].filter(b=>b.getClientRects().length&&b.getBoundingClientRect().width>0&&getComputedStyle(b).visibility!=='hidden').flatMap(b=>{const s=b.querySelector('svg');if(!s||!s.getClientRects().length||[...b.querySelectorAll(':scope > span:not([class])')].some(v=>v.getClientRects().length&&v.textContent.trim()))return [];const r=b.getBoundingClientRect(),g=s.getBBox(),m=s.getScreenCTM();if(!m)return [];const c=new DOMPoint(g.x+g.width/2,g.y+g.height/2).matrixTransform(m);return [{name:b.getAttribute('aria-label')||b.title||b.className,d:Math.max(Math.abs(c.x-(r.left+r.width/2)),Math.abs(c.y-(r.top+r.height/2))),w:r.width,h:r.height}];}))()`;
async function picker(p,title,selector) {
    await click(p,'.ovse-ctx');
    await until(p,"document.querySelector('.ovp.is-in')");
    if(selector) { await until(p,`document.querySelector('.ovp [data-id="${selector}"]')`);await click(p,`.ovp [data-id="${selector}"]`);await until(p,`document.querySelector('.ovp.is-in .ovp-title')?.textContent===${JSON.stringify(title)}`); }
    await until(p,"!document.querySelector('.ovp.is-in .ovp-wait')"); await wait(140);
    const g=await p.evaluate(`(()=>{const x=document.querySelector('.ovp.is-in'), b=x.getBoundingClientRect(),p=document.querySelector('.ovse').getBoundingClientRect();return {r:[b.left,b.top,b.right,b.bottom],p:[p.left,p.top,p.right,p.bottom],height:b.height,max:.6*Math.min(innerHeight,p.height),sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,ghost:[...document.querySelectorAll('.ovse .ovt-ghost')].filter(e=>!e.hidden&&getComputedStyle(e).display!=='none').length,sheet:x.classList.contains('is-sheet'),rows:x.querySelectorAll('.ovp-row').length};})()`);
    assert.ok(g.r[0]>=g.p[0]-1&&g.r[1]>=g.p[1]-1&&g.r[2]<=g.p[2]+1&&g.r[3]<=g.p[3]+1&&g.height<=g.max+1,JSON.stringify(g));
    assert.equal(g.sw,g.cw);assert.equal(g.ghost,0);
    await key(p,'Escape',27);await until(p,"!document.querySelector('.ovp.is-in') && document.activeElement===document.querySelector('.ovse-ctx')");
    return g;
}
async function centered(p, selector) {
    const m = await p.evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}),s=b&&b.querySelector('svg');if(!b||!s)return null;const r=b.getBoundingClientRect(),g=s.getBBox(),pt=new DOMPoint(g.x+g.width/2,g.y+g.height/2).matrixTransform(s.getScreenCTM());return {d:Math.max(Math.abs(pt.x-r.x-r.width/2),Math.abs(pt.y-r.y-r.height/2)),x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    assert.ok(m&&m.d<=1.01, selector+' drawn ink '+JSON.stringify(m));return m;
}
async function moreStates(p) {
    await p.evaluate("document.documentElement.dataset.ovMotion='calm'");
    const {x,y}=await centered(p,'.ovse-more');
    await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y}); await wait(200); await centered(p,'.ovse-more');
    await p.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await wait(150);await centered(p,'.ovse-more');
    await p.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    await until(p,"document.querySelector('.ovp.is-in')");await wait(320);await centered(p,'.ovse-more');await centered(p,'.ovp.is-in .ovp-x');
    await key(p,'Escape',27);await until(p,"!document.querySelector('.ovp.is-in') && document.activeElement===document.querySelector('.ovse-more')");
    // Measure the already-defined busy visual state without invoking the voice/media feature.
    await p.evaluate("(()=>{const b=document.querySelector('.ovse-speak');b.hidden=false;b.classList.add('is-speaking')})()");
    await wait(260);await centered(p,'.ovse-speak');
    await p.evaluate("(()=>{const b=document.querySelector('.ovse-speak');b.classList.remove('is-speaking');b.hidden=true;document.documentElement.dataset.ovMotion='off'})()");
    console.log('vibe-panel-straight: rest/hover/pressed/open/busy drawn ink ≤1px, no speech or run invoked');
}

(async()=>{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const browser=await h.launch({tmpDir:fs.mkdtempSync(path.join(os.tmpdir(),'vibe-straight-'))});
    try{
        for(const w of [300,390,720,1280]) for(const theme of ['dark','light','black']){
            entries=theme==='dark'?0:theme==='light'?5:60;
            const p=await h.openPage(browser,await browser.newContext(),{width:w,height:600,block:['https://*']});
            await p.goto('http://127.0.0.1:'+server.address().port+'/?theme='+theme,{maxMs:8000});
            await until(p,"!!document.querySelector('.ovse-compose textarea') && !!document.querySelector('.ovse-actor:not([hidden]) .ovse-actor-top b')");
            const r=await p.evaluate(rects);
            assert.equal(r.tiles,0,'no duplicate setup tiles remain in start view');
            assert.ok(await p.evaluate("document.querySelector('.ovse-compose textarea').compareDocumentPosition(document.querySelector('.ovse-ctx')) & Node.DOCUMENT_POSITION_FOLLOWING"),'keyboard reading order follows heading, box, summary');
            assert.ok(r.starts.length>=3&&r.starts.length<=4&&r.hello.b<=r.box.t&&r.box.b<=r.chip.t&&r.chip.b<=r.starts[0].t,JSON.stringify(r));
            assert.equal(r.scroll,r.client);const m=await p.evaluate(modes);
            assert.ok(m.insets.every(x=>Math.abs(x-4)<=1)&&Math.max(...m.widths)-Math.min(...m.widths)<=1,JSON.stringify(m));
            assert.ok(m.heights.every(x=>Math.abs(x-(w<700?44:36))<=1),JSON.stringify(m));
            await tap(p,'.ovse-starter',w<700);await until(p,"document.querySelector('.ovse-compose textarea').value==='Plan a short break'");assert.equal(await p.evaluate("document.querySelector('.ovse-compose textarea').value"),'Plan a short break');
            await p.evaluate("document.querySelector('.ovse-compose textarea').value='';document.querySelector('.ovse-compose textarea').dispatchEvent(new Event('input',{bubbles:true}))");
            await p.evaluate("document.querySelector('.ovse-mode[data-mode=auto]').focus()");await key(p,'ArrowRight',39);
            await until(p,"document.querySelector('.ovse-mode[data-mode=chat]').getAttribute('aria-checked')==='true'");
            await key(p,'ArrowLeft',37);await until(p,"document.querySelector('.ovse-mode[data-mode=auto]').getAttribute('aria-checked')==='true'");
            await p.evaluate('window.session.drawer(true)');
            await until(p,"document.querySelector('.ovse.is-drawer')");
            const faces=await p.evaluate(`(()=>[...document.querySelectorAll('.ovse-agents.is-folded .ovse-actor:not([hidden]) .ovse-actor-top b')].map(b=>[b.textContent,b.scrollWidth<=b.clientWidth+1,b.scrollHeight<=b.clientHeight+1]))()`);
            assert.equal(faces.at(-1)[0],'All');assert.ok(faces.every(r=>r[1]&&r[2]),JSON.stringify(faces));
            const bad=(await p.evaluate(ink)).filter(x=>x.d>1.01||(w<700&&(x.w<44||x.h<44)));
            assert.deepEqual(bad,[],'centered icon ink and touch targets while drawer is open');
            await tap(p,'.ovse-new',w<700);await until(p,"document.querySelector('.ovse-compose textarea').value===''");await p.evaluate('window.session.drawer(false)');
            await wait(80);
            const badMain=(await p.evaluate(ink)).filter(x=>x.d>1.01||(w<700&&(x.w<44||x.h<44)));
            assert.deepEqual(badMain,[],'centered icon ink and touch targets in start');
            for(const [count,kind,title] of [[0,'model','Model'],[5,'agent','Who works on it'],[60,'where','Runs on']]){
                // Generic picker opening within the actual session anchor, using invented rows only.
                await p.evaluate(`OpenVibePicker.open({anchor:document.querySelector('.ovse-ctx'),title:${JSON.stringify(title)},rows:Array.from({length:${count}},(_,i)=>({id:'synthetic-'+i,name:'Row '+i})),onPick:()=>{}})`);
                await until(p,"document.querySelector('.ovp.is-in')");
                const box=await p.evaluate(`(()=>{const e=document.querySelector('.ovp.is-in'),r=e.getBoundingClientRect(),p=document.querySelector('.ovse').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,r.height,p.left,p.top,p.right,p.bottom,p.height]})()`);
                assert.ok(box[0]>=box[5]-1&&box[1]>=box[6]-1&&box[2]<=box[7]+1&&box[3]<=box[8]+1&&box[4]<=Math.min(600,box[9])*.6+1,JSON.stringify(box));
                const focusBefore=await p.evaluate("document.activeElement.outerHTML.slice(0,200)");
                await key(p,'Escape',27);
                try { await until(p,"!document.querySelector('.ovp.is-in') && document.activeElement===document.querySelector('.ovse-ctx')"); }
                catch(e) { console.error('Escape',count,focusBefore,await p.evaluate("({active:document.activeElement.outerHTML.slice(0,200),picker:!!document.querySelector('.ovp.is-in'),ctx:document.querySelector('.ovse-ctx').outerHTML.slice(0,250)})")); throw e; }
            }
            await picker(p,'How it runs');
            if ((w===390||w===1280)&&theme==='dark') {
                await p.evaluate("window.__picked=null;OpenVibePicker.open({anchor:document.querySelector('.ovse-ctx'),title:'Choose a label',rows:[{id:'ordinary',name:'Ordinary label'}],onPick:r=>window.__picked=r.id})");
                await until(p,"document.querySelector('.ovp.is-in [data-id=ordinary]')");
                if(w===390) await tap(p,'.ovp.is-in [data-id=ordinary]',true);
                else { await p.evaluate("document.querySelector('.ovp.is-in [data-id=ordinary]').focus()");await key(p,'Enter',13); }
                await until(p,"window.__picked==='ordinary' && !document.querySelector('.ovp.is-in')");
            }
            if(w===1280&&theme==='dark') await moreStates(p);
            if (w===390) {
                await picker(p,'Who works on it','agent');
                await picker(p,'Model','model');
                await picker(p,'Runs on','where');
                if (theme==='dark') {
                    await p.evaluate("window.session.drawer(true);OpenVibePicker.open({anchor:document.querySelector('.ovse-ctx'),title:'Empty',rows:[]})");
                    await until(p,"document.querySelector('.ovp.is-in')");
                    await key(p,'Escape',27);await until(p,"!document.querySelector('.ovp.is-in') && document.querySelector('.ovse.is-drawer')");
                    await key(p,'Escape',27);await until(p,"!document.querySelector('.ovse.is-drawer')");
                }
            }
            if(w===1280){await p.evaluate("Object.assign(document.querySelector('#host').style,{left:'auto',width:'310px',top:'35px',bottom:'35px'})");await wait(100);await picker(p,'Model','model');}
            console.log(`vibe-panel-straight: ${w}×600 ${theme} start / 4 modes / full names / 0,5,60 picker bounds`);
            await p.close();
        }
        assert.equal(nonGets,0,'no operational or account writes from synthetic UI checks');
        console.log('vibe-panel-straight-chrome: 12 viewport/theme cases');
    }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
