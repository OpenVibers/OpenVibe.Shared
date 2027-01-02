// ═══════════════════════════════════════════════════════════════
// OpenVibe — Notification UI Client (shared across every OpenVibe site)
//
// One store (openvibe.network) → one bell everywhere. This file renders the bell + its panel, toasts, a full-page
// inbox, and handles Web Push subscription.
//
// Usage: <script src="https://openvibe.network/shared/notification-ui.js"></script>
//        OpenVibeNotifications.init({ token, apiBase, swPath, onAction })
//        OpenVibeNotifications.createBell(mountEl)
//        OpenVibeNotifications.renderInbox(containerEl)      // full-page inbox
//
// Reads: GET /api/notifications?limit&offset&unread_only&tab&q&since
//        GET /api/notifications/unread-count, /unread-by-tab (the counts on the bell's tabs)
// Realtime (init({ realtime: true }), off by default): notification-live.js, loaded from beside this file, hears the
//        person's network.notification.created over OpenVibe.Events with a ticket from POST /api/v1/realtime/ticket;
//        each event or gap re-reads the count; the person's network.feed.seen (a look at the Feed on any device) is
//        passed on as the document event openvibe-feed-seen { seen_at } for the menu. Polling stays: every 15 s without a stream, every 2 min with one.
// Writes: POST /:id/read, /read-batch, /read-all, /:id/dismiss, /api/push/{subscribe,unsubscribe}
// Keyed notices (M28): a server-updated row carries notif_key, count, first_at/last_at and state;
//        the row shows its sightings count and last update, a resolved one reads settled, and its menu
//        mutes/unmutes the key (GET /mutes, POST /mute|unmute) — repeated sightings then never surface.
//
// Notifications 2.0 (2026-10-28, the owner's screenshot of three alert toasts drawn over the open menu):
//   • a toast is an opaque, themed card: a line glyph for its category (never an emoji) or the sender's avatar with
//     the glyph as a badge, a one-line title, at most two lines of text, chips, up to two actions, a timeout bar;
//   • toasts never draw over an open menu, panel or dialog: they wait (timers paused) and show when it closes;
//   • phones show one at a time under the bar (with "+N more" and swipe to dismiss), desktops up to three at the
//     bottom right;
//   • the same notice arriving again within 15 minutes joins the card that is showing (a count, site chips);
//   • operator alerts (OPERATOR_ALERT, or rich_content.kind "ops_alert") read as System cards: "Browser check
//     failed · events · release 80b7955", a status link, and the fix command behind a copy button in the bell —
//     never raw shell text in the body;
//   • the ✦ beside the bell (4.31.0, desktop) opens the Action Center (action-center.js, loaded from beside this file
//     on the first click): every agent task in one place; on phones the bell's Agents tab links to it;
//   • the bell (4.30.0) is a 420 px popover on desktop and a full-height sheet on phones: tabs (All · Mentions · Live ·
//     Deals & alerts · System · Agents) counted by Network's unread-by-tab, an Unread filter, day headers, thumbnails,
//     unread dots and grouped repeats; on touch screens a row swipes right to read and left to clear.
// ═══════════════════════════════════════════════════════════════

