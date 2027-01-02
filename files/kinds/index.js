'use strict';
// The kinds of file, one module each. A new kind is a file here and one line below: { kind, sniff(p), read(p, ctx) }.
// sniff gives 0..1 from what the bytes say (the name only helps); the highest one that reads the file wins.
module.exports = [
    require('./pdf'),
    require('./image'),
    require('./video'),
    require('./audio'),
    require('./font'),
    require('./model3d'),
    require('./table'),
    require('./archive'),
    require('./notebook'),
    require('./geo'),
    require('./tree'),
    require('./subtitles'),
    require('./calendar'),
    require('./diff'),
    require('./markdown'),
    require('./log'),
    require('./code'),
    require('./text'),
    require('./binary'),
];
