'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const root = path.resolve(__dirname, '../..');
const id = (prefix, n) => `${prefix}_${String(n).padStart(26, '0')}`;
const subject = id('usr', 1);
const NETWORK_ORIGIN = 'https://openvibe.network';
const avatarUrl = `${NETWORK_ORIGIN}/avatar/u/${subject}`;
const avatarBody = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"><rect width="7" height="7" fill="#426"/></svg>').toString('base64');

// Keep the real cross-origin image URL and CSP in the fixture, but never fetch the synthetic account's avatar from Network.
async function openWalletPage(browser, context, options) {
    const page = await require('../../browser-harness').openPage(browser, context, options);
    const walletAvatarUrls = [];
    page.on('Fetch.requestPaused', ({ requestId, request, resourceType }) => {
        const url = new URL(request.url);
        const match = url.origin + url.pathname === avatarUrl && request.method === 'GET' && resourceType === 'Image';
        const done = match
            ? page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [
                { name: 'Content-Type', value: 'image/svg+xml' }, { name: 'Cache-Control', value: 'no-store' },
            ], body: avatarBody }).then(() => { walletAvatarUrls.push(request.url); })
            : page.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        done.catch((err) => page.state.errors.push({ source: 'fixture', text: err.message, url: request.url }));
    });
    await page.send('Fetch.enable', { patterns: [{ urlPattern: `${NETWORK_ORIGIN}/avatar/*`, requestStage: 'Request' }] });
    return { ...page, walletAvatarUrls };
}
const definitions = [
    { id: id('itd', 1), name: 'Rainbow Name', kind: 'live.name_effect', art: { token: 'name-fx-rainbow' }, issuer: 'service:live' },
    { id: id('itd', 2), name: 'Golden Crown', kind: 'live.hat', art: { emoji: '👑' }, issuer: 'service:live' },
    { id: id('itd', 3), name: 'Stardust', kind: 'live.particle', art: { emoji: '✦' }, issuer: 'service:live' },
];
const wallet = {
    subject: { type: 'user', id: subject }, currency: 'USD', money_writes_frozen: false, used_ai_this_month: true, bits_per_usd: 100,
    balances: {
        coins: { label: 'OpenCoins', amount: '160799', currency: 'opencoins', scale: 0, purpose: 'Free loyalty points: earned by taking part, spent on items across OpenVibe.', action: 'How to earn OpenCoins' },
        vibes: { label: 'Vibes', amount: '400', currency: 'vibes-bits', scale: 2, purpose: 'Your credit balance on OpenVibe: AI, desktops, items and tips for creators. Prepaid credits, not a bank account.', action: 'Add Vibes' },
        balance: { label: 'Balance', amount: '0', currency: 'USD', scale: 9, held: '0', purpose: 'Real money for AI and paid features.', action: 'Top up' },
    },
    checkout: { payments: { open: true }, providers: [{ name: 'stripe', hosts: ['checkout.stripe.com'] }], vibes: { minimum: 100, maximum: 100000, price_tiers: [{ min: 100, usd_per_bit: 0.012 }] }, topup: { enabled: true, amounts_cents: [1000, 2500], fee_bps: 0 } },
    recent_activity: [
        { id: 'a', at: '2026-11-08T12:00:00Z', kind: 'coins', amount: '50', label: 'for the quest Publish a video', subject: { name: 'Publish a video', url: 'https://openvibe.quest/quests/publish-a-video' }, site: 'OpenVibe.Quest', detail: '' },
        { id: 'c', at: '2026-11-08T11:00:00Z', kind: 'balance', amount: '-4200000', label: 'for an AI answer', subject: null, site: 'OpenVibe', detail: '' },
        { id: 'b', at: '2026-11-08T10:00:00Z', kind: 'vibes', amount: '-25', label: 'for a tip to @alice', subject: { name: '@alice', url: 'https://openvibe.live/@alice' }, site: 'OpenVibe', detail: '' },
    ],
};
// Vibes v2 (12-11): whole Vibes and Billing's six packs, the way Billing answers since #442.
const V2_TIERS = [{ min: 25000, usd_per_bit: 0.0105396 }, { min: 10000, usd_per_bit: 0.010549 }, { min: 5000, usd_per_bit: 0.010998 },
    { min: 2500, usd_per_bit: 0.011196 }, { min: 1000, usd_per_bit: 0.01149 }, { min: 0, usd_per_bit: 0.01198 }];
