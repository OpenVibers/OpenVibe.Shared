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
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

function sha256Hex(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function cleanSkill(skill) {
    if (!skill || typeof skill !== 'object') throw new TypeError('agent-skills: skill must be an object');
    const name = String(skill.name || '').trim().toLowerCase();
    if (!NAME_RE.test(name)) throw new TypeError(`agent-skills: invalid skill name ${JSON.stringify(skill.name)}`);
    const description = String(skill.description || '').trim();
    if (!description || description.length > 1024) throw new TypeError(`agent-skills: invalid description for ${name}`);
    const url = String(skill.url || '').trim();
    if (!/^(https:\/\/|\/)/.test(url) || /\s/.test(url)) throw new TypeError(`agent-skills: invalid url for ${name}`);
    const type = skill.type === undefined ? 'skill-md' : String(skill.type);
    if (type !== 'skill-md' && type !== 'archive') throw new TypeError(`agent-skills: invalid type for ${name}`);
    const body = skill.body;
    if (typeof body !== 'string' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
        throw new TypeError(`agent-skills: skill ${name} needs its exact bytes (body) to hash`);
    }
    return { name, type, description, url, sha256: sha256Hex(body) };
}

/** The discovery index document for a site's published skills, sorted by name. */
function skillsIndex(skills) {
    if (!Array.isArray(skills) || !skills.length) throw new TypeError('agent-skills: at least one skill is required');
    const clean = skills.map(cleanSkill).sort((a, b) => a.name.localeCompare(b.name));
    const seen = new Set();
    for (const s of clean) {
        if (seen.has(s.name)) throw new TypeError(`agent-skills: duplicate skill ${s.name}`);
        seen.add(s.name);
    }
    return { $schema: SCHEMA, skills: clean };
}

/**
 * Re-verify a rendered index against the bytes fetched per URL. `bodies` maps url -> string|Buffer.
 * Returns the entries that mismatch or are missing (empty when the index verifies exactly).
 */
function verifyIndex(index, bodies) {
    if (!index || !Array.isArray(index.skills)) throw new TypeError('agent-skills: index.skills is required');
    const mismatches = [];
    for (const entry of index.skills) {
        const body = bodies ? bodies[entry.url] : undefined;
        if (body === undefined) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'missing body' });
        } else if (sha256Hex(body) !== entry.sha256) {
            mismatches.push({ name: entry.name, url: entry.url, problem: 'sha256 mismatch' });
        }
    }
    return mismatches;
}

module.exports = { skillsIndex, verifyIndex, sha256Hex, SCHEMA };
