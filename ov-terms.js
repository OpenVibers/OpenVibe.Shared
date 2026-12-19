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
 *   const m = OVTerms.compile(terms)            once per registry version (cache it: m.version)
 *   OVTerms.linkHtml(html, { matcher: m, self, density, sectionTag })  → { html, mentions }
 *   OVTerms.linkText(text, { matcher: m })      → [{ text } | { text, term }]   (chat lines: the caller escapes)
 *   OVTerms.jsonLd(mentions)                    → [{ '@type': 'DefinedTerm', name, url, description?, sameAs? }]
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
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.OVTerms = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const WORD = /[\p{L}\p{N}_]/u;
    const SKIP = new Set(['a', 'code', 'pre', 'kbd', 'samp', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'label',
        'blockquote', 'q', 'figcaption', 'script', 'style', 'textarea', 'select', 'option', 'svg', 'math', 'title']);
    const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const safeUrl = (u) => (/^https:\/\/[a-z0-9.-]+(?::\d+)?(\/[^\s"<>]*)?$/i.test(String(u || '')) || /^\/[^\s"<>]*$/.test(String(u || '')) ? String(u) : null);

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
        for (const t of terms || []) {
            if (!t || !t.id || !safeUrl(t.url)) continue;
            const names = [t.label, ...(Array.isArray(t.aliases) ? t.aliases : [])].map((x) => String(x || '').trim()).filter((x) => x.length >= 2);
            if (!names.length) continue;
            byId.set(String(t.id), { id: String(t.id), label: String(t.label || names[0]), url: safeUrl(t.url), summary: t.summary ? String(t.summary).slice(0, 200) : '',
                site: t.site || null, kind: t.kind || null, sameAs: t.sameAs || null, bareStart: !!t.bareStart });
            for (const name of new Set(names)) {
                const oneWord = !/\s/.test(name);
                add(name.toLowerCase(), { id: String(t.id), name, len: [...name].length, exact: oneWord });
            }
        }
        // failure links, breadth first
        const queue = [];
        for (const [, s] of goto[0]) { fail[s] = 0; queue.push(s); }
        while (queue.length) {
            const r = queue.shift();
            for (const [ch, s] of goto[r]) {
                queue.push(s);
                let f = fail[r];
                while (f && !goto[f].has(ch)) f = fail[f];
                const g = goto[f].get(ch);
                fail[s] = g !== undefined && g !== s ? g : 0;
                out[s] = out[s].concat(out[fail[s]]);
            }
        }
        return { version: version || `n${byId.size}`, byId, goto, fail, out, size: byId.size };
    }

    /** Every acceptable match in a string, longest first where they overlap: [{ start, end, term }] (code-unit offsets). */
    function find(text, matcher) {
        if (!matcher || !matcher.size || !text) return [];
        const chars = [...text];
        const offs = [];   // char index → code-unit offset
        let o = 0;
        for (const c of chars) { offs.push(o); o += c.length; }
        offs.push(o);
        const lower = chars.map((c) => c.toLowerCase());
        const hits = [];
        let s = 0;
        for (let i = 0; i < lower.length; i++) {
            const ch = lower[i];
            while (s && !matcher.goto[s].has(ch)) s = matcher.fail[s];
            s = matcher.goto[s].get(ch) || 0;
            for (const p of matcher.out[s]) {
                const a = i - p.len + 1, b = i + 1;
                if (a < 0) continue;
                if (a > 0 && WORD.test(chars[a - 1])) continue;
                if (b < chars.length && WORD.test(chars[b])) continue;
                const got = chars.slice(a, b).join('');
                if (p.exact && got !== p.name) continue;
                const term = matcher.byId.get(p.id);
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

    /**
     * Link the terms in an HTML fragment. A tiny tokenizer: tags pass through unchanged, text outside the skipped
     * elements is matched. Returns the new HTML and the terms it linked (for JSON-LD), in order of first link.
     */
    function linkHtml(html, { matcher, self = null, density = 60, sectionTag = 'h2', max = 40 } = {}) {
        const src = String(html || '');
        if (!matcher || !matcher.size || !src) return { html: src, mentions: [] };
        const outParts = [];
        const stack = [];
        let skipDepth = 0;
        let linkedInSection = new Set();
        const mentioned = new Map();
        let words = 0, lastLinkAt = -Infinity, links = 0;
        const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>|[^<]+|</g;
        let m;
        while ((m = re.exec(src))) {
            const tok = m[0];
            if (tok.startsWith('<!--')) { outParts.push(tok); continue; }
            if (m[1]) {
                const tag = m[1].toLowerCase();
                const closing = tok[1] === '/';
                const selfClosing = /\/>$/.test(tok) || VOID.has(tag);
                if (!closing && !selfClosing) {
                    const skip = SKIP.has(tag) || /\sdata-ov-noterms\b/i.test(tok);
                    stack.push({ tag, skip });
                    if (skip) skipDepth++;
                    if (tag === sectionTag) linkedInSection = new Set();
                } else if (closing) {
                    for (let i = stack.length - 1; i >= 0; i--) {
                        if (stack[i].tag === tag) {
                            for (let j = stack.length - 1; j >= i; j--) if (stack[j].skip) skipDepth--;
                            stack.length = i;
                            break;
                        }
                    }
                }
                outParts.push(tok);
                continue;
            }
            const text = tok;
            if (skipDepth > 0 || links >= max) { outParts.push(text); words += (text.match(/\S+/g) || []).length; continue; }
            // entities stay as they are: match on the raw text, which only ever differs inside an entity
            const hits = find(text, matcher);
            let last = 0, built = '';
            let cur = 0, curWords = 0;   // words counted incrementally, only for hits that pass the cheap checks
            for (const h of hits) {
                const t = h.term;
                if (links >= max || linkedInSection.has(t.id) || isSelf(t, self)) continue;
                curWords += (text.slice(cur, h.start).match(/\S+/g) || []).length;
                cur = h.start;
                const wordsBefore = words + curWords;
                if (wordsBefore - lastLinkAt < density) continue;
                if (/&[a-z#0-9]*$/i.test(text.slice(0, h.start))) continue;   // inside an entity
                built += text.slice(last, h.start) + anchor(t, text.slice(h.start, h.end));
                last = h.end;
                linkedInSection.add(t.id);
                lastLinkAt = wordsBefore;
                links++;
                if (!mentioned.has(t.id)) mentioned.set(t.id, t);
            }
            built += text.slice(last);
            outParts.push(built);
            words += (text.match(/\S+/g) || []).length;
        }
        return { html: outParts.join(''), mentions: [...mentioned.values()] };
    }

    /** Spans for a plain-text line (a chat message): each term at most once; the caller escapes and draws. */
    function linkText(text, { matcher, self = null } = {}) {
        const src = String(text || '');
        const hits = find(src, matcher);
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

    return { compile, find, linkHtml, linkText, jsonLd, SKIP };
}));
