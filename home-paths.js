'use strict';
/**
 * openvibe-shared/home-paths — no test may LOAD or START something from one person's home folder: a library
 * required from a developer's checkout, a browser started from it, a file read from it, an environment variable
 * whose default is there. Such a test passes on that one machine and skips, or checks nothing, everywhere else
 * (CI included). A home path that is only text (a fixture folder, a sample cwd, a page that must not show one, a
 * comment) is fine. Source only: nothing found is executed.
 *
 *   // test/no-developer-home-paths.test.js in a site
 *   const { assertNoHomeLoads } = require('openvibe-shared/home-paths');
 *   assertNoHomeLoads(__dirname);                       // or [__dirname, __dirname + '/../scripts']
 *
 * The source is read with acorn's tokenizer, so a comment (line or block), the text of a string or template and a
 * regular expression are never code: `https://` in a string is not a comment, and a require( written inside a page's
 * HTML or a comment loads nothing. Only a call in code counts, and only its first argument (what is loaded or
 * started; later arguments, such as a --cwd for the program, are its data).
 *
 * homeLoads(source)             → [{ line, why }], one entry a line; throws a SyntaxError when it is not JavaScript
 * scanHomeLoads(dirs, { root }) → { scanned, unreadable, symlinks, violations: ['test/x.test.js:12 loaded or started'] }
 *                                 every .js/.cjs/.mjs under dirs (node_modules and .git left out, links never
 *                                 followed: a link into a home folder is itself a violation); paths are relative to
 *                                 root (default: the folder above the first dir, the repository for test/);
 *                                 a dir that is not there, or not a folder, throws (a scan of nothing passes nothing)
 * assertNoHomeLoads(dirs, opts) → logs one summary line, throws an AssertionError naming every violation
 * linksHome(target)             → does a symbolic link's target (as fs.readlinkSync gives it) point into a home folder
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');

// A named home: /home/<name>, /Users/<name> or C:\Users\<name> (a bare "/home" route is not one). Windows reads
// c:\users\<name> as the same folder, so its form is matched in any case.
const HOME = /^(?:\/(?:home|Users)\/|[A-Za-z]:[\\/][Uu][Ss][Ee][Rr][Ss][\\/])[^\\/\s'"`]/;
// The folder that holds the homes, joined with a name after it: path.join('/home', user, …).
const HOMES = /^(?:\/(?:home|Users)|[A-Za-z]:[\\/][Uu][Ss][Ee][Rr][Ss])[\\/]?$/;
// A shell command that starts in the home: '$HOME/bin/tool', '${HOME}/…', '~/…', '%USERPROFILE%\…'.
const SHELL_HOME = /^\s*(?:\$HOME|\$\{HOME\}|~|%USERPROFILE%)[\\/]/;
// What runs its first argument through a shell.
const SHELLS = new Set(['exec', 'execSync']);
// Playwright's and Puppeteer's page.addScriptTag({ path }) / addStyleTag({ path }): the file is the object's path.
const TAGS = new Set(['addScriptTag', 'addStyleTag']);
// What loads or starts the path in its first argument: modules, files read, processes started.
const LOADERS = new Set(['require', 'import', 'readFile', 'readFileSync', 'createReadStream', 'readdir', 'readdirSync',
    'existsSync', 'stat', 'statSync', 'spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'exec', 'fork',
    'loadScript', 'addScriptTag', 'addStyleTag']);
// exec after a dot is a regular expression's, unless it is child_process's.
const PROCESS_OBJECTS = new Set(['child_process', 'childProcess', 'cp']);
const HOME_ENV = new Set(['HOME', 'USERPROFILE']);
const OPEN = new Set(['(', '[', '{', '${']);
const CLOSE = new Set([')', ']', '}']);
// Windows keeps a link's target as it resolved it: Node makes /home/<name> into D:\home\<name> (behind \\?\), and a
// checkout's link can come back as \home\<name>. Without its namespace prefix and drive, and with / for \, it is a home.
const NAMESPACE = /^\\\\[?.]\\/;
const DRIVE = /^[A-Za-z]:(?=[\\/])/;
const OPTIONS = { ecmaVersion: 'latest', locations: true, allowHashBang: true, allowReturnOutsideFunction: true,
    allowImportExportEverywhere: true, allowAwaitOutsideFunction: true };

function tokenize(source) {
    try { return [...acorn.tokenizer(source, { ...OPTIONS, sourceType: 'script' })]; } catch {
        return [...acorn.tokenizer(source, { ...OPTIONS, sourceType: 'module' })];
    }
}

/** Every line of a source that loads or starts something from a home folder: [{ line, why }], sorted, one a line. */
function homeLoads(source) {
    const toks = tokenize(String(source));
    const n = toks.length;
    const label = (i) => (i >= 0 && i < n ? toks[i].type.label : '');
    const value = (i) => (i >= 0 && i < n ? toks[i].value : undefined);
    const line = (i) => toks[i].loc.start.line;
    const isName = (i, v) => label(i) === 'name' && (v === undefined || value(i) === v);
    const homeText = (i) => (label(i) === 'string' || label(i) === 'template') && HOME.test(String(value(i) || ''));
    const held = new Map();      // a name that holds a home path → the line it was given one
    const consumed = new Set();  // an environment default already reported as the argument of a loader
    const found = new Map();
    const report = (at, why) => { if (!found.has(at)) found.set(at, why); };

    // The home folder by another name: os.homedir(), homedir(), process.env.HOME / USERPROFILE. → index after it, or -1
    function homeExpr(i) {
        if (isName(i, 'os') && label(i + 1) === '.' && isName(i + 2, 'homedir') && label(i + 3) === '(' && label(i + 4) === ')') return i + 5;
        if (isName(i, 'homedir') && label(i - 1) !== '.' && label(i + 1) === '(' && label(i + 2) === ')') return i + 3;
        if (!isName(i, 'process') || label(i + 1) !== '.' || !isName(i + 2, 'env')) return -1;
        if (label(i + 3) === '.' && HOME_ENV.has(value(i + 4))) return i + 5;
        if (label(i + 3) === '[' && label(i + 4) === 'string' && HOME_ENV.has(value(i + 4)) && label(i + 5) === ']') return i + 6;
        return -1;
    }
    // process.env.X || … / process.env['X'] ?? … → index after the operator, or -1
    function envDefault(i) {
        if (!isName(i, 'process') || label(i + 1) !== '.' || !isName(i + 2, 'env')) return -1;
        let j = -1;
        if (label(i + 3) === '.' && label(i + 4) === 'name') j = i + 5;
        else if (label(i + 3) === '[' && label(i + 5) === ']') j = i + 6;
        return j >= 0 && (label(j) === '||' || label(j) === '??') ? j + 1 : -1;
    }
    // Does the expression at token i start in a home folder? → { at } (the line to report, null = here) or null
    // consume: the argument of a loader, whose environment default is reported as the load itself.
    function startsHome(i, consume = false) {
        let j = i;
        let joined = false;
        for (let e; (e = envDefault(j)) >= 0;) { if (consume) consumed.add(j); j = e; }
        for (;;) {   // path.join( / path.resolve( / join( / resolve( : its first argument is where it starts
            if (isName(j, 'path') && label(j + 1) === '.' && (isName(j + 2, 'join') || isName(j + 2, 'resolve')) && label(j + 3) === '(') j += 4;
            else if ((isName(j, 'join') || isName(j, 'resolve')) && label(j - 1) !== '.' && label(j + 1) === '(') j += 2;
            else break;
            joined = true;
        }
        if (joined && label(j) === 'string' && HOMES.test(String(value(j))) && label(j + 1) === ',') return { at: null };
        if (label(j) === 'string') return homeText(j) ? { at: null } : null;
        if (label(j) === '`') {
            if (homeText(j + 1)) return { at: null };
            if (value(j + 1) === '' && label(j + 2) === '${') j += 3; else return null;
        }
        if (homeExpr(j) >= 0) return { at: null };
        if (label(j) === 'name' && held.has(value(j)) && label(j + 1) !== '(') return { at: held.get(value(j)) };
        return null;
    }
    // An array literal at i ('[') with an element that starts in a home folder → { at } or null
    function arrayHome(i) {
        for (let j = i + 1, depth = 0, start = true; j < n; j++) {
            const l = label(j);
            if (depth === 0) {
                if (l === ']') return null;
                const hit = start ? startsHome(j) : null;
                if (hit) return hit;
                start = l === ',';
            }
            if (OPEN.has(l)) depth++;
            else if (CLOSE.has(l)) depth--;
        }
        return null;
    }
    // The object literal at i ('{'): does its property key start in a home folder (a list of them for an array)?
    function propHome(i, key) {
        if (label(i) !== '{') return null;
        for (let j = i + 1, depth = 0; j < n; j++) {
            const l = label(j);
            if (depth === 0) {
                if (l === '}') return null;
                if ((l === 'name' || l === 'string') && value(j) === key && label(j + 1) === ':'
                    && (label(j - 1) === '{' || label(j - 1) === ',')) {
                    return label(j + 2) === '[' ? arrayHome(j + 2) : startsHome(j + 2);
                }
            }
            if (OPEN.has(l)) depth++;
            else if (CLOSE.has(l)) depth--;
        }
        return null;
    }
    // The call's '(' at i → the index of its second argument, or -1
    function secondArg(i) {
        for (let j = i + 1, depth = 0; j < n; j++) {
            const l = label(j);
            if (depth === 0 && l === ')') return -1;
            if (depth === 0 && l === ',') return label(j + 1) === ')' ? -1 : j + 1;
            if (OPEN.has(l)) depth++;
            else if (CLOSE.has(l)) depth--;
        }
        return -1;
    }
    // A shell command at i that starts in the home ('$HOME/…', '~/…')
    function shellHome(i) {
        if (label(i) === 'string') return SHELL_HOME.test(String(value(i)));
        return label(i) === '`' && SHELL_HOME.test(String(value(i + 1) || ''));
    }
    // require('child_process') / require('node:child_process') ending at the ')' at i
    function requiresProcess(i) {
        return label(i) === ')' && label(i - 1) === 'string' && /^(?:node:)?child_process$/.test(String(value(i - 1)))
            && label(i - 2) === '(' && isName(i - 3, 'require');
    }
    // A loader call at i → the index of its '(', or -1
    function loaderCall(i) {
        const l = label(i);
        if (l === 'import') return label(i + 1) === '(' ? i + 1 : -1;
        if (l !== 'name' || !LOADERS.has(value(i))) return -1;
        if (value(i) === 'exec' && label(i - 1) === '.' && !PROCESS_OBJECTS.has(value(i - 2)) && !requiresProcess(i - 2)) return -1;
        if (value(i) === 'require' && label(i + 1) === '.' && isName(i + 2, 'resolve') && label(i + 3) === '(') return i + 3;
        return label(i + 1) === '(' ? i + 1 : -1;
    }

    for (let i = 0; i < n; i++) {
        const l = label(i);
        const call = loaderCall(i);
        if (call >= 0) {
            const name = value(i);
            let hit = startsHome(call + 1, true);
            if (!hit && SHELLS.has(name) && shellHome(call + 1)) hit = { at: null };
            if (!hit && TAGS.has(name)) hit = propHome(call + 1, 'path');
            if (!hit && name === 'require' && call === i + 3) {   // require.resolve(id, { paths: [...] }) loads from paths
                const second = secondArg(call);
                if (second >= 0) hit = propHome(second, 'paths');
            }
            if (hit) report(hit.at || line(i), hit.at ? 'named, then loaded or started' : 'loaded or started');
        }
        if ((l === 'import' || isName(i, 'from')) && homeText(i + 1)) report(line(i), 'imported');
        if (isName(i, 'executablePath') && label(i + 1) === ':') {
            const hit = startsHome(i + 2, true);
            if (hit) report(hit.at || line(i), hit.at ? 'named, then started' : 'started');
        }
        if (!consumed.has(i) && envDefault(i) >= 0) {
            const hit = startsHome(i);
            if (hit && !hit.at) report(line(i), 'an environment default');
        }
        // const NAME = <home> / const NAME = [..., <home>]: NAME counts where it is loaded or started.
        if ((l === 'const' || l === 'var' || isName(i, 'let')) && label(i + 1) === 'name' && label(i + 2) === '=') {
            const hit = label(i + 3) === '[' ? arrayHome(i + 3) : startsHome(i + 3);
            if (hit) held.set(value(i + 1), hit.at || line(i));
        }
        // for (const W of NAME) / for (const W of [..., <home>]): W holds a home path in the loop.
        if (l === 'for' && label(i + 1) === '(' && (label(i + 2) === 'const' || label(i + 2) === 'var' || isName(i + 2, 'let'))
            && label(i + 3) === 'name' && isName(i + 4, 'of')) {
            const hit = label(i + 5) === '[' ? arrayHome(i + 5)
                : label(i + 5) === 'name' && held.has(value(i + 5)) ? { at: held.get(value(i + 5)) } : null;
            if (hit) held.set(value(i + 3), hit.at || line(i));
        }
    }
    return [...found].sort((a, b) => a[0] - b[0]).map(([at, why]) => ({ line: at, why }));
}

