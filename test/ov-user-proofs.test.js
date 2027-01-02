'use strict';
// 01-01: the one person card (ov-user.js) draws the profiles a person proved with a code as a badge and a link, with the
// place's mark. It draws only what Network's card read carried (`linked_services` entries marked proof 'code', or the
// page's `code_links`): a sign-in link is not a badge, an address that is not https is never a link, and the card is not
// rel="me" on someone else's page.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const OVUser = require('../ov-user');
const { document } = parseHTML('<html><body><div id="host"></div></body></html>');
const host = document.getElementById('host');
const subject = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';

async function open(extra) {
    const person = Object.assign({ username: 'Example', display_name: 'Example', subject, identity_version: 1, profile_url: 'https://openvibe.network/@Example' }, extra);
    const mounted = OVUser.card(host, { username: 'Example', fetchImpl: async () => ({ ok: true, json: async () => person }) });
    await mounted.ready;
    return mounted;
}
const badges = () => [...host.querySelectorAll('.ovu-proofs a')].map((a) => {
    const i = a.querySelector('.ovu-proof-i i');
    return { text: a.textContent, href: a.getAttribute('href'), rel: a.getAttribute('rel'),
        mark: i.hasAttribute('data-ov-brand') ? 'brand:' + i.getAttribute('data-ov-brand') : 'icon:' + i.getAttribute('data-ov-icon') };
});

(async () => {
    // The card list's shape (GET /api/users/:id/card user.linked_services).
    {
        const m = await open({ linked_services: [
            { service: 'github', service_username: 'signin-only' },
            { service: 'code:gitlab', service_username: 'alex', proof: 'code', url: 'https://gitlab.com/alex' },
            { service: 'code:mastodon', service_username: 'alex', proof: 'code', url: 'https://mastodon.social/@alex' },
            { service: 'code:website', service_username: 'alex.example', proof: 'code', url: 'https://alex.example/' },
            { service: 'code:forgejo', service_username: 'alex', proof: 'code', url: 'https://codeberg.org/alex' },
            { service: 'code:gitlab', service_username: 'again', proof: 'code', url: 'https://gitlab.com/again' },
            { service: 'code:lichess', service_username: 'x', proof: 'code', url: 'javascript:alert(1)' },
            { service: 'code:bluesky', service_username: 'x', proof: 'code', url: 'http://bsky.app/profile/x' },
        ] });
        assert.deepStrictEqual(badges(), [
            { text: 'GitLab @alex Checked', href: 'https://gitlab.com/alex', rel: 'ugc nofollow noopener noreferrer', mark: 'brand:gitlab' },
            { text: 'Mastodon @alex@mastodon.social Checked', href: 'https://mastodon.social/@alex', rel: 'ugc nofollow noopener noreferrer', mark: 'brand:mastodon' },
            { text: 'alex.example Checked', href: 'https://alex.example/', rel: 'ugc nofollow noopener noreferrer', mark: 'icon:globe' },
            { text: 'codeberg.org @alex Checked', href: 'https://codeberg.org/alex', rel: 'ugc nofollow noopener noreferrer', mark: 'icon:branch' },
        ], 'code links only, one a place, https only, each with its place\'s mark');
        const nav = host.querySelector('nav.ovu-proofs');
        assert.strictEqual(nav.getAttribute('aria-label'), '@Example elsewhere');
        assert.ok(host.querySelector('.ovu-proof-i').getAttribute('aria-hidden') === 'true', 'the mark is not read out; the words are');
        assert.strictEqual(host.querySelector('.ovu-proof-i i').getAttribute('data-fb'), 'G', 'the initial shows until the glyphs draw');
        assert.ok(!/signin-only/.test(host.textContent), 'a sign-in link is not a badge');
        m.destroy();
    }
    // The page's shape (GET /api/v1/people/@name/page code_links): its words are kept, a place the card does not know
    // keeps the mark it came with, and Shared's own mark wins for one it knows.
    {
        const m = await open({ code_links: [
            { place: 'lemmy', label: 'Lemmy', handle: '@alex@lemmy.world', url: 'https://lemmy.world/u/alex', mark: { icon: 'community' }, proof: 'code' },
            { place: 'npm', label: 'npm', handle: '@alex', url: 'https://www.npmjs.com/~alex', mark: { brand: 'npm' }, proof: 'code' },
            { place: 'odd', label: 'Odd', handle: '', url: 'https://odd.example/alex', mark: { icon: 'Bad Name!' }, proof: 'code' },
        ] });
        assert.deepStrictEqual(badges().map((b) => [b.text, b.mark]), [['Lemmy @alex@lemmy.world Checked', 'icon:group'], ['npm @alex Checked', 'brand:npm'], ['Odd Checked', 'icon:link']]);
        m.destroy();
    }
    // None proved: no row at all.
    {
        const m = await open({ linked_services: [{ service: 'github', service_username: 'x' }] });
        assert.strictEqual(host.querySelector('.ovu-proofs'), null, 'no empty row');
        m.destroy();
    }
    // A finger's 44 px on a touch screen, as every other target on the card.
    const css = fs.readFileSync(path.join(__dirname, '..', 'ov-user.css'), 'utf8');
    assert.match(css, /@media \(pointer: coarse\) \{ \.ovu-proofs a \{ min-height: 44px; min-width: 44px; \} \}/);
    console.log('ov-user proofs: code links are badges with their mark and link, nothing else is: ok');
})().catch((err) => { console.error(err); process.exit(1); });
