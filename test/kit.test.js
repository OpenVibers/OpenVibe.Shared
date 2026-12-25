'use strict';
// kit.js — the OpenVibe Kit's builders: complete, escaped markup a page can send as is (docs/kit.md).
const assert = require('assert');
const kit = require('../kit');

// ── Escaping and URLs: text is always escaped, a URL that is not http(s) or same-site becomes '#' ──
{
    const h = kit.head({ title: '<b>Hi</b>', sub: '"quoted" & more', back: { href: 'javascript:alert(1)', label: 'Back <x>' } });
    assert.ok(h.includes('&lt;b&gt;Hi&lt;/b&gt;') && !h.includes('<b>Hi'), 'the title is escaped');
    assert.ok(h.includes('&quot;quoted&quot; &amp; more'), 'the sub line is escaped');
    assert.ok(h.includes('href="#"') && !h.includes('javascript:'), 'a script URL never lands in an href');
    assert.ok(h.includes('aria-label="Back &lt;x&gt;"'), 'labels are escaped');
    for (const ok of ['https://openvibe.chat/x', '/rooms?x=1', '?tab=a', '#top']) assert.strictEqual(kit.url(ok), ok, ok);
    for (const bad of ['javascript:x', '//evil.example/', 'data:text/html,x', ' vbscript:x']) assert.strictEqual(kit.url(bad), '#', bad);
    assert.ok(kit.row({ href: '//evil.example', title: 'x' }).includes('href="#"'), 'protocol-relative links are refused');
    assert.ok(kit.mark({ name: 'A', src: 'javascript:x' }).startsWith('<span'), 'a bad picture URL falls back to letters');
}

// ── The head and its tabs ──
{
    const tabs = kit.tabs({ base: '/settings', items: [{ key: 'look', label: 'Look' }, { key: 'sound', label: 'Sound', count: 2 }], active: 'sound' });
    assert.ok(tabs.includes('href="/settings?tab=look"') && tabs.includes('href="/settings?tab=sound" aria-current="page"'));
    assert.ok(tabs.includes('<span class="ovk-tab-n">2</span>'));
    assert.ok(kit.tabs({ base: '/x?a=1', items: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] }).includes('href="/x?a=1&amp;tab=a"'), 'a base with a query gets &');
    assert.strictEqual(kit.tabs({ base: '/x', items: [{ key: 'only', label: 'Only' }] }), '', 'one tab is no tabs');
    assert.strictEqual(kit.tabOf({ tab: 'sound' }, ['look', 'sound']), 'sound');
    assert.strictEqual(kit.tabOf({ tab: 'nope' }, ['look', 'sound']), 'look', 'unknown → the first');
    assert.strictEqual(kit.tabOf({}, ['look', 'sound']), 'look');
    assert.strictEqual(kit.tabOf({ view: 'b' }, ['a', 'b'], 'view'), 'b', 'another parameter name');
    const h = kit.head({ title: 'Settings', tabs, actions: [kit.iconButton({ href: '/help', icon: 'help', label: 'Help' })] });
    assert.ok(/^<header class="ovk-head">/.test(h) && h.indexOf('ovk-tabs') > h.indexOf('ovk-head-row'), 'the tabs sit inside the sticky head');
    assert.ok(h.includes('<h1>Settings</h1>') && h.includes('aria-label="Help" title="Help"'));
    assert.ok(kit.head({ title: 'x', sticky: false }).includes('ovk-head--static'));
    assert.ok(kit.head({ title: 'Settings', icon: 'gear' }).includes('class="ovk-heading-icon"><svg'));
}

// ── Rows and lists ──
{
    const r = kit.row({ href: '/r/a', mark: kit.mark({ name: 'Night Owls' }), title: 'Night Owls', meta: '14:05', metaIso: '2026-10-28T14:05:00Z', sub: 'Late chats', unread: 12 });
    assert.ok(r.startsWith('<li class="ovk-row ovk-row--unread">') && r.includes('<a href="/r/a">'));
    assert.ok(r.includes('<time datetime="2026-10-28T14:05:00Z">14:05</time>'));
    assert.ok(r.includes('aria-label="12 new">9+<'), 'more than nine reads 9+');
    assert.ok(r.includes('>NO</span>'), 'two initials');
    const s = kit.row({ title: 'ann', trail: '<form>…</form>' });
    assert.ok(s.includes('ovk-row--static') && !s.includes('<a '), 'a row without href is static with its own controls');
    assert.strictEqual(kit.list([]), '', 'an empty list without an empty line is nothing');
    assert.ok(kit.list([], { title: 'Rooms', empty: 'None yet' }).includes('<p class="ovk-empty-line">None yet</p>'));
    assert.ok(kit.list([r], { title: 'Rooms', more: { href: '/rooms', label: 'All' } }).includes('<a href="/rooms">All</a>'));
    assert.strictEqual(kit.mark({ name: 'Ann' }), kit.mark({ name: 'Ann' }), 'the same name, the same colour');
    assert.ok(kit.mark({ name: 'x', square: true }).includes('ovk-mark--square'));
    assert.ok(kit.mark({ name: 'émile zola' }).includes('>ÉZ<'), 'letters beyond ASCII');
}

