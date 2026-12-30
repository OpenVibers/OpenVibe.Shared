'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
// Real Chrome, or skipped before anything opens: OV_SKIP_BROWSER=1 or no Chrome leaves no server waiting on the runner's timeout.
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('metrics-stacked-chart-keyboard-and-tap: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url.startsWith('/ov-metrics.js')) { res.setHeader('content-type', 'application/javascript'); return res.end(fs.readFileSync(path.join(__dirname, '../ov-metrics.js'))); }
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:16px;font:14px system-ui}</style><div id="chart"></div><div id="unknown"></div><div id="coerced"></div><script src="/ov-metrics.js"></script><script>
    document.getElementById('chart').append(OVMetrics.stacked([{label:'10:00 UTC',values:{live:10,food:5}},{label:'11:00 UTC',values:{live:20,food:10}},{label:'12:00 UTC',values:{live:0,food:0}}],[{key:'live',label:'Live',color:'#b64ede'},{key:'food',label:'Food',color:'#cf8939'}]));
    document.getElementById('unknown').append(OVMetrics.stacked([{label:'13:00 UTC',values:{live:4}},{label:'14:00 UTC',values:{live:null,food:'x'}},{label:'15:00 UTC',values:{live:-3,food:0}},{label:'16:00 UTC',values:{live:0,food:0}}],[{key:'live',label:'Live',color:'#b64ede'},{key:'food',label:'Food',color:'#cf8939'}]));
    document.getElementById('coerced').append(OVMetrics.stacked([{label:'17:00 UTC',values:{live:false,food:' '}},{label:'18:00 UTC',values:{live:true,food:[]}},{label:'19:00 UTC',values:{live:'5',food:2}}],[{key:'live',label:'Live',color:'#b64ede'},{key:'food',label:'Food',color:'#cf8939'}]));
    </script>`);
});
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-stacked-'));
    let browser = null;
    try {
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        browser = await h.launch({ tmpDir });
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 15000 });
        const result = await page.evaluate(`(() => {
            const plot=document.querySelector('[role=slider]'); plot.focus(); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));
            const first=plot.getAttribute('aria-valuetext'); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
            const second=plot.getAttribute('aria-valuetext'); const r=plot.getBoundingClientRect(); plot.dispatchEvent(new MouseEvent('click',{clientX:r.right-1,bubbles:true}));
            return {first,second,last:plot.getAttribute('aria-valuetext'),focus:document.activeElement===plot,scale:document.querySelector('.ovm-stack-scale').textContent,scaleTops:[...document.querySelector('.ovm-stack-scale').children].map(x=>x.getBoundingClientRect().top),axisLefts:[...document.querySelector('.ovm-stack-axis').children].map(x=>x.getBoundingClientRect().left),overflow:document.documentElement.scrollWidth>innerWidth,buttons:[...document.querySelectorAll('button')].map(x=>x.getBoundingClientRect().height),arrows:[...document.querySelectorAll('#chart .ovm-stack-controls button')].map(x=>({text:x.textContent,drawn:!!x.querySelector('svg path'),width:x.querySelector('svg')?x.querySelector('svg').getBoundingClientRect().width:0,label:x.getAttribute('aria-label')}))};
        })()`);
        // Unknown counts (missing, null, not a number, negative) are never labeled measured zeros; real zeros still are.
        const unknown = await page.evaluate(`(() => {
            const plot=document.querySelector('#unknown [role=slider]'); plot.focus(); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));
            const out=[]; for (let i=0;i<4;i++) { out.push({ text: plot.getAttribute('aria-valuetext'), shown: document.querySelector('#unknown .ovm-stack-detail').textContent }); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); }
            return out;
        })()`);
        assert.match(unknown[0].text, /^13:00 UTC: 4 counted, some counts unknown\. Live: 4; Food: unknown$/);
        assert.match(unknown[0].shown, /Food: unknown/); assert.doesNotMatch(unknown[0].shown, /Food: 0/);
        assert.match(unknown[1].text, /^14:00 UTC: no count known\. Live: unknown; Food: unknown$/);
        assert.doesNotMatch(unknown[1].shown, /\b0\b/);
        assert.match(unknown[2].text, /^15:00 UTC: 0 counted, some counts unknown\. Live: unknown; Food: 0$/);
        assert.match(unknown[3].text, /^16:00 UTC: 0 total\. Live: 0; Food: 0$/);
        // non-count-inputs: false, true, a blank string and an array are not counts; num() alone reads them as 0 or 1.
        const coerced = await page.evaluate(`(() => {
            const plot=document.querySelector('#coerced [role=slider]'); plot.focus(); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));
            const out=[]; for (let i=0;i<3;i++) { out.push({ text: plot.getAttribute('aria-valuetext'), shown: document.querySelector('#coerced .ovm-stack-detail').textContent, heights: [...document.querySelectorAll('#coerced .ovm-stack-bin')[i].children].map((x) => x.style.height) }); plot.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); }
            return out;
        })()`);
        for (const [i, label] of [[0, '17:00 UTC'], [1, '18:00 UTC']]) {
            assert.equal(coerced[i].text, `${label}: no count known. Live: unknown; Food: unknown`, `non-count-inputs: aria for ${label}`);
            assert.equal(coerced[i].shown, `${label}: no count knownLive: unknownFood: unknown`, `non-count-inputs: visible for ${label}`);
            assert.deepEqual(coerced[i].heights, ['0%', '0%'], `non-count-inputs: nothing drawn for ${label}`);
        }
        assert.equal(coerced[2].text, '19:00 UTC: 7 total. Live: 5; Food: 2', 'a numeric string still counts');
        assert.match(result.first, /10:00 UTC: 15 total.*Live: 10; Food: 5/);
        assert.match(result.second, /11:00 UTC: 30 total.*Live: 20; Food: 10/);
        assert.match(result.last, /12:00 UTC: 0 total/);
        assert.equal(result.scaleTops.length, 3); assert.ok(result.scaleTops[2] - result.scaleTops[0] > 150); assert.ok(result.axisLefts[1] - result.axisLefts[0] > 150);
        assert.equal(result.focus, true); assert.equal(result.overflow, false); assert.ok(result.buttons.every((n) => n >= 44)); assert.match(result.scale, /30/);
        // no-text-arrows: the previous and next buttons draw the registry's arrows, never a text arrow, and keep their names.
        assert.deepEqual(result.arrows, [{ text: '', drawn: true, width: 20, label: 'Previous time interval' }, { text: '', drawn: true, width: 20, label: 'Next time interval' }]);
        console.log('metrics-stacked-chart-keyboard-and-tap: exact composition, zero bin, unknown counts not zeros, retained focus, scale and phone controls');
    } finally { if (browser) await browser.close(); server.closeAllConnections(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
