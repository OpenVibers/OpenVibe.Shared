/*!
 * link-names.js (openvibe-shared): a link that shows an address shows the site's own name (the owner, 12-18: "capitalize
 * and nicely format them based on how the branding of their website does it, eg GitHub instead of github or PayPal
 * instead of paypal … Same with OpenVibe links like openvibe.video -> OpenVibe.Video … everywhere globally").
 *
 *   OVLinkNames.nameFor('github.com')            'GitHub'   (null for a site it does not know)
 *   OVLinkNames.text('github.com/OpenVibers')    'GitHub.com/OpenVibers'; 'https://openvibe.video/x' → 'OpenVibe.Video/x'
 *   OVLinkNames.html(html)                       every <a>…</a> whose text is a bare address, renamed (server pages)
 *   OVLinkNames.mount(root)                      the same in the browser, now and for links added later (navbar.js)
 *   OVLinkNames.prose(text)                      generated or help text: 'openvibe.chat' → 'OpenVibe.Chat', 'Openvibe' → 'OpenVibe'
 *
 * Only a link's text changes, and only when the text is an address: words people wrote stay as written, and the href is
 * never touched. An address the table does not know stays as it is.
 * 12-23 (Ask 47): an address a page prints outside a link (a link card's site line) is marked data-ov-address and is
 * renamed the same way, by html() on a server and by mount() in a page.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else {
        root.OVLinkNames = factory();
        // In a page (navbar.js loads this on every site): rename now and as links arrive.
        if (typeof document !== 'undefined') {
            const go = () => root.OVLinkNames.mount(document);
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
        }
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    // Outside sites, as their own branding writes them. A host matches itself and its subdomains.
    const BRANDS = {
        'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'codeberg.org': 'Codeberg', 'paypal.com': 'PayPal', 'paypal.me': 'PayPal',
        'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'twitch.tv': 'Twitch', 'kick.com': 'Kick', 'discord.com': 'Discord', 'discord.gg': 'Discord',
        'x.com': 'X', 'twitter.com': 'Twitter', 'reddit.com': 'Reddit', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook',
        'linkedin.com': 'LinkedIn', 'bsky.app': 'Bluesky', 'mastodon.social': 'Mastodon', 'wikipedia.org': 'Wikipedia', 'wikidata.org': 'Wikidata',
        'cloudflare.com': 'Cloudflare', 'tailscale.com': 'Tailscale', 'npmjs.com': 'npm', 'nodejs.org': 'Node.js', 'docker.com': 'Docker',
        'openai.com': 'OpenAI', 'chatgpt.com': 'ChatGPT', 'anthropic.com': 'Anthropic', 'claude.ai': 'Claude', 'claude.com': 'Claude', 'grok.com': 'Grok',
        'x.ai': 'xAI', 'deepseek.com': 'DeepSeek', 'mistral.ai': 'Mistral', 'huggingface.co': 'Hugging Face', 'ollama.com': 'Ollama', 'openrouter.ai': 'OpenRouter',
        'google.com': 'Google', 'apple.com': 'Apple', 'microsoft.com': 'Microsoft', 'mozilla.org': 'Mozilla', 'developer.mozilla.org': 'MDN',
        'w3.org': 'W3C', 'stackoverflow.com': 'Stack Overflow', 'stripe.com': 'Stripe', 'bitwarden.com': 'Bitwarden', 'ovhcloud.com': 'OVHcloud',
        'coreweave.com': 'CoreWeave', 'vast.ai': 'Vast.ai', 'salad.com': 'Salad', 'foldingathome.org': 'Folding@home', 'boinc.berkeley.edu': 'BOINC',
        'robotstreamer.com': 'RobotStreamer', 'steamcommunity.com': 'Steam', 'store.steampowered.com': 'Steam', 'spotify.com': 'Spotify',
        'amazon.com': 'Amazon', 'ebay.com': 'eBay', 'etsy.com': 'Etsy', 'patreon.com': 'Patreon', 'ko-fi.com': 'Ko-fi', 'buymeacoffee.com': 'Buy Me a Coffee',
    };
    // Only registered first-party properties; an arbitrary openvibe.<tld> is not necessarily ours.
    // Public roots from the service/site catalogs, plus the three OpenVibe.Network doors.
    const OV_ROOTS = new Set(('actor blog bot cam casino chat codes community compare computer coupons deals design directory domains download ' +
        'email events exchange expert finance food fun games help homes host link live locker markets media meme my network news party pics quest ' +
        'rent report reviews run services space studio surf tips today tools tours trade video vip vision watch website wiki work zone').split(' '));
    const OURS = { 'git.openvibe.codes': 'OpenVibe Git', 'connect.openvibe.link': 'OpenVibe Connect', 'openre.stream': 'OpenRe.Stream', 'open.shoes': 'Open.Shoes' };
    const normalHost = (raw) => String(raw || '').toLowerCase().replace(/\.$/, '');
    const has = (table, key) => Object.prototype.hasOwnProperty.call(table, key);
    const ADDRESS = /^(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})((?:[/?#][^\s<>"]*)?)$/i;

    function ownedText(host) {
        if (has(OURS, host)) return OURS[host];
        const match = /^((?:[a-z0-9-]+\.)*)openvibe\.([a-z]+)$/.exec(host);
        if (!match || !OV_ROOTS.has(match[2])) return null;
        return match[1] + 'OpenVibe.' + match[2].charAt(0).toUpperCase() + match[2].slice(1);
    }

    function nameFor(rawHost) {
        const host = normalHost(rawHost).replace(/^www\./, '');
        const own = ownedText(host);
        if (own) return own;
        for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) if (has(BRANDS, h)) return BRANDS[h];
        return null;
    }

    /**
     * An address as its site writes it. Non-aliased subdomains keep their full name (docs.github.com →
     * docs.GitHub.com, api.openvibe.network → api.OpenVibe.Network). An external brand that is not the
     * address's name (npm on npmjs.com) leaves the address alone.
     */
    function domainText(rawHost) {
        let host = normalHost(rawHost);
        // A lone www. on a known homepage is conventional; it is not a reason to lose a nested subdomain.
        if (host.startsWith('www.')) {
            const bare = host.slice(4);
            if (has(OURS, bare) || has(BRANDS, bare) || (/^openvibe\.[a-z]+$/.test(bare) && OV_ROOTS.has(bare.slice(9)))) host = bare;
        }
        const own = ownedText(host);
        if (own) return own;
        for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
            if (!has(BRANDS, h)) continue;
            const dot = h.indexOf('.');
            const label = h.slice(0, dot), ending = h.slice(dot);
            const cased = BRANDS[h].replace(/\.[a-z]+$/i, '').replace(/[^A-Za-z0-9-]/g, '');
            if (cased.toLowerCase() !== label) return null;
            return host.slice(0, host.length - h.length) + cased + ending;
        }
        return null;
    }
    /** Keep the URL suffix byte-for-byte; only a sole root slash may be hidden in the label. */
    function text(raw) {
        const s = String(raw == null ? '' : raw);
        const t = s.trim();
        const m = ADDRESS.exec(t);
        if (!m) return s;
        const name = domainText(m[1]);
        if (!name) return s;
        const suffix = m[2] === '/' ? '' : m[2];
        return s.replace(t, () => name + suffix);
    }

    // Operates on server-rendered markup, not as a sanitizer. Match only complete, plain-text anchors,
    // skipping comments, raw text and attributes so markup-like words outside an actual link stay alone.
    const HTML_LINK = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)|(<([a-z][\w:-]*)(?=[\t\n\f\r >])((?:[^"'<>]|"[^"]*"|'[^']*')*)>)([^<]+)(<\/\3\s*>)|<\/?[a-z][\w:-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
    function hasHref(value) { return typeof value === 'string' && value.trim() !== ''; }

    /** A link with an href, or any element marked data-ov-address; data-ov-keep-text keeps either as written. */
    function eligibleAttrs(tag, attrs) {
        const tokens = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
        let href, hasAttr = false, address = false, m;
        while ((m = tokens.exec(attrs))) {
            const name = m[1].toLowerCase();
            if (name === 'data-ov-keep-text') return false;
            if (name === 'data-ov-address') address = true;
            if (name === 'href' && !hasAttr) { href = m[2] ?? m[3] ?? m[4]; hasAttr = true; }
        }
        return address || (tag.toLowerCase() === 'a' && hasHref(href));
    }

    function html(src) {
        return String(src == null ? '' : src).replace(HTML_LINK, (all, _raw, open, tag, attrs, inner, close) => {
            if (!open || !eligibleAttrs(tag, attrs)) return all;
            // The replacement inserts a trusted brand label; the original suffix stays in its HTML encoding.
            const named = text(inner);
            return named === inner ? all : open + named + close;
        });
    }

    // Words people did not type themselves (a generated summary, help copy): the brand reads OpenVibe and a bare
    // first-party address reads OpenVibe.Chat. Literals stay literal: code spans and fenced blocks, complete URLs
    // (scheme, www. or host with a path, query or fragment), Markdown link destinations, paths (/, ~/.config/openvibe),
    // packages and identifiers (openvibe-sdk, OPENVIBE_TOKEN, @openvibe, #openvibe, key=openvibe), mail addresses,
    // file names (openvibe.js) and any openvibe.<tld> that is not ours.
    const BRAND_WORD = /(^|[^\w.@/\\:#$=~-])((?:[a-z0-9-]+\.)*)openvibe(\.[a-z]+)?(?![\w@/\\=-]|[.:][\w-])/gi;
    function brandCase(part) {
        return part.replace(BRAND_WORD, (all, lead, sub, tld) => {
            if (!tld) return sub ? all : lead + 'OpenVibe';
            const root = tld.slice(1).toLowerCase();
            if (!OV_ROOTS.has(root)) return all;
            return lead + sub.toLowerCase() + 'OpenVibe.' + root.charAt(0).toUpperCase() + root.slice(1);
        });
    }
    // A complete URL is one literal up to the next space, so nothing in its query, fragment or path is cased; so is a
    // Markdown link destination (with its title) and a reference definition. A URL starts only after a non-word
    // character (the lead, kept in the prose), so a long word is tried once, not at every letter. Each gap of spaces
    // (with at most one line break) is taken whole, as a lookahead capture read back by number: a run of spaces is not
    // split between two gaps in every possible way, which took minutes on '](' and a thousand spaces.
    const gap = (n) => '(?=([ \\t]*(?:\\r?\\n[ \\t]*)?))\\' + n;
    const TITLE = '(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|\\((?:[^()\\\\]|\\\\.)*\\))';
    // A mail address is one literal too, its local part included (openvibe+support@example.com): a local part is made
    // only of characters the lead refuses (word, dot, plus, dash), so each run is tried from one place. A link's '](' is
    // only found here; linkEnd reads its destination, because a regular expression cannot count nested parentheses.
    const URL_LITERAL = new RegExp('(^|[^\\w+.-])((?:[a-z][a-z0-9+.-]*:\\/\\/[^\\s<>]*|mailto:[^\\s<>]+|www\\.[^\\s<>]+|' +
        '[\\w.+-]+@(?:[a-z0-9-]+\\.)+[a-z]{2,24}|' +
        '(?:[a-z0-9-]+\\.)+[a-z]{2,24}(?::\\d+)?(?:\\/[^\\s<>]*|[?#][^\\s<>]+)))|(\\]\\()|' +
        '(?:^|\\n)[ ]{0,3}\\[(?:[^\\]\\\\\\n]|\\\\.)+\\]:' + gap(4) + '(?:<[^<>\\n]*>|\\S+)', 'gi');
    const GAP = /[ \t]*(?:\r?\n[ \t]*)?/y;
    const TITLE_AT = new RegExp(TITLE, 'y');
    const ANGLE_AT = /<[^<>\n]*>/y;
    const skip = (re, s, i) => { re.lastIndex = i; return re.exec(s) ? re.lastIndex : -1; };
    // CommonMark's limit (cmark's too): a destination nests at most 32 parentheses deep. It also keeps the scan linear:
    // at any character, the '](' scans still running have different depths, so at most 33 of them read it.
    const DEST_DEPTH = 32;
    // The end of an inline link's '(destination "title")' whose '(' ends just before i, or -1 when it is not a link.
    function linkEnd(s, i) {
        const d = skip(GAP, s, i);
        let e = skip(ANGLE_AT, s, d);
        if (e >= 0) e = linkTail(s, e);
        if (e >= 0) return e;
        // A bare destination: no spaces, a backslash escapes the next character, parentheses balanced.
        let depth = 0, j = d;
        for (; j < s.length; j++) {
            const c = s[j];
            if (c === '\\' && j + 1 < s.length && !/[\n\r\u2028\u2029]/.test(s[j + 1])) { j++; continue; }
            if (c === '\\' || /\s/.test(c)) break;
            if (c === '(' && ++depth > DEST_DEPTH) return -1;
            if (c === ')' && depth-- === 0) break;
        }
        return depth > 0 ? -1 : linkTail(s, j);
    }
    function linkTail(s, j) {
        let k = skip(GAP, s, j);
        if (k > j) {
            const t = skip(TITLE_AT, s, k);
            if (t >= 0) k = skip(GAP, s, t);
        }
        return s[k] === ')' ? k + 1 : -1;
    }
    function caseText(part) {
        let out = '', at = 0, m;
        URL_LITERAL.lastIndex = 0;
        while ((m = URL_LITERAL.exec(part))) {
            let end = URL_LITERAL.lastIndex;
            if (m[3]) {
                end = linkEnd(part, end);
                if (end < 0) { URL_LITERAL.lastIndex = m.index + 1; continue; }
                URL_LITERAL.lastIndex = end;
            }
            const start = m.index + (m[2] ? m[1].length : 0);
            out += brandCase(part.slice(at, start)) + part.slice(start, end);
            at = end;
        }
        return out + brandCase(part.slice(at));
    }
    // Code as CommonMark reads it: a fence (``` or ~~~, three or more, up to four spaces in) runs to a closing line of
    // the same character at least as long, so shorter markers inside it stay code; an inline span opened by n backticks
    // closes at the next run of exactly n, across lines. An unclosed fence, or an unclosed run of three or more, keeps the
    // rest literal; an unclosed run of one or two is just backticks in the prose.
    // A fence can open inside a block quote ('> ~~~') or a list item ('- ~~~', '1. ~~~'), quotes first: each of its lines
    // then starts with the same '>' markers, its closing line may sit as far in as the item's content plus three, and the
    // first line without the markers ends the quote and with it the code (an unclosed fence in a quote ends there).
    // The markers are read one at a time with sticky expressions, never as one repeated group: spaces between two markers
    // could be split between them in every possible way, which took seconds on '>  ' twenty-five times.
    const QUOTE_MARK = / {0,3}>[ ]?/y;
    const LIST_MARK = / {0,3}(?:[-+*]|\d{1,9}[.)]) {1,4}/y;
    const FENCE_MARK = / {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/y;
    const skipAll = (re, s, i) => { let n = 0; for (let e; (e = skip(re, s, i)) >= 0; n++) i = e; return [i, n]; };
    function fenceEnd(s, at, quotes, indent, mark) {
        const close = new RegExp(' {0,' + (indent + 3) + '}' + (mark[0] === '`' ? '`' : '~') + '{' + mark.length + ',}[ \\t]*(?=\\r?\\n|$)', 'y');
        while (at < s.length) {   // s[at] is the line break before the next line
            let p = at + 1;
            for (let q = 0; q < quotes; q++) if ((p = skip(QUOTE_MARK, s, p)) < 0) return at + 1;
            at = s.indexOf('\n', p);
            if (at < 0) at = s.length;
            if (skip(close, s, p) >= 0) return at;
        }
        return s.length;
    }
    function codeEnd(s, i) {
        const lineStart = i === 0 || s[i - 1] === '\n';
        if (lineStart) {
            const [inQuote, quotes] = skipAll(QUOTE_MARK, s, i);
            const [inList] = skipAll(LIST_MARK, s, inQuote);
            FENCE_MARK.lastIndex = inList;
            const f = FENCE_MARK.exec(s);
            if (f) {
                let eol = s.indexOf('\n', inList);
                if (eol < 0) eol = s.length;
                return fenceEnd(s, eol, quotes, inList - inQuote, f[1]);
            }
        }
        if (s[i] !== '`') return -1;
        let n = 0;
        while (s[i + n] === '`') n++;
        const run = /`+/g;
        run.lastIndex = i + n;
        for (let r; (r = run.exec(s));) if (r[0].length === n) return run.lastIndex;
        return n >= 3 ? s.length : i + n;
    }
    /** Plain text in, plain text out (escape it afterwards as before); idempotent. */
    function prose(raw) {
        const s = String(raw == null ? '' : raw);
        let out = '', from = 0;
        for (let i = 0; i < s.length;) {
            if (s[i] === '\\' && s[i + 1] === '`') { i += 2; continue; }
            const atLine = i === 0 || s[i - 1] === '\n';
            if (s[i] !== '`' && !atLine) { i++; continue; }
            const end = codeEnd(s, i);
            if (end < 0) { i++; continue; }
            const code = s.slice(i, end);
            if (/^`{1,2}$/.test(code)) { i = end; continue; }   // an unclosed short run: backticks in the prose
            out += caseText(s.slice(from, i)) + code;
            from = i = end;
        }
        return out + caseText(s.slice(from));
    }

    const labels = new WeakMap();
    const SEL = 'a[href], [data-ov-address]';
    const isAnchor = (n) => n && n.nodeType === 1 && (n.localName === 'a' || n.hasAttribute('data-ov-address'));
    function fix(a) {
        if (!isAnchor(a) || a.hasAttribute('data-ov-keep-text') ||
            (!a.hasAttribute('data-ov-address') && !hasHref(a.getAttribute('href'))) ||
            Array.from(a.childNodes).some((n) => n.nodeType !== 3)) return;
        const before = a.textContent;
        if (labels.get(a) === before) return; // ignore our own observer notification
        const after = text(before);
        if (after !== before) { labels.set(a, after); a.textContent = after; }
        else labels.delete(a); // same node can be recycled with new prose or a new address
    }
    function mount(rootEl) {
        if (typeof document === 'undefined') return;
        const scope = rootEl || document;
        if (isAnchor(scope)) fix(scope);
        if (scope.querySelectorAll) scope.querySelectorAll(SEL).forEach(fix);
        if (typeof MutationObserver === 'undefined' || mount.watching) return;
        mount.watching = true;
        new MutationObserver((list) => {
            const changed = new Set();
            for (const m of list) {
                if (m.type === 'characterData') {
                    if (isAnchor(m.target.parentElement)) changed.add(m.target.parentElement);
                    continue;
                }
                if (isAnchor(m.target)) changed.add(m.target);
                if (m.type !== 'childList') continue;
                for (const n of m.addedNodes) {
                    if (isAnchor(n)) changed.add(n);
                    else if (n.nodeType === 1) n.querySelectorAll(SEL).forEach((a) => changed.add(a));
                }
            }
            for (const a of changed) if (a.isConnected) fix(a);
        }).observe(document.documentElement, {
            childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'data-ov-keep-text', 'data-ov-address'],
        });
    }

    return { nameFor, domainText, text, html, mount, prose, BRANDS, OURS, SEL };
}));
