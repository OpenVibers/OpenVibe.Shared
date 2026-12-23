'use strict';
// Plan card 73 (ID-06): openvibe-shared is a library, not a service. This fixture runs in a fresh child process (see
// test/no-server.test.js) with every way out shut: listening, connecting, DNS, UDP, fetch, WebSocket, child
// processes and worker threads all throw and are recorded. In that sealed process it loads every public export, then
// runs the server helpers' ordinary local recipes (readiness with inert checks, a metrics registry, robots.txt, a CSP,
// an icon). It prints one JSON report when the event loop drains on its own, so a module that keeps a server, socket
// or timer alive never reports at all.
//
//   node test/fixtures/no-server.js <package root> [extra module ...]
//
// An extra module is loaded after the package; the test passes one that tries to listen, to prove the trap works.

const path = require('path');
const net = require('net');
const dgram = require('dgram');
const dns = require('dns');
const childProcess = require('child_process');
const workerThreads = require('worker_threads');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const extras = process.argv.slice(3).map((f) => path.resolve(f));

const attempts = [];
let current = 'fixture';
function trap(what) {
    return function blocked() {
        attempts.push({ what, module: current });
        throw new Error(`no-server fixture: ${what} is blocked (${current})`);
    };
}
net.Server.prototype.listen = trap('listen');
net.Socket.prototype.connect = trap('connect');
dgram.Socket.prototype.bind = trap('udp bind');
dgram.Socket.prototype.send = trap('udp send');
for (const fn of ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveAny']) {
    dns[fn] = trap(`dns ${fn}`);
    dns.promises[fn] = trap(`dns ${fn}`);
}
for (const fn of ['spawn', 'spawnSync', 'fork', 'exec', 'execSync', 'execFile', 'execFileSync']) childProcess[fn] = trap(`child_process ${fn}`);
workerThreads.Worker = trap('worker thread');
globalThis.fetch = trap('fetch');
globalThis.WebSocket = trap('WebSocket');

// The server modules a site requires by name (AGENTS.md). Each must load in plain Node; the other exports are
// browser files that may stop at a missing `document`, but none of them may reach for the network either.
const SERVER = ['.', './agent-layer', './analytics', './app-icon', './assets', './brand', './config', './csp', './egress',
    './files', './footer', './glyphs', './icons', './indexnow', './legal', './metrics', './nav-icons', './notifications',
    './ready', './release', './seo', './serve', './shell', './test-runner', './trace', './url-resolver'];

const pkg = require(path.join(ROOT, 'package.json'));
const loaded = [];
const browserOnly = [];
const failed = [];
for (const [sub, target] of Object.entries(pkg.exports)) {
    if (!/\.(js|json)$/.test(target)) continue;
    current = sub;
    try {
        require(path.join(ROOT, target));
        loaded.push(sub);
    } catch (err) {
        (SERVER.includes(sub) ? failed : browserOnly).push({ module: sub, error: String(err && err.message).slice(0, 160) });
    }
}
for (const sub of SERVER) if (!pkg.exports[sub]) failed.push({ module: sub, error: 'not exported' });
for (const file of extras) {
    current = path.basename(file);
    try { require(file); loaded.push(current); } catch (err) { failed.push({ module: current, error: String(err && err.message).slice(0, 160) }); }
}

// Ordinary local recipes: what a site does with these helpers, with nothing behind them.
const recipes = {};
async function recipe(name, fn) {
    current = `recipe ${name}`;
    try { recipes[name] = await fn(); } catch (err) { failed.push({ module: current, error: String(err && err.message).slice(0, 160) }); }
}
const pick = (sub) => require(path.join(ROOT, pkg.exports[sub]));

(async () => {
    await recipe('ready', async () => {
        const { createReadiness, skip } = pick('./ready');
        let storeUp = false;
        const at = new Date('2026-01-01T00:00:00.000Z');
        const ready = createReadiness({
            service: 'fixture', release: 'v0.0.0', now: () => at,
            checks: [
                { name: 'store', check: () => storeUp || 'store unavailable' },
                { name: 'cache', required: false, check: () => ({ ok: false, error: 'cache degraded' }) },
                { name: 'mirror', required: false, check: () => skip('not configured') },
                { name: 'clock', check: () => true },
            ],
        });
        // The handler writes to a plain object: no request, no socket.
        const answer = async () => {
            const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
            await ready.handler({}, res);
            return { code: res.statusCode, status: res.body.status, failed: res.body.failed, degraded: res.body.degraded,
                skipped: res.body.skipped, checked_at: res.body.checked_at, store: res.body.checks.store.status };
        };
        const down = await answer();
        storeUp = true;
        return { down, recovered: await answer() };
    });
    await recipe('metrics', () => {
        const registry = pick('./metrics').createRegistry();
        registry.counter({ name: 'fixture_runs_total', help: 'Fixture runs' }).inc();
        return registry.metrics().includes('fixture_runs_total 1');
    });
    await recipe('robots', () => pick('./seo').robotsTxt({ sitemaps: ['https://example.test/sitemap.xml'] }).includes('Sitemap: https://example.test/sitemap.xml'));
    await recipe('csp', () => /default-src 'self'/.test(pick('./csp').policy({ nonce: 'fixture' })));
    await recipe('glyph', () => /^<svg\b/.test(pick('./glyphs').svg('eye')));
    current = 'fixture';
})();

// Printed only when nothing is left to run: an open server, socket or ref'd timer keeps this from ever firing.
let reported = false;
process.on('beforeExit', () => {
    if (reported) return;
    reported = true;
    process.stdout.write(`${JSON.stringify({ attempts, failed, loaded: loaded.length, browserOnly: browserOnly.length, recipes })}\n`);
});
