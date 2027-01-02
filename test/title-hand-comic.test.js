'use strict';
// A comic is an inked panel with hand-lettered speech and caption; the sound effect lands last.
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const H = require('../title-hand'), D = require('../devblog');
const scene = 'comic';
const words = { text: 'The cards are here!|See them together.', caption: 'One scene at a time', sfx: 'POP!' };
const art = (extra = {}) => H.art({ scene, words, title: 'A panel', ...extra });
assert.ok(H.SCENES.comic, 'comic is a selectable scene');
assert.deepEqual(H.clean(scene, { ...words, extra: 'not a slot' }), words);
const still = art(), live = art({ live: true });
const svg = html => parseHTML(html).document.querySelector('svg');
const plain = svg(still), animated = svg(live);
for (const p of ['frame','speech','caption','burst']) {
    assert.equal(plain.querySelectorAll('[data-ovth-comic="'+p+'"]').length,1,p+' drawn once');
    assert.ok(plain.querySelector('[data-ovth-comic="'+p+'"] path'),p+' uses ink paths');
}
const burst = animated.querySelector('[data-ovth-comic="burst"]').closest('.ovth-in');
assert.ok(burst, 'burst is a landing cue');
const cues = [...animated.querySelectorAll('[style*="--l:"]')];
const ms = (e,k) => Number(new RegExp('--'+k+':([\\d.]+)s').exec(e.getAttribute('style'))[1]);
const end = e => ms(e,'t') + ms(e,'l');
assert.ok(ms(burst,'t') >= Math.max(...cues.filter(e=>e!==burst).map(end)) - .001, 'SFX starts only after all other writing and landing');
assert.ok(end(burst)>1.2 && end(burst)<=1.601,'all art finishes within the common budget');
assert.strictEqual(art(),still,'the same post keeps its art');
assert.notStrictEqual(art({seed:'another'}),still);
assert.equal(art({words:{text:'| |'}}),'','empty speech falls back');
assert.equal(art({words:{text:'你好'}}),'','unsupported speech falls back');
assert.ok(art({words:{text:'A title'}}).includes('data-ovth-comic="burst"'),'optional caption/SFX have comic defaults');
assert.ok(art({words:{text:'W'.repeat(48),caption:'M'.repeat(38),sfx:'W'.repeat(12)}}).length<60000,'long unbroken words draw a bounded panel');
const p = {title:'A panel',url:'/p/comic',art:{scene,words}};
assert.ok(D.postHead(p).includes('ovth-comic ovth-live') && D.postHead(p).includes('<span class="ovdb-sr">A panel</span>'),'actual post has animated art and real heading');
assert.ok(D.card(p).includes('ovth-comic') && !D.card(p).includes('ovth-live'),'card has still art');
console.log('title-hand-comic: registry, real parts, last cue, defaults, post/card and fallback');
