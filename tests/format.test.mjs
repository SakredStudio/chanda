import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inr,
  money,
  currencySymbol,
  normalizeCurrency,
  SUPPORTED_CURRENCIES,
  rupeesToPaise,
  paiseToRupees,
  parseMarkPaidRupees,
  avatarColor,
  avatarInitial,
  typeEmoji,
  AVATAR_PALETTE
} from '../lib/format.js';

test('format.inr: formats Indian currency with lakhi/crore grouping (₹1,00,000 and ₹1,00,000.00)', () => {
  // 1,00,000 rupees = 10,000,000 paise
  assert.equal(inr(10000000), '₹1,00,000');
  assert.equal(inr(10000000, { decimals: true }), '₹1,00,000.00');
  assert.equal(inr(10000050), '₹1,00,000.50');
  assert.equal(inr(50000), '₹500');
  assert.equal(inr(50100), '₹501');
  assert.equal(inr(1400000), '₹14,000');
  assert.equal(inr(0), '₹0');
  assert.equal(inr(0, { decimals: true }), '₹0.00');
});

test('format: rupeesToPaise and paiseToRupees round-trip accurately', () => {
  assert.equal(rupeesToPaise(501), 50100);
  assert.equal(rupeesToPaise('1,00,000'), 10000000);
  assert.equal(rupeesToPaise('500.50'), 50050);
  assert.equal(paiseToRupees(1400000), 14000);
});

test('format: avatarColor and avatarInitial', () => {
  const color = avatarColor('Priya Sharma');
  assert.ok(AVATAR_PALETTE.includes(color));
  assert.equal(avatarColor('Priya Sharma'), color); // deterministic
  assert.equal(avatarInitial('priya Sharma'), 'P');
  assert.equal(avatarInitial('अमित कुमार'), 'अ');
  assert.equal(typeEmoji('festival'), '🪔');
  assert.equal(typeEmoji('gift'), '🎁');
});

test('format: S3 parseMarkPaidRupees rejects zero, empty, negative, and invalid input', () => {
  assert.deepEqual(parseMarkPaidRupees('500'), { ok: true, paise: 50000 });
  assert.deepEqual(parseMarkPaidRupees('250.5'), { ok: true, paise: 25050 });
  assert.deepEqual(parseMarkPaidRupees('0'), { ok: false, paise: 0 });
  assert.deepEqual(parseMarkPaidRupees('0.00'), { ok: false, paise: 0 });
  assert.deepEqual(parseMarkPaidRupees(''), { ok: false, paise: 0 });
  assert.deepEqual(parseMarkPaidRupees('   '), { ok: false, paise: 0 });
  assert.deepEqual(parseMarkPaidRupees('-10'), { ok: false, paise: 0 });
  assert.deepEqual(parseMarkPaidRupees('abc'), { ok: false, paise: 0 });
});

test('format: R2.2 money() formats all 10 supported currencies from integer minor units and inr() wraps INR', () => {
  assert.deepEqual(SUPPORTED_CURRENCIES, ['INR', 'USD', 'CAD', 'GBP', 'AED', 'AUD', 'SGD', 'PKR', 'BDT', 'NPR']);
  assert.equal(normalizeCurrency('cad'), 'CAD');
  assert.equal(normalizeCurrency('UNKNOWN'), 'INR');
  assert.equal(currencySymbol('INR'), '₹');
  assert.equal(currencySymbol('USD'), '$');
  assert.equal(currencySymbol('GBP'), '£');

  assert.equal(money(50100, 'INR'), inr(50100));
  assert.equal(money(2500, 'USD'), '$25');
  assert.equal(money(2550, 'USD'), '$25.50');
  assert.equal(money(-1000, 'USD'), '-$10');
  assert.ok(money(5000, 'CAD').includes('50') && !money(5000, 'CAD').includes('₹'));
  assert.ok(money(5000, 'GBP').includes('50') && money(5000, 'GBP').includes('£'));
  for (const code of SUPPORTED_CURRENCIES) {
    const out = money(12300, code);
    assert.ok(out.includes('123'), `Expected 123 in ${code} output: ${out}`);
    if (code !== 'INR') assert.ok(!out.includes('₹'), `${code} must never use ₹`);
  }
});
