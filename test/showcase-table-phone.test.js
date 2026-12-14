'use strict';
// 4.345.0 (4.430.0: tables of three or more columns; a compare of two adds .sc-few and keeps its names level): a comparison table on a phone keeps each column's name whole. Five columns across 360 px broke the names inside
// words ("OP / EN / VIB / E.A / CT / OR" on Actor's home, found by the 11-28 phone sweep); under 560 px the names over
// the columns stand on their side and read upwards, on one line, and the cells take less padding.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
for (const f of ['showcase.js', 'showcase.css']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const rule = /@media \(max-width:560px\)\{\.sc-table:not\(\.sc-few\) thead th:not\(:first-child\)\{([^}]*)\}/.exec(src);
    assert.ok(rule, `${f}: the phone rule for the table's column names`);
    assert.ok(/writing-mode:vertical-rl/.test(rule[1]) && /transform:rotate\(180deg\)/.test(rule[1]) && /white-space:nowrap/.test(rule[1]), `${f}: on their side, upwards, whole: ${rule[1]}`);
}
console.log('showcase-table-phone: a comparison table\'s column names stay whole on a phone');
