#!/usr/bin/env node
'use strict';
// Writes navbar.js's SIBLING_REV: the content hash (openvibe-shared/assets hashAsset) of each file the navbar loads from
// beside itself, so a release gives each a new URL (?v=) that sites serve as immutable, and nobody is left on a copy an
// edge cached before the deploy (the Pair's first hour, 2026-10-31). Re-run after any of them changes:
// node scripts/sibling-revs.js. The release makes them (openvibe-agents release-train.py), a pull request does not: only a tag is
// ever served, and one line that every pull request rewrote made any two of them conflict or go red together (2026-12-22). The
// script notes the version it ran for in sibling-revs.json; test/sibling-revs.test.js holds a release to that. --check: exit 1 when stale.
const fs = require('fs');
const path = require('path');
const { hashAsset } = require('../assets');

const ROOT = path.join(__dirname, '..');
// 4.137.0: every file the navbar loads from beside itself, not ten of them. search.js, dock.js, presence.js and the rest
// went out without ?v=, so a release reached phones up to a day late (max-age=300, stale-while-revalidate=86400): the
// owner still saw the old menu hours after the new one shipped (11-07).
const FILES = ['ov-code.js', 'ov-upload.js', 'link-names.js', 'ov-related.js', 'ov-termcard.js', 'ov-mark.js', 'ov-glyphs.js', 'ov-brand.woff2', 'ov-look.js', 'ov-fx.js', 'ov-labels.js', 'ov-emotes.js', 'ov-views.js', 'kit-web.js', 'ov-forms.js', 'ov-color-picker.js', 'ov-color-picker.css', 'ov-forms.css', 'ov-share.js', 'ov-share.css',
    'search.js', 'dock.js', 'presence.js', 'panels.js', 'surfaces.js', 'notification-ui.js', 'history.js', 'bottom.js', 'appbar.js', 'release-watch.js', 'ov-icons.js', 'sso-client.js', 'overlay.js', 'ov-home.js', 'nav-slots.js',
    // The scrollbars the navbar itself loads (review #918 (1)): without its own revision the loader
    // served a stale ov-scroll.js from edge caches.
    'ov-scroll.js',
    // 4.173.0: the wallet sheet (4.170.0) went out without ?v=, so a fix to it reached phones up to a day late.
    'ov-wallet.js', 'ov-wallet.css',
    // 4.189.0: the balances pill's icons and effects.
    'purse.js',
    // 4.260.0: the Vibe door's Codes view (the coding-harness layout) loads from the menu.
    'ov-harness.js',
    // 4.277.0: trending searches in every search box (§AD.13 (1)).
    'ov-trending.js',
    'ov-compat.js',
    // 4.288.0: the agent button (§AD.15), loaded once a page has one.
    'ov-agent.js',
    // 4.191.0: the one dropdown (the site's name opens its pages).
    'ov-drop.js',
    // 4.193.0: the one tooltip (Sign in, the menu button, short labels).
    'ov-tip.js',
    // 2026-11-11: the Arrange editor, loaded only when someone presses Arrange.
    'ov-arrange.js',
    // 2026-11-10: soft pages (intent prefetch, cross-document view transitions); not loaded by navbar.js yet.
    'soft.js',
    // 4.224.0: Vibe's runs in the menu, and the one composer they write with.
    'ov-run.js', 'ov-composer.js', 'ov-timeline.js',
    // 4.244.0 (§Z.3): what people wear on their names (items.js; items.css), loaded by the navbar the first time a page
    // draws a name that carries a subject.
    'items.js', 'items.css',
    // 12-28: animated names move only while seen and someone is there, loaded the first time a page draws one.
    'name-motion.js',
    // 12-31 (item 124): somebody without a picture wears their name's drawing, loaded the first time a page draws one.
    'faces.js',
    // 01-01: Live mode (private things covered while you are live), loaded for a signed-in person on a liveMode site.
    'live-mode.js',
    // 4.418.0: one-time confirmations, loaded when a page marks something behind a gate (or an 18+ label).
    'ov-gate.js',
    // 4.316.0 (the owner's phone, 11-18: "Opening Vibe…", "loads insanely slow"): the menu's Vibe (350 KB) went out
    // without ?v=, kept five minutes, fetched only when Vibe was pressed.
    'ov-session.js',
    'ov-guest-ask.js',
    // 4.318.0 (the owner, 11-18: one face system for the menu's sessions and Chat's Vibe): ov-run.js and ov-session.js load it.
    'ov-face.js',
    // 4.335.0: rich content in an answer (ov-session.js loads it only when an answer has something to show).
    'ov-embeds.js',
    // 12-16: the navbar's look as a file beside it, so no script creates a <style> element.
    'navbar.css',
    // 12-23 (plan 46): what the navbar, search.js and the menu's Vibe fetch through siblingV() with no hash yet: the guide,
    // the picker and the voice.
    'guide.js', 'ov-picker.js', 'ov-speak.js',
    // Plan 178: TV mode, loaded only where a site said tv: true and the browser opted in with ?tv=1.
    'ov-tv.js',
    // The one card preview (ask 57), loaded once a page has a card with data-ov-preview.
    'ov-card-preview.js'];
