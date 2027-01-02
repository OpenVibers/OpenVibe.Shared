'use strict';
// The same drawn face in every place (item 124, after faces.js): where a page has faces 'names', somebody without a
// picture wears the drawing of their name in the navbar (the account button, the account menu, the switcher), in a
// comment's header, in the composer's own line and on a notice that names them. Every place asks the one function
// (navbar.js OV.face; faces.js decides who draws), and with 'letters' nothing changes.
//   - navbar.js: an account the session says has no picture is drawn; one with a picture is drawn only when it breaks;
//     a first-paint hint (which cannot say) never is; a broken /avatar/<name> anywhere on the page is drawn too; the
//     sheet the button opens (ov-home.js meRow) asks the same;
//   - ov-composer.js: the composer's own face, and the person it belongs to for a picture that breaks;
//   - notification-ui.js: rich_content.user without a picture is their letter, then the drawing (44 px, still);
//   - thread.js: with faces 'names', the server draws the author the data says has no picture; shell.js writes
//     html[data-ov-faces] so the first paint agrees with the bar.
// linkedom, no Chrome.   node test/faces-places.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const flush = () => new Promise((ok) => setImmediate(ok));
const NOPIC = { id: 7, username: 'VelvetComet', display_name: 'VelvetComet', avatar_url: null, subject_id: 'usr_01JABCDEFGHJKMNPQRSTVWXYZ0' };
const PIC = { id: 8, username: 'SleepyLantern', display_name: 'SleepyLantern', avatar_url: 'https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN' };

// A page with the one function as a stub that writes down who asked, for what, and at which size.
function page(faces) {
    const { window, document } = parseHTML(`<!doctype html><html${faces ? ` data-ov-faces="${faces}"` : ''}><head></head><body></body></html>`);
    const calls = [];
    window.OV = { face: (el, person, size, broken) => { calls.push({ el, who: person && person.username, size, broken: !!broken }); return true; } };
    return { window, document, calls };
}

