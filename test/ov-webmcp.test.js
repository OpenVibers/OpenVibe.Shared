'use strict';
/**
 * WebMCP bridge (plan-agent-web-1220 item 09): without modelContext the page is unchanged (no tools,
 * no registration, mount reports unsupported); with it, the site read tools register and run, a read
 * proxy tool runs, and a write proxy tool is refused unless the page itself is authenticated —
 * the refused-caller test. No tool runs on the bridge's own authority.
 */
const assert = require('node:assert/strict');
const { createBridge } = require('../ov-webmcp');

(async () => {
    // No modelContext: identical page, nothing registered, no throw.
    const absent = createBridge(null);
    assert.strictEqual(absent.supported, false);
    assert.strictEqual(absent.mount({ search: async () => [], markdown: async () => '' }), false);
    assert.deepStrictEqual(absent.tools(), []);

    // With modelContext: site tools register through provideContext and execute the site functions.
    let provided = null;
    const ctx = { provideContext: (c) => { provided = c; } };
    let signedIn = false;
    const bridge = createBridge(ctx, { auth: () => signedIn });
    assert.strictEqual(bridge.supported, true);
    let searched = null;
    const mounted = await bridge.mount({
        search: async (q) => { searched = q; return [{ title: 'Hit' }]; },
        markdown: async (url) => `# twin of ${url}`,
        proxyTools: [
            { name: 'read_item', description: 'Read one item', annotations: { readOnlyHint: true }, execute: async (i) => ({ id: i.id }) },
            { name: 'create_post', description: 'Post something', annotations: { readOnlyHint: false }, execute: async () => ({ posted: true }) },
        ],
    });
    assert.strictEqual(mounted, true);
    assert.ok(provided && Array.isArray(provided.tools), 'tools were provided to the browser context');
    const byName = Object.fromEntries(provided.tools.map((t) => [t.name, t]));
    assert.deepStrictEqual(Object.keys(byName).sort(), ['create_post', 'read_item', 'site.markdown', 'site.search']);
    assert.deepStrictEqual(await byName['site.search'].execute({ query: 'chat' }), [{ title: 'Hit' }]);
    assert.strictEqual(searched, 'chat');
    assert.strictEqual(await byName['site.markdown'].execute({ url: '/about' }), '# twin of /about');
    assert.deepStrictEqual(await byName['read_item'].execute({ id: 7 }), { id: 7 }, 'read proxy tools run without page auth');

    // Refused caller: a write tool with no signed-in page is refused before it executes.
    let executed = false;
    signedIn = false;
    let captured = null;
    const b2 = createBridge({ provideContext: (c) => { captured = c; } }, { auth: () => signedIn });
    await b2.mountProxyTools([{ name: 'delete_thing', annotations: {}, execute: async () => { executed = true; return {}; } }]);
    const del = captured.tools[0];
    await assert.rejects(() => del.execute({}), /page-auth-required/, 'a write tool is refused for a signed-out page');
    assert.strictEqual(executed, false, 'the refused write tool never executed');
    signedIn = true;
    assert.deepStrictEqual(await del.execute({}), {}, 'the same write tool runs once the page is signed in');
    assert.strictEqual(executed, true);

    // Auth must resolve to boolean true: a pending promise, a truthy non-boolean, or a throw is no approval.
    {
        let providedTools = null;
        const mk = (auth) => {
            providedTools = null;
            const b = createBridge({ provideContext: (c) => { providedTools = c.tools; } }, { auth });
            return b;
        };
        const write = { name: 'w', annotations: {}, execute: async () => ({ ran: true }) };
        const execOf = async (auth) => {
            const b = mk(auth);
            assert.strictEqual(await b.mountProxyTools([write]), true);
            return providedTools[0].execute({});
        };
        await assert.rejects(() => execOf(async () => false), /page-auth-required/, 'async false refuses');
        await assert.rejects(() => execOf(() => Promise.resolve('yes')), /page-auth-required/, 'a truthy string is not approval');
        await assert.rejects(() => execOf(() => 1), /page-auth-required/, '1 is not boolean true');
        await assert.rejects(() => execOf(() => { throw new Error('auth down'); }), /page-auth-required/, 'a throwing auth refuses');
        await assert.rejects(() => execOf(null), /page-auth-required/, 'no auth refuses writes');
        assert.deepStrictEqual(await execOf(async () => true), { ran: true }, 'resolved true approves');
        assert.deepStrictEqual(await execOf(() => true), { ran: true }, 'sync true approves');
    }

    // Registration the browser rejects is not success: provideContext rejection and registerTool partial failure.
    {
        const rejecting = createBridge({ provideContext: async () => { throw new Error('browser said no'); } });
        assert.strictEqual(await rejecting.mount({ search: async () => [] }), false, 'a rejected provideContext reports failure');
        assert.deepStrictEqual(rejecting.tools(), [], 'nothing is listed after a rejected provideContext');

        const seen = [];
        const partial = createBridge({
            registerTool: async (tool) => {
                seen.push(tool.name);
                if (tool.name === 'bad_tool') throw new Error('duplicate or invalid');
            },
        });
        const ok = await partial.mountProxyTools([
            { name: 'good_tool', annotations: { readOnlyHint: true }, execute: async () => 1 },
            { name: 'bad_tool', annotations: { readOnlyHint: true }, execute: async () => 2 },
        ]);
        assert.strictEqual(ok, false, 'partial registration reports failure');
        assert.deepStrictEqual(seen, ['good_tool', 'bad_tool'], 'both registrations were attempted');
        assert.deepStrictEqual(partial.tools(), ['good_tool'], 'only the accepted tool is listed');
    }

    // Separate mounts merge: provideContext replaces, so the second publish carries the first pack too.
    // A remount of the same name replaces it; tools() follows the canonical set, never duplicates.
    {
        let lastProvided = null;
        const b = createBridge({ provideContext: (c) => { lastProvided = c.tools; } });
        assert.strictEqual(await b.mountSiteTools({ search: async () => [] }), true);
        assert.deepStrictEqual(lastProvided.map((t) => t.name), ['site.search']);
        assert.strictEqual(await b.mountProxyTools([{ name: 'extra', annotations: { readOnlyHint: true }, execute: async () => 1 }]), true);
        assert.deepStrictEqual(lastProvided.map((t) => t.name).sort(), ['extra', 'site.search'], 'the second publish still carries the site pack');
        assert.deepStrictEqual(b.tools().sort(), ['extra', 'site.search']);
        assert.strictEqual(await b.mountProxyTools([{ name: 'extra', annotations: { readOnlyHint: true }, execute: async () => 2 }]), true);
        assert.deepStrictEqual(b.tools().sort(), ['extra', 'site.search'], 'a remount replaces, never duplicates');
        assert.strictEqual(lastProvided.filter((t) => t.name === 'extra').length, 1);
        assert.strictEqual(await lastProvided.find((t) => t.name === 'extra').execute({}), 2, 'the remounted tool is the live one');
    }

    // site.markdown enforces its host boundary: relative and same-host absolute pass, cross-host refuses.
    {
        let providedTools = null;
        const b = createBridge({ provideContext: (c) => { providedTools = c.tools; } }, { origin: 'https://example.com' });
        assert.strictEqual(await b.mountSiteTools({ markdown: async (u) => `md:${u}` }), true);
        const md = providedTools[0];
        assert.strictEqual(await md.execute({ url: '/about' }), 'md:/about', 'a relative URL passes');
        assert.strictEqual(await md.execute({ url: 'https://example.com/about' }), 'md:https://example.com/about', 'a same-host absolute URL passes');
        await assert.rejects(() => md.execute({ url: 'https://evil.example/about' }), /only serves URLs on this host/, 'a cross-host URL refuses');
        await assert.rejects(() => md.execute({ url: '//evil.example/about' }), /only serves URLs on this host/, 'a protocol-relative cross-host URL refuses');
        await assert.rejects(() => md.execute({ url: '' }), /only serves URLs on this host/, 'an empty URL refuses');
    }

    // readOnlyHint must be literal true: a truthy string still goes through the write gate.
    {
        let providedTools = null;
        const b = createBridge({ provideContext: (c) => { providedTools = c.tools; } }, { auth: () => false });
        assert.strictEqual(await b.mountProxyTools([
            { name: 'loose', annotations: { readOnlyHint: 'yes' }, execute: async () => ({ ran: true }) },
        ]), true);
        await assert.rejects(() => providedTools[0].execute({}), /page-auth-required/, 'a truthy readOnlyHint does not skip the gate');
    }

    // Overlapping mounts serialize: both packs survive, in call order, whatever the browser's timing.
    {
        const providedSets = [];
        let releaseFirst = null;
        let first = true;
        const ctx = {
            provideContext: (c) => {
                providedSets.push(c.tools.map((t) => t.name));
                if (first) { first = false; return new Promise((resolve) => { releaseFirst = resolve; }); }
                return Promise.resolve();
            },
        };
        const b = createBridge(ctx);
        const p1 = b.mountSiteTools({ search: async () => [] });
        const p2 = b.mountProxyTools([{ name: 'extra', annotations: { readOnlyHint: true }, execute: async () => 1 }]);
        await new Promise((ok) => setTimeout(ok, 20));
        assert.strictEqual(providedSets.length, 1, 'the second publish waits for the first');
        releaseFirst();
        assert.deepStrictEqual(await Promise.all([p1, p2]), [true, true], 'both overlapping mounts succeed');
        assert.deepStrictEqual(providedSets[1].sort(), ['extra', 'site.search'], 'the second publish carries both packs');
        assert.deepStrictEqual(b.tools().sort(), ['extra', 'site.search'], 'no pack was dropped by the overlap');
    }

    // Additive API remount: the named handler is replaced (unregister first), never left stale.
    {
        const live = new Map();
        const ctx = {
            registerTool: async (tool) => {
                if (live.has(tool.name)) throw new Error('duplicate tool name');
                live.set(tool.name, tool);
            },
            unregisterTool: async (name) => { live.delete(name); },
        };
        const b = createBridge(ctx);
        assert.strictEqual(await b.mountProxyTools([{ name: 'swap', annotations: { readOnlyHint: true }, execute: async () => 'old' }]), true);
        assert.strictEqual(await b.mountProxyTools([{ name: 'swap', annotations: { readOnlyHint: true }, execute: async () => 'new' }]), true, 'a remount through the additive API succeeds by replacing');
        assert.strictEqual(await live.get('swap').execute({}), 'new', 'the new handler is the active one');
        assert.deepStrictEqual(b.tools(), ['swap'], 'the name is listed once');
    }

    // Exercise the exported page entry point, not just repeated calls on a retained bridge.
    // The fixture's browser registry is independent of tools(), so false success is observable.
    const page = { document: {}, URL, AbortController };
    require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../ov-webmcp'), 'utf8'), page);
    const publicMount = page.OpenVibeWebMCP.mount;
    const proxy = (name, value) => ({ name, execute: async () => value });
    for (const mode of ['replace', 'unregister', 'signal']) {
        const live = new Map();
        let started, release;
        const entered = new Promise(resolve => { started = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        let calls = 0;
        const enter = async () => {
            if (++calls === 1) { started(); await gate; }
        };
        const ctx = mode === 'replace' ? {
            async provideContext({ tools }) {
                await enter();
                if (tools.some(t => t.name === 'bad')) throw Error('not accepted');
                live.clear();
                for (const t of tools) live.set(t.name, t);
            },
        } : {
            async registerTool(t, options) {
                await enter();
                if (t.name === 'bad' || live.has(t.name)) throw Error('not accepted');
                live.set(t.name, t);
                if (mode === 'signal' && options?.signal)
                    options.signal.addEventListener('abort', () => live.delete(t.name), { once: true });
            },
            ...(mode === 'unregister' && { unregisterTool(name) { live.delete(name); } }),
        };
        page.document.modelContext = ctx;
        // Overlap and sequential callers must agree on one published pack set.
        const a = publicMount({ search: () => 'found' });
        await entered;
        const b = publicMount({ auth: () => true, proxyTools: [proxy('swap', 'first')] });
        await Promise.resolve();
        assert.equal(calls, 1, mode + ': publication is serialized');
        release();
        assert.deepEqual(await Promise.all([a, b]), [true, true]);
        assert.equal(await live.get('site.search').execute({}), 'found');
        assert.equal(await live.get('swap').execute({}), 'first');

        // Last name wins within a pack and across mounts; auth and origin belong to each mount.
        assert.equal(await publicMount({ markdown: url => url, origin: 'https://site.example',
            auth: () => false, proxyTools: [proxy('swap', 'second'), proxy('swap', 'last')] }), true);
        await assert.rejects(live.get('swap').execute({}), /page-auth-required/);
        assert.equal(await live.get('site.markdown').execute({ url: 'https://site.example/help' }), 'https://site.example/help');
        await assert.rejects(live.get('site.markdown').execute({ url: 'https://other.example/help' }), /this host/);
        assert.equal(await publicMount({ auth: () => true, proxyTools: [proxy('swap', 'third'), proxy('swap', 'fourth')] }), true);
        assert.equal(await live.get('swap').execute({}), 'fourth');
        assert.deepEqual([...live.keys()].sort(), ['site.markdown', 'site.search', 'swap']);

        // A rejecting whole-set API keeps the last successful publication; additive APIs retain
        // accepted siblings. A later good mount must start from what the browser actually kept.
        assert.equal(await publicMount({ auth: () => true, proxyTools: [proxy('bad', 1), proxy('good', 2)] }), false);
        assert.equal(live.has('bad'), false);
        assert.equal(live.has('good'), mode !== 'replace');
        assert.equal(await publicMount({ auth: () => true, proxyTools: [proxy('later', 3)] }), true);
        assert.equal(await live.get('swap').execute({}), 'fourth');
        assert.equal(await live.get('later').execute({}), 3);
        assert.equal(live.has('good'), mode !== 'replace');
    }

    console.log('ov-webmcp: unsupported browsers untouched, site reads register, writes need page auth (refused caller verified)');
    console.log('all passed');
})().catch((err) => { console.error(err); process.exit(1); });
