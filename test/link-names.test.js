'use strict';
// A link that shows an address shows the site's own name (the owner, 12-18: "capitalize and nicely format them based on
// how the branding of their website does it, eg GitHub instead of github or PayPal instead of paypal … Same with OpenVibe
// links like openvibe.video -> OpenVibe.Video … everywhere globally"; "don't capitalize the extension" of other sites).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../link-names');

const cases = [
    ['github.com/OpenVibers', 'GitHub.com/OpenVibers'],
    ['https://www.paypal.com/', 'PayPal.com'],
    ['https://github.com/', 'GitHub.com'],
    ['youtube.com/@OpenViber', 'YouTube.com/@OpenViber'],
    ['kick.com', 'Kick.com'],
    ['vast.ai', 'Vast.ai'],
    ['npmjs.com/package/x', 'npmjs.com/package/x'],
    ['huggingface.co', 'HuggingFace.co'],
    ['openvibe.video', 'OpenVibe.Video'],
    ['https://openvibe.network/how-it-works', 'OpenVibe.Network/how-it-works'],
    ['git.openvibe.codes', 'OpenVibe Git'],
    ['openre.stream', 'OpenRe.Stream'],
    ['docs.github.com', 'docs.GitHub.com'],
    ['Read the docs', 'Read the docs'],
    ['example.org', 'example.org'],
    ['our github page', 'our github page'],
];
for (const [input, want] of cases) assert.strictEqual(L.text(input), want, input);

assert.strictEqual(L.html('<p>Code at <a href="https://github.com/OpenVibers">github.com/OpenVibers</a> and <a href="/x">our page</a>, '
    + '<a href="https://openvibe.video/">openvibe.video</a>.</p>'),
'<p>Code at <a href="https://github.com/OpenVibers">GitHub.com/OpenVibers</a> and <a href="/x">our page</a>, <a href="https://openvibe.video/">OpenVibe.Video</a>.</p>',
'only the text of address links changes, never the href or other words');
assert.strictEqual(L.html('<a href="https://github.com"><b>github.com</b></a>'), '<a href="https://github.com"><b>github.com</b></a>', 'a link with markup inside is left alone');


for (const [raw, expected] of [
    ['https://docs.openvibe.codes/reference/', 'docs.OpenVibe.Codes/reference/'],
    ['https://ai.openvibe.services/v1', 'ai.OpenVibe.Services/v1'],
    ['https://www.docs.github.com/', 'www.docs.GitHub.com'],
    ['https://openvibe.invalid/project', 'https://openvibe.invalid/project'],
    ['https://external.openvibe.invalid/', 'https://external.openvibe.invalid/'],
    [' https://github.com/org/project/?q=$&tab=all#L27 ', ' GitHub.com/org/project/?q=$&tab=all#L27 '],
    ['https://github.com?q=Issues%2F#Overview', 'GitHub.com?q=Issues%2F#Overview'],
    ['github.com#readme', 'GitHub.com#readme'],
]) {
    assert.strictEqual(L.text(raw), expected);
    assert.strictEqual(L.text(expected), expected, 'formatting is idempotent');
}

for (const untouched of [
    '<a name="top">github.com</a>',
    '<a href="">github.com</a>',
    '<a href="  ">github.com</a>',
    '<a href="https://github.com" DATA-OV-KEEP-TEXT>github.com</a>',
    '<a title="href=example.org">github.com</a>',
    '<a href="https://github.com">Read the source</a>',
    '<span>github.com</span>',
    '<!-- <a href="/docs">github.com</a> -->',
    '<script>const example = \'<a href="/docs">github.com</a>\';</script>',
    '<p title=\'An <a href="/docs">github.com</a> example\'>Read the source</p>',
]) assert.strictEqual(L.html(untouched), untouched);
assert.strictEqual(
    L.html('<a TITLE="kept > exactly; data-ov-keep-text" HREF=/docs>github.com/org/?q=$&amp;page=2#L4</A>'),
    '<a TITLE="kept > exactly; data-ov-keep-text" HREF=/docs>GitHub.com/org/?q=$&amp;page=2#L4</A>',
    'literal suffix and all attributes are preserved; lookalike text inside another attribute is not an opt-out',
);

