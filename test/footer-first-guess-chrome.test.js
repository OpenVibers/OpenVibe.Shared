'use strict';
// First-visit footer height: real printed footer and CSS, no footer script, accounts, links to real
// sites or external resources. The browser's folded/open geometry is measured on local HTML.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const { footer } = require('../frame');
const { BUILTIN_THEMES } = require('../builtin-themes');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'footer.css'), 'utf8');
assert.ok(!/url\s*\(|@import/i.test(css), 'footer CSS has no resource loads');
const fold = fs.readFileSync(path.join(root, 'ov-fold-first.js'), 'utf8');
assert.ok(fold.includes("min-height:var(--ov-fold-guess,600px)"), 'the first-visit rule uses the CSS guess');
const cases = ['rent', 'wiki', 'trade', 'news'];
function page(site, theme) {
    const t = BUILTIN_THEMES.find(x => x.id === theme);
    const vars = Object.entries(t.variables).map(([k,v]) => k+':'+v).join(';');
    // An explicit empty Frame triggers the normal built-in directory; no discovery or runtime fetch.
    const { document } = parseHTML(footer({ service: site, variant: 'full', pulse: false, structuredData: false, _frame: { footer: {} } }));
    const f = document.querySelector('footer');
    for (const a of f.querySelectorAll('a')) a.setAttribute('href', '#local');
    for (const n of f.querySelectorAll('script,link,img,iframe,object,embed,video,audio,source,use')) n.remove();
    assert.ok(!/\bsrc=|\bhref=["']https?:/i.test(f.outerHTML), 'only inert local markup is served');
    return `<!doctype html><html data-ov-folding data-theme="${theme}" data-ov-motion="off" style="${vars};color-scheme:${t.mode}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'">
<style>body{margin:0}main{height:2200px}
${css}
@media screen{html[data-ov-folding] [data-ov-fold]:not([data-ov-open])>*{display:none!important}html[data-ov-folding] [data-ov-fold]:not([data-ov-open]){box-sizing:border-box;min-height:var(--ov-fold-guess,600px)}}
</style></head><body><main></main>${f.outerHTML}
<script>window.measure=()=>{const f=document.querySelector('footer');return{h:Math.round(f.getBoundingClientRect().height),guess:parseFloat(getComputedStyle(f).getPropertyValue('--ov-fold-guess')),page:document.documentElement.scrollHeight,wide:document.documentElement.scrollWidth>innerWidth,coarse:matchMedia('(pointer:coarse)').matches}};</script></body></html>`;
}
(async()=>{
    if(process.env.OV_SKIP_BROWSER==='1'||!h.findChrome()){console.log('footer-first-guess-chrome: skipped'); if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('Chrome required');return;}
    let browser;
    const rows=[];
    try{
        browser=await h.launch({args:['--no-proxy-server','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        for(const [width,touch] of [[390,true],[1199,false],[1200,false],[1280,false],[1920,false],[1280,true]])for(const theme of ['paper','vibe'])for(const site of cases){
            const ctx=await browser.newContext();
            try{
                const p=await h.openPage(browser,ctx,{width,height:844,block:['http://*/*','https://*/*']});
                // Use an inert data URL; no HTTP document, styles, or scripts are requested.
                await p.goto('data:text/html;base64,'+Buffer.from(page(site,theme)).toString('base64'),{maxMs:6000});
                if(touch)await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                const folded=await p.evaluate('measure()');
                await p.evaluate("document.querySelector('footer').setAttribute('data-ov-open','')");
                const opened=await p.evaluate('measure()');
                assert.equal(folded.coarse,touch,'pointer fixture');
                assert.equal(folded.h,folded.guess,'the first fold reserves its CSS guess');
                assert.equal(folded.wide,false,'folded no overflow');assert.equal(opened.wide,false,'open no overflow');
                rows.push({width,touch,theme,site,guess:folded.guess,open:opened.h,delta:folded.page-opened.page});
            }finally{await ctx.dispose();}
        }
        for(const [width,touch] of [[390,true],[1199,false],[1200,false],[1280,false],[1920,false],[1280,true]]){
            const selected=rows.filter(r=>r.width===width&&r.touch===touch);
            console.log(width, touch?'touch':'non-touch', selected.map(r=>r.guess+'/'+r.open+'/'+r.delta).join(' '));
        }
        for(const r of rows){
            if(r.width===390)assert.equal(r.guess,1060);
            else if(r.width===1199)assert.equal(r.guess,620);
            else if(r.touch)assert.equal(r.guess,520);
            else assert.ok(Math.abs(r.guess-r.open)<Math.abs(520-r.open),'the local open footer is closer to the new desktop guess');
            assert.equal(r.delta,r.guess-r.open,'the page pays exactly the difference in footer height');
        }
        // Historical measured 1280 fine-pointer heights in docs/fold.md were 454–515px.
        // Keep the entire documented range within 35px of the first-visit guess (was up to 66px).
        for(const r of rows.filter(r=>r.width===1280&&!r.touch))assert.ok(Math.max(Math.abs(r.guess-454),Math.abs(r.guess-515))<=35,`1280 first-visit guess ${r.guess} is too far from the measured range`);
    }finally{if(browser)await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
