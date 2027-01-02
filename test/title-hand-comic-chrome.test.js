'use strict';
// Render the actual devblog post and card with the comic in both themes and viewports.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const h = require('../browser-harness'), H = require('../title-hand'), D = require('../devblog');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('title-hand-comic-chrome: skipped (no Chrome)'); process.exit(0);
}
const css = fs.readFileSync(path.join(__dirname,'../devblog.css'),'utf8');
const post = { title:'A new scene', url:'/p/comic', art:{scene:'comic',words:{text:'Hello there!|Meet the new scene.',caption:'Meanwhile, on the page',sfx:'POP!'}} };
const long = H.art({scene:'comic',words:{text:'W'.repeat(48),caption:'M'.repeat(38),sfx:'W'.repeat(12)},title:'Long words'});
const paper = (theme,motion) => '<!doctype html><html data-theme-mode="'+theme+'" data-ov-motion="'+motion+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><style>'+css+
    '\nbody{margin:0;background:'+(theme==='light'?'#fff':'#111')+';color:'+(theme==='light'?'#17202c':'#eee')+';font:16px system-ui}main{padding:10px}#long svg{display:block;width:min(100%,560px);height:auto}</style></head><body><main>'+
    D.postHead(post)+'<ul class="ovdb-grid">'+D.card(post)+'</ul><div id="long">'+long+'</div></main></body></html>';
const probe = `(() => {
    const svg=document.querySelector('.ovdb-head-art svg.ovth-comic'), card=document.querySelector('.ovdb-card'), plain=card.querySelector('svg.ovth-comic'), long=document.querySelector('#long svg');
    const burst=svg.querySelector('[data-ovth-comic="burst"]').closest('.ovth-in');
    const anims=document.getAnimations().filter(a=>svg.contains(a.effect.target)), b=anims.find(a=>a.effect.target===burst);
    const bbox=el=>{const v=el.viewBox.baseVal;return Array.from(el.querySelectorAll('[data-ovth-comic]')).every(g=>{const r=g.getBBox();return r.width>0&&r.height>0&&r.x>=v.x&&r.y>=v.y&&r.x+r.width<=v.x+v.width&&r.y+r.height<=v.y+v.height})};
    const a=card.querySelector('a[href="/p/comic"]');
    return {cardStill:!plain.classList.contains('ovth-live'), cardAnimations:document.getAnimations().filter(a=>plain.contains(a.effect.target)).length,
        cardLink:!!a, focusable:svg.querySelectorAll('a,button,input,[tabindex]').length,
        overflow:document.documentElement.scrollWidth>innerWidth,bounds:bbox(plain)&&bbox(long),count:anims.length,
        last:b?b.effect.getComputedTiming().delay:null,others:Math.max(0,...anims.filter(a=>a!==b).map(a=>a.effect.getComputedTiming().endTime)),
        end:b?b.effect.getComputedTiming().endTime:null, opacity:getComputedStyle(burst).opacity,
        heading:document.querySelector('.ovdb-sr')?.textContent};
})()`;
(async()=>{
    const browser=await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try{
        for(const width of [390,1280]) for(const theme of ['light','dark']) for(const motion of ['full','reduced','off']){
            const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width,height:900,block:['http://*','https://*']});
            const label=width+' '+theme+' '+motion;
            try{
                await p.goto('data:text/html;base64,'+Buffer.from(paper(theme,motion)).toString('base64'));
                const r=await p.evaluate(probe);
                assert.ok(r.cardStill && r.cardAnimations===0 && r.cardLink && r.focusable===0 && !r.overflow && r.bounds,label+' card and long art fit; no decorative focus targets');
                assert.equal(r.heading,post.title,label+' real heading kept');
                if(motion==='off') assert.deepEqual([r.count,r.opacity],[0,'1'],label+' finished without movement');
                else {
                    assert.ok(r.count>20 && r.last>=r.others-1 && r.end<=1601,label+' burst lands last inside motion budget: '+JSON.stringify(r));
                    await p.evaluate(`Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))`,5000);
                    const done=await p.evaluate(probe);
                    assert.deepEqual([done.count,done.opacity],[0,'1'],label+' still after completion');
                }
                if(width===390&&theme==='light'&&motion==='off'&&process.env.OV_COMIC_PREVIEW){
                    const shot=await p.send('Page.captureScreenshot',{format:'png'});
                    fs.writeFileSync(process.env.OV_COMIC_PREVIEW,Buffer.from(shot.data,'base64'));
                }
                console.log(label+': comic/post/card fit, burst arrives last or is still');
            }finally{await p.close();await ctx.dispose();}
        }
    }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
