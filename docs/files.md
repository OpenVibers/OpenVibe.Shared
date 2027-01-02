# One reader for every kind of file (`openvibe-shared/files`)

Layer 1 of "Files everywhere" (ask 166, 2027-01-02): any file a person attaches becomes one model, `file-view@1`, that
OpenVibe.Media serves and `ov-files.js` draws. Sites never parse a file themselves. Node only, no dependencies: Node's
own `zlib` opens zips and workbooks, everything else is read by hand.

```js
const files = require('openvibe-shared/files');
const model = files.read(bytes, { name: 'signups.csv', mime: 'text/csv', id: 'med_…' });
// { v: 1, reader: 1, kind: 'table', name, mime, bytes, title, facts, text, cut, findings, problem, table: { sheets } }

const copy = files.cover(bytes, { name: 'signups.csv', what: ['email', 'phone'] });
// { bytes: <the same CSV, a•••@g•••.com>, covered: [{ what: 'email', count: 12 }], problem: null }

const { forFile } = require('openvibe-shared/files/open-with');
forFile(model);   // [{ id: 'tools-csv', site: 'OpenVibe.Tools', label: 'Open in the CSV tool', icon: 'table', href: 'https://csv.openvibe.tools/' }, …]
```

The same subpath still lists the package's browser files (`BROWSER`, `isBrowserFile`, `path`) as it always has; the
reader loads only when `read` or `cover` is first called. The reader lives in `files/` and is never served.

## The rules it keeps

- **A file is what its bytes say.** A PNG named `data.csv` is a picture; a CSV named `photo.png` is a table. The name
  only breaks a tie.
- **It never throws.** A file it cannot read still gets a model, with plain words in `problem`:
  "This sheet is locked with a password.", "This file is empty.", "This file is not UTF-8, so it was read as Western
  (Windows-1252). Some letters may look wrong."
- **Nothing in a file is run, fetched or followed.** No formulas (a cell shows the value the workbook saved), no
  macros, no entities (an XML `DOCTYPE` is stepped over), no remote pictures. Strings are data; the reader returns no HTML.
- **Limits** (`LIMITS` in `files/util.js`): 25 MB read, 200 rows × 50 columns, a 200 KB model, JSON, YAML, TOML and XML
  64 levels deep, 100 MB and 2,000 entries out of a zip, 2 s of work. Past one, it cuts and says so in `cut` or
  `problem`. A caller may lower a limit (`read(bytes, { limits: { rows: 20 } })`), never raise one.
- **Findings never carry a value.** E-mail addresses, IPs, phone numbers, card numbers (Luhn) and keys are counted
  with the column (`"email"`, `"People: mail"`), the lines (`"L12-40"`) or the JSON path (`"/users/*/email"`) they stand
  in. Map keys are scanned as values are, and a key that holds a finding stands in a path as `*`. No value goes into the findings, a problem, a log or an error.

## A file somebody sent

`await readSafe(bytes, opts)` and `await coverSafe(bytes, opts)` are the same two in a worker thread with a hard stop
(8 seconds, `stopAfterMs` lowers it; 512 MB; two files at once in a process, the others wait). A service uses these for
every file a person sends: whatever is in it, the other requests go on. `readSafe` always answers with a model; a copy
`coverSafe` could not finish is `null`, never half covered. `test/files-hostile.test.js` holds files made to be slow: a
new kind adds its own.

## Kinds

