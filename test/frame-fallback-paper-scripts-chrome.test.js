'use strict';

const { run } = require('./frame-first-paint-chrome.test');

run({ fallbackTheme: 'paper', fallbackScripts: true }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
