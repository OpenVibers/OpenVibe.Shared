'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// A browser stand-in that deliberately ignores graceful TERM, with a real descendant.
if (process.argv[2] !== '--descendant') {
    const arg = process.argv.find((a) => a.startsWith('--user-data-dir='));
    const profile = arg.slice('--user-data-dir='.length);
    const descendant = spawn(process.execPath, [__filename, '--descendant'], { stdio: 'ignore' });
    fs.writeFileSync(path.join(profile, 'descendant'), String(descendant.pid));
}
process.on('SIGTERM', () => {});
setInterval(() => {}, 60_000);
