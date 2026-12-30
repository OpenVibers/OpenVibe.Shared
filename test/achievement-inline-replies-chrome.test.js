'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('achievement-inline-replies-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const subject = 'usr_01KKT9AC60KM7CRTB3WN1Z8P56';
const group = `${subject}~499000`;
const card = { id: `f:quest:achievement:${group}`, kind: 'quest', site: 'quest', site_name: 'Quest', subject,
    actor: { name: 'kingiscoolyt31' }, title: 'Finished 7 quests', text: '', at: new Date().toISOString(), url: `https://openvibe.quest/achievements/${group}`, counts: {},
    achievements: Array.from({ length: 7 }, (_, i) => ({ id: `q${i}`, kind: 'quest', title: ['Go live', 'Meet your neighbours', 'Play together', 'First post', 'A helpful reply', 'Share a picture', 'Explore the network'][i],
        url: `https://openvibe.quest/quests/q${i}?achievement=${group}`, image: null, rewards: ['25 XP', `Badge: ${i + 1}`, ...(i === 0 ? ['Item: Streamer hat'] : [])] })) };
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/shared/ov-home.css"></head><body style="margin:0;padding:16px;box-sizing:border-box;font-family:system-ui"><main id="cards" style="max-width:700px;margin:auto;display:grid;gap:24px"></main><script>
window.card = ${JSON.stringify(card)};
window.threads = {}; window.refs = []; window.reads = []; window.nextComment = 1;
window.holdPost = false; window.refusePost = false; window.holdResolve = false; window.releasePost = null;
// One Community thread per ref, as Network answers: a quest group and a game level never share replies.
window.threadFor = (ref) => { const key = [ref.service, ref.type, ref.id].join(':'); return threads[key] || (threads[key] = { id: 'cth_' + String(Object.keys(threads).length + 1).padStart(22, '0'), comments: [], likes: 0 }); };
const byId = (u) => { const id = decodeURIComponent((/\\/threads\\/([^/?]+)/.exec(u) || [])[1] || ''); return Object.values(threads).find((t) => t.id === id); };
window.EventSource = class { constructor() { window.stream = this; this.listeners = {}; } addEventListener(k, f) { this.listeners[k] = f; } close() {} };
window.emit = (event) => stream.onmessage({ data: JSON.stringify({ event }) });
window.fetch = async (url, options = {}) => {
    const u = String(url), body = options.body ? JSON.parse(options.body) : null;
    const result = (data) => ({ ok: true, status: 200, json: async () => data });
    const view = (t) => ({ id: t.id, comment_count: t.comments.length, forum_url: '/forum/around/test' });
    if (u.startsWith('/fixture/feed?')) return result({ items: [card, { ...card, id: 'f:quest:achievement:another-person', actor: { name: 'Another person' } }], next_cursor: null });
    if (u.includes('/items/ref?')) return result({ item: { ...card, by: card.actor.name } });
    if (u.endsWith('/resolve')) { refs.push(body.ref); if (holdResolve) return new Promise(() => {}); return result({ thread: view(threadFor(body.ref)) }); }
    const t = byId(u);
    if (!t) return { ok: false, status: 404, json: async () => ({}) };
    if (u.endsWith('/section-reactions')) { if (body) t.likes = body.value; return result({ sections: { item: { up: t.likes, down: 0, mine: t.likes } } }); }
    if (u.endsWith('/comments') && body) {
        if (refusePost) return { ok: false, status: 422, json: async () => ({ detail: 'Refused here' }) };
        const c = { id: nextComment++, message: body.message, author: { display_name: 'You', username: 'reader' }, created_at: new Date().toISOString(), upvotes: 0 };
        t.comments.push(c);
        // Community has stored the reply; its answer reaches the page later.
        if (holdPost) return new Promise((r) => { window.releasePost = () => r(result({ comment: c })); });
        return result({ comment: c });
    }
    reads.push(t.id);
    // Community lists one page of the oldest rows and counts the whole thread (comments/service.js list()).
    const limit = Number(new URL(u, location.href).searchParams.get('limit')) || 50, rows = t.comments.slice(0, limit);
    return result({ thread: view(t), comments: rows, next_cursor: t.comments.length > limit ? String(rows[rows.length - 1].id) : null, viewer: { signed_in: true, can_comment: true } });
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
            await p.evaluate("cards.textContent = ''; reads = []; const level = { ...card, id: 'f:games:level:existing-level', kind: 'game', title: 'Reached level 2', achievements: [{ ...card.achievements[0], kind: 'level', title: 'Reached level 2' }] }; for (let i=0; i<2; i++) cards.append(OpenVibeHome.card(level, { token: 'test-viewer', user: {} })); document.querySelectorAll('.ovfd-reply').forEach(a => a.click())");
            await wait(p, "document.querySelectorAll('.ovfd-sheet-list').length === 2 && [...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('No comments yet'))");
            const ids = await p.evaluate(`({ quest: threadFor({ service: 'quest', type: 'achievement', id: '${group}' }).id, level: threadFor({ service: 'games', type: 'level', id: 'existing-level' }).id, reads: [...new Set(reads)] })`);
            assert.notStrictEqual(ids.level, ids.quest, 'a game level and a quest group have their own threads');
            assert.deepStrictEqual(ids.reads, [ids.level], 'the level cards read only the level thread');
            assert.ok(await p.evaluate("[...document.querySelectorAll('.ovfd-sheet-list')].every(x => !x.textContent.includes('Congratulations!'))"), 'no quest reply shows under the level');
            await p.evaluate("{ const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Level up!'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "[...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('Level up!') && !x.textContent.includes('Congratulations!'))");
            await p.evaluate("threadFor({ service: 'games', type: 'level', id: 'existing-level' }).comments.push({ id: nextComment++, message: 'A reply from elsewhere', author: { display_name: 'Elsewhere', username: 'elsewhere' }, created_at: new Date().toISOString(), upvotes: 0 }); emit({ source: 'community', event_type: 'community.achievement.changed', visibility: 'public', payload: { ref: { service: 'games', type: 'level', id: 'existing-level' } } })");
            await wait(p, "[...document.querySelectorAll('.ovfd-sheet-list')].every(x => x.textContent.includes('A reply from elsewhere')) && [...document.querySelectorAll('.ovfd-like')].every(x => x.getAttribute('aria-pressed') === 'false')");
            await p.close();
        }
        {
            // refresh-during-submit: Community stores the first reply, the same card refreshes before the answer arrives, and
            // the person starts the next draft. The late answer keeps that draft, one row for the reply and a count of 1.
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 1100 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 10000 });
            await p.evaluate("cards.textContent = ''; cards.append(OpenVibeHome.card(JSON.parse(JSON.stringify(card)), { token: 'test-viewer', user: { username: 'reader' } })); document.querySelector('.ovfd-reply').click()");
            await wait(p, "!!document.querySelector('.ovfd-inline textarea:not([disabled])') && !!document.querySelector('.ovfd-inline form').__ovc && document.querySelector('.ovfd-sheet-list').textContent.includes('No comments yet')");
            const state = "({ box: document.querySelector('.ovfd-inline textarea').value, ids: [...document.querySelectorAll('.ovfd-sheet-list .ovfd-cm-wrap')].map(w => w.__id), count: document.querySelector('.ovfd-reply .ovfd-act-n').textContent })";
            await p.evaluate("{ holdPost = true; const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'First reply'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "typeof releasePost === 'function'");
            await p.evaluate(`emit({ source: 'community', event_type: 'community.achievement.changed', visibility: 'public', payload: { ref: { service: 'quest', type: 'achievement', id: '${group}' } } })`);
            await wait(p, "document.querySelector('.ovfd-sheet-list').textContent.includes('First reply')");
            // Settle the card's later reads so the DOM shows exactly what the late answer left.
            await p.evaluate("{ holdPost = false; holdResolve = true; window.before = refs.length; const box = document.querySelector('.ovfd-inline textarea'); box.value = 'next draft'; box.dispatchEvent(new Event('input')); releasePost() }");
            await wait(p, 'refs.length > before');
            assert.deepStrictEqual(await p.evaluate(state), { box: 'next draft', ids: [1], count: '1' }, 'the late answer keeps the newer draft, one row and a count of 1');
            // The card's held read keeps it busy, so the answer itself is the signal: it adds the row, clears and frees the box at once.
            await p.evaluate("{ const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Second reply'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "document.querySelector('.ovfd-sheet-list').textContent.includes('Second reply')");
            assert.deepStrictEqual(await p.evaluate(state), { box: '', ids: [1, 2], count: '2' }, 'a reply with no refresh adds one row and clears its own text');
            await p.evaluate("{ refusePost = true; const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Refused draft'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "!document.querySelector('.ovfd-inline .ovfd-sheet-err').hidden");
            assert.deepStrictEqual(await p.evaluate(state), { box: 'Refused draft', ids: [1, 2], count: '2' }, 'a refused reply keeps its draft');
            await p.close();
        }
        {
            // refresh-at-page-boundary: the thread holds 50 replies; reply 51 is stored, a refresh during its send reads a count
            // of 51 with only the oldest 50 rows, then the answer arrives. One row for it, the newer draft kept, and 51, not 52.
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 1100 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 10000 });
            await p.evaluate(`{ const t = threadFor({ service: 'quest', type: 'achievement', id: '${group}' }); for (let i = 0; i < 50; i++) t.comments.push({ id: nextComment++, message: 'Earlier ' + (i + 1), author: { display_name: 'Someone', username: 'someone' }, created_at: new Date().toISOString(), upvotes: 0 }); cards.textContent = ''; cards.append(OpenVibeHome.card(JSON.parse(JSON.stringify(card)), { token: 'test-viewer', user: { username: 'reader' } })); document.querySelector('.ovfd-reply').click() }`);
            await wait(p, "!!document.querySelector('.ovfd-inline textarea:not([disabled])') && !!document.querySelector('.ovfd-inline form').__ovc && document.querySelectorAll('.ovfd-sheet-list .ovfd-cm-wrap').length === 50");
            const state = "({ box: document.querySelector('.ovfd-inline textarea').value, ids: [...document.querySelectorAll('.ovfd-sheet-list .ovfd-cm-wrap')].map(w => w.__id), count: document.querySelector('.ovfd-reply .ovfd-act-n').textContent })";
            const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
            assert.deepStrictEqual(await p.evaluate(state), { box: '', ids: upTo(50), count: '50' }, 'the first page and the whole count');
            await p.evaluate("{ holdPost = true; const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Reply 51'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "typeof releasePost === 'function'");
            // Mark the painted rows, so the wait below sees the refresh's own repaint.
            await p.evaluate(`document.querySelector('.ovfd-sheet-list .ovfd-cm-wrap').dataset.before = '1'; emit({ source: 'community', event_type: 'community.achievement.changed', visibility: 'public', payload: { ref: { service: 'quest', type: 'achievement', id: '${group}' } } })`);
            await wait(p, "!document.querySelector('.ovfd-sheet-list [data-before]') && document.querySelectorAll('.ovfd-sheet-list .ovfd-cm-wrap').length === 50");
            assert.deepStrictEqual(await p.evaluate(state), { box: 'Reply 51', ids: upTo(50), count: '51' }, 'the refresh counts the stored reply beyond its page');
            await p.evaluate("{ holdPost = false; holdResolve = true; window.before = refs.length; const box = document.querySelector('.ovfd-inline textarea'); box.value = 'next draft'; box.dispatchEvent(new Event('input')); releasePost() }");
            await wait(p, 'refs.length > before');
            assert.deepStrictEqual(await p.evaluate(state), { box: 'next draft', ids: upTo(51), count: '51' }, 'the late answer past the page adds one row and no second count');
            // No read during this send: the answer is the only news of reply 52 and counts it once.
            await p.evaluate("{ const f = document.querySelector('.ovfd-inline form'); f.querySelector('textarea').value = 'Reply 52'; f.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })) }");
            await wait(p, "document.querySelector('.ovfd-sheet-list').textContent.includes('Reply 52')");
            assert.deepStrictEqual(await p.evaluate(state), { box: '', ids: upTo(52), count: '52' }, 'a genuinely new reply over the page counts once');
            await p.close();
        }
        console.log('achievement-inline-replies-chrome: 390/1280 dark/light, seven quests, inline reply/like sync, live growth keeps draft and focus, one thread per ref, refresh during submit, refresh at the page boundary');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
