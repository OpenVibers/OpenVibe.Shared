'use strict';
/**
 * The brotli budgets of Shared's browser files, in one table. The size tests assert these numbers
 * (test/nav-icons, dock-size, notification-live, release-update, web-runtime, ov-app-row-chrome), and the release preflight
 * checks all of them at once before a release, so a budget a change outgrew is found in about a second
 * instead of one red CI run per file:
 *
 *   npm run size -- --budgets        # every budget, its room, and "raise by N" for each one that is over
 *
 * Budgets are bytes of brotli at quality 11 (scripts/size-report.js), not KB on one platform. Raising one is a
 * decision said in the commit; each file's history stays beside its test.
 */
const fs = require('fs');
const path = require('path');

const KB = 1024;

const BUDGETS = Object.freeze({
    'navbar.js': 74.7 * KB,            // eager on every page; history in test/nav-icons.test.js
    'dock.js': 40000,                  // every page for signed-in people; history in test/dock-size.test.js
    'notification-ui.js': 38.5 * KB,   // after sign-in, when the bell mounts; history in test/notification-live.test.js
    'notification-live.js': 3 * KB,    // loaded on demand by notification-ui.js
    'action-center.js': 8.2 * KB,      // the ✦'s first click only
    'release-watch.js': 5.5 * KB,      // history in test/release-update.test.js
    'release-update.js': 3.5 * KB,
    'web-runtime.js': 7.1 * KB,        // replaces a site's own loader; history in test/web-runtime.test.js
    'ov-app-row.js': 6000,             // the home pages' drifting app row; asserted in test/ov-app-row-chrome.test.js
    'ov-app-row.css': 3000,
    // Waited on by every page before its first paint (docs/first-paint.md). This counts the source with its notes; what a
    // visitor is sent (minified) is about 1.05 KB, held under 1.5 KB by test/theme-season.test.js. 12-29: 1.6 to 1.7 KB for
    // the system's reduced motion in the first frame (about 70 B sent); 1.9 KB when what the system decided is asked again
    // (a kept Calm only when chosen, Light or Dark on Auto by the system's answer now; about 200 B sent). 2.1 KB (01-01, 2.07
    // with notes, about 60 B more sent): Live mode's cover is on from the first frame (ov_live_cover, or Always). 2.2 KB (2.17
    // with notes, about 50 B more sent; #1518's review): a look a link carried never lifts the cover (your own choice is
    // read apart from the link's), and a first visit is covered after a covered page or while signed in and unasked.
    'theme-first.js': 2.2 * KB,
    // 12-29 (docs/fold.md): on a page that folds what is far below its first screen, waited on before its first paint
    // like theme-first.js. 2.38 KB counts the notes; a visitor is sent about 1.3 KB minified, for the decision, the rules,
    // the first screen opened as the page is read, and OVFold itself (a page calls it folded or not). What it saves is
    // larger: Live's home at 390 px, 4x slower, style work 3.0 to 2.3 s and blocked 5.6 to 3.4 s. 2.6 KB (2.58 with notes,
    // 1.43 KB sent, +90 B): the places follow a resize while folded, and a page with no block loads nothing more. 2.8 KB
    // (2.77 with notes): Tab, Find, End and Page Up/Down open everything from here, so a press before ov-fold.js comes is not lost.
    // 3.0 KB (2.94 with notes, about 60 B more sent): places are kept under the screen's width, also while a page is wider
    // than its phone's screen (Network's home, 12-29: kept under w420 at 390 px, so every visit guessed).
    // 3.4 KB (3.37 with notes, 1.75 KB sent, +151 B): a page boost.js swaps in folds again (OVFold.page), so folded pages are
    // swapped at all; before, every click on one was a full load (12-30, a tap on a slow phone: Wiki 1165 to 869 ms, Quest 1830 to 1150).
    'ov-fold-first.js': 3.4 * KB,
    // Loaded only when a page folds, after the first paint: 3.04 KB with its notes, about 1.65 KB sent. Live's home-fold.js
    // is 3.25 KB with notes; this one is smaller (OVFold moved to the head piece) and keeps the margins a block meets its
    // neighbours with. 3.4 KB (3.40 with notes): only the margins that collapse are kept (not inside a flex or grid item, a
    // box with a height of its own, or its own formatting context). 3.6 KB (3.50 with notes, about 50 B more sent): a block
    // that opens exactly as tall as its guess is kept too, and under the screen's width. 4.2 KB (4.19 with notes, 2.2 KB
    // sent, +410 B): a reader who jumped to the end stays there while the page grows (End stopped 72 to 160 px short, 12-30).
    // 4.6 KB (4.53 with notes, 2.35 KB sent, +115 B): one watcher per page shown, which lets go of its observers, listeners
    // and timers when boost.js swaps another page in.
    'ov-fold.js': 4.6 * KB,
});

