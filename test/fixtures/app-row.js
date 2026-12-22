'use strict';
const http = require('node:http');
const { BUILTIN_THEMES } = require('../../builtin-themes');
const { appRow } = require('../../showcase');
const { handler, url } = require('../../serve');
const { sites } = require('../../crawl-sites.json');

function demo(theme) {
    const nav = sites.slice(0, 13).map((s) => ({
        ...s, icon: s.id === 'media-hub' ? 'video' : s.id, tagline: s.description,
    }));
    const row = appRow({ service: 'live', frame: { nav }, extras: [
        { id: 'studio', name: 'Studio', href: '/studio', icon: 'studio', text: 'Edit a picture' },
    ], order: ['media-hub', 'tools', 'games', 'space'] });
    const vars = Object.entries(theme.variables).map(([k, v]) => k + ':' + v).join(';');
    return `<!doctype html><html lang="en" data-theme-mode="${theme.mode}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Explore OpenVibe</title>
<link rel="stylesheet" href="${url('ov-icons.css')}"><link rel="stylesheet" href="${url('ov-app-row.css')}">
<style>@font-face{font-family:OV;src:url("${url('ov-brand.woff2')}");font-weight:700 900}
:root{${vars}}body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:1rem system-ui,sans-serif}
main{max-width:1100px;margin:clamp(22px,5vw,60px) auto;padding:0 clamp(8px,3vw,32px)}
h1{font:800 clamp(24px,3vw,36px)/1.2 OV,system-ui,sans-serif;letter-spacing:-.035em;margin:0 0 10px;padding-left:12px}
</style><script src="${url('ov-app-row.js')}" defer></script></head><body><main><h1>Explore OpenVibe</h1>${row}</main></body></html>`;
}

module.exports = function demoServer() {
    const shared = handler();
    return http.createServer((req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        if (path.startsWith('/shared/')) {
            req.path = path.slice('/shared'.length);
            return shared(req, res, () => { res.writeHead(404); res.end(); });
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(path === '/studio' ? '<title>Studio</title>' : demo(BUILTIN_THEMES.find((t) => t.id === (path === '/paper' ? 'paper' : 'vibe'))));
    });
};
