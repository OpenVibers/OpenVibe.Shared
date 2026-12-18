'use strict';
// profile-panel.js account and subject safety in a real headless Chrome: an older reply (a delayed profile or
// /auth/me) never overwrites a newer render or account, a profile's pinned subject must match the answer, casing
// comes from a case-only display_name, and links point at the immutable /u/<subject> rather than the old alias.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('profile-panel-account-chrome: skipped'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const SUBA = 'usr_00000000000000000000000001';
const SUBB = 'usr_00000000000000000000000002';
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile races</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/shared/profile-panel.css"></head><body style="margin:0;padding:16px">
<div id="out"></div>
<script>
window.OpenVibeProfilePanelConfig = { api: location.origin };
window.__held = new Map();
window.__hold = (key) => { window.__held.set(key, []); };
window.__reply = (key, payload, status = 200) => {
  const q = window.__held.get(key);
  if (!q || !q.length) throw new Error('no held request for ' + key);
  q.shift()(payload, status);
};
window.fetch = (url) => {
  const s = String(url);
  let key = null, wrap = (x) => x;
  const m = /\\/api\\/v1\\/profiles\\/([^?]+)$/.exec(s);
  if (m) { key = 'p:' + decodeURIComponent(m[1]).toLowerCase(); wrap = (x) => ({ profile: x }); }
  else if (s === '/auth/me') { key = 'me'; wrap = (x) => ({ user: x }); }
  if (!key) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  const held = window.__held.get(key);
  if (!held) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  return new Promise((resolve) => held.push((payload, status = 200) => resolve({ ok: status >= 200 && status < 300, status, json: async () => wrap(payload) })));
};
</script><script src="/shared/profile-panel.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/shared/profile-panel.js' || u.pathname === '/shared/profile-panel.css') {
        res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, path.basename(u.pathname))));
    }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    res.writeHead(404); return res.end();
});
const profile = (username, display_name, subject, version = 1) => ({
    username, display_name, subject_id: subject, identity_version: version,
    profile_url: `https://openvibe.network/@${username}`, private: false,
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-profile-account-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        // 1. Out-of-order profile replies: the newer account wins and links by subject.
        const race = await p.evaluate(`(async () => {
            const t = document.createElement('div'); t.id = 'race'; document.getElementById('out').appendChild(t);
            window.__hold('p:ana'); window.__hold('p:bob');
            const a = OpenVibeProfilePanel.render(t, 'ana');
            const b = OpenVibeProfilePanel.render(t, 'bob');
            window.__reply('p:bob', ${JSON.stringify(profile('bob', 'BOB', SUBB))});
            await b;
            const afterBob = { text: t.querySelector('.ovpp-who b').textContent, links: [...t.querySelectorAll('.ovpp-links a')].map((x) => x.getAttribute('href')) };
            window.__reply('p:ana', ${JSON.stringify(profile('ana', 'Ana', SUBA))});
            await a;
            return { afterBob, text: t.querySelector('.ovpp-who b').textContent, hasAna: /Ana/.test(t.textContent), href: t.querySelector('.ovpp-head').getAttribute('href'), full: t.querySelector('.ovpp-links a').getAttribute('href') };
        })()`);
        assert.deepStrictEqual(race.afterBob, { text: 'BOB', links: ['https://openvibe.network/u/' + SUBB] }, 'casing preferred and full profile links by subject');
        assert.strictEqual(race.text, 'BOB', 'a delayed older profile reply cannot overwrite the newer account');
        assert.strictEqual(race.hasAna, false, 'the old account name is gone');
        assert.strictEqual(race.href, 'https://openvibe.network/u/' + SUBB);
        assert.strictEqual(race.full, 'https://openvibe.network/u/' + SUBB);

        // 2. A delayed /auth/me for "me" cannot replace a newer render on the same target.
        const meRace = await p.evaluate(`(async () => {
            const t = document.createElement('div'); t.id = 'merace'; t.hidden = true; document.getElementById('out').appendChild(t);
            window.__hold('me'); window.__hold('p:bob');
            const oldMe = OpenVibeProfilePanel.render(t, 'me');
            const newer = OpenVibeProfilePanel.render(t, 'bob');
            window.__reply('p:bob', ${JSON.stringify(profile('bob', 'BOB', SUBB))});
            await newer;
            const before = t.querySelector('.ovpp-who b').textContent;
            window.__reply('me', { username: 'ana', subject_id: ${JSON.stringify(SUBA)} });
            await oldMe;
            return { before, after: t.querySelector('.ovpp-who b').textContent, hidden: t.hidden };
        })()`);
        assert.deepStrictEqual(meRace, { before: 'BOB', after: 'BOB', hidden: false }, 'a delayed old /auth/me never repaints over a newer account');

        // 3. A pinned subject must match the profile answer; a mismatch leaves the fallback alone.
        const pinned = await p.evaluate(`(async () => {
            const t = document.createElement('div'); t.id = 'pinned'; t.setAttribute('data-ov-subject', ${JSON.stringify(SUBA)});
            t.innerHTML = '<a href="https://openvibe.network/@ana">Ana fallback</a>';
            document.getElementById('out').appendChild(t);
            window.__hold('p:ana');
            const r = OpenVibeProfilePanel.render(t, 'ana');
            window.__reply('p:ana', ${JSON.stringify(profile('ana', 'Ana', SUBB))});
            const out = await r;
            return { out, panel: !!t.querySelector('.ovpp'), fallback: t.textContent };
        })()`);
        assert.deepStrictEqual(pinned, { out: null, panel: false, fallback: 'Ana fallback' }, 'a reassigned handle does not draw for a pinned subject');

        // 4. ov:username-changed repaints a case edit, and an older event or an unrelated label never does.
        const spelling = await p.evaluate(`(async () => {
            const t = document.createElement('div'); t.id = 'spell'; t.setAttribute('data-ov-profile', 'ada'); document.getElementById('out').appendChild(t);
            window.__hold('p:ada');
            const first = OpenVibeProfilePanel.render(t, 'ada');
            window.__reply('p:ada', ${JSON.stringify(profile('ada', 'ada', SUBA, 1))});
            await first;
            const before = t.querySelector('.ovpp-who b').textContent;
            window.__hold('p:ada');
            document.dispatchEvent(new CustomEvent('ov:username-changed', { detail: { subject_id: ${JSON.stringify(SUBA)}, username: 'ada', display_name: 'ADA', identity_version: 2 } }));
            await new Promise((r) => setTimeout(r, 0));
            const calls = (window.__held.get('p:ada') || []).length;
            window.__reply('p:ada', ${JSON.stringify(profile('ada', 'ADA', SUBA, 2))});
            await new Promise((r) => setTimeout(r, 0));
            const after = t.querySelector('.ovpp-who b').textContent;
            document.dispatchEvent(new CustomEvent('ov:username-changed', { detail: { subject_id: ${JSON.stringify(SUBA)}, username: 'ada', display_name: 'Ada', identity_version: 1 } }));
            await new Promise((r) => setTimeout(r, 0));
            return { before, calls, after, later: t.querySelector('.ovpp-who b').textContent };
        })()`);
        assert.strictEqual(spelling.before, 'ada');
        assert.strictEqual(spelling.calls, 1, 'the newer event refreshes the panel');
        assert.strictEqual(spelling.after, 'ADA', 'a case-only edit repaints the panel name');
        assert.strictEqual(spelling.later, 'ADA', 'an older identity_version is ignored');

        // 4b. A rename event while a refresh request for the old spelling is still in flight invalidates the normalized
        // generation key table, so a new request runs for the new spelling instead of reusing the held old one.
        const heldRefresh = await p.evaluate(`(async () => {
            const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
            const t = document.createElement('div'); t.id = 'heldrename'; t.setAttribute('data-ov-profile', 'ada'); document.getElementById('out').appendChild(t);
            window.__hold('p:ada');
            const first = OpenVibeProfilePanel.render(t, 'ada');
            window.__reply('p:ada', ${JSON.stringify(profile('ada', 'ada', SUBA, 1))});
            await first;
            window.__hold('p:ada');
            const refresh = OpenVibeProfilePanel.render(t, 'ada');
            await wait();
            const heldBefore = (window.__held.get('p:ada') || []).length;
            document.dispatchEvent(new CustomEvent('ov:username-changed', { detail: { subject_id: ${JSON.stringify(SUBA)}, username: 'ada', display_name: 'ADA', identity_version: 2 } }));
            await wait();
            const heldAfter = (window.__held.get('p:ada') || []).length;
            // The old held response (version 1) cannot overwrite the newer rename; the new request answers with ADA.
            window.__reply('p:ada', ${JSON.stringify(profile('ada', 'ada', SUBA, 1))});
            await refresh;
            await wait();
            if ((window.__held.get('p:ada') || []).length) window.__reply('p:ada', ${JSON.stringify(profile('ada', 'ADA', SUBA, 2))});
            await wait(20);
            return { heldBefore, heldAfter, text: t.querySelector('.ovpp-who b') ? t.querySelector('.ovpp-who b').textContent : t.textContent };
        })()`);
        assert.strictEqual(heldRefresh.heldBefore, 1, 'the refresh request is in flight');
        assert.strictEqual(heldRefresh.heldAfter, 2, 'the rename event starts a fresh request instead of reusing the in-flight old-spelling read');
        assert.strictEqual(heldRefresh.text, 'ADA', 'the newer spelling paints once the fresh request answers');

        // 5. Switching accounts while the previous account's /auth/me is pending starts a new login generation:
        //    the new render fetches its own session instead of reusing the previous account's pending response.
        const switchRace = await p.evaluate(`(async () => {
            const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
            const t = document.createElement('div'); t.id = 'switch'; t.hidden = true; t.setAttribute('data-ov-profile', 'me'); document.getElementById('out').appendChild(t);
            window.__hold('me'); window.__hold('p:alice'); window.__hold('p:bob');
            const oldAccount = OpenVibeProfilePanel.render(t, 'me');
            await wait();
            const before = (window.__held.get('me') || []).length;
            window.dispatchEvent(new Event('openvibe-auth-changed'));
            const newAccount = OpenVibeProfilePanel.render(t, 'me');
            await wait();
            const after = (window.__held.get('me') || []).length;
            window.__held.get('me')[1]({ username: 'bob', subject_id: ${JSON.stringify(SUBB)}, identity_version: 1 });
            await wait();
            window.__reply('p:bob', ${JSON.stringify(profile('bob', 'BOB', SUBB))});
            await newAccount;
            const shown = t.querySelector('.ovpp-who b').textContent;
            window.__reply('me', { username: 'alice', subject_id: ${JSON.stringify(SUBA)}, identity_version: 1 });
            const oldResult = await oldAccount;
            await wait();
            return { before, after, shown, oldResult, afterLate: t.querySelector('.ovpp-who b').textContent, hasAlice: /alice/i.test(t.textContent) };
        })()`);
        assert.strictEqual(switchRace.before, 1, 'first account asks /auth/me once');
        assert.strictEqual(switchRace.after, 2, 'a new account starts a fresh /auth/me instead of reusing the pending reply');
        assert.strictEqual(switchRace.shown, 'BOB', 'the new account renders');
        assert.strictEqual(switchRace.oldResult, null, 'the old account render is cancelled by the login generation');
        assert.strictEqual(switchRace.afterLate, 'BOB', 'the old account reply never repaints over the new one');
        assert.strictEqual(switchRace.hasAlice, false, 'nothing from the old account is shown');

        const mismatch = await p.evaluate(`(async () => {
            const t = document.createElement('div'); document.getElementById('out').appendChild(t);
            window.__hold('p:bad');
            const r = OpenVibeProfilePanel.render(t, 'bad');
            window.__reply('p:bad', { username: 'bad', display_name: 'Bad <img src=x onerror=alert(1)>', subject_id: ${JSON.stringify(SUBB)} });
            await r;
            return { name: t.querySelector('.ovpp-who b').textContent, imgs: t.querySelectorAll('img').length };
        })()`);
        assert.deepStrictEqual(mismatch, { name: 'bad', imgs: 1 }, 'an unrelated display label falls back to the handle (only the avatar image)');

        console.log('profile-panel-account-chrome: out-of-order replies, account switch, pinned subject, casing repaint and subject links ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