| Kind | Reads | The model's part | Facts |
|---|---|---|---|
| `table` | CSV, TSV, `;` and `\|` found by looking, JSON Lines, a JSON array of objects, XLSX (several sheets, shared strings, dates as ISO text, numbers as the sheet shows them) | `table.sheets[]`: `name, total, columns[{ name, type, empty, distinct, min, max, bins, top }], rows` | Rows, Columns, Sheets, Format, Separator |
| `tree` | JSON, YAML's common subset, TOML, XML without entities | `tree: { json, depth, keys }` | Format, Depth, Keys, Values, Aliases |
| `markdown` | `.md` or text that reads as Markdown | `markdown: { source, headings[{ level, text, id }], words, minutes }` | Words, Reading, Headings |
| `code` | source and settings files, language by name, `#!` line or content | `code: { lang, lines, source }` | Language, Lines |
| `log` | lines that start with a time or name a level | `code: { lang: 'log', lines, source, levels: { error, warn, info } }` | Lines, Errors, Warnings |
| `text` | anything else that is text | `code: { lang: null, lines, source }` | Lines, Words |
| `diff` | unified diffs and patches | `diff.files[{ path, added, removed, hunks[{ head, lines }] }]` | Files, Added, Removed |
| `archive` | zip, tar, gz, tar.gz: names only | `archive: { entries[{ path, bytes }], total }` | Files, Unpacked, Format |
| `notebook` | Jupyter `.ipynb` | `notebook.cells[{ type, source, image: null }]` | Cells, Code, Text, Language |
| `subtitles` | SRT, WebVTT | `subtitles.lines[{ at, text }]` | Lines, Until, Format |
| `calendar` | ICS | `calendar.events[{ at, end, title, place }]` | Events, First, Last |
| `geo` | GeoJSON | `geo: { points, bounds: [west, south, east, north] }` | Features, Points, Shapes, Area |
| `pdf` | PDF: page count, title | `pages: { count }` | Pages, Format |
| `image` | PNG, JPEG, GIF, WebP, AVIF, HEIC, BMP, ICO, TIFF, PSD, SVG | `media: { url, poster, width, height, seconds, playable }` | Format, Size |
| `video` | MP4, WebM, QuickTime, Matroska, AVI, FLV, WMV, Ogg | `media` (length and size from MP4's own boxes) | Format, Length, Size |
| `audio` | MP3, AAC, M4A, Ogg, Opus, WAV, FLAC, AIFF, MIDI | `media` (length for WAV, FLAC, M4A) | Format, Length |
| `font` | TTF, OTF, WOFF, WOFF2, collections | the font's name as `title` | Name, Format, Glyphs |
| `model3d` | glTF (binary and JSON), STL, OBJ, PLY | facts only | Format, Triangles or Points, Faces |
| `binary` | everything else (programs, databases and other archives are named) | facts only | Type, Size |

`media.url` and `poster` are `null` from the reader: OpenVibe.Media fills them for an object it serves.

## YAML and TOML

`files/yaml.js` and `files/toml.js` read their text in one pass, with no dependency, into the same JSON value a JSON
file gives; `files/kinds/tree.js` knows them by name (`.yml`, `.yaml`, `.toml`, `Cargo.lock`, `Pipfile`,
`poetry.lock`, `uv.lock`), by type (`application/yaml`, `application/toml`) or by a `%YAML` line, because their bytes
alone look like any text. A file whose first line already fails (an INI file named `.toml`, a `.yml` of plain words)
stays code.

- **YAML:** block maps and lists (the compact `- key: value` and `- - x` too), flow `[ ]` and `{ }`, plain, `'…'` and
  `"…"` text over several lines, `|` and `>` blocks with `-` and `+`, comments, `---` documents (several make the tree a
  list, and Format says "YAML, 3 documents"). YAML 1.2's core types: `~` and `null`, `true`, numbers; `yes` stays
  text. **Anchors and aliases are never expanded**: an alias is the text `"*name"` where it stands, and `Aliases` counts
  them ("72, not expanded"), so a billion laughs stays its own size. Tags are stepped over, except `!!str` keeps a
  scalar as text and a file's own tag stays in front of it (`"!Ref Bucket"`). Complex `? ` keys are not read.
- **TOML:** `[tables]`, `[[arrays of tables]]`, dotted and quoted keys, the four kinds of string, numbers with `_`,
  `0x`, `0o` and `0b`, dates and times as written, arrays and inline tables over lines. A later key of the same name
  takes the place of an earlier one.
- Both: maps are `Object.create(null)` (`__proto__` is a key), a whole number too big to keep exactly stays as written
  and so does a float too big to hold (`1e999`),
  and findings are counted by line, the way `cover()` finds them, comments included. A broken file shows the part above
  the line in words without a value ("Line 4 of this YAML could not be read, so only the part above it is shown.").

## A new kind

One file in `files/kinds/` and one line in `files/kinds/index.js`:

```js
module.exports = {
    kind: 'calendar',
    sniff: (p) => (/^BEGIN:VCALENDAR/.test(p.textHead() || '') ? 0.95 : 0),   // 0..1 from the bytes
    read(p, ctx) { return { kind: 'calendar', calendar: { events }, facts: [...], text: '…' }; },
};
```

`p` holds `bytes`, `name`, `ext`, `size`, `starts(signature, at)`, `text()` (decoded once; `null` for a binary file),
`textHead()` and `json()`. `ctx.limits` and `ctx.late()` are the reading's limits and clock. The highest sniff that
reads the file wins; a kind that returns `null` or throws passes the file to the next one. Add its sample to
`test/helpers/file-samples.js` and write its fixture (below).

## Covering a copy

`cover(bytes, { name, what })` makes the same kind of file with its findings covered: `a•••@g•••.com`, `203.0.•.•`,
`•••• •••• •••• 4242`, `+•• ••• ••• ••34`, `ghp_•••`. It covers tables (CSV, TSV, JSON Lines), JSON, YAML, TOML,
Markdown, logs, code and plain text. Other kinds are refused in words ("A covered copy can be made of tables, text, JSON,
YAML, TOML, Markdown and logs, not of this image file."), with `bytes: null`. A YAML or TOML copy is read again once
covered: when a value or a key still holds something (a string that joins its lines with a `\` can hide an address from any
scan of the text), no copy is made at all. `what` picks some of `email`, `ip`, `phone`, `card`, `key`; all
of them by default.

## What next (`files/open-with.js`)

One list for every site of where a file can go next. Each place is one line `{ id, site, label, icon, kinds, href(file) | action }`;
`icon` is a glyph name from `glyphs.js`. Every address answered a GET on 2027-01-02.

| id | Site | For | Goes to |
|---|---|---|---|
| `tools-json` | OpenVibe.Tools | JSON, GeoJSON, notebooks | `https://json.openvibe.tools/` |
| `tools-csv` | OpenVibe.Tools | CSV and TSV tables | `https://csv.openvibe.tools/` |
| `tools-markdown` | OpenVibe.Tools | Markdown | `https://markdown.openvibe.tools/` |
| `tools-yaml` | OpenVibe.Tools | YAML | `https://yaml.openvibe.tools/` |
| `tools-compare` | OpenVibe.Tools | text, code, logs, Markdown, diffs, trees, tables | `https://compare.openvibe.tools/` |
| `community-paste` | OpenVibe.Community | text, code, logs, Markdown, diffs, JSON | `https://openvibe.community/new` |
| `chat-send` | OpenVibe.Chat | every kind | `action: 'send'`: the page's Send to… |
| `locker-keep` | OpenVibe.Locker | every kind | `https://openvibe.locker/drive` |
| `ask-vibe` | OpenVibe.Chat | every kind | `https://openvibe.chat/vibe?ask=…&from=<the file's https address>` |

## Fixtures

`test/fixtures/file-view/<kind>.json` is the finished model of one sample of each kind, for the drawing and the sites
to build against. `test/files-fixtures.test.js` holds the reader to them; after a deliberate change to the model run
`OV_WRITE_FIXTURES=1 node test/files-fixtures.test.js` and commit the diff. `test/files-read.test.js` holds the
kinds, the limits, the hostile files (a zip bomb, JSON 10,000 deep, a 20 MB single line, XML entities, HTML and
scripts in every field, formula cells, a wrong encoding, UTF-16, an empty file, a password-locked sheet), findings and
cover.
`test/files-yaml-toml.test.js` holds YAML and TOML (a billion laughs among them), and `test/files-hostile.test.js`
holds 400 KB of each made to be slow, every one read in under a second.
