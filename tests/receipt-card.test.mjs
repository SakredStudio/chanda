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
  assert.ok(!texts.some((s) => String(s).includes('PREVIEW')));
});

test('receipt-card: preview mode draws diagonal PREVIEW watermark and Pro does not', () => {
  const m = buildReceiptModel(col, col.people[0], 0, { organizerName: 'Rahul Sharma', tr: tr('en') });
  const previewTexts = [];
  const previewCtx = new Proxy(
    {
      fillText: (s) => previewTexts.push(String(s)),
      measureText: (s) => ({ width: String(s).length * 20 })
    },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true }
  );
  drawReceiptCardToCanvas({ getContext: () => previewCtx }, m, { preview: true });
  assert.ok(previewTexts.some((s) => s.includes('PREVIEW')), 'Preview receipt must draw PREVIEW watermark');
  assert.ok(previewTexts.some((s) => s.includes('Priya Sharma')));
});

test('receipt-card: S6 part payment receipt shows partialNote only for partial status across all 3 languages', () => {
  const paidModel = buildReceiptModel(col, col.people[0], 0, { organizerName: 'Rahul', tr: tr('en') });
  assert.equal(paidModel.partialNote, '');
  assert.equal(paidModel.isPartial, false);

  const partialCol = {
    ...col,
    people: [
      { id: 'p2', name: 'Verma ji', status: 'partial', method: 'cash', paidPaise: 30000, paidAt: '2026-12-06T10:00:00Z' }
    ]
  };
  const enModel = buildReceiptModel(partialCol, partialCol.people[0], 0, { organizerName: 'Rahul', tr: tr('en') });
  assert.equal(enModel.isPartial, true);
  assert.equal(enModel.amountStr, '₹300');
  assert.equal(enModel.partialNote, 'Part payment · ₹201 left');
  assert.ok(enModel.shareText.includes('Part payment · ₹201 left'));

  const hiModel = buildReceiptModel(partialCol, partialCol.people[0], 0, { organizerName: 'Rahul', tr: tr('hi') });
  assert.equal(hiModel.partialNote, 'आंशिक भुगतान · ₹201 बाकी');

  const hinglishModel = buildReceiptModel(partialCol, partialCol.people[0], 0, { organizerName: 'Rahul', tr: tr('hinglish') });
  assert.equal(hinglishModel.partialNote, 'Part payment · ₹201 baaki');

  const texts = [];
  const ctx = new Proxy(
    { fillText: (s) => texts.push(String(s)), measureText: (s) => ({ width: String(s).length * 20 }) },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true }
  );
  drawReceiptCardToCanvas({ getContext: () => ctx }, enModel);
  assert.ok(texts.includes('Part payment · ₹201 left'));
});

test('receipt-card R2.2: CAD/USD receipt formats amount and remaining balance in collection currency with zero ₹', () => {
  const usdCol = {
    id: 'col_usd',
    title: 'Austin BBQ',
    currency: 'USD',
    amountMode: 'perPerson',
    amountPerPersonPaise: 4000,
    people: [{ id: 'p1', name: 'Lee', status: 'partial', method: 'online', paidPaise: 1500, paidAt: '2026-12-01T10:00:00Z' }]
  };
  const m = buildReceiptModel(usdCol, usdCol.people[0], 0, { organizerName: 'Sam', tr: tr('en') });
  assert.equal(m.amountStr, '$15');
  assert.equal(m.partialNote, 'Part payment · $25 left');
  assert.ok(!m.shareText.includes('₹'));
});
