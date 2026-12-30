'use strict';
const assert = require('assert');
const http = require('http');
const h = require('../browser-harness');
const { auditPage, pseudoStates, stateFindings } = require('../scripts/icon-alignment');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('icon-ink-detects-rendered-offsets-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// This gate must actually measure Chrome pixels. Missing Chrome is an error, never a passing geometry check.
const circle = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const pageHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:16px;background:#fff;color:#111;font:20px Arial} @media(prefers-color-scheme:dark){body{background:#111;color:#fff}}
button{box-sizing:border-box;display:inline-grid;place-items:center;width:40px;height:40px;padding:0;border:0;background:#8883;color:inherit}
svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2} section{margin:12px 0;display:flex;gap:8px;align-items:center}
#masked{mask-image:linear-gradient(#000 25%,transparent 75%)} #padding{padding-left:10px} #row-shift{transform:translateY(4px)} #row-size{width:48px;height:48px} #small svg{width:16px;height:16px}
#weight svg{stroke-width:4} #words{width:140px;display:flex;gap:8px} #words svg{transform:translateY(5px)}
#hover:hover svg,#focus:focus svg,#pressed:active svg,#labelled:hover svg{transform:translateX(4px)}
#labelled{display:flex;width:120px;gap:8px} #labelled span{text-box:trim-both cap alphabetic}
#auto-outline{position:fixed;top:29px;left:247.890625px;width:44px;height:44px;border-radius:50%;z-index:20} #auto-outline svg{width:26px;height:26px;overflow:visible} #auto-outline:focus-visible{outline:auto}
#card{display:block;width:220px;height:160px;text-align:left} #card p{margin:70px 0 0 40px}
#counter{display:flex;width:80px;gap:12px} #counter .window{display:block;overflow:hidden;height:20px;width:16px} #counter .digits{display:block;transform:translateY(-60px)} #counter .digits span{display:block;height:20px;line-height:20px;font:20px/20px Arial}
#badge-card{display:block;width:260px;height:160px;position:relative} #badge-card p{margin:0;width:150px} #badge-card .badge{position:absolute;right:0;top:80px;display:flex;align-items:center;gap:4px} #badge-card .badge span{text-box:trim-both cap alphabetic}
#inline{width:250px;line-height:26px} #inline svg{vertical-align:middle}
#first-line{display:flex;align-items:flex-start;width:240px;gap:8px;line-height:24px} #first-line svg{flex:none}
#thumb-link{display:block;width:128px;height:auto} #thumb{display:flex;align-items:center;justify-content:center;width:128px;height:72px;background:#aaa} #thumb-link small{display:block}
#glass{position:fixed;bottom:30px;right:20px;width:110px;height:44px;display:flex;gap:8px;backdrop-filter:blur(12px);background:#8884;z-index:10} #glass span{text-box:trim-both cap alphabetic} html{scrollbar-width:thin} #right{position:absolute;right:16px;top:16px} #long-page{height:4400px} #multiline{display:flex;width:240px;height:60px;gap:12px} #multiline span{line-height:20px;text-box:trim-both ex alphabetic}
#cut,#kept{display:block;overflow:hidden;white-space:nowrap;text-box:trim-both cap alphabetic} #kept{padding-block:.25em;margin-block:-.25em}
</style></head><body>
<section><button id="good">${circle}</button></section>
<div><button id="auto-outline">${circle}</button></div>
<section><button id="padding">${circle}</button></section>
<section><button id="drawing"><svg viewBox="0 0 24 24"><circle cx="16" cy="12" r="6"/><rect x="0" y="0" width="24" height="24" style="display:none"/></svg></button></section>
<section><button id="row-base">${circle}</button><button id="row-shift">${circle}</button><button id="row-size">${circle}</button><button id="small">${circle}</button><button id="weight">${circle}</button></section>
<section><button id="words">${circle}<span>Sample</span></button></section>
<section><button id="loading-label" style="display:flex;width:80px;gap:8px">${circle}<span>...</span></button></section>
<section><button id="hover">${circle}</button><button id="focus">${circle}</button><button id="pressed">${circle}</button></section>
<section><button id="labelled">${circle}<span>Read</span></button></section>
<section id="masked"><button id="faded">${circle}</button></section>
<section><button id="symbol" style="font:24px Arial">+</button></section>
<section><button id="card">${circle}<p>Words below the drawing</p></button></section>
<section><button id="counter">${circle}<span class="window"><span class="digits">${Array.from({ length: 10 }, (_, i) => '<span>' + i + '</span>').join('')}</span></span></button></section>
<section><a id="badge-card" href="#"><p>A card has several lines of preview words behind its small badge.</p><span class="badge">${circle}<span>5</span></span></a></section>
<p id="inline">${circle} An inline drawing belongs to this line, even when the sentence wraps onto several other lines.</p>
<p id="first-line">${circle}<span>A start-aligned drawing belongs to the first line of these several lines of words.</span></p>
<a id="thumb-link"><span id="thumb">${circle}</span><small>Replay removed</small></a>
<section><button id="multiline">${circle}<span>Two lines<br>of words</span></button></section><button id="right">${circle}</button><div id="long-page"></div><section><button id="tail">${circle}</button></section>
<button id="glass">${circle}<span>Read</span></button><p><span id="cut">Typing</span></p><p><span id="kept">Typing</span></p></body></html>`;
const baselineControl = { selector: '#one svg', control: '#one', ink: {}, box: { x: 10, y: 20, width: 40, height: 40 }, anchor: { x: 0, y: 10 } };
const stateResult = (entry) => ({ entries: [entry] });
assert.deepStrictEqual(stateFindings(stateResult(baselineControl), stateResult({ ...baselineControl, box: { ...baselineControl.box, y: 120 }, anchor: { x: 0, y: 110 } })), [], 'content inserted above the row is not a moved control');
assert(stateFindings(stateResult(baselineControl), stateResult({ ...baselineControl, box: { ...baselineControl.box, y: 24 } })).some((f) => f.what === 'state-centre-y'), 'moving the button within its row fails the state check');
const identifiedControl = { ...baselineControl, identity: 1, controlIdentity: 2, rowIdentity: 3 };
assert.deepStrictEqual(stateFindings(stateResult(identifiedControl), stateResult({ ...identifiedControl, identity: 4, box: { ...baselineControl.box, y: 120 } })), [], 'a replacement at the same CSS position is not the previous control');
assert(stateFindings(stateResult(identifiedControl), stateResult({ ...identifiedControl, selector: '#two svg', control: '#two', box: { ...baselineControl.box, y: 24 } })).some((f) => f.what === 'state-centre-y'), 'a surviving control is compared after its CSS position changes');
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(pageHtml); });

(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await h.launch({});
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            try {
                await p.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
                await p.goto(`http://127.0.0.1:${server.address().port}/`);
                const result = await auditPage(p, { fullPage: true });
                const roots = await auditPage(p, { root: '#good,#padding' });
                assert.strictEqual(roots.measured, 2, 'every selected component root is measured');
                await p.evaluate('document.querySelector("#good").replaceWith(document.querySelector("#good").cloneNode(true))');
                const replaced = await auditPage(p, { root: '#good,#padding' });
                assert.notStrictEqual(roots.entries.find((e) => e.control === '#good').identity, replaced.entries.find((e) => e.control === '#good').identity, 'replaced Chrome nodes receive a distinct identity');
                assert.strictEqual(roots.entries.find((e) => e.control === '#padding').identity, replaced.entries.find((e) => e.control === '#padding').identity, 'surviving Chrome nodes keep their identity between captures');
                const has = (id, what) => result.findings.some((f) => f.control === id && f.what === what);
                assert(!result.findings.some((f) => f.control === '#good'), JSON.stringify(result.findings));
                assert.deepStrictEqual(result.findings.filter((f) => f.what === 'text-cut').map((f) => f.selector), ['#cut'], 'a trimmed label that cuts its letters is found, one with room for them is not');
                assert(!result.findings.some((f) => f.control === '#glass'), 'paint hidden behind a frosted control does not contaminate its glyph or text ink');
                assert.strictEqual(result.entries.find((e) => e.control === '#loading-label').iconOnly, false, 'a loading ellipsis is a visible label, not empty space in an icon-only control');
                assert(!result.findings.some((f) => f.control === '#card'), 'a lower card paragraph is not text beside the icon');
                assert(!result.findings.some((f) => f.control === '#right'), 'full-page capture preserves the desktop scrollbar gutter: ' + JSON.stringify(result.findings.filter((f) => f.control === '#right')));
                assert(!result.findings.some((f) => f.control === '#multiline'), 'adjacent multiline label uses its entire ink block');
                assert(result.entries.find((e) => e.control === '#multiline').textInk.height > 20, 'both painted lines contribute to the optical block');
                const counter = result.entries.find((e) => e.control === '#counter');
                assert(counter.textInk && counter.textInk.height < 20, 'clipped counter digits cannot collect unrelated text ink');
                assert(counter.texts.every((t) => t.y >= counter.box.y && t.y + t.height <= counter.box.y + counter.box.height), 'hidden odometer digits are excluded before pixel subtraction');
                const badge = result.entries.find((e) => e.control === '#badge-card');
                assert(badge.textInk && badge.textInk.height < 20, 'a nested badge compares only its own count, not the surrounding card preview');
                const inline = result.entries.find((e) => e.control === '#inline');
                assert(inline.textInk && inline.textInk.height < 26, 'inline glyphs compare their own text line, not the entire paragraph');
                const firstLine = result.entries.find((e) => e.control === '#first-line');
                assert(firstLine.textInk && firstLine.textInk.height < 24, 'a start-aligned flex icon compares the first text line');
                assert(!result.findings.some((f) => f.control === '#thumb'), 'a rectangular thumbnail owns its glyph independently of the caption');
                assert(result.entries.find((e) => e.control === '#tail').ink, 'icons beyond the first capture tile are measured');
                assert(result.unmeasured.some((e) => e.selector === '#faded > svg:nth-child(1)' && e.reason === 'paint mask needs open state'), 'fade masks require an unmasked open-state capture');
                assert(!result.findings.some((f) => f.control === '#faded'), 'partial mask ink is not an off-centre drawing');
                await p.evaluate('document.querySelector("#masked").style.maskImage = "none"');
                const expanded = await auditPage(p, { root: '#masked' });
                assert.strictEqual(expanded.measured, 1, 'opening the masked list measures its complete drawing');
                assert.deepStrictEqual(expanded.findings, [], 'the expanded drawing is centred');
                assert(has('#padding', 'ink-centre-x'), 'one-sided padding displaces ink');
                assert(has('#drawing', 'ink-centre-x'), 'actual visible drawing is offset despite the centred SVG box');
                assert(has('#row-shift', 'row-centre-y'), 'row centres differ');
                assert(has('#row-size', 'row-width') && has('#row-size', 'row-height'), 'row button sizes differ');
                assert(has('#small', 'row-ink-size'), 'row glyph sizes differ');
                assert(has('#weight', 'row-stroke-weight'), 'row line weights differ');
                assert(has('#words', 'icon-text-middle'), 'visible text and glyph middles differ');
                assert(result.entries.find((e) => e.control === '#symbol').ink, 'native text symbols are measured');
                await pseudoStates(p, [['hover', 'hover'], ['focus', 'focus'], ['pressed', 'active'], ['labelled', 'hover']].map(([id, state]) => ({ selector: '#' + id, states: [state] })));
                const changed = await auditPage(p);
                for (const id of ['hover', 'focus', 'pressed']) {
                    assert(changed.findings.some((f) => f.control === '#' + id && f.what === 'ink-centre-x'), `${id} offset detected`);
                }
                assert(stateFindings(result, changed).some((f) => f.control === '#labelled' && f.what === 'state-ink-x'), 'a labelled glyph moving inside a steady control fails');
                assert.strictEqual(await p.evaluate('!!window.__ovIconInk'), false, 'temporary mutations cleaned up');
                assert.strictEqual(await p.evaluate('document.querySelector("#good svg").style.visibility'), '', 'glyph restored');
                assert.strictEqual(await p.evaluate('document.querySelector("#good circle").getAttribute("style") || ""'), '', 'temporary SVG paint properties restored');
                await pseudoStates(p, [{ selector: '#auto-outline', states: ['focus', 'focus-visible'] }]);
                for (let sample = 0; sample < 3; sample++) {
                    const focused = await auditPage(p, { root: '#auto-outline' });
                    assert.strictEqual(focused.measured, 1, 'automatic focus outline retains a measurable drawing');
                    assert.deepStrictEqual(focused.findings, [], 'automatic focus-ring antialias noise does not become displaced glyph ink');
                }
                await p.evaluate(`(() => {
                    const sample = document.createElement('button'); sample.id = 'cut-label';
                    sample.style.cssText = 'position:fixed;bottom:-18px;left:16px;display:flex;width:220px;height:80px;gap:12px;z-index:100';
                    sample.innerHTML = ${JSON.stringify(circle)} + '<span style="line-height:20px">Three lines<br>of adjacent<br>words</span>';
                    document.body.append(sample);
                })()`);
                const cut = await auditPage(p, { root: '#cut-label', visibleOnly: true });
                assert(cut.unmeasured.some((e) => e.reason === 'clipped'), 'a visible glyph with a partly offscreen label is a coverage gap');
                assert.strictEqual(cut.findings.length, 0, 'a cut label cannot invent an optical offset');
                await p.evaluate(`document.querySelector('#cut-label').style.bottom = '100px'`);
                const completeLabel = await auditPage(p, { root: '#cut-label', visibleOnly: true });
                assert(completeLabel.entries.some((e) => e.textInk && e.textInk.height > 40), 'all label lines are measured once they fit in the viewport');
                await p.evaluate(`(() => { const cover = document.createElement('div'); cover.id='label-cover'; cover.style.cssText='position:fixed;left:70px;bottom:100px;width:180px;height:30px;z-index:101;background:#888'; document.body.append(cover); })()`);
                const coveredLabel = await auditPage(p, { root: '#cut-label', visibleOnly: true });
                assert(coveredLabel.unmeasured.some((e) => e.reason === 'occluded'), 'a sheet covering only adjacent words is a coverage gap');
                assert.strictEqual(coveredLabel.findings.length, 0, 'covered words cannot invent an optical offset');
                await p.evaluate(`(() => {
                    const rail = document.createElement('div'); rail.id = 'cut-rail';
                    rail.style.cssText = 'position:fixed;left:16px;top:16px;width:30px;overflow:hidden;z-index:200';
                    rail.innerHTML = '<button id="cut-chip" style="display:flex;width:150px;gap:12px;justify-content:flex-start">' + ${JSON.stringify(circle)} + '<span>Outdoors</span></button>';
                    rail.querySelector('svg').style.flex = 'none'; document.body.append(rail);
                })()`);
                const hiddenWords = await auditPage(p, { root: '#cut-chip', visibleOnly: true });
                assert.strictEqual(hiddenWords.entries[0].iconOnly, false, 'a fully clipped label still belongs to its chip');
                assert(hiddenWords.unmeasured.some((e) => e.reason === 'clipped'), 'a horizontally scrolled label is incomplete coverage');
                assert.strictEqual(hiddenWords.findings.length, 0, 'a clipped label cannot turn a labelled chip into an off-centre icon button');
            } finally { await p.close(); }
        }
        console.log('rendered ink: padding, drawing, text, row geometry, glyph size/weight and hover/focus/pressed caught at 390/1280 dark/light');
    } finally { if (browser) await browser.close(); await new Promise((resolve) => server.close(resolve)); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
