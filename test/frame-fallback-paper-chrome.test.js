'use strict';

const { run } = require('./frame-first-paint-chrome.test');

run({ fallbackTheme: 'paper' }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
