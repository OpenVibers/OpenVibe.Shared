'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const { items, mixedPictures } = require('./helpers/feed-rich-cards');
const { document } = parseHTML('<html><head></head><body></body></html>');
const root = {};
const source = fs.readFileSync(path.join(__dirname,'..','ov-home.js'),'utf8').replace('root.OpenVibeHome = {','root.OpenVibeHome = { _card: feedCard, _load: loadFeed,');
let nextItem;
new Function('fetch','globalThis','document','location','navigator','matchMedia','setTimeout','clearTimeout',source)(async()=>({ok:true,json:async()=>({items:[nextItem]})}),root,document,{href:'https://openvibe.network/feed',origin:'https://openvibe.network'}, {},()=>({matches:false}),()=>0,()=>{});
const draw = (n) => root.OpenVibeHome._card(items[n-1],{});
const wiki=draw(1);
assert.ok(wiki.querySelector('.ovfd-card .ovfd-text')?.textContent.includes('bright blue bird'),'wiki cover must not suppress the real text');
assert.ok(wiki.querySelector('.ovfd-rich-facts').textContent.includes('4 min read'));
assert.ok(wiki.querySelector('.ovfd-rich-facts').textContent.includes('News'));
assert.ok(draw(2).querySelector('.ovfd-text').textContent.includes('plain excerpt'),'news with a cover keeps the text');
assert.ok(draw(2).querySelector('.ovfd-rich-facts').textContent.includes('excerpt'));
assert.ok(draw(11).textContent.includes('<b>as text</b>') && !draw(11).querySelector('.ovfd-text b'));
assert.ok(draw(11).querySelector('.ovfd-rich-reply').textContent.includes('<script>not a script</script>'));
assert.ok(!draw(11).querySelector('.ovfd-rich-reply script'));
assert.ok(draw(12).querySelector('.ovfd-rich-reply').textContent.includes('Newest chat reply.'));
assert.ok(draw(13).querySelector('.ovfd-rich-facts').textContent.includes('Score 42'));
assert.ok(draw(14).querySelector('.ovfd-rich-facts').textContent.includes('Tool'));
assert.ok(draw(15).querySelector('.ovfd-rich-facts').textContent.includes('$8'));
assert.ok(draw(16).querySelector('.ovfd-rich-facts').textContent.includes('JavaScript'));
assert.ok(draw(17).querySelector('.ovfd-rich-facts').textContent.includes('Track'));
const playerCard = root.OpenVibeHome._card({...items[16],kind:'post',media:{audio:'https://openvibe.media/fixture-audio',audio_public:true}},{});
assert.ok(playerCard.querySelector('audio[controls][preload=none]'));
assert.ok(!playerCard.querySelector('a audio'),'audio controls sit outside the canonical card link');
assert.ok(!root.OpenVibeHome._card({...items[16],visibility:'followers',media:{audio:'https://openvibe.media/fixture-audio',audio_public:true}},{}).querySelector('audio'));
assert.ok(!root.OpenVibeHome._card({...items[16],media:{audio:'https://outside.example.test/fixture-audio',audio_public:true}},{}).querySelector('audio'));
assert.ok(draw(18).querySelector('.ovfd-rich-facts').textContent.includes('Seattle'));
assert.ok(draw(19).querySelector('.ovfd-rich-facts').textContent.includes('Profile picture'));
assert.ok(draw(20).querySelector('.ovfd-rich-facts').textContent.includes('Badge'));
assert.ok(draw(21).querySelector('.ovfd-rich-facts').textContent.includes('news.example.test'));
assert.ok(!draw(22).querySelector('.ovfd-media') && draw(22).querySelector('.ovfd-text'));
assert.ok(draw(23).textContent.includes('plain fallback'));
assert.ok(!draw(24).querySelector('.ovfd-rich-facts,.ovfd-rich-reply') && !draw(24).textContent.includes('NEW PRIVATE REPLY'));
assert.ok(!draw(25).querySelector('[data-preview]'));
assert.ok(!draw(26).querySelector('.ovfd-media') && draw(26).textContent.includes('No picture means no hole.'));
for (const n of [8,9,10]) {
 const card=draw(n), links=card.querySelectorAll('.ovfd-reel a.ovfd-reel-i');
 assert.equal(links.length,Math.min(n-6,4),'each picture has a real keyboard link');
 assert.ok(!card.querySelector('a a'),'no nested links');
}
assert.equal(draw(10).querySelector('.ovfd-reel-more').textContent,'+1');
console.log('feed-rich-cards: safe supplied article/reply/facts, own-shape gallery links, no empty cover or privacy expansion');

(async () => {
 for (const kind of ['avatar','banner','pic','meme']) for (const order of ['last','first','one','only','absent']) {
    nextItem = mixedPictures(kind,order);
    const page = await root.OpenVibeHome._load({frameBase:'/api/v1'},'','');
    const card = page.items.length ? root.OpenVibeHome._card(page.items[0],{}) : null;
    if (order === 'only') { assert.equal(card,null,kind+' no eligible child'); continue; }
    assert.ok(card,kind+' public children remain');
    assert.doesNotMatch(card.outerHTML,/withheld-marker/,kind+' '+order+' exposes no private art, title, id or URL');
    assert.doesNotMatch(card.textContent,/Posted 4 pictures|4 people|\+1/,kind+' no count of the hidden item');
    if (order === 'one') { assert.match(card.outerHTML,/example\/first/); continue; }
    assert.deepEqual([...card.querySelectorAll('.ovfd-reel a')].map(a=>a.href.split('/').pop()),['first','second','third'],kind+' visible destinations');
 }
 console.log('feed-rich-cards: 4 kinds × 5 group visibility cases');
})().catch(e=>{ console.error(e); process.exitCode=1; });
