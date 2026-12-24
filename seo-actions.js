'use strict';
/**
 * openvibe-shared/seo-actions: the action registry behind seo-types and agent-hospitality.
 *
 * A page names actions as ids (`actions: ['watch', 'chat', 'follow']`); describe() and forAgents() look each id up
 * here and render the same API call, CLI line and MCP tool everywhere. Registry definitions use structured URL,
 * path, query, JSON-body and argv fields. Caller values are validated/encoded before they enter a URL or shell
 * argument; canonical page URL/origin context cannot be overridden by action context. Unknown ids, unknown page types
 * and actions a page type does not offer are problems or omitted.
 */
const NETWORK_MCP = 'https://openvibe.services/mcp';
const MEDIA_MCP = 'https://openvibe.media/mcp/broadcasts';
const OBJECT_ID = /^med_01[0-9A-HJKMNP-TV-Z]{24}$/;
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const PROTECTED = ['url', 'origin', 'siteUrl', 'site'];
const brace = (key) => `{${key}}`;

const ACTIONS = Object.freeze({
    search: {
        id: 'search', label: 'Search',
        api: { method: 'GET', base: 'https://openvibe.services/api/v1/search', query: { q: { param: 'query', kind: 'query' } } },
        cli: { cmd: ['npx', 'openvibe', 'search', { param: 'query', kind: 'query', quote: 'double' }] },
        mcp: { server: NETWORK_MCP, tool: 'search' },
    },
    watch: {
        id: 'watch', label: 'Watch',
        api: { method: 'GET', target: { param: 'url', kind: 'url' }, note: 'Accept: text/markdown' },
        cli: { cmd: ['npx', 'openvibe', 'open', { param: 'url', kind: 'url', quote: 'double' }] },
        mcp: null,
    },
    chat: {
        id: 'chat', label: 'Chat',
        api: { method: 'GET', target: { param: 'url', kind: 'url' }, note: 'Accept: text/markdown' },
        cli: { cmd: ['npx', 'openvibe', 'open', { param: 'url', kind: 'url', quote: 'double' }] },
        mcp: null,
    },
    follow: {
        id: 'follow', label: 'Follow',
        api: { method: 'POST', base: 'https://openvibe.live/api/streams/channel', path: [{ param: 'username', kind: 'segment' }, 'follow'], note: 'Authorization: Bearer <person token>' },
        cli: { cmd: ['npx', 'openvibe', 'follow', { param: 'username', kind: 'segment' }] },
        mcp: null,
    },
    clip: {
        id: 'clip', label: 'Clip',
        api: { method: 'POST', base: 'https://openvibe.media/v1/clips', headers: { 'Idempotency-Key': { param: 'idempotency_key', kind: 'header' } }, body: { object_id: { param: 'object_id', kind: 'object_id' }, from_ms: { param: 'from_ms', kind: 'integer' }, to_ms: { param: 'to_ms', kind: 'integer' } } },
        cli: { cmd: ['npx', 'openvibe', 'clip', '--object', { param: 'object_id', kind: 'object_id' }, '--from', { param: 'from_ms', kind: 'integer' }, '--to', { param: 'to_ms', kind: 'integer' }, '--idempotency-key', { param: 'idempotency_key', kind: 'header' }] },
        mcp: { server: MEDIA_MCP, tool: 'media.timeline.clip' },
    },
    try: {
        id: 'try', label: 'Try',
        api: { method: 'POST', origin: true, path: ['api', 'v1', 'tools', { param: 'tool', kind: 'segment' }, 'run'] },
        cli: { cmd: ['npx', 'openvibe', 'tool', 'run', { param: 'tool', kind: 'segment' }] },
        mcp: null,
    },
    reply: {
        id: 'reply', label: 'Reply',
        api: { method: 'POST', origin: true, path: ['api', 'v1', 'threads', { param: 'thread', kind: 'segment' }, 'comments'] },
        cli: { cmd: ['npx', 'openvibe', 'reply', { param: 'url', kind: 'url', quote: 'double' }] },
        mcp: null,
    },
    post: {
        id: 'post', label: 'Post',
        api: { method: 'POST', base: 'https://openvibe.community/api/v1/spaces', path: [{ param: 'space', kind: 'segment' }, 'threads'] },
        cli: { cmd: ['npx', 'openvibe', 'post', '--space', { param: 'space', kind: 'segment' }] },
        mcp: null,
    },
});

