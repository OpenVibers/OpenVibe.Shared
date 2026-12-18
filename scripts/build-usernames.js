'use strict';
// Standalone widgets can be loaded in any order or without the navbar. Keep the small helpers identical
// without an eager request or a new required global. The source is also an optional classic script.
const fs = require('node:fs');
const path = require('node:path');
const { ovAccountLabel, ovMentionText, ovNewSpelling } = require('../usernames');
const widgets = ['account-switcher', 'dock', 'footer', 'messages', 'navbar', 'ov-chat-cards', 'ov-composer', 'ov-home',
    'ov-share', 'ov-user', 'profile-panel', 'search', 'thread', 'user-card'];
for (const name of widgets) {
    const file = path.resolve(__dirname, '..', name + '.js');
    const orig = fs.readFileSync(file, 'utf8');
    const pad = ['messages', 'thread'].includes(name) ? '' : '    ';
    const fns = [ovAccountLabel];
    if (['messages', 'dock'].includes(name)) fns.push(ovMentionText);
    if (['navbar', 'account-switcher', 'profile-panel'].includes(name)) fns.push(ovNewSpelling);
    const block = pad + '// BEGIN username helpers (scripts/build-usernames.js)\n' + fns.map(fn =>
        fn.toString().split('\n').map((s, i) => pad + (i ? s.slice(4) : s)).join('\n')).join('\n') + '\n' + pad + '// END username helpers';
    const re = /^ *\/\/ BEGIN username helpers \(scripts\/build-usernames\.js\)\n[\s\S]*?^ *\/\/ END username helpers/m;
    if (!re.test(orig)) throw new Error('No username marker in ' + name);
    const out = orig.replace(re, () => block);
    if (out !== orig) {
        if (process.argv.includes('--check')) throw new Error('Run node scripts/build-usernames.js: ' + name);
        fs.writeFileSync(file, out);
    }
}
