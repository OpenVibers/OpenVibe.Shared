'use strict';
// One person card on every site (4.476.0; the owner, 12-19, on Chat's name pop cut off inside its room and missing the
// staff tools: "Make sure this is the same universal shared menu across all sites … lets you DM them, voice call"):
// - a site's own items (OVUser.register) show on the one card as "On this site", with or without a signed-in viewer;
// - where the site met the person is a line of text, never markup;
// - OVUser.show opens the card in the one window, beside an element or at a point (never a box inside the page);
// - the old API (OpenVibeUserCard.show/attach, OpenVibeUserMenu.register) opens the one card and feeds it its items.
const assert = require('assert');
const { parseHTML } = require('linkedom');

const { document, window } = parseHTML('<html><body><div id="host"></div><b id="name">Example</b></body></html>');
globalThis.document = document;
globalThis.window = undefined;
const opened = [];
globalThis.OVWindow = { open(o) { opened.push(o); return { close() { opened.push('closed'); } }; } };
const OVUser = require('../ov-user');

const person = { username: 'Example', display_name: 'Example', profile_url: 'https://openvibe.network/@Example', subject: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ', identity_version: 1 };
const fetchImpl = async () => ({ ok: true, json: async () => person });

(async () => {
    // Site items: registered once, shown on every card, even with no viewer token (Network's actions need one).
    const picked = [];
    const off = OVUser.register({ id: 'mention', label: 'Mention', icon: 'at', onSelect: (p) => picked.push(p.username) });
    const offHidden = OVUser.register({ id: 'ban-here', label: 'Ban from this room', onSelect: () => picked.push('ban'), when: () => false });
    assert.throws(() => OVUser.register({ id: '../x', label: 'Bad', onSelect() {} }), TypeError, 'an id is a plain key');
    assert.throws(() => OVUser.register({ id: 'x', label: ' ', onSelect() {} }), TypeError, 'a label is required');
    const host = document.getElementById('host');
    let done = 0;
    const mounted = OVUser.card(host, { username: 'Example', fetchImpl, where: 'in <b>Maticus</b>\'s room', onDone: () => { done += 1; } });
    await mounted.ready;
    const here = host.querySelector('.ovu-here');
    assert.ok(here, 'the site\'s own items are on the card without a viewer token');
    assert.strictEqual(here.getAttribute('aria-label'), 'On this site');
    const buttons = [...here.querySelectorAll('button')];
    assert.deepStrictEqual(buttons.map((b) => b.textContent), ['Mention'], 'a hidden item (when → false) is left out');
    assert.strictEqual(buttons[0].querySelector('i').getAttribute('data-ov-icon'), 'at', 'an item names its glyph');
    buttons[0].dispatchEvent(new window.Event('click'));
    assert.deepStrictEqual(picked, ['Example'], 'the item gets the person the card read');
    assert.strictEqual(done, 1, 'choosing an item closes the card');
    const where = host.querySelector('.ovu-where');
    assert.ok(where && where.textContent === 'in <b>Maticus</b>\'s room' && !where.querySelector('b'), 'where is text, never markup');
    // An item that repeats an action Network put on the card is left out (review of #904: Chat's Message showed twice).
    const offDup = OVUser.register({ id: 'chat-dm', label: 'Message', onSelect() {} });
    const offDup2 = OVUser.register({ id: 'add-friend', label: 'Befriend', onSelect() {} });
    const withActions = OVUser.card(host, { username: 'Example', fetchImpl: async () => ({ ok: true, json: async () => ({ ...person, actions: [{ id: 'message', label: 'Message', href: 'https://openvibe.chat/messages/new?to=example' }, { id: 'add-friend', label: 'Add friend', method: 'PUT', path: '/api/v1/me/friends/' + person.subject }] }) }) });
    await withActions.ready;
    assert.deepStrictEqual([...host.querySelectorAll('.ovu-here button')].map((b) => b.textContent), ['Mention'], 'the same words or the same id as a card action is the same action');
    withActions.destroy(); offDup(); offDup2();
    off(); offHidden();
    await mounted.refresh();
    assert.strictEqual(host.querySelector('.ovu-here'), null, 'an unregistered item is gone');
    mounted.destroy();

    // OVUser.show: the one window, beside an element or at a point.
    const close = await OVUser.show('@Example', { x: 40, y: 60 }, { fetchImpl });
    assert.strictEqual(typeof close, 'function');
    const at = opened.pop();
    assert.strictEqual(at.id, 'ov-user-card');
    assert.strictEqual(at.kind, 'panel', 'a panel beside the name on a computer (OVWindow makes it a sheet on a phone)');
    assert.strictEqual(at.from.style.position, 'fixed', 'a point becomes a fixed one-pixel anchor');
    close();
    assert.strictEqual(opened.pop(), 'closed');
    assert.ok(!document.body.contains(at.from), 'the anchor goes with the card');
    const name = document.getElementById('name');
    const close2 = await OVUser.show('Example', name, { fetchImpl });
    assert.strictEqual(opened.pop().from, name, 'beside the element that was pressed');
    close2();
    assert.strictEqual(await OVUser.show('../bad', name), null, 'a bad name opens nothing');
    // Two opens at once: the newest wins, one window (review of #904: a cold double open made two).
    const before = opened.length;
    const [c1, c2] = await Promise.all([OVUser.show('Example', name, { fetchImpl }), OVUser.show('Example', name, { fetchImpl })]);
    assert.strictEqual(opened.length - before, 1, 'one window for two overlapping opens');
    assert.strictEqual(typeof c1, 'function', 'the superseded open is not a failure (no fallback card)');
    c2();
    opened.length = before;

    // A family on the card hides the site's item for the whole family (review 2 of #904: Add friend beside Requested).
    const offFriend = OVUser.register({ id: 'chat-friend', label: 'Add friend', onSelect() {} });
    const offMention2 = OVUser.register({ id: 'mention2', label: 'Mention', onSelect() {} });
    const pending = OVUser.card(host, { username: 'Example', fetchImpl: async () => ({ ok: true, json: async () => ({ ...person, actions: [{ id: 'cancel-request', label: 'Requested', method: 'DELETE', path: '/api/v1/me/friends/' + person.subject }] }) }) });
    await pending.ready;
    assert.deepStrictEqual([...host.querySelectorAll('.ovu-here button')].map((b) => b.textContent), ['Mention'], 'Requested stands for the friend family');
    pending.destroy(); offFriend(); offMention2();

    // bind(): two quick opens make one window; after unbinding, nothing opens late (review 2 of #904).
    const scope = document.createElement('div');
    const n1 = document.createElement('span'); n1.setAttribute('data-ov-user', 'Example'); scope.appendChild(n1);
    document.body.appendChild(scope);
    const unbind = OVUser.bind(scope, { fetchImpl });
    const b0 = opened.length;
    n1.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    n1.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(opened.filter((o) => o && o.id === 'ov-user-card').length - opened.slice(0, b0).filter((o) => o && o.id === 'ov-user-card').length, 1, 'one window for two quick delegated opens');
    const b1 = opened.length;
    n1.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    unbind();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(opened.slice(b1).filter((o) => o && o.id === 'ov-user-card').length, 0, 'nothing opens after unbinding');
    opened.length = 0;

    // Review 3 of #904: a known account recovers a stale handle (the name now someone else's).
    const SUBJ = 'usr_01JAB2C3D4E5F6G7H8J9K0MNWX', OTHER = 'usr_01JAB2C3D4E5F6G7H8J9K0MNYZ';
    const asked = [];
    const staleFetch = async (url) => {
        asked.push(url);
        if (url.endsWith('/api/v1/people/OldName/card')) return { ok: true, json: async () => ({ username: 'OldName', subject: OTHER, profile_url: 'https://openvibe.network/@OldName', identity_version: 1 }) };
        if (url.endsWith('/api/users/' + SUBJ + '/card')) return { ok: true, json: async () => ({ ok: true, user: { username: 'NewName', subject_id: SUBJ } }) };
        if (url.endsWith('/api/v1/people/NewName/card')) return { ok: true, json: async () => ({ username: 'NewName', subject: SUBJ, profile_url: 'https://openvibe.network/@NewName', identity_version: 1 }) };
        return { ok: false, json: async () => null };
    };
    const recovered = OVUser.card(host, { username: 'OldName', subject_id: SUBJ, fetchImpl: staleFetch });
    await recovered.ready;
    assert.ok(host.textContent.includes('@NewName') && !host.textContent.includes('@OldName'), 'the card follows the account, not the old handle');
    recovered.destroy();

    // show() reads the account rendered around the name, so a reused handle never opens its new holder.
    const wrap = document.createElement('div'); wrap.setAttribute('data-ov-subject', SUBJ);
    const inner = document.createElement('span'); inner.textContent = 'OldName'; wrap.appendChild(inner); document.body.appendChild(wrap);
    asked.length = 0;
    const cs = await OVUser.show('OldName', inner, { fetchImpl: staleFetch });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(asked.some((u) => u.endsWith('/api/users/' + SUBJ + '/card')), 'the rendered account was used to recover: ' + asked.join(', '));
    cs();

    // Items registered through the old API before this file count on a card opened directly.
    globalThis.OpenVibeUserMenu = { items: () => [{ id: 'legacy-mention', label: 'Legacy mention', icon: 'at', onSelect() {} }] };
    const direct = OVUser.card(host, { username: 'Example', fetchImpl });
    await direct.ready;
    assert.deepStrictEqual([...host.querySelectorAll('.ovu-here button')].map((b) => b.textContent), ['Legacy mention'], 'a legacy item shows on a directly opened card');
    direct.destroy();
    delete globalThis.OpenVibeUserMenu;

    // One card at a time across bind() and show().
    const scope2 = document.createElement('div');
    const n2 = document.createElement('span'); n2.setAttribute('data-ov-user', 'Example'); scope2.appendChild(n2); document.body.appendChild(scope2);
    const unbind2 = OVUser.bind(scope2, { fetchImpl });
    opened.length = 0;
    n2.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    const c3 = await OVUser.show('Example', n2, { fetchImpl });
    assert.ok(opened.includes('closed'), 'show() closed the delegated card first (one card at a time)');
    c3(); unbind2();
    opened.length = 0;

    // Review 4 of #904: a bridged (legacy) item never replaces a site's own item with the same id.
    const offModern = OVUser.register({ id: 'same-id', label: 'Modern', onSelect() {} });
    const offLegacy = OVUser.register({ id: 'same-id', label: 'Legacy', legacy: true, onSelect() {} });
    const both = OVUser.card(host, { username: 'Example', fetchImpl });
    await both.ready;
    assert.deepStrictEqual([...host.querySelectorAll('.ovu-here button')].map((b) => b.textContent), ['Modern'], 'the site\'s own item keeps its id');
    both.destroy(); offLegacy(); offModern();

    // An open that is no longer the newest (any path) opens nothing.
    globalThis.OVUserOpenSeq = 41;
    const before4 = opened.length;
    const stale = await OVUser.show('Example', name, { fetchImpl, openSeq: 40 });
    assert.strictEqual(opened.length, before4, 'a stale open number opens no window');
    assert.strictEqual(typeof stale, 'function', 'and is not a failure to fall back from');

    // bind({ onOpen }) gets the subject rendered around the name.
    const scope3 = document.createElement('div'); scope3.setAttribute('data-ov-subject', SUBJ);
    const n3 = document.createElement('span'); n3.setAttribute('data-ov-user', 'OldName'); scope3.appendChild(n3); document.body.appendChild(scope3);
    let got = null;
    const unbind3 = OVUser.bind(scope3, { onOpen: (o) => { got = o; } });
    n3.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    assert.ok(got && got.subject_id === SUBJ, 'onOpen carries the ancestor\'s subject');
    unbind3();

    // Review 6 of #904: close() cancels an open still on its way, and the window's own X gives the slot back.
    const before6 = opened.length;
    const pending6 = OVUser.show('Example', name, { fetchImpl });
    OVUser.close();
    assert.strictEqual(typeof (await pending6), 'function', 'the cancelled open resolves to nothing to close');
    assert.strictEqual(opened.length, before6, 'and opened no window');
    const scope6 = document.createElement('div');
    const n6 = document.createElement('span'); n6.setAttribute('data-ov-user', 'Example'); scope6.appendChild(n6); document.body.appendChild(scope6);
    const unbind6 = OVUser.bind(scope6, { fetchImpl });
    n6.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    const win6 = opened.filter((o) => o && o.id === 'ov-user-card').pop();
    assert.ok(win6 && globalThis.OVUserCardSlot, 'the delegated card holds the slot');
    win6.onClose();
    assert.strictEqual(globalThis.OVUserCardSlot, null, "the window's X gives the slot back");
    unbind6();
    opened.length = 0;

    // Review 7 of #904: a window that throws while opening leaks neither the slot nor the point's pin.
    const realWin = globalThis.OVWindow;
    globalThis.OVWindow = { open() { throw new Error('no window'); } };
    const pins = () => [...document.body.querySelectorAll('span[aria-hidden="true"]')].filter((x) => x.style && x.style.position === 'fixed').length;
    const pinsBefore = pins();
    const thrown = await OVUser.show('Example', { x: 3, y: 4 }, { fetchImpl });
    assert.strictEqual(thrown, null, 'a failed build is a failure the caller can fall back from');
    assert.strictEqual(globalThis.OVUserCardSlot, null, 'the slot was given back');
    assert.strictEqual(pins(), pinsBefore, 'the pin was removed');
    globalThis.OVWindow = realWin;

    // Review 8 of #904: a close() fired while the old card closes (its focus restoration) cancels the incoming card: it
    // neither paints nor holds the slot.
    globalThis.OVUserCardSlot = { seq: 0, close: () => OVUser.close() };
    const before8 = opened.length;
    const late = await OVUser.show('Example', name, { fetchImpl });
    assert.strictEqual(opened.length, before8, 'the incoming card did not paint');
    assert.strictEqual(globalThis.OVUserCardSlot, null, 'and does not hold the slot');
    assert.strictEqual(typeof late, 'function');

    // Review 9 of #904: a close() fired during the window's initial focus leaves no unowned window.
    const realWin9 = globalThis.OVWindow;
    let lastW = null;
    globalThis.OVWindow = { open() { OVUser.close(); lastW = { closed: false, close() { this.closed = true; } }; return lastW; } };
    await OVUser.show('Example', name, { fetchImpl });
    assert.ok(lastW && lastW.closed, 'the window opened during a close was closed again');
    assert.strictEqual(globalThis.OVUserCardSlot, null, 'and nothing holds the slot');
    globalThis.OVWindow = realWin9;

    // Review 10 of #904: an open that the old card's focus restoration starts synchronously (a native dialog claims the slot
    // at once) is closed by the same close().
    let bClosed = false;
    globalThis.OVUserCardSlot = { seq: 0, close: () => {
        globalThis.OVUserOpenSeq = (globalThis.OVUserOpenSeq || 0) + 1;
        globalThis.OVUserCardSlot = { seq: globalThis.OVUserOpenSeq, close: () => { bClosed = true; } };
    } };
    OVUser.close();
    assert.ok(bClosed, 'the card claimed during the close was closed too');
    assert.strictEqual(globalThis.OVUserCardSlot, null);

    // Review 11 of #904: while a close runs, an open its focus restoration starts opens nothing (no cascade of modals).
    const before11 = opened.length;
    let started = null;
    globalThis.OVUserCardSlot = { seq: 0, close: () => { started = OVUser.show('Example', name, { fetchImpl }); } };
    OVUser.close();
    await started;
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(opened.length, before11, 'nothing opened during the close');
    assert.strictEqual(globalThis.OVUserCardSlot, null);
    assert.ok(!(Number(globalThis.OVUserClosing) > 0), 'the closing flag is cleared afterwards');

    // The old API opens the one card.
    const shows = [];
    globalThis.OVUser = { show: async (n, a, o) => { shows.push({ n, a, o }); return () => shows.push('closed'); }, register: (it) => { shows.push(['register', it.id, it.icon]); return () => shows.push(['unregister', it.id]); } };
    globalThis.fetch = async (url) => ({ ok: true, json: async () => (/\/api\/users\/42\/card$/.test(url) ? { ok: true, user: { id: 42, username: 'ById', subject_id: person.subject } } : null) });
    const OpenVibeUserCard = require('../user-card');
    const { OpenVibeUserMenu } = require('../user-card');
    OpenVibeUserCard.init({ apiBase: 'https://openvibe.network', token: 'tok' });
    const offOld = OpenVibeUserMenu.register({ id: 'chat-mention', label: 'Mention', icon: '💬', onSelect() {} });
    assert.deepStrictEqual(shows.shift(), ['register', 'chat-mention', 'chat'], 'an old item reaches the one card, its emoji as a glyph');
    await OpenVibeUserCard.show('Example', 10, 20);
    let s = shows.shift();
    assert.strictEqual(s.n, 'Example');
    assert.deepStrictEqual(s.a, { x: 10, y: 20 });
    assert.strictEqual(s.o.token, 'tok', 'the viewer\'s token, so Network says what they may do');
    // The subject the site rendered on the name binds the card (review of #904).
    const marked = document.createElement('b'); marked.setAttribute('data-ov-subject', 'usr_01JAB2C3D4E5F6G7H8J9K0MNRS'); document.body.appendChild(marked);
    await OpenVibeUserCard.show('Example', marked);
    s = shows.shift();
    assert.strictEqual(s.o.subject_id, 'usr_01JAB2C3D4E5F6G7H8J9K0MNRS', 'the rendered subject, not the handle alone');
    await OpenVibeUserCard.show(42, name, { where: 'on Twitch' });
    s = shows.shift();
    assert.strictEqual(s.n, 'ById', 'a Network id becomes the name through the card read');
    assert.strictEqual(s.o.subject_id, person.subject, 'and the card is bound to that person');
    assert.strictEqual(s.a, name);
    assert.strictEqual(s.o.where, 'on Twitch');
    const S2 = 'usr_01JAB2C3D4E5F6G7H8J9K0MNTV';
    await OpenVibeUserCard.show('Example', 5, 6, { subject: S2 });
    assert.strictEqual(shows.shift().o.subject_id, S2, 'a point open keeps the subject the caller gave (review 2 of #904)');
    await OpenVibeUserCard.show({ username: 'Example', subject: S2 }, 5, 6);
    s = shows.shift();
    assert.strictEqual(s.n, 'Example');
    assert.strictEqual(s.o.subject_id, S2, 'a person object carries its subject');
    OpenVibeUserCard.close();
    assert.strictEqual(shows.shift(), 'closed');
    offOld();
    assert.deepStrictEqual(shows.shift(), ['unregister', 'chat-mention']);
    const saved = globalThis.OVUser;
    globalThis.OVUser = undefined;
    const offLate = OpenVibeUserMenu.register({ id: 'late-item', label: 'Late item', icon: 'star', onSelect() {} });
    const seen = [];
    globalThis.OVUser = { show: async () => () => {}, register: (it) => { seen.push(it.id); return () => {}; } };
    await OpenVibeUserCard.show('Example', 1, 1);
    assert.ok(seen.includes('late-item'), 'an OVUser the page loaded on its own gets the items registered before (review 2 of #904)');
    offLate();
    globalThis.OVUser = saved;
    // When the one card cannot open, the old card reads the person by the subject, never the handle again.
    const urls = [];
    globalThis.OVUser = { show: async () => null, register: () => () => {} };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => { urls.push(url); return { ok: false, json: async () => null }; };
    OpenVibeUserCard.clearCache();
    await OpenVibeUserCard.show('Example', 5, 6, { subject: S2 }).catch(() => {});
    assert.ok(urls.some((u) => u.endsWith('/api/users/' + S2 + '/card')), 'the fallback reads by subject: ' + urls.join(', '));
    globalThis.fetch = realFetch;
    // Review 5 of #904: one card slot for the page. A new card closes whatever held it (any path) ...
    globalThis.OVUser = OVUser;
    let oldClosed = false;
    globalThis.OVUserCardSlot = { seq: 1, close: () => { oldClosed = true; } };
    const c5 = await OVUser.show('Example', name, { fetchImpl });
    assert.ok(oldClosed, 'the new card closed the card that held the slot');
    assert.strictEqual(globalThis.OVUserCardSlot && globalThis.OVUserCardSlot.close, c5, 'and holds it now');
    c5();
    assert.strictEqual(globalThis.OVUserCardSlot, null, 'closing gives the slot back');
    // ... and a classic fallback whose lookup finishes after a newer open paints nothing.
    globalThis.OVUser = { show: async () => null, register: () => () => {} };
    globalThis.fetch = async () => { globalThis.OVUserOpenSeq = (globalThis.OVUserOpenSeq || 0) + 1; return { ok: true, json: async () => ({ ok: true, user: { id: 7, username: 'Late', subject_id: S2 } }) }; };
    OpenVibeUserCard.clearCache();
    await OpenVibeUserCard.show(7, 5, 6);
    assert.strictEqual(document.querySelector('.openvibe-usercard'), null, 'a stale classic card is never painted over a newer open');
    console.log('person card: one card on every site (site items, where, the one window, the old API bridged)');
})().catch((err) => { console.error(err); process.exit(1); });
