'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const subject = 'usr_' + 'A'.repeat(26);
const card = {
    id: 'f:quest:achievement:' + subject + '~500000', kind: 'quest', site: 'quest', site_name: 'Quest', subject,
    actor: { name: 'Fixture Person', handle: 'fixture', avatar: 'https://openvibe.network/fixture-avatar.png' },
    title: 'Finished 4 quests', url: 'https://openvibe.quest/achievements/' + subject + '~500000', at: '2026-12-27T12:00:00Z', counts: {},
    achievements: Array.from({ length: 4 }, (_, i) => ({ id: 'completion-' + i, kind: 'quest', title: ['Play a game', 'Go exploring', 'Say hello', 'Fourth quest'][i],
        url: 'https://openvibe.quest/quests/quest-' + i + '?achievement=fixture', image: 'https://openvibe.quest/quests/quest-' + i + '/badge.svg',
        rewards: ['25 XP', 'Badge: Slot Holder', 'Offers 5 OpenCoins'] })),
};
function draw(origin, data = card) {
    const { document } = parseHTML('<html><head></head><body></body></html>');
    const root = { addEventListener() {} };
    class IntersectionObserver { observe() {} unobserve() {} }
    new Function('fetch','globalThis','document','location','navigator','matchMedia','setTimeout','clearTimeout','IntersectionObserver',source)(
        async()=>({ok:false,status:503,json:async()=>({})}),root,document,{href:origin+'/feed',origin},{},()=>({matches:false}),()=>0,()=>{},IntersectionObserver);
    return root.OpenVibeHome.card(JSON.parse(JSON.stringify(data)),{token:null});
}
const network = draw('https://openvibe.network');
assert.equal(network.querySelector('h3').textContent,'Fixture Person finished 4 quests');
assert.equal(network.querySelector('.ovfd-achievement-person').getAttribute('href'),'https://openvibe.network/u/'+subject,'the actor links to the stable public profile');
assert.ok(network.querySelector('.ovfd-head .ovfd-face img'));
assert.equal(network.querySelector('a.ovfd-achievement-face').getAttribute('href'),'https://openvibe.network/u/'+subject,'the picture opens the same profile');
assert.ok(network.querySelector('.ovfd-achievement-trophy svg'));
const rows = [...network.querySelectorAll('.ovfd-achievement-list > .ovfd-achievement-item')];
assert.equal(rows.length,3);
assert.ok(rows.every(r=>r.tagName==='A'&&r.querySelectorAll('a').length===0),'one full-row link, never nested links');
assert.equal(rows[0].getAttribute('href'),card.achievements[0].url);
assert.equal(rows[0].querySelector('.ovfd-achievement-sign img').dataset.ovfdSrc,'https://openvibe.network/api/v1/feed/badges/quests/quest-0.svg','use quest slug, not the completion id');
assert.equal(rows[0].querySelector('.ovfd-achievement-rewards').textContent,'25 XP · Slot Holder badge · 5 OpenCoins offered');
assert.equal(rows[0].querySelector('.ovfd-achievement-try').textContent,'Try it');
assert.equal(network.querySelector('summary').textContent,'and 1 more');
assert.equal(draw('https://openvibe.quest').querySelector('.ovfd-achievement-sign img').dataset.ovfdSrc,'https://openvibe.quest/quests/quest-0/badge.svg?shape=square');
for(const origin of ['https://openvibe.chat','https://openvibe.community']) assert.equal(draw(origin).querySelector('.ovfd-achievement-sign img').dataset.ovfdSrc,'https://openvibe.network/api/v1/feed/badges/quests/quest-0.svg');
const invalid = draw('https://openvibe.network',{...card,achievements:[{...card.achievements[0],url:'https://example.invalid/quests/quest-0',image:null}]});
assert.equal(invalid.querySelector('.ovfd-achievement-sign img'),null,'foreign links do not invent a Network badge request');
const held = draw('https://openvibe.network',{...card,achievements:[card.achievements[0],{...card.achievements[1],visibility:'followers'}]});
assert.equal(held.querySelectorAll('.ovfd-achievement-item').length,1);
assert.doesNotMatch(held.outerHTML,/Go exploring|quest-1\.svg/);
console.log('achievement-card-compact: profile header, whole row links, canonical badge sources, reward wording, withheld control passed');
