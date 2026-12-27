'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { findGuestWords, assertSaysAnon } = require('./helpers/says-anon');
const root = path.resolve(process.env.OV_ANON_AUDIT_ROOT || path.join(__dirname, '..'));
const page = (text) => ({ path: 'example.html', text });
assert.deepEqual(findGuestWords([page('<title>1 Guest</title><button title="2 guests" aria-label="Chat as a guest">Go</button><p>Guest post</p><a href="/guest" class="guest">Link</a><script>const guest = 1;</script>')]).map((f) => [f.word, f.field]), [
    ['Guest', undefined], ['guests', 'title'], ['guest', 'aria-label'],
]);
assertSaysAnon([page('<p>23 anons</p><img alt="Chat as an anon"><p>A guest on a show. A guest post.</p>')]);
assert.equal(findGuestWords([{ path: 'guide.md', text: '[See 1 guest](/guest) and \x60guest\x60' }]).length, 1);
assert.deepEqual(findGuestWords([{ path: 'copy.css', text: '.guest::before { content: "1 guest" } /* no guests */' }]).map((f) => f.field), ['content']);
assert.equal(findGuestWords([{ path: 'copy.js', text: "const c = 'ovs-guest'; // a guest\nconst text = 'Chat as a guest';" }]).length, 1);

// Excludes only tests (which deliberately carry wire fixtures) and footer.js, owned by #1226.
const paths = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter((p) => p && !p.startsWith('test/') && p !== 'footer.js' && (p === 'STATUS.json' || /\.(?:[cm]?js|css|md|html?)$/i.test(p)));
const files = paths.map((p) => {
    const text = fs.readFileSync(path.join(root, p), 'utf8');
    // Preserve quoted UI and wire terms in historical releases. Unreleased notes and
    // every release since the terminology change (4.545.0) are still checked.
    const archive = p === 'CHANGELOG.md' ? text.search(/^## 4\.544\.0(?:\s|$)/m) : -1;
    return { path: p, text: archive < 0 ? text : text.slice(0, archive) };
}).filter((f) => /\bguests?\b/i.test(f.text));
assertSaysAnon(files, {
    ignoreSource({ path: file, value, source }) {
        if (value === 'guest') {
            if (file === 'account-switcher.js') return source.includes("setItem('ov_sso_hint', 'guest')");
            if (file === 'config-core.js') return source.includes("gst_: 'guest'");
            if (file === 'navbar.js') return /ov_sso_hint|cookieHint\(\)|ssoHint\(\)|VIEWER_RANKS|v\.signedIn/.test(source);
        }
        return file === 'search.js' && value === 'ovs-cardbody ovs-guest' && source.includes('.className =');
    },
});
if (!process.env.OV_ANON_AUDIT_ROOT) assert.equal(require('openvibe-shared/says-anon').assertSaysAnon, assertSaysAnon);
console.log('says-anon: docs and Shared literal copy, visible page text/title/aria, ordinary guest and wire controls');
