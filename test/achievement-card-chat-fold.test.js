'use strict';
// mounted-shared-compact-fold: Chat's Global card grows when quest-notice.js folds a later completion into the person's
// row for that hour (applyQuestCard). Chat sends the fold to Shared's drawn card only when every row on screen is in it,
// and it tells rows apart by reading the rows Shared drew. The card here is the real ov-home.js, mounted the way Chat
// mounts it (enhanceAchievements on a [data-ov-achievement-card] host), with Network answering 503 to every read and no
// Shared event. The readers are Chat's own code, verbatim (test/fixtures/chat-quest-fold): the one from before Chat #1192
// (the old row key: title, every reward, the link) and the one after it (the row's completion id, else that old key).
// The compact row must fold with both until every Chat in use reads the id.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const readers = ['chat-663e4dd6.js', 'chat-72574c6a.js'].map((f) => [f, fs.readFileSync(path.join(__dirname, 'fixtures', 'chat-quest-fold', f), 'utf8')]);
const subject = 'usr_' + 'B'.repeat(26), group = subject + '~500000';
const quest = (id, title, slug, rewards) => ({ id, kind: 'quest', title, url: `https://openvibe.quest/quests/${slug}?achievement=${group}`, image: null, rewards });
const A = quest('qcp_A', 'Go live', 'go-live', ['25 XP', 'Badge: On air', 'Offers 5 OpenCoins']);
const B = quest('qcp_B', 'First post', 'first-post', ['10 XP', 'Badge: Writer']);
const C = quest('qcp_C', 'Go live', 'go-live', ['50 XP']);   // the same quest again: another completion, another reward
const cardOf = (items) => ({ id: 'f:quest:achievement:' + group, kind: 'quest', site: 'quest', site_name: 'Quest', subject,
    actor: { name: 'Fixture Person', handle: 'fixture' }, title: `Finished ${items.length} quests`, url: 'https://openvibe.quest/achievements/' + group,
    at: '2026-12-27T12:00:00Z', counts: {}, achievements: items });

async function mount(reader) {
    const { document, window } = parseHTML('<html><head></head><body><div id="feed"></div></body></html>');
    const listeners = {}, timers = [], calls = [];
    const root = { addEventListener(k, f) { (listeners[k] = listeners[k] || []).push(f); } };
    // Network and Community are down: every read answers 503, which is not a refusal, so the card stays as it is.
    const fetch = async (url) => { calls.push(String(url)); return { ok: false, status: 503, json: async () => ({}) }; };
    class IntersectionObserver { observe() {} unobserve() {} }
    new Function('fetch', 'globalThis', 'document', 'location', 'navigator', 'matchMedia', 'setTimeout', 'clearTimeout', 'IntersectionObserver', 'Event', source)(
        fetch, root, document, { href: 'https://openvibe.chat/', origin: 'https://openvibe.chat' }, {}, () => ({ matches: false }),
        (f) => { timers.push(f); return timers.length; }, () => {}, IntersectionObserver, window.Event);
    // Every read the card queued, until each answered (each stub answers at once, so a few turns of the queue are enough).
    const settle = async () => {
        for (const f of timers.splice(0)) f();
        for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    };
    const feed = document.getElementById('feed');
    const row = document.createElement('div'); row.setAttribute('data-id', '7');
    const host = document.createElement('div'); host.setAttribute('data-ov-achievement-card', JSON.stringify(cardOf([A])));
    row.append(host); feed.append(row);
    root.OpenVibeHome.enhanceAchievements(feed);
    await settle();
    assert.ok(calls.some((u) => u.includes('/api/v1/feed/items/ref?')), 'the card asked Network for its canonical copy (503)');
    const replaced = [];
    const applyQuestCard = new Function('feed', 'globalItem', 'CustomEvent', reader + '\nreturn applyQuestCard;')(
        feed, (m) => { replaced.push(m); return document.createElement('div'); }, window.CustomEvent);
    const fold = async (items) => { applyQuestCard({ type: 'quest-card', id: 7, metadata: { card: cardOf(items) } }); await settle(); };
    const state = () => {
        const card = feed.querySelector('[data-id="7"] .ovfd-post');
        return { rows: [...card.querySelectorAll('.ovfd-achievement-item')].map((r) => r.getAttribute('data-ov-achievement-id')),
            host: JSON.parse(host.getAttribute('data-ov-achievement-card')).achievements.map((a) => a.id),
            heading: card.querySelector('h3').textContent, card };
    };
    // Network's read again (a reconnect or a sign-in asks every card), still 503.
    const reread = async () => { (listeners['openvibe-auth-changed'] || []).forEach((f) => f()); await settle(); };
    return { fold, state, reread, replaced };
}

(async () => {
    for (const [name, reader] of readers) {
        // A → AB: a later quest in the same hour.
        let page = await mount(reader);
        assert.deepEqual(page.state().rows, ['qcp_A'], `${name}: the card drew A`);
        await page.fold([A, B]);
        let s = page.state();
        assert.deepEqual(s.rows, ['qcp_A', 'qcp_B'], `${name}: the fold AB reached the drawn card`);
        assert.deepEqual(s.host, ['qcp_A', 'qcp_B'], `${name}: the host keeps the card it now shows`);
        assert.equal(s.heading, 'Fixture Person finished 2 quests', `${name}: the heading counts both`);
        assert.equal(page.replaced.length, 0, `${name}: the drawn card took the fold itself; the row was not drawn again`);
        // The same fold again (a replay), then an older copy (a frame broadcast behind it): neither changes the card.
        await page.fold([A, B]); await page.fold([A]);
        assert.deepEqual(page.state().rows, ['qcp_A', 'qcp_B'], `${name}: a repeated or stale fold leaves both rows`);
        await page.reread();
        assert.deepEqual(page.state().rows, ['qcp_A', 'qcp_B'], `${name}: Network's 503 is not a refusal and takes no row away`);
        // The visible row is still the compact one; the old key is hidden from sight and from the row's name.
        const first = page.state().card.querySelector('.ovfd-achievement-item');
        assert.equal(first.querySelector('.ovfd-achievement-rewards').textContent, '25 XP · On air badge · 5 OpenCoins offered', `${name}: compact reward words`);
        assert.equal(first.querySelector('.ovfd-achievement-key').hasAttribute('hidden'), true, `${name}: the old key is hidden`);
        assert.equal(first.getAttribute('aria-label'), 'Go live: 25 XP, On air badge, 5 OpenCoins offered, Try it', `${name}: the row's name is unchanged`);
        assert.equal(first.querySelectorAll('a').length, 0, `${name}: still one link per row`);

        // A → AC: the same quest finished again with another reward and another completion id.
        page = await mount(reader);
        await page.fold([A, C]);
        s = page.state();
        assert.deepEqual(s.rows, ['qcp_A', 'qcp_C'], `${name}: the fold AC reached the drawn card`);
        assert.equal(s.heading, 'Fixture Person finished 2 quests', `${name}: AC heading`);

        // Distinct sibling control: a copy without the row on screen (B alone, then BC) is not a fold of this card.
        page = await mount(reader);
        await page.fold([B, C]);
        assert.deepEqual(page.state().rows, ['qcp_A'], `${name}: a copy that lacks A does not replace the card`);
    }
    console.log('achievement-card-chat-fold: mounted-shared-compact-fold, A→AB and A→AC fold with Chat before and after #1192; repeated, stale and sibling copies do not; 503 keeps the rows');
})().catch((e) => { console.error(e); process.exit(1); });
