'use strict';

// The Node-only entry supplies a source-offset parser. The shared browser asset
// stays a standalone script and can also be used with Trusted Types enforced.
const { Parser } = require('htmlparser2');
const createTerms = require('./ov-terms');

module.exports = createTerms((handlers) => new Parser(handlers, { decodeEntities: false }), null);