// ── Settings rows, folds, menus ──
{
    assert.ok(kit.switchRow({ name: 'compact', label: 'Compact', hint: 'Less space', on: true }).includes('class="ovk-switch" name="compact" value="1" checked'));
    const sw = kit.switchRow({ name: 'burn', icon: 'flame', title: 'Burn after reading', line: 'Gone once it is read', checked: true });
    assert.ok(sw.startsWith('<label class="ovk-set-row ovk-set-switch">') && sw.includes('class="ovk-set-ic" aria-hidden="true"><svg'));
    assert.ok(sw.includes('role="switch"') && sw.includes('type="checkbox"') && sw.includes('value="1" checked'), 'the switch is a working checkbox');
    assert.ok(sw.includes('Burn after reading') && sw.includes('Gone once it is read'), 'title and one line');
    assert.ok(!kit.switchRow({ name: 'n', title: 'No icon', line: 'x' }).includes('ovk-set-ic'), 'no icon, no tile');
    assert.ok(kit.switchRow({ name: 'n', label: 'Old name', hint: 'Old hint', on: true }).includes('>Old name<small>Old hint</small>'), 'label/hint/on still work');
    assert.ok(kit.rangeRow({ name: 'v', label: 'Volume', value: 40 }).includes('value="40"') && kit.rangeRow({ name: 'v', label: 'V', value: 40 }).includes('aria-valuetext="40 percent"'));
    assert.ok(kit.selectRow({ name: 'who', label: 'Who', options: [['all', 'Everyone'], ['none', 'Nobody']], value: 'none' }).includes('<option value="none" selected>Nobody</option>'));
    const seg = kit.seg({ name: 'size', label: 'Text size', options: [['s', 'Small'], ['m', 'Default']], value: 'm' });
    assert.ok(seg.includes('role="radiogroup"') && seg.includes('value="m" checked'));
    const segments = kit.segmented({ name: 'visibility', value: 'unlisted', items: [{ value: 'public', label: 'Public', icon: 'globe' }, { value: 'unlisted', label: 'Unlisted', icon: 'link' }, { value: 'private', label: 'Private', icon: 'lock' }] });
    assert.ok(segments.startsWith('<span class="ovk-seg ovk-seg--fill" role="radiogroup"') && segments.includes('aria-label="visibility"'));
    assert.ok(segments.includes('value="unlisted" checked') && segments.includes('class="ovk-seg-item"') && segments.includes('class="ovk-i"'), 'segments carry icons');
    assert.ok(kit.segmented({ name: 'v', ariaLabel: 'Who sees it', items: [{ value: 'a', label: 'A' }] }).includes('aria-label="Who sees it"'), 'a standalone group still has words');
    assert.ok(kit.segmented({ name: 'v', label: 'Who sees it', items: [{ value: 'a', label: 'A' }] }).includes('aria-labelledby="ovk-seg-v"'), 'a label names the group');
    assert.ok(kit.chips({ name: 'src', options: [['kick', 'Kick', true], ['yt', 'YouTube', false]] }).includes('name="src_kick" value="1" checked'));
    const f = kit.fold({ id: 'oc-ai', title: 'AI members', meta: '2', body: '<p>x</p>' });
    assert.ok(f.startsWith('<details class="ovk-fold" id="oc-ai">') && !f.includes(' open'));
    assert.ok(kit.fold({ title: 'x', open: true, tone: 'danger' }).includes('ovk-fold--danger" open'));
    // The fold's arrow has its own size, so a page without kit.css never draws it as wide as the page.
    assert.ok(/<\/span><svg class="ovk-i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"/.test(f), 'the fold arrow is 20 px without kit.css');
    assert.ok(kit.fold({ title: 'x', icon: 'gear' }).includes('width="20" height="20"'), 'a chosen fold icon keeps the size');
    assert.ok(!kit.fold({ title: 'x', icon: 'no-such-icon' }).includes('<svg'), 'an unknown icon still draws nothing');
    const m = kit.more({ label: 'More', items: [{ href: '/a', label: 'Open' }, { action: '/b/delete', label: 'Delete', danger: true, confirm: 'Delete it?' }, null] });
    assert.ok(m.includes('role="menu"') && m.includes('data-ovk-confirm="Delete it?"') && m.includes('ovk-pop-item--danger'));
    assert.ok(kit.section({ title: 'Members', count: 3, note: 'Who', body: '<ul></ul>', id: 'mem' }).includes('aria-labelledby="mem-h"'));
    const section = kit.section({ title: 'Members & guests', icon: 'members', id: 'members', actions: [kit.button({ href: '/members', label: 'Manage members', icon: 'gear', kind: 'quiet' })], body: kit.empty({ icon: 'members', text: 'Members will appear here.', action: { href: '/invite', label: 'Invite', icon: 'plus' } }) });
    assert.ok(section.includes('aria-labelledby="members-h"') && section.includes('<h2 id="members-h">Members &amp; guests</h2>'));
    assert.ok(section.includes('ovk-section-actions') && section.includes('href="/members"') && section.includes('href="/invite"'));
    assert.ok(section.includes('ovk-heading-icon') && section.includes('ovk-empty'));
    assert.ok(kit.section({ title: 'Legacy' }).includes('><h2>Legacy</h2></section>'), 'existing sections keep their markup');
}

