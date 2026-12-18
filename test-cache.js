'use strict';
/**
 * Optional test input diagnostics. These records are observations, not test-result evidence:
 * neither the runner nor this module has a read path that can replace a test execution.
 * OV_TEST_CACHE_DIR is the directory for diagnostic records; OV_TEST_CACHE=off disables them.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VERSION = 2;
const TRACER = path.join(__dirname, 'test-trace.js');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function create({ dir, cwd }) {
    const root = path.resolve(cwd);
    const destination = path.resolve(dir);
    fs.mkdirSync(destination, { recursive: true });
    return {
        /** Run the ordinary test under the observation hook, then record its real outcome. */
        traced(cfg, file) {
            const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-test-trace-'));
            const out = path.join(scratch, 'inputs.json');
            const hash = sha(path.resolve(cfg.dir, file) + '\0' + root).slice(0, 32);
            const target = path.join(destination, `${hash}.trace.json`);
            const close = () => { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* temporary only */ } };
            return {
                cfg: { ...cfg, nodeArgs: ['--require', TRACER, ...cfg.nodeArgs],
                    env: { ...cfg.env, OV_TEST_TRACE_OUT: out, OV_TEST_TRACE_ROOT: root } },
                close,
                record(result) {
                    let observations;
                    try { observations = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* killed or no trace */ }
                    // The directory may contain records from other runs. Always replace this
                    // test's record, even for failure/skip/missing trace; never retain a prior pass as current.
                    // Diagnostics contain paths but no contents, environment values, or test output.
                    const record = {
                        v: VERSION, diagnosticOnly: true, file, state: result.state, code: result.code,
                        ms: result.ms, at: new Date().toISOString(),
                        unobserved: observations?.dirty || (Array.isArray(observations?.files) ? null : 'trace missing'),
                        observations: Array.isArray(observations?.files) ? observations.files : [],
                    };
                    const suffix = path.basename(scratch);
                    const tmp = `${target}.${suffix}.tmp`;
                    try {
                        fs.writeFileSync(tmp, JSON.stringify(record));
                        fs.renameSync(tmp, target);
                    } finally {
                        try { fs.rmSync(tmp, { force: true }); } catch { /* temporary only */ }
                        close();
                    }
                },
            };
        },
    };
}

module.exports = { create, TRACER, VERSION };
