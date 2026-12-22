'use strict';
/**
 * The Agent Skills discovery index (plan-agent-web-1220 item 07, Shared half): `skillsIndex(skills)`
 * renders the `/.well-known/agent-skills/index.json` document (draft v0.2.0) from a site's published
 * SKILL.md set, each entry carrying the sha256 of the exact bytes at its URL so a consumer can verify
 * what it downloaded is what the index approved. `verifyIndex(index, bodies)` re-checks a rendered
 * index against fetched bytes and names every mismatch — the test the item asks for.
 *
 *   const { skillsIndex, verifyIndex } = require('openvibe-shared/agent-skills');
 *   const index = skillsIndex([{ name: 'chat', url: 'https://openvibe.chat/skills/chat/SKILL.md',
 *                                description: 'Post a chat message', body: skillMdText }]);
 *
 * Entries are sorted by name; duplicate names, bad shapes or a body that is neither string nor bytes
 * throw, because an index that silently drops a skill misdescribes the site.
 */

const crypto = require('crypto');

const SCHEMA = 'https://schemas.agentskills.io/discovery/0.2.0/schema.json';
// The draft's name rule: lowercase alphanumerics and single hyphens between them (no leading,
// trailing or consecutive hyphens), at most 64 characters.
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Resolve relative references against the draft's discovery index path. The placeholder is only
// for path resolution and is never treated as an actual publisher origin.
const DEFAULT_INDEX_URL = 'https://agent-skills.invalid/.well-known/agent-skills/index.json';

// The URL constructor accepts some malformed encodings which fail at the HTTP route.
const BAD_ESCAPE = /%(?![\da-f]{2})/i;
const PCT_ESCAPE = /%([\da-f]{2})/gi;
const UNRESERVED = /^[\w.~-]$/;

function absoluteHttpsUrl(value) {
    // Require explicit authority because the URL parser may promote a path segment to the hostname.
    // Userinfo is not fetchable and should not be published in an index.
    if (typeof value !== 'string' || /[\s\\]/.test(value) || BAD_ESCAPE.test(value)
        || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)) return null;
    try {
        const url = new URL(value);
        decodeURIComponent(url.pathname); // Validate UTF-8, without decoding path delimiters.
        return url.hostname ? url : null;
    } catch {
        return null;
    }
}

/** Fetch identity for a relative, root-relative, or absolute HTTPS URL. */
function skillUrl(value, indexUrl) {
    if (!value || /[\s\\]/.test(value) || BAD_ESCAPE.test(value) || value.startsWith('//')) return null;
    const absolute = /^[a-z][a-z0-9+.-]*:/i.test(value);
    let resolved;
    try {
        resolved = absolute ? absoluteHttpsUrl(value) : new URL(value, indexUrl || DEFAULT_INDEX_URL);
        if (!resolved) return null;
        if (!absolute) decodeURIComponent(resolved.pathname);
    } catch {
        return null;
    }
    // RFC 3986 syntax comparison only: normalize unreserved octets and hex case
    // in the path and query. Do not parse form values or change delimiters, order,
    // plus signs or an explicit empty query (href retains the '?' that search loses).
    resolved.hash = '';
    const { href, origin } = resolved;
    const resource = href.slice(origin.length).replace(PCT_ESCAPE, (encoded, digits) => {
        const char = String.fromCharCode(parseInt(digits, 16));
        return UNRESERVED.test(char) ? char : encoded.toUpperCase();
    });
    return { key: (absolute || indexUrl ? origin : 'relative:') + resource, resource, absolute };
}

