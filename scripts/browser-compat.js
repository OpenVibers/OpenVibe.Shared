#!/usr/bin/env node
'use strict';
/**
 * Optional browser parts called bare (4.398.0; the owner, 12-11: "any other browser compatibility issues … maximized
 * compatibility"). Every repository's CI runs it piped from OpenVibe.Shared main:
 *
 *   curl -fsSL …/OpenVibe.Shared/main/scripts/browser-compat.js | node - "$GITHUB_WORKSPACE" [--check]
 *
 * It reads the browser files (public/, static/, web/, client/, apps/<app>/public/, and a library's root scripts) and
 * lists each call of a part some browsers lack that is not guarded: no typeof, `in`, optional chaining or existence test
 * on the same line or earlier in the same function, and no try around it. Desktop Chrome has them all, so a page tested
 * there works and then throws elsewhere: 12-11, an Android browser without speechSynthesis ended seven go-lives in a
 * second. The way to call them on every browser is openvibe-shared/ov-compat.js (OVCompat.speech, .notifications,
 * .copy, .uuid, .idle, .media). A call a helper already guards says so: `// compat: canCopy checks it` on its line or the
 * line above. Report-only by default (GitHub annotations); --check fails on any.
 *
 * Requires nothing beside it: piped, there is no "beside".
 */
const fs = require('fs');
const path = require('path');

