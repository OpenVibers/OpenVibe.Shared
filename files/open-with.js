'use strict';
// openvibe-shared/files/open-with: the one list of what a person can do next with a file, by kind.
// Every address here answered a GET on 2027-01-02. A new place is one line in ACTIONS.
// Each is { id, site, label, icon, kinds, href(file) } or { …, action } for a step the page does itself
// (Chat's "send" opens the Dock's Send to…). `icon` is a name in glyphs.js.

const ALL = null;   // every kind
const lower = (f) => String(f && f.name || '').toLowerCase();
const isJson = (f) => f && f.kind === 'tree' && (f.mime === 'application/json' || /\.json$/.test(lower(f)));
const isYaml = (f) => /\.ya?ml$/.test(lower(f)) || (f && (f.mime === 'application/yaml' || (f.code && f.code.lang === 'yaml')));
const isDelimited = (f) => f && f.kind === 'table' && /^text\//.test(f.mime || '');

const ACTIONS = Object.freeze([
    { id: 'tools-json', site: 'OpenVibe.Tools', label: 'Format the JSON', icon: 'code', kinds: ['tree', 'geo', 'notebook'], when: (f) => f.kind !== 'tree' || isJson(f), href: () => 'https://json.openvibe.tools/' },
    { id: 'tools-csv', site: 'OpenVibe.Tools', label: 'Open in the CSV tool', icon: 'table', kinds: ['table'], when: isDelimited, href: () => 'https://csv.openvibe.tools/' },
    { id: 'tools-markdown', site: 'OpenVibe.Tools', label: 'Open in the Markdown tool', icon: 'file', kinds: ['markdown'], href: () => 'https://markdown.openvibe.tools/' },
    { id: 'tools-yaml', site: 'OpenVibe.Tools', label: 'Check the YAML', icon: 'list', kinds: ['code', 'text', 'tree'], when: isYaml, href: () => 'https://yaml.openvibe.tools/' },
    { id: 'tools-compare', site: 'OpenVibe.Tools', label: 'Compare with another', icon: 'columns', kinds: ['text', 'code', 'log', 'markdown', 'diff', 'tree', 'table'], href: () => 'https://compare.openvibe.tools/' },
    { id: 'community-paste', site: 'OpenVibe.Community', label: 'Share as a paste', icon: 'clipboard', kinds: ['text', 'code', 'log', 'markdown', 'diff', 'tree'], href: () => 'https://openvibe.community/new' },
    { id: 'chat-send', site: 'OpenVibe.Chat', label: 'Send in Chat', icon: 'send', kinds: ALL, action: 'send' },
    { id: 'locker-keep', site: 'OpenVibe.Locker', label: 'Keep in Locker', icon: 'lock', kinds: ALL, href: () => 'https://openvibe.locker/drive' },
    { id: 'ask-vibe', site: 'OpenVibe.Chat', label: 'Ask Vibe about it', icon: 'brain', kinds: ALL, href: askVibe },
].map((a) => Object.freeze(a)));

// Ask Vibe with the file in hand: its name, and its address when it has a public one (as the navbar's Ask Vibe does).
function askVibe(f) {
    const name = String(f && f.name || '').slice(0, 200);
    const url = f && typeof f.url === 'string' && /^https:\/\//.test(f.url) && f.url.length <= 400 ? f.url : null;
    const ask = name ? `About the file ${name}` : 'About this file';
    return `https://openvibe.chat/vibe?ask=${encodeURIComponent(ask)}${url ? `&from=${encodeURIComponent(url)}` : ''}`;
}

// What fits this file (a file-view@1 model, or { kind, name, mime, url }): [{ id, site, label, icon, href } | { …, action }].
function forFile(file) {
    const f = file && typeof file === 'object' ? file : {};
    const kind = f.kind || 'binary';
    const out = [];
    for (const a of ACTIONS) {
        if (a.kinds && !a.kinds.includes(kind)) continue;
        if (a.when && !a.when(f)) continue;
        const item = { id: a.id, site: a.site, label: a.label, icon: a.icon };
        if (a.href) item.href = a.href(f); else item.action = a.action;
        out.push(item);
    }
    return out;
}

module.exports = { ACTIONS, forFile };
