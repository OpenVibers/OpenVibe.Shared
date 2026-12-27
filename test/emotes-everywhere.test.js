'use strict';
// OpenVibe's emotes on every site (plan 2.4, 4.382.0): ov-emotes.js draws whole-word codes as their pictures inside
// [data-ov-emotes] (never in links, code or editable text), now and when more words arrive; every site serves it; the
// navbar loads it for such a page; the composer's Emoji panel offers the set first and puts the code in as a word.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'ov-emotes.js'), 'utf8');
const GLOBAL = { emotes: [
    { id: 'ov-vibe', code: 'ovVibe', url: '/api/emotes/ov/ovVibe.svg?v=1', title: 'OpenVibe', animated: false },
    { id: 'ov-hi', code: 'ovHi', url: '/api/emotes/ov/ovHi.svg?v=2', title: 'Hi' },
    { id: 'bad', code: 'no spaces allowed', url: '/x.svg' },
    { id: 'evil', code: 'ovEvil', url: 'javascript:alert(1)' },
] };

(async () => {
    // 1. Every site serves it; the navbar and the composer load it from beside themselves, by content.
    const files = require('../files');
    assert.ok(files.BROWSER.includes('ov-emotes.js'), 'a browser file every site serves');
    const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
    assert.match(navbar, /'ov-emotes\.js': '[0-9a-f]{12}'/, 'navbar.js knows its content hash');
    assert.match(navbar, /\{ id: 'ov-emotes-loader', file: 'ov-emotes\.js', sel: '\[data-ov-emotes\]'/, 'navbar.js loads it for a page with [data-ov-emotes]');
    assert.match(navbar, /watchMarkup\(\);/, 'and watches for one');
    const composer = fs.readFileSync(path.join(ROOT, 'ov-composer.js'), 'utf8');
    assert.match(composer, /const COMPOSER_REV = \{[^}]*'ov-emotes\.js': '[0-9a-f]{12}'/, 'the composer knows its hash');
    assert.match(composer, /ctx\.insert\(`\$\{before && !\/\\s\$\/\.test\(before\) \? ' ' : ''\}\$\{e\.code\} `\)/, 'a picked emote goes in as a word');

    // 2. The drawing, in a small browser.
    const { window, document, MutationObserver } = parseHTML(`<!doctype html><html><head></head><body>
<article data-ov-emotes><p id="a">hello ovVibe and ovHi!</p><p id="b">ovVibe</p><a id="c" href="/x">ovVibe</a><code id="d">ovVibe</code>
<p id="e">notovVibe ovVibes ovEvil</p><p id="h">so :tf: and KEKW</p></article>
<p id="f">outside ovVibe</p>
</body></html>`);
    window.MutationObserver = MutationObserver;
    // Real sessionStorage for the cache assertions (linkedom's is absent; a stub that can also throw
    // would let the storage test swallow its own assertion — it must be able to fail).
    const store = new Map();
    window.sessionStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    // 4.455.0: the 7TV, BTTV and FFZ sets come too, each read once; OpenVibe's own code wins a clash.
    const SETS = {
        '7tv': { emotes: [{ code: 'KEKW', url: 'https://cdn.7tv.app/emote/k/2x.webp' }, { code: 'ovVibe', url: 'https://cdn.7tv.app/emote/clash/2x.webp' }] },
        bttv: { emotes: [{ code: ':tf:', url: 'https://cdn.betterttv.net/emote/tf/2x' }, { code: '<b>', url: 'https://cdn.betterttv.net/emote/x/2x' }] },
        ffz: { emotes: [] },
    };
    const asked = {};
    let mineSignedIn = true;
    const mineCredentials = [];   // checked after the read: an assert thrown in the stub would be caught by mine()'s fail-soft catch
    const fetchStub = async (url, init) => {
        asked[url] = (asked[url] || 0) + 1;
        if (url === 'https://openvibe.chat/api/emotes/mine') {
            mineCredentials.push(init && init.credentials);
            if (!mineSignedIn) return { ok: false, status: 401, json: async () => ({ error: 'Sign in' }) };
            return { ok: true, json: async () => ({ emotes: [
                { id: 7, code: 'myPog', url: '/api/emotes/mine/myPog.png', animated: false },
                { id: 8, code: 'ovVibe', url: 'https://cdn.example/clash.png' },
                { id: 9, code: 'has space', url: '/x.png' },
            ] }) };
        }
        assert.strictEqual(init.credentials, 'omit', 'no credentials');
        if (url === 'https://openvibe.chat/api/emotes/global') return { ok: true, json: async () => GLOBAL };
        const set = /\/api\/emotes\/(7tv|bttv|ffz)$/.exec(url);
        assert.ok(set, `an emote set: ${url}`);
        return { ok: true, json: async () => SETS[set[1]] };
    };
    new Function('window', 'document', 'MutationObserver', 'fetch', 'NodeFilter', SRC)(window, document, MutationObserver, fetchStub, window.NodeFilter);
    const list = await window.OVEmotes.list();
    assert.deepStrictEqual(list.map((e) => e.code), ['ovVibe', 'ovHi'], 'only well-formed codes with an https picture');
    assert.strictEqual(list[0].url, 'https://openvibe.chat/api/emotes/ov/ovVibe.svg?v=1', 'Chat\'s address for the picture');
    await new Promise((r) => setTimeout(r, 30));
    const imgs = (id) => [...document.getElementById(id).querySelectorAll('img.ovem')].map((i) => i.getAttribute('alt'));
    assert.deepStrictEqual(imgs('a'), ['ovVibe'], 'a whole word is drawn; "ovHi!" is not a whole word');
    assert.strictEqual(document.getElementById('a').textContent, 'hello  and ovHi!', 'the words around it stay');
    assert.deepStrictEqual(imgs('b'), ['ovVibe']);
    assert.deepStrictEqual(imgs('c'), [], 'never inside a link');
    assert.deepStrictEqual(imgs('d'), [], 'never inside code');
    assert.deepStrictEqual(imgs('e'), [], 'part of a word, a longer word or an unknown code is text');
    assert.deepStrictEqual(imgs('f'), [], 'only where the page marks people\'s words');
    const img = document.querySelector('#a img.ovem');
    assert.strictEqual(img.getAttribute('src'), 'https://openvibe.chat/api/emotes/ov/ovVibe.svg?v=1');
    assert.ok(document.getElementById('ovem-css'), 'its size follows the text');

    // 3. Words that arrive later (a reply) are drawn too; the list was read once.
    const reply = document.createElement('p'); reply.id = 'g'; reply.textContent = 'ovHi there';
    document.querySelector('article').appendChild(reply);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepStrictEqual(imgs('g'), ['ovHi'], 'a later reply');
    assert.strictEqual(asked['https://openvibe.chat/api/emotes/global'], 1, 'the list is read once');
    ['7tv', 'bttv', 'ffz'].forEach((n) => assert.strictEqual(asked[`https://openvibe.chat/api/emotes/${n}`], 1, `${n} is read once`));
    assert.deepStrictEqual(imgs('h'), [':tf:', 'KEKW'], 'the other sets\' codes are drawn, punctuation and all');
    assert.strictEqual(document.querySelector('#b img').getAttribute('src'), 'https://openvibe.chat/api/emotes/ov/ovVibe.svg?v=1', "OpenVibe's own wins a clash");
    const all = await window.OVEmotes.sets();
    assert.deepStrictEqual(Object.keys(all).sort(), ['7tv', 'bttv', 'ffz', 'mine', 'openvibe']);
    assert.deepStrictEqual(all.bttv.map((e) => e.code), [':tf:'], 'no markup as a code');
    assert.deepStrictEqual(all.mine.map((e) => e.code), ['myPog', 'ovVibe'], 'the viewer\'s own emotes, signed in; malformed codes dropped');
    assert.strictEqual(all.mine[0].url, 'https://openvibe.chat/api/emotes/mine/myPog.png', 'Chat\'s address for a mine picture');
    const cached = JSON.parse(window.sessionStorage.getItem('ov_emotes_sets_v1') || 'null');
    assert.ok(cached && cached.sets && !('mine' in cached.sets), 'mine is never written to sessionStorage (account leak)');
    mineSignedIn = false;
    const anon = await window.OVEmotes.sets();
    assert.deepStrictEqual(anon.mine, [], 'signed out: no mine set, no throw');
    assert.strictEqual(asked['https://openvibe.chat/api/emotes/mine'], 2, 'mine is fetched fresh per sets() call, never cached');
    // Reopen at the read layer (the panel's per-open UI refresh is composer-emotes-mine-chrome): the base
    // sets return from the session cache without refetching, while mine is fetched fresh every time.
    const baseAgain = await window.OVEmotes.setsBase();
    assert.deepStrictEqual(baseAgain.openvibe.map((e) => e.code), ['ovVibe', 'ovHi'], 'base sets on reopen');
    assert.strictEqual(asked['https://openvibe.chat/api/emotes/global'], 1, 'base sets are not refetched on reopen');
    mineSignedIn = true;
    const mineAgain = await window.OVEmotes.mine();
    assert.deepStrictEqual(mineAgain.map((e) => e.code), ['myPog', 'ovVibe'], 'mine on reopen, signed in again');
    assert.strictEqual(asked['https://openvibe.chat/api/emotes/mine'], 3, 'mine is fetched fresh on reopen too, never cached');
    assert.deepStrictEqual(mineCredentials, ['include', 'include', 'include'], 'mine is read signed-in, with credentials, every time');
    const mineReply = document.createElement('p'); mineReply.id = 'i'; mineReply.textContent = 'myPog says ovHi';
    document.querySelector('article').appendChild(mineReply);
    await window.OVEmotes.render(mineReply);   // the same draw the page's observer runs, awaited (no sleep)
    assert.deepStrictEqual(imgs('i'), ['ovHi'], 'mine codes stay text in pages (picker-only, never drawn for readers); the public code beside it is drawn');
    assert.ok(/SET_NAMES = \{ mine: 'My emotes', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' \}/.test(composer) && /E\.setsBase && E\.mine/.test(composer) && /panel\._ovRefreshEmotes/.test(composer), 'the emoji panel offers each set under its name, My emotes first, refreshed per open');
    assert.strictEqual(typeof window.OVEmotes.setsBase, 'function', 'the base sets read is exported so a stalled mine read cannot hide the public sets');
    assert.strictEqual(typeof window.OVEmotes.mine, 'function', 'the mine read is exported for its independent rendering');

    console.log('emotes everywhere: codes drawn in marked words, served by every site, offered by the composer');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
