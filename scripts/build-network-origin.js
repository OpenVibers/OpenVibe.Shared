'use strict';
// One policy, only the helpers each classic script needs. Keep the original fetch binding:
// several standalone fixtures pass it as a lexical argument, and real pages may install a
// mock/transport later. A shadowing globalThis.fetch would bypass those transports.
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const policy = require('../network-origin');
const widgets = [
    'account-switcher', 'action-center', 'agent-session', 'agent-sheet', 'dock-actor', 'dock-agent', 'dock-code', 'dock-timeline',
    'dock', 'footer', 'history', 'island', 'items', 'machines', 'navbar', 'notification-ui', 'openvibe-sw', 'ov-chat-cards',
    'ov-composer', 'ov-gate', 'ov-guest-ask', 'ov-harness', 'ov-home', 'ov-labels', 'ov-locker', 'ov-related',
    'ov-run', 'ov-save', 'ov-searchbox', 'ov-session', 'ov-terms', 'ov-thread', 'ov-trending', 'ov-user', 'ov-wallet',
    'player-prefs', 'profile-panel', 'purse', 'search', 'shipped', 'sso-client', 'theme-loader', 'user-card',
    'ov-analytics', 'ov-glyphs', 'notification-live', 'presence', 'live-mode',
];
const marker = /^[ \t]*\/\/ BEGIN network origin policy \(scripts\/build-network-origin\.js\)\n[\s\S]*?^[ \t]*\/\/ END network origin policy\n/m;
const strict = /^([ \t]*)['"]use strict['"];/gm;

// Rewrite only identifier calls, never comments, strings, property access or typeof fetch.
// The generated ovFetch function reads that same lexical fetch when called.
function rewritePolicy(name, orig) {
    let src = orig.replace(marker, '');
    const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true });
    const points = [];
    const visit = n => {
        if (!n || typeof n.type !== 'string') return;
        if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'fetch') points.push(n.callee.start);
        for (const v of Object.values(n)) {
            if (Array.isArray(v)) v.forEach(visit);
            else if (v && typeof v.type === 'string') visit(v);
        }
    };
    visit(ast);
    for (const pos of points.sort((a, b) => b-a)) src = src.slice(0, pos) + 'ovFetch' + src.slice(pos + 5);
    const wrapper = /\bovFetch\s*\(/.test(src);
    const used = new Set(Object.keys(policy).filter(k => new RegExp('\\b' + k + '\\b').test(src)));
    if (wrapper) used.add('ovNetworkFetch');
    // Include dependencies transitively and only once; no unused beacon/config/asset helpers.
    for (const key of used) {
        const body = policy[key].toString();
        for (const dep of Object.keys(policy)) if (new RegExp('\\b' + dep + '\\b').test(body)) used.add(dep);
    }
    const matches = [...src.matchAll(strict)];
    const m = name === 'ov-user' ? matches.at(-1) : matches[0];
    if (!m) throw new Error('No strict mode in ' + name);
    const pad = m[1];
    const fns = Object.entries(policy).filter(([key]) => used.has(key)).map(([,fn]) => fn.toString().split('\n').map(s => pad + s).join('\n'));
    if (wrapper) fns.push(pad + 'function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }');
    const block = '\n' + pad + '// BEGIN network origin policy (scripts/build-network-origin.js)\n' + fns.join('\n') + '\n' + pad + '// END network origin policy';
    return src.slice(0, m.index + m[0].length) + block + src.slice(m.index + m[0].length);
}
if (require.main === module) {
    for (const name of widgets) {
        const file = path.resolve(__dirname, '..', name + '.js');
        const orig = fs.readFileSync(file, 'utf8');
        const out = rewritePolicy(name, orig);
        if (out !== orig) {
            if (process.argv.includes('--check')) throw new Error('Run node scripts/build-network-origin.js: ' + name);
            fs.writeFileSync(file, out);
        }
    }
}
module.exports = { widgets, rewritePolicy };
