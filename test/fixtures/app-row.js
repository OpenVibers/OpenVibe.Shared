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
main{margin:clamp(22px,5vw,60px) 0}
h1{font:800 clamp(24px,3vw,36px)/1.2 OV,system-ui,sans-serif;letter-spacing:-.035em;margin:0 0 10px;padding-inline:clamp(18px,7vw,100px)}
</style><script src="${url('ov-app-row.js')}" defer></script></head><body><main><h1>Explore OpenVibe</h1>${row}</main></body></html>`;
}

module.exports = function demoServer() {
    const shared = handler();
    const held = new Set();
    return http.createServer((req, res) => {
        const address = new URL(req.url, 'http://localhost'), path = address.pathname;
        if (path === '/split-go') {
            held.forEach((go) => go());
            held.clear();
            return res.end();
        }
        if (path.startsWith('/shared/')) {
            req.path = path.slice('/shared'.length);
            return shared(req, res, () => { res.writeHead(404); res.end(); });
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        const page = path === '/studio' ? '<title>Studio</title>' : demo(BUILTIN_THEMES.find((t) => t.id === (path === '/paper' ? 'paper' : 'vibe')));
        // ?split: the page comes in two parts, cut after the row's ninth link, as on a slow network or a busy computer where
        // the browser draws a frame before the row has all its links. The rest waits for /split-go (the page asks once it
        // has drawn the first part), or 10 s at most.
        if (!address.searchParams.has('split')) return res.end(page);
        const cut = page.split('<a class="ov-row-app"', 10).join('<a class="ov-row-app"').length;
        res.write(page.slice(0, cut));
        const go = () => { clearTimeout(timer); held.delete(go); res.end(page.slice(cut)); };
        const timer = setTimeout(go, 10000);
        held.add(go);
    });
};
