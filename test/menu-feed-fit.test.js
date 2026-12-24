'use strict';
/**
 * 4.413.0, seen at 390 px on openvibe.live after 4.412.0:
 *   - the menu's first door rolls through site names; "Community" clipped to "Communi" in a 104 px door. A name that does
 *     not fit takes a smaller word, then the word without its glyph (search.js fitDoor), each time the name changes;
 *   - the feed drew "Today" twice: cards dated a little ahead of the reader's clock landed on tomorrow, labelled Today,
 *     and the next card drew a second Today. A future time counts as now for the day lines (ov-home.js mark);
 *   - a line card's views at the end of its meta lost their number ("👁 2" cut): the meta words sit in one box that
 *     ellipsizes, so the views are never the part cut.
 *
 *   node test/menu-feed-fit.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const search = fs.readFileSync(path.join(__dirname, '..', 'search.js'), 'utf8');
const searchCss = fs.readFileSync(path.join(__dirname, '..', 'search.css'), 'utf8');
const home = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const homeCss = fs.readFileSync(path.join(__dirname, '..', 'ov-home.css'), 'utf8');

// The door fits its name: measured when the name changes (each beat of the roll, its end, the menu opening).
const fit = search.slice(search.indexOf('    function fitDoor(b) {'), search.indexOf('    function rollStop() {'));
assert.match(fit, /if \(!t \|\| !t\.clientWidth\) return;/, 'not measured before the door has a size');
assert.match(fit, /b\.classList\.add\('is-tight'\);\n\s+if \(t\.scrollWidth <= t\.clientWidth \+ 1\) return;\n\s+b\.classList\.add\('is-tighter'\);/);
assert.match(search, /t\.textContent = st\.label;\n.*\n\s+fitDoor\(b\);/, 'each beat of the roll');
assert.match(search, /b\.classList\.remove\('is-rolling'\);\n\s+fitDoor\(b\);/, 'back to its own name');
assert.match(search, /requestAnimationFrame\(\(\) => fitDoor\(tabsEl && tabsEl\.querySelector\('\.ovs-tab\[data-tab="here"\]'\)\)\)/, 'the menu opening');
assert.match(searchCss, /\.ovs-starttabs \.ovs-tab\.is-tight > span:not\(\.ovs-tab-ic\) \{ font-size: \.86em; letter-spacing: -\.01em; \}/);
assert.match(searchCss, /\.ovs-starttabs \.ovs-tab\.is-tighter \.ovs-tab-ic \{ display: none; \}/);

// One day line per day: a time ahead of this clock counts as now.
assert.match(home, /const t = Math\.min\(Date\.parse\(String\(\(x && x\.at\) \|\| ''\)\), Date\.now\(\)\);\n\s+if \(!Number\.isFinite\(t\)\) return;/);
{
    // The rule itself: tomorrow-ish and today give the same day start, so one line.
    const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    const now = new Date(2026, 11, 18, 12).getTime();
    const ahead = Math.min(now + 20 * 3600 * 1000, now);
    assert.strictEqual(dayStart(ahead), dayStart(now - 60 * 1000));
}

// The views stay whole: the words are one box that gives way; since 4.438.0 it wraps rather than cutting with "…" (the
// owner: "avoid '...' truncation"). Ask 44 (12-19): the time sits in that box after the site, as every card says it
// (the order itself is checked in real Chrome by feed-card-header-chrome); the views stay outside it, at the end.
assert.match(home, /const words = h\('span', 'ovfd-act-mt'\);\n(?:\s+\/\/.*\n)*\s+const sameWord = [^\n]+\n\s+joinMeta\(words, \[brand, cardTime\(c, 'ovfd-act-when'\), sameWord \? '' : what\]\);\n\s+meta\.append\(words\);\n(?:\s+\/\/.*\n)*\s+const seenBy = /);
assert.match(homeCss, /\.ovfd-act-txt small \.ovfd-act-mt\{min-width:0;flex:1 1 auto;overflow-wrap:anywhere;line-height:1\.35\}/);
assert.match(homeCss, /\.ovfd-act-txt small \.ovfd-act-when\{flex:none;white-space:nowrap;/);
assert.match(homeCss, /\.ovfd-act-txt small \.ovfd-act-views\{flex:none;/, 'the views never shrink');

// A glimpse's chip bar and examples are hidden for real (4.414.0: display:flex beat [hidden], an empty 16 px strip over the cards).
assert.match(homeCss, /\n\.ovfd-chips\[hidden\],\.ovfd-examples\[hidden\]\{display:none\}\n/);
console.log('menu and feed fit: the door fits its name, one Today, the views stay whole');
