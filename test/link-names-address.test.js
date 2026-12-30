'use strict';
// 12-23 (Ask 47, the owner: external links written like the brand, GitHub.com, PayPal.com, YouTube.com; ours as
// OpenVibe.Video; an unknown host stays as typed): an address a page prints outside a link, marked data-ov-address, is
// written as its site writes it. The link card's site line is the first: it printed the bare host (github.com).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');
const L = require('../link-names');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// The brands people link to, each as its site writes it; an unknown host and words stay as typed.
for (const [host, want] of [
    ['github.com', 'GitHub.com'], ['paypal.com', 'PayPal.com'], ['youtube.com', 'YouTube.com'], ['twitch.tv', 'Twitch.tv'],
    ['kick.com', 'Kick.com'], ['x.com', 'X.com'], ['discord.gg', 'Discord.gg'], ['reddit.com', 'Reddit.com'],
    ['cloudflare.com', 'Cloudflare.com'], ['huggingface.co', 'HuggingFace.co'], ['openai.com', 'OpenAI.com'],
    ['anthropic.com', 'Anthropic.com'], ['google.com', 'Google.com'], ['openvibe.video', 'OpenVibe.Video'],
    ['example.org', 'example.org'], ['steamcommunity.com', 'steamcommunity.com'],
]) assert.strictEqual(L.text(host), want, host);

// A server page: html() renames a marked element of any kind, and only a marked one (or a link).
assert.strictEqual(L.html('<p><span data-ov-address>github.com</span> and <span>github.com</span></p>'),
    '<p><span data-ov-address>GitHub.com</span> and <span>github.com</span></p>');
assert.strictEqual(L.html('<SMALL DATA-OV-ADDRESS>paypal.com/help</SMALL>'), '<SMALL DATA-OV-ADDRESS>PayPal.com/help</SMALL>');
assert.strictEqual(L.html('<span data-ov-address data-ov-keep-text>github.com</span>'), '<span data-ov-address data-ov-keep-text>github.com</span>');
assert.strictEqual(L.html('<span data-ov-address>example.org</span>'), '<span data-ov-address>example.org</span>', 'an unknown host stays as typed');
assert.strictEqual(L.html('<b title="data-ov-address">github.com</b>'), '<b title="data-ov-address">github.com</b>', 'only the attribute, not its words');
assert.strictEqual(L.html('<script>x = "<span data-ov-address>github.com</span>"</script>'), '<script>x = "<span data-ov-address>github.com</span>"</script>');

function page() {
    const { document } = parseHTML('<html><head></head><body><div id="m"></div></body></html>');
    let notify = null;
    class Observer { constructor(cb) { notify = cb; } observe() {} }
    // A window of its own: linkedom's falls back to this process's globals, so two pages would share one OVLinkCard.
    const window = { document };
    const ctx = vm.createContext({ document, MutationObserver: Observer, URL, console });
    ctx.window = window; ctx.self = window;
    return { document, window, ctx, run: (f) => vm.runInContext(read(f), ctx), notify: (list) => notify && notify(list) };
}
const siteLine = (card) => card.querySelector('.ovlc-site').textContent;

// A card drawn before link-names.js is there (the navbar loads it a moment later) is renamed when it arrives.
{
    const p = page();
    p.run('ov-linkcard.js');
    const M = p.window.OVLinkCard;
    const card = M.make({ url: 'https://www.github.com/OpenVibers', title: 'OpenVibers', by: 'ana' });
    p.document.getElementById('m').appendChild(card);
    assert.strictEqual(siteLine(card), 'github.com · by ana', 'before: the address as typed');
    p.run('link-names.js');
    assert.strictEqual(siteLine(card), 'GitHub.com · by ana', 'after link-names.js loads: as GitHub writes it');
    // A card drawn later still: the observer renames it.
    const late = p.document.createElement('div');
    late.innerHTML = M.html({ url: 'https://paypal.com/x', title: 'Pay' });
    p.document.getElementById('m').appendChild(late);
    p.notify([{ type: 'childList', target: p.document.getElementById('m'), addedNodes: [late] }]);
    assert.strictEqual(siteLine(late), 'PayPal.com', 'a server card added later');
}

// With link-names.js already loaded, make() and html() write the same line at once; a site's own name and an unknown host stay.
{
    const p = page();
    p.run('link-names.js');
    p.run('ov-linkcard.js');
    const M = p.window.OVLinkCard;
    const both = (e) => { const box = p.document.createElement('div'); box.innerHTML = M.html(e); return [siteLine(M.make(e)), siteLine(box.firstElementChild)]; };
    assert.deepStrictEqual(both({ url: 'https://youtube.com/watch?v=a', title: 'A' }), ['YouTube.com', 'YouTube.com']);
    assert.deepStrictEqual(both({ url: 'https://openvibe.live/@ana', title: 'Ana', live: true, viewers: 3 }), ['LIVEOpenVibe.Live · 3 watching', 'LIVEOpenVibe.Live · 3 watching']);
    assert.deepStrictEqual(both({ url: 'https://example.org/a', title: 'A' }), ['example.org', 'example.org'], 'unknown host as typed');
    assert.deepStrictEqual(both({ url: 'https://github.com/a', title: 'A', site_name: 'github' }), ['github', 'github'], 'a name the page gives itself stays as written');
    assert.ok(!M.make({ url: 'https://github.com/a', title: 'A', site_name: 'GitHub' }).querySelector('[data-ov-address]'), 'a name is not marked as an address');
    assert.strictEqual(M.html({ url: 'https://github.com/a', title: 'A', by: '<b>x</b>' }).includes('by &lt;b&gt;x&lt;/b&gt;'), true, 'the rest is still escaped');
}

// On a server (no OVLinkNames), html() marks the address so the page's OVLinkNames.html() writes it as its brand.
{
    delete require.cache[require.resolve('../ov-linkcard.js')];
    const card = require('../ov-linkcard.js').html({ url: 'https://twitch.tv/ana', title: 'Ana' });
    assert.ok(card.includes('<span data-ov-address>twitch.tv</span>'), card);
    assert.ok(L.html(card).includes('<span data-ov-address>Twitch.tv</span>'));
}

// Every site: the navbar loads link-names.js for a marked address too, not only for a link.
assert.match(read('navbar.js'), /file: 'link-names\.js', sel: 'a\[href\], \[data-ov-address\]'/);
console.log('link-names: an address a page prints outside a link (a link card) reads as its site writes it');