// Generated and help copy (plan 383): a Chat topic summary and Codes' explanatory copy read the approved display names,
// while literal URLs, packages, harness ids, env names, paths, mail addresses and code spans stay exactly as written.
assert.strictEqual(
    L.prose('People in openvibe.chat compared openvibe.live with Openvibe.video, and asked when openvibe would add polls.'),
    'People in OpenVibe.Chat compared OpenVibe.Live with OpenVibe.Video, and asked when OpenVibe would add polls.',
    'a generated Chat topic summary uses display-name casing',
);
assert.strictEqual(
    L.prose('openvibe.codes runs your agents; the openvibe-ai harness or `openvibe-codes run` talks to api.openvibe.network, never to openvibe.invalid.'),
    'OpenVibe.Codes runs your agents; the openvibe-ai harness or `openvibe-codes run` talks to api.OpenVibe.Network, never to openvibe.invalid.',
    'Codes help copy: names cased, harness id, command and unknown host kept',
);
for (const literal of [
    'https://openvibe.codes/start', 'openvibe.codes/start', 'npm i openvibe-sdk', 'OPENVIBE_TOKEN=1', 'contact@openvibe.network',
    '~/.config/openvibe/token', '.openvibe/codes.yml', 'openvibe.js', 'openvibe.codes.conf', 'openvibe.chat:443', '#openvibe', '@openvibe',
    'svc:openvibe', 'key=openvibe', '```\nopenvibe login\n```', 'Open Vibe again to retry', 'x.openvibe',
]) assert.strictEqual(L.prose(literal), literal, `literal kept: ${literal}`);
for (const [raw, want] of [['OPENVIBE', 'OpenVibe'], ["openvibe's rooms", "OpenVibe's rooms"], ['(openvibe.video).', '(OpenVibe.Video).'], ['openvibe openvibe', 'OpenVibe OpenVibe']]) {
    assert.strictEqual(L.prose(raw), want, raw);
    assert.strictEqual(L.prose(want), want, 'prose casing is idempotent');
}
assert.strictEqual(L.prose(null), '');

