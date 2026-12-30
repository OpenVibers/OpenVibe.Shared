'use strict';

const { run } = require('./frame-first-paint-chrome.test');

run({ motionOff: true }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
