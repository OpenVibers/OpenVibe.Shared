'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const h = require('../../browser-harness');
const { BUILTIN_THEMES } = require('../../builtin-themes');
const { start } = require('./icon-ink-fixture');
const { auditPage, pseudoStates, stateFindings, assertAligned, keepRed } = require('../../scripts/icon-alignment');

// A state is measured once the page has drawn it: its fonts are in and every motion that ends (a sheet sliding in, a
// hover's colour, a press) has ended, in the page's own time, then two frames are drawn; then the network has been quiet
// for 0.6 s (what the state asked for has come), and what that brought has stopped moving too. A busy machine draws those
// frames late; the audit then sees the state, not a moment on its way there, and a quick machine does not sit out a fixed
// second per state. Motion that never ends, or takes longer than 5 s (an idle turn of an icon), is paused by the audit.
const STILL_JS = `(async () => {
    await document.fonts.ready;
    const end = performance.now() + 20000;
    const ends = (a) => { const t = a.effect && a.effect.getComputedTiming(); return !!t && t.endTime <= 5000; };
    for (;;) {
        const moving = document.getAnimations().filter((a) => a.playState === 'running' && ends(a));
        if (!moving.length || performance.now() > end) break;
        await Promise.race([Promise.all(moving.map((a) => a.finished.catch(() => {}))), new Promise((ok) => setTimeout(ok, 1000))]);
    }
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    return true;
})()`;
async function still(p) {
    await p.evaluate(STILL_JS, 30000);
    await p.settle({ minMs: 0, quietMs: 600, maxMs: 30000 });
    await p.evaluate(STILL_JS, 30000);
}