// What OVPlayer.create costs before the first press, per preset, with no tracks and no hover pictures: ov-player-core.js
// and every file its parts ask for, minified and brotli as /shared sends them (test/ov-player-core.test.js). Before the
// parts loaded only what a page needs (4.565.0): recording and clip 36 598, live 33 083, audio 23 112. Each grew by 400 for
// a live player that keeps its own picture (the bar hands seeks to the host and sits in its overlay; 1x at the live edge,
// OpenVibe.Live #2106): +415 bytes in ov-player-core.js, which every preset loads. Each grew by 900 more for the shared
// player on a host's own picture (OpenVibe.Live ask 57): in place, the host's buttons and stage, the live keys, and
// setMedia moving every part to a new element: +881 bytes over core, player.js and player.css (the canvas stand-in is
// its own file, ov-player-canvas.js, loaded only for a host's canvas). 12-29: 100 more for the names and hashes of
// ov-player-row.css and ov-player-row.js in PARTS_REV (the row on a phone-wide picture; the files load only in place).
// 12-29: 200 more for recording and clip: on a phone-wide picture (520 px or less) they get the same one row (ov-player-row.js,
// loaded only then), and a picture that turns phone-wide loads it later: +156 bytes in ov-player-core.js, which every
// preset loads (live and audio still hold, at 21 817).
// 12-29: 200 more for recording and clip: the rewind bar's preview with no picture shows the time and its chapter without an
// empty box, a host can have the open one drawn again (repaintPreview), and under a finger it fades in place (OpenVibe.Live
// #2150): +208 bytes over ov-timeline.js and ov-timeline.css, which only they load before the first press.
// 12-30: 300 more for recording and clip, 200 for live and audio: the row's glyphs are the registry's solid drawings
// (OpenVibe.Live #2164, "consistent means bolder"), whose filled shapes take longer paths than two hairlines, and
// api.wake() for a host that keeps the picture's presses: +194 bytes in player.js and player.css, which every preset loads
// (recording 33 984, live 22 059).
// 12-30: 100 more for live and audio: the release of 4.588.0 stood at 22,103, three bytes over, from the new hashes and version in its files alone.
// 41 bytes of room were less than what a release changes by itself; a release must not stop at that.
const PLAYER_PRESETS = Object.freeze({ recording: 34100, clip: 34100, live: 22200, audio: 22200 });

const kb2 = (n) => (n / KB).toFixed(2);
// The smallest budget, in tenths of a KB, that holds `bytes`.
const tenthAbove = (bytes) => Math.ceil((bytes * 10) / KB) / 10;

/**
 * check(sizes, budgets) → { ok, rows, over, missing }. `sizes` maps a file to its brotli bytes, or to an Error when
 * it could not be read. A file with no number is missing, never "within budget".
 */
function check(sizes, budgets = BUDGETS) {
    const rows = [];
    for (const [file, budget] of Object.entries(budgets)) {
        const v = sizes ? sizes[file] : undefined;
        if (!Number.isFinite(v)) {
            rows.push({ file, budget, brotli: null, error: v instanceof Error ? v.message : 'not measured' });
            continue;
        }
        const row = { file, budget, brotli: v, room: budget - v };
        if (v > budget) {
            row.raiseTo = tenthAbove(v);
            row.raiseBy = Math.round((row.raiseTo * KB - budget) / KB * 100) / 100;
        }
        rows.push(row);
    }
    const over = rows.filter((r) => r.raiseTo !== undefined);
    const missing = rows.filter((r) => r.brotli === null);
    return { ok: !over.length && !missing.length, rows, over, missing };
}

/** The report's lines: a table, then one line per budget that is over or could not be measured. */
function format(result) {
    const lines = [`${'file'.padEnd(22)} ${'brotli KB'.padStart(10)} ${'budget KB'.padStart(10)} ${'room KB'.padStart(8)}`];
    for (const r of result.rows) {
        const size = r.brotli === null ? '—' : kb2(r.brotli);
        const room = r.brotli === null ? '—' : kb2(r.room);
        lines.push(`${r.file.padEnd(22)} ${size.padStart(10)} ${kb2(r.budget).padStart(10)} ${room.padStart(8)}`);
    }
    for (const r of result.over) {
        lines.push(`over budget: ${r.file} ${kb2(r.brotli)} KB > ${kb2(r.budget)} KB: raise by ${r.raiseBy.toFixed(2)} KB to ${r.raiseTo.toFixed(1)} KB, or trim it`);
    }
    for (const r of result.missing) lines.push(`could not measure: ${r.file} (${r.error})`);
    lines.push(result.ok ? `all ${result.rows.length} budgets hold` : `${result.over.length + result.missing.length} of ${result.rows.length} budgets fail`);
    return lines;
}

/**
 * Measure only the budgeted files (bounded: no test run, no network) and check them.
 * report({ dir, budgets, brotli, readFile }) → { code: 0 | 1, lines, result }.
 */
function report({ dir = path.join(__dirname, '..'), budgets = BUDGETS, brotli, readFile = fs.readFileSync } = {}) {
    const measure = brotli || require('./size-report').brotli;
    const sizes = {};
    for (const file of Object.keys(budgets)) {
        try { sizes[file] = measure(readFile(path.join(dir, file))); } catch (err) { sizes[file] = err instanceof Error ? err : new Error(String(err)); }
    }
    const result = check(sizes, budgets);
    return { code: result.ok ? 0 : 1, lines: format(result), result };
}

module.exports = { BUDGETS, PLAYER_PRESETS, check, format, report };