// ── Find, dock, numbers, notices ──
{
    const f = kit.find({ action: '/search', placeholder: 'Search rooms' });
    assert.ok(f.includes('role="search"') && f.includes('method="get"') && f.includes('aria-label="Search"'));
    const add = kit.find({ action: '/r/a/members', method: 'post', name: 'username', placeholder: 'Add by username', icon: 'plus', hidden: { role: 'member' }, required: true, pattern: '[A-Za-z0-9_]{3,24}' });
    assert.ok(add.includes('method="post"') && add.includes('<input type="hidden" name="role" value="member">') && add.includes('required pattern="[A-Za-z0-9_]{3,24}"'));
    const d = kit.dock({ action: '/r/a', placeholder: 'Message #general' });
    assert.ok(d.includes('class="ovk-dock"') && d.includes('data-ovk-enter') && d.includes('rows="1"') && d.includes('aria-label="Send"'));
    const st = kit.stats([[1234, 'messages'], [0, 'hidden'], [null, 'unknown'], ['12k', 'views']]);
    assert.ok(st.includes('<dd>1,234</dd>') && st.includes('<dd>12k</dd>') && !st.includes('hidden') && !st.includes('unknown'));
    assert.strictEqual(kit.stats([[0, 'none']]), '', 'nothing to show, no strip');
    assert.ok(st.startsWith('<dl class="ovk-stats" aria-label="In numbers" tabindex="0">'), 'the strip scrolls sideways on a phone: it can be reached by keyboard');
    assert.ok(kit.notice({ kind: 'error', text: 'No' }).includes('role="alert"'));
    assert.ok(kit.notice({ kind: 'ok', text: 'Saved' }).includes('role="status"'));
    assert.ok(kit.empty({ title: 'No rooms', text: 'Start one', action: { href: '/rooms?new=1', label: 'Start a room' } }).includes('href="/rooms?new=1"'));
    const sn = kit.snippet({ code: '<script src="x"></script>', id: 'snip' });
    assert.ok(sn.includes('data-ovk-copy="#snip"') && sn.includes('hidden') && sn.includes('&lt;script'));
    assert.ok(kit.action({ action: '/s/x/leave', icon: 'leave', label: 'Leave', confirm: 'Leave it?' }).includes('data-ovk-confirm="Leave it?"'));
}

// ── Icons, time ──
{
    assert.ok(kit.ICONS.length >= 60 && kit.ICONS.includes('send') && kit.ICONS.includes('gear'));
    for (const n of kit.ICONS) assert.ok(kit.icon(n).startsWith('<svg class="ovk-i" viewBox="0 0 24 24"') && kit.icon(n).includes('aria-hidden="true"'), n);
    assert.strictEqual(kit.icon('no-such-icon'), '');
    const now = Date.parse('2026-10-28T15:00:00Z');
    assert.strictEqual(kit.when('2026-10-28 14:05:00', now).text, '55 min ago', 'the last hour in minutes, never a UTC clock');
    assert.strictEqual(kit.when('2026-10-27T23:00:00Z', now).text, '16 h ago', 'the last day in hours');
    assert.strictEqual(kit.when('2026-10-27T10:00:00Z', now).text, 'Yesterday');
    assert.ok(kit.row({ title: 'x', meta: kit.when('2026-10-28 14:05:00', now).text, metaIso: '2026-10-28T14:05:00.000Z' }).includes('<time datetime="2026-10-28T14:05:00.000Z" data-ovk-ago>55 min ago</time>'), 'kit-web keeps it current');
    assert.ok(!kit.row({ title: 'x', meta: 'Mar 2', metaIso: '2026-03-02T10:00:00.000Z' }).includes('data-ovk-ago'));
    assert.strictEqual(kit.when('2026-10-24T10:00:00Z', now).text, 'Sat');
    assert.strictEqual(kit.when('2026-03-02T10:00:00Z', now).text, 'Mar 2');
    assert.strictEqual(kit.when('2025-03-02T10:00:00Z', now).text, '2025-03-02');
    assert.strictEqual(kit.when(now, now).text, 'just now', 'a number');
    assert.deepStrictEqual(kit.when('not a time', now), { iso: '', text: '' });
    assert.doesNotThrow(() => kit.enhance(), 'enhance is a no-op without a document');
    const web = require('../kit-web');
    assert.strictEqual(typeof web.enhance, 'function', 'kit-web.js carries the behaviour');
    assert.doesNotThrow(() => web.enhance(), 'and does nothing without a document');
    let seen = null;
    globalThis.OpenVibeKitWeb = { enhance: (el) => { seen = el; } };
    kit.enhance('container');
    assert.strictEqual(seen, 'container', 'kit.enhance() hands the page\'s markup to kit-web.js');
    delete globalThis.OpenVibeKitWeb;
}

// ── Kit 2: numbers ──
{
    assert.deepStrictEqual(['0.1', '0.027', '0.0041', '12.5', '1234.5'].map((v) => kit.num(Number(v), 'money')), ['$0.10', '$0.027', '$0.0041', '$12.50', '$1,234.50'], 'money keeps cents, and two figures under a dime');
    assert.strictEqual(kit.num(840, 'ms'), '840 ms');
    assert.strictEqual(kit.num(2400, 'ms'), '2.4 s');
    assert.strictEqual(kit.num(1234567, 'compact'), '1.2M');
    assert.strictEqual(kit.num(92, 'percent'), '92%');
    assert.strictEqual(kit.num(null), '–', 'nothing is a dash, never 0');
    assert.strictEqual(kit.num('x', 'int'), '–');
}

