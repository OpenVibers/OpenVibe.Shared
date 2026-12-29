'use strict';
// Ten actual OpenVibe.Live PR titles (2120,2123,2128,2129,2133 / 2134,2125,2140,2144,2136).
// No service calls: the browser and server presentation receive only these static titles.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parseHTML } = require('linkedom');
const { window, document } = parseHTML('<html><head></head><body><div id="list"></div><a id="latest"></a><div id="log"></div></body></html>');
globalThis.window = window; globalThis.document = document;
const shipped = require('../shipped'), ssr = require('../shipped-ssr');
const off = [
    "Live player: the shared player's buttons over Live's picture, behind LIVE_SHARED_PLAYER (off by default)",
    'Media plane step 2: a WebRTC recording goes on while Live restarts',
    'Media plane step 3b: the RobotStreamer passthrough goes on while Live restarts (still off)',
    'Media plane step 5: thumbnails, AI frames and speech go on after a Live restart (still off)',
    "Media plane: a look that takes nothing over, the plane's update sequence, and the review fixes of step 3b (still off)",
];
const on = [
    'Studio: one page holds a stream; the other page stops instead of throwing it off the air',
    'Update card: a change that ships switched off is not announced yet',
    "Home: Live's own scripts read sizes first, then write, once a frame",
    "Live's home opens faster on a phone: what is below the first screen is drawn when you get near it",
    'Home: the stat board keeps its height when the page takes over from the server',
];
const entries = [...off, ...on].map((subject, i) => ({ subject, service: 'live', kind: 'better', sha: String(i+1).padStart(40,'0'), deployed_at:'2026-12-29T12:00:00Z' }));
assert.deepEqual(shipped.forVisitors(entries, 5).map(e => e.subject), on, 'off work cannot fill the visitor list');
assert.deepEqual(ssr.forVisitors(entries, 5).map(e => e.subject), on, 'first paint has the same five real titles');
assert.equal(typeof shipped.isSwitchedOff, 'function', 'the same title classifier is public');
for (const e of entries) assert.equal(shipped.isHousekeeping(e), off.includes(e.subject), e.subject);
for (const title of ['New overlay (switched off)', 'New overlay (switched off for now)', 'New overlay (still off)', 'Media plane step 3b: shared artwork', 'A new view behind THE_SWITCH', 'Chat: Media plane step 3b: shared artwork']) assert.ok(shipped.isSwitchedOff(title), title);
for (const title of ['A ping, off by default', 'A switch people turn off', 'Keep a note behind the video', 'Media plane steps are explained', 'Turn off the light']) assert.ok(!shipped.isSwitchedOff(title), title);
assert.ok(shipped.isSwitchedOff({ subject:'Ordinary title', plain:'New overlay (still off)' }));
const list = document.querySelector('#list'), latest = document.querySelector('#latest'), log = document.querySelector('#log');
shipped.render(list, {entries}, {limit:5});
assert.deepEqual([...list.querySelectorAll('.ov-shipped-subject')].map(n=>n.textContent),on);
shipped.renderLatest(latest, {entries}, {});
assert.equal(latest.querySelector('b').textContent,on[0]);
shipped.appendDays(log, entries.slice(0,3), true);
assert.equal(log.children.length,0,'no empty day heading for switched-off titles');
shipped.appendDays(log, entries.slice(3), true);
assert.equal(log.querySelectorAll('.ov-shipped-entry').length,5);
for (const title of off) {
    assert.ok(!log.textContent.includes(title));
    assert.ok(!ssr.logHtml({entries}).includes(title));
}
for (const title of on) {
    assert.ok(log.textContent.includes(title));
    assert.ok(ssr.logHtml({entries}).includes(title.replaceAll("'",'&#39;')));
}
shipped.render(list,{entries:entries.slice(0,5)},{});
assert.ok(list.hidden);
shipped.renderLatest(latest,{entries:entries.slice(0,5)},{});
assert.ok(latest.hidden);
assert.equal(ssr.listHtml({entries:entries.slice(0,5)}),'');
assert.equal(ssr.logHtml({entries:entries.slice(0,5)}),'');
// The classic scripts can render before shipped.js arrives. Their only fallback is the same pure function,
// checked byte for byte; when the shared export is present, they call it directly.
const read = p=>fs.readFileSync(require.resolve('../'+p),'utf8');
const block = p=>read(p).match(/\/\/ BEGIN switched-off title rule[\s\S]*?\/\/ END switched-off title rule/)?.[0];
assert.ok(block('shipped.js'));
for (const p of ['search.js','ov-chat-cards.js']) assert.equal(block(p),block('shipped.js'),p+' fallback matches the export');
// The menu uses the same title predicate for its visible rows and their counts, even before the footer.
const menuSrc = read('search.js');
const classifier = menuSrc.match(/    const HOUSEKEEPING = [^\n]+;[\s\S]*?    function hideChange\(e\) \{[\s\S]*?\n    \}/)[0];
for (const root of [{}, {OpenVibeShipped:shipped}]) {
    const hide = new Function('root', classifier + '\nreturn hideChange;')(root);
    assert.deepEqual(entries.filter(e=>!hide(e)).map(e=>e.subject),on);
}
// Real shared release summary presentation, using a synthetic title-only system summary.
// No chat account/history/message transport is involved; no widget, picture or other card is rendered.
const vm = require('node:vm');
for (const shared of [undefined, shipped]) {
    const w = {OpenVibeShipped:shared};
    vm.runInNewContext(read('ov-chat-cards.js'),{window:w,document});
    const cards = w.OVChatCards, at='2026-12-29T12:00:00Z';
    const summary = (titles)=>cards.of({id:1,message_type:'system',message:'🚀 '+titles.length+' updates shipped: '+titles.join(' · '),timestamp:at});
    const mixed = cards.render(summary([...off,...on]));
    assert.equal(mixed.querySelector('.ovcc-n').textContent,'5 updates shipped');
    assert.deepEqual([...mixed.querySelectorAll('li')].map(n=>n.textContent),on);
    const only = cards.render(summary(off));
    assert.ok(only.hidden && only.style.display==='none');
    assert.ok(cards.fold(only,summary([on[0]])));
    assert.ok(!only.hidden && only.style.display!=='none');
    assert.equal(only.querySelector('.ovcc-n').textContent,'1 update shipped');
    assert.deepEqual([...only.querySelectorAll('li')].map(n=>n.textContent),[on[0]]);
}
list.innerHTML='<div class="ov-shipped" data-ov-ssr>Old visitor row</div>';
shipped.render(list,null,{});
assert.ok(!list.hidden && list.textContent.includes('Old visitor row'),'failed response keeps printed rows');
shipped.render(list,{entries:entries.slice(0,5)},{});
assert.ok(list.hidden && !list.textContent.includes('Old visitor row'),'known all-off response clears printed rows');
console.log('switched-off-updates: ten actual titles, exact controls, browser/SSR list, latest and log, empty states and fallback parity passed');
