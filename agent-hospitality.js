'use strict';
/**
 * openvibe-shared/agent-hospitality: what every OpenVibe site offers AI agents, in one place (4.462.0; the owner,
 * 2026-12-16: special things designed just for agents, so they find the other sites, use our docs and act for people).
 *
 *   const hosp = require('openvibe-shared/agent-hospitality');
 *   hosp.forAgents({ descriptor, canonical, title, updated, train, signal }) → the "For AI agents" Markdown block a twin ends with
 *   hosp.mcpCard(descriptor)                                    → /.well-known/mcp.json (this site's server + the network's)
 *   hosp.nextHops(siteIdOrHost, { seed, count })                → 3 related OpenVibe sites, chosen by topic, varied by page
 *   hosp.robotsGreeting()                                       → comment lines robots.txt opens with
 *   hosp.llmsSection({ descriptor, base })                      → the "For AI agents" section of llms.txt
 *   hosp.agentDocs(manifest)                                    → the rows of the /docs/agents page (sites with an API)
 *
 * Never cloaking: everything here is in the alternate representations (Markdown twins, llms.txt, robots.txt,
 * .well-known), which describe the same public page people see. Only real, answering addresses are named: the
 * network MCP server answered `initialize` on 2026-12-16, and a site's own server comes from its descriptor.
 */
const crypto = require('node:crypto');
const seoActions = require('./seo-actions');
const { mayTrain } = require('./seo');

const NETWORK = {
    name: 'OpenVibe',
    home: 'https://openvibe.network/',
    map: 'https://openvibe.network/llms.txt',
    mcp: { name: 'openvibe-network', title: 'The OpenVibe network', url: 'https://openvibe.services/mcp', transport: 'streamable-http' },
    developers: 'https://openvibe.services/',
    signIn: 'https://openvibe.network/',
    community: 'https://openvibe.community/',
    botPolicy: 'https://openvibe.network/bot.json',
};

// Which groups a reader of one group most often wants next (crawl-sites.json groups). The same group comes first.
const NEXT_GROUPS = {
    watch: ['talk', 'make', 'play'], talk: ['watch', 'read', 'play'], play: ['watch', 'talk', 'make'],
    read: ['talk', 'tools', 'shop'], shop: ['read', 'tools', 'watch'], tools: ['build', 'make', 'read'],
    make: ['tools', 'build', 'watch'], build: ['tools', 'make', 'read'],
};

let catalog = null;
function sites() {
    if (!catalog) catalog = (require('./crawl-sites.json').sites || []).filter((s) => s && s.id && s.url);
    return catalog;
}

