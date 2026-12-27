'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { FILES,file,line,run }=require('../scripts/small-actions-css');
const files=require('../files');
assert.ok(files.STYLES.includes(file),'sites serve the canonical stylesheet');
assert.deepEqual(run(true),[],'standalone widget imports carry the current source hash');
for(const name of FILES)assert.ok(fs.readFileSync(path.join(__dirname,'..',name),'utf8').startsWith(line()),name);
// theme-loader.css names no url() (display-comfort.test.js: the boot look fetches nothing more). theme-loader.js links the
// actions' pair beside it instead, so a Share button stands readable before ov-share.css is fetched, on every page.
assert.ok(!FILES.includes('theme-loader.css')&&!/url\(/.test(fs.readFileSync(path.join(__dirname,'..','theme-loader.css'),'utf8')),'theme-loader.css imports nothing');
{
    const vm=require('node:vm');
    const links=[];const attrs=new Map();
    const html={style:{setProperty(){},removeProperty(){}},classList:{add(){},remove(){}},setAttribute:(k,v)=>attrs.set(k,String(v)),getAttribute:(k)=>(attrs.has(k)?attrs.get(k):null),removeAttribute:(k)=>attrs.delete(k)};
    const head={appendChild:(l)=>links.push(l)};
    const sandbox={JSON,Object,String,Number,Math,Array,Promise,Error,URL,URLSearchParams,Date,setTimeout(){},clearTimeout(){},
        document:{documentElement:html,readyState:'complete',cookie:'',head,body:null,querySelector:()=>null,getElementById:(id)=>links.find((l)=>l.id===id)||null,createElement:()=>({}),referrer:'',visibilityState:'visible',addEventListener(){}},
        localStorage:{getItem:()=>null,setItem(){},removeItem(){}},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
        location:{hostname:'openvibe.live',protocol:'https:',search:'',href:'https://openvibe.live/'},history:{state:null,replaceState(){}},
        getComputedStyle:()=>({getPropertyValue:()=>''}),matchMedia:()=>({matches:false,addEventListener(){}}),
        fetch:()=>Promise.resolve({ok:false,json:()=>Promise.resolve(null)}),CustomEvent:class{},addEventListener(){},dispatchEvent(){}};
    sandbox.window=sandbox;sandbox.globalThis=sandbox;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','theme-loader.js'),'utf8'),sandbox);
    sandbox.OpenVibeThemeLoader.display.set({contrast:'more'},{local:true});
    const actions=links.filter((l)=>l.rel==='stylesheet'&&/\/ov-small-actions\.css\?v=[0-9a-f]{12}$/.test(l.href));
    assert.equal(actions.length,1,'theme-loader.js links ov-small-actions.css once, by hash: '+links.map((l)=>l.href).join(' '));
    assert.ok(links.some((l)=>/\/theme-loader\.css(\?|$)/.test(l.href)),'beside theme-loader.css');
}
console.log('small-actions-css: one shared, revisioned stylesheet for all independent widget loads');
