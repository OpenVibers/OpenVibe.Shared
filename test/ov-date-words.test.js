'use strict';
// INPUTS_DATE (2027-01-02): what a person types into a date, time, datetime-local or month field is read by one pure
// function, OVDateWords.parse (ov-date.js): English words, the month and day names and "today / tomorrow" Intl has for the
// person's language, numbers in the order that language writes them, and the value back as the input's own ISO string.
const assert = require('node:assert/strict');
const { parse, words } = require('../ov-date.js');

const now = new Date(2027, 0, 2, 10, 15);   // a Saturday, 10:15
const read = (text, kind = 'date', locale = 'en-US', more = {}) => parse(text, Object.assign({ kind, now, locale }, more));
const cases = [
    // [typed, kind, locale, value]
    ['today', 'date', 'en-US', '2027-01-02'],
    ['tomorrow', 'date', 'en-US', '2027-01-03'],
    ['tmrw', 'date', 'en-US', '2027-01-03'],
    ['yesterday', 'date', 'en-US', '2027-01-01'],
    ['fri', 'date', 'en-US', '2027-01-08'],
    ['  Friday ', 'date', 'en-US', '2027-01-08'],
    ['sat', 'date', 'en-US', '2027-01-09'],                 // today's day name is the next one, not today
    ['next fri', 'date', 'en-US', '2027-01-08'],
    ['in 2 weeks', 'date', 'en-US', '2027-01-16'],
    ['in 3 days', 'date', 'en-US', '2027-01-05'],
    ['+10d', 'date', 'en-US', '2027-01-12'],
    ['2 days ago', 'date', 'en-US', '2026-12-31'],
    ['next month', 'date', 'en-US', '2027-02-02'],
    ['15', 'date', 'en-US', '2027-01-15'],                  // the next 15th
    ['1', 'date', 'en-US', '2027-02-01'],
    ['31.12.', 'date', 'en-US', '2027-12-31'],              // dots are day first, everywhere
    ['31.12.2028', 'date', 'en-US', '2028-12-31'],
    ['12/31', 'date', 'en-US', '2027-12-31'],               // as the language orders it
    ['31/12', 'date', 'en-GB', '2027-12-31'],
    ['12/31', 'date', 'en-GB', ''],
    ['2027-03-04', 'date', 'en-GB', '2027-03-04'],
    ['8 jan 2028', 'date', 'en-US', '2028-01-08'],
    ['december 25th', 'date', 'en-US', '2027-12-25'],
    ['31.02.', 'date', 'en-US', ''],                        // no such day
    ['banana', 'date', 'en-US', ''],
    ['8pm', 'date', 'en-US', ''],                           // a time is not a date
    ['', 'date', 'en-US', ''],
    // times
    ['8pm', 'time', 'en-US', '20:00'],
    ['8:30 p.m.', 'time', 'en-US', '20:30'],
    ['8.30pm', 'time', 'en-US', '20:30'],
    ['12am', 'time', 'en-US', '00:00'],
    ['20:30', 'time', 'en-GB', '20:30'],
    ['8h30', 'time', 'fr', '08:30'],
    ['noon', 'time', 'en-US', '12:00'],
    ['midnight', 'time', 'en-US', '00:00'],
    ['8', 'time', 'en-US', '08:00'],                        // a time field takes bare numbers
    ['830', 'time', 'en-US', '08:30'],
    ['2030', 'time', 'en-US', '20:30'],
    ['25:00', 'time', 'en-US', ''],
    ['fri', 'time', 'en-US', ''],
    // date and time
    ['fri 8pm', 'datetime-local', 'en-US', '2027-01-08T20:00'],
    ['tomorrow 9:30', 'datetime-local', 'en-US', '2027-01-03T09:30'],
    ['in 3 hours', 'datetime-local', 'en-US', '2027-01-02T13:15'],
    ['now', 'datetime-local', 'en-US', '2027-01-02T10:15'],
    ['25 dec', 'datetime-local', 'en-US', '2027-12-25T12:00'],   // a day alone keeps noon
    ['21:00', 'datetime-local', 'en-US', '2027-01-02T21:00'],    // a time alone is today
    // months
    ['jan 2028', 'month', 'en-US', '2028-01'],
    ['march', 'month', 'en-US', '2027-03'],
    ['next month', 'month', 'en-US', '2027-02'],
    ['3/2027', 'month', 'en-US', '2027-03'],
    ['2027-11', 'month', 'en-US', '2027-11'],
    // other languages: Intl's names and relative words, and English still
    ['morgen', 'date', 'de', '2027-01-03'],
    ['übermorgen', 'date', 'de', '2027-01-04'],
    ['3. März', 'date', 'de', '2027-03-03'],
    ['Fr 20:00', 'datetime-local', 'de', '2027-01-08T20:00'],
    ['freitag', 'date', 'de', '2027-01-08'],
    ['tomorrow', 'date', 'de', '2027-01-03'],
    ['demain', 'date', 'fr', '2027-01-03'],
    ['après-demain', 'date', 'fr', '2027-01-04'],
    ['aujourd’hui', 'date', 'fr', '2027-01-02'],
    ['vendredi', 'date', 'fr', '2027-01-08'],
    ['12 janvier', 'date', 'fr', '2027-01-12'],
    ['pasado mañana', 'date', 'es', '2027-01-04'],
    ['8 p. m.', 'time', 'es', '20:00'],
    ['jutro', 'date', 'pl', '2027-01-03'],
    ['12 stycznia', 'date', 'pl', '2027-01-12'],            // the form a date writes, not only the month's own name
    ['freitag', 'date', 'en-US', ''],                       // a German word is not English
];
const wrong = cases.filter(([t, k, l, want]) => read(t, k, l) !== want).map(([t, k, l, want]) => `${l} ${k} "${t}": ${JSON.stringify(read(t, k, l))}, not ${JSON.stringify(want)}`);
assert.deepEqual(wrong, [], 'each typed phrase reads as its value');

// A date without a year never falls before the field's least date: it is next year's.
assert.equal(read('1.1.', 'date', 'de', { after: '2027-01-02' }), '2028-01-01');
assert.equal(read('1.1.', 'date', 'de'), '2027-01-01');
assert.equal(read('jan', 'month', 'en-US', { after: '2027-02' }), '2028-01');
// A datetime given only a day keeps the time it had.
assert.equal(read('fri', 'datetime-local', 'en-US', { time: '18:45' }), '2027-01-08T18:45');
// "tomorrow" is read from the moment given, across a month's and a year's end.
assert.equal(parse('tomorrow', { now: new Date(2027, 11, 31, 23, 0), locale: 'en' }), '2028-01-01');
assert.equal(parse('next month', { now: new Date(2027, 0, 31), locale: 'en' }), '2027-02-28', 'the last day of a shorter month');

// The week and the clock as the language has them.
assert.equal(words('en-US').first, 0, 'Sunday first in the United States');
assert.equal(words('de').first, 1, 'Monday first in Germany');
assert.deepEqual([words('en-US').h12, words('en-GB').h12, words('de').h12], [true, false, false]);
assert.deepEqual([words('en-US').order, words('de').order, words('ja').order], ['mdy', 'dmy', 'ymd']);
assert.equal(words('not a language !').lang, 'en', 'a broken lang attribute reads as English');

console.log(`ov-date-words: ${cases.length + 6} typed phrases in 6 languages read as the value an input holds`);
