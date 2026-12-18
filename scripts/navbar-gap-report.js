'use strict';
const fs = require('fs');
const path = require('path');
const file = process.env.NAVBAR_GAP_MEASUREMENTS || path.join(process.cwd(), '.navbar-gap-measurements');
try {
    const text = fs.readFileSync(file, 'utf8').trim();
    if (text) console.log(text);
} catch (e) {
    if (e.code !== 'ENOENT') throw e;
}
