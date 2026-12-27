# Stacked time charts and the AI work highlight

`OVMetrics.stacked(rows, series, options)` returns a DOM chart. Rows have `{ label, short?, values: { [key]: count } }`; series have `{ key, label, color }`. Its scale is shared across bins. A focusable slider exposes every series' exact count in `aria-valuetext`; arrows/Home/End, hover, tap and 44 px previous/next buttons choose a bin. The visible detail is a color legend as well as an exact readout, including zero bins. Callers should retain a server-rendered table for no-JavaScript access. The chart has no entrance motion. `tiles(items, { plain: true })` provides figures without a second border inside a card.

The For you feed's AI at work highlight reads `https://openvibe.network/api/v1/ai/work` without credentials. It shows the daily total, absolute change, snapshot cutoff and a separate link to the newest public result. Missing data leaves an explanatory link to the page, never a made-up count. The lookup starts only when the highlight is visible and shares a one-minute cache. Results can update a hidden highlight but never change its filter/search/glimpse visibility. Result URLs and images are restricted to public HTTPS site hosts, and text is inserted with textContent.

Release this Shared change before Network pins and deploys its new `/ai` page. Network must first supply `/api/v1/ai/work` for live feed figures; before that the card remains a useful page link. Other feed hosts need a later pin round. No version is bumped in this PR.

Checks: `ov test test/metrics-stacked-chart-keyboard-and-tap.test.js test/ov-metrics-chrome.test.js test/ai-feed-highlight.test.js test/ai-feed-highlight-expand.test.js`.
