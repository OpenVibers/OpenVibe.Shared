'use strict';
// The actual menu mark, including its close state, must remain readable on a custom pale accent.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../theme-sync');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('navbar-orb-custom-accent-contrast-chrome: skipped (no Chrome)'); process.exit(0);
}
const css = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
const navbar = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
function html(theme) {
    const vars = Object.entries(theme.variables).map(([k,v]) => k + ':' + v).join(';').replace(/"/g, '&quot;');
    return '<!doctype html><html data-theme-mode="' + theme.mode + '" data-ov-motion="off" style="' + vars + '"><head>' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:">' +
        '<style>' + css + '\nbody{margin:0;background:var(--bg-primary);color:var(--text-primary)} #fixture{position:relative;display:flex;padding:48px} </style></head>' +
        '<body><div class="openvibe-navbar" id="fixture"><button class="ovnav-orb" aria-label="Menu" aria-expanded="false"></button></div>' +
        '<script>' + navbar.replace(/<\/script/gi, '<\\/script') + '</script><script>const b=document.querySelector(".ovnav-orb");b.innerHTML=OpenVibeOrb.svg(30);b.onclick=()=>b.setAttribute("aria-expanded",String(b.getAttribute("aria-expanded")!=="true"));</script></body></html>';
}
// Determine visible pixel centres inside the actual path's white stroke, then remove just the strokes
// for a screenshot of the real gradient behind those pixels.
const points = `(() => {
    const all=[];
    for(const v of document.querySelectorAll('.ovmb-v')) {
        const m=v.getScreenCTM(), inv=m.inverse(), box=v.getBoundingClientRect(), s=getComputedStyle(v);
        const pad=Number.parseFloat(s.strokeWidth)*Math.max(Math.hypot(m.a,m.b),Math.hypot(m.c,m.d));
        for(let y=Math.floor(box.top-pad);y<Math.ceil(box.bottom+pad);y++) for(let x=Math.floor(box.left-pad);x<Math.ceil(box.right+pad);x++) {
            if(v.isPointInStroke(new DOMPoint(x+.5,y+.5).matrixTransform(inv))) all.push([x,y]);
        }
    }
    return all;
})()`;
const contrast = (shot, points) => `(async () => {
    const img=new Image();img.src='data:image/png;base64,${shot}';await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const lum=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    return ${JSON.stringify(points)}.reduce((min,[x,y])=>Math.min(min,1.05/(lum([...ctx.getImageData(x,y,1,1).data])+.05)),Infinity);
})()`;
(async () => {
    const browser=await h.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    const measured=[];
    try {
        for(const width of [390,1280]) for(const slug of ['paper','vibe']) {
            const context=await browser.newContext(), p=await h.openPage(browser,context,{width,height:320,block:['http://*','https://*']});
            try {
                await p.send('Emulation.setTouchEmulationEnabled',{enabled:width===390,maxTouchPoints:1});
                await p.goto('data:text/html;base64,'+Buffer.from(html(BUILTIN_THEMES.find(t=>t.slug===slug))).toString('base64'));
                assert.equal(await p.evaluate('document.querySelectorAll(".ovmb-v").length'),2);
                for(const accent of ['#ffffff','#ffff00','#eeeeee','#3b82f6','#101010']) {
                    await p.evaluate(`document.documentElement.style.setProperty('--accent',${JSON.stringify(accent)})`);
                    for(const open of [false,true]) {
                        if(open) {
                            const pos=await p.evaluate(`(() => {const r=document.querySelector('.ovnav-orb').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
                            if(width===390) {
                                await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos]});
                                await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                            } else {
                                await p.evaluate('document.querySelector(".ovnav-orb").focus()');
                                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'});
                                await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                            }
                        } else await p.evaluate('document.querySelector(".ovnav-orb").setAttribute("aria-expanded","false")');
                        const label=[width,slug,accent,open?'close':'rest'].join(' ');
                        assert.equal(await p.evaluate('document.querySelector(".ovnav-orb").getAttribute("aria-expanded")'),String(open),label);
                        const xy=await p.evaluate(points);
                        assert.ok(xy.length>=8,label+' actual stroke pixel centres');
                        assert.ok(await p.evaluate('[...document.querySelectorAll(".ovmb-v")].every(v=>getComputedStyle(v).stroke==="rgb(255, 255, 255)")'),label+' white mark');
                        await p.evaluate('document.querySelectorAll(".ovmb-v").forEach(v=>v.style.opacity="0")');
                        const image=(await p.send('Page.captureScreenshot',{format:'png'})).data;
                        const ratio=await p.evaluate(contrast(image,xy));
                        await p.evaluate('document.querySelectorAll(".ovmb-v").forEach(v=>v.style.opacity="")');
                        measured.push([label,ratio]);
                    }
                }
            } finally { await p.close();await context.dispose(); }
        }
    } finally { await browser.close(); }
    assert.equal(measured.length,40);
    const failed=measured.filter(([,ratio])=>ratio<3);
    assert.equal(failed.length,0,JSON.stringify(failed.map(([label,r])=>[label,+r.toFixed(2)])));
    console.log('navbar-orb-custom-accent-contrast-chrome: 40 real painted states; least contrast '+Math.min(...measured.map(x=>x[1])).toFixed(2)+':1');
})().catch(e=>{console.error(e);process.exitCode=1});
