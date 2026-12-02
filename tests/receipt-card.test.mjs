import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerTranslations, t } from '../lib/i18n.js';
import { buildReceiptModel, drawReceiptCardToCanvas, RECEIPT_SIZE } from '../lib/receipt-card.js';
import { APP_LINK } from '../lib/wa.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'i18n');
for (const lang of ['en', 'hi', 'hinglish']) {
  registerTranslations(lang, JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf8')));
}
const tr = (lang) => (key, vars) => t(lang, key, vars);

const col = {
  id: 'col_diwali',
  title: 'Diwali Pooja',
  amountMode: 'perPerson',
  amountPerPersonPaise: 50100,
  people: [
    { id: 'p1', name: 'Priya Sharma', status: 'paid', method: 'online', paidAt: '2026-10-22T10:00:00Z' }
  ]
};

test('receipt-card: buildReceiptModel builds localized receipt with amount, method, receipt # and Play link', () => {
  const m = buildReceiptModel(col, col.people[0], 13, { organizerName: 'Rahul Sharma', tr: tr('en') });
  assert.equal(m.width, RECEIPT_SIZE);
  assert.equal(m.height, RECEIPT_SIZE);
  assert.equal(m.amountStr, '₹501');
  assert.equal(m.personName, 'Priya Sharma');
  assert.equal(m.receiptNumber, 14);
  assert.equal(m.receiptLabel, 'Receipt #14');
  assert.equal(m.methodLabel, 'Online');
  assert.ok(m.shareText.includes('Payment Received'));
  assert.ok(m.shareText.includes('₹501'));
  assert.ok(m.shareText.includes('Priya Sharma'));
  assert.ok(m.shareText.includes('Receipt #14'));
  assert.ok(m.shareText.endsWith(APP_LINK));
});

test('receipt-card: drawReceiptCardToCanvas draws 1080x1080 receipt on stub canvas', () => {
  const m = buildReceiptModel(col, col.people[0], 0, { organizerName: 'Rahul Sharma', tr: tr('hi') });
  const texts = [];
  const base = {
    fillText: (s) => texts.push(s),
    measureText: (s) => ({ width: String(s).length * 20 })
  };
  const ctx = new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvas = { getContext: () => ctx };
  drawReceiptCardToCanvas(canvas, m);
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1080);
  assert.ok(texts.includes('₹501'));
  assert.ok(texts.includes('Diwali Pooja'));
  assert.ok(texts.some((s) => s.includes('Priya Sharma')));
});
