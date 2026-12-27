'use strict';
// Actual Shared CSS in Chrome. The fixture uses the widgets' emitted markup, no live account or requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const { BUILTIN_THEMES } = require('../builtin-themes');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('small-actions-contrast-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}
// theme-loader.js links theme-loader.css and ov-small-actions.css side by side.
const CSS = ['theme-loader.css','ov-small-actions.css','kit.css','ov-save.css','ov-views.css','ov-home.css','ov-user.css','user-card.css'];
const icon = (cls='') => `<svg class="${cls}" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16v12H4zM8 10h8m-8 4h8"/></svg>`;
const savedIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6.5 3.8h11a1 1 0 0 1 1 1v15.4l-6.5-4.3-6.5 4.3V4.8a1 1 0 0 1 1-1Z" fill="var(--ovsv-fill, none)" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
const states = [
    ['normal',[]],['hover',['hover']],['active',['hover','active']],['focus',['focus','focus-visible']],
    ['pressed',[]],['pressed-hover',['hover']],['pressed-active',['hover','active']],['pressed-focus',['focus','focus-visible']],
    ['busy',[]],['pressed-busy',[]],['disabled',[]],
];
const attrs = (name, kind) => `data-probe="${kind}/${name}" data-state-fixture="${name}" aria-pressed="${name.startsWith('pressed')}"${name.includes('busy')?' aria-busy="true"':''}${name==='disabled'?' disabled':''}`;
const group = name => {
    const a = kind => attrs(name,kind);
    // Save's render in ov-save.js; Share is the actual kit.share builder; view count + feed row and follow use
    // the exact classes/states built by ov-views.js, ov-home.js, ov-user.js and the legacy user-card.js.
    return `<section class="case"><span class="case-name">${name}</span><div class="controls">
    <button class="ov-save" ${a('save')}>${savedIcon}<span class="ov-save-l">Save</span></button>
    ${kit.share({title:'Fixture',small:true}).replace('<button ',`<button ${a('share')} `)}
    <span class="ov-view-count" role="button" tabindex="0" ${a('views')}>${icon('ov-view-eye')}<span class="ov-view-num">123</span></span>
    <div class="ovu-more"><button class="is-main" data-ov-small-action="follow" ${a('follow')}>${icon()}<span>Follow</span></button></div>
    <div class="openvibe-usercard-actions"><button data-act="follow" ${a('legacy-follow')}>${icon('icon')}<span>Follow</span></button></div>
    </div></section>`;
};
const head = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">' + CSS.map(f=>`<link rel="stylesheet" href="/${f}">`).join('');
const matrix = head + `<style>body{margin:0;padding:8px;font:14px system-ui;background:var(--bg-primary,Canvas);color:var(--text-primary,CanvasText)}
.case{display:grid;grid-template-columns:88px minmax(0,1fr);gap:5px;align-items:center;padding:4px;background:var(--bg-card,transparent);border-radius:8px;margin-bottom:4px}
.case-name{font-size:11px}.controls{display:grid;grid-template-columns:repeat(5,minmax(82px,1fr));gap:8px;align-items:center}
.controls>[data-probe]{justify-self:start}.controls .ovu-more{margin:0}.controls .ovfd-post>.ovfd-acts{margin:0;padding:0}.controls .ovfd-post{padding:0;margin:0;background:none}
@media(max-width:680px){.case{grid-template-columns:1fr;gap:2px}.controls{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.controls .ovfd-post>.ovfd-acts{grid-auto-columns:auto}.case-name{font-size:10px}}
</style></head><body>${states.map(([s])=>group(s)).join('')}
<div id="quiet" style="background:var(--bg-secondary,Canvas);padding:8px"><div class="ovfd"><article class="ovfd-post"><div class="ovfd-acts"><span class="ovfd-act-b is-static">${icon('ovfd-gl')}32</span><button class="ovfd-act-b ovfd-like">${icon('ovfd-gl')}<span class="ovfd-act-n">12</span></button><button class="ovfd-act-b">${icon('ovfd-gl')}</button></div></article></div></div></body></html>`;
// A feed card's own row (2026-12-26, the owner: "blending in minimalistic to the bottom of each card"): no plate, no line, and still read.
const quietRow = `(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const over=(...v)=>{c.clearRect(0,0,1,1);for(const x of v){c.fillStyle=x;c.fillRect(0,0,1,1);}return [...c.getImageData(0,0,1,1).data];};
    const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0),ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
    const box=document.getElementById('quiet'),card=box.querySelector('.ovfd-post'),ground=over(getComputedStyle(box).backgroundColor,getComputedStyle(card).backgroundColor);
    return [...box.querySelectorAll('.ovfd-act-b')].map(e=>{const s=getComputedStyle(e);return {text:ratio(over(s.color),ground),plate:over('#000',s.backgroundColor).join()===over('#000').join(),line:parseFloat(s.borderTopWidth),h:e.getBoundingClientRect().height};});})()`;