function sha256Hex(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function cleanSkill(skill, indexUrl) {
    if (!skill || typeof skill !== 'object') throw new TypeError('agent-skills: skill must be an object');
    const name = String(skill.name || '').trim().toLowerCase();
    if (!NAME_RE.test(name) || name.length > 64) throw new TypeError(`agent-skills: invalid skill name ${JSON.stringify(skill.name)}`);
    const description = String(skill.description || '').trim();
    if (!description || description.length > 1024) throw new TypeError(`agent-skills: invalid description for ${name}`);
    const url = String(skill.url || '').trim();
    const identity = skillUrl(url, indexUrl);
    if (!identity) throw new TypeError(`agent-skills: invalid url for ${name}`);
    const type = skill.type === undefined ? 'skill-md' : String(skill.type);
    if (type !== 'skill-md' && type !== 'archive') throw new TypeError(`agent-skills: invalid type for ${name}`);
    const body = skill.body;
    if (typeof body !== 'string' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
        throw new TypeError(`agent-skills: skill ${name} needs its exact bytes (body) to hash`);
    }
    // The draft's required field is `digest`, tagged with its algorithm: sha256:<hex digest of the exact bytes>.
    return { identity, entry: { name, type, description, url, digest: `sha256:${sha256Hex(body)}` } };
}

/**
 * The discovery index for a site's published skills, sorted by name.
 * Supply indexUrl to disambiguate a relative and absolute URL with the same resource path
 * and different bytes. The original URL strings are retained.
 */
function skillsIndex(skills, { indexUrl } = {}) {
    if (!Array.isArray(skills) || !skills.length) throw new TypeError('agent-skills: at least one skill is required');
    const base = indexUrl === undefined ? null : absoluteHttpsUrl(indexUrl);
    if (indexUrl !== undefined && !base) throw new TypeError('agent-skills: invalid index url');
    const clean = skills.map((skill) => cleanSkill(skill, base)).sort((a, b) => a.entry.name.localeCompare(b.entry.name));
    const seen = new Set();
    const byUrl = new Map();
    for (const { entry: s, identity: { key } } of clean) {
        if (seen.has(s.name)) throw new TypeError(`agent-skills: duplicate skill ${s.name}`);
        seen.add(s.name);
        // One URL, one byte content: two names publishing different bytes for the same address would
        // make an index no single download can satisfy.
        const prior = byUrl.get(key);
        if (prior && prior.digest !== s.digest) throw new TypeError(`agent-skills: conflicting content for ${s.url} (${prior.name} and ${s.name})`);
        byUrl.set(key, s);
    }
    if (!base) {
        // With no publisher origin, a relative resource can alias any absolute URL on that
        // resource path. Permit mixed sources and same-byte aliases; require a base if content
        // would depend on which origin serves the index.
        const relative = new Map(clean.filter(({ identity }) => !identity.absolute)
            .map(({ identity, entry }) => [identity.resource, entry]));
        for (const { identity, entry } of clean) {
            const prior = identity.absolute && relative.get(identity.resource);
            if (prior && prior.digest !== entry.digest) {
                throw new TypeError('agent-skills: conflicting content for ' + entry.url
                    + ' (' + prior.name + ' and ' + entry.name + '); provide indexUrl to resolve relative URLs');
            }
        }
    }
    return { $schema: SCHEMA, skills: clean.map(({ entry }) => entry) };
}

/**
 * Re-verify a rendered index against the bytes fetched per URL. `bodies` maps url -> string|Buffer.
 * Returns the entries that mismatch or are missing (empty when the index verifies exactly).
 */
function verifyIndex(index, bodies) {
    if (!index || !Array.isArray(index.skills)) throw new TypeError('agent-skills: index.skills is required');
    const mismatches = [];
    for (const entry of index.skills) {
        // Only the fetched map's own entries count: an inherited member (url 'toString') is a
        // missing body to report, never something to feed the hasher.
        const body = bodies && Object.prototype.hasOwnProperty.call(bodies, entry.url) ? bodies[entry.url] : undefined;
        const tagged = typeof entry.digest === 'string' && entry.digest.startsWith('sha256:')
            ? entry.digest.slice('sha256:'.length) : null;
        if (body === undefined) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'missing body' });
        } else if (typeof body !== 'string' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'body is not bytes' });
        } else if (!tagged || !/^[0-9a-f]{64}$/.test(tagged)) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'digest missing or unsupported' });
        } else if (sha256Hex(body) !== tagged) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'digest mismatch' });
        }
    }
    return mismatches;
}

module.exports = { skillsIndex, verifyIndex, sha256Hex, SCHEMA };
