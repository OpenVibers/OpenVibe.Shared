'use strict';
/**
 * openvibe-shared/assets — content-addressed image/asset URLs and responsive <picture> markup, so a
 * page that shows an image gets an immutable URL, a srcset, the right format order and a fallback
 * without hand-writing any of it. Content-addressed URLs carry the first 12 hex of sha256(file) in
 * the FILENAME (`/img/hero.<hash>.png`, `/shared/navbar.<hash>.js`), so a cache level that ignores
 * query strings still tells every release apart; cache-policy.assetHeaders treats it as immutable.
 *
 *   const assets = require('openvibe-shared/assets');
 *   const hash = assets.hash(fs.readFileSync('public/img/hero.png'));   // 12 hex
 *   assets.url('/img/hero.png', hash);                                  // /img/hero.<hash>.png
 *   assets.picture({
 *       src: '/img/hero.png', hash,
 *       alt: 'The dashboard', width: 1600, height: 900,
 *       sizes: '(max-width: 800px) 100vw, 800px',
 *       sources: [
 *           { type: 'image/webp', entries: [{ src: '/img/hero-800.webp', hash: h8, w: 800 }, { src: '/img/hero-1600.webp', hash: h16, w: 1600 }] },
 *           { type: 'image/avif', entries: [{ src: '/img/hero-800.avif', hash: a8, w: 800 }, { src: '/img/hero-1600.avif', hash: a16, w: 1600 }] },
 *       ],
 *   });
 *
 * Rules it keeps for the page:
 *   - No hash → the path is returned exactly as given, so a site that has no build step keeps its
 *     existing URLs; no hash or `?v=` is invented.
 *   - <source> order is AVIF, then WebP, then anything else (first match wins in a browser), and the
 *     <img> is always last. The caller's order inside a format is kept.
 *   - No usable source → a plain <img>, never an empty <picture>.
 *   - Every value is escaped; attribute order is fixed, so the same input renders the same bytes.
 *
 * Formats are the caller's: this package does not transcode images. Pass the AVIF/WebP variants your
 * own build produced; when only the original exists, `sources` is left empty and you get the <img>.
 */

const crypto = require('crypto');

const HASH_LEN = 12;                 // ?v= length across the estate (serve.js, product asset helpers)
const FORMAT_RANK = { 'image/avif': 0, 'image/webp': 1 };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The content hash of bytes (Buffer|string|Uint8Array): sha256, first `HASH_LEN` hex. */
function hashAsset(data) {
    if (data == null) return '';
    const buf = Buffer.isBuffer(data) || data instanceof Uint8Array ? data : Buffer.from(String(data));
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, HASH_LEN);
}
const hash = hashAsset;

const STRICT_SEGMENT = /^[a-z0-9._-]+$/;
const HASH_RE = /^[0-9a-f]{12}$/;

/** True when a logical asset name is strictly lowercase [a-z0-9._-] per path segment (no spaces/uppercase). */
function strictName(name) {
    const s = String(name == null ? '' : name);
    if (!s || s.length > 240 || s.startsWith('/') || s.endsWith('/')) return false;
    return s.split('/').every((part) => part !== '.' && part !== '..' && STRICT_SEGMENT.test(part));
}

/** Insert a 12-hex content hash before a filename's extension: styles.css + abc… → styles.abc….css. */
function hashedName(name, hashValue) {
    const s = String(name == null ? '' : name);
    const h = String(hashValue == null ? '' : hashValue);
    if (!HASH_RE.test(h)) throw new Error(`openvibe-shared/assets: hash must be 12 lowercase hex (got ${h || 'empty'})`);
    const slash = s.lastIndexOf('/');
    const base = s.slice(slash + 1);
    const dot = base.lastIndexOf('.');
    const hashed = dot > 0 ? `${base.slice(0, dot)}.${h}${base.slice(dot)}` : `${base}.${h}`;
    return `${s.slice(0, slash + 1)}${hashed}`;
}

/**
 * The logical name and hash of a hashed filename (`app.6f2a91c3d4e5.js` → `{ name: 'app.js', hash }`),
 * or null when the filename carries no 12-hex segment.
 */
function parseHashedName(name) {
    const s = String(name == null ? '' : name);
    const slash = s.lastIndexOf('/');
    const base = s.slice(slash + 1);
    const m = base.match(/^(.*)\.([0-9a-f]{12})(\.[A-Za-z0-9]+)?$/);
    if (!m || !m[1]) return null;
    return { name: `${s.slice(0, slash + 1)}${m[1]}${m[3] || ''}`, hash: m[2] };
}