// 12-25: the look of each script above (search.css of search.js …): the navbar asks for it together with the script, by the very address
// the script links a moment later (its CSS_REV is the same hash of the same file).
FILES.push(...FILES.filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '.css')).filter((f) => !FILES.includes(f) && fs.existsSync(path.join(ROOT, f))));
// The files dock.js and notification-ui.js load from beside themselves: their own tables, in their own files.
const OWN = { 'player.js': { name: 'CREDENTIALS_REV', files: ['credentials.js'] },
    'theme-loader.js': { name: 'TRY_REV', files: ['theme-try.js', 'theme-loader.css', 'ov-small-actions.css'] }, 'theme-first.js': { name: 'CSS_REV', files: ['theme-loader.css'] }, 'dock.js': { name: 'DOCK_REV', files: ['ov-chat-cards.js', 'ov-tabs.js', 'dock-vibe.js', 'dock-code.js', 'dock-mount.js', 'dock-runs.js', 'ai-marks-client.js', 'action-center.js', 'dock-timeline.js', 'dock-actor.js', 'dock-agent.js', 'dock-timer.js', 'dock-share.js', 'dock-card.js', 'dock-chat-edits.js', 'ov-linkcard.js', 'dock.css', 'ov-chat-embed.js', 'ov-picker.js', 'ov-composer.js'] },
    'notification-ui.js': { name: 'NOTIFY_REV', files: ['notification-live.js', 'notification-ui.css'] },
    'ov-feed.js': { name: 'FEED_REV', files: ['ov-feed.css'] },
    // 2027-01-02: passwords, codes, long texts, dates, money and lengths, loaded by the form kit the first time a page has one.
    'ov-arrange.js': { name: 'ARRANGE_CORE_REV', files: ['ov-arrange-core.js', 'ov-arrange.css'] },
    'ov-payments-note.js': { name: 'NOTE_REV', files: ['ov-payments-note.css'] },
    'footer.js': { name: 'FOOTER_REV', files: ['shipped.js', 'footer.css'] }, 'ov-thread.js': { name: 'THREAD_REV', files: ['ov-composer.js', 'ov-combo.js', 'player.js', 'player.css'] }, 'ov-searchbox.js': { name: 'SEARCHBOX_REV', files: ['ov-combo.js', 'ov-searchbox.css'] }, 'ov-composer.js': { name: 'COMPOSER_REV', files: ['ov-window.js', 'ov-capture.js', 'ov-picker.js', 'ov-emotes.js', 'ov-composer.css'] }, 'ov-user.js': { name: 'USER_REV', files: ['ov-window.js', 'ov-user.css'] }, 'ov-wallet.js': { name: 'WALLET_REV', files: ['ov-window.js', 'ov-payments-note.js'] }, 'ov-window.js': { name: 'WINDOW_REV', files: ['ov-float.js', 'ov-window.css'] }, 'dock-vibe.js': { name: 'VIBE_REV', files: ['ov-composer.js', 'dock-vibe.css'] }, 'boost.js': { name: 'BOOST_REV', files: ['route-transition.js'] }, 'dock-actor.js': { name: 'ACTOR_REV', files: ['ov-window.js', 'agent-sheet.js', 'dock-actor.css'] },
    // 12-16: each script's own look, linked by its sibling hash so a strict CSP shows it and no <style> is made.
    'account-switcher.js': { name: 'CSS_REV', files: ['account-switcher.css'] },
    'action-center.js': { name: 'CSS_REV', files: ['action-center.css'] },
    'agent-sheet.js': { name: 'CSS_REV', files: ['agent-sheet.css'] },
    'appbar.js': { name: 'CSS_REV', files: ['appbar.css'] },
    'bottom.js': { name: 'CSS_REV', files: ['bottom.css'] },
    'frame.js': { name: 'FRAME_CSS_REV', files: ['navbar.css', 'ov-mark.css', 'ov-glyphs.css', 'bottom.css', 'appbar.css'] },
    'dock-agent.js': { name: 'CSS_REV', files: ['dock-agent.css'] },
    'dock-card.js': { name: 'CSS_REV', files: ['dock-card.css'] },
    'dock-code.js': { name: 'CSS_REV', files: ['dock-code.css'] },
    'dock-mount.js': { name: 'CSS_REV', files: ['dock-mount.css'] },
    'dock-runs.js': { name: 'CSS_REV', files: ['dock-runs.css'] },
    'dock-share.js': { name: 'CSS_REV', files: ['dock-share.css'] },
    'dock-timeline.js': { name: 'CSS_REV', files: ['dock-timeline.css'] },
    'dock-timer.js': { name: 'CSS_REV', files: ['dock-timer.css'] },
    'island.js': { name: 'CSS_REV', files: ['island.css'] },
    'loading.js': { name: 'CSS_REV', files: ['loading.css'] },
    'machines.js': { name: 'CSS_REV', files: ['machines.css'] },
    'mini.js': { name: 'REV', files: ['mini.css', 'ov-float.js', 'ov-float-ui.js'] },
    'motion.js': { name: 'CSS_REV', files: ['motion.css'] },
    'nav-slots.js': { name: 'CSS_REV', files: ['nav-slots.css'] },
    'ov-agent.js': { name: 'CSS_REV', files: ['ov-agent.css'] },
    'ov-canvas.js': { name: 'CSS_REV', files: ['ov-canvas.css'] },
    'ov-chat-cards.js': { name: 'CSS_REV', files: ['ov-chat-cards.css'] },
    'ov-chat-embed.js': { name: 'CSS_REV', files: ['ov-chat-embed.css'] },
    'ov-combo.js': { name: 'CSS_REV', files: ['ov-combo.css'] },
    'ov-drop.js': { name: 'CSS_REV', files: ['ov-drop.css'] },
    'ov-embeds.js': { name: 'CSS_REV', files: ['ov-embeds.css'] },
    'ov-emotes.js': { name: 'CSS_REV', files: ['ov-emotes.css'] },
    'ov-face.js': { name: 'CSS_REV', files: ['ov-face.css'] },
    'ov-float.js': { name: 'CSS_REV', files: ['ov-float.css'] },
    'ov-fx.js': { name: 'CSS_REV', files: ['ov-fx.css'] },
    // 12-29: the part that opens folded blocks, loaded from beside the head piece only when a page folds.
    'ov-fold-first.js': { name: 'FOLD_REV', files: ['ov-fold.js'] },
    'ov-gate.js': { name: 'CSS_REV', files: ['ov-gate.css'] },
    'ov-harness.js': { name: 'CSS_REV', files: ['ov-harness.css'] },
    'ov-home.js': { name: 'CSS_REV', files: ['ov-home.css'] },
    'ov-icon-picker.js': { name: 'CSS_REV', files: ['ov-icon-picker.css'] },
    'ov-icons.js': { name: 'CSS_REV', files: ['ov-icons.css'] },
    'ov-labels.js': { name: 'CSS_REV', files: ['ov-labels.css'] },
    'ov-linkcard.js': { name: 'CSS_REV', files: ['ov-linkcard.css'] },
    'ov-connectors.js': { name: 'CSS_REV', files: ['ov-connectors.css'] },
    // 2027-01-01: the picture of a stream's places takes its marks and colours from ov-connectors.js, loaded beside it.
    'ov-flow.js': { name: 'CSS_REV', files: ['ov-flow.css', 'ov-connectors.js'] },
    'ov-look.js': { name: 'CSS_REV', files: ['ov-look.css'] },
    'ov-mark.js': { name: 'CSS_REV', files: ['ov-mark.css'] },
    'ov-metrics.js': { name: 'CSS_REV', files: ['ov-metrics.css'] },
    'ov-picker.js': { name: 'CSS_REV', files: ['ov-picker.css'] },
    'ov-related.js': { name: 'CSS_REV', files: ['ov-related.css'] },
    'ov-termcard.js': { name: 'CSS_REV', files: ['ov-termcard.css'] },
    'ov-run.js': { name: 'CSS_REV', files: ['ov-run.css'] },
    'ov-save.js': { name: 'CSS_REV', files: ['ov-save.css'] },
    'ov-scroll.js': { name: 'CSS_REV', files: ['ov-scroll.css'] },
    'ov-tv.js': { name: 'CSS_REV', files: ['ov-tv.css'] },
    'ov-find.js': { name: 'CSS_REV', files: ['ov-find.css', 'ov-find-core.js', 'ov-mark.js', 'surfaces.js'] },
    'kit-web.js': { name: 'KITWEB_REV', files: ['ov-scroll.js'] },
    'ov-session.js': { name: 'CSS_REV', files: ['ov-session.css'] },
    'ov-stage.js': { name: 'CSS_REV', files: ['ov-stage.css'] },
    'ov-tabs.js': { name: 'CSS_REV', files: ['ov-tabs.css'] },
    'ov-tip.js': { name: 'CSS_REV', files: ['ov-tip.css'] },
    // 12-27: the content preview's look, the rich tip and the code highlighter, loaded from beside ov-preview.js.
    'ov-preview.js': { name: 'PREVIEW_REV', files: ['ov-preview.css', 'ov-tip.js', 'agent-session.js'] },
    'ov-trending.js': { name: 'CSS_REV', files: ['ov-trending.css'] },
    'ov-views.js': { name: 'CSS_REV', files: ['ov-views.css'] },
    // M8-PIPCHAT: the mini-player's chat helper, loaded from beside overlay.js by its hash too.
    'overlay.js': { name: 'CSS_REV', files: ['overlay.css', 'ov-chat-embed.js'] },
    'presence.js': { name: 'CSS_REV', files: ['presence.css'] },
    'purse.js': { name: 'CSS_REV', files: ['purse.css'] },
    'route-transition.js': { name: 'CSS_REV', files: ['route-transition.css'] },
    'search.js': { name: 'CSS_REV', files: ['search.css'] },
    // 12-23 (plan 46): the footer's devblog card went out with its query cut off, so it was never by hash.
    'shipped.js': { name: 'CSS_REV', files: ['shipped.css', 'devblog.js', 'devblog.css'] },
    'soft.js': { name: 'CSS_REV', files: ['soft.css'] },
    'surfaces.js': { name: 'CSS_REV', files: ['surfaces.css'] },
    'tooltip.js': { name: 'CSS_REV', files: ['tooltip.css'] },
    'ui.js': { name: 'CSS_REV', files: ['ui.css'] },
    // 4.476.0: the old card's API opens the one person card (ov-user.js), loaded from beside it.
    'user-card.js': { name: 'CSS_REV', files: ['user-card.css', 'ov-user.js', 'name-motion.js'] },
    'vibes-pay.js': { name: 'CSS_REV', files: ['vibes-pay.css'] },
    'web-runtime.js': { name: 'CSS_REV', files: ['web-runtime.css'] },
    'ov-captions.js': { name: 'CSS_REV', files: ['ov-captions.css'] },
    'ov-audio.js': { name: 'CSS_REV', files: ['ov-audio.css'] },
    // ask 166: the files view's look, and the one sound player and video player it hands a file's sound and picture to.
    'ov-code.js': { name: 'SIBLING_REV', files: ['ov-code.css'] },
    // ask 170 (CODE_EDIT): the form kit loads the code editor, which brings the colours and both looks.
    'ov-code-edit.js': { name: 'SIBLING_REV', files: ['ov-code.js', 'ov-code.css', 'ov-code-edit.css'] },
    // WRITE_EDIT: the code colours the writing surface loads for a fence.
    'ov-write.js': { name: 'SIBLING_REV', files: ['ov-code.js', 'ov-code.css'] },
    'ov-files.js': { name: 'SIBLING_REV', files: ['ov-files.css', 'ov-audio.js', 'player.js', 'player.css'] },
    'ov-timeline.js': { name: 'CSS_REV', files: ['ov-timeline.css'] },
    // plan-one-player: the parts OVPlayer.create loads beside itself, only those its preset needs.
    'ov-player-core.js': { name: 'PARTS_REV', files: ['player.js', 'player.css', 'player-prefs.js', 'ov-captions.js', 'ov-timeline.js', 'ov-seek-preview.js', 'ov-float.js', 'ov-player-canvas.js', 'ov-player-row.css', 'ov-player-row.js'] },
    // 12-23 (plan 46): two tables no release refreshed; OVFloat.ui's had kept a sheet two releases old.
    'ov-float-ui.js': { name: 'CSS_REV', files: ['ov-float-ui.css'] },
    'ov-view-switch.js': { name: 'CSS_REV', files: ['ov-view-switch.css'] },
    'ov-card-preview.js': { name: 'CSS_REV', files: ['ov-card-preview.css'] },
    'name-cards.js': { name: 'CSS_REV', files: ['name-cards.css'] },
    'faces.js': { name: 'ART_REV', files: ['names.js', 'name-art.js'] },
    // 01-01: Live mode's mark, and the cover for a page whose loader has not linked it yet.
    'live-mode.js': { name: 'CSS_REV', files: ['live-mode.css', 'theme-loader.css'] },
    // 4.566.0: a page without a navbar gets the player of animated names from items.js.
    'items.js': { name: 'MOTION_REV', files: ['name-motion.js'] },
    // 01-02 (INPUTS_DATE): the form kit's dates and times, loaded the first time one is drawn.
    'ov-forms.js': { name: 'KIT_REV', files: ['ov-date.js', 'ov-date.css', 'ov-fields.js', 'ov-fields.css', 'ov-kinds.js', 'ov-kinds.css', 'ov-code-edit.js', 'ov-write.js', 'ov-write.css'] } };
