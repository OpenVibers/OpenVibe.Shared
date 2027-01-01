'use strict';
// A tool's answer says its whole title (the owner's phone, 12-31: whois read "Registrat…", ping "Sig…" beside the badge,
// Copy and Share). When title, badge and buttons do not fit in one row, the buttons go to the next one, with the badge when
// that does not fit beside the title either. On a wide card all of it stays in one row.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('answer-title-whole-chrome: skipped'); process.exit(0); }

const css = ['kit.css', 'kit-data.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const acts = ['<button class="ovk-btn" style="min-width:44px;min-height:44px">C</button>', '<button class="ovk-btn" style="min-height:44px">Share</button>'];
const of = (title, text, tone) => kit.answer({ title, badge: { text, tone }, actions: acts, rows: [['Domain', 'openvibe.live']] });
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font:15px system-ui}${css}</style></head><body>`
    + of('Registration record', 'Registered', 'ok') + of('Sign in to run this probe', 'Account needed', 'warn') + of('DNS', 'OK', 'ok')
    + of('A very long title with averyverylongwordthatdoesnotfitanywhereatallonaphone in it', 'Registered', 'ok') + '</body></html>';
const FACTS = `[...document.querySelectorAll('.ovk-answer-head')].map((head) => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const t = head.querySelector('h2');
    return { text: t.textContent, cut: t.scrollWidth > t.clientWidth + 1, title: r(t), badge: r(head.querySelector('.ovk-badge')), acts: r(head.querySelector('.ovk-answer-acts')), head: r(head) };
})`;

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-answer-title-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        for (const width of [320, 360, 390, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await p.goto(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
            const facts = await p.evaluate(FACTS);
            assert.strictEqual(facts.length, 4);
            for (const f of facts) {
                const at = `${width} px, "${f.text.slice(0, 24)}"`;
                assert.ok(!f.cut, `${at}: the whole title`);
                assert.ok(f.acts.r <= f.head.r + 1 && f.title.r <= f.head.r + 1, `${at}: nothing sticks out`);
                assert.ok(f.head.r - f.acts.r <= 14, `${at}: the buttons stand at the right edge`);
                const level = (a, b) => a.t < b.b && b.t < a.b;
                assert.ok(width < 360 || level(f.badge, f.title) || level(f.badge, f.acts), `${at}: the badge stands beside the title or the buttons, never alone`);
            }
            const [whois, ping, dns] = facts;
            const row = (f) => f.title.b > f.acts.t + 4;   // the title stands beside the buttons
            assert.ok(row(dns), `${width} px: a short title stays beside them`);
            assert.strictEqual(row(whois), width === 1280, `${width} px: "Registration record"`);
            assert.strictEqual(row(ping), width === 1280, `${width} px: "Sign in to run this probe"`);
            assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${width} px: no sideways scroll`);
            await p.close();
        }
        console.log('answer-title-whole-chrome: whole titles at 320 to 1280 px');
    } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
