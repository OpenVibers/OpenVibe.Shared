# No test loads from somebody's own folder (`openvibe-shared/home-paths`)

A test that loads a library, starts a browser or reads a file from one person's home folder
(`/home/<name>/…`, `/Users/<name>/…`, `C:\Users\<name>\…`, or the same through `os.homedir()` or
`$HOME`) passes on that one machine. Everywhere else, CI included, it fails, or it skips and shows
green while it checks nothing. This check finds such a load in a site's tests. It sits beside
`openvibe-shared/browser-harness`, which is what a browser test uses instead: the harness finds
Chrome by itself (`CHROME_BIN` when it is set) and needs no local Playwright.

## In a site

`test/no-developer-home-paths.test.js`:

```js
'use strict';
const { assertNoHomeLoads } = require('openvibe-shared/home-paths');
assertNoHomeLoads(__dirname);
```

To check `scripts/` too, pass both folders: `assertNoHomeLoads([__dirname, __dirname + '/../scripts'])`.
It prints one line (`home-path guard: 212 scripts, 0 not JavaScript, 1 symlinks; 0 loads from a home folder`)
and fails with a list of `test/<file>:<line> <what>` when it finds a load.

## What counts

Only a call in code, and only what it is given first: what is loaded or started.

- `require(…)`, `require.resolve(…)`, `import(…)`, `import … from '…'`, `import '…'`
- `readFile`, `readFileSync`, `createReadStream`, `readdir(Sync)`, `existsSync`, `stat(Sync)`
- `spawn(Sync)`, `execFile(Sync)`, `execSync`, `exec` (not a regular expression's `.exec`), `fork`,
  `loadScript`, and `executablePath:`
- where the place is an option: `page.addScriptTag({ path })` and `addStyleTag({ path })`,
  `require.resolve(id, { paths: […] })`
- a shell command (`exec`, `execSync`) that starts in the home: `$HOME/…`, `${HOME}/…`, `~/…`, `%USERPROFILE%\…`
- the default of an environment variable: `process.env.CHROME_BIN || '/home/<name>/chrome'`
- a path built from the home: `path.join(os.homedir(), …)`, `` `${process.env.HOME}/…` ``,
  `path.join('/home', name, …)`; a Windows home in any case (`c:\users\<name>`), as Windows reads it
- a name that holds a home path and is loaded later: `const LIB = '/home/<name>/lib'; require(LIB)`,
  also through an array and a `for … of` loop over it
- a symbolic link in the folder that points into a home folder (links are never followed), also as Windows
  reads one back: a link to `/home/<name>` comes back as `D:\home\<name>` (`linksHome(target)`)

## What does not count

Text. A home path in a fixture, in a sample `cwd`, in what a page must not show, or as a later
argument (`execFileSync(node, [file, '--cwd', '/home/<name>'])`) is fine. A load that only stands in a
comment (`//` or `/* */`) or inside a string or template that a page shows loads nothing, so it is not
reported. The source is read with acorn's tokenizer, so `//` inside a string (`'https://…'`) or a
regular expression is not taken for a comment.

`node_modules` and `.git` are left out. A script is read as Node reads it, so a byte that is not UTF-8
(a Latin-1 `é`) does not hide it. A file with a NUL byte, or one a tokenizer cannot read (Node could not run
it either), is counted as "not JavaScript" and not read further. A folder named that does not exist, or is
not a folder, fails the check: a scan of nothing would pass.

## Also

`homeLoads(source)` gives `[{ line, why }]` for one source. `scanHomeLoads(dirs, { root })` gives
`{ scanned, unreadable, symlinks, violations }` without failing; paths are relative to `root`, by default
the folder above the first one named (the repository, for `test/`).
