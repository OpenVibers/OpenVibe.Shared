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
//        each event or gap re-reads the count. Polling stays: every 15 s without a stream, every 2 min with one.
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
    const GLYPH = {
        live: '<circle cx="12" cy="12" r="2.6"/><path d="M6.4 6.4a8 8 0 0 0 0 11.2M17.6 6.4a8 8 0 0 1 0 11.2M9.2 9.2a4 4 0 0 0 0 5.6M14.8 9.2a4 4 0 0 1 0 5.6"/>',
        people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><circle cx="17.2" cy="9.4" r="2.4"/><path d="M15.6 14.4a4.5 4.5 0 0 1 5.4 4.6"/>',
        chat: '<path d="M4.5 5.5h15v10.5H10l-5.5 4z"/>',
        game: '<path d="M6.5 8.5h11a3.5 3.5 0 0 1 3.5 3.5v2.6a2.9 2.9 0 0 1-5.1 1.9L14.2 14.6H9.8L8.1 16.5A2.9 2.9 0 0 1 3 14.6V12a3.5 3.5 0 0 1 3.5-3.5z"/><path d="M8.3 10.6v3M6.8 12.1h3"/><path d="M15.6 11.4h.01M17.2 12.9h.01"/>',
        coin: '<circle cx="12" cy="12" r="8.2"/><path d="M14.6 9.6c-.6-.9-1.5-1.3-2.6-1.3-1.5 0-2.6.8-2.6 1.9s1.1 1.6 2.6 1.9 2.6.8 2.6 2-1.1 1.9-2.6 1.9c-1.1 0-2.1-.5-2.6-1.3M12 6.6v1.7M12 15.7v1.7"/>',
        tag: '<path d="M4 4.5h7.2l8.8 8.8-6.7 6.7-8.8-8.8z"/><circle cx="8.4" cy="8.9" r="1.3"/>',
        trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5.2a3 3 0 0 0 3 3.6M16 6h2.8a3 3 0 0 1-3 3.6M12 13v3.6M8.6 20h6.8"/>',
        shield: '<path d="M12 3.2l7 3v5.2c0 4.3-2.9 7.8-7 9.6-4.1-1.8-7-5.3-7-9.6V6.2z"/>',
        gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M6 18l1.6-1.6M16.4 7.6L18 6"/>',
        grid: '<rect x="4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.6"/>',
        pulse: '<path d="M3 12.5h4.2l2.3-5.5 4.2 10.5 2.3-5h4.9"/>',
        check: '<path d="M5 12.6l4.6 4.6L19 7.6"/>',
        bell: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/>',
        // The set's solid bell (openvibe-shared/glyphs): shown where the person prefers solid icons (4.71.0).
        bellSolid: '<path d="M5.8 16.2V11a6.2 6.2 0 0 1 12.4 0v5.2l1.7 2.3H4.1ZM9.9 19.6h4.2a2.1 2.1 0 0 1-4.2 0Z"/>',
        key: '<circle cx="8.2" cy="14.8" r="4"/><path d="M11.1 12l8.2-8.2M16.4 6.7l2.3 2.3M14.2 8.9l1.8 1.8"/>',
        spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.4 15.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
        people: '<circle cx="9.2" cy="7.9" r="3"/><path d="M3.6 19.1c0-3.1 2.6-5.1 5.6-5.1s5.6 2.1 5.6 5.1M15.7 5a3 3 0 0 1 0 5.9M17.6 14.3c1.8 0.6 2.8 2.3 2.8 4.8"/>',   // 4.286.0: People (glyphs.js members)
        agent: '<rect x="5" y="8.2" width="14" height="10.8" rx="3.6"/><path d="M12 8.2V5.4M9.4 13.4h.01M14.6 13.4h.01M3 12.6v2.6M21 12.6v2.6"/><circle cx="12" cy="4.4" r="1"/>',
        eye: '<path d="M2.8 12s3.4-6.2 9.2-6.2 9.2 6.2 9.2 6.2-3.4 6.2-9.2 6.2S2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.8"/>',
        screen: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2.2"/><path d="M9 20h6M12 16v4"/>',
    };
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
    function injectStyles() {
        if (document.getElementById('openvibe-notif-styles')) return;
        const style = document.createElement('style');
        style.id = 'openvibe-notif-styles';
        style.textContent = `
            @keyframes ovn-in-up { from { transform: translateY(14px) scale(.98); opacity: 0; } to { transform: none; opacity: 1; } }
            @keyframes ovn-in-down { from { transform: translateY(-14px) scale(.98); opacity: 0; } to { transform: none; opacity: 1; } }
            @keyframes ovn-out { to { transform: translateX(24px); opacity: 0; } }
            @keyframes ovn-badge-pop { 0%,100% { transform: scale(1); } 50% { transform: scale(1.22); } }
            @keyframes ovn-bell-ring { 0%{ transform: rotate(0); } 12%{ transform: rotate(13deg); } 24%{ transform: rotate(-12deg); } 36%{ transform: rotate(8deg); } 48%{ transform: rotate(-4deg); } 60%{ transform: rotate(0); } }
            @keyframes ovn-panel-in { from { transform: translateY(-8px); opacity: 0; } to { transform: none; opacity: 1; } }
            @keyframes ovn-sheet-up { from { transform: translateY(48px); opacity: .5; } to { transform: none; opacity: 1; } }
            @keyframes ovn-hop { 0%, 80%, 100% { transform: translateY(0); opacity: .45; } 40% { transform: translateY(-4px); opacity: 1; } }

            /* Toasts. Opaque cards on the theme's raised surface; held (hidden, timers paused) while a menu is open. */
            .openvibe-toast-container { position: fixed; z-index: 2147482600; display: flex; flex-direction: column; gap: 10px; pointer-events: none;
                right: max(16px, env(safe-area-inset-right, 0px)); bottom: calc(max(16px, env(safe-area-inset-bottom, 0px))); width: min(380px, calc(100vw - 32px));
                font-family: inherit; transition: opacity .18s ease; }
            .openvibe-toast-container.ovn-held { opacity: 0; visibility: hidden; }
            .openvibe-toast-container.ovn-phone { top: var(--ovn-top, 64px); bottom: auto; left: max(8px, env(safe-area-inset-left, 0px)); right: max(8px, env(safe-area-inset-right, 0px)); width: auto; }
            .openvibe-toast { pointer-events: auto; position: relative; overflow: hidden; display: grid; grid-template-columns: 38px 1fr; gap: 12px; align-items: start;
                padding: 12px 34px 12px 12px; border-radius: 16px; cursor: pointer; touch-action: pan-y;
                background: var(--bg-elevated, var(--bg-card, #1f2129)); color: var(--text-primary, #ececf1);
                border: 1px solid var(--border, rgba(255,255,255,.1)); box-shadow: 0 18px 40px rgba(0,0,0,.34), 0 2px 6px rgba(0,0,0,.2);
                animation: ovn-in-up .26s cubic-bezier(.2,.8,.2,1); }
            .ovn-phone .openvibe-toast { animation-name: ovn-in-down; }
            .openvibe-toast::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--ovn-tone, var(--accent, #3b82f6)); }
            .openvibe-toast:hover, .openvibe-toast:focus-visible { border-color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 55%, var(--border, #333)); outline: none; }
            .openvibe-toast.removing { animation: ovn-out .24s ease forwards; }
            .openvibe-toast-body { min-width: 0; }
            .openvibe-toast-title { display: flex; align-items: baseline; gap: 6px; min-width: 0; font-size: 14px; font-weight: 650; line-height: 1.3; }
            .openvibe-toast-title .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .openvibe-toast-title .n { flex: none; font-size: 12px; font-weight: 700; padding: 1px 7px; border-radius: 999px; color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 50%, var(--text-primary, #ececf1)); background: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 16%, transparent); }
            .openvibe-toast-sub { margin-top: 1px; font-size: 12px; color: var(--text-muted, #8b8b96); display: flex; gap: 6px; align-items: center; }
            .openvibe-toast-msg { margin-top: 4px; font-size: 13px; line-height: 1.4; color: var(--text-secondary, #b6b6c0); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
            .openvibe-toast-actions { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
            .openvibe-toast-actions button, .openvibe-toast-actions a { font: inherit; font-size: 12.5px; font-weight: 650; padding: 7px 13px; border-radius: 999px; cursor: pointer; text-decoration: none; line-height: 1;
                border: 1px solid var(--border, rgba(255,255,255,.12)); background: transparent; color: var(--text-primary, #ececf1); }
            .openvibe-toast-actions .primary { background: var(--accent-strong, var(--accent, #3472d8)); border-color: transparent; color: var(--on-accent-strong, var(--on-accent, #fff)); }
            .openvibe-toast-close { position: absolute; top: 8px; right: 8px; width: 26px; height: 26px; border-radius: 50%; border: none; background: transparent; color: var(--text-muted, #8b8b96); cursor: pointer; display: grid; place-items: center; font-size: 16px; line-height: 1; }
            .openvibe-toast-close:hover { background: var(--bg-hover, rgba(255,255,255,.06)); color: var(--text-primary, #ececf1); }
            .openvibe-toast-progress { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; transform-origin: left; background: var(--ovn-tone, var(--accent, #3b82f6)); opacity: .7; }
            .openvibe-toast-more { margin-left: auto; flex: none; font: inherit; font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 999px; cursor: pointer;
                border: 1px solid color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 40%, var(--border, #333)); background: transparent; color: var(--text-secondary, #b6b6c0); }
            .openvibe-toast.priority-critical { border-color: color-mix(in srgb, var(--ovn-tone) 60%, var(--border, #333)); }

            /* The glyph (or avatar with a glyph badge), shared by toasts and the list. */
            /* 4.249.0 (the owner, 11-14: no "tacky like circle design"): the kind's glyph alone, in its colour; a face stays round. */
            .ovn-glyph { position: relative; width: 44px; height: 44px; display: grid; place-items: center; flex: none;
                color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 78%, var(--text-primary, #ececf1)); }
            .ovn-glyph svg { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
            .ovn-glyph.ovn-avatar { border-radius: 50%; background: var(--bg-tertiary, #2a2b33); }
            .ovn-glyph.ovn-avatar img { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; display: block; }
            .ovn-glyph .ovn-badge { position: absolute; right: -3px; bottom: -3px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center;
                background: var(--ovn-tone, var(--accent, #3b82f6)); color: var(--bg-elevated, var(--bg-card, #1f2129)); box-shadow: 0 0 0 2px var(--bg-elevated, var(--bg-card, #1f2129)); }
            .ovn-glyph .ovn-badge svg { width: 11px; height: 11px; stroke-width: 2.4; }
            .ovn-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
            .ovn-chip { font-size: 12px; font-weight: 600; line-height: 1; padding: 4px 8px; border-radius: 999px; color: var(--text-secondary, #b6b6c0); background: var(--bg-tertiary, rgba(255,255,255,.06)); border: 1px solid var(--border, rgba(255,255,255,.08)); }
            .ovn-chip.sev { color: color-mix(in srgb, var(--ovn-tone) 50%, var(--text-primary, #ececf1)); background: color-mix(in srgb, var(--ovn-tone) 14%, transparent); border-color: transparent; text-transform: uppercase; letter-spacing: .03em; font-size: 12px; }

            .openvibe-bell { position: relative; cursor: pointer; padding: 6px; display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; }
            html[data-ov-icons=solid] .openvibe-bell svg.has-s { stroke-width: 0; } html[data-ov-icons=solid] .openvibe-bell svg > .ovg-s { display: inline; fill: currentColor; stroke: none; } .openvibe-bell svg > .ovg-s { display: none; }
            .openvibe-bell svg { color: var(--text-secondary, #b0b0b8); width: 22px; height: 22px; fill: none; stroke: var(--text-secondary, #b0b0b8); stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; transition: stroke .2s; }
            .openvibe-bell:hover svg, .openvibe-bell.open svg { stroke: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-bell:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            .openvibe-bell .badge { position: absolute; top: 1px; right: 0; min-width: 17px; height: 17px; padding: 0 5px; box-sizing: border-box; background: color-mix(in srgb, var(--live-red, #e5484d), #000 20%); color: #fff; border-radius: 999px;
                font-size: 10px; font-weight: 750; display: flex; align-items: center; justify-content: center; line-height: 1; pointer-events: none; box-shadow: 0 0 0 2px var(--bg-primary, #111);
                font-variant-numeric: tabular-nums; animation: ovn-badge-pop .36s ease; }
            .openvibe-bell .badge.hidden { display: none; }
            .openvibe-bell.ringing svg { animation: ovn-bell-ring .7s ease; transform-origin: 50% 15%; }
            /* The ✦ beside the bell: the Action Center (desktop; phones reach it from the bell's Agents tab). */
            .openvibe-actions-btn { position: relative; cursor: pointer; padding: 6px; display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; }
            .openvibe-actions-btn svg { width: 21px; height: 21px; fill: none; stroke: var(--text-secondary, #b0b0b8); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; transition: stroke .2s; }
            .openvibe-actions-btn:hover svg, .openvibe-actions-btn.open svg { stroke: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-actions-btn:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            @media (max-width: 640px) { .openvibe-actions-btn { display: none; } }
            .ovn-ac-link { display: flex; align-items: center; gap: 10px; width: calc(100% - 12px); margin: 6px; padding: 10px 14px; border-radius: 14px; border: 1px dashed color-mix(in srgb, var(--accent, #3b82f6) 45%, var(--border, #333));
                background: color-mix(in srgb, var(--accent, #3b82f6) 7%, transparent); color: var(--text-primary, #ececf1); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; text-align: left; }
            .ovn-ac-link svg { width: 18px; height: 18px; flex: none; fill: none; stroke: var(--accent-light, var(--accent, #60a5fa)); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

            /* The panel (desktop popover, phone sheet) and the full inbox share one list view. */
            .openvibe-notif-panel { position: fixed; z-index: 99999; display: none; flex-direction: column; overflow: hidden;
                top: var(--ovn-top, 62px); right: max(8px, env(safe-area-inset-right, 0px)); width: min(420px, calc(100vw - 16px));
                max-height: calc(100vh - var(--ovn-top, 62px) - 12px); max-height: calc(100dvh - var(--ovn-top, 62px) - 12px - env(safe-area-inset-bottom, 0px));
                background: var(--bg-elevated, var(--bg-secondary, #1d1f27)); color: var(--text-primary, #ececf1); border: 1px solid var(--border, rgba(255,255,255,.1));
                border-radius: 18px; box-shadow: 0 24px 60px rgba(0,0,0,.45); animation: ovn-panel-in .2s cubic-bezier(.2,.8,.2,1); font-family: inherit; }
            .openvibe-notif-panel.open { display: flex; }
            .openvibe-notif-panel, .openvibe-notif-inbox, .openvibe-notif-dock { --ovn-bg: var(--bg-elevated, var(--bg-secondary, #1d1f27)); }
            /* 12-12 (the owner's desktop shot of the menu's Alerts): in the menu the list is on the menu's own panel, so its
               sticky tools, its day labels and its rows take that colour, not a second grey band (#1d1f27) across it. */
            .ovs-notifications-host.openvibe-notif-dock { --ovn-bg: var(--bg-secondary, #121826); }
            .openvibe-notif-dock { display: flex; flex-direction: column; min-height: 0; flex: 1; color: var(--text-primary, #ececf1); }
            .openvibe-notif-dock .openvibe-nv-head { display: none; }
            /* 4.225.0 (the owner, 11-12: "scrolling is very buggy … on mobile … especially in notifications"): inside the menu
               the list is not a scroll box of its own. It never overflowed there, but as a scroll box that holds its
               overscroll it took every swipe that began on a notice and passed none of it to the menu, so nothing moved.
               One scroller per layer: the menu's own list. */
            .openvibe-notif-dock .openvibe-nv-list { flex: none; overflow: visible; overscroll-behavior: auto; }
            .openvibe-notif-dock .openvibe-nv-tools { padding-top: 10px; }
            /* 4.238.0 (the owner, 11-13: "a waste of space … moved into the corner as … little buttons … expand when
               you tap them"): in the menu the tabs, a search glyph and an Unread glyph share one row; search opens over
               the tabs while you type and folds back when it is empty. The full inbox keeps its wide field. */
            .openvibe-notif-dock .openvibe-nv-tools { position: relative; flex-direction: row; align-items: center; gap: 6px; padding: 6px 12px 0; }
            .openvibe-notif-dock .openvibe-nv-tabs { order: 0; flex: 1 1 auto; min-width: 0; }
            .openvibe-notif-dock .openvibe-nv-find { order: 1; flex: none; display: flex; align-items: center; gap: 6px; padding-bottom: 3px; }
            .openvibe-notif-dock .openvibe-nv-empty { padding: 22px 16px 24px; }
            .openvibe-notif-dock .openvibe-nv-empty svg { width: 56px; height: 56px; margin-bottom: 10px; }
            .openvibe-notif-dock .openvibe-nv-foot { padding: 8px 12px 10px; }
            .openvibe-notif-dock .openvibe-nv-foot .ovn-foot-read, .openvibe-notif-dock .openvibe-nv-foot a { display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 14px; border-radius: 999px;
              font-size: 13px; font-weight: 750; text-decoration: none; background: color-mix(in srgb, var(--text-primary, #ececf1) 7%, transparent); color: var(--text-primary, #ececf1); }
            .openvibe-notif-dock .openvibe-nv-foot a { background: color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent); color: var(--accent-light, var(--accent, #93c5fd)); }
            .openvibe-notif-dock .openvibe-nv-foot .ovn-foot-read:hover, .openvibe-notif-dock .openvibe-nv-foot a:hover { filter: brightness(1.15); }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search { flex: none; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; opacity: .78;
              background: color-mix(in srgb, var(--text-primary, #ececf1) 7%, transparent); transition: opacity .15s; }
            .openvibe-notif-dock .openvibe-nv-search > svg { position: absolute; left: 9px; top: 50%; width: 18px; height: 18px; margin: 0; transform: translateY(-50%); pointer-events: none; }
            .openvibe-notif-dock .openvibe-nv-search:not(.is-open) input { width: 36px; min-width: 0; padding: 0; opacity: 0; cursor: pointer; }
            .openvibe-notif-dock .openvibe-nv-search:not(.is-open) .clear { display: none; }
            .openvibe-notif-dock .openvibe-nv-search.is-open { position: absolute; z-index: 2; left: 12px; right: 52px; top: 6px; width: auto; height: 38px; border-radius: 12px; opacity: 1; cursor: auto;
              background: var(--bg-secondary, #141a24); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 50%, transparent), 0 8px 22px -10px rgba(0, 0, 0, .7); animation: ovnSearchIn .18s ease-out; }
            .openvibe-notif-dock .openvibe-nv-search.is-open input { width: 100%; }
            @keyframes ovnSearchIn { from { opacity: 0; transform: scaleX(.9); transform-origin: right center; } }
            .openvibe-notif-dock .openvibe-nv-unread { width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 50%; border: 0; font-size: 0; opacity: .78;
              background: color-mix(in srgb, var(--text-primary, #ececf1) 7%, transparent); }
            .openvibe-notif-dock .openvibe-nv-unread svg { width: 18px; height: 18px; }
            .openvibe-notif-dock .openvibe-nv-unread[aria-pressed="true"], .openvibe-notif-dock .openvibe-nv-unread:hover, .openvibe-notif-dock .openvibe-nv-search:hover { opacity: 1; }
            html[data-ov-motion=off] .openvibe-notif-dock .openvibe-nv-search.is-open { animation: none; }
            /* 4.248.0 (the owner, 11-14: "these icons are offset … waste of space"): two 40 px disks, their glyphs centred on a
               grid, on the tabs' own line; the row sits right under the switch above it. */
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:not(.is-open), .openvibe-notif-dock .openvibe-nv-unread { width: 40px; height: 40px; }
            .openvibe-notif-dock .openvibe-nv-search:not(.is-open) input { width: 40px; }
            .openvibe-notif-dock .openvibe-nv-search:not(.is-open) > svg { left: 50%; transform: translate(-50%, -50%); }
            /* 4.249.0 (the owner, 11-14: the filter-lines button "doesn't represent what the feature is … a better icon … toggle
               … animation"): it is a pill that says Unread, its dot lit and popping when it is on. The open search is one field
               ("a weird double thing"): the box carries the line and the glow, the input inside none. */
            .openvibe-notif-dock .openvibe-nv-unread { width: auto !important; height: 40px; padding: 0 12px 0 10px !important; gap: 7px; display: inline-flex !important; align-items: center; border-radius: 999px !important; font-size: 13px !important; font-weight: 700; color: var(--text-secondary, #b6b6c0); opacity: 1 !important; }
            .openvibe-notif-dock .openvibe-nv-unread > svg { display: none; }
            .openvibe-notif-dock .openvibe-nv-unread .ovn-dot { flex: none; margin-right: 7px; width: 9px; height: 9px; border-radius: 50%; box-shadow: inset 0 0 0 2px currentColor; transition: background-color .2s, box-shadow .2s, transform .3s cubic-bezier(.3,1.6,.4,1); }
            .openvibe-notif-dock .openvibe-nv-unread[aria-pressed="true"] { color: var(--text-primary, #ececf1); background: color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent); }
            .openvibe-notif-dock .openvibe-nv-unread[aria-pressed="true"] .ovn-dot { background: var(--accent, #3b82f6); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent, #3b82f6) 28%, transparent); transform: scale(1.15); animation: ovn-dot-pop .35s cubic-bezier(.3,1.6,.4,1); }
            @keyframes ovn-dot-pop { from { transform: scale(.4); } }
            html[data-ov-motion=off] .openvibe-notif-dock .openvibe-nv-unread .ovn-dot { animation: none; transition: none; }
            .openvibe-notif-dock .openvibe-nv-search.is-open { right: 112px; height: 40px; top: 2px; border-radius: var(--ov-radius-1, 10px); background: var(--bg-primary, #0b0f19); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.12)); }
            .openvibe-notif-dock .openvibe-nv-search.is-open:focus-within { box-shadow: inset 0 0 0 1px var(--accent, #3b82f6), 0 0 0 3px color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); }
            .openvibe-notif-dock .openvibe-nv-search.is-open input { height: 100%; border: 0 !important; outline: none !important; box-shadow: none !important; background: transparent !important; border-radius: inherit; }
            .openvibe-notif-dock .openvibe-nv-unread { display: grid; place-items: center; }
            .openvibe-notif-dock .openvibe-nv-unread svg { display: block; margin: 0; }
            .openvibe-notif-dock .openvibe-nv-find { padding-bottom: 0; align-self: center; gap: 4px; }
            .openvibe-notif-dock .openvibe-nv-tools { padding: 0 8px 0 10px; gap: 4px; min-height: 44px; }
            .openvibe-notif-dock .openvibe-nv-search, .openvibe-notif-dock .openvibe-nv-unread { box-shadow: inset 0 1px 0 rgba(255,255,255,.1), 0 3px 8px -5px rgba(0,0,0,.6); }
            .openvibe-notif-dock .openvibe-nv-search > svg { left: 11px; width: 22px; height: 22px; }
            .openvibe-notif-dock .openvibe-nv-unread svg { width: 22px; height: 22px; }
            .openvibe-notif-dock .openvibe-nv-unread { gap: 0; }   /* its word is hidden (font-size 0): no gap may push the glyph off centre */
            .openvibe-notif-dock .openvibe-nv-search.is-open { right: 62px; height: 44px; }
            .openvibe-notif-dock .openvibe-nv-foot .ovn-foot-read, .openvibe-notif-dock .openvibe-nv-foot a { min-height: 44px; gap: 8px; }
            .openvibe-notif-dock .openvibe-nv-foot svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-dock .openvibe-nv-foot a svg { transition: transform .18s cubic-bezier(.3, 1.4, .4, 1); }
            @media (hover: hover) { .openvibe-notif-dock .openvibe-nv-foot a:hover svg { transform: translateX(3px); } }
.openvibe-notif-dock.is-preview .openvibe-nv-tools, .openvibe-notif-dock.is-preview .openvibe-nv-foot, .openvibe-notif-dock.is-preview .openvibe-nv-head, .openvibe-notif-dock.is-preview .openvibe-nv-more { display: none; }
            .openvibe-notif-dock .openvibe-nv-foot { gap: 12px; }
            .openvibe-notif-dock .openvibe-nv-foot [data-role="status"] { margin-right: auto; }
            /* 4.284.0 (the owner, 11-16, the menu's Alerts: "this input is really buggy and it doesn't match the style and
               interconnect with the openvibe.design properly … redesign"). Before, a disk beside the tabs turned into a box
               laid over them (the tabs' arrow showed through it, a trending line sat in it, the Unread pill shrank to a dot).
               Now: the search is a field of its own, on a row above the tabs, always there, in the design system's field
               (one line, one ring on focus, the glyph inside at the start, the ✕ only once something is typed); Unread is
               the pill beside it that says so; the tabs have their row to themselves. */
            .openvibe-notif-dock .openvibe-nv-tools { flex-wrap: wrap !important; row-gap: 6px; padding: 8px 12px 0 !important; }
            .openvibe-notif-dock .openvibe-nv-find { order: -1 !important; flex: 1 0 100% !important; display: flex !important; align-items: center; gap: 8px !important; padding: 0 !important; align-self: stretch !important; }
            .openvibe-notif-dock .openvibe-nv-tabs, .openvibe-notif-dock .ovn-tabs-wrap { flex: 1 0 100% !important; min-width: 0; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search, .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search.is-open,
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:not(.is-open) {
                position: relative !important; inset: auto !important; flex: 1 1 auto !important; min-width: 0 !important; width: auto !important; height: 44px !important;
                display: flex !important; align-items: center; border-radius: var(--ov-radius-1, 12px) !important; opacity: 1 !important; cursor: text !important; animation: none !important;
                background: var(--bg-input, color-mix(in srgb, var(--text-primary, #ececf1) 5%, transparent)) !important;
                box-shadow: inset 0 0 0 1px var(--border, rgba(148, 163, 184, .22)) !important; transition: box-shadow .15s ease;
            }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:focus-within {
                box-shadow: inset 0 0 0 1px var(--accent, #3b82f6), 0 0 0 3px color-mix(in srgb, var(--accent, #3b82f6) 20%, transparent) !important;
            }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search > svg { position: absolute; left: 14px !important; top: 50%; width: 18px !important; height: 18px !important; transform: translateY(-50%) !important; opacity: .7; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search input, .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:not(.is-open) input {
                flex: 1 1 auto; width: 100% !important; min-width: 0 !important; height: 100% !important; opacity: 1 !important; cursor: text !important; margin: 0;
                padding: 0 40px 0 42px !important; border: 0 !important; outline: none !important; box-shadow: none !important; background: transparent !important;
                border-radius: inherit; font: inherit; font-size: 15px; color: var(--text-primary, #ececf1); -webkit-appearance: none; appearance: none;
            }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search input::placeholder { color: var(--text-muted, #8b97ab); }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search input::-webkit-search-cancel-button, .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search input::-webkit-search-decoration { -webkit-appearance: none; display: none; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search .clear { display: grid !important; place-items: center; position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
                width: 36px; height: 36px; border: 0; border-radius: 50%; background: transparent; color: var(--text-secondary, #b6b6c0); font-size: 20px; cursor: pointer; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:has(input:placeholder-shown) .clear { display: none !important; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-unread { flex: none; height: 44px !important; width: auto !important; padding: 0 14px 0 12px !important; gap: 0 !important;
                display: inline-flex !important; align-items: center; font-size: 13.5px !important; border-radius: 999px !important;
                box-shadow: inset 0 0 0 1px var(--border, rgba(148, 163, 184, .22)) !important; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-unread[aria-pressed="true"] { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 60%, transparent) !important; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-unread .ovn-unread-w { display: inline !important; position: static !important; width: auto !important; height: auto !important; overflow: visible !important; clip-path: none !important; font-size: inherit !important; }
            /* Edit (4.284.0): a picked notice is ringed with its check; the bar stays at the foot, in reach of a thumb. */
            .openvibe-nv.is-editing .openvibe-notif-item, .is-editing .openvibe-notif-item { cursor: pointer; position: relative; padding-left: 46px !important; transition: background-color .15s; }
            .is-editing .openvibe-notif-item::before { content: ''; position: absolute; left: 12px; top: 50%; width: 22px; height: 22px; margin-top: -11px; border-radius: 50%;
                box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--text-secondary, #a8b3c4) 70%, transparent); transition: background-color .15s, box-shadow .15s; }
            .is-editing .openvibe-notif-item.is-picked { background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent) !important; }
            .is-editing .openvibe-notif-item.is-picked::before { background: var(--accent, #3b82f6) center / 12px no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E"); box-shadow: none; animation: ovn-pick-pop .3s cubic-bezier(.3, 1.6, .4, 1); }
            @keyframes ovn-pick-pop { from { transform: scale(.5); } }
            .openvibe-notif-item.is-going { animation: ovn-going .24s ease-in both; }
            @keyframes ovn-going { to { opacity: 0; transform: translateX(calc(-24px * var(--ov-move, 1))); } }
            .ovn-ebar { position: sticky; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); z-index: 3; display: flex; align-items: center; gap: 6px; margin: 10px 8px 4px; padding: 8px 8px 8px 14px; border-radius: 16px;
                background: color-mix(in srgb, var(--bg-secondary, #141a24) 92%, transparent); box-shadow: 0 10px 28px -12px rgba(0, 0, 0, .7), inset 0 0 0 1px var(--border, rgba(148, 163, 184, .2));
                backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: ovn-ebar-in .24s cubic-bezier(.2, .8, .2, 1) both; }
            .ovn-ebar[hidden] { display: none; }
            @keyframes ovn-ebar-in { from { opacity: 0; transform: translateY(calc(12px * var(--ov-move, 1))); } }
            .ovn-ebar-n { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; color: var(--text-secondary, #b6b6c0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .ovn-ebar button { flex: none; min-height: 40px; padding: 0 12px; border: 0; border-radius: 999px; font: inherit; font-size: 13.5px; font-weight: 750; cursor: pointer;
                color: var(--text-primary, #ececf1); background: color-mix(in srgb, var(--text-primary, #ececf1) 8%, transparent); }
            .ovn-ebar button.is-danger { color: #fff; background: var(--danger, #dc2626); }
            .ovn-ebar button:disabled { opacity: .45; cursor: default; }
            html[data-ov-motion=off] .ovn-ebar, html[data-ov-motion=off] .openvibe-notif-item.is-going, html[data-ov-motion=off] .is-editing .openvibe-notif-item.is-picked::before { animation: none; }
            .ovn-foot-read { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0; border: 0; background: none; font: inherit; font-weight: 700; color: var(--text-secondary, #b6b6c0); cursor: pointer; }
            .ovn-foot-read:hover { color: var(--text-primary, #ececf1); }
            .ovn-foot-read svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-inbox { display: flex; flex-direction: column; overflow: hidden; min-height: 420px; max-height: 78vh; border-radius: 18px;
                background: var(--bg-elevated, var(--bg-secondary, #1d1f27)); color: var(--text-primary, #ececf1); border: 1px solid var(--border, rgba(255,255,255,.1)); font-family: inherit; }

            .openvibe-nv-head { padding: 14px 14px 10px 16px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
            .openvibe-nv-head h3 { font-size: 17px; font-weight: 750; letter-spacing: -.01em; margin: 0; display: flex; align-items: center; gap: 8px; }
            .openvibe-nv-head h3 .count { font-size: 12px; font-weight: 750; background: color-mix(in srgb, var(--live-red, #e5484d), #000 20%); color: #fff; border-radius: 999px; padding: 2px 7px; font-variant-numeric: tabular-nums; }
            .openvibe-nv-head h3 .count.zero { display: none; }
            .openvibe-nv-actions { display: flex; gap: 2px; align-items: center; }
            .openvibe-nv-actions button, .openvibe-nv-actions a { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; border: none; background: transparent; color: var(--text-muted, #8b8b96); cursor: pointer; text-decoration: none; }
            .openvibe-nv-actions button > span, .openvibe-nv-actions a > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
            .openvibe-nv-actions button:hover, .openvibe-nv-actions a:hover { background: var(--bg-hover, rgba(255,255,255,.06)); color: var(--text-primary, #ececf1); }
            .openvibe-nv-actions button.on { color: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-nv-actions button:disabled { opacity: .4; cursor: default; }
            .openvibe-nv-actions svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

            .openvibe-nv-tools { padding: 0 12px; display: flex; flex-direction: column; gap: 6px; border-bottom: 1px solid var(--border, rgba(255,255,255,.08)); }
            .openvibe-nv-search { position: relative; }
            .openvibe-nv-search input { width: 100%; box-sizing: border-box; padding: 9px 30px 9px 34px; border-radius: 12px; border: 1px solid var(--border, rgba(255,255,255,.1)); background: var(--bg-input, var(--bg-tertiary, rgba(255,255,255,.04))); color: var(--text-primary, #ececf1); font: inherit; font-size: 13px; outline: none; -webkit-appearance: none; appearance: none; }
            .openvibe-nv-search input:focus { border-color: var(--accent, #3b82f6); }
            .openvibe-nv-search > svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; fill: none; stroke: var(--text-muted, #8b8b96); stroke-width: 1.8; stroke-linecap: round; pointer-events: none; }
            .openvibe-nv-search .clear { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: none; border: none; color: var(--text-muted, #8b8b96); cursor: pointer; font-size: 16px; display: none; }
            .openvibe-nv-search.has-q .clear { display: block; }
            .openvibe-nv-find { display: flex; gap: 8px; align-items: center; }
            .openvibe-nv-find .openvibe-nv-search { flex: 1; min-width: 0; }
            .openvibe-nv-unread { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 37px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--border, rgba(255,255,255,.1)); background: transparent; color: var(--text-secondary, #b6b6c0); font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
            .openvibe-nv-unread:hover { color: var(--text-primary, #ececf1); }
            .openvibe-nv-unread[aria-pressed="true"] { background: var(--accent-strong, var(--accent, #3472d8)); border-color: transparent; color: var(--on-accent-strong, var(--on-accent, #fff)); }
            .openvibe-nv-unread svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-nv-tabs { display: flex; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; margin: 0 -12px; padding: 0 6px; }
            .openvibe-nv-tabs::-webkit-scrollbar { display: none; }
            /* 4.274.0 (the owner's phone, 11-15: the arrow sat over the System count with the next tab peeking beside it): the
               tabs fade out before the arrow and are clear under it, so the arrow sits on nothing. */
            .openvibe-nv-tabs.is-more { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 64px), transparent calc(100% - 34px)); mask-image: linear-gradient(90deg, #000 calc(100% - 64px), transparent calc(100% - 34px)); }
            .openvibe-nv-tabs button { flex: none; position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 10px; border: 0; background: transparent; color: var(--text-secondary, #b6b6c0); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
            .openvibe-nv-tabs button:hover, .openvibe-nv-tabs button[aria-selected="true"] { color: var(--text-primary, #ececf1); }
            .openvibe-nv-tabs button[aria-selected="true"]::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: 0; height: 2.5px; border-radius: 2px 2px 0 0; background: var(--accent, #3b82f6); }
            .openvibe-nv-tabs button:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: -3px; border-radius: 10px; }
            .openvibe-nv-tabs .n { min-width: 18px; padding: 2px 5px; box-sizing: border-box; border-radius: 999px; font-size: 12px; font-weight: 750; line-height: 1.2; text-align: center; font-variant-numeric: tabular-nums;
                /* 4.260.0 (the owner, 11-15: "make the little badges red, since that indicates … unread alerts"). */
                color: #fff; background: var(--danger, #ef4444); }
            .openvibe-nv-tabs .n:empty { display: none; }
            

            .openvibe-nv-list { flex: 1; overflow-y: auto; padding: 2px 0 6px; overscroll-behavior: contain; }
            .openvibe-nv-day { position: sticky; top: 0; z-index: 1; padding: 10px 16px 6px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted, #8b8b96); background: var(--bg-elevated, var(--bg-secondary, #1d1f27)); }
            /* A row: the opaque .ovn-row over .ovn-under, which a swipe uncovers (Read on the left, Clear on the right). */
            .openvibe-notif-item { position: relative; margin: 0 8px 8px; border-radius: 16px; overflow: hidden; cursor: pointer; }
            /* 4.248.0 (the owner, 11-14: "no spacing between them … confusing to have an X … more like social media"): every row
               the same card with room between, the face larger, unread a tint and a dot at the right, a ⋯ menu instead of a
               bare X, buttons a notice brings (Approve, Deny, Watch). */
            .openvibe-notif-item .ovn-row { background: color-mix(in srgb, var(--text-primary, #ececf1) 3%, var(--ovn-bg, #1d1f27)); }
            .openvibe-notif-item.is-menu { overflow: visible; z-index: 3; }
            .openvibe-notif-item .ovn-menu { position: absolute; right: 8px; top: 42px; z-index: 4; min-width: 220px; padding: 6px; border-radius: 14px; background: var(--bg-elevated, var(--bg-secondary, #1d1f27)); border: 1px solid var(--border, rgba(255,255,255,.12)); box-shadow: 0 14px 40px -12px rgba(0,0,0,.6); display: grid; gap: 2px; }
            .openvibe-notif-item .ovn-menu[hidden] { display: none; }
            .openvibe-notif-item .ovn-menu button { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 8px 10px; border: 0; border-radius: 10px; background: transparent; color: var(--text-primary, #ececf1); font: inherit; font-size: 13.5px; font-weight: 600; text-align: left; cursor: pointer; }
            .openvibe-notif-item .ovn-menu button:hover, .openvibe-notif-item .ovn-menu button:focus-visible { background: var(--bg-hover, rgba(255,255,255,.08)); outline: 0; }
            .openvibe-notif-item .ovn-menu button[data-row="dismiss"] { color: var(--danger-text, #f87171); }
            .openvibe-notif-item .ovn-menu svg { width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-item .ovn-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
            .openvibe-notif-item .ovn-act { font: inherit; font-size: 12.5px; font-weight: 700; min-height: 32px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border, rgba(255,255,255,.14)); background: transparent; color: var(--text-primary, #ececf1); cursor: pointer; }
            .openvibe-notif-item .ovn-act.is-primary { border-color: transparent; background: var(--accent-strong, var(--accent, #3b82f6)); color: var(--on-accent-strong, #fff); }
            .openvibe-notif-item .ovn-act.is-danger { color: var(--danger-text, #f87171); border-color: color-mix(in srgb, var(--danger, #ef4444) 40%, transparent); }
            .openvibe-notif-item .ovn-row { position: relative; z-index: 1; display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 12px; padding: 12px 40px 12px 14px; border-radius: 14px;
                background: var(--ovn-bg, var(--bg-elevated, #1d1f27)); transition: background .15s, transform .2s ease; touch-action: pan-y; outline: none; }
            .openvibe-notif-item .ovn-row.has-thumb { grid-template-columns: 44px minmax(0, 1fr) 56px; }
            .openvibe-notif-item .ovn-row:focus-visible { box-shadow: inset 0 0 0 2px var(--accent, #3b82f6); }
            .openvibe-notif-item:hover .ovn-row { background: color-mix(in srgb, var(--text-primary, #ececf1) 5%, var(--ovn-bg, #1d1f27)); }
            .openvibe-notif-item.unread .ovn-row { background: color-mix(in srgb, var(--accent, #3b82f6) 8%, var(--ovn-bg, #1d1f27)); }
            .openvibe-notif-item.unread:hover .ovn-row { background: color-mix(in srgb, var(--accent, #3b82f6) 12%, var(--ovn-bg, #1d1f27)); }
            .openvibe-notif-item.swiping .ovn-row { transition: none; }
            .openvibe-notif-item .thumb { width: 56px; height: 56px; border-radius: 10px; object-fit: cover; display: block; background: var(--bg-tertiary, #2a2b33); }
            .openvibe-notif-item .ovn-under { position: absolute; inset: 0; display: none; align-items: center; justify-content: space-between; padding: 0 22px; font-size: 13px; font-weight: 750; }
            .openvibe-notif-item[data-swipe] .ovn-under { display: flex; }
            .openvibe-notif-item[data-swipe] .ovn-under { background: color-mix(in srgb, var(--accent, #3b82f6) 70%, #0b1220); color: #fff; }
            .openvibe-notif-item[data-swipe="clear"] .ovn-under { justify-content: flex-end; }
            .openvibe-notif-item[data-swipe="read"] .ovn-under .clear, .openvibe-notif-item[data-swipe="clear"] .ovn-under .read { display: none; }
            .openvibe-notif-item .ovn-under span { display: inline-flex; align-items: center; gap: 6px; }
            .openvibe-notif-item .ovn-under svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-item .content { min-width: 0; padding-right: 26px; }
            /* 4.223.0: the title and its count are one run of text (the count overlapped the words when the title was a box). */
            .openvibe-notif-item .title { font-size: 13.5px; font-weight: 550; line-height: 1.32; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
            .openvibe-notif-item .title .t { display: inline; }
            .openvibe-notif-item .title .count { display: inline-block; margin-left: 6px; vertical-align: 1px; }
            .openvibe-notif-item.unread .title { font-weight: 700; }
            .openvibe-notif-item .title .count { flex: none; font-size: 12px; font-weight: 700; padding: 1px 7px; border-radius: 999px; color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 50%, var(--text-primary, #ececf1)); background: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 15%, transparent); }
            .openvibe-notif-item .msg { margin-top: 2px; font-size: 12.5px; color: var(--text-secondary, #b6b6c0); line-height: 1.42; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
            .openvibe-notif-item .meta { font-size: 12px; color: var(--text-muted, #8b8b96); margin-top: 5px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
            .openvibe-notif-item .meta .since { order: -1; font-weight: 650; }
            .openvibe-notif-item .meta .dot { width: 3px; height: 3px; border-radius: 50%; background: currentColor; opacity: .6; }
            /* 4.317.0: an operator alert: its glyph on a tile of its tone, a hairline of that tone around a failing one,
               and its severity as the first word of the meta line (the dot beats while it fails; Off holds it still). */
            .openvibe-notif-item .meta .sev, .openvibe-notif-item .meta .sev-dot { order: -2; }
            .openvibe-notif-item .meta .sev { display: inline-flex; align-items: center; gap: 6px; font-weight: 750; color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 72%, var(--text-primary, #ececf1)); }
            .openvibe-notif-item .meta .sev::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--ovn-tone, var(--accent, #3b82f6)); }
            .openvibe-notif-item .meta .sev.is-firing::before { animation: ovn-sev-beat 1.8s ease-in-out infinite; }
            @keyframes ovn-sev-beat { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ovn-tone, #f59e0b) 55%, transparent); } 60% { box-shadow: 0 0 0 calc(5px * var(--ov-move, 1)) transparent; } }
            html[data-ov-motion=off] .openvibe-notif-item .meta .sev.is-firing::before { animation: none; }
            .openvibe-notif-item.is-ops .ovn-glyph { border-radius: 14px; background: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 15%, transparent); }
            .openvibe-notif-item.is-ops .ovn-glyph svg { width: 24px; height: 24px; }
            .openvibe-notif-item.is-ops:not(.is-resolved) .ovn-row { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ovn-tone, #f59e0b) 30%, transparent); }
            .openvibe-notif-item.is-ops .ovn-chip { font-size: 12px; padding: 3px 8px; }
            /* M28: a keyed notice that updated in place, resolved, or muted by its key. */
            .openvibe-notif-item.is-resolved .ovn-row { opacity: .72; }
            .openvibe-notif-item.is-muted .ovn-row { opacity: .8; }
            .openvibe-notif-item .meta .resolved { font-weight: 750; color: var(--success, #30a46c); }
            .openvibe-notif-item .meta .muted-chip { font-weight: 700; color: var(--text-secondary, #b6b6c0); }
            .openvibe-notif-item .unread-dot { position: absolute; right: 14px; top: 50%; margin-top: -5px; width: 10px; height: 10px; border-radius: 50%; background: var(--accent, #3b82f6); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); }
            /* 4.260.0 (the owner, 11-15: "more minimalist … nicer organization … more icons"): unread is a tint and a dot at
               the right, not a bar down the side. */
            .openvibe-notif-item.unread .ovn-row::after { content: ''; position: absolute; right: 14px; top: 18px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent, #3b82f6); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent); }
            .openvibe-notif-dock .openvibe-notif-item { margin: 0 8px 6px; border-radius: 14px; }
            .openvibe-notif-dock .openvibe-notif-item .ovn-row { grid-template-columns: 40px minmax(0, 1fr); gap: 11px; padding: 11px 34px 11px 12px; border-radius: 14px; }
            .openvibe-notif-dock .openvibe-notif-item .ovn-row.has-thumb { grid-template-columns: 40px minmax(0, 1fr) 52px; }
            .openvibe-notif-dock .openvibe-notif-item:not(.unread) .ovn-row { background: transparent; }
            .openvibe-notif-dock .openvibe-notif-item:not(.unread):hover .ovn-row { background: color-mix(in srgb, var(--text-primary, #ececf1) 4%, transparent); }
            .openvibe-notif-dock .openvibe-notif-item .ovn-glyph { width: 40px; height: 40px; border-radius: 12px; background: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 13%, transparent); }
            .openvibe-notif-dock .openvibe-notif-item .ovn-glyph svg { width: 21px; height: 21px; }
            .openvibe-notif-dock .openvibe-notif-item .ovn-glyph.ovn-avatar { border-radius: 50%; background: var(--bg-tertiary, #2a2b33); }
            .openvibe-notif-dock .openvibe-notif-item .ovn-glyph.ovn-avatar img { width: 40px; height: 40px; }
            .openvibe-notif-dock .openvibe-notif-item .ovn-go { display: none; }
            .ovn-chip.is-more { background: transparent; border-style: dashed; }
            .openvibe-nv-tabs .ovn-tab-ic { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; opacity: .85; }
            .openvibe-nv-tabs button[aria-selected="true"] .ovn-tab-ic { opacity: 1; color: var(--accent-light, var(--accent, #60a5fa)); }
            /* The top of the menu's list: the tabs, then a slim bar (how many, Clear all, Inbox) that stays while the list
               scrolls under it (the owner: "make those fixed on top so that there's more space"). */
            .openvibe-notif-dock .openvibe-nv-tools { position: sticky; top: 0; z-index: 3; flex-wrap: wrap; background: var(--ovn-bg, var(--bg-elevated, #1d1f27)); padding-bottom: 2px; }
            .openvibe-notif-dock .openvibe-nv-tabs { flex: 1 1 0; }   /* shrinks beside search and Unread; the bar has its own line */
            .openvibe-notif-dock .openvibe-nv-day { position: static; background: transparent; padding: 12px 16px 6px; }
            /* 4.274.0: past the unread, the earlier ones (read) under one quiet line. */
            .openvibe-nv-earlier { display: flex; align-items: center; gap: 10px; margin: 14px 16px 2px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted, #8b8b96); }
            .openvibe-nv-earlier::before, .openvibe-nv-earlier::after { content: ""; flex: 1; height: 1px; background: var(--border, rgba(255,255,255,.1)); }
            .ovn-caught { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 14px 16px 4px; color: var(--text-secondary, #b6b6c0); font-size: 13.5px; font-weight: 650; }
            .ovn-caught svg { width: 16px; height: 16px; fill: none; stroke: var(--success, #22c55e); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-nv-bar { order: 2; flex: 1 1 100%; display: flex; align-items: center; gap: 4px; min-height: 36px; padding: 2px 0 6px; border-top: 1px solid color-mix(in srgb, var(--text-primary, #ececf1) 7%, transparent); }
            .openvibe-nv-bar [data-role="status"] { margin-right: auto; padding-left: 2px; font-size: 12px; font-weight: 650; color: var(--text-muted, #8b8b96); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
            .ovn-bar-b { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 10px; border: 0; border-radius: 999px; background: transparent; color: var(--text-secondary, #b6b6c0); font: inherit; font-size: 12.5px; font-weight: 700; text-decoration: none; cursor: pointer; white-space: nowrap; }
            .ovn-bar-b:hover, .ovn-bar-b:focus-visible { background: color-mix(in srgb, var(--text-primary, #ececf1) 7%, transparent); color: var(--text-primary, #ececf1); outline: 0; }
            .ovn-bar-b.is-go { color: var(--accent-light, var(--accent, #93c5fd)); }
            .ovn-bar-b svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
            @media (pointer: coarse) { .ovn-bar-b { min-height: 40px; } }
            .openvibe-nv-more.is-auto { padding: 14px 0 22px; }
            .openvibe-notif-item .ovn-row { padding-right: 40px; }
            .openvibe-notif-item .ovn-go { position: absolute; right: 12px; top: 50%; width: 20px; height: 20px; margin-top: -10px; display: grid; place-items: center; color: var(--text-muted, #8b8b96); opacity: .55; transition: opacity .15s ease, transform .2s cubic-bezier(.2, .8, .2, 1), color .15s ease; pointer-events: none; }
            .openvibe-notif-item .ovn-go svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-item:hover .ovn-go, .openvibe-notif-item:focus-within .ovn-go { opacity: 1; color: var(--accent, #3b82f6); transform: translateX(3px); }
            html[data-ov-motion=off] .openvibe-notif-item .ovn-go { transition: none; transform: none; }
            .openvibe-notif-item .ovn-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
            .openvibe-notif-item .ovn-menu { top: 50%; transform: translateY(-50%); }
            .openvibe-notif-item .row-actions { position: absolute; right: 6px; top: 6px; z-index: 2; display: flex; gap: 2px; opacity: 0; transition: opacity .15s; }
            .openvibe-notif-item.unread .row-actions { right: 30px; }
            .openvibe-notif-item:hover .row-actions, .openvibe-notif-item:focus-within .row-actions { opacity: 1; }
            /* The row's buttons sit on its time line, never over its text; touch screens always show them. */
            @media (hover: none), (pointer: coarse) { .openvibe-notif-item .row-actions { opacity: 1; } }
            .openvibe-notif-item .row-actions button { width: 28px; height: 28px; border-radius: 8px; border: none; background: var(--bg-elevated, var(--bg-secondary, #1d1f27)); color: var(--text-muted, #8b8b96); cursor: pointer; display: grid; place-items: center; }
            .openvibe-notif-item .row-actions button:hover { color: var(--text-primary, #ececf1); background: var(--bg-hover, rgba(255,255,255,.08)); }
            .openvibe-notif-item .row-actions svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
            .openvibe-notif-item .copy { font: inherit; font-size: 12px; font-weight: 650; margin-top: 7px; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border, rgba(255,255,255,.12)); background: transparent; color: var(--text-secondary, #b6b6c0); cursor: pointer; }
            .openvibe-notif-item .copy:hover { color: var(--text-primary, #ececf1); }
            .openvibe-nv-empty { text-align: center; padding: 48px 24px 56px; color: var(--text-muted, #8b8b96); font-size: 13.5px; }
            .openvibe-nv-empty svg { width: 64px; height: 64px; display: block; margin: 0 auto 12px; fill: none; stroke: var(--accent-light, var(--accent, #60a5fa)); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; opacity: .9;
              transform-origin: 50% 16%; animation: ovn-ring 1.8s cubic-bezier(.36, .07, .19, .97) .25s 1 both; }
            .openvibe-nv-empty svg .ovn-wave { animation: ovn-wave 1.8s ease-out .25s 1 both; }
            @keyframes ovn-ring { 10% { transform: rotate(15deg); } 22% { transform: rotate(-12deg); } 34% { transform: rotate(9deg); } 46% { transform: rotate(-6deg); } 58% { transform: rotate(3deg); } 70%, 100% { transform: rotate(0); } }
            @keyframes ovn-wave { 0% { opacity: 0; } 15%, 60% { opacity: 1; } 100% { opacity: .5; } }
            html[data-ov-motion=reduced] .openvibe-nv-empty svg, html[data-ov-motion=reduced] .openvibe-nv-empty svg .ovn-wave { animation-duration: 1s; }
            html[data-ov-motion=off] .openvibe-nv-empty svg, html[data-ov-motion=off] .openvibe-nv-empty svg .ovn-wave { animation: none; }
            .openvibe-nv-empty b { display: block; font-size: 15px; color: var(--text-primary, #ececf1); margin-bottom: 4px; }
            .openvibe-nv-more { display: flex; justify-content: center; padding: 12px; }
            .openvibe-nv-more button { border: 1px solid var(--border, rgba(255,255,255,.1)); background: transparent; color: var(--text-secondary, #b6b6c0); font: inherit; font-size: 12.5px; padding: 7px 16px; border-radius: 999px; cursor: pointer; }
            .openvibe-nv-more .spinner { position: relative; display: inline-block; width: 6px; height: 6px; margin: 0 10px; border: 0; border-radius: 50%; background: var(--accent, #3b82f6); animation: ovn-hop 1s ease-in-out .15s infinite; }
            .openvibe-nv-more .spinner::before, .openvibe-nv-more .spinner::after { content: ''; position: absolute; top: 0; width: 6px; height: 6px; border-radius: 50%; background: inherit; animation: ovn-hop 1s ease-in-out infinite; }
            .openvibe-nv-more .spinner::before { left: -10px; } .openvibe-nv-more .spinner::after { left: 10px; animation-delay: .3s; }
            .openvibe-nv-foot { padding: 10px 16px; border-top: 1px solid var(--border, rgba(255,255,255,.08)); font-size: 12px; color: var(--text-muted, #8b8b96); display: flex; justify-content: space-between; align-items: center; gap: 8px; }
            .openvibe-nv-foot a { color: var(--accent-light, var(--accent, #60a5fa)); text-decoration: none; font-weight: 650; }
            .openvibe-nv-note { font-size: 12px; color: var(--text-secondary, #b6b6c0); padding: 8px 16px; background: color-mix(in srgb, var(--warning, #f5a524) 12%, transparent); }

            /* Phones: the panel is a full-height sheet over a scrim; its handle drags down to close, as do × and a tap outside. */
            .openvibe-nv-actions [data-act="close"] { display: none; }
            @media (max-width: 640px) {
                .openvibe-notif-panel { top: calc(env(safe-area-inset-top, 0px) + 10px); left: 0; right: 0; bottom: 0; width: auto; max-height: none; border-radius: 22px 22px 0 0; border-bottom: 0;
                    padding-bottom: env(safe-area-inset-bottom, 0px); box-shadow: 0 0 0 100vmax rgba(0,0,0,.5), 0 -12px 40px rgba(0,0,0,.35); animation-name: ovn-sheet-up; animation-duration: .28s; }
                .openvibe-notif-panel .openvibe-nv-head { position: relative; padding-top: 20px; touch-action: none; }
                .openvibe-notif-panel .openvibe-nv-head::before { content: ''; position: absolute; top: 8px; left: 50%; width: 40px; height: 4px; margin-left: -20px; border-radius: 2px; background: var(--border-light, var(--border, rgba(255,255,255,.22))); }
                .openvibe-notif-panel .openvibe-nv-actions [data-act="close"] { display: grid; }
                .openvibe-notif-panel .openvibe-nv-actions [data-act="inbox"] { display: none; }
                .openvibe-nv-actions button, .openvibe-nv-actions a { width: 40px; height: 40px; }
                .openvibe-notif-item .row-actions { opacity: 1; }
            }
            html.ovn-sheet-open, html.ovn-sheet-open body { overflow: hidden; }
            @media (max-height: 520px) { .openvibe-notif-item .msg { -webkit-line-clamp: 1; } }
            html[data-ov-motion=off] .openvibe-toast.removing{opacity: 0}html[data-ov-motion=off] .openvibe-toast-progress{display: none}
            /* 4.261.0 (the owner, 11-15, on a phone shot: Unread "no label", the tabs "add right arrow"): Unread is a 44 px disk
               with its dot (the word is its name), so the tabs get the room; an arrow at the end that has more slides them. */
            .openvibe-notif-dock .openvibe-nv-unread { width: 44px !important; height: 44px !important; padding: 0 !important; gap: 0; justify-content: center; place-items: center; border-radius: 50% !important; }
            .openvibe-notif-dock .openvibe-nv-unread .ovn-dot { margin: 0; width: 12px; height: 12px; }
            .openvibe-notif-dock .openvibe-nv-find .openvibe-nv-search:not(.is-open) { width: 44px; height: 44px; }
            .openvibe-notif-dock .openvibe-nv-search:not(.is-open) input { width: 44px; }
            .ovn-unread-w { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
            .openvibe-nv:not(.openvibe-notif-dock) .ovn-unread-w, .openvibe-notif-inbox .ovn-unread-w { position: static; width: auto; height: auto; overflow: visible; clip-path: none; }
            .ovn-tabs-wrap { position: relative; flex: 1 1 0; min-width: 0; order: 0; display: flex; }
            .ovn-tabs-wrap > .openvibe-nv-tabs { flex: 1 1 auto; min-width: 0; }
            /* 4.317.0 (the owner's phone, 11-18: "make a bit more compact"): Unread is a slim pill on the bar, beside the count,
               Clear all and Inbox, its word showing; the bar sits close under the tabs; the agents' link is one line. */
            .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread { order: 0; flex: none; width: auto !important; height: 34px !important; min-height: 34px; padding: 0 11px 0 9px !important; gap: 7px !important;
                display: inline-flex !important; align-items: center; justify-content: center; border-radius: 999px !important; border: 0; font: inherit; font-size: 12.5px !important; font-weight: 700;
                color: var(--text-secondary, #b6b6c0); background: transparent; box-shadow: inset 0 0 0 1px var(--border, rgba(148, 163, 184, .22)) !important; opacity: 1 !important; cursor: pointer; transition: background-color .15s, box-shadow .15s, color .15s; }
            .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread .ovn-dot { margin: 0 !important; width: 8px !important; height: 8px !important; }
            .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread .ovn-unread-w { position: static; width: auto; height: auto; overflow: visible; clip-path: none; }
            .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread[aria-pressed="true"] { color: var(--text-primary, #ececf1); background: color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent) !important; }
            .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread:hover { color: var(--text-primary, #ececf1); }
            .openvibe-notif-dock .openvibe-nv-bar { gap: 2px; min-height: 40px; padding: 0 0 4px; border-top: 0; }
            @media (pointer: coarse) { .openvibe-notif-dock .openvibe-nv-bar .openvibe-nv-unread { height: 40px !important; } }
            @media (max-width: 400px) { .openvibe-notif-dock .openvibe-nv-bar .ovn-bar-b { padding: 0 8px; } .openvibe-notif-dock .openvibe-nv-bar [data-role="status"] { font-size: 12px; }
/* 4.419.0: on a phone the bar holds the count, Unread, the read button and Inbox in one row (390 px): the button says
   "Read all" there, its full words in its name and title. */
.ovn-l-short { display: none; }
@media (max-width: 440px) { .openvibe-nv-bar .ovn-l-long { display: none; } .openvibe-nv-bar .ovn-l-short { display: inline; } } }
            .ovn-ac-link { padding: 8px 12px; gap: 9px; align-items: baseline; flex-wrap: nowrap; white-space: nowrap; }
            .ovn-ac-link svg { align-self: center; }
            .ovn-ac-link span { flex: none; }
            .ovn-ac-link small { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 12px; font-weight: 600; color: var(--text-muted, #8b8b96); }
            .openvibe-nv-tabs.is-back.is-more { -webkit-mask-image: linear-gradient(90deg, transparent 34px, #000 64px, #000 calc(100% - 64px), transparent calc(100% - 34px)); mask-image: linear-gradient(90deg, transparent 34px, #000 64px, #000 calc(100% - 64px), transparent calc(100% - 34px)); }
            .openvibe-nv-tabs.is-back:not(.is-more) { -webkit-mask-image: linear-gradient(90deg, transparent 34px, #000 64px); mask-image: linear-gradient(90deg, transparent 34px, #000 64px); }
            .ovn-tabs-go { position: absolute; top: 50%; z-index: 2; display: grid; place-items: center; width: 30px; height: 30px; margin-top: -15px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
              color: var(--text-primary, #ececf1); background: color-mix(in srgb, var(--bg-secondary, #141a24) 88%, var(--text-primary, #ececf1));
              box-shadow: 0 4px 14px -4px rgba(0, 0, 0, .6), inset 0 0 0 1px var(--border, rgba(255, 255, 255, .12)); transition: transform .18s cubic-bezier(.2, .8, .2, 1), opacity .18s;
              animation: ovn-go-in .24s cubic-bezier(.2, .8, .2, 1); }
            .ovn-tabs-go[hidden] { display: none; }
            .ovn-tabs-go::after { content: ''; position: absolute; inset: -7px; }
            .ovn-tabs-go svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
            .ovn-tabs-go.is-r { right: 2px; }
            .ovn-tabs-go.is-l { left: 2px; }
            .ovn-tabs-go.is-l svg { transform: scaleX(-1); }
            .ovn-tabs-go:hover { transform: scale(1.08); }
            .ovn-tabs-go:active { transform: scale(.94); }
            .ovn-tabs-go:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            @keyframes ovn-go-in { from { opacity: 0; transform: translateX(calc(6px * var(--ov-move, 1))) scale(.9); } }
            html[data-ov-motion=off] .ovn-tabs-go { animation: none; transition: none; }
            /* The repeat count rides the line under the notice (it wrapped under a long title); the small text reaches 12 px. */
            .openvibe-notif-item .meta .count { order: -1; margin: 0; padding: 1px 8px; border-radius: 999px; font-weight: 750; color: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 55%, var(--text-primary, #ececf1)); background: color-mix(in srgb, var(--ovn-tone, var(--accent, #3b82f6)) 16%, transparent); }
            .openvibe-nv-tabs .n { font-size: 12px; min-width: 20px; }
            .openvibe-nv-day, .openvibe-notif-dock .openvibe-nv-day { font-size: 12px; }
            .openvibe-notif-item .meta, .openvibe-notif-item .title .count, .openvibe-notif-item .meta .count { font-size: 12px; }
            .openvibe-notif-dock .openvibe-nv-tabs button, .openvibe-notif-dock .ovn-bar-b { min-height: 44px; }
        `;
        document.head.appendChild(style);
    }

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
        return {
            kind: 'ops', key: `ops:${name}:${state === 'resolved' ? 'resolved' : 'open'}`, tone, glyph: state === 'resolved' ? 'check' : 'pulse',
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
        return {
            kind: 'plain', key: [t, n.title || '', n.service || '', cat, rich.task_id || ''].join('\u0001'), tone, glyph,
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
        return fetch(`${_config.apiBase}${path}`, { ...opts, headers, credentials: isCrossOrigin() ? 'omit' : 'include' });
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
    function loadMutes(force) {
        if (!hasSession()) return;
        if (!force && _muteKeys && Date.now() - _mutesAt < 10 * 60000) return;
        _mutesAt = Date.now();
        apiJson('/api/notifications/mutes').then((d) => {
            const rows = Array.isArray(d && d.mutes) ? d.mutes : [];
            _muteKeys = new Set(rows.filter((m) => m && m.kind === 'key').map((m) => String(m.target)));
            paintMutes();
        }).catch(() => { /* an older Network, or nothing muted: rows simply lack the chip */ });
    }
    const isMutedKey = (k) => !!(_muteKeys && k != null && _muteKeys.has(String(k)));
    /** Re-stamp every rendered keyed row from the mute set (loads land after rows render). */
    function paintMutes() {
        if (!_muteKeys) return;
        document.querySelectorAll('.openvibe-notif-item[data-key]').forEach((el) => {
            const on = _muteKeys.has(el.dataset.key);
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
        if (mute) _muteKeys.add(String(key)); else _muteKeys.delete(String(key));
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
                ${p.message ? `<div class="openvibe-toast-msg" data-role="msg">${esc(p.message)}</div>` : ''}
                <div data-role="chips">${chipsHtml({ ...p, chips: q.chips })}</div>
                ${actions.length ? `<div class="openvibe-toast-actions">${actions.map(a => a.url
                    ? `<a href="${esc(a.url)}" data-action="${esc(a.id || 'open')}" class="${a.style === 'primary' ? 'primary' : ''}">${esc(a.label)}</a>`
                    : `<button type="button" data-action="${esc(a.id)}" class="${a.style === 'primary' ? 'primary' : ''}">${esc(a.label)}</button>`).join('')}</div>` : ''}
            </div>
            <button type="button" class="openvibe-toast-close" aria-label="Dismiss">&times;</button>`;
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
        return `${m ? m[1] : 'https://openvibe.network/shared/'}action-center.js`;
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
    const ICON = {
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
        filter: '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
        go: '<path d="M5 12h13M13 6.5l5.5 5.5L13 17.5"/>',
        checkAll: '<path d="M2.5 12.5l4.5 4.5L17 7"/><path d="M11.5 16.5l.5.5L22 7"/>',
        bellOn: GLYPH.bell,
        bellOff: '<path d="M6.2 16.2V11a5.8 5.8 0 0 1 9.6-4.4M17.8 10.4v5.8l1.6 2H6"/><path d="M10 20.2a2.1 2.1 0 0 0 4 0M3.5 3.5l17 17"/>',
        gear: GLYPH.gear,
        open: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5H10"/>',
        read: '<path d="M5 12.6l4.6 4.6L19 7.6"/>',
        more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
        trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
        close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
        empty: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/><path class="ovn-wave" d="M3.84 9.31a8.63 8.63 0 0 1 2.34 -4.6M20.16 9.31a8.63 8.63 0 0 0 -2.34 -4.6"/>',
    };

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
                    <div class="openvibe-nv-search">${svg(ICON.search)}<input type="search" placeholder="Search notifications" aria-label="Search notifications" autocomplete="off" spellcheck="false"><button type="button" class="clear" aria-label="Clear search">&times;</button></div>
                    ${mode === 'dock' ? '' : unreadHtml}
                </div>
                <div class="ovn-tabs-wrap"><div class="openvibe-nv-tabs" role="tablist" aria-label="Notifications">
                    ${TABS.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === 'all'}" tabindex="${id === 'all' ? '0' : '-1'}"><svg class="ovn-tab-ic" viewBox="0 0 24 24" aria-hidden="true">${GLYPH[TAB_GLYPH[id]] || GLYPH.bell}</svg>${esc(label)}<span class="n" data-n="${id}"></span></button>`).join('')}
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
                const muted = key != null && isMutedKey(key);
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
                        ${p.message ? `<div class="msg">${esc(p.message)}</div>` : ''}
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
        const rows = v.root.querySelectorAll('.openvibe-notif-item').length;
        bar.querySelector('.ovn-ebar-n').textContent = n ? `${n} selected` : 'Tap notices to pick them';
        const all = bar.querySelector('[data-e="all"]');
        all.textContent = rows && n >= rows ? (v.allArmed ? `Delete all ${v.total || ''}`.trim() : 'Delete everything') : 'Select all';
        all.classList.toggle('is-danger', rows > 0 && n >= rows && !!v.allArmed);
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
            if (v.picked.size < rows.length) { rows.forEach((r) => v.picked.add(r.dataset.id)); v.allArmed = false; return paintEdit(v); }
            // Everything picked: a second press arms "Delete all", a third deletes every notice on the account.
            if (!v.allArmed) { v.allArmed = true; return paintEdit(v); }
            button.disabled = true;
            try { await apiJson('/api/notifications', { method: 'DELETE' }); } catch { /* reload says what is left */ }
            setEditing(v, false); return reload(v);
        }
        const ids = pickedIds(v);
        if (!ids.length) return;
        button.disabled = true;
        if (what === 'read') {
            try { await apiJson('/api/notifications/read-batch', { method: 'POST', body: { ids } }); } catch { /* */ }
            v.picked.forEach((id) => { const row = v.root.querySelector(`.openvibe-notif-item[data-id="${CSS.escape(String(id))}"]`); if (row) row.classList.remove('unread'); });
            v.picked = new Set(); paintEdit(v); return;
        }
        // Delete: each picked notice dismissed on the account (six at a time); the rows fold away as they go.
        rows.filter((r) => v.picked.has(r.dataset.id)).forEach((r) => r.classList.add('is-going'));
        for (let i = 0; i < ids.length; i += 6) {
            await Promise.all(ids.slice(i, i + 6).map((id) => apiJson(`/api/notifications/${encodeURIComponent(id)}/dismiss`, { method: 'POST' }).catch(() => null)));
        }
        v.picked = new Set();
        setTimeout(() => { reload(v).then(() => paintEdit(v)); }, 240);
    }

    async function reload(v) {
        const seq = ++v.seq;
        loadTabCounts();
        if (v.fade) setTimeout(v.fade, 0);
        v.loading = true; v.offset = 0; v.items = []; v.ids = new Set(); v.hasMore = false; v.total = null; v.lastDay = null;
        v.earlier = v.unread ? { offset: 0, hasMore: true, total: null, started: false } : null;
        if (v.io) { v.io.disconnect(); v.io = null; }
        const list = v.root.querySelector('[data-role="list"]');
        list.innerHTML = '<div class="openvibe-nv-more"><span class="spinner"></span></div>';
        try {
            const data = await fetchPage(v, 0);
            if (seq !== v.seq) return;
            v.items = data.notifications || []; v.items.forEach(n => v.ids.add(String(n.id)));
            v.hasMore = !!data.has_more; v.total = data.total ?? null; v.offset = v.items.length;
            // 4.334.0 (11-21: a "1" on Alerts over "0 unread"): an unread list with no search and no tab is the count.
            if (v.unread && !v.q && (!v.tab || v.tab === 'all') && Number.isFinite(Number(data.total)) && Number(data.total) !== _unreadCount) {
                setBadge(Number(data.total), { quiet: true }); broadcast({ type: 'unread', count: Number(data.total) });
            }
            if (typeof v.onCount === 'function') { try { v.onCount(v.total); } catch { /* */ } }
            renderItems(v);
        } catch (e) {
            if (seq !== v.seq) return;
            list.innerHTML = `<div class="openvibe-nv-empty"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.empty}</svg><b>${e.status === 401 ? 'Sign in to see your notifications' : 'Could not load notifications'}</b>${e.status === 401 ? '' : 'Check your connection and try again.'}</div>`;
        } finally { if (seq === v.seq) v.loading = false; }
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
            fresh.forEach(n => v.ids.add(String(n.id)));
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
        finally { v.loading = false; }
    }
    function applyReadLocally(v, ids, all) {
        const set = new Set((ids || []).map(String));
        for (const n of v.items) if (all || set.has(String(n.id))) n.is_read = 1;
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
    async function markRead(ids) {
        ids = (ids || []).map(String).filter(Boolean);
        if (!ids.length) return;
        for (const v of _views.values()) applyReadLocally(v, ids, false);
        broadcast({ type: 'read', ids });
        try {
            const data = ids.length === 1
                ? await apiJson(`/api/notifications/${encodeURIComponent(ids[0])}/read`, { method: 'POST' })
                : await apiJson('/api/notifications/read-batch', { method: 'POST', body: { ids } });
            if (data && typeof data.unread === 'number') setBadge(data.unread, { quiet: true }), broadcast({ type: 'unread', count: data.unread });
            else pollUnread();
        } catch { pollUnread(); }
        loadTabCounts(true);
    }
    async function markAllRead() {
        for (const v of _views.values()) applyReadLocally(v, [], true);
        setBadge(0);
        if (_tabCounts) { _tabCounts = Object.fromEntries(Object.keys(_tabCounts).map((k) => [k, 0])); paintTabCounts(); }
        broadcast({ type: 'read', all: true });
        try { await apiJson('/api/notifications/read-all', { method: 'POST', body: {} }); } catch { pollUnread(); }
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
        try {
            await apiJson(`/api/notifications/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
            if (n && !isRead(n)) { setBadge(Math.max(0, _unreadCount - 1), { quiet: true }); loadTabCounts(true); }
        } catch { /* */ }
    }

    // ── Polling / toasts ────────────────────────────────────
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
                // Any open list should reflect the new items too.
                for (const v of _views.values()) if (v.mode === 'inbox' || (_panelEl && _panelEl.classList.contains('open'))) reload(v);
            }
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
    const NOTIFY_REV = { 'notification-live.js': 'cd2d64cc77d0' };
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
        return `${m ? m[1] : 'https://openvibe.network/shared/'}notification-live.js${NOTIFY_REV['notification-live.js'] ? `?v=${NOTIFY_REV['notification-live.js']}` : ''}`;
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
