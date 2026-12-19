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

// Every site: navbar.js loads it wherever there is a link, and the legal pages render with it.
const nav = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
assert.match(nav, /file: 'link-names\.js', sel: 'a\[href\]', has: \(\) => root\.OVLinkNames/);
assert.match(nav, /'link-names\.js': '[0-9a-f]{12}'/, 'loaded by content hash');
const legal = require('../legal');
const how = legal.page('how-it-works', { host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' });
assert.ok(!/>github\.com\/OpenVibers</.test(how) && />GitHub\.com\/OpenVibers</.test(how), 'How OpenVibe works says GitHub.com');
console.log('link-names: GitHub, PayPal, OpenVibe.Video and the rest as their sites write them; text only; every site');
