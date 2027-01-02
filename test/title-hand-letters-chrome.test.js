'use strict';
// Draw every requested name in every scene at phone width, with only a local picture and no outside requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const H = require('../title-hand');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('title-hand-letters-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const names = ['Røsvik','Ærø','Åse','Zoë','Müller','Peña','Garçon'];
const scenes = Object.entries(H.SCENES);
const card = (scene, sc, name, words = null) => {
    const needed = Object.fromEntries(Object.entries(sc.slots).filter(([,v]) => v.needed).map(([k]) => [k, name]));
    const input = words || { ...needed, ...(sc.slots.aside ? { aside: name } : {}), ...(sc.slots.name ? { name } : {}) };
    return '<section data-case="' + scene + ': ' + name + '"><h2>' + scene + ' · ' + name + '</h2>' + H.art({ scene, words: input, title: name, image: '/picture.svg' }) + '</section>';
};
const all = scenes.flatMap(([scene, sc]) => names.map(name => card(scene, sc, name))).join('');
const preview = scenes.map(([scene, sc], i) => card(scene, sc, names[i % names.length])).join('') +
    card('homework', H.SCENES.homework, 'All seven names', { text: 'Røsvik Ærø | Åse Zoë | Müller Peña | Garçon', name: 'Erlend Røsvik', wrong: 'Røsvik', right: 'Røsvik' }) +
    card('homework', H.SCENES.homework, 'More of the alphabet', { text: 'Æ Œ ß Þ Ð Ø | À Á Â Ã Ä Å | É È Ê Ë Ï | Ñ Ç Ü' });
const doc = (cards) => '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
    'body{margin:0;background:#181c23;color:#f4f1e8;font:14px system-ui;padding:10px;box-sizing:border-box}h1{font-size:21px;margin:6px 0 16px}h2{font-size:15px;margin:0 0 4px}section{margin:0 0 18px}svg{display:block;width:100%;height:auto;}' +
    '</style></head><body><h1>The hand keeps their letters</h1>' + cards + '</body></html>';
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="188"><rect width="320" height="188" fill="#42606e"/><path d="M0 140L80 68L136 131L218 42L320 142V188H0Z" fill="#cdd7bf"/><circle cx="270" cy="43" r="19" fill="#f5da8b"/></svg>';
const server = http.createServer((req, res) => {
    if (req.url === '/picture.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(PIC); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(doc(req.url === '/preview' ? preview : all));
});

(async () => {
    await new Promise(ok => server.listen(0,'127.0.0.1',ok));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(),'ov-letter-chrome-'));
    const browser = await h.launch({ tmpDir });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width:390,height:844 });
        await p.goto(base + '/all', { maxMs:10000 });
        const out = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const issues=[], cases=[...document.querySelectorAll('section')];
            for (const section of cases) {
                const svg=section.querySelector('svg'), v=svg.viewBox.baseVal, inv=svg.getCTM().inverse();
                // Handwritten letter paths use the translate/rotate/scale transform, and some scenes print their
                // names as actual text. Ignore paper edges and decorative tape which deliberately bleed.
                const letters=[...svg.querySelectorAll('path[transform*="translate("][transform*="scale("], text')];
                if (!letters.length) issues.push([section.dataset.case,'no letters']);
                for (const el of letters) {
                    const b=el.getBBox(), m=inv.multiply(el.getCTM());
                    const edges=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));
                    if(edges.some(q=>q.x<v.x-1 || q.x>v.x+v.width+1 || q.y<v.y-1 || q.y>v.y+v.height+1)) issues.push([section.dataset.case,el.tagName, [b.x,b.y,b.width,b.height]]);
                }
            }
            return {count:cases.length,overflow:document.documentElement.scrollWidth>390,issues};
        })())`,15000));
        assert.equal(out.count,scenes.length * names.length);
        assert.equal(out.overflow,false,'no horizontal scroll at 390px');
        assert.deepStrictEqual(out.issues,[],'letter geometry stays inside each SVG');
        await p.goto(base + '/preview', { maxMs:10000 });
        if (process.env.OV_TITLE_HAND_PREVIEW) {
            const height=+await p.evaluate('String(document.documentElement.scrollHeight)');
            const pic=await p.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:390,height,scale:1}});
            fs.writeFileSync(process.env.OV_TITLE_HAND_PREVIEW,Buffer.from(pic.data,'base64'));
        }
        await p.close();
        console.log(`title-hand-letters-chrome: ${scenes.length * names.length} named pictures at 390px all letters inside SVG; no horizontal scroll`);
    } finally {
        await browser.close();
        await new Promise(ok=>server.close(ok));
        fs.rmSync(tmpDir,{recursive:true,force:true});
    }
})().catch(err=>{console.error(err);process.exit(1)});
