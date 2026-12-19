'use strict';
/**
 * openvibe-shared/seo-actions: the action registry behind seo-types and agent-hospitality.
 *
 * A page names actions as ids (`actions: ['watch', 'chat', 'follow']`); describe() and forAgents() look each id up
 * here and render the same API call, CLI line and MCP tool everywhere. Unknown ids and actions a page type does not
 * offer are problems (tests assert `describe(page).problems` is empty). Each action's commands are templates:
 * `{url}`, `{origin}`, `{query}`, `{username}`, `{object_id}`, `{from_ms}`, `{to_ms}`, `{space}`, `{tool}` come from the
 * page context and are left visibly braced when a caller has not supplied one.
 */
const NETWORK_MCP = 'https://openvibe.services/mcp';
const MEDIA_MCP = 'https://openvibe.media/mcp/broadcasts';

const ACTIONS = Object.freeze({
    search: {
        id: 'search', label: 'Search',
        api: 'GET https://openvibe.services/api/v1/search?q={query}',
        cli: 'npx openvibe search "{query}"',
        mcp: { server: NETWORK_MCP, tool: 'search' },
    },
    watch: {
        id: 'watch', label: 'Watch',
        api: 'GET {url} (Accept: text/markdown)',
        cli: 'npx openvibe open "{url}"',
        mcp: null,
    },
    chat: {
        id: 'chat', label: 'Chat',
        api: 'GET {url} (Accept: text/markdown)',
        cli: 'npx openvibe open "{url}"',
        mcp: null,
    },
    follow: {
        id: 'follow', label: 'Follow',
        api: 'POST https://openvibe.live/api/streams/channel/{username}/follow (Authorization: Bearer <person token>)',
        cli: 'npx openvibe follow {username}',
        mcp: null,
    },
    clip: {
        id: 'clip', label: 'Clip',
        api: 'POST https://openvibe.media/v1/clips (body: object_id {object_id}, from_ms {from_ms}, to_ms {to_ms})',
        cli: 'npx openvibe clip --object {object_id} --from {from_ms} --to {to_ms}',
        mcp: { server: MEDIA_MCP, tool: 'media.timeline.clip' },
    },
    try: {
        id: 'try', label: 'Try',
        api: 'POST {origin}/api/v1/tools/{tool}/run',
        cli: 'npx openvibe tool run {tool}',
        mcp: null,
    },
    reply: {
        id: 'reply', label: 'Reply',
        api: 'POST {origin}/api/v1/threads/{thread}/comments',
        cli: 'npx openvibe reply "{url}"',
        mcp: null,
    },
    post: {
        id: 'post', label: 'Post',
        api: 'POST https://openvibe.community/api/v1/spaces/{space}/threads',
        cli: 'npx openvibe post --space {space}',
        mcp: null,
    },
});

const TYPE_ACTIONS = Object.freeze({
    home: ['search'], listing: ['search'], item: ['search'],
    live: ['watch', 'chat', 'follow'], video: ['watch', 'clip', 'follow'], clip: ['watch', 'clip'],
    profile: ['follow'], thread: ['reply', 'follow'], question: ['reply'], tool: ['try'],
    article: [], doc: [], product: [], game: [], event: [], dataset: [],
});

const fill = (template, context) => String(template).replace(/\{([a-z_]+)\}/g, (whole, key) => (
    context[key] != null && String(context[key]).trim() !== '' ? String(context[key]) : whole
));

/** Resolve one action id against the registry; null when unknown. Templates stay visibly braced until supplied. */
function resolve(id, context = {}) {
    const action = ACTIONS[String(id)];
    if (!action) return null;
    return {
        id: action.id, label: action.label,
        api: fill(action.api, context),
        cli: fill(action.cli, context),
        mcp: action.mcp ? { ...action.mcp } : null,
    };
}

/** Whether a page type may offer an action id. */
function allows(type, id) {
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, String(id))) return false;
    return (TYPE_ACTIONS[type] || []).includes(String(id));
}

/** Resolve a page's requested actions, returning { actions, problems }. */
function forPage(type, requested = [], context = {}) {
    const actions = [];
    const problems = [];
    const seen = new Set();
    for (const entry of Array.isArray(requested) ? requested : []) {
        const id = typeof entry === 'string' ? entry : entry && entry.id;
        if (!id) { problems.push('an action entry has no id'); continue; }
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, String(id))) { problems.push(`unknown action "${id}"`); continue; }
        if (!allows(type, id)) { problems.push(`${type} cannot offer action "${id}"`); continue; }
        if (seen.has(String(id))) { problems.push(`duplicate action "${id}"`); continue; }
        seen.add(String(id));
        const entryContext = { ...context, ...(entry && typeof entry === 'object' ? entry.context || {} : {}) };
        actions.push(resolve(id, entryContext));
    }
    return { actions, problems };
}

module.exports = { ACTIONS, TYPE_ACTIONS, NETWORK_MCP, MEDIA_MCP, resolve, allows, forPage };
