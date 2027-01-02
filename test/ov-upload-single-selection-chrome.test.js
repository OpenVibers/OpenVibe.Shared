'use strict';
// Real picker, invented tiny files and deferred duplicate callbacks only.
// No disk file selection, upload, network request or user data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required for single upload picker');
    console.log('ov-upload-single-selection-chrome: skipped (no Chrome)'); process.exit(0);
}
const root = path.join(__dirname, '..');
const css = ['kit.css', 'ov-upload.css'].map(f => fs.readFileSync(path.join(root,f),'utf8')).join('\n');
const script = fs.readFileSync(path.join(root,'ov-upload.js'));
const fixture = `
const file = (name) => new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2p0AAAAASUVORK5CYII='), c => c.charCodeAt(0))],name,{type:'image/png'});
const A=file('A.png'), B=file('B.png');
const originalCreate=URL.createObjectURL.bind(URL), originalRevoke=URL.revokeObjectURL.bind(URL);
const made=[], revoked=[];
URL.createObjectURL=f=>{const u=originalCreate(f);made.push(u);return u;};
URL.revokeObjectURL=u=>{revoked.push(u);originalRevoke(u);};
const choice={file:null,again:false,dups:[],uses:[],removed:[]}, pending={}, waits={};
const pick=OVUpload.picker(document.querySelector('#single'),{
    accept:'image/png', onFile(f,row){
        choice.file=f.name; choice.again=false;
        waits[f.name]=OVUpload.preflight(f,()=>new Promise(ok=>pending[f.name]=ok),row,{
            onDuplicate(){choice.dups.push(f.name);},
            onAgain(){choice.again=true;},
            onUse(){choice.uses.push(f.name);}
        });
    },
    onRemove(f){choice.removed.push(f.name);choice.file=null;choice.again=false;}
});
const names=p=>[...p.rows.querySelectorAll('.ov-upload__file strong')].map(e=>e.textContent);
function select(p,f){const d=new DataTransfer();d.items.add(f);p.input.files=d.files;p.input.dispatchEvent(new Event('change'));}
function drop(root,f){const d=new DataTransfer();d.items.add(f);root.dispatchEvent(new DragEvent('drop',{dataTransfer:d,cancelable:true}));}
function answer(name){pending[name]({object:{date:'2026-11-10',address:'#fixture'}});return waits[name];}
function buttons(row){return [...row.querySelectorAll('button')].filter(b=>b.textContent==='Upload again'||b.textContent==='Use that one');}
window.selectA=()=>select(pick,A);
window.selectB=()=>drop(pick.rows.parentNode,B);
window.ready=name=>!!pending[name];
window.resolve=answer;
window.holdA=()=>{window.old=buttons(pick.rows.firstElementChild);};
window.oldChoice=()=>{old.forEach(b=>b.click());return {rows:names(pick),again:choice.again,uses:choice.uses,removed:choice.removed,revoked:revoked.length,file:choice.file};};
window.readNow=()=>({rows:names(pick),dups:choice.dups,removed:choice.removed,revoked:revoked.length,made:made.length,again:choice.again,file:choice.file});
window.many=()=>{const removed=[], box=document.createElement('div'), m=OVUpload.picker(box,{multiple:true,onRemove:f=>removed.push(f.name)});m.add([A,B]);const before=names(m);m.rows.firstElementChild.querySelector('.ov-upload__remove').click();return {before,after:names(m),removed};};
window.detached=async()=>{const box=document.createElement('div'), seen=[];let done;const p=OVUpload.picker(box,{onFile(f,row){done=OVUpload.preflight(f,async()=>({object:{date:'2026-11-10'}}),row,{onDuplicate:()=>seen.push(f.name)});}});p.add([A]);await done;const actions=buttons(p.rows.firstElementChild).length;p.rows.firstElementChild.querySelector('.ov-upload__remove').click();return {seen,actions};};
window.activeAgain=()=>buttons(pick.rows.firstElementChild).find(b=>b.textContent==='Upload again');
`;
const server = http.createServer((req,res)=>{
    const url=new URL(req.url,'http://fixture');
    if(url.pathname==='/upload.js'){res.setHeader('Content-Type','text/javascript');return res.end(script);}
    const theme=BUILTIN_THEMES.find(t=>t.id===url.searchParams.get('theme')) || BUILTIN_THEMES[0];
    const vars=Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';');
    res.setHeader('Content-Type','text/html');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'; form-action 'none'");
    res.end('<!doctype html><html data-ov-motion="off" style="'+vars+'"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{padding:16px;margin:0;font:16px system-ui;background:var(--bg-primary);color:var(--text-primary)}'+css+'</style><body><div id="single"></div><script src="/upload.js"></script><script>'+fixture+'</script></body></html>');
});
(async()=>{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const browser=await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const errors=[];
    try {
        for(const width of [390,1280])for(const theme of ['paper','vibe']){
            const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width,height:844,block:['https://*']});
            const label=width+' '+theme;
            try {
                await p.send('Emulation.setTouchEmulationEnabled',{enabled:width===390,maxTouchPoints:1});
                const page='http://127.0.0.1:'+server.address().port+'/?theme='+theme;
                await p.goto(page);
                await p.evaluate('selectA()');await h.eventually(async()=>assert.ok(await p.evaluate('ready("A.png")')));
                await p.evaluate('resolve("A.png")');await p.evaluate('holdA()');
                await p.evaluate('selectB()');await h.eventually(async()=>assert.ok(await p.evaluate('ready("B.png")')));
                await p.evaluate('resolve("B.png")');
                assert.deepEqual(await p.evaluate('oldChoice()'),{rows:['B.png'],again:false,uses:[],removed:['A.png'],revoked:1,file:'B.png'},label+' only B owns the actions');
                await p.evaluate('activeAgain().scrollIntoView({block:"center"})');
                const hit=await p.evaluate('(()=>{const b=activeAgain(),r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b,wide:document.documentElement.scrollWidth>innerWidth}})()');
                assert.ok(hit.hit&&!hit.wide,label+' current choice reachable, no sideways scroll');
                if(width===390){
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:hit.x,y:hit.y}]});
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                }else{
                    await p.evaluate('activeAgain().focus()');
                    assert.ok(await p.evaluate('document.activeElement===activeAgain()'),label+' keyboard focus');
                    await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
                    await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                }
                assert.equal(await p.evaluate('readNow().again'),true,label+' only the current button works');
                await p.evaluate('document.querySelector(".ov-upload__remove").click()');
                let state=await p.evaluate('readNow()');assert.deepEqual([state.rows,state.removed,state.revoked,state.made],[[],['A.png','B.png'],2,2],label+' removes and revokes exactly once');
                assert.deepEqual(await p.evaluate('many()'),{before:['A.png','B.png'],after:['B.png'],removed:['A.png']},label+' multiple still preserves the other row');
                assert.deepEqual(await p.evaluate('detached()'),{seen:['A.png'],actions:2},label+' a detached but current picker can preflight');
                await p.goto(page);
                await p.evaluate('selectA()');await h.eventually(async()=>assert.ok(await p.evaluate('ready("A.png")')));
                await p.evaluate('selectB()');await h.eventually(async()=>assert.ok(await p.evaluate('ready("B.png")')));
                await p.evaluate('resolve("B.png")');await p.evaluate('resolve("A.png")');
                state=await p.evaluate('readNow()');assert.deepEqual([state.rows,state.dups,state.file,state.again],[['B.png'],['B.png'],'B.png',false],label+' late preflight cannot change B');
            }catch(e){errors.push(e.message);}finally{await p.close();await ctx.dispose();}
        }
        assert.equal(errors.length,0,errors.join('\n'));
        console.log('ov-upload-single-selection-chrome: four viewport/theme cases, replacement, late preflight, current choice, removal, multiple and detached controls passed');
    }finally{await browser.close();await new Promise(ok=>server.close(ok));}
})().catch(e=>{console.error(e);process.exitCode=1});