/** Drop an existing `?v=` (and dangling `?`/`&`) and a previous hash in the filename, keeping query and fragment. */
function versionless(src) {
    const at = src.indexOf('#');
    const head = at < 0 ? src : src.slice(0, at);
    const frag = at < 0 ? '' : src.slice(at);
    const clean = head.replace(/([?&])v=[^&#]*/g, '$1')
        .replace(/\?&/g, '?').replace(/&&+/g, '&').replace(/[?&]+$/, '');
    const q = clean.indexOf('?');
    const pathPart = q < 0 ? clean : clean.slice(0, q);
    const tail = q < 0 ? '' : clean.slice(q);
    const parsed = parseHashedName(pathPart);
    return `${parsed ? parsed.name : pathPart}${tail}${frag}`;
}

/**
 * The content-addressed URL of an asset. `hash` comes from assets.hash (or a build manifest) and is
 * written into the FILENAME so ignoring query strings cannot collapse releases. With no hash the
 * path is returned unchanged; an old `?v=` or hashed filename is replaced, never stacked.
 */
function url(src, hashValue) {
    const s = String(src == null ? '' : src);
    if (!s) return '';
    const clean = versionless(s);
    const h = hashValue == null ? '' : String(hashValue).trim();
    if (!h) return clean;
    if (!HASH_RE.test(h)) throw new Error(`openvibe-shared/assets: hash must be 12 lowercase hex (got ${h})`);
    const q = clean.indexOf('?');
    const fragAt = clean.indexOf('#');
    const endPath = q < 0 ? (fragAt < 0 ? clean.length : fragAt) : q;
    const pathPart = clean.slice(0, endPath);
    const tail = clean.slice(endPath);
    return `${hashedName(pathPart, h)}${tail}`;
}

/** ` 800w` for a width, ` 2x` for a density, nothing when neither is a finite number. */
function descriptor(e) {
    const w = e.w != null ? e.w : e.width;
    if (Number.isFinite(Number(w))) return ` ${Number(w)}w`;
    const x = e.x != null ? e.x : (e.d != null ? e.d : e.density);
    if (Number.isFinite(Number(x))) return ` ${Number(x)}x`;
    return '';
}

/** A srcset attribute value from [{ src, hash?, w? | x? }] (a bare string works too). '' when empty. */
function srcset(entries) {
    if (!Array.isArray(entries)) return '';
    return entries
        .map((e) => (typeof e === 'string' ? { src: e } : (e || {})))
        .filter((e) => e.src)
        .map((e) => `${url(e.src, e.hash)}${descriptor(e)}`)
        .join(', ');
}

const formatRank = (type) => (FORMAT_RANK[String(type).toLowerCase()] != null ? FORMAT_RANK[String(type).toLowerCase()] : 2);

/**
 * Responsive <picture> HTML (or a plain <img> when there is nothing to choose between).
 *
 * @param {object} o
 *   src, hash          the fallback image (?v= added when hash is given)
 *   alt                alt text (escaped; pass '' only for decorative images)
 *   width, height      intrinsic pixels, so the box is reserved before the image loads
 *   sizes              sizes attribute on generated sources and the fallback <img>
 *   widths             widths of existing <base>-<width>.avif and .webp variants
 *   srcset             fallback entries for the <img>: [{ src, hash?, w? | x? }]
 *   sources            [{ type, src? , hash?, entries? | srcset?, media?, sizes? }] — a source with
 *                      no srcset is dropped; AVIF sorts before WebP before the rest
 *   className, id, loading, decoding, fetchpriority   pass-through attributes
 * @returns {string} escaped HTML; '' when there is no src
 */
function picture(o = {}) {
    const { src, alt = '', width, height, sizes, className, id, loading = 'lazy', decoding = 'async', fetchpriority, srcset: fallbackEntries } = o;
    if (!src) return '';
    const variantWidths = Array.isArray(o.widths) ? [...new Set(o.widths.map(Number))]
        .filter((w) => Number.isSafeInteger(w) && w > 0) : [];
    const base = String(src).split(/[?#]/)[0].replace(/\.[^./]+$/, '');
    const generatedSources = variantWidths.length ? ['avif', 'webp'].map((format) => ({
        type: `image/${format}`,
        entries: variantWidths.map((w) => ({ src: `${base}-${w}.${format}`, w })),
    })) : [];
    const built = [...generatedSources, ...(Array.isArray(o.sources) ? o.sources : [])]
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => s && s.type && (s.src || s.srcset || s.entries))
        .map(({ s, i }) => {
            const set = s.srcset != null ? (typeof s.srcset === 'string' ? s.srcset : srcset(s.srcset))
                : s.src ? url(s.src, s.hash) : srcset(s.entries);
            return { s, i, set };
        })
        .filter(({ set }) => set)
        .sort((a, b) => formatRank(a.s.type) - formatRank(b.s.type) || a.i - b.i)
        .map(({ s, set }) => `<source type="${esc(s.type)}"${s.media ? ` media="${esc(s.media)}"` : ''} srcset="${esc(set)}"${s.sizes || sizes ? ` sizes="${esc(s.sizes || sizes)}"` : ''}>`);
    const fallback = fallbackEntries ? srcset(fallbackEntries) : '';
    const attrs = [
        `src="${esc(url(src, o.hash))}"`,
        fallback ? `srcset="${esc(fallback)}"` : '',
        `alt="${esc(alt)}"`,
        width != null ? `width="${esc(width)}"` : '',
        height != null ? `height="${esc(height)}"` : '',
        id ? `id="${esc(id)}"` : '',
        className ? `class="${esc(className)}"` : '',
        sizes ? `sizes="${esc(sizes)}"` : '',
        loading ? `loading="${esc(loading)}"` : '',
        decoding ? `decoding="${esc(decoding)}"` : '',
        fetchpriority ? `fetchpriority="${esc(fetchpriority)}"` : '',
    ].filter(Boolean).join(' ');
    const img = `<img ${attrs}>`;
    return built.length ? `<picture>${built.join('')}${img}</picture>` : img;
}

module.exports = { hash, hashAsset, url, srcset, picture, hashedName, parseHashedName, strictName };
