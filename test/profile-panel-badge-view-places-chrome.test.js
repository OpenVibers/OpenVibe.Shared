'use strict';
// The public profile panel's display slots are the same badge ids used on Quest.
// No view transport in this fixture: the counter's eventual display is supplied locally.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');

// Windows and macOS CI jobs have no Chrome: say so and stay SKIPPED (never passed), like every other Chrome test.
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('profile-panel-badge-view-places-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
// Quest app badges are app.<project key>.<slug of up to 48>: 80 characters, differing here only in the last one.
const longA = 'app.p' + '01jab'.padEnd(26, '0') + '.' + 'a'.repeat(47) + '1';
const longB = longA.slice(0, -1) + '2';
assert.equal(longA.length, 80);
// What a Network that cuts ids to 64 sends for both: one shared key, so no number may be drawn for it.
const cut = longA.slice(0, 64);
const profile = {
    username: 'ana', display_name: 'Ana', profile_url: 'https://openvibe.network/@ana',
    badges: [{ id: 'first-follow', name: 'First Follow' },
        { id: 'app.sample', name: 'A long badge name for ordinary wrapping' },
        { name: 'Old badge' }, { id: '', name: 'Unidentified badge' },
        { id: longA, name: 'App badge one' }, { id: longB, name: 'App badge two' },
        { id: cut, name: 'Cut badge one' }, { id: cut, name: 'Cut badge two' }],
};
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
${source('profile-panel.css')}
${source('ov-views.css').replace(/^@import[^;]+;/, '')}
${source('ov-small-actions.css')}
body {margin:0;padding:12px}
html[data-theme-mode=light] { color-scheme:light; --bg-card:#fff;--bg-secondary:#f1f5f9;--text-primary:#16243b;--text-secondary:#334155;--text-muted:#475569;--border:#64748b}
html[data-theme-mode=dark] {color-scheme:dark}
</style></head><body><div id="panel"><a href="https://openvibe.network/@ana">Profile</a></div>
<script>window.OV_LOCAL_QUIET = true; window.fetch = async () => ({ok:true,json:async()=>({profile:${JSON.stringify(profile)}})});</script>
<script>${source('profile-panel.js').replace(/<\/script/gi, '<\\/script')}</script></body></html>`;

(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-profile-badge-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) for (const mode of ['light', 'dark']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844, block: ['https://*','http://*'] });
            await p.goto('data:text/html,' + encodeURIComponent(html), { maxMs: 5000 });
            const result = await p.evaluate(`(async()=> {
                document.documentElement.setAttribute('data-theme-mode', ${JSON.stringify(mode)});
                document.documentElement.setAttribute('data-ov-motion','off');
                const target = document.getElementById('panel');
                // Only the local profile fixture is returned; no real profile or view transport.
                window.OV_LOCAL_QUIET = false;
                window.fetch = async () => ({ok:true,json:async()=>({profile:${JSON.stringify(profile)}})});
                await OpenVibeProfilePanel.render(target, 'ana');
                const slots = [...target.querySelectorAll('[data-ov-view-count]')];
                const rect=n=>n.getBoundingClientRect();
                const before = slots.map(s=>[s.getAttribute('data-ov-view-count'),s.textContent,s.hasAttribute('data-ov-views')]);
                for(const [i,s] of slots.entries()) {
                    s.classList.add('ov-view-count');
                    s.innerHTML='<svg class="ov-view-eye" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg><span class="ov-view-num">'+(i===0?'0':'1,234,567')+'</span>';
                }
                const counts = slots.map(s=>({text:s.textContent,inside:rect(s).right<=rect(s.closest('li')).right&&rect(s).bottom<=rect(s.closest('li')).bottom,border:getComputedStyle(s).borderTopWidth,tabIndex:s.tabIndex}));
                return {before,counts,wide:document.documentElement.scrollWidth,labels:[...target.querySelectorAll('.ovpp-badge')].map(s=>s.textContent),views:target.querySelectorAll('[data-ov-view]').length};
            })()`);
            assert.deepStrictEqual(result.before, [['quest:badge:first-follow','',false],['quest:badge:app.sample','',false],
                ['quest:badge:'+longA,'',false],['quest:badge:'+longB,'',false]], 'one count place for each identified badge, full 80-character ids kept distinct, none for an id that may be cut to 64');
            assert.deepStrictEqual(result.counts.map(c=>c.text), ['0','1,234,567','1,234,567','1,234,567'], 'zero and large number keep their own places');
            assert.ok(['Cut badge one','Cut badge two'].every(n=>result.labels.some(x=>x.includes(n))), 'a badge whose id may be cut keeps its name');
            assert.ok(result.counts.every(c=>c.inside && c.border==='0px' && c.tabIndex===-1), 'counts fit the chip, no nested border, no new keyboard stop: '+JSON.stringify(result.counts));
            assert.ok(result.labels.some(x=>x.includes('Old badge')) && result.labels.some(x=>x.includes('Unidentified badge')), 'badge names stay visible if no id was supplied');
            assert.equal(result.views,0,'display count does not introduce impression tracking');
            assert.ok(result.wide<=width, 'page fits '+width);
            // The passive number is not a new control; keyboard still reaches the existing full profile link.
            await p.evaluate("document.querySelector('.ovpp-head').focus()");
            for (const type of ['keyDown','keyUp']) await p.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
            assert.equal(await p.evaluate("document.activeElement.textContent"),'Full profile');
            if(width===390) {
                const pt=await p.evaluate("(()=>{const r=document.querySelector('[data-ov-view-count]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
                await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
                await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                assert.equal(await p.evaluate("document.querySelectorAll('.ovpp').length"),1,'tapping passive count leaves profile intact');
            }
            await p.close();
            console.log(width,mode,'badge view places: ok');
        }
    } finally { await browser.close(); fs.rmSync(tmpDir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exit(1);});
