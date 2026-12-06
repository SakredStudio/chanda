import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePeopleList } from '../lib/paste-list.js';

test('paste-list: parses 15+ realistic lines including Hindi Devanagari, numbering, bullets, phones, amounts, emojis, blanks, duplicates', () => {
  const input = [
    '1. Priya Sharma 9876543210',
    '2) Amit Kumar - 500',
    '- Sunita Rao (1000)',
    '• Vikram Singh ✅ 98765 43211',
    '5. Neha Gupta +91-98111-22334 (₹501)',
    '',
    '   ',
    'प्रिया शर्मा - 501',
    '१. राजेश वर्मा 9810011223 (1100)',
    'राहुल जी ✅',
    'Flat 402 Sharma ji - ₹250',
    'Anita (+1 416-555-0199) - 500',
    '9876543299 Rohan Mehta',
    '🎉 Deepak Patel ✔️ ₹750',
    'Priya Sharma 9999900000',
    'Suresh Nair 9876543210',
    '15. मीरा देवी +91 98123 45678 - 1001'
  ].join('\n');

  const rows = parsePeopleList(input);
  assert.equal(rows.length, 15);

  // 1. leading numbering + phone
  assert.equal(rows[0].name, 'Priya Sharma');
  assert.equal(rows[0].phone, '919876543210');
  assert.equal(rows[0].amountPaise, undefined);
  assert.equal(rows[0].duplicate, false);

  // 2. paren numbering + dash amount
  assert.equal(rows[1].name, 'Amit Kumar');
  assert.equal(rows[1].amountPaise, 50000);

  // 3. dash bullet + bracket amount
  assert.equal(rows[2].name, 'Sunita Rao');
  assert.equal(rows[2].amountPaise, 100000);

  // 4. bullet + tick emoji stripped + spaced phone
  assert.equal(rows[3].name, 'Vikram Singh');
  assert.equal(rows[3].phone, '919876543211');

  // 5. +91 phone + ₹ bracket amount
  assert.equal(rows[4].name, 'Neha Gupta');
  assert.equal(rows[4].phone, '919811122334');
  assert.equal(rows[4].amountPaise, 50100);

  // 6. Hindi Devanagari + dash amount
  assert.equal(rows[5].name, 'प्रिया शर्मा');
  assert.equal(rows[5].amountPaise, 50100);

  // 7. Devanagari numeral + Hindi + phone + bracket amount
  assert.equal(rows[6].name, 'राजेश वर्मा');
  assert.equal(rows[6].phone, '919810011223');
  assert.equal(rows[6].amountPaise, 110000);

  // 8. Hindi + tick stripped
  assert.equal(rows[7].name, 'राहुल जी');
  assert.equal(rows[7].phone, '');

  // 9. Flat + name + rupee dash amount
  assert.equal(rows[8].name, 'Flat 402 Sharma ji');
  assert.equal(rows[8].amountPaise, 25000);

  // 10. International phone in parens not confused with amount
  assert.equal(rows[9].name, 'Anita');
  assert.equal(rows[9].phone, '14165550199');
  assert.equal(rows[9].amountPaise, 50000);

  // 11. Phone BEFORE name
  assert.equal(rows[10].name, 'Rohan Mehta');
  assert.equal(rows[10].phone, '919876543299');

  // 12. Emoji-heavy line
  assert.equal(rows[11].name, 'Deepak Patel');
  assert.equal(rows[11].amountPaise, 75000);

  // 13. Duplicate name flagged
  assert.equal(rows[12].name, 'Priya Sharma');
  assert.equal(rows[12].duplicate, true);

  // 14. Duplicate phone flagged
  assert.equal(rows[13].name, 'Suresh Nair');
  assert.equal(rows[13].duplicate, true);

  // 15. Hindi + phone + dash amount
  assert.equal(rows[14].name, 'मीरा देवी');
  assert.equal(rows[14].phone, '919812345678');
  assert.equal(rows[14].amountPaise, 100100);
});

test('paste-list: parses international +1 phone alongside bracket amount', () => {
  const rows = parsePeopleList('1. Karan Gill +1 416-555-0199 (50)');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Karan Gill');
  assert.equal(rows[0].phone, '14165550199');
  assert.equal(rows[0].amountPaise, 5000);
});

test('paste-list: applies provided defaultCc to bare local numbers', () => {
  const rows = parsePeopleList('1. Karan Gill 4165550199 (50)', '1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Karan Gill');
  assert.equal(rows[0].phone, '14165550199');
  assert.equal(rows[0].amountPaise, 5000);
});

