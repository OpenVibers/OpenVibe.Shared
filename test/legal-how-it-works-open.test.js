'use strict';
// 12-23 (the owner approved the words): How OpenVibe works carries two cards after "Everything is open". "Found
// something? Say so" in the owner's words, word for word, its last words linked to the On the record series; and
// "Why it's open": what is public, what our AI does with it, which company sees what and where your switches are, each
// with its real link. Nobody is named.
const assert = require('assert');
process.env.NODE_ENV = 'test';   // no live machine list
const legal = require('../legal');

const FOUND = 'Found something? Say so';
const OPEN = 'Why it’s open';
const words = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,;])/g, '$1').trim();
const hrefs = (h) => [...h.matchAll(/<a href="([^"]+)">(?:<i [^>]*><\/i>)?([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]);

const LIVE_PRIVACY = ['OpenVibe.Live privacy', 'https://openvibe.live/privacy'];
// The sites as they mount legal.PATHS (Network server/index.js, Chat server/web/pages.js, Codes and Coupons server/app.js),
// and the streaming profile, whose own policy states every fact the rows cite.
for (const site of [{ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' }, { id: 'network', service: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' },
    { id: 'chat', service: 'chat', host: 'openvibe.chat', name: 'OpenVibe.Chat', profile: 'ugc' }, { id: 'codes', service: 'codes', host: 'openvibe.codes', name: 'OpenVibe.Codes', profile: 'ugc' },
    { host: 'openvibe.tools', name: 'OpenVibe.Tools', profile: 'tools' }]) {
    const d = legal.build('how-it-works', site);
    const names = d.sections.map(([h]) => h);
    const at = names.indexOf('Everything is open');
    assert.deepStrictEqual(names.slice(at, at + 5), ['Everything is open', OPEN, FOUND, 'Names on the fixes', 'Money'], `${site.host}: after the open code, before Money`);
    assert.strictEqual(names.filter((h) => h === FOUND || h === OPEN).length, 2, 'each said once');
    const sec = (h) => d.sections.find(([x]) => x === h);

    // Found something? Say so: the approved words, exactly, in one card.
    const [, found, foundId] = sec(FOUND);
    assert.strictEqual(foundId, 'found');
    assert.match(found, /^<div class="ov-how-say"><p>[\s\S]*<\/p><\/div>$/, 'one card');
    assert.strictEqual(hrefs(found).length, 4, 'four links in the card');
    const [body, end] = [...found.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1]);
    assert.strictEqual(words(body), 'The code is public, so people find things. Send it to OpenVibe.Help, drop an unlisted paste on OpenVibe.Community, or say it in OpenVibe.Chat. We fix it, say what changed, and put your name on it if you want. If you’d rather go on a stream with it, that’s fine too. We’ll answer with links.');
    assert.strictEqual(words(end), 'Loud is fine. Rude is fine. Wrong gets an answer, in public, with links. Here’s what that looks like.');
    assert.deepStrictEqual(hrefs(body), [], 'the sentence itself carries no small links');
    // The three places it names, as 44 px chips under it, in its order.
    const to = (found.match(/<span class="ov-how-open-links ov-how-say-to">([\s\S]*?)<\/span>/) || [])[1] || '';
    assert.deepStrictEqual(hrefs(to), [['OpenVibe.Help', 'https://openvibe.help/tickets/new'], ['OpenVibe.Community', 'https://openvibe.community/new'], ['OpenVibe.Chat', 'https://openvibe.chat/']]);
    assert.ok(found.indexOf(to) > found.indexOf(body) && found.indexOf(to) < found.indexOf(end), 'between the sentence and the closing line');
    assert.ok(end.endsWith('<a href="https://openvibe.blog/@openvibe/series/on-the-record">Here’s what that looks like</a>.'), 'the last words are the link');
    assert.deepStrictEqual(hrefs(end), [['Here’s what that looks like', 'https://openvibe.blog/@openvibe/series/on-the-record']], 'and the only one');

    // Names on the fixes: who told us first, spelled their way, with the story, the fix and their own site.
    const [, thanks, thanksId] = sec('Names on the fixes');
    assert.strictEqual(thanksId, 'thanks');
    assert.match(thanks, /<b>Erlend Røsvik<\/b><small>Intelliapp AS · OpenVibe\.Zone · <time datetime="2026-12-26">December 26, 2026<\/time><\/small>/);
    assert.deepStrictEqual(hrefs(thanks), [['The story', 'https://openvibe.blog/@openvibe/somebody-found-a-real-one'], ['The fix', 'https://github.com/OpenVibers/OpenVibe.Zone/pull/483'], ['Intelliapp AS', 'https://estr.no/en']]);

    // Why it's open: four rows, each with its links.
    const [, open, openId] = sec(OPEN);
    assert.strictEqual(openId, 'why-open');
    const rows = [...open.matchAll(/<li>[\s\S]*?<b>([^<]+)<\/b><span>([^<]+)<\/span><span class="ov-how-open-links">([\s\S]*?)<\/span><\/span><\/li>/g)]
        .map(([, title, text, links]) => ({ title, text, links: hrefs(links) }));
    assert.deepStrictEqual(rows.map((r) => r.title), ['What is public here', 'What our AI does with it', 'Which company sees what', 'Where your switches are']);
    const [pub, ai, who, sw] = rows;
    assert.match(pub.text, /All the code, the open numbers and the list of machines that serve everyone/);
    assert.match(pub.text, /an unlisted paste is for anyone with its link/);
    assert.deepStrictEqual(pub.links.map(([, u]) => u), ['https://git.openvibe.codes/', 'https://github.com/OpenVibers', '/stats', 'https://openvibe.bot/api/v1/nodes']);
    assert.match(ai.text, /Public streams and chat can be turned into captions, highlights and summaries by AI/);
    assert.match(ai.text, /goes to the model that answers it, or to your own computer if you pick that/);
    for (const company of ['OVH', 'Cloudflare', 'Backblaze B2', 'Cloudflare R2', 'A payment company sees your card; we see only the receipt', 'An AI company sees what is sent to its model', 'An email service']) {
        assert.ok(who.text.includes(company), `names ${company}`);
    }
    assert.deepStrictEqual(sw.links.map(([, u]) => u), ['https://openvibe.network/my/machines', 'https://openvibe.link/', 'https://openvibe.link/#browsing', 'https://openvibe.network/history']);
    assert.match(sw.text, /Global Privacy Control turns it off/);
    // A privacy link lands on this site's own section, whatever its profile numbers it, only when that section says
    // what the row says; where this site's policy is silent, the row cites OpenVibe.Live's, which says it.
    const privSecs = legal.build('privacy', site).sections;
    const priv = privSecs.map(([h]) => h);
    const said = (h) => words(privSecs.find(([x]) => x === h)[1]);
    // A section that names its own anchor (the streaming policy's "The chat log", #chat-log) takes no number: the rest
    // are s1, s2 … among themselves, so the anchor is the count of unnamed sections up to it, not its place in the list.
    const own = (h) => {
        const i = priv.indexOf(h);
        assert.ok(i >= 0 && !privSecs[i][2], `${site.host}: ${h} is a numbered section`);
        return [h, `/privacy#s${privSecs.slice(0, i + 1).filter(([, , id]) => !id).length}`];
    };
    if (site.profile === 'streaming') assert.ok(privSecs.findIndex(([, , id]) => id === 'chat-log') < priv.indexOf('Who we share with'), 'a named section comes before the cited one');
    const aiSaid = /\bAI\b/.test(said('What we collect'));
    const whoSaid = /payment processors/i.test(said('Who we share with')) && /AI providers/i.test(said('Who we share with'));
    assert.deepStrictEqual(ai.links, aiSaid ? [own('What we collect')] : [LIVE_PRIVACY], `${site.host}: the AI row cites a policy that says it`);
    assert.deepStrictEqual(who.links, whoSaid ? [own('Who we share with')] : [own('Who we share with'), LIVE_PRIVACY], `${site.host}: the companies row cites a policy that names them`);
    if (site.profile === 'streaming') assert.ok(aiSaid && whoSaid, 'the streaming policy states both itself');
    else assert.ok(!aiSaid && !whoSaid, `${site.host}: its own policy names no AI or payment company, so Live's is cited`);
    const page = legal.article('privacy', site);
    for (const [label, u] of [...ai.links, ...who.links].filter(([, u]) => u.startsWith('/privacy#'))) {
        assert.match(page, new RegExp(`<h2 id="${u.split('#')[1]}">${label}</h2>`), `${site.host}: ${u} is ${label}`);
        const text = words(page.split(`<h2 id="${u.split('#')[1]}">`)[1].split('</section>')[0]);
        if (label === 'What we collect') assert.match(text, /captions, highlights and overviews/, `${site.host}: ${u} says what our AI does`);
        if (label === 'Who we share with') for (const name of ['OVH', 'Cloudflare', 'Backblaze B2', 'email delivery']) assert.ok(text.includes(name), `${site.host}: ${u} names ${name}`);
    }

    // Name nobody; promise nothing the code does not.
    for (const h of [found, open]) {
        assert.doesNotMatch(words(h), /\bAlex\b|\b(he|she|his|her|him)\b|guarantee|100%/i);
    }

    // On the page: their headings, icons and table of contents, and the numbered anchors readers link to unmoved.
    const html = legal.page('how-it-works', site);
    assert.match(html, /<a href="#why-open">Why it’s open<\/a>/);
    assert.match(html, /<a href="#found">Found something\? Say so<\/a>/);
    assert.match(html, /<h2 id="why-open"><span class="ov-how-htile"><i data-ov-icon="shield" aria-hidden="true"><\/i><\/span>Why it’s open<\/h2>/);
    assert.match(html, /<h2 id="found"><span class="ov-how-htile"><i data-ov-icon="bug" aria-hidden="true"><\/i><\/span>Found something\? Say so<\/h2>/);
    const numbered = [...html.matchAll(/<h2 id="(s\d+)">(?:<span class="ov-how-htile">[\s\S]*?<\/span>)?([^<]+)<\/h2>/g)].map((m) => `${m[1]} ${m[2]}`);
    assert.deepStrictEqual(numbered.slice(6), ['s7 Everything is open', 's8 Money', 's9 Questions'], 'numbered anchors unmoved');
    assert.match(html, /\.ov-how-open-links a\{[^}]*min-height:44px/, 'its styles ship with the page');
    assert.match(html, /\.ov-how-say\{/);
    assert.match(html, /\.ov-how-say-end a\{[^}]*min-height:44px;white-space:nowrap/);
}
console.log('how it works: Found something? Say so, in the approved words, and Why it’s open, four rows with their links');
