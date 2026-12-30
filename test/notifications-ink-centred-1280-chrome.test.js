'use strict';
require('./helpers/shared-icon-alignment').run(1280, 'notifications').catch((error) => { console.error(error); process.exitCode = 1; });
