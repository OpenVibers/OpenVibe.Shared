'use strict';
// A fridge is a real title scene, not a plain fallback: one magnet per letter, and a paper note held up by a magnet.
const assert = require('node:assert/strict');
const H = require('../title-hand');
const D = require('../devblog');
assert.ok(H.SCENES.fridge && H.SCENES.fridge.slots.text.needed, 'fridge is offered as its own scene');
const words = {text:'HELLO|FRIDGE',note:'A little note'};
const draw = (opts={}) => H.art({scene:'fridge',title:'A fridge',words,...opts});
const still=draw(), live=draw({live:true});
const letters=(s)=>[...s.matchAll(/data-ov-fridge-letter="([^"]+)"/g)].map(m=>m[1]);
assert.equal(letters(still).join(''),'HELLOFRIDGE');
assert.equal(letters(live).join(''),'HELLOFRIDGE');
assert.ok(still.includes('data-ov-fridge-door') && still.includes('data-ov-fridge-note') && still.includes('data-ov-fridge-pin'));
assert.ok(still.indexOf('data-ov-fridge-note') < still.indexOf('data-ov-fridge-pin'),'the magnet is drawn on the paper');
const cues=[...live.matchAll(/class="ovth-in" style="--t:([\d.]+)s;--l:([\d.]+)s;--r:[^\"]+"><g data-ov-fridge-letter=/g)].map(m=>[Number(m[1]),Number(m[2])]);
assert.equal(cues.length,11,'every letter lands alone');
assert.ok(cues.every(([t,l],i)=>l>0 && t+l<=1.601 && (!i || t>cues[i-1][0])),'the letters land in order within the motion budget');
assert.equal(draw(),still,'live leaves still alone');
assert.notEqual(draw({seed:'different'}),still,'another seed has another hand');
for(const text of ['W'.repeat(48),'A|'.repeat(23)+'A','A']){
 const svg=draw({words:{text}});assert.ok(svg.includes('data-ov-fridge-note'));assert.equal(letters(svg).join(''),text.replace(/\|/g,''),'all supplied letters fit, not just the first words');
 const h=Number(/viewBox="-8 0 416 (\d+)"/.exec(svg)[1]);assert.ok(h>=180&&h<=640);
}
assert.equal(draw({words:{text:'| |'}}),'');
assert.equal(draw({words:{text:'你好'}}),'');
const post={title:'A fridge',url:'/p/fridge',art:{scene:'fridge',words}};
assert.ok(D.postHead(post).includes('ovth-fridge ovth-live')&&D.card(post).includes('ovth-fridge')&&!D.card(post).includes('ovth-live'),'the post animates; its card is the same finished scene');
console.log('title-hand-fridge: registered, ordered letters, held note, full title and motion budget');
