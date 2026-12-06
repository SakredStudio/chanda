import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parsePhone, guessCountryCodeFromLocale } from '../lib/phone.js';

test('phone.normalize: normalizes 10 Indian formats to 91XXXXXXXXXX', () => {
  const expected = '919876543210';
  const indianFormats = [
    '9876543210',               // 1. plain 10 digits
    '98765 43210',              // 2. space in middle
    '98765-43210',              // 3. dash in middle
    '09876543210',              // 4. leading trunk 0
    '098765 43210',             // 5. leading 0 + space
    '+919876543210',            // 6. +91 no space
    '+91 98765 43210',          // 7. +91 with spaces
    '+91-98765-43210',          // 8. +91 with dashes
    '919876543210',             // 9. 91 prefix 12 digits
    '0091 9876543210',          // 10. 0091 international prefix
    '(+91) 098765-43210',       // 11. parens + trunk 0
    '98765.43210'               // 12. dot separator
  ];

  for (const input of indianFormats) {
    assert.equal(normalize(input), expected, `Failed for Indian format: "${input}"`);
  }
});

test('phone.normalize: preserves non-Indian foreign numbers with country code as typed', () => {
  // Foreign format 1: US/Canada (+1)
  assert.equal(normalize('+1 (416) 555-0199'), '14165550199');
  // Foreign format 2: UK (+44)
  assert.equal(normalize('+44 7700 900077'), '447700900077');
  // Foreign format 3: UAE (00971)
  assert.equal(normalize('00971-50-123-4567'), '971501234567');
});

test('phone.parsePhone: keeps rawPhone alongside normalized phone', () => {
  const res = parsePhone('+91 98765 43210');
  assert.equal(res.phone, '919876543210');
  assert.equal(res.rawPhone, '+91 98765 43210');
});

test('phone.normalize: applies non-91 defaultCc to bare local numbers without touching explicit international prefixes', () => {
  assert.equal(normalize('416-555-0199', '1'), '14165550199');
  assert.equal(normalize('14165550199', '1'), '14165550199');
  assert.equal(normalize('07700 900077', '44'), '447700900077');
  assert.equal(normalize('050 123 4567', '971'), '971501234567');
  assert.equal(normalize('+91 98765 43210', '1'), '919876543210');
  assert.equal(normalize('0044 7700 900077', '1'), '447700900077');
  assert.equal(parsePhone('4165550199', '1').phone, '14165550199');
});

test('phone.guessCountryCodeFromLocale: maps region tags cleanly and falls back to 91', () => {
  assert.equal(guessCountryCodeFromLocale('en-CA'), '1');
  assert.equal(guessCountryCodeFromLocale('en-US'), '1');
  assert.equal(guessCountryCodeFromLocale('en-GB'), '44');
  assert.equal(guessCountryCodeFromLocale('en-AU'), '61');
  assert.equal(guessCountryCodeFromLocale('en-SG'), '65');
  assert.equal(guessCountryCodeFromLocale('ar-AE'), '971');
  assert.equal(guessCountryCodeFromLocale('en-IN'), '91');
  assert.equal(guessCountryCodeFromLocale('hi-IN'), '91');
  assert.equal(guessCountryCodeFromLocale(''), '91');
});

test('phone.normalize: S7 keeps 11+ digit international numbers typed without + under non-91 default', () => {
  assert.equal(normalize('919811122334', '1'), '919811122334');
  assert.equal(normalize('447911123456', '1'), '447911123456');
  assert.equal(normalize('4165550192', '1'), '14165550192');
  assert.equal(normalize('07911123456', '44'), '447911123456');
  assert.equal(normalize('0412345678', '61'), '61412345678');
});
