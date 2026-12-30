'use strict';
require('./helpers/shared-icon-alignment').run(1280, 'emotes').catch((error) => { console.error(error); process.exitCode = 1; });
