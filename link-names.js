/*!
 * link-names.js (openvibe-shared): a link that shows an address shows the site's own name (the owner, 12-18: "capitalize
 * and nicely format them based on how the branding of their website does it, eg GitHub instead of github or PayPal
 * instead of paypal … Same with OpenVibe links like openvibe.video -> OpenVibe.Video … everywhere globally").
 *
 *   OVLinkNames.nameFor('github.com')            'GitHub'   (null for a site it does not know)
 *   OVLinkNames.text('github.com/OpenVibers')    'GitHub.com/OpenVibers'; 'https://openvibe.video/x' → 'OpenVibe.Video/x'
 *   OVLinkNames.html(html)                       every <a>…</a> whose text is a bare address, renamed (server pages)
 *   OVLinkNames.mount(root)                      the same in the browser, now and for links added later (navbar.js)
 *
 * Only a link's text changes, and only when the text is an address: words people wrote stay as written, and the href is
 * never touched. An address the table does not know stays as it is.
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
    // OpenVibe's own: openvibe.<site> is OpenVibe.<Site>; a few hosts have names of their own.
    const OURS = { 'git.openvibe.codes': 'OpenVibe Git', 'connect.openvibe.link': 'OpenVibe Connect', 'openre.stream': 'OpenRe.Stream', 'open.shoes': 'Open.Shoes' };
    const cap = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w);

    function nameFor(rawHost) {
        const host = String(rawHost || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
        if (!host) return null;
        if (OURS[host]) return OURS[host];
        const ov = /^(?:[a-z0-9-]+\.)*openvibe\.([a-z]+)$/.exec(host);
        if (ov) return `OpenVibe.${cap(ov[1])}`;
        for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) if (BRANDS[h]) return BRANDS[h];
        return null;
    }

    const ADDRESS = /^(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(\/[^\s<>"]*)?$/i;
    /**
     * An address as its site writes it. OpenVibe's own read as their names (openvibe.video → OpenVibe.Video). Another
     * site keeps the shape of an address with its name cased and its ending as it is (12-18, the owner: "don't
     * capitalize the extension"): github.com → GitHub.com, docs.github.com → docs.GitHub.com. A brand that is not the
     * address's name (npm on npmjs.com) leaves the address alone.
     */
    function domainText(rawHost) {
        const host = String(rawHost || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
        if (OURS[host] || /^(?:[a-z0-9-]+\.)*openvibe\.[a-z]+$/.test(host)) return nameFor(host);
        for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
            const brand = BRANDS[h];
            if (!brand) continue;
            const dot = h.indexOf('.');
            const label = h.slice(0, dot), ending = h.slice(dot);
            const cased = brand.replace(/\.[a-z]+$/i, '').replace(/[^A-Za-z0-9-]/g, '');
            if (cased.toLowerCase() !== label) return null;
            return host.slice(0, host.length - h.length) + cased + ending;
        }
        return null;
    }
    /** The name for an address written as link text, keeping its path; anything else comes back unchanged. */
    function text(raw) {
        const s = String(raw == null ? '' : raw);
        const t = s.trim();
        const m = ADDRESS.exec(t);
        if (!m) return s;
        const name = domainText(m[1]);
        if (!name) return s;
        const path = (m[2] || '').replace(/\/+$/, '');
        return s.replace(t, name + path);
    }

    /** Server pages: rename the text of every link whose text is a bare address. */
    function html(src) {
        return String(src == null ? '' : src).replace(/(<a\b[^>]*>)([^<]+)(<\/a>)/gi, (all, open, inner, close) => {
            const decoded = inner.replace(/&amp;/g, '&');
            const named = text(decoded);
            return named === decoded ? all : open + named.replace(/&/g, '&amp;').replace(/</g, '&lt;') + close;
        });
    }

    /** The browser: rename now and as links arrive (chat lines, feeds); text-only links only. */
    function fix(a) {
        if (!a || a.childElementCount || a.hasAttribute('data-ov-keep-text')) return;
        const before = a.textContent;
        const after = text(before);
        if (after !== before) a.textContent = after;
    }
    function mount(rootEl) {
        if (typeof document === 'undefined') return;
        const scope = rootEl || document;
        scope.querySelectorAll('a[href]').forEach(fix);
        if (typeof MutationObserver === 'undefined' || mount.watching) return;
        mount.watching = true;
        new MutationObserver((list) => {
            for (const m of list) for (const n of m.addedNodes) {
                if (n.nodeType !== 1) continue;
                if (n.tagName === 'A') fix(n);
                else if (n.querySelectorAll) n.querySelectorAll('a[href]').forEach(fix);
            }
        }).observe(document.documentElement, { childList: true, subtree: true });
    }

    return { nameFor, domainText, text, html, mount, BRANDS, OURS };
}));
