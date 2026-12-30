#!/usr/bin/env node
'use strict';
// node scripts/icon-ink-cli.js https://openvibe.example/ --out /tmp/icon-evidence
// --manifest routes.json accepts [{ url, place, open: ['#read-only-menu-button'] }]. Only explicitly listed openers
// are clicked. Login-gated routes and missing openers are coverage gaps, not passes. JSON and crops retain evidence.
const fs = require('fs');
const path = require('path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const { auditPage, pseudoStates, stateFindings, screenshotCrops } = require('./icon-alignment');

async function run(routes, { out, widths = [390, 1280], themes = ['dark', 'light'], states = ['default', 'hover', 'focus', 'active'], resume = false, log = console.log } = {}) {
    fs.mkdirSync(out, { recursive: true });
    const browser = await h.launch({});
    const results = [];
    const revision = require('crypto').createHash('sha256').update(fs.readFileSync(__filename)).update(fs.readFileSync(require.resolve('./icon-alignment'))).digest('hex').slice(0, 16);
    try {
        for (const route of routes) for (const width of widths) for (const theme of themes) {
            const label = `${new URL(route.url).host}${new URL(route.url).pathname}${new URL(route.url).search}`.replace(/[^a-z0-9-]/gi, '_') + `-${width}-${theme}`;
            const destination = path.join(out, label + '.json');
            const routeKey = JSON.stringify({ url: route.url, root: route.root || 'body', open: route.open || [] });
            if (resume && fs.existsSync(destination)) {
                const previous = JSON.parse(fs.readFileSync(destination, 'utf8'));
                if (previous.complete && previous.revision === revision && previous.routeKey === routeKey && JSON.stringify(previous.states) === JSON.stringify(states)) { results.push(previous); continue; }
            }
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 900 });
            const result = { revision, routeKey, complete: false, states, url: route.url, place: route.place || '', width, theme, cases: [], gaps: [] };
            try {
                await p.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
                const selected = BUILTIN_THEMES.find((t) => t.id === (theme === 'light' ? 'paper' : 'vibe'));
                const settings = { ov_theme: { id: selected.id, variables: selected.variables }, ov_display: { scheme: 'manual', seasonal: 'off', motion: 'full' } };
                await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { for (const [key, value] of Object.entries(${JSON.stringify(settings)})) localStorage.setItem(key, JSON.stringify(value)); } catch {}` });
                await p.goto(route.url, { maxMs: 15000 });
                result.page = await p.evaluate('({url:location.href,title:document.title,status:document.readyState,links:[...document.querySelectorAll("main a[href],nav a[href]")].map(a=>({href:a.href,text:a.innerText.trim().slice(0,60)})).filter(a=>a.text).slice(0,100)})');
                const doc = p.state.doc;
                result.http = doc && doc.status;
                if (result.http >= 400 || !result.http || /\/(login|sign-in|signin|auth)(\/|\?|$)/.test(result.page.url)) throw new Error(`Unavailable or sign-in gated (${result.http || 'no document response'})`);
                await p.evaluate(`for (const [key, value] of Object.entries(${JSON.stringify(selected.variables)})) document.documentElement.style.setProperty(key, value); document.documentElement.setAttribute('data-theme-mode', ${JSON.stringify(theme)}); document.fonts.ready.then(()=>true)`);
                const measure = async (state, baseline) => {
                    const audit = await auditPage(p, { root: route.root || 'body', fullPage: true, evidence: true });
                    if (baseline) audit.findings.push(...stateFindings(baseline, audit));
                    const prefix = label + '-' + state;
                    const frames = audit.captures || [{ capture: audit.capture, screenshot: audit.screenshot }];
                    const screenshots = [];
                    for (const [index, frame] of frames.entries()) {
                        const framePrefix = prefix + (frames.length > 1 ? '-tile-' + (index + 1) : '');
                        const screenshot = framePrefix + '.png'; screenshots.push(screenshot);
                        fs.writeFileSync(path.join(out, screenshot), Buffer.from(frame.screenshot, 'base64'));
                        const cropGroups = new Map();
                        for (const f of audit.findings) {
                            const y = f.box.y + f.box.height / 2;
                            if (!f.crop && (f.captureIndex == null ? y >= frame.capture.y && y < frame.capture.y + frame.capture.height : f.captureIndex === index)) cropGroups.set(f.control, f.box);
                        }
                        const crops = screenshotCrops(frame.screenshot, [...cropGroups.values()].map((b) => ({ x: Math.max(0, b.x - frame.capture.x - 12), y: Math.max(0, b.y - frame.capture.y - 12), width: b.width + 24, height: b.height + 24 })), frame.capture.width);
                        let n = 0;
                        for (const [control] of cropGroups) {
                            const name = framePrefix + '-crop-' + (++n) + '.png';
                            fs.writeFileSync(path.join(out, name), crops[n - 1]);
                            audit.findings.filter((f) => f.control === control && !f.crop && (f.captureIndex == null || f.captureIndex === index)).forEach((f) => { f.crop = name; });
                        }
                    }
                    result.cases.push({ state, measured: audit.measured, unmeasured: audit.unmeasured, findings: audit.findings, screenshots });
                    fs.writeFileSync(destination, JSON.stringify(result, null, 2) + '\n');
                    return audit;
                };
                const baseline = await measure('default');
                if (!baseline.measured) result.gaps.push('No painted icons measured.');
                const statesFor = async (base, prefix = '') => {
                    const controls = [...new Set(base.entries.map((e) => e.interaction || e.control))];
                    for (const state of states.filter((s) => s !== 'default')) {
                        try {
                            await pseudoStates(p, controls.map((selector) => ({ selector, states: state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                            await p.settle({ minMs: 350, maxMs: 1500 });
                            await measure(prefix + state, base);
                        } catch (error) { result.gaps.push(`${prefix}${state}: ${error.message}`); }
                        finally {
                            // Live pages may replace controls. Clear the document's forced-state snapshot.
                            try { await pseudoStates(p, controls.map((selector) => ({ selector, states: [] }))); }
                            catch { await p.send('DOM.getDocument'); }
                        }
                    }
                };
                await statesFor(baseline);
                for (const opener of route.open || []) {
                    if (!await p.evaluate(`!!document.querySelector(${JSON.stringify(opener)})`)) { result.gaps.push(`Opener missing: ${opener}`); continue; }
                    await p.evaluate(`document.querySelector(${JSON.stringify(opener)}).click()`);
                    await p.settle({ minMs: 500, maxMs: 5000 });
                    const prefix = 'open-' + (route.open.indexOf(opener) + 1);
                    const opened = await measure(prefix);
                    await statesFor(opened, prefix + '-');
                    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await p.settle({ minMs: 400, maxMs: 1000 });
                }
                result.gaps.push('Application busy and pressed toggle states require dedicated fixtures; CSS active is measured separately.');
            } catch (error) { result.error = error.message; }
            finally { await p.close(); await context.dispose(); }
            result.complete = true;
            results.push(result);
            fs.writeFileSync(path.join(out, label + '.json'), JSON.stringify(result, null, 2) + '\n');
            log(`${route.url} ${width} ${theme}: ${result.error || result.cases.reduce((n, c) => n + c.findings.length, 0) + ' findings'}`);
        }
    } finally { await browser.close(); }
    return results;
}

if (require.main === module) {
    const args = process.argv.slice(2), value = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
    const routes = args.includes('--manifest') ? JSON.parse(fs.readFileSync(value('--manifest'), 'utf8')) : args.filter((a) => /^https?:\/\//.test(a)).map((url) => ({ url }));
    if (!routes.length) { console.error('Usage: node scripts/icon-ink-cli.js <url> --out <evidence-directory> [--manifest routes.json]'); process.exitCode = 2; }
    else run(routes, { out: value('--out', '/tmp/ov-icon-ink'), widths: value('--widths', '390,1280').split(',').map(Number), themes: value('--themes', 'dark,light').split(','), states: value('--states', 'default,hover,focus,active').split(','), resume: args.includes('--resume') }).then((results) => { process.exitCode = results.some((r) => r.error || !r.complete || r.gaps.length || !r.cases.some((c) => c.measured)) ? 2 : results.some((r) => r.cases.some((c) => c.findings.length)) ? 1 : 0; }).catch((e) => { console.error(e); process.exitCode = 1; });
}
module.exports = { run };
