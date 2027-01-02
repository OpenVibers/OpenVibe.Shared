'use strict';
// Author initials are 13px white letters, so every post hue must reach WCAG AA (4.5:1).
// Both CSS forms; real rendered author chips on an offline document, no remote images/requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../devblog');
const { BUILTIN_THEMES } = require('../builtin-themes');
const h = require('../browser-harness');
const rgb = (h,s,l) => { s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);return [0,8,4].map(n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1))); };
const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
const Y=rgb=>{const [r,g,b]=rgb.map(linear);return .2126*r+.7152*g+.0722*b;};
const contrast=(a,b)=>(Math.max(Y(a),Y(b))+.05)/(Math.min(Y(a),Y(b))+.05);
const sources = { 'inline CSS':D.CSS, 'generated CSS':fs.readFileSync(path.join(__dirname,'../devblog.css'),'utf8') };
for(const [name,css] of Object.entries(sources)) {
    const rule=/\.ovdb-author \.ovdb-face\{[^}]*background:hsl\(var\(--ovdb-h\) ([\d.]+)% ([\d.]+)%\);color:#fff;font-size:13px\}/.exec(css);
    assert.ok(rule,name+' actual initial rule');
    const measured=Array.from({length:360},(_,degree)=>[degree,contrast(rgb(degree,+rule[1],+rule[2]),[1,1,1])]);
    const worst=measured.reduce((a,b)=>a[1]<b[1]?a:b);
    assert.ok(worst[1]>=4.5,`${name}: worst hue ${worst[0]} is ${worst[1].toFixed(2)}:1, require 4.5:1`);
    console.log(`${name}: 360 hues, min ${worst[1].toFixed(3)}:1`);
}
const parseCSS = s=>{const m=s.match(/^rgb\((\d+(?:\.\d+)?), (\d+(?:\.\d+)?), (\d+(?:\.\d+)?)\)$/);assert.ok(m,s);return m.slice(1).map(Number).map(n=>n/255);};
(async()=>{
    if(!h.findChrome()){if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('Chrome required');console.log('devblog-author-initial-contrast: skipped (no Chrome)');return;}
    const hues=[0,60,120,180,240,300,359];
    const markup=hues.map(hue=>D.section({hue,heading:'Example',html:'<p>Text</p>',author:{name:'Example',url:'/fixture-author'}},{})).join('');
    const browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    let cells=0,min=Infinity;
    try {
        for(const [name,css] of Object.entries(sources))for(const width of [390,1280])for(const slug of ['paper','vibe']){
            const theme=BUILTIN_THEMES.find(t=>t.slug===slug);assert.ok(theme,slug);
            const vars=Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';');
            const html=`<!doctype html><html data-theme-mode="${theme.mode}" data-ov-motion="off" style="${vars}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><style>body{margin:0}${css}</style>${markup}</html>`;
            const context=await browser.newContext(),page=await h.openPage(browser,context,{width,height:900,block:['http://*','https://*']});
            try {
                await page.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'));
                const actual=await page.evaluate(`(()=>({rows:[...document.querySelectorAll('.ovdb-author .ovdb-face')].map(n=>{const s=getComputedStyle(n),r=n.getBoundingClientRect();return {hue:Number(n.closest('.ovdb').style.getPropertyValue('--ovdb-h')),fg:s.color,bg:s.backgroundColor,font:s.fontSize,text:n.textContent,w:r.width,h:r.height,link:n.closest('a')?.getAttribute('href')}}),overflow:document.documentElement.scrollWidth>innerWidth}))()`);
                assert.deepEqual(actual.rows.map(r=>r.hue),hues);assert.equal(actual.overflow,false);
                for(const row of actual.rows){const ratio=contrast(parseCSS(row.fg),parseCSS(row.bg));min=Math.min(min,ratio);assert.ok(ratio>=4.5,`${name} ${width} ${slug} ${row.hue}: ${ratio}`);assert.deepEqual([row.font,row.text,row.w,row.h,row.link],['13px','E',28,28,'/fixture-author']);}
                cells++;
            }finally{await page.close();await context.dispose();}
        }
    }finally{await browser.close();}
    assert.equal(cells,8);console.log(`devblog-author-initial-contrast: ${cells} viewport/theme/CSS cells × ${hues.length} real chips, min ${min.toFixed(3)}:1`);
})().catch(e=>{console.error(e);process.exitCode=1;});
