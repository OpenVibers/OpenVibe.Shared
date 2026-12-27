'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const http = require('node:http'), os = require('node:os'), h = require('../browser-harness');
const files = require('../files');
assert.ok(files.BROWSER.includes('ov-phone-deck.js'), 'the phone deck is served');
assert.ok(files.STYLES.includes('ov-phone-deck.css'));
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('phone-deck-mute-stays-visible-chrome: skipped (no Chrome)'); process.exit(0);
}
const part = (id, name) => ({id, name, kind:'button', pressed:true, required:id==='mute', min:{w:1,h:1},
    styles:{tints:['surface','text'],shapes:['square'],label:true}, bindings:{keys:[],gamepad:[]}});
const catalog = {id:'sample.controls',name:'Sample',version:1,devices:['phone'],grid:{columns:{phone:4},cell_px:{phone:44}},
    theme_tokens:['surface','text'],parts:[...Array.from({length:8},(_,i)=>part('sample'+i,'Sample '+i)),part('mute','Mute')]};
const id = 'lay_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-phone-deck.css">
<main></main><script src="/ov-arrange-core.js"></script><script src="/ov-phone-deck.js"></script><script>
let cat=${JSON.stringify(catalog)}, calls=[], fail=true, pause;const q=s=>document.querySelector(s);
function start(w=true){return OVPhoneDeck.mount(q('main'),{catalog:()=>cat,post:w?async(path,body)=>{
    calls.push({path,body});if(pause)await pause;
    if(path.endsWith('/activate')){if(fail)throw Error();return {id:'${id}',active:true}}
    return {...body.layout,id:'${id}',active:false};
}:null})} let handle=start();const pick=v=>{q('select').value=v;q('select').dispatchEvent(new Event('change'))};
const msg=()=>q('[role=status]').textContent;</script>`;
const server = http.createServer((req,res)=>{
    const file=req.url.slice(1);
    if(!file){res.setHeader('content-type','text/html');return res.end(page);}
    if(!['ov-phone-deck.css','ov-phone-deck.js','ov-arrange-core.js'].includes(file)){res.writeHead(404);return res.end();}
    res.setHeader('content-type',file.endsWith('.css')?'text/css':'application/javascript');
    res.end(fs.readFileSync(path.join(__dirname,'..',file)));
});
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    let browser; const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-phone-'));
    try {
        browser=await h.launch({tmpDir});
        for(const width of [390,1280]) for(const theme of ['light','dark']){
            const context=await browser.newContext(),p=await h.openPage(browser,context,{width,height:800});
            try {
                await p.goto('http://127.0.0.1:'+server.address().port+'/');
                await p.evaluate(`document.documentElement.style.colorScheme='${theme}';document.documentElement.dataset.ovMotion='full'`);
                for(const preset of ['big','contrast','calm']){
                    const v=await p.evaluate(`pick('${preset}');(()=>{const list=q('.ov-phone-deck-cards'),m=q('[data-part=mute]');
                        list.scrollTop=list.scrollHeight; const r=m.getBoundingClientRect(),b=list.getBoundingClientRect();
                        return [m.textContent,Math.abs(r.top-b.top)<=1,r.height,document.documentElement.scrollWidth<=innerWidth,
                            getComputedStyle(m).animationName,calls.length,getComputedStyle(m).borderTopWidth]})()`);
                    assert.deepEqual(v.slice(0,2),['Mute',true]);assert.ok(v[2]>=(preset==='big'?64:44));
                    assert.equal(v[3],true);assert.equal(v[5],0);
                    if(preset==='calm')assert.equal(v[4],'none');
                    if(preset==='contrast')assert.equal(v[6],'2px');
                }
                await p.evaluate("q('select').focus()");
                for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                assert.equal(await p.evaluate("document.activeElement.getAttribute('aria-label')"),'Scroll sample controls');
                for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                assert.equal(await p.evaluate('document.activeElement.textContent'),'Use this layout');
                if(width===390){
                    const at=await p.evaluate("(()=>{const r=q('button').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at]});
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                } else for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''});
                const deadline=Date.now()+3000;
                while(Date.now()<deadline && !/not confirmed/.test(await p.evaluate('msg()'))) await new Promise(r=>setTimeout(r,15));
                assert.match(await p.evaluate('msg()'),/not confirmed/,JSON.stringify([width,theme,await p.evaluate("[calls.length,document.activeElement.tagName,q('button').disabled,q('button').getBoundingClientRect().toJSON()]")]));
                assert.deepEqual(await p.evaluate('calls.map(c=>c.path)'),['/api/v1/me/layouts','/api/v1/me/layouts/'+id+'/activate']);
                assert.deepEqual(await p.evaluate('calls[1].body'),{catalog});
                assert.equal(await p.evaluate('OVArrangeCore.validate(cat,calls[0].body.layout).ok'),true);
                await p.evaluate("fail=false;q('button').click()");
                assert.equal(await p.evaluate('msg()'),'Your phone layout is active.');
                assert.equal(await p.evaluate('calls.length'),3,'retry reuses saved draft');
                assert.deepEqual(await p.evaluate(`(()=>{const deck=document.createElement('section');document.body.append(deck);
                    for(const part of cat.parts){const n=document.createElement('button');n.dataset.ovPart=part.id;deck.append(n);}
                    const mute=deck.lastChild, cleanup=OVPhoneDeck.present(deck,{catalog:cat,layout:calls[0].body.layout});
                    const state=[deck.dataset.phoneDeckPreset,getComputedStyle(mute).position,mute===deck.lastChild];
                    cleanup();mute.hidden=true;state.push(OVPhoneDeck.present(deck,{catalog:cat,layout:calls[0].body.layout})===null);
                    deck.remove();return state;})()`),['calm','sticky',true,true]);
                await p.evaluate("pick('big');cat.version++;q('button').click()");
                assert.match(await p.evaluate('msg()'),/Check the new preview/);
                assert.equal(await p.evaluate('calls.length'),3);
                await p.evaluate("pause=new Promise(r=>window.resume=r);q('button').click();cat.version++;resume()");
                assert.equal(await p.evaluate('calls.length'),4,'changed catalog during save cannot activate');
                await p.evaluate("handle.destroy();handle=start(false)");
                assert.equal(await p.evaluate("q('button').disabled"),true);
                await p.evaluate("handle.destroy();cat.parts=cat.parts.filter(x=>x.id!=='mute');handle=start()");
                assert.equal(await p.evaluate("q('button').disabled"),true);
            } finally {await p.close();await context.dispose();}
        }
        console.log('phone deck: 390/1280 light/dark, three presets, pinned Mute, touch/keyboard, stale catalog and retry passed');
    } finally {if(browser)await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
