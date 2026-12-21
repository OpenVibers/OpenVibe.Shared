'use strict';

// Paths that never have a twin, whatever they answer: sign-in, machine and private surfaces.
const NO_TWIN = /^\/(?:api|auth|oauth|internal|admin|metrics|release-metrics|realtime|ws|mcp|_openvibe|\.well-known|shared|assets|static)(?:\/|$|\.)/i;
const READ_METHODS = ['GET', 'HEAD'];
// In-process only: a request selector or a response header cannot confirm a twin.
const TWIN_LIMIT = Symbol('OpenVibe agent twin limit');
const allowTwin = (res, path, preflight = false) => !res[TWIN_LIMIT] || res[TWIN_LIMIT](path, preflight);
const isRead = (method) => READ_METHODS.includes(method);
const mayHaveTwin = (path) => !NO_TWIN.test(path);
const requestUrl = (req) => new URL(req.url || req.originalUrl || '/', 'https://agent.invalid');
const mcpPath = (path) => path === '/.well-known/mcp' || path === '/.well-known/mcp.json';

// In Express, use the same HTML-first negotiation everywhere. For a Node-style
// host without req.accepts, evaluate just the two representations we offer.
function prefersMarkdown(req) {
    const value = req.headers && req.headers.accept;
    if (!value) return false;
    if (typeof req.accepts === 'function') return req.accepts(['html', 'text/markdown']) === 'text/markdown';
    const ranges = String(value).split(',').map((part, index) => {
        const [media, ...attrs] = part.toLowerCase().split(';').map((s) => s.trim());
        let q = 1;
        for (const attr of attrs) {
            if (!attr.startsWith('q=')) return null; // neither offered representation has parameters
            q = Number(attr.slice(2));
            break;                                 // attributes after q are accept extensions
        }
        const [type, subtype, ...extra] = media.split('/');
        return !type || !subtype || extra.length || !(q >= 0 && q <= 1) ? null : { type, subtype, q, index };
    }).filter(Boolean);
    const score = (subtype) => ranges.map((r) => {
        if ((r.type !== '*' && r.type !== 'text') || (r.subtype !== '*' && r.subtype !== subtype)) return null;
        return { ...r, specificity: (r.type !== '*' ? 2 : 0) + (r.subtype !== '*' ? 1 : 0) };
    }).filter(Boolean).sort((a, b) => b.specificity - a.specificity || b.q - a.q || a.index - b.index)[0];
    const html = score('html'), md = score('markdown');
    return !!(md && md.q > 0 && (!html || md.q > html.q || md.q === html.q &&
        (md.specificity > html.specificity || md.specificity === html.specificity && md.index < html.index)));
}

// req.url is relative to the Express mount. Keep the real renderer's path, and
// group different selectors of that path without using request query in quotas.
function twinRequest(req, url = requestUrl(req), includeNonReadAccept = false) {
    const named = url.pathname.endsWith('.md') || url.searchParams.get('format') === 'markdown';
    let path = url.pathname;
    if (path === '/index.md') path = '/';
    else if (path.endsWith('.md')) path = path.slice(0, -3);
    return { path, named, isTwin: named || ((isRead(req.method) || includeNonReadAccept) && prefersMarkdown(req)) };
}

module.exports = { READ_METHODS, isRead, mayHaveTwin, requestUrl, mcpPath, twinRequest, TWIN_LIMIT, allowTwin };
