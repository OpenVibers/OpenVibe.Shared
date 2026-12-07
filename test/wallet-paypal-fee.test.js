'use strict';
// The wallet's quote is what Billing charges: a card's fee by default; with PayPal, PayPal's own fee with the total
// rounded up to 5 cents (the owner, 12-07: the fan pays PayPal's real fee, in numbers that read cleanly). The quote
// follows the "Pay with" choice, so a fan never sees the card fee and pays PayPal's.
const assert = require('assert');
const { processingFee } = require('../ov-wallet');

const offer = { processing_fee: { pct: 2.9, cents: 30 }, paypal_fee: { pct: 3.49, cents: 49, total_rounded_up_to_cents: 5 } };
// the same numbers as Billing's fair-fees test: $1, $5, $10, $20
assert.deepStrictEqual([100, 500, 1000, 2000].map((c) => processingFee(c, offer, 'paypal')), [55, 70, 85, 120], 'PayPal');
assert.deepStrictEqual([100, 500, 1000, 2000].map((c) => processingFee(c, offer, 'stripe')), [33, 45, 59, 88], 'a card');
assert.strictEqual(processingFee(500, { processing_fee: offer.processing_fee }, 'paypal'), 45, 'no PayPal rule named: the card fee');
assert.strictEqual(processingFee(0, offer, 'paypal'), 0);
assert.strictEqual(processingFee(500, null, 'paypal'), 0);
assert.strictEqual(processingFee(500, { processing_fee: { pct: 0, cents: 0 } }, 'stripe'), 0, 'no fee set');
console.log('wallet-paypal-fee: ok');
