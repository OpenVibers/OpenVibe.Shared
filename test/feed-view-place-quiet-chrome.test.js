'use strict';
// A feed view place is decorative content inside a metric button, not a second small action.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome is required');
    console.log('feed-view-place-quiet-chrome: skipped (no Chrome)'); process.exit(0);
}
const item = { id:'f:community:post:sample', kind:'post', title:'Sample', url:'https://example.invalid/sample',
    at:new Date().toISOString(), site:'community', site_name:'Community', actor:{name:'Sample'}, counts:{views:7} };
const page = mode => {
    const t = BUILTIN_THEMES.find(x => x.mode === mode);
    const vars = Object.entries(t.variables).map(([k,v]) => k+':'+v).join(';');
    return `<!doctype html><html data-theme="${t.slug}" data-theme-mode="${mode}" data-ov-motion="off" style="color-scheme:${mode};${vars}"><head>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/ov-small-actions.css"><link rel="stylesheet" href="/shared/ov-views.css"><link rel="stylesheet" href="/shared/ov-home.css">
</head><body><button id="standalone" class="ov-view-count" role="button">Standalone count</button><div class="ovs-list" id="feed" style="max-width:360px"></div><script>
window.fetch = u => Promise.resolve({ok:true,json:async()=>String(u).includes('/frame/feed')?{items:[${JSON.stringify(item)}]}:{}});
navigator.sendBeacon = () => true;
</script><script src="/shared/ov-home.js"></script><script src="/shared/ov-views.js"></script><script>
OpenVibeHome.feed(document.getElementById('feed'),{glimpse:8,siteLines:false});
</script></body></html>`;
};
const server = http.createServer((req,res)=>{
    if(serveCss(req,res))return;
    const u = new URL(req.url,'http://127.0.0.1');
    const file = u.pathname.replace(/^\/shared\//,'');
    if(/^[a-z0-9-]+\.js$/.test(file) && fs.existsSync(path.join(__dirname,'..',file))) {
        res.writeHead(200,{'content-type':'application/javascript'}); return res.end(fs.readFileSync(path.join(__dirname,'..',file)));
    }
    if(u.pathname === '/') {res.writeHead(200,{'content-type':'text/html'}); return res.end(page(u.searchParams.get('mode')));}
    res.writeHead(404); res.end();
});
const wait = ms => new Promise(r=>setTimeout(r,ms));
const selector = "#feed .ovfd-views .ovfd-view-place.ov-view-count";
const measure = `(() => {
    const place=document.querySelector(${JSON.stringify(selector)}); if(!place)return null;
    const b=place.parentElement,s=getComputedStyle(place),p=getComputedStyle(b),r=b.getBoundingClientRect();
    const eye=place.querySelector('.ov-view-eye'),num=place.querySelector('.ov-view-num'),standalone=getComputedStyle(document.getElementById('standalone'));
    if(!eye||!num)return null;
    return {bg:s.backgroundColor,ink:s.color,parentInk:p.color,border:parseFloat(s.borderTopWidth),shadow:s.boxShadow,padding:parseFloat(s.paddingLeft),
        eye:getComputedStyle(eye).color,num:getComputedStyle(num).color,numText:num.textContent,nested:place.matches('button,[role=button],[tabindex]'),
        focus:b.matches(':focus-visible'),outline:parseFloat(p.outlineWidth),showing:b.classList.contains('is-showing'),width:r.width,height:r.height,
        hovered:place.matches(':hover'),active:place.matches(':active'),standaloneBg:standalone.backgroundColor,standaloneBorder:parseFloat(standalone.borderTopWidth),
        overflow:document.documentElement.scrollWidth-innerWidth};
})()`;
const pos = `(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`;
function quiet(m,label) {
    assert.equal(m.bg,'rgba(0, 0, 0, 0)',label+' no inner plate: '+JSON.stringify(m));
    assert.equal(m.border,0,label+' no inner border');
    assert.equal(m.padding,0,label+' no inner padding');
    assert.equal(m.shadow,'none',label+' no inner shadow');
    assert.equal(m.ink,m.parentInk,label+' inherits metric ink');
    assert.equal(m.eye,m.parentInk,label+' eye ink');
    assert.equal(m.num,m.parentInk,label+' number ink');
    assert.equal(m.nested,false,label+' no nested action');
    assert.ok(m.standaloneBg!=='rgba(0, 0, 0, 0)'&&m.standaloneBorder>=1,label+' standalone still has its own plate');
    assert.ok(m.width>=44&&m.height>=44&&m.overflow<=1,label+' target and overflow: '+JSON.stringify(m));
}
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    let browser;
    try {
        browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        for(const width of [390,1280])for(const mode of ['light','dark']){
            const c=await browser.newContext(),p=await h.openPage(browser,c,{width,height:850,block:['https://*/*']});
            try {
                const label=width+'/'+mode;
                await p.goto(`http://127.0.0.1:${server.address().port}/?mode=${mode}`,{maxMs:6000});
                let m;for(let i=0;i<100&&!m;i++){m=await p.evaluate(measure);if(!m)await wait(50);}
                assert.ok(m,label+' mounted actual feed/view place');
                assert.ok(['7','8'].includes(m.numText),label+' known count rendered');
                await p.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'}),true`);
                await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
                quiet(await p.evaluate(measure),label+' rest');
                const xy=await p.evaluate(pos);
                if(width===1280){
                    await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',...xy});
                    m=await p.evaluate(measure);assert.ok(m.hovered,label+' real mouse hover');quiet(m,label+' hover');
                    await p.send('Input.dispatchMouseEvent',{type:'mousePressed',...xy,button:'left',buttons:1,clickCount:1});
                    m=await p.evaluate(measure);assert.ok(m.active,label+' real mouse active');quiet(m,label+' active');
                    await p.send('Input.dispatchMouseEvent',{type:'mouseReleased',...xy,button:'left',buttons:0,clickCount:1});
                    await p.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
                }else{
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[xy]});
                    quiet(await p.evaluate(measure),label+' touch active');
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                    assert.ok((await p.evaluate(measure)).showing,label+' touch metric still opens its tooltip');
                }
                // Use the real Tab order, starting from the page's first action.
                await p.evaluate(`document.getElementById('standalone').focus(),true`);
                for(let i=0;i<30;i++){
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                    await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                    if((await p.evaluate(measure)).focus)break;
                }
                m=await p.evaluate(measure);assert.ok(m.focus&&m.outline>=2,label+' keyboard metric focus '+JSON.stringify(m));quiet(m,label+' keyboard');
                console.log(label+' real feed metric: quiet inner count, target '+m.width+'×'+m.height+', standalone and keyboard control');
            }finally{await p.close();await c.dispose();}
        }
    }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
