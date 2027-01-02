# Code: in colour, with notes and marks

`ov-code.js` and `ov-code.css` (2027-01-02) draw code the same way on every site, in Node (the colours come with the page) and in a
page. No library; 29 languages; every scan goes once through the text, so a long or broken file costs its length.

```js
const OVCode = require('openvibe-shared/ov-code');
OVCode.block(text, 'js title="server.js" {3,5-7} +9 -8 lint "Caption"');   // <figure class="ovcd">, escaped; link ov-code.css
OVCode.block(text, { lang: 'js', title: 'server.js', lit: [3], add: [9] }); // the same
OVCode.html(text, 'js');      // the coloured words for a <code>
OVCode.inline(text, 'js');    // in a sentence
OVCode.tokens(text, 'js');    // lines of [kind, text]
OVCode.lint(text, 'json');    // [{ line, col, end, level, message }]
OVCode.langOf('a/b.yml');     // 'yaml'; '' when it knows none
OVCode.words('sql');          // the words the language knows (keywords, literals, types, built-ins), for completing
```

## What stands after a fence

| Word | What it does |
|---|---|
| `js`, `python`, `server.js` … | the language, or a file's name: then it is the title too |
| `title="…"` | the name over the code |
| `{3,5-7}` | lit lines |
| `+9` `-8,10` | added and removed lines |
| `lines` / `nolines` | line numbers; on by themselves from 7 lines, or when a line is marked |
| `start=40` | the first line's number |
| `wrap` | long lines wrap |
| `max=20` | the rest folds under "Show all" |
| `lint` | mistakes it finds are marked and said: JSON, brackets, quotes, HTML tags, YAML's tabs |
| `plain` | no colours |
| `"…"` | a caption under it |

`console` and `terminal` look like a terminal; their Copy gives the commands without `$`.

## Inside the code

At a line's end, in that language's comment. It is taken out of what is shown and copied:

| Mark | |
|---|---|
| `// [!note words]` `[!tip …]` `[!warn …]` `[!error …]` | words under the line |
| `// [!error "sefl" Did you mean self?]` | the same, with a wavy line under that word |
| `// [!lit]` `[!+]` `[!-]` `[!focus]` | lit, added, removed; with `focus` the other lines step back until the code is pointed at |

`#`, `--`, `;`, `/* */` and `<!-- -->` work too, and in JSON, which has no comments, `//`.

## In a page

The navbar loads `ov-code.js` where a `pre > code[class*="language-"]` or a `[data-ovcd]` stands: a plain block is coloured and framed,
now or when it comes later (a chat line). Copy, Wrap, Show all, and a press on a line's number gives it an address (`#code-1:L3-4`).
`data-ov-native` on it or around it leaves it alone. A colour in the code (`#ff8800`) shows itself.

## Kinds (`tk-*`)

`k` a word of the language, `t` a type, `f` a function, `s` a text, `e` an escape or `${…}`, `n` a number, `c` a comment, `b` built in, `a` a
name or an attribute, `g` a tag or selector, `v` a variable, `r` a regular expression, `m` a decorator, `p` a sign, `i` and `d` added and
removed, `ok` and `bad` an answer's status, `pr` a prompt. `test/ov-code-chrome.test.js` holds each to 4.5:1 in every built-in theme.

## Editing: `ov-code-edit.js`

```html
<textarea name="code" data-ov="code" data-lang="js" data-title="server.js"></textarea>
```

The form kit (`ov-forms.js`) loads `ov-code-edit.js` the first time one is drawn; it brings `ov-code.js`, `ov-code.css` and
`ov-code-edit.css`. The textarea stays in the form, holds the value, fires `input` and `change`, and keeps its own caret, selection and
undo: it lies on top with clear ink, the coloured lines under it, in one scroll box. One font, size, line height, padding and tab size
for both: `test/ov-code-edit-chrome.test.js` takes a picture of each and holds every line's ink within 0.5 px of the other. Without script
it is a text area in a fixed-width face (`theme-loader.css`). `data-ov-native` or `<html data-ov-forms="off">` keep the browser's own.

Only the lines that changed are coloured again (from a few lines before, until the lines after come out as they were); blocks of 64
lines more than a screen away are not laid out at all. A key at 2,000 lines is drawn in under 16 ms.

| Key | |
|---|---|
| Tab · Shift+Tab | indent, outdent (the lines a selection touches) |
| Escape, then Tab | leaves the field; a screen reader hears "Tab now leaves the editor" |
| Enter | keeps the indent; between `{` and `}` (or `<div>` and `</div>`) opens them |
| `(` `[` `{` `"` `'` `` ` `` | come with their partner, around a selection too; a closer typed before the same one steps over it |
| Ctrl/Cmd+/ | a comment, or none (`OVCode.comment(lang)`) |
| Alt+↑ / ↓ · Shift+Alt+↑ / ↓ | move the lines, copy them |
| Shift+Alt+F | format JSON, CSS, SQL and HTML by our own small printers, only when lint finds nothing; texts, numbers, case and comments stay as written (CSS: a declaration a line; SQL: a clause a line, `and`/`or` a step in, a blank line between statements; HTML: block tags on their own lines, inline ones inline, `pre`, `textarea`, `script` and `style` untouched) |
| Ctrl/Cmd+F | find and replace: `.*` a regular expression (`$1`, `$<name>`, `\n` in what replaces), `W` whole words; a capital in what is sought matches case. Enter the next, Shift+Enter the one before, Escape back to the code; Replace takes the one selected, All is one step for undo |
| Ctrl/Cmd+D | the word at the caret, then the next like it. A text area has one caret, so it moves there and says so, with the way to change them all (Find, then All) |
| a word's first letters | words from the text itself and the language (`OVCode.words(lang)`), most used first: ↑ ↓, Enter or Tab takes one, Escape closes |
| Ctrl/Cmd+Z · Shift+Ctrl/Cmd+Z | the browser's own undo first; where it has nothing (the page was loaded again) the text at each pause, kept in `sessionStorage` for 30 minutes, per signed-in person (another person or a sign-out drops them all). Never for a field in `data-private`, named as a password, token, secret or key, `.env`, or a text holding a private key or a token: then nothing is kept and what was kept goes |

The head holds Find, Wrap (long lines wrap in both layers at the same places; each number stands beside its line's first row,
measured per line), Text size (12 to 18 px on a computer; a phone keeps 16 px, as a smaller field makes it zoom) and Full size (the
window, Escape back; the page under it keeps its place). Wrap and size are kept for the next page (`localStorage` `ov-code-edit`;
`data-wrap` on the textarea wraps by default). From 1100 px a map of the code stands at its right, every line in its colours; a press
or a drag there goes to that part. On a phone a row of keys lies over the keyboard while the code has the focus: Tab, Undo, the four
arrows, the brackets, the three quotes and `< > / = ; :`, placed at the bottom of `visualViewport` (also zoomed in); a press keeps the caret and the
keyboard, brackets and quotes pair as typed ones do.

A press on a line's number selects the line. The current line, its number and the bracket matching the one at the caret are lit;
indent guides mark each step. Mistakes (`OVCode.lint`) get a wavy line; their words show on hover and while the caret stands on them,
are said to a screen reader, and stand in a list under the code (a press goes there). A page that sets `textarea.value` sees it drawn.

```js
const ed = OVCodeEdit.of(textarea);   // { value, lang, lint(), format(), insert(text), focus() }, or null before it is drawn
textarea.addEventListener('ov-code-lint', (e) => e.detail.marks);   // [{ line, col, end, level, message }]
```