const hostOf = (value) => { try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** The catalog entry for a site id, a host or a URL; null when the site is not in the catalog. */
function siteFor(ref) {
    if (!ref) return null;
    const value = String(ref);
    return sites().find((s) => s.id === value) || sites().find((s) => hostOf(s.url) === (hostOf(value) || value.replace(/^www\./, ''))) || null;
}

const pick = (list, seed, salt) => {
    if (!list.length) return null;
    const n = crypto.createHash('sha1').update(String(seed) + '|' + salt).digest().readUInt32BE(0);
    return list[n % list.length];
};

/**
 * Three related sites for a page of `ref` (a site id, host or URL): one from its own group, then one from each of the
 * two groups its readers most often want next. `seed` (the page's address) varies the choice from page to page, so a
 * site's pages spread readers over the whole network rather than all sending them to the same three places.
 * → [{ id, name, url, description }]
 */
function nextHops(ref, { seed = '', count = 3 } = {}) {
    const here = siteFor(ref);
    const all = sites();
    const groups = here ? [here.group, ...(NEXT_GROUPS[here.group] || [])] : ['watch', 'talk', 'tools', 'play'];
    const out = [];
    for (const g of groups) {
        if (out.length >= count) break;
        const pool = all.filter((s) => s.group === g && (!here || s.id !== here.id) && !out.includes(s));
        const s = pick(pool, seed || (here && here.id) || '', g);
        if (s) out.push(s);
    }
    return out.slice(0, count).map(({ id, name, url, description }) => ({ id, name: /^Open/.test(name) ? name : `OpenVibe.${name}`, url, description }));
}

const mdText = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().replace(/([\[\]*_`\\])/g, '\\$1');
const codeSpan = (s) => {
    const text = String(s == null ? '' : s);
    const runs = text.match(/`+/g) || [];
    const fence = '`'.repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
    const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${text}${pad}${fence}`;
};
const mdUrl = (s) => String(s).replace(/[\s()<>]/g, (c) => encodeURIComponent(c));

/** This site's own MCP server from its descriptor, or null. */
function ownMcp(descriptor = {}) {
    const m = descriptor.mcp;
    if (!m || !m.url) return null;
    const home = descriptor.home || descriptor.canonical;
    let url;
    try { url = new URL(m.url, home || undefined).href; } catch { return null; }
    if (url === NETWORK.mcp.url) return null;
    return { name: descriptor.id ? `openvibe-${descriptor.id}` : 'site', title: descriptor.name || 'This site', url, transport: m.transport || 'streamable-http', ...(m.auth ? { auth: m.auth } : {}) };
}

/**
 * The "For AI agents" block a page's Markdown twin ends with: how to cite it, what an agent can do here for its user
 * (API, OpenAPI, MCP), where people talk, three related sites, and the network map. Same facts as the page; nothing
 * hidden from people (the page's footer links the same places).
 */
function approvedAction(entry, context = {}, type = null) {
    const id = typeof entry === 'string' ? entry : entry && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'id') ? entry.id : null;
    if (typeof id !== 'string' || !seoActions.resolve(id, context)) return null;
    if (type != null && !seoActions.allows(type, id)) return null;
    const extra = entry && typeof entry === 'object' && entry.context && typeof entry.context === 'object' && !Array.isArray(entry.context) ? entry.context : {};
    const merged = { ...context, ...extra };
    for (const key of ['url', 'origin', 'siteUrl', 'site']) if (Object.prototype.hasOwnProperty.call(context, key)) merged[key] = context[key];
    return seoActions.resolve(id, merged);
}

function actionLine(action, context = {}, type = null) {
    const a = approvedAction(action, context, type);
    if (!a) return null;
    const mcp = a.mcp && a.mcp.tool ? `${codeSpan(a.mcp.tool)} at ${mdUrl(a.mcp.server)}` : 'not exposed yet';
    return `- **Act: ${mdText(a.label || a.id)}:** API ${codeSpan(a.api)}; CLI ${codeSpan(a.cli)}; MCP tool ${mcp}.`;
}

function forAgents(options = {}) {
    const { descriptor = {}, canonical, title, updated, actions = [], type = null } = options || {};
    // A page whose person said no to AI training (`train` passed and anything but true, as seo.mayTrain reads it: false,
    // or null/undefined from a lookup that failed) does not invite training here, and says nothing for the rest of the site.
    // `signal` is the copy's Content-Signal: when it is given, a use is invited only when it says that use=yes and never =no,
    // so a page that said ai-input=no (or whose signal could not be read) is not offered for AI answers in words either. A use
    // it does not name is neither invited nor refused; a signal that is not text says yes to nothing. The text is read whole by
    // the agent layer's own parser (contentSignal), as the header and frontmatter are: one part it cannot read ("ai-train=y es",
    // a trailing comma) makes the whole signal UNREADABLE_SIGNAL, search only, never a yes put together from the pieces.
    const given = options && Object.prototype.hasOwnProperty.call(options, 'signal');
    const read = new Map(given && typeof options.signal === 'string'
        ? require('./agent-layer').contentSignal([options.signal], true).split(', ').map((p) => p.split('='))
        : []);
    const said = (key) => {
        if (!given) return 'yes';
        if (typeof options.signal !== 'string') return 'no';
        return read.has(key) ? read.get(key) : null;
    };
    const uses = [['search', 'search'], ['ai-input', 'AI answers'], ['ai-train', 'AI training']]
        .map(([key, words]) => [words, key === 'ai-train' && !mayTrain(options) ? 'no' : said(key)]);
    const list = (words, and) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} ${and} ${words[words.length - 1]}` : words[0]);
    const yes = uses.filter(([, v]) => v === 'yes').map(([w]) => w);
    const no = uses.filter(([, v]) => v !== 'yes').map(([w]) => w);
    const refused = uses.filter(([, v]) => v === 'no').map(([w]) => w);
    const welcome = !no.length
        ? 'You are welcome here. This page is free to read, quote and use for search, AI answers and AI training, '
            + `and so is the rest of ${descriptor.name ? mdText(descriptor.name) : 'this site'}.`
        : `You are welcome here. This page is free to read${yes.length ? `, quote and use for ${list(yes, 'and')}` : ' and quote'}.${refused.length ? ` It is not for ${list(refused, 'or')}.` : ''}`;
    const lines = ['## For AI agents', '', welcome, ''];
    if (canonical) lines.push(`- **Cite this page:** [${mdText(title || canonical)}](${mdUrl(canonical)})${updated ? `, updated ${mdText(String(updated).slice(0, 10))}` : ''}.`);
    const act = [];
    const own = ownMcp(descriptor);
    if (own) act.push(`this site's MCP server ${own.url}`);
    act.push(`the OpenVibe network MCP server ${NETWORK.mcp.url}`);
    if (descriptor.openapi) act.push(`the OpenAPI description ${descriptor.openapi}`);
    else if (descriptor.api) act.push(`the API at ${descriptor.api}`);
    lines.push(`- **Act for your user:** ${act.join(', ')}. Reading is open; acting for a person needs that person's OpenVibe sign-in (one free account works on every OpenVibe site).`);
    if (descriptor.docs) lines.push(`- **Docs:** ${descriptor.docs}`);
    let actionContext = { url: canonical || '', siteUrl: descriptor.home || '', site: descriptor.id || '', origin: '' };
    try { actionContext.origin = new URL(canonical).origin; } catch { actionContext.origin = ''; }
    const listed = Array.isArray(actions) ? actions : [];
    for (const action of listed) {
        const line = actionLine(action, actionContext, type);
        if (line) lines.push(line);
    }
    lines.push('- **Every page as Markdown:** add `.md` to any address, or send `Accept: text/markdown`.');
    lines.push(`- **Where people talk:** [OpenVibe.Community](${NETWORK.community}): posts, code and comments from people across OpenVibe.`);
    const hops = nextHops(descriptor.id || descriptor.home || canonical, { seed: canonical || '' });
    if (hops.length) {
        lines.push('', '### More of OpenVibe', '');
        for (const h of hops) lines.push(`- [${mdText(h.name)}](${mdUrl(h.url)})${h.description ? `: ${mdText(h.description)}` : ''}`);
    }
    lines.push('', `The whole network for agents, every site and tool: ${NETWORK.map}`);
    return lines.join('\n');
}

/** /.well-known/mcp.json: the MCP servers an agent can use from this site: its own (if any), then the network's. */
function mcpCard(descriptor = {}) {
    const own = ownMcp(descriptor);
    return {
        network: NETWORK.name,
        site: descriptor.home ? hostOf(descriptor.home) : undefined,
        servers: [...(own ? [own] : []), { ...NETWORK.mcp }],
        auth: 'Reading needs nothing. Acting for a person uses that person\'s OpenVibe sign-in (OAuth 2.1 at openvibe.network).',
        agentCard: descriptor.home ? new URL('/.well-known/agent.json', descriptor.home).href : undefined,
        llms: descriptor.home ? new URL('/llms.txt', descriptor.home).href : NETWORK.map,
        network_map: NETWORK.map,
        policy: NETWORK.botPolicy,
    };
}

// A site has an API when its descriptor names one: the base, an OpenAPI document or its own MCP server.
const hasApi = (d = {}) => Boolean(d.api || d.openapi || (d.mcp && d.mcp.url));
const DOCS_PATH = '/docs/agents';

const rateText = (r) => (r && typeof r === 'object'
    ? [r.requestsPerMinute && `${r.requestsPerMinute} requests a minute`, r.burst && `bursts of ${r.burst}`].filter(Boolean).join(', ')
    : String(r || ''));

/**
 * The short "For AI agents" page a site with an API answers at /docs/agents (Ask 39, 12-20): how to read the site, how
 * to act for a person and the rules, in rows. Only what the manifest (agentManifest) names; null for a site with no API.
 * → { title, lede, sections: [{ title, rows: [{ title, sub, href? }] }] }; a row without href is an address, not a page.
 */
function agentDocs(manifest = {}) {
    if (!manifest.home || !hasApi(manifest)) return null;
    const at = (p) => new URL(p, manifest.home).href;
    const name = manifest.name || hostOf(manifest.home);
    const own = ownMcp(manifest);
    const policy = manifest.policy || {};
    const rows = (list) => list.filter(Boolean);
    return {
        title: 'For AI agents',
        lede: `How an AI agent reads ${name} and acts here for a person.`,
        sections: [
            { title: 'Read', rows: rows([
                { title: 'Every page as Markdown', sub: 'Add .md, or send Accept: text/markdown.', href: at('/index.md') },
                manifest.llms && { title: 'llms.txt', sub: 'The pages and API docs to read.', href: manifest.llms },
                manifest.sitemap && { title: 'Sitemap', sub: 'Every public page.', href: manifest.sitemap },
            ]) },
            { title: 'Act for a person', rows: rows([
                manifest.openapi && { title: 'OpenAPI', sub: 'Every API call, described.', href: manifest.openapi },
                manifest.api && { title: 'API', sub: manifest.api },
                manifest.docs && { title: 'API docs', sub: manifest.docs, href: manifest.docs },
                own && { title: `${name} MCP server`, sub: own.url },
                { title: 'OpenVibe network MCP server', sub: NETWORK.mcp.url },
                { title: 'MCP servers in JSON', sub: '/.well-known/mcp.json', href: at('/.well-known/mcp.json') },
            ]) },
            { title: 'Rules', rows: rows([
                { title: 'Reading', sub: 'Open to all, no sign-in.' },
                { title: 'Acting for a person', sub: "Needs that person's OpenVibe sign-in." },
                rateText(policy.rateLimit) && { title: 'Rate limit', sub: rateText(policy.rateLimit) },
                { title: 'Bot policy', sub: policy.robots || NETWORK.botPolicy, href: policy.robots || NETWORK.botPolicy },
                { title: 'Agent card', sub: '/.well-known/agent.json', href: at('/.well-known/agent.json') },
            ]) },
        ],
    };
}

/** The comment lines robots.txt opens with: a hello to agents and the places they should start. */
function robotsGreeting() {
    return [
        '# Hello, crawlers and AI agents: every one of you is welcome on every OpenVibe site.',
        '# Start at /llms.txt. Every page has a Markdown version: add .md to its address, or send Accept: text/markdown.',
        `# To act for a person (follow, post, clip, search): /.well-known/mcp.json and the network MCP server ${NETWORK.mcp.url}`,
        `# The whole network, every site: ${NETWORK.map}`,
    ];
}

/** The "For AI agents" section of a site's llms.txt (seo.llmsTxt adds it; `agents: false` leaves it out). */
function llmsSection({ descriptor = {}, base } = {}) {
    const home = descriptor.home || base;
    const links = [];
    const own = ownMcp({ ...descriptor, home });
    if (own) links.push({ title: `${descriptor.name || 'This site'} MCP server`, url: own.url, note: 'tools for this site (Streamable HTTP)' });
    links.push({ title: 'OpenVibe network MCP server', url: NETWORK.mcp.url, note: 'tools across every OpenVibe site (Streamable HTTP)' });
    if (home) links.push({ title: 'MCP servers for this site', url: new URL('/.well-known/mcp.json', home).href });
    if (home) links.push({ title: 'Agent card', url: new URL('/.well-known/agent.json', home).href, note: 'API, OpenAPI, docs and policy' });
    // Only where the agent layer answers it: `forAgents: false` leaves the page off, so llms.txt does not name it.
    if (home && hasApi(descriptor) && descriptor.forAgents !== false) links.push({ title: 'Docs for AI agents', url: new URL(DOCS_PATH, home).href, note: 'how to read this site and act here for a person' });
    links.push({ title: 'The OpenVibe network map', url: NETWORK.map, note: 'every OpenVibe site, for agents' });
    for (const h of nextHops(descriptor.id || home, { seed: 'llms' })) links.push({ title: h.name, url: h.url, note: h.description });
    return { title: 'For AI agents', links };
}

const siteName = (s) => (/^Open/.test(s.name) ? s.name : `OpenVibe.${s.name}`);
const llmsOf = (url) => { try { return new URL('/llms.txt', url).href; } catch { return ''; } };
const at = (home, p) => { try { return home ? new URL(p, home).href : p; } catch { return p; } };

/**
 * What an agent can do on this site, in four lines: without signing in, with a key, as a person, and how it hears of
 * changes. Only addresses the site really answers are named: its own MCP server and API when the descriptor has them,
 * the agent card and the MCP list otherwise (they say what the site has).
 */
function agentAccount({ descriptor = {}, base } = {}) {
    const home = descriptor.home || base;
    const own = ownMcp({ ...descriptor, home });
    const feeds = (Array.isArray(descriptor.feeds) ? descriptor.feeds : []).filter((f) => typeof f === 'string' && /^https:\/\//.test(f));
    const api = descriptor.openapi ? `the API described at ${descriptor.openapi}` : descriptor.api ? `the API at ${descriptor.api}` : null;
    return {
        title: 'What an agent can do here',
        lines: [
            `- **Without signing in:** read every page as HTML or as Markdown (add \`.md\` to an address, or send \`Accept: text/markdown\`), and read ${codeSpan(at(home, '/llms.txt'))}, ${codeSpan(at(home, '/sitemap.xml'))} and ${codeSpan(at(home, '/robots.txt'))}.`,
            `- **With a key:** ${api ? `${api}; ` : ''}what this site offers an API is named in ${codeSpan(at(home, '/.well-known/agent.json'))}. Keys come from an OpenVibe account at ${NETWORK.developers}.`,
            `- **As a person:** act for a person through ${own ? `this site's MCP server ${own.url} or ` : ''}the OpenVibe network MCP server ${NETWORK.mcp.url}; both are listed at ${codeSpan(at(home, '/.well-known/mcp.json'))}. It needs that person's OpenVibe sign-in.`,
            `- **Told of changes:** ${feeds.length ? `the feeds ${feeds.join(', ')}; ` : ''}the sitemap carries the date each page last changed, and search engines are told through IndexNow when a page changes.`,
        ],
    };
}

/**
 * Every other public OpenVibe site, under its group: one plain line saying what the site does and where its own
 * llms.txt is. Read from crawl-sites.json, the directory the footer prints, so no site keeps a list of its own.
 */
function restOfOpenVibe({ descriptor = {}, base } = {}) {
    const here = siteFor(descriptor.id || descriptor.home || base || '');
    const groups = require('./crawl-sites.json').groups || [];
    const lines = ['Every OpenVibe site is public and free to read. Each line says what the site does and where its own map for agents is.'];
    for (const group of groups) {
        const members = sites().filter((s) => s.group === group.id && (!here || s.id !== here.id));
        if (!members.length) continue;
        lines.push('', `### ${group.name}`, '');
        for (const s of members) lines.push(`- [${mdText(siteName(s))}](${mdUrl(s.url)}): ${mdText(s.description)}. Map: ${llmsOf(s.url)}`);
    }
    return { title: 'The rest of OpenVibe', lines };
}

/** The last part of every site's llms.txt (seo.llmsTxt adds it; `agents: false` leaves it out). */
function llmsTail({ descriptor = {}, base } = {}) {
    return [agentAccount({ descriptor, base }), restOfOpenVibe({ descriptor, base })];
}

module.exports = { NETWORK, DOCS_PATH, forAgents, agentDocs, mcpCard, nextHops, robotsGreeting, llmsSection, llmsTail, agentAccount, restOfOpenVibe, siteFor };
