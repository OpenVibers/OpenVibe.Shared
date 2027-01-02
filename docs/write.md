# Writing: Markdown as it will look

`ov-write.js` and `ov-write.css` (WRITE_EDIT, 2027-01-02) turn a plain text area into a writing surface. The owner asked for
"code/text editors … be creative to make it a lot better". No library; fences are coloured by `ov-code.js`.

```html
<label for="body">Post</label>
<textarea id="body" name="body" data-ov="write" data-blocks="/api/v1/blocks" placeholder="Write here"></textarea>
```

## What stays

- **The textarea holds exactly what was typed.** The form sends it. `textarea.value = x` draws x and is a step of the undo
  history. `input` fires on the textarea while it changes, and `change` when the surface is left. A form's reset is drawn too.
- **Without script it is a text area.** `data-ov-native` (on it or around it) and `<html data-ov-forms="off">` keep it one.
- Its label names the surface, `required` is said, and `disabled` and `readonly` are kept.
- The form kit (`ov-forms.js`) loads the look, then the script, the first time a page draws one. The navbar loads the form kit
  for a page that has one.

## How it looks while written

| Written | Seen |
|---|---|
| `# Title` … `###### Title` | large headings; the `#` stands only on the caret's line |
| `**bold**` `*italic*` `~~gone~~` `==marked==` | bold, italic, struck out, highlighted |
| `` `code` `` `` `x = 1`{js} `` | code in a sentence, coloured when it names a language |
| `[words](address)` | a link; the address stands, quiet, on the caret's line |
| `- `, `1. `, `- [ ] ` | a dot, a number, a box that a press ticks |
| `> ` | a quote |
| ```` ```js ```` … ```` ``` ```` | a frame in ov-code's colours, its language and title on top |
| `:::name{…}` … `:::` | a quiet frame with the block's name |
| `[[icon:star]]` | the glyph, drawn |
| `\| a \| b \|` | rows of a table, the header bold, the `---` row a line |
| `---` | a line |

The line with the caret shows its marks. A selection being made moves nothing.

## What it does

- **A bar over a selection:** bold, italic, code, link, highlight, heading, quote, list. On a phone it stands under the words,
  because the phone's own menu is over them. A second press takes the mark off again.
- **Ask Vibe to shorten or correct** when the host gives the function. There is no button without one:

  ```js
  OVWrite.use(textarea, { ask: ({ text, how }) => fetch('/vibe', …).then((r) => r.text()) });   // how: 'shorter' | 'correct'
  ```

  The answer takes the place of the words, if they are still the same, as one step of the history.
- **`/` at a line's start** opens the blocks with search: the basic ones (heading, lists, tasks, quote, code, table, line) and,
  with `data-blocks`, every block of that address's registry (`GET /api/v1/blocks` on OpenVibe.Blog, openvibe-publishing's
  `describe()`). Each has its picture. ↑ ↓ choose, Enter or Tab writes it, Escape leaves the `/`. A registry block is written
  from its example, with its first words chosen to be written over.
- **Paste:** a link over selected words makes `[words](link)`. Cells from a spreadsheet become a Markdown table. Anything else
  goes in as plain words.
- **While typing:** Enter goes on with a list, a numbered list, tasks or a quote, and an empty item ends it. Enter after
  ```` ```js ```` closes the fence. Tab and Shift+Tab move list items in and out. Ctrl/⌘+B, I, E and K: bold, italic, code and
  link.
- **Undo is one history** for typing, the bar, paste, blocks, Vibe and `textarea.value`: Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y, and
  the browser's own Undo.
- **Words and reading time** under the surface (code, addresses and block lines are not counted; 230 words a minute).

## The API

```js
OVWrite.enhance(root)           // every textarea[data-ov="write"] under root (the form kit calls it)
OVWrite.use(textarea, { ask })  // the host's functions; returns the editor
OVWrite.get(textarea)           // { textarea, value, focus(), use(host) } or null
textarea.addEventListener('ov-write-ready', (e) => e.detail.use({ ask }));   // before OVWrite is loaded
```

## Tests

`test/ov-write-chrome.test.js` checks, in Chrome: the plain text area without script, the look, typing, Enter, undo and redo,
`/` with the registry, the bar with and without the host's function, paste, `textarea.value`, and the form's value. Every
colour must read at 4.5:1 in all 50 built-in themes. Nothing may stick out at 390 and 1280, dark and light, and every target
on a touch screen is 44 px. `OV_SHOTS=<dir>` keeps the pictures.

## Still to come

The real preview beside it from 1000 px (`data-preview`, an address that answers `{ html }`) and one at a time on a phone. Full
size. Pictures and files pasted through the host's upload, with progress in place. HTML pasted as Markdown. A table edited as a
table. An outline of the headings. Find and replace. A key row over the phone's keyboard. The pencil on a `:::block` that opens
its own form from `describe()`.
