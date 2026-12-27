# Repeated failures unfold from one row

The Agents panel and Dock show a repeat count and dated receipts, preserve expansion and focus during refresh (a row by service and id, since two services may share an id; a focused control by what it is: the repeats summary, an action, the title or one dated receipt by its id), show a failure's reason from `run_error`, else `error`, else its summary, and send one authenticated retry for the group's newest run. Clear persists through Network. Read-only sessions cannot retry or clear. Done is labeled Done today, and open panels refresh their counts.

Deploy the companion Network API (and AI feed) before releasing this library. Then pin the release in consumers, including Network, to activate the controls. The package version is unchanged. Chrome coverage checks both panels at 390 and 1280 pixels in dark and light themes, including double taps, Clear, expansion/focus and read-only sessions.
