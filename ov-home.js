// ═══════════════════════════════════════════════════════════════
// OpenVibe — the menu's home screen and wall (plan 2026-11-09, ~/openvibe/OpenVibe_Menu_Home_Feed_Plan_2026-11-09.md)
//
// search.js loads this the first time the You or Feed tab paints (a sibling, by content hash) and hands it an
// element and what it knows:
//   OpenVibeHome.home(el, o)       You: your Actor, Recent, your Home grid (long-press or Edit, drag to arrange,
//                                  folders), All apps (the drawer)
//   OpenVibeHome.wallTop(el, o)    Feed: what's new with you (the composer, when Community says you can post) and
//                                  today's numbers
//   OpenVibeHome.timeline(el, o)   Feed: the network's wall, newest first, "Show more"
//
// The owner, 11-09: "make it more like a phone… hold down on an icon and move it around, just like on Android or
// iOS… the most popular sites until you set it up… recent apps at the top… tools as a folder of apps… the Actor
// built in… the feed more like a Facebook wall… who went live recently… how many people today".
//
// The arrangement is kept on this device (localStorage ovs-home) and, signed in, on Network
// (GET/PUT /api/v1/me/home-screen, network.home-screen@1); the newest whole arrangement wins (Network's copy, unless one
// made here has not reached it yet), and ids this menu cannot show now are kept, not dropped. Everything a person or
// a site wrote is set as text; links are https or same-site only. No spinners: grey bars hold the place of what loads.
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
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers
    // A person's immutable Network subject, when the data carries one: profile links prefer /u/<subject> over a handle,
    // which can change. Never invented from a numeric site id or handle.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data) return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject', 'sender_subject', 'sender_subject_id']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    // Network's public profile route accepts /u/<subject> only for a public profile; a private profile's stable profile
    // page is the minimal /@handle one (no private fields are shown there). Unknown privacy keeps the stable subject.
    const profileIsPublic = (data) => {
        if (!data || typeof data !== 'object') return false;
        const v = data.profile_public !== undefined ? data.profile_public
            : data.public_profile !== undefined ? data.public_profile
            : data.profile && typeof data.profile === 'object' ? data.profile.profile_public : undefined;
        if (v !== undefined && v !== null && v !== '') return v === true || v === 1 || v === '1' || v === 't' || String(v).toLowerCase() === 'true';
        if (typeof data.profile_private === 'boolean') return !data.profile_private;
        if (typeof data.private === 'boolean') return !data.private;
        if (typeof data.is_private === 'boolean') return !data.is_private;
        if (data.profile && typeof data.profile === 'object' && typeof data.profile.private === 'boolean') return !data.profile.private;
        return true;
    };

    const CSS_REV = { 'ov-home.css': 'a3364ca9b184' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) {
            if (!have.__ovInkLoad && typeof have.addEventListener === 'function') {
                have.__ovInkLoad = 1;
                have.addEventListener('load', () => repaintFaces());
            }
            return have;
        }
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        l.__ovInkLoad = 1;
        l.addEventListener('load', () => repaintFaces());
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    if (typeof document === 'undefined' || root.OpenVibeHome) return;

    const HOME_KEY = 'ovs-home';
    const INVITE_KEY = 'ovs-actor-invite';
    const LONG_MS = 450;
    const ARM_MS = 200;           // in Edit, a finger holds an app this long before it moves it (a quicker swipe scrolls)
    const HOME_MAX = 40;
    const ACTOR = 'https://openvibe.actor';
    // The Feed, the wall and the composer go through Network's frame relay (/api/frame/feed, /wall, /status): every
    // site's connect-src lets the navbar reach openvibe.network and refuses openvibe.community (11-09: the Feed fell back
    // to its old sections on every site but five). o.frameBase overrides it (tests, staging).
    const FRAME = 'https://openvibe.network/api/frame';

    // Nothing in, nothing out: an empty value resolved against the page would be the page's own address (a card with no
    // picture drew a broken image of the page itself, 11-09).
    const safe = (u) => { if (u == null || String(u).trim() === '') return null; try { const x = new URL(String(u), location.href); return x.protocol === 'https:' || x.origin === location.origin ? x.href : null; } catch { return null; } };
    const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const timestamp = (iso) => {
        if (typeof iso === 'number') return new Date(iso).getTime();
        if (typeof iso !== 'string') return NaN;
        // Older history and wall APIs send UTC without a zone (see search.js utcOf).
        const v = String(iso || '').trim();
        return Date.parse(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v) ? `${v.replace(' ', 'T')}Z` : v);
    };
    const ago = (t, now) => {
        const s = Math.max(1, Math.round((now - t) / 1000));
        if (s < 60) return 'now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
        const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : `${d} days ago`;
    };
    const num = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : v.toLocaleString('en-US'); };

    function styles() { cssLink('ovh-styles', 'ov-home.css', CSS_REV['ov-home.css']); }

    // ── The arrangement ────────────────────────────────────────────────────────────────────────────────────────
    function readLocal() { try { const v = JSON.parse(localStorage.getItem(HOME_KEY) || 'null'); return v && Array.isArray(v.home) ? v : null; } catch { return null; } }
    function writeLocal(l) { try { localStorage.setItem(HOME_KEY, JSON.stringify(l)); } catch { /* a private window keeps it for this opening */ } }
    const homeUrl = (o) => `${o.apiBase || 'https://openvibe.network'}/api/v1/me/home-screen`;
    const signedIn = (o) => !!(o.token && o.user && !o.user.is_anon);
    // A person the bar knows, with or without a token for the network's reads (a site with its own session, Run's):
    // You's tabs are theirs either way (4.236.0; the owner, 11-13: "what happened to all the tabs … bring all that back").
    const known = (o) => !!(o.user && !o.user.is_anon);
    // 12-22 (review of plan 214): the arrangement is one revision, home and folders together, and nothing here loses one.
    // A PUT waits for the one before it (two in flight could land in the wrong order and leave the older on Network); a
    // copy saved here is marked as not yet on Network (for this person only) until a PUT of it answers, and a GET that
    // answers after a change made here, or while such a copy waits, does not replace it.
    let putTimer = 0, putBusy = false, putNext = null, putRev = 0, edits = 0;
    const who = (o) => (signedIn(o) ? String(o.user.id || o.user.username || '') : '');
    // Network checks every PUT against network.home-screen@1 (plain ids, folder:… and tools:…; 40 of each; every folder on
    // Home listed) and refuses the whole of one that does not fit: the menu's own places (you:files) and tools (tool:pdf),
    // and the Quick tools folder's whole catalogue, had every arrangement refused (400). On the way the places travel as
    // you-…, the tools as tools:…, and they come back as they were; Network's groups go by name only (their apps are the
    // catalogue's, drawn here); an id the contract cannot hold stays on this device.
    const WIRE = /^(?:[a-z0-9-]{1,40}|folder:[a-z0-9-]{1,40}|tools:[a-z0-9-]{1,40})$/;
    const toWire = (id) => (id.startsWith('you:') ? `you-${id.slice(4)}` : id.startsWith('tool:') ? `tools:${id.slice(5)}` : id);
    const fromWire = (id) => (id.startsWith('you-') ? `you:${id.slice(4)}` : id.startsWith('tools:') ? `tool:${id.slice(6)}` : id);
    function wireOf(l) {
        const ids = (list) => (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string').map(toWire).filter((x, i, a) => WIRE.test(x) && a.indexOf(x) === i).slice(0, HOME_MAX);
        // Past the contract's 40 folders, the ones on Home go first, then yours: a group on Home is never the one cut.
        const shown = new Set(ids(l.home).filter((x) => x.startsWith('folder:')).map((x) => x.slice(7)));
        const rank = (f) => (shown.has(f.id) ? 0 : MINE.test(f.id) ? 1 : 2);
        const folders = (Array.isArray(l.folders) ? l.folders : []).filter((f, i, a) => f && /^[a-z0-9-]{1,40}$/.test(String(f.id)) && a.findIndex((x) => x && x.id === f.id) === i)
            .map((f, i) => [f, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map(([f]) => f).slice(0, 40)
            .map((f) => ({ id: f.id, name: String(f.name || '').trim().slice(0, 60) || 'Group', apps: MINE.test(f.id) ? ids(f.apps) : [] }));
        const listed = new Set(folders.map((f) => f.id));
        return { home: ids(l.home).filter((x) => !x.startsWith('folder:') || listed.has(x.slice(7))), folders };
    }
    function pushRemote(o, l) {
        if (!signedIn(o) || typeof fetch !== 'function') return;
        putNext = { o, rev: ++putRev, body: JSON.stringify(wireOf(l)) };
        clearTimeout(putTimer);
        putTimer = setTimeout(flushPut, 600);
    }
    function flushPut() {
        if (putBusy || !putNext) return;
        const { o, rev, body } = putNext;
        putNext = null; putBusy = true;
        const done = (r, j) => {
            putBusy = false;
            // Network has this revision (its updated_at is the one a later change here is made on); if nothing newer was
            // saved since, the copy here is no longer ahead of it.
            if (r && r.ok) {
                const l = readLocal();
                if (l && l.dirty === who(o)) {
                    if (j && typeof j.updated_at === 'string') l.base = `${who(o)} ${j.updated_at}`;
                    if (rev === putRev) { delete l.dirty; delete l.at; }
                    writeLocal(l);
                }
            }
            flushPut();
        };
        let req;
        try { req = ovFetch(homeUrl(o), { method: 'PUT', credentials: 'omit', headers: { Authorization: `Bearer ${o.token}`, 'Content-Type': 'application/json' }, body }); } catch { req = null; }
        Promise.resolve(req).then((r) => Promise.resolve(r && r.ok && typeof r.json === 'function' ? r.json() : null).then((j) => done(r, j), () => done(r, null)), () => done(null, null));
    }
    let remoteAsked = false;
    async function pullRemote(o) {
        if (remoteAsked || !signedIn(o) || typeof fetch !== 'function') return null;
        remoteAsked = true;
        try {
            const r = await ovFetch(homeUrl(o), { credentials: 'omit', headers: { Authorization: `Bearer ${o.token}` } });
            if (!r.ok) return null;
            const j = await r.json();
            if (!j || !Array.isArray(j.home)) return null;
            const ids = (list) => list.filter((x) => typeof x === 'string').map(fromWire).filter((x, i, a) => a.indexOf(x) === i);
            return { updated_at: typeof j.updated_at === 'string' ? j.updated_at : '', home: ids(j.home).slice(0, HOME_MAX), folders: (Array.isArray(j.folders) ? j.folders : []).map((f) => (f && Array.isArray(f.apps) ? Object.assign({}, f, { apps: ids(f.apps) }) : f)) };
        } catch { return null; }
    }
    // The part of an arrangement that is the person's own: Home's order and their groups (Network's groups are drawn
    // from the catalogue). Two copies that read the same here are the same revision.
    const ownOf = (l) => JSON.stringify({ home: l && Array.isArray(l.home) ? l.home : [],
        folders: (l && Array.isArray(l.folders) ? l.folders : []).filter((f) => f && MINE.test(String(f.id))).map((f) => [f.id, f.name, f.apps]) });
    /** What Network answered, to take in place of the copy here, or null: when it is the same, when a change was made
     *  here since the GET left (`asked`, the count of changes then), or when the copy here waits to reach Network (then
     *  it is sent again) and Network has nothing newer. A copy here is made on a revision (`base`: Network's updated_at
     *  it last had, for this person) at a time (`at`); Network's copy is newer when it is another revision, written after
     *  that change (another device's, while this one's PUT failed: the older copy must not overwrite it, 12-22). */
    function remoteNewer(o, r, asked) {
        if (!r || asked !== edits) return null;
        const l = readLocal(), me = who(o), base = r.updated_at ? `${me} ${r.updated_at}` : '';
        const ahead = !!(l && l.dirty && l.dirty === me);
        // Asked before the empty answer is set aside: Network has no copy at all for a person it never took one from
        // ({ home: [], updated_at: null }), and the change here that waits for it is sent again (12-23).
        if (ahead && (!base || base === l.base || !(Date.parse(r.updated_at) > l.at))) { pushRemote(o, l); return null; }
        if (!r.home.length) return null;
        const next = { home: r.home, folders: r.folders, base };
        if (ownOf(next) !== ownOf(l)) return next;
        // The same arrangement: the copy here now stands on Network's revision.
        if (l && (ahead || !l.dirty) && l.base !== base) { delete l.dirty; delete l.at; l.base = base; writeLocal(l); }
        return null;
    }

    /** Every app the menu knows, by id: sites, the person's own places (Files, Wallet…), the folders. */
    function universe(o) {
        const byId = new Map();
        (o.apps || []).forEach((a) => { if (a && a.id && safe(a.url)) byId.set(a.id, a); });
        (o.yours || []).forEach((a) => { if (a && a.id && safe(a.url)) byId.set(a.id, a); });
        return byId;
    }
    // The network's eight groups, in the menu's own order (OpenVibe.Network frame/sites.js GROUPS, the owner's
    // regrouping of 2026-11-10), as folders for the sites past the first page (until the person arranges their home).
    const GROUP_FOLDERS = [['watch', 'Watch & stream'], ['talk', 'Talk & belong'], ['play', 'Play'], ['read', 'Read & ask'], ['shop', 'Shop & money'], ['tools', 'Free tools'], ['make', 'Make with AI'], ['build', 'For developers']];
    // A group folder's id: `g-watch` …; Build keeps `build`, the id saved home screens already use.
    const folderId = (g) => (g === 'build' ? 'build' : `g-${g}`);
    // Saved before the regrouping: the old group ids map onto the new folders.
    const FOLDER_ALIAS = { 'g-streams': 'g-watch', 'g-people': 'g-talk', 'g-games': 'g-play', 'g-answers': 'g-read' };
    const normalizeFolder = (id) => (id.startsWith('folder:') ? `folder:${FOLDER_ALIAS[id.slice(7)] || id.slice(7)}` : id);
    function topSites(o) {
        const mineFirst = (o.yours || []).filter((y) => ['you:vibe', 'you:codes', 'you:files', 'you:wallet'].includes(y.id));
        const limit = Math.max(6, 12 - 2 - mineFirst.length);
        // Leave at least one app in every group for its folder: a group that is all singles has no folder to open.
        const left = new Map();
        for (const a of o.apps || []) left.set(a.group, (left.get(a.group) || 0) + 1);
        const sites = [];
        for (const a of o.apps || []) {
            if (a.group === 'build') continue;
            if ((left.get(a.group) || 0) <= 1) continue;
            left.set(a.group, left.get(a.group) - 1);
            sites.push(a.id);
            if (sites.length >= limit) break;
        }
        return sites;
    }
    function folderDefs(o) {
        const apps = o.apps || [];
        const top = new Set(topSites(o));
        const groups = GROUP_FOLDERS.map(([g, name]) => ({ id: folderId(g), name, group: g, apps: apps.filter((a) => a.group === g && !top.has(a.id)).map((a) => a.id), glyph: 'grid' }))
            .filter((f) => f.apps.length);
        return groups.concat([
            { id: 'tools', name: 'Quick tools', apps: (o.tools || []).map((t) => t.id), glyph: 'tools', more: { label: `All ${o.toolCount || (o.tools || []).length} tools`, href: 'https://openvibe.tools/' } },
        ]).filter((f) => f.apps.length);
    }
    /** Until the person arranges it: their own places first (signed in), then the most used and popular sites, then
     *  one folder per group (the menu's eight, in its order) and the quick tools. */
    function defaultHome(o) {
        const mineFirst = (o.yours || []).filter((y) => ['you:vibe', 'you:codes', 'you:files', 'you:wallet'].includes(y.id)).map((y) => y.id);
        const groupFolders = folderDefs(o).filter((f) => f.group).map((f) => `folder:${f.id}`);
        return mineFirst.concat(topSites(o), groupFolders, ['folder:tools']);
    }
    // ── Your own groups (plan 214; the owner, 11-13: "create and name personal launcher groups by deliberate drag/drop
    // with a visible preview … and an equivalent keyboard route"). In Edit, an app held over another app's middle shows
    // "New group" and dropped there makes one (named in its own view); held over one of your groups it joins it.
    // Shift and an arrow does the same from the keys. Ids are my-…, kept with the arrangement (network.home-screen@1).
    const MINE = /^my-[a-z0-9-]{1,37}$/;
    const GROUP_MAX = 40;
    const MERGE_MS = 450;   // the hold over an app's middle before it offers to group (a pass over it only moves)
    const SHIFT_MS = 150;   // beside an app that can group, the hold before the grid makes room
    function mineOf(saved, byId) {
        return (Array.isArray(saved) ? saved : []).filter((f) => f && MINE.test(String(f.id)))
            .map((f) => ({ id: f.id, name: String(f.name || '').trim().slice(0, 60) || 'Group', mine: true, glyph: 'grid',
                apps: (Array.isArray(f.apps) ? f.apps : []).filter((x, i, a) => typeof x === 'string' && byId.has(x) && a.indexOf(x) === i).slice(0, GROUP_MAX) }))
            .filter((f) => f.apps.length);
    }
    // Ids the menu cannot show now (a place of yours before it knows who you are, a site its catalogue does not list
    // yet, a group of only such apps) stay in the arrangement where they were: `kept` holds each with its place in the
    // saved list, and storeOf puts them back, so a save or a sync never drops what it does not draw (12-22).
    const keptOf = (l) => l.kept || (l.kept = { home: [], apps: new Map(), folders: [] });
    const KEEPABLE = /^(?:[a-z0-9-]{1,40}|(?:folder|you|tool):[a-z0-9-]{1,40})$/;
    function weave(shown, kept) {
        const out = shown.slice();
        kept.slice().sort((x, y) => x[0] - y[0]).forEach(([i, id]) => { if (!out.includes(id)) out.splice(Math.min(i, out.length), 0, id); });
        return out;
    }
    /** How many places Home holds, the ones shown and the ones kept (network.home-screen@1 allows HOME_MAX). */
    const homeCount = (l) => l.home.length + keptOf(l).home.length;
    /** The whole arrangement to keep (here and on Network): what shows, with what is kept back in its place. */
    function storeOf(l) {
        const k = keptOf(l);
        const folders = l.folders.map((f) => ({ id: f.id, name: f.name, apps: (f.mine ? weave(f.apps, k.apps.get(f.id) || []).slice(0, GROUP_MAX) : f.apps.slice(0, 400)) }));
        k.folders.forEach((f) => { if (!folders.some((x) => x.id === f.id)) folders.push({ id: f.id, name: f.name, apps: f.apps.slice(0, GROUP_MAX) }); });
        return { home: weave(l.home, k.home).slice(0, HOME_MAX), folders };
    }
    /** Puts app `id` with `onto` (an app: a new group of the two in onto's place; one of your groups: id joins it).
     *  Changes l ({ home, folders }) in place; returns { id, made } of the group, or null when they cannot group. */
    function groupInto(l, id, onto, now) {
        if (!id || !onto || id === onto || id.startsWith('folder:') || !l.home.includes(id) || !l.home.includes(onto)) return null;
        let f, made = false;
        if (onto.startsWith('folder:')) {
            f = l.folders.find((x) => `folder:${x.id}` === onto);
            if (!f || !f.mine || f.apps.length + (keptOf(l).apps.get(f.id) || []).length >= GROUP_MAX) return null;
            if (!f.apps.includes(id)) f.apps.push(id);
        } else {
            const names = new Set(l.folders.concat(keptOf(l).folders).map((x) => x.name));
            let name = 'New group', n = 1;
            while (names.has(name)) name = `New group ${++n}`;
            const base = `my-${Math.max(0, Math.floor(now)).toString(36)}`;
            let fid = base, k = 1;
            while (l.folders.concat(keptOf(l).folders).some((x) => x.id === fid)) fid = `${base}-${k++}`;
            f = { id: fid, name, apps: [onto, id], mine: true, glyph: 'grid' };
            l.folders.push(f);
            l.home[l.home.indexOf(onto)] = `folder:${f.id}`;
            made = true;
        }
        l.home.splice(l.home.indexOf(id), 1);
        return { id: f.id, made };
    }
    /** Takes app `id` out of your group `fid`: back on Home after the group; the last one out takes the group's place.
     *  Returns false, changing nothing, when Home is full (it would push another app off the end). A group whose other
     *  apps this menu cannot show stays kept for them. */
    function takeOut(l, fid, id) {
        const f = l.folders.find((x) => x.id === fid && x.mine);
        if (!f || !f.apps.includes(id)) return false;
        const k = keptOf(l), unseen = k.apps.get(fid) || [];
        const rest = f.apps.filter((x) => x !== id);
        const at = l.home.indexOf(`folder:${fid}`);
        const onHome = l.home.includes(id);
        if (!onHome && !(at >= 0 && !rest.length && !unseen.length) && homeCount(l) >= HOME_MAX) return false;
        f.apps = rest;
        if (rest.length) { if (!onHome) l.home.splice(at < 0 ? l.home.length : at + 1, 0, id); return true; }
        l.folders.splice(l.folders.indexOf(f), 1);
        if (unseen.length) {
            // Kept for its other apps, in its place on Home; the app goes just after it.
            k.folders.push({ id: f.id, name: f.name, apps: weave([], unseen) });
            k.apps.delete(fid);
            if (at >= 0) { k.home.push([weave(l.home, k.home).indexOf(`folder:${fid}`), `folder:${fid}`]); l.home.splice(at, 1); }
            if (!onHome) l.home.splice(at < 0 ? l.home.length : at, 0, id);
            return true;
        }
        if (at >= 0) { if (onHome) l.home.splice(at, 1); else l.home[at] = id; } else if (!onHome) l.home.push(id);
        return true;
    }
    /** The layout to draw from a kept arrangement (`l`, or null for the default) and the menu's options. */
    function layoutFrom(l, o) {
        const byId = universe(o);
        const mine = mineOf(l && l.folders, byId);
        const folders = folderDefs(o).concat(mine);
        const known = (id) => byId.has(id) || (id.startsWith('folder:') && folders.some((f) => `folder:${f.id}` === id));
        const kept = { home: [], apps: new Map(), folders: [] };
        const all = (l ? l.home : defaultHome(o)).filter((x) => typeof x === 'string').map(normalizeFolder).filter((id, i, a) => a.indexOf(id) === i).slice(0, HOME_MAX);
        const home = [];
        all.forEach((id, i) => { if (known(id)) home.push(id); else if (l && KEEPABLE.test(id)) kept.home.push([i, id]); });
        (l && Array.isArray(l.folders) ? l.folders : []).filter((f) => f && MINE.test(String(f.id))).forEach((f) => {
            const apps = (Array.isArray(f.apps) ? f.apps : []).filter((x, i, a) => typeof x === 'string' && KEEPABLE.test(x) && a.indexOf(x) === i).slice(0, GROUP_MAX);
            const shown = mine.find((m) => m.id === f.id);
            if (!shown) { if (apps.length && !kept.folders.some((x) => x.id === f.id)) kept.folders.push({ id: f.id, name: String(f.name || '').trim().slice(0, 60) || 'Group', apps }); return; }
            const away = []; apps.forEach((x, i) => { if (!byId.has(x)) away.push([i, x]); });
            if (away.length && !kept.apps.has(f.id)) kept.apps.set(f.id, away);
        });
        return { home, folders, arranged: !!l, byId, kept };
    }
    function layoutOf(o) { return layoutFrom(readLocal(), o); }

    // Line icons for the buttons beside your name (24-unit boxes, optically centred), built as nodes.
    const ICON = {
        pencil: [['path', { d: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z' }], ['path', { d: 'M13.5 6.5l4 4' }]],
        check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
        chev: [['path', { d: 'M6.5 9.5l5.5 5.5 5.5-5.5' }]],
        briefcase: [['rect', { x: 3.5, y: 7.2, width: 17, height: 12.3, rx: 2.4 }], ['path', { d: 'M8.8 7.2V5.6a1.8 1.8 0 0 1 1.8-1.8h2.8a1.8 1.8 0 0 1 1.8 1.8v1.6M3.5 12.6h17' }]],
        bell: [['path', { d: 'M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5Z' }], ['path', { d: 'M9.94 18.97a2.16 2.16 0 0 0 4.13 0' }]],
        history: [['path', { d: 'M3.8 12.1a8.3 8.3 0 1 0 2.5-5.9L3.8 8.5M3.8 4.2v4.2h4.2' }], ['path', { d: 'M12 7.9v4.3l3.1 1.9' }]],
        attach: [['path', { d: 'M12 5v14M5 12h14' }]],
        plus: [['circle', { cx: 9.5, cy: 8.5, r: 3.2 }], ['path', { d: 'M3.5 18.5c1-2.900 3.300-4.400 6-4.400 1.300 0 2.500.300 3.500 1' }], ['path', { d: 'M18 13.500v6M15 16.500h6' }]],
        out: [['path', { d: 'M13.500 4.500h4a1.500 1.500 0 0 1 1.500 1.500v12a1.500 1.500 0 0 1-1.500 1.500h-4' }], ['path', { d: 'M9.500 8l-4 4 4 4M5.500 12h9.500' }]],
        grid: [['rect', { x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.6 }]],
        look: [['path', { d: 'M12 3a9 9 0 1 0 0 18c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-1 .8-1.7 1.7-1.7h2.1A4.4 4.4 0 0 0 21 11c0-4.4-4-8-9-8Z' }],
            ['circle', { cx: 7.6, cy: 11.4, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 10.4, cy: 7.4, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 15, cy: 7.6, r: 1.1, fill: 'currentColor', stroke: 'none' }]],
        gear: [['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z' }]],
        x: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
        image: [['rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 }], ['circle', { cx: 9, cy: 10, r: 1.8 }], ['path', { d: 'M4 17.5l4.6-4.4a1.5 1.5 0 0 1 2 0l2.4 2.3 2.2-2a1.5 1.5 0 0 1 2 0l3.3 3' }]],
        eye: [['path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z' }], ['circle', { cx: 12, cy: 12, r: 2.8 }]],
        heart: [['path', { d: 'M12 20s-7.2-4.4-8.9-8.8C1.9 7.9 4 4.8 7.2 4.8c1.9 0 3.4 1 4.8 2.9 1.4-1.9 2.9-2.9 4.8-2.9 3.2 0 5.3 3.1 4.1 6.4C19.2 15.6 12 20 12 20Z' }]],
        reply: [['path', { d: 'M20.5 11.6a8 8 0 0 1-11.7 7.1L4 20l1.3-4.4a8 8 0 1 1 15.2-4Z' }]],
        people: [['circle', { cx: 9, cy: 8.5, r: 3.2 }], ['path', { d: 'M3 19.5c.8-3.2 3.1-5 6-5s5.2 1.8 6 5' }], ['circle', { cx: 16.8, cy: 9.2, r: 2.4 }], ['path', { d: 'M16.6 14.6c2.2.2 3.8 1.7 4.4 4.4' }]],
        trophy: [['path', { d: 'M8 4h8v5.2a4 4 0 0 1-8 0V4Z' }], ['path', { d: 'M8 6H5.2c0 2.3 1.2 3.8 3.1 4.1M16 6h2.8c0 2.3-1.2 3.8-3.1 4.1M12 13.2V17M8.8 20h6.4M10 17h4' }]],
        calendar: [['rect', { x: 3.5, y: 5, width: 17, height: 15.5, rx: 3 }], ['path', { d: 'M3.5 10h17M8 3v4M16 3v4' }]],
        chat: [['path', { d: 'M5 5h11a2.5 2.5 0 0 1 2.5 2.5v6A2.5 2.5 0 0 1 16 16H10l-4.5 3.5V16H5a2.5 2.5 0 0 1-2.5-2.5v-6A2.5 2.5 0 0 1 5 5Z' }], ['path', { d: 'M7 9.5h7M7 12.5h4' }]],
        page: [['path', { d: 'M6.5 3h7.5l4 4v14h-11.5Z' }], ['path', { d: 'M14 3v4h4M9.5 12h5M9.5 15.5h5' }]],
        play: [['path', { d: 'M8 5.5v13l10.5-6.5Z' }]],
        // 4.223.0: drawings from the glyph registry (openvibe-shared/glyphs.js).
        arrow: [['path', { d: 'M7 17L17 7M9 7h8v8' }]],
        go: [['path', { d: 'M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3' }]],
        clock: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
        back: [['path', { d: 'M20.8 12H4M10.3 5.7l-6.3 6.3l6.3 6.3' }]],
        game: [['rect', { x: 3.7, y: 7.2, width: 16.7, height: 9.7, rx: 4.4 }], ['path', { d: 'M7.6 10.7v2.7M6.4 12h2.7M15.1 11.6h0M17.4 12.9h0' }]],
        video: [['rect', { x: 3.4, y: 6.4, width: 12.3, height: 11.3, rx: 1.9 }], ['path', { d: 'M15.6 10.2l4.7-2.8v9.4l-4.7-2.8' }]],
        book: [['path', { d: 'M12 6.3C10 4.8 7 4.3 3.5 4.9v13.2c3.5-0.6 6.5-0.1 8.5 1.4c2-1.5 5-2 8.5-1.4V4.9C17 4.3 14 4.8 12 6.3Z' }], ['path', { d: 'M12 6.3v13.2' }]],
        store: [['path', { d: 'M3.7 8.8L5.3 3.7h13.4L20.3 8.8M3.7 8.8h16.5v1.6a2.8 2.8 0 0 1-5.4 0a2.8 2.8 0 0 1-5.6 0A2.8 2.8 0 0 1 3.7 10.4ZM4.8 12.9v7.2h14.5v-7.2M9.9 20.1v-4.1h4.1v4.1' }]],
        wrench: [['path', { d: 'M14.6 3.6a5.2 5.2 0 0 0-4.6 7.3L3.7 17.3V20.3h3.1l6.4-6.4a5.2 5.2 0 0 0 7.3-4.6l-3.2 1.2l-2.5-2.5l1.2-3.2Z' }]],
        code: [['path', { d: 'M7.8 7.8l-4.2 4.2l4.2 4.2M16.2 7.8l4.2 4.2l-4.2 4.2M14.2 4.6l-4.2 14.8' }]],
        spark: [['path', { d: 'M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z' }]],
        user: [['circle', { cx: 12, cy: 7.4, r: 3.8 }], ['path', { d: 'M4.3 20.5c0-3.9 3.4-6.6 7.7-6.6s7.7 2.6 7.7 6.6' }]],
        star: [['path', { d: 'M12 4l2.6 5.3l5.7 0.6l-4.3 3.9l1.2 5.7L12 16.8l-5.2 2.9l1.2-5.7l-4.3-3.9l5.7-0.6Z' }]],
        toolbox: [['rect', { x: 3.5, y: 8.1, width: 17, height: 11.3, rx: 1.9 }], ['path', { d: 'M9.2 8.1V5.8A1.4 1.4 0 0 1 10.6 4.3h2.8A1.4 1.4 0 0 1 14.8 5.8V8.1M3.5 12.8h17M8.2 11.4v2.8M15.8 11.4v2.8' }]],
        compass: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'm15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z' }]],
        home: [['path', { d: 'M3.6 10.6L12 3.3l8.4 7.3v8.4a1 1 0 0 1-1 1h-4.2v-6.3h-6.3v6.3H4.7a1 1 0 0 1-1-1Z' }]],
        live: [['circle', { cx: 12, cy: 11.8, r: 2 }], ['path', { d: 'M8.6 8.4a4.9 4.9 0 0 0 0 7.1M15.4 8.4a4.9 4.9 0 0 1 0 7.1M6.3 6.1a8.1 8.1 0 0 0 0 11.9M17.7 6.1a8.1 8.1 0 0 1 0 11.9' }]],
        shield: [['path', { d: 'M12 3.7L5.5 6.6v5.6c0 4.1 2.8 7.1 6.5 8.4c3.7-1.3 6.5-4.2 6.5-8.4V6.6Z' }]],
        // 4.241.0: the feed's chips and actions.
        tag: [['path', { d: 'M3.8 11.2V3.8h7.4l9.3 9.3l-7.4 7.4Z' }], ['circle', { cx: 8, cy: 8, r: 1.2 }]],
        chart: [['path', { d: 'M3.9 3.4v16.7h16.7' }], ['path', { d: 'M7.7 14.5l3.6-4.1l3.2 2.7l5.2-6.3' }]],
        scissors: [['circle', { cx: 6, cy: 7, r: 2.6 }], ['circle', { cx: 6, cy: 17, r: 2.6 }], ['path', { d: 'M8.2 8.6 20 18M8.2 15.4 20 6' }]],
        smile: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01' }]],
        share: [['path', { d: 'M12 15.2V3.3M7.4 8.1L12 3.3L16.6 8.1M4.9 12.9v6.1a1 1 0 0 0 1 1h12.2a1 1 0 0 0 1-1v-6.1' }]],
    };
    function svgIcon(name) {
        const NS = 'http://www.w3.org/2000/svg';
        const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
        const def = ICON[name] || ICON.grid;
        def.forEach(([tag, at]) => { const n = document.createElementNS(NS, tag); Object.keys(at).forEach((k) => n.setAttribute(k, String(at[k]))); s.append(n); });
        return s;
    }

    // ── Drawing an icon ────────────────────────────────────────────────────────────────────────────────────────
    /** 4.229.0: a card with no person behind it (Deals, Community, Report) wears its site's app icon (design rule 142),
     *  40 px like a person's face beside it, the glyph filling it (the owner, 11-12: "icons to increase size"). */
    function appFace(site) {
        const s = h('span', 'ov-appicon'); s.setAttribute('data-icon', site || 'ov'); s.setAttribute('data-size', '40'); s.setAttribute('aria-hidden', 'true');
        return s;
    }
    /**
     * A site's names for a card, from the card's own address (12-11, the owner: "domains being shown … unless there's no
     * space for it … full names or the short names depending on the domain or circumstances"): the domain (openvibe.work)
     * and the short name (Work); the card shows the domain and, where it is narrow, the short name (a container query).
     */
    /** A shown address reads as the brand (design rule addresses-read-as-the-brand): OpenVibe.Live, Search.OpenVibe.Network. */
    const brandHost = (d) => String(d || '').split('.').map((x) => (x === 'openvibe' ? 'OpenVibe' : x === 'openre' ? 'OpenRe' : x.charAt(0).toUpperCase() + x.slice(1))).join('.');
    function siteNames(c) {
        let domain = '';
        try { domain = new URL(String(c.url || '')).hostname.replace(/^www\./, ''); } catch { domain = ''; }
        const short = String(c.site_name || c.site || '').slice(0, 40);
        const out = h('span', 'ovfd-sitename');
        if (domain && /(^|\.)openvibe\.|^open\.shoes$|^openre\.stream$/.test(domain)) { out.append(h('span', 'ovfd-dom', brandHost(domain)), h('span', 'ovfd-sn', short || brandHost(domain))); }
        else out.append(h('span', '', short || domain));
        return out;
    }
    /**
     * 4.456.0 (the owner: "instead of this tiny icon use the actual branding from the site it came from, short or long name
     * format depending on space"): a card's site as its brand (navbar.js siteBadge: the site's mark and OpenVibe.Live, or Live
     * where the card is narrow). A card on another domain (a deal at a shop) is its OpenVibe site's; a site the brand list
     * does not know, or a page without the navbar, keeps its icon and names.
     */
    function brandOf(c, { mark = true } = {}) {
        const N = root.OpenVibeNavbar;
        if (N && typeof N.siteBadge === 'function') {
            const b = N.siteBadge(String((c && c.url) || '')) || (c && /^[a-z][a-z0-9-]{0,30}$/.test(String(c.site || '')) ? N.siteBadge(`https://openvibe.${c.site}/`) : null);
            if (b) {
                // Beside the site's own face (a card nobody posted) the mark would say it twice: the name alone.
                if (!mark) { const m = b.querySelector('.ov-mark'); if (m) m.remove(); b.classList.add('is-bare'); }
                // Ask 44 (the owner, 12-19: "app names without the OpenVibe. prefix"): beside the mark, which already says
                // OpenVibe, the short name alone at every width (Live, not OpenVibe.Live); the whole name stays its tooltip.
                else {
                    const long = b.querySelector('.ovsc-long'), short = b.querySelector('.ovsc-short');
                    if (long && short && short.textContent) { long.remove(); short.classList.remove('ovsc-short'); b.classList.add('is-short'); }
                }
                return b;
            }
        }
        const box = h('span', 'ovfd-brand');
        if (mark) box.append(siteIcon((c && c.site) || 'ov', 20), document.createTextNode(' '));
        box.append(siteNames(c || {}));
        return box;
    }
    // A piece that is an element (the site's name) keeps its separator with it, so the two shrink or hide together (4.408.0).
    const joinMeta = (el, parts) => { parts.filter(Boolean).forEach((p, i) => {
        // A separator is its own element (4.438.0), so it goes with a site name a narrow card hides (it was left: "· 12 min ago").
        if (typeof p === 'string') { if (i) el.append(h('span', 'ovfd-sep', ' · ')); el.append(document.createTextNode(p)); return; }
        // A live time keeps the plain separator a time string had, so a narrow card that hides the site's name hides that
        // separator with it (4.47x: "· 12 min ago" with nothing before it, feed-cards-names-chrome).
        if (p && p.classList && p.classList.contains('ovh-ago')) { if (i) { const s = h('span', 'ovfd-sep', ' · '); s.hidden = p.hidden; el.append(s); } el.append(p); return; }
        const w = h('span', 'ovfd-mp'); if (i) w.append(document.createTextNode('· ')); w.append(p); el.append(w);
    }); };
    /** The OV mark at a size (ov-mark.js draws it when the feed is decorated), or the site's icon where the page has no ov-mark.js. */
    function ovMarkEl(size, site) {
        if (!root.OVMark || typeof root.OVMark.mount !== 'function') return siteIcon(site || 'ov', size);
        const m = h('span', 'ov-mark ovfd-ovmark'); m.setAttribute('data-size', String(size)); m.setAttribute('aria-hidden', 'true');
        return m;
    }
    /**
     * The menu's button wears three tiles of this arrangement (navbar.js orbSVG): the first three places whose colours differ,
     * each as [site, solid, shapes], its glyph from ov-icons.js as the tile's own. null while there are not three.
     */
    function handOf(sites, icons) {
        const names = [...new Set((sites || []).filter((s) => typeof s === 'string' && s))], pick = [];
        const apart = (a, b) => { const d = Math.abs(hueOf(a) - hueOf(b)); return Math.min(d, 360 - d) >= 30; };
        if (!icons || typeof icons.bareGlyph !== 'function' || names.length < 3) return null;
        for (const s of names) if (pick.length < 3 && pick.every((p) => apart(p, s))) pick.push(s);
        for (const s of names) if (pick.length < 3 && !pick.includes(s)) pick.push(s);
        return pick.map((s) => { const m = icons.bareGlyph(s); return [s, /ovi-glyph--solid/.test(m) ? 1 : 0, ((/<g[^>]*>([\s\S]*)<\/g><\/svg>$/.exec(m) || [])[1] || '').replace(/ (?:style|stroke-width|stroke-linecap|stroke-linejoin|fill)="[^"]*"/g, '')]; });
    }
    /** Hands them to the button now, or as soon as the glyphs are loaded. */
    let handing = 0;
    function handOver(sites) {
        const orb = root.OpenVibeOrb, turn = ++handing;
        if (!orb || typeof orb.hand !== 'function') return;
        const go = (left) => { if (turn !== handing) return; if (root.OpenVibeIcons) { const c = handOf(sites, root.OpenVibeIcons); if (c) orb.hand(c); } else if (left > 0) setTimeout(go, 400, left - 1); };
        go(12);
    }
    function siteIcon(site, size) {
        const s = h('span', 'ov-icon'); s.setAttribute('data-icon', site || 'ov'); s.setAttribute('data-size', String(size)); s.setAttribute('data-fx', 'none');
        return s;
    }
    /** A section's glyph from its name, so every group of apps is marked (the owner, 11-12: "each section should have an icon"). */
    function groupGlyph(name) {
        const n = String(name || '').toLowerCase();
        return /your|yours/.test(n) ? 'user' : /watch|stream|video|live/.test(n) ? 'video' : /talk|belong|chat|social|community/.test(n) ? 'chat'
            : /play|game|fun/.test(n) ? 'game' : /read|ask|news|learn/.test(n) ? 'book' : /shop|money|buy|market/.test(n) ? 'store'
            : /quick/.test(n) ? 'toolbox' : /tool/.test(n) ? 'wrench' : /\bai\b|make/.test(n) ? 'spark' : /develop|build|code/.test(n) ? 'code'
            : /home|popular/.test(n) ? 'home' : /used|most/.test(n) ? 'star' : /recent|where|history/.test(n) ? 'history' : 'compass';
    }
    /** A steady hue per site (the same on every page and device), so each app has its own colour. */
    function hueOf(id) { let x = 7; const t = String(id || 'ov'); let i = 0; while (i < t.length) { x = (x * 31 + t.charCodeAt(i)) % 360; i++; } return x; }
    function appTile(o, a, { tag = 'a', size = 40, small = false } = {}) {
        const el = h(tag, 'ovh-app');
        if (tag === 'a') el.href = safe(a.url) || '#'; else el.type = 'button';
        el.setAttribute('data-id', a.id);
        // An app icon, not a ring (11-09, the owner: "icons need major improvement, make use of the full space… more
        // consistent"): the site's glyph large on a squircle tinted with its own steady hue.
        const ic = h('span', 'ovh-ic');
        ic.style.setProperty('--ovh-h', String(hueOf(a.site || a.id)));
        ic.append(siteIcon(a.site, small ? 44 : 60));
        el.append(ic, h('span', 'ovh-name', a.title));
        if (tag === 'a') el.addEventListener('click', () => { if (o.onOpen) o.onOpen(a); });
        return el;
    }
    function folderTile(o, f, byId, tag) {
        const el = h(tag, 'ovh-app ovh-folder');
        if (tag === 'button') el.type = 'button'; else { el.href = '#'; el.setAttribute('role', 'button'); }
        el.setAttribute('data-id', `folder:${f.id}`);
        el.setAttribute('aria-label', `${f.name} folder, ${f.apps.length} apps`);
        const ic = h('span', 'ovh-ic');
        // Each app's own icon (a tool's own glyph, not the folder's: four identical </> was the owner's complaint, 11-09).
        const glyphOf = (id) => { const a = byId.get(id) || (o.tools || []).find((t) => t.id === id); return a ? (a.site || a.icon || f.glyph) : f.glyph; };
        const seenG = new Set(), cells = [];
        f.apps.forEach((id) => { const g = glyphOf(id); if (cells.length < 4 && !seenG.has(g)) { seenG.add(g); cells.push([id, g]); } });
        f.apps.forEach((id) => { if (cells.length < 4 && !cells.some((c) => c[0] === id)) cells.push([id, glyphOf(id)]); });
        cells.forEach(([id, g]) => { const cell = h('span'); cell.style.setProperty('--ovh-h', String(hueOf(g + id))); cell.append(siteIcon(g, 26)); ic.append(cell); });
        el.append(ic, h('span', 'ovh-name', f.name));
        return el;
    }

    // ── You: the home screen ───────────────────────────────────────────────────────────────────────────────────
    /** Your row: you (to your profile), Display, and your account's menu (profile, settings, switch, Sign out). Drawn by
     *  the menu's top sheet (youCard) since 4.238.0, and by You where the top does not show you. */
    function meRow(o) {
        const u = o.user || {};
        const m = o.me || {};
        const meBox = h('div', 'ovh-mebox');
        const bar = h('div', 'ovh-me');
        const subject = subjectOf(u);
        const profile = subject && profileIsPublic(u) ? `https://openvibe.network/u/${subject}`
            : u.username ? `https://openvibe.network/@${encodeURIComponent(u.username)}` : 'https://openvibe.network/my';
        const who = h('a', 'ovh-who'); who.href = profile; who.setAttribute('data-ov-tip', 'Your profile');
        const av = h('span', 'ovh-av');
        const pic = /^https:\/\//.test(String(u.avatar_url || '')) ? u.avatar_url : '';
        // Item 124: no picture (or one that breaks), the drawing of your name where the page has faces 'names' (navbar.js
        // OV.face), as on the bar's button; never for a first-paint hint, which does not say whether there is a picture.
        const drawn = (broken) => !u.__ssoHint && root.OV && typeof root.OV.face === 'function' && root.OV.face(av, u, 0, broken);
        if (pic) faceImg(av, pic, ovAccountLabel(u)).addEventListener('error', () => drawn(true));
        else { av.textContent = String(ovAccountLabel(u) || '?').trim().charAt(0).toUpperCase(); drawn(false); }
        const txt = h('span', 'ovh-who-txt');
        txt.append(h('b', '', ovAccountLabel(u) || 'You'), h('small', '', [u.username ? `@${u.username}` : '', 'Online'].filter(Boolean).join(' · ')));
        who.append(av, txt);
        const look = h('a', 'ovh-ib ovh-me-look-btn'); look.append(svgIcon('look')); look.href = 'https://openvibe.design/look'; look.setAttribute('data-ov-look-open', '');
        look.setAttribute('aria-expanded', 'false'); look.setAttribute('aria-label', 'Display: theme, text size, motion'); look.setAttribute('data-ov-tip', 'Display');
        const acct = h('button', 'ovh-ib ovh-acct'); acct.type = 'button'; acct.append(svgIcon('chev'));
        acct.setAttribute('aria-haspopup', 'menu'); acct.setAttribute('aria-expanded', 'false');
        acct.setAttribute('aria-label', 'Your account'); acct.setAttribute('data-ov-tip', 'Your account');
        bar.append(who, look, acct);

        const menu = h('div', 'ovh-acct-menu'); menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Your account'); menu.hidden = true;
        const item = (glyph, label, act, danger) => {
            const it = typeof act === 'string' ? h('a', 'ovh-acct-i') : h('button', 'ovh-acct-i');
            if (typeof act === 'string') it.href = act; else { it.type = 'button'; it.addEventListener('click', () => { close(); try { act(); } catch { /* the site's */ } }); }
            if (danger) it.classList.add('is-danger');
            it.setAttribute('role', 'menuitem');
            it.append(svgIcon(glyph), h('span', '', label));
            menu.append(it);
        };
        item('user', 'Your profile', profile);
        // 4.379.0: what you saved on any site (ov-save.js), one tap from every site's You (12-09 recheck: no way there).
        if (!(o.user && o.user.is_anon)) item('star', 'Saved', 'https://openvibe.network/saved');
        item('gear', 'Account and settings', 'https://openvibe.network/my');
        if (m.add && safe(m.add)) item('plus', 'Add or switch account', m.add);
        // 4.469.0: which account it signs out of, by name (the owner had two accounts on two sites and could not tell).
        if (typeof m.out === 'function') item('out', u.username && !u.is_anon ? `Sign out of @${u.username}` : 'Sign out', () => m.out(), true);
        let anchored = null;
        const onDown = (e) => { if (!menu.contains(e.target) && !acct.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape') { close(); acct.focus(); } };
        function close() {
            if (menu.hidden) return;
            menu.hidden = true; acct.setAttribute('aria-expanded', 'false');
            if (anchored) { anchored.release(); anchored = null; }
            document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true);
        }
        acct.addEventListener('click', () => {
            if (!menu.hidden) { close(); return; }
            menu.hidden = false; acct.setAttribute('aria-expanded', 'true');
            const S = typeof window !== 'undefined' ? window.OVSurfaces : null;
            if (S && typeof S.anchor === 'function') anchored = S.anchor(menu, acct, { place: 'bottom-end', sheet: false });
            document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
            const first = menu.querySelector('.ovh-acct-i'); if (first) first.focus({ preventScroll: true });
        });
        const panel = h('div', 'ud-look ovh-me-look'); panel.hidden = true;
        meBox.append(bar, menu, panel);
        return meBox;
    }

    /* Your AI plans (4.339.0; plan AD.39 item 9, "Shared ov-usage in every menu"): what is left of each of your coding
     * agents' plan windows (Claude Code's week, Codex's five hours …) and when it resets, so a plan about to reset with
     * use left is seen from any site, under the apps on You. From the Network's GET /api/me/usage, which asks
     * OpenVibe.Codes with your token (no site's CSP allows openvibe.codes); asked once a page; nothing shows until an
     * agent has reported. o.plans === false leaves it out. */
    const PLANS_MORE = 'https://openvibe.codes/settings/spare';
    let _plansGot, _plansAsk = null;
    function plansIn(at, now) {
        const ms = Date.parse(at) - now;
        if (!(ms > 0)) return '';
        const hrs = ms / 3600000;
        return hrs < 1 ? 'resets within the hour' : hrs < 48 ? `resets in ${Math.round(hrs)} h` : `resets in ${Math.round(hrs / 24)} d`;
    }
    /** The rows to show: each agent's tightest window (a week with room behind a spent five hours is still spent). */
    function plansRows(got, now = Date.now()) {
        const agents = got && Array.isArray(got.agents) ? got.agents : [];
        return agents.filter((a) => a && a.name && Array.isArray(a.windows) && a.windows.length).slice(0, 4).map((a) => {
            const w = a.windows.reduce((low, x) => (Number(x.left_pct) < Number(low.left_pct) ? x : low));
            const left = Math.max(0, Math.min(100, Math.round(Number(w.left_pct) || 0)));
            return { name: String(a.name).slice(0, 60), window: String(w.name || '').slice(0, 40), left, level: left <= 5 ? 'out' : left <= 20 ? 'low' : '',
                say: [`${w.name ? `${w.name}: ` : ''}${left}% left`, plansIn(w.resets_at, now)].filter(Boolean).join(' · ') };
        });
    }
    function askPlans(o) {
        if (!_plansAsk) {
            _plansAsk = ovFetch(`${o.apiBase || 'https://openvibe.network'}/api/me/usage`, { credentials: 'omit', headers: { Accept: 'application/json', Authorization: `Bearer ${o.token}` } })
                .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((got) => { _plansGot = got || { agents: [] }; return _plansGot; });
        }
        return _plansAsk;
    }
    function fillPlans(box, got) {
        const rows = plansRows(got);
        if (!rows.length) { box.hidden = true; return; }
        const head = h('a', 'ovh-plans-head'); head.href = PLANS_MORE;
        head.append(svgIcon('chart'), h('b', '', 'AI plans'), h('small', '', 'Spare usage'));
        const list = h('ul', 'ovh-plans-list');
        rows.forEach((r) => {
            const li = h('li', `ovh-plan${r.level ? ` is-${r.level}` : ''}`);
            const bar = h('span', 'ovh-plan-bar'); bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-label', `${r.name}${r.window ? ` ${r.window}` : ''} left`);
            bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(r.left));
            const fill = h('i'); fill.style.setProperty('--left', `${r.left}%`); bar.append(fill);
            li.append(h('span', 'ovh-plan-name', r.name), h('span', 'ovh-plan-say', r.say), bar);
            list.append(li);
        });
        box.replaceChildren(head, list);
        box.hidden = false;
    }
    /** The section under the apps: drawn at once from what was read, or empty and filled when the Network answers (it
     *  sits after the grid, so nothing above it moves). */
    function plansSlot(o) {
        const box = h('section', 'ovh-plans'); box.setAttribute('aria-label', 'Your AI plans'); box.hidden = true;
        if (_plansGot) fillPlans(box, _plansGot);
        else askPlans(o).then((got) => fillPlans(box, got));
        return box;
    }

    function home(el, o) {   // o is replaced by update() when the menu learns more (history, the catalogue)
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'home');
        // 4.223.0: You is three tabs (Apps first); the one a person chose stays for this tab of the browser.
        let keptTab = null; try { keptTab = sessionStorage.getItem('ovh-you-tab'); } catch { /* */ }
        // 4.411.0 (the owner, 12-12: "migrate … the apps into the first tab … then clean up the You tab"): o.only 'apps'
        // draws the Apps alone (the menu's first door: no tabs, no name row); o.tabs picks You's tabs (Alerts, History);
        // o.youCard puts your card with what runs for you at You's top (it was the search bar's lead).
        const ALL_TABS = ['apps', 'notifications', 'recent'];
        const allowed = () => (o.only === 'apps' ? ['apps'] : (Array.isArray(o.tabs) && o.tabs.length ? ALL_TABS.filter((t) => o.tabs.includes(t)) : ALL_TABS));
        if (o.only !== 'apps' && keptTab && !allowed().includes(keptTab)) keptTab = null;
        const state = { view: 'home', edit: false, folder: null, filter: '', drag: null, suppress: 0, hedit: false, hsel: new Set(), hseen: new Set(), hfilter: '', nedit: false, tab: (o.startTab && allowed().includes(o.startTab) ? o.startTab : null) || (allowed().includes(keptTab) ? keptTab : allowed()[0]) };
        let L = layoutOf(o);
        // A save keeps the whole arrangement (storeOf: with what this menu cannot show now), marked as not yet on Network
        // for this person until a PUT of it answers.
        const save = () => {
            const keep = storeOf(L), was = readLocal(); edits++;
            writeLocal(who(o) ? Object.assign({}, keep, { dirty: who(o), at: Date.now(), base: (was && was.base) || '' }) : keep);
            pushRemote(o, keep); L.arranged = true;
        };
        const icons = () => { if (typeof o.mountIcons === 'function') { try { o.mountIcons(el); } catch { /* optional */ } } };
        let meBox = null, notesBox = null;
        // The Look panel (theme, text size, motion, icons) opens under your name, drawn by the navbar (the account menu's).
        if (typeof o.look === 'function') { try { o.look(el); } catch { /* the button stays a link to openvibe.design/look */ } }

        /** You: your picture (online), your name, and Display and Settings beside it. Made once per opening, so an open
         *  Look panel survives the repaints that come as history and the catalogue arrive. */
        // Your row (4.195.0): the old account block is not set here any more (the owner: "get rid of this thing … we
        // didn't really need [it] here, other than like adding your account"). The row has the five things a person needs of
        // an account; under it, only what has no other home in the menu.
        /**
         * You (4.237.0; the owner, 11-13: "completely redesign this card … I hate that thing … the buttons are below"):
         * one slim row, your picture, your name and that you are online, Display, and your account's menu. The menu
         * (anchored in the top layer, OVSurfaces) holds your profile, settings, switching account and signing out. What
         * this site gives you as staff or as a creator (your channel, Admin, moderation) are apps at the start of the
         * grid, not buttons here (ownApps below).
         */
        function me() { if (!meBox) meBox = meRow(o); return meBox; }
        let cardEl = null;
        function cardBox() { if (!cardEl) { cardEl = h('div', 'ovh-youcard'); try { if (typeof o.youTop === 'function') o.youTop(cardEl); else youCard(cardEl, o); } catch { cardEl.append(me()); } } return cardEl; }

        /** What this site gives you (your channel, Admin, moderation): apps at the start of the grid, by your rank. */
        function ownApps() {
            const m = o.me || {};
            const OWN = { 'ov-channel': ['live', 'Your channel'], 'ov-admin': ['shield', 'Admin'], 'ov-mod': ['shield', 'Moderation'] };
            const own = (Array.isArray(m.own) ? m.own : []).filter((it) => it && it.label && (typeof it.onClick === 'function' || (it.href && safe(it.href)))).slice(0, 8);
            if (!own.length) return null;
            const row = h('div', 'ovh-own-apps'); row.setAttribute('aria-label', 'Yours on this site');
            own.forEach((it) => {
                const [g, name] = OWN[it.id] || [ICON[it.glyph] ? it.glyph : 'star', it.short || it.label];
                const el = it.href ? h('a', 'ovh-app ovh-own-app') : h('button', 'ovh-app ovh-own-app');
                if (it.href) el.href = it.href; else { el.type = 'button'; el.addEventListener('click', () => { try { it.onClick(); } catch { /* the site's */ } }); }
                el.setAttribute('data-ov-tip', it.label);
                const ic = h('span', 'ovh-ic ovh-own-ic'); ic.style.setProperty('--ovh-h', String(hueOf(it.id))); ic.append(svgIcon(g));
                el.append(ic, h('span', 'ovh-name', name));
                row.append(el);
            });
            return row;
        }

        /** The three tabs under your row; Notifications carries how many wait. */
        let countBound = false, tabWas = null;
        function youTabs() {
            const bar = h('div', 'ovh-tabs'); bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'My');
            if (!countBound && typeof document !== 'undefined') {
                countBound = true;
                const onCount = () => {
                    if (!el.isConnected) { document.removeEventListener('openvibe-notifications-count', onCount); countBound = false; return; }
                    const t = el.querySelector('.ovh-tab[data-tab="notifications"]'); if (!t) return;
                    let n = 0; try { n = typeof o.unread === 'function' ? Number(o.unread()) || 0 : 0; } catch { n = 0; }
                    let b = t.querySelector('.ovh-tab-n');
                    if (n > 0) { if (!b) { b = h('b', 'ovh-tab-n'); (t.querySelector('.ovh-tab-g') || t).append(b); } b.textContent = n > 99 ? '99+' : String(n); t.setAttribute('aria-label', `Notifications, ${n} new`); }
                    else if (b) { b.remove(); t.setAttribute('aria-label', 'Notifications'); }
                };
                document.addEventListener('openvibe-notifications-count', onCount);
            }
            let unread = 0; try { unread = typeof o.unread === 'function' ? Number(o.unread()) || 0 : 0; } catch { unread = 0; }
            [['apps', 'Apps', 'grid'], ['notifications', 'Notifications', 'bell', 'Alerts'], ['recent', 'History', 'history']].filter(([id]) => allowed().includes(id)).forEach(([id, label, ic, short]) => {
                const b = h('button', 'ovh-tab'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.tab = id;
                b.setAttribute('aria-selected', String(state.tab === id));
                const g = h('span', 'ovh-tab-g'); g.append(svgIcon(ic));
                b.append(g, h('span', 'ovh-tab-t', short || label)); b.setAttribute('aria-label', label); b.setAttribute('data-ov-tip', label);
                if (id === 'notifications' && unread > 0) { g.append(h('b', 'ovh-tab-n', unread > 99 ? '99+' : String(unread))); b.setAttribute('aria-label', `Notifications, ${unread} new`); b.classList.add('has-new'); }
                b.addEventListener('click', () => {
                    if (state.tab === id) return;
                    tabWas = state.tab;
                    state.tab = id; try { sessionStorage.setItem('ovh-you-tab', id); } catch { /* */ } paint();
                });
                // Arrow keys move along the tabs (a tablist's own keys).
                b.addEventListener('keydown', (e) => {
                    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                    const all = [...bar.querySelectorAll('.ovh-tab')]; const k = all.indexOf(b);
                    const next = all[(k + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
                    e.preventDefault(); next.click(); requestAnimationFrame(() => { const t = el.querySelector(`.ovh-tab[data-tab="${next.dataset.tab}"]`); if (t) t.focus(); });
                });
                b.tabIndex = state.tab === id ? 0 : -1;
                bar.append(b);
            });
            // The chosen tab is lit and widens to show its name; the others are their glyphs (the owner, 11-13: "hide the
            // label of the inactive tabs"). Switching, the last one folds as the new one opens (Calm: shorter; Off: at once).
            const order = ['apps', 'notifications', 'recent'];
            const dir = tabWas ? Math.sign(order.indexOf(state.tab) - order.indexOf(tabWas)) : 0;
            const was = tabWas && tabWas !== state.tab ? bar.querySelector(`.ovh-tab[data-tab="${tabWas}"]`) : null;
            const now = bar.querySelector(`.ovh-tab[data-tab="${state.tab}"]`);
            tabWas = null;
            if (was && now) {
                was.classList.add('is-was'); now.classList.add('is-new');
                requestAnimationFrame(() => requestAnimationFrame(() => { was.classList.remove('is-was'); now.classList.remove('is-new'); }));
            }
            if (dir) el.dataset.enter = dir > 0 ? 'right' : 'left'; else delete el.dataset.enter;
            return bar;
        }
        /** The whole notifications list, made once per opening (the menu gives the mount): a repaint keeps its place. */
        function notes() {
            if (notesBox) return notesBox;
            notesBox = h('div', 'ovh-notes');
            // Without a token here (a site with its own session) the list is on the person's account page, one tap away.
            if (!o.token) {
                notesBox.append(h('p', 'ovh-hint', 'Your notifications are on your account.'));
                const go = h('a', 'ovh-ib is-text', 'Open notifications'); go.href = 'https://openvibe.network/my#notifications';
                notesBox.append(go);
                return notesBox;
            }
            if (typeof o.notifications === 'function') { try { o.notifications(notesBox); } catch { notesBox.append(h('p', 'ovh-hint', 'Notifications did not load. Close the menu and open it again.')); } }
            else notesBox.append(h('p', 'ovh-hint', 'Notifications are on openvibe.network/my.'));
            return notesBox;
        }

        /** Recent (4.223.0; the owner, 11-12: "jump back in … shows a little more … like in the feed, longer"; "view full
         *  history doesn't even work"): every place you were, newest first, in days, each a card with its whole title. */
        /** The way to what you saved on any site (openvibe.network/saved), drawn as a History row. */
        function savedRow() {
            // Its own classes (ovh-srow), drawn like a History row: it is not a place you were, so nothing that counts or
            // picks History's rows (Edit, the next page) sees it.
            const wrap = h('div', 'ovh-saved');
            const c = h('a', 'ovh-srow'); c.href = 'https://openvibe.network/saved';
            // The star outlined in a warm tint, as the site's own apps draw their glyphs (.ovh-own-ic).
            c.style.setProperty('--ovh-h', '42');
            const ic = h('span', 'ovh-ic ovh-own-ic'); ic.style.setProperty('--ovh-h', '42'); ic.append(svgIcon('star'));
            const t = h('span', 'ovh-htxt');
            const top = h('span', 'ovh-htop'); top.append(h('b', '', 'Saved'));
            t.append(top, h('small', 'ovh-hmeta', 'What you kept on any OpenVibe site'));
            c.append(ic, t);
            wrap.append(c);
            return wrap;
        }

        function history() {
            // 4.284.0: the menu's box filters it (the owner, 11-16: the box "should change … if you hit the history tab, you
            // know it'll switch to a history icon"), and Edit selects places to forget ("so people can delete shit from
            // their history … multi-select … easy and seamless").
            const all = (o.back || []).filter((x) => x && safe(x.url));
            const words = state.hfilter.trim().toLowerCase();
            const items = words ? all.filter((x) => `${x.title} ${x.site || ''} ${x.url}`.toLowerCase().includes(words)) : all;
            if (!all.length) return null;
            const wrap = h('div', 'ovh-hist');
            const dayOf = (at) => {
                const t = Date.parse(at || ''); if (!t) return 'Earlier';
                const d0 = new Date(); d0.setHours(0, 0, 0, 0);
                const d = new Date(t); d.setHours(0, 0, 0, 0);
                const diff = Math.round((d0 - d) / 864e5);
                return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier';
            };
            const list = h('div', 'ovh-hist-list'); list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'Where you were');
            const more = h('button', 'ovh-all ovh-hist-more', 'Show more'); more.type = 'button';
            // 4.317.0 (the owner's phone, 11-18: "as you scroll everything fades in flashing", "not infinite scroll"): the
            // next rows are appended, and only they come in; a row drawn again (a pick, the history arriving) stays still; and
            // past what was loaded, the next page of the account's history comes by itself (o.moreBack).
            let shown = 0, lastDay = '', fetching = false;
            let ended = typeof o.moreBack !== 'function' || !!words;
            /** A site's name as a row says it: "Design"; a sub-site ("barcode.Tools") as "Barcode · Tools", the part you were
             *  on first and its home quieter. An em, so a row's only plain spans are its times. */
            const siteWords = (label) => {
                const w = h('em', 'ovh-site');
                const m = /^([a-z0-9][a-z0-9-]{0,40})\.([A-Za-z][A-Za-z0-9]{1,30})$/.exec(String(label).trim());
                if (m) { w.append(h('b', '', m[1].charAt(0).toUpperCase() + m[1].slice(1).replace(/-/g, ' ')), h('i', '', ` · ${m[2]}`)); w.title = String(label); }
                else w.textContent = String(label);
                return w;
            };
            const rowOf = (x, i) => {
                const live = x.tag === 'Live';
                const picking = state.hedit && x.id != null;
                const c = h(picking ? 'button' : 'a', `ovh-hrow${live ? ' is-live' : ''}${picking ? ' is-pick' : ''}${picking && state.hsel.has(String(x.id)) ? ' is-on' : ''}`);
                if (picking) {
                    c.type = 'button'; c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', String(state.hsel.has(String(x.id))));
                    c.addEventListener('click', () => { const k = String(x.id); if (state.hsel.has(k)) state.hsel.delete(k); else state.hsel.add(k); draw(true); paintBar(); });
                    c.append(h('span', 'ovh-check'));
                } else c.href = safe(x.url);
                if (!picking) c.setAttribute('role', 'listitem');
                c.style.setProperty('--i', String(i % 12));
                // A row this view has shown already stays still when it is drawn again (the history arriving, a repaint).
                if (state.hseen.has(x.url)) c.classList.add('is-seen'); else state.hseen.add(x.url);
                c.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov')));
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov'))); ic.append(siteIcon(x.site || 'ov', 44));
                // 4.317.0 (the owner's phone, 11-18, "barcode.Tools · 6 h ago": "improve formatting"): the title and, at its
                // right, when (as Sessions' rows); under it the site in its own colour, a sub-site as "Barcode · Tools".
                const t = h('span', 'ovh-htxt');
                const top = h('span', 'ovh-htop');
                const name = h('b', '', x.title); name.title = x.title;
                const whenBox = h('small', 'ovh-when');
                const time = timeEl(x.at, { relative: true, site: x.site });
                if (time) whenBox.append(time);
                top.append(name, whenBox);
                const meta = h('small', 'ovh-hmeta');
                if (live) meta.append(h('span', 'ovh-live', 'LIVE'));
                const pre = String(x.metaPre || '').replace(/^Live now(?: · )?/, '') || (x.at ? '' : String(x.meta || ''));
                if (pre) meta.append(siteWords(pre));
                t.append(top, meta);
                c.append(ic, t);
                return c;
            };
            const append = (to) => {
                for (let i = shown; i < to; i++) {
                    const x = items[i];
                    const d = dayOf(x.at);
                    if (d !== lastDay) { lastDay = d; list.append(h('div', 'ovh-hist-day', d)); }
                    list.append(rowOf(x, i - shown));
                }
                shown = Math.max(shown, to);
            };
            const draw = (still) => {
                const keep = still ? shown : 12;
                list.textContent = ''; lastDay = ''; shown = 0;
                if (!items.length) { list.append(h('p', 'ovh-hint', `Nothing in your history matches “${state.hfilter.trim().slice(0, 60)}”.`)); more.hidden = true; return; }
                append(Math.min(items.length, keep));
                more.hidden = shown >= items.length && ended;
            };
            const showMore = async () => {
                if (shown < items.length) { append(Math.min(items.length, shown + 12)); icons(); }
                else if (!ended && !fetching) {
                    fetching = true; more.classList.add('is-busy');
                    let got = [];
                    try { got = (await o.moreBack()) || []; } catch { got = []; }
                    fetching = false; more.classList.remove('is-busy');
                    const known = new Set(items.map((x) => x.url));
                    const fresh = got.filter((x) => x && safe(x.url) && !known.has(x.url));
                    if (!fresh.length || (got && got.end)) ended = true;
                    if (fresh.length) { (o.back = o.back || []).push(...fresh); items.push(...fresh); append(Math.min(items.length, shown + 12)); icons(); }
                }
                more.hidden = shown >= items.length && ended;
            };
            more.addEventListener('click', showMore);
            autoPress(more);
            // Editing: a bar at the foot of the list says how many are picked, picks them all, and forgets them.
            const bar = h('div', 'ovh-hbar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Your history');
            const count = h('span', 'ovh-hbar-n');
            const pickAll = h('button', 'ovh-hbar-b', 'Select all'); pickAll.type = 'button';
            const forget = h('button', 'ovh-hbar-b is-danger', 'Delete'); forget.type = 'button';
            const paintBar = () => {
                bar.hidden = !state.hedit;
                const n = state.hsel.size;
                count.textContent = n ? `${n} selected` : 'Tap the places to forget';
                const ids = items.filter((x) => x.id != null).map((x) => String(x.id));
                pickAll.textContent = ids.length && ids.every((k) => state.hsel.has(k)) ? 'Select none' : 'Select all';
                forget.disabled = !n;
            };
            pickAll.addEventListener('click', () => {
                const ids = items.filter((x) => x.id != null).map((x) => String(x.id));
                if (ids.every((k) => state.hsel.has(k))) ids.forEach((k) => state.hsel.delete(k)); else ids.forEach((k) => state.hsel.add(k));
                draw(true); paintBar();
            });
            forget.addEventListener('click', async () => {
                const ids = [...state.hsel];
                if (!ids.length || typeof o.forget !== 'function') return;
                forget.disabled = true; count.textContent = 'Forgetting…';
                list.querySelectorAll('.ovh-hrow.is-on').forEach((r) => r.classList.add('is-going'));
                let gone = [];
                try { gone = (await o.forget(ids)) || []; } catch { gone = []; }
                if (gone.length) { const g = new Set(gone.map(String)); o.back = (o.back || []).filter((x) => !g.has(String(x.id))); }
                state.hsel.clear();
                if (gone.length < ids.length) { count.textContent = 'Some did not delete. Try again.'; }
                setTimeout(() => paint(), gone.length ? 260 : 0);
            });
            bar.append(count, pickAll, forget);
            draw(false);
            paintBar();
            const head = sec('Where you were', 'history');
            const full = h('a', 'ovh-link', 'Full history'); full.href = 'https://openvibe.my/history'; head.append(full);
            wrap.append(head, list, more, bar);
            histDraw = () => { draw(true); paintBar(); icons(); };
            return wrap;
        }

        /** Jump back in: the last places, as cards you swipe; a stream that is live now says so. */
        function backRail() {
            const items = (o.back || []).filter((x) => x && safe(x.url)).slice(0, 8);
            if (!items.length) return null;
            const wrap = h('div');
            const head = sec('Jump back in');
            head.append(h('small', '', 'where you were last'));
            wrap.append(head);
            const rail = h('div', 'ovh-rail'); rail.setAttribute('role', 'list'); rail.setAttribute('aria-label', 'Jump back in');
            items.forEach((x, i) => {
                const live = x.tag === 'Live';
                const c = h('a', `ovh-card${live ? ' is-live' : ''}`); c.href = safe(x.url); c.setAttribute('role', 'listitem'); c.style.setProperty('--i', String(i));
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov'))); ic.append(siteIcon(x.site || 'ov', 44));
                const meta = h('small');
                if (live) meta.append(h('span', 'ovh-live', 'LIVE'));
                const pre = String(x.metaPre || '').replace(/^Live now(?: · )?/, '');
                const time = timeEl(x.at, { relative: true, site: x.site });
                const detail = h('span');
                if (time) joinMeta(detail, [pre, time]);
                else detail.textContent = pre || x.meta || '';
                meta.append(detail);
                c.append(ic, h('b', '', x.title), meta);
                rail.append(c);
            });
            const ends = () => rail.classList.toggle('is-end', rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4);
            rail.addEventListener('scroll', ends, { passive: true });
            requestAnimationFrame(ends);
            wrap.append(rail);
            const all = h('a', 'ovh-link', 'View full history'); all.href = 'https://openvibe.my/my#history';
            wrap.append(all);
            return wrap;
        }

        /** Most used: the pages you opened, by site, as one bar; its key is the apps themselves, each a way in. */
        function usage() {
            const rows = (o.usage || []).map((u) => ({ a: L.byId.get(u.id), n: u.count })).filter((r) => r.a && r.n > 0).sort((x, y) => y.n - x.n).slice(0, 5);
            if (rows.length < 2) return null;
            const wrap = h('div');
            const head = sec('Most used', 'star');
            // Your stats on Report (private by default; you choose what is public), as the section's link.
            const more = h('a', 'ovh-link', 'Your stats'); more.href = 'https://openvibe.report/me';
            head.append(more);
            wrap.append(head);
            const box = h('div', 'ovh-use');
            const bar = h('div', 'ovh-use-bar'); bar.setAttribute('role', 'img');
            bar.setAttribute('aria-label', rows.map((r) => `${r.a.title} ${r.n}`).join(', '));
            const keys = h('div', 'ovh-use-apps'); keys.setAttribute('role', 'list');
            const CHART = ['#3b82f6', '#a855f7', '#f59e0b', '#14b8a6', '#ec4899'];   // five that tell apart in dark and light
            rows.forEach((r, i) => {
                const c = CHART[i % CHART.length];
                const seg = h('span'); seg.style.setProperty('--n', String(r.n)); seg.style.setProperty('--c', c); seg.style.setProperty('--i', String(i)); bar.append(seg);
                const k = h('a', 'ovh-key'); k.href = safe(r.a.url) || '#'; k.style.setProperty('--c', c); k.setAttribute('role', 'listitem');
                k.setAttribute('aria-label', `${r.a.title}, opened ${num(r.n)} ${r.n === 1 ? 'time' : 'times'}`);
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(r.a.site || r.a.id))); ic.append(siteIcon(r.a.site, 44));
                k.append(ic, h('b', '', r.a.title), h('small', '', num(r.n)));
                k.addEventListener('click', () => { if (o.onOpen) o.onOpen(r.a); });
                keys.append(k);
            });
            box.append(bar, keys);
            wrap.append(box);
            return wrap;
        }

        function paintHome() {
            el.textContent = '';
            el.classList.toggle('is-edit', state.edit);
            // Edit keeps everything where it was: a long-press goes straight on to drag the app under the finger, so
            // nothing above the grid may come or go (the macOS run of #394 dropped onto the wrong place when the hint
            // pushed the grid down mid-drag). The cards above stay, quiet and inert; the hint goes under the grid.
            const calm = (x) => { x.classList.add('ovh-calm'); x.inert = state.edit; return x; };
            // The account's block wherever the bar has a person (a site with its own session may have no token for
            // the network's reads yet: sign out and the rest must still be there); else the short bar.
            const top = h('div', 'ovh-top');
            if (o.only === 'apps') { /* the first door's Apps: no name row */ }
            else if (o.youCard && typeof youCard === 'function' && ((o.user && !o.user.is_anon) || signedIn(o))) { top.append(calm(cardBox())); }
            else if (((o.user && !o.user.is_anon) || signedIn(o)) && !o.meInTop) top.append(calm(me()));
            if (top.childNodes.length) el.append(top);
            // 4.223.0 (the owner, 11-12: "at the top … the goosely Online bar. Under that is tabs … put the apps more front
            // facing … the first tab"; then "compact … waste of space"): one row of tabs, and on Apps the All and Edit
            // buttons at its end, so no head of its own. Edit stays pressable while the rest is quiet.
            let tab = known(o) ? state.tab : 'apps';
            if (!allowed().includes(tab)) tab = allowed()[0];
            const tools = tab === 'apps' ? homeTools() : tab === 'recent' && typeof o.forget === 'function' && (o.back || []).some((x) => x && x.id != null) ? historyTools()
                : tab === 'notifications' && o.token ? notesTools() : null;
            if (o.only === 'apps') {
                // The first door's Apps: the grid's own heading below (yours, kept in this browser and on your account when
                // you are signed in), with All and Edit at its end; no tab row.
            } else if (known(o)) {
                const row = h('div', 'ovh-tabrow');
                row.append(calm(youTabs()));
                // Settings, one tap from every part of You (the owner, 11-30: "we need to be able to access user settings
                // easily from this menu"; they were under the name bar's small arrow, and not on Alerts or History at all).
                const gear = (o.user && !o.user.is_anon) || signedIn(o) ? settingsBtn() : null;
                if (tools && gear) tools.append(gear);
                if (tools) row.append(tools);
                else if (gear) { const t = h('div', 'ovh-headtools'); t.append(gear); row.append(t); }
                el.append(row);
            }
            const later = () => { icons(); };
            if (tab === 'notifications') { el.append(notes()); return later(); }
            if (tab === 'recent') {
                // 4.379.0: Saved leads History (12-09 recheck: Saved was in no menu anyone saw). What you kept, beside where you were.
                if ((o.user && !o.user.is_anon) || signedIn(o)) el.append(savedRow());
                const u = usage(), b = history();
                if (u) el.append(u);
                if (b) el.append(b);
                if (!u && !b && o.historyError) {
                    // 4.292.0: the read failed (the owner, 11-17: "The history tab no longer loads"), so this is not an
                    // empty history: say so, and read it again on request.
                    const e = h('div', 'ovh-empty ovh-empty--err'); e.setAttribute('role', 'status'); e.append(svgIcon('history'));
                    const w = h('div'); w.append(h('b', '', "Couldn't load your history"), h('span', '', 'The network did not answer this time.'));
                    const again = h('button', 'ovh-retry', 'Try again'); again.type = 'button';
                    again.addEventListener('click', () => { again.disabled = true; again.textContent = 'Loading…'; Promise.resolve(typeof o.reloadHistory === 'function' ? o.reloadHistory() : false).then((ok) => { if (!ok) { again.disabled = false; again.textContent = 'Try again'; } }); });
                    w.append(again); e.append(w); el.append(e); return later();
                }
                if (!u && !b) { const e = h('div', 'ovh-empty'); e.append(svgIcon('history')); const w = h('div'); w.append(h('b', '', 'Nothing here yet'), h('span', '', 'The places you open and the apps you use most show up here.')); e.append(w); el.append(e); }
                return later();
            }
            if (!signedIn(o) || o.only === 'apps') {
                const head = sec(L.arranged ? (o.only === 'apps' ? 'Your apps' : 'Your home') : 'Popular on OpenVibe', 'home');
                if (tools) head.append(tools);
                el.append(head);
            }
            if (known(o)) { const own = ownApps(); if (own) el.append(calm(own)); }
            const grid = h('div', 'ovh-grid ovh-home'); grid.setAttribute('aria-label', 'Your home');
            L.home.forEach((id, i) => grid.append(homeTile(id, i)));
            handOver(L.home.map((id) => L.byId.get(id)).filter(Boolean).map((a) => a.site || a.id));
            el.append(grid);
            if (signedIn(o) && o.plans !== false && !state.edit) el.append(plansSlot(o));
            if (state.edit) state.open = null;
            else if (state.open) tray(grid, state.open, [...grid.children]);
            if (state.edit) {
                el.append(h('p', 'ovh-hint', 'Hold an app, then drag it (a quick swipe scrolls), or use the arrow keys. Hold it over another app to make a group (Shift and an arrow). − takes it off Home; All puts it back.'));
            }
            // Signed out there are no tabs: what you use most and where you were stay under the apps.
            if (!signedIn(o)) { const u = usage(); if (u) el.append(calm(u)); const b = backRail(); if (b) el.append(calm(b)); }
            icons();
        }

        /**
         * A folder opens where it stands (2026-12-26): its apps in a tray under its own row, in tiles like the rest, while the
         * apps after it move down. A second press, or another folder, closes it. Nobody leaves the view they arranged.
         */
        const homeGrid = () => el.querySelector('.ovh-home');
        function toggleTray(id) {
            const grid = homeGrid();
            if (!grid) return;
            const tiles = [...grid.children].filter((x) => !x.classList.contains('ovh-tray'));
            const was = new Map(tiles.map((x) => [x, x.offsetTop])), old = grid.querySelector('.ovh-tray');
            if (old) old.remove();
            tiles.forEach((x) => { if (x.classList.contains('is-open')) { x.classList.remove('is-open'); x.setAttribute('aria-expanded', 'false'); } });
            state.open = state.open === id ? null : id;
            const box = state.open ? tray(grid, state.open, tiles) : null;
            if (document.documentElement.getAttribute('data-ov-motion') === 'off' || typeof grid.animate !== 'function') return;
            const how = { duration: 320, easing: 'cubic-bezier(.2, 1, .3, 1)' };
            tiles.forEach((x) => { const by = was.get(x) - x.offsetTop; if (by) x.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], how); });
            if (box) box.animate([{ opacity: 0, clipPath: 'inset(0 0 100% 0 round 18px)' }, { opacity: 1, clipPath: 'inset(0 0 0 0 round 18px)' }], how);
        }
        function tray(grid, id, tiles) {
            const f = L.folders.find((x) => x.id === id), t = tiles.find((x) => x.getAttribute('data-id') === `folder:${id}`);
            if (!f || !t) { state.open = null; return null; }
            t.classList.add('is-open'); t.setAttribute('aria-expanded', 'true');
            const top = t.offsetTop, last = tiles.filter((x) => x.offsetTop === top).pop() || t;
            const box = h('div', 'ovh-tray'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', f.name);
            box.style.setProperty('--at', `${Math.round(t.offsetLeft + t.offsetWidth / 2)}px`);
            const inner = h('div', 'ovh-grid ovh-tray-grid');
            const apps = f.apps.map((x) => L.byId.get(x) || (o.tools || []).find((y) => y.id === x)).filter(Boolean);
            apps.slice(0, 24).forEach((a) => inner.append(appTile(o, a)));
            box.append(inner);
            const foot = h('div', 'ovh-tray-foot');
            if (f.mine) {
                const edit = h('button', 'ovh-link', 'Rename or change'); edit.type = 'button';
                edit.addEventListener('click', () => { state.open = null; state.view = 'folder'; state.folder = f.id; paint(); });
                foot.append(edit);
            }
            if (f.more) { const m = h('a', 'ovh-link', f.more.label); m.href = f.more.href; foot.append(m); }
            if (foot.childNodes.length) box.append(foot);
            last.after(box);
            icons();
            return box;
        }

        function homeTile(id, i) {
            let t;
            if (id.startsWith('folder:')) {
                const f = L.folders.find((x) => `folder:${x.id}` === id);
                t = folderTile(o, f, L.byId, state.edit ? 'button' : 'a');
                // In Edit too: a tap opens the group, where your own are named and their apps taken out.
                t.addEventListener('click', (e) => { e.preventDefault(); if (Date.now() < state.suppress) return; if (state.edit) { state.view = 'folder'; state.folder = f.id; paint(); return; } toggleTray(f.id); });
                if (!state.edit) t.setAttribute('aria-expanded', 'false');
            } else {
                const a = L.byId.get(id);
                t = appTile(o, a, { tag: state.edit ? 'button' : 'a' });
            }
            const name = t.querySelector('.ovh-name').textContent;
            if (state.edit) {
                t.setAttribute('aria-label', `${name}, ${i + 1} of ${L.home.length}. Arrow keys move it; Shift and an arrow groups it with the one beside it; Delete takes it off Home.`);
                const rm = h('button', 'ovh-badge', '−'); rm.type = 'button'; rm.setAttribute('aria-label', `Take ${name} off Home`);
                rm.addEventListener('click', (e) => { e.stopPropagation(); L.home.splice(L.home.indexOf(id), 1); save(); paint(); });
                rm.addEventListener('pointerdown', (e) => e.stopPropagation());
                t.append(rm);
                t.addEventListener('keydown', (e) => keyMove(e, id));
            }
            press(t, id);
            return t;
        }

        function keyMove(e, id) {
            const i = L.home.indexOf(id); let j = i;
            const cols = Math.max(1, getComputedStyle(el.querySelector('.ovh-grid:not(.ovh-recent)')).gridTemplateColumns.split(' ').length);
            if (e.key === 'ArrowLeft') j = i - 1; else if (e.key === 'ArrowRight') j = i + 1;
            else if (e.key === 'ArrowUp') j = i - cols; else if (e.key === 'ArrowDown') j = i + cols;
            else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); L.home.splice(i, 1); save(); paint(); const n = el.querySelector('.ovh-grid:not(.ovh-recent) .ovh-app'); if (n) n.focus(); return; }
            else return;
            e.preventDefault(); e.stopPropagation();
            j = Math.max(0, Math.min(L.home.length - 1, j));
            if (j === i) return;
            // Shift and an arrow: the keys' way to drop an app on the one beside it (the drag's "New group").
            if (e.shiftKey) { grouped(groupInto(L, id, L.home[j], Date.now()), id); return; }
            L.home.splice(i, 1); L.home.splice(j, 0, id); save(); paint();
            const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.focus();
        }

        // Long-press starts Edit (and keeps hold of the app, so a finger can drag at once); in Edit a press drags.
        function press(t, id) {
            t.addEventListener('contextmenu', (e) => { if (state.edit || state.drag) e.preventDefault(); });
            t.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
                // 4.225.0, a phone (the owner: a long press then a move lost the icon): entering Edit repaints the grid, so
                // the tile under the finger leaves the page and the grid's own touchmove guard no longer hears this touch;
                // the browser scrolled the menu and cancelled the press. The guard rides on the pressed tile itself, which
                // keeps getting the touch's events after it is replaced, until the finger lifts.
                // 4.236.0 (the owner, 11-13: "in edit mode … trying to scroll up on mobile … you can't"): in Edit a touch
                // only holds the page once it has taken an app (a hold of ARM_MS, or a sideways move); a quick swipe up or
                // down scrolls the menu as anywhere else.
                let armed = false, armTimer = 0;
                if (e.pointerType === 'touch') {
                    const hold = (ev) => { if ((armed || state.drag) && ev.cancelable) ev.preventDefault(); };
                    const done = () => { t.removeEventListener('touchmove', hold); t.removeEventListener('touchend', done); t.removeEventListener('touchcancel', done); };
                    t.addEventListener('touchmove', hold, { passive: false });
                    t.addEventListener('touchend', done);
                    t.addEventListener('touchcancel', done);
                }
                let timer = 0;
                const cancel = () => { clearTimeout(timer); clearTimeout(armTimer); window.removeEventListener('pointermove', early); window.removeEventListener('pointerup', cancel); window.removeEventListener('pointercancel', cancel); };
                const early = (m) => {
                    if (m.pointerId !== start.id) return;
                    const dx = m.clientX - start.x, dy = m.clientY - start.y;
                    if (Math.hypot(dx, dy) <= 8) return;
                    // A touch not yet holding an app that moves mostly up or down is a scroll: let it go.
                    if (e.pointerType === 'touch' && state.edit && !armed && Math.abs(dy) > Math.abs(dx)) { cancel(); return; }
                    cancel(); if (state.edit) beginDrag(id, m);
                };
                if (e.pointerType === 'touch' && state.edit) {
                    armTimer = setTimeout(() => {
                        armed = true;
                        try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ }
                        const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.classList.add('is-armed');
                        window.addEventListener('pointerup', () => { const k = el.querySelector('.is-armed'); if (k) k.classList.remove('is-armed'); }, { once: true });
                    }, ARM_MS);
                }
                window.addEventListener('pointermove', early);
                window.addEventListener('pointerup', cancel);
                window.addEventListener('pointercancel', cancel);
                if (!state.edit) {
                    timer = setTimeout(() => {
                        cancel();
                        state.suppress = Date.now() + 700;
                        try { if (navigator.vibrate) navigator.vibrate(12); } catch { /* */ }
                        setEdit(true);
                        // The finger is still down: the next move drags this app.
                        const follow = (m) => { if (m.pointerId === start.id && Math.hypot(m.clientX - start.x, m.clientY - start.y) > 6) { window.removeEventListener('pointermove', follow); beginDrag(id, m); } };
                        window.addEventListener('pointermove', follow);
                        window.addEventListener('pointerup', () => window.removeEventListener('pointermove', follow), { once: true });
                    }, LONG_MS);
                }
            });
            // A long-press must not also open the app.
            t.addEventListener('click', (e) => { if (Date.now() < state.suppress && !(e.target.closest && e.target.closest('.ovh-badge'))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
        }

        // While editing, a finger on the grid never scrolls the page (11-09, the owner: holding an icon "scrolled up and
        // down… even though I'm in edit mode").
        if (!el.__ovhTouch) { el.__ovhTouch = true; el.addEventListener('touchmove', (e) => { if (state.drag && e.target.closest && e.target.closest('.ovh-grid:not(.ovh-recent)') && e.cancelable) e.preventDefault(); }, { passive: false }); }
        function beginDrag(id, e) {
            if (state.drag) return;
            const ghost = h('div', 'ovh-ghost');
            const src = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"] .ovh-ic`);
            if (src) { const c = src.cloneNode(true); c.style.animation = 'none'; ghost.append(c); }
            document.body.append(ghost);
            state.drag = { id, ghost };
            // 12-22 (review of plan 214): only the finger (or button) that took the app moves and drops it; another
            // finger's moves and lifts are not this drag's. Home as it was before the drag comes back, unsaved, when the
            // drag is cancelled or the app is let go off the grid.
            const pid = e.pointerId, L0 = L, was = L.home.slice();
            const at = (m) => { ghost.style.left = `${m.clientX}px`; ghost.style.top = `${m.clientY}px`; };
            at(e);
            const lift = () => { const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.classList.add('is-lifted'); };
            lift();
            // Near the top or bottom of the menu's list, the list scrolls under the finger (one page of apps can be longer
            // than the screen); nothing else scrolls while an app is held.
            const scroller = (() => { let n = el.parentElement; while (n && n !== document.body) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight) return n; n = n.parentElement; } return null; })();
            // Which place a point is over, by the grid's slots (offsetLeft/offsetTop: where each place IS, not where a
            // sliding app is drawn this frame; the old hit test read the slide in progress, so an app passing under the
            // finger took the drop and it landed one place off). `band`: well inside it (the middle 70% by 80%), so the grid
            // never flickers between two places; `core`: its middle, where a held app offers to group.
            const slotAt = (x, y) => {
                const grid = el.querySelector('.ovh-grid:not(.ovh-recent)');
                if (!grid) return null;
                const gr = grid.getBoundingClientRect();
                const kids = [...grid.children];
                const to = kids.findIndex((n) => { const nx = gr.left + n.offsetLeft, ny = gr.top + n.offsetTop; return x >= nx && x < nx + n.offsetWidth && y >= ny && y < ny + n.offsetHeight; });
                if (to < 0 || to >= L.home.length) return null;
                const sn = kids[to], dx = Math.abs(x - (gr.left + sn.offsetLeft + sn.offsetWidth / 2)), dy = Math.abs(y - (gr.top + sn.offsetTop + sn.offsetHeight / 2));
                return { to, tid: sn.getAttribute('data-id'), grid, band: dx <= sn.offsetWidth * 0.35 && dy <= sn.offsetHeight * 0.4, core: dx <= sn.offsetWidth * 0.28 && dy <= sn.offsetHeight * 0.3 };
            };
            const canGroup = (tid) => !!tid && tid !== id && !id.startsWith('folder:') && (!tid.startsWith('folder:') || !!(L.folders.find((f) => `folder:${f.id}` === tid) || {}).mine);
            // The preview: the app it would group with is ringed and grows, and the held icon says what a drop does.
            const preview = (tid) => {
                el.querySelectorAll('.ovh-app.is-merge').forEach((n) => n.classList.remove('is-merge'));
                state.drag.merge = tid || null;
                ghost.removeAttribute('data-merge');
                if (!tid) return;
                const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(tid)}"]`); if (n) n.classList.add('is-merge');
                const f = tid.startsWith('folder:') && L.folders.find((x) => `folder:${x.id}` === tid);
                ghost.setAttribute('data-merge', f ? `Add to ${f.name}` : 'New group');
            };
            const shift = (to) => {
                const from = L.home.indexOf(id), grid = el.querySelector('.ovh-grid:not(.ovh-recent)');
                if (!grid || to === from) return;
                const before = new Map([...grid.children].map((n) => [n.getAttribute('data-id'), n.getBoundingClientRect()]));
                L.home.splice(from, 1); L.home.splice(to, 0, id);
                grid.textContent = ''; L.home.forEach((x, i) => grid.append(homeTile(x, i)));
                icons(); lift();
                // Each app slides from where it was to where it now is (FLIP), so the grid moves like a phone's.
                [...grid.children].forEach((n) => {
                    const b = before.get(n.getAttribute('data-id')); if (!b) return;
                    const a = n.getBoundingClientRect(); const dx = b.left - a.left, dy = b.top - a.top;
                    if (!dx && !dy) return;
                    n.style.transition = 'none'; n.style.transform = `translate(${dx}px, ${dy}px)`;
                    requestAnimationFrame(() => { n.style.transition = 'transform .26s cubic-bezier(.2, .9, .3, 1)'; n.style.transform = ''; });
                });
            };
            let last = e, timer = 0, pending = '';
            const settle = () => { clearTimeout(timer); timer = 0; pending = ''; };
            const move = (m) => {
                if (pid != null && m.pointerId !== pid) return;
                if (m.cancelable) m.preventDefault();
                if (scroller) { const r = scroller.getBoundingClientRect(); if (m.clientY < r.top + 56) scroller.scrollTop -= 12; else if (m.clientY > r.bottom - 56) scroller.scrollTop += 12; }
                at(m); last = m;
                const sl = slotAt(m.clientX, m.clientY);
                const tid = sl && sl.tid;
                // Held over the middle of an app (or one of your groups): after a moment, the preview; nothing moves.
                if (sl && sl.core && canGroup(tid)) {
                    if (state.drag.merge === tid || pending === `m:${tid}`) return;
                    settle(); preview(null); pending = `m:${tid}`;
                    timer = setTimeout(() => { pending = ''; if (state.drag) preview(tid); }, MERGE_MS);
                    return;
                }
                if (state.drag.merge || pending.startsWith('m:')) { settle(); preview(null); }
                if (!sl || !sl.band || sl.to === L.home.indexOf(id)) { if (pending) settle(); return; }
                // Beside an app that can group, the grid waits a moment before it makes room (else the app slides away
                // from under a finger on its way to its middle); beside anything else it moves at once.
                if (!canGroup(tid)) { settle(); shift(sl.to); return; }
                if (pending === `s:${sl.to}`) return;
                settle(); pending = `s:${sl.to}`;
                timer = setTimeout(() => {
                    pending = '';
                    const now = state.drag && slotAt(last.clientX, last.clientY);
                    if (now && now.to === sl.to && now.band && !now.core) shift(now.to);
                }, SHIFT_MS);
            };
            const onGrid = (x, y) => { const g = el.querySelector('.ovh-grid:not(.ovh-recent)'); if (!g) return false; const r = g.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
            const end = (u) => {
                if (pid != null && u && u.pointerId !== pid) return;
                window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
                settle();
                const merge = state.drag.merge;
                ghost.remove(); state.drag = null; state.suppress = Date.now() + 300;
                const remote = state.remote; state.remote = null;
                const drop = u && u.type === 'pointerup' && onGrid(u.clientX, u.clientY);
                if (!drop) {
                    // Cancelled, or let go off the grid: nothing changes and nothing is saved (an answer from Network that
                    // came while it was held is taken now).
                    if (L === L0) L.home.splice(0, L.home.length, ...was);   // (a new catalogue's layout came from the saved one)
                    if (remote) return adopt(remote);
                    return paint();
                }
                if (merge) { const sl = slotAt(u.clientX, u.clientY); if (sl && sl.tid === merge && sl.core) return grouped(groupInto(L, id, merge, Date.now()), id); }
                // A drop lands where it is dropped, even if the grid had not made room yet.
                const sl = slotAt(u.clientX, u.clientY);
                if (sl && sl.band) { const from = L.home.indexOf(id); L.home.splice(from, 1); L.home.splice(sl.to, 0, id); }
                // Dropped where it was: nothing changed here, so Network's copy that answered while it was held comes in
                // (saving now would send the older copy over it).
                if (remote && L === L0 && L.home.length === was.length && L.home.every((x, i) => x === was[i])) return adopt(remote);
                save(); paint();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', end);
            window.addEventListener('pointercancel', end);
        }

        function homeTools() {
            const edit = h('button', state.edit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.edit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.edit ? 'Done arranging Home' : 'Edit Home');
            edit.setAttribute('data-ov-tip', state.edit ? 'Done' : 'Edit Home: move apps, remove them, add folders');
            edit.setAttribute('aria-pressed', state.edit ? 'true' : 'false');
            edit.addEventListener('click', () => setEdit(!state.edit));
            // All apps sits beside Edit, small, with its count (the owner, 2026-11-10: "all apps should just be in a
            // button in the corner so it's more compact").
            const total = L.byId.size;
            const all = h('button', 'ovh-allbtn'); all.type = 'button';
            all.append(svgIcon('grid'), h('span', '', 'All apps'), h('b', '', String(total)));
            all.setAttribute('aria-label', `All apps (${total})`); all.setAttribute('data-ov-tip', `All apps (${total})`);
            all.addEventListener('click', () => { state.view = 'drawer'; paint(); });
            const tools = h('div', 'ovh-headtools'); tools.append(all, edit);
            return tools;
        }
        /** After a grouping (a drop or Shift and an arrow): a new group opens with its name ready to type; joining one says so. */
        function grouped(r, id) {
            if (!r) { save(); paint(); libToast('Only apps go in your own groups'); return; }
            save();
            if (r.made) { state.view = 'folder'; state.folder = r.id; state.naming = true; paint(); return; }
            const f = L.folders.find((x) => x.id === r.id), a = L.byId.get(id);
            paint();
            const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(`folder:${r.id}`)}"]`); if (n) n.focus();
            libToast(`${a ? a.title : 'It'} is in ${f ? f.name : 'the group'}`);
        }
        function setEdit(on) { state.edit = on; paint(); const b = el.querySelector('.ovh-edit:not(.ovh-set)'); if (b && !on) b.focus(); }
        /** The gear: Settings inside the menu (paintSettings), the same button as Edit beside it. */
        function settingsBtn() {
            const b = h('button', 'ovh-edit ovh-set'); b.type = 'button';
            b.append(svgIcon('gear'));
            b.setAttribute('aria-label', 'Settings'); b.setAttribute('data-ov-tip', 'Settings');
            b.addEventListener('click', () => { state.view = 'settings'; paint(); const f = el.querySelector('.ovh-setlist .ovh-acct-i'); if (f) f.focus({ preventScroll: true }); });
            return b;
        }
        /**
         * Settings (4.359.0): the account's own pages on openvibe.network/my, each a row, and this site's settings first
         * when the site gives them (o.siteSettings { url, label }). Back returns to the part of You you were on.
         */
        function paintSettings() {
            el.textContent = '';
            const head = backHead('Settings', { hint: 'Your OpenVibe account, on every site' });
            const back = head.querySelector('.ovh-back');
            if (back) { back.setAttribute('aria-label', 'Back'); back.setAttribute('data-ov-tip', 'Back'); }
            el.append(head);
            const list = h('div', 'ovh-setlist'); list.setAttribute('role', 'list');
            const row = (glyph, label, url, note) => {
                if (!safe(url)) return;
                const a = h('a', 'ovh-acct-i'); a.href = url; a.setAttribute('role', 'listitem');
                const words = h('span', 'ovh-set-t'); words.append(h('b', '', label));
                if (note) words.append(h('small', '', note));
                a.append(svgIcon(glyph), words);
                list.append(a);
            };
            const site = o.siteSettings && safe(o.siteSettings.url) ? o.siteSettings : null;
            if (site) row('gear', String(site.label || "This site's settings").slice(0, 60), site.url, 'Chat, sounds and what this site shows you');
            const my = (part) => `https://openvibe.network/my#${part}`;
            row('user', 'Profile and picture', my('profile'), 'Your name, picture and bio');
            row('look', 'Theme', my('themes'), 'Colours and seasonal looks');
            row('bell', 'Notifications', my('notifications'), 'What reaches you, and where');
            row('history', 'History', my('history'), 'Where you were, and what is kept');
            row('shield', 'Sign-in and security', my('security'), 'Password, sessions and sign-in');
            row('people', 'Accounts', my('accounts'), 'Add or switch accounts');
            row('share', 'Linked accounts', my('linked'), 'Twitch, YouTube, Kick and more');
            row('page', 'Your data', my('data'), 'Download it or delete your account');
            el.append(list);
            icons();
        }
        /** History's Edit (4.284.0): the same pencil as Home's; while on, the places are picked instead of opened. */
        function historyTools() {
            const edit = h('button', state.hedit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.hedit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.hedit ? 'Done editing your history' : 'Edit your history');
            edit.setAttribute('data-ov-tip', state.hedit ? 'Done' : 'Edit: pick places to forget');
            edit.setAttribute('aria-pressed', state.hedit ? 'true' : 'false');
            edit.addEventListener('click', () => { state.hedit = !state.hedit; state.hsel.clear(); paint(); const b = el.querySelector('.ovh-edit'); if (b) b.focus(); });
            const tools = h('div', 'ovh-headtools'); tools.append(edit);
            return tools;
        }
        let histDraw = null;
        /** Alerts' Edit (4.284.0): the same pencil; the inbox hears it on its box (ov-notes-edit) and picks instead of opening. */
        function notesTools() {
            const edit = h('button', state.nedit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.nedit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.nedit ? 'Done editing your notifications' : 'Edit your notifications');
            edit.setAttribute('data-ov-tip', state.nedit ? 'Done' : 'Edit: pick notices to mark read or delete');
            edit.setAttribute('aria-pressed', state.nedit ? 'true' : 'false');
            edit.addEventListener('click', () => {
                state.nedit = !state.nedit;
                if (notesBox) notesBox.dispatchEvent(new CustomEvent('ov-notes-edit', { detail: { on: state.nedit } }));
                edit.classList.toggle('is-done', state.nedit);
                edit.textContent = ''; edit.append(svgIcon(state.nedit ? 'check' : 'pencil'));
                edit.setAttribute('aria-pressed', state.nedit ? 'true' : 'false');
                edit.setAttribute('aria-label', state.nedit ? 'Done editing your notifications' : 'Edit your notifications');
            });
            const tools = h('div', 'ovh-headtools'); tools.append(edit);
            return tools;
        }

        function paintFolder() {
            const f = L.folders.find((x) => x.id === state.folder);
            if (!f) { state.view = 'home'; return paintHome(); }
            el.textContent = '';
            const head = backHead(f.name);
            el.append(head);
            // Your own group: its name is yours to type, and each app can be taken out (back onto Home, after the group).
            if (f.mine) {
                const inp = h('input', 'ovh-filter ovh-gname'); inp.type = 'text'; inp.value = f.name; inp.maxLength = 60;
                inp.setAttribute('aria-label', 'Group name'); inp.setAttribute('enterkeyhint', 'done'); inp.autocomplete = 'off';
                // By id, not this f: the menu may hand over a new catalogue (and a new layout) while the name is typed.
                const mine = () => L.folders.find((x) => x.id === f.id);
                const keep = () => { const g = mine(), v = inp.value.trim().slice(0, 60); if (!g || !v || v === g.name) return; g.name = v; head.querySelector('.ovh-head-t b').textContent = v; grid.setAttribute('aria-label', v); save(); };
                inp.addEventListener('input', keep);
                inp.addEventListener('change', () => { keep(); const g = mine(); if (g) inp.value = g.name; });
                inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
                el.append(inp);
            }
            const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', f.name);
            const ranked = f.apps.map((id) => L.byId.get(id) || (o.tools || []).find((t) => t.id === id)).filter(Boolean);
            const shown = f.id === 'tools' ? ranked.slice(0, 24) : ranked;
            shown.forEach((a) => {
                const t = appTile(o, a);
                if (f.mine) {
                    const out = h('button', 'ovh-badge', '−'); out.type = 'button';
                    out.setAttribute('aria-label', `Take ${a.title} out of the group`);
                    out.addEventListener('click', (e) => {
                        e.preventDefault(); e.stopPropagation();
                        // A full Home takes nothing more: the app stays in the group rather than push another off the end.
                        if (!takeOut(L, f.id, a.id)) { libToast(`Home is full (${HOME_MAX}): take something off first`); return; }
                        save();
                        if (!L.folders.some((x) => x.id === f.id)) { state.view = 'home'; state.folder = null; }
                        paint(); libToast(`${a.title} is back on Home`);
                    });
                    t.append(out);
                }
                grid.append(t);
            });
            el.append(grid);
            if (state.naming && f.mine) { state.naming = false; const n = el.querySelector('.ovh-gname'); if (n) { n.focus({ preventScroll: true }); n.select(); } }
            if (f.more) { const m = h('a', 'ovh-all', f.more.label); m.append(svgIcon('go')); m.href = f.more.href; el.append(m); }
            icons();
        }

        /**
         * All apps: every app in one grid from A to Z, drawn like Home (2026-12-26, the owner: "both the grouped and a to z
         * suck and are confusing … all apps should just be like a-z apps simpler and only accessible from that button").
         * Typing in the pill finds one. A long press puts an app on Home and says so; while Home is being arranged, + does.
         */
        function everyApp(q) {
            return [...L.byId.values()].filter((a) => !q || a.title.toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
        }
        /** An app in the library: opens on a tap; a long press puts it on Home; in Edit, + does. */
        function libTile(a, { small = false } = {}) {
            const t = appTile(o, a, { small });
            const onHome = L.home.includes(a.id);
            if (state.edit && !onHome && homeCount(L) < HOME_MAX) {
                const add = h('button', 'ovh-badge is-add', '+'); add.type = 'button';
                add.setAttribute('aria-label', `Put ${a.title} on Home`);
                add.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); L.home.push(a.id); save(); add.remove(); libToast(`${a.title} is on Home`); });
                t.append(add);
            } else if (!state.edit) {
                let timer = 0, x0 = 0, y0 = 0;
                const cancel = () => { clearTimeout(timer); timer = 0; };
                t.addEventListener('pointerdown', (e) => {
                    if (e.button > 0) return;
                    x0 = e.clientX; y0 = e.clientY; cancel();
                    timer = setTimeout(() => {
                        timer = 0;
                        t.__ovhHeld = Date.now() + 700;   // this tile's own: Home's taps are not held
                        if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* not every phone */ }
                        if (L.home.includes(a.id)) { libToast(`${a.title} is already on Home`); return; }
                        if (homeCount(L) >= HOME_MAX) { libToast(`Home is full (${HOME_MAX}): take something off first`); return; }
                        L.home.push(a.id); save(); t.classList.add('is-added'); libToast(`${a.title} is on Home`);
                    }, LONG_MS);
                });
                t.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
                t.addEventListener('pointerup', cancel); t.addEventListener('pointercancel', cancel); t.addEventListener('pointerleave', cancel);
                t.addEventListener('contextmenu', (e) => e.preventDefault());
                t.addEventListener('click', (e) => { if (Date.now() < (t.__ovhHeld || 0)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
            }
            return t;
        }
        let toastTimer = 0;
        function libToast(text) {
            let t = el.querySelector('.ovh-toast');
            if (!t) { t = h('div', 'ovh-toast'); t.setAttribute('role', 'status'); el.append(t); }
            t.textContent = text;
            t.classList.remove('is-on'); void t.offsetWidth; t.classList.add('is-on');
            clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 1800);
        }
        function paintDrawer() {
            el.textContent = '';
            // 4.229.0 (the owner, 11-12: "confusing"): one search. The menu's own pill reads "Find among 64 apps" and
            // filters this list as you type (OpenVibeHome's filter()); the head is the place's name and its count.
            const head = backHead('All apps', { count: L.byId.size });
            el.append(head);
            let field = null;
            if (typeof o.onView !== 'function') {   // a host without the menu's pill keeps the box of its own
                field = h('input', 'ovh-filter'); field.type = 'search'; field.placeholder = `Find among ${L.byId.size} apps`; field.setAttribute('aria-label', 'Find an app'); field.value = state.filter;
                head.append(field);
            }
            if (state.edit) el.append(h('p', 'ovh-hint', 'Arranging Home: + puts an app on it. Tap Done on Home when you are finished.'));
            const body = h('div', 'ovh-lib');
            el.append(body);
            const draw = () => {
                body.textContent = '';
                const q = state.filter.trim().toLowerCase();
                const all = everyApp(q);
                if (!all.length) { body.append(h('p', 'ovh-note', 'No app has that name.')); return; }
                const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', q ? `Apps named like ${q}` : 'Every app, A to Z');
                all.forEach((a) => grid.append(libTile(a)));
                body.append(grid);
                if (!state.edit) body.append(h('p', 'ovh-hint', 'Hold an app to put it on Home.'));
                icons();
            };
            if (field) field.addEventListener('input', () => { state.filter = field.value; draw(); });
            drawerDraw = draw;
            draw();
        }
        let drawerDraw = null;

        function backHead(title, { count = null, hint = '' } = {}) {
            const head = h('div', 'ovh-head');
            const back = h('button', 'ovh-back'); back.type = 'button'; back.append(svgIcon('back'));
            back.setAttribute('aria-label', 'Back to your home'); back.setAttribute('data-ov-tip', 'Back to your home');
            back.addEventListener('click', () => { state.view = 'home'; state.folder = null; state.filter = ''; paint(); const b = el.querySelector('.ovh-allbtn'); if (b) b.focus(); });
            const name = h('div', 'ovh-head-t');
            const b = h('b', '', title);
            if (count != null) b.append(h('span', 'ovh-head-n', String(count)));
            name.append(b);
            if (hint) name.append(h('small', '', hint));
            head.append(back, name);
            return head;
        }
        function sec(text, glyph, count) {
            const s = h('div', 'ovh-sec');
            if (glyph) { const i = h('i', 'ovh-sec-ic'); i.append(svgIcon(glyph)); s.append(i); }
            s.append(h('span', '', text));
            if (count != null) s.append(h('b', 'ovh-sec-n', String(count)));
            s.append(h('i', 'ovh-sec-sp'));
            return s;
        }

        function paint() {
            // The menu hears which view shows, so its pill can search inside it (All apps) or go back to searching OpenVibe.
            if (typeof o.onView === 'function') { try { o.onView(state.view, { apps: L.byId.size, tab: known(o) ? state.tab : 'apps' }); } catch { /* the menu's own */ } }
            if (state.view === 'folder') return paintFolder(); if (state.view === 'drawer') return paintDrawer();
            if (state.view === 'settings') return paintSettings();
            return paintHome();
        }
        paint();
        // Network's copy wins when it answers and differs (its home or your groups: a rename keeps the order), unless a
        // change made here is newer (remoteNewer). It is kept whole, with ids this menu does not show. While an app is
        // held it waits for the drop: a drop that changes Home is newer still, a cancelled one takes it.
        const asked = edits;
        pullRemote(o).then((r) => {
            const next = remoteNewer(o, r, asked);
            if (!next) return;
            if (state.drag) { state.remote = next; return; }
            adopt(next);
        });
        function adopt(next) {
            writeLocal(next);
            L = layoutOf(o);
            if (el.isConnected) paint();
        }
        return {
            repaint: paint,
            /** 4.229.0: which view shows ('home', 'drawer' for All apps, 'folder'), and the pill's words for All apps. */
            get view() { return state.view; },
            apps: () => L.byId.size,
            filter(q) {
                state.filter = String(q || '');
                if (state.view === 'drawer' && drawerDraw) drawerDraw();
            },
            /** 4.284.0: the menu's box, on History, filters the places you were. */
            filterRecent(q) { state.hfilter = String(q || '').slice(0, 80); if (histDraw) histDraw(); },
            get tab() { return state.tab; },
            /** Show 'drawer' (All apps) or 'home' from outside: a menu address (you/apps) opens All apps. */
            show(view) { if (view !== 'drawer' && view !== 'home') return; state.view = view; state.folder = null; state.open = null; state.filter = ''; paint(); },
            /** The menu learned more (history, the catalogue): redraw with it, unless the person is arranging. */
            update(next) { o = next; L = layoutOf(o); if (!state.drag && !state.edit && state.view === 'home') paint(); },
        };
    }

    // ── Your Actor, on top of You ──────────────────────────────────────────────────────────────────────────────
    /** The glyph for what an agent is doing now (the owner, 11-12: "put an icon depending on the agent status … custom for
     *  the agent"): its step's words first, then its state. A site or Actor may name one (`a.now.glyph`) from the registry. */
    function doingGlyph(a, st) {
        const named = a && a.now && a.now.glyph; if (named && ICON[named]) return named;
        const t = String((a && a.now && a.now.current_step) || '').toLowerCase();
        if (st === 'waiting') return 'chat';
        if (st === 'paused') return 'clock';
        if (/read|review|look|watch/.test(t)) return 'book';
        if (/search|find|hunt|scan|brows/.test(t)) return 'compass';
        if (/writ|draft|post|reply|edit/.test(t)) return 'pencil';
        if (/code|build|fix|deploy|test/.test(t)) return 'code';
        if (/stream|live|clip|video/.test(t)) return 'live';
        if (/buy|deal|shop|price|sell/.test(t)) return 'store';
        if (/game|play/.test(t)) return 'game';
        if (/think|plan|idea/.test(t)) return 'spark';
        return st === 'working' ? 'spark' : 'clock';
    }
    async function actor(box, o) {
        // Actor's own site, for the card's links (11-28: this line went missing in 4.242.0, so the card threw "base is not
        // defined" before it drew: the invitation never showed and a tap on your Actor did nothing; Live's RUM).
        const base = String(o.actorBase || ACTOR).replace(/\/+$/, '');
        // 4.242.0: through the Frame unless the page names Actor itself (every site's connect-src allows openvibe.network
        // and most refuse openvibe.actor, so a direct read failed there and the card said "Set it up" to people who had one).
        const url = o.actorBase ? `${String(o.actorBase).replace(/\/+$/, '')}/api/v1/me/actor` : o.frameBase ? `${String(o.frameBase).replace(/\/+$/, '')}/actor` : `${String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '')}/api/frame/actor`;
        let a = null;
        try {
            const r = await ovFetch(url, { credentials: 'omit', headers: { Accept: 'application/json', Authorization: `Bearer ${o.token}` } });
            if (r.ok) a = await r.json();
        } catch { a = null; }
        if (!box.isConnected) return;
        box.textContent = '';
        if (a && a.id && a.enabled !== false) {
            const asks = Array.isArray(a.asks) ? a.asks : [];
            const st = asks.length ? 'waiting' : ['working', 'resting', 'paused'].includes(a.status) ? a.status : 'resting';
            const label = { working: 'Working', resting: 'Resting', paused: 'Paused', waiting: 'Waiting for you' }[st];
            const b = h('button', 'ovh-actor'); b.type = 'button';
            const face = h('span', 'ovh-face');
            const pic = a.avatar && /^https:\/\//.test(String(a.avatar.url || '')) ? a.avatar.url : '';
            if (pic) faceImg(face, pic, a.name || 'A'); else face.textContent = String(a.name || 'A').trim().charAt(0).toUpperCase() || 'A';
            // What it is doing, as a glyph on its face (its whole face when it has no picture).
            const doing = h('span', `ovh-doing is-${st}`); doing.append(svgIcon(doingGlyph(a, st))); doing.setAttribute('aria-hidden', 'true');
            if (!pic) { face.textContent = ''; face.classList.add('is-glyph'); }
            face.append(doing);
            const txt = h('span', 'ovh-actor-txt');
            const name = h('b', '', 'Actor');
            const chip = h('span', `ovh-chip is-${st}`); chip.append(h('span', 'ovh-dot'), document.createTextNode(label));
            name.append(chip);
            const now = a.now || {};
            txt.append(name, h('small', '', (a.name && !asks.length ? `${a.name} · ` : '') + (asks.length ? `It asks you: ${asks[0].text || ''}` : now.current_step ? String(now.current_step) : st === 'paused' ? 'Paused until you resume it' : 'Resting until its next goal is due')));
            const go = h('span', asks.length ? 'ovh-go is-answer' : 'ovh-go is-ic'); go.append(svgIcon(asks.length ? 'chat' : 'arrow'));
            if (asks.length) go.append(h('span', '', 'Answer'));
            b.setAttribute('aria-label', `${a.name || 'Your Actor'}, ${label}: ${asks.length ? 'answer it' : 'open it'}`);
            b.append(face, txt, go);
            b.addEventListener('click', () => {
                if (root.OpenVibeNavbar && typeof root.OpenVibeNavbar.openDock === 'function') { if (o.close) o.close(); try { root.OpenVibeNavbar.openDock('agent'); return; } catch { /* */ } }
                location.href = `${base}/you`;
            });
            box.append(b);
            return;
        }
        // No Actor yet: one invitation, which the person can put away.
        try { if (localStorage.getItem(INVITE_KEY) === 'off') return; } catch { /* */ }
        const card = h('div', 'ovh-actor'); card.setAttribute('role', 'group'); card.setAttribute('aria-label', 'Your own AI');
        // 11-09, the owner: the line was cut off, the icon small, the buttons plain words: the whole sentence on two lines,
        // a bigger mark, and two real buttons (beside the words on a wide menu, under them on a phone).
        card.classList.add('is-invite');
        const face = h('span', 'ovh-face'); face.append(siteIcon('actor', 30));
        const txt = h('span', 'ovh-actor-txt');
        txt.append(h('b', '', 'Your own AI'), h('small', '', 'It works for you while you watch.'));
        const acts = h('span', 'ovh-acts');
        const go = h('a', 'ovh-go', 'Set it up'); go.href = `${base}/you`;
        const no = h('button', 'ovh-x'); no.append(svgIcon('x')); no.type = 'button'; no.setAttribute('aria-label', 'Not now'); no.title = 'Not now';
        no.addEventListener('click', () => { try { localStorage.setItem(INVITE_KEY, 'off'); } catch { /* */ } box.textContent = ''; });
        acts.append(go, no);
        card.append(face, txt, acts);
        box.append(card);
        if (typeof o.mountIcons === 'function') { try { o.mountIcons(box); } catch { /* */ } }
    }

    // ── Feed: what's new with you, and today ───────────────────────────────────────────────────────────────────
    function wallTop(el, o) {
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'wall-top');
        el.textContent = '';
        const compose = h('div'); const today = h('div');
        el.append(compose, today);
        // The composer shows for a signed-in person unless an answer says they cannot post (viewer.can_post === false).
        // 4.423.0 (Codex's notes #664/#665, 12-13): it waited for pulse viewer.can_post, which Community stopped sending
        // when the pulse moved onto Network's one feed (Community #402), so the Feed had no box on any site. A post that
        // would be refused still says so in words (Network's /api/frame/status answers why).
        // 4.427.0 (UI note #680, 12-13): a site whose browser never holds a Network token (Watch keeps its own session
        // by design, Run too) showed a signed-in person no box at all; it now offers a row to where posting works.
        o.pulseReady.then((p) => {
            const can = !(p && p.viewer && p.viewer.can_post === false);
            if (!can || !compose.isConnected) return;
            if (signedIn(o)) composer(compose, o);
            else if (known(o)) shareRow(compose, o);
        });
        ovFetch(`${o.apiBase || 'https://openvibe.network'}/api/v1/frame/today`, { credentials: 'omit', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : null)).then((t) => { if (t && today.isConnected) paintToday(today, t); }).catch(() => {});
    }
    // "Share what's new" where this site cannot post for the person: a row that opens OpenVibe.Community's Feed, whose
    // composer posts to the same network feed. The person's first name, a pen, and where it goes.
    function shareRow(box, o) {
        const first = String((o.user && (ovAccountLabel(o.user))) || '').split(/\s+/)[0];
        const a = h('a', 'ovh-share');
        a.href = o.shareUrl || 'https://openvibe.community/feed';
        const pen = h('i'); pen.setAttribute('data-ov-icon', 'pen'); pen.setAttribute('aria-hidden', 'true');
        const words = h('span', 'ovh-share-w');
        words.append(h('b', '', first ? `Share what's new, ${first}` : "Share what's new"), h('small', '', 'Opens OpenVibe.Community, where your post goes to the feed'));
        a.append(pen, words);
        box.append(a);
        if (typeof o.mountIcons === 'function') { try { o.mountIcons(box); } catch { /* */ } }
    }
    // A picture for a post: scaled to at most 2560 px on its long side (phone photos are often 12 MB; Community takes 8 MB),
    // and a small preview drawn to a data: address (every site's img-src allows data:, not all allow blob:).
    async function preparePicture(file) {
        const out = { file, thumb: '' };
        try {
            const bmp = await createImageBitmap(file);
            const draw = (w, hgt) => { const c = document.createElement('canvas'); c.width = w; c.height = hgt; c.getContext('2d').drawImage(bmp, 0, 0, w, hgt); return c; };
            const t = 112 / Math.max(bmp.width, bmp.height);
            out.thumb = draw(Math.max(1, Math.round(bmp.width * t)), Math.max(1, Math.round(bmp.height * t))).toDataURL('image/jpeg', 0.8);
            const k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
            if ((k < 1 || file.size > 7.5e6) && !/gif/i.test(file.type)) {
                const blob = await new Promise((ok) => draw(Math.round(bmp.width * k), Math.round(bmp.height * k)).toBlob(ok, 'image/jpeg', 0.86));
                if (blob) out.file = new File([blob], `${String(file.name || 'picture').replace(/\.[a-z0-9]+$/i, '')}.jpg`, { type: 'image/jpeg' });
            }
        } catch { /* the original goes as it is */ }
        return out;
    }
    // The Feed's composer is the shared one (ov-composer.js 4.215.0, composer v2, preset post): the person's picture, a
    // box that grows, photos as tiles each with its description, files, emoji, voice, the ring and Post. The 11-12
    // owner: "this composer is completely ugly and broken … doesn't have the file attachment" (its own + drew an icon
    // with no stroke, so it could not be seen). What it posts is still the Feed's: pictures through the frame with their
    // descriptions, other files to Media, then the post or the status.
    function composer(box, o) {
        const first = String((o.user && (ovAccountLabel(o.user))) || '').split(/\s+/)[0];
        const auth = { Authorization: `Bearer ${o.token}` };
        const upload = async (url, f) => {
            const fd = new FormData(); fd.append('file', f, f.name || 'file');
            const r = await ovFetch(url, { method: 'POST', credentials: 'omit', headers: auth, body: fd });
            const j = await r.json().catch(() => ({}));
            const id = (j.attachment && (j.attachment.media_id || j.attachment.id)) || j.id;
            if (!r.ok || !id) throw new Error(j.detail || `${f.name || 'File'} did not upload.`);
            return id;
        };
        const start = () => {
            if (!root.OpenVibeComposer || !root.OpenVibeComposer.mount || !box.isConnected || box.querySelector('#ovh-feed-composer')) return;
            const pics = new Map();
            const c = root.OpenVibeComposer.mount(box, {
                preset: 'post', id: 'ovh-feed-composer', user: o.user, maxLength: 2000, maxFiles: 10, maxMb: 300,
                placeholder: first ? `What's new, ${first}?` : "What's new?", label: "What's new",
                async onSubmit(v, api) {
                    const images = v.files.filter((f) => /^image\//.test(f.type));
                    if (images.length > 4) { api.ctx.note('Choose up to four pictures.'); return false; }
                    // Announce work without replacing the shared submit button's children (its icon).
                    const restingLabel = c.send.getAttribute('aria-label');
                    const progress = (label) => { c.send.setAttribute('aria-label', label); c.send.title = label; api.ctx.note(label, 'busy'); };
                    try {
                        // 4.228.0: words and descriptions are optional (the owner, 11-12: a picture alone, as on any social
                        // app). A picture nobody described is described by AI as it posts (Network /api/frame/caption, the
                        // person's own allowance); if that cannot be done it posts without, never stops the post.
                        for (const f of images) {
                            const field = pics.get(f);
                            if (!field || field.value.trim()) continue;
                            progress('Describing your picture');
                            try { await api.ctx.caption(f); } catch { /* posts without */ }
                            if (!field.value.trim() && api.ctx.alt(f)) field.value = api.ctx.alt(f);
                        }
                        const pictures = [], attachments = [];
                        for (const f of v.files) {
                            progress(`Uploading ${f.name || 'file'}`);
                            if (/^image\//.test(f.type)) {
                                const prepared = await preparePicture(f);
                                const media_id = await upload(`${o.frameBase || FRAME}/attachments`, prepared.file);
                                const alt = ((pics.get(f) && pics.get(f).value) || '').trim().slice(0, 300);
                                // Who wrote it (plan 115): 'ai' when it is Caption it's words, unchanged, so Community can say
                                // an AI description is AI's; 'person' when they are the poster's; none without a description.
                                const source = api.ctx.altSource ? api.ctx.altSource(f, alt) : '';
                                pictures.push(source ? { media_id, alt, alt_source: source } : { media_id, alt });
                            } else attachments.push(await upload('https://openvibe.media/api/v1/attachments', f));
                        }
                        progress('Posting');
                        const url = v.files.length ? `${o.frameBase || FRAME}/posts` : `${o.frameBase || FRAME}/status`;
                        const body = v.files.length ? { text: v.text, pictures, attachments } : { text: v.text };
                        const r = await ovFetch(url, { method: 'POST', credentials: 'omit', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) });
                        const j = await r.json().catch(() => ({}));
                        if (!r.ok) throw new Error(j.detail || 'It did not post. Try again in a moment.');
                        // The composer takes the sent pictures away (ovc:file-removed drops their fields); a picture
                        // added while this one went keeps its description for the next post.
                        api.ctx.note('Posted. It is on your profile and in the Feed.');
                        if (o.onPosted) o.onPosted(j);
                    } finally {
                        c.send.setAttribute('aria-label', restingLabel);
                        c.send.title = restingLabel;
                    }
                    return true;
                },
            });
            // Each picture asks what it shows (the Feed shows pictures with their descriptions).
            c.form.addEventListener('ovc:file-added', (e) => {
                const { file: f, chip } = e.detail;
                if (!/^image\//.test(f.type)) return;
                chip.classList.add('ovc-image');
                const alt = h('input'); alt.type = 'text'; alt.maxLength = 300; alt.placeholder = 'What it shows (or ✨ AI)';
                alt.setAttribute('aria-label', `What ${f.name || 'the picture'} shows (optional: AI writes it if you leave it)`);
                chip.append(alt); pics.set(f, alt);
            });
            // ✨ on a picture wrote its description: it goes in the picture's field unless the person wrote one.
            c.form.addEventListener('ovc:caption', (e) => {
                const field = pics.get(e.detail.file);
                if (field && !field.value.trim() && e.detail.alt) field.value = e.detail.alt;
            });
            // A picture over 2560 px is swapped for a smaller copy as it is added: its description goes with it (plan 115).
            // The first key stays, for a post already started with the picture as it was.
            c.form.addEventListener('ovc:file-changed', (e) => { const field = pics.get(e.detail.was); if (field) pics.set(e.detail.file, field); });
            c.form.addEventListener('ovc:file-removed', (e) => { for (const [k, field] of pics) if (k === e.detail.file || (e.detail.chip && e.detail.chip.contains(field))) pics.delete(k); });
        };
        if (root.OpenVibeComposer && root.OpenVibeComposer.mount) start();
        else if (typeof o.sibling === 'function') {
            let script = document.getElementById('ov-composer-script');
            if (!script) { script = document.createElement('script'); script.id = 'ov-composer-script'; script.src = o.sibling('ov-composer.js'); script.onload = start; document.head.append(script); }
            else script.addEventListener('load', start, { once: true });
        }
    }
    const UTC_DAY_MS = 86_400_000;
    const todayNumber = (n) => {
        if (typeof n !== 'number' && (typeof n !== 'string' || !n.trim())) return null;
        const value = Number(n);
        return Number.isFinite(value) && value >= 0 ? value : null;
    };
    function todayDay(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
        const epoch = Date.parse(value + 'T00:00:00Z');
        return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 10) === value ? value : null;
    }
    function todaySeries(t, field, now) {
        const today = new Date(now).toISOString().slice(0, 10);
        const stamp = typeof t.updated_at === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(t.updated_at) ? Date.parse(t.updated_at) : NaN;
        const elapsed = t.day === today && stamp <= now ? stamp - Date.parse(today + 'T00:00:00Z') : NaN;
        const fraction = elapsed >= UTC_DAY_MS / 4 ? elapsed / UTC_DAY_MS : 0;
        const series = Array.isArray(t.series) ? t.series.slice(-14) : [];
        return series.map((row, i) => {
            const day = todayDay(row?.day), actual = todayNumber(row?.[field]);
            if (!day || actual == null || day > today || day > t.day) return null;
            if (day !== today) return { value: actual };
            if (!fraction || i !== series.length - 1 || actual !== todayNumber(t[field + '_today'])) return null;
            return { value: actual / fraction, actual, day };
        });
    }
    function spark(series) {
        const last = series.at(-1), pace = last?.day ? last : null;
        if (!pace && series.filter(Boolean).length < 2) return null;
        const max = Math.max(1, ...series.map((p) => p?.value ?? 0)), w = 100, hgt = 18;
        const x = (i) => series.length > 1 ? 3 + (i / (series.length - 1)) * (w - 6) : w / 2;
        const y = (p) => hgt - 3 - (p.value / max) * (hgt - 6);
        const svgNode = (tag, attrs) => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
            for (const [name, value] of Object.entries(attrs || {})) node.setAttribute(name, value);
            return node;
        };
        const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'vector-effect': 'non-scaling-stroke' };
        const svg = svgNode('svg', { viewBox: '0 0 ' + w + ' ' + hgt, preserveAspectRatio: 'none' });
        let run = [];
        const flush = () => {
            if (run.length > 1) svg.append(svgNode('polyline', { ...stroke, points: run.map((p) => p.join(',')).join(' ') }));
            else if (run.length) svg.append(svgNode('circle', { cx: run[0][0], cy: run[0][1], r: 1.5, fill: 'currentColor' }));
            run = [];
        };
        series.forEach((p, i) => {
            if (p && !p.day) run.push([x(i), y(p)]);
            else flush();
        });
        flush();
        if (pace) {
            const countLabel = (n) => Math.round(n).toLocaleString('en-US');
            const label = 'Today so far: ' + countLabel(pace.actual) + '; on pace for ' + countLabel(pace.value);
            svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
            const group = svgNode('g', { class: 'ovh-today-pace', 'data-day': pace.day });
            const title = svgNode('title'); title.textContent = label; group.append(title);
            const before = series.at(-2), i = series.length - 1;
            if (before) group.append(svgNode('line', { ...stroke, 'stroke-dasharray': '4 3', x1: x(i - 1), y1: y(before), x2: x(i), y2: y(pace) }));
            group.append(svgNode('circle', { ...stroke, 'stroke-dasharray': '2 1', cx: x(i), cy: y(pace), r: 2.3 }));
            svg.append(group);
        } else svg.setAttribute('aria-hidden', 'true');
        return svg;
    }
    function paintToday(box, t) {
        const now = Date.now(), dated = !!todayDay(t.day), today = new Date(now).toISOString().slice(0, 10);
        if (dated && t.day > today) return;
        const read = (k, field, label) => {
            if (dated) return { id: k, label, actual: todayNumber(t[field + '_today']), series: todaySeries(t, field, now) };
            // Older Network versions send nested undated arrays. Keep their past display, never pace them.
            const v = t[k] && typeof t[k] === 'object' ? t[k] : { today: t[k] };
            const series = (Array.isArray(v.series) ? v.series : []).map(todayNumber).filter((n) => n != null).slice(-14).map((value) => ({ value }));
            return { id: k, label, actual: todayNumber(v.today), series };
        };
        // Network's rolling aggregate has fourteen *complete* UTC days; a missing/invalid day is not a
        // shorter trend. Keep the older dated "today so far" projection (including its dashed pace) separate.
        const rolling = Array.isArray(t.stats) && t.stats.length > 0;   // an empty list: Network's own counts failed, the day's fields may still be there
        const glyphs = { now: 'people', people: 'people', streams: 'live', recordings: 'video', posts: 'page', videos: 'play', stories: 'book', jobs: 'briefcase',
            pictures: 'image', accounts: 'user', deals: 'tag', clips: 'scissors', quests: 'trophy',
            games: 'game', chats: 'chat', searches: 'compass', pastes: 'book', updates: 'check', work: 'briefcase' };
        const known = (n) => Number.isSafeInteger(n) && n >= 0 ? n : null;
        const rows = rolling ? t.stats.filter((x) => x && typeof x.label === 'string' && x.label.trim()).map((x) => {
            const id = String(x.id || '');
            const actual = known(x.value);
            const days = Array.isArray(x.series) ? x.series.slice(-14) : [];
            return { id, label: x.label.trim().slice(0, 40), actual, href: safe(x.href),
                icon: typeof x.icon === 'string' && Object.hasOwn(ICON, x.icon) ? x.icon : Object.hasOwn(glyphs, id) ? glyphs[id] : 'chart',
                series: actual != null && days.length === 14 && days.every((n) => known(n) != null) ? days.map((value) => ({ value })) : [] };
        }).filter(({ actual }) => actual !== 0).slice(0, 9)
            : [['people', 'people', 'People'], ['streams', 'streams', 'Streams'], ['posts', 'posts', 'Posts'], ['videos', 'new_videos', 'New videos']].map((x) => read(...x))
                .filter(({ actual }) => actual > 0).slice(0, 8);
        if (!rows.length) return;
        const s = h('div', 'ovh-sec');
        s.append(h('span', '', t.title && rolling ? String(t.title).slice(0, 40) : dated && t.day !== today ? 'OpenVibe on ' + t.day : 'Today on OpenVibe')); box.append(s);
        const grid = h('div', rolling ? 'ovh-today ovh-today--rolling' : 'ovh-today');
        // The rolling counts take their columns from ov-home.css alone: four at desktop, three on a phone.
        if (!rolling) grid.style.setProperty('--n', String(rows.length > 4 ? Math.ceil(rows.length / 2) : rows.length));
        rows.forEach(({ label, actual, series, href, icon }) => {
            const c = h(href ? 'a' : 'div', 'ovh-stat');
            if (href) c.href = href;
            if (rolling) {
                const mark = svgIcon(icon); mark.setAttribute('class', 'ovh-stat-glyph'); c.append(mark);
                if (!href) c.setAttribute('role', 'group');   // a plain box's label is not read out
                c.setAttribute('aria-label', actual == null ? label + ': count unavailable' : label + ': ' + actual.toLocaleString('en-US'));
            }
            c.append(h('b', '', actual == null ? '—' : num(actual)));
            const sp = spark(series);
            if (sp) { if (rolling) sp.setAttribute('class', 'ovh-stat-trend'); c.append(sp); }
            c.append(h('small', '', label));
            grid.append(c);
        });
        box.append(grid);
    }

    // ── Feed: the wall ─────────────────────────────────────────────────────────────────────────────────────────
    const LIVE_RE = /^(.{1,60}?) went live(?::\s*(.*))?$/;
    function pulseUrl(o, cursor) {
        const p = new URLSearchParams({ limit: '20' });
        if (signedIn(o)) p.set('for', 'me');
        if (cursor) p.set('after', cursor);
        return `${o.frameBase || FRAME}/wall?${p}`;
    }
    function loadPulse(o, cursor) {
        return ovFetch(pulseUrl(o, cursor), { credentials: 'omit', headers: Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {}) })
            .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    function timeline(el, o) {
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'wall');
        el.textContent = '';
        const s = h('div', 'ovh-sec'); s.append(h('span', '', 'On OpenVibe'));
        const list = h('div', 'ovh-wall');
        for (let k = 0; k < 3; k++) list.append(h('span', 'ovh-skel'));
        el.append(s, list);
        let next = null;
        const more = h('button', 'ovh-all', 'Show more'); more.type = 'button'; more.hidden = true;
        el.append(more);
        const draw = (j, append) => {
            if (!append) list.textContent = '';
            const items = (j && Array.isArray(j.items) ? j.items : []).filter((x) => x && typeof x.title === 'string' && safe(x.url));
            // Nothing to show: the section goes, not a line saying so (11-09, the owner: "why does it say show more if there's
            // nothing new").
            if (!items.length && !append) { el.hidden = true; more.hidden = true; return; }
            el.hidden = false;
            // Went live, back to back: one row of names with the bounds of the run.
            let lives = null, liveMeta, newest, oldest;
            const finishLives = () => {
                if (!lives) return;
                joinMeta(liveMeta, timeRange(oldest, newest, { relative: true, site: 'OpenVibe.Live' }));
                lives = null;
            };
            items.forEach((x) => {
                const m = LIVE_RE.exec(x.title.trim());
                if (m) {
                    if (!lives) {
                        const row = h('div', 'ovh-entry');
                        const ic = h('span', 'ovh-ic'); ic.append(siteIcon('live', 26));
                        const txt = h('span', 'ovh-entry-txt'); txt.append(h('b', '', 'Went live recently'));
                        lives = h('span', 'ovh-lives'); liveMeta = h('small'); txt.append(lives, liveMeta);
                        newest = oldest = undefined;
                        row.append(ic, txt); list.append(row);
                    }
                    if (lives.childNodes.length < 8) {
                        const a = h('a', '', m[1]); a.href = safe(x.url); a.title = m[2] || ''; lives.append(a);
                        const t = timestamp(x.occurred_at || x.at);
                        if (Number.isFinite(t)) { newest ??= t; oldest = t; }
                    }
                    return;
                }
                finishLives();
                const a = h('a', 'ovh-entry'); a.href = safe(x.url);
                const svc = String((x.ref && x.ref.service) || x.service || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
                const ic = h('span', 'ovh-ic'); ic.append(siteIcon(svc || 'ov', 26));
                const txt = h('span', 'ovh-entry-txt');
                txt.append(h('b', '', x.title.slice(0, 220)));
                const meta = h('small');
                joinMeta(meta, [timeEl(x.occurred_at || x.at, { relative: true, site: svc }), x.via ? `via ${String(x.via).slice(0, 40)}` : '', x.origin === 'ai' ? 'made by AI' : '']);
                if (meta.hasChildNodes()) txt.append(meta);
                a.append(ic, txt); list.append(a);
            });
            finishLives();
            next = j && j.next_cursor ? j.next_cursor : null;
            more.hidden = !next;
            if (typeof o.mountIcons === 'function') { try { o.mountIcons(el); } catch { /* */ } }
        };
        o.pulseReady.then((j) => { if (el.isConnected) draw(j, false); });
        more.addEventListener('click', async () => { more.disabled = true; const j = await loadPulse(o, next); more.disabled = false; if (j) draw(j, true); });
        autoPress(more);
    }


    // ── Feed v2: a real feed (owner, 11-09: "a real feed… you scroll through easy content… sections or a filter system…
    // clean, intuitive"). Community's GET /api/v1/feed (plan "Feed v2"): one stream of cards by kind, chips on top, more as
    // you near the end. When the API is not there yet, the pulse wall above stands (timeline()).
    // Following needs a signed-in person (the feed reads their Network follows); the rest are the feed's kinds (Community
    // #310: wiki pages, quest badges, busy chat rooms, calendar events and the people who joined, beside the media kinds).
    const KINDS = [['', 'For you'], ['following', 'Following'], ['live', 'Live'], ['video', 'Videos'], ['clip', 'Clips'], ['pic', 'Pics'], ['post', 'Posts'], ['rundown', 'Rundown'], ['meme', 'Memes'], ['game', 'Games'], ['chat', 'Chat'], ['event', 'Events'], ['work', 'Jobs'], ['deal', 'Deals'], ['report', 'Stats'], ['wiki', 'Wiki'], ['quest', 'Quests'], ['update', 'Updates']];
    // 4.241.0: each kind's glyph on its chip.
    const KIND_GL = { '': 'spark', following: 'people', live: 'live', video: 'video', clip: 'scissors', pic: 'image', post: 'pencil', rundown: 'page', meme: 'smile', game: 'game', chat: 'chat', event: 'calendar', work: 'briefcase', deal: 'tag', report: 'chart', wiki: 'book', quest: 'trophy', update: 'bell' };
    // 4.480.0 (the owner, 12-20, on OpenVibe.Video: a 'Feed' page that reuses this feed "filtered to only openvibe.video
    // related … across different sites with different types of content from deals to video"): o.kinds keeps the feed to
    // those kinds (its first chip asks for all of them, the other chips are those kinds), o.sites to those sites, and
    // o.allLabel names the first chip (Network's GET /api/v1/feed?kinds=&sites=, Network #1550).
    // Network's feed/search kind vocabulary. A made-up but well-formed kind is invalid,
    // even when an older Network would ignore it and return its whole feed.
    const FEED_KIND_RE = /^(?:post|pic|clip|video|live|stream|rundown|quest|member|chat|event|wiki|update|work|deal|news|report|poll|game|meme|paste|episode|space|avatar|banner|follow|site)$/, FEED_SITE_RE = /^[a-z0-9][a-z0-9:-]{0,39}$/;
    // 12-21 (the review of #936): a filter that was given but names nothing valid (an empty list, only bad values, not a
    // list) closes the feed: nothing is asked and nothing shows, never the wider feed, whatever the other filter says.
    // Network answers the same (server/feed/api.js). `scoped`: any scope at all, so no path may widen it.
    function feedScope(o) {
        const given = (v) => v !== undefined;
        const pick = (v, re) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && re.test(x)))].slice(0, 8);
        const kinds = pick(o?.kinds, FEED_KIND_RE), sites = pick(o?.sites, FEED_SITE_RE);
        const closed = (given(o?.kinds) && !kinds.length) || (given(o?.sites) && !sites.length);
        return { kinds, sites, closed, scoped: closed || kinds.length > 0 || sites.length > 0 };
    }
    // A card inside the scope (Network's card: kind and site). The answer is checked as well as asked for, so a Network
    // without these filters, a search, or any fallback cannot widen a site's own feed.
    const inScope = (sc, x) => !sc.closed && !!x && (!sc.kinds.length || sc.kinds.includes(String(x.kind || '')))
        && (!sc.sites.length || sc.sites.includes(String(x.site || '')));
    const SCOPE_KINDS = { stream: 'Streams', news: 'News', poll: 'Polls', paste: 'Pastes', member: 'People' };
    function feedChips(o, signed, sc = feedScope(o)) {
        const given = typeof (o && o.allLabel) === 'string' && o.allLabel.trim() ? o.allLabel.trim().slice(0, 24) : '';
        // a scoped kind with no chip of its own (stream: "Streams") gets one, after the known ones, in the scope's order
        const extra = sc.kinds.filter((k) => !KINDS.some(([x]) => x === k)).map((k) => [k, SCOPE_KINDS[k] || k[0].toUpperCase() + k.slice(1)]);
        return [...KINDS, ...extra].filter(([k]) => (k !== 'following' || signed) && (!sc.kinds.length || k === '' || k === 'following' || sc.kinds.includes(k)))
            .map(([k, label]) => [k, k === '' && sc.scoped ? (given || (sc.kinds.length ? 'All' : label)) : label]);
    }
    function feedUrl(o, kind, cursor, sc = feedScope(o)) {
        if (sc.closed) return null;
        const p = new URLSearchParams({ limit: '12' });
        if (kind === 'following') p.set('following', '1'); else if (kind) p.set('kind', kind);
        if (sc.kinds.length && (!kind || kind === 'following')) p.set('kinds', sc.kinds.join(','));
        if (sc.sites.length) p.set('sites', sc.sites.join(','));
        if (cursor) p.set('cursor', cursor);
        return `${o.frameBase || FRAME}/feed?${p}`;
    }
    function loadFeed(o, kind, cursor, scope) {
        const url = feedUrl(o, kind, cursor, scope);
        if (!url) return Promise.resolve(null);
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        const t = ac ? setTimeout(() => ac.abort(), 15000) : 0;   // 12-21: a request that never answers is a failure, with Retry
        return ovFetch(url, { credentials: 'omit', signal: ac ? ac.signal : undefined, headers: Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {}) })
            .then((r) => (r.ok ? r.json() : null)).then((j) => (j && Array.isArray(j.items) ? { ...j, items: j.items.map(visibleMediaGroup).filter(Boolean) } : null)).catch(() => null)
            .finally(() => clearTimeout(t));
    }
    const count = (n) => { const v = Number(n) || 0; return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v); };
    const replayCount = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    // A preview is the shared card preview (ov-card-preview.js, which navbar.js loads for data-ov-preview): one at a time
    // across every Feed, hover, focus or a 350 ms hold for a recording, by itself for a live picture mostly on screen,
    // a still under Calm, Off and Data: Saver. Only supplied media is played: no link inspection or metadata request.
    let audioPlaying = null;
    function richAllowed(c) {
        const withheld = (x) => x && ((x.visibility && x.visibility !== 'public') || (x.audience && !['public', 'everyone'].includes(x.audience))
            || ['private', 'unlisted', 'explicit', 'nsfw', 'sensitive'].some(k => x[k] != null && x[k] !== false));
        return !withheld(c) && !withheld(c?.media);
    }
    // A folded run's child as Network sends it (groupItem, server/feed/card.js) is { id, url, title, media, views }: no
    // visibility, and the fold takes a person's items whatever their visibility. Only a child that says it is public gets
    // more than a run showed before: a fourth profile picture or banner, its own playing preview. Unflagged: the still.
    const childPublic = (x) => !!x && richAllowed(x) && (x.visibility === 'public' || x.audience === 'public' || x.audience === 'everyone');
    // A folded row inherits the first item's address, media and identity; its title and counts describe the
    // unfiltered group. Project once at feed/search intake so the reel, fallback, actions and seen ID all agree.
    function visibleMediaGroup(c) {
        const rows = c?.group?.items;
        if (!Array.isArray(rows) || !(photoKind(c.kind) || c.kind === 'video' || c.kind === 'clip')) return c;
        const items = rows.filter(x => x && richAllowed(x));
        if (items.length === rows.length) return c; // preserve the supplied total for an ordinary paged group
        if (!items.length || !richAllowed({ ...c, media: null })) return null;
        const first = items[0], n = items.length;
        // The lead's visibility is the card's own; another child's is unknown (childPublic), so it leads without a preview.
        const media = first.id === c.id || childPublic(first) || !first.media ? first.media : { ...first.media, preview: undefined };
        const word = { avatar: 'profile pictures', banner: 'banners', pic: 'pictures', meme: 'memes', video: 'videos', clip: 'clips' }[c.kind];
        return { kind: c.kind, site: c.site, site_name: c.site_name, actor: c.actor, subject: c.subject, at: c.at,
            id: first.id, url: first.url, media, title: n === 1 ? first.title : `${n} ${word}`,
            ...(n === 1 ? {} : { group: { count: n, items } }) };
    }
    function watchPreview(box, c) {
        const preview = safe(c.media && c.media.preview);
        if (!preview || !/^https:/.test(preview) || !richAllowed(c)) return;
        box.setAttribute('data-ov-preview', preview);
        if ((c.kind === 'live' || c.kind === 'stream') && c.live_now === true) box.setAttribute('data-ov-preview-auto', '');
    }
    const glyph = (name) => { const g = svgIcon(name); g.setAttribute('class', 'ovfd-gl'); return g; };
    // A moment in the reader's own zone and clock (theme-loader's time, 4.248.0; the owner, 11-14: "show the time based on the
    // users computer by default or configurable setting"). Without the loader: this device's.
    const tf = (v, kind) => {
        const L = root.OpenVibeThemeLoader;
        if (L && L.time && typeof L.time.format === 'function') return L.time.format(v, kind);
        const d = new Date(typeof v === 'string' ? Date.parse(v) : v); if (!Number.isFinite(d.getTime())) return '';
        if (kind === 'time') return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        const options = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
        if (kind === 'full') Object.assign(options, { year: 'numeric', timeZoneName: 'short' });
        return d.toLocaleString(undefined, options);
    };
    const timeLabel = (ms, relative, now) => relative || now - ms < 12 * 3600000 ? ago(ms, now) : tf(ms, 'day');
    const setTimeTip = (time, ms) => {
        const tip = tf(ms, 'full');
        if (time.getAttribute('data-ov-tip') !== tip) time.setAttribute('data-ov-tip', tip);
    };
    let timeTimer, watchingTimes = false;

    // One aligned ticker for the page. It rests when the tab is hidden, and stops when the last time is removed.
    function scheduleTimes() {
        if (!document.hidden && timeTimer === undefined) {
            timeTimer = setTimeout(refreshTimes, 30000 - Date.now() % 30000);
        }
    }
    function refreshTimes(tips = false) {
        clearTimeout(timeTimer);
        timeTimer = undefined;
        if (document.hidden) return;
        const times = document.querySelectorAll('time.ovh-ago[datetime]');
        const now = Date.now();
        for (const time of times) {
            const ms = Date.parse(time.getAttribute('datetime'));
            if (!Number.isFinite(ms)) continue;
            const label = timeLabel(ms, time.hasAttribute('data-ov-ago-relative'), now);
            if (time.textContent !== label) time.textContent = label;
            if (tips) setTimeTip(time, ms);
        }
        document.querySelectorAll('time.ovh-ago[data-ov-ago-end]').forEach(sameEnd);
        // Keep the one visible timestamp tooltip current; other tooltips are independent.
        root.OVTip?.refresh?.('time.ovh-ago[datetime]');
        if (times.length) scheduleTimes();
    }
    function timeEl(iso, { relative = false, site, className } = {}) {
        const ms = timestamp(iso);
        if (!Number.isFinite(ms)) return null;
        const time = h('time', className ? `ovh-ago ${className}` : 'ovh-ago', timeLabel(ms, relative, Date.now()));
        time.setAttribute('datetime', new Date(ms).toISOString());
        time.setAttribute('data-ov-tip-sub', site || 'posted');
        if (relative) time.setAttribute('data-ov-ago-relative', '');
        setTimeTip(time, ms);
        if (!watchingTimes) {
            watchingTimes = true;
            document.addEventListener('visibilitychange', () => refreshTimes(true));
            root.addEventListener?.('ov:display', () => refreshTimes(true));
        }
        scheduleTimes();
        return time;
    }
    const cardTime = (c, className) => timeEl(c.at, { site: c.site_name || c.site, className });
    // Two distinct instants can both say “now”: both stay on the page to age on their own (deduplicated by timestamp), but
    // while the end says the same words as the start it is hidden with its separator ("now", never "now · now", the 884
    // recheck; before 884 the card said them once). The ticker checks again as they age.
    function timeRange(first, last, options) {
        const a = timestamp(first), b = timestamp(last);
        const start = timeEl(a, options), end = a !== b ? timeEl(b, options) : null;
        if (start && end) { end.setAttribute('data-ov-ago-end', ''); end.hidden = start.textContent === end.textContent; }
        return [start, end];
    }
    function sameEnd(end) {
        const sep = end.previousElementSibling;
        let start = sep;
        while (start && start.tagName !== 'TIME') start = start.previousElementSibling;
        const same = !!start && start.textContent === end.textContent;
        if (end.hidden !== same) end.hidden = same;
        if (sep && sep.classList.contains('ovfd-sep') && sep.hidden !== same) sep.hidden = same;
    }
    // When an event starts: the card's starts_at (the Network sends it), else Today's "Starts 2026-11-12 18:00 UTC" at the
    // head of its words. 4.341.0: an event with a description ("Starts … UTC · Bring snacks") kept the UTC line and lost its
    // date tile, since only the bare line was read; now the start is the reader's own time and the rest stays.
    const STARTS_RE = /^Starts (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC(?: · |$)/;
    const startOf = (c) => {
        const t = Date.parse(c.starts_at || '');
        if (Number.isFinite(t)) return t;
        const m = STARTS_RE.exec(String(c.text || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : 0;
    };
    const startsLine = (c, at) => [`Starts ${tf(at, 'day')}`, String(c.text || '').replace(STARTS_RE, '').trim()].filter(Boolean).join(' · ');
    const tidy = (v) => String(v || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const cap = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : v);
    // 12-16 (Community's Pulse fallback avatar): keep the person's colour as the background and pick the initials' colour
    // (near-white or near-black) by the background's WCAG luminance, so every colour reads at 4.5:1 or more.
    function faceInk(bg) {
        const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/i.exec(String(bg || '').trim());
        if (!m) return null;
        const a = m[4] === undefined ? 1 : Number(m[4]);
        if (!(a > 0)) return null;
        const lin = (v) => { const x = Math.max(0, Math.min(255, Number(v))) / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
        const L = 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
        return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#000000';
    }
    function paintFaceInk(face) {
        if (!face || !face.classList || !face.classList.contains('ovfd-face') || face.classList.contains('is-site') || face.classList.contains('is-rundown')) return false;
        if (!face.isConnected) return false;
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle : root.getComputedStyle;
        if (typeof cs !== 'function') return false;
        const ink = faceInk(cs(face).backgroundColor);
        if (ink && face.style) face.style.color = ink;
        return !!ink;
    }
    function inkFace(face) {
        if (!face || !face.classList || !face.classList.contains('ovfd-face') || face.classList.contains('is-site') || face.classList.contains('is-rundown')) return;
        if (paintFaceInk(face)) return;
        // The face is made before its card is in the page: read its resolved background once it is attached.
        const run = () => paintFaceInk(face);
        if (typeof Promise === 'function') Promise.resolve().then(() => { if (!run() && typeof setTimeout === 'function') setTimeout(run, 0); });
    }
    function repaintFaces() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        document.querySelectorAll('.ovfd-face').forEach((face) => { try { paintFaceInk(face); } catch { /* */ } });
    }
    // A slow stylesheet still resolves the face's background after the first paint: repaint when its link loads.
    if (typeof root.addEventListener === 'function') {
        root.addEventListener('load', repaintFaces);
        if (root.document && typeof root.document.addEventListener === 'function') root.document.addEventListener('load', repaintFaces);
    }
    /** A face: the person's picture, else their initial; the site's icon on its hue when nobody is behind the card. */
    /** A face's picture; one that does not load becomes the name's first letter, never an empty ring (11-14). */
    function faceImg(face, src, name) {
        const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = feedImageSize(src, 96);
        img.onerror = () => { img.remove(); face.textContent = String(name || '?').trim().charAt(0).toUpperCase() || '?'; inkFace(face); };
        face.append(img);
        return img;
    }
    /**
     * The designed stand-in for a card's picture that is missing or did not load (plan §AB.43; the owner, 11-14: "lots of
     * broken and missing icons and images"): the site's own mark on a soft field of its colour, never an empty frame.
     */
    function mediaArt(box, site) {
        if (box.querySelector('.ovfd-art')) return;
        box.classList.add('is-art');
        const art = h('span', 'ovfd-art'); art.setAttribute('aria-hidden', 'true');
        const mark = appFace(site || 'ov'); mark.setAttribute('data-size', '56');
        art.style.setProperty('--ovfd-hue', String(hueOf(site || 'ov')));
        art.append(mark); box.append(art);
    }
    function faceOf(c, cls) {
        const face = h('span', cls || 'ovfd-face');
        const av = c.actor && safe(c.actor.avatar);
        if (av && /^https:/.test(av)) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = av; img.onerror = () => { img.remove(); face.textContent = String((c.actor && c.actor.name) || '?').charAt(0).toUpperCase(); inkFace(face); }; face.append(img); }
        else if (!c.actor) { face.classList.add('is-site'); face.append(appFace(c.site || 'ov')); }
        else { face.textContent = String(c.actor.name || '?').charAt(0).toUpperCase(); inkFace(face); }
        return face;
    }
    /**
     * Something that happened, as one row (11-09, the owner: "all kinds of events and even global chat… everything date
     * by date"): who or what on the left, what happened in words, then the kind, the site and when. A thing to look at
     * (a video, a picture, a post) stays a card; a busy room, people joining, a badge, a calendar entry, a wiki edit
     * and a stream that is over read better as a line.
     */
    function actRow(c, { tile, title, what, icon, mark, text, site = true, siteC = null }) {
        const a = h('a', `ovfd-act ovfd-k-${String(c.kind || '').replace(/[^a-z]/g, '')}`); a.href = safe(c.url);
        const body = h('span', 'ovfd-act-txt');
        body.append(h('b', '', String(title || c.title || '').slice(0, 200)));
        const meta = h('small', '');
        const brand = site ? brandOf(siteC || c) : null;
        // The kind's glyph only where no site chip leads the line (the chip and the row's own tile say it already).
        if (!brand) { if (mark) meta.append(mark); else if (icon) meta.append(glyph(icon)); meta.append(document.createTextNode(' ')); }
        // The words in one box that wraps, so the views at the end are never the part cut (4.413.0: "👁 2" lost its 2 at 390
        // when the site's name was long; 4.438.0, the owner: "avoid '...' truncation": it wraps rather than cutting).
        // Ask 44 (the owner, 12-19: one order in every card): the site's chip, the time, then what happened, as a card's
        // head says them; the time was apart at the end of a line and the site after the words.
        const words = h('span', 'ovfd-act-mt');
        // The kind's word only when it adds something ("Chat · 4 PM · Chat" said the site twice), as a site's card does.
        const sameWord = brand && String(what || '').trim().toLowerCase() === String((siteC || c).site_name || '').trim().toLowerCase();
        joinMeta(words, [brand, cardTime(c, 'ovfd-act-when'), sameWord ? '' : what]);
        meta.append(words);
        // A line's views too (4.259.0: every card in the feed says how many saw it), at the end of its meta line.
        const seenBy = countsRow(c.counts).querySelector('.ovfd-views, [aria-label$="watched"]');
        if (seenBy) { seenBy.classList.add('ovfd-act-views'); meta.append(seenBy); }
        body.append(meta);
        if (text) body.append(h('span', 'ovfd-act-more', String(text).slice(0, 200)));
        a.append(tile, body);
        return a;
    }
    function activity(c) {
        const kind = String(c.kind || '');
        const title = String(c.title || '');
        const who = String((c.actor && c.actor.name) || '').slice(0, 60);
        if (kind === 'member') {
            const n = (/^(\d[\d,]*)\s/.exec(title) || [])[1];
            const tile = h('span', 'ovfd-tile ovfd-tile-num'); tile.append(h('b', '', n ? `+${n}` : '+'), glyph('people'));
            const memberC = { ...c, site: 'report', site_name: 'Report', url: 'https://openvibe.report/' };
            return actRow(c, { tile, what: 'New on OpenVibe', icon: 'people', text: c.text, siteC: memberC });
        }
        if (kind === 'chat') {
            const m = /^#(\S{1,64}):\s*(\d+) messages this hour$/.exec(title);
            return actRow(c, { tile: faceOf({ site: c.site || 'chat' }), title: m ? `#${m[1]} is busy` : title, what: m ? `${m[2]} messages this hour` : 'Chat', icon: 'chat', text: c.text });
        }
        if (kind === 'event') {
            const m = /^(Live|Event):\s*(.+)$/.exec(title);
            const at = startOf(c);
            let tile;
            if (at) {
                const d = new Date(at);
                tile = h('span', 'ovfd-tile ovfd-tile-date');
                tile.append(h('small', '', d.toLocaleDateString('en-US', { month: 'short' })), h('b', '', String(d.getDate())));
            } else tile = faceOf(c.actor ? c : { site: c.site || 'today' });
            return actRow(c, { tile, title: m ? m[2] : title, what: m && m[1] === 'Live' ? 'Stream on the calendar' : 'Event', icon: 'calendar', text: at ? startsLine(c, at) : c.text });
        }
        if (kind === 'quest') {
            const m = /^Finished a quest:\s*(.+)$/.exec(title);
            const tile = h('span', 'ovfd-tile-wrap'); tile.append(faceOf(c), h('span', 'ovfd-badge')); tile.lastChild.append(glyph('trophy'));
            return actRow(c, { tile, title: m ? m[1] : title, what: who ? `${who} finished a quest` : 'Quest finished', icon: 'trophy' });
        }
        if (kind === 'wiki') {
            const m = /^Wiki:\s*([^/]{1,40}?)\s*\/\s*(.+)$/.exec(title);
            // Its chip says Wiki, so the words say whose page, not "Wiki page" again.
            return actRow(c, { tile: faceOf(c), title: m ? cap(tidy(m[2])) : title, what: `Page${m ? ` in ${tidy(m[1])}` : ''}${who ? ` by ${who}` : ''}`, icon: 'page', text: c.text });
        }
        if (kind === 'update') return actRow(c, { tile: faceOf({ site: c.site || 'ov' }), what: 'Update', text: c.text });
        if (kind === 'stream') {
            const t = title.replace(/^.{1,60}? went live:?\s*/i, '');
            // 12-12 (the owner: "redundant"): a title that names the person needs no "Alex streamed" under it.
            // 4.438.0 (the owner: "icon is too tiny … using lil OV logo icon … went OV Live"): the site's own mark, now its
            // chip (the mark and Live, Ask 44), then the time and "went live", in the order every card says them.
            return actRow(c, { tile: faceOf(c), title: t || `${who} went live`, what: who && !(t || '').includes(who) ? `${who} went live` : 'Went live' });
        }
        return null;
    }
    const ACTS = new Set(['member', 'chat', 'event', 'quest', 'wiki', 'stream', 'update']);
    /** A "Show more" that presses itself as it comes within a screen of view (4.260.0; the owner, 11-15: "auto-load more
     *  as you scroll down … lazy load … in an optimized async way"). One page at a time: it waits while the button is
     *  disabled (a page loading) or hidden (nothing more), and looks again when that changes. The button stays for a
     *  keyboard and for a browser without IntersectionObserver. */
    function autoPress(btn) {
        if (!btn || typeof IntersectionObserver !== 'function') return;
        btn.classList.add('is-auto');
        const look = () => { io.unobserve(btn); io.observe(btn); };
        const io = new IntersectionObserver((es) => {
            if (!es.some((e) => e.isIntersecting) || btn.hidden || btn.disabled || !btn.isConnected) return;
            btn.click();
            setTimeout(() => { if (btn.isConnected && !btn.disabled && !btn.hidden) look(); }, 250);
        }, { rootMargin: '0px 0px 700px 0px' });
        io.observe(btn);
        if (typeof MutationObserver === 'function') new MutationObserver(() => { if (!btn.disabled && !btn.hidden) look(); }).observe(btn, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
    /** The cards a person actually saw, counted as views (4.250.0; the owner, 11-14: "add view count to this feed and
     *  everything in the feed … so you can see analytics … like Twitter does"). A card at least half on screen for a
     *  second is seen, once per page; the ids go to the Network in batches of up to 20 (a beacon, so leaving the page
     *  still sends them), which counts each as one preview view in Media's one view store, where counts.views comes
     *  from. A page session id (sessionStorage) lets the store count one person scrolling past twice once.
     *  o.views === false turns it off; o.viewsUrl overrides the address (tests). */
    function seenCounter(o, el) {
        const none = { watch() {}, flush() {} };
        if (o.views === false || typeof IntersectionObserver !== 'function') return none;
        const fb = String(o.frameBase || '');
        const url = o.viewsUrl || `${/^https:\/\/[^/]+\/api\/frame\/?$/.test(fb) ? fb.replace(/\/api\/frame\/?$/, '') : 'https://openvibe.network'}/api/v1/feed/views`;
        const fresh = () => `${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
        let session = '';
        try { session = sessionStorage.getItem('ovfd-sess') || ''; if (!/^[A-Za-z0-9_-]{8,64}$/.test(session)) { session = fresh(); sessionStorage.setItem('ovfd-sess', session); } } catch { session = fresh(); }
        const sent = new Set(), queue = [], timers = new Map(), rows = new WeakMap();   // rows: a card of several items → their ids
        let flushT = 0;
        const flush = () => {
            clearTimeout(flushT); flushT = 0;
            while (queue.length) {
                const body = JSON.stringify({ ids: queue.splice(0, 20), session });
                let ok = false;
                try { ok = !!(navigator.sendBeacon && ovNetworkBeacon(url, new Blob([body], { type: 'text/plain' }))); } catch { ok = false; }
                if (!ok) { try { ovFetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(() => {}); } catch { /* a view lost, never the page */ } }
            }
        };
        const counted = (card, id) => {
            timers.delete(id);
            if (sent.has(id) || !card.isConnected || document.visibilityState === 'hidden') return;
            io.unobserve(card); bumpViews(card);
            [id, ...(rows.get(card) || [])].forEach((one) => { if (!sent.has(one)) { sent.add(one); queue.push(one); } });
            if (queue.length >= 20) flush(); else if (!flushT) flushT = setTimeout(flush, 4000);
        };
        const io = new IntersectionObserver((es) => {
            es.forEach((e) => {
                const card = e.target, id = card.dataset.feedId;
                if (!id || sent.has(id)) { io.unobserve(card); return; }
                if (e.isIntersecting && e.intersectionRatio >= 0.5) { if (!timers.has(id)) timers.set(id, setTimeout(() => counted(card, id), 1000)); }
                else if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id); }
            });
        }, { root: el.closest('.ovs-list') || null, threshold: [0, 0.5] });
        addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
        return {
            // f: one thing's card; g: a run of them (an hour of deals or jobs), counted under its own id (4.259.0).
            // more: the other items one card shows (the day's numbers, a site's updates): whoever saw the card saw them.
            watch(card, id, more = []) {
                if (!card || !card.dataset || typeof id !== 'string' || !/^[fg]:/.test(id) || sent.has(id)) return;
                const ids = more.filter((one) => typeof one === 'string' && /^[fg]:/.test(one) && one !== id);
                if (ids.length) rows.set(card, ids);
                card.dataset.feedId = id; io.observe(card);
            },
            flush,
        };
    }
    /** A card's numbers (4.259.0; the owner, 11-15: "why is there no view count on everything on the feed?"): every
     *  card shows its views, 0 included, like a post anywhere else (a live card shows who watched instead); likes and
     *  replies only when there are some. The views span carries its number, so seeing the card adds one in place. */
    function countsRow(n) {
        const watched = Number(n && n.watchers) > 0;
        const parts = [['views', 'eye', 'views'], ['watchers', 'eye', 'watched'], ['likes', 'heart', 'likes'], ['comments', 'reply', 'replies']]
            .filter(([k]) => Number(n && n[k]) > 0 || (k === 'views' && !watched));
        const row = h('span', 'ovfd-counts');
        parts.forEach(([k, g, word]) => {
            const v = Math.max(0, Number(n && n[k]) || 0);
            const s = h('span', k === 'views' ? 'ovfd-views' : '');
            if (k === 'views') s.dataset.n = String(v);
            s.setAttribute('aria-label', `${num(v)} ${word}`); s.title = `${num(v)} ${word}`;
            s.append(glyph(g), document.createTextNode(count(v)));
            row.append(s);
        });
        return row;
    }
    /** The largest count among those the feed really knows (a number, 0 included); null when none is known. */
    function mostKnown(list) {
        let best = null;
        for (const v of list) {
            if (v == null || v === '' || typeof v === 'boolean') continue;
            const n = Number(v);
            if (Number.isFinite(n) && n >= 0 && (best == null || n > best)) best = n;
        }
        return best;
    }
    /** The person just saw this card: its views say one more (once a page, like the view the beacon sends). */
    function bumpViews(card) {
        const s = card && card.querySelector && (card.querySelector(':scope > .ovfd-acts .ovfd-views') || card.querySelector('.ovfd-views'));
        if (!s || s.dataset.bumped) return;
        const v = (Number(s.dataset.n) || 0) + 1;
        s.dataset.n = String(v); s.dataset.bumped = '1';
        s.hidden = false;
        s.setAttribute('aria-label', `${num(v)} ${v === 1 ? 'view' : 'views'}`); s.title = s.getAttribute('aria-label'); s.dataset.label = s.title;
        const place = s.querySelector('[data-ov-view-count]');
        if (place) {
            place.dataset.ovViews = String(v);
            // Before the shared count painter loads, keep the original, visible text in step too.
            if (place.lastChild && place.lastChild.nodeType === 3) place.lastChild.nodeValue = count(v);
        } else if (s.lastChild && s.lastChild.nodeType === 3) s.lastChild.nodeValue = count(v);
    }
    /** A length as people read it: 5203 → 1:26:43, 95 → 1:35; a length already written ("12:04") stays. */
    function lenOf(v) {
        const t = String(v == null ? '' : v).trim();
        if (!/^\d+(\.\d+)?$/.test(t)) return t.slice(0, 10);
        const n = Math.round(Number(t)); const hh = Math.floor(n / 3600), mm = Math.floor((n % 3600) / 60), ss = n % 60;
        return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
    }
    /** The Rundown's episodes (Live writes them from what streamers said): Network's kind `rundown`, or the older items
     *  that came as "System" with a "Rundown:" title. */
    function isRundown(c) { return c.kind === 'rundown' || (/^Rundown:\s*/i.test(String(c.title || '')) && (!c.actor || /^system$/i.test(String(c.actor.name || '')))); }
    /** The person behind a card (4.241.0): their name wears its effect (items.css; Inventory by subject where the page
     *  has items.js), their level and @handle beside it. "System" is nobody: the site speaks for itself. */
    const personOf = (c) => (c.actor && c.actor.name && !/^system$/i.test(String(c.actor.name)) ? c.actor : null);
    const FX = /^name-fx-[a-z]{2,24}$/;
    let itemsCss = false;
    let itemsJs = null;
    // Where this file came from, so a page that passes no o.sibling (Live's home feed) still finds items.js beside it.
    const SELF_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const besideMe = (o, name) => {
        if (o && typeof o.sibling === 'function') return o.sibling(name);
        if (!SELF_SRC) return null;
        try { return new URL(name, SELF_SRC).href; } catch { return null; }
    };
    /**
     * openvibe-shared items.js (and items.css) beside this file, once a page (4.438.0, the owner: "add name effects to
     * everything in feed across all websites and also the feed seen within the navbar menu, same universal … shared
     * system"): the feed's names carry data-ov-subject, but only a page that had loaded items.js itself drew what people
     * wear (Live's home did; the menu's Feed on every other site did not). → a promise that settles when it is there or not.
     */
    function loadItems(o) {
        if (itemsJs) return itemsJs;
        itemsJs = new Promise((done) => {
            const js = typeof document !== 'undefined' ? besideMe(o, 'items.js') : null;
            if (!js) { done(); return; }
            if (!itemsCss && !document.querySelector('link[data-ov-items-css]')) {
                itemsCss = true;
                const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = besideMe(o, 'items.css'); l.setAttribute('data-ov-items-css', ''); document.head.append(l);
            }
            // An items.js the page already has, the navbar's (#ov-items-loader) or one the page wrote itself, is waited
            // for, never loaded a second time (12-29: openvibe.community/pulse fetched it twice).
            if (root.OpenVibeItems) { done(); return; }
            const prev = document.querySelector('script[data-ov-items], script#ov-items-loader, script[src$="/items.js"], script[src*="/items.js?"]');
            if (prev) { prev.addEventListener('load', () => done(), { once: true }); prev.addEventListener('error', () => done(), { once: true }); setTimeout(done, 5000); return; }
            const sc = document.createElement('script'); sc.src = js; sc.async = true; sc.setAttribute('data-ov-items', '');
            sc.onload = () => done(); sc.onerror = () => done();
            document.head.append(sc);
        });
        return itemsJs;
    }
    function nameOf(c, actor, o) {
        const name = h('b', 'ovfd-name', String(actor.name || '').slice(0, 60));
        // 4.438.0 (the owner: "no need for the lowercase '@alex' under … have it use/read their display name formatting"):
        // the name as they set it; their @handle is its tooltip, not a second line.
        if (actor.handle && /^[A-Za-z0-9_.-]{1,40}$/.test(String(actor.handle))) name.title = `@${actor.handle}`;
        if (c.subject && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(String(c.subject))) name.setAttribute('data-ov-subject', String(c.subject));
        if (actor.fx && FX.test(String(actor.fx))) {
            name.classList.add('ov-fx', String(actor.fx));
            if (!itemsCss && typeof document !== 'undefined' && o && typeof o.sibling === 'function' && !document.querySelector('link[data-ov-items-css]')) {
                itemsCss = true;
                const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = o.sibling('items.css'); l.setAttribute('data-ov-items-css', ''); document.head.append(l);
            }
        }
        const line = h('span', 'ovfd-nameline'); line.append(name);
        const lv = Number(actor.level);
        if (Number.isInteger(lv) && lv > 0) { const b = h('span', 'ovfd-lvl', `Lv ${lv}`); b.setAttribute('aria-label', `level ${lv}`); line.append(b); }
        return line;
    }
    const KIND_WORD = { post: 'Post', pic: 'A picture', clip: 'Clip', video: 'Video', live: 'Live', meme: 'Meme', deal: 'Deals', work: 'Jobs', report: 'Report', game: 'Game', wiki: 'Wiki', news: 'News', poll: 'Poll' };
    /** Under a post, a picture, a clip or a video: reply (with the count), likes, and share. Never inside the card's link. */
    /** 4.250.0 (plan §AA.21; the owner: "it shouldn't bring you to a new page … seamless, like Facebook or Twitter … but
     *  you can also go to the actual forum post … icon buttons … replies"): a card's Comment opens its thread in a sheet
     *  over the menu, read and answered through the Frame (POST /api/frame/comments/resolve, GET …/threads/:id, POST
     *  …/threads/:id/comments, …/:id/votes → Community's comment threads). What people wrote is text, never markup. A card
     *  Community takes no comments for, or no answer: the post's own page, as before. */
    function cardRef(c) {
        const m = /^f:([a-z][a-z0-9-]{0,39}):([a-z][a-z0-9_-]{0,39}):([A-Za-z0-9._:~-]{1,160})$/.exec(String((c && c.id) || ''));
        return m ? { service: m[1], type: m[2], id: m[3] } : null;
    }
    // Network's Feed view-count identity (server/views/counts.js): use the source id,
    // not the display kind (e.g. video), or a run's first child's id.
    function feedViewRef(c) {
        const id = String((c && c.id) || '');
        const group = /^g:([A-Za-z0-9_.:-]{1,80})$/.exec(id);
        if (group) return 'feed:group:' + group[1];
        const ref = /^f:([a-z][a-z0-9-]{1,39}):([a-z][a-z0-9_]{1,39}):(.{1,200})$/.exec(id);
        if (!ref) return null;
        let [, service, kind, key] = ref;
        if (service === 'live' && (kind === 'recording' || kind === 'clip')) {
            service = 'media'; kind = kind === 'recording' ? 'vod' : 'clip';
        } else if (['pics', 'media-hub', 'media', 'download', 'video'].includes(service) &&
                   ['picture', 'pic', 'image', 'photo', 'file'].includes(kind)) {
            service = 'media'; kind = 'object';
        }
        return [service, kind, key].join(':');
    }
    // A display-only place for a count the Feed supplied. Never ask for missing
    // counts, attach another impression tracker, or expose creator-only counts.
    function viewPlace(el, c, value) {
        const ref = feedViewRef(c);
        if (!ref || !Number.isSafeInteger(value) || value < 0) return;
        const place = h('span', 'ovfd-view-place');
        place.dataset.ovViewCount = ref;
        place.dataset.ovViews = String(value);
        // The surrounding button/row owns the full accessible label and action.
        place.setAttribute('aria-hidden', 'true');
        place.append(...el.childNodes);
        el.append(place);
    }
    function commentSheet(c, url, o, onCount, inline = null) {
        const ref = cardRef(c);
        if (!ref || typeof fetch !== 'function') return false;
        feedStyles();
        const base = `${o.frameBase || FRAME}/comments`;
        const auth = () => (signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {});
        const old = inline ? inline.querySelector('.ovfd-inline') : document.querySelector('.ovfd-sheet-wrap'); if (old) { old.remove(); if (inline) return true; }
        const wrap = h('div', inline ? 'ovfd-inline' : 'ovfd-sheet-wrap');
        const scrim = h('div', 'ovfd-sheet-scrim');
        const sheet = h('section', 'ovfd-sheet'); sheet.setAttribute('role', inline ? 'region' : 'dialog'); if (!inline) sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', 'Comments');
        const head = h('div', 'ovfd-sheet-h');
        const title = h('b', 'ovfd-sheet-t', String(inline ? 'Replies' : c.title || 'Comments').replace(/\s+/g, ' ').slice(0, 140));
        const open = h('a', 'ovfd-sheet-ib'); open.href = url; open.setAttribute('aria-label', 'Open the post'); open.title = 'Open the post'; open.append(glyph('out'));
        const x = h('button', 'ovfd-sheet-ib'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close'; x.append(glyph('x'));
        head.append(title, open, x);
        const list = h('div', 'ovfd-sheet-list'); list.setAttribute('aria-live', 'polite');
        list.append(h('p', 'ovh-note', 'Loading the comments…'));
        const form = h('form', 'ovfd-sheet-f');
        const to = h('p', 'ovfd-sheet-to'); to.hidden = true;
        const box = h('textarea'); box.rows = 1; box.maxLength = 10000; box.setAttribute('aria-label', 'Your reply');
        box.placeholder = signedIn(o) ? 'Write a reply' : 'Sign in to reply'; box.disabled = !signedIn(o);
        const send = h('button', 'ovfd-sheet-send'); send.type = 'submit'; send.setAttribute('aria-label', 'Send'); send.title = 'Send'; send.append(glyph('go')); send.disabled = true;
        const err = h('p', 'ovfd-sheet-err'); err.hidden = true;
        const field = h('div', 'ovfd-sheet-field'); field.append(box, send);
        form.append(to, field, err);
        sheet.append(head, list, form); if (!inline) wrap.append(scrim); wrap.append(sheet); (inline || document.body).append(wrap);
        if (inline) {
            form.setAttribute('data-ovc-compose', ''); form.setAttribute('data-ovc-no-files', ''); form.setAttribute('action', `#reply-${c.id}`);
            box.setAttribute('data-ovt-text', ''); send.setAttribute('data-ovt-send', ''); err.setAttribute('data-ovt-note', '');
            const tools = h('div', 'ovt-c-tools'); tools.setAttribute('data-ovc-tools', ''); form.prepend(tools);
            const enhance = () => root.OpenVibeComposer && root.OpenVibeComposer.enhance(form);
            if (root.OpenVibeComposer) enhance();
            else { let script = document.getElementById('ov-composer-script'); if (!script) { script = h('script'); script.id = 'ov-composer-script'; script.src = new URL('ov-composer.js', CSS_SELF || location.href).href; document.head.append(script); } script.addEventListener('load', enhance, { once: true }); }
        }
        requestAnimationFrame(() => wrap.classList.add('is-in'));
        // The layer manager (OVSurfaces) dismisses its top layer on Escape, in the capture phase and before any listener added
        // later: the sheet joins it, so Escape (and a swipe down) closes the sheet alone, never the menu under it. Its own
        // Escape listener ran second, and a slow machine closed both (macOS CI, 11-14 … 11-17; reproduced at 6x CPU).
        const S = typeof window !== 'undefined' ? window.OVSurfaces : null;
        let shut = false;
        // The wrapper holds the scrim and the sheet: promoting the wrapper keeps the dock/centre flex layout and the
        // outside-click scrim above the page, while the sheet itself stays its own swiping/translating element.
        const layer = !inline && S && typeof S.sheet === 'function' ? S.sheet({ el: sheet, header: head, body: list, close: () => close(true), promoteEl: wrap }) : null;
        const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
        const close = (fromLayer) => {
            if (shut) return; shut = true;
            document.removeEventListener('keydown', esc, true);
            if (layer) { if (fromLayer !== true) layer.close(); layer.destroy(); }
            wrap.classList.remove('is-in'); wrap.classList.add('is-leaving'); setTimeout(() => wrap.remove(), 200);
        };
        if (layer) layer.open(); else if (!inline) document.addEventListener('keydown', esc, true);
        scrim.addEventListener('click', () => close()); x.addEventListener('click', () => close());
        box.addEventListener('input', () => { send.disabled = !box.value.trim(); box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight, 160)}px`; });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!send.disabled) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); } });
        let thread = null, parent = null, total = 0, readRevision = 0, sending = false, readWhileSending = false;
        const replyTo = (m) => { parent = m; to.hidden = false; to.textContent = ''; const name = String(ovAccountLabel(m) || ovAccountLabel(m.author) || 'them').slice(0, 60); to.append(h('span', '', `Replying to ${name}`)); const un = h('button', 'ovfd-sheet-un', 'Cancel'); un.type = 'button'; un.addEventListener('click', () => { parent = null; to.hidden = true; }); to.append(un); box.focus(); };
        function row(m, nested) {
            const li = h('article', `ovfd-cm${nested ? ' is-reply' : ''}`);
            const face = h('span', 'ovfd-cm-face');
            const av = m.author && typeof m.author.avatar_url === 'string' && /^https:\/\//.test(m.author.avatar_url) ? m.author.avatar_url : '';
            const name = String(ovAccountLabel(m) || ovAccountLabel(m.author) || 'Someone').slice(0, 60);
            if (av) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = av; img.onerror = () => { img.remove(); face.textContent = name.charAt(0).toUpperCase(); }; face.append(img); }
            else face.textContent = name.charAt(0).toUpperCase();
            const body = h('div', 'ovfd-cm-b');
            const top = h('div', 'ovfd-cm-top');
            const meta = h('small'), time = timeEl(m.created_at, { relative: true });
            if (time) meta.append(time);
            top.append(h('b', '', name), meta);
            const text = h('p', 'ovfd-cm-t', m.deleted ? 'Deleted' : String(m.message || '').slice(0, 10000));
            if (m.deleted) text.classList.add('is-gone');
            const acts = h('div', 'ovfd-cm-acts');
            if (!m.deleted) {
                const like = h('button', `ovfd-cm-a${m.my_vote === 1 ? ' is-on' : ''}`); like.type = 'button';
                const score = Math.max(0, Number(m.upvotes != null ? m.upvotes : m.score) || 0);
                like.append(glyph('heart'), h('span', '', score ? count(score) : 'Like')); like.setAttribute('aria-pressed', String(m.my_vote === 1)); like.setAttribute('aria-label', 'Like');
                like.disabled = !signedIn(o);
                like.addEventListener('click', async () => {
                    const on = like.getAttribute('aria-pressed') !== 'true';
                    like.setAttribute('aria-pressed', String(on)); like.classList.toggle('is-on', on);
                    const n = Math.max(0, (Number(String(like.lastChild.textContent).replace(/\D/g, '')) || 0) + (on ? 1 : -1));
                    like.lastChild.textContent = n ? count(n) : 'Like';
                    try { await ovFetch(`${base}/${encodeURIComponent(m.id)}/votes`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() }, body: JSON.stringify({ value: on ? 1 : 0 }) }); } catch { /* stays as shown */ }
                });
                acts.append(like);
                if (!nested && signedIn(o)) { const rp = h('button', 'ovfd-cm-a'); rp.type = 'button'; rp.append(glyph('reply'), h('span', '', 'Reply')); rp.addEventListener('click', () => replyTo(m)); acts.append(rp); }
            }
            body.append(top, text, acts);
            li.append(face, body);
            const wrapRow = h('div', 'ovfd-cm-wrap'); wrapRow.__id = m.id; wrapRow.append(li);
            if (Array.isArray(m.replies) && m.replies.length) { const rs = h('div', 'ovfd-cm-replies'); m.replies.forEach((r) => rs.append(row(r, true))); wrapRow.append(rs); }
            return wrapRow;
        }
        const fallback = () => { if (inline) { list.textContent = ''; list.append(h('p', 'ovh-note', 'Comments could not load. Close and reopen to retry.')); return; } wrap.remove(); document.removeEventListener('keydown', esc, true); try { location.assign(`${url}#comments`); } catch { /* */ } };
        const loadComments = async (focus = false) => {
            const revision = ++readRevision, token = o.token;
            const current = () => revision === readRevision && token === o.token && wrap.isConnected && !shut;
            // A refresh while a reply is on its way leaves the box as the send left it (closed until the answer).
            box.disabled = !signedIn(o) || sending; box.placeholder = signedIn(o) ? 'Write a reply' : 'Sign in to reply';
            try {
                const r = await ovFetch(`${base}/resolve`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() }, body: JSON.stringify({ ref }) });
                if (!current()) return;
                if (!r.ok) return fallback();
                // Network answers { created, thread: { id, … } } (Community's resolve). Read it there: the old read took the
                // id from the top, found none and left for the item's page on every card (the owner's phone, 12-12: the
                // comment button "doesn't work"; the tests' fakes answered a shape Network never sends).
                const got = await r.json();
                if (!current()) return;
                thread = got && got.thread && typeof got.thread === 'object' ? got.thread : null;
                if (!thread || !/^cth_/.test(String(thread.id || ''))) return fallback();
                const t = await ovFetch(`${base}/threads/${encodeURIComponent(thread.id)}?sort=old&limit=50`, { credentials: 'omit', headers: { Accept: 'application/json', ...auth() } });
                if (!current()) return;
                if (!t.ok) return fallback();
                const d = await t.json();
                if (!current()) return;
                const items = Array.isArray(d.comments) ? d.comments : [];
                total = Number(d.thread && d.thread.comment_count) || items.length;
                // Community counts the whole thread but lists one page of it: whether this count already holds the reply
                // on its way cannot be told from the rows, so its answer must not add to it.
                if (sending) readWhileSending = true;
                if (typeof onCount === 'function') onCount(total);
                list.textContent = '';
                if (!items.length) list.append(h('p', 'ovh-note ovfd-sheet-none', 'No comments yet. Say the first thing.'));
                items.forEach((m) => list.append(row(m)));
                const forum = d.thread && typeof d.thread.forum_url === 'string' && /^\/forum\//.test(d.thread.forum_url) ? `https://openvibe.community${d.thread.forum_url}` : '';
                if (forum) { open.href = forum; open.setAttribute('aria-label', 'Open the forum post'); open.title = 'Open the forum post'; }
                if (focus && signedIn(o)) box.focus({ preventScroll: true });
            } catch { if (current()) fallback(); }
        };
        loadComments(true);
        if (inline) inline.addEventListener('ov-achievement-refresh', () => { if (wrap.isConnected) loadComments(); });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const typed = box.value, message = typed.trim();
            if (!message || !thread || sending) return;
            // The reply goes where it was aimed when sent, whatever is picked while it travels.
            const aim = parent;
            ++readRevision; sending = true; readWhileSending = false;
            send.disabled = true; box.disabled = true; err.hidden = true;
            try {
                const r = await ovFetch(`${base}/threads/${encodeURIComponent(thread.id)}/comments`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() },
                    body: JSON.stringify({ message, ...(aim ? { parent_id: aim.id } : {}) }) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(j.detail || j.error || 'That did not send');
                const posted = j.comment && typeof j.comment === 'object' ? j.comment : j;
                // A read that started while the reply travelled may predate it: it no longer paints. A read that finished
                // already shows it (and counts it): the answer then adds no second row and no second count.
                ++readRevision;
                const shown = posted.id != null && [...list.querySelectorAll('.ovfd-cm-wrap')].some((w) => String(w.__id) === String(posted.id));
                if (!shown) {
                    const none = list.querySelector('.ovfd-sheet-none'); if (none) none.remove();
                    const mine = { username: o.user && o.user.username, display_name: (o.user && (ovAccountLabel(o.user))) || 'You', author: o.user ? { avatar_url: o.user.avatar_url } : null, created_at: new Date().toISOString(), my_vote: 0, upvotes: 0, ...posted, message: posted.message || message };
                    if (aim) {
                        const at = [...list.querySelectorAll('.ovfd-cm-wrap')].find((w) => String(w.__id) === String(aim.id));
                        let rs = at && at.querySelector(':scope > .ovfd-cm-replies');
                        if (at && !rs) { rs = h('div', 'ovfd-cm-replies'); at.append(rs); }
                        (rs || list).append(row(mine, !!rs));
                    } else list.append(row(mine));
                    // Counted once: only when no read painted during the send. After one that did, the count stays the read's
                    // (it may already hold this reply, e.g. past the 50 rows it lists) until the refresh below reads it again.
                    if (!readWhileSending) { total += 1; if (typeof onCount === 'function') onCount(total); }
                }
                // Only the text that was sent is cleared: a newer draft typed meanwhile stays.
                if (box.value === typed) { box.value = ''; box.style.height = ''; }
                if (parent === aim) { parent = null; to.hidden = true; }
                if (inline) refreshAchievements(c.id);
                list.scrollTop = list.scrollHeight;
            } catch (x2) { err.hidden = false; err.textContent = (x2 && x2.message) || 'That did not send. Try again.'; }
            sending = false;
            box.disabled = !signedIn(o); send.disabled = !box.value.trim();
            box.focus();
        });
        return true;
    }
    function actsOf(c, url, o = {}, { talk = true, viewCard = c } = {}) {
        const n = c.counts || {};
        const row = h('div', 'ovfd-acts');
        // 12-12 (the owner's phone: "use full width", "move views x comment share here", circling the icons in the corner):
        // one row under the card, views first, then comments, likes and share, each a cell of the row.
        // Separate cells at the left. A known zero waits for this person's view; an unknown count has no cell.
        const metric = (icon, value, label, extra = '') => {
            const b = h('button', `ovfd-act-b ovfd-act-views ovfd-act-metric ${extra}`.trim());
            b.type = 'button'; b.append(glyph(icon), document.createTextNode(count(value)));
            b.setAttribute('aria-label', label); b.title = label; b.dataset.label = label;
            b.addEventListener('click', () => { b.classList.add('is-showing'); setTimeout(() => b.classList.remove('is-showing'), 2400); });
            return b;
        };
        const shown = mostKnown([n.views]);
        const knownViews = shown != null;
        const seen = knownViews ? shown : 0;
        const live = n.watchers != null && Number.isFinite(Number(n.watchers)) ? Math.max(0, Number(n.watchers)) : 0;
        if (knownViews) {
            const vw = metric('eye', seen, `${num(seen)} ${seen === 1 ? 'view' : 'views'}`, 'ovfd-views');
            if (viewCard && viewCard.counts && viewCard.counts.views === seen) viewPlace(vw, viewCard, seen);
            vw.dataset.n = String(seen); vw.hidden = seen === 0; row.append(vw);
        }
        if (live) row.append(metric('people', live, `${num(live)} ${live === 1 ? 'person' : 'people'} watched it live`));
        // 12-12 (the owner's phone on an ended "went live" card: "live chat data + add chat replay"): its chat, from Network's
        // ended-stream analytics, a cell that opens the replay (Network points an ended stream's card at /replay/<id>,
        // where the chat replays beside the recording).
        const chats = Math.max(0, Number(n.chats) || 0);
        if (chats) {
            const ppl = Math.max(0, Number(n.chatters) || 0);
            const words = `${chats.toLocaleString('en-US')} chat message${chats === 1 ? '' : 's'}${ppl ? ` from ${num(ppl)} ${ppl === 1 ? 'person' : 'people'}` : ''}`;
            const ch = h('a', 'ovfd-act-b ovfd-act-chat');
            ch.href = url;
            const displayCount = chats >= 1000000 ? replayCount.format(chats) : count(chats);
            ch.append(glyph('chat'), document.createTextNode(displayCount));
            ch.setAttribute('aria-label', `${words}: the chat replay`); ch.title = `${words}: watch it with the chat`; row.append(ch);
        }
        // 12-11 (the owner: "just stick to just the icon and make it more compact in the corner"): an icon with the count
        // beside it, never a word; the card keeps its words for what it is.
        const reply = h('a', 'ovfd-act-b ovfd-reply'); reply.href = `${url}#comments`; reply.append(glyph('reply'), h('span', 'ovfd-act-n', Number(n.comments) > 0 ? count(n.comments) : ''));
        reply.setAttribute('aria-label', Number(n.comments) > 0 ? `${num(n.comments)} comments` : 'Comment'); reply.title = 'Comment';
        reply.addEventListener('click', (e) => {
            if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab, as asked
            if (commentSheet(c, url, o, (total) => { reply.lastChild.textContent = count(total); reply.setAttribute('aria-label', `${num(total)} comments`); }, Array.isArray(c.achievements) ? reply.closest('.ovfd-post') : null)) e.preventDefault();
        });
        if (talk) row.append(reply);
        // 4.456.0: a heart on every card that is one thing (likeButton); a card that is not keeps its likes as a number.
        if (talk && cardRef(c)) row.append(likeButton(c, o));
        else if (Number(n.likes) > 0) { const lk = h('span', 'ovfd-act-b is-static'); lk.append(glyph('heart'), h('span', 'ovfd-act-n', count(n.likes))); lk.setAttribute('aria-label', `${num(n.likes)} likes`); row.append(lk); }
        const sh = h('button', 'ovfd-act-b'); sh.type = 'button'; sh.append(glyph('share'));
        sh.setAttribute('aria-label', 'Share'); sh.title = 'Share';
        sh.addEventListener('click', async () => {
            const data = { title: String(c.title || '').slice(0, 120), url };
            try { if (typeof navigator.share === 'function') { await navigator.share(data); return; } } catch { return; }
            // No share sheet (most computers): the link is copied, and the button says so for a moment.
            let ok = false;
            try { ok = window.OVCompat ? await window.OVCompat.copy(url) : (navigator.clipboard ? (await navigator.clipboard.writeText(url), true) : false); } catch { ok = false; }
            sh.title = ok ? 'Link copied' : 'Copy did not work here'; sh.classList.toggle('is-done', ok);
            setTimeout(() => { sh.title = 'Share'; sh.classList.remove('is-done'); }, 1800);
        });
        row.append(sh);
        return row;
    }
    const SOCIAL = new Set(['post', 'pic', 'clip', 'video', 'meme', 'rundown']);
    // 12-11 (the owner: "the feed also, you should be able to comment on things, like if you can comment on shit on
    // Facebook … interconnected with the openvibe.community and, like, the forum"): every card that is one thing (a news
    // story, a stream, a game, a wiki page, a job, a deal, a blog post) has the reply and share row a post has. Its thread
    // is the item's own (Network opens it for any public item, Network #1337) and, on the forum, a thread on Around
    // OpenVibe (Community #571). 4.456.0: every card has the row (withTalk); a run or the site's numbers have their views
    // and share, and the comments and heart of the thing they show first (withActs).
    // Destinations are navigation only. Sharing an object requires its owning service's public reference.
    function profilePicture(c) {
        return /^f:network:avatar:/.test(String(c.id || ''))
            && /^https:\/\/openvibe\.pics\/faces\/med_[0-9A-Za-z]{26}$/.test(String(c.url || ''));
    }
    function pictureDestinations(c) {
        const row = h('nav', 'ovfd-destinations'); row.setAttribute('aria-label', 'Explore this picture');
        const link = (label, url) => { const a = h('a', '', label); a.href = url; row.append(a); };
        if (profilePicture(c)) {
            // No source image is passed without a separate, explicit reuse permission.
            link('Make one like it', 'https://openvibe.studio/photo');
            if (/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(String(c.subject || ''))) link('More by them', `https://openvibe.pics/new-faces?by=${c.subject}`);
        } else {
            const destination = { pic: 'pics', meme: 'meme', video: 'video', clip: 'video', deal: 'deals', paste: 'community', news: 'news' }[c.kind];
            if (!destination) return null;
            let host; try { host = new URL(c.url).hostname; } catch { return null; }
            if (host === `openvibe.${destination}` || (c.kind === 'deal' && host === 'openvibe.coupons')) return null;
            row.setAttribute('aria-label', 'Explore more');
            link(`More on OpenVibe.${destination[0].toUpperCase() + destination.slice(1)}`, `https://openvibe.${destination}/`);
        }
        return row.children.length ? row : null;
    }
    function withTalk(el, c, url, o, kind) {
        if (!el) return el;
        // 4.456.0 (the owner: "the community posts need the comment and share and other buttons, like ideally everything in
        // feed has that"): every card has the row now; one that is not one thing (a run, a site's numbers) has its views and
        // share, and its comments and heart go to the thing it shows first (withActs).
        if (!cardRef(c)) return withActs(el, c, url, o);
        // Its views are the row's first cell now (12-12): not said again inside the card.
        if (el.querySelectorAll) el.querySelectorAll('.ovfd-act-views, .ovfd-counts .ovfd-views, .ovfd-counts [aria-label$="watched"]').forEach((v) => { const box = v.parentElement; v.remove(); if (box && box.classList.contains('ovfd-counts') && !box.children.length) box.remove(); });
        const line = el.classList && el.classList.contains('ovfd-act');
        const post = h('article', `ovfd-post ovfd-k-${kind.replace(/[^a-z]/g, '')}${line ? ' is-line' : ''}${isBlogPost(c) ? ' ovfd-blog' : ''}`);
        post.append(el, actsOf(c, url, o));
        const destinations = pictureDestinations(c); if (destinations) post.append(destinations);
        return post;
    }
    /**
     * 4.456.0: the row under a card that is not one thing (a run of deals, a run of posts, the updates, the site's numbers):
     * its views and share, and the comments and heart of the item it shows first, when that item is one thing.
     */
    function withActs(el, c, url, o) {
        if (!el) return el;
        const items = c && c.group && Array.isArray(c.group.items) ? c.group.items : [];
        const focus = items.find((x) => cardRef(x)) || null;
        // A known zero is a count (it waits for the first look); no known count at all stays none, so the row omits it.
        // A real Network group has its own public count. A client-made run
        // still shows the most any item has, without pretending it names one item.
        const ownViews = c.counts && c.counts.views;
        const runViews = /^g:/.test(String(c.id || '')) && Number.isSafeInteger(ownViews) && ownViews >= 0
            ? ownViews : mostKnown([ownViews, focus && focus.counts && focus.counts.views]);
        const target = focus ? { ...focus, counts: { ...(focus.counts || {}), ...(runViews != null ? { views: runViews } : {}) } } : { ...c, id: '' };
        const post = h('article', `ovfd-post ovfd-k-${String(c.kind || 'post').replace(/[^a-z]/g, '')} is-run${isBlogPost(c) ? ' ovfd-blog' : ''}`);
        if (el.querySelectorAll) el.querySelectorAll(':scope > .ovfd-counts .ovfd-views').forEach((v) => { const box = v.parentElement; v.remove(); if (box && !box.childElementCount) box.remove(); });
        post.append(el, actsOf(target, url, o, { talk: !!focus, viewCard: c }));
        const destinations = pictureDestinations(c); if (destinations) post.append(destinations);
        return post;
    }
    // The likes a person gave on this page (card id → { on, n, viewer }), so a card drawn again (the menu's feed, then the
    // page's) says the same, for the same viewer only. `likeEras` counts each card id's refusals: a like answer that
    // started before one belongs to the card that was refused and is dropped, never kept for the card made public again.
    const likedHere = new Map();
    const likeEras = new Map();
    const likeViewers = new WeakMap();   // each heart → the viewer it was drawn for
    const keptLike = (key, viewer) => { const kept = likedHere.get(key); return kept && viewer && kept.viewer === viewer ? kept : null; };
    /** A burst of little hearts from a button (4.456.0): Calm moves them less, Off draws none. */
    function burst(btn) {
        if (typeof document === 'undefined') return;
        const motion = document.documentElement.getAttribute('data-ov-motion');
        if (motion === 'off') return;
        btn.classList.remove('is-pop'); void btn.offsetWidth; btn.classList.add('is-pop');
        for (let i = 0; i < 7; i++) {
            const s = h('span', 'ovfd-spark'); s.setAttribute('aria-hidden', 'true');
            s.style.setProperty('--a', `${Math.round(i * (360 / 7) + Math.random() * 20)}deg`);
            s.style.setProperty('--d', `${16 + Math.round(Math.random() * 10)}px`);
            btn.append(s);
            setTimeout(() => s.remove(), 700);
        }
    }
    /**
     * 4.456.0 (the owner: "add a like / rating feature like lots of sites and platforms … for more user interaction and
     * engagement … sdk/api enabled"): a heart that is the item's rating in its own Community thread, beside its comments
     * (the thread's section reaction `item`: 1, or 0 to take it back; GET …/section-reactions gives every count). Signed
     * out it opens the sign-in. The number moves at once and goes back if Community does not take it.
     */
    function likeButton(c, o) {
        const ref = cardRef(c);
        const key = String(c.id || '');
        const kept = keptLike(key, o.token);
        let on = kept ? kept.on : (c.liked === true || Number(c.counts && c.counts.liked) > 0);
        let total = kept ? kept.n : Math.max(0, Number(c.counts && c.counts.likes) || 0);
        let busy = false;
        const b = h('button', 'ovfd-act-b ovfd-like'); b.type = 'button'; likeViewers.set(b, o.token);
        const n = h('span', 'ovfd-act-n');
        b.append(glyph('heart'), n);
        const paint = () => {
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            n.textContent = total > 0 ? count(total) : '';
            b.setAttribute('aria-label', `${on ? 'Liked' : 'Like'}${total ? `, ${num(total)} ${total === 1 ? 'like' : 'likes'}` : ''}`);
            b.title = on ? 'Liked (press again to take it back)' : 'Like';
        };
        paint();
        b.addEventListener('click', async (e) => {
            e.preventDefault(); e.stopPropagation();
            if (busy || !ref) return;
            if (!signedIn(o)) {
                const login = typeof document !== 'undefined' && document.getElementById('openvibe-login-btn');
                if (login && typeof login.click === 'function') login.click();
                b.title = 'Sign in to like';
                return;
            }
            busy = true;
            const was = { on, total };
            const viewer = o.token, at = likeEras.get(key) || 0;
            on = !on; total = Math.max(0, total + (on ? 1 : -1)); paint();
            if (on) burst(b);
            const base = `${o.frameBase || FRAME}/comments`;
            const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${o.token}` };
            try {
                const r = await ovFetch(`${base}/resolve`, { method: 'POST', credentials: 'omit', headers, body: JSON.stringify({ ref }) });
                const body = r.ok ? await r.json() : null;
                const thread = body && (body.thread || body);
                if (!thread || !/^cth_/.test(String(thread.id || ''))) throw new Error('no thread');
                const v = await ovFetch(`${base}/threads/${encodeURIComponent(thread.id)}/section-reactions`, { method: 'POST', credentials: 'omit', headers,
                    body: JSON.stringify({ section_id: 'item', value: on ? 1 : 0 }) });
                if (!v.ok) throw new Error(String(v.status));
                // Changed while it waited (another account, or the card refused since): this answer says nothing now.
                if (o.token !== viewer || (likeEras.get(key) || 0) !== at) return;
                likedHere.set(key, { on, n: total, viewer });
                if (Array.isArray(c.achievements)) refreshAchievements(c.id);
            } catch {
                on = was.on; total = was.total; paint();
                b.title = 'That did not go through: try again';
            } finally { busy = false; }
        });
        return b;
    }
    // One rendering for the feed, Quest, Chat and Community. Discussion stays in Community.
    const achievementCards = new Set();
    let achievementStream = null;
    function refreshAchievements(id) {
        for (const entry of achievementCards) {
            if (!entry.el.isConnected) { achievementCards.delete(entry); continue; }
            if (!id || entry.id === id) entry.refresh();
        }
    }
    function watchAchievements() {
        if (achievementStream || typeof root.EventSource !== 'function' || document.hidden) return;
        achievementStream = new root.EventSource('https://openvibe.events/realtime/stream?topics=community.achievement.changed,quest.completed');
        achievementStream.onmessage = (message) => {
            let event; try { event = JSON.parse(message.data).event; } catch { return; }
            if (!event || event.visibility !== 'public') return;
            const p = event.payload || {};
            if (event.source === 'community' && event.event_type === 'community.achievement.changed' && p.ref) refreshAchievements(`f:${p.ref.service}:${p.ref.type}:${p.ref.id}`);
            if (event.source === 'quest' && event.event_type === 'quest.completed' && p.group_id) {
                for (const entry of achievementCards) if (entry.id === `f:quest:achievement:${p.group_id}`) entry.grow(p.achievement);
            }
        };
        achievementStream.addEventListener('gap', () => refreshAchievements());
        achievementStream.onopen = () => refreshAchievements();
    }
    // Hooked when the first achievement card is made, so a page (or a stubbed test) without one adds no listener.
    let achievementHooks = false;
    function hookAchievements() {
        if (achievementHooks) return; achievementHooks = true;
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && achievementStream) { achievementStream.close(); achievementStream = null; }
            else if (!document.hidden && achievementCards.size) { watchAchievements(); refreshAchievements(); }
        });
        root.addEventListener('openvibe-auth-changed', () => refreshAchievements());
    }
    // A completion id is not the quest's slug. Only the public Quest route can name an emblem on the fixed proxy.
    function questEmblem(item) {
        if (item.kind !== 'quest') return undefined;
        try {
            const target = new URL(item.url);
            if (target.origin !== 'https://openvibe.quest' || target.username || target.password) return undefined;
            const match = /^\/quests\/([a-z0-9-]{1,80})\/?$/.exec(target.pathname);
            if (!match) return undefined;
            return location.origin === 'https://openvibe.quest'
                ? `https://openvibe.quest/quests/${match[1]}/badge.svg?shape=square`
                : ovNetworkUrl(`https://openvibe.network/api/v1/feed/badges/quests/${match[1]}.svg`);
        } catch { return undefined; }
    }
    const achievementReward = (value) => {
        const words = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
        if (/^Badge: /i.test(words)) return words.slice(7) + ' badge';
        if (/^Offers \d+(?:[.,]\d+)? OpenCoins$/i.test(words)) return words.slice(7) + ' offered';
        return words;
    };
    function achievementCard(c, options = {}) {
        // Main's rich-card rule (richAllowed): a card or achievement that is not public shows no named list, picture or reward.
        if (!richAllowed(c) || !Array.isArray(c.achievements) || !c.achievements.some(richAllowed)) return null;
        feedStyles(); hookAchievements();
        const o = { ...options };
        // Pages use the same Network viewer token as the menu. It is never sent to a third party.
        if (!Object.prototype.hasOwnProperty.call(options, 'token')) {
            Object.defineProperty(o, 'token', { get: () => root.OpenVibeNavbar?.viewerToken?.() || null });
            Object.defineProperty(o, 'user', { get: () => o.token ? {} : null });
        } else if (o.token && !o.user) o.user = {};
        const url = safe(c.url); if (!url) return null;
        const body = h('div', 'ovfd-achievement');
        const head = h('div', 'ovfd-head ovfd-achievement-head');
        const who = h('div', 'ovfd-who');
        const heading = h('h3');
        const meta = h('small', 'ovfd-achievement-meta');
        joinMeta(meta, [brandOf(c), timeEl(c.at, { relative: true, site: c.site_name || c.site })]);
        who.append(heading, meta); head.append(who);
        const list = h('div', 'ovfd-achievement-list');
        body.append(head, list);
        // Network's answer for this ref, once it has refused it (no longer public, deleted, or every achievement withheld):
        // the card keeps its place but no longer names anyone or anything, until a later read finds it public again.
        let withheld = false, avatarWithheld = false, headKey = null, face = null, sentence = null;
        const draw = () => {
            if (withheld) {
                // The new profile link, picture and name mark are just as private as the old title on refusal.
                if (face) face.remove(); face = null; headKey = null; sentence = null;
                heading.textContent = 'This achievement is no longer shared'; list.textContent = ''; return;
            }
            const items = c.achievements.filter(richAllowed);
            const name = c.actor && (c.actor.name || c.actor.display_name || c.actor.username);
            const actor = name ? { ...c.actor, name } : null;
            const subject = subjectOf(c), handle = actor && (actor.handle || actor.username);
            const profile = actor && (subject && profileIsPublic(actor) ? ovNetworkUrl(`https://openvibe.network/u/${subject}`)
                : /^[A-Za-z0-9_.-]{1,40}$/.test(String(handle || '')) ? ovNetworkUrl(`https://openvibe.network/@${encodeURIComponent(handle)}`) : null);
            const avatar = actor && !avatarWithheld ? safe(ovNetworkUrl(actor.avatar)) : null;
            const key = JSON.stringify([name, profile, avatar, actor?.fx, actor?.handle]);
            // Counts and rows may refresh without replacing the same person's picture or focusable link.
            if (headKey !== key) {
                if (face) face.remove();
                face = h(profile ? 'a' : 'span', 'ovfd-tile-wrap ovfd-achievement-face');
                if (profile) { face.href = profile; face.tabIndex = -1; }
                face.append(faceOf({ ...c, actor: actor ? { ...actor, avatar } : null }));
                const trophy = h('span', 'ovfd-badge ovfd-achievement-trophy'); trophy.append(glyph('trophy')); face.append(trophy);
                face.setAttribute('aria-hidden', 'true'); head.insertBefore(face, who);
                heading.textContent = '';
                if (actor) {
                    const person = h(profile ? 'a' : 'span', 'ovfd-achievement-person');
                    if (profile) person.href = profile;
                    person.append(nameOf(c, { ...actor, level: null }, o)); heading.append(person);
                }
                sentence = h('span', 'ovfd-achievement-sentence'); heading.append(sentence);
                headKey = key;
            }
            sentence.textContent = c.kind === 'quest' ? `${name ? '' : 'A member'} finished ${items.length === 1 ? 'a quest' : `${items.length} quests`}`
                : (name ? ` · ${c.title}` : c.title);
            const expanded = !!list.querySelector('details[open]');
            list.textContent = '';
            const itemRow = (item) => {
                const target = safe(item.url);
                const row = h(target ? 'a' : 'div', 'ovfd-achievement-item');
                if (target) row.href = target;
                // Which completion a row is, so a page that folds later ones in (Chat's Global card) can tell them apart.
                if (item.id) row.dataset.ovAchievementId = String(item.id).slice(0, 120);
                const sign = h('span', 'ovfd-achievement-sign'), fallback = glyph(item.kind === 'item' ? 'gift' : 'star');
                sign.append(fallback); sign.setAttribute('aria-hidden', 'true');
                const emblem = questEmblem(item);
                const picture = emblem === undefined ? safe(item.image) : emblem;
                if (picture && (emblem !== undefined || /^https:/.test(picture))) {
                    const img = mediaImage(picture, 1);
                    img.onload = () => { fallback.setAttribute('hidden', ''); };
                    img.onerror = () => { img.remove(); fallback.removeAttribute('hidden'); };
                    sign.append(img);
                }
                const info = h('span', 'ovfd-achievement-info');
                // A single level/item already has its title in the heading.
                const titled = c.kind === 'quest' || items.length > 1 || item.title !== c.title;
                if (titled) {
                    const title = h('b', 'ovfd-achievement-title', String(item.title || '').slice(0, 200)); title.title = title.textContent; info.append(title);
                }
                const earned = (Array.isArray(item.rewards) ? item.rewards : []).slice(0, 8).map(achievementReward).filter(Boolean);
                const words = earned.join(' · ');
                if (words) { const rewards = h('small', 'ovfd-achievement-rewards', words); rewards.title = words; info.append(rewards); }
                row.append(sign, info);
                if (target) {
                    const action = item.kind === 'quest' ? 'Try it' : 'View';
                    const go = h('span', 'ovfd-achievement-try', action);
                    go.append(glyph('chev')); go.setAttribute('aria-hidden', 'true'); row.append(go);
                    // The link's name says what the row shows: its title (even when only the card's heading draws it),
                    // what it gave and what a press does.
                    row.setAttribute('aria-label', `${item.title || c.title || 'Achievement'}: ${[...earned, action].join(', ')}`);
                }
                return row;
            };
            items.slice(0, 3).forEach((item) => list.append(itemRow(item)));
            if (items.length > 3) { const more = h('details'); more.open = expanded; more.append(h('summary', '', `and ${items.length - 3} more`)); items.slice(3).forEach((item) => more.append(itemRow(item))); list.append(more); }
        };
        draw();
        const el = withTalk(body, c, url, o, c.kind || 'quest');
        el.classList.add('ovfd', 'ovfd-achievement-card');
        // A refusal clears everything the public card had mounted: its names, its open discussion (rows, forum link, draft
        // box) and its action row with the counts it read. Any read still on its way belongs to the old card (`era`) and
        // paints nothing; only a later public read builds the row again, from that read's own counts.
        let era = 0;
        const born = o.token;   // c.liked, if the item came with one, is this viewer's
        const withhold = () => {
            const key = String(c.id || '');
            withheld = true; avatarWithheld = true; era += 1; c.achievements = []; c.counts = {}; delete c.liked;
            // The compact ref answer confirms the public achievements, not a fresh avatar. After a refusal,
            // show initials until fresh card data supplies the picture again; never restore the old picture.
            likedHere.delete(key); likeEras.set(key, (likeEras.get(key) || 0) + 1);
            el.querySelectorAll('.ovfd-inline, .ovfd-acts').forEach((x) => x.remove());
            draw();
        };
        let busy = false, pending = false;
        const refresh = async () => {
            if (busy) { pending = true; return; } busy = true;
            try {
                const token = o.token, at = era;
                const current = () => el.isConnected && o.token === token && era === at && !withheld;
                // Another account since the heart was drawn: it says nothing of the old viewer's like, even if Community
                // does not answer now.
                const heart = el.querySelector('.ovfd-like');
                if (heart && likeViewers.get(heart) !== token) {
                    if (token !== born) { delete c.liked; if (c.counts) delete c.counts.liked; }
                    heart.replaceWith(likeButton(c, o));
                }
                const headers = { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
                const base = `${o.frameBase || FRAME}/comments`;
                const ref = cardRef(c);
                // Every achievement card (a Quest group, a Games level or unlock, an Inventory item) is read again from
                // Network's public ref: 404 is its answer for anything withdrawn, made private or whose person is gone.
                // That answer is sent without a token, so it clears the card even after an account switch or once the card
                // has left the page. A failed read (5xx, no network) is not a refusal: the last confirmed card stays.
                const canonical = ref ? await ovFetch(`https://openvibe.network/api/v1/feed/items/ref?${new URLSearchParams(ref)}`, { credentials: 'omit', cache: 'no-store' }) : null;
                const refused = !!canonical && [403, 404, 410].includes(canonical.status);
                const item = canonical?.ok ? (await canonical.json())?.item : null;
                if (refused || (item && !richAllowed(item))) { withhold(); return; }
                if (item && Array.isArray(item.achievements) && item.achievements.length) {
                    const merged = [...new Map([...(withheld ? [] : c.achievements), ...item.achievements].map((a) => [a.id, a])).values()].slice(0, 100);
                    if (!merged.some(richAllowed)) { withhold(); return; }
                    if (el.isConnected && o.token === token && era === at) {
                        const back = withheld;
                        withheld = false; c.achievements = merged;
                        // After a refusal the old actor (handle, name mark, picture, privacy) was never confirmed again: the
                        // ref answer confirms only who (`by`) and the stable subject, so a restored card draws just those until
                        // fresh card data brings the rest.
                        if (back) {
                            c.actor = item.by ? { name: String(item.by) } : null;
                            const confirmed = subjectOf(item); if (confirmed) c.subject = confirmed;
                        } else if (item.by) c.actor = { ...c.actor, name: item.by };
                        draw();
                        if (back && !el.querySelector(':scope > .ovfd-acts')) body.after(actsOf(c, url, o));
                    }
                }
                if (withheld) return;
                const res = await ovFetch(`${base}/resolve`, { method: 'POST', credentials: 'omit', headers, body: JSON.stringify({ ref: cardRef(c) }) });
                if (!res.ok) return;
                const data = await res.json(); const thread = data.thread;
                if (!current() || !thread || !/^cth_/.test(thread.id)) return;
                const reply = el.querySelector('.ovfd-reply'); const n = Number(thread.comment_count) || 0;
                if (reply) { reply.lastChild.textContent = n ? count(n) : ''; reply.setAttribute('aria-label', n ? `${num(n)} comments` : 'Comment'); }
                const votes = await ovFetch(`${base}/threads/${encodeURIComponent(thread.id)}/section-reactions`, { credentials: 'omit', headers });
                if (votes.ok) {
                    const v = (await votes.json()).sections?.item || {}; const total = Number(v.up) || 0;
                    if (!current()) return;
                    c.counts = { ...c.counts, likes: total, comments: n }; likedHere.set(String(c.id), { on: v.mine === 1, n: total, viewer: token });
                    const old = el.querySelector('.ovfd-like'); if (old) old.replaceWith(likeButton(c, o));
                }
                if (current()) el.dispatchEvent(new Event('ov-achievement-refresh'));
            } catch { /* A failed read leaves the last confirmed counts; a reconnect retries. */ }
            finally { busy = false; if (pending) { pending = false; refresh(); } }
        };
        el.addEventListener('ov-achievement-data', (event) => {
            const next = event.detail;
            if (withheld || next?.id !== c.id || !Array.isArray(next.achievements)) return;
            // The same rule as a new card: data that is not public, or names nothing public, withholds this one.
            if (!richAllowed(next) || !next.achievements.some(richAllowed)) { withhold(); return; }
            c.achievements = next.achievements.slice(0, 100); c.actor = next.actor; avatarWithheld = false; draw();
        });
        // A completion that arrives after Network refused the group does not bring its names back; only a public read does.
        achievementCards.add({ el, id: c.id, refresh, grow: (item) => { if (!withheld && item && c.achievements.length < 100 && !c.achievements.some((x) => x.id === item.id)) { c.achievements.push(item); draw(); } } });
        // The caller inserts the returned node synchronously.
        setTimeout(() => { if (el.isConnected) { refresh(); watchAchievements(); } }, 0);
        return el;
    }
    function enhanceAchievements(scope = document) {
        if (!scope || typeof scope.querySelectorAll !== 'function') return;
        scope.querySelectorAll('[data-ov-achievement-card]').forEach((host) => {
            if (host.dataset.ovAchievementReady) return;
            let card; try { card = JSON.parse(host.getAttribute('data-ov-achievement-card')); } catch { return; }
            if (!card || !Array.isArray(card.achievements) || !card.achievements.length) return;
            const el = achievementCard(card); if (!el) return;
            host.dataset.ovAchievementReady = '1'; host.replaceChildren(el);
        });
    }
    if (typeof document.addEventListener === 'function') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhanceAchievements()); else if (document.querySelector?.('[data-ov-achievement-card]')) setTimeout(() => enhanceAchievements(), 0);
        document.addEventListener('ov:boost:load', () => enhanceAchievements());
    }
    const storyCard = (c, kind) => ['wiki', 'news', 'article'].includes(kind) || isBlogPost(c);
    const cleanFact = (v, max = 80) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
    const photoKind = (kind) => kind === 'pic' || kind === 'meme' || kind === 'avatar' || kind === 'banner';
    function imageRatio(media, kind, rich = true) {
        const r = Number(media?.ratio), photo = rich && (photoKind(kind) || (kind === 'post' && !media?.length && !media?.preview));
        return Number.isFinite(r) && r > 0 ? Math.max(photo ? .25 : .8, Math.min(photo ? 4 : 1.91, r)) : (photo || kind === 'pic' || kind === 'meme' ? 1 : 16 / 9);
    }
    let imageObserver = null;
    const attachedImages = new WeakSet();
    // Media's object and thumbnail routes accept width and format. Leave other
    // hosts alone: their query strings may be signed or have different meaning.
    function feedImageSize(src, width) {
        try {
            const u = new URL(src);
            if (u.hostname !== 'openvibe.media' || !/^\/(?:o|t)\//.test(u.pathname) || !/^https:$/.test(u.protocol)) return src;
            u.searchParams.set('w', String(Math.max(32, Math.min(1280, Math.ceil(width / 32) * 32))));
            u.searchParams.set('fmt', 'webp');
            return u.href;
        } catch { return src; }
    }
    function mediaImage(url, ratio) {
        const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        img.width = Math.max(1, Math.round(1000 * ratio)); img.height = 1000;
        // Native lazy-loading can ask for several screens of art on a wide
        // masonry feed. Keep the known frame, but ask only as it becomes visible.
        if (typeof IntersectionObserver !== 'function') { img.src = feedImageSize(url, 640); return img; }
        img.dataset.ovfdSrc = url; img.classList.add('ovfd-awaiting-image');
        imageObserver = imageObserver || new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
            if (target.isConnected) attachedImages.add(target);
            else if (attachedImages.has(target)) { imageObserver.unobserve(target); return; }
            if (!isIntersecting || !target.isConnected || !target.dataset.ovfdSrc) return;
            const src = target.dataset.ovfdSrc; delete target.dataset.ovfdSrc; imageObserver.unobserve(target);
            const drawn = target.getBoundingClientRect().width || target.parentElement?.getBoundingClientRect().width || 320;
            target.src = feedImageSize(src, drawn * Math.min(root.devicePixelRatio || 1, 2)); target.classList.remove('ovfd-awaiting-image');
        }), { rootMargin: '0px', threshold: .01 });
        imageObserver.observe(img); return img;
    }
    function richFacts(c, kind, story) {
        if (!richAllowed(c)) return null;
        const line = h('span', 'ovfd-rich-facts');
        const fact = (text) => { if (text) line.append(h('span', 'ovfd-rich-fact', text)); };
        const numeric = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
        const site = String(c.site || '');
        if (story) {
            if (numeric(c.read_minutes) && c.read_minutes > 0) fact(`${Math.ceil(c.read_minutes)} min read`);
            else if (cleanFact(c.text, 500)) fact('<1 min excerpt'); // This is the 280-char excerpt, never a guess at the whole page.
            const names = Array.isArray(c.source_sites) ? [...new Set(c.source_sites.filter(x => typeof x === 'string' && SITE_ID.test(x)))].slice(0, 4) : [];
            names.forEach((name) => { const mark = h('span', 'ovfd-rich-source'); mark.append(siteIcon(name, 14), document.createTextNode(cap(name.replace(/-/g, ' ')))); line.append(mark); });
        } else if (kind === 'game' || site === 'games') { if (numeric(c.score)) fact(`Score ${num(c.score)}`); }
        else if (kind === 'tool' || site === 'tools') fact('Tool');
        else if (kind === 'deal') {
            const p = c.price;
            if (p && numeric(p.amount) && /^[A-Z]{3}$/.test(String(p.currency || ''))) {
                try { fact(p.amount === 0 ? 'Free' : new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency }).format(p.amount)); } catch { /* never invent a currency */ }
            }
            fact(cleanFact(c.store, 60));
        } else if (kind === 'paste') fact(cleanFact(c.language, 40) || 'Paste');
        else if (kind === 'track' || site === 'music') { fact('Track'); if (numeric(c.media?.length)) fact(lenOf(c.media.length)); }
        else if (kind === 'place' || site === 'places') fact(cleanFact(c.location_label, 60) || 'Place');
        else if (kind === 'avatar' || kind === 'banner' || kind === 'profile_picture') fact(kind === 'banner' ? 'Profile banner' : 'Profile picture');
        else if (kind === 'quest' || kind === 'badge') fact('Badge');
        // The address is supplied by the Feed; no preview fetch, query, or
        // metadata is inferred by visiting it. If Embeds is present, reuse its
        // passive link classification without constructing a second anchor.
        if (!story && kind !== 'deal') {
            const u = safe(c.url); const host = u ? new URL(u).hostname : '';
            if (host && !/(^|\.)openvibe\.|^openre\.stream$|^open\.shoes$/.test(host)) {
                const info = root.OVEmbeds?.linkInfo?.(u);
                fact(cleanFact(info?.sub, 60) || host);
            }
        }
        return line.childNodes.length ? line : null;
    }
    function richReply(c, kind) {
        if (!richAllowed(c) || !['post', 'chat', 'thread'].includes(kind)) return null;
        const reply = c.latest_reply;
        if (!reply || !richAllowed(reply) || !cleanFact(reply.text, 240)) return null;
        const box = h('span', 'ovfd-rich-reply');
        box.append(h('b', '', cleanFact(reply.by, 60) ? `Newest reply · ${cleanFact(reply.by, 60)}` : 'Newest reply'), h('span', '', cleanFact(reply.text, 240)));
        return box;
    }
    // A track gets a native player only when its already-approved media data
    // actually includes a first-party public audio source. Otherwise its card
    // opens the track; no guessed asset URL or automatic playback.
    function trackPlayer(post, c) {
        if (!post || !richAllowed(c) || !(c.kind === 'track' || c.site === 'music') || c.media?.audio_public !== true) return post;
        const url = safe(c.media.audio);
        if (!url || new URL(url).protocol !== 'https:' || new URL(url).hostname !== 'openvibe.media') return post;
        const audio = h('audio', 'ovfd-track-player'); audio.setAttribute('controls', ''); audio.setAttribute('preload', 'none'); audio.setAttribute('src', url);
        audio.setAttribute('aria-label', 'Play track');
        // One track at a time; a sound playing also stops a live picture that plays by itself (ov-card-preview.js).
        audio.addEventListener('play', () => { if (audioPlaying && audioPlaying !== audio) audioPlaying.pause(); audioPlaying = audio; });
        const done = () => { if (audioPlaying === audio) audioPlaying = null; };
        audio.addEventListener('pause', done); audio.addEventListener('ended', done);
        const footer = post.querySelector(':scope > .ovfd-acts'); post.insertBefore(audio, footer || null); return post;
    }
    function feedCard(c, o) {
        if (Array.isArray(c.achievements) && c.achievements.length) { const card = achievementCard(c, o); if (card) return card; }
        const kind = isRundown(c) ? 'rundown' : String(c.kind || 'post');
        const url = safe(c.url);
        if (!url) return null;
        // 4.456.0 (the owner, on an ended "went live" card: "so it doesnt look empty, add earliest thumbnail available from
        // that stream itself, have it update if empty at first"): a stream is a picture card, its first frame when there is
        // one (Network), the site's art until then, tried again as the frame arrives.
        // A blog post is a card of its own even without a cover (isBlogPost): never an activity line or an update row.
        const blogPost = isBlogPost(c);
        const rich = richAllowed(c), story = rich && storyCard(c, kind);
        const richChat = rich && kind === 'chat' && !!personOf(c) && !/^#\S+:\s*\d+ messages this hour$/.test(String(c.title || '')) && !!cleanFact(c.text, 500);
        if (ACTS.has(kind) && kind !== 'stream' && !blogPost && !(c.media && safe(c.media.thumb)) && !(story && cleanFact(c.text, 500)) && !richChat) return withTalk(activity(c), c, url, o, kind);
        if (kind === 'update' && !blogPost && !(c.media && safe(c.media.thumb))) {
            const a = h('a', 'ovfd-update'); a.href = url;
            const ic = h('span', 'ovh-ic'); ic.append(siteIcon(c.site || 'ov', 20));
            const sm = h('small', ''); joinMeta(sm, [brandOf(c), timeEl(c.at, { relative: true, site: c.site_name || c.site })]);
            const t = h('span', 'ovfd-update-txt'); t.append(h('b', '', String(c.title || '').slice(0, 160)), sm);
            a.append(ic, t); return withTalk(a, c, url, o, kind);
        }
        const coupon = kind === 'deal' && c.site === 'coupons';
        const couponRun = coupon && Array.isArray(c.group?.items) && c.group.items.length >= 2;
        // The run contains one real link per offer, never links inside a card-wide anchor.
        const picRun = rich && photoKind(kind) && reelShown(c).length >= 2;
        const a = h(couponRun || picRun ? 'div' : 'a', `ovfd-card ovfd-k-${kind.replace(/[^a-z]/g, '')}${coupon ? ' is-coupon' : ''}${blogPost ? ' ovfd-blog-a' : ''}${story ? ' ovfd-rich-story' : ''}`);
        if (!couponRun && !picRun) a.href = url;
        if (kind === 'rundown') a.setAttribute('aria-label', `The Rundown: ${String(c.title || '').replace(/^Rundown:\s*/i, '').slice(0, 160)}`);
        const head = h('span', 'ovfd-head');
        const face = h('span', 'ovfd-face');
        const av = personOf(c) && safe(c.actor.avatar);
        // No person behind it (the network's trending pictures, a report): the site's icon, not a "?".
        if (av && /^https:/.test(av)) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = feedImageSize(av, 96); img.onerror = () => { img.remove(); face.textContent = String((c.actor && c.actor.name) || '?').charAt(0).toUpperCase(); inkFace(face); }; face.append(img); }
        else if (!personOf(c)) { face.classList.add('is-site'); face.append(appFace(c.site || 'ov')); }
        else { face.textContent = String(c.actor.name || '?').charAt(0).toUpperCase(); inkFace(face); }
        const who = h('span', 'ovfd-who');
        const meta = h('small', '');
        let lifted = '';
        if (kind === 'rundown') {
            // 4.223.0 (the owner, 11-12: "the rundown should look visually distinct versus the live feeds"): its own face and
            // name, whom it is about, and its picture marked as the Rundown's.
            face.textContent = ''; face.className = 'ovfd-face is-rundown'; face.style.color = ''; face.append(glyph('page'));
            // feed.item@1 (Contracts 0.415.0): `subject` is a person's id, so whom it is about is its actor's name.
            const about = (c.subject && typeof c.subject === 'object' && c.subject.name ? String(c.subject.name) : '') || (c.actor && c.actor.name && !/^system$/i.test(String(c.actor.name)) ? String(c.actor.name) : '')
                || (/^Rundown:\s*([^:]{1,40}?)\s*(?:prep|:)/i.exec(String(c.title || '')) || [])[1] || '';
            who.append(h('b', '', 'The Rundown'));
            joinMeta(meta, [brandOf({ url: 'https://openvibe.live/rundown', site: 'live' }), cardTime(c), about ? `about ${about}` : 'from today’s streams']);
            a.classList.add('ovfd-k-rundown');
        } else if (personOf(c)) {
            const p = personOf(c);
            who.append(nameOf(c, p, o));
            const onPics = profilePicture(c);
            joinMeta(meta, [brandOf(onPics ? { ...c, url: 'https://openvibe.network/', site: 'network' } : c), onPics ? 'On OpenVibe.Pics' : '', cardTime(c)]);
        } else {
            // Nobody behind it (a site's own card, or a picture whose author the feed does not know yet): the site's name,
            // then what it is and when, never "Community · Community".
            who.append(h('b', '', String(c.label && !/^system$/i.test(String(c.label)) ? c.label : c.site_name || '').slice(0, 60)));
            // A report says its sentence beside its number (statOf); a member card says it here.
            const what0 = kind === 'member' ? String(c.text || '').slice(0, 60) : kind === 'report' ? '' : KIND_WORD[kind] || '';
            // 4.261.0 (the owner, 11-15, circling "Deals · Deals · 57 min ago"): the kind's word only when it adds something.
            const named = String(c.label && !/^system$/i.test(String(c.label)) ? c.label : c.site_name || '').trim().toLowerCase();
            const what = what0 && what0.toLowerCase() === named ? '' : what0;
            // 12-12 (the owner circling "Community / OpenVibe.Community · Post · 10 h ago"): the bold name is the site's,
            // so the line under it says what and when, not the site again. 4.456.0: that name is the site's brand.
            const siteNamed = named && named === String(c.site_name || '').trim().toLowerCase();
            // 4.47x (the owner, 12-19: the Deals card put "OpenVibe.Deals" first and its time left of the badge, the Report
            // card its title first and the site after it: "make it all consistent throughout each feed item"): every card
            // says what it is first, then the site (its chip), the time and the site's live line, in that order. A site's
            // own card lifts its headline ("34 new deals this hour") into the first line; it is not said twice below.
            const titleLimit = coupon ? 300 : 160;
            if (siteNamed && String(c.title || '').trim()) { lifted = String(c.title).trim().slice(0, titleLimit); who.replaceChildren(h('b', '', lifted)); }
            else if (siteNamed) { const bt = brandOf(c, { mark: false }); bt.classList.add('ovfd-brand-title'); who.replaceChildren(bt); }
            // "3 people joined today" counts accounts: OpenVibe.Report keeps those numbers, so its chip says where they live.
            const brandC = kind === 'member' ? { ...c, site: 'report', url: 'https://openvibe.report/' } : c;
            // Ask 44: the time right after the site, then the kind's word ("Jobs", "Post"), as every other card.
            joinMeta(meta, [siteNamed && !lifted ? '' : brandOf(brandC, { mark: false }), cardTime(c), what]);
            // The site's live line ("79 new deals today") lands here once the feed has it (siteLines, plan §AB.46).
            if (SITE_ID.test(String(c.site || ''))) meta.setAttribute('data-ovfd-site', String(c.site));
        }
        who.append(meta);
        head.append(face, who);
        // LIVE sits on the picture (12-11, the owner on a phone, "terrible design": in the head it squeezed the name and its
        // line until "@alex · openvibe.live · 2 min ago" broke into three columns); with no picture, after the name.
        let liveChip = null;
        if (kind === 'live' && c.live_now) { a.classList.add('is-on'); liveChip = h('span', 'ovfd-livechip', 'LIVE'); }
        a.append(head);
        const media = c.media || {};
        const thumb = safe(media.thumb);
        const reel = reelOf(c, a);
        if (reel) a.append(reel.reel);
        else if (thumb && /^https:/.test(thumb)) {
            const box = h('span', 'ovfd-media');
            const r = imageRatio(media, kind, rich);
            box.style.aspectRatio = String(r);
            if (blogPost) a.classList.add('ovfd-has-media');
            const img = mediaImage(thumb, r); box.append(img);
            // A picture that does not load leaves no empty frame (11-14, the owner: "broken images").
            img.onerror = () => {
                if (!['clip', 'video', 'live', 'stream'].includes(kind)) { box.classList.add('is-broken'); a.classList.remove('ovfd-has-media'); return; }
                box.classList.add('is-empty'); mediaArt(box, c.site);
                // A stream's first frame may not be there yet: asked again a few times, and drawn when it comes.
                const tries = Number(img.dataset.tries || 0);
                if ((kind === 'stream' || kind === 'live') && tries < 3) {
                    setTimeout(() => { if (!img.isConnected) return; img.dataset.tries = String(tries + 1); img.src = `${thumb}${thumb.includes('?') ? '&' : '?'}try=${tries + 1}`; }, 40000 * (tries + 1));
                }
            };
            img.onload = () => { if (!box.classList.contains('is-empty')) return; box.classList.remove('is-empty', 'is-art'); const art = box.querySelector('.ovfd-art'); if (art) art.remove(); };
            const len = media.length || c.duration_s;
            if (len) box.append(h('span', 'ovfd-len', lenOf(len)));
            if (kind === 'rundown') { const rib = h('span', 'ovfd-ribbon'); rib.append(glyph('page'), document.createTextNode('Rundown')); box.append(rib); }
            if (kind === 'live' && c.counts && c.counts.viewers) box.append(h('span', 'ovfd-len ovfd-viewers', `${count(c.counts.viewers)} watching`));
            if (kind === 'stream' && /\/replay\//.test(url)) box.append(h('span', 'ovfd-len ovfd-ended', 'Replay'));
            a.append(box);
            if (kind === 'clip' || kind === 'video' || kind === 'live' || kind === 'stream') watchPreview(box, c);
        } else if ((kind === 'live' && c.live_now) || kind === 'stream') {
            const box = h('span', 'ovfd-media is-empty'); box.style.aspectRatio = String(16 / 9);
            mediaArt(box, c.site || 'live');
            if (c.counts && c.counts.viewers) box.append(h('span', 'ovfd-len ovfd-viewers', `${count(c.counts.viewers)} watching`));
            a.append(box);
        }
        if (liveChip) {
            const box = Array.prototype.find.call(a.children, (x) => x.classList && x.classList.contains('ovfd-media'));
            const line = who.querySelector('.ovfd-nameline');
            if (box) { liveChip.classList.add('is-over'); box.append(liveChip); } else if (line) line.append(liveChip); else head.append(liveChip);
        }
        let title = String(c.title || '');
        if (kind === 'post' && /^Status:\s*/.test(title) && c.text && String(c.text).startsWith(title.replace(/^Status:\s*/, '').replace(/…$/, '').slice(0, 40))) title = '';
        if (kind === 'live' || kind === 'stream') title = title.replace(/^.{1,60}? went live:?\s*/i, '') || title;
        if (kind === 'rundown') title = title.replace(/^Rundown:\s*/i, '') || title;
        if (title && title.trim().slice(0, coupon ? 300 : 160) !== lifted) {
            const heading = h(picRun ? 'a' : 'b', 'ovfd-title', title.slice(0, coupon ? 300 : 200)); if (picRun) heading.href = url; a.append(heading);
        }
        if (reel && reel.same && reel.same !== title) a.append(h('small', 'ovfd-reel-same', reel.same.slice(0, 120)));
        if (kind === 'report') { const st = statOf(c); if (st) a.append(st); }
        // A card without a person says its text in the line under its name already (not twice).
        const textInMeta = !personOf(c) && kind === 'member' && !!c.text;
        // An update (a blog post) says its opening lines under its picture too (12-11, the owner: "the blog ones should
        // have the image … and formatting where it shows … the first section").
        if (coupon) {
            // The first offer's legacy text on a run is not a summary of every offer.
            const terms = couponTerms(c.text);
            if (!couponRun && terms) a.append(h('p', 'ovfd-text', terms));
        } else if (c.text && (kind === 'post' || kind === 'update' || !thumb || rich) && kind !== 'report' && !textInMeta) a.append(h('p', `ovfd-text${kind === 'update' || story ? ' is-lede' : ''}${rich && kind === 'paste' ? ' is-paste' : ''}`, String(c.text).slice(0, 500)));
        const facts = richFacts(c, kind, story); if (facts) a.append(facts);
        const reply = richReply(c, kind); if (reply) a.append(reply);
        const many = reel ? null : groupList(c, couponRun ? url : null);
        if (many) a.append(many);
        // A run of deals says its count in its own link ("See all 37 deals"), not again under it.
        const people = many && kind === 'deal' ? null : peopleOf(kind, c);
        const counts = countsRow(c.counts);
        if (SOCIAL.has(kind)) {
            // 4.241.0: a post reads like a post: the card, then reply, likes and share under it (outside its link).
            if (people) { const row = h('span', 'ovfd-counts'); row.append(people); a.append(row); }
            // Views and who watched live are cells of the row under the card (12-12), not a line inside it.
            const post = h('article', `ovfd-post ovfd-k-${kind.replace(/[^a-z]/g, '')}`);
            post.append(a, actsOf(c, url, o));
            const destinations = pictureDestinations(c); if (destinations) post.append(destinations);
            return trackPlayer(post, c);
        }
        // A run of deals says its views once, over its rows (4.261.0); the count row would say the same again.
        if (many && kind === 'deal' && many.querySelector('.ovfd-group-sum')) return withActs(a, c, url, o);
        if (people || counts) { const row = counts || h('span', 'ovfd-counts'); if (people) row.prepend(people); a.append(row); }
        // A run gets the row of the thing it shows first (withActs), one thing its own; a public track's player sits above it.
        function rowOf() { return many ? withActs(a, c, url, o) : withTalk(a, c, url, o, kind); }
        return trackPlayer(rowOf(), c);
    }
    /**
     * Ask 46 (the owner, 12-19): a blog post is set apart from the other cards: a wider card of its own (two columns of a
     * grid that has them; its cover beside its words where the card is wide), with its cover, its title and two lines.
     */
    function isBlogPost(c) { return !!c && String(c.kind || '') === 'update' && String(c.site || '') === 'blog' && !!safe(c.url); }
    /**
     * The blog posts right after it in the feed (the same day, nothing else between) are not a flat list of the same card:
     * they come in under it, one after another, as rows of their own (each its cover, title and time, a link to it).
     * Every one is shown: a page keeps its time order and drops or holds back nothing. Motion follows html[data-ov-motion].
     */
    function blogRun(items, o) {
        const card = feedCard(items[0], o);
        if (!card || items.length < 2) return card;
        const ol = h('ol', 'ovfd-blog-more'); ol.setAttribute('aria-label', 'More posts');
        items.slice(1).forEach((x, i) => {
            const li = h('li', ''); li.style.setProperty('--i', String(i));
            const a = h('a', 'ovfd-blog-row'); a.href = safe(x.url);
            const ph = h('span', 'ovfd-blog-ph');
            const thumb = x.media && safe(x.media.thumb);
            if (thumb && /^https:/.test(thumb)) { const img = mediaImage(thumb, 16/9); img.onerror = () => { img.remove(); ph.append(siteIcon('blog', 24)); }; ph.append(img); }
            else ph.append(siteIcon('blog', 24));
            const words = h('span', 'ovfd-blog-w');
            words.append(h('b', '', String(x.title || '').replace(/\s+/g, ' ').trim().slice(0, 160)));
            const meta = h('small', ''); joinMeta(meta, [x.actor && x.actor.name ? String(x.actor.name).slice(0, 60) : '', cardTime(x)]); words.append(meta);
            a.append(ph, words); li.append(a); ol.append(li);
        });
        // They come in as they come into view (paused until then); a page with no observer shows them coming in at once.
        if (typeof IntersectionObserver === 'function') {
            ol.classList.add('is-wait');
            const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { ol.classList.remove('is-wait'); io.disconnect(); } });
            io.observe(ol);
        }
        // Under the post's own words, above its row of reply, heart and share.
        const acts = card.querySelector(':scope > .ovfd-acts');
        card.insertBefore(ol, acts || null);
        return card;
    }
    /** 4.226.0, the one feed's new kinds (feed.item@1). A report is its number, large, with which way it moved. */
    function statOf(c) {
        const n = c.counts && Number(c.counts.people);
        const t = c.trend && typeof c.trend === 'object' ? c.trend : null;
        if (!Number.isFinite(n) && !t && !(c.stat && typeof c.stat === 'object')) return null;
        const box = h('span', 'ovfd-stat');
        if (Number.isFinite(n)) box.append(h('b', 'ovfd-stat-n', num(n)));
        // feed.item@1 1.2.0 stat.at: when it happened, in the reader's time (the words no longer carry "01:10 UTC").
        const st = c.stat && typeof c.stat === 'object' ? c.stat : null;
        const at = st && Date.parse(String(st.at || ''));
        if (c.text || at) box.append(h('small', 'ovfd-stat-l', [String(c.text || '').slice(0, 120), at ? `at ${tf(at, 'time')}` : ''].filter(Boolean).join(', ')));
        if (t && ['up', 'down', 'flat'].includes(t.direction)) {
            const pct = Number.isFinite(Number(t.pct)) ? `${Math.round(Number(t.pct))}%` : '';
            const was = Number.isFinite(Number(t.previous)) ? `was ${num(Number(t.previous))}` : '';
            const pill = h('span', `ovfd-trend is-${t.direction}`, [t.direction === 'up' ? '▲' : t.direction === 'down' ? '▼' : '=', pct].filter(Boolean).join(' '));
            pill.setAttribute('aria-label', `${t.direction === 'flat' ? 'about the same' : `${t.direction} ${pct}`}${was ? `, ${was}` : ''}`);
            box.append(pill);
            if (was) box.append(h('small', 'ovfd-stat-was', was));
        }
        // Today's side numbers (stat.facts; the owner, 11-14: "add total users per day or other cool metrics").
        const facts = st && Array.isArray(st.facts) ? st.facts.filter((x) => x && Number.isFinite(Number(x.n)) && x.label).slice(0, 6) : [];
        if (facts.length) {
            const row = h('span', 'ovfd-facts');
            facts.forEach((x) => { const f = h('span', 'ovfd-fact'); f.append(h('b', '', num(Number(x.n))), document.createTextNode(` ${String(x.label).slice(0, 40)}`)); row.append(f); });
            box.append(row);
        }
        return box;
    }
    /**
     * 4.438.0 (the owner, on "Alex posted 2 videos": "compacter"): a run of videos, clips or pictures is its pictures, two
     * a row (three for three), each with its length, instead of the first one large and then every one again as a row
     * under it. Titles all the same ("Recording: Cat" twice) are said once, under the card's title. Pointing at a picture
     * points the card's link at it, so each opens its own page (a middle click and Copy link too).
     */
    const reelPic = (x) => { const th = x && x.media && safe(x.media.thumb); return th && /^https:/.test(th) ? th : ''; };
    /** The tiles a run's reel shows (at most four), or none. Profile pictures and banners were a list of three before
     *  (groupList): their grid of four is only for children that say they are public (childPublic). */
    function reelShown(c) {
        const kind = String(c.kind || '');
        if (!['video', 'clip', 'pic', 'meme', 'avatar', 'banner'].includes(kind)) return [];
        const g = c.group && Array.isArray(c.group.items) ? c.group.items : [];
        const shown = g.filter((x) => reelPic(x)).slice(0, 4);
        if (shown.length < 2 || ((kind === 'avatar' || kind === 'banner') && !shown.every(childPublic))) return [];
        return shown;
    }
    function reelOf(c, a) {
        const shown = reelShown(c), pic = reelPic, g = c.group && Array.isArray(c.group.items) ? c.group.items : [];
        if (shown.length < 2) return null;
        const pictures = photoKind(c.kind) && richAllowed(c), links = pictures && a.tagName.toLowerCase() === 'div';
        const reel = h('span', `ovfd-reel is-n${shown.length}${pictures ? ' is-pictures' : ''}`);
        const titles = new Set(shown.map((x) => String(x.title || '').trim()));
        const same = titles.size === 1 ? [...titles][0] : '';
        const home = a.href;
        const more = Math.max(0, (Number(c.group.count) || g.length) - shown.length);
        shown.forEach((x, i) => {
            const url = safe(x.url);
            const tile = h(links && url ? 'a' : 'span', 'ovfd-reel-i'); tile.style.setProperty('--i', String(i));
            if (links && url) { tile.href = url; tile.setAttribute('aria-label', cleanFact(x.title, 120) || `Picture ${i + 1}`); }
            const box = h('span', 'ovfd-reel-pic');
            const r = pictures && richAllowed(x) ? imageRatio(x.media, c.kind) : 16/9;
            box.style.aspectRatio = String(r);
            const img = mediaImage(pic(x), r); box.append(img);
            img.onerror = () => { img.remove(); box.classList.add('is-empty'); mediaArt(box, c.site); };
            const len = x.media && x.media.length;
            if (len) box.append(h('span', 'ovfd-len', lenOf(len)));
            if (more > 0 && i === shown.length - 1) box.append(h('span', 'ovfd-reel-more', `+${num(more)}`));
            tile.append(box);
            if (!same && x.title) tile.append(h('span', 'ovfd-reel-t', String(x.title).slice(0, 120)));
            if (!links && url) {
                const point = () => { a.href = url; };
                tile.addEventListener('pointerenter', point);
                tile.addEventListener('pointerdown', point);
                tile.addEventListener('pointerleave', () => { a.href = home; });
            }
            reel.append(tile);
            // A grouped recording or clip keeps its own supplied preview too;
            // the same single active player is shared with standalone cards.
            if (['video', 'clip'].includes(c.kind) && richAllowed(c) && childPublic(x)) watchPreview(box, { ...x, kind: c.kind });
        });
        return { reel, same };
    }
    // Network's optional group item text uses the same plain, bounded offer copy as a single card.
    function couponTerms(text) {
        if (typeof text !== 'string') return '';
        const plain = text.replace(/\s+/g, ' ').trim();
        return plain.length <= 280 ? plain : [...plain].slice(0, 280).join('');
    }
    /** A folded run of the same kind. Coupons keep a separate link and readable terms for every supplied offer. */
    function groupList(c, couponUrl) {
        const g = c.group && Array.isArray(c.group.items) ? c.group.items : [];
        if (g.length < 2) return null;
        const list = h('span', 'ovfd-group');
        const pic = (x) => { const th = x && x.media && safe(x.media.thumb); return th && /^https:/.test(th) ? th : ''; };
        const anyPic = g.slice(0, 3).some((x) => !!pic(x));
        const money = (p) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency }).format(Number(p.amount)); } catch { return `${Number(p.amount).toFixed(2)} ${p.currency}`; } };
        const isDeal = c.kind === 'deal';
        if (isDeal) list.classList.add('is-deals');
        if (couponUrl) list.classList.add('is-coupons');
        // 4.261.0 (the owner, 11-15: "improve … redo … views … total views"): the run says how many saw it in all (the
        // feed's group.views when Network sends it, feed.item@1 1.3.0, else the card's own views), each row its own views.
        const viewsOf = (x) => (x && Number.isFinite(Number(x.views)) ? Math.max(0, Number(x.views)) : null);
        const total = Number.isFinite(Number(c.group.views)) ? Math.max(0, Number(c.group.views)) : g.some((x) => viewsOf(x) != null) ? g.reduce((n, x) => n + (viewsOf(x) || 0), 0) : null;
        if (isDeal && total != null) {
            const sum = h('span', 'ovfd-group-sum');
            sum.setAttribute('aria-label', `${num(total)} views across ${num(Number(c.group.count))} deals`);
            sum.append(glyph('eye'), h('b', '', count(total)), document.createTextNode(` views across ${num(Number(c.group.count))} deals`));
            list.append(sum);
        }
        const ids = new Set(), urls = new Set();
        const rows = couponUrl ? g.flatMap((x) => {
            const href = x && safe(x.url);
            if (!href || urls.has(href) || (x.id && ids.has(x.id))) return [];
            urls.add(href);
            if (x.id) ids.add(x.id);
            return [{ x, href }];
        }) : g.slice(0, isDeal ? 4 : 3).map((x) => ({ x }));
        rows.forEach(({ x, href }, i) => {
            const row = h(href ? 'a' : 'span', 'ovfd-group-i');
            if (href) row.href = href;
            row.style.setProperty('--i', String(i));
            const th = pic(x);
            // Rows line up: where one has a picture, the others hold its place (a deal's: its store's first letter).
            if (th) {
                const img = mediaImage(th, 16/9); row.append(img);
                img.onerror = () => { const ph = h('i', `ovfd-group-ph${isDeal ? ' is-deal' : ''}`); ph.append(isDeal ? glyph('tag') : siteIcon(c.site || 'ov', 20)); img.classList.add('is-broken'); img.before(ph); };
            }
            else if (isDeal) { const ph = h('i', 'ovfd-group-ph is-deal'); ph.append(glyph('tag')); row.append(ph); }
            else if (anyPic) { const ph = h('i', 'ovfd-group-ph'); ph.append(siteIcon(c.site || 'ov', 20)); row.append(ph); }
            const t = h('span', 'ovfd-group-t');
            const title = String(x.title || '');
            t.append(h('span', 'ovfd-group-n', couponUrl ? title.slice(0, 300) || 'View offer' : title.replace(/\s+[—-]\s+[^—-]{2,40}$/, '').slice(0, 120)));
            if (couponUrl) {
                const terms = couponTerms(x.text) || (href === couponUrl ? couponTerms(c.text) : '');
                if (terms && terms !== title) t.append(h('span', 'ovfd-group-terms', terms));
            }
            if (isDeal) {
                const line = h('span', 'ovfd-price');
                const p = x.price && Number.isFinite(Number(x.price.amount)) && /^[A-Z]{3}$/.test(String(x.price.currency || '')) ? x.price : null;
                if (p) line.append(h('b', '', Number(p.amount) === 0 ? 'Free' : money(p)));
                if (p && Number(x.was) > Number(p.amount)) { line.append(h('s', '', money({ amount: x.was, currency: p.currency }))); line.append(h('em', '', `-${Math.round((1 - Number(p.amount) / Number(x.was)) * 100)}%`)); }
                const store = x.store || (!couponUrl && (/\s[—-]\s([^—-]{2,40})$/.exec(String(x.title || '')) || [])[1]);
                if (store) line.append(h('small', '', String(store).slice(0, 40)));
                const seen = viewsOf(x);
                if (seen != null) { const vv = h('small', 'ovfd-row-views'); vv.setAttribute('aria-label', `${num(seen)} views`); vv.append(glyph('eye'), document.createTextNode(count(seen))); if (x.views === seen) viewPlace(vv, x, seen); line.append(vv); }
                if (line.childNodes.length) t.append(line);
            }
            row.append(t);
            list.append(row);
        });
        const more = Number(c.group.count) - rows.length;
        if (couponUrl) {
            if (more > 0 && !urls.has(couponUrl)) {
                const all = h('a', 'ovfd-group-more', `See all ${num(Number(c.group.count))} offers`);
                all.href = couponUrl; all.append(glyph('go')); list.append(all);
            }
            return list;
        }
        if (more > 0) list.append(h('small', 'ovfd-group-more', `and ${num(more)} more`));
        if (more > 0 && isDeal) { list.lastChild.textContent = `See all ${num(Number(c.group.count))} deals`; list.lastChild.append(glyph('go')); }
        return list;
    }
    /** What `counts.people` means for a kind: jobs, voters, people online; nothing where it means nothing. */
    function peopleOf(kind, c) {
        const n = c.counts && Number(c.counts.people);
        if (!Number.isFinite(n) || n <= 0 || kind === 'report') return null;
        // 4.438.0 (the owner, of "2 people": "improve the labeling, like 2 people what?"): a video, clip or stream says watched.
        const word = kind === 'work' ? (n === 1 ? 'job' : 'jobs') : kind === 'poll' ? 'voted' : kind === 'deal' ? (n === 1 ? 'deal' : 'deals') : kind === 'member' ? 'joined'
            : /^(video|clip|live|stream)$/.test(kind) ? 'watched' : 'people';
        const sp = h('span', ''); sp.setAttribute('aria-label', `${num(n)} ${word}`); sp.title = `${num(n)} ${word}`;
        sp.append(glyph(kind === 'work' ? 'briefcase' : kind === 'poll' ? 'check' : 'user'), document.createTextNode(`${count(n)} ${word}`));
        return sp;
    }
    /**
     * Several streams that went live (and are not live now), as one card: one face and one chip per person, then each
     * chip to their channel. A person who went live again and again is one chip, "Adeept · 4 times · 3 watched" (the owner,
     * 11-30: a robot restarted four times drew "alex, alex and 6 more went live" over eight chips, each go-live and each
     * "N people watched" card its own). The chip says the titles once, the times, and the most who watched at once.
     */
    /**
     * A run of a site's updates (12-12, the owner circling eight "Every site, 4.4xx.0: …" cards: "improve to be less spam
     * somehow, consolidate"): one card that says how many and from where, a row each (its version a chip, its words, its
     * views), the first four shown and the rest a tap away. Each row opens its own update.
     */
    /**
     * 4.456.0 (the owner: "a better grid layout", "fill up the available space"): cards that pack like bricks. As many
     * columns as the list's width takes (each at least `min` px), every card spanning the 4 px grid rows its height needs
     * (measured, and again when it changes: a picture arriving, a card opening), so a short card leaves no hole under it
     * and the cards read left to right, newest first. Without ResizeObserver the list stays one column.
     */
    function masonry(list, min) {
        if (typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
        list.classList.add('is-masonry');
        const COL = Math.max(160, Math.min(520, min));
        list.style.setProperty('--ovfd-col', `${COL}px`);
        const GAP = 14, ROW = 4;
        const fit = (card) => {
            if (!card.isConnected) return;
            if (card.classList.contains('ovfd-day') || card.classList.contains('ovfd-section')) { card.style.gridRowEnd = ''; return; }
            // A blog post is two columns wide where the grid has two (Ask 46); on one column it is the column, never wider.
            // The columns the room makes (auto-fill), not the computed tracks: those count the one a span itself adds.
            if (card.classList.contains('ovfd-blog')) {
                const cols = Math.floor((list.clientWidth + GAP) / (COL + GAP));
                const span = cols >= 2 ? 'span 2' : '';
                if (card.style.gridColumnEnd !== span) card.style.gridColumnEnd = span;
            }
            const hgt = card.getBoundingClientRect().height;
            card.style.gridRowEnd = `span ${Math.max(1, Math.ceil((hgt + GAP) / ROW))}`;
        };
        const ro = new ResizeObserver((entries) => entries.forEach((e) => fit(e.target)));
        const watchAll = () => Array.prototype.forEach.call(list.children, (card) => { if (!card.__ovfdFit) { card.__ovfdFit = true; ro.observe(card); fit(card); } });
        new MutationObserver(watchAll).observe(list, { childList: true });
        watchAll();
    }
    function updatesCard(items) {
        const first = items[0];
        const box = h('div', 'ovfd-card ovfd-updates');
        const head = h('div', 'ovfd-head');
        const face = h('span', 'ovfd-face is-site'); face.append(appFace(first.site || 'ov'));
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', `${items.length} updates`));
        const meta = h('small', ''); joinMeta(meta, [brandOf(first, { mark: false }), cardTime(first)]);
        who.append(meta); head.append(face, who); box.append(head);
        const ol = h('ol', 'ovfd-ups');
        items.forEach((x, i) => {
            const li = h('li', i >= 4 ? 'is-more' : '');
            const a = h('a', 'ovfd-up'); a.href = safe(x.url);
            const t = String(x.title || '').replace(/\s+/g, ' ').trim();
            const m = /^(.{0,40}?),?\s*v?(\d+\.\d+\.\d+):\s*(.+)$/.exec(t);
            if (m) a.append(h('span', 'ovfd-up-v', m[2]));
            // 4.423.0 (the owner's shot of this card: "one missing", "improve"): each row says when it landed under its
            // title, and every row has its count in one column (a release minutes old had none, so the column broke);
            // one under a day old with no views yet says New.
            const words = h('span', 'ovfd-up-w');
            words.append(h('span', 'ovfd-up-t', (m ? m[3] : t).slice(0, 160)));
            const at = cardTime(x);
            if (at) { const time = h('small', 'ovfd-up-at'); time.append(at); words.append(time); }
            a.append(words);
            const v = Number(x.counts && x.counts.views) || 0;
            const young = Date.now() - timestamp(x.at) < 86400000;
            const sv = h('span', `ovfd-up-n${!v && young ? ' is-new' : ''}`);
            if (!v && young) sv.textContent = 'New';
            else { sv.append(glyph('eye'), document.createTextNode(count(v))); sv.setAttribute('aria-label', `${num(v)} views`); if (x.counts && x.counts.views === v) viewPlace(sv, x, v); }
            a.append(sv);
            li.append(a); ol.append(li);
        });
        box.append(ol);
        if (items.length > 4) {
            const more = h('button', 'ovfd-ups-more', `Show ${items.length - 4} more`); more.type = 'button';
            more.addEventListener('click', () => { box.classList.add('is-open'); more.remove(); });
            box.append(more);
        }
        return box;
    }
    /**
     * One person's streams (12-27, the owner on "Alex went live 4 times": "two of the same picture side by side"; two
     * streams of one day from one desk are two files that look alike): one picture, the newest stream's (its moving
     * glimpse where it has one), the full width of the card and low, opening that stream; the other streams as one row of
     * small chips under it, newest first, each when and how long (or live now), four and then "+N". A stream is one
     * session: its "went live" and its recording are counted once, as the heading counts them (the larger of the two).
     */
    // One stream, whichever card says it: Network's "went live" (f:live:stream:<id>) and its "N people watched"
    // (f:live:watched:<id>) carry the stream's id, and an ended stream opens Live's /replay/<id>. Else the card's own address.
    const liveSession = (x) => {
        const id = /^f:live:(?:stream|watched):(\d{1,15})$/.exec(String((x && x.id) || ''));
        if (id) return `live:${Number(id[1])}`;
        const url = safe(x && x.url) || '';
        const rp = /^https:\/\/openvibe\.live\/replay\/(\d{1,15})(?:[/?#]|$)/.exec(url);
        return rp ? `live:${Number(rp[1])}` : (url || String((x && x.id) || ''));
    };
    // A person is their account (Network's subject), never the name they show: two people may share one.
    const livePerson = (x) => {
        const sub = x && typeof x.subject === 'string' && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(x.subject) ? x.subject : '';
        if (sub) return `s:${sub}`;
        const name = String((x && x.actor && x.actor.name) || '').slice(0, 40).toLowerCase();
        return name ? `n:${name}` : `u:${safe(x && x.url)}`;
    };
    function oneLive(items) {
        const at = (x) => timestamp(x.at) || 0;
        // Each distinct stream once, newest first (by its newest card), whatever kinds of card said it (12-28 review).
        const bySession = new Map();
        items.slice().sort((a, b) => at(b) - at(a)).forEach((x) => {
            const k = liveSession(x);
            if (!bySession.has(k)) bySession.set(k, []);
            bySession.get(k).push(x);
        });
        const sessions = [...bySession.values()].map((cards) => {
            // The stream's address: its ended card's (the replay) before its "went live" (the channel).
            const lead = cards.find((x) => x.kind !== 'live') || cards[0];
            const withLen = cards.find((x) => (x.media && x.media.length) || x.duration_s);
            return { cards, lead, at: cards[0].at, live_now: cards.some((x) => x.live_now), len: withLen ? ((withLen.media && withLen.media.length) || withLen.duration_s) : 0 };
        });
        const top = sessions[0];
        // The newest stream's picture; where it has none, one from the same stream (its other card), else the site's art:
        // never another stream's picture over this stream's link.
        const shot = [top.lead, ...top.cards].find((x) => reelPic(x));
        const hero = h('a', 'ovfd-media ovfd-lives-hero'); hero.href = safe(top.lead.url) || safe(items[0].url);
        hero.setAttribute('aria-label', cleanFact(top.lead.title, 120) || 'The newest stream');
        if (shot) {
            const img = mediaImage(reelPic(shot), 4);
            img.onerror = () => { hero.classList.add('is-empty'); mediaArt(hero, 'live'); };
            hero.append(img);
        } else { hero.classList.add('is-empty'); mediaArt(hero, 'live'); }
        if (top.live_now) hero.append(h('span', 'ovfd-len ovfd-viewers', 'Live now'));
        else if (top.len) hero.append(h('span', 'ovfd-len', lenOf(top.len)));
        watchPreview(hero, shot || top.lead);
        const rest = sessions.slice(1);
        if (!rest.length) { hero.classList.add('is-only'); return [hero]; }   // one stream said twice: its whole picture
        const row = h('div', 'ovfd-lives-row ovfd-lives-chips');
        rest.slice(0, 4).forEach((x) => {
            const a = h('a', 'ovfd-pill ovfd-lives-chip'); a.href = safe(x.lead.url);
            a.title = cleanFact(x.lead.title, 120);
            const when = timeEl(x.at, { relative: true, site: 'OpenVibe.Live' }); if (when) a.append(when);   // "3 h ago"; the tip says the day
            if (x.live_now) a.append(h('span', 'is-on', 'live now'));
            else if (x.len) a.append(h('span', '', lenOf(x.len)));
            row.append(a);
        });
        if (rest.length > 4) { const more = h('span', 'ovfd-pill ovfd-lives-more', `+${num(rest.length - 4)}`); more.setAttribute('aria-label', `${num(rest.length - 4)} more`); row.append(more); }
        return [hero, row];
    }
    function livesCard(items) {
        const box = h('div', 'ovfd-card ovfd-lives');
        const head = h('div', 'ovfd-head');
        const faces = h('span', 'ovfd-faces');
        const nameOf = (x) => String((x.actor && x.actor.name) || '').slice(0, 40);
        const people = new Map();
        for (const x of items) {
            const name = nameOf(x);
            const key = livePerson(x);
            let p = people.get(key);
            if (!p) { p = { name, first: x, url: '', streams: new Set(), watched: 0, chats: 0, titles: [] }; people.set(key, p); }
            p.streams.add(liveSession(x));
            // 12-12 ("live chat data"): an ended stream's chat, from Network's analytics, summed over the person's streams.
            const said = Number(x.counts && x.counts.chats); if (Number.isFinite(said) && said > 0) p.chats += said;
            if (x.kind === 'live') {
                if (!p.url) p.url = safe(x.url);
                const t = String(x.title || '').replace(/^.*?went live:\s*/i, '').replace(/^.*?went live$/i, '').trim().slice(0, 60);
                if (t && !p.titles.includes(t)) p.titles.push(t);
            } else {
                const w = Number((x.counts && (x.counts.watchers || x.counts.people)) || (/^([\d,]+)\s+(?:people|person)\s+watched/i.exec(String(x.title || '')) || [])[1]?.replace(/,/g, ''));
                if (Number.isFinite(w) && w > p.watched) p.watched = w;
            }
        }
        const list = [...people.values()];
        list.slice(0, 4).forEach((p) => {
            const f = h('span', 'ovfd-face');
            const x = p.first;
            const av = x.actor && safe(x.actor.avatar);
            if (av && /^https:/.test(av)) faceImg(f, av, p.name); else { f.textContent = String(p.name || '?').charAt(0).toUpperCase(); inkFace(f); }
            faces.append(f);
        });
        const names = list.map((p) => p.name).filter(Boolean);
        const times = (n) => (n === 2 ? 'twice' : `${n} times`);
        // A stream is counted once, whichever cards said it (its went-live, its watched, its recording).
        const sessions = (p) => Math.max(p.streams.size, 1);
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', names.length === 1
            ? `${names[0]} went live${sessions(list[0]) > 1 ? ` ${times(sessions(list[0]))}` : ''}`
            : names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more went live` : `${names.join(' and ')} went live`));
        // 4.456.0: the site's brand, not a tiny icon; when, from the first to the last of them.
        const meta = h('small');
        // One person's watched and chats go here, as their chip said them (the heading says the name).
        const one = list.length === 1 ? list[0] : null;
        joinMeta(meta, [brandOf({ url: 'https://openvibe.live/', site: 'live' }),
            // One person's chips say each stream's time: the heading says the newest, on one line at 390 px.
            ...(one ? [timeEl(items[0].at, { site: 'OpenVibe.Live' })] : timeRange(items[items.length - 1].at, items[0].at, { site: 'OpenVibe.Live' })),
            one && one.watched > 0 && `${count(one.watched)} watched`, one && one.chats > 0 && `${count(one.chats)} chat${one.chats === 1 ? '' : 's'}`]);
        who.append(meta);
        head.append(faces, who);
        if (one) {
            // One person (12-27, the owner on "Alex went live 4 times": "two of the same picture side by side"): one picture.
            box.classList.add('is-one');
            box.append(head, ...oneLive(items));
            return box;
        }
        const row = h('div', 'ovfd-lives-row');
        list.forEach((p) => {
            const l = h('a', 'ovfd-pill'); l.href = p.url || safe(p.first.url);
            l.append(h('b', '', p.name));
            const bits = [p.titles.slice(0, 2).join(', ')];
            if (sessions(p) > 1 && names.length > 1) bits.push(times(sessions(p)));
            if (p.watched > 0) bits.push(`${count(p.watched)} watched`);
            if (p.chats > 0) bits.push(`${count(p.chats)} chat${p.chats === 1 ? '' : 's'}`);
            const words = bits.filter(Boolean).join(' · ');
            if (words) l.append(h('span', '', words));
            row.append(l);
        });
        // 4.456.0 (the owner, on these runs: "so it doesnt look empty"): their pictures (each stream's first frame), the
        // site's art where a stream has none yet, two or three a row.
        const pictured = new Set();
        const pictureKey = (url) => { try { const u = new URL(url); return u.hostname === 'openvibe.media' ? `${u.origin}${u.pathname}` : url; } catch { return url; } };
        const pics = items.map((x) => { const t = x.media && safe(x.media.thumb); return t && /^https:/.test(t) ? { t, url: safe(x.url) } : null; })
            .filter((p) => { if (!p) return false; const key = pictureKey(p.t); if (pictured.has(key)) return false; pictured.add(key); return true; }).slice(0, 3);
        const strip = h('span', `ovfd-reel ovfd-lives-pics${pics.length === 3 ? ' is-n3' : pics.length < 2 ? ' is-n1' : ''}`);
        (pics.length ? pics : [null]).forEach((p) => {
            const cell = h('span', 'ovfd-media'); cell.style.aspectRatio = pics.length ? String(16 / 9) : '2.6';
            if (p) {
                const img = mediaImage(p.t, 16 / 9);
                img.onerror = () => { cell.classList.add('is-empty'); mediaArt(cell, 'live'); };
                cell.append(img);
            } else { cell.classList.add('is-empty'); mediaArt(cell, 'live'); }
            strip.append(cell);
        });
        box.append(head, strip, row);
        return box;
    }
    /**
     * One page, newest first. A card with no time of its own keeps the place of the card before it. The network's numbers of one day (Report's
     * cards, nobody behind them) become one entry { ovfdPulse: [...] }; the same thing done by several people on one day
     * (kind, site and the words without the name) one entry { ovfdSame: [...] }, at the newest one's place.
     */
    function arrangeFeed(items, { kind = '' } = {}) {
        const timed = [];
        let lastT = Infinity;
        items.forEach((x, i) => {
            const t = Date.parse(String(x.at || ''));
            const at = Number.isFinite(t) ? t : lastT;
            if (Number.isFinite(t)) lastT = t;
            timed.push({ x, at, i });
        });
        timed.sort((a, b) => (b.at - a.at) || (a.i - b.i));
        const dayOf = (t) => (Number.isFinite(t) ? new Date(t).toDateString() : '');
        const nobody = (x) => !(x.actor && x.actor.name && !/^system$/i.test(String(x.actor.name)));
        const sameWords = (x) => String(x.title || '').replace(new RegExp(String((x.actor && x.actor.name) || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/\s+/g, ' ').trim().toLowerCase();
        const rest = [];
        const pulses = new Map();
        const sames = new Map();
        for (const { x, at } of timed) {
            if (!kind && x.kind === 'report' && nobody(x) && !(x.media && safe(x.media.thumb))) {
                const k = dayOf(at);
                if (pulses.has(k)) { pulses.get(k).ovfdPulse.push(x); continue; }
                const e = { ovfdPulse: [x] }; pulses.set(k, e); rest.push(e); continue;
            }
            if (!nobody(x) && ['game', 'quest', 'member', 'follow', 'avatar', 'banner'].includes(String(x.kind)) && !x.group && !x.achievements?.length) {
                const k = `${dayOf(at)}|${x.kind}|${x.site}|${sameWords(x)}`;
                const e = sames.get(k);
                if (e && !e.ovfdSame.some((y) => y.actor && x.actor && y.actor.name === x.actor.name)) { e.ovfdSame.push(x); continue; }
                if (!e) { const n = { ovfdSame: [x] }; sames.set(k, n); rest.push(n); continue; }
            }
            rest.push(x);
        }
        // A pulse of one is its own card; a "same" of one is the card it was.
        return rest.map((e) => (e.ovfdPulse && e.ovfdPulse.length < 2 ? e.ovfdPulse[0] : e.ovfdSame && e.ovfdSame.length < 2 ? e.ovfdSame[0] : e));
    }
    /** A quiet line like the day's, naming a part of the feed (Live now). */
    function sectionLine(label, tone) {
        const line = h('div', `ovfd-day ovfd-sec is-${tone}`); line.setAttribute('role', 'separator');
        if (tone === 'live') line.append(h('i', 'ovfd-sec-dot'));
        line.append(h('span', '', label));
        return line;
    }
    /**
     * One tile of the numbers card (12-11, the owner: "so which is it, 8 or 29 … what the hell is this even representing"):
     * a Report title "Heading: number words" gives the heading over the number ("Most at once today", "Online now"), the
     * number (the card's own count, else the first number in its words) and the words after it. The heading was dropped,
     * so "29 people online at once" (today's peak) and "8 people on 6 sites" (now) read as two answers to one question.
     */
    function pulseTile(c, fmt) {
        const n = c.counts && Number(c.counts.people);
        const title = String(c.title || '');
        const hm = /^([^:]{2,32}):\s*(.*)$/.exec(title);
        const heading = hm ? hm[1].trim() : '';
        const rest = hm ? hm[2] : title;
        const m = /(\d[\d,.]*\s*[%×]?)/.exec(rest);
        const own = Number.isFinite(n) && n > 0;
        const big = own ? fmt(n) : m ? m[1].trim() : '';
        // The count's own digits leave the words; another number in them (2.4× its views) stays.
        const same = m && (!own || m[1].replace(/[^\d]/g, '') === String(Math.round(n)));
        const words = (same ? rest.replace(m[1], '') : rest).replace(/\s+/g, ' ').replace(/^[\s,·-]+/, '').trim();
        return { heading, big, words: (words || String(c.text || '')).slice(0, 80) };
    }
    /** The network's numbers of one day as one card (4.334.0; four Report cards in a row were a third of the first page). */
    function pulseCard(items, o) {
        const top = items[0];
        const a = h('a', 'ovfd-card ovfd-pulse'); a.href = safe(top.url) || 'https://openvibe.report';
        const head = h('span', 'ovfd-head');
        const face = h('span', 'ovfd-face is-site'); face.append(appFace(top.site || 'report'));
        const who = h('span', 'ovfd-who'); who.append(h('b', '', 'OpenVibe right now'));
        const meta = h('small', ''); joinMeta(meta, [brandOf({ url: 'https://openvibe.report/', site: 'report' }, { mark: false }), cardTime(top)]);
        who.append(meta); head.append(face, who); a.append(head);
        const grid = h('span', 'ovfd-pulse-grid');
        items.slice(0, 8).forEach((c, i) => {
            const cell = h('span', 'ovfd-pulse-c'); cell.style.setProperty('--i', String(i));
            const tile = pulseTile(c, num);
            if (tile.heading) cell.append(h('small', 'ovfd-pulse-h', tile.heading));
            if (tile.big) cell.append(h('b', 'ovfd-pulse-n', tile.big));
            const t = c.trend && typeof c.trend === 'object' ? c.trend : null;
            const pill = t && ['up', 'down'].includes(t.direction) && Number.isFinite(Number(t.pct));
            // 4.412.0 (Codex's phone walk, UI note 566: "59 sites open · 597 accounts · +137% on th…" cut off, and the
            // +137% was the pill under it): with a pill, the line leaves out its percentage clause; it takes three lines,
            // and the whole sentence is the cell's tooltip.
            const line = pill ? tile.words.split(' · ').filter((part) => !/^[+\-−]?\d+(?:\.\d+)?%/.test(part.trim())).join(' · ') : tile.words;
            cell.append(h('small', 'ovfd-pulse-l', line || tile.words));
            if (c.text) cell.title = String(c.text).slice(0, 200);
            if (pill) cell.append(h('span', `ovfd-trend is-${t.direction}`, `${t.direction === 'up' ? '▲' : '▼'} ${Math.round(Number(t.pct))}%`));
            grid.append(cell);
        });
        a.append(grid);
        return a;
    }
    /** The same thing done by several people on one day, as one card of their faces (4.334.0: "Unlocked First Visit in
     *  Scraplandia", once per person, was half a screen). Each name goes to its own card's page. */
    function sameCard(items, o) {
        const top = items[0];
        const box = h('div', 'ovfd-card ovfd-lives ovfd-same');
        const head = h('div', 'ovfd-head');
        const faces = h('span', 'ovfd-faces');
        items.slice(0, 4).forEach((x) => {
            const f = h('span', 'ovfd-face');
            const av = x.actor && safe(x.actor.avatar);
            if (av && /^https:/.test(av)) faceImg(f, av, x.actor && x.actor.name); else { f.textContent = String((x.actor && x.actor.name) || '?').charAt(0).toUpperCase(); inkFace(f); }
            faces.append(f);
        });
        const names = items.map((x) => String((x.actor && x.actor.name) || '').slice(0, 40)).filter(Boolean);
        const said = String(top.title || '').replace(String((top.actor && top.actor.name) || ''), '').replace(/^\s*[:·-]?\s*/, '').trim();
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ')));
        const meta = h('small'); joinMeta(meta, [brandOf(top), cardTime(top)]);
        who.append(meta); head.append(faces, who);
        const what = h('a', 'ovfd-same-what'); what.href = safe(top.url) || '#';
        what.append(h('b', '', said.slice(0, 120) || String(top.title || '').slice(0, 120)));
        if (top.text) what.append(h('span', '', String(top.text).slice(0, 120)));
        const row = h('div', 'ovfd-lives-row');
        items.forEach((x) => { const l = h('a', 'ovfd-pill'); l.href = safe(x.url) || '#'; l.append(h('b', '', String((x.actor && x.actor.name) || '').slice(0, 40))); row.append(l); });
        box.append(head, what, row);
        return box;
    }
    function dayLine(t) {
        const d = new Date(t); const now = new Date();
        const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
        const diff = Math.round((start(now) - start(d)) / 86400000);
        const label = diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? d.toLocaleDateString('en-US', { weekday: 'long' })
            : d.toLocaleDateString('en-US', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
        const line = h('div', 'ovfd-day'); line.setAttribute('role', 'separator'); line.append(h('span', '', label));
        return line;
    }
    /**
     * Each site's live line (4.252.0, plan §AB.46; the owner: "needs more metrics"): Network's GET /api/frame/feed/sites
     * ({ sites: { deals: { line: '79 new deals today', url }, live: { line: '3 live now', url } } }), read once per page
     * and kept five minutes; a site's own card (no person behind it) says it under its name. No answer: no line.
     */
    const SITE_ID = /^[a-z][a-z0-9-]{0,30}$/;
    let siteLinesAsk = null;
    function siteLines(o) {
        if (siteLinesAsk) return siteLinesAsk;
        const fb = String(o.frameBase || '');
        const url = `${/^https:\/\/[^/]+\/api\/frame\/?$/.test(fb) ? fb.replace(/\/+$/, '') : FRAME}/feed/sites`;
        siteLinesAsk = (async () => {
            try { const c = JSON.parse(sessionStorage.getItem('ovfd-sites') || 'null'); if (c && Date.now() - c.at < 5 * 60000 && c.sites) return c.sites; } catch { /* */ }
            try {
                const r = await ovFetch(url, { credentials: 'omit', headers: { Accept: 'application/json' } });
                const j = r.ok ? await r.json() : null;
                const sites = {};
                for (const [k, v] of Object.entries((j && j.sites) || {})) {
                    if (SITE_ID.test(k) && v && typeof v.line === 'string' && v.line.trim()) sites[k] = { line: v.line.replace(/\s+/g, ' ').trim().slice(0, 40) };
                }
                try { sessionStorage.setItem('ovfd-sites', JSON.stringify({ at: Date.now(), sites })); } catch { /* */ }
                return sites;
            } catch { return {}; }
        })();
        return siteLinesAsk;
    }
    function wearSiteLines(scope, o) {
        if (o.siteLines === false) return;
        siteLines(o).then((sites) => {
            // Once a feed: a site's first card says it (4.253.0; Deals' hourly cards each repeated "3,839 new deals today").
            const said = scope.__ovfdSaid || (scope.__ovfdSaid = new Set());
            scope.querySelectorAll('[data-ovfd-site]:not([data-ovfd-lined])').forEach((m) => {
                m.setAttribute('data-ovfd-lined', '');
                const site = m.getAttribute('data-ovfd-site');
                const s = sites[site];
                if (s && !said.has(site)) { said.add(site); m.append(h('span', 'ovfd-line', s.line)); }
            });
        });
    }
    const AI_WORK_URL = 'https://openvibe.network/ai';
    let aiWorkReading = null, aiWorkKept = null, aiWorkAt = 0;
    // Through the network origin policy like every other Network read: a quiet local page asks nothing public (no
    // override: the card stays the plain page link) and, given data-ov-network, asks only that local Network.
    function readAiWork() {
        if (aiWorkKept && Date.now() - aiWorkAt < 60000) return Promise.resolve(aiWorkKept);
        if (!aiWorkReading) aiWorkReading = ovFetch('https://openvibe.network/api/v1/ai/work', { credentials: 'omit', headers: { Accept: 'application/json' } })
            .then((r) => r.ok ? r.json() : null).then((data) => {
                if (!data || !Number.isSafeInteger(data.total) || data.total < 0 || !Number.isFinite(Date.parse(data.as_of))) return null;
                aiWorkAt = Date.now(); aiWorkKept = data; return data;
            }).catch(() => null).finally(() => { aiWorkReading = null; });
        return aiWorkReading;
    }
    // The newest public result, in the forms Network's /api/v1/ai/work names it (server/ai-work-examples.js): a page of a
    // site with no query or fragment, or a Live clip's canonical OpenVibe.Video page, /c/<id> or /watch?v=<watch id>.
    function aiWorkResultUrl(value) {
        let u; try { u = new URL(value); } catch { return null; }
        if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash) return null;
        if (u.hostname === 'openvibe.video') {
            if (/^\/c\/[1-9]\d{0,15}$/.test(u.pathname) && !u.search) return u.href;
            const keys = [...u.searchParams.keys()];
            return u.pathname === '/watch' && keys.length === 1 && keys[0] === 'v' && /^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')) ? u.href : null;
        }
        return !u.search && ['openvibe.live', 'openvibe.food', 'openvibe.blog', 'openvibe.trade', 'openvibe.tours'].includes(u.hostname) ? u.href : null;
    }
    // The additive Network #1861 contract: counts belong to these three disjoint kinds and must add up to
    // the released total. An older or unavailable breakdown stays unknown; it is never inferred from the total.
    const AI_WORK_KINDS = [['stream', 'Stream work'], ['search', 'Pages read'], ['writing', 'Writing and ideas']];
    function aiWorkKinds(data) {
        if (!Array.isArray(data.kinds) || data.kinds.length !== AI_WORK_KINDS.length) return null;
        const counts = new Map();
        for (const k of data.kinds) {
            if (!k || !AI_WORK_KINDS.some(([key]) => key === k.key) || counts.has(k.key) ||
                !Number.isSafeInteger(k.count) || k.count < 0) return null;
            counts.set(k.key, k.count);
        }
        return [...counts.values()].reduce((sum, n) => sum + n, 0) === data.total ? counts : null;
    }
    function aiWorkCard() {
        const box = h('aside', 'ovfd-aiwork'); box.setAttribute('aria-label', 'AI at work');
        // Two independent links in one card, never an anchor wrapped around another anchor.
        const card = h('div', 'ovfd-card');
        const head = h('div', 'ovfd-aiwork-head'), face = h('span', 'ovfd-aiwork-face'); face.append(glyph('spark'));
        const words = h('div', 'ovfd-aiwork-headwords');
        const title = h('span', 'ovfd-title ovfd-aiwork-title', 'Finished work across OpenVibe');
        const trend = h('span', 'ovfd-aiwork-trend');
        words.append(title, trend); head.append(face, words);
        const kinds = h('div', 'ovfd-aiwork-kinds');
        const numbers = AI_WORK_KINDS.map(([key, label]) => {
            const kind = h('div', 'ovfd-aiwork-kind'); kind.dataset.kind = key;
            const number = h('b', '', '—'); number.setAttribute('role', 'img'); number.setAttribute('aria-label', 'Count unavailable');
            kind.append(number, h('small', '', label)); kinds.append(kind); return [key, number];
        });
        const resultSlot = h('div', 'ovfd-aiwork-slot');
        const fallback = h('span', 'ovfd-aiwork-fallback', 'Latest public result unavailable');
        resultSlot.append(fallback);
        const more = h('a', 'ovfd-aiwork-more', 'See all of it'); more.href = AI_WORK_URL; more.append(glyph('go'));
        card.append(head, kinds, resultSlot, more); box.append(card);
        let asked = false;
        box.load = () => {
            if (asked) return; asked = true;
            readAiWork().then((data) => {
                if (!data) return;
                title.textContent = 'AI finished ' + data.total.toLocaleString('en-US') + (data.total === 1 ? ' task' : ' tasks') + ' in 24 hours';
                const previous = data.previous_total;
                if (Number.isSafeInteger(previous) && previous > 0 && data.total > previous) {
                    const pct = Math.round(100 * (data.total - previous) / previous);
                    const up = h('span', 'ovfd-aiwork-up', pct ? pct.toLocaleString('en-US') + '%' : '<1%');
                    up.setAttribute('aria-label', 'Up ' + up.textContent + ' from the previous 24 hours');
                    up.prepend(glyph('arrow')); trend.append(up);
                }
                const breakdown = aiWorkKinds(data);
                if (breakdown) for (const [key, number] of numbers) {
                    number.textContent = breakdown.get(key).toLocaleString('en-US'); number.removeAttribute('role'); number.removeAttribute('aria-label');
                }
                const latest = data.latest;
                if (!latest || latest.public === false || latest.withheld === true ||
                    (latest.visibility != null && latest.visibility !== 'public') || typeof latest.title !== 'string' || !latest.title.trim()) return;
                const href = aiWorkResultUrl(latest.url);
                if (!href) return;
                const result = h('a', 'ovfd-aiwork-result'); result.href = href;
                if (typeof latest.image === 'string') {
                    try {
                        const image = new URL(latest.image);
                        if (image.protocol === 'https:' && !image.username && !image.password && !image.search && ['openvibe.media', 'openvibe.live'].includes(image.hostname)) {
                            const img = h('img'); img.src = image.href; img.alt = ''; img.width = 80; img.height = 56; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; result.append(img);
                        }
                    } catch { /* An unavailable image leaves the result's title. */ }
                }
                const resultWords = h('span', 'ovfd-aiwork-resultwords');
                const site = new URL(href).hostname.split('.').pop();
                const chip = h('span', 'ovfd-aiwork-site');
                chip.append(brandOf({ url: href, site, site_name: site.charAt(0).toUpperCase() + site.slice(1) }));
                const meta = h('small', 'ovfd-aiwork-meta'); meta.append(chip, h('span', '', 'Latest public result'));
                resultWords.append(meta, h('span', 'ovfd-aiwork-resulttitle', latest.title.trim().slice(0, 180)));
                result.append(resultWords, glyph('arrow')); resultSlot.replaceChildren(result);
                try { if (root.OVMark && typeof root.OVMark.mount === 'function') root.OVMark.mount(result); } catch { /* site words remain */ }
            });
        };
        return box;
    }
    function feed(el, o) {
        styles(); feedStyles();
        el.classList.add('ovh', 'ovfd');
        el.setAttribute('data-sec', 'wall');
        el.textContent = '';
        const examples = h('div', 'ovfd-examples'); examples.setAttribute('aria-label', 'Example feed searches');
        const resultHead = h('div', 'ovfd-results'); resultHead.hidden = true;
        const chips = h('div', 'ovfd-chips'); chips.setAttribute('role', 'tablist'); chips.setAttribute('aria-label', 'Feed');
        const newSlot = h('div', 'ovfd-new-slot');
        const newButton = h('button', 'ovfd-new ovk-btn ovk-btn--quiet'); newButton.type = 'button'; newButton.hidden = true;
        newSlot.append(newButton);
        const list = h('div', 'ovfd-list');
        const sentinel = h('div', 'ovfd-more');
        const highlight = aiWorkCard(); highlight.hidden = true;
        el.append(examples, resultHead, chips, newSlot, list, sentinel);
        el.insertBefore(highlight, list);
        const scope = feedScope(o);
        const emptyNote = () => h('p', 'ovh-note ovfd-caught', 'Nothing here yet.');
        if (scope.closed) {
            // No requests or search controls, including example queries and callers of the
            // imperative search API. A different valid filter cannot reopen a closed scope.
            examples.hidden = chips.hidden = true;
            sentinel.append(emptyNote());
            return { update() {}, async search() {}, get query() { return ''; } };
        }
        // 4.329.0, a glimpse (the plan's §V.1 and the owner's #800: "a glimpse into the feed … on the homepage that shows
        // the beginning and then opens … the feed"): o.glimpse = how many cards; no chips, examples, days or endless
        // loading, and the end is a Show more button (o.onMore, else o.moreHref, else Network's feed).
        let glimpse = Number.isInteger(o.glimpse) && o.glimpse > 0 ? Math.min(o.glimpse, 12) : 0;
        if (glimpse) { el.classList.add('ovfd--glimpse'); examples.hidden = true; chips.hidden = true; }
        // 4.456.0 (the owner: "a better grid layout"): o.masonry (the narrowest column in px, or true for 250) packs the
        // cards like bricks, the newest along the top.
        if (o.masonry) { el.classList.add('ovfd--wide'); masonry(list, Number(o.masonry) > 120 ? Number(o.masonry) : 250); }
        let kind = '', cursor = null, busy = false, done = false, seq = 0, lastDay = '';
        // 4.229.0: a card already on the list is never drawn again (the owner, 11-12: "112 new deals" three times, one
        // per page of a Deals poll; Network now names a burst once, and this keeps any repeat off the screen).
        const shownIds = new Set();
        const seen = seenCounter(o, el);
        // known: each drawn item's row (its card, items, how to draw it again, and the cursor of the page it came from).
        const known = new Map(), pending = new Map();
        let drawingPage = null;
        const stamp = (x) => Date.parse(String(x && x.at || '')) || 0;
        const add = (x, card, more = [], build = (items) => feedCard(items[0], o)) => {
            if (!card) return;
            list.append(card);
            seen.watch(card, x && x.id, more.map((one) => one && one.id));
            if (!query) {
                const items = [x, ...more], row = { card, items, build, page: drawingPage };
                card.dataset.ovfdId = String(x.id);
                card.dataset.ovfdAt = String(stamp(x));
                items.forEach((one) => { if (one && one.id) known.set(one.id, row); });
            }
        };
        // A card of several items: seen once, all of them are, so its views are the most any of them has (never their sum,
        // which would count one person once per row). 4.535.0: "OpenVibe right now" and a site's updates always said 0.
        const mostViews = (items) => mostKnown(items.map((x) => x && x.counts && x.counts.views));
        const addAll = (items, card, acts, render) => {
            const build = (current) => withActs(render(current), { ...acts, group: { items: current }, url: current[0].url, counts: { views: mostViews(current) } }, safe(current[0].url) || acts.home, o);
            add(items[0], withActs(card, { ...acts, url: items[0].url, counts: { views: mostViews(items) } }, safe(items[0].url) || acts.home, o), items.slice(1), build);
        };
        // Names wear what their people wear (OpenVibe.Inventory through items.js, where the page has it).
        const decorate = () => {
            wearSiteLines(list, o);
            try { if (root.OVMark && typeof root.OVMark.mount === 'function') root.OVMark.mount(list); } catch { /* the marks stay empty */ }
            const run = () => { try { if (root.OpenVibeItems && typeof root.OpenVibeItems.decorate === 'function') root.OpenVibeItems.decorate(list); } catch { /* names stay plain */ } };
            if (root.OpenVibeItems) { run(); return; }
            // A page without items.js gets it, once, when the feed has someone to dress (loadItems, 4.438.0).
            if (list.querySelector && list.querySelector('[data-ov-subject]')) loadItems(o).then(run);
        };
        let query = '', searchSeq = 0;
        const syncHighlight = () => { highlight.hidden = !!glimpse || !!kind || !!query || o.aiHighlight === false; if (!highlight.hidden) highlight.load(); };
        const loaded = [];
        const feedBase = `${o.frameBase || FRAME}/feed`;
        const headers = () => Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {});
        const requestSearch = (q) => {
            if (typeof o.onSearch === 'function') o.onSearch(q);
            else if (scope.scoped) search(q);
        };
        const exampleLimit = 6;
        const fallbackExamples = ["Who's live", 'New photos', 'Clips from today', 'Videos this week'];
        const showExamples = (values, choose = requestSearch) => {
            examples.textContent = '';
            // 12-11 (the owner: "a search button where all these like suggestions are, and then when you click that, it
            // should open the thing at the top"): the menu tucks its box away on the Feed and hands over how to bring it.
            if (typeof o.searchButton === 'function') {
                const s = h('button', 'ovfd-searchbtn'); s.type = 'button'; s.setAttribute('aria-label', 'Search');
                const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
                svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18'); svg.setAttribute('aria-hidden', 'true');
                const ring = document.createElementNS(NS, 'circle');
                for (const [k, v] of [['cx', '11'], ['cy', '11'], ['r', '6.5'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2.2']]) ring.setAttribute(k, v);
                const handle = document.createElementNS(NS, 'path');
                for (const [k, v] of [['d', 'm16 16 4.5 4.5'], ['stroke', 'currentColor'], ['stroke-width', '2.2'], ['stroke-linecap', 'round']]) handle.setAttribute(k, v);
                svg.append(ring, handle); s.append(svg);
                s.addEventListener('click', () => { try { o.searchButton(); } catch { /* the menu's */ } });
                examples.append(s);
            }
            [...new Set(values)].slice(0, exampleLimit).forEach((value) => {
                const b = h('button', 'ovfd-ex', value); b.type = 'button';
                b.addEventListener('click', () => choose(value, b));
                examples.append(b);
            });
        };
        // Network's examples come from the global feed and carry no kind or site metadata.
        if (scope.scoped) {
            const shortcuts = new Map(scope.kinds.slice(0, exampleLimit - 1).map(k => [k[0].toUpperCase() + k.slice(1), k]));
            shortcuts.set('From today', '');
            showExamples(shortcuts.keys(), (label, button) => search(label, shortcuts.get(label), button));
        } else {
            showExamples(fallbackExamples);
            ovFetch(`${feedBase}/examples`, { credentials: 'omit', headers: headers() }).then((r) => r.ok ? r.json() : null).then((j) => {
                const values = j && Array.isArray(j.examples) ? j.examples.map((x) => x && x.text).filter((x) => typeof x === 'string' && x.trim()) : [];
                if (values.length) showExamples([...values, ...fallbackExamples]);
            }).catch(() => {});
        }
        const matches = (x, q) => {
            const words = q.toLowerCase().replace(/^(new |who's |from |this )/g, '').split(/\s+/).filter((w) => !['the', 'today', 'week'].includes(w));
            const hay = [x.title, x.text, x.kind, x.site, x.site_name, x.actor && x.actor.name].join(' ').toLowerCase();
            if (q.toLowerCase().includes('today') && String(x.at || '').slice(0, 10) !== new Date().toISOString().slice(0, 10)) return false;
            if (q.toLowerCase().includes('this week') && Date.parse(x.at || '') < Date.now() - 7 * 864e5) return false;
            return words.filter((w) => !['from', 'this', 'week'].includes(w)).every((w) => {
                const word = w.replace(/s$/, '');
                return hay.includes(word) || word === 'photo' && x.kind === 'pic';
            });
        };
        let expanded = false, pausedCards = null;
        const resultCount = n => `${n} result${n === 1 ? '' : 's'}`;
        // Network's /feed is paged newest first. It accepts a kind and sites, but has
        // no date parameter. Use the same local calendar day as the feed's day headings.
        function shortcutResults(shortcutKind, current, clear) {
            const start = new Date(); start.setHours(0, 0, 0, 0);
            const end = new Date(start); end.setDate(end.getDate() + 1);
            const ids = new Set();
            const status = h('span');
            status.setAttribute('role', 'status');
            resultHead.append(status, clear);
            clear.focus();
            function pageButton(label, cursor) {
                const b = h('button', 'ovk-btn ovk-btn--quiet', label); b.type = 'button';
                b.addEventListener('click', () => {
                    clear.focus();
                    b.remove();
                    read(cursor);
                });
                return b;
            }
            async function read(cursor) {
                status.textContent = 'Searching…';
                const page = await loadFeed(o, shortcutKind, cursor, scope);
                if (current !== searchSeq) return;
                if (!page) {
                    status.textContent = 'That did not load.';
                    resultHead.append(pageButton('Retry', cursor));
                    return;
                }
                for (const x of page.items) {
                    if (!inScope(scope, x) || ids.has(x.id)) continue;
                    const at = Date.parse(x.at);
                    if (shortcutKind ? x.kind !== shortcutKind : !(at >= start && at < end)) continue;
                    const card = feedCard(x, o);
                    if (card) { ids.add(x.id); add(x, card); }
                }
                decorate();
                if (typeof o.mountIcons === 'function') o.mountIcons(list);
                status.textContent = resultCount(ids.size);
                // Live cards can lead page one even when they started before today.
                const pastDay = !shortcutKind && page.items.some(x => x && !(x.kind === 'live' && x.live_now) && Date.parse(x.at) < start);
                if (page.next_cursor && page.next_cursor !== cursor && !pastDay) resultHead.append(pageButton('Show more', page.next_cursor));
            }
            return read(null);
        }
        async function search(q, shortcutKind, shortcutButton) {
            query = String(q || '').trim(); const current = ++searchSeq;
            resultHead.textContent = '';
            resultHead.hidden = !query; chips.hidden = !!query || !!glimpse; sentinel.hidden = !!query;
            examples.hidden = !!query || !!glimpse;
            // What waits behind the button belongs to the feed, not to these results: it is out of reach while a search shows.
            if (query) newButton.hidden = true;
            syncHighlight();
            // Only the current view may consume a reply or move the feed cursor.
            ++seq;
            busy = false;
            clearSkels();
            if (!query) {
                if (pausedCards) {
                    list.replaceChildren(...pausedCards);
                    pausedCards = null;
                    showPending();
                    more(!cursor);
                } else {
                    cursor = null; done = false; more(true);
                }
                return;
            }
            if (expanded && !pausedCards) pausedCards = Array.from(list.children);
            list.textContent = '';
            const clear = h('button', 'ovk-btn ovk-btn--quiet', '×'); clear.type = 'button'; clear.setAttribute('aria-label', 'Clear feed search');
            if (shortcutKind !== undefined) {
                clear.addEventListener('click', () => {
                    search('');
                    shortcutButton.focus();
                });
                return shortcutResults(shortcutKind, current, clear);
            }
            clear.addEventListener('click', () => requestSearch(''));
            resultHead.append(h('span', '', 'Searching…'));
            let found = null;
            try {
                const qs = new URLSearchParams({ q: query });
                if (scope.kinds.length) qs.set('kinds', scope.kinds.join(','));
                if (scope.sites.length) qs.set('sites', scope.sites.join(','));
                const ac = typeof AbortController === 'function' ? new AbortController() : null;
                const t = ac ? setTimeout(() => ac.abort(), 15000) : 0;
                try {
                    const r = await ovFetch(`${feedBase}/search?${qs}`, { credentials: 'omit', headers: headers(), signal: ac ? ac.signal : undefined });
                    if (r.ok) { const j = await r.json(); if (Array.isArray(j.items)) found = j.items.map(visibleMediaGroup).filter(Boolean); }
                } finally { clearTimeout(t); }
            } catch { /* the loaded cards remain searchable */ }
            if (current !== searchSeq) return;
            // 12-22 (the recheck of #936): a search that failed or timed out says so and offers Retry. "0 results" read as
            // "there is nothing"; the loaded cards that match still show, named as what they are.
            const failed = !found;
            if (failed) found = loaded.filter((x) => matches(x, query));
            if (scope.scoped) found = found.filter((x) => inScope(scope, x));   // a search never widens a site's own feed
            const status = h('span', '', failed ? `Search did not load.${found.length ? ` ${found.length} from the loaded feed.` : ''}` : resultCount(found.length));
            status.setAttribute('role', 'status');
            if (failed) {
                const again = h('button', 'ovk-btn ovk-btn--quiet', 'Retry'); again.type = 'button';
                again.addEventListener('click', () => search(query));
                resultHead.replaceChildren(status, again, clear);
            } else resultHead.replaceChildren(status, clear);
            list.textContent = '';
            found.forEach((x) => add(x, feedCard(x, o))); decorate();
            if (typeof o.mountIcons === 'function') o.mountIcons(list);
        }
        const skeletons = () => { for (let k = 0; k < 3; k++) list.append(h('span', 'ovfd-skel')); };
        const clearSkels = () => list.querySelectorAll('.ovfd-skel').forEach((x) => x.remove());
        // 4.266.0: the observer below, kept so a page that ends with the end still in view asks for the next one.
        let io = null;
        // 4.452.0 (the owner's home shot, 12-16: "this doesnt fill up enough anymore", two cards in a row of five): a page of
        // 12 can fold into two cards (seven updates into one, five reports into the numbers), so a glimpse reads on, a page
        // at a time, until it has its cards, at most four pages.
        let glimpsePages = 0;
        const overflow = document.createDocumentFragment();
        async function more(first) {
            if (query || busy || done) return;
            busy = true; const my = ++seq;
            syncHighlight();
            if (first) {
                list.textContent = ''; overflow.replaceChildren(); shownIds.clear(); known.clear(); pending.clear(); newButton.hidden = true; lastDay = ''; glimpsePages = 0;
            }
            skeletons();
            const from = cursor;
            const j = await loadFeed(o, kind, from, scope);
            if (my !== seq) return;
            drawingPage = from;
            clearSkels();
            if (j && scope.scoped) j.items = j.items.filter((x) => inScope(scope, x) && (!kind || kind === 'following' || String(x.kind || '') === kind));   // and a tab is its kind
            if (!j) {
                busy = false;
                // 12-21 (the review of #936): a site's own feed never falls back to the wider wall or a host's fallback
                if (!scope.scoped && first && !kind && glimpse) { el.textContent = ''; if (o.feedMissing) o.feedMissing(); return; }   // a glimpse just goes
                if (!scope.scoped && first && !kind) { el.textContent = ''; if (o.feedMissing) o.feedMissing(); timeline(el, o); return; }   // the API is not there: the wall stands
                done = true; sentinel.textContent = '';
                const again = h('button', 'ovk-btn ovk-btn--quiet', 'Retry'); again.type = 'button';
                again.addEventListener('click', () => { done = false; sentinel.textContent = ''; more(first); });
                sentinel.append(h('p', 'ovh-note', 'That did not load.'), again); return;
            }
            if (first && o.feedLive) o.feedLive();
            syncHighlight();
            if (!kind) { if (first) loaded.length = 0; loaded.push(...j.items); }
            if (glimpse) glimpsePages++;
            // Back-to-back go-lives that are over fold into one card of faces (a wall of "X went live" was the whole feed).
            const past = (x) => x && (x.kind === 'stream' || (x.kind === 'live' && !x.live_now)) && safe(x.url);
            let run = [];
            // A site's updates in a row, without pictures, fold into one card of rows (12-12: "less spam … consolidate").
            const updateish = (x) => x && x.kind === 'update' && !isBlogPost(x) && !(x.media && safe(x.media.thumb)) && safe(x.url);
            let urun = [];
            // Blog posts back to back (the same day: a day line flushes them) are one post set apart, the rest under it (Ask 46).
            let brun = [];
            const flushBlogs = () => { if (brun.length) add(brun[0], blogRun(brun, o), brun.slice(1), (current) => blogRun(current, o)); brun = []; };
            const flushUpdates = () => {
                if (urun.length >= 3) {
                    addAll(urun, updatesCard(urun), { kind: 'update', group: { items: urun } }, (current) => updatesCard(current));
                } else urun.forEach((x) => add(x, feedCard(x, o)));
                urun = [];
            };
            const flushLives = () => {
                if (run.length >= 2) {
                    addAll(run, livesCard(run), { kind: 'stream', group: { items: run } }, (current) => livesCard(current));
                } else run.forEach((x) => add(x, feedCard(x, o)));
                run = [];
            };
            const flush = () => { flushUpdates(); flushLives(); flushBlogs(); decorate(); };
            // Date by date (the owner, 11-09): a quiet day line where the day changes. The network's trending cards
            // (no time of their own) sit between, under the day they were woven into.
            // 4.334.0 (the owner, 11-21: "the way everything is organized and listed and ordered is … broken … It needs to be
            // better in order"): For you came ranked (score, then one site at a time), so the day lines read Yesterday,
            // Today, Yesterday. A page is drawn in time now, newest first; a day
            // line is drawn only when the day is older than the last one; the network's numbers are one card; and the same
            // thing done by several people (an achievement, a quest) is one card of their faces.
            const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
            const mark = (x) => {
                if (glimpse) return;
                // A time a little ahead of this clock (a release dated later today, a server's clock ahead) counts as now
                // (4.413.0: the updates landed on tomorrow, labelled Today, and the next card drew a second Today).
                const t = Math.min(Date.parse(String((x && x.at) || '')), Date.now());
                if (!Number.isFinite(t)) return;
                const d = dayStart(t);
                if (lastDay !== '' && d >= Number(lastDay)) return;
                flush(); lastDay = String(d); list.append(dayLine(t));
            };
            const fresh = j.items.filter((x) => x && x.id && !shownIds.has(x.id) && shownIds.add(x.id));
            arrangeFeed(fresh, { kind }).forEach((x) => {
                if (x.ovfdPulse) { mark(x.ovfdPulse[0]); flush(); addAll(x.ovfdPulse, pulseCard(x.ovfdPulse, o), { kind: 'report', home: 'https://openvibe.report' }, (current) => pulseCard(current, o)); return; }
                if (x.ovfdSame) { mark(x.ovfdSame[0]); flush(); addAll(x.ovfdSame, sameCard(x.ovfdSame, o), { kind: String(x.ovfdSame[0].kind || 'post'), group: { items: x.ovfdSame } }, (current) => sameCard(current, o)); return; }
                mark(x);
                if (past(x) && !kind) { flushUpdates(); flushBlogs(); run.push(x); return; }
                if (updateish(x) && !kind) { flushLives(); flushBlogs(); if (urun.length && urun[0].site !== x.site) flushUpdates(); urun.push(x); return; }
                if (isBlogPost(x) && !kind) { flushUpdates(); flushLives(); brun.push(x); return; }
                flush(); add(x, feedCard(x, o));
            });
            flush();
            if (typeof o.mountIcons === 'function') { try { o.mountIcons(list); } catch { /* */ } }
            if (glimpse) {
                while (list.children.length > glimpse) {
                    if (scope.scoped) overflow.prepend(list.lastElementChild);
                    else list.lastElementChild.remove();
                }
            }
            cursor = j.next_cursor || null;
            done = !cursor || (!!glimpse && (list.children.length >= glimpse || glimpsePages >= 4));
            if (first) lastCheck = Date.now();
            busy = false;
            sentinel.textContent = '';
            if (glimpse) {
                if (!list.children.length && done) {
                    if (scope.scoped) sentinel.append(emptyNote());
                    else { el.textContent = ''; if (o.feedMissing) o.feedMissing(); }
                    return;
                }
                if (!done) { setTimeout(() => more(false), 0); return; }
                const go = h('button', 'ovfd-glimpse-more'); go.type = 'button';
                go.append(h('span', '', o.moreLabel || 'Show more of the feed'), svgIcon('go'));
                go.addEventListener('click', () => {
                    if (scope.scoped) {
                        // A site's own glimpse expands into this same feed. A generic host
                        // callback or /feed link has no guarantee of carrying the scope.
                        if (!glimpse) return;
                        glimpse = 0; expanded = true;
                        // The glimpse rule is gone now: with no next page nothing loads, so re-check here (#920 review).
                        syncHighlight();
                        list.append(overflow);
                        el.classList.remove('ovfd--glimpse');
                        examples.hidden = chips.hidden = !!query;
                        if (!query) chips.querySelector('[aria-selected="true"]')?.focus();
                        sentinel.textContent = '';
                        done = !cursor;
                        if (done) sentinel.append(h('p', 'ovh-note ovfd-caught', "You're all caught up."));
                        else more(false);
                        startPager();
                        return;
                    }
                    if (typeof o.onMore === 'function') { try { o.onMore(); return; } catch { /* the link below */ } }
                    location.href = o.moreHref || 'https://openvibe.network/feed';
                });
                sentinel.append(go);
                return;
            }
            // An observer speaks only when the end comes into view or leaves it. A page that finished with the end still in
            // view (a short page, a slow answer while the person kept scrolling) would never load the next: observing the
            // end afresh reports where it is now (a slow macOS runner caught this, menu-feed-v2-chrome).
            if (!done && io) { io.unobserve(sentinel); io.observe(sentinel); }
            if (done) sentinel.append(h('p', 'ovh-note ovfd-caught', list.querySelector('.ovfd-card,.ovfd-act,.ovfd-update') ? "You're all caught up."
                : (kind === 'following' ? 'Nothing yet from the people you follow. Follow someone on their profile and what they share shows here.' : 'Nothing here yet.')));
        }
        if (!glimpse || scope.scoped) feedChips(o, signedIn(o), scope).forEach(([k, label]) => {
            const b = h('button', 'ovfd-chip'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === kind ? 'true' : 'false');
            { const g = svgIcon(KIND_GL[k] || 'spark'); g.setAttribute('class', 'ovfd-chip-g'); b.append(g, h('span', '', label)); }
            b.addEventListener('click', () => {
                if (k === kind) return;
                kind = k; cursor = null; done = false; busy = false; lastDay = '';
                chips.querySelectorAll('.ovfd-chip').forEach((x) => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
                // 4.266.0: another kind starts at the top of the feed (its first page), wherever the person had scrolled.
                try { const sc = el.closest('.ovs-list'); if (sc && sc.scrollTop > el.offsetTop) sc.scrollTop = el.offsetTop; if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' }); } catch { /* no scrolling here */ }
                more(true);
            });
            chips.append(b);
        });
        function startPager() {
            if (typeof IntersectionObserver === 'function') {
                io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) more(false); }, { root: el.closest('.ovs-list') || null, rootMargin: '600px 0px' });
                io.observe(sentinel);
            }
            // 4.266.0: and whatever scrolls (the menu's list, or the page when the list grows instead), a scroll that brings
            // the end within 600 px asks for the next page: the observer alone missed it where the list was not the
            // scrolling box (menu-feed-v2-chrome on macOS runners).
            const nearEnd = () => { const r = sentinel.getBoundingClientRect(); return r.top - (root.innerHeight || document.documentElement.clientHeight || 0) < 600; };
            const onScroll = () => { if (!sentinel.isConnected) { document.removeEventListener('scroll', onScroll, true); return; } if (!busy && !done && nearEnd()) more(false); };
            document.addEventListener('scroll', onScroll, { passive: true, capture: true });
        }
        if (!glimpse) startPager();
        more(true);
        let lastCheck = 0, checking = false;
        function showPending() {
            const n = [...pending.keys()].filter((id) => !known.has(id)).length;
            newButton.textContent = n ? `${n} new` : 'Updates';
            newButton.setAttribute('aria-label', n ? `Show ${n} new feed post${n === 1 ? '' : 's'}` : 'Show feed updates');
            newButton.hidden = !pending.size || !!query;
        }
        const redrawDays = () => {
            if (glimpse) return;
            list.querySelectorAll(':scope > .ovfd-day').forEach((line) => line.remove());
            let day = Infinity;
            for (const card of [...list.children]) {
                const at = Number(card.dataset.ovfdAt);
                if (!at) continue;
                // As mark(): a time ahead of this clock counts as now, and a line is drawn only where the day gets older.
                const t = Math.min(at, Date.now()), d = new Date(t), start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
                if (start >= day) continue;
                day = start; list.insertBefore(dayLine(t), card);
            }
            if (day !== Infinity) lastDay = String(day);
        };
        // The cards the person is reading: the first one under the top edge, and those down to the bottom edge.
        const inView = () => {
            const sc = el.closest('.ovs-list');
            const scrollable = !!sc && sc.scrollHeight > sc.clientHeight + 1;
            const box = scrollable ? sc.getBoundingClientRect() : { top: 0, bottom: root.innerHeight || document.documentElement.clientHeight || 0 };
            const cards = [...list.children].filter((card) => card.dataset.ovfdAt);
            const first = cards.findIndex((card) => card.getBoundingClientRect().bottom > box.top);
            const shown = first < 0 ? [] : cards.slice(first).filter((card, i) => i === 0 || card.getBoundingClientRect().top < box.bottom);
            return { sc, scrollable, cards: shown };
        };
        newButton.addEventListener('click', () => {
            // A search's results are not the feed: nothing queued is put among them (the button is hidden then too).
            if (query || !pending.size) return;
            const { sc, scrollable, cards: reading } = inView();
            const anchor = reading[0];
            const top = anchor?.getBoundingClientRect().top;
            const atTop = scrollable ? sc.scrollTop < 24 : root.scrollY < 24;
            const changes = [...pending.values()].sort((a, b) => stamp(b) - stamp(a));
            pending.clear();
            const touched = new Set();
            changes.forEach((x) => {
                const row = known.get(x.id);
                if (row) {
                    if (touched.has(row)) return;
                    touched.add(row);
                    const current = row.items.map((item) => changes.find((one) => one.id === item.id) || item);
                    const card = row.build(current);
                    if (!card) return;
                    card.dataset.ovfdId = String(current[0].id);
                    card.dataset.ovfdAt = String(stamp(current[0]));
                    row.card.replaceWith(card); row.card = card; row.items = current;
                    current.forEach((item) => known.set(item.id, row));
                    seen.watch(card, current[0].id, current.slice(1).map((item) => item.id));
                } else {
                    const card = feedCard(x, o);
                    if (!card) return;
                    card.dataset.ovfdId = String(x.id);
                    card.dataset.ovfdAt = String(stamp(x));
                    const before = [...list.children].find((node) => node.dataset.ovfdAt && Number(node.dataset.ovfdAt) < stamp(x));
                    list.insertBefore(card, before || null);
                    known.set(x.id, { card, items: [x], build: (items) => feedCard(items[0], o), page: null });
                    shownIds.add(x.id);
                    seen.watch(card, x.id, []);
                }
                const i = loaded.findIndex((item) => item.id === x.id);
                if (i >= 0) loaded[i] = x; else loaded.push(x);
            });
            loaded.sort((a, b) => stamp(b) - stamp(a));
            redrawDays(); decorate();
            if (typeof o.mountIcons === 'function') o.mountIcons(list);
            showPending();
            if (!atTop && anchor && top != null && anchor.isConnected) {
                const delta = anchor.getBoundingClientRect().top - top;
                if (scrollable) sc.scrollTop += delta; else root.scrollBy(0, delta);
            }
        });
        async function refresh() {
            if (glimpse || checking || busy || query || !el.isConnected || Date.now() - lastCheck < 15000) return;
            checking = true; lastCheck = Date.now();
            try {
                const currentKind = kind, currentSeq = seq;
                // Page one brings what is new; an older page the person has scrolled to is read again (Network's cursor is a
                // place in time, so it is the same stretch) for changes to the cards drawn from it, at most two of them.
                const pages = [null];
                for (const card of inView().cards) {
                    const row = known.get(card.dataset.ovfdId);
                    if (row && row.page && !pages.includes(row.page) && pages.length < 3) pages.push(row.page);
                }
                const answers = await Promise.all(pages.map((c) => loadFeed(o, kind, c, scope)));
                if (query || kind !== currentKind || seq !== currentSeq) return;
                answers.forEach((j, n) => {
                    if (!j) return;   // a page that did not load says nothing: what is queued stays queued
                    for (const x of j.items) {
                        if (!x || !x.id || scope.scoped && !inScope(scope, x)) continue;
                        const row = known.get(x.id);
                        // An older page's card not drawn yet is the next page's, not news.
                        if (!row && n > 0) continue;
                        // The newest answer decides: a card that is back to what is drawn drops its queued change; other queued posts stay.
                        if (!row || JSON.stringify(row.items.find((item) => item.id === x.id)) !== JSON.stringify(x)) pending.set(x.id, x);
                        else pending.delete(x.id);
                    }
                });
                showPending();
            } finally { checking = false; }
        }
        if (typeof setInterval === 'function') {
            const poll = setInterval(() => {
                if (!el.isConnected) { clearInterval(poll); return; }
                if (el.closest('.ovs.is-open') || !el.closest('.ovs')) refresh();
            }, 45000);
        }
        return { update(next) { if (next) o = next; refresh(); }, search: q => search(q), get query() { return query; } };
    }
    function feedStyles() { cssLink('ovh-styles', 'ov-home.css', CSS_REV['ov-home.css']); }

    // actorCard(box, o): your Actor's card (or the invitation to make one), drawn by the menu's top since 4.238.0.
    // youCard(box, o) (4.238.0; the owner, 11-13: "merge the actors … this little online thing … move up here … the colors
    // and other settings"): the menu's top sheet: your row (Display, your account's menu) and your Actor's card.
    function youCard(box, o) {
        styles();
        box.textContent = '';
        box.append(meRow(o));
        if (o.token) { const a = h('div', 'ovh-notice'); box.append(a); actor(a, o); }
        if (typeof o.look === 'function') { try { o.look(box); } catch { /* the Display button stays a link */ } }
    }
    // glimpse: true says feed() takes { glimpse } (4.329.0); a page checks it before asking for one.
    root.OpenVibeHome = { home, wallTop, timeline, feed, loadPulse, card: achievementCard, enhanceAchievements, youCard, actorCard: (box, o) => actor(box, o), _defaultHome: defaultHome, _handOf: handOf, _groups: { mineOf, groupInto, takeOut, storeOf, layoutFrom }, _plans: { rows: plansRows, in: plansIn }, glimpse: true };
})(typeof window !== 'undefined' ? window : globalThis);
