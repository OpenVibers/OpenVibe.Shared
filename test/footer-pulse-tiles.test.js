'use strict';
// The calmer footer keeps the old information, not the old nested tiles. Four known stats use one stable row.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const footer=require('../footer-server'); const css=footer.CSS, file=fs.readFileSync(path.join(__dirname,'..','footer.css'),'utf8');
for(const src of [css,file]){
 assert.match(src,/\.ovf-numbers\{[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/,'four plain stat links');
 assert.match(src,/\.ovf-numbers\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,'two columns on phones');
 assert.match(src,/\.ovf-network-pulse \.ovf-who\[open\]\{[^}]*border:0/,'expanded details have no nested border');
 assert.match(src,/\.ovf-who-facts\{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between/,'today and presence facts align and wrap');
}
const o=footer.cleanOnline({total:0,members:0,guests:0,today:{people:0,peak:0},views_7d:0,counts:[{id:'joined',label:'Joined this week',value:0,url:'https://openvibe.network/stats'},{id:'posts',label:'Posts today',value:9,url:'https://openvibe.community/'},{id:'money',label:'Money',value:100,url:'https://openvibe.report/'}]});
const html=footer.onlineHTML(o,true);
assert.equal((html.match(/data-ovf-stat=/g)||[]).length,4,'zero is known, money is excluded');
assert.ok(!html.includes('Money')&&html.includes('0</b> here now'),'no invented revenue; known zero here');
assert.equal(footer.onlineHTML(footer.cleanOnline({}),true),'','unknown remains blank');
console.log('footer-pulse-tiles: four truthful unboxed links, reserved rows and presence facts');
