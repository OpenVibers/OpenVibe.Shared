'use strict';
// Receipts and answers are real Kit renderers. Long status text and several ordinary buttons must fit the card,
// including when its own column is narrow on a desktop. No requests, forms, accounts or services are involved.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const kit = require('../kit');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('Chrome required');
    console.log('kit-result-actions-wrap-chrome: skipped (no Chrome)'); process.exit(0);
}
const css = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const styles = css('kit.css').replace(/^@import[^\n]*\n/, css('ov-small-actions.css') + '\n') + '\n' + css('kit-data.css');
const button = label => kit.button({ type: 'button', label, kind: 'quiet' });
const several = ['Copy the answer', 'Show the details', 'Save this example', 'Read the explanation'].map(button);
const longBadge = 'Ready for a very detailed review of these sample results';
const longWord = 'SampleResultLabel'.repeat(5);
const cards = [
    kit.receipt({ id: 'receipt', title: 'Receipt', body: '<p>Example receipt</p>', actions: several }),
    kit.answer({ id: 'answer', title: 'Answer', badge: { text: 'Ready' }, actions: several, body: '<p>Example answer</p>' }),
    kit.answer({ id: 'long-badge', title: 'Status', badge: { text: longBadge }, actions: [button('Details')] }),
    kit.receipt({ id: 'word-badge', title: 'Status', actions: [kit.badge(longWord), button('Details')] }),
    kit.answer({ id: 'long-action', title: 'Answer', actions: [button(longWord), button('Details')] }),
    kit.receipt({ id: 'icons', title: 'Icons', actions: Array.from({ length: 10 }, (_, i) => kit.iconButton({ type: 'button', icon: 'plus', label: 'Example ' + i })) }),
    kit.answer({ id: 'small', title: 'Short', badge: { text: 'Ready' }, actions: [button('Open')] }),
    `<div style="width:min(100%, 320px)">${kit.receipt({ id: 'narrow', title: 'Receipt', actions: several })}</div>`,
];
const PAGE = mode => `<!doctype html><html lang="en" data-theme-mode="${mode}" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${styles}
:root{color-scheme:${mode};${mode==='dark'?'--bg-primary:#111827;--bg-card:#1f2937;--text-primary:#f3f4f6;--text-muted:#cbd5e1;--border:#4b5563;--accent:#60a5fa':'--bg-primary:#fff;--bg-card:#f8fafc;--text-primary:#111827;--text-muted:#475569;--border:#94a3b8;--accent:#1d4ed8'}}
body{margin:0;padding:12px;font:16px system-ui;background:var(--ovk-bg);color:var(--ovk-text)}section{margin-bottom:14px}</style></head><body>${cards.join('')}<script>
window.presses=[]; document.addEventListener('click', e=>{const b=e.target.closest('button');if(b) presses.push(b.closest('section').id+':'+(b.getAttribute('aria-label')||b.textContent));});</script></body></html>`;
const MEASURE = `(() => [...document.querySelectorAll('section')].map(card=>{
    const c=card.getBoundingClientRect(), head=card.firstElementChild, children=[...head.children];
    const rect=e=>{const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
    const bounds=[...head.querySelectorAll('h2,.ovk-badge,.ovk-btn,.ovk-icon-btn')].map(el=>({text:el.textContent,...rect(el),contentFits:el.scrollWidth<=el.clientWidth+1}));
    const buttons=[...head.querySelectorAll('button')].map(rect);
    return {id:card.id,card:rect(card),head:rect(head),bounds,buttons,rows:new Set(buttons.map(b=>Math.round(b.top))).size,sameRow:Math.max(...children.map(e=>rect(e).top))<Math.min(...children.map(e=>rect(e).bottom)),overflow:card.scrollWidth-card.clientWidth};
}))()`;
async function physicalPress(p, id, index, touch) {
    const selector = '#' + id + ' button';
    const box = await p.evaluate(`(()=>{const b=document.querySelectorAll(${JSON.stringify(selector)})[${index}];b.scrollIntoView({block:'center',inline:'nearest'});const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,text:b.getAttribute('aria-label')||b.textContent,hit:b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};})()`);
    assert.ok(box.hit && box.w>=44 && box.h>=44, `${id}: reachable 44px action ${JSON.stringify(box)}`);
    if (touch) {
        await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x,y:box.y}]});
        await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
        // Navigate with real Tab from the document's start; do not merely call click or focus on the target.
        const n=await p.evaluate(`Array.from(document.querySelectorAll('button')).indexOf(document.querySelectorAll(${JSON.stringify(selector)})[${index}])`);
        await p.evaluate('document.activeElement.blur()');
        await p.evaluate('document.body.tabIndex=-1; document.body.focus()');
        for(let i=0;i<=n;i++){await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});}
        assert.equal(await p.evaluate(`document.activeElement===document.querySelectorAll(${JSON.stringify(selector)})[${index}]`),true,id+' Tab order');
        await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32,text:' '});
        await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    }
    await h.eventually(async()=>assert.equal(await p.evaluate('presses.at(-1)'),id+':'+box.text,id+' activated'));
}
(async()=>{
    const browser=await h.launch({tmpDir:fs.mkdtempSync(path.join(os.tmpdir(),'ov-kit-result-wrap-')),args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try {
        for(const width of [390,1280])for(const mode of ['dark','light']){
            const p=await h.openPage(browser,await browser.newContext(),{width,height:900});
            try {
                await p.goto('data:text/html;base64,'+Buffer.from(PAGE(mode)).toString('base64'));
                const data=await p.evaluate(MEASURE), where=width+' '+mode;
                const clipped=[];
                for(const card of data){
                    if(card.overflow>1) clipped.push(`${card.id}: card overflows by ${card.overflow}px`);
                    for(const b of card.bounds){
                        if(!(b.left>=card.card.left && b.right<=card.card.right && b.top>=card.card.top && b.bottom<=card.card.bottom && b.contentFits)) clipped.push(`${card.id}: clipped ${b.text.slice(0,24)} (${Math.round(b.left)}–${Math.round(b.right)} outside ${Math.round(card.card.left)}–${Math.round(card.card.right)} or text overflow)`);
                    }
                }
                assert.deepEqual(clipped,[],where+' result headers must not clip');
                for(const id of ['receipt','answer','icons','narrow']){
                    const d=data.find(c=>c.id===id);assert.equal(d.rows>1,width===390||id==='narrow',`${where} ${id}: wrap only as needed`);
                }
                assert.ok(data.find(c=>c.id==='small').sameRow,where+' short heading, badge and action stay together');
                assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'),true,where+' no sideways scroll');
                await physicalPress(p,'receipt',3,width===390);await physicalPress(p,'answer',3,width===390);
                if(width===390) await physicalPress(p,'icons',9,true);
                console.log(where+': '+data.map(c=>c.id+' '+c.rows+' action rows').join(', ')+'; all labels read, last actions reachable');
            }finally{await p.close();}
        }
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
