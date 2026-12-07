'use strict';
// A crawler that renders a page gets the bar without its extras (4.369.0): half of Googlebot's visits went to the bar's scripts and live
// data, a quarter to pages (2026-12-06). navbar.js, footer.js and theme-loader.js run on their own, so each carries the same test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const files = { 'navbar.js': read('navbar.js'), 'footer.js': read('footer.js'), 'theme-loader.js': read('theme-loader.js') };
const found = Object.entries(files).map(([name, text]) => [name, [...text.matchAll(/return (\/bot\\b[^\n]*?\/i)\.test\(ua\) && !(\/cubot\/i)\.test\(ua\)/g)].map((m) => m[1])]);
for (const [name, list] of found) assert.equal(list.length, 1, `${name} says once who is a crawler`);
assert.equal(new Set(found.map(([, list]) => list[0])).size, 1, 'and all three say the same');

const source = found[0][1][0];
const rx = new RegExp(source.slice(1, -2), 'i');
const crawler = (ua) => rx.test(ua) && !/cubot/i.test(ua);
for (const ua of [
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36',
    'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
    'Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)',
]) assert.ok(crawler(ua), `a crawler: ${ua}`);
for (const ua of [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36',
    '',
]) assert.ok(!crawler(ua), `a person (or our own browser tests): ${ua}`);

// The extras cost a crawler no request; the one call that draws the links between our sites is still made.
assert.match(files['navbar.js'], /const siblingV = \(name\) => \(CRAWLER && \/\\\.js\$\/\.test\(name\) \? 'data:text\/javascript,' :/);
const frame = files['navbar.js'].slice(files['navbar.js'].indexOf('function refresh() {'), files['navbar.js'].indexOf("'https://openvibe.network/api/frame?host='"));
assert.ok(frame.length > 0 && !frame.includes('CRAWLER'), 'api/frame is asked for crawlers too: its links are how a site is found');
assert.equal((files['footer.js'].match(/if \(CRAWLER\) return;/g) || []).length, 2, 'no live numbers for a crawler');
assert.match(files['footer.js'], /function loadShipped\(\) \{\n\s+if \(typeof document === 'undefined' \|\| CRAWLER\) return;/);
// 4.370.0: no speculation rules either. Google read their patterns (/*.pdf, /*logout*) as addresses.
assert.match(files['navbar.js'], /if \(!CRAWLER && _config\.speculate !== false/);
assert.match(read('soft.js'), /frugal\(\) \|\| root\.__ovCrawler\) return dropRules\(\);/);
console.log('crawler-light: crawlers get the page and its links without the bar\'s extras; people and CUBOT phones get everything');
