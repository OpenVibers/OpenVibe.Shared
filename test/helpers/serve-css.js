'use strict';
// Serves a package-root stylesheet to a test's local server, so scripts that link their own look (ov-picker.css,
// navbar.css, ...) get it under the same path as production. 12-16: no Shared script creates a <style> element.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
module.exports = function serveCss(req, res) {
    const name = String(req && req.url || '').split('?')[0].replace(/^\/shared\//, '/').replace(/^\//, '');
    if (!/^[a-z0-9-]+\.css$/.test(name)) return false;
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) return false;
    res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
    res.end(fs.readFileSync(file));
    return true;
};
