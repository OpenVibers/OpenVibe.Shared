# Code: in colour, with notes and marks

`ov-code.js` and `ov-code.css` (2027-01-02) draw code the same way on every site, in Node (the colours come with the page) and in a
page. No library; 29 languages; every scan goes once through the text, so a long or broken file costs its length.

```js
const OVCode = require('openvibe-shared/ov-code');
OVCode.block(text, 'js title="server.js" {3,5-7} +9 -8 lint "Caption"');   // <figure class="ovc">, escaped; link ov-code.css
OVCode.block(text, { lang: 'js', title: 'server.js', lit: [3], add: [9] }); // the same
OVCode.html(text, 'js');      // the coloured words for a <code>
OVCode.inline(text, 'js');    // in a sentence
OVCode.tokens(text, 'js');    // lines of [kind, text]
OVCode.lint(text, 'json');    // [{ line, col, end, level, message }]
OVCode.langOf('a/b.yml');     // 'yaml'; '' when it knows none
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

The navbar loads `ov-code.js` where a `pre > code[class*="language-"]` or a `[data-ovc]` stands: a plain block is coloured and framed,
now or when it comes later (a chat line). Copy, Wrap, Show all, and a press on a line's number gives it an address (`#code-1:L3-4`).
`data-ov-native` on it or around it leaves it alone. A colour in the code (`#ff8800`) shows itself.

## Kinds (`tk-*`)

`k` a word of the language, `t` a type, `f` a function, `s` a text, `e` an escape or `${…}`, `n` a number, `c` a comment, `b` built in, `a` a
name or an attribute, `g` a tag or selector, `v` a variable, `r` a regular expression, `m` a decorator, `p` a sign, `i` and `d` added and
removed, `ok` and `bad` an answer's status, `pr` a prompt. `test/ov-code-chrome.test.js` holds each to 4.5:1 in every built-in theme.