const TYPE_ACTIONS = Object.freeze({
    home: ['search'], listing: ['search'], item: ['search'],
    live: ['watch', 'chat', 'follow'], video: ['watch', 'clip', 'follow'], clip: ['watch', 'clip'],
    profile: ['follow'], thread: ['reply', 'follow'], question: ['reply'], tool: ['try'],
    article: [], doc: [], product: [], game: [], event: [], dataset: [],
});
for (const list of Object.values(TYPE_ACTIONS)) Object.freeze(list);

function provided(context, key) {
    if (!hasOwn(context, key) || context[key] == null) return null;
    const value = String(context[key]);
    return value.trim() === '' ? null : value;
}

// A person's own page names them: fill {username} from supported canonical person routes
// (https://openvibe.live/@handle and https://openvibe.network/@handle) and valid OpenVibe handles.
// Explicit page or action context values always win; any other host, path or malformed handle leaves the template.
const PERSON_HOSTS = new Set(['openvibe.live', 'openvibe.network']);
const PERSON_HANDLE = /^[A-Za-z0-9_]{3,24}$/;
function personHandle(context) {
    const raw = provided(context, 'url');
    if (!raw) return null;
    let parsed;
    try { parsed = new URL(raw); } catch { return null; }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (!PERSON_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    const match = /^\/@([^/]+)\/?$/.exec(parsed.pathname);
    if (!match) return null;
    let handle;
    try { handle = decodeURIComponent(match[1]); } catch { return null; }
    return PERSON_HANDLE.test(handle) ? handle : null;
}
function httpUrl(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return null;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        if (!parsed.hostname) return null;
        return parsed.href;
    } catch { return null; }
}
function canonicalUrl(context) {
    const raw = provided(context, 'url');
    const url = raw ? httpUrl(raw) : null;
    return url ? { missing: false, text: url } : { missing: true, text: brace('url') };
}
function canonicalOrigin(context) {
    const raw = provided(context, 'url');
    const fromUrl = raw ? httpUrl(raw) : null;
    if (fromUrl) return { missing: false, text: new URL(fromUrl).origin };
    const fallback = provided(context, 'origin');
    const originUrl = fallback ? httpUrl(fallback) : null;
    if (originUrl) return { missing: false, text: new URL(originUrl).origin };
    return { missing: true, text: brace('origin') };
}
function valueFor(spec, context, forCli) {
    const key = spec.param;
    const raw = provided(context, key);
    if (raw === null) return { missing: true, text: brace(key) };
    if (spec.kind === 'url') return canonicalUrl(context);
    if (spec.kind === 'origin') return canonicalOrigin(context);
    if (spec.kind === 'query') return { missing: false, text: forCli ? raw : encodeURIComponent(raw) };
    if (spec.kind === 'segment') return { missing: false, text: forCli ? raw : encodeURIComponent(raw) };
    if (spec.kind === 'object_id') return OBJECT_ID.test(raw) ? { missing: false, text: raw } : { missing: true, text: brace(key) };
    if (spec.kind === 'integer') {
        const number = Number(raw);
        if (!Number.isSafeInteger(number) || String(number) !== raw.trim()) return { missing: true, text: brace(key) };
        return { missing: false, text: String(number) };
    }
    if (spec.kind === 'header') return /^[!-~]{8,200}$/.test(raw) ? { missing: false, text: raw } : { missing: true, text: brace(key) };
    return { missing: false, text: raw };
}
function renderApi(def, context) {
    const method = def.method;
    let base;
    let path = '';
    if (def.target) {
        const target = valueFor(def.target, context, false);
        base = target.text;
    } else if (def.origin) {
        base = canonicalOrigin(context).text;
        path = '/' + def.path.map((part) => typeof part === 'string' ? part : valueFor(part, context, false).text).join('/');
    } else {
        base = def.base;
        if (def.path) path = '/' + def.path.map((part) => typeof part === 'string' ? part : valueFor(part, context, false).text).join('/');
    }
    let query = '';
    if (def.query) {
        const parts = [];
        for (const [name, spec] of Object.entries(def.query)) {
            const value = valueFor(spec, context, false);
            parts.push(`${encodeURIComponent(name)}=${value.text}`);
        }
        if (parts.length) query = '?' + parts.join('&');
    }
    let suffix = '';
    if (def.headers) {
        for (const [name, spec] of Object.entries(def.headers)) suffix += ` (${name}: ${valueFor(spec, context, true).text})`;
    }
    if (def.body) {
        const body = {};
        for (const [name, spec] of Object.entries(def.body)) {
            const value = valueFor(spec, context, true);
            body[name] = spec.kind === 'integer' && !value.missing ? Number(value.text) : value.text;
        }
        suffix += ` (body: ${JSON.stringify(body)})`;
    }
    if (def.note) suffix += ` (${def.note})`;
    return `${method} ${base}${path}${query}${suffix}`;
}
function doubleQuote(value) {
    const clean = String(value).replace(/[\x00-\x1f\x7f]/g, ' ');
    return '"' + clean.replace(/(["\\$`])/g, '\\$1') + '"';
}
function shellArg(value, quote) {
    const text = String(value);
    if (quote === 'double') return doubleQuote(text);
    if (text !== '' && /^[A-Za-z0-9_@%+=:,./-]+$/.test(text)) return text;
    return doubleQuote(text);
}
function renderCli(def, context) {
    return def.cmd.map((token) => {
        if (typeof token === 'string') return token;
        const value = valueFor(token, context, true);
        if (value.missing) return value.text;
        return shellArg(value.text, token.quote);
    }).join(' ');
}
function mergeProtected(base, extra) {
    const out = { ...base, ...(extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {}) };
    for (const key of PROTECTED) if (hasOwn(base, key)) out[key] = base[key];
    return out;
}

/** Resolve one registered action id; null for unknown ids (including prototype keys). */
function resolve(id, context = {}) {
    if (typeof id !== 'string' || !hasOwn(ACTIONS, id)) return null;
    const action = ACTIONS[id];
    let ctx = context && typeof context === 'object' && !Array.isArray(context) ? context : {};
    if (provided(ctx, 'username') === null) {
        const handle = personHandle(ctx);
        if (handle) ctx = { ...ctx, username: handle };
    }
    const out = {
        id: action.id, label: action.label,
        api: renderApi(action.api, ctx),
        cli: renderCli(action.cli, ctx),
        mcp: action.mcp ? { ...action.mcp } : null,
    };
    Object.defineProperty(out, 'context', { value: ctx, enumerable: false });
    return out;
}

/** Whether a registered page type may offer a registered action id. */
function allows(type, id) {
    if (typeof type !== 'string' || typeof id !== 'string') return false;
    if (!hasOwn(TYPE_ACTIONS, type) || !hasOwn(ACTIONS, id)) return false;
    return TYPE_ACTIONS[type].includes(id);
}

/** Resolve a page's requested actions, returning { actions, problems }. */
function forPage(type, requested = [], context = {}) {
    if (typeof type !== 'string' || !hasOwn(TYPE_ACTIONS, type)) {
        return { actions: [], problems: [`unknown page type "${type}"`] };
    }
    const base = context && typeof context === 'object' && !Array.isArray(context) ? context : {};
    const actions = [];
    const problems = [];
    const seen = new Set();
    for (const entry of Array.isArray(requested) ? requested : []) {
        const id = typeof entry === 'string' ? entry : entry && typeof entry === 'object' && hasOwn(entry, 'id') ? entry.id : null;
        if (typeof id !== 'string' || !id) { problems.push('an action entry has no id'); continue; }
        if (!hasOwn(ACTIONS, id)) { problems.push(`unknown action "${id}"`); continue; }
        if (!allows(type, id)) { problems.push(`${type} cannot offer action "${id}"`); continue; }
        if (seen.has(id)) { problems.push(`duplicate action "${id}"`); continue; }
        seen.add(id);
        const entryContext = entry && typeof entry === 'object' && hasOwn(entry, 'context') && entry.context && typeof entry.context === 'object' && !Array.isArray(entry.context) ? entry.context : {};
        actions.push(resolve(id, mergeProtected(base, entryContext)));
    }
    return { actions, problems };
}

module.exports = { ACTIONS, TYPE_ACTIONS, NETWORK_MCP, MEDIA_MCP, resolve, allows, forPage };
