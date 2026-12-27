'use strict';

// openvibe-shared/devblog in Node: the browser kit (devblog.js, served as-is, so it never require()s) with titles made by
// hand loaded first. title-hand.js registers OVTitleHand, which devblog.js reads when it draws a post that names a scene.
require('./title-hand');

module.exports = require('./devblog');
