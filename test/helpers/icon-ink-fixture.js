'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const root = path.join(__dirname, '../..');
const kit = require('../../kit');
const glyphs = require('../../glyphs');
const showcase = require('../../showcase');
const footer = require('../../footer');
const serveCss = require('./serve-css');
const emoteUrl = 'data:image/svg+xml,' + encodeURIComponent(glyphs.svg('smile').replace('currentColor', '#94a3b8'));
const names = ['plus', 'close', 'mic', 'send', 'play', 'pause', 'volume', 'more', 'search', 'bell', 'user', 'gear', 'check', 'copy', 'chevron'];

async function start() {
    const server = http.createServer((req, res) => {
        if (serveCss(req, res)) return;
        const file = new URL(req.url, 'http://local').pathname.slice(1).replace(/^shared\//, '');
        if (/^[\w-]+\.(css|js)$/.test(file) && fs.existsSync(path.join(root, file))) {
            res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'application/javascript');
            return res.end(fs.readFileSync(path.join(root, file)));
        }
        if (/^(?:glyph-fonts\/)?[a-z0-9.-]+\.woff2$/.test(file) && fs.existsSync(path.join(root, file))) {
            res.setHeader('content-type', 'font/woff2');
            return res.end(fs.readFileSync(path.join(root, file)));
        }
        if (file.startsWith('api/')) {
            res.setHeader('content-type', 'application/json');
            return res.end(JSON.stringify({ notifications: [{ id: 1, title: 'Fixture notification', message: 'A message', type: 'info', is_read: false, created_at: '2026-01-01T00:00:00.000Z' }], total: 1, has_more: false, count: 1, tabs: { all: 1 }, items: [] }));
        }
        const part = new URL(req.url, 'http://local').searchParams.get('part');
        const parts = {
            footer: footer.ssr({ service: 'design', variant: 'full', networkLinks: [{ name: 'Chat', url: 'https://openvibe.chat' }], showNetwork: true, structuredData: false }) + '<script src="/ov-icons.js"></script>',
            showcase: `<link rel="stylesheet" href="/showcase.css"><link rel="stylesheet" href="/shipped.css"><main>${showcase.features({ title: 'Make things', items: [{ icon: 'grid', title: 'Components', text: 'Build with shared parts.', href: '/components' }, { icon: 'spark', title: 'Create', text: 'Make something new.', href: '/create' }] })}${showcase.nextSteps({ items: [{ to: 'chat', what: 'Start a conversation', text: 'Choose a room and say hello.', href: '/chat' }] })}${showcase.faq({ items: [['Is it free?', 'Yes.', 'coin'], ['Can I use my own project?', 'Use the shared parts.', 'code'], ['Where do I start?', 'Choose a component.', 'grid']] })}<a id="shipped" href="/changes"></a></main><script src="/shipped.js"></script><script>OpenVibeShipped.renderLatest(document.querySelector('#shipped'),{entries:[{service:'design',subject:'Icons stay centred in every state',deployed_at:'2026-12-27T00:00:00Z'}]},{service:'design'});</script>`,
            player: '<link rel="stylesheet" href="/player.css"><video data-ov-player playsinline preload="none" style="width:100%;aspect-ratio:16/9"></video><script src="/player.js"></script>',
            notifications: `<div id="notifications"></div><script src="/notification-ui.js"></script><script>OpenVibeNotifications.init({token:'fixture-not-auth',apiBase:location.origin}); window.notes=OpenVibeNotifications.renderMenuNotifications(document.querySelector('#notifications'),()=>{});notes.showAll();</script>`,
            frame: `<div id="navbar-mount"></div><p>Fixture page</p><script src="/navbar.js"></script><script>window.fetch=async()=>new Response('{}',{status:200,headers:{'content-type':'application/json'}});OpenVibeNavbar.init({service:'chat',user:{id:1,username:'fixture',display_name:'Fixture'},links:[{label:'See',href:'/',icon:'eye'},{label:'Make',href:'/',icon:'wand'},{label:'Rules',href:'/',icon:'scale'},{label:'Use',href:'/',icon:'terminal'}],networkLinks:false,countViews:false,notifications:false});</script>`,
            emotes: `<div id="emote-chat"></div><script>window.OVEmotes={sets:async()=>({openvibe:[{code:':fixture:',title:'Fixture smile',url:${JSON.stringify(emoteUrl)}}]})};</script><script src="/ov-composer.js"></script><script>window.chat=OpenVibeComposer.mount(document.querySelector('#emote-chat'),{preset:'post',tools:['emoji'],onSubmit:async()=>true});</script>`,
            picker: '<form><input id="pick" name="icon" data-ov-icon-picker value="plus"></form><script src="/ov-glyphs.js"></script><script src="/ov-icon-picker.js"></script>',
        };
        if (parts[part]) {
            res.setHeader('content-type', 'text/html');
            return res.end(`<!doctype html><html data-ov-motion="full"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font:16px Arial;background:#101720;color:#e5e7eb}html[data-theme-mode=light] body{background:#fff;color:#172033}</style></head><body>${parts[part]}</body></html>`);
        }
        res.setHeader('content-type', 'text/html');
        res.end(`<!doctype html><html data-ov-motion="full"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/ov-glyphs.css">
<style>body{margin:16px;color:#e5e7eb;background:#101720;font:16px Arial}html[data-theme-mode=light] body{color:#172033;background:#fff}.sample{display:inline-block;margin:4px}.sample label{display:block;font-size:12px}#chat{margin-top:20px}#glyphs{display:grid;grid-template-columns:repeat(auto-fit,minmax(52px,1fr));gap:6px}.glyph-cell{width:40px;height:40px;display:grid;place-items:center;padding:0;border:0;color:inherit;background:#8882}.glyph-cell svg{display:block;width:24px;height:24px}</style>
</head><body><main id="fixture"><div id="kit">${names.map((name) => `<div class="sample"><label>${name}</label>${kit.iconButton({ icon: name, label: name })}</div>`).join('')}</div>
<div id="native">${names.map((name) => `<div class="sample"><label>${name}</label><button class="ovk-icon-btn" aria-label="${name}">${glyphs.markup(name)}</button></div>`).join('')}</div>
<div id="nudges">${['forward', 'back', 'open', 'down'].map((name) => `<div class="sample">${kit.iconButton({ icon: name === 'open' ? 'send' : name, label: name, attrs: { 'data-nudge': name } })}</div>`).join('')}</div>
<div id="labelled">${['Save','Make','Reply','Settings'].map((label,i)=>kit.button({label,icon:['save','wand','reply','gear'][i],kind:'quiet',nudge:'forward',pressed:i===0})).join('')}</div>
<div id="tiles">${['play','send','arrow-right','chip','dot'].map(name=>kit.tile(name,{label:name})).join('')}</div>
<div id="chat"></div><div id="post"></div>
<details><summary>Glyph registry</summary><div id="glyphs">${glyphs.NAMES.map((name) => `<div><button id="glyph-${name}" class="glyph-cell" aria-label="${name}">${glyphs.svg(name)}</button><small>${name}</small></div>`).join('')}</div></details>
</main><script src="/ov-glyphs.js"></script><script src="/ov-composer.js"></script><script>
window.chat = OpenVibeComposer.mount(document.getElementById('chat'), { preset: 'chat', onSubmit: async()=>true });
window.post = OpenVibeComposer.mount(document.getElementById('post'), { preset: 'post', tools: ['photo','file','emoji','voice'], onSubmit: async()=>true });
</script></body></html>`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((resolve) => server.close(resolve)) };
}
module.exports = { start };
