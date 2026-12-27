'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
if (!h.findChrome()) throw new Error('Real Chrome is required for this test');
const subject = 'usr_01KKT9AC60KM7CRTB3WN1Z8P56';
const group = `${subject}~499000`;
const card = { id: `f:quest:achievement:${group}`, kind: 'quest', site: 'quest', site_name: 'Quest', subject,
    actor: { name: 'kingiscoolyt31' }, title: 'Finished 7 quests', text: '', at: new Date().toISOString(), url: `https://openvibe.quest/achievements/${group}`, counts: {},
    achievements: Array.from({ length: 7 }, (_, i) => ({ id: `q${i}`, kind: 'quest', title: ['Go live', 'Meet your neighbours', 'Play together', 'First post', 'A helpful reply', 'Share a picture', 'Explore the network'][i],
        url: `https://openvibe.quest/quests/q${i}?achievement=${group}`, image: null, rewards: ['25 XP', `Badge: ${i + 1}`, ...(i === 0 ? ['Item: Streamer hat'] : [])] })) };
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/shared/ov-home.css"></head><body style="margin:0;padding:16px;box-sizing:border-box;font-family:system-ui"><main id="cards" style="max-width:700px;margin:auto;display:grid;gap:24px"></main><script>
window.card = ${JSON.stringify(card)};
window.comments = []; window.likes = 0; window.refs = [];
window.EventSource = class { constructor() { window.stream = this; this.listeners = {}; } addEventListener(k, f) { this.listeners[k] = f; } close() {} };
window.emit = (event) => stream.onmessage({ data: JSON.stringify({ event }) });
window.fetch = async (url, options = {}) => {
    const u = String(url), body = options.body ? JSON.parse(options.body) : null;
    const result = (data) => ({ ok: true, status: 200, json: async () => data });
    const thread = { id: 'cth_aaaaaaaaaaaaaaaaaaaaaa', comment_count: comments.length, forum_url: '/forum/around/test' };
    if (u.startsWith('/fixture/feed?')) return result({ items: [card, { ...card, id: 'f:quest:achievement:another-person', actor: { name: 'Another person' } }], next_cursor: null });
    if (u.includes('/items/ref?')) return result({ item: { ...card, by: card.actor.name } });
    if (u.endsWith('/resolve')) { refs.push(body.ref); return result({ thread }); }
    if (u.endsWith('/section-reactions')) { if (body) likes = body.value; return result({ sections: { item: { up: likes, down: 0, mine: likes } } }); }
    if (u.endsWith('/comments') && body) { const c = { id: comments.length + 1, message: body.message, author: { display_name: 'You', username: 'reader' }, created_at: new Date().toISOString(), upvotes: 0 }; comments.push(c); return result({ comment: c }); }
    if (u.includes('/threads/')) return result({ thread, comments, viewer: { signed_in: true, can_comment: true } });
    return { ok: false, status: 404, json: async () => ({}) };
};
</script><script src="/shared/ov-home.js"></script><script>
for (let i = 0; i < 2; i++) cards.append(OpenVibeHome.card(JSON.parse(JSON.stringify(card)), { token: 'test-viewer', user: { username: 'reader' } }));
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const file = String(req.url).split('?')[0].replace(/^\/shared\//, '');
    if (/^[a-z-]+\.js$/.test(file) && fs.existsSync(path.join(__dirname, '..', file))) { res.setHeader('Content-Type', 'application/javascript'); return res.end(fs.readFileSync(path.join(__dirname, '..', file))); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(page);
});
(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-achievement-')) });
    const wait = async (p, exp) => { for (let n = 0; n < 100; n++) { if (await p.evaluate(exp)) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Not ready: ${exp}`); };
    try {
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 1100 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 10000 });
            const vars = BUILTIN_THEMES.find((t) => t.slug === (theme === 'dark' ? 'midnight' : 'bright')).variables;
            await p.evaluate(`for (const [k,v] of Object.entries(${JSON.stringify(vars)})) document.documentElement.style.setProperty(k,v); document.documentElement.dataset.themeMode = '${theme}'; document.body.style.background = 'var(--bg-primary)'; document.body.style.color = 'var(--text-primary)'`);
            await wait(p, "document.querySelectorAll('.ovfd-achievement').length === 2");
            assert.strictEqual(await p.evaluate("document.querySelector('.ovfd-achievement summary').textContent"), 'and 4 more');
            assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovfd-achievement-list > .ovfd-achievement-item').length"), 6);
            assert.strictEqual(await p.evaluate("document.querySelector('.ovfd-achievement h3').textContent"), 'kingiscoolyt31 finished 7 quests');
            assert.ok(await p.evaluate("document.querySelector('.ovfd-achievement-card').getBoundingClientRect().width >= Math.min(cards.clientWidth, 720) - 1"), 'standalone cards fill their available width');
            await p.evaluate("document.querySelector('details').open = true; document.querySelectorAll('.ovfd-reply').forEach(a => a.click())");
            await wait(p, "document.querySelectorAll('.ovfd-inline textarea:not([disabled])').length === 2");
            await wait(p, "[...document.querySelectorAll('.ovfd-inline form')].every(f => !!f.__ovc)");
            assert.strictEqual(await p.evaluate("getComputedStyle(document.querySelector('.ovfd-inline .ovfd-sheet')).opacity"), '1', 'inline replies are visibly painted');
            assert.strictEqual(await p.evaluate("getComputedStyle(document.querySelector('.ovfd-inline [data-ovc-tools]')).display"), 'flex', 'composer tools share one row');
            await p.evaluate("const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Congratulations!'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true }))");
            await wait(p, "[...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('Congratulations!'))");
            assert.strictEqual(await p.evaluate("new Set(refs.map(r => JSON.stringify(r))).size"), 1, 'all surfaces resolve one ref');
            await p.evaluate("document.querySelector('.ovfd-like').click()");
            await wait(p, "[...document.querySelectorAll('.ovfd-like')].every(x => x.getAttribute('aria-pressed') === 'true')");
            await p.evaluate(`const box = document.querySelector('.ovfd-inline textarea'); box.value = 'Keep my draft'; box.focus(); card.achievements.push({ ...card.achievements[0], id: 'q8', title: 'One more quest' }); emit({ source:'quest', event_type:'quest.completed', visibility:'public', payload:{ group_id:'${group}', achievement:card.achievements[7] } })`);
            await wait(p, "document.querySelector('.ovfd-achievement h3').textContent.includes('8 quests')");
            assert.strictEqual(await p.evaluate("document.activeElement.value"), 'Keep my draft', 'live growth keeps focus and reply draft');
            assert.strictEqual(await p.evaluate("document.querySelector('details').open"), true, 'live growth preserves expansion');
            assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${width}/${theme}: no horizontal overflow`);
            fs.mkdirSync('/tmp/achievement-card-shots', { recursive: true });
            const shot = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
            fs.writeFileSync(`/tmp/achievement-card-shots/${width}-${theme}.png`, Buffer.from(shot.data, 'base64'));
            await p.evaluate("cards.textContent = ''; OpenVibeHome.feed(cards, { frameBase: '/fixture', siteLines: false })");
            await wait(p, "document.querySelectorAll('#cards .ovfd-achievement').length === 2");
            assert.strictEqual(await p.evaluate("document.querySelectorAll('#cards .ovfd-achievement').length"), 2, 'the feed keeps two people with identical quest titles as separate rich cards');
            await p.evaluate("cards.textContent = ''; const level = { ...card, id: 'f:games:level:existing-level', kind: 'game', title: 'Reached level 2', achievements: [{ ...card.achievements[0], kind: 'level', title: 'Reached level 2' }] }; for (let i=0; i<2; i++) cards.append(OpenVibeHome.card(level, { token: 'test-viewer', user: {} })); document.querySelectorAll('.ovfd-reply').forEach(a => a.click())");
            await wait(p, "document.querySelectorAll('.ovfd-sheet-list').length === 2 && [...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('Congratulations!'))");
            await p.evaluate("comments.push({ ...comments[0], id: 2, message: 'A reply from elsewhere' }); likes = 0; emit({ source: 'community', event_type: 'community.achievement.changed', visibility: 'public', payload: { ref: { service: 'games', type: 'level', id: 'existing-level' } } })");
            await wait(p, "[...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('A reply from elsewhere')) && [...document.querySelectorAll('.ovfd-like')].every(x => x.getAttribute('aria-pressed') === 'false')");
            await p.close();
        }
        console.log('achievement-inline-replies-chrome: 390/1280 dark/light, seven quests, inline reply/like sync, live growth keeps draft and focus');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
