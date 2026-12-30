'use strict';
// openvibe-shared/footer on a server: ssr() prints every link of the footer, 3 KB on the wire; the look (footer.css) and the product drawings
// (ov-icons.js) come from the browser's cache. CSS is the stylesheet's text, for a page that must carry it itself.
const fs = require('fs');
const path = require('path');
const footer = require('./footer.js');

footer.forServer({ css: fs.readFileSync(path.join(__dirname, 'footer.css'), 'utf8') });
module.exports = footer;