// name → [what a guard names, the call]
const PARTS = {
    speechSynthesis: ['speechSynthesis', /(?<![\w.$])speechSynthesis\s*\.\s*(speak|cancel|getVoices|pause|resume)\b/],
    SpeechSynthesisUtterance: ['SpeechSynthesisUtterance|speechSynthesis', /new\s+SpeechSynthesisUtterance\b/],
    SpeechRecognition: ['SpeechRecognition', /new\s+(window\.)?(webkit)?SpeechRecognition\b/],
    Notification: ['Notification', /(?<![\w.$])Notification\s*\.\s*(permission|requestPermission)\b|new\s+Notification\s*\(/],
    'crypto.randomUUID': ['randomUUID', /crypto\s*\.\s*randomUUID\s*\(/],
    'navigator.clipboard': ['clipboard', /navigator\s*\.\s*clipboard\s*\.\s*(writeText|write|readText|read)\s*\(/],
    'navigator.share': ['share', /navigator\s*\.\s*share\s*\(/],
    'navigator.wakeLock': ['wakeLock', /navigator\s*\.\s*wakeLock\s*\.\s*request\b/],
    'navigator.vibrate': ['vibrate', /navigator\s*\.\s*vibrate\s*\(/],
    'navigator.mediaDevices': ['mediaDevices|getUserMedia', /navigator\s*\.\s*mediaDevices\s*\.\s*(getUserMedia|getDisplayMedia|enumerateDevices)\b/],
    requestIdleCallback: ['requestIdleCallback', /(?<![\w.$'"])requestIdleCallback\s*\(/],
    BroadcastChannel: ['BroadcastChannel', /new\s+BroadcastChannel\s*\(/],
    BarcodeDetector: ['BarcodeDetector', /new\s+(window\.)?BarcodeDetector\b/],
    'file pickers': ['showSaveFilePicker|showOpenFilePicker|showDirectoryPicker', /(?<![\w.$])(showSaveFilePicker|showOpenFilePicker|showDirectoryPicker)\s*\(/],
    'navigator.connection': ['connection', /navigator\s*\.\s*connection\s*\.\s*[a-zA-Z]/],
};
const SKIP_DIR = /(^|\/)(node_modules|vendor|vendors|dist|build|coverage|\.git|test|tests|fixtures|__tests__)(\/|$)/;
const BROWSER_DIRS = ['public', 'static', 'web', 'client', 'src/client', 'www'];

function browserFiles(repo) {
    const out = [];
    const walk = (dir) => {
        let ents = [];
        try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of ents) {
            const p = path.join(dir, e.name);
            const rel = path.relative(repo, p);
            if (SKIP_DIR.test(rel)) continue;
            if (e.isDirectory()) walk(p);
            else if (/\.m?js$/.test(e.name) && !/\.min\.js$/.test(e.name)) out.push(p);
        }
    };
    for (const d of BROWSER_DIRS) walk(path.join(repo, d));
    try {
        for (const app of fs.readdirSync(path.join(repo, 'apps'))) walk(path.join(repo, 'apps', app, 'public'));
    } catch { /* not a monorepo */ }
    // A browser library's root scripts (openvibe-shared): prefer files.js BROWSER when present,
    // falling back to a heuristic over root *.js files that load no Node built-in.
    try {
        const filesMod = require(path.join(repo, 'files.js'));
        if (filesMod && Array.isArray(filesMod.BROWSER)) {
            for (const name of filesMod.BROWSER) {
                const full = path.join(repo, name);
                if (fs.existsSync(full)) out.push(full);
            }
        }
    } catch {
        try {
            for (const name of fs.readdirSync(repo)) {
                if (!/\.js$/.test(name)) continue;
                const src = fs.readFileSync(path.join(repo, name), 'utf8');
                if (/typeof window !== 'undefined' \? window/.test(src) && !/require\(['"](fs|path|http|https|crypto|child_process|os)['"]\)/.test(src)) out.push(path.join(repo, name));
            }
        } catch { /* */ }
    }
    return [...new Set(out)];
}

function guardRe(names) {
    const n = `(?:${names})`;
    return new RegExp(`typeof\\s+(?:[\\w$]+\\.)*${n}|['"]${n}['"]\\s+in\\b|\\?\\.\\s*${n}|${n}\\s*\\?\\.|!\\s*(?:[\\w$]+\\.)*${n}\\b|` +
        `(?:if|while)\\s*\\(\\s*!?\\s*(?:[\\w$]+\\.)*${n}\\s*\\)|(?:[\\w$]+\\.)*${n}\\s*(?:&&|\\|\\||\\?(?!\\.))|&&\\s*(?:[\\w$]+\\.)*${n}\\s*\\)`);
}

function findings(file) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const out = [];
    let inComment = false;
    lines.forEach((line, i) => {
        const t = line.trim();
        if (inComment) { if (t.includes('*/')) inComment = false; return; }
        if (t.startsWith('/*') && !t.includes('*/')) { inComment = true; return; }
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
        for (const [name, [guard, call]] of Object.entries(PARTS)) {
            if (!call.test(line)) continue;
            const g = guardRe(guard);
            const at = line.search(call);
            // A guard a line scan cannot see (a helper that checks it): say so with a `compat:` note here or on the line above.
            if (g.test(line) || /OVCompat/.test(line) || /\btry\s*\{/.test(line.slice(0, at)) || /\bcompat:/.test(line) || /\bcompat:/.test(lines[i - 1] || '')) continue;
            // Up through the lines before it, by indentation: a line deeper than the current scope belongs to a block
            // before ours (a sibling function, another branch) and is skipped; a less indented line that opens a block
            // (a callback, an if, a loop) encloses the call and becomes the scope. The named function around the call
            // ends the search. A callback is not an end: a browser's parts do not change during a visit, so a guard of the
            // function around it holds for it too.
            let ok = false;
            let scope = line.search(/\S/);
            const STARTS = /^\s*(export\s+)?(async\s+)?function\s+[\w$]+\s*\(|^\s*(const|let|var)\s+[\w$]+\s*=\s*(async\s+)?(function\b|\([^)]*\)\s*=>)|^\s*(async\s+)?(?!(?:if|for|while|switch|catch|with|return|else)\b)[\w$]+\s*\([^)]*\)\s*\{\s*$/;
            for (let j = i - 1; j >= Math.max(0, i - 120); j--) {
                const up = lines[j];
                if (!up.trim()) continue;
                const ind = up.search(/\S/);
                if (ind > scope) continue;
                if (g.test(up)) { ok = true; break; }
                if (ind < scope) {
                    if (/\btry\s*\{\s*$/.test(up)) { ok = true; break; }
                    if (STARTS.test(up)) break;
                    if (/[{(\[]\s*$/.test(up)) scope = ind;
                }
                if (/^\}/.test(up)) break;
            }
            // .catch( on the same line covers a rejection, not a missing part: still listed.
            if (!ok) out.push({ line: i + 1, name, text: t.slice(0, 160) });
        }
    });
    return out;
}

function main() {
    const args = process.argv.slice(2);
    const check = args.includes('--check');
    const repo = path.resolve(args.find((a) => !a.startsWith('--')) || process.cwd());
    const all = [];
    for (const f of browserFiles(repo)) for (const h of findings(f)) all.push({ file: path.relative(repo, f), ...h });
    const gh = !!process.env.GITHUB_ACTIONS;
    for (const h of all) {
        const msg = `${h.name} is missing in some browsers and is called bare: guard it, or use openvibe-shared/ov-compat.js`;
        if (gh) console.log(`::warning file=${h.file},line=${h.line},title=browser compat::${msg}`);
        else console.log(`${h.file}:${h.line}: ${h.name}: ${h.text}`);
    }
    console.log(`browser compat: ${all.length} bare call${all.length === 1 ? '' : 's'} of optional browser parts in ${repo}`);
    if (check && all.length) process.exitCode = 1;
}

if (require.main === module || !module.parent) main();
module.exports = { findings, browserFiles, PARTS };
