'use strict';
/**
 * WebMCP bridge (plan-agent-web-1220 item 09): estate tools for an in-browser agent, registered only
 * where the browser offers WebMCP (`document.modelContext` / `navigator.modelContext`). Without it
 * the bridge is a no-op and the page is identical — the human stays in control (item 09 test).
 *
 *   OpenVibeWebMCP.mount({
 *     search: (query) => fetch('/.well-known/search?q=' + encodeURIComponent(query)).then(r => r.json()),
 *     markdown: () => fetch('/some/page.md').then(r => r.text()),
 *     // dynamic MCP proxy tools, listed from the origin's MCP server:
 *     proxyTools: [{ name: 'create_post', description: '…', inputSchema, annotations: { readOnlyHint: false },
 *                    execute: (args) => fetch('/mcp', { method: 'POST', body: … }) }],
 *     auth: () => pageIsSignedIn(),   // write tools run only when the page itself is authenticated
 *   });
 *
 * Site tools are reads the site already serves publicly. Proxy tools honour their MCP annotations:
 * a tool that is not read-only is refused unless the page's own auth says the visitor is signed in —
 * WebMCP adds no privilege the page did not already have.
 */
(function (root) {
    const SITE_TOOLS = [
        {
            name: 'site.search',
            description: 'Search this site through its public search endpoint.',
            inputSchema: {
                type: 'object',
                properties: { query: { type: 'string', description: 'What to search for' } },
                required: ['query'],
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'site.markdown',
            description: 'Fetch the Markdown twin of a page on this site.',
            inputSchema: {
                type: 'object',
                properties: { url: { type: 'string', description: 'Site-relative or absolute URL on this host' } },
                required: ['url'],
            },
            annotations: { readOnlyHint: true },
        },
    ];

    // Publication belongs to the browser context; auth, origin and callbacks belong to each mount.
    const registries = new WeakMap();
    function createBridge(modelContext, { auth = null, origin = null } = {}) {
        const supported = !!(modelContext && (typeof modelContext.provideContext === 'function' || typeof modelContext.registerTool === 'function'));
        // The bridge's canonical tool set, by name. provideContext replaces the whole context, so every
        // publish re-provides the full set; registerTool adds one by one. Only tools the browser accepted
        // are in here — tools() never lists a registration the browser rejected or replaced away.
        let registry = supported && registries.get(modelContext);
        if (!registry) {
            registry = { byName: new Map(), controllers: new Map(), queue: Promise.resolve() };
            if (supported) registries.set(modelContext, registry);
        }
        const { byName, controllers } = registry;
        const hostOrigin = origin || (root && root.location && root.location.origin) || null;

        // Publishes are serialized: overlapping mounts must land in call order, each re-providing the
        // canonical set as of its own turn — never two in flight racing to replace the context.
        function publish(newTools) {
            if (!supported || !newTools.length) return Promise.resolve(false);
            const run = registry.queue.then(() => publishNow(newTools));
            registry.queue = run.then(() => {}, () => {});
            return run;
        }

        async function publishNow(newTools) {
            const updates = new Map(newTools.map(tool => [tool.name, tool])); // last definition wins
            const merged = new Map([...byName, ...updates]);
            if (typeof modelContext.provideContext === 'function') {
                try {
                    await modelContext.provideContext({ tools: [...merged.values()] });
                } catch {
                    return false;
                }
                byName.clear();
                for (const [name, tool] of merged) byName.set(name, tool);
                return true;
            }
            let allOk = true;
            for (const [name, tool] of updates) {
                try {
                    // Remove only registrations we own. Legacy browsers take a name; modern
                    // Chrome binds removal to the registering caller's signal.
                    const legacy = typeof modelContext.unregisterTool === 'function';
                    if (byName.has(name) && (legacy || controllers.has(name))) {
                        if (legacy) await modelContext.unregisterTool(name);
                        else controllers.get(name).abort();
                        byName.delete(name);
                        controllers.delete(name);
                    }
                    const controller = !legacy && typeof AbortController === 'function' ? new AbortController() : null;
                    if (controller) await modelContext.registerTool(tool, { signal: controller.signal });
                    else await modelContext.registerTool(tool);
                    if (controller) controllers.set(name, controller);
                    byName.set(name, tool);
                } catch {
                    allOk = false;
                }
            }
            return allOk;
        }

        /** The host boundary site.markdown promises: a relative URL, or an absolute one on this host. */
        function onThisHost(raw) {
            if (!raw || typeof raw !== 'string') return false;
            const base = hostOrigin || 'http://bridge.invalid';
            let url;
            try { url = new URL(String(raw || ''), base); } catch { return false; }
            return url.origin === new URL(base).origin;
        }

        function siteTools(site) {
            const tools = [];
            if (site && typeof site.search === 'function') {
                tools.push({ ...SITE_TOOLS[0], execute: async (input) => site.search(String((input && input.query) || '')) });
            }
            if (site && typeof site.markdown === 'function') {
                tools.push({
                    ...SITE_TOOLS[1],
                    execute: async (input) => {
                        const url = String((input && input.url) || '');
                        if (!onThisHost(url)) throw new Error('site.markdown only serves URLs on this host');
                        return site.markdown(url);
                    },
                });
            }
            return tools;
        }

        function mountSiteTools(site) {
            if (!supported) return false;
            return publish(siteTools(site));
        }

        function proxyToolsList(proxyTools) {
            return (proxyTools || []).filter((t) => t && typeof t.name === 'string' && typeof t.execute === 'function').map((t) => {
                const readOnly = !!(t.annotations && t.annotations.readOnlyHint === true);
                return {
                    name: t.name,
                    description: String(t.description || ''),
                    inputSchema: t.inputSchema || { type: 'object', properties: {} },
                    annotations: t.annotations || {},
                    execute: async (input) => {
                        if (!readOnly) {
                            // Approval is an explicit, resolved boolean true — a pending promise, a
                            // truthy string or a throwing auth check is not the page signing in.
                            let approved = false;
                            try { approved = auth ? (await auth()) === true : false; } catch { approved = false; }
                            if (!approved) throw new Error('page-auth-required: write tools run only for a signed-in page');
                        }
                        return t.execute(input || {});
                    },
                };
            });
        }

        function mountProxyTools(proxyTools) {
            if (!supported) return false;
            return publish(proxyToolsList(proxyTools));
        }

        return {
            supported,
            mountSiteTools,
            mountProxyTools,
            mount(opts) {
                // Site + proxy tools go out together; separate mountSiteTools/mountProxyTools calls
                // merge into the same canonical set (publish re-provides the whole context).
                if (!supported) return false;
                const o = opts || {};
                return publish([...siteTools(o), ...proxyToolsList(o.proxyTools)]);
            },
            tools: () => [...byName.keys()],
        };
    }

    function detectContext() {
        if (typeof document !== 'undefined' && document.modelContext) return document.modelContext;
        if (typeof navigator !== 'undefined' && navigator.modelContext) return navigator.modelContext;
        if (root && root.modelContext) return root.modelContext;
        return null;
    }

    const api = {
        createBridge,
        detectContext,
        mount(opts) { return createBridge(detectContext(), opts || {}).mount(opts || {}); },
        version: 1,
    };
    root.OpenVibeWebMCP = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