// Public Wiki layout shape and the exact relevant CSS from OpenVibe.Wiki main, plus an inert split palette
// that reproduces the reported 1.47:1. The synthetic article is not a live site screenshot.
const wiki = head + `<style>
:root{--bg-primary:#0a0f1c;--bg-card:#e6edf7;--text-primary:#c5c5c5;--wk-bg:var(--bg-primary);--wk-text:var(--text-primary);--wk-accent:#60a5fa;--wk-line:rgba(255,255,255,.12)}
*{box-sizing:border-box}body{margin:0;background:var(--wk-bg);color:var(--wk-text);font:16px/1.6 system-ui}
a{color:var(--wk-accent)}.wk-main{max-width:1100px;margin:0 auto;padding:12px 16px 0;overflow-wrap:anywhere}
h1{font-size:1.9rem;line-height:1.25;margin:.4em 0 .3em}.wk-article header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}
.wk-actions{font-size:14px}nav.wk-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}nav.wk-actions .wk-act{display:contents}
.wk-button,button{display:inline-block;background:var(--accent-strong,var(--wk-accent));color:var(--on-accent-strong,#0a0f1c);border:0;border-radius:6px;padding:6px 14px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
.wk-bar{max-width:1100px;margin:auto;padding:12px 16px;border-bottom:1px solid var(--wk-line)}.wk-bar b{color:#e6edf7}.wk-crumb{font-size:14px}
p{max-width:660px}.fixture-note{font-size:12px;color:#a8b3c4;border-top:1px solid var(--wk-line);padding-top:12px}
</style></head><body><header class="wk-bar"><b>OpenVibe.Wiki</b></header><main class="wk-main"><p class="wk-crumb"><a>Wiki</a> · <a>OpenVibe</a> · Quest</p>
<article class="wk-article"><header><h1>OpenVibe Quest</h1><nav class="wk-actions" aria-label="Page actions"><span class="wk-act">${kit.share({title:'OpenVibe Quest'})}
<button class="ov-save" data-probe="wiki-save" aria-pressed="false">${savedIcon}<span class="ov-save-l">Save</span></button></span><a>History</a></nav></header>
<div class="wk-content"><p>OpenVibe Quest brings quests and challenges together across OpenVibe.</p><p>Discover a quest, follow its progress, and return to the things you saved.</p></div></article>
<p class="fixture-note">Local synthetic contrast reproduction · no live account or network</p></main></body></html>`;
const server = http.createServer((req,res)=>{
    if(serveCss(req,res)) return;
    if(req.url==='/'||req.url==='/wiki'){res.writeHead(200,{'content-type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'"});res.end(req.url==='/wiki'?wiki:matrix);return;}
    res.writeHead(404);res.end();
});
const setup = (variables,mode,explicit=true) => `(()=>{const root=document.documentElement;root.removeAttribute('style');root.removeAttribute('data-theme-mode');
    root.setAttribute('data-ov-motion','off');if(${explicit}){root.dataset.themeMode=${JSON.stringify(mode)};root.style.colorScheme=${JSON.stringify(mode)};}else root.style.colorScheme='light dark';
    for(const [k,v] of Object.entries(${JSON.stringify(variables)}))root.style.setProperty(k,v);})()`;
const collect = `(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    function rgb(v){c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data];}
    const rect=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
    return [...document.querySelectorAll('[data-probe]')].map(e=>{const s=getComputedStyle(e),ic=e.querySelector('svg'),label=e.querySelector('.ov-save-l,.ov-view-num,.ovfd-act-n,span');
    const l=label||e, path=ic.querySelector('path')||ic, si=getComputedStyle(path), ink=si.stroke==='none'?si.fill:si.stroke;
    return {id:e.dataset.probe,box:rect(e),label:rect(l),icon:rect(ic),ink:rgb(getComputedStyle(l).color),iconInk:rgb(ink),
        opacity:Number(s.opacity),bg:rgb(s.backgroundColor),border:Number.parseFloat(s.borderTopWidth),outline:Number.parseFloat(s.outlineWidth),
        scheme:s.colorScheme,hasFocus:e.matches(':focus-visible'),pointer:matchMedia('(pointer:coarse)').matches};});
})()`;
async function measure(p) {
    const rows=await p.evaluate(collect);
    const size=await p.evaluate('({width:innerWidth,height:Math.max(innerHeight,document.documentElement.scrollHeight)})');
    const shot=(await p.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:size.width,height:size.height,scale:1}})).data;
    const result=await p.evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${shot}';await img.decode();
        const cv=document.createElement('canvas');cv.width=img.width;cv.height=img.height;const cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(img,0,0);
        const data=cx.getImageData(0,0,cv.width,cv.height).data;const px=(x,y)=>{const i=(Math.max(0,Math.min(cv.height-1,Math.floor(y)))*cv.width+Math.max(0,Math.min(cv.width-1,Math.floor(x))))*4;return [data[i],data[i+1],data[i+2]];};
        const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
        const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
        const best=(box,bg)=>{let max=0;for(let y=Math.ceil(box[1]);y<Math.floor(box[3]);y++)for(let x=Math.ceil(box[0]);x<Math.floor(box[2]);x++)max=Math.max(max,ratio(px(x,y),bg));return max;};
        return ${JSON.stringify(rows)}.map(r=>{const [x,t,z,b]=r.box,m=(x+z)/2;
            const mode=new Map();for(let yy=Math.ceil(t+5);yy<Math.floor(b-5);yy++)for(let xx=Math.ceil(x+5);xx<Math.floor(z-5);xx++){
                const col=px(xx,yy).join(',');mode.set(col,(mode.get(col)||0)+1);
            }
            const bg=[...mode.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0].split(',').map(Number)||px(m,t+6),outer=px(m,t-7),border=Math.max(ratio(px(m,t),bg),ratio(px(m,t+1),bg));
            const edge=Math.max(ratio(px(m,t),outer),ratio(px(m,t+1),outer),ratio(bg,outer));
            const focus=Math.max(ratio(px(m,t+2),bg),ratio(px(m,t+3),bg),ratio(px(m,t+4),bg));
            return {...r,paint:bg,text:ratio(r.ink,bg),iconContrast:ratio(r.iconInk,bg),paintedText:best(r.label,bg),paintedIcon:best(r.icon,bg),
                borderContrast:border,edge,focus};});
    })()`);
    return {rows:result,shot};
}
async function forceStates(p) {
    await p.send('DOM.enable');await p.send('CSS.enable');
    const {root}=await p.send('DOM.getDocument');
    for(const [state,pseudo] of states){if(!pseudo.length)continue;
        const {nodeIds}=await p.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'[data-state-fixture="'+state+'"]'});
        assert.equal(nodeIds.length,5,state+' fixture count');
        for(const nodeId of nodeIds)await p.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:pseudo});
    }
}
function verify(rows,at) {
    const bad=[];
    for(const r of rows){
        // A quiet normal border is deliberately not a second high-contrast label. The standalone
        // row test checks its exact 24% mix. Keep the stronger inverse-selected boundaries.
        const selected=r.id.includes('/pressed');
        if(r.text<4.5||r.paintedText<4.5||r.iconContrast<3||r.paintedIcon<3||r.border<1||(selected&&(r.borderContrast<3||r.edge<3))||r.opacity!==1||r.bg[3]!==255)
            bad.push({id:r.id,text:r.text,paintedText:r.paintedText,icon:r.iconContrast,paintedIcon:r.paintedIcon,border:r.border,borderContrast:r.borderContrast,edge:r.edge,opacity:r.opacity,bg:r.bg,paint:r.paint});
        if(r.id.includes('focus')&&(r.outline<2||r.focus<3))bad.push({id:r.id,outline:r.outline,focus:r.focus});
    }
    assert.deepEqual(bad,[],at);
}
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+server.address().port;
    const tmp=fs.mkdtempSync(path.join(process.env.OV_BROWSER_TMP||os.tmpdir(),'small-actions-'));let browser;
    const shots=process.env.OV_SMALL_ACTIONS_SHOTS, stage=process.env.OV_SMALL_ACTIONS_STAGE||'after';
    try {
        browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        const wikiRows=[];
        for(const width of [390,1280]){
            const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width,height:540});
            await p.goto(base+'/wiki',{quietMs:80,minMs:50,maxMs:5000});
            await p.evaluate("document.documentElement.dataset.themeMode='dark';document.documentElement.style.colorScheme='dark'");
            const {rows,shot}=await measure(p);wikiRows.push(...rows);
            if(shots){fs.mkdirSync(shots,{recursive:true});fs.writeFileSync(path.join(shots,`wiki-${stage}-${width}.png`),Buffer.from(shot,'base64'));}
            console.log('Wiki synthetic '+stage+' '+width+': '+rows[0].text.toFixed(2)+':1, '+JSON.stringify(rows[0].paint));
            await p.close();await ctx.dispose();
        }
        verify(wikiRows,'Wiki split pair');
        let lowText=99,lowIcon=99,lowBorder=99,lowEdge=99,lowFocus=99,total=0;
        for(const width of [390,1280]){
            const ctx=await browser.newContext(),p=await h.openPage(browser,ctx,{width,height:width===390?1400:900});
            await p.goto(base+'/',{quietMs:80,minMs:50,maxMs:5000});
            await p.evaluate('document.body.tabIndex=-1;document.body.focus()');
            await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
            await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
            assert.equal(await p.evaluate("document.activeElement.dataset.probe"),'save/normal','keyboard reaches Save');
            assert.equal(await p.evaluate("document.activeElement.matches(':focus-visible')"),true,'keyboard shows focus');
            await p.evaluate('document.activeElement.blur();document.documentElement.classList.add("ov-theme-fade")');
            assert.ok(await p.evaluate("[...document.querySelectorAll('[data-probe], [data-probe] span, [data-probe] svg')].every(x=>getComputedStyle(x).transitionProperty==='transform')"),'theme fades cannot split the label and surface');
            await p.evaluate('document.documentElement.classList.remove("ov-theme-fade")');await forceStates(p);
            const fixtures=BUILTIN_THEMES.map(t=>({name:t.slug,mode:t.mode,variables:t.variables,explicit:true}));
            for(const mode of ['light','dark'])for(const [name,variables] of [
                ['only-card',{'--bg-card':mode==='light'?'#1a2030':'#f5f6fb'}],
                ['only-text',{'--text-primary':mode==='light'?'#f5f6fb':'#1a2030'}],
                ['neither',{}],
                ['transparent-card',{'--bg-card':'rgba(180,190,210,.15)','--bg-primary':'linear-gradient(90deg,#fff,#000)'}],
            ]) fixtures.push({name:name+'-'+mode,mode,variables,explicit:false});
            for(const f of fixtures){
                await p.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:f.explicit?(f.mode==='dark'?'light':'dark'):f.mode}]});
                await p.evaluate(setup(f.variables,f.mode,f.explicit));const {rows}=await measure(p);
                assert.equal(rows.length,states.length*5,'all controls/states measured');
                if(width===390) for(const r of rows) {assert.equal(r.pointer,true,'touch fixture'); assert.ok(r.box[2]-r.box[0]>=43.9&&r.box[3]-r.box[1]>=43.9,width+'/'+f.name+'/'+r.id+' touch target '+r.box);}
                verify(rows,width+'/'+f.name);
                if(f.explicit) for(const q of await p.evaluate(quietRow)) assert.ok(q.text>=4.5&&q.plate&&q.line===0&&(width!==390||q.h>=43.9),width+'/'+f.name+' a card\'s own row '+JSON.stringify(q));
                for(const r of rows.filter(r=>r.id.endsWith('/normal'))){if(f.explicit)assert.equal(r.scheme,f.mode,width+'/'+f.name+' mode');assert.equal(r.paint[0]<128,f.mode==='dark',width+'/'+f.name+' painted mode');}
                total+=rows.length;
                for(const r of rows){lowText=Math.min(lowText,r.text,r.paintedText);lowIcon=Math.min(lowIcon,r.iconContrast,r.paintedIcon);lowBorder=Math.min(lowBorder,r.borderContrast);lowEdge=Math.min(lowEdge,r.edge);if(r.id.includes('focus'))lowFocus=Math.min(lowFocus,r.focus);}
                assert.equal(await p.evaluate('document.documentElement.scrollWidth<=innerWidth'),true,width+'/'+f.name+' no overflow');
            }
            await p.close();await ctx.dispose();
        }
        console.log('small-actions-contrast-chrome: '+total+' painted buttons in '+BUILTIN_THEMES.length+' themes plus partial/transparent palettes at 390/1280; text='+lowText.toFixed(2)+' icon='+lowIcon.toFixed(2)+' border='+lowBorder.toFixed(2)+' boundary='+lowEdge.toFixed(2)+' focus='+lowFocus.toFixed(2));
    } finally{if(browser)await browser.close();server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