// ── Kit 2: steps ──
{
    const s = kit.steps({ current: 1, items: [{ label: 'Opt in', href: '/m/1' }, { label: 'Verify <it>', note: 'a DNS record' }, { label: 'Live', href: '/m/3' }] });
    assert.ok(s.startsWith('<nav class="ovk-steps" aria-label="Steps"'));
    assert.ok(s.includes('Step 2 of 3') && s.includes('<strong>Verify &lt;it&gt;</strong>'), 'the phone line says where you are, escaped');
    assert.ok(s.includes('<li class="is-done"><a href="/m/1">') && s.includes('(done)'), 'a done step links back and says it is done');
    assert.ok(s.includes('<li class="is-current" aria-current="step">'));
    assert.ok(!s.includes('href="/m/3"'), 'a later step never links ahead');
    assert.ok(kit.steps({ current: 9, items: [{ label: 'A' }, { label: 'B' }] }).includes('Step 2 of 2'), 'current is clamped');
    assert.strictEqual(kit.steps({ items: [] }), '');
}

// ── Kit 2: tables ──
{
    const t = kit.table({ caption: 'Plans', columns: [{ key: 'name', label: 'Plan', primary: true }, { key: 'price', label: 'Per month', num: true, fmt: 'money' }, { key: 'site', label: 'Site', hide: 'sm' }, { key: 'raw', label: 'Raw', html: true }],
        rows: [{ name: 'CX22 <b>', price: 4.5, site: { text: 'hetzner.com', href: 'https://hetzner.com' }, raw: '<code>x</code>' }, { name: 'Bad', price: null, site: { text: 'x', href: 'javascript:alert(1)' } }] });
    assert.ok(t.includes('ovk-table--stack') && t.includes('<caption>Plans</caption>'));
    assert.ok(t.includes('<th scope="row" class="is-primary" data-label="Plan">CX22 &lt;b&gt;</th>'), 'the primary cell heads its row, escaped');
    assert.ok(t.includes('<td class="is-num" data-label="Per month">$4.50</td>'), 'numbers are formatted and right-aligned');
    assert.ok(t.includes('<a href="https://hetzner.com">hetzner.com</a>') && !t.includes('javascript:'), 'links are checked');
    assert.ok(t.includes('class="is-hide-sm"') && t.includes('<code>x</code>'), 'html columns pass trusted markup');
    assert.ok(t.includes('data-label="Per month">–</td>'), 'a missing number is a dash');
    // 4.242.0 (plan Y.1 A10): an empty table is the designed empty card (rule 141), with its words as text.
    { const e = kit.table({ columns: [{ key: 'a', label: 'A' }], rows: [], empty: 'Nothing yet' });
      assert.ok(e.startsWith('<div class="ovk-table-empty"><div class="ovk-empty">') && e.includes('<p>Nothing yet</p>') && e.includes('<svg'), 'an empty table is the empty card'); }
}

// ── Kit 2: charts ──
{
    const day = 86400000, t0 = Date.UTC(2026, 8, 1);
    const line = kit.chart({ type: 'line', title: 'Price', x: { time: true }, y: { fmt: 'money', zero: false }, series: [{ name: 'Price <x>', points: [[t0, 12], [t0 + day, null], [t0 + 2 * day, 10.5], [t0 + 30 * day, 9.99]] }] });
    assert.ok(line.startsWith('<figure class="ovk-chart ovk-chart--line"'));
    assert.ok(/<path class="ovk-chart-line" d="M[^"]*M/.test(line), 'a null breaks the line in two');
    assert.ok(line.includes('preserveAspectRatio="none"'), 'the picture stretches; strokes keep their width in CSS');
    assert.ok(line.includes('class="ovk-chart-yt"') && line.includes('$12.00'), 'y ticks are real text, formatted');
    assert.ok(line.includes('>Sep 1<') || line.includes('>Sep 2<'), 'x ticks fall on days');
    assert.ok(line.includes('Price &lt;x&gt; <b>$9.99</b>'), 'the legend says the latest value, escaped');
    assert.ok(line.includes('<div class="ovk-sr"><table><caption>Price</caption>'), 'a table with the same numbers for screen readers, in a box that can be 1 px wide (a table cannot)');
    const raw = line.match(/data-ovk-chart="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    const data = JSON.parse(raw);
    assert.strictEqual(data.x.length, 4);
    assert.strictEqual(data.s[0].v[1], null, 'the readout knows the gap');
    assert.strictEqual(data.x[0][0], 0);
    assert.strictEqual(data.x[3][0], 100);
    const sc = kit.chart({ type: 'scatter', x: { label: 'Cost', fmt: 'money' }, y: { label: 'Elo', fmt: 'int', zero: false }, points: [{ label: 'a', x: 0.1, y: 1000, best: true, mark: true }, { label: 'b <i>', x: 0.4, y: 1080, best: true, href: '/m/b' }, { label: 'c', x: 0.2, y: 990 }] });
    assert.ok(sc.includes('class="ovk-chart-front"'), 'the frontier is drawn through the best points');
    assert.ok(sc.includes('<a href="/m/b" class="ovk-chart-dot is-best is-right"'), 'a point can link; one on the right opens its label leftwards');
    assert.ok(sc.includes('aria-label="b &lt;i&gt;: Elo 1,080, Cost $0.40"'), 'every point says its values');
    const bar = kit.chart({ type: 'bar', y: { fmt: 'int' }, series: [{ name: 'Clips', points: [['Mon', 4], ['Tue', 8], ['Wed', null]] }] });
    assert.strictEqual((bar.match(/class="ovk-chart-bar[ "]/g) || []).length, 3);
    assert.ok(bar.includes('is-none') && bar.includes('aria-label="Tue: 8"'));
    assert.strictEqual(kit.chart({ series: [] }), '', 'no data, no chart');
}

