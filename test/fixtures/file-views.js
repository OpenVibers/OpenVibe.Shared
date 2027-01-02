'use strict';
// file-view@1 models of every kind (the plan's shape, ask 166), written by hand for ov-files.js: the reader
// (openvibe-shared/files) is built beside it, so the drawing is tested against the contract, not against a reader.
// test/ov-files.test.js, test/ov-files-chrome.test.js and scripts/build-files-demo.js draw them.

const STATUS = ['affected', 'safe', 'affected', 'unknown', 'safe', 'affected', 'safe', 'safe'];
const rows = [];
for (let i = 1; i <= 60; i++) {
    const amount = Math.round(40 + 2360 * Math.pow(((i * 37) % 61) / 60, 2.4)) + (i % 3 ? 0.5 : 0);
    rows.push([
        `user${String(i).padStart(3, '0')}`,
        STATUS[i % STATUS.length],
        amount.toLocaleString('en-US'),
        `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
        i % 4 ? 'yes' : 'no',
        i === 7 ? '=HYPERLINK("https://evil.example","press")' : i === 9 ? '@SUM(A1:A9)' : i === 11 ? '' : `Note ${i}`,
        i % 5 ? `https://openvibe.network/@user${i}` : '',
    ]);
}
const amounts = rows.map((r) => Number(r[2].replace(/,/g, '')));
const lo = Math.min(...amounts), hi = Math.max(...amounts);
const bins = new Array(10).fill(0);
amounts.forEach((a) => { bins[Math.min(9, Math.floor((a - lo) / (hi - lo) * 10))]++; });
const count = (i) => { const m = new Map(); rows.forEach((r) => m.set(r[i], (m.get(r[i]) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };

const table = {
    v: 1, reader: 1, kind: 'table', id: 'med_affected01', name: 'affected-accounts.csv', mime: 'text/csv', bytes: 48211, title: 'Affected accounts',
    facts: [{ label: 'Rows', value: '1,204' }, { label: 'Columns', value: '7' }, { label: 'Separator', value: 'comma' }],
    text: 'account status amount seen active note profile', cut: { shown: 60, total: 1204, of: 'rows' }, findings: [], problem: null,
    table: { sheets: [{ name: 'affected-accounts', total: 1204, columns: [
        { name: 'account', type: 'text', empty: 0, distinct: 60, min: null, max: null, bins: null, top: null },
        { name: 'status', type: 'text', empty: 0, distinct: 3, min: null, max: null, bins: null, top: count(1) },
        { name: 'amount', type: 'number', empty: 0, distinct: 60, min: lo, max: hi, bins, top: null },
        { name: 'seen', type: 'date', empty: 0, distinct: 28, min: '2026-12-01', max: '2026-12-28', bins: [6, 5, 7, 4, 6, 8, 5, 6, 7, 6], top: null },
        { name: 'active', type: 'yesno', empty: 0, distinct: 2, min: null, max: null, bins: null, top: count(4) },
        { name: 'note', type: 'text', empty: 1, distinct: 59, min: null, max: null, bins: null, top: null },
        { name: 'profile', type: 'link', empty: 12, distinct: 48, min: null, max: null, bins: null, top: null },
    ], rows }] },
};

const tree = {
    v: 1, reader: 1, kind: 'tree', id: 'med_config02', name: 'site.json', mime: 'application/json', bytes: 1840, title: null,
    facts: [{ label: 'Keys', value: '31' }, { label: 'Depth', value: '4' }], text: 'site name hosts limits', cut: null, findings: [], problem: null,
    tree: { depth: 4, keys: 31, json: JSON.stringify({
        name: 'OpenVibe.Blog', public: true, version: 3, owner: null,
        hosts: ['openvibe.blog', 'www.openvibe.blog'],
        limits: { upload: { bytes: 26214400, kinds: ['csv', 'json', 'pdf', 'png'] }, rate: { perMinute: 120, burst: 30 } },
        people: [{ name: 'ana', role: 'owner', since: '2026-03-01' }, { name: 'bo', role: 'editor', since: '2026-09-12' }, { name: 'cy', role: 'editor', since: '2026-11-30' }],
        'a/b~c': 'a key with a slash and a tilde',
        html: '<img src=x onerror=alert(1)>',
    }) },
};

const markdown = {
    v: 1, reader: 1, kind: 'markdown', id: 'med_readme03', name: 'incident-notes.md', mime: 'text/markdown', bytes: 2210, title: 'Incident notes',
    facts: [{ label: 'Words', value: '184' }, { label: 'Reading', value: '1 min' }], text: 'What happened', cut: null, findings: [], problem: null,
    markdown: { words: 184, minutes: 1, headings: [{ level: 1, text: 'What happened', id: 'what-happened' }, { level: 2, text: 'Who was affected', id: 'who-was-affected' }, { level: 2, text: 'What we changed', id: 'what-we-changed' }],
        source: '# What happened\n\nOn **2 January** a key was rotated late. <script>alert(1)</script>\n\n## Who was affected\n\n- 1,204 accounts\n- no payments\n\n## What we changed\n\nSee [the runbook](https://openvibe.network/docs) and `keys.rotate()`.\n' },
};

const code = {
    v: 1, reader: 1, kind: 'code', id: 'med_code04', name: 'rotate.js', mime: 'text/javascript', bytes: 612, title: null,
    facts: [{ label: 'Lines', value: '18' }, { label: 'Language', value: 'JavaScript' }], text: 'rotate keys', cut: null, findings: [], problem: null,
    code: { lang: 'javascript', lines: 18, source: [
        '\'use strict\';', '// Rotates the signing keys, oldest first, and keeps the last two for a day so open sessions stay valid.',
        'const keys = require(\'./keys\');', '', 'async function rotate({ now = Date.now(), keep = 2 } = {}) {', '    const all = await keys.list();',
        '    const old = all.filter((k) => now - k.made > 30 * 86400e3);', '    for (const k of old.slice(0, -keep)) {', '        await keys.retire(k.id, { after: now + 86400e3 });',
        '    }', '    const fresh = await keys.make({ use: \'sign\' });', '    return { retired: old.length, fresh: fresh.id };', '}', '',
        'module.exports = { rotate };', '// <b>not bold</b>', '', '// end'].join('\n') },
};

const log = {
    v: 1, reader: 1, kind: 'log', id: 'med_log05', name: 'deploy.log', mime: 'text/plain', bytes: 3308, title: null,
    facts: [{ label: 'Lines', value: '24' }, { label: 'Errors', value: '3' }], text: 'deploy log', cut: null, findings: [], problem: null,
    code: { lang: 'log', lines: 24, levels: { error: 3, warn: 4, info: 14 }, source: Array.from({ length: 24 }, (x, i) => {
        const lv = [5, 13, 19].includes(i) ? 'ERROR' : [3, 8, 14, 20].includes(i) ? 'WARN' : i % 7 === 6 ? 'DEBUG' : 'INFO';
        return `2027-01-02T08:${String(10 + i).padStart(2, '0')}:00Z ${lv} step ${i + 1}: ${lv === 'ERROR' ? 'could not reach the database after 3 tries (connect ETIMEDOUT 10.0.0.4:5432)' : lv === 'WARN' ? 'slow answer from Media, 1.8 s' : 'ok'}`;
    }).join('\n') },
};

const text = {
    v: 1, reader: 1, kind: 'text', id: 'med_text06', name: 'letter.txt', mime: 'text/plain', bytes: 640, title: null,
    facts: [{ label: 'Lines', value: '6' }], text: 'Dear all', cut: null, findings: [], problem: null,
    code: { lang: 'text', lines: 6, source: 'Dear all,\n\nThe accounts in the attached sheet were affected by the late key rotation on 2 January. Nothing was paid or sent from them.\nEach of them has been asked to sign in again.\n\nThanks,\nAna' },
};

const diff = {
    v: 1, reader: 1, kind: 'diff', id: 'med_diff07', name: 'fix-rotation.diff', mime: 'text/x-diff', bytes: 1320, title: null,
    facts: [{ label: 'Files', value: '3' }, { label: 'Added', value: '14' }, { label: 'Removed', value: '5' }], text: 'diff', cut: null, findings: [], problem: null,
    diff: { files: [
        { path: 'server/keys/rotate.js', added: 9, removed: 3, hunks: [{ head: '@@ -4,7 +4,13 @@ async function rotate', lines: [' const all = await keys.list();', '-const old = all;', '+const old = all.filter((k) => now - k.made > 30 * 86400e3);', '+for (const k of old.slice(0, -keep)) {', '+    await keys.retire(k.id, { after: now + 86400e3 });', '+}', ' return { retired: old.length };'] }] },
        { path: 'server/keys/keys.js', added: 4, removed: 2, hunks: [{ head: '@@ -20,4 +20,6 @@', lines: ['-retire(id)', '-  drop(id)', '+retire(id, { after })', '+  later(id, after)', '+  log(id)', '+  return true'] }] },
        { path: 'test/rotate.test.js', added: 1, removed: 0, hunks: [{ head: '@@ -1,2 +1,3 @@', lines: [' const assert = require(\'assert\');', '+const { rotate } = require(\'../server/keys/rotate\');'] }] },
    ] },
};

const archive = {
    v: 1, reader: 1, kind: 'archive', id: 'med_zip08', name: 'evidence.zip', mime: 'application/zip', bytes: 5242880, title: null,
    facts: [{ label: 'Files', value: '7' }, { label: 'Unpacked', value: '9.4 MB' }], text: 'evidence', cut: null, findings: [], problem: null,
    archive: { total: 7, entries: [
        { path: 'evidence/', bytes: 0 }, { path: 'evidence/logs/deploy.log', bytes: 3308 }, { path: 'evidence/logs/api.log', bytes: 812044 },
        { path: 'evidence/sheets/affected-accounts.csv', bytes: 48211 }, { path: 'evidence/screens/before.png', bytes: 4102334 },
        { path: 'evidence/screens/after.png', bytes: 4410023 }, { path: 'README.txt', bytes: 640 }, { path: 'notes.md', bytes: 2210 },
    ] },
};

const pdf = {
    v: 1, reader: 1, kind: 'pdf', id: 'med_pdf09', name: 'audit-2026.pdf', mime: 'application/pdf', bytes: 1482000, title: 'Audit 2026',
    facts: [{ label: 'Pages', value: '14' }, { label: 'Made', value: '2026-12-30' }, { label: 'By', value: 'OpenVibe' }], text: 'audit', cut: null, findings: [], problem: null,
    pages: { count: 14 }, media: { url: '/docs/files-demo.pdf', poster: null, width: null, height: null, seconds: null, playable: true },
};

const image = {
    v: 1, reader: 1, kind: 'image', id: 'med_pic10', name: 'poster.svg', mime: 'image/svg+xml', bytes: 2210, title: 'The card poster',
    facts: [{ label: 'Size', value: '1280 × 720' }], text: '', cut: null, findings: [], problem: null,
    media: { url: '/docs/card-preview-poster.svg', poster: null, width: 1280, height: 720, seconds: null, playable: true },
};

const video = {
    v: 1, reader: 1, kind: 'video', id: 'med_vid11', name: 'walkthrough.mp4', mime: 'video/mp4', bytes: 18400000, title: 'Walkthrough',
    facts: [{ label: 'Length', value: '0:42' }, { label: 'Size', value: '1280 × 720' }], text: '', cut: null, findings: [], problem: null,
    media: { url: '/docs/files-demo.mp4', poster: '/docs/card-preview-poster.svg', width: 1280, height: 720, seconds: 42, playable: true },
    subtitles: { lines: [{ at: 0, text: 'This is the new files view.' }, { at: 6.5, text: 'Press a bar to see only those rows.' }, { at: 14, text: 'Every row has its own link.' }] },
};

const audio = {
    v: 1, reader: 1, kind: 'audio', id: 'med_aud12', name: 'standup.opus', mime: 'audio/ogg', bytes: 940000, title: 'Stand-up, 2 January',
    facts: [{ label: 'Length', value: '1:15' }], text: '', cut: null, findings: [], problem: null,
    media: { url: '/docs/files-demo.opus', poster: null, width: null, height: null, seconds: 75, playable: true },
    subtitles: { lines: [{ at: 0, text: 'Morning, everyone.' }, { at: 4, text: 'The rotation fix is out.' }, { at: 21.5, text: 'Next: the covered copy.' }] },
};

const subtitles = {
    v: 1, reader: 1, kind: 'subtitles', id: 'med_vtt13', name: 'walkthrough.en.vtt', mime: 'text/vtt', bytes: 420, title: null,
    facts: [{ label: 'Lines', value: '4' }, { label: 'Length', value: '0:31' }], text: '', cut: null, findings: [], problem: null,
    subtitles: { lines: [{ at: '00:00:00.000', text: 'This is the new files view.' }, { at: '00:00:06.500', text: 'Press a bar to see only those rows.' }, { at: '00:00:14.000', text: 'Every row has its own link.' }, { at: '00:00:31.000', text: '<i>Music</i>' }] },
};

const calendar = {
    v: 1, reader: 1, kind: 'calendar', id: 'med_ics14', name: 'launch.ics', mime: 'text/calendar', bytes: 980, title: null,
    facts: [{ label: 'Events', value: '3' }], text: '', cut: null, findings: [], problem: null,
    calendar: { events: [{ at: '2027-01-05T14:00:00Z', end: '2027-01-05T15:00:00Z', title: 'Files review', place: 'Chat, #files' }, { at: '2027-01-08', end: null, title: 'Blog gets files', place: '' }, { at: '2027-01-12T09:30:00Z', end: null, title: 'Media viewer', place: 'OpenVibe.Media' }] },
};

const notebook = {
    v: 1, reader: 1, kind: 'notebook', id: 'med_nb15', name: 'affected.ipynb', mime: 'application/x-ipynb+json', bytes: 7200, title: null,
    facts: [{ label: 'Cells', value: '3' }], text: '', cut: null, findings: [], problem: null,
    notebook: { cells: [{ type: 'markdown', source: '**Affected** accounts by day', image: null }, { type: 'code', source: 'df.groupby("seen").size()', image: null }, { type: 'output', source: 'seen\n2026-12-01    6\n2026-12-02    5', image: null }] },
};

const geo = {
    v: 1, reader: 1, kind: 'geo', id: 'med_geo16', name: 'stores.geojson', mime: 'application/geo+json', bytes: 3100, title: null,
    facts: [{ label: 'Places', value: '6' }], text: '', cut: null, findings: [], problem: null,
    geo: { points: [[13.4, 52.5], [2.35, 48.86], [-0.12, 51.5], [12.5, 41.9], [-3.7, 40.4], [4.9, 52.37]], bounds: [-3.7, 40.4, 13.4, 52.5] },
};

const font = { v: 1, reader: 1, kind: 'font', id: 'med_font17', name: 'Nunito.woff2', mime: 'font/woff2', bytes: 38000, title: null, facts: [{ label: 'Family', value: 'Nunito' }, { label: 'Glyphs', value: '812' }], text: '', cut: null, findings: [], problem: null };
const model3d = { v: 1, reader: 1, kind: 'model3d', id: 'med_stl18', name: 'bracket.stl', mime: 'model/stl', bytes: 684000, title: null, facts: [{ label: 'Triangles', value: '13,680' }], text: '', cut: null, findings: [], problem: null };
const binary = { v: 1, reader: 1, kind: 'binary', id: 'med_bin19', name: 'firmware.bin', mime: 'application/octet-stream', bytes: 2097152, title: null, facts: [], text: '', cut: null, findings: [], problem: null };
const problem = {
    v: 1, reader: 1, kind: 'table', id: 'med_locked20', name: 'payroll.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: 88000, title: null,
    facts: [{ label: 'Sheets', value: '2' }], text: '', cut: null, findings: [], problem: 'This sheet is locked with a password.',
};
const owner = {
    ...table, id: 'med_owner21', name: 'signups.csv', title: null, cut: null, facts: [{ label: 'Rows', value: '3' }, { label: 'Columns', value: '2' }],
    findings: [{ what: 'email', count: 48, where: ['email'] }, { what: 'ip', count: 12, where: ['last_ip'] }],
    table: { sheets: [{ name: 'signups', total: 3, columns: [{ name: 'email', type: 'text' }, { name: 'last_ip', type: 'text' }], rows: [['a•••@g•••.com', '203.0.•.•'], ['b•••@o•••.net', '198.51.•.•'], ['c•••@e•••.org', '']] }] },
};

const ALL = { table, tree, markdown, code, log, text, diff, archive, pdf, image, video, audio, subtitles, calendar, notebook, geo, font, model3d, binary, problem, owner };
module.exports = { ALL, table, tree, markdown, code, log, text, diff, archive, pdf, image, video, audio, subtitles, calendar, notebook, geo, font, model3d, binary, problem, owner };
