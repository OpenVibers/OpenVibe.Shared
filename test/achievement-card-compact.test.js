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
assert.deepEqual(rows.map(r=>r.getAttribute('data-ov-achievement-id')),card.achievements.slice(0,3).map(a=>a.id),'each row says which completion it is');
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
// A link's accessible name as a screen reader gets it: aria-label, else the text of every child that is not aria-hidden.
const nameOf = (el) => el.hasAttribute('aria-label') ? el.getAttribute('aria-label').trim()
    : [...el.childNodes].map(n => n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true' ? nameOf(n) : '').join(' ').replace(/\s+/g, ' ').trim();
assert.equal(nameOf(rows[0]),'Play a game: 25 XP, Slot Holder badge, 5 OpenCoins offered, Try it','a quest row is named by its title, its rewards and the action');
assert.equal(rows[0].hasAttribute('aria-label'),true,'even rows with a visible title carry the same explicit link name');
assert.ok(rows.every((r,i)=>r.getAttribute('aria-label').startsWith(card.achievements[i].title+': ')&&r.getAttribute('aria-label').endsWith('Try it')));
// A single Games level or Inventory item with no rewards (Network sends rewards []): its title is only in the heading.
for (const [service, kind, url, title] of [['games','level','https://openvibe.games/levels/fixture-5','Reached level 5'],['inventory','item','https://openvibe.inventory/items/fixture-hat','Got the Fixture Hat']]) {
    const single = draw('https://openvibe.network',{...card,id:'f:'+service+':'+kind+':fixture',kind:kind==='level'?'game':'item',site:service,site_name:service,title,url,
        achievements:[{id:kind+'-1',kind,title,url,image:null,rewards:[]}]});
    const [row, ...more] = single.querySelectorAll('.ovfd-achievement-list > .ovfd-achievement-item');
    assert.equal(more.length,0);
    assert.equal(row.tagName,'A'); assert.equal(row.getAttribute('href'),url);
    assert.equal(row.querySelector('.ovfd-achievement-title'),null,`${kind}: the title stays visually left out of the row`);
    assert.equal(row.getAttribute('aria-label'),title+': View',`${kind}: the rewardless row link has a name`);
    const rewarded = draw('https://openvibe.network',{...card,id:'f:'+service+':'+kind+':fixture',kind:kind==='level'?'game':'item',site:service,site_name:service,title,url,
        achievements:[{id:kind+'-1',kind,title,url,image:null,rewards:['25 XP']}]}).querySelector('.ovfd-achievement-item');
    assert.equal(rewarded.getAttribute('aria-label'),title+': 25 XP, View',`${kind}: a single rewarded row is named by its title too, not by its reward alone`);
    assert.equal(rewarded.querySelector('.ovfd-achievement-rewards').textContent,'25 XP');
}
// Two levels with rewards: each row shows its title and uses the same title/action name.
const levels = draw('https://openvibe.network',{...card,id:'f:games:level:two',kind:'level',site:'games',site_name:'Games',title:'Reached 2 levels',url:'https://openvibe.games/levels',
    achievements:[{id:'l1',kind:'level',title:'Level 4',url:'https://openvibe.games/levels/4',rewards:['Badge: Climber']},{id:'l2',kind:'level',title:'Level 5',url:'https://openvibe.games/levels/5',rewards:['10 XP']}]});
assert.deepEqual([...levels.querySelectorAll('.ovfd-achievement-item')].map(r=>r.getAttribute('aria-label')),['Level 4: Climber badge, View','Level 5: 10 XP, View']);
const longTitle='A long quest title '.repeat(14).trim();
const long=draw('https://openvibe.network',{...card,achievements:[{...card.achievements[0],title:longTitle}]});
assert.ok(long.querySelector('a.ovfd-achievement-item').getAttribute('aria-label').startsWith(longTitle+': '),'the accessible name keeps the full title even if the visible title is shortened');
console.log('achievement-card-compact: profile header, whole row links, canonical badge sources, reward wording, withheld control, row link names passed');