// ── Kit 2: rank, meter, drop, receipt, page ──
{
    const r = kit.rank({ base: 900, fmt: 'int', items: [{ name: 'gpt <x>', href: '/m/1', value: 1086, interval: 14, delta: 2, note: '4,812 votes' }, { name: 'b', value: 1000, delta: -1 }, { name: 'c', value: 900, delta: 'new' }] });
    assert.ok(r.includes('<ol class="ovk-rank"') && r.includes('<a class="ovk-rank-link" href="/m/1">gpt &lt;x&gt;</a>'));
    assert.ok(r.includes('<b>1,086</b><small>± 14</small>') && r.includes('aria-label="up 2"') && r.includes('is-new'));
    assert.ok(r.includes('--v:1.000') && r.includes('--v:0.000'), 'bars run from the base to the top value');
    assert.ok(kit.meter({ value: 95, label: 'Disk', tone: 'auto' }).includes('ovk-meter--bad'), 'auto: red near a limit');
    assert.ok(!kit.meter({ value: 95, label: 'Confidence' }).includes('ovk-meter--'), 'without a tone, more is just more');
    assert.ok(kit.meter({ value: 150, max: 100 }).includes('aria-valuenow="100"'), 'clamped');
    const d = kit.drop({ name: 'image', accept: 'image/*', label: 'Drop <a> picture', camera: true, auto: true });
    assert.ok(d.includes('type="file" class="ovk-drop-input" id="ovk-drop-image" name="image" accept="image/*"') && d.includes('data-ovk-auto'));
    assert.ok(d.includes('<label for="ovk-drop-image" class="ovk-drop-zone">') && d.includes('Drop &lt;a&gt; picture'));
    assert.ok(d.includes('capture="environment"') && d.includes('ovk-drop-cam" hidden'), 'the camera waits for kit-web on a phone');
    assert.ok(!/data-ovk-drop-cam[^>]*name=/.test(d) && !/name="[^"]*"[^>]*data-ovk-drop-cam/.test(d), 'the camera input has no name, so an unused one never posts an empty file');
    const rc = kit.receipt({ title: 'Read', body: '<p>Hi</p>', facts: [['Model', 'ocr <2>'], ['Cost', '$0.002'], ['Empty', ''], ['Confidence', { html: '<span class="x"></span>' }]] });
    assert.ok(rc.includes('<dt>Model</dt><dd>ocr &lt;2&gt;</dd>') && rc.includes('<span class="x"></span>') && !rc.includes('Empty'), 'facts: escaped, trusted html when asked, blanks left out');
    const pg = kit.page({ head: '<header>h</header>', body: 'B', side: 'S', wide: true });
    assert.ok(pg.startsWith('<main class="ovk-page ovk-page--wide" id="main"><header>h</header><div class="ovk-split"><div class="ovk-main">B</div><aside class="ovk-side">S</aside>'));
    assert.strictEqual(kit.page({ body: 'B' }), '<main class="ovk-page" id="main">B</main>');
    assert.strictEqual(kit.VERSION, 2);
}

