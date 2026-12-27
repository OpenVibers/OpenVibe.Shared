#!/usr/bin/env node
'use strict';
// Each standalone Shared widget may be the only stylesheet loaded by a host.
// Its single CSS import carries the content hash of the common colour rule.
const fs = require('fs');
const path = require('path');
const { hashAsset } = require('../assets');
const ROOT = path.join(__dirname,'..');
const FILES = ['theme-loader.css','kit.css','ov-save.css','ov-share.css','ov-views.css','ov-home.css','ov-user.css','user-card.css'];
const file = 'ov-small-actions.css';
const line = () => `@import url("./${file}?v=${hashAsset(fs.readFileSync(path.join(ROOT,file)))}");\n`;
function run(check=false) {
    const prefix=line();
    const stale=[];
    for(const name of FILES) {
        const full=path.join(ROOT,name), old=fs.readFileSync(full,'utf8');
        const next=prefix+old.replace(/^@import url\("\.\/ov-small-actions\.css(?:\?v=[a-f0-9]+)?"\);\r?\n/,'');
        if(old!==next){stale.push(name);if(!check)fs.writeFileSync(full,next);}
    }
    return stale;
}
if(require.main===module) {
    const check=process.argv.includes('--check'),stale=run(check);
    if(check&&stale.length){console.error('stale shared action imports: '+stale.join(', '));process.exitCode=1;}
}
module.exports={FILES,file,line,run};
