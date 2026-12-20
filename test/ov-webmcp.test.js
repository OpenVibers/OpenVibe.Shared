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
    const mounted = bridge.mount({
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
    b2.mountProxyTools([{ name: 'delete_thing', annotations: {}, execute: async () => { executed = true; return {}; } }]);
    const del = captured.tools[0];
    await assert.rejects(() => del.execute({}), /page-auth-required/, 'a write tool is refused for a signed-out page');
    assert.strictEqual(executed, false, 'the refused write tool never executed');
    signedIn = true;
    assert.deepStrictEqual(await del.execute({}), {}, 'the same write tool runs once the page is signed in');
    assert.strictEqual(executed, true);

    console.log('ov-webmcp: unsupported browsers untouched, site reads register, writes need page auth (refused caller verified)');
    console.log('all passed');
})().catch((err) => { console.error(err); process.exit(1); });