test('paste-list: B2 parses Indian and Western commas and /- suffix without polluting names', () => {
  const input = [
    'Rahul 9811122334 ₹1,500',
    'Priya (1,500)',
    'Amit - 1,00,000',
    'Sunita Rs. 2,500/-',
    'Ramesh 500/-',
    'Meera - 12,500.50'
  ].join('\n');

  const rows = parsePeopleList(input);
  assert.equal(rows.length, 6);

  assert.equal(rows[0].name, 'Rahul');
  assert.equal(rows[0].phone, '919811122334');
  assert.equal(rows[0].amountPaise, 150000);

  assert.equal(rows[1].name, 'Priya');
  assert.equal(rows[1].amountPaise, 150000);

  assert.equal(rows[2].name, 'Amit');
  assert.equal(rows[2].amountPaise, 10000000);

  assert.equal(rows[3].name, 'Sunita');
  assert.equal(rows[3].amountPaise, 250000);

  assert.equal(rows[4].name, 'Ramesh');
  assert.equal(rows[4].amountPaise, 50000);

  assert.equal(rows[5].name, 'Meera');
  assert.equal(rows[5].amountPaise, 1250050);

  for (const r of rows) {
    assert.ok(!/[,/\d]/.test(r.name), `Unexpected leftover digits or punctuation in name: "${r.name}"`);
  }
});

test('paste-list: S5 handles phone-first lines (5+ digits) and strips WhatsApp export prefixes while keeping 1-3 digit numbering', () => {
  const input = [
    '98111-22334 Ramesh',
    '9811122334 - Suresh - 500',
    '999) Boundary Member 9811122335',
    '[06/12, 9:14 pm] Amit: 1. Priya Sharma 9876543210 ₹500',
    '06/12/2026, 9:14 pm - Amit: Vikram 9811122336'
  ].join('\n');

  const rows = parsePeopleList(input);
  assert.equal(rows.length, 5);

  assert.equal(rows[0].name, 'Ramesh');
  assert.equal(rows[0].phone, '919811122334');

  assert.equal(rows[1].name, 'Suresh');
  assert.equal(rows[1].phone, '919811122334');
  assert.equal(rows[1].amountPaise, 50000);

  assert.equal(rows[2].name, 'Boundary Member');
  assert.equal(rows[2].phone, '919811122335');

  assert.equal(rows[3].name, 'Priya Sharma');
  assert.equal(rows[3].phone, '919876543210');
  assert.equal(rows[3].amountPaise, 50000);

  assert.equal(rows[4].name, 'Vikram');
  assert.equal(rows[4].phone, '919811122336');
});

test('paste-list: Round 2 handles comma-separated fields and WhatsApp sender fallback when message is number-only', () => {
  const input = [
    'Anita, 9811122335, 1,000',
    'Ravi, 500',
    'Deepa, 9811122336',
    '[06/12, 9:14 pm] Amit: 500',
    '[06/12, 9:14 pm] Neha Sharma: 1,500',
    '06/12/2026, 9:14 pm - Suresh: ₹750',
    '[06/12, 9:14 pm] Amit: 1. Priya Sharma 9876543210 ₹500'
  ].join('\n');

  const rows = parsePeopleList(input);
  assert.equal(rows.length, 7);

  assert.equal(rows[0].name, 'Anita');
  assert.equal(rows[0].phone, '919811122335');
  assert.equal(rows[0].amountPaise, 100000);

  assert.equal(rows[1].name, 'Ravi');
  assert.equal(rows[1].phone, '');
  assert.equal(rows[1].amountPaise, 50000);

  assert.equal(rows[2].name, 'Deepa');
  assert.equal(rows[2].phone, '919811122336');
  assert.equal(rows[2].amountPaise, undefined);

  assert.equal(rows[3].name, 'Amit');
  assert.equal(rows[3].amountPaise, 50000);

  assert.equal(rows[4].name, 'Neha Sharma');
  assert.equal(rows[4].amountPaise, 150000);

  assert.equal(rows[5].name, 'Suresh');
  assert.equal(rows[5].amountPaise, 75000);

  // When WA message already contains a name, use message name instead of sender
  assert.equal(rows[6].name, 'Priya Sharma');
  assert.equal(rows[6].phone, '919876543210');
  assert.equal(rows[6].amountPaise, 50000);
});
