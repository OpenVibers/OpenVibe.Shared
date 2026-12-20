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

    console.log('ov-webmcp: unsupported browsers untouched, site reads register, writes need page auth (refused caller verified)');
    console.log('all passed');
})().catch((err) => { console.error(err); process.exit(1); });
