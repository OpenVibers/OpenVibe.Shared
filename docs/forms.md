# Forms: OpenVibe's own select and controls

`ov-forms.js` and `ov-forms.css` (4.109.0) give every OpenVibe site one look for form controls in place of the
browser's defaults. The owner asked for this on 2026-11-03: "a custom system for those select inputs … shared across
the network and all websites rather than using default stuff … with mobile, desktop, etc. device specific support".

## What a site gets with no work

The navbar loads both files once the page settles, for any page with a `select`, a checkbox, a radio, a slider or a
file input. It loads them then, or the first time one appears.

- **Every `<select>`** becomes a button that opens OpenVibe's own list:
  - on a computer, a menu under the button (or above it, when there is more room there);
  - on a phone (up to 640 px, or a touch screen up to 900 px), a sheet from the bottom with rows a finger tall, a
    title, a scrim, and a head you drag down to close.
- **The hidden `<select>` still holds the value.**
  - A form posts what it posted before.
  - `select.value = …`, `selectedIndex` and `change` listeners keep working.
  - A choice fires `input` and `change`.
  - With no script, the page has its plain select.
- **Checkboxes, radios, sliders and progress bars** take the site's accent.
- **`<input type="checkbox" role="switch">`** is a switch.
- **A box, a ring and a switch look the same everywhere.** Rules for "every input" (a border, a padding, a width) dress text
  fields, never these three: their border, ground, shape and mark are the kit's. One thumb in the middle of every track, one
  mark in the middle of every box, level with its words (`test/ov-forms-aligned-chrome.test.js` measures it). A page sizes a
  box with `--ov-box`, a switch with `--ov-switch-w` and `--ov-switch-h`, colours both with `--accent`, and keeps its own
  drawing with `data-ov-native`.
- **`<input type="number">`** has our own − and + in the field itself: a press, a hold that runs faster, a tap on a phone
  (44 px, no keyboard), the arrow keys and Page Up / Page Down by ten. They are drawn in the field's ground, so nothing is
  added to the page and no layout moves; a narrow field gets a small pair on top of each other, a very narrow one none. The
  one at its `min` or `max` is dim. `input` fires for each step and `change` once at the end, as the browser's own did.
- **A text field a page gave no look** has ours instead of the browser's grey bevel. Any rule of a page still wins.
- **Passwords, one-time codes and long texts** are `ov-fields.js`'s (below), loaded the first time a page has one.
- **A file input's button** is a button.

None of these change a size: every rule is `:where()`, so a site's own rule always wins.

## Saying more about a choice

```html
<select name="agent" data-ov-title="Fallback agent">
  <option value="">None</option>
  <option value="codex" data-state="ok" data-badge="20% used"
          data-desc="ChatGPT plan · signed in on ada-laptop">Codex</option>
  <option value="aider" disabled data-state="off" data-desc="Not installed"
          data-href="/agents#aider" data-href-label="Install">Aider</option>
</select>
```

| On `<option>` | What it draws |
|---|---|
| `data-desc` | a second line under the label |
| `data-badge` | a short tag on the right, toned by `data-state` |
| `data-state` | `ok`, `warn`, `bad`, `off` or `new`: a dot before the label, and the badge's colour |
| `data-icon` | one or two characters before the label (an emoji, a letter) |
| `data-href`, `data-href-label` | a link on the row ("Set up", "Sign in"). A disabled option keeps it, so a choice that is not ready says how to make it ready. |

| On `<select>` | |
|---|---|
| `data-ov-search="on"` / `"off"` | a search box (on by itself from 9 choices) |
| `data-ov-title` | the phone sheet's title (otherwise the select's label) |
| `data-placeholder` | the button's words when nothing is chosen (a multiple select) |
| `multiple` | rows with boxes; the list stays open, and the button says "a, c" or "3 chosen" |
| `size="5"` | stays the browser's list box: it is already a list on the page |
| `data-ov-select="bare"` | no box, chevron or badge of its own: for a select inside a chip or a toolbar (4.109.1) |
| `data-ov-native` | stays the browser's own (also on any ancestor) |

Groups (`<optgroup>`) are headings in the list. A `required` select left empty marks its button and takes the focus:
the browser cannot point its bubble at a hidden control.

## The keyboard

| Key | On the closed button | In the open list |
|---|---|---|
| Enter, Space, ↓ | opens the list | Enter or Space chooses |
| ↑ | opens it at the last choice | moves up |
| ↓ | | moves down |
| Home, End, PageUp, PageDown | | move |
| A letter | jumps to the next choice that starts with it | searches, or jumps when there is no search box |
| Escape | | closes it and gives the focus back |
| Tab | | closes it |

The list is a `listbox` with `aria-activedescendant`. The button is named by the select's own label.

## Opting in to the full field look

```html
<div class="ov-field">
  <label for="key">API key</label>
  <input id="key" name="key" autocomplete="off">
  <p class="ov-field-hint">Stored sealed; never shown again.</p>
  <p class="ov-field-error" hidden>That key was refused.</p>
</div>
<div class="ov-choices">
  <label class="ov-choice"><input type="radio" name="h" value="codex">
    <span class="ov-choice-body"><b class="ov-choice-title">Codex</b><span class="ov-choice-desc">Your ChatGPT plan</span></span>
    <span class="ov-sel-badge is-ok">Ready</span></label>
</div>
```

