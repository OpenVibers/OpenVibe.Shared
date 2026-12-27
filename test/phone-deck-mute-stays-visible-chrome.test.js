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
                            getComputedStyle(q('[data-part=sample0]')).animationName,calls.length,getComputedStyle(m).borderTopWidth,
                            getComputedStyle(m).animationName]})()`);
                    assert.deepEqual(v.slice(0,2),['Mute',true]);assert.ok(v[2]>=(preset==='big'?64:44));
                    assert.equal(v[3],true);assert.equal(v[5],0);
                    // Measure a card that animates: Mute never does, so it cannot show what Reduced motion removes.
                    assert.equal(v[4],preset==='calm'?'none':'ov-phone-deck-in',preset);assert.equal(v[7],'none');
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
        // present() on its own page: the preset is read from the saved parts, so a Network rename keeps it.
        const context=await browser.newContext(),p=await h.openPage(browser,context,{width:390,height:800});
        try {
            await p.goto('http://127.0.0.1:'+server.address().port+'/');
            const saved=await p.evaluate(`(async()=>{fail=false;const out={};for(const k of ['big','contrast','calm']){
                pick(k);const n=calls.length;q('button').click();await new Promise(r=>setTimeout(r,0));
                if(msg()!=='Your phone layout is active.')throw Error(k+': '+msg());out[k]=calls[n].body.layout;}return out})()`);
            const run=(layout,c='cat')=>p.evaluate(`(()=>{const st=document.createElement('style');
                st.textContent='@keyframes product-pulse{to{opacity:.9}}[data-ov-part]{animation:product-pulse 1s infinite}';
                const deck=document.createElement('section');document.body.append(st,deck);
                for(const part of cat.parts){const n=document.createElement('button');n.dataset.ovPart=part.id;n.textContent=part.name;deck.append(n);}
                const mute=deck.lastChild;let cleanup;
                try{cleanup=OVPhoneDeck.present(deck,{catalog:${c},layout:${JSON.stringify(layout)}});}catch(e){deck.remove();st.remove();return 'threw '+e.message}
                const out=cleanup?[deck.dataset.phoneDeckPreset,mute.classList.contains('ov-phone-deck-active-mute'),
                    getComputedStyle(mute).position,mute.getBoundingClientRect().top===deck.getBoundingClientRect().top,
                    getComputedStyle(deck.firstChild).animationName]:null;
                if(cleanup){cleanup();out.push(deck.className===''&&!mute.className&&!('phoneDeckPreset' in deck.dataset));}
                deck.remove();st.remove();return out;})()`);
            const renamed=(layout,name)=>({...layout,name,id:'${id}',revision:2,active:true});
            assert.deepEqual(await run(saved.contrast),['contrast',true,'sticky',true,'product-pulse',true]);
            assert.deepEqual(await run(renamed(saved.contrast,'Night layout')),['contrast',true,'sticky',true,'product-pulse',true],'rename-preserves-preset');
            assert.deepEqual(await run(renamed(saved.contrast,'Phone deck: Big targets')),['contrast',true,'sticky',true,'product-pulse',true],'a preset name does not switch the preset');
            assert.deepEqual(await run(renamed(saved.big,'Phone deck: Reduced motion')),['big',true,'sticky',true,'product-pulse',true]);
            assert.deepEqual(await run(renamed(saved.calm,'Quiet')),['calm',true,'sticky',true,'none',true],'Reduced motion stops a part that animates');
            const plain=await p.evaluate("({...OVArrangeCore.applyDefaults(cat,'phone'),name:'Phone deck: Big targets'})");
            assert.equal(await p.evaluate(`OVArrangeCore.validate(cat,${JSON.stringify(plain)}).ok`),true);
            assert.equal(await run(plain),null,'a layout the picker did not make is not presented by its name');
            const moved={...saved.contrast,parts:saved.contrast.parts.map(x=>x.id==='sample0'?{...x,place:{...x.place,w:2}}:x)};
            assert.equal(await run(moved),null,'a rearranged deck is the product\'s own layout again');
            assert.equal(await run(saved.contrast,'{...cat,parts:[null,...cat.parts]}'),null,'a malformed catalog is unavailable, not an error');
            await p.evaluate("handle.destroy();cat={...cat,parts:[null,...cat.parts]};handle=start()");
            assert.deepEqual(await p.evaluate("[q('button').disabled,msg()]"),[true,'This catalog does not offer a phone layout with Mute.']);
            // valid-catalog-colliding-preset-shapes: where two presets save the same parts, each stays selectable and the
            // deck shows every preset those parts are, so the one the person chose (Reduced motion above all) is never lost.
            const collide=[[64,['surface'],{big:'big contrast calm',contrast:'big contrast calm',calm:'big contrast calm'}],
                [44,['surface'],{big:'big',contrast:'contrast calm',calm:'contrast calm'}],
                [64,['surface','text'],{big:'big calm',contrast:'contrast',calm:'big calm'}]];
            for(const [cell,tints,expected] of collide){
                const rows=await p.evaluate(`(async()=>{handle.destroy();fail=false;pause=null;cat=${JSON.stringify(catalog)};
                    cat.grid.cell_px.phone=${cell};cat.theme_tokens=${JSON.stringify(tints)};
                    for(const x of cat.parts)x.styles.tints=${JSON.stringify(tints)};handle=start();const out={};
                    for(const k of ['big','contrast','calm']){pick(k);const n=calls.length,m=q('[data-part=mute]');
                        const row={sample:m&&m.textContent,use:!q('button').disabled,preview:q('.ov-phone-deck').dataset.preset};
                        q('button').click();await new Promise(r=>setTimeout(r,0));
                        row.calls=calls.length-n;row.msg=msg();row.layout=calls[n]&&calls[n].body.layout;
                        row.valid=!!row.layout&&OVArrangeCore.validate(cat,row.layout).ok;out[k]=row;}
                    return out})()`);
                for(const k of ['big','contrast','calm']){
                    const at=JSON.stringify([cell,tints,k]),row=rows[k];
                    assert.deepEqual([row.sample,row.use,row.calls,row.msg,row.valid],['Mute',true,2,'Your phone layout is active.',true],at);
                    assert.equal(row.preview,expected[k],at+' preview shows what the deck will get');
                    const shown=await run(renamed(row.layout,'Quiet'));
                    assert.ok(shown,at+' presented');
                    assert.equal(shown[0],expected[k],at);
                    assert.deepEqual(shown.slice(1,4),[true,'sticky',true],at);
                    if(expected[k].split(' ').includes('calm'))assert.equal(shown[4],'none',at+' Reduced motion stops a part that animates');
                    else assert.equal(shown[4],'product-pulse',at);
                }
            }
        } finally {await p.close();await context.dispose();}
        console.log('phone deck: 390/1280 light/dark, three presets, pinned Mute, touch/keyboard, stale catalog, retry, rename and malformed catalog passed');
    } finally {if(browser)await browser.close();server.close();fs.rmSync(tmpDir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
