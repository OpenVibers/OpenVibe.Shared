/*!
 * ov-terms.js (openvibe-shared): one linker for every OpenVibe site (plan-link-graph-1218, piece 1).
 *
 * The owner, 12-18: "links like this … Connect … actually link to the site that it's on, or Mac and Linux installer link
 * to a relevant installer, or Tailscale Funnel or Cloudflare Tunnel would link to a wiki article on openvibe … all that
 * stuff should be interconnected more … reusable and shared and universal."
 *
 * A term is a thing OpenVibe has a page for: a site, a feature, a docs page, a tool, or a concept with an
 * OpenVibe.Wiki article. The registry lives on OpenVibe.Network (GET /api/v1/terms); this file only matches and links.
 *
 *   const m = OVTerms.compile(terms, { version })   once per registry version (pass the registry version to cache it)
 *   OVTerms.linkHtml(html, { matcher: m, self, density, sectionTag })  → { html, mentions }
 *   OVTerms.linkDom(fragment, { matcher: m, self, density, sectionTag })  → mentions (mutates existing DOM)
 *   OVTerms.linkText(text, { matcher: m })      → [{ text } | { text, term }]   (chat lines: the caller escapes)
 *   OVTerms.jsonLd(mentions)                    → [{ '@type': 'DefinedTerm', name, url, description?, sameAs? }]
 *   OVTerms.installClickBeacon(document)        → uninstall fn (aggregate click counts, piece 7)
 *   <script src="/shared/ov-terms.js" data-ov-term-clicks>   the same, from the page (off without the attribute)
 *     (opt-in: nothing in Shared turns it on; a site calls it once, or sets the attribute on its script tag)
 *
 *   term: { id, label, aliases?: [string], url, summary?, site?, kind?, sameAs?, bareStart?: bool }
 *
 * Rules (the plan's): only the first mention of a term in a section (sections start at <h2>); at most one link per
 * `density` words (60); never inside a, code, pre, kbd, samp, headings, button, label, blockquote, q, figcaption, script,
 * style, textarea or anything marked data-ov-noterms; never the page's own subject (`self`: term ids or URLs); a
 * one-word alias matches only with its own capitals ("Connect", never "connect") and not as the first word of a sentence
 * (so "Live streams …" is not OpenVibe.Live) unless the term says bareStart; longer aliases match any case; the longest
 * match wins. The link carries the shared tooltip's data-ov-tip / data-ov-tip-sub (ov-tip.js), so hovering or pressing
 * shows the term's one line with no extra script.
 *
 * Bounds (plan 197): the registry is another service's reply, so compile() reads at most LIMITS.terms entries (the
 * registry lists its curated terms first, so those are the ones kept), the first LIMITS.aliases names of a term, names
 * up to LIMITS.name characters, and only short strings for id, site, kind and sameAs. Input is bounded before it is
 * split or scanned: a text or page longer than LIMITS.input characters (or the caller's smaller `maxInput`) is
 * returned unchanged with no links and `tooLong: true`, and linkText/find answer it as plain text. The output cap
 * (`max` links) alone would still walk the whole input.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory;
    else {
        root.OVTerms = factory(null, root.document);
        root.OVTerms.autoClicks(root.document);
    }
}(typeof self !== 'undefined' ? self : this, function (createParser, browserDocument) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    // END network origin policy

    const WORD = /[\p{L}\p{N}_]/u;
    const SKIP = new Set(['a', 'code', 'pre', 'kbd', 'samp', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'label',
        'blockquote', 'q', 'figcaption', 'script', 'style', 'textarea', 'select', 'option', 'svg', 'math', 'title']);
    const OPAQUE = new Set(['script', 'style', 'textarea', 'select', 'option', 'svg', 'math', 'title', 'iframe',
        'xmp', 'noembed', 'noframes', 'noscript', 'template', 'plaintext']);
    // The server tokenizer does not model all of the browser's parsing modes for these
    // legacy or document-level elements. Leave such fragments unchanged.
    const AMBIGUOUS = new Set(['base', 'frameset', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
    const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'dialog', 'div', 'dl',
        'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
        'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul']);
    const LIMITS = Object.freeze({ terms: 10000, aliases: 32, name: 300, id: 200, url: 2048, field: 80, sameAs: 8, input: 500000 });
    const inputLimit = (options) => {
        const n = options && options.maxInput != null ? Number(options.maxInput) : NaN;
        return Number.isFinite(n) && n >= 0 ? Math.min(n, LIMITS.input) : LIMITS.input;
    };
    const shortText = (v) => (typeof v === 'string' && v && v.length <= LIMITS.field ? v : null);
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const RELATIVE_BASE = new URL('https://openvibe.invalid/');
    function safeUrl(value) {
        const raw = String(value || '');
        if (raw.length > LIMITS.url || /[\s"<>\\\x00-\u001f\u007f]/.test(raw)) return null;
        const relative = /^\/(?!\/)/.test(raw);
        if (!relative && !/^https:\/\//i.test(raw)) return null;
        try {
            const url = new URL(raw, RELATIVE_BASE);
            return url.protocol === 'https:' && !url.username && !url.password &&
                (!relative || url.origin === RELATIVE_BASE.origin) ? raw : null;
        } catch { return null; }
    }

    /** sameAs: one absolute HTTPS URL, or a short list of them; anything else is dropped. */
    function sameAsOf(value) {
        const ok = (v) => (typeof v === 'string' && /^https:\/\//i.test(v) && safeUrl(v)) || null;
        if (!Array.isArray(value)) return ok(value);
        const urls = value.slice(0, LIMITS.sameAs).map(ok).filter(Boolean);
        return urls.length ? urls : null;
    }

    /** Build the matcher: an Aho-Corasick automaton over the lowercased aliases. */
    function compile(terms, { version = null } = {}) {
        const byId = new Map();
        const goto = [new Map()], fail = [0], out = [[]];
        const add = (word, pat) => {
            let s = 0;
            for (const ch of word) {
                let nx = goto[s].get(ch);
                if (nx === undefined) { nx = goto.length; goto.push(new Map()); fail.push(0); out.push([]); goto[s].set(ch, nx); }
                s = nx;
            }
            out[s].push(pat);
        };
        const list = Array.isArray(terms) ? terms : [];
        for (let i = 0; i < Math.min(list.length, LIMITS.terms); i++) {
            const t = list[i];
            if (!t || typeof t !== 'object' || !safeUrl(t.url)) continue;
            const id = typeof t.id === 'string' || typeof t.id === 'number' ? String(t.id) : '';
            if (!id || id.length > LIMITS.id) continue;
            const aliases = Array.isArray(t.aliases) ? t.aliases.slice(0, LIMITS.aliases) : [];
            const names = [t.label, ...aliases].filter((x) => typeof x === 'string').map((x) => x.trim()).filter((x) => x.length >= 2 && x.length <= LIMITS.name);
            if (!names.length) continue;
            const label = typeof t.label === 'string' && t.label.trim() && t.label.trim().length <= LIMITS.name ? t.label.trim() : names[0];
            byId.set(id, { id, label, url: safeUrl(t.url), summary: typeof t.summary === 'string' ? t.summary.slice(0, 200) : '',
                site: shortText(t.site), kind: shortText(t.kind), sameAs: sameAsOf(t.sameAs), bareStart: !!t.bareStart });
            for (const name of new Set(names)) {
                const oneWord = !/\s/.test(name);
                add(name.toLowerCase(), { id, name, len: [...name].length, exact: oneWord });
            }
        }
        // failure links, breadth first (an index walks the queue; shift() would make compiling a big registry quadratic)
        const queue = [];
        for (const [, s] of goto[0]) { fail[s] = 0; queue.push(s); }
        for (let head = 0; head < queue.length; head++) {
            const r = queue[head];
            for (const [ch, s] of goto[r]) {
                queue.push(s);
                let f = fail[r];
                while (f && !goto[f].has(ch)) f = fail[f];
                const g = goto[f].get(ch);
                fail[s] = g !== undefined && g !== s ? g : 0;
                out[s] = out[s].concat(out[fail[s]]);
            }
        }
        return { version, byId, goto, fail, out, size: byId.size };
    }

    /** Every acceptable match in a string, longest first where they overlap: [{ start, end, term }] (code-unit offsets). */
    function find(text, matcher, options) {
        if (!matcher || !matcher.size || !text || text.length > inputLimit(options)) return [];
        const chars = [...text];
        const offs = [];   // char index → code-unit offset
        let o = 0;
        for (const c of chars) { offs.push(o); o += c.length; }
        offs.push(o);
        const lower = chars.map((c) => c.toLowerCase());
        const { goto, fail, out, byId } = matcher;
        const hits = [];
        let s = 0;
        for (let i = 0; i < lower.length; i++) {
            const ch = lower[i];
            // One map read per step on the common path; failure links only when the step misses.
            let nx = goto[s].get(ch);
            while (nx === undefined && s) { s = fail[s]; nx = goto[s].get(ch); }
            s = nx === undefined ? 0 : nx;
            for (const p of out[s]) {
                const a = i - p.len + 1, b = i + 1;
                if (a < 0) continue;
                if (a > 0 && WORD.test(chars[a - 1])) continue;
                if (b < chars.length && WORD.test(chars[b])) continue;
                const got = chars.slice(a, b).join('');
                if (p.exact && got !== p.name) continue;
                const term = byId.get(p.id);
                if (p.exact && !term.bareStart && sentenceStart(chars, a)) continue;
                hits.push({ a, b, term, name: got });
            }
        }
        hits.sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a));
        const picked = [];
        let end = -1;
        for (const h of hits) {
            if (h.a < end) continue;
            picked.push({ start: offs[h.a], end: offs[h.b], term: h.term, text: h.name });
            end = h.b;
        }
        return picked;
    }

    function sentenceStart(chars, a) {
        let i = a - 1;
        while (i >= 0 && /\s/.test(chars[i])) i--;
        if (i < 0) return true;
        return /[.!?:\n“"(]/.test(chars[i]) && !/^\d$/.test(chars[i - 1] || '');
    }

    function isSelf(term, self) {
        if (!self) return false;
        const list = Array.isArray(self) ? self : [self];
        return list.some((x) => x && (x === term.id || x === term.url || String(term.url).replace(/\/$/, '') === String(x).replace(/\/$/, '')));
    }

    const anchor = (term, text) => `<a class="ov-term" href="${esc(term.url)}" data-ov-term="${esc(term.id)}" data-ov-tip="${esc(term.label)}"${term.summary ? ` data-ov-tip-sub="${esc(term.summary)}"` : ''}>${text}</a>`;

    /** Keep linguistic context across inline markup without moving or nesting existing elements. */
    function collect(sectionTag) {
        const runs = [], stack = [];
        let section = 0, skip = 0, opaque = 0, run = null;
        return {
            runs,
            enter(tag, optOut) {
                const frame = { block: BLOCK.has(tag) || tag === sectionTag, skip: !!optOut || SKIP.has(tag), opaque: OPAQUE.has(tag) };
                if (frame.block) run = null;
                if (!skip && !opaque && !optOut && tag === sectionTag) section++;
                if (frame.skip) skip++;
                if (frame.opaque) opaque++;
                stack.push(frame);
            },
            exit() {
                const frame = stack.pop();
                if (frame.skip) skip--;
                if (frame.opaque) opaque--;
                if (frame.block) run = null;
            },
            text(value, location) {
                if (opaque || !value) return;
                if (!run) { run = { section, size: 0, chunks: [] }; runs.push(run); }
                run.chunks.push({ start: run.size, end: run.size + value.length, value, location, skip: skip > 0 });
                run.size += value.length;
            },
        };
    }

    function selectLinks(runs, { matcher, self = null, density = 60, max = 40 }) {
        const matches = [], mentioned = new Map();
        let currentSection = null, linked = new Set();
        let words = 0, lastLinkAt = -Infinity;
        for (const run of runs) {
            if (matches.length >= max) break;
            if (run.section !== currentSection) {
                currentSection = run.section;
                linked = new Set();
            }
            const text = run.chunks.map((chunk) => chunk.value).join('');
            const wordStarts = Array.from(text.matchAll(/\S+/g), (word) => word.index);
            let i = 0, word = 0;
            for (const h of find(text, matcher)) {
                while (i < run.chunks.length && h.start >= run.chunks[i].end) i++;
                const chunk = run.chunks[i];
                if (!chunk || matches.length >= max) break;
                if (chunk.skip || h.end > chunk.end || linked.has(h.term.id) || isSelf(h.term, self)) continue;
                while (word < wordStarts.length && wordStarts[word] < h.start) word++;
                if (words + word - lastLinkAt < density) continue;
                matches.push({ location: chunk.location, start: h.start - chunk.start, end: h.end - chunk.start, term: h.term });
                linked.add(h.term.id);
                lastLinkAt = words + word;
                if (!mentioned.has(h.term.id)) mentioned.set(h.term.id, h.term);
            }
            words += wordStarts.length;
        }
        return { matches, mentions: [...mentioned.values()] };
    }

    // Mask entire references in the source-offset lane: matching must not split one.
    const ENTITY = /&(?:#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);?/g;

    function linkSource(src, options) {
        const reader = collect(options.sectionTag || 'h2');
        let ambiguous = false;
        const parser = createParser({
            onopentag(tag, attrs) {
                if (AMBIGUOUS.has(tag)) ambiguous = true;
                reader.enter(tag, Object.prototype.hasOwnProperty.call(attrs, 'data-ov-noterms'));
            },
            onclosetag() { reader.exit(); },
            ontext(raw) {
                const start = parser.startIndex;
                if (src.slice(start, parser.endIndex + 1) !== raw) return;
                reader.text(raw.replace(ENTITY, (entity) => '\x00'.repeat(entity.length)), start);
            },
        });
        parser.end(src);
        if (ambiguous) return { html: src, mentions: [] };
        const { matches, mentions } = selectLinks(reader.runs, options);
        const pieces = [];
        let cursor = 0;
        for (const match of matches) {
            const start = match.location + match.start;
            const end = match.location + match.end;
            pieces.push(src.slice(cursor, start), anchor(match.term, src.slice(start, end)));
            cursor = end;
        }
        return { html: pieces.join('') + src.slice(cursor), mentions };
    }

    // Draw into a caller-owned element or fragment with DOM operations. No HTML string sink or policy.
    function linkDom(fragment, options = {}) {
        const doc = fragment && fragment.ownerDocument;
        if (!doc || !options.matcher || !options.matcher.size) return [];
        const reader = collect(options.sectionTag || 'h2');
        const work = [{ node: fragment, close: false }];
        const limit = inputLimit(options);
        let seen = 0;
        while (work.length) {
            const { node, close } = work.pop();
            if (close) { reader.exit(); continue; }
            if (node.nodeType === 3) {
                seen += node.data.length;
                if (seen > limit) return [];   // too long: nothing is changed
                reader.text(node.data, node);
                continue;
            }
            if (node.nodeType === 1) {
                reader.enter(node.localName, node.hasAttribute('data-ov-noterms'));
                work.push({ node, close: true });
            }
            for (let child = node.lastChild; child; child = child.previousSibling) work.push({ node: child, close: false });
        }
        const { matches, mentions } = selectLinks(reader.runs, options);
        let i = 0;
        while (i < matches.length) {
            const node = matches[i].location;
            const replacement = doc.createDocumentFragment();
            let cursor = 0;
            while (i < matches.length && matches[i].location === node) {
                const { term, start, end } = matches[i++];
                const a = doc.createElement('a');
                a.className = 'ov-term';
                a.setAttribute('href', term.url);
                a.setAttribute('data-ov-term', term.id);
                a.setAttribute('data-ov-tip', term.label);
                if (term.summary) a.setAttribute('data-ov-tip-sub', term.summary);
                a.textContent = node.data.slice(start, end);
                replacement.append(doc.createTextNode(node.data.slice(cursor, start)), a);
                cursor = end;
            }
            replacement.appendChild(doc.createTextNode(node.data.slice(cursor)));
            node.replaceWith(replacement);
        }
        return mentions;
    }

    /**
     * Link a previously sanitized HTML fragment. On the server the parser supplies source offsets, so existing
     * markup and entities keep their original bytes. Browsers can pass a fragment directly to linkDom; linkHtml
     * uses an inert template and honors Trusted Types enforcement without creating its own policy.
     */
    function linkHtml(html, options = {}) {
        const src = String(html == null ? '' : html);
        if (!options.matcher || !options.matcher.size || !src) return { html: src, mentions: [] };
        if (src.length > inputLimit(options)) return { html: src, mentions: [], tooLong: true };
        if (createParser) return linkSource(src, options);
        if (!browserDocument) return { html: src, mentions: [] };
        const template = browserDocument.createElement('template');
        try { template.innerHTML = html; }
        catch (error) {
            if (!(error instanceof TypeError)) throw error;
            return { html: src, mentions: [] };
        }
        if (template.content.querySelector('base')) return { html: src, mentions: [] };
        const mentions = linkDom(template.content, options);
        return { html: mentions.length ? template.innerHTML : src, mentions };
    }

    /** Spans for a plain-text line (a chat message): each term at most once; the caller escapes and draws. */
    function linkText(text, { matcher, self = null, maxInput } = {}) {
        const src = String(text || '');
        const hits = find(src, matcher, { maxInput });
        const parts = [];
        const seen = new Set();
        let last = 0;
        for (const h of hits) {
            if (seen.has(h.term.id) || isSelf(h.term, self)) continue;
            if (h.start > last) parts.push({ text: src.slice(last, h.start) });
            parts.push({ text: src.slice(h.start, h.end), term: h.term });
            seen.add(h.term.id);
            last = h.end;
        }
        if (last < src.length || !parts.length) parts.push({ text: src.slice(last) });
        return parts;
    }

    /** schema.org for a page's `mentions`. */
    function jsonLd(mentions) {
        return (mentions || []).map((t) => {
            const o = { '@type': 'DefinedTerm', name: t.label, url: t.url };
            if (t.summary) o.description = t.summary;
            if (t.sameAs) o.sameAs = t.sameAs;
            return o;
        });
    }

    // Privacy-safe click counts (link graph piece 7): following a term link counts one aggregate
    // follow on the registry (Network POST /api/v1/terms/:id/click, per-day totals only). The count
    // is fire-and-forget — a keepalive fetch survives navigation, and nothing here ever delays or
    // prevents the click itself. One count per term per page load: re-clicks are the same reader, not signal.
    // The request says nothing about the person: no body, no cookies (credentials: 'omit'), no referrer
    // (sendBeacon would send cookies, so it is used only when a caller passes its own; the registry's click
    // route reads no session either way).
    // Every id family the registry serves (OpenVibe.Network server/terms): curated plain ids, `site:`, `tool:`,
    // `concept:`, `product:<slug>` and `docs:<siteId>:<slug>-<10 hex>`, each at most the registry's own id limit
    // (Network LIMITS.id, 120). Every shape stays one path segment: no `/`, `?`, `#` or `%`, and it starts with a letter or digit.
    const CLICK_BASE = 'https://openvibe.network/api/v1/terms';
    const CLICK_ID_MAX = 120;
    const CLICK_ID = /^(?:(?:site|tool|concept|product):[a-z0-9][a-z0-9._-]*|docs:[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9-]*-[0-9a-f]{10}|[a-z0-9][a-z0-9_-]*)$/;
    function clickBeaconUrl(termId, base = CLICK_BASE) {
        const id = String(termId || '');
        if (id.length > CLICK_ID_MAX || !CLICK_ID.test(id)) return null;
        const b = String(base || CLICK_BASE).replace(/\/+$/, '');
        if (!/^https:\/\//i.test(b)) return null;
        return `${b}/${encodeURIComponent(id)}/click`;
    }

    /** Listen (delegated, passive) for clicks on term links and beacon each term once. Returns an uninstall fn. */
    function installClickBeacon(doc, { base = CLICK_BASE, sendBeacon, fetchFn, navigator: navOption } = {}) {
        const d = doc || browserDocument;
        if (!d || typeof d.addEventListener !== 'function') return () => {};
        const beacon = typeof sendBeacon === 'function' ? sendBeacon : null;
        const seen = new Set();
        const onClick = (event) => {
            const a = event && event.target && typeof event.target.closest === 'function'
                ? event.target.closest('a[data-ov-term]') : null;
            if (!a || typeof a.getAttribute !== 'function') return;
            const url = ovNetworkUrl(clickBeaconUrl(a.getAttribute('data-ov-term'), base));
            const nav = navOption || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && (nav.doNotTrack === '1' || nav.globalPrivacyControl === true)) return;
            if (!url || seen.has(url)) return;
            seen.add(url);
            let queued = false;
            if (beacon) {
                try { queued = beacon(url) !== false; } catch { queued = false; }
            }
            if (!queued) {
                const send = fetchFn || (typeof fetch === 'function' ? fetch : null);
                if (send) {
                    try {
                        const pending = send(url, { method: 'POST', keepalive: true, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
                        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
                    } catch { /* a failed count never breaks the click */ }
                }
            }
        };
        d.addEventListener('click', onClick, { passive: true });
        return () => { if (typeof d.removeEventListener === 'function') d.removeEventListener('click', onClick); };
    }

    // The browser entry point (plan 330): a page opts in on the script tag, and nothing counts without it.
    //   <script src="/shared/ov-terms.js" data-ov-term-clicks></script>           counts to the registry
    //   <script src="/shared/ov-terms.js" data-ov-term-clicks="https://…/terms"></script>   another https base
    // One listener per document however many times the file loads.
    const INSTALLED = typeof Symbol === 'function' ? Symbol.for('openvibe.ov-terms.clicks') : '__ovTermClicks';
    function autoClicks(doc) {
        const script = doc && doc.currentScript;
        if (!script || typeof script.hasAttribute !== 'function' || !script.hasAttribute('data-ov-term-clicks')) return false;
        if (doc[INSTALLED]) return false;
        const base = script.getAttribute('data-ov-term-clicks') || CLICK_BASE;
        if (!clickBeaconUrl('x', base)) return false;
        doc[INSTALLED] = installClickBeacon(doc, { base });
        return true;
    }

    return { compile, find, linkHtml, linkDom, linkText, jsonLd, clickBeaconUrl, installClickBeacon, autoClicks, SKIP, LIMITS };
}));