async function run(width, part = '') {
    if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
        console.log(`${path.basename(process.argv[1] || 'icon-alignment', '.test.js')}: skipped (no Chrome; set CHROME_BIN)`);
        return;
    }
    const isFrame = ['frame', 'menu', 'account'].includes(part);
    const fixture = await start();
    let browser;
    try {
        browser = await h.launch({});
        for (const theme of ['dark', 'light']) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 900 });
            try {
                await p.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
                // The first-visit swipe tutorial moves the entire row on a timer. These cases compare
                // steady hover/focus/press states for someone who has already used that gesture.
                if (part === 'notifications') await p.send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('ovn-swiped', '1')" });
                await p.goto(fixture.url + (part ? '?part=' + (isFrame ? 'frame' : part) : ''));
                // Keep the rotating label's content deterministic. Its actual transition is sampled
                // below; full motion remains enabled for every other interaction and component.
                if (isFrame) await p.evaluate("document.documentElement.setAttribute('data-ov-roll', 'off')");
                const selected = BUILTIN_THEMES.find((t) => t.id === (theme === 'light' ? 'paper' : 'vibe'));
                await p.evaluate(`for (const [key, value] of Object.entries(${JSON.stringify(selected.variables)})) document.documentElement.style.setProperty(key, value); document.documentElement.setAttribute('data-theme-mode', '${theme}'); document.fonts.ready.then(()=>true)`);
                const measure = async (state, baseline) => {
                    await still(p);
                    // The menu search field is owned by the concurrent menu-one-view repair.
                    const root = isFrame ? '.openvibe-navbar, .ovs-tabs, #ovs-list, .ovs-foot' : 'body';
                    const label = `${part || 'kit-composer'}-${width}-${theme}-${state}`;
                    // ICON_AUDIT_RED (the macOS leg): a state that fails leaves its screenshots and findings in a folder
                    // of its own; one that passes, even on a second try, leaves none (keepRed).
                    const red = process.env.ICON_AUDIT_RED;
                    return keepRed(red, label, async (seen) => {
                        const r = seen(await auditPage(p, { root, fullPage: true, evidence: !!(process.env.ICON_AUDIT_EVIDENCE || red) }));
                        if (baseline) r.findings.push(...stateFindings(baseline, r));
                        if (process.env.ICON_AUDIT_EVIDENCE) {
                            fs.mkdirSync(process.env.ICON_AUDIT_EVIDENCE, { recursive: true });
                            for (const [index, frame] of (r.captures || [{ screenshot: r.screenshot }]).entries()) fs.writeFileSync(path.join(process.env.ICON_AUDIT_EVIDENCE, label + (index ? '-tile-' + (index + 1) : '') + '.png'), Buffer.from(frame.screenshot, 'base64'));
                            fs.writeFileSync(path.join(process.env.ICON_AUDIT_EVIDENCE, label + '.json'), JSON.stringify({ measured: r.measured, findings: r.findings, unmeasured: r.unmeasured }, null, 2));
                        }
                        assertAligned(r, label);
                        return r;
                    });
                };
                const baseline = await measure('default');
                if (part === 'frame') {
                    assert(await p.evaluate(`(() => {
                        const brand = document.querySelector('#openvibe-brand-btn'), r = brand.getBoundingClientRect();
                        return brand.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2));
                    })()`), 'the balance chip hit area does not cover the brand button');
                }
                if (part === 'notifications') {
                    const overflow = await p.evaluate(`(() => {
                        const bar = document.querySelector('.openvibe-nv-bar'), bounds = bar.getBoundingClientRect();
                        return [...bar.querySelectorAll('button,a')].filter((el) => {
                            const r = el.getBoundingClientRect();
                            return r.width && (r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.right > innerWidth);
                        }).map((el) => el.textContent.trim());
                    })()`);
                    assert.deepEqual(overflow, [], 'notification footer actions fit the phone without clipping their labels');
                }
                if (part === 'player' && width <= 520) {
                    // player.css's phone rules (ask 288): speed and picture-in-picture step out at 520 px and under, so
                    // the row (play, mute, slider, time, captions, fullscreen) fits; the icon cell must not bring them back.
                    const fit = await p.evaluate(`(() => {
                        const player = document.querySelector('.ov-player'), bounds = player.getBoundingClientRect();
                        const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
                        const name = (el) => el.getAttribute('aria-label') || el.className;
                        return {
                            off: [...player.querySelectorAll('.ov-player-row button, .ov-player-row input')].filter(shown).filter((el) => {
                                const r = el.getBoundingClientRect();
                                return r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.right > innerWidth;
                            }).map(name),
                            phoneHidden: [...player.querySelectorAll('.ov-player-speed, .ov-player-pip')].filter(shown).map(name),
                        };
                    })()`);
                    assert.deepEqual(fit, { off: [], phoneHidden: [] }, 'the player row fits the phone: speed and picture-in-picture step out, fullscreen stays on screen');
                }
                const controls = [...new Set(baseline.entries.filter((e) => !e.clipped && !e.occluded).map((e) => e.interaction || e.control))];
                for (const state of (part === 'menu' || part === 'account' ? [] : ['hover', 'focus', 'active'])) {
                    await pseudoStates(p, controls.map((selector) => ({ selector, states: state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                    await measure(state, baseline);
                    await pseudoStates(p, controls.map((selector) => ({ selector, states: [] })));
                }
                if (!part) {
                    await p.evaluate('chat.setBusy(true); post.setBusy(true)');
                    await measure('busy');
                    await p.evaluate('chat.setBusy(false); post.setBusy(false); chat.setRunning(true); post.setRunning(true)');
                    await measure('running-stop');
                    await p.evaluate('chat.setRunning(false); post.setRunning(false); document.querySelector("#chat .ovc-more").click()');
                    const sheet = await measure('open-add-sheet');
                    const sheetControls = [...new Set(sheet.entries.filter((e) => !e.clipped && !e.occluded).map((e) => e.interaction || e.control))];
                    for (const state of ['hover', 'focus', 'active']) {
                        await pseudoStates(p, sheetControls.map((selector) => ({ selector, states: state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                        await measure('open-add-sheet-' + state, sheet);
                        await pseudoStates(p, sheetControls.map((selector) => ({ selector, states: [] })));
                    }
                }
                if (part === 'menu' || part === 'account' || part === 'picker' || part === 'emotes') {
                    const openers = part === 'menu' ? ['#openvibe-burger'] : part === 'account' ? ['#openvibe-avatar-btn'] : part === 'emotes' ? ['#emote-chat button[aria-label="Emoji"]'] : ['.ovip-btn'];
                    for (const [index, opener] of openers.entries()) {
                        await p.evaluate(`document.querySelector(${JSON.stringify(opener)}).click()`);
                        if (part === 'emotes') {
                            await p.evaluate('Promise.all([...document.querySelectorAll(".ovc-emotes img")].map(img=>img.decode()))');
                            assert(await p.evaluate('[...document.querySelectorAll(".ovc-emotes img")].every(img=>img.naturalWidth>0)'), 'custom emote drawings load before measurement');
                        }
                        const opened = await measure('open-' + (index + 1));
                        assert(opened.entries.some((entry) => entry.ink && !entry.clipped && !entry.occluded && !baseline.entries.some((previous) => previous.selector === entry.selector && previous.ink && !previous.clipped && !previous.occluded)), 'opening the menu or picker exposes additional painted controls');
                        if (part === 'menu') {
                            await p.evaluate(`(() => {
                                const tab = document.querySelector('.ovs-tab[data-tab="here"]');
                                const label = tab.querySelector(':scope > span:not(.ovs-tab-ic)'), glyph = tab.querySelector('.ov-icon');
                                for (const el of [label, glyph]) el.classList.add('ovs-roll');
                                for (const animation of tab.getAnimations({ subtree: true })) {
                                    if (animation.animationName === 'ovsRoll') { animation.pause(); animation.currentTime = 190; }
                                }
                            })()`);
                            await measure('label-roll-midpoint');
                            await p.evaluate("document.querySelectorAll('.ovs-roll').forEach(el => el.classList.remove('ovs-roll'))");
                        }
                        const targets = [...new Set(opened.entries.filter((e) => !e.clipped && !e.occluded).map((e) => e.interaction || e.control))];
                        for (const state of ['hover', 'focus', 'active']) {
                            await pseudoStates(p, targets.map((selector) => ({ selector, states: state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                            await measure('open-' + (index + 1) + '-' + state, opened);
                            await pseudoStates(p, targets.map((selector) => ({ selector, states: [] })));
                        }
                        if (part === 'emotes') {
                            await p.evaluate('document.querySelector(".ovc-emoji").scrollTop = document.querySelector(".ovc-emoji").scrollHeight');
                            await measure('open-emotes-last-row');
                        }
                        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                        await still(p);
                    }
                }
                if (part === 'notifications') {
                    await p.evaluate('notes.edit(true)');
                    await measure('edit-open');
                }
            } finally { await p.close(); await context.dispose(); }
        }
    } finally {
        // A failed browser close must not leave the fixture server holding the process open until the 90 s limit.
        try { if (browser) await browser.close(); } finally { await fixture.close(); }
    }
    console.log(`${part || 'Kit and composer'}: ink stays centred at ${width}, dark/light, hover/focus/press and application states`);
}
module.exports = { run, STILL_JS };