function v2Wallet() {
    const w = JSON.parse(JSON.stringify(wallet));
    w.balances.vibes.scale = 0;
    w.checkout.vibes = { minimum: 500, maximum: 10000000, bits_per_usd: 100, scale: 0, price_tiers: V2_TIERS, creator_receives_pct: 100, processing_fee: { pct: 0, cents: 0 } };
    return w;
}
function fixture({ changes = false, changeNet = 5, v2 = false, payments = null } = {}) {
    const calls = [], owned = new Set([definitions[1].id]);
    let slots = {}, base, readCursor = null;
    const windowRequests = [];
    let holdWindow = false;
    // The payments tests change Billing's answer between openings, fail it, or hold back an answer or a file.
    let pays = payments, walletFails = false, frozen = false;
    // The checkout tests: Billing's provider list and the hosted checkout URL a purchase answers with.
    let providers = null, checkoutUrl = null, buyRefusal = null, purchaseAnswers = [];
    const held = new Map(), missing = new Set();
    const later = (name, send) => (held.has(name) ? held.get(name).push(send) : send());
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        // The sheet asks Network's relay (/api/frame/wallet/…); the fixture answers as Billing and Inventory would.
        const pathname = url.pathname.startsWith('/api/frame/wallet/') ? url.pathname.slice('/api/frame/wallet'.length) : url.pathname;
        const json = (x, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
        if (pathname.startsWith('/api/') || pathname.startsWith('/changes')) {
            const chunks = []; for await (const chunk of req) chunks.push(chunk);
            const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
            calls.push({ path: pathname, method: req.method, body, authorization: req.headers.authorization, cookie: req.headers.cookie });
            if (pathname.startsWith('/changes') && changes) {
                if (req.method === 'PUT' && pathname === '/changes/read') { readCursor = body.cursor; return json({ currency: body.currency, read_cursor: readCursor }); }
                if (changes === 'unauthorized') return json({ error: 'Authentication required' }, 401);
                if (changes === 'many') {
                    const quests = ['Publish a video', 'Share a picture', 'Say hello in chat', 'Play a game', 'Wear an item', 'Live setup slot', 'Live setup method', 'Live setup restream', 'Live setup profile', 'Live setup emote'];
                    const moves = quests.map((q, i) => ({ id: 100 + i, at: new Date(Date.now() - (i + 1) * 3600e3).toISOString(), delta: 16100, label: `for the quest ${q}` }));
                    return json({ opencoins: { currency: 'opencoins', net: 161000, cursor: 110, moves }, vibes: { currency: 'vibes', net: 500, cursor: 7, moves: [{ id: 7, at: new Date(Date.now() - 1800e3).toISOString(), delta: 500, label: 'bought with your card' }] }, channel_points: null });
                }
                return json({ opencoins: { currency: 'opencoins', net: readCursor ? 0 : changeNet, cursor: 42, moves: readCursor ? [] : [{ id: 42, at: '2026-11-11T12:00:00Z', delta: changeNet, label: 'For a quest' }] }, vibes: null, channel_points: null });
            }
            if (pathname === '/api/v1/me/wallet') return later(pathname, () => {
                if (walletFails) return json({ detail: 'Your wallet could not be loaded. Try again in a moment.' }, 503);
                const w = v2 ? v2Wallet() : wallet;
                // Closed, Billing names no provider and says why (checkout.payments).
                const answer = pays ? { ...w, checkout: { ...w.checkout, payments: pays, providers: [] } } : providers ? { ...w, checkout: { ...w.checkout, providers } } : w;
                return json(frozen ? { ...answer, money_writes_frozen: true } : answer);
            });
            if (pathname === '/api/v1/store') return later(pathname, () => json({ items: definitions.map((d, i) => ({ ...d, preview: d.art, prices: { vibes: (i + 1) * 50, coins: (i + 1) * 250 }, available: true, owned: owned.has(d.id), slots: [d.kind.split('.')[1]], surfaces: [{ surface: 'chat' }, { surface: 'profile' }] })) }));
            if (pathname === '/api/v1/me/items') return json({ subject, instances: definitions.filter((d) => owned.has(d.id)).map((d) => ({ id: d.id.replace('itd_', 'inv_'), definition_id: d.id, state: 'owned' })), definitions: Object.fromEntries(definitions.map((d) => [d.id, d])), next_cursor: null });
            if (pathname.endsWith('/equipped')) { if (body) slots = { ...slots, [`${body.kind}:${body.slot}`]: body.instance_id ? { instance_id: body.instance_id } : null }; return json({ subject, slots }); }
            if (pathname === '/api/v1/kinds') return json({ kinds: definitions.map((d) => ({ id: d.kind, slots: [d.kind.split('.')[1]], surfaces: [{ surface: 'chat' }, { surface: 'profile' }] })) });
            // answerPurchases: the next Vibes purchases and top-ups answer these, in order ({ status, body }).
            if ((pathname === '/api/v1/me/vibes/buy' || pathname === '/api/v1/me/wallet/topups') && purchaseAnswers.length) { const a = purchaseAnswers.shift(); return json(a.body, a.status); }
            if (pathname === '/api/v1/me/vibes/buy' && buyRefusal) return json(buyRefusal, 409);
            if (pathname === '/api/v1/me/vibes/buy' && checkoutUrl) return json({ status: 'pending', checkout_url: checkoutUrl });
            if (pathname.endsWith('/buy')) { owned.add(pathname.split('/')[4]); return json({ status: 'fulfilled' }); }
            return json({ unread: 0, notifications: [], items: [] });
        }
        if (pathname === '/') {
            res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://openvibe.network; connect-src 'self'; font-src 'self'" });
            return res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wallet preview</title><link rel="icon" href="data:,"><style>body{margin:0;background:#111820;color:#e9edf2;font:16px system-ui;min-height:150vh}main{padding:90px 7%}h1{font-size:50px;letter-spacing:-2px}p{max-width:470px;line-height:1.6}@media(prefers-color-scheme:light){body{background:#f1f4f6;color:#25303d}}</style><script>if(location.search.includes('off=1'))document.documentElement.setAttribute('data-ov-motion','off');if(location.search.includes('calm=1'))document.documentElement.setAttribute('data-ov-motion','reduced');window._purseEffects=[];window._pursePieces=[];new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1&&n.classList.contains('ovp-delta'))window._purseEffects.push(n.textContent);if(n.nodeType===1&&n.classList.contains('ovp-bit'))window._pursePieces.push(n.textContent)}))).observe(document.documentElement,{childList:true,subtree:true});const originalFetch=window.fetch.bind(window);window.fetch=(u,o)=>new URL(u,location.href).origin===location.origin?originalFetch(u,o):Promise.resolve(new Response(JSON.stringify({items:[],notifications:[],unread:0}),{headers:{'Content-Type':'application/json'}}));</script><script src="/navbar.js"></script><main><p>OPENVIBE LIVE</p><h1>Good company.<br>Anywhere.</h1><p>A local fixture for the shared Wallet. Balances, store items and activity below are sample data.</p></main><script>OpenVibeNavbar.init({service:'live',auth:'external',apiBase:${JSON.stringify(base)},frameBase:${JSON.stringify(base + '/api/frame')},user:{id:1,subject:${JSON.stringify(subject)},display_name:'Maya'},token:'wallet-fixture',wallet:true,search:false,presence:false,dock:false,networkBase:${JSON.stringify(base)}});</script></html>`);
        }
        const name = pathname.slice(1);
        if (missing.has(name)) { res.writeHead(404); return res.end(); }
        if (/^[a-z0-9-]+\.(js|css|woff2)$/.test(name) && fs.existsSync(path.join(root, name))) {
            res.writeHead(200, { 'Content-Type': name.endsWith('.css') ? 'text/css' : name.endsWith('.woff2') ? 'font/woff2' : 'application/javascript' });
            const send = () => res.end(fs.readFileSync(path.join(root, name)));
            if (name === 'ov-window.js' && holdWindow) { windowRequests.push(send); return; }
            return later(name, send);
        }
        res.writeHead(204); res.end();
    });
    return { calls, wallet, server, windowRequests, holdWindow() { holdWindow = true; }, releaseWindow() { holdWindow = false; for (const send of windowRequests.splice(0)) send(); },
        // payments: Billing's checkout.payments from the next wallet read on (null: open); failWallet: the read fails.
        setPayments(p) { pays = p; }, failWallet(on) { walletFails = !!on; }, freeze(on) { frozen = !!on; }, missing(file) { missing.add(file); },
        // setProviders: checkout.providers from the next wallet read on; checkoutAt: what a Vibes purchase answers with.
        setProviders(list) { providers = list; }, checkoutAt(url) { checkoutUrl = url; },
        // refuseBuy: a Vibes purchase answers 409 with this problem body (Billing's billing.payments_closed, passed back by Network).
        refuseBuy(problem) { buyRefusal = problem; },
        // answerPurchases: Billing's answers to the next purchases (a Vibes buy or a top-up), one each, in order.
        answerPurchases(...list) { purchaseAnswers = list; },
        // hold('/api/v1/me/wallet', '/api/v1/store' or a file): its answers wait until release.
        hold(name) { if (!held.has(name)) held.set(name, []); }, release(name) { const q = held.get(name) || []; held.delete(name); for (const send of q) send(); }, start: async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; return base; }, close: () => new Promise((r) => server.close(r)) };
}
module.exports = { avatarUrl, fixture, openWalletPage };
