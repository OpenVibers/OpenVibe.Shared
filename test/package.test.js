'use strict';
// Every public subpath resolves through the package's own name
// (Node self-reference), so require('openvibe-shared/<x>') works the same once installed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pkg = require('../package.json');

const ROOT = path.join(__dirname, '..');
const modules = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js'))
    .concat(fs.readdirSync(path.join(ROOT, 'analytics')).filter((f) => f.endsWith('.js')).map((f) => `analytics/${f}`));
const targets = new Set(Object.values(pkg.exports).map((t) => t.replace(/^\.\//, '')));
// The terms browser asset is a private factory in Node; its separate server adapter is the public subpath.
// The browser analytics collector is a standalone /shared script whose transport is configured by the site.
// The Chrome watchdog and the agent-layer/limits coordination module are private implementation dependencies.
// The devblog browser file is served as-is; its subpath is the server entry that loads the title kit beside it.
// So is the footer's: './footer' is footer-server.js, which hands footer.js its stylesheet's text.
const privateModules = ['config-core.js', 'analytics/core.js', 'ov-terms.js', 'ov-analytics.js', 'browser-process.js', 'agent-routing.js', 'devblog.js', 'footer.js'];
for (const f of modules) if (!privateModules.includes(f)) assert.ok(targets.has(f), `${f} is exported`);
assert.ok(!targets.has('ov-terms.js'), 'the browser factory is not a public Node export');
assert.ok(!targets.has('ov-analytics.js'), 'the browser collector is served from /shared, not a Node subpath');
assert.ok(!targets.has('browser-process.js'), 'the Chrome watchdog is not a public Node export');
assert.ok(!targets.has('agent-routing.js'), 'agent routing is not a public Node export');
assert.equal(typeof require('openvibe-shared/agent-limits').createAgentLimits, 'function');
assert.strictEqual(require.resolve('openvibe-shared/ov-terms'), path.join(ROOT, 'ov-terms-server.js'));
const terms = require('openvibe-shared/ov-terms');
const exampleMatcher = terms.compile([{ id: 'fixture', label: 'Example Term', url: '/docs/example' }]);
const example = terms.linkHtml('<p>Read about the Example Term.</p>', { matcher: exampleMatcher, density: 0 });
assert.match(example.html, /href="\/docs\/example"[^>]*>Example Term<\/a>/, 'the installed subpath links HTML in Node');
assert.deepStrictEqual(example.mentions.map((term) => term.id), ['fixture']);
// PR #1120 review (1): devblog.js is a browser file and may not require() its title kit; the server subpath brings it,
// so a site that only requires openvibe-shared/devblog still draws a post's scene (nothing here loaded title-hand first).
assert.strictEqual(require.resolve('openvibe-shared/devblog'), path.join(ROOT, 'devblog-server.js'));
{
    const blog = require('openvibe-shared/devblog');
    assert.strictEqual(blog, require('../devblog'), 'one kit, the same object in Node');
    const head = blog.postHead({ title: 'Your videos moved', url: '/p/1', art: { scene: 'box', words: { text: 'Your videos moved' } } });
    assert.ok(head.includes('ovth-box') && head.includes('ovth-live'), 'the server subpath draws the made title');
}
for (const sub of ['analytics/tracker', 'analytics/schema', 'analytics/prune-cli']) assert.ok(!pkg.exports[`./${sub}`], `${sub} was removed`);
assert.strictEqual(require('openvibe-shared/analytics').AnalyticsTracker, undefined);
assert.throws(() => require('openvibe-shared/config').createConfigStore({ db: { prepare() {}, transaction() {} } }), /openvibe-sdk\/db/);
// Shared ADR 0001: the exports map is the public surface, one explicit entry per subpath, no patterns.
for (const sub of Object.keys(pkg.exports)) assert.ok(!sub.includes('*'), `${sub}: no wildcard subpaths`);
for (const [sub, target] of Object.entries(pkg.exports)) {
    assert.ok(fs.existsSync(path.join(ROOT, target)), `${sub} -> ${target} exists`);
    assert.strictEqual(require.resolve(sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`), path.join(ROOT, target), `${sub} resolves`);
}
// Subpaths in use across Network, Live, Media, Tools, Community and Sites (2026-09-22).
for (const sub of ['analytics', 'app-icon', 'auth-client', 'brand', 'footer', 'icons', 'legal', 'notifications', 'seo', 'theme-sync', 'url-resolver', 'package.json', 'navbar', 'files']) {
    assert.doesNotThrow(() => require.resolve(`openvibe-shared/${sub}`), `openvibe-shared/${sub}`);
}
// Server modules load in Node; the navbar module loads too (UMD, no DOM touched at require time).
for (const sub of ['analytics', 'app-icon', 'brand', 'footer', 'icons', 'legal', 'notifications', 'seo', 'url-resolver', 'files', 'nav-icons', 'metrics', 'ready', 'egress', 'trace', 'config', 'browser-harness']) require(`openvibe-shared/${sub}`);
// analytics is dependency-free: its parts require only Node built-ins and each other.
for (const f of fs.readdirSync(path.join(ROOT, 'analytics'))) {
    const src = fs.readFileSync(path.join(ROOT, 'analytics', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, dep] of src.matchAll(/require\((['"])([^'"]+)\1\)/g).map((m) => [m[1], m[2]])) {
        assert.ok(dep.startsWith('.') || ['fs', 'path', 'crypto'].includes(dep), `analytics/${f} requires ${dep}`);
    }
}
assert.strictEqual(require('openvibe-shared/analytics/event.v1.json').$id, 'https://openvibe.network/contracts/analytics/event.v1.json');
assert.strictEqual(typeof require('openvibe-shared/navbar').init, 'function');
assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version), 'semver version');
assert.ok(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').includes(`## ${pkg.version}`), 'CHANGELOG has an entry for this version');
console.log(`package: ${Object.keys(pkg.exports).length} exports resolve`);

// 2.0.0: the X-Internal-Key helpers are gone (plan T2), and nothing exported names the key.
{
    const shared = require('..');
    assert.strictEqual(shared.internalApiAuth, undefined, 'internalApiAuth is removed');
    const { OpenVibeAuthClient } = require('../auth-client');
    assert.strictEqual(OpenVibeAuthClient.prototype.verifyTokenInternal, undefined, 'verifyTokenInternal is removed');
    assert.strictEqual(OpenVibeAuthClient.prototype.getUserProfile, undefined, 'getUserProfile is removed');
}

// STATUS.json and the README status line say which release this is (Contracts' docs-currency check reads both): a
// release PR that bumps package.json bumps them too. They said 4.10.0 through five releases (4.11-4.15).
{
    const status = JSON.parse(fs.readFileSync(path.join(ROOT, 'STATUS.json'), 'utf8'));
    assert.strictEqual(status.version, pkg.version, `STATUS.json version ${status.version} is not package.json's ${pkg.version}`);
    const line = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').split('\n').find((l) => l.startsWith('**Status:**')) || '';
    assert.ok(line.includes(`v${pkg.version} `), `the README status line names v${pkg.version}: ${line.slice(0, 60)}`);
}

// 4.545.0 (#1226): footer.js is a browser file that reads no other; openvibe-shared/footer is footer-server.js, which hands
// it the stylesheet's text in Node. A server that requires the subpath gets the same kit, CSS included.
{
    assert.strictEqual(require.resolve('openvibe-shared/footer'), path.join(ROOT, 'footer-server.js'));
    const footer = require('openvibe-shared/footer');
    assert.strictEqual(footer, require('../footer.js'), 'one footer kit, the same object in Node');
    assert.ok(footer.CSS.includes('.ovf'), 'the server subpath carries the footer stylesheet');
}