const table = (name, files) => `    const ${name} = { ${files.map((f) => `'${f}': '${hashAsset(fs.readFileSync(path.join(ROOT, f)))}'`).join(', ')} };`;
function writeOwn() {
    for (const [file, { name, files }] of Object.entries(OWN)) {
        const p = path.join(ROOT, file);
        const src = fs.readFileSync(p, 'utf8');
        const re = new RegExp(`^( *)const ${name} = \\{[^\\n]*\\};$`, 'm');
        if (!re.test(src)) throw new Error(`${file} has no ${name} line to update`);
        fs.writeFileSync(p, src.replace(re, (m, indent) => indent + table(name, files).trimStart()));
    }
}
const revs = () => Object.fromEntries(FILES.map((f) => [f, hashAsset(fs.readFileSync(path.join(ROOT, f)))]));
const line = (r) => `    const SIBLING_REV = { ${FILES.map((f) => `'${f}': '${r[f]}'`).join(', ')} };`;

const VERSION_FILE = path.join(__dirname, 'sibling-revs.json');
// What is out of date, by file: [] when every hash matches the files beside it.
function stale() {
    const has = (file, text) => fs.readFileSync(path.join(ROOT, file), 'utf8').includes(text);
    const out = has('navbar.js', line(revs())) ? [] : ['navbar.js'];
    if (!has('navbar.css', `url(ov-brand.woff2?v=${revs()['ov-brand.woff2']})`)) out.push('navbar.css');
    for (const [file, { name, files }] of Object.entries(OWN)) if (!has(file, table(name, files).trimStart())) out.push(file);
    return out;
}
function write() {
    // navbar.css names the brand face with the same content hash as SIBLING_REV.
    const cssPath = path.join(ROOT, 'navbar.css');
    const navCss = fs.readFileSync(cssPath, 'utf8');
    fs.writeFileSync(cssPath, navCss.replace(/ov-brand\.woff2\?v=[0-9a-f]{12}/g, 'ov-brand.woff2?v=' + revs()['ov-brand.woff2']));
    writeOwn();
    const p = path.join(ROOT, 'navbar.js');
    const src = fs.readFileSync(p, 'utf8');
    const next = src.replace(/^ {4}const SIBLING_REV = \{[^\n]*\};$/m, line(revs()));
    if (next === src && !src.includes(line(revs()))) throw new Error('navbar.js has no SIBLING_REV line to update');
    fs.writeFileSync(p, next);
}

if (require.main === module) {
    if (process.argv.includes('--check')) {
        const left = stale();
        console.log(left.length ? `stale: ${left.join(', ')}` : 'current');
        process.exit(left.length ? 1 : 0);
    }
    // A table can name a file that carries a table of its own (dock.js names dock-code.js): repeat until nothing changes.
    for (let pass = 0; pass < 8 && (pass === 0 || stale().length); pass += 1) write();
    if (stale().length) throw new Error(`still stale after 8 passes: ${stale().join(', ')}`);
    fs.writeFileSync(VERSION_FILE, `${JSON.stringify({ version: require('../package.json').version })}\n`);
    console.log(line(revs()).trim());
}
module.exports = { FILES, OWN, revs, line, table, stale };
