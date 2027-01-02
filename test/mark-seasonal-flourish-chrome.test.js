'use strict';
// The real seasonal mark scheduler and CSS, without waiting four minutes or contacting a service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('mark-seasonal-flourish-chrome: skipped (no Chrome)'); process.exit(0);
}
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const script = s => '<script>' + s.replace(/<\/script/gi, '<\\/script') + '</script>';
function page(theme) {
    const vars = Object.entries(BUILTIN_THEMES.find(t => t.slug === theme).variables).map(([k,v]) => k + ':' + v).join(';');
    return '<!doctype html><html data-ov-season-mark="new-year" data-ov-motion="full" style="' + vars + '"><head>' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:">' +
        '<style id="ov-mark-css">' + read('ov-mark.css') + '\nbody{margin:0;background:var(--bg-primary);color:var(--text-primary)}main{padding:20px}#away{position:absolute;top:2000px}</style></head>' +
        '<body><main><span id="rest" class="ov-mark" data-size="42"></span><span id="still" class="ov-mark" data-static="1" data-size="42"></span><span id="away" class="ov-mark" data-size="42"></span></main>' +
        script(`const nativeTimeout = window.setTimeout;
            window.setTimeout = (fn, ms, ...args) => {
                if (ms >= 4*60000 && ms <= 8*60000) window.flourishTurn = () => fn(...args);
                return nativeTimeout(fn, ms, ...args);
            };
            window.runFlourish = () => { const next = window.flourishTurn; if (!next) throw Error('no scheduled flourish'); next(); };
        `) + script(read('ov-mark.js')) + '</body></html>';
}
const idle = `!document.querySelector('#rest').hasAttribute('data-ovm-run') && !document.querySelector('#rest').hasAttribute('data-ovm-intro')`;
const running = `document.querySelector('#rest').hasAttribute('data-ovm-run')`;
const flourishes = `[...document.querySelectorAll('.ov-mark')].map(m=>m.hasAttribute('data-ovm-flourish'))`;
const sample = selector => `(() => { const e=document.querySelector('#rest '+${JSON.stringify(selector)}), a=e.getAnimations()[0], style=getComputedStyle(e);return [style.animationName,style.animationPlayState,a?.currentTime ?? null,style.animationDuration]; })()`;
(async () => {
    const browser = await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try {
        for (const width of [390,1280]) for (const theme of ['paper','vibe']) {
            const ctx = await browser.newContext(), p = await h.openPage(browser, ctx, {width,height:700,block:['http://*','https://*']});
            const label = width+' '+theme;
            try {
                await p.goto('data:text/html;base64,'+Buffer.from(page(theme)).toString('base64'));
                await h.eventually(async () => { assert.ok(await p.evaluate("!!document.querySelector('#rest .sk') && !!window.flourishTurn")); });
                // Let the first visible intro and its linger settle. The mark is genuinely idle before the timer fires.
                await h.eventually(async () => { assert.ok(await p.evaluate(idle), label+' idle mark is paused'); },{timeout:12000});
                for (const [season, selector, anim] of [['new-year','.sk','ovmSpark'],['halloween','.sl','ovmWiggle'],['winter','.sd','ovmTwinkle']]) {
                    await p.evaluate(`document.documentElement.setAttribute('data-ov-season-mark',${JSON.stringify(season)})`);
                    await p.evaluate('runFlourish()');
                    assert.deepEqual(await p.evaluate(flourishes), [true,false,false], label+' '+season+' visible only');
                    assert.ok(await p.evaluate(running), label+' '+season+' idle mark wakes for flourish');
                    const first = await p.evaluate(sample(selector));
                    assert.deepEqual(first.slice(0,2), [anim,'running'], label+' '+season+' animation plays');
                    await p.evaluate('new Promise(r=>setTimeout(r,100))');
                    const next = await p.evaluate(sample(selector));
                    assert.ok(next[2] > first[2], label+' '+season+' animation clock advances');
                    await h.eventually(async () => { assert.ok(await p.evaluate(idle)); assert.deepEqual(await p.evaluate(flourishes),[false,false,false]); },{timeout:3000});
                }
                // A change to motion Off while the flourish is playing pauses it; turning Off before a turn never starts it.
                await p.evaluate("document.documentElement.setAttribute('data-ov-season-mark','new-year')");
                await p.evaluate('runFlourish()');
                assert.ok(await p.evaluate(running));
                await p.evaluate("document.documentElement.setAttribute('data-ov-motion','off')");
                await h.eventually(async () => { assert.ok(await p.evaluate(idle)); assert.deepEqual(await p.evaluate(flourishes),[false,false,false]); });
                await p.evaluate('runFlourish()');
                assert.deepEqual(await p.evaluate(flourishes),[false,false,false],label+' Off remains still');
                await p.evaluate("document.documentElement.setAttribute('data-ov-motion','reduced')");
                await p.evaluate('runFlourish()');
                assert.ok(await p.evaluate(running),label+' Calm still plays');
                assert.equal((await p.evaluate(sample('.sk')))[3],'9s',label+' Calm stays slow');
                await p.evaluate("document.querySelector('#rest').style.position='absolute';document.querySelector('#rest').style.top='2000px'");
                await h.eventually(async () => { assert.ok(await p.evaluate(idle)); assert.deepEqual(await p.evaluate(flourishes),[false,false,false]); });
                console.log(label+': spark, leaf, snow wake and rest; Off/Calm/offscreen/static controls');
            } finally { await p.close(); await ctx.dispose(); }
        }
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