(async () => {
    // ── navbar.js ──
    async function navbar(faces, user, { storage = {} } = {}) {
        const p = page(faces);
        const store = { ...storage };
        const g = { window: p.window, document: p.document, location: { hostname: 'openvibe.video', href: 'https://openvibe.video/', pathname: '/', search: '', hash: '', protocol: 'https:', origin: 'https://openvibe.video' },
            localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
            sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
        // The bar's root is this process's global, and its timers run later: the last page's globals stay (the test
        // ends the process when it is done).
        for (const k of Object.keys(g)) Object.defineProperty(global, k, { value: g[k], configurable: true, writable: true });
        global.OV = p.window.OV;
        const file = path.join(ROOT, 'navbar.js');
        delete require.cache[require.resolve(file)];
        require(file).init({ service: 'video', apiBase: 'https://openvibe.network', user, faces: 'letters' });
        await flush();
        return p;
    }
    let p = await navbar('names', NOPIC, { storage: { openvibe_seen_accounts: JSON.stringify([{ ...PIC }, { id: 9, username: 'QuietHarbor', avatar_url: null }]) } });
    const button = p.document.getElementById('openvibe-avatar-btn');
    assert.ok(button, 'the account button renders');
    assert.strictEqual(button.getAttribute('data-ov-who'), 'VelvetComet');
    const drawn = p.calls.filter((c) => !c.broken).map((c) => c.who);
    assert.ok(p.calls.some((c) => c.el === button && c.who === 'VelvetComet' && !c.broken), 'the account button without a picture asks OV.face');
    assert.ok(drawn.filter((w) => w === 'VelvetComet').length >= 2, `the button and the menu's own face: ${drawn}`);
    assert.ok(drawn.includes('QuietHarbor'), 'the switcher: another account without a picture');
    assert.ok(!drawn.includes('SleepyLantern'), 'an account with its own picture keeps it');
    const theirs = [...p.document.querySelectorAll('img[data-ov-who="SleepyLantern"]')][0];
    assert.ok(theirs, 'it still says whose picture it is');
    theirs.dispatchEvent(new p.window.Event('error'));   // the Network's current one once
    assert.ok(!p.calls.some((c) => c.el === theirs), 'a picture is tried again first');
    theirs.dispatchEvent(new p.window.Event('error'));   // then the fallback
    assert.ok(p.calls.some((c) => c.el === theirs && c.who === 'SleepyLantern' && c.broken), 'a picture that breaks is drawn');
    // A broken /avatar/<name> anywhere on the page, after its one retry, is drawn; /avatar/u/<subject> names nobody.
    // (The bar hears them on the document, in the capture phase: linkedom reaches the document only with bubbles.)
    const broke = (img) => img.dispatchEvent(new p.window.Event('error', { bubbles: true }));
    const other = p.document.createElement('img');
    other.setAttribute('src', 'https://openvibe.network/avatar/QuietHarbor?s=40');
    p.document.body.appendChild(other);
    broke(other);
    broke(other);
    assert.ok(p.calls.some((c) => c.el === other && c.who === 'QuietHarbor' && c.broken), 'a broken /avatar/<name> is drawn');
    const bySubject = p.document.createElement('img');
    bySubject.setAttribute('src', 'https://openvibe.network/avatar/u/usr_01JABCDEFGHJKMNPQRSTVWXYZ0?s=40');
    bySubject.setAttribute('alt', 'Ada');
    bySubject.className = 'x-avatar';
    p.document.body.appendChild(bySubject);
    broke(bySubject);
    broke(bySubject);
    assert.ok(!p.calls.some((c) => c.el === bySubject), 'an address by subject is not drawn as somebody called "u"');
    assert.ok(decodeURIComponent(bySubject.getAttribute('src')).includes('>A</text>'), 'and its letter is their own, not U');

    p = await navbar('letters', NOPIC);
    assert.deepStrictEqual(p.calls, [], 'letters: nothing asks');
    assert.ok(!/data-ov-who/.test(p.document.body.innerHTML), 'letters: the markup is as before');
    p = await navbar('names', { ...NOPIC, avatar_url: undefined, __ssoHint: true });
    assert.deepStrictEqual(p.calls, [], "a first-paint hint's account is not drawn: it does not say whether there is a picture");
    // The menu's own row (ov-home.js meRow, the sheet the button opens): the same call, without a picture and when it breaks.
    const me = /function meRow\(o\) \{[\s\S]*?const txt = h\('span', 'ovh-who-txt'\);/.exec(read('ov-home.js'))[0];
    assert.match(me, /const drawn = \(broken\) => !u\.__ssoHint && root\.OV && typeof root\.OV\.face === 'function' && root\.OV\.face\(av, u, 0, broken\);/, "the menu's row asks OV.face, never for a hint");
    assert.match(me, /faceImg\(av, pic, ovAccountLabel\(u\)\)\.addEventListener\('error', \(\) => drawn\(true\)\)/, 'a picture that breaks');
    assert.match(me, /av\.textContent = [^;]+; drawn\(false\); \}/, 'no picture');
    console.log('  ✓ navbar: the account button, the menu and the switcher draw who has no picture, and a picture that breaks');

    // ── ov-composer.js: the composer's own face ──
    function composer(faces, user) {
        const q = page(faces);
        const { window, document } = q;
        // linkedom's <select> has a value to read only: enough of one for the composer's chips.
        const S = window.HTMLSelectElement.prototype;
        Object.defineProperty(S, 'value', { configurable: true, get() { return this.__v || ''; }, set(v) { this.__v = String(v); } });
        if (!('selectedOptions' in S)) Object.defineProperty(S, 'selectedOptions', { configurable: true, get() { return [...this.querySelectorAll('option')].filter((o) => o.value === this.__v); } });
        const ctx = { window, document, navigator: { userAgent: 'test', language: 'en' }, location: new URL('https://openvibe.video/'), console, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
            setTimeout, clearTimeout, requestAnimationFrame: (f) => setTimeout(f, 0), MutationObserver: window.MutationObserver, NodeFilter: window.NodeFilter,
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, OV: window.OV };
        window.OV = ctx.OV;
        new Function(...Object.keys(ctx), read('ov-composer.js'))(...Object.values(ctx));
        const host = document.createElement('div');
        document.body.appendChild(host);
        window.OpenVibeComposer.mount(host, { preset: 'post', user });
        return { ...q, av: document.querySelector('.ovc-av') };
    }
    let c = composer('names', NOPIC);
    assert.ok(c.av && c.av.tagName === 'SPAN' && c.av.textContent === 'V', 'the composer keeps its letter until the drawing is here');
    assert.deepStrictEqual(c.calls.map((x) => [x.el === c.av, x.who, x.broken]), [[true, 'VelvetComet', false]], 'and asks OV.face for it');
    c = composer('names', PIC);
    assert.ok(c.av.tagName === 'IMG' && c.av.__ovWho && c.av.__ovWho.username === 'SleepyLantern' && !c.calls.length, 'a picture is kept, and says whose it is for the rescue');
    console.log("  ✓ composer: its own face is drawn without a picture, and its picture's rescue knows whose it is");

    // ── notification-ui.js: a notice that names a person ──
    function bell(faces) {
        const q = page(faces);
        const w = q.window;
        const ctx = { document: q.document, navigator: { userAgent: 'test' }, location: new URL('https://openvibe.network/'), console,
            setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {},
            fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }), HTMLElement: w.HTMLElement, Event: w.Event, CustomEvent: w.CustomEvent,
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, OV: w.OV };
        ctx.window = ctx; ctx.globalThis = ctx;
        vm.createContext(ctx);
        vm.runInContext(read('notification-ui.js'), ctx, { filename: 'notification-ui.js' });
        return { ...q, N: ctx.OpenVibeNotifications };
    }
    const notice = (user, extra = {}) => ({ id: 'n' + Math.random().toString(36).slice(2), type: 'FOLLOW', category: 'social', title: 'VelvetComet follows you', created_at: '2026-12-31 18:00:00', rich_content: { user }, ...extra });
    let b = bell('names');
    b.N.push(notice({ username: 'VelvetComet', avatar_url: null }));
    const face = b.document.querySelector('.openvibe-toast .ovn-avatar .ovn-face');
    assert.ok(face && face.getAttribute('data-ovn-who') === 'VelvetComet' && face.textContent === 'V', 'a notice naming a person without a picture: their letter');
    assert.ok(face.parentNode.querySelector('.ovn-badge svg'), 'the kind of notice stays on its badge');
    assert.deepStrictEqual(b.calls.map((x) => [x.el === face, x.who, x.size, x.broken]), [[true, 'VelvetComet', 44, false]], 'then asks OV.face');
    b.N.push(notice({ username: 'SleepyLantern', avatar_url: PIC.avatar_url }, { title: 'Two' }));
    b.N.push(notice({ username: 'HelperBot', is_bot: true }, { title: 'Three' }));
    b.N.push(notice(undefined, { title: 'Four' }));
    assert.strictEqual(b.calls.length, 1, 'a picture, a bot and a notice that names nobody are as before');
    assert.ok(b.document.querySelector('.openvibe-toast img[src="' + PIC.avatar_url + '"]'), 'the picture is shown');
    b = bell('letters');
    b.N.push(notice({ username: 'VelvetComet', avatar_url: null }));
    assert.ok(!b.document.querySelector('.ovn-face') && b.document.querySelector('.openvibe-toast .ovn-glyph svg') && !b.calls.length, "letters: the notice's glyph, as before");
    const css = read('notification-ui.css');
    assert.match(css, /\.ovn-glyph \.ovn-face svg \{ all: initial; \}/, "the glyph's line style never reaches the drawing");
    console.log('  ✓ notices: a person without a picture is their letter, then the drawing');

    // ── thread.js and shell.js: drawn by the server ──
    const thread = require('../thread');
    const F = require('../faces');
    const comment = (author) => ({ id: 41, message: 'Hello', created_at: '2026-12-31T18:00:00Z', author });
    const html = (author, faces) => thread.renderThread({ answer: { comments: [comment(author)] }, base: '/x', post: '/c', remove: '/d', signedIn: false, faces });
    const named = html({ username: 'VelvetComet', avatar_url: null }, 'names');
    const box = /<span class="ovc-face" data-ov-face="VelvetComet" data-ov-face-drawn aria-hidden="true">(<svg[\s\S]*?<\/svg>)<\/span>/.exec(named);
    assert.ok(box, 'a comment by somebody without a picture: the drawing, in its box, marked drawn');
    const strip = (svg) => svg.replace(/\bn[0-9a-z]+(?=[-"#)\s.{])/g, 'ID');   // each drawing has an id of its own
    assert.strictEqual(strip(box[1]), strip(F.svg({ username: 'VelvetComet' }, { size: 32, faces: 'names' })), "faces.js's own drawing, still at 32 px");
    assert.ok(!/<header><img/.test(named), 'not the letter picture from the Network');
    assert.ok(/<header><img src="https:\/\/openvibe\.network\/avatar\/VelvetComet\?s=80"/.test(html({ username: 'VelvetComet', avatar_url: null }, 'letters')), 'letters: as before');
    // A server that says nothing (Community's render/comments.js) has the library's default, names, as the bar does;
    // a value that is neither is names too, as in the browser (faces.js mode, navbar.js init).
    for (const faces of [undefined, 'bogus']) {
        const drawn = /<span class="ovc-face" data-ov-face="VelvetComet" data-ov-face-drawn aria-hidden="true"><svg/.test(html({ username: 'VelvetComet', avatar_url: null }, faces));
        assert.ok(drawn, `faces ${faces}: the drawing, as with 'names'`);
    }
    assert.ok(/<header><img src="https:\/\/openvibe\.network\/avatar\/VelvetComet\?s=80"/.test(html({ username: 'VelvetComet' }, 'names')), 'data that does not say: the Network picture, which may be theirs');
    assert.ok(/<header><img src="https:\/\/openvibe\.media\/o\/med_01KZK5GRQ088Y3CW1TMEF4Z4RN"/.test(html({ username: 'SleepyLantern', avatar_url: PIC.avatar_url }, 'names')), 'a picture is kept');
    const marked = (mark) => thread.renderThread({ answer: { comments: [{ ...comment({ username: 'HelperBot', avatar_url: null }), ...mark }] }, base: '/x', post: '/c', remove: '/d', signedIn: false, faces: 'names' });
    assert.ok(!/ovc-face/.test(marked({ is_bot: true })) && !/ovc-face/.test(marked({ anon_number: 12 })) && /ovc-face/.test(marked({})), 'a mark beside the comment counts too');
    // The picture may stand beside the comment instead of in its author: theirs all the same, in a reply too.
    const beside = (author, avatar_url, faces) => thread.renderThread({ answer: { comments: [{ ...comment(author), avatar_url, replies: [{ ...comment(author), id: 42, avatar_url }] }] }, base: '/x', post: '/c', remove: '/d', signedIn: false, faces });
    const nobody = { username: 'SleepyLantern', avatar_url: null };
    const kept = beside(nobody, PIC.avatar_url, 'names');
    assert.ok(!/ovc-face/.test(kept), "a person's own picture is never drawn over");
    assert.strictEqual((kept.match(/<img src="https:\/\/openvibe\.media\/o\/med_01KZK5GRQ088Y3CW1TMEF4Z4RN"/g) || []).length, 2, 'the comment and its reply both show it');
    assert.strictEqual(beside(nobody, PIC.avatar_url, 'letters'), kept, 'and the setting changes nothing for them');
    assert.strictEqual((beside(nobody, null, 'names').match(/class="ovc-face"/g) || []).length, 2, 'without one: drawn, in both');
    assert.ok(!/ovc-face/.test(html({ username: 'HelperBot', avatar_url: null, is_bot: true }, 'names')), 'a bot keeps its mark');
    assert.match(read('thread-inline.css'), /\.ovc-comment header \.ovc-face \{[^}]*width: 32px; height: 32px;[^}]*border-radius: 50%/, "the drawing takes the picture's place and size");
    const shell = require('../shell');
    assert.match(shell.page({ name: 'video', service: 'video', navbar: { faces: 'names' } }), /<html lang="en" data-ov-service="video" data-ov-faces="names">/, 'shell.js writes the setting from the first paint');
    assert.doesNotMatch(shell.page({ name: 'video' }), /data-ov-faces/, 'without a word: nothing, the library decides');
    assert.match(shell.page({ name: 'video', service: 'video', navbar: { faces: 'letters' } }), /<html lang="en" data-ov-service="video" data-ov-faces="letters"/, 'a page may keep its letters');
    console.log('  ✓ thread.js draws the author the data says has no picture; shell.js writes html[data-ov-faces]');
    // The server draws the signed-in bar where there is no document at all (frame.js finishedNav): a process of its own.
    // Without a word or with a value that is neither, the bar marks the account to draw (data-ov-who) as the browser
    // would; only 'letters' keeps the letter.
    for (const [faces, who] of [['letters', false], ['names', true], [undefined, true], ['bogus', true]]) {
        const word = faces === undefined ? '' : `faces: '${faces}', `;
        const run = require('child_process').spawnSync(process.execPath, ['-e', `const bar = require('./frame').finishedNav({ name: 'OpenVibe.Video', service: 'video', url: 'https://openvibe.video/',
            navbar: { ${word}auth: 'external', user: { username: 'VelvetComet', avatar_url: null } } }); process.stdout.write(String(/<img class="openvibe-navbar-avatar"/.test(bar)) + ' ' + /data-ov-who="VelvetComet"/.test(bar));`], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
        assert.strictEqual(run.stdout, `true ${who}`, `${faces}: the bar with its account picture, ${who ? '' : 'not '}marked to draw (${run.stderr.slice(0, 300)})`);
    }
    console.log('  ✓ the server draws the signed-in bar with every setting, names unless it says letters');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