- `.ov-field`: a label, a control 44 px tall (16 px text on a touch screen, so a phone does not zoom), a hint and an
  error. A select inside it is as tall as its text inputs.
- `.ov-input`: the same look on one input.
- `.ov-choices` / `.ov-choice`: choices drawn as cards, with the checked one outlined in the accent.

## Turning it off

- **For a site:** `<html data-ov-forms="off">`, or `navbar.init({ forms: false })`.
- **For a part of a page, or one control:** `data-ov-native`.
- **To avoid the late paint:** a site that wants the look before first paint links `/shared/ov-forms.css` in its
  `<head>`; the navbar then adds only the script.

## The API

- `OVForms.enhance(root)`: enhances the selects under `root`. New markup is also found by itself.
- `OVForms.refresh(select)`: reads a select again.
- `OVForms.open(select)` and `OVForms.close()`: open or close its list.

## Tests

`test/ov-forms-chrome.test.js` runs in headless Chrome and checks:
- the menu, and the keyboard skipping a disabled choice;
- the badge and the setup link;
- a script that sets the value;
- search and groups;
- a multiple select;
- that the form posts the values;
- an empty required select;
- markup added later;
- the switch;
- on a phone, the sheet and its 44 px rows, with no page overflow.

## Colour picker

Every `<input type="color">` is OpenVibe's colour field (4.466.0): the navbar loads `ov-color-picker.js` and
`ov-color-picker.css` the first time one is on a page, so a site writes a plain colour input and gets the field. It
shows the colour and its hex and opens a pop-over on a computer and a sheet on a phone: a saturation/brightness area, a
hue slider, the hex (it also reads `#abc` and `rgb(1, 2, 3)`), the colour you had beside the new one (press it to go
back), the theme's colours and a palette, your recent colours, and a screen eyedropper where the browser has one.

- The native input stays in the form and holds the value; `input.value = …` is drawn. Dragging fires `input`, a choice
  fires `change`. Its label, name and disabled state (its own or a fieldset's) keep working.
- `data-ov-contrast` on the input says when the colour is hard to read as text on the page's theme.
- `data-ov-title="…"` names the panel (else the input's label).
- `data-ov-native` (on it or an ancestor) and `<html data-ov-forms="off">` keep the browser's own.
- `OpenVibeColorPicker.init(root)` and `.attach(input)` for markup a script draws (the picker also watches for new ones).

## Passwords, codes and long texts

`ov-fields.js` and `ov-fields.css` (2027-01-02): `ov-forms.js` loads them, the stylesheet first, the first time a page has a
password, a one-time code or a text area. The input is never replaced or wrapped: its name, id, `autocomplete`, form, labels
and validation mean what they meant, and Bitwarden or the browser keep filling it. What is drawn lies over the field in a frame
pinned to it (CSS anchor positioning; measured offsets where a browser has none), out of the page's flow, and its room comes
out of the field's own padding, so no layout moves.

- **`<input type="password">`** has an eye at its end (36 px, 44 px on touch, in the middle of the field's height) that shows
  and hides it. Pressed, the caret stays where it was. It hides itself when its form is sent or reset (before the browser
  reads the form, so a password manager sees a password), when the page is hidden, and 30 seconds after the field is left.
  While shown, `spellcheck`, `autocorrect` and `autocapitalize` are off, so no spell checker reads the words.
  Caps lock is said (a small key mark, and "Caps lock is on" to a screen reader). No copy of the words is kept, logged or sent.
- **`autocomplete="one-time-code"`** with a `maxlength` of 4 to 10 stands in cells, one per sign, wearing the field's own
  border, ground and corners; the next one is ringed. The field itself still takes the keys, a paste and a fill from a
  message: a paste keeps only the code ("G-123 456" is `123456` when the `pattern` is digits, `inputmode="numeric"` or
  `type="tel"`). A code box without a short `maxlength` (the Claude and OpenAI sign-in code on Codes) stays as it is.
- **`<textarea>`** grows with its words (`field-sizing: content`) once someone types, up to half the screen (a page's own
  `max-height` wins). Until then it keeps the height the page drew, so a long text already there does not jump when the file
  arrives. A page's own height, a resize by hand, an app that sets `style.height` or changes `rows`: theirs from then on.
- Kept as they are: `data-ov-native` (on it or an ancestor), `<html data-ov-forms="off">`, the composer (`.ov-composer`,
  `.ovt-composer`: it sizes its own box) and anything inside `contenteditable`.
- `OVFields.enhance(root)` is what `ov-forms.js` calls for new markup.

`test/ov-forms-aligned-chrome.test.js` measures it at 390 and 1280 px: every frame lies on its field within 0.5 px, the eye in
the middle within 0.6 px, no field grows or moves, the same element after show and hide, nothing of the password in the page,
its storage or any request, a pasted code in its cells, and the heights a page, an app or a hand set.