/** Does a symbolic link's target point into a home folder, on any system it was read on? */
function linksHome(target) {
    const raw = String(target).replace(NAMESPACE, '');
    return HOME.test(raw) || HOME.test(raw.replace(DRIVE, '').replace(/\\/g, '/'));
}

/** Every script under dirs that loads or starts something from a home folder. */
function scanHomeLoads(dirs, { root } = {}) {
    const list = (Array.isArray(dirs) ? dirs : [dirs]).map((d) => path.resolve(String(d)));
    if (!list.length) throw new TypeError('home-paths: name at least one folder to scan');
    // A folder that is not there is a mistake in the site's test, not a clean one: scanning nothing passes nothing.
    for (const dir of list) {
        let stat;
        try { stat = fs.statSync(dir); } catch (err) {
            if (err.code === 'ENOENT') throw new Error('home-paths: there is no folder ' + dir + ' to scan');
            throw err;
        }
        if (!stat.isDirectory()) throw new Error('home-paths: ' + dir + ' is not a folder');
    }
    const base = root ? path.resolve(root) : path.dirname(list[0]);
    const rel = (file) => path.relative(base, file).split(path.sep).join('/');
    const result = { scanned: 0, unreadable: [], symlinks: 0, violations: [] };
    const walk = (dir) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) {
            if (err.code === 'ENOENT') return;
            throw err;
        }
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            const full = path.join(dir, entry.name);
            if (entry.isSymbolicLink()) {   // never follow a path outside the tree; a link into a home folder is one
                result.symlinks++;
                if (linksHome(fs.readlinkSync(full))) result.violations.push(rel(full) + ' links to a home folder');
                continue;
            }
            if (entry.isDirectory()) { if (entry.name !== 'node_modules' && entry.name !== '.git') walk(full); continue; }
            if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
            const bytes = fs.readFileSync(full);
            let loads;
            try {
                if (bytes.includes(0)) throw new Error('not text');
                loads = homeLoads(bytes.toString('utf8'));   // as Node reads a script: a byte that is not UTF-8 runs too
            } catch { result.unreadable.push(rel(full)); continue; }
            result.scanned++;
            for (const { line, why } of loads) result.violations.push(rel(full) + ':' + line + ' ' + why);
        }
    };
    list.forEach(walk);
    return result;
}

/** The site's test: one summary line, and an AssertionError naming every load from a home folder. */
function assertNoHomeLoads(dirs, options) {
    const r = scanHomeLoads(dirs, options);
    console.log('home-path guard: ' + r.scanned + ' scripts, ' + r.unreadable.length + ' not JavaScript, ' + r.symlinks
        + ' symlinks; ' + r.violations.length + ' loads from a home folder');
    assert.ok(!r.violations.length, 'a test loads or starts something from a home folder (use a package, CHROME_BIN or '
        + 'openvibe-shared/browser-harness):\n' + r.violations.join('\n'));
    return r;
}

module.exports = { homeLoads, scanHomeLoads, assertNoHomeLoads, linksHome, HOME };
