'use strict';
// One source, identical inline copies for independently loadable classic scripts.
// Like scripts/build-usernames.js this avoids an extra request or a new required global.
const fs = require('node:fs');
const path = require('node:path');
const policy = require('../network-origin');
const widgets = [
    'account-switcher', 'action-center', 'agent-session', 'agent-sheet', 'dock-actor', 'dock-agent', 'dock-code', 'dock-timeline',
    'dock', 'footer', 'history', 'island', 'items', 'machines', 'navbar', 'notification-ui', 'openvibe-sw', 'ov-chat-cards',
    'ov-composer', 'ov-gate', 'ov-guest-ask', 'ov-harness', 'ov-home', 'ov-labels', 'ov-locker', 'ov-related',
    'ov-run', 'ov-save', 'ov-searchbox', 'ov-session', 'ov-terms', 'ov-thread', 'ov-trending', 'ov-user', 'ov-wallet',
    'player-prefs', 'profile-panel', 'purse', 'search', 'shipped', 'sso-client', 'theme-loader', 'user-card',
    'ov-analytics', 'ov-glyphs', 'notification-live', 'presence',
];
const noFetch = new Set(['island','ov-chat-cards','ov-related','ov-terms','ov-thread','ov-user','player-prefs','purse','ov-analytics','ov-glyphs','notification-live']);
for (const name of widgets) {
    const file = path.resolve(__dirname, '..', name + '.js');
    const orig = fs.readFileSync(file, 'utf8');
    const marker = /^([ \t]*)\/\/ BEGIN network origin policy \(scripts\/build-network-origin\.js\)\n[\s\S]*?^[ \t]*\/\/ END network origin policy/m;
    const strict = /^([ \t]*)['"]use strict['"];/m;
    const m = marker.exec(orig) || strict.exec(orig);
    if (!m) throw new Error('No strict mode/marker in ' + name);
    const pad = m[1];
    const fns = Object.values(policy).map(fn => fn.toString().split('\n').map(s => pad + s).join('\n'));
    if (!noFetch.has(name)) fns.push(pad + "const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;");
    const block = pad + '// BEGIN network origin policy (scripts/build-network-origin.js)\n' + fns.join('\n') + '\n' + pad + '// END network origin policy';
    const out = marker.test(orig) ? orig.replace(marker, () => block) : orig.replace(strict, v => v + '\n' + block);
    if (out !== orig) {
        if (process.argv.includes('--check')) throw new Error('Run node scripts/build-network-origin.js: ' + name);
        fs.writeFileSync(file, out);
    }
}
module.exports = widgets;
