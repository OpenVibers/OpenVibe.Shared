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

// Resolve relative references against the draft's discovery index path. Without a publisher URL
// the placeholder is only for path resolution; its keys cannot alias an actual absolute URL.
const DEFAULT_INDEX_URL = 'https://agent-skills.invalid/.well-known/agent-skills/index.json';

function absoluteHttpsUrl(value) {
    // Require explicit authority because the URL parser may promote a path segment to the hostname.
    // Userinfo is not fetchable and should not be published in an index.
    if (typeof value !== 'string' || /[\s\\]/.test(value) || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value)) return null;
    try {
        const url = new URL(value);
        return url.hostname ? url : null;
    } catch {
        return null;
    }
}

/** Fetch key for relative, root-relative, or absolute HTTPS URLs; null for unpublishable URLs. */
function skillUrlKey(value, indexUrl) {
    if (!value || /[\s\\]/.test(value) || value.startsWith('//')) return null;
    const absolute = /^[a-z][a-z0-9+.-]*:/i.test(value);
    let resolved;
    try {
        resolved = absolute ? absoluteHttpsUrl(value) : new URL(value, indexUrl || DEFAULT_INDEX_URL);
    } catch {
        return null;
    }
    if (!resolved) return null;
    // A fragment never goes to the artifact server. Preserve the query, path case and non-default port.
    resolved.hash = '';
    return absolute || indexUrl ? resolved.href : `relative:${resolved.href}`;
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
    const urlKey = skillUrlKey(url, indexUrl);
    if (!urlKey) throw new TypeError(`agent-skills: invalid url for ${name}`);
    const type = skill.type === undefined ? 'skill-md' : String(skill.type);
    if (type !== 'skill-md' && type !== 'archive') throw new TypeError(`agent-skills: invalid type for ${name}`);
    const body = skill.body;
    if (typeof body !== 'string' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
        throw new TypeError(`agent-skills: skill ${name} needs its exact bytes (body) to hash`);
    }
    // The draft's required field is `digest`, tagged with its algorithm: sha256:<hex digest of the exact bytes>.
    return { urlKey, entry: { name, type, description, url, digest: `sha256:${sha256Hex(body)}` } };
}

/**
 * The discovery index for a site's published skills, sorted by name.
 * Set indexUrl to the published HTTPS index location to detect aliases spanning a
 * relative and an absolute URL on the same site; the original URL strings are retained.
 */
function skillsIndex(skills, { indexUrl } = {}) {
    if (!Array.isArray(skills) || !skills.length) throw new TypeError('agent-skills: at least one skill is required');
    const base = indexUrl === undefined ? null : absoluteHttpsUrl(indexUrl);
    if (indexUrl !== undefined && !base) throw new TypeError('agent-skills: invalid index url');
    const clean = skills.map((skill) => cleanSkill(skill, base)).sort((a, b) => a.entry.name.localeCompare(b.entry.name));
    const seen = new Set();
    const byUrl = new Map();
    for (const { entry: s, urlKey } of clean) {
        if (seen.has(s.name)) throw new TypeError(`agent-skills: duplicate skill ${s.name}`);
        seen.add(s.name);
        // One URL, one byte content: two names publishing different bytes for the same address would
        // make an index no single download can satisfy.
        const prior = byUrl.get(urlKey);
        if (prior && prior.digest !== s.digest) throw new TypeError(`agent-skills: conflicting content for ${s.url} (${prior.name} and ${s.name})`);
        byUrl.set(urlKey, s);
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