(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovNetworkAsset(input) {
        return ovNetworkQuiet() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }


    const POLL_INTERVAL = 15_000;
    const REALTIME_POLL = 120_000;   // with an open realtime stream the poll is only a safety net (reads made on other sites)
    const SELF_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const PAGE_SIZE = 30;
    const TOAST_DURATION = { low: 0, normal: 5200, high: 8000, critical: 0 }; // 0 = sticky
    const MAX_TOASTS = 3;            // desktop; phones show one and count the rest
    const GROUP_WINDOW = 15 * 60 * 1000;
    const SOUNDS = { normal: 'notification.mp3', high: 'notification-high.mp3', critical: 'notification-alarm.mp3' };
    const CATEGORY_LABELS = {
        stream: 'Live', social: 'Social', chat: 'Chat', game: 'Games', economy: 'Vibes & deals',
        achievement: 'Achievements', service: 'Services', moderation: 'Moderation', system: 'System', admin: 'Announcements',
    };
    const SERVICE_LABELS = {
        live: 'Live', tools: 'Tools', games: 'Games', media: 'Media', network: 'Network', host: 'Host', deals: 'Deals', coupons: 'Coupons', trade: 'Trade', chat: 'Chat',
        actor: 'AI', watch: 'Watch', connect: 'Connect', link: 'Link', community: 'Community', billing: 'Wallet', blog: 'Blog', design: 'Design', ai: 'AI', events: 'Events',
    };

    // Line glyphs (24×24, stroked like the open-loop mark): one per kind of notice.
    // BEGIN REGISTRY NOTIFICATION KINDS — generated by scripts/build-control-glyphs.js
    const GLYPH = {
        live: '<circle cx="12" cy="12" r="2"/><path d="M8.6 8.45a4.9 4.9 0 0 0 0 7.1M15.4 8.45a4.9 4.9 0 0 1 0 7.1M6.3 6.05a8.1 8.1 0 0 0 0 11.9M17.7 6.05a8.1 8.1 0 0 1 0 11.9"/>',
        people: '<circle cx="9.2" cy="7.9" r="3"/><path d="M3.6 19.1c0-3.1 2.6-5.1 5.6-5.1s5.6 2.1 5.6 5.1M15.7 5a3 3 0 0 1 0 5.9M17.6 14.3c1.8 0.6 2.8 2.3 2.8 4.8"/>',
        chat: '<path d="M3.8 4.3h16.8v11.7H8l-4.2 4.2Z"/>',
        game: '<rect x="3.7" y="7.2" width="16.7" height="9.7" rx="4.4"/><path d="M7.6 10.7v2.7M6.4 12h2.7M15.1 11.6h0M17.4 12.9h0"/>',
        coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2-.4-2.5-1.2M12 6.5v11"/>',
        tag: '<path d="M3.8 11.2V3.8h7.4l9.3 9.3l-7.4 7.4Z"/><circle cx="8" cy="8" r="1.2"/>',
        trophy: '<path d="M7.9 4h8.4v5.2a4.1 4.1 0 0 1-8.4 0ZM7.9 6.1H4.7a3.2 3.2 0 0 0 3.2 4.1M16.2 6.1h3.2a3.2 3.2 0 0 1-3.2 4.1M12 13.4v4.1M7.9 20.8h8.4"/>',
        shield: '<path d="M12 3.7L5.5 6.6v5.6c0 4.1 2.8 7.1 6.5 8.4c3.7-1.3 6.5-4.2 6.5-8.4V6.6Z"/>',
        gear: '<path d="M10.45 5.74L10.67 3.62A8.48 8.48 0 0 1 13.33 3.62L13.55 5.74A6.45 6.45 0 0 1 15.33 6.47L16.98 5.14A8.48 8.48 0 0 1 18.86 7.02L17.53 8.67A6.45 6.45 0 0 1 18.26 10.45L20.38 10.67A8.48 8.48 0 0 1 20.38 13.33L18.26 13.55A6.45 6.45 0 0 1 17.53 15.33L18.86 16.98A8.48 8.48 0 0 1 16.98 18.86L15.33 17.53A6.45 6.45 0 0 1 13.55 18.26L13.33 20.38A8.48 8.48 0 0 1 10.67 20.38L10.45 18.26A6.45 6.45 0 0 1 8.67 17.53L7.02 18.86A8.48 8.48 0 0 1 5.14 16.98L6.47 15.33A6.45 6.45 0 0 1 5.74 13.55L3.62 13.33A8.48 8.48 0 0 1 3.62 10.67L5.74 10.45A6.45 6.45 0 0 1 6.47 8.67L5.14 7.02A8.48 8.48 0 0 1 7.02 5.14L8.67 6.47A6.45 6.45 0 0 1 10.45 5.74Z"/><circle cx="12" cy="12" r="2.4"/>',
        grid: '<rect x="3.5" y="3.5" width="7.4" height="7.4" rx="1.6"/><rect x="13.1" y="3.5" width="7.4" height="7.4" rx="1.6"/><rect x="3.5" y="13.1" width="7.4" height="7.4" rx="1.6"/><rect x="13.1" y="13.1" width="7.4" height="7.4" rx="1.6"/>',
        pulse: '<path d="M19 12.3c-1.7 3.6-7 6.7-7 6.7s-5.3-3.1-7-6.7M4.3 9.7A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.7 2.2"/><path d="M3.5 11.9h4l1.3-2.2l2.2 4.5l1.8-3.1h7.6"/>',
        check: '<path d="M3.7 12.1l5.4 5.4L20.4 6.1"/>',
        bell: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/>',
        key: '<circle cx="8.1" cy="15.9" r="4.3"/><path d="M11.1 12.9l9.4-9.4M16.8 7.3l3.2 3.2M14.6 9.4l2.2 2.2"/>',
        spark: '<path d="M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z"/>',
        agent: '<rect x="5.4" y="8.3" width="13.2" height="10.4" rx="2.8"/><path d="M12 4.6v3.8M9.2 13.1h0M14.8 13.1h0M9.6 16.4h4.7M3.5 13.1v1.9M20.5 13.1v1.9"/>',
        eye: '<path d="M3.5 12S6.6 6.2 12 6.2S20.5 12 20.5 12S17.4 17.8 12 17.8S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="2.7"/>',
        screen: '<rect x="3.5" y="4.5" width="17" height="11.3" rx="1.9"/><path d="M8.2 19.7h7.6M12 15.9v3.8"/>',
        bellSolid: '<path d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v0.37a5.9 5.9 0 0 1 4.59 5.71v3.28c0 0.75 0.28 1.5 0.84 2.06l0.84 0.94a1.03 1.03 0 0 1 -0.75 1.78H4.98a1.03 1.03 0 0 1 -0.75 -1.78l0.84 -0.94c0.56 -0.56 0.84 -1.31 0.84 -2.06v-3.28a5.9 5.9 0 0 1 4.59 -5.71v-0.37A1.5 1.5 0 0 1 12 2.5ZM9.47 18.97h5.05a2.53 2.53 0 0 1 -5.05 0Z"/>',
    };
    // END REGISTRY NOTIFICATION KINDS
    const SERVICE_GLYPH = { actor: 'agent', watch: 'eye', connect: 'screen', link: 'screen', billing: 'coin' };
    const TYPE_GLYPH = { WELCOME: 'spark', AGENT_TASK_DONE: 'agent', AGENT_TASK_FAILED: 'agent', AGENT_NEEDS_YOU: 'agent' };
    const CATEGORY_GLYPH = { stream: 'live', social: 'people', chat: 'chat', game: 'game', economy: 'coin', achievement: 'trophy', moderation: 'shield', system: 'gear', service: 'grid', admin: 'bell' };
    const TONE = {
        live: 'var(--live-red, #e5484d)', danger: 'var(--live-red, #e5484d)', warn: 'var(--warning, #f5a524)', ok: 'var(--success, #30a46c)',
        gold: 'var(--gold, #e3b341)', accent: 'var(--accent, #3b82f6)', muted: 'var(--text-secondary, #a0a0ab)',
    };
    const CATEGORY_TONE = { stream: 'live', social: 'accent', chat: 'accent', game: 'accent', economy: 'gold', achievement: 'gold', moderation: 'warn', system: 'muted', service: 'accent', admin: 'accent' };
    // The bell's tabs. Network defines what each holds (server/notifications/tabs.js, ?tab= and /unread-by-tab).
    // 4.286.0 (the owner, 11-16: an agent's notice under both "Deals & alerts" and Agents: "it should just be deals … make
    // it actually filter this … categorize it in a way that makes cohesive sense"): one home each (Network decides, first
    // claim wins), People for what people do (mentions, replies, messages, follows, shares), Deals for deals. Ids unchanged.
    // 4.317.0 (the owner's phone, 11-18: "shorten to AI"): the agents' tab says AI.
    const TABS = [['all', 'All'], ['mentions', 'People'], ['agents', 'AI'], ['live', 'Live'], ['alerts', 'Deals'], ['system', 'System']];
    // 4.260.0 (the owner, 11-15: "more minimalist … use more icons"): each tab says what it holds with its glyph too.
    const TAB_GLYPH = { all: 'bell', mentions: 'people', live: 'live', alerts: 'tag', system: 'pulse', agents: 'agent' };
    const TAB_EMPTY = {
        all: ['No notifications yet', 'When something happens across OpenVibe, it lands here.'],
        mentions: ['Nothing from people yet', 'Mentions, replies, messages, new followers and what people share with you show here.'],
        live: ['Nobody has gone live yet', 'When someone you follow goes live, it shows here.'],
        alerts: ['No deals yet', 'The deal, coupon, price and trade watches you set tell you here.'],
        system: ['Nothing from the system', 'Sign-ins, security notices and announcements show here.'],
        agents: ['No agent work yet', 'When an agent needs your approval or finishes a task, it shows here.'],
    };

    let _config = { token: null, apiBase: 'https://openvibe.network', scopes: null, soundBase: 'https://openvibe.live/assets/sounds', swPath: '/openvibe-sw.js', onAction: null, inboxUrl: null };
    let _pollTimer = null;
    let _lastSeenAt = null;       // newest created_at we have toasted / seen
    let _unreadCount = 0;
    let _msgs = 0;   // new messages (navbar.js setMessages): on the bell's badge with the notifications, never in the list's own count
    let _toastContainer = null;
    let _panelEl = null;
    let _bellEl = null;
    let _audioCache = {};
    let _preferences = { enabled: true, sound: true, toasts: true, muted_categories: [] };
    let _channel = null;          // BroadcastChannel for same-origin tab sync
    let _live = null;             // OVNotificationLive feed (realtime on)
    let _lastPoll = 0;
    let _soon = null; let _soonAll = false;
    const _views = new Map();     // container → view state (panel + inboxes)
    const _queue = [];            // toast cards waiting for a free screen (a menu open, or a phone already showing one)
    let _menuOpen = false;        // the OpenVibe menu (search.js) says so through its 'openvibe-menu' event

    // ── Styles ──────────────────────────────────────────────
    function injectStyles() { cssLink('openvibe-notif-styles', 'notification-ui.css', NOTIFY_REV['notification-ui.css']); }

    // ── Helpers ─────────────────────────────────────────────
    function esc(v) {
        if (v == null) return '';
        return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function richOf(n) {
        const rc = n && (n.rich_content ?? n.richContent);
        if (!rc) return {};
        if (typeof rc === 'object') return rc;
        try { return JSON.parse(rc) || {}; } catch { return {}; }
    }
    function urlOf(n) { return (n && n.url) || richOf(n).url || null; }
    function isRead(n) { return !!(n && (n.is_read === 1 || n.is_read === true || n.read === true)); }
    function parseDate(v) {
        if (!v) return null;
        // SQLite "YYYY-MM-DD HH:MM:SS" is UTC without a zone marker.
        const s = String(v);
        const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
        return isNaN(d.getTime()) ? null : d;
    }
    function timeAgo(v) {
        const d = parseDate(v); if (!d) return '';
        const diff = (Date.now() - d.getTime()) / 1000;
        if (diff < 45) return 'just now';
        if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))} min ago`;
        if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
        if (diff < 604800) return `${Math.floor(diff / 86400)} d ago`;
        return d.toLocaleDateString();
    }
    /** "Today", "Yesterday", a weekday this week, else the date: the list's day headers. */
    function dayLabel(v) {
        const d = parseDate(v); if (!d) return 'Earlier';
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const day = new Date(d.getTime()); day.setHours(0, 0, 0, 0);
        const days = Math.round((start - day) / 86400000);
        if (days <= 0) return 'Today';
        if (days === 1) return 'Yesterday';
        if (days < 7) { try { return d.toLocaleDateString(undefined, { weekday: 'long' }); } catch { return 'This week'; } }
        try { return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return 'Earlier'; }
    }
    function inboxUrl() {
        if (_config.inboxUrl) return _config.inboxUrl;
        try { return new URL('/notifications', _config.apiBase).toString(); } catch { return 'https://openvibe.network/notifications'; }
    }
    function navigateTo(url) {
        if (!url) return;
        try {
            const u = new URL(url, window.location.href);
            window.location.href = u.toString();
        } catch { window.location.href = url; }
    }
    const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    function isPhone() {
        try { return !!(root.matchMedia && root.matchMedia('(max-width: 640px)').matches); } catch { return false; }
    }

    // ── What a notification says (one presentation for toasts and the list) ─────
    /** OpenVibeBrowserCheckFailed → "Browser check failed". */
    function humanize(name) {
        const s = String(name || '').replace(/^OpenVibe(?=[A-Z])/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
        return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Alert';
    }
    function isOpsAlert(n, rich) { return !!n && (n.type === 'OPERATOR_ALERT' || rich.kind === 'ops_alert'); }
    /**
     * An operator alert, from its structured fields (rich_content.kind "ops_alert": name, state, severity, sites,
     * release, summary, command) or, for older notices, read out of its title and message.
     */
    function presentOps(n, rich) {
        const title = String(n.title || '');
        const m = /^(Alert|Still firing|Resolved):\s*(.+)$/i.exec(title);
        const state = rich.state || (m ? (m[1].toLowerCase() === 'resolved' ? 'resolved' : (m[1].toLowerCase() === 'still firing' ? 'reminded' : 'firing')) : 'firing');
        const name = rich.name || (m ? m[2] : title);
        const raw = String(n.message || '');
        const command = rich.command || ((/run:\s*(sudo [^;]+?)(?:\.\s|;|\.$|$)/.exec(raw) || [])[1]) || null;
        const sites = Array.isArray(rich.sites) && rich.sites.length ? rich.sites.slice(0, 6)
            : [...new Set(((raw.match(/(?:^|\.\s+)([a-z0-9][a-z0-9.-]{1,30}):\s/g) || []).map(s => s.replace(/^\.\s+/, '').replace(/:\s$/, ''))))].slice(0, 6);
        const release = rich.release || ((/release ([0-9a-f]{7,40})/i.exec(raw) || [])[1] || null);
        const failing = (/\((\d+) failing check/i.exec(raw) || [])[1];
        let summary = rich.summary || raw
            .replace(/run:\s*sudo [^;]+?(?:\.\s|;|\.$|$)/g, '')
            .replace(/Firing since [^.]+\.?/g, '')
            .replace(/(?:^|\.\s+)[a-z0-9][a-z0-9.-]{1,30}:\s/g, ' ')
            .replace(/\s+/g, ' ').trim();
        if (release || failing) summary = [release ? `Release ${String(release).slice(0, 7)}` : null, failing ? `${failing} failing check${failing === '1' ? '' : 's'}` : null].filter(Boolean).join(' · ');
        const severity = rich.severity || (n.priority === 'critical' ? 'critical' : n.priority === 'high' ? 'warning' : 'info');
        const tone = state === 'resolved' ? 'ok' : severity === 'critical' ? 'danger' : 'warn';
        // Keyed identity applies here too (01:52): an operator alert carrying a key folds
        // only with itself under (service, key), never with a distinct alert sharing a label.
        const keyedKey = n.notif_key != null ? String(n.notif_key) : (n.key != null ? String(n.key) : null);
        return {
            kind: 'ops', key: keyedKey != null ? ['keyed', n.service || '', keyedKey].join('\u0001') : `ops:${name}:${state === 'resolved' ? 'resolved' : 'open'}`, tone, glyph: state === 'resolved' ? 'check' : 'pulse',
            // A sender that wrote its own title and summary (rich_content.title / .summary) is shown as written: the
            // humanizer lowercased "Porkbun secret API key saved" and "OpenVibe.Domains" ("Ai settings changed: open
            // vibe.domains", 12-05).
            title: typeof rich.title === 'string' && rich.title ? rich.title.slice(0, 120)
                : (state === 'resolved' ? 'Resolved: ' : state === 'reminded' ? 'Still failing: ' : '') + humanize(name),
            message: (typeof rich.title === 'string' && rich.title && typeof rich.summary === 'string' ? rich.summary : summary).slice(0, 220), chips: sites, severity: state === 'resolved' ? 'resolved' : severity, command,
            label: 'System', url: rich.runbook_url || urlOf(n), actionLabel: 'Open status',
        };
    }
    // JSON in a message (a watch sends a feed entry, cut short): its title and summary, never code.
    function readableMessage(raw) {
        const s = String(raw || '').trim();
        if (!/^[{[]\s*"/.test(s)) return s;
        const field = (name) => {
            const m = new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(s);
            if (!m) return '';
            try { return JSON.parse(`"${m[1].replace(/\\$/, '')}"`); } catch { return m[1]; }
        };
        const title = field('title') || field('name');
        const summary = field('summary') || field('description');
        return [title, summary].filter(Boolean).join(' — ').replace(/\s+/g, ' ').trim();
    }
    const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
    // What kind of step it is, as a label (a noun, so it never reads as a button).
    const ASK_CHIP = { approve: 'Approval', confirm: 'Approval', answer: 'Question', choose: 'Choice', pick: 'Choice', review: 'Review', 'sign in': 'Sign-in', 'log in': 'Sign-in' };
    // An agent's notice: the task, not its wording ("Done: x" → x; "approve: step (task)" → step + chip).
    function agentText(n, rich) {
        const t = String(n.type || '');
        let msg = String(n.message || '').trim();
        const chips = [];
        if (t === 'AGENT_TASK_DONE') msg = rich.task_title || msg.replace(/^Done:\s*/i, '');
        else if (t === 'AGENT_TASK_FAILED') msg = rich.task_title ? `${rich.task_title}${rich.detail ? ` — ${rich.detail}` : ''}` : msg.replace(/^Not finished:\s*/i, '');
        else if (t === 'AGENT_NEEDS_YOU') {
            if (rich.step) msg = String(rich.step);
            else if (/\)$/.test(msg) && msg.lastIndexOf(' (') > 0) msg = msg.slice(0, msg.lastIndexOf(' ('));
            const m = /^(approve|answer|confirm|choose|pick|review|sign in|log in)\s*:\s*/i.exec(msg);
            const k = (m ? m[1] : String(rich.kind || '')).toLowerCase();
            if (m) msg = msg.slice(m[0].length);
            if (ASK_CHIP[k]) chips.push(ASK_CHIP[k]);
        }
        return { message: cap(msg.trim()), chips };
    }
    function present(n) {
        const rich = richOf(n);
        if (isOpsAlert(n, rich)) return presentOps(n, rich);
        const cat = n.category || 'system';
        const t = String(n.type || '');
        const agent = /^AGENT_/.test(t);
        const glyph = /DEAL|COUPON|PRICE|TRADE/.test(t) ? 'tag' : /CONFIRM|APPROV|SECUR|SIGN/.test(t) ? 'key'
            : (TYPE_GLYPH[t] || SERVICE_GLYPH[n.service] || CATEGORY_GLYPH[cat] || 'bell');
        const tone = n.priority === 'critical' ? 'danger'
            : t === 'AGENT_TASK_DONE' ? 'ok' : t === 'AGENT_TASK_FAILED' ? 'warn' : (CATEGORY_TONE[cat] || 'accent');
        const said = agent ? agentText(n, rich) : { message: readableMessage(n.message), chips: [] };
        const chips = said.chips.concat(Array.isArray(rich.chips) ? rich.chips.filter(c => typeof c === 'string') : []).slice(0, 4);
        // A keyed notice folds only with itself (22:04): its group identity is (service, key), so
        // two distinct alerts that share type and title never collapse into one row.
        const keyedKey = n.notif_key != null ? String(n.notif_key) : (n.key != null ? String(n.key) : null);
        return {
            kind: 'plain', key: keyedKey != null ? ['keyed', n.service || '', keyedKey].join('\u0001') : [t, n.title || '', n.service || '', cat, rich.task_id || ''].join('\u0001'), tone, glyph,
            title: String(n.title || ''), message: said.message, chips, severity: null, command: null,
            label: SERVICE_LABELS[n.service] || (n.service && n.service !== 'network' ? n.service : '') || CATEGORY_LABELS[cat] || '',
            url: urlOf(n), actionLabel: null,
        };
    }
    function avatarOf(n) {
        const rich = richOf(n);
        const img = n.sender_avatar || (rich.agent && rich.agent.avatar_url) || rich.thumbnail || (rich.user && rich.user.avatar_url);
        return img && /^https?:\/\//.test(String(img)) ? String(img) : null;
    }
    // Item 124: a notice that names a person (rich_content.user) who has no picture shows the drawing of their name where
    // the page has faces 'names' (navbar.js OV.face, faces.js decides): their letter until the drawing is here.
    const FACED = new Map();
    function faceOf(n) {
        const u = richOf(n).user, de = typeof document !== 'undefined' && document.documentElement;
        if (!u || typeof u.username !== 'string' || !u.username || u.is_bot || u.is_anon || !de || de.getAttribute('data-ov-faces') !== 'names') return null;
        FACED.set(u.username, u);
        return u.username;
    }
    function paintFaces(scope) {
        if (scope && root.OV && typeof root.OV.face === 'function') scope.querySelectorAll('[data-ovn-who]:not([data-ov-face])').forEach((b) => root.OV.face(b, FACED.get(b.dataset.ovnWho), 44, false));
    }
    /** A picture for the right of a row (rich_content.image, thumbnail_url or thumbnail), unless it is the avatar. */
    function thumbOf(n) {
        const rich = richOf(n);
        const img = rich.image || rich.thumbnail_url || rich.thumbnail;
        if (!img || !/^https:\/\//.test(String(img))) return null;
        return String(img) === avatarOf(n) ? null : String(img);
    }
    function glyphHtml(n, p) {
        const tone = TONE[p.tone] || TONE.accent;
        const img = p.kind === 'ops' ? null : avatarOf(n);
        // 4.251.0: an agent with no picture is its glyph on its own hue (Actor's rich_content.agent { name, hue, glyph }).
        const agent = richOf(n).agent;
        if (!img && agent && Number.isInteger(agent.hue) && agent.hue >= 0 && agent.hue <= 359) return `<span class="ovn-glyph ovn-agent" style="--ovn-tone:hsl(${agent.hue} 75% 62%)" title="${esc(String(agent.name || 'Your agent').slice(0, 60))}">${svg(GLYPH[agent.glyph] || GLYPH[p.glyph] || GLYPH.bell)}</span>`;
        if (img) return `<span class="ovn-glyph ovn-avatar" style="--ovn-tone:${tone}"><img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()"><span class="ovn-badge">${svg(GLYPH[p.glyph] || GLYPH.bell)}</span></span>`;
        const who = p.kind === 'ops' ? null : faceOf(n);
        if (who) return `<span class="ovn-glyph ovn-avatar" style="--ovn-tone:${tone}"><span class="ovn-face" data-ovn-who="${esc(who)}">${esc(who[0].toUpperCase())}</span><span class="ovn-badge">${svg(GLYPH[p.glyph] || GLYPH.bell)}</span></span>`;
        return `<span class="ovn-glyph" style="--ovn-tone:${tone}">${svg(GLYPH[p.glyph] || GLYPH.bell)}</span>`;
    }
    /** Buttons a notice carries (rich_content.actions: [{ label, url, style: 'primary'|'danger'|'' }], https only, at most
     *  three): Approve and Deny on an approval, Watch on a live notice (4.248.0; the owner, 11-14: "the approval system can
     *  go through here"). A press opens its address; the service on the other end does the action. */
    // A notification's own service origin, verified here (never taken from the payload): a keyed
    // action's same-site path resolves against it, and an absolute URL must match it (M28 review).
    const SERVICE_ORIGIN = { live: 'https://openvibe.live', network: 'https://openvibe.network', media: 'https://openvibe.media', chat: 'https://openvibe.chat', games: 'https://openvibe.games', tools: 'https://openvibe.tools', actor: 'https://openvibe.actor' };
    function safeActionUrl(n, raw) {
        const origin = SERVICE_ORIGIN[n.service];
        const url = String(raw || '');
        if (!origin || !url) return null;
        if (url.startsWith('/') && !url.startsWith('//') && !/[\\\s]/.test(url)) return origin + url;
        try { const u = new URL(url); return u.origin === origin ? u.toString() : null; } catch { return null; }
    }
    function actsHtml(n) {
        const fromRich = Array.isArray(richOf(n).actions);
        const list = fromRich ? richOf(n).actions : (Array.isArray(n.actions) ? n.actions : []);
        const keyed = n.notif_key != null || n.key != null;
        const acts = [];
        for (const a of list) {
            if (!a || typeof a.label !== 'string' || !a.label.trim()) continue;
            // dismiss:true (M28 contract): "Don't remind me" — mutes this row's key instead of navigating.
            if (a.dismiss === true) { if (keyed) acts.push({ label: a.label, dismiss: true }); }
            else if (fromRich) { if (/^https:\/\//.test(String(a.url || ''))) acts.push({ label: a.label, url: a.url, style: a.style }); }
            else { const url = safeActionUrl(n, a.url); if (url) acts.push({ label: a.label, url, style: a.style }); }
            if (acts.length >= 3) break;
        }
        if (!acts.length) return '';
        return `<div class="ovn-acts">${acts.map((a) => a.dismiss
            ? `<button type="button" class="ovn-act" data-row="mute-action">${esc(String(a.label).slice(0, 28))}</button>`
            : `<button type="button" class="ovn-act${a.style === 'primary' ? ' is-primary' : a.style === 'danger' ? ' is-danger' : ''}" data-row="go" data-url="${esc(a.url)}">${esc(String(a.label).slice(0, 28))}</button>`).join('')}</div>`;
    }
    /** 4.313.0 (the owner, 11-18: "enrich"): an agent's step that waits for you gets a button that says what to do, and a
     *  finished or failed task one that opens it, when the notice has an address and no actions of its own. */
    function needsHtml(n, p) {
        if (!p.url || (Array.isArray(richOf(n).actions) && richOf(n).actions.length)) return '';
        const t = String(n.type || '');
        const label = t === 'AGENT_NEEDS_YOU' ? ((p.chips || []).includes('Approval') ? 'Review and approve' : (p.chips || []).includes('Question') ? 'Answer it' : 'Open it')
            : t === 'AGENT_TASK_FAILED' ? 'See what happened' : t === 'AGENT_TASK_DONE' ? 'See the answer' : '';
        if (!label) return '';
        return `<div class="ovn-acts"><button type="button" class="ovn-act${t === 'AGENT_NEEDS_YOU' ? ' is-primary' : ''}" data-row="go" data-url="${esc(p.url)}">${esc(label)}</button></div>`;
    }
    /** 4.317.0 (the owner's phone, 11-18: the WARNING chip on "Developer path missed", "update, improve"): an operator
     *  alert's severity leads its meta line as one word in its tone, the dot beating while it still fails. */
    function opsSev(p) {
        if (!p || p.kind !== 'ops' || !p.severity) return '';
        const word = cap(String(p.severity).toLowerCase());
        return `<span class="sev${p.severity === 'resolved' ? '' : ' is-firing'}">${esc(word)}</span><span class="dot sev-dot"></span>`;
    }
    function chipsHtml(p, extra = []) {
        // 4.317.0: an operator alert says its severity in its meta line (opsSev), not as a shouted chip.
        const sev = p.severity && p.kind !== 'ops' ? [`<span class="ovn-chip sev" style="--ovn-tone:${TONE[p.tone] || TONE.accent}">${esc(p.severity)}</span>`] : [];
        const rest = (p.chips || []).concat(extra);
        // 4.260.0 (minimal): the severity and three more; the rest are counted, and named in the title.
        const shown = rest.slice(0, 3).map(c => `<span class="ovn-chip">${esc(c)}</span>`);
        if (rest.length > 3) shown.push(`<span class="ovn-chip is-more" title="${esc(rest.slice(3).join(', '))}">+${rest.length - 3}</span>`);
        const all = sev.concat(shown);
        return all.length ? `<div class="ovn-chips">${all.join('')}</div>` : '';
    }

    // ── API ─────────────────────────────────────────────────
    function isCrossOrigin() {
        try { return new URL(_config.apiBase).origin !== window.location.origin; } catch { return false; }
    }
    /** The token may be a string or a function (the extension refreshes it); resolve it per request. */
    async function tokenValue() {
        return typeof _config.token === 'function' ? await _config.token() : _config.token;
    }
    async function apiFetch(path, opts = {}) {
        const headers = { ...(opts.headers || {}) };
        const token = await tokenValue();
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
            headers['Content-Type'] = 'application/json';
            opts = { ...opts, body: JSON.stringify(opts.body) };
        }
        return ovFetch(`${_config.apiBase}${path}`, { ...opts, headers, credentials: isCrossOrigin() ? 'omit' : 'include' });
    }
    async function apiJson(path, opts) {
        const res = await apiFetch(path, opts);
        let data = null; try { data = await res.json(); } catch { /* */ }
        if (!res.ok) { const e = new Error((data && data.error) || `HTTP ${res.status}`); e.status = res.status; e.body = data; throw e; }
        return data || {};
    }
    function hasSession() { return !!_config.token || !isCrossOrigin(); }

    // Quiet hours (OpenVibe.Network GET /api/notifications/quiet-hours, 4.30.0): during the person's own window, in their
    // time zone, a toast and its sound wait: the bell and the badge still fill, and a critical notice still shows. Read
    // once when the layer starts and again every ten minutes; a Network that does not answer means no quiet hours.
    let _quiet = null, _quietAt = 0;
    function loadQuiet() {
        if (!hasSession() || Date.now() - _quietAt < 10 * 60000) return;
        _quietAt = Date.now();
        apiJson('/api/notifications/quiet-hours').then((q) => { _quiet = q && typeof q.start === 'string' ? q : null; }).catch(() => { _quiet = null; });
    }
    const minutesOf = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    // Keyed mutes (M28; Network GET /api/notifications/mutes): the upsert keys this person muted, so a row
    // they muted on another site opens already marked, and the row menu can unmute it in place.
    let _muteKeys = null, _mutesAt = 0;
    // Mute identity is (service, key) (22:04): the server scopes mutes to the authenticated
    // service namespace, so the same key string muted under one service must not mark --
    // or unmute -- another service's alert.
    const muteId = (service, k) => `${service || ''}\u0001${k}`;
    function loadMutes(force) {
        if (!hasSession()) return;
        if (!force && _muteKeys && Date.now() - _mutesAt < 10 * 60000) return;
        _mutesAt = Date.now();
        apiJson('/api/notifications/mutes').then((d) => {
            const rows = Array.isArray(d && d.mutes) ? d.mutes : [];
            _muteKeys = new Set(rows.filter((m) => m && m.kind === 'key').map((m) => muteId(m.service, m.target)));
            paintMutes();
        }).catch(() => { /* an older Network, or nothing muted: rows simply lack the chip */ });
    }
    const isMutedKey = (service, k) => !!(_muteKeys && k != null && _muteKeys.has(muteId(service, k)));
    /** Re-stamp every rendered keyed row from the mute set (loads land after rows render). */
    function paintMutes() {
        if (!_muteKeys) return;
        document.querySelectorAll('.openvibe-notif-item[data-key]').forEach((el) => {
            const on = _muteKeys.has(muteId(el.dataset.service, el.dataset.key));
            if (on === el.classList.contains('is-muted')) return;
            el.classList.toggle('is-muted', on);
            const meta = el.querySelector('.meta');
            if (meta && on && !meta.querySelector('.muted-chip')) meta.insertAdjacentHTML('beforeend', '<span class="muted-chip">Muted</span>');
            if (meta && !on) { const c = meta.querySelector('.muted-chip'); if (c) c.remove(); }
            const b = el.querySelector('[data-row="mute"], [data-row="unmute"]');
            if (b) { b.dataset.row = on ? 'unmute' : 'mute'; const s = b.querySelector('span'); if (s) s.textContent = on ? 'Unmute this alert' : 'Mute this alert'; }
        });
    }
    async function toggleMute(item, mute) {
        const key = item && item.dataset.key; if (!key) return;
        try { await apiJson(mute ? '/api/notifications/mute' : '/api/notifications/unmute', { method: 'POST', body: { key, ...(item.dataset.service ? { service: item.dataset.service } : {}) } }); }
        catch { return; }
        if (!_muteKeys) _muteKeys = new Set();
        if (mute) _muteKeys.add(muteId(item.dataset.service, key)); else _muteKeys.delete(muteId(item.dataset.service, key));
        _mutesAt = Date.now();
        paintMutes();
    }
    function inQuiet() {
        loadQuiet();
        const q = _quiet;
        if (!q || !q.enabled) return false;
        const a = minutesOf(q.start), b = minutesOf(q.end);
        if (a == null || b == null || a === b) return false;
        let now;
        try {
            const parts = new Intl.DateTimeFormat('en-GB', { timeZone: q.tz || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
            now = Number(parts.find((x) => x.type === 'hour').value) * 60 + Number(parts.find((x) => x.type === 'minute').value);
        } catch { const d = new Date(); now = d.getUTCHours() * 60 + d.getUTCMinutes(); }
        return a < b ? now >= a && now < b : now >= a || now < b;
    }
    const held = (n) => (n && n.priority) !== 'critical' && inQuiet();

    // ── Cross-tab sync (same origin) ────────────────────────
    function channel() {
        if (_channel !== null) return _channel || null;
        try { _channel = new BroadcastChannel('openvibe-notifications'); _channel.onmessage = (e) => onSyncMessage(e.data || {}); }
        catch { _channel = false; }
        return _channel || null;
    }
    function broadcast(msg) { try { channel()?.postMessage(msg); } catch { /* */ } }
    function onSyncMessage(msg) {
        if (msg.type === 'unread') setBadge(msg.count, { quiet: true });
        else if (msg.type === 'read') { for (const v of _views.values()) applyReadLocally(v, msg.ids || [], msg.all); }
        // A confirmed Clear all elsewhere: what it read is the server's to say. A notice written after it, already open
        // here, stays unread; marking every row here read would have hidden it.
        else if (msg.type === 'refresh') { for (const v of _views.values()) refreshView(v); pollUnread(); loadTabCounts(true); }
    }
    function announceCount() {
        try { document.dispatchEvent(new CustomEvent('openvibe-notifications-count', { detail: { count: _unreadCount } })); } catch { /* */ }
    }

    // ── Sound ───────────────────────────────────────────────
    // 12-12 (Codex's capture on openvibe.actor and openvibe.chat: GET /assets/sounds/notification.mp3 404): only Live keeps
    // these files, and every other site asked its own address for them. The sound set is the network's, on openvibe.live
    // (a site may still pass its own soundBase); where it cannot load (a site's media-src, offline) a short chime is made
    // here instead, so a notice is never silent by mistake.
    const _soundFailed = new Set();
    function chime(priority) {
        try {
            const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
            const ctx = chime.ctx || (chime.ctx = new AC());
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            const notes = priority === 'critical' ? [880, 660, 880] : priority === 'high' ? [784, 988] : [659, 880];
            const t0 = ctx.currentTime + 0.01;
            notes.forEach((f, i) => {
                const o = ctx.createOscillator(); const g = ctx.createGain();
                o.type = 'sine'; o.frequency.value = f;
                const at = t0 + i * 0.13;
                g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(priority === 'critical' ? 0.22 : 0.14, at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
                o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.24);
            });
        } catch { /* no sound */ }
    }
    function playSound(priority) {
        if (!_preferences.sound) return;
        if (priority !== 'critical' && inQuiet()) return;
        const file = SOUNDS[priority]; if (!file) return;
        const url = `${_config.soundBase}/${file}`;
        if (_soundFailed.has(url)) { chime(priority); return; }
        try {
            if (!_audioCache[url]) {
                const a = new Audio(url);
                a.addEventListener('error', () => { _soundFailed.add(url); }, { once: true });
                _audioCache[url] = a;
            }
            const a = _audioCache[url]; a.currentTime = 0; a.volume = priority === 'critical' ? 0.8 : 0.5;
            a.play().catch((err) => { if (!err || err.name !== 'NotAllowedError') { _soundFailed.add(url); chime(priority); } });
        } catch { chime(priority); }
    }

    // ── Layers: toasts never draw over an open menu, panel or dialog ─────────
    // What counts as open, read from the page itself: this file loads late (after the bell mounts), so an
    // 'openvibe-menu' event fired before it is missed; the menu's own class and every bar toggle's aria-expanded are not.
    const OPEN_LAYERS = '.ovs.is-open, .openvibe-navbar [aria-expanded="true"], .openvibe-notif-panel.open, dialog[open], [aria-modal="true"]:not([hidden])';
    function layerBusy() {
        if (_menuOpen) return true;
        try { if (root.OpenVibePanels && typeof root.OpenVibePanels.anyOpen === 'function' && root.OpenVibePanels.anyOpen()) return true; } catch { /* */ }
        if (document.body && document.body.classList && document.body.classList.contains('ov-panel-open')) return true;
        // Only what is drawn counts: a closed menu may keep aria-modal while it sits at display: none.
        try { for (const el of document.querySelectorAll(OPEN_LAYERS)) if (el.getClientRects().length) return true; } catch { /* */ }
        return false;
    }
    let _layerWatch = false;
    function watchLayers() {
        if (_layerWatch || typeof document === 'undefined') return;
        _layerWatch = true;
        document.addEventListener('openvibe-menu', (e) => { _menuOpen = !!(e && e.detail && e.detail.open); syncLayer(); });
        try {
            // aria-expanded and open change only when something opens or closes, so watching them page-wide is cheap.
            if (typeof root.MutationObserver === 'function' && document.body) new root.MutationObserver(() => syncLayer()).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['aria-expanded', 'open', 'aria-modal'] });
            if (typeof root.MutationObserver === 'function' && document.body) new root.MutationObserver(() => syncLayer()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        } catch { /* */ }
        // Without an observer, any click may have opened or closed something: check right after it.
        document.addEventListener('click', () => Promise.resolve().then(syncLayer), true);
    }
    function syncLayer() {
        if (!_toastContainer) return;
        const busy = layerBusy();
        const was = _toastContainer.classList.contains('ovn-held');
        if (busy === was) return;
        _toastContainer.classList.toggle('ovn-held', busy);
        for (const el of _toastContainer.querySelectorAll('.openvibe-toast')) busy ? pauseToast(el) : resumeToast(el);
        if (!busy) flushQueue();
    }

    // ── Toasts ──────────────────────────────────────────────
    function ensureToastContainer() {
        if (_toastContainer) return;
        _toastContainer = document.createElement('div');
        _toastContainer.className = 'openvibe-toast-container';
        _toastContainer.setAttribute('role', 'region');
        _toastContainer.setAttribute('aria-label', 'Notifications');
        _toastContainer.setAttribute('aria-live', 'polite');
        document.body.appendChild(_toastContainer);
        watchLayers();
    }
    function placeContainer() {
        const phone = isPhone();
        _toastContainer.classList.toggle('ovn-phone', phone);
        if (phone) {
            // Under whatever bar the site has; above it when the bar is hidden on scroll.
            const bar = document.querySelector('nav.openvibe-navbar, nav.navbar, header.navbar, .navbar');
            const r = bar && bar.getBoundingClientRect ? bar.getBoundingClientRect() : null;
            const top = r && r.bottom > 0 ? Math.round(r.bottom) + 8 : 10;
            _toastContainer.style.setProperty('--ovn-top', top + 'px');
        }
    }
    function visibleToasts() { return _toastContainer ? [..._toastContainer.querySelectorAll('.openvibe-toast:not(.removing)')] : []; }
    function maxVisible() { return isPhone() ? 1 : MAX_TOASTS; }

    // Urgent first: a full stack makes room by letting a lower-priority card go, never a higher one.
    const RANK = { critical: 3, high: 2, normal: 1, low: 0 };
    const rank = (n) => RANK[(n && n.priority) || 'normal'] ?? 1;
    const _shownIds = new Set();      // one notification id is one card, however many times a poll or a push brings it
    function showToast(n) {
        if (!_preferences.toasts) return;
        if (held(n)) return;
        if (_preferences.muted_categories.includes(n.category)) return;
        const id = n && n.id != null ? String(n.id) : null;
        if (id) {
            if (_shownIds.has(id)) return;
            _shownIds.add(id);
            if (_shownIds.size > 500) _shownIds.delete(_shownIds.values().next().value);
        }
        ensureToastContainer();
        const p = present(n);
        // The same notice again within the window joins the card already showing (or waiting).
        const now = Date.now();
        const live = visibleToasts().find(el => el.__ovn && el.__ovn.key === p.key && now - el.__ovn.at < GROUP_WINDOW);
        if (live) { mergeToast(live, n, p); return; }
        const queued = _queue.find(q => q.p.key === p.key);
        if (queued) { queued.count += 1; queued.n = rank(n) >= rank(queued.n) ? n : queued.n; queued.chips = [...new Set(queued.chips.concat(p.chips))]; return; }
        _queue.push({ n, p, count: 1, chips: p.chips.slice() });
        _queue.sort((a, b) => rank(b.n) - rank(a.n));   // stable: arrival order within a priority
        flushQueue();
    }
    function flushQueue() {
        if (!_toastContainer || layerBusy()) { if (_toastContainer) _toastContainer.classList.toggle('ovn-held', layerBusy()); updateMore(); return; }
        placeContainer();
        while (_queue.length) {
            const vis = visibleToasts();
            if (vis.length < maxVisible()) { renderToast(_queue.shift()); continue; }
            const lowest = vis.reduce((a, el) => (rank(el.__ovn.n) < rank(a.__ovn.n) ? el : a), vis[0]);
            if (rank(_queue[0].n) > rank(lowest.__ovn.n)) { dismissToast(lowest); continue; }
            break;
        }
        updateMore();
    }
    /** "+N more" lives inside the card that is showing (a phone shows one at a time), never floating over the page. */
    function updateMore() {
        if (!_toastContainer) return;
        const waiting = _queue.length;
        const first = visibleToasts()[0];
        _toastContainer.querySelectorAll('.openvibe-toast-more').forEach((m) => { if (!waiting || !isPhone() || !first || !first.contains(m)) m.remove(); });
        if (!waiting || !isPhone() || !first) return;
        let more = first.querySelector('.openvibe-toast-more');
        if (!more) {
            more = document.createElement('button');
            more.type = 'button'; more.className = 'openvibe-toast-more';
            more.addEventListener('click', (e) => { e.stopPropagation(); const f = visibleToasts()[0]; if (f) dismissToast(f); else flushQueue(); });
            const sub = first.querySelector('.openvibe-toast-sub');
            (sub || first.querySelector('.openvibe-toast-body') || first).appendChild(more);
        }
        more.textContent = `+${waiting} more`;
        more.setAttribute('aria-label', `${waiting} more notification${waiting === 1 ? '' : 's'}: show the next`);
    }
    function renderToast(q) {
        const { n, p } = q;
        const toast = document.createElement('div');
        toast.className = `openvibe-toast priority-${esc(n.priority || 'normal')}`;
        toast.dataset.notifId = n.id || '';
        toast.tabIndex = 0;
        toast.style.setProperty('--ovn-tone', TONE[p.tone] || TONE.accent);
        if (n.priority === 'critical') toast.setAttribute('role', 'alert');
        toast.__ovn = { key: p.key, at: Date.now(), count: q.count, chips: q.chips.slice(), ids: n.id ? [n.id] : [], n };
        const rich = richOf(n);
        const custom = Array.isArray(rich.actions) ? rich.actions.filter(a => a && a.type !== 'input' && a.label).slice(0, 2) : [];
        const actions = custom.length ? custom : (p.url ? [{ id: 'open', label: p.actionLabel || 'View', url: p.url, style: 'primary' }] : []);
        toast.innerHTML = `
            ${glyphHtml(n, p)}
            <div class="openvibe-toast-body">
                <div class="openvibe-toast-title"><span class="t">${esc(p.title)}</span><span class="n" data-role="n"${q.count > 1 ? '' : ' hidden'}>×${q.count}</span></div>
                <div class="openvibe-toast-sub">${esc(p.label || '')}${p.label ? '<span aria-hidden="true">·</span>' : ''}<span>now</span></div>
                ${p.message ? `<div class="openvibe-toast-msg" data-role="msg" data-ov-private="message">${esc(p.message)}</div>` : ''}
                <div data-role="chips">${chipsHtml({ ...p, chips: q.chips })}</div>
                ${actions.length ? `<div class="openvibe-toast-actions">${actions.map(a => a.url
                    ? `<a href="${esc(a.url)}" data-action="${esc(a.id || 'open')}" class="${a.style === 'primary' ? 'primary' : ''}">${esc(a.label)}</a>`
                    : `<button type="button" data-action="${esc(a.id)}" class="${a.style === 'primary' ? 'primary' : ''}">${esc(a.label)}</button>`).join('')}</div>` : ''}
            </div>
            <button type="button" class="openvibe-toast-close" aria-label="Dismiss">${svg(ICON.close)}</button>`;
        const duration = TOAST_DURATION[n.priority] ?? 5200;
        toast.__ovnDuration = duration;
        if (duration > 0) {
            const bar = document.createElement('div');
            bar.className = 'openvibe-toast-progress';
            toast.appendChild(bar);
            startTimer(toast, duration);
        }
        toast.querySelector('.openvibe-toast-close').addEventListener('click', (e) => { e.stopPropagation(); dismissToast(toast); });
        toast.addEventListener('click', (e) => {
            if (e.target.closest && e.target.closest('[data-action]')) return;
            const ids = toast.__ovn.ids; if (ids.length) markRead(ids);
            dismissToast(toast);
            if (p.url) navigateTo(p.url);
        });
        toast.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismissToast(toast); });
        toast.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const ids = toast.__ovn.ids; if (ids.length) markRead(ids);
            const a = actions.find(x => String(x.id || 'open') === btn.dataset.action);
            if (a && a.url) { e.preventDefault(); dismissToast(toast); navigateTo(a.url); return; }
            if (_config.onAction) _config.onAction(n.id, btn.dataset.action, n);
            dismissToast(toast);
        }));
        // Hover or focus holds the timer; a swipe sideways (or up, on a phone) dismisses.
        toast.addEventListener('mouseenter', () => pauseToast(toast));
        toast.addEventListener('mouseleave', () => resumeToast(toast));
        toast.addEventListener('focusin', () => pauseToast(toast));
        toast.addEventListener('focusout', () => resumeToast(toast));
        attachSwipe(toast);
        _toastContainer.appendChild(toast);
        paintFaces(toast);
    }
    function mergeToast(el, n, p) {
        const st = el.__ovn;
        if (n.id && st.ids.includes(n.id)) return;
        st.count += 1; st.at = Date.now(); st.n = rank(n) >= rank(st.n) ? n : st.n;
        if (n.id) st.ids.push(n.id);
        st.chips = [...new Set(st.chips.concat(p.chips))].slice(0, 8);
        const c = el.querySelector('[data-role="n"]'); if (c) { c.textContent = `×${st.count}`; c.hidden = false; }
        const m = el.querySelector('[data-role="msg"]'); if (m && p.message) m.textContent = p.message;
        const ch = el.querySelector('[data-role="chips"]'); if (ch) ch.innerHTML = chipsHtml({ ...p, chips: st.chips });
        if (el.__ovnDuration > 0) startTimer(el, el.__ovnDuration);
    }
    function startTimer(el, ms) {
        clearTimeout(el.__ovnTimer);
        el.__ovnRemaining = ms; el.__ovnStarted = Date.now();
        const bar = el.querySelector('.openvibe-toast-progress');
        if (bar) { bar.style.transition = 'none'; bar.style.transform = 'scaleX(1)'; const go = () => { bar.style.transition = `transform ${ms}ms linear`; bar.style.transform = 'scaleX(0)'; }; (root.requestAnimationFrame || ((f) => f()))(go); }
        if (_toastContainer && _toastContainer.classList.contains('ovn-held')) { pauseToast(el); return; }
        el.__ovnTimer = setTimeout(() => dismissToast(el), ms);
    }
    function pauseToast(el) {
        if (!el || !el.__ovnTimer) return;
        clearTimeout(el.__ovnTimer); el.__ovnTimer = null;
        el.__ovnRemaining = Math.max(800, (el.__ovnRemaining || 0) - (Date.now() - (el.__ovnStarted || Date.now())));
        const bar = el.querySelector('.openvibe-toast-progress');
        if (bar && root.getComputedStyle) { try { const t = root.getComputedStyle(bar).transform; bar.style.transition = 'none'; bar.style.transform = t && t !== 'none' ? t : 'scaleX(1)'; } catch { /* */ } }
    }
    function resumeToast(el) {
        if (!el || el.__ovnTimer || !(el.__ovnDuration > 0) || el.classList.contains('removing')) return;
        if (_toastContainer && _toastContainer.classList.contains('ovn-held')) return;
        startTimer(el, el.__ovnRemaining || el.__ovnDuration);
    }
    function attachSwipe(el) {
        if (typeof root.PointerEvent !== 'function') return;
        let x0 = null, y0 = null, dx = 0, dy = 0;
        el.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; dx = dy = 0; });
        el.addEventListener('pointermove', (e) => {
            if (x0 == null) return;
            dx = e.clientX - x0; dy = e.clientY - y0;
            if (Math.abs(dx) > 8 || dy < -8) { el.style.transition = 'none'; el.style.transform = Math.abs(dx) >= Math.abs(dy) ? `translateX(${dx}px)` : `translateY(${Math.min(0, dy)}px)`; el.style.opacity = String(Math.max(0.2, 1 - Math.max(Math.abs(dx), -dy) / 220)); }
        });
        const end = () => {
            if (x0 == null) return;
            const gone = Math.abs(dx) > 90 || (isPhone() && dy < -40);
            x0 = y0 = null;
            if (gone) { el.__ovnSwiped = true; dismissToast(el); return; }
            el.style.transition = 'transform .2s ease, opacity .2s ease'; el.style.transform = ''; el.style.opacity = '';
        };
        el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
        // A swipe is not a click on the card.
        el.addEventListener('click', (e) => { if (el.__ovnSwiped) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    }
    function dismissToast(el) {
        if (!el || !el.parentNode || el.classList.contains('removing')) return;
        clearTimeout(el.__ovnTimer);
        el.classList.add('removing');
        setTimeout(() => { el.remove(); flushQueue(); }, 240);
    }

    // ── The ✦: the Action Center, loaded from beside this file on the first click ──
    let _acLoading = null;
    function actionCenterSrc() {
        if (_config.actionCenterSrc) return _config.actionCenterSrc;
        const m = /^(https?:\/\/[^?#]*\/)notification-ui\.js(?:[?#]|$)/.exec(SELF_SRC);
        return `${m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/')}action-center.js`;
    }
    function loadActionCenter() {
        if (root.OpenVibeActionCenter) return Promise.resolve(root.OpenVibeActionCenter);
        return _acLoading || (_acLoading = new Promise((ok) => {
            const sc = document.createElement('script');
            sc.src = actionCenterSrc(); sc.async = true;
            sc.onload = () => ok(root.OpenVibeActionCenter || null);
            sc.onerror = () => { _acLoading = null; ok(null); };
            document.head.appendChild(sc);
        }));
    }
    function openActions(anchor) {
        loadActionCenter().then((AC) => { if (AC) AC.toggle({ anchor, token: () => tokenValue(), apiBase: _config.apiBase, scopes: _config.scopes }); });
    }
    function createActionsEl() {
        const b = document.createElement('div');
        b.className = 'openvibe-actions-btn';
        b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Agents'); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
        b.title = 'Agents: everything your agents are doing'; b.tabIndex = 0;
        b.innerHTML = svg(GLYPH.spark);
        b.addEventListener('click', () => openActions(b));
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openActions(b); } });
        return b;
    }

    // ── Bell / badge ────────────────────────────────────────
    let _bellAction = null;
    function createBellEl() {
        const bell = document.createElement('div');
        bell.className = 'openvibe-bell';
        bell.setAttribute('role', 'button'); bell.setAttribute('aria-label', 'Notifications'); bell.tabIndex = 0;
        bell.innerHTML = `<svg class="ovnav-ovg has-s" viewBox="0 0 24 24" aria-hidden="true">${GLYPH.bell}<g class="ovg-s">${GLYPH.bellSolid}</g></svg><span class="badge hidden">0</span>`;
        // With the Dock on the page, its Activity tab is this list: the bell opens it there (4.150.0, the owner: the bell
        // "doesn't actually open the notifications … you have to open the chat button and click this manually"); the
        // panel opened under the Dock's sheet, so the tap seemed to do nothing.
        const press = () => { if (_bellAction) { try { if (_bellAction() === true) return; } catch { /* the panel then */ } } togglePanel(); };
        bell.addEventListener('click', press);
        bell.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } });
        _bellEl = bell;
        return bell;
    }
    // The bell's own number: notifications and new messages together, each named in its label.
    function paintBell(ring) {
        if (!_bellEl) return;
        const badge = _bellEl.querySelector('.badge'), n = _unreadCount + _msgs;
        if (n > 0) {
            badge.textContent = n > 99 ? '99+' : String(n);
            badge.classList.remove('hidden');
            if (ring) { _bellEl.classList.add('ringing'); setTimeout(() => _bellEl.classList.remove('ringing'), 700); }
        } else badge.classList.add('hidden');
        const parts = [_unreadCount ? `${_unreadCount} unread` : '', _msgs ? `${_msgs} new ${_msgs === 1 ? 'message' : 'messages'}` : ''].filter(Boolean);
        _bellEl.setAttribute('aria-label', parts.length ? `Notifications, ${parts.join(', ')}` : 'Notifications');
    }
    function setBadge(count, { quiet = false } = {}) {
        const prev = _unreadCount;
        _unreadCount = Math.max(0, Number(count) || 0);
        paintBell(!quiet && _unreadCount > prev);
        for (const v of _views.values()) {
            const c = v.root.querySelector('.openvibe-nv-head .count');
            if (c) { c.textContent = _unreadCount > 99 ? '99+' : String(_unreadCount); c.classList.toggle('zero', _unreadCount === 0); }
        }
        if (!quiet) broadcast({ type: 'unread', count: _unreadCount });
        announceCount();
        if (_unreadCount !== prev && listShowing()) loadTabCounts();
    }

    // ── List views (panel + inbox share this) ───────────────
    // BEGIN REGISTRY NOTIFICATION CONTROLS — generated by scripts/build-control-glyphs.js
    const ICON = {
        search: '<circle cx="10.6" cy="10.6" r="7"/><path d="M20.4 20.4l-4.5-4.5"/>',
        filter: '<path d="M3.5 6h17M6.7 12.4h10.6M9.9 18.7h4.2"/>',
        go: '<path d="M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3"/>',
        checkAll: '<path d="M3.6 11.7l3.6 3.6L14.6 7.7M11.1 15.2l0.9 0.9L20.4 7.7"/>',
        bellOn: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/>',
        gear: '<path d="M10.45 5.74L10.67 3.62A8.48 8.48 0 0 1 13.33 3.62L13.55 5.74A6.45 6.45 0 0 1 15.33 6.47L16.98 5.14A8.48 8.48 0 0 1 18.86 7.02L17.53 8.67A6.45 6.45 0 0 1 18.26 10.45L20.38 10.67A8.48 8.48 0 0 1 20.38 13.33L18.26 13.55A6.45 6.45 0 0 1 17.53 15.33L18.86 16.98A8.48 8.48 0 0 1 16.98 18.86L15.33 17.53A6.45 6.45 0 0 1 13.55 18.26L13.33 20.38A8.48 8.48 0 0 1 10.67 20.38L10.45 18.26A6.45 6.45 0 0 1 8.67 17.53L7.02 18.86A8.48 8.48 0 0 1 5.14 16.98L6.47 15.33A6.45 6.45 0 0 1 5.74 13.55L3.62 13.33A8.48 8.48 0 0 1 3.62 10.67L5.74 10.45A6.45 6.45 0 0 1 6.47 8.67L5.14 7.02A8.48 8.48 0 0 1 7.02 5.14L8.67 6.47A6.45 6.45 0 0 1 10.45 5.74Z"/><circle cx="12" cy="12" r="2.4"/>',
        open: '<path d="M14 3.8h6.3v6.3M20.2 3.8l-9.4 9.4M18.2 14.2v4.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4.2"/>',
        read: '<path d="M3.7 12.1l5.4 5.4L20.4 6.1"/>',
        more: '<circle cx="5.2" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.8" cy="12" r="1.6"/>',
        trash: '<path d="M4.1 6.7h15.8M10 10.6v5.9M14 10.6v5.9M6.1 6.7l1 11.8a2 2 0 0 0 2 2h5.9a2 2 0 0 0 2-2l1-11.8M9 6.7V3.7h5.9v3"/>',
        close: '<path d="M3.7 3.7l16.7 16.7M20.4 3.7L3.7 20.4"/>',
        bellOff: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/><path d="M3.6 3.6l16.7 16.7"/>',
        empty: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/><path class="ovn-wave" d="M3.84 9.31a8.63 8.63 0 0 1 2.34 -4.6M20.16 9.31a8.63 8.63 0 0 0 -2.34 -4.6"/>',
    };
    // END REGISTRY NOTIFICATION CONTROLS

    function buildView(root, { mode }) {
        // 4.249.0 (the owner, 11-14: "like Android or iOS notifications … only shows unread by default"): the list opens on
        // what is unread; Unread off shows everything. The choice is kept for the next opening.
        let unreadFirst = true; try { unreadFirst = localStorage.getItem('ovn-unread') !== '0'; } catch { /* */ }
        const v = { root, mode, tab: 'all', unread: unreadFirst, q: '', items: [], offset: 0, hasMore: false, loading: false, seq: 0, ids: new Set() };
        // 4.317.0 (the owner's phone, 11-18, the menu's Alerts: "make a bit more compact"): in the dock, Unread sits on the
        // slim bar beside the count, Clear all and Inbox, so the search row is the search alone (and the menu, whose own box
        // searches the alerts, leaves that row out).
        const unreadHtml = `<button type="button" class="openvibe-nv-unread" aria-pressed="${v.unread ? 'true' : 'false'}" aria-label="Unread only" title="Show only unread notices"><span class="ovn-dot" aria-hidden="true"></span><span class="ovn-unread-w">Unread</span></button>`;
        root.innerHTML = `
            <div class="openvibe-nv-head">
                <h3>Notifications <span class="count zero">0</span></h3>
                <div class="openvibe-nv-actions">
                    <button type="button" data-act="read-all" title="Mark every alert read, on every tab">${svg(ICON.checkAll)}<span>Mark all read</span></button>
                    <button type="button" data-act="push" title="Push alerts on this device">${svg(ICON.bellOff)}<span>Push alerts</span></button>
                    <a href="${esc(inboxUrl().replace(/\/notifications$/, '/notifications#prefs'))}" data-act="prefs" title="Notification settings">${svg(ICON.gear)}<span>Settings</span></a>
                    ${mode === 'panel' ? `<a href="${esc(inboxUrl())}" data-act="inbox" title="Open the full inbox">${svg(ICON.open)}<span>Open inbox</span></a><button type="button" data-act="close" title="Close">${svg(ICON.close)}<span>Close</span></button>` : ''}
                </div>
            </div>
            <div class="openvibe-nv-note" data-role="note" style="display:none"></div>
            <div class="openvibe-nv-tools">
                <div class="openvibe-nv-find">
                    <div class="openvibe-nv-search">${svg(ICON.search)}<input type="search" placeholder="Search notifications" aria-label="Search notifications" autocomplete="off" spellcheck="false"><button type="button" class="clear" aria-label="Clear search">${svg(ICON.close)}</button></div>
                    ${mode === 'dock' ? '' : unreadHtml}
                </div>
                <div class="ovn-tabs-wrap"><div class="openvibe-nv-tabs" role="tablist" aria-label="Notifications">
                    ${TABS.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === 'all'}" tabindex="${id === 'all' ? '0' : '-1'}"><svg class="ovn-tab-ic" viewBox="0 0 24 24" aria-hidden="true">${GLYPH[TAB_GLYPH[id]] || GLYPH.bell}</svg><span class="ovn-tab-label">${esc(label)}</span><span class="n" data-n="${id}"></span></button>`).join('')}
                </div><button type="button" class="ovn-tabs-go is-l" aria-label="Earlier tabs" hidden>${svg(ICON.go)}</button><button type="button" class="ovn-tabs-go is-r" aria-label="More tabs" hidden>${svg(ICON.go)}</button></div>
                ${mode === 'dock' ? `<div class="openvibe-nv-bar"><span data-role="status"></span>${unreadHtml}<button type="button" class="ovn-bar-b" data-act="read-all-foot" title="Mark every alert read, on every tab" aria-label="Mark all read">${svg(ICON.checkAll)}<span class="ovn-l-long">Mark all read</span><span class="ovn-l-short" aria-hidden="true">Read all</span></button><a class="ovn-bar-b is-go" href="${esc(inboxUrl())}" title="Open the full inbox">${svg(ICON.open)}<span>Inbox</span></a></div>` : ''}
            </div>
            <div class="openvibe-nv-list" data-role="list" role="tabpanel" aria-label="All"></div>
            ${mode === 'panel' ? `<div class="openvibe-nv-foot"><span data-role="status"></span><a href="${esc(inboxUrl())}">Full inbox${svg(ICON.go)}</a></div>` : mode === 'dock' ? '' : '<div class="openvibe-nv-foot"><span data-role="status"></span></div>'}`;
        const list = root.querySelector('[data-role="list"]');
        const input = root.querySelector('input[type="search"]');
        let qTimer = null;
        input.addEventListener('input', () => {
            root.querySelector('.openvibe-nv-search').classList.toggle('has-q', !!input.value);
            clearTimeout(qTimer); qTimer = setTimeout(() => { v.q = input.value.trim(); reload(v); }, 260);
        });
        root.querySelector('.openvibe-nv-search .clear').addEventListener('click', () => { input.value = ''; v.q = ''; root.querySelector('.openvibe-nv-search').classList.remove('has-q'); reload(v); });
        // The menu's folded search (4.238.0): it opens on focus or a tap and folds when it is left empty.
        {
            const sb = root.querySelector('.openvibe-nv-search');
            const open = () => sb.classList.add('is-open');
            const fold = () => { if (!input.value) sb.classList.remove('is-open'); };
            input.addEventListener('focus', open);
            input.addEventListener('blur', () => setTimeout(fold, 120));
            input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !input.value) { e.stopPropagation(); input.blur(); } });
            sb.addEventListener('click', () => { if (!sb.classList.contains('is-open')) input.focus(); });
        }
        // Tabs: a click or the arrow keys (Home, End) pick one; the list reloads with Network's ?tab=.
        const tabs = [...root.querySelectorAll('.openvibe-nv-tabs [role="tab"]')];
        const selectTab = (btn, focus) => {
            tabs.forEach((b) => { const on = b === btn; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
            if (focus) btn.focus();
            try { btn.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* */ }
            v.tab = btn.dataset.tab;
            list.setAttribute('aria-label', (TABS.find(([id]) => id === v.tab) || ['', 'All'])[1]);
            reload(v);
        };
        tabs.forEach((btn) => btn.addEventListener('click', () => selectTab(btn)));
        const tabRow = root.querySelector('.openvibe-nv-tabs');
        // More filters past the edge: a fade says the row scrolls (4.150.0; "System" was cut off with no sign of more).
        if (tabRow && !tabRow.__more) {
            tabRow.__more = true;
            // 4.261.0 (the owner, 11-15: "add right arrow"): an arrow at each end that has more, and a press slides the row.
            const wrap = tabRow.parentElement && tabRow.parentElement.classList.contains('ovn-tabs-wrap') ? tabRow.parentElement : null;
            const goL = wrap && wrap.querySelector('.ovn-tabs-go.is-l'), goR = wrap && wrap.querySelector('.ovn-tabs-go.is-r');
            const more = () => {
                const right = tabRow.scrollWidth - tabRow.clientWidth - tabRow.scrollLeft > 4;
                tabRow.classList.toggle('is-more', right);
                tabRow.classList.toggle('is-back', tabRow.scrollLeft > 4);
                if (goR) goR.hidden = !right;
                if (goL) goL.hidden = !(tabRow.scrollLeft > 4);
            };
            const slide = (dir) => { try { tabRow.scrollBy({ left: dir * Math.max(120, tabRow.clientWidth * 0.7), behavior: 'smooth' }); } catch { tabRow.scrollLeft += dir * 160; } };
            if (goR) goR.addEventListener('click', () => slide(1));
            if (goL) goL.addEventListener('click', () => slide(-1));
            tabRow.addEventListener('scroll', more, { passive: true });
            if (typeof ResizeObserver === 'function') new ResizeObserver(more).observe(tabRow);
            setTimeout(more, 0);
        }
        const fade = () => { tabRow.classList.toggle('is-more', tabRow.scrollLeft + tabRow.clientWidth < tabRow.scrollWidth - 4); };
        tabRow.addEventListener('scroll', fade, { passive: true });
        v.fade = fade;
        root.querySelector('.openvibe-nv-tabs').addEventListener('keydown', (e) => {
            const i = tabs.indexOf(document.activeElement);
            if (i < 0) return;
            const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
            if (j >= 0) { e.preventDefault(); selectTab(tabs[j], true); }
        });
        const unreadBtn = root.querySelector('.openvibe-nv-unread');
        unreadBtn.addEventListener('click', () => { v.unread = !v.unread; unreadBtn.setAttribute('aria-pressed', String(v.unread)); try { localStorage.setItem('ovn-unread', v.unread ? '1' : '0'); } catch { /* */ } reload(v); });
        root.querySelector('[data-act="read-all"]').addEventListener('click', () => markAllRead());
        const footRead = root.querySelector('[data-act="read-all-foot"]'); if (footRead) footRead.addEventListener('click', () => markAllRead());
        root.querySelector('[data-act="push"]').addEventListener('click', () => togglePush(v));
        const closeBtn = root.querySelector('[data-act="close"]');
        if (closeBtn) closeBtn.addEventListener('click', () => closePanel());
        // Infinite scroll: load the next page when the user nears the bottom.
        list.addEventListener('scroll', () => {
            if (v.loading || !v.hasMore) return;
            if (list.scrollTop + list.clientHeight >= list.scrollHeight - 120) loadMore(v);
        });
        list.addEventListener('click', (e) => {
            if (e.target.closest('[data-act="ac"]')) { const anchor = _bellEl; closePanel(); openActions(anchor); return; }
            const item = e.target.closest('.openvibe-notif-item');
            if (!item || (item.__ovnSwipedAt && Date.now() - item.__ovnSwipedAt < 450)) return;
            // Edit (4.284.0; the owner, 11-16: "people want to completely delete their notifications … the edit mode … all
            // three"): a tap picks it; the bar below marks the picked read or deletes them.
            if (v.editing) { e.preventDefault(); e.stopPropagation(); pickNote(v, item); return; }
            const id = item.dataset.id;
            const ids = (item.dataset.ids || id).split(',').filter(Boolean);
            const act = e.target.closest('[data-row]');
            if (act) {
                e.stopPropagation();
                const menu = item.querySelector('.ovn-menu');
                if (act.dataset.row === 'more') {
                    const open = menu && menu.hidden;
                    v.root.querySelectorAll('.openvibe-notif-item.is-menu').forEach((x) => { x.classList.remove('is-menu'); const m = x.querySelector('.ovn-menu'); if (m) m.hidden = true; });
                    if (menu && open) { menu.hidden = false; item.classList.add('is-menu'); const first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
                    return;
                }
                if (menu) { menu.hidden = true; item.classList.remove('is-menu'); }
                if (act.dataset.row === 'go') { if (ids.length) markRead(ids); navigateTo(act.dataset.url); return; }
                if (act.dataset.row === 'settings') { navigateTo('https://openvibe.network/settings#notifications'); return; }
                if (act.dataset.row === 'dismiss') ids.forEach(x => dismiss(v, x));
                else if (act.dataset.row === 'read') markRead(ids);
                else if (act.dataset.row === 'mute') toggleMute(item, true);
                else if (act.dataset.row === 'mute-action') toggleMute(item, true);
                else if (act.dataset.row === 'unmute') toggleMute(item, false);
                else if (act.dataset.row === 'copy') copyText(act.dataset.cmd || '', act);
                return;
            }
            const n = v.items.find(x => String(x.id) === id);
            const unreadIds = ids.filter(x => { const it = v.items.find(y => String(y.id) === x); return it && !isRead(it); });
            if (unreadIds.length) markRead(unreadIds);
            const u = n && present(n).url;
            if (u) navigateTo(u);
        });
        list.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('ovn-row')) { e.preventDefault(); e.target.click(); } });
        // 4.249.0 (the owner, 11-14: "I don't like the three dots … an arrow that brings you to that thing"): the row goes
        // to its notice; its menu (Mark as read, Remove, Settings) opens on a long press, a right-click or Shift+F10.
        const openMenuOf = (item) => {
            v.root.querySelectorAll('.openvibe-notif-item.is-menu').forEach((x) => { x.classList.remove('is-menu'); const m = x.querySelector('.ovn-menu'); if (m) m.hidden = true; });
            const menu = item && item.querySelector('.ovn-menu'); if (!menu) return;
            menu.hidden = false; item.classList.add('is-menu'); const first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true });
        };
        list.addEventListener('contextmenu', (e) => { const item = e.target.closest('.openvibe-notif-item'); if (!item) return; e.preventDefault(); openMenuOf(item); });
        list.addEventListener('keydown', (e) => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') { const item = e.target.closest && e.target.closest('.openvibe-notif-item'); if (item) { e.preventDefault(); openMenuOf(item); } } });
        // A thumbnail or avatar that does not load leaves its row (no inline handlers: a site's CSP may forbid them).
        list.addEventListener('error', (e) => {
            const img = e.target;
            if (!img || img.tagName !== 'IMG') return;
            const row = img.closest('.ovn-row');
            if (img.classList.contains('thumb') && row) row.classList.remove('has-thumb');
            img.remove();
        }, true);
        attachRowSwipe(v, list);
        if (mode === 'dock') swipeHint(v);
        refreshPushButton(v);
        loadMutes();
        v.destroy = () => { clearTimeout(qTimer); v.seq++; };
        _views.set(root, v);
        paintTabCounts();
        return v;
    }
    /**
     * Touch: a row follows the finger sideways. Past a third of its width (at most 96 px), right marks it read and left
     * clears it (Network's dismiss); short of that it springs back. A vertical move is the list scrolling, not a swipe.
     */
    /** The first openings (4.249.0; the owner: "the first couple times … waits a sec and then does a little animation to
     *  let them know"): the top unread row slides a little aside, showing Clear under it, and back. */
    function swipeHint(v) {
        try {
            if (localStorage.getItem('ovn-swiped') === '1') return;
            // 12-12 (the owner's desktop shot of Alerts, "weird card outline"): the hint teaches a finger's swipe, so it plays
            // only where a finger is the pointer; with a mouse the row sliding aside showed its Clear edge for nothing.
            if (typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches) return;
            const n = Number(localStorage.getItem('ovn-hint') || 0); if (n >= 2) return;
            if (document.documentElement.getAttribute('data-ov-motion') === 'off') return;
            setTimeout(() => {
                const item = v.root.querySelector('.openvibe-notif-item.unread') || v.root.querySelector('.openvibe-notif-item');
                const row = item && item.querySelector('.ovn-row'); if (!row || !item.isConnected) return;
                localStorage.setItem('ovn-hint', String(n + 1));
                item.dataset.swipe = 'clear';
                row.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-72px)', offset: 0.4 }, { transform: 'translateX(-72px)', offset: 0.6 }, { transform: 'translateX(0)' }], { duration: 1300, easing: 'cubic-bezier(.2, .8, .2, 1)' })
                    .onfinish = () => { delete item.dataset.swipe; };
            }, 1100);
        } catch { /* storage refused: no hint */ }
    }
    function attachRowSwipe(v, list) {
        if (typeof root.PointerEvent !== 'function') return;
        let s = null;
        list.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse') return;
            const row = e.target.closest && e.target.closest('.ovn-row');
            if (!row || e.target.closest('button, a')) return;
            s = { row, item: row.parentNode, x0: e.clientX, y0: e.clientY, dx: 0, on: false, id: e.pointerId };
        });
        list.addEventListener('pointermove', (e) => {
            if (!s || e.pointerId !== s.id) return;
            const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
            if (!s.on) {
                if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
                if (Math.abs(dx) < 12) return;
                s.on = true; s.item.classList.add('swiping');
                try { s.row.setPointerCapture(e.pointerId); } catch { /* */ }
            }
            // 4.249.0 (the owner, 11-14: "swipe alerts out in either direction … like Android and Samsung … clearing them,
            // but you can still view the history"): either way clears, the row fading as it goes.
            s.dx = dx; s.t = e.timeStamp || Date.now(); if (!s.t0) s.t0 = s.t;
            s.item.dataset.swipe = dx > 0 ? 'read' : 'clear';
            const w0 = s.row.offsetWidth || 320;
            s.row.style.transform = `translateX(${dx}px)`;
            s.row.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / (w0 * 1.1)));
        });
        const end = () => {
            if (!s) return;
            const { row, item, dx, on } = s; const s0t = s.t || 0, s0t0 = s.t0 || 0; s = null;
            item.classList.remove('swiping');
            if (!on) return;
            item.__ovnSwipedAt = Date.now();
            const ids = (item.dataset.ids || item.dataset.id || '').split(',').filter(Boolean);
            const w = row.offsetWidth || 320;
            const far = Math.min(96, w / 3);
            const fast = Math.abs(dx) > 40 && Math.abs(dx) / Math.max(1, (s0t - s0t0)) > 0.6;   // a flick, px per ms
            const settle = () => setTimeout(() => { if (!item.classList.contains('swiping')) delete item.dataset.swipe; }, 220);
            row.style.transition = 'transform .26s cubic-bezier(.2, .8, .2, 1), opacity .26s ease';
            if (Math.abs(dx) > far || fast) {
                // Cleared: it slides off the side it was pushed to, read; in Unread it folds away, in All it stays as history.
                row.style.transform = `translateX(${dx > 0 ? w : -w}px)`; row.style.opacity = '0';
                if (ids.length) markRead(ids);
                setTimeout(() => {
                    if (v.unread) foldAway(v, item);
                    else { row.style.transition = 'none'; row.style.transform = ''; row.style.opacity = ''; item.classList.remove('unread'); settle(); requestAnimationFrame(() => { row.style.transition = ''; }); }
                }, 260);
                try { localStorage.setItem('ovn-swiped', '1'); } catch { /* */ }
                return;
            }
            row.style.transform = ''; row.style.opacity = '';
            settle();
        };
        list.addEventListener('pointerup', end);
        list.addEventListener('pointercancel', end);
    }
    function copyText(text, btn) {
        const done = () => { if (btn) { const was = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = was; }, 1400); } };
        try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, () => {}); return; } } catch { /* */ }
        done();
    }

    /**
     * A row leaves the list: it folds to nothing, then goes, and the day headers it leaves with nothing under them go
     * too (4.304.0; the owner's phone, 11-17: "These dates don't clear when you swipe everything away": TODAY,
     * YESTERDAY and SUNDAY stayed over an empty Unread list). Safe to call twice on one row.
     */
    function foldAway(v, item) {
        if (!item || item.__ovnFolding) return;
        item.__ovnFolding = true;
        const motion = document.documentElement.getAttribute('data-ov-motion');
        if (motion === 'off' || !item.isConnected) { item.remove(); tidyDays(v); return; }
        item.style.overflow = 'hidden';
        item.style.transition = 'height .22s ease, margin .22s ease, opacity .22s ease';
        item.style.height = `${item.offsetHeight}px`;
        requestAnimationFrame(() => { item.style.height = '0px'; item.style.marginBottom = '0px'; item.style.opacity = '0'; });
        setTimeout(() => { item.remove(); tidyDays(v); }, 240);
    }
    /**
     * Every day header with no row under it (before the next header, the Earlier line or the end) goes, folding away;
     * and when the unread part of an Unread list is left empty above the Earlier line, it says so in the one line a
     * list that opened with nothing unread shows.
     */
    function tidyDays(v) {
        const list = v.root.querySelector('[data-role="list"]');
        if (!list) return;
        const isItem = (el) => el.classList.contains('openvibe-notif-item') && !el.__ovnFolding;
        const stops = (el) => el.classList.contains('openvibe-nv-day') || el.classList.contains('openvibe-nv-earlier');
        const heads = [...list.querySelectorAll('.openvibe-nv-day')];
        heads.forEach((h, i) => {
            if (h.__ovnFolding) return;
            let el = h.nextElementSibling;
            while (el && !stops(el) && !isItem(el)) el = el.nextElementSibling;
            if (el && isItem(el)) return;
            h.__ovnFolding = true;
            // The last header goes: the next page's first row prints its own day again.
            if (i === heads.length - 1) v.lastDay = null;
            const motion = document.documentElement.getAttribute('data-ov-motion');
            if (motion === 'off' || typeof h.animate !== 'function') { h.remove(); return; }
            const a = h.animate([{ opacity: 1, height: `${h.offsetHeight}px` }, { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 200, easing: 'ease' });
            a.onfinish = () => h.remove();
        });
        if (v.unread && v.earlier && !list.querySelector('.ovn-caught')) {
            const first = [...list.children].find((el) => isItem(el) || el.classList.contains('openvibe-nv-earlier'));
            if (first && first.classList.contains('openvibe-nv-earlier')) first.insertAdjacentHTML('beforebegin', `<p class="ovn-caught">${svg(ICON.read)}<span>You're all caught up</span></p>`);
        }
    }

    function renderItems(v, { append = false, view = null } = {}) {
        const list = v.root.querySelector('[data-role="list"]');
        // The same notice repeated back to back reads as one row with a count and the sites it covers, but only when
        // the repeats come close together (4.289.0; the owner, 11-16: "Maticus went live three times in a row … these
        // should only consolidate if he goes live within like the same minute … an hour later … different
        // notifications"). A go-live folds into the one before it within 2 minutes (a stream that restarted), anything
        // else within 10 (three browser checks failing at once). Network announces a channel at most once an hour, so
        // separate go-lives are separate rows, and the Live tab's count matches what is listed.
        const groups = [];
        const atOf = (x) => { const d = parseDate(x && x.created_at); return d ? d.getTime() : NaN; };
        const foldWithin = (p) => (/^STREAM_LIVE$|_LIVE$/.test(String(p.type || '')) || p.kind === 'live' ? 2 * 60 * 1000 : 10 * 60 * 1000);
        const opsRows = new Map();   // 4.313.0: an operator alert's key → its row (the newest), for repeats days apart
        for (const n of v.items) {
            const p = present(n);
            // The same operator alert firing again ("Disk almost full" today, yesterday and Sunday: three rows, 11-18) is
            // one row: the newest, with how many times and since when.
            if (p.kind === 'ops' && opsRows.has(p.key)) {
                const o = opsRows.get(p.key);
                o.ids.push(String(n.id)); if (!isRead(n)) o.unread = true; o.first = n;
                o.chips = [...new Set(o.chips.concat(p.chips))].slice(0, 8);
                if (!o.cmd && p.command) o.cmd = p.command;
                continue;
            }
            const g = groups[groups.length - 1];
            const gap = g ? Math.abs(atOf(g.last) - atOf(n)) : NaN;
            const near = g && (!Number.isFinite(gap) || gap <= foldWithin({ ...p, type: n.type }));   // no date: fold as before
            if (g && g.p.key === p.key && near) {
                g.last = n;
                g.ids.push(String(n.id)); if (!isRead(n)) g.unread = true;
                g.chips = [...new Set(g.chips.concat(p.chips))].slice(0, 8);
                if (!g.cmd && p.command) g.cmd = p.command;
            } else {
                groups.push({ n, last: n, first: n, p, ids: [String(n.id)], unread: !isRead(n), chips: p.chips.slice(), cmd: p.command });
                if (p.kind === 'ops') opsRows.set(p.key, groups[groups.length - 1]);
            }
        }
        let lastDay = append ? v.lastDay : null;
        const html = groups.map(({ n, p, ids, unread, chips, cmd, first }) => {
            try {
                // M28: a keyed notice is one row that updates in place: its day and time are the last
                // sighting, its count is the server's (folded repeats only widen it), and a resolved one
                // reads settled. first_at says since when when that is another day.
                const key = n.notif_key != null ? String(n.notif_key) : (n.key != null ? String(n.key) : null);
                const countN = Math.max(Number(n.count) || 0, ids.length);
                const shownAt = n.last_at || n.created_at;
                const updated = !!(n.last_at && n.created_at && n.last_at !== n.created_at);
                const day = dayLabel(shownAt);
                const head = day !== lastDay ? `<div class="openvibe-nv-day">${esc(day)}</div>` : '';
                lastDay = day;
                const when = esc(timeAgo(shownAt));
                const whenTitle = esc([n.first_at ? `First ${parseDate(n.first_at)?.toLocaleString() || ''}` : '', n.last_at ? `Updated ${parseDate(n.last_at)?.toLocaleString() || ''}` : parseDate(n.created_at)?.toLocaleString() || ''].filter(Boolean).join(' \u00b7 '));
                const resolved = n.state === 'resolved';
                const muted = key != null && isMutedKey(n.service, key);
                const sinceAt = n.first_at || (first && first.created_at);
                const sincePart = countN > 1 && sinceAt && dayLabel(sinceAt) !== day ? `<span class="since">since ${esc(dayLabel(sinceAt).toLowerCase())}</span>` : '';
                const label = p.label ? `<span class="dot"></span><span>${esc(p.label)}</span>` : '';
                const thumb = p.kind === 'ops' ? null : thumbOf(n);
                return `${head}<div class="openvibe-notif-item ${unread ? 'unread' : ''}${p.kind === 'ops' ? ' is-ops' : ''}${resolved || (p.kind === 'ops' && p.severity === 'resolved') ? ' is-resolved' : ''}${muted ? ' is-muted' : ''}" data-id="${esc(n.id)}" data-ids="${esc(ids.join(','))}"${key != null ? ` data-key="${esc(key)}"` : ''}${n.service ? ` data-service="${esc(n.service)}"` : ''} style="--ovn-tone:${TONE[p.tone] || TONE.accent}">
                    <div class="ovn-under" aria-hidden="true"><span class="read">${svg(ICON.read)}Clear</span><span class="clear">Clear${svg(ICON.read)}</span></div>
                    <div class="ovn-row${thumb ? ' has-thumb' : ''}" tabindex="0">
                    ${unread ? '<span class="ovn-sr">Unread. </span>' : ''}
                    ${glyphHtml(n, p)}
                    <div class="content">
                        <div class="title"><span class="t">${esc(p.title)}</span></div>
                        ${p.message ? `<div class="msg" data-ov-private="message">${esc(p.message)}</div>` : ''}
                        ${chipsHtml({ ...p, chips })}
                        ${cmd ? `<button type="button" class="copy" data-row="copy" data-cmd="${esc(cmd)}">Copy fix command</button>` : ''}
                        ${actsHtml(n)}
                        ${needsHtml(n, p)}
                        <div class="meta">${opsSev(p)}${sincePart}${countN > 1 ? `<span class="count" title="${countN} times">\u00d7${countN}</span>` : ''}${resolved ? '<span class="resolved">Resolved</span>' : ''}${muted ? '<span class="muted-chip">Muted</span>' : ''}<span title="${whenTitle}">${updated ? `updated ${when}` : when}</span>${label}</div>
                    ${p.url ? `<span class="ovn-go" aria-hidden="true">${svg(ICON.go)}</span>` : ''}
                    <div class="ovn-menu" role="menu" hidden>${unread ? '<button type="button" role="menuitem" data-row="read">' + svg(ICON.read) + '<span>Mark as read</span></button>' : ''}<button type="button" role="menuitem" data-row="dismiss">${svg(ICON.trash)}<span>Remove this notice</span></button>${key != null && !resolved ? `<button type="button" role="menuitem" data-row="${muted ? 'unmute' : 'mute'}">${svg(muted ? ICON.bellOn : ICON.bellOff)}<span>${muted ? 'Unmute this alert' : 'Mute this alert'}</span></button>` : ''}<button type="button" role="menuitem" data-row="settings">${svg(ICON.gear)}<span>Notification settings</span></button></div>
                    </div>
                    ${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" loading="lazy">` : ''}
                    </div>
                </div>`;
            } catch { return ''; }
        }).join('');
        v.lastDay = lastDay;
        if (!append) list.innerHTML = v.tab === 'agents' ? `<button type="button" class="ovn-ac-link" data-act="ac">${svg(GLYPH.spark)}<span>Everything your agents are doing</span><small>running · waiting · done</small></button>` : '';
        if (!v.items.length && !append && earlierNext(view || v)) {
            list.insertAdjacentHTML('beforeend', `<p class="ovn-caught">${svg(ICON.read)}<span>You're all caught up</span></p><div class="openvibe-nv-more"><span class="spinner"></span></div>`);
            Promise.resolve().then(() => loadMore(view || v));   // right after the first page's load settles
        } else if (!v.items.length) {
            const [t0, s0] = TAB_EMPTY[v.tab] || TAB_EMPTY.all;
            const acLink = v.tab === 'agents' ? `<button type="button" class="ovn-ac-link" data-act="ac">${svg(GLYPH.spark)}<span>Everything your agents are doing</span><small>running · waiting · done</small></button>` : '';
            const title = v.q ? 'Nothing matches that search' : (v.unread ? 'You\'re all caught up' : t0);
            const sub = v.q ? 'Try other words.' : (v.unread ? 'Nothing unread here.' : s0);
            list.innerHTML = `${acLink}<div class="openvibe-nv-empty"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.empty}</svg><b>${esc(title)}</b>${esc(sub)}</div>`;
        } else {
            const old = list.querySelector('.openvibe-nv-more'); if (old) old.remove();
            list.insertAdjacentHTML('beforeend', html);
            if (v.hasMore || earlierNext(view || v)) moreMark(view || v, list);   // the real view, never the tail's copy (its offset is stale)
        }
        paintFaces(list);
        paintMutes();
        const st = v.root.querySelector('[data-role="status"]');
        if (st) st.textContent = statusText(view || v);
    }

    /** 4.274.0 (the owner's phone, 11-15: "not loading": the alerts opened on 11 unread and the other 710 never came):
     *  with Unread on, the list opens on what is unread and, past it, goes on to the earlier ones (read) under an
     *  Earlier line, a page at a time as you scroll, like a phone's notification centre. A search stays within the unread. */
    const earlierNext = (v) => !!(v.unread && !v.q && !v.hasMore && v.earlier && v.earlier.hasMore);
    function statusText(v) {
        if (v.total == null) return '';
        if (v.unread && v.earlier && v.earlier.total > 0) return `${v.total} unread · ${v.total + v.earlier.total} in all`;
        // 12-12 (ui-note #636: "30 of 77 unread" beside Clear all left its scope unclear): what is shown, said as shown.
        if (v.items.length >= v.total) return `${v.total}${v.unread ? ' unread' : ''}`;
        return `Showing ${v.items.length} of ${v.total}${v.unread ? ' unread' : ''}`;
    }

    /** The end of a list with more behind it (4.260.0; the owner, 11-15: "auto-load more as you scroll down … lazy load
     *  … in an optimized async way"): a quiet mark the next page loads behind when it comes within a screen of view,
     *  one page at a time. Without IntersectionObserver it is the old Load more button. */
    function moreMark(v, list) {
        if (!list) return;
        if (v.io) { v.io.disconnect(); v.io = null; }
        if (typeof IntersectionObserver !== 'function') {
            list.insertAdjacentHTML('beforeend', '<div class="openvibe-nv-more"><button type="button" data-act="more">Load more</button></div>');
            const b = list.querySelector('[data-act="more"]'); if (b) b.addEventListener('click', () => loadMore(v));
            return;
        }
        list.insertAdjacentHTML('beforeend', '<div class="openvibe-nv-more is-auto" aria-hidden="true"><span class="spinner"></span></div>');
        const mark = list.querySelector('.openvibe-nv-more.is-auto');
        v.io = new IntersectionObserver((entries) => {
            if (!entries.some((e) => e.isIntersecting) || v.loading || (!v.hasMore && !earlierNext(v))) return;
            v.io.disconnect(); v.io = null;
            loadMore(v);
        }, { rootMargin: '0px 0px 900px 0px' });
        v.io.observe(mark);
    }
    const _pagesInFlight = new Map();
    async function fetchPage(v, offset, { earlier = false } = {}) {
        const params = new URLSearchParams({ limit: String(v.pageSize || PAGE_SIZE), offset: String(offset) });
        if (earlier) params.set('read_only', '1');
        else if (v.unread) params.set('unread_only', '1');
        if (v.tab && v.tab !== 'all') params.set('tab', v.tab);
        if (v.q) params.set('q', v.q);
        // 4.262.0: the same page asked for twice at once is one request (as the menu opened, the inbox's own load, the
        // sign-in event and the menu's refresh each asked for the first page: three times, 11-15). Each caller gets its
        // own copy of the list.
        const url = `/api/notifications?${params}`;
        let shared = _pagesInFlight.get(url);
        if (!shared) { shared = apiJson(url).finally(() => _pagesInFlight.delete(url)); _pagesInFlight.set(url, shared); }
        return shared.then((d) => ({ ...d, notifications: (d && d.notifications ? d.notifications.slice() : []) }));
    }
    
    // ── Edit: pick notices, then mark them read or delete them; or delete them all (4.284.0) ──
    function editBar(v) {
        if (v.editBar) return v.editBar;
        const bar = document.createElement('div'); bar.className = 'ovn-ebar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Your notifications'); bar.hidden = true;
        bar.innerHTML = '<span class="ovn-ebar-n"></span><button type="button" data-e="all">Select all</button><button type="button" data-e="read">Mark read</button><button type="button" class="is-danger" data-e="del">Delete</button>';
        bar.addEventListener('click', (e) => { const b = e.target.closest('[data-e]'); if (b) editAct(v, b.dataset.e, b); });
        v.root.appendChild(bar);
        v.editBar = bar;
        return bar;
    }
    /** Unread on, a tab other than All, or a search: the list is part of the account, not all of it. */
    const narrowed = (v) => !!(v.unread || (v.tab && v.tab !== 'all') || v.q);
    /** The rows of the view itself: with Unread on, the read ones under the Earlier line (or "all caught up") are not. */
    function viewRows(v) {
        const rows = [...v.root.querySelectorAll('.openvibe-notif-item')];
        const cut = v.unread && v.root.querySelector('[data-role="list"] .openvibe-nv-earlier, [data-role="list"] .ovn-caught');
        return cut ? rows.filter((r) => !(cut.compareDocumentPosition(r) & 4)) : rows;   // 4: r follows the line
    }
    const rowIds = (rows) => rows.flatMap((r) => (r.dataset.ids || r.dataset.id || '').split(',').filter(Boolean));
    /** The notices a narrowed Delete all removes: the view's rows, less any read one from the Earlier window that an in-place
     *  refresh folded into an unread row above the line (same title within minutes: one row "×2", one of them read). */
    const viewIds = (v, rows) => rowIds(rows).filter((id) => !(v.unread && v.earlierIds && v.earlierIds.has(id)));
    async function dismissIds(ids) {
        for (let i = 0; i < ids.length; i += 6) {
            await Promise.all(ids.slice(i, i + 6).map((id) => apiJson(`/api/notifications/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }).catch(() => null)));
        }
    }
    function pickedIds(v) { return [...v.picked].flatMap((id) => { const row = v.root.querySelector(`.openvibe-notif-item[data-id="${CSS.escape(String(id))}"]`); return ((row && row.dataset.ids) || String(id)).split(',').filter(Boolean); }); }
    function paintEdit(v) {
        const bar = editBar(v);
        bar.hidden = !v.editing;
        v.root.classList.toggle('is-editing', !!v.editing);
        v.root.querySelectorAll('.openvibe-notif-item').forEach((row) => {
            const on = v.picked.has(row.dataset.id);
            row.classList.toggle('is-picked', on);
            if (v.editing) { row.setAttribute('role', 'checkbox'); row.setAttribute('aria-checked', String(on)); if (!row.tabIndex || row.tabIndex < 0) row.tabIndex = 0; }
            else { row.removeAttribute('role'); row.removeAttribute('aria-checked'); }
        });
        const n = v.picked.size;
        const rows = viewRows(v);
        const every = rows.length > 0 && rows.every((r) => v.picked.has(r.dataset.id));
        bar.querySelector('.ovn-ebar-n').textContent = n ? `${n} selected` : 'Tap notices to pick them';
        const all = bar.querySelector('[data-e="all"]');
        // 12-24: the armed label says what the third press removes: the account's total only in the plain All view, else
        // the notices of this view (Unread, a tab, a search), which is all it removes there.
        const k = narrowed(v) ? viewIds(v, rows).length : 0;
        all.textContent = every ? (v.allArmed ? (narrowed(v) ? (v.hasMore ? `Delete these ${k}` : `Delete all ${k}`) : `Delete all ${v.total || ''}`.trim()) : 'Delete everything') : 'Select all';
        all.classList.toggle('is-danger', every && !!v.allArmed);
        bar.querySelector('[data-e="read"]').disabled = !n;
        bar.querySelector('[data-e="del"]').disabled = !n;
    }
    function pickNote(v, item) {
        const id = item.dataset.id;
        if (v.picked.has(id)) v.picked.delete(id); else v.picked.add(id);
        v.allArmed = false;
        paintEdit(v);
    }
    function setEditing(v, on) {
        v.editing = !!on; v.picked = new Set(); v.allArmed = false;
        paintEdit(v);
    }
    async function editAct(v, what, button) {
        const rows = [...v.root.querySelectorAll('.openvibe-notif-item')];
        if (what === 'all') {
            const mine = viewRows(v);
            if (!mine.length) return;
            if (!mine.every((r) => v.picked.has(r.dataset.id))) { mine.forEach((r) => v.picked.add(r.dataset.id)); v.allArmed = false; return paintEdit(v); }
            // Everything picked: a second press arms "Delete all", a third deletes them. Only the plain All view deletes
            // every notice on the account; Unread, a tab or a search dismisses the notices it shows, one by one (12-24).
            if (!v.allArmed) { v.allArmed = true; return paintEdit(v); }
            button.disabled = true;
            if (narrowed(v)) {
                mine.forEach((r) => r.classList.add('is-going'));
                await dismissIds(viewIds(v, mine));
            } else {
                try { await apiJson('/api/notifications', { method: 'DELETE' }); } catch { /* reload says what is left */ }
            }
            button.disabled = false;   // Edit can be opened again on this list
            setEditing(v, false); return reload(v);
        }
        const ids = pickedIds(v);
        if (!ids.length) return;
        button.disabled = true;
        // Mark read is the row's own read (12-27): the badge, the tabs' counts and the other tabs follow the answer, and a
        // read the account did not take puts the rows back as unread.
        if (what === 'read') { v.picked = new Set(); paintEdit(v); return markRead(ids); }
        // Delete: each picked notice dismissed on the account (six at a time); the rows fold away as they go.
        rows.filter((r) => v.picked.has(r.dataset.id)).forEach((r) => r.classList.add('is-going'));
        await dismissIds(ids);
        v.picked = new Set();
        setTimeout(() => { reload(v).then(() => paintEdit(v)); }, 240);
    }

    async function reload(v) {
        const seq = ++v.seq;
        // A list loaded afresh is never armed (an account switch reloads it too); Unread, the tab or the search changed:
        // the picks belonged to the old list as well.
        const key = `${v.unread ? 1 : 0}|${v.tab}|${v.q}`, moved = v.viewKey !== undefined && v.viewKey !== key;
        if (v.allArmed || (moved && v.picked && v.picked.size)) { if (moved) v.picked = new Set(); v.allArmed = false; if (v.editBar) paintEdit(v); }
        v.viewKey = key;
        loadTabCounts();
        if (v.fade) setTimeout(v.fade, 0);
        v.loading = true; v.offset = 0; v.items = []; v.ids = new Set(); v.earlierIds = new Set(); v.hasMore = false; v.total = null; v.lastDay = null;
        v.earlier = v.unread ? { offset: 0, hasMore: true, total: null, started: false } : null;
        if (v.io) { v.io.disconnect(); v.io = null; }
        const list = v.root.querySelector('[data-role="list"]');
        list.innerHTML = '<div class="openvibe-nv-more"><span class="spinner"></span></div>';
        try {
            const data = await fetchPage(v, 0);
            if (seq !== v.seq) return;
            v.items = data.notifications || []; v.items.forEach(n => v.ids.add(String(n.id)));
            v.hasMore = !!data.has_more; v.total = data.total ?? null; v.offset = v.items.length; v.loadedAt = Date.now();
            // 4.334.0 (11-21: a "1" on Alerts over "0 unread"): an unread list with no search and no tab is the count.
            if (v.unread && !v.q && (!v.tab || v.tab === 'all') && Number.isFinite(Number(data.total)) && Number(data.total) !== _unreadCount) {
                setBadge(Number(data.total), { quiet: true }); broadcast({ type: 'unread', count: Number(data.total) });
            }
            if (typeof v.onCount === 'function') { try { v.onCount(v.total); } catch { /* */ } }
            renderItems(v);
            if (v.editing) paintEdit(v);
        } catch (e) {
            if (seq !== v.seq) return;
            list.innerHTML = `<div class="openvibe-nv-empty"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.empty}</svg><b>${e.status === 401 ? 'Sign in to see your notifications' : 'Could not load notifications'}</b>${e.status === 401 ? '' : 'Check your connection and try again.'}</div>`;
        } finally { if (seq === v.seq) { v.loading = false; v.refreshDeferred = false; } }
    }
    async function loadMore(v) {
        const earlier = earlierNext(v);
        if (v.loading || (!v.hasMore && !earlier)) return;
        const seq = v.seq; v.loading = true;
        const more = v.root.querySelector('.openvibe-nv-more'); if (more) more.innerHTML = '<span class="spinner"></span>';
        try {
            const data = await fetchPage(v, earlier ? v.earlier.offset : v.offset, { earlier });
            if (seq !== v.seq) return;
            const fresh = (data.notifications || []).filter(n => !v.ids.has(String(n.id)) && (!earlier || isRead(n)));
            fresh.forEach(n => { v.ids.add(String(n.id)); if (earlier) (v.earlierIds || (v.earlierIds = new Set())).add(String(n.id)); });
            v.items = v.items.concat(fresh);
            if (earlier) { v.earlier.offset += (data.notifications || []).length; v.earlier.hasMore = !!data.has_more && (data.notifications || []).length > 0; v.earlier.total = data.total ?? v.earlier.total; }
            else { v.hasMore = !!data.has_more; v.offset += (data.notifications || []).length; v.total = data.total ?? v.total; }
            // Re-render only the tail to keep the scroll position.
            const old = v.root.querySelector('.openvibe-nv-more'); if (old) old.remove();
            const list = v.root.querySelector('[data-role="list"]');
            if (earlier && !v.items.length && !v.earlier.hasMore) { v.earlier = null; renderItems(v); return; }
            if (earlier && fresh.length && !v.earlier.started) {
                v.earlier.started = true; v.lastDay = null;
                // "Earlier" parts unread rows from read ones; with no unread row above it, it only stacked over "Today"
                // (11-21), so the caught-up line stands alone and the day lines follow.
                const unreadAbove = list && [...list.children].some((x) => x.classList && x.classList.contains('openvibe-notif-item'));
                if (list && unreadAbove) list.insertAdjacentHTML('beforeend', '<div class="openvibe-nv-earlier" role="separator">Earlier</div>');
                else if (list && !list.querySelector('.ovn-caught')) list.insertAdjacentHTML('beforeend', `<p class="ovn-caught">${svg(ICON.read)}<span>You're all caught up</span></p>`);
            }
            if (fresh.length) { const tail = { ...v, items: fresh }; renderItems(tail, { append: true, view: v }); v.lastDay = tail.lastDay; }
            else if (v.hasMore || earlierNext(v)) moreMark(v, list);
            const st = v.root.querySelector('[data-role="status"]');
            if (st) st.textContent = statusText(v);
        } catch {
            // Keep what we have; the end of the list offers the page again.
            const list = v.root.querySelector('[data-role="list"]');
            const old = v.root.querySelector('.openvibe-nv-more'); if (old) old.remove();
            if (list && (v.hasMore || earlierNext(v))) { list.insertAdjacentHTML('beforeend', '<div class="openvibe-nv-more"><button type="button" data-act="more">Load more</button></div>'); const b = list.querySelector('[data-act="more"]'); if (b) b.addEventListener('click', () => loadMore(v)); }
        }
        finally {
            v.loading = false;
            if (v.refreshDeferred) { v.refreshDeferred = false; refreshView(v); }
        }
    }
    // Ownership of a Clear all's optimistic row paint, not the account's read state. A confirmed read
    // or a replaced row must never be rolled back by an older refused clear.
    const _clearReadPending = new WeakMap();
    function applyReadLocally(v, ids, all, optimistic = false) {
        const set = new Set((ids || []).map(String));
        for (const n of v.items) if (all || set.has(String(n.id))) {
            if (!optimistic) _clearReadPending.delete(n);
            n.is_read = 1;
        }
        v.root.querySelectorAll('.openvibe-notif-item.unread').forEach(el => {
            const elIds = (el.dataset.ids || el.dataset.id || '').split(',');
            if (all || elIds.some(x => set.has(x))) {
                el.classList.remove('unread'); el.querySelector('.unread-dot')?.remove(); el.querySelector('[data-row="read"]')?.remove();
                // In an Unread list, read is gone: it folds away like a swipe (4.304.0, "Clear all" left the rows standing).
                // A row being swiped folds once it has slid off (the swipe's own end), not under the finger.
                if (v.unread && !el.closest('.is-editing') && !(Date.now() - (el.__ovnSwipedAt || 0) < 400)) foldAway(v, el);
            }
        });
    }

    // The counts on the tabs (Network GET /api/notifications/unread-by-tab, 4.30.0): read when a list loads, after a read
    // or a clear, and when the badge changes with a list showing; a Network without the route shows none.
    let _tabCounts = null, _tabAt = 0;
    function loadTabCounts(force) {
        if (!hasSession() || !_views.size) return;
        if (!force && Date.now() - _tabAt < 4000) return;
        _tabAt = Date.now();
        apiJson('/api/notifications/unread-by-tab').then((d) => { _tabCounts = (d && d.tabs) || null; paintTabCounts(); }).catch(() => { _tabCounts = null; paintTabCounts(); });
    }
    function paintTabCounts() {
        for (const v of _views.values()) {
            for (const [id, label] of TABS) {
                const el = v.root.querySelector(`[data-n="${id}"]`);
                if (!el) continue;
                const n = id === 'all' || !_tabCounts ? 0 : Math.max(0, Number(_tabCounts[id]) || 0);
                el.textContent = n ? (n > 99 ? '99+' : String(n)) : '';
                el.parentNode.setAttribute('aria-label', n ? `${label}, ${n} unread` : label);
            }
            sortTabs(v);
        }
    }
    /** The tabs in the order that helps (4.260.0; the owner, 11-15: "sorted by … which one has the most notifications, or
     *  … a default order that makes the most sense"): All first, then the tabs with the most unread, then the rest in
     *  their own order (Mentions, Live, Deals & alerts, System, Agents). The open tab stays open wherever it lands. */
    function sortTabs(v) {
        const bar = v.root.querySelector('.openvibe-nv-tabs');
        if (!bar) return;
        const n = (id) => (id === 'all' || !_tabCounts ? 0 : Math.max(0, Number(_tabCounts[id]) || 0));
        const order = TABS.map(([id], i) => ({ id, i, n: n(id) }))
            .sort((a, b) => (a.id === 'all' ? -1 : b.id === 'all' ? 1 : (b.n - a.n) || (a.i - b.i)));
        const now = [...bar.querySelectorAll('[data-tab]')].map((b) => b.dataset.tab).join(',');
        if (now === order.map((x) => x.id).join(',')) return;
        for (const x of order) { const b = bar.querySelector(`[data-tab="${x.id}"]`); if (b) bar.appendChild(b); }
    }
    function listShowing() { return [..._views.values()].some((v) => v.mode !== 'panel' || (_panelEl && _panelEl.classList.contains('open'))); }

    // ── Mutations ───────────────────────────────────────────
    // Whose answer this is (12-27): the token's value as the request goes (the navbar passes a function that reads it per
    // request, so the function itself never changes), asked again when the answer comes. Another account by then (or a
    // renewed token): nothing of the answer is said, drawn or sent to the other tabs, and the count is asked afresh.
    async function sameAccountLater() {
        const now = () => tokenValue().then((t) => t || null, () => null);
        const tok = await now();
        return async () => { if ((await now()) === tok) return true; pollUnread(); return false; };
    }
    async function markRead(ids) {
        ids = (ids || []).map(String).filter(Boolean);
        if (!ids.length) return;
        const set = new Set(ids), was = new Map();
        for (const v of _views.values()) { was.set(v, new Set(v.items.filter((n) => !isRead(n) && set.has(String(n.id))).map((n) => String(n.id)))); applyReadLocally(v, ids, false, true); }
        const here = await sameAccountLater();
        try {
            const data = ids.length === 1
                ? await apiJson(`/api/notifications/${encodeURIComponent(ids[0])}/read`, { method: 'POST' })
                : await apiJson('/api/notifications/read-batch', { method: 'POST', body: { ids } });
            if (!(await here())) return;   // another account now: its own lists and count
            broadcast({ type: 'read', ids });   // other tabs once the account has it, never before
            // A list refresh asked for before the read may land after it: the rows are read again now, and a refresh still
            // on its way is followed by one more once it settles.
            for (const v of _views.values()) { applyReadLocally(v, ids, false); if (v.loading) v.refreshDeferred = true; }
            if (data && typeof data.unread === 'number') setBadge(data.unread, { quiet: true }), broadcast({ type: 'unread', count: data.unread });
            else pollUnread();
        } catch {
            if (!(await here())) return;
            // Not read on the account (a 500, offline): the rows it greyed are unread again, then the count is asked.
            for (const [v, back] of was) {
                if (!back.size || ![..._views.values()].includes(v)) continue;
                let any = false;
                for (const n of v.items) if (back.has(String(n.id)) && isRead(n)) { n.is_read = 0; any = true; }
                if (!any) continue;
                renderItems(v);
                const list = v.root.querySelector('[data-role="list"]');
                if (list && v.unread && v.earlierIds && v.earlierIds.size) drawSeam(list);
                if (v.editing) paintEdit(v);
            }
            pollUnread();
        }
        loadTabCounts(true);
    }
    async function markAllRead() {
        const here = await sameAccountLater();
        const mark = {}, was = new Map(), seen = new Set();
        for (const v of _views.values()) {
            const back = [];
            for (const n of v.items) {
                seen.add(String(n.id));
                if (!isRead(n)) { back.push(n); _clearReadPending.set(n, mark); }
            }
            was.set(v, back);
            applyReadLocally(v, [], true, true);
        }
        try {
            const data = await apiJson('/api/notifications/read-all', { method: 'POST', body: {} });
            if (!(await here())) return;
            // Peers re-read the server rather than marking every row they hold read: one that arrived there after the
            // write is still unread on the account.
            broadcast({ type: 'refresh' });
            // Redraw only rows that were present when we cleared; new arrivals keep their state.
            for (const v of _views.values()) { applyReadLocally(v, [...seen], false); if (v.loading) v.refreshDeferred = true; }
            const newUnread = [..._views.values()].some(v => v.items.some(n => !seen.has(String(n.id)) && !isRead(n)));
            if (data && typeof data.unread === 'number' && !newUnread) {
                setBadge(data.unread, { quiet: true }); broadcast({ type: 'unread', count: data.unread });
            } else pollUnread();
        } catch {
            if (!(await here())) return;
            for (const [v, back] of was) {
                if (![..._views.values()].includes(v)) continue;
                let any = false;
                for (const n of back) {
                    if (_clearReadPending.get(n) !== mark) continue;
                    _clearReadPending.delete(n);
                    if (v.items.includes(n) && isRead(n)) { n.is_read = 0; any = true; }
                }
                if (!any) continue;
                renderItems(v);
                const list = v.root.querySelector('[data-role="list"]');
                if (list && v.unread && v.earlierIds && v.earlierIds.size) drawSeam(list);
                if (v.editing) paintEdit(v);
            }
            pollUnread();
        }
        loadTabCounts(true);
    }
    async function dismiss(v, id) {
        const n = v.items.find(x => String(x.id) === String(id));
        v.items = v.items.filter(x => String(x.id) !== String(id));
        const row = v.root.querySelector(`.openvibe-notif-item[data-id="${CSS.escape(String(id))}"]`);
        if (row) {
            const rest = (row.dataset.ids || '').split(',').filter(x => x && x !== String(id));
            if (rest.length) { row.dataset.ids = rest.join(','); row.dataset.id = rest[0]; const c = row.querySelector('.title .count'); if (c) { if (rest.length > 1) c.textContent = `×${rest.length}`; else c.remove(); } }
            else { row.remove(); tidyDays(v); }
        }
        if (v.total != null) v.total = Math.max(0, v.total - 1);
        if (!v.items.length) renderItems(v);
        const here = await sameAccountLater();
        try {
            await apiJson(`/api/notifications/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
            if (!(await here())) return;   // another account now: one off its count would be wrong
            if (n && !isRead(n)) { setBadge(Math.max(0, _unreadCount - 1), { quiet: true }); loadTabCounts(true); }
        } catch { /* */ }
    }

    // ── Polling / toasts ────────────────────────────────────
    // A poll refresh (07:57): reload() would reset to page one and drop focus -- an
    // unchanged poll must neither lose the older rows already scrolled into view nor
    // yank keyboard focus off the row being worked on. Refetch the loaded window in
    // place, keep the old DOM until the new rows land, then restore focus/scroll.
    async function refreshView(v, pollAt) {
        // A view that finished loading after this poll began already shows newer data than
        // the poll's counts: refetching it would ask the same first page twice (the init
        // poll landing just after the opening load). The next poll catches up regardless.
        if (pollAt && v.loadedAt && v.loadedAt >= pollAt) return;
        // A page load in flight owns the list right now (08:36): reloading here would clear
        // the loaded windows and discard the in-flight page's valid response. Defer to when
        // it settles (loadMore's finally), then refresh in place as usual.
        if (v.loading && v.items && v.items.length > 0) { v.refreshDeferred = true; loadTabCounts(); return; }
        if (v.loading || !v.items || v.items.length === 0) return reload(v);
        const seq = ++v.seq;
        const size = v.pageSize || PAGE_SIZE;
        // The primary window's own size (v.offset), not the row total: in the Unread view
        // v.items also holds the Earlier (read) rows below the line, and counting them here
        // would fetch unread pages nobody asked for.
        const want = Math.max(v.offset || 0, size);
        // The loaded window in the Unread view is two windows: the unread page(s) and, below
        // the Earlier line, the read pages already scrolled into. Both are refetched in place
        // below; the earlier offset is recomputed from the refetch, never carried over stale
        // (08:21: an unchanged poll dropped the Earlier rows yet left their offset advanced,
        // so the next page skipped a window of read rows nobody had seen).
        const wantEarlier = v.unread && v.earlier && v.earlier.offset > 0 ? v.earlier.offset : 0;
        const ae = document.activeElement;
        const focusRow = ae && v.root.contains(ae) ? ae.closest('[data-id]') : null;
        const focusId = focusRow ? focusRow.dataset.id : null; 
        const focusSig = ae && focusRow ? (ae.getAttribute('aria-label') || ae.className || ae.tagName) : null;
        const listEl = v.root.querySelector('[data-role="list"]');
        let scroller = listEl;
        while (scroller && scroller !== v.root && !(scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
        const prevScroll = scroller ? scroller.scrollTop : 0;
        loadTabCounts();
        v.loading = true;
        try {
            const fetched = [];
            let lastHasMore = v.hasMore;
            for (let off = 0; off < want; off += size) {
                const data = await fetchPage(v, off);
                if (seq !== v.seq) return;
                fetched.push(...(data.notifications || []));
                lastHasMore = !!data.has_more;
                if (data.total != null) v.total = data.total;
                if (!data.has_more || fetched.length >= want) break;
            }
            if (seq !== v.seq) return;
            let earlierFetched = null; let earlierHasMore = false; let earlierTotal = null;
            if (wantEarlier > 0) {
                earlierFetched = [];
                for (let off = 0; off < wantEarlier; off += size) {
                    const data = await fetchPage(v, off, { earlier: true });
                    if (seq !== v.seq) return;
                    earlierFetched.push(...(data.notifications || []));
                    earlierHasMore = !!data.has_more;
                    if (data.total != null) earlierTotal = data.total;
                    if (!data.has_more || earlierFetched.length >= wantEarlier) break;
                }
            }
            if (seq !== v.seq) return;
            const seen = new Set();
            const items = [];
            for (const n of fetched) { const id = String(n.id); if (!seen.has(id)) { seen.add(id); items.push(n); } }
            let earlierItems = [];
            if (earlierFetched) {
                earlierItems = earlierFetched.filter((n) => isRead(n) && !seen.has(String(n.id)));
                for (const n of earlierItems) seen.add(String(n.id));
                v.earlier.offset = earlierFetched.length;
                v.earlier.hasMore = earlierHasMore && earlierFetched.length > 0;
                if (earlierTotal != null) v.earlier.total = earlierTotal;
                v.earlier.started = earlierItems.length > 0;
            }
            v.items = items.concat(earlierItems); v.ids = seen; v.offset = items.length;
            v.earlierIds = new Set(earlierItems.map((n) => String(n.id)));   // the read ones of the Earlier window, for Delete all
            v.hasMore = fetched.length < want ? false : lastHasMore;
            renderItems(v);
            if (earlierItems.length && listEl) drawSeam(listEl);
            v.loadedAt = Date.now();
            if (scroller) scroller.scrollTop = prevScroll;
            if (focusId && ae) {
                const row = v.root.querySelector(`.openvibe-notif-item[data-id="${CSS.escape(String(focusId))}"]`)
                    || [...v.root.querySelectorAll('.openvibe-notif-item')].find((x) => (x.dataset.ids || '').split(',').includes(String(focusId)));
                const target = row && ([...row.querySelectorAll('button, a, [tabindex]')].find((el) => el.tagName === ae.tagName && (el.getAttribute('aria-label') || el.className || el.tagName) === focusSig) || row.querySelector('button, a, [tabindex]'));
                if (target) { try { target.focus({ preventScroll: true }); } catch { /* noop */ } }
            }
            if (typeof v.onCount === 'function') { try { v.onCount(v.total); } catch { /* */ } }
        } catch { /* keep the current rows: a failed poll refresh changes nothing */ }
        finally {
            if (seq === v.seq) {
                v.loading = false;
                // A poll that landed mid-refresh deferred (08:49): drain it here, while this
                // refresh still owns the view -- manual pagination must not be the only drain.
                if (v.refreshDeferred) { v.refreshDeferred = false; refreshView(v); }
            }
        }
    }
    // renderItems draws rows and day heads; the Earlier seam is loadMore's DOM work, redone after a whole redraw at the
    // same place: the line when unread rows stand above, the caught-up line when none do.
    function drawSeam(listEl) {
        const firstRead = [...listEl.children].find((x) => x.classList && x.classList.contains('openvibe-notif-item') && !x.classList.contains('unread'));
        if (!firstRead) return;
        let at = firstRead;
        const prev = at.previousElementSibling;
        if (prev && prev.classList.contains('openvibe-nv-day')) at = prev;
        const unreadAbove = [...listEl.children].some((x) => x.classList && x.classList.contains('openvibe-notif-item') && x.classList.contains('unread'));
        if (unreadAbove) at.insertAdjacentHTML('beforebegin', '<div class="openvibe-nv-earlier" role="separator">Earlier</div>');
        else if (!listEl.querySelector('.ovn-caught')) at.insertAdjacentHTML('beforebegin', `<p class="ovn-caught">${svg(ICON.read)}<span>You're all caught up</span></p>`);
    }
    function reloadOpenViews() {
        for (const [el, v] of _views) {
            const visible = v.mode === 'inbox' || (v.mode === 'dock' && !el.classList.contains('is-preview'))
                || (_panelEl && _panelEl.classList.contains('open'));
            if (visible) refreshView(v, _lastPoll);
        }
    }
    let _polling = false;
    async function pollUnread() {
        if (_polling || !hasSession()) return;
        _polling = true;
        _lastPoll = Date.now();
        try {
            const data = await apiJson('/api/notifications/unread-count');
            const prev = _unreadCount;
            const count = Number(data.count) || 0;
            setBadge(count);
            if (count > prev && _lastSeenAt) {
                // Something new arrived: fetch what's newer than the last thing we saw.
                const params = new URLSearchParams({ unread_only: '1', limit: '5', since: _lastSeenAt });
                const nd = await apiJson(`/api/notifications?${params}`);
                // Only what is unread and newer than the last thing seen, whatever the server answered.
                const since = _lastSeenAt;
                const fresh = (nd.notifications || []).filter(n => n && !n.is_read && (!since || String(n.created_at || '') > since)).slice().reverse();
                for (const n of fresh) { showToast(n); playSound(n.priority); }
            }
            // An open list stays honest even when the count does not rise (07:42): a
            // coalesced repeat (same row, sightings +1) or a resolution elsewhere leaves
            // the unread count unchanged or lower, and the old count>prev gate skipped
            // the reload -- stale xN/status in the visible list. Toasts stay gated above.
            reloadOpenViews();
            const newest = await newestCreatedAt();
            if (newest) _lastSeenAt = newest;
        } catch { /* offline / signed out — try again next tick */ }
        finally { _polling = false; }
    }
    async function newestCreatedAt() {
        try { const d = await apiJson('/api/notifications/newest'); const c = d.notification && d.notification.created_at; return c ? String(c) : null; } catch { return null; }
    }
    function startPolling() {
        stopPolling();
        if (!hasSession()) return;
        newestCreatedAt().then(c => { _lastSeenAt = c || new Date().toISOString(); pollUnread(); });
        _pollTimer = setInterval(() => { if (!liveOpen() || Date.now() - _lastPoll >= REALTIME_POLL) pollUnread(); }, POLL_INTERVAL);
    }
    function stopPolling() { if (_pollTimer) clearInterval(_pollTimer); _pollTimer = null; }

    // notification-live.js's content hash (scripts/sibling-revs.js writes it), so a release gives it a new URL.
    const NOTIFY_REV = { 'notification-live.js': '260f68a06065', 'notification-ui.css': '792a6c21e1eb' };
    // ── Realtime (notification-live.js) ─────────────────────
    function liveOpen() { return !!(_live && _live.state().state === 'open'); }
    /** One re-read for a burst of events (a go-live fan-out, a replay after a reconnect); a gap re-reads open lists too. */
    function soon(all) {
        _soonAll = _soonAll || all;
        if (_soon) return;
        _soon = setTimeout(() => {
            _soon = null;
            if (_polling) { soon(false); return; }   // a poll in flight may predate the event: read again after it
            const lists = _soonAll; _soonAll = false;
            pollUnread();
            if (lists) for (const v of _views.values()) reload(v);
        }, 300);
    }
    function liveSrc() {
        if (_config.liveSrc) return _config.liveSrc;
        const m = /^(https?:\/\/[^?#]*\/)notification-ui\.js(?:[?#]|$)/.exec(SELF_SRC);
        return `${m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/')}notification-live.js${NOTIFY_REV['notification-live.js'] ? `?v=${NOTIFY_REV['notification-live.js']}` : ''}`;
    }
    let _liveLoading = null;
    function loadLive() {
        if (root.OVNotificationLive) return Promise.resolve(root.OVNotificationLive);
        return _liveLoading || (_liveLoading = new Promise((ok) => {
            const sc = document.createElement('script');
            sc.src = liveSrc(); sc.async = true;
            sc.onload = () => ok(root.OVNotificationLive || null);
            sc.onerror = () => { _liveLoading = null; ok(null); };
            document.head.appendChild(sc);
        }));
    }
    function startRealtime() {
        if (!_config.realtime || !hasSession() || typeof root.EventSource !== 'function') return;
        if (_live) { _live.restart(); return; }
        loadLive().then((L) => {
            if (!L || _live || !_config.realtime || !hasSession()) return;
            _live = L.create({
                ticketUrl: `${_config.apiBase}/api/v1/realtime/ticket`,
                token: () => tokenValue(),
                credentials: isCrossOrigin() ? 'omit' : 'include',
                // The menu's Feed count (search.js): a look at the Feed on another device clears it here too.
                topics: ['network.feed.seen'],
                onEvent: (ev) => {
                    if (ev.event_type !== 'network.feed.seen' || !ev.payload || typeof ev.payload.seen_at !== 'string') return;
                    try { document.dispatchEvent(new CustomEvent('openvibe-feed-seen', { detail: { seen_at: ev.payload.seen_at } })); } catch { /* */ }
                },
                onNotification: () => soon(false),
                onGap: () => soon(true),
            });
            _live.start();
        });
    }
    function stopRealtime() { if (_live) _live.stop(); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollUnread(); });

    // ── Panel ───────────────────────────────────────────────
    function createPanel() {
        const panel = document.createElement('div');
        panel.className = 'openvibe-notif-panel';
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Notifications');
        document.body.appendChild(panel);
        buildView(panel, { mode: 'panel' });
        attachSheetDrag(panel);
        document.addEventListener('click', (e) => {
            if (panel.classList.contains('open') && !panel.contains(e.target) && !(_bellEl && _bellEl.contains(e.target))) closePanel();
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.classList.contains('open')) closePanel(); });
        _panelEl = panel;
        return panel;
    }
    function closePanel() {
        if (_panelEl && _panelEl.contains(document.activeElement) && _bellEl) { try { _bellEl.focus({ preventScroll: true }); } catch { /* */ } }
        _panelEl?.classList.remove('open'); _bellEl?.classList.remove('open'); _bellEl?.setAttribute('aria-expanded', 'false');
        if (_panelEl) _panelEl.style.transform = '';
        document.documentElement.classList.remove('ovn-sheet-open');
        syncLayer();
    }
    /** Phones: the sheet's head drags down; past 110 px it closes, short of that it springs back. */
    function attachSheetDrag(panel) {
        const head = panel.querySelector('.openvibe-nv-head');
        if (!head || typeof root.PointerEvent !== 'function') return;
        let y0 = null, dy = 0;
        head.addEventListener('pointerdown', (e) => {
            if (!isPhone() || e.pointerType === 'mouse' || e.target.closest('button, a')) return;
            y0 = e.clientY; dy = 0; panel.style.transition = 'none';
            try { head.setPointerCapture(e.pointerId); } catch { /* */ }
        });
        head.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = `translateY(${dy}px)`; });
        const end = () => {
            if (y0 == null) return;
            y0 = null;
            panel.style.transition = 'transform .2s ease';
            if (dy > 110) closePanel(); else panel.style.transform = '';
            setTimeout(() => { panel.style.transition = ''; }, 220);
        };
        head.addEventListener('pointerup', end);
        head.addEventListener('pointercancel', end);
    }
    function togglePanel() {
        if (!_panelEl) createPanel();
        const opening = !_panelEl.classList.contains('open');
        if (opening && window.OpenVibePanels && !_panelEl.__registered) { _panelEl.__registered = true; window.OpenVibePanels.register({ el: _panelEl, openClass: 'open', id: 'notifications', close: () => { if (_panelEl.classList.contains('open')) togglePanel(); } }); window.OpenVibePanels.closeAll(_panelEl); }
        if (opening) {
            // Sit directly under the site's navbar, whatever its height (sticky bars, banners, safe areas).
            const bar = _bellEl && _bellEl.closest('nav, header, .navbar');
            const bottom = bar ? bar.getBoundingClientRect().bottom : (_bellEl ? _bellEl.getBoundingClientRect().bottom : 56);
            _panelEl.style.setProperty('--ovn-top', Math.max(8, Math.round(bottom) + 6) + 'px');
            if (!_panelEl.__esc) { _panelEl.__esc = (e) => { if (e.key === 'Escape' && _panelEl.classList.contains('open')) togglePanel(); }; document.addEventListener('keydown', _panelEl.__esc); }
        }
        if (!opening) { closePanel(); return; }
        _panelEl.classList.add('open');
        _bellEl?.classList.add('open');
        _bellEl?.setAttribute('aria-expanded', 'true');
        document.documentElement.classList.toggle('ovn-sheet-open', isPhone());
        syncLayer();
        reload(_views.get(_panelEl)); refreshPushButton(_views.get(_panelEl)); pollUnread();
        // Focus the chosen tab, so the keyboard starts in the panel (Escape and the bell bring it back).
        setTimeout(() => { try { _panelEl.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true }); } catch { /* */ } }, 0);
    }

    // ── Web Push ────────────────────────────────────────────
    function pushSupported() { return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext; }
    function urlBase64ToUint8Array(b64) {
        const padding = '='.repeat((4 - (b64.length % 4)) % 4);
        const base64 = (b64 + padding).replace(/-/g, '+').replace(/_/g, '/');
        const raw = window.atob(base64); const out = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }
    async function currentSubscription() {
        if (!pushSupported()) return null;
        try { const reg = await navigator.serviceWorker.getRegistration(_config.swPath); return reg ? await reg.pushManager.getSubscription() : null; } catch { return null; }
    }
    async function pushStatus() {
        const supported = pushSupported();
        const sub = supported ? await currentSubscription() : null;
        return { supported, permission: supported ? Notification.permission : 'unsupported', subscribed: !!sub };   // compat: pushSupported() checks Notification
    }
    async function enablePush() {
        if (!pushSupported()) throw new Error('This browser does not support push notifications');
        if (!hasSession()) throw new Error('Sign in first');
        // compat: pushSupported() above checks Notification
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked for this site in your browser settings' : 'Permission not granted');
        const reg = await navigator.serviceWorker.register(_config.swPath, { scope: '/' });
        await navigator.serviceWorker.ready;
        const { publicKey } = await apiJson('/api/push/vapid-key');
        if (!publicKey) throw new Error('Push is not configured on the server');
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
        await apiJson('/api/push/subscribe', { method: 'POST', body: { subscription: { ...sub.toJSON(), userAgent: navigator.userAgent.slice(0, 200) } } });
        try { localStorage.setItem('ov_push_enabled', '1'); } catch { /* */ }
        return true;
    }
    async function disablePush() {
        const sub = await currentSubscription();
        if (sub) {
            try { await apiJson('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); } catch { /* */ }
            try { await sub.unsubscribe(); } catch { /* */ }
        }
        try { localStorage.removeItem('ov_push_enabled'); } catch { /* */ }
        return true;
    }
    async function refreshPushButton(v) {
        const btn = v && v.root.querySelector('[data-act="push"]');
        if (!btn) return;
        const st = await pushStatus();
        if (!st.supported) { btn.style.display = 'none'; return; }
        btn.style.display = '';
        btn.classList.toggle('on', st.subscribed);
        btn.innerHTML = st.subscribed ? `${svg(ICON.bellOn)}<span>Push on</span>` : `${svg(ICON.bellOff)}<span>Enable push</span>`;
        btn.title = st.subscribed ? 'Push alerts are on for this device: select to turn off' : (st.permission === 'denied' ? 'Notifications are blocked in your browser settings' : 'Get alerts on this device even when the site is closed');
        btn.disabled = st.permission === 'denied' && !st.subscribed;
    }
    async function togglePush(v) {
        const note = v.root.querySelector('[data-role="note"]');
        const say = (msg, ms = 4000) => { if (!note) return; note.textContent = msg; note.style.display = ''; clearTimeout(note._t); note._t = setTimeout(() => { note.style.display = 'none'; }, ms); };
        try {
            const st = await pushStatus();
            if (st.subscribed) { await disablePush(); say('Push alerts are off for this device.'); }
            else { await enablePush(); say('Push alerts are on: you\'ll get them here even when this site is closed.'); }
        } catch (e) { say(e.message || 'Could not change push setting', 6000); }
        for (const view of _views.values()) refreshPushButton(view);
    }

    // ── Public API ──────────────────────────────────────────
    const OpenVibeNotifications = {
        init(opts = {}) {
            Object.assign(_config, opts);
            _quietAt = 0; loadQuiet();   // quiet hours before the first notice can arrive
            injectStyles();
            if (opts.preferences) Object.assign(_preferences, opts.preferences);
            channel();
            startPolling();
            startRealtime();
            // If the user enabled push on this device before, make sure the worker is registered.
            try { if (pushSupported() && localStorage.getItem('ov_push_enabled') === '1') navigator.serviceWorker.register(_config.swPath, { scope: '/' }).catch(() => {}); } catch { /* */ }
        },
        destroy() {
            stopPolling();
            stopRealtime();
            _toastContainer?.remove(); _panelEl?.remove();
            _toastContainer = null; if (_panelEl) _views.delete(_panelEl); _panelEl = null; _queue.length = 0;
        },
        /** What a tap on the bell does instead of its own panel: fn() returns true when it handled it (navbar.js: the Dock). */
        setBellAction(fn) { _bellAction = typeof fn === 'function' ? fn : null; },
        /** New messages, counted on the bell with the notifications (navbar.js): 0 takes them off. */
        setMessages(count) { const prev = _msgs; _msgs = Math.max(0, Number(count) || 0); paintBell(_msgs > prev); },
        /** How many notifications are unread (not counting messages). */
        unread() { return _unreadCount; },
        /** Create and inject the bell icon. Returns the DOM element. */
        createBell(container) {
            injectStyles();
            const bell = createBellEl();
            if (container && _config.actions !== false && !container.querySelector('.openvibe-actions-btn')) container.appendChild(createActionsEl());
            if (container) container.appendChild(bell);
            pollUnread();
            return bell;
        },
        /** Open the Action Center (the ✦) from a site's own control. */
        openActions(anchor) { injectStyles(); openActions(anchor || null); },
        /** Full-page inbox (same list, filters, search, infinite scroll) rendered into a container. */
        renderInbox(container, opts = {}) {
            injectStyles();
            if (!container) return null;
            container.classList.add('openvibe-notif-inbox');
            const v = buildView(container, { mode: 'inbox' });
            if (opts.tab) { v.tab = opts.tab; container.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('active', b.dataset.tab === opts.tab); b.setAttribute('aria-selected', String(b.dataset.tab === opts.tab)); }); }
            reload(v);
            return v;
        },
        /** The You tab's preview (4.211.0): the newest three, no tools; Show all opens the whole list in place. */
        renderMenuNotifications(container, onCount) {
            injectStyles();
            if (!container) return null;
            container.classList.add('openvibe-notif-dock', 'is-preview');
            const v = buildView(container, { mode: 'dock' });
            v.pageSize = 3; v.onCount = onCount;
            reload(v);
            // Edit from outside (You's pencil, 4.284.0): pick, mark read, delete.
            container.addEventListener('ov-notes-edit', (e) => { setEditing(v, !!(e.detail && e.detail.on)); });
            return { showAll() { container.classList.remove('is-preview'); v.pageSize = PAGE_SIZE; reload(v); }, edit(on) { setEditing(v, on === undefined ? !v.editing : !!on); } };
        },
        unmountDock(container) {
            const v = _views.get(container);
            if (!v || v.mode !== 'dock') return;
            if (v.destroy) v.destroy();
            _views.delete(container);
            container.classList.remove('openvibe-notif-dock');
        },
        /** Programmatically show a toast (real-time events). Marks nothing on the server. */
        push(notification) {
            showToast(notification);
            playSound(notification.priority);
            if (!notification.id) return;
            setBadge(_unreadCount + 1);
        },
        /** Re-fetch the badge and any open lists (call after an in-page action). */
        refresh() { pollUnread(); for (const v of _views.values()) reload(v); },
        markRead(ids) { return markRead(Array.isArray(ids) ? ids : [ids]); },
        markAllRead,
        setPreferences(prefs) { Object.assign(_preferences, prefs); },
        setToken(token) {
            _config.token = token;
            if (token || !isCrossOrigin()) { startPolling(); startRealtime(); } else { stopPolling(); stopRealtime(); setBadge(0, { quiet: true }); }
        },
        /** The realtime feed's state ({ state: 'off' | 'ticket' | 'connecting' | 'open' | 'backoff' | 'hidden' | 'blocked' | 'failed' | 'signed-out' | 'unavailable', … }), or null when off. */
        realtimeState() { return _live ? _live.state() : null; },
        /** How a notification reads (title, message, chips, tone, glyph, group key): the same for toasts and the list. */
        present,
        togglePanel, closePanel,
        enablePush, disablePush, pushStatus,
        get unreadCount() { return _unreadCount; },
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = OpenVibeNotifications;
    else root.OpenVibeNotifications = OpenVibeNotifications;

})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