// markdown-delimiters-and-complete-url: code is read as CommonMark reads it and a URL is literal to its end. Each code or
// URL keeps its bytes, and the prose after its terminator is still cased.
for (const [raw, want] of [
    ['``openvibe ` x`` then openvibe', '``openvibe ` x`` then OpenVibe'],                       // double-backtick span holding a single
    ['`openvibe\nlogin` then openvibe', '`openvibe\nlogin` then OpenVibe'],                     // a span across lines
    ['````\n```\nopenvibe\n```\n````\nopenvibe', '````\n```\nopenvibe\n```\n````\nOpenVibe'],   // shorter fence nested in a longer one
    ['~~~sh\nopenvibe login\n```\nopenvibe\n~~~\nopenvibe', '~~~sh\nopenvibe login\n```\nopenvibe\n~~~\nOpenVibe'],
    ['  ```js\nopenvibe()\n  ```\nopenvibe', '  ```js\nopenvibe()\n  ```\nOpenVibe'],
    ['a `b openvibe', 'a `b OpenVibe'],                                                         // an unclosed single backtick is prose
    ['run ```openvibe', 'run ```openvibe'],                                                     // an unfinished fence stays literal
    ['https://example.com/a?openvibe&b=openvibe#openvibe then openvibe', 'https://example.com/a?openvibe&b=openvibe#openvibe then OpenVibe'],
    ['https://x.com/a?x=1&openvibe', 'https://x.com/a?x=1&openvibe'],
    ['www.example.com/?openvibe', 'www.example.com/?openvibe'],
    ['example.com/search?q=1&openvibe', 'example.com/search?q=1&openvibe'],
    ['see openvibe.codes/docs?q=openvibe#openvibe, then openvibe.chat.', 'see openvibe.codes/docs?q=openvibe#openvibe, then OpenVibe.Chat.'],
    ['openvibe.chat?ref=openvibe', 'openvibe.chat?ref=openvibe'],
    ['openvibe.chat#openvibe', 'openvibe.chat#openvibe'],
    ['Have you tried openvibe.chat? openvibe', 'Have you tried OpenVibe.Chat? OpenVibe'],      // a question mark is not a query
    ['(https://x.com/q?openvibe), openvibe', '(https://x.com/q?openvibe), OpenVibe'],
    ['mailto:openvibe@x.com openvibe', 'mailto:openvibe@x.com OpenVibe'],
    ['[openvibe](openvibe)', '[OpenVibe](openvibe)'],                                         // link text cased, destination kept
    ['[openvibe.chat](openvibe.chat "openvibe") openvibe', '[OpenVibe.Chat](openvibe.chat "openvibe") OpenVibe'],
    ['[a]( <openvibe x> ) openvibe', '[a]( <openvibe x> ) OpenVibe'],
    ['[a](x?(openvibe)) openvibe', '[a](x?(openvibe)) OpenVibe'],
    ['[ref]: openvibe\nopenvibe', '[ref]: openvibe\nOpenVibe'],
    ['hey\r\n```\r\nopenvibe\r\n```\r\nopenvibe', 'hey\r\n```\r\nopenvibe\r\n```\r\nOpenVibe'],          // a CRLF fence closes too
    ['[a](  "openvibe"  ) openvibe', '[a](  "openvibe"  ) OpenVibe'],
    ['[a](\n<openvibe>\n"openvibe"\n) openvibe', '[a](\n<openvibe>\n"openvibe"\n) OpenVibe'],
    ['[ref]:\r\n  openvibe\r\nopenvibe', '[ref]:\r\n  openvibe\r\nOpenVibe'],
    // A mail address keeps its local part, plus tag and all: the address someone writes to must still arrive.
    ['Write to openvibe+support@example.com, openvibe replies.', 'Write to openvibe+support@example.com, OpenVibe replies.'],
    ['openvibe.chat+news@example.com or openvibe.chat', 'openvibe.chat+news@example.com or OpenVibe.Chat'],
    // A destination nests parentheses as deep as CommonMark allows (32): the path a reader follows keeps its case.
    ['[guide](releases(v2(openvibe))) openvibe', '[guide](releases(v2(openvibe))) OpenVibe'],
    ['[a](' + '('.repeat(32) + 'openvibe' + ')'.repeat(32) + ' "openvibe") openvibe', '[a](' + '('.repeat(32) + 'openvibe' + ')'.repeat(32) + ' "openvibe") OpenVibe'],
    ['[a](x(openvibe) openvibe', '[a](x(OpenVibe) OpenVibe'],                                   // unbalanced: not a link, prose
    // A fence inside a block quote or a list item is code to its closing line: a command copied from it still runs.
    ['> ~~~sh\n> openvibe login\n> ~~~\nopenvibe', '> ~~~sh\n> openvibe login\n> ~~~\nOpenVibe'],
    ['> > ~~~\n> > openvibe\n> openvibe', '> > ~~~\n> > openvibe\n> OpenVibe'],                 // fewer markers end the inner quote
    ['> ~~~\n> openvibe\nopenvibe after', '> ~~~\n> openvibe\nOpenVibe after'],                 // a line without '>' ends quote and code
    ['>\n> ~~~\n>\n> openvibe\n> ~~~\nopenvibe', '>\n> ~~~\n>\n> openvibe\n> ~~~\nOpenVibe'],
    ['- ~~~sh\n  openvibe login\n  ~~~\nopenvibe', '- ~~~sh\n  openvibe login\n  ~~~\nOpenVibe'],
    ['1. ~~~\n   openvibe\n   ~~~\nopenvibe', '1. ~~~\n   openvibe\n   ~~~\nOpenVibe'],
    ['> - ~~~\n>   openvibe\n>   ~~~\n> openvibe', '> - ~~~\n>   openvibe\n>   ~~~\n> OpenVibe'],
]) {
    assert.strictEqual(L.prose(raw), want, JSON.stringify(raw));
    assert.strictEqual(L.prose(want), want, 'idempotent: ' + JSON.stringify(want));
}
// The literal scans stay linear: a long word, a long dotted run or a pile of markers is read once, not once per letter.
for (const big of ['a'.repeat(60000), 'a.'.repeat(30000), 'aaa.'.repeat(15000) + 'x', '` '.repeat(30000), '](a'.repeat(20000), '\n```\n'.repeat(12000),
    // Spaces around a Markdown link destination or after a reference label: each gap is read once, not split every way.
    '](' + ' '.repeat(600) + 'x', '](' + ' '.repeat(300) + '\n' + ' '.repeat(300) + 'x', ('](' + ' '.repeat(200) + 'x').repeat(100),
    '](a' + ' '.repeat(60000) + 'x', '[a]:' + ' '.repeat(60000), 'a+'.repeat(60000), ' a+b@'.repeat(20000),
    // Nested destinations and quote or list markers: each '](' and each line's markers are read a bounded number of times.
    '](('.repeat(20000), ('](' + '('.repeat(31)).repeat(1500), '](\\('.repeat(20000), '>  '.repeat(20000) + 'x', '-  '.repeat(20000) + 'x',
    '1.  '.repeat(15000) + 'x', '> ~~~\n'.repeat(20000), '- ~~~\n'.repeat(20000), '>'.repeat(60000) + ' ~~~\n' + '>'.repeat(60000)]) {
    const t = process.hrtime.bigint();
    L.prose(big);
    assert.ok(process.hrtime.bigint() - t < 1500000000n, 'prose stays linear on ' + JSON.stringify(big.slice(0, 6)));
}
assert.ok(!/\(\?<[!=]/.test(fs.readFileSync(path.join(__dirname, '..', 'link-names.js'), 'utf8')), 'no lookbehind: older Safari would not parse the file on any page');

// Exercise the actual browser mount callback with the three MutationRecord shapes the browser supplies.
{
    const vm = require('vm');
    const { parseHTML } = require('linkedom');
    const { document } = parseHTML('<html><body><a id="inert">github.com</a>'
        + '<a id="client" href="/docs">Read the docs</a>'
        + '<a id="keep" data-ov-keep-text href="/docs">github.com</a></body></html>');
    let notify, watched;
    class Observer {
        constructor(callback) { notify = callback; }
        observe(target, options) { watched = { target, options }; }
    }
    const self = {};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'link-names.js'), 'utf8'), {
        self, document, MutationObserver: Observer,
    });
    self.OVLinkNames.mount(document);
    assert.strictEqual(watched.target, document.documentElement);
    assert.ok(watched.options.characterData && watched.options.attributeFilter.includes('href'));
    const inert = document.getElementById('inert'), client = document.getElementById('client'), keep = document.getElementById('keep');
    assert.strictEqual(inert.textContent, 'github.com');
    assert.strictEqual(client.textContent, 'Read the docs');
    assert.strictEqual(keep.textContent, 'github.com');
    inert.setAttribute('href', '/late');
    notify([{ type: 'attributes', target: inert }]);
    assert.strictEqual(inert.textContent, 'GitHub.com');
    assert.strictEqual(inert.getAttribute('href'), '/late');
    client.firstChild.data = 'paypal.com/help/';
    notify([{ type: 'characterData', target: client.firstChild }]);
    assert.strictEqual(client.textContent, 'PayPal.com/help/');
    const ownText = client.firstChild;
    notify([{ type: 'childList', target: client, addedNodes: [ownText] }]);
    assert.strictEqual(client.firstChild, ownText, 'our own write does not cause another write');
    client.textContent = 'youtube.com/watch?v=demo';
    notify([{ type: 'childList', target: client, addedNodes: [client.firstChild] }]);
    assert.strictEqual(client.textContent, 'YouTube.com/watch?v=demo');
    client.textContent = 'The project repository';
    notify([{ type: 'childList', target: client, addedNodes: [client.firstChild] }]);
    assert.strictEqual(client.textContent, 'The project repository');
    const added = document.createElement('div');
    added.innerHTML = '<a href="https://openvibe.video">openvibe.video</a><a>github.com</a><a href="">paypal.com</a>';
    document.body.appendChild(added);
    notify([{ type: 'childList', target: document.body, addedNodes: [added, ...added.children] }]);
    assert.deepStrictEqual([...added.children].map((a) => a.textContent), ['OpenVibe.Video', 'github.com', 'paypal.com']);
}

// Every site: navbar.js loads it wherever there is a link, and the legal pages render with it.
const nav = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
assert.match(nav, /file: 'link-names\.js', sel: 'a\[href\], \[data-ov-address\]', has: \(\) => root\.OVLinkNames/);
assert.match(nav, /'link-names\.js': '[0-9a-f]{12}'/, 'loaded by content hash');
const legal = require('../legal');
const how = legal.page('how-it-works', { host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' });
assert.ok(!/>github\.com\/OpenVibers</.test(how) && />GitHub\.com\/OpenVibers</.test(how), 'How OpenVibe works says GitHub.com');
console.log('link-names: GitHub, PayPal, OpenVibe.Video and the rest as their sites write them; text only; every site');