// ── The tool frame (4.55.0): toolHead, toolInput, tries, answer, family, tool ──
{
    const h = kit.toolHead({ icon: 'globe', hue: 190, crumb: { href: '/network', label: 'Network <tools>' }, title: 'Whois <b>', task: 'Who "registered" it' });
    assert.ok(h.startsWith('<header class="ovk-tool-head" style="--ovk-tint-h:190">'), 'the family tint is a hue number');
    assert.ok(h.includes('<a class="ovk-tool-crumb" href="/network">Network &lt;tools&gt;') && h.includes('<h1 class="ovk-tool-title">Whois &lt;b&gt;</h1>'));
    assert.ok(h.includes('<p class="ovk-tool-task">Who &quot;registered&quot; it</p>'));
    const evil = kit.toolHead({ title: 'x', hue: 'red;background:url(x)' });
    assert.ok(/--ovk-tint-h:\d+"/.test(evil) && !evil.includes('url('), 'a hue that is no number is hashed, never written into the style');
    assert.ok(kit.toolHead({ title: 'x', hue: -30 }).includes('--ovk-tint-h:330') && kit.toolHead({ title: 'x', hue: 725 }).includes('--ovk-tint-h:5'));
    assert.ok(kit.toolHead({ title: 'Solo' }).includes('ovk-tool-head--solo'), 'no crumb: the tile sits beside the title alone');
    assert.ok(kit.toolHead({ title: 'x', crumb: { href: 'javascript:alert(1)', label: 'c' } }).includes('href="#"'), 'a crumb link is kept only when it is http(s) or a path');
    assert.ok(kit.toolHead({ title: 'x', level: 2 }).includes('<h2 class="ovk-tool-title">'));
    const fh = kit.toolHead({ title: 'PNG Converter', facts: ['Free', { text: 'Runs in your browser: nothing is uploaded', icon: 'lock' }, '', null, 'Files up to <50> MB'] });
    assert.ok(fh.includes('<ul class="ovk-tool-facts"><li>Free</li><li><svg class="ovk-i"') && fh.includes('Runs in your browser: nothing is uploaded</li><li>Files up to &lt;50&gt; MB</li></ul></header>'), 'the terms: escaped, blanks left out, an icon when asked');
    assert.ok(!kit.toolHead({ title: 'x' }).includes('ovk-tool-facts'), 'no terms, no list');

    const t = kit.tries({ name: 'q', items: [{ value: 'a b&c' }, { label: 'IP', value: '1.1.1.1' }, { label: 'Docs', href: 'javascript:x' }, null] });
    assert.ok(t.startsWith('<p class="ovk-try"><span>Try</span>'));
    assert.ok(t.includes('<a href="?q=a%20b%26c" data-ovk-try="a b&amp;c" data-ovk-name="q">a b&amp;c</a>'), 'without JavaScript an example is a link that runs the tool from the query');
    assert.ok(t.includes('data-ovk-try="1.1.1.1" data-ovk-name="q">IP</a>'));
    assert.ok(t.includes('<a href="#">Docs</a>'), 'an example link is sanitised like every other');
    assert.strictEqual(kit.tries({ items: [] }), '', 'no examples, nothing drawn');

    const i = kit.toolInput({ name: 'q', label: 'Domain or IP', placeholder: 'example.com', button: 'Look up', value: 'x"y', inputmode: 'url', tries: { items: [{ value: 'openvibe.network' }] } });
    assert.ok(i.startsWith('<form class="ovk-tool-form" method="get" action="?">'));
    assert.ok(i.includes('<label class="ovk-tool-label" for="ovk-tool-q">Domain or IP</label>') && i.includes('value="x&quot;y"') && i.includes('inputmode="url"'));
    assert.ok(i.includes('data-ovk-clear="#ovk-tool-q" aria-label="Clear" title="Clear">'), 'a box with text shows its clear button');
    assert.ok(kit.toolInput({ name: 'q' }).includes('title="Clear" hidden>'), 'an empty box hides it until there is text');
    assert.ok(i.includes('<button type="submit" class="ovk-btn ovk-btn--primary ovk-tool-go">') && i.includes('<span>Look up</span>'));
    assert.ok(i.includes('data-ovk-for="#ovk-tool-q"') && i.endsWith('</p></form>'), 'its examples point at its own box');
    assert.ok(kit.toolInput({ name: 'q', type: 'password' }).includes('type="text"'), 'only plain text types');
    assert.ok(!/<input id="ovk-tool-q"[^>]*aria-label=/.test(kit.toolInput({ name: 'q', label: 'L' })), 'a labelled box needs no aria-label');

    const a = kit.answer({ title: 'openvibe.network', badge: { text: 'Registered', tone: 'ok' }, actions: ['<button>c</button>'],
        rows: [['Registrar', 'Cloud <flare>'], ['Expires', '2027', { text: 'in 10 months', tone: 'warn' }], ['Created', '2025', '1 year ago'], ['Empty', ''], ['NS', { html: 'a<br>b' }]],
        next: ['<a class="n">Watch</a>'], id: 'ans' });
    assert.ok(a.startsWith('<section class="ovk-answer" id="ans" aria-live="polite">'), 'the answer is announced when it arrives');
    assert.ok(a.includes('<h2>openvibe.network</h2><span class="ovk-badge ovk-badge--ok">Registered</span><span class="ovk-answer-acts"><button>c</button></span>'));
    assert.ok(a.includes('<div><dt>Registrar</dt><dd>Cloud &lt;flare&gt;</dd></div>') && !a.includes('Empty'), 'rows: escaped, blanks left out');
    assert.ok(a.includes('2027 <span class="ovk-pill ovk-pill--warn">in 10 months</span>') && a.includes('2025 <span class="ovk-pill">1 year ago</span>'));
    assert.ok(a.includes('<dd>a<br>b</dd>') && a.includes('<div class="ovk-answer-next"><a class="n">Watch</a></div>'));
    const bad = kit.answer({ title: 'Not valid JSON', tone: 'bad', body: '<p>x</p>', live: false });
    assert.ok(bad.startsWith('<section class="ovk-answer ovk-answer--bad">') && bad.includes('<div class="ovk-answer-body"><p>x</p></div>'));
    assert.ok(kit.answer({ body: 'B' }).includes('aria-label="Answer"') && !kit.answer({ body: 'B' }).includes('ovk-answer-head'), 'no title, no head');

    const f = kit.family({ title: 'Network tools', more: { href: '/network', label: 'All 22' }, items: [{ href: '/whois', label: 'Whois Lookup', short: 'Whois', current: true }, { href: '/dns', label: 'DNS Lookup' }, { label: '' }] });
    assert.ok(f.startsWith('<nav class="ovk-family" aria-label="Network tools">') && f.includes('<a href="/network">All 22</a>'));
    assert.ok(f.includes('<a href="/whois" aria-current="page"><span class="ovk-family-short">Whois</span><span class="ovk-family-full">Whois Lookup</span></a>'), 'short on a phone, full beside the tool');
    assert.ok(f.includes('<a href="/dns">DNS Lookup</a>') && (f.match(/<a href/g) || []).length === 3, 'an item with no label is left out');
    assert.strictEqual(kit.family({ items: [] }), '');

    const w = kit.tool({ head: '<header>H</header>', input: '<form>I</form>', family: '<nav>F</nav>', folds: [kit.fold({ title: 'About' }), '', kit.fold({ title: 'Questions' })], related: '<ul>R</ul>', id: 'tool' });
    assert.ok(w.startsWith('<div class="ovk-tool" id="tool"><header>H</header><div class="ovk-tool-card"><form>I</form></div><div class="ovk-tool-out"></div><nav>F</nav>'), 'the order: head, box, answer slot, family');
    assert.ok(w.includes('<div class="ovk-tool-folds"><details class="ovk-fold">') && (w.match(/<details/g) || []).length === 2 && w.endsWith('<div class="ovk-tool-related"><ul>R</ul></div></div>'));
    assert.ok(kit.tool({ answer: '<section>A</section>' }).includes('<div class="ovk-tool-out"><section>A</section></div>'), 'the answer goes in its slot');
}

// kit-web.js marks what it has wired under a name of its own: data-ovk-copy="#id" is dataset.ovkCopy, so a mark of the
// same name was set by the markup itself, and copy buttons, sheets and confirms were never wired (fixed in 4.55.0).
{
    for (const file of ['kit-web.js', 'kit-data-web.js']) {
        const src = require('fs').readFileSync(require('path').join(__dirname, '..', file), 'utf8');
        assert.ok(/const once = \(el, key\) => \{ const k = `\$\{key\}Wired`;/.test(src), `${file}: once() keeps its mark apart from the data-ovk-* attribute it wires`);
        const keys = [...src.matchAll(/once\(\w+, '(\w+)'\)/g)].map((m) => m[1]);
        assert.ok(keys.length >= 3 && keys.every((k) => !/Wired$/.test(k)), `${file}: once() adds the suffix itself`);
    }
}

// The left sidebar (4.60.0, L35): vertical navigation, sections, a drawer on a phone opened and closed on the document.
{
    const html = kit.sidebar({
        id: 'side', label: 'Codes', action: { href: '/', label: 'New chat', icon: 'pencil' }, find: { action: '/tasks', placeholder: 'Search' },
        nav: [{ href: '/agents', label: 'Agents', icon: 'members' }, { href: '/machines', label: 'Machines', icon: 'computer', here: true }, { href: '/approvals', label: 'Approvals', icon: 'hand', count: 140 }, { href: 'javascript:x', label: '<b>x</b>', dot: 'needs' }],
        sections: [{ title: 'Today', items: [{ href: '/t/1', label: 'Fix <it>', meta: '2m', dot: 'busy' }] }, { title: 'Earlier', items: [], empty: 'Nothing yet' }],
    });
    assert.match(html, /^<aside class="ovk-sidebar" id="side" aria-label="Codes" data-ovk-sidebar>/);
    assert.ok(/<nav class="ovk-sidebar-nav" aria-label="Codes">/.test(html) && html.indexOf('ovk-sidebar-nav') < html.indexOf('ovk-sidebar-secs'), 'the navigation is a vertical list above the sections');
    assert.match(html, /<a class="ovk-sidebar-link is-here" href="\/machines" aria-current="page">/, 'the page you are on is marked');
    assert.match(html, /<b class="ovk-sidebar-count">99\+<\/b>/, 'a count, capped');
    assert.ok(html.includes('href="#"') && html.includes('&lt;b&gt;x&lt;/b&gt;') && html.includes('ovk-sidebar-dot is-needs'), 'unsafe links dropped, text escaped, a dot by kind');
    assert.ok(html.includes('<h2 class="ovk-sidebar-h">Today</h2>') && html.includes('Fix &lt;it&gt;') && html.includes('<p class="ovk-sidebar-empty">Nothing yet</p>'), 'sections, and an empty one says so');
    assert.ok(html.includes('data-ovk-sidebar-close') && html.includes('<label class="ovk-sr" for="side-q">'), 'a close button and a labelled search');
    assert.match(kit.sidebarButton({ id: 'side' }), /data-ovk-sidebar-open aria-controls="side" aria-expanded="false"/);
    // 4.102.0: a second line, and data attributes a page's script finds the row by (only data-*).
    const two = kit.sidebar({ sections: [{ items: [
        { href: '/inbox/1?c=7', label: 'Ana', meta: '2m', dot: 'needs', sub: 'Where is <my> order?', mark: '<span class="m">A</span>', attrs: { 'data-conv': 7, onclick: 'x()', 'data-x"y': 1, 'data-off': false } },
        { href: '/inbox/1?c=8', label: 'Bo', sub: 'Thanks' },
    ] }] });
    assert.ok(two.includes('<a class="ovk-sidebar-item has-sub has-mark" href="/inbox/1?c=7" data-conv="7">'), 'a mark beside two lines, the row findable by data-conv');
    assert.ok(two.includes('<span class="ovk-sidebar-s">Where is &lt;my&gt; order?</span></a>') && !two.includes('onclick') && !two.includes('data-x') && !two.includes('data-off'), 'the line escaped, only data-* attributes kept');
    assert.ok(two.includes('<a class="ovk-sidebar-item has-sub" href="/inbox/1?c=8">'), 'no mark: no mark column');
    assert.ok(!html.includes('has-sub') && !html.includes('class="ovk-sidebar-s"'), 'a one-line row is unchanged');
    assert.match(kit.withSidebar({ sidebar: html, body: '<p>x</p>' }), /^<div class="ovk-with-sidebar"><aside[\s\S]*<div class="ovk-sidebar-scrim" data-ovk-sidebar-scrim hidden><\/div><div class="ovk-with-sidebar-main"><p>x<\/p><\/div><\/div>$/);
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kit.css'), 'utf8');
    assert.ok(/@media \(max-width: 760px\) \{\s*\.ovk-with-sidebar \{ grid-template-columns: minmax\(0, 1fr\); \}\s*\.ovk-sidebar \{ position: fixed; z-index: 10060;/.test(css), 'a drawer over everything on a phone');
    const web = require('fs').readFileSync(require('path').join(__dirname, '..', 'kit-web.js'), 'utf8');
    assert.ok(/document\.addEventListener\('click', \(e\) => \{\s*const t = e\.target[\s\S]{0,200}\[data-ovk-sidebar-open\]/.test(web), 'opened from the document, so a page boost swaps in needs no wiring');
    assert.ok(/ov:boost:before', \(\) => Array\.prototype\.forEach\.call\(document\.querySelectorAll\('\.ovk-sidebar\.is-open'\)/.test(web), 'and closed by a page move');
}

// card({ date }) (4.100.0): a thing without a picture that happens on a day shows the day, not a repeated calendar icon.
{
    const dated = kit.card({ href: '/drops#d1', title: 'Nike Air Max Dolce', type: 'event', corner: '$170.00', date: '2026-11-04T15:00:00Z' });
    assert.ok(dated.includes('<span class="ovk-card-noimg ovk-card-noimg--date" aria-hidden="true"><span class="ovk-card-date-m"><span class="ovk-card-date-w">Wed</span> Nov</span><b class="ovk-card-date-d">4</b></span>'), 'the day as the cover, in UTC');
    assert.ok(!kit.card({ title: 'x', type: 'event', date: 'not a date' }).includes('--date') && !kit.card({ title: 'x', type: 'event' }).includes('--date'), 'no date, or not a date: the type icon as before');
    assert.ok(!kit.card({ title: 'x', type: 'event', image: 'https://example.com/a.jpg', date: '2026-11-04' }).includes('--date'), 'a picture wins over the date');
}

console.log('kit: builders, escaping, tabs, rows, settings, find/dock, icons, time and Kit 2 (steps, table, chart, rank, meter, drop, receipt, page), the tool frame and the sidebar ok');

// A rail's optional heading icon also turns its action into a labelled button.
{
    const h = kit.rail({ id: 'recent', title: 'Recent', icon: 'clock', more: { href: '/all', label: 'See all' }, items: ['<p>One</p>'] });
    assert.ok(h.includes('ovk-heading-icon') && h.includes('ovk-btn--quiet') && h.includes('id="recent-h"'));
}

// A page head keeps its description available without JS and refuses unsafe parent/action URLs.
{
    const h = kit.pageHead({ title: '<Record>', icon: 'video', lede: 'One line & all the detail.', back: { label: 'Home', href: 'javascript:bad' }, actions: [{ icon: 'plus', label: 'Create', href: '/new' }] });
    assert.ok(h.includes('<h1>&lt;Record&gt;</h1>'));
    assert.ok(h.includes('href="#"') && !h.includes('javascript:'));
    assert.ok(!h.includes('<details') && (h.match(/class="ovk-page-lede"/g) || []).length === 1, 'the lede once, whole (no About-this copy)');
    assert.ok(h.includes('aria-label="Create"') && h.includes('One line &amp; all the detail.'));
    assert.ok(!kit.pageHead({ title: 'Home' }).includes('<details'));
}

// A tone is a lean and a glow, never a coloured bar (4.196.0): a notice and anything with .ovk-tone take a tinted
// hairline, a soft lean toward the tone and a glow in it; the notice's icon sits in a round chip. No side stripe anywhere
// in the kit.
{
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kit.css'), 'utf8');
    assert.match(css, /\.ovk-notice, \.ovk-tone \{ --ovk-tone: var\(--ovk-accent\);[^}]*border: 1px solid color-mix\(in srgb, var\(--ovk-tone\) 32%, var\(--ovk-line\)\);[^}]*background: linear-gradient\([^;]*var\(--ovk-tone\) 13%[^;]*\);[^}]*box-shadow: 0 12px 28px -20px var\(--ovk-tone\); \}/, 'the tone: a hairline, a lean, a glow');
    for (const [cls, tone, v] of [['ok', 'good', 'ok'], ['error', 'alert', 'bad'], ['warn', 'warning', 'warn']]) {
        assert.ok(css.includes(`.ovk-notice--${cls}, .ovk-tone[data-tone="${tone}"] { --ovk-tone: var(--ovk-${v}); --ovk-tone-text: var(--ovk-${v}-text); }`), `${cls} and data-tone="${tone}" are the same tone`);
    }
    assert.match(css, /\.ovk-notice > \.ovk-i \{[^}]*border-radius: 50%;[^}]*background: color-mix\(in srgb, var\(--ovk-tone\) 20%, transparent\); color: var\(--ovk-tone-text\); \}/, 'the icon in a round chip of the tone');
    assert.ok(!/border-(left|right|inline-start):\s*[2-9]px solid/.test(css), 'no side stripe marks a tone anywhere in the kit');
    assert.match(kit.notice({ kind: 'error', text: 'x' }), /^<p class="ovk-notice ovk-notice--error" role="alert"><svg/, 'an error is still an alert with its icon first');
}
