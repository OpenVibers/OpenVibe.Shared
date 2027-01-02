'use strict';
// A fictional title illustration only. All HTML, SVG and CSS are local; no navigation out of the fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const H = require('../title-hand');
const D = require('../devblog');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('Chrome required');
    console.log('title-hand-boarding-chrome: skipped (no Chrome)');
    process.exit(0);
}
const scene = 'boarding';
const words = Object.fromEntries(Object.entries(H.SCENES[scene].slots).map(([k,v]) => [k,'W'.repeat(v.max)]));
const post = { title: 'A fictional journey', url: '/p/sample', art: { scene, words } };
const doc = (theme, motion) => '<!doctype html><html data-theme-mode="' + theme + '" data-ov-motion="' + motion + '"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + D.CSS + '</style></head><body style="margin:0;background:' + (theme === 'light' ? '#f6f6f8' : '#0b0c10') + '"><main id="mount"></main></body></html>';
const mount = (p, html) => p.evaluate('document.getElementById("mount").innerHTML=' + JSON.stringify(html));
const cleanSvg = H.art({ scene, words, title: post.title, label: post.title, decorative: true });
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-boarding-'));
    const browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
    let cells = 0;
    try {
        for (const width of [390,1280]) for (const theme of ['light','dark']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800, block: ['http://*','https://*'] });
            await p.goto('data:text/html;charset=utf-8,' + encodeURIComponent(doc(theme,'full')), { maxMs: 5000 });
            await mount(p,D.postHead(post));
            const start = await p.evaluate(`(() => {const svg=document.querySelector('.ovth-boarding'), moving=document.getAnimations().filter(a=>svg.contains(a.effect.target));return {count:moving.length,end:Math.max(0,...moving.map(a=>a.effect.getComputedTiming().endTime)),overflow:document.documentElement.scrollWidth-innerWidth}})()`);
            assert.ok(start.count > 20 && start.end <= 1601 && start.end > 1200, JSON.stringify(start));
            assert.ok(start.overflow <= 0);
            const finish = await p.evaluate(`(async () => {
                const svg=document.querySelector('.ovth-boarding'), moving=document.getAnimations().filter(a=>svg.contains(a.effect.target));
                await Promise.all(moving.map(a=>a.finished.catch(()=>{})));
                const clone=svg.cloneNode(true);
                clone.querySelectorAll('.ovth-mv').forEach(e=>e.remove());
                clone.querySelectorAll('.ovth-in').forEach(e=>e.replaceWith(...e.childNodes));
                clone.querySelectorAll('.ovth-sw').forEach(e=>{e.removeAttribute('class');e.removeAttribute('style')});
                clone.classList.remove('ovth-live');
                const wrap=document.createElement('div');wrap.innerHTML=${JSON.stringify(cleanSvg)};
                return {same:clone.outerHTML===wrap.firstElementChild.outerHTML, moving:document.getAnimations().filter(a=>svg.contains(a.effect.target)).length};
            })()`, 12000);
            assert.deepEqual(finish,{same:true,moving:0},'live ends as the same still drawing');
            await p.evaluate("document.documentElement.dataset.ovMotion='off'");
            await mount(p,D.postHead(post));
            assert.equal(await p.evaluate("document.getAnimations().filter(a=>document.querySelector('.ovth-boarding').contains(a.effect.target)).length"),0);
            const boxes = await p.evaluate(`[...document.querySelectorAll('[data-ovth-slot]')].map(e=>{const v=e.getBBox();return [e.dataset.ovthSlot,v.x,v.x+v.width]})`);
            const limits = { passenger:[23,264],from:[23,126],to:[158,263],gate:[288,376],seat:[288,376] };
            for (const [key,left,right] of boxes) assert.ok(left >= limits[key][0] && right <= limits[key][1], key + ' stays within its own field ' + left + '...' + right);
            await p.evaluate("document.documentElement.dataset.ovMotion='reduced'");
            await mount(p,D.postHead(post));
            assert.ok(await p.evaluate("document.getAnimations().filter(a=>document.querySelector('.ovth-boarding').contains(a.effect.target)).length > 20"),'Calm still draws');
            await mount(p,'<ul class="ovdb-grid">' + D.card(post) + '</ul>');
            assert.equal(await p.evaluate("document.querySelector('.ovth-boarding').classList.contains('ovth-live')"),false,'card is still');
            assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'),'no card overflow');
            cells++;
            await p.close();
        }
        console.log('title-hand-boarding-chrome: ' + cells + '/4 width/theme cells, Full/Off/Calm, card and live matched');
    } finally { await browser.close(); fs.rmSync(tmpDir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1});
