'use strict';
// openvibe-shared/footer on a server: footer.js with what a browser already has beside it, the product drawings (ov-icons.js) and the text
// of footer.css, so ssr() prints the whole footer. footer.js itself stays a browser file that reads no other.
const fs = require('fs');
const path = require('path');
const footer = require('./footer.js');

footer.forServer({ icons: require('./ov-icons'), css: fs.readFileSync(path.join(__dirname, 'footer.css'), 'utf8') });
module.exports = footer;
