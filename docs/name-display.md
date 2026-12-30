# Display spelling in every site

`items.js` uses the public name carried in Network’s existing equipped response. Mark names with `data-ov-subject` or `data-ov-user`, as for hats. It only changes case when the entire unprotected text matches the display spelling ignoring case, with the same length, optional leading `@` and surrounding whitespace. A genuinely different name is left alone. Child nodes, listeners, attributes and hrefs survive. Missing names or failed requests leave the existing text alone, whether nothing was cached yet or an expired entry failed to refresh.

Use `data-ov-handle` on an intentional handle (itself, an ancestor, or a child inside a marked name). Editable fields, code, preformatted text and copy controls are excluded too. A protected child is never read or rewritten; the rest of the name's text still corrects. This does not disable equipment. URLs and usernames stay lowercase. Use display names in the original template; this browser correction is a safety net, not a replacement for correct first paint.

## Whole-tree check

```js
const assert = require('node:assert/strict');
const { auditTree } = require('openvibe-shared/name-display-audit');
assert.deepEqual(auditTree(process.cwd(), { exceptions: require('./name-display-exceptions.json') }), []);
```

Run that test with `ov test test/visible-names-use-display-spelling.test.js`. The check reads tracked and untracked source in the working tree, or `auditTree(root, { ref: 'origin/main' })` for a fixed revision. It parses JavaScript templates/HTML concatenations, DOM text assignments, inline HTML scripts and EJS output expressions. It ignores attributes and explicit handle/code regions. A display-name-first fallback passes; a username-first fallback, `display_name && username` and a whole handle in another case (`username.toUpperCase()`) fail. Display-named properties such as `displayUsername` and initials (`slice`, `charAt`, `substring`, `[0]`) pass. Syntax errors fail closed. This is a static check for direct username/handle expressions, not interprocedural data-flow analysis. Aliases and arbitrary rendering helpers still need review.

Exceptions must contain exact `file`, `expression`, and a specific `reason`; stale or unexplained exceptions fail. The adopting consumer tests and their reviewed exceptions are in Video/MediaHub, Live, Chat and Community. Tests, dependencies, generated bundles and scripts are excluded from the application-source walk.

## Rollout

Deploy Network’s equipped public-display projection first. Release Shared with this change second (no version bump in this PR). Pin that immutable release in consumers, then deploy their source fixes and guard tests. Source fixes also work on the old Shared version; the new guard requires the released export. Do not move a release tag.

The full cross-repository origin/main audit and evidence are in [name-display-audit-2026-12-26.md](name-display-audit-2026-12-26.md).
