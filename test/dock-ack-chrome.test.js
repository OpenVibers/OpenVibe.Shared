'use strict';
// True UI/transport: only synthetic users, no actual upload, messages, Wallet data or account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { serverNav } = require('../frame');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-ack-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const people = [
    { id: 7, username: 'sample', subject: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPA' },
    { id: 8, username: 'fixture', display_name: 'Fixture' },
];
const links = [{ href: '/start', label: 'Get started', icon: 'fa-house' }, { href: '/guide', label: 'Guide', icon: 'fa-list' }];
const now = new Date().toISOString();
const row = (id) => ({ id, created_at: now, username: 'fixture', message: 'Ordinary message ' + id });
const ids = Array.from({ length: 501 }, (_, i) => i + 1);
let state;
const reset = () => { state = { gets: [], reads: [], heldReads: new Set(), sends: [], nextGets: [], nextReads: [], nextSends: [], rows: [], holdCss: false, holdJs: null, dock: { open: false, tab: 'activity' } }; };

function html(nav, theme) {
    const config = { service: 'codes', user: people[0], token: 'synthetic-dock-token', countViews: false, wallet: false, notifications: false, messages: false, auth: 'external', links };
    return '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dock</title><link rel="icon" href="data:,"><script>' +
        'localStorage.setItem("ov_theme",JSON.stringify({id:' + JSON.stringify(theme) + '}));localStorage.setItem("ov_display",JSON.stringify({seasonal:"off",scheme:"manual"}));' +
        // Capture only the five-second DM poll, not auth/save/edit/paint timers. Releasing loopback responses is separate.
        'const later=setTimeout, cancel=clearTimeout; let tick=1e7; window.polls=new Map(); window.setTimeout=(fn,ms,...a)=>{if(ms!==5000 || typeof fn!=="function" || !String(fn).includes("=> pull(")) return later(fn,ms,...a); const id=tick++; polls.set(id,()=>{polls.delete(id);fn(...a);}); return id;};window.clearTimeout=(id)=>polls.delete(id)||cancel(id);' +
        'const nativeFetch=fetch;window.completed=0;window.readsSettled=0;window.fetch=async (...a)=>{const u=new URL(a[0], location.href);if(u.origin!==location.origin) return new Response("{}",{status:404});const r=await nativeFetch(...a);if(/\\/api\\/dm\\/conversations\\/\\d+\\/(messages|read)/.test(u.pathname)){const isRead=u.pathname.endsWith("/read"),json=r.json.bind(r);r.json=async()=>{try{return await json();}finally{completed++;if(isRead)later(()=>{readsSettled++;},0);}};}return r;};' +
        // The page's visibility, switchable by a case (headless Chrome is always visible).
        'window.pageVisibility="visible";Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>window.pageVisibility});Object.defineProperty(document,"hidden",{configurable:true,get:()=>window.pageVisibility==="hidden"});' +
        // Browser File and the real picker/submit UI; only replace the provider upload with a held promise.
        // Chat's socket for edits: a stand-in a case delivers dm_edited frames through (nothing connects anywhere).
        'window.sockets=[];window.WebSocket=class{constructor(u){this.url=u;sockets.push(this);}send(){}close(){}};' +
        'window.uploads=[];window.OpenVibeComposer={uploadToMedia(file,progress,signal){return new Promise(resolve=>uploads.push({resolve,signal}));}};' +
        '</script><script src="/theme-loader.js"></script><body><style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px system-ui}</style>' +
        (nav ? serverNav({ service: 'codes', name: 'OpenVibe.Codes', links }) : '<div id="navbar-mount"></div>') +
        '<main><h1>Fixture host</h1><button id="wallet-open">Wallet reason</button></main><script src="/navbar.js"></script><script>window.bootNavbar=()=>OpenVibeNavbar.init({...'+ JSON.stringify(config) +
        ',frameBase:location.origin+"/frame",dockApiBase:location.origin,dockChatBase:location.origin});document.querySelector("#wallet-open").onclick=()=>OpenVibeNavbar.openWallet({note:"Fixture reason for opening Wallet"});' + (nav ? '' : 'bootNavbar();') + '</script>';
}
const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://fixture');
    const f = state;
    const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (u.pathname === '/page' || u.pathname === '/nav') {
        res.setHeader('content-type', 'text/html');
        return res.end(html(u.pathname === '/nav', u.searchParams.get('theme')));
    }
    if (u.pathname === '/navbar.css' && f.holdCss) {
        f.releaseCss = () => serveCss(req, res); return;
    }
    if (serveCss(req, res)) return;
    if (u.pathname === '/api/v1/me/dock') {
        if (req.method === 'PUT') {
            let raw = '';
            for await (const chunk of req) raw += chunk;
            Object.assign(f.dock, JSON.parse(raw));
        }
        return json(200, { state: f.dock, counts: { running: 1, waiting: 0, unread: 0 } });
    }
    if (u.pathname === '/api/dm/unread') return json(200, { unread: 1 });
    if (u.pathname === '/api/dm/conversations') return json(200, { conversations: [11, 12].map(id => ({ id, name: 'Conversation ' + id, participants: people, last_message: 'Test', last_message_at: now })) });
    const dm = /^\/api\/dm\/conversations\/(\d+)\/(messages|read)$/.exec(u.pathname);
    if (dm && dm[2] === 'messages' && req.method === 'GET') {
        const after = Number(u.searchParams.get('after')) || 0;
        const before = Number(u.searchParams.get('before')) || 0;
        res.setHeader('cache-control', 'no-store');
        f.gets.push({ conv: Number(dm[1]), after, ...(before ? { before } : {}) });
        const next = f.nextGets.shift();
        // As Chat answers: a page of newer ones for a poll; else the newest 50 (below `before`), newest first, with `more`.
        const below = before ? f.rows.filter(m => m.id < before) : f.rows;
        const body = after ? { messages: f.rows.filter(m => m.id > after).slice(0, 50) } : { messages: below.slice(-50).reverse(), more: below.length > 50 };
        if (next?.rows) body.messages = next.rows;
        if (next?.hold) { next.release = () => json(next.status || 200, body); return; }
        return json(next?.status || 200, body);
    }
    if (dm && req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        // A case may switch the Dock to a second synthetic account; any other token is a fault.
        assert.ok(['Bearer synthetic-dock-token', 'Bearer synthetic-other-token'].includes(req.headers.authorization));
        if (dm[2] === 'messages') {
            f.sends.push({ conv: Number(dm[1]), body });
            const held = f.nextSends.shift();
            if (held) { held.release = () => json(200, { message: row(42) }); return; }
            return json(200, { message: row(42) });
        }
        const next = f.nextReads.shift();
        const incoming = body.message_ids;
        const accepted = next?.accepted || (incoming || []).slice(0, 500);
        const answer = () => json(next?.status || 200, { ok: true, accepted });
        f.reads.push({ conv: Number(dm[1]), incoming, accepted, status: next?.status || 200, auth: req.headers.authorization });
        if (next?.hold) {
            f.heldReads.add(next);
            next.release = () => { f.heldReads.delete(next); answer(); };
            return;
        }
        return answer();
    }
    if (/^\/[a-z0-9.-]+\.(js|woff2)$/.test(u.pathname)) {
        const file = path.join(ROOT, u.pathname.slice(1));
        if (fs.existsSync(file)) {
            res.setHeader('content-type', u.pathname.endsWith('.js') ? 'text/javascript' : 'font/woff2');
            // A case may hold one script (the link cards) to answer a render that was asked before an edit came.
            if (f.holdJs === u.pathname) { f.releaseJs = () => fs.createReadStream(file).pipe(res); return; }
            return fs.createReadStream(file).pipe(res);
        }
    }
    return json(404, {});
});
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, label) {
    const end = Date.now() + 2200;
    for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > end) throw Error(label);
        await wait(15);
    }
}
const dom = (p, expression, label) => until(() => p.evaluate(expression), label);
const selector = (s) => 'document.querySelector(' + JSON.stringify(s) + ')';
const click = (p,s) => dom(p, '(()=>{const node=' + selector(s) + '; if(!node) return false; node.click(); return true;})()', 'control ' + s);
const polls = (p) => dom(p, 'polls.size', 'DM polling stopped');
const step = async (p) => {
    await polls(p);
    // Listening to the server count alone advances the fake poll while the browser's last receipt is still pending.
    // A response intentionally held for a detached view is the only one this step must not wait for.
    await dom(p, 'readsSettled >= ' + (state.reads.length - state.heldReads.size), 'receipt settled before advancing time');
    await p.evaluate('polls.values().next().value()');
};
const opened = async (p, n) => {
    await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', 'two displayed conversations');
    await p.evaluate('document.querySelectorAll(".ovdk-chat")[' + n + '].click()');
    await dom(p, '!!document.querySelector(".ovdk-send textarea")', 'the real DM composer');
};
const openDock = async (p) => {
    await dom(p, '!!window.OpenVibeDock', 'navbar mounted the Dock');
    await p.evaluate('OpenVibeDock.open({tab:"chats"})');
    await opened(p, 0);
};
const frames = 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))';
const settleResponse = async (p, release) => {
    const count = await p.evaluate('completed');
    release();
    await dom(p, 'completed>' + count, 'response reached the browser');
    await p.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
};
// The navbar mounting the Dock again for a second synthetic account (an account switch in another tab), or the first one.
const mountOther = 'OpenVibeDock.mount({token:()=>"synthetic-other-token",me:"other",meSubject:"usr_01JAB2C3D4E5F6G7H8J9K0OTHR"})';
const mountFirst = 'OpenVibeDock.mount({token:()=>"synthetic-dock-token",me:"sample",meSubject:' + JSON.stringify(people[0].subject) + '})';
const cases = {
    'ordinary upload belongs to its original view': async (p) => {
        state.rows = [row(1)];
        await openDock(p); await polls(p);
        const attach = async () => {
            await p.evaluate('(()=>{const d=new DataTransfer();d.items.add(new File(["sample"],"sample.txt",{type:"text/plain"}));const f=document.querySelector(".ovdk-send input");f.files=d.files;f.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector(".ovdk-send textarea").value="sample";document.querySelector(".ovdk-send").requestSubmit();})()');
        };
        for (const next of [1, 0]) {
            await attach();
            await click(p, '.ovdk-back'); await opened(p, next); await polls(p);
            await p.evaluate('uploads.at(-1).resolve({id:"fixture-attachment"}); new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
            assert.equal(state.sends.length, 0, 'leaving and reopening do not dispatch a waiting upload to any view');
            assert.equal(await p.evaluate('!!uploads.at(-1).signal?.aborted'), true, 'the old upload was released');
        }
        await attach();
        await p.evaluate('uploads.at(-1).resolve({id:"fixture-attachment"})');
        await until(() => state.sends.length, 'same-view upload and send');
        assert.deepEqual(state.sends, [{ conv: 11, body: { message: 'sample', attachments: ['fixture-attachment'] } }]);
        await dom(p, '!document.querySelector(".ovdk-go").disabled', 'same-view send settled');
        const held = {};
        state.nextSends.push(held);
        await p.evaluate('document.querySelector(".ovdk-send textarea").value="already sent";document.querySelector(".ovdk-send").requestSubmit()');
        await until(() => held.release, 'old POST was dispatched while its view was active');
        await click(p, '.ovdk-back'); await opened(p, 1); await polls(p);
        await p.evaluate('document.querySelector(".ovdk-send textarea").value="new draft"');
        const reads = state.gets.length;
        await settleResponse(p, held.release);
        assert.equal(state.gets.length, reads, 'an old send response does not pull or ack from either detached view');
        assert.equal(await p.evaluate('document.querySelector(".ovdk-send textarea").value'), 'new draft');
        assert.deepEqual(state.sends[1], { conv: 11, body: { message: 'already sent' } });
    },
    'reopening a conversation fences the detached GET': async (p) => {
        const old = { hold: true, rows: [row(900)] };
        state.nextGets.push(old); state.rows = [row(1)];
        await openDock(p);
        await until(() => old.release, 'old request reached the server');
        await click(p, '.ovdk-back'); await opened(p, 0);
        await until(() => state.reads.length, 'first new-view read'); await polls(p);
        assert.deepEqual(state.reads.map(r => r.incoming), [[1]]);
        await settleResponse(p, old.release);
        state.rows.push(row(2));
        await step(p);
        await until(() => state.gets.length >= 3, 'current view polled');
        assert.equal(state.gets[2].after, 1, 'a detached response cannot move the new view cursor to 900');
        await until(() => state.reads.length === 2, 'new message acknowledged');
        assert.deepEqual(state.reads.map(r => r.incoming), [[1], [2]]);
        assert.deepEqual(await p.evaluate('[...document.querySelectorAll(".ovdk-msg")].map(x=>Number(x.dataset.id))'), [1, 2]);
    },
    'empty, duplicate and nonrendered IDs never mark the unread tail': async (p) => {
        await openDock(p);
        await until(() => state.reads.length === 1, 'explicit empty acknowledgement');
        assert.deepEqual(state.reads[0].incoming, []);
        state.nextGets.push({ rows: [row(1), row('1'), row(null), row('not-an-id'), row(2)] });
        await step(p);
        await until(() => state.reads.length === 2, 'only rendered valid IDs acknowledged');
        assert.deepEqual(state.reads[1].incoming, [1, 2]);
        assert.deepEqual(await p.evaluate('[...document.querySelectorAll(".ovdk-msg")].map(x=>Number(x.dataset.id))'), [1, 2]);
    },
    'a failed GET still retries only pending receipts in the active view': async (p) => {
        const old = { hold: true };
        state.nextReads.push(old, { status: 503 }, { accepted: [1] });
        state.rows = [row(1)];
        await openDock(p); await until(() => old.release, 'old receipt reached server');
        await click(p, '.ovdk-back'); state.rows.push(row(2)); await opened(p, 0);
        await until(() => state.reads.length === 2, 'new receipt failed independently');
        assert.deepEqual([...state.reads[1].incoming].sort((a, b) => a - b), [1, 2]);
        await settleResponse(p, old.release);
        state.nextGets.push({ status: 503 });
        await step(p);
        await until(() => state.reads.length === 3, 'receipt retry after failed GET');
        assert.deepEqual(state.reads[2].incoming, [1, 2], 'old-view receipt must not clear ID 1 in new view');
        await step(p);
        await until(() => state.reads.length === 4, 'successful 200 partial acknowledgement retried');
        assert.deepEqual(state.reads[3].incoming, [2]);
        await step(p); await polls(p);
        assert.equal(state.reads.length, 4, 'confirmed IDs do not get resent');
    },
    'a message that comes while the page is hidden is read only once it is shown': async (p) => {
        state.rows = [row(1)];
        await openDock(p);
        await until(() => state.reads.length === 1, 'first receipt');
        await p.evaluate('pageVisibility="hidden";document.dispatchEvent(new Event("visibilitychange"))');
        state.rows.push(row(2));
        await step(p); await polls(p);
        await dom(p, '[...document.querySelectorAll(".ovdk-msg")].some(x=>x.dataset.id==="2")', 'the hidden page still draws the new message');
        await wait(300);
        assert.equal(state.reads.length, 1, 'no receipt while the page is hidden');
        await step(p); await polls(p); await wait(150);
        assert.equal(state.reads.length, 1, 'a later poll while hidden sends no receipt either');
        await p.evaluate('pageVisibility="visible";document.dispatchEvent(new Event("visibilitychange"))');
        await until(() => state.reads.length === 2, 'receipt once shown');
        assert.deepEqual(state.reads[1].incoming, [2]);
    },
    'a receipt held while hidden is never sent as the account that came after': async (p) => {
        state.rows = [row(1)];
        await openDock(p);
        await until(() => state.reads.length === 1, 'first receipt');
        await p.evaluate('pageVisibility="hidden";document.dispatchEvent(new Event("visibilitychange"))');
        state.rows.push(row(2));
        await step(p); await polls(p);
        await dom(p, '[...document.querySelectorAll(".ovdk-msg")].some(x=>x.dataset.id==="2")', 'the hidden page draws message 2');
        // Another tab switched accounts: the navbar mounts the Dock again with the new person's token (mountDock).
        await p.evaluate(mountOther);
        await p.evaluate('pageVisibility="visible";document.dispatchEvent(new Event("visibilitychange"))');
        assert.equal(await p.evaluate('polls.size + document.querySelectorAll(".ovdk-msg").length'), 0, "the first account's thread and its poll went with the switch");
        await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', "the second account's list");
        assert.deepEqual(state.reads.slice(1).map(r => [r.auth, r.incoming]), [], 'message 2 was drawn for the first account; the next one did not read it');
        // The first account mounted again: nothing is sent for it until it opens the conversation and is shown it, as it.
        await p.evaluate(mountFirst);
        assert.equal(await p.evaluate('polls.size'), 0, 'no thread polls for the first account');
        await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', "the first account's list");
        assert.equal(state.reads.length, 1, 'no receipt for what the first account is not shown');
        await opened(p, 0);
        await until(() => state.reads.length === 2, 'receipt for the first account');
        assert.deepEqual([state.reads[1].auth, state.reads[1].incoming], ['Bearer synthetic-dock-token', [1, 2]]);
    },
    'a second account in the same conversation reads its own messages, never into the first account': async (p) => {
        state.rows = [row(1)];
        await openDock(p);
        await until(() => state.reads.length === 1, 'first receipt');
        await polls(p);
        state.rows.push(row(2));
        // Another tab switched to a second account that is in the same conversation: the navbar mounts the Dock again.
        await p.evaluate(mountOther);
        // Its view is gone at once: no poll is left to fetch with the second account's token into the first one's receipts.
        assert.equal(await p.evaluate('polls.size'), 0, "the first account's view never polls with the second account's token");
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg").length'), 0, "the first account's thread is not left on screen");
        // The second account opens the conversation: it fetches and reads what it is shown, as itself.
        await opened(p, 0);
        await until(() => state.reads.length === 2, "the second account's receipt");
        assert.deepEqual([state.reads[1].auth, state.reads[1].incoming], ['Bearer synthetic-other-token', [1, 2]]);
        // Back to the first account: nothing the second one saw is sent as the first.
        await p.evaluate(mountFirst);
        assert.equal(await p.evaluate('polls.size + document.querySelectorAll(".ovdk-msg").length'), 0, "the second account's thread and its poll went with the switch back");
        await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', "the first account's list");
        assert.deepEqual(state.reads.slice(2).map(r => [r.auth, r.incoming]), [], 'no receipt as the first account for a message it was not shown');
    },
    'scrolling up loads the older messages and reads each page once it is drawn': async (p) => {
        state.rows = ids.slice(0, 120).map(row);
        await openDock(p);
        await until(() => state.reads.length === 1, 'the newest page read');
        assert.deepEqual(state.reads[0].incoming, ids.slice(70, 120));
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 50 && document.querySelector(".ovdk-thread").scrollTop > 240', 'the thread opened at its newest message');
        await p.evaluate(frames);
        assert.equal(state.gets.filter(g => g.before).length, 0, 'opening at the newest message loads nothing older');
        assert.equal(await p.evaluate('(()=>{const b=document.querySelector(".ovdk-older");return !!b && !b.hidden && b.getBoundingClientRect().height >= 44;})()'), true, 'the older button shows, 44 px tall');
        const anchor = 'document.querySelector(".ovdk-msg[data-id=\x2775\x27]").getBoundingClientRect().top';
        const scrollUp = async (n) => {
            await p.evaluate('document.querySelector(".ovdk-thread").scrollTop = 60');
            await dom(p, 'document.querySelectorAll(".ovdk-msg").length === ' + n, n + ' messages after scrolling up');
        };
        // Where message 75 sits once scrolled near the top, measured before the scroll's page arrives.
        const before = await p.evaluate('document.querySelector(".ovdk-thread").scrollTop = 60, ' + anchor);
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 100', '100 messages after scrolling up');
        assert.deepEqual(state.gets.filter(g => g.before).map(g => g.before), [71]);
        await until(() => state.reads.length === 2, 'the older page read');
        assert.deepEqual(state.reads[1].incoming, ids.slice(20, 70));
        assert.ok(Math.abs(await p.evaluate(anchor) - before) < 4, 'what was on screen stays where it was');
        await p.evaluate('document.querySelector(".ovdk-thread").scrollTop = 1e6'); await p.evaluate(frames);
        await scrollUp(120);
        await until(() => state.reads.length === 3, 'the oldest page read');
        assert.deepEqual(state.reads[2].incoming, ids.slice(0, 20));
        assert.deepEqual(state.gets.filter(g => g.before).map(g => g.before), [71, 21]);
        assert.deepEqual(await p.evaluate('[...document.querySelectorAll(".ovdk-msg")].map(x=>Number(x.dataset.id))'), ids.slice(0, 120));
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-thread .ovdk-day").length'), 1, 'one day line for one day');
        assert.equal(await p.evaluate('document.querySelector(".ovdk-older").hidden'), true, 'nothing older: the button goes');
        await p.evaluate('document.querySelector(".ovdk-thread").scrollTop = 10'); await p.evaluate(frames); await wait(100);
        assert.equal(state.gets.filter(g => g.before).length, 2, 'no page asked above the first message');
    },
    'an older page that fails, comes while hidden, or comes after leaving reads nothing it should not': async (p) => {
        state.rows = ids.slice(0, 60).map(row);
        state.nextGets.push({}, { status: 503 });
        await openDock(p);
        await until(() => state.reads.length === 1, 'the newest page read');
        await click(p, '.ovdk-older');
        await dom(p, 'document.querySelector(".ovdk-older").textContent.includes("did not load")', 'a failed page says so');
        assert.equal(await p.evaluate('document.querySelector(".ovdk-older").hidden'), false, 'a failed page is not "nothing older"');
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg").length'), 50);
        // Two presses while one page is on its way ask once.
        const held = { hold: true };
        state.nextGets.push(held);
        await p.evaluate('document.querySelector(".ovdk-older").click();document.querySelector(".ovdk-older").click()');
        await until(() => held.release, 'the older page asked');
        await p.evaluate('pageVisibility="hidden";document.dispatchEvent(new Event("visibilitychange"))');
        await settleResponse(p, held.release);
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 60', 'the older page drawn while hidden');
        assert.equal(state.gets.filter(g => g.before).length, 2, 'two presses, one request');
        await wait(150);
        assert.equal(state.reads.length, 1, 'not read while the page is hidden');
        await p.evaluate('pageVisibility="visible";document.dispatchEvent(new Event("visibilitychange"))');
        await until(() => state.reads.length === 2, 'read once shown');
        assert.deepEqual(state.reads[1].incoming, ids.slice(0, 10));
        // A page that answers after the person left the conversation draws and reads nothing.
        state.rows = ids.slice(0, 60).map(row);
        await click(p, '.ovdk-back'); await opened(p, 1);
        await until(() => state.reads.length === 3, 'the second conversation read');
        const late = { hold: true };
        state.nextGets.push(late);
        await click(p, '.ovdk-older');
        await until(() => late.release, 'the older page asked');
        await click(p, '.ovdk-back');
        await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', 'back on the list');
        // settleResponse waits for the answer to be parsed and two frames, so a draw would be on screen by now.
        await settleResponse(p, late.release);
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg").length'), 0, 'a late page is not drawn');
        await wait(150);
        assert.equal(state.reads.length, 3, 'a late page is not read');
    },
    'an edit that comes while the older page is on its way is drawn with that page': async (p) => {
        state.rows = ids.slice(0, 120).map(row);
        // Message 20 was edited twice; the page carries the later edit, the socket only brings the earlier one late.
        state.rows[19] = { ...row(20), message: 'Page edit of 20', edited_at: '2026-12-31 12:00:00' };
        await openDock(p);
        await until(() => state.reads.length === 1, 'the newest page read');
        await dom(p, 'sockets.length === 1 && typeof sockets[0].onmessage === "function"', "Chat's edit socket");
        const edit = (id, message, at) => p.evaluate('sockets.at(-1).onmessage({data:' + JSON.stringify(JSON.stringify({ type: 'dm_edited', conversation_id: 11, message: { id, message, edited_at: at } })) + '})');
        const text = (id) => p.evaluate('(()=>{const t=document.querySelector(".ovdk-msg[data-id=\x27' + id + '\x27] .ovdk-text");if(!t) return null;const c=t.cloneNode(true),e=c.querySelector(".ovdk-edited");if(e) e.remove();return [c.textContent, !!e];})()');
        // Chat answers the page of 21–70 before message 70 is edited; the edit reaches the Dock before that answer.
        const held = { hold: true };
        state.nextGets.push(held);
        await click(p, '.ovdk-older');
        await until(() => held.release, 'the older page asked');
        await edit(70, 'old', '2026-12-31 09:00:00');
        await edit(70, 'new', '2026-12-31 10:00:00');
        await edit(70, 'older than new', '2026-12-31 09:30:00');
        await settleResponse(p, held.release);
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 100', 'the older page drawn');
        assert.deepEqual(await text(70), ['new', true], 'the latest edit that came while the page was held is drawn, marked');
        assert.deepEqual(await text(69), ['Ordinary message 69', false], 'the others are as Chat sent them');
        // Polls after 120 never fetch 70 again, so nothing else would have put it right.
        state.rows.push(row(121));
        await step(p);
        await dom(p, '!!document.querySelector(".ovdk-msg[data-id=\x27121\x27]")', 'the next poll drawn');
        assert.deepEqual(await text(70), ['new', true]);
        // Once drawn, an edit shows at once.
        await edit(69, 'Edited after draw', '2026-12-31 10:00:00');
        assert.deepEqual(await text(69), ['Edited after draw', true]);
        // The page's own later version wins over an earlier edit held for it.
        const second = { hold: true };
        state.nextGets.push(second);
        await click(p, '.ovdk-older');
        await until(() => second.release, 'the oldest page asked');
        await edit(20, 'Socket edit of 20', '2026-12-31 11:00:00');
        await settleResponse(p, second.release);
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 121', 'the oldest page drawn');
        assert.deepEqual(await text(20), ['Page edit of 20', true], 'the page carries a later edit than the one held');
        // An edit held for a page that answers after the view left goes with it: the conversation opened again is Chat's.
        state.rows = ids.slice(0, 120).map(row);
        const reopen = async (n) => {
            const reads = state.reads.length;
            await opened(p, 0);
            await until(() => state.reads.length === reads + 1, 'the conversation read again');
            await dom(p, 'sockets.length === ' + n + ' && typeof sockets[' + (n - 1) + '].onmessage === "function"', 'the new view\x27s edit socket');
        };
        await click(p, '.ovdk-back'); await reopen(2);
        const late = { hold: true };
        state.nextGets.push(late);
        await click(p, '.ovdk-older');
        await until(() => late.release, 'the older page asked');
        await edit(70, 'Edit for the old view', '2026-12-31 13:00:00');
        await click(p, '.ovdk-back');
        await dom(p, 'document.querySelectorAll(".ovdk-chat").length === 2', 'back on the list');
        await settleResponse(p, late.release);
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg").length'), 0, 'a late page is not drawn');
        await reopen(3);
        await click(p, '.ovdk-older');
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 100', 'the older page drawn again');
        assert.deepEqual(await text(70), ['Ordinary message 70', false], 'an edit held by a view that left is not drawn in the next one');
    },
    'an edit takes away the link previews of the words it replaced': async (p) => {
        const link = (url, title) => [{ url: 'https://example.org/' + url, title }];
        state.rows = ids.slice(0, 120).map(row);
        state.rows[59] = { ...row(60), message: 'Page edit of 60 https://example.org/page', edited_at: '2026-12-31 12:00:00', embeds: link('page', 'Page link') };
        state.rows[68] = { ...row(69), embeds: link('kept', 'Kept link') };
        state.rows[69] = { ...row(70), embeds: link('old', 'Old link') };
        state.rows[109] = { ...row(110), embeds: link('drawn', 'Drawn link') };
        state.rows[114] = { ...row(115), embeds: link('late', 'Late link') };
        // The link cards' script is held: the newest page asks to draw 110's and 115's previews before it has come.
        state.holdJs = '/ov-linkcard.js';
        await openDock(p);
        await until(() => state.reads.length === 1, 'the newest page read');
        await dom(p, 'sockets.length === 1 && typeof sockets[0].onmessage === "function"', "Chat's edit socket");
        await until(() => state.releaseJs, 'the link cards asked for');
        const edit = (m) => p.evaluate('sockets.at(-1).onmessage({data:' + JSON.stringify(JSON.stringify({ type: 'dm_edited', conversation_id: 11, message: m })) + '})');
        const cards = (id) => p.evaluate('[...document.querySelectorAll(".ovdk-msg[data-id=\x27' + id + '\x27] .ovdk-links a.ovlc-title")].map(a=>[a.textContent,a.href])');
        const words = (id) => p.evaluate('(()=>{const t=document.querySelector(".ovdk-msg[data-id=\x27' + id + '\x27] .ovdk-text").cloneNode(true);t.querySelector(".ovdk-edited")?.remove();return t.textContent;})()');
        // 115 is edited to words with no address before its preview is drawn: the old preview, arriving late, is not drawn.
        await edit({ id: 115, message: 'Late words', edited_at: '2026-12-31 09:00:00' });
        state.releaseJs();
        await dom(p, '!!window.OVLinkCard && !!document.querySelector(".ovdk-msg[data-id=\x27110\x27] .ovdk-links .ovlc")', "110's preview drawn");
        await p.evaluate(frames);
        assert.equal(await words(115), 'Late words');
        assert.deepEqual(await cards(115), [], 'a preview of the words before the edit is not drawn when it comes late');
        // 110's preview is on screen; the edit takes it away at once.
        assert.deepEqual(await cards(110), [['Drawn link', 'https://example.org/drawn']]);
        await edit({ id: 110, message: 'Drawn words', edited_at: '2026-12-31 09:00:00' });
        assert.equal(await words(110), 'Drawn words');
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg[data-id=\x27110\x27] .ovdk-links").length'), 0, 'the drawn preview goes with the edit');
        // Edits that come while the page above is on its way: 70 loses the page's old preview; 60's page is newer and keeps its own.
        const held = { hold: true };
        state.nextGets.push(held);
        await click(p, '.ovdk-older');
        await until(() => held.release, 'the older page asked');
        await edit({ id: 70, message: 'new', edited_at: '2026-12-31 10:00:00' });
        await edit({ id: 60, message: 'Socket edit of 60', edited_at: '2026-12-31 11:00:00' });
        await settleResponse(p, held.release);
        await dom(p, 'document.querySelectorAll(".ovdk-msg").length === 100', 'the older page drawn');
        // The link cards are loaded, so a preview for this page is drawn within the frames waited here.
        await dom(p, '!!document.querySelector(".ovdk-msg[data-id=\x2769\x27] .ovdk-links .ovlc") && !!document.querySelector(".ovdk-msg[data-id=\x2760\x27] .ovdk-links .ovlc")', "the page's previews drawn");
        await p.evaluate(frames);
        assert.equal(await words(70), 'new');
        assert.deepEqual(await cards(70), [], 'the edit held for the page drops the old words\x27 preview');
        assert.equal(await p.evaluate('!!document.querySelector(".ovdk-msg[data-id=\x2770\x27] a[href*=\\x22example.org/old\\x22]")'), false, 'no link to the old address');
        assert.deepEqual(await cards(69), [['Kept link', 'https://example.org/kept']], 'an unedited message keeps its preview');
        assert.equal(await words(60), 'Page edit of 60 https://example.org/page');
        assert.deepEqual(await cards(60), [['Page link', 'https://example.org/page']], 'a newer edit on the page keeps its own preview');
        // An edit that carries its own previews draws them instead of the old ones.
        await edit({ id: 69, message: 'Now https://example.org/new', edited_at: '2026-12-31 10:00:00', embeds: link('new', 'New link') });
        await dom(p, '!!document.querySelector(".ovdk-msg[data-id=\x2769\x27] a[href=\\x22https://example.org/new\\x22]")', "the edit's preview drawn");
        assert.deepEqual(await cards(69), [['New link', 'https://example.org/new']], 'only the edit\x27s preview');
    },
    'batch 501, never the unread tail': async (p) => {
        state.rows = ids.slice(0, 50).map(row);
        state.nextReads.push(...Array.from({ length: 10 }, () => ({ status: 503 })), {}, { status: 503 });
        await openDock(p);
        await until(() => state.reads.length === 1, 'first bounded receipt');
        state.rows = ids.map(row);
        for (let i = 2; i <= 10; i++) {
            await step(p); await until(() => state.reads.length === i, 'accumulate pending items');
        }
        await step(p);
        await until(() => state.reads.length >= 12 || state.reads.some(r => r.incoming?.length > 500), 'drain two bounded receipts');
        assert.deepEqual(state.reads.slice(10).map(r => r.incoming.length), [500, 1]);
        assert.deepEqual(state.reads[10].incoming, ids.slice(0, 500));
        assert.deepEqual(state.reads[11].incoming, [501]);
        await step(p);
        await until(() => state.reads.length === 13, 'second-batch transient failure retried');
        assert.deepEqual(state.reads[12].incoming, [501]);
        assert.equal(await p.evaluate('document.querySelectorAll(".ovdk-msg").length'), 501);
    },
    'mounted server navbar stays until CSS, hands off focus, and preserves Wallet note': async (p) => {
        await dom(p, '!!document.querySelector("[data-ov-server-nav] a[href=\\x27/start\\x27]")', 'fallback link');
        await p.evaluate('document.querySelector("[data-ov-server-nav] a[href=\\x27/start\\x27]").focus();bootNavbar()');
        await until(() => state.releaseCss, 'navbar CSS request is pending');
        assert.deepEqual(await p.evaluate('[!!document.querySelector("[data-ov-server-nav]"),document.activeElement.getAttribute("href")]'), [true, '/start']);
        state.releaseCss();
        await dom(p, '!document.querySelector("[data-ov-server-nav]")', 'client navbar replaces fallback after CSS');
        assert.equal(await p.evaluate('(()=>{const el=document.activeElement;return document.querySelector(".openvibe-navbar").contains(el) && !!el.getClientRects().length && (el.matches("a[href],button"));})()'), true, 'focus has a visible actionable client replacement');
        assert.equal(await p.evaluate('document.querySelectorAll("#navbar-mount > nav").length'), 1);
        await click(p, '#wallet-open');
        await dom(p, '!!document.querySelector(".ov-wallet")', 'local Wallet mounted');
        assert.deepEqual(await p.evaluate('[document.querySelector(".ov-wallet-reason")?.textContent,!!document.querySelector("[aria-describedby=ov-wallet-reason]")]'), ['Fixture reason for opening Wallet', true]);
    },
};

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const root = 'http://127.0.0.1:' + server.address().port;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dock-ack-'));
    const browser = await h.launch({ tmpDir: dir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const failures = [];
    try {
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) for (const [label, check] of Object.entries(cases)) {
            reset();
            const nav = label.startsWith('mounted server navbar');
            state.holdCss = nav;
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 820 });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme === 'paper' ? 'light' : 'dark' }] });
                await p.goto(root + (nav ? '/nav' : '/page') + '?theme=' + theme, { quietMs: 90, minMs: 20, maxMs: 2000 });
                await check(p);
                assert.equal(await p.evaluate('document.documentElement.scrollWidth'), width);
                assert.equal(await p.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--bg-primary").trim()'), theme === 'paper' ? '#faf8f5' : '#0a0f1c');
                assert.deepEqual(p.state.errors.filter(e => e.source === 'exception'), []);
                console.log('dock-ack-chrome:', width, theme, label);
            } catch (e) { failures.push(width + ' ' + theme + ' ' + label + ': ' + e.message + '\n' + JSON.stringify({ gets: state.gets, reads: state.reads.slice(-2).map(r => (r.incoming || []).slice(0, 3)), errors: p.state.errors.filter(e => e.source === 'exception') })); }
            finally { await p.close(); await browser.send('Target.disposeBrowserContext', { browserContextId: context.id }); }
        }
        assert.deepEqual(failures, []);
    } finally { await browser.close(); server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
