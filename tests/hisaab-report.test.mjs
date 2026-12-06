import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerTranslations, t } from '../lib/i18n.js';
import {
  buildHisaabModel,
  renderHisaabPrintHtml,
  renderHisaabPrintFragment,
  drawHisaabPngToCanvas,
  paginateHisaabRows,
  HISAAB_MAX_ROWS_PER_PAGE,
  HISAAB_WIDTH,
  HISAAB_HEIGHT
} from '../lib/hisaab-report.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'i18n');
for (const lang of ['en', 'hi', 'hinglish']) {
  registerTranslations(lang, JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf8')));
}
const tr = (lang) => (key, vars) => t(lang, key, vars);

const sampleCol = {
  id: 'col_diwali',
  title: 'Diwali Pooja',
  deadline: '25 Oct',
  amountMode: 'perPerson',
  amountPerPersonPaise: 50100,
  people: [
    { id: 'p1', name: 'Priya Sharma', status: 'paid', method: 'cash', paidAt: '2026-10-20T10:00:00Z', note: 'Flat 402' },
    { id: 'p2', name: 'Amit Kumar', status: 'paid', method: 'online', paidAt: '2026-10-21T12:00:00Z', amountPaise: 110000, customAmount: true },
    { id: 'p3', name: 'Sunita Rao', status: 'pending', note: '2kg laddoo' }
  ]
};

test('hisaab-report: buildHisaabModel computes Cash vs Online split, variable amounts, and itemized rows', () => {
  const m = buildHisaabModel(sampleCol, { organizerName: 'Rahul Sharma', vpa: 'rahul@okaxis', tr: tr('en') });
  assert.equal(m.title, 'Diwali Pooja');
  assert.equal(m.organizerName, 'Rahul Sharma');
  assert.equal(m.deadline, '25 Oct');
  assert.equal(m.cashPaise, 50100);
  assert.equal(m.cashCount, 1);
  assert.equal(m.onlinePaise, 110000);
  assert.equal(m.onlineCount, 1);
  assert.equal(m.collectedPaise, 160100);
  assert.equal(m.pendingPaise, 50100);
  assert.equal(m.paidRows.length, 2);
  assert.equal(m.pendingRows.length, 1);
  assert.equal(m.paidRows[0].note, 'Flat 402');
  assert.equal(m.pendingRows[0].note, '2kg laddoo');
  assert.equal(m.paidRows[1].amountStr, '₹1,100');
  assert.equal(m.filename, 'chanda-hisaab-diwali-pooja.png');
});

test('hisaab-report: renderHisaabPrintHtml renders complete print-ready HTML table', () => {
  const m = buildHisaabModel(sampleCol, { organizerName: 'Rahul Sharma', vpa: 'rahul@okaxis', tr: tr('en') });
  const html = renderHisaabPrintHtml(m);
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('Diwali Pooja'));
  assert.ok(html.includes('Rahul Sharma'));
  assert.ok(html.includes('Priya Sharma'));
  assert.ok(html.includes('Flat 402'));
  assert.ok(html.includes('Amit Kumar'));
  assert.ok(html.includes('Sunita Rao'));
  assert.ok(html.includes('2kg laddoo'));
  assert.ok(html.includes('₹1,100'));
  assert.ok(html.includes('@media print'));
});

test('hisaab-report: drawHisaabPngToCanvas draws 1080x1520 PNG on stub canvas', () => {
  const m = buildHisaabModel(sampleCol, { organizerName: 'Rahul Sharma', tr: tr('en') });
  const texts = [];
  const base = {
    fillText: (s) => texts.push(s),
    measureText: (s) => ({ width: String(s).length * 20 })
  };
  const ctx = new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvas = { getContext: () => ctx };
  drawHisaabPngToCanvas(canvas, m);
  assert.equal(canvas.width, HISAAB_WIDTH);
  assert.equal(canvas.height, HISAAB_HEIGHT);
  assert.ok(texts.includes('Diwali Pooja'));
  assert.ok(texts.some((s) => s.includes('Priya Sharma')));
  assert.ok(texts.some((s) => s.includes('Sunita Rao')));
  assert.ok(!texts.some((s) => String(s).includes('PREVIEW')));
});

test('hisaab-report: preview mode draws diagonal PREVIEW watermark and masks rows after the 3rd', () => {
  const manyCol = {
    id: 'col_many',
    title: 'Society Fund',
    amountMode: 'perPerson',
    amountPerPersonPaise: 50000,
    people: [
      { id: 'p1', name: 'Row One Paid', status: 'paid', method: 'cash', paidAt: '2026-10-20T10:00:00Z' },
      { id: 'p2', name: 'Row Two Paid', status: 'paid', method: 'online', paidAt: '2026-10-21T10:00:00Z' },
      { id: 'p3', name: 'Row Three Paid', status: 'paid', method: 'cash', paidAt: '2026-10-22T10:00:00Z' },
      { id: 'p4', name: 'Secret Four Paid', status: 'paid', method: 'cash', paidAt: '2026-10-23T10:00:00Z' },
      { id: 'p5', name: 'Secret Five Pending', status: 'pending' }
    ]
  };
  const m = buildHisaabModel(manyCol, { organizerName: 'Rahul', tr: tr('en') });

  const previewTexts = [];
  let fillRectCount = 0;
  const previewCtx = new Proxy(
    {
      fillText: (s) => previewTexts.push(String(s)),
      fillRect: () => { fillRectCount += 1; },
      measureText: (s) => ({ width: String(s).length * 20 })
    },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true }
  );
  drawHisaabPngToCanvas({ getContext: () => previewCtx }, m, { preview: true });

  assert.ok(previewTexts.some((s) => s.includes('PREVIEW')), 'Preview must draw PREVIEW watermark');
  assert.ok(previewTexts.some((s) => s.includes('Row One Paid')));
  assert.ok(previewTexts.some((s) => s.includes('Row Three Paid')));
  assert.ok(!previewTexts.some((s) => s.includes('Secret Four Paid')), '4th row name must be masked in preview');
  assert.ok(!previewTexts.some((s) => s.includes('Secret Five Pending')), '5th row name must be masked in preview');
  assert.ok(fillRectCount >= 2, 'Expected placeholder bars for masked rows');

  const proTexts = [];
  const proCtx = new Proxy(
    {
      fillText: (s) => proTexts.push(String(s)),
      measureText: (s) => ({ width: String(s).length * 20 })
    },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true }
  );
  drawHisaabPngToCanvas({ getContext: () => proCtx }, m, { preview: false });
  assert.ok(!proTexts.some((s) => s.includes('PREVIEW')), 'Pro render must not draw PREVIEW watermark');
  assert.ok(proTexts.some((s) => s.includes('Secret Four Paid')));
  assert.ok(proTexts.some((s) => s.includes('Secret Five Pending')));
});

test('hisaab-report: canvas grows dynamically for 35 rows with zero "+N more" truncation and paginates above 60 rows', () => {
  assert.equal(HISAAB_MAX_ROWS_PER_PAGE, 60);
  const makePeople = (n) =>
    Array.from({ length: n }, (_, i) => ({
      id: `p_${i + 1}`,
      name: `Member ${i + 1}`,
      status: i < Math.floor(n / 2) ? 'paid' : 'pending',
      method: 'cash',
      paidAt: '2026-10-20T10:00:00Z'
    }));

  // 35 rows -> 1 dynamic-height page, zero "+N more"
  const m35 = buildHisaabModel({ id: 'c35', title: 'ThirtyFive', amountMode: 'perPerson', amountPerPersonPaise: 50000, people: makePeople(35) }, { tr: tr('en') });
  const pages35 = paginateHisaabRows(m35);
  assert.equal(pages35.length, 1);
  const texts35 = [];
  const ctx35 = new Proxy({ fillText: (s) => texts35.push(String(s)), measureText: (s) => ({ width: String(s).length * 20 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvas35 = { getContext: () => ctx35 };
  drawHisaabPngToCanvas(canvas35, m35);
  assert.ok(canvas35.height > HISAAB_HEIGHT, `Expected canvas height > ${HISAAB_HEIGHT} for 35 rows, got ${canvas35.height}`);
  assert.ok(texts35.some((s) => s.includes('Member 35')), '35th row must be drawn');
  assert.ok(!texts35.some((s) => /\+\d+ more/.test(s)), 'No "+N more" truncation allowed');

  // 85 rows -> 2 pages (60 + 25), all 85 members included
  const m85 = buildHisaabModel({ id: 'c85', title: 'EightyFive', amountMode: 'perPerson', amountPerPersonPaise: 50000, people: makePeople(85) }, { tr: tr('en') });
  const pages85 = paginateHisaabRows(m85);
  assert.equal(pages85.length, 2);
  assert.equal(pages85[0].paidRows.length + pages85[0].pendingRows.length, 60);
  assert.equal(pages85[1].paidRows.length + pages85[1].pendingRows.length, 25);

  const textsP2 = [];
  const ctxP2 = new Proxy({ fillText: (s) => textsP2.push(String(s)), measureText: (s) => ({ width: String(s).length * 20 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvasP2 = { getContext: () => ctxP2 };
  drawHisaabPngToCanvas(canvasP2, m85, { page: pages85[1] });
  assert.ok(textsP2.some((s) => s.includes('Member 85')), '85th row must be drawn on page 2');
  assert.ok(textsP2.some((s) => s.includes('2 / 2')), 'Page 2 label must appear');

  // 130 rows -> 3 pages (60 + 60 + 10)
  const m130 = buildHisaabModel({ id: 'c130', title: 'OneThirty', amountMode: 'perPerson', amountPerPersonPaise: 50000, people: makePeople(130) }, { tr: tr('en') });
  assert.equal(paginateHisaabRows(m130).length, 3);
});

test('hisaab-report: renderHisaabPrintFragment returns same-page printable body fragment', () => {
  const m = buildHisaabModel(sampleCol, { organizerName: 'Rahul Sharma', vpa: 'rahul@okaxis', tr: tr('en') });
  const frag = renderHisaabPrintFragment(m);
  assert.ok(!frag.includes('<!DOCTYPE html>'));
  assert.ok(frag.includes('Diwali Pooja'));
  assert.ok(frag.includes('Priya Sharma'));
  assert.ok(frag.includes('Flat 402'));
  assert.ok(frag.includes('Sunita Rao'));
});

test('hisaab-report: R2.1 includes expenses rows, spent and balance in model, print HTML, and PNG canvas', () => {
  const colWithExp = {
    ...sampleCol,
    expenses: [
      { id: 'e1', title: 'Flowers', amountPaise: 30000, date: '2026-10-22', note: 'Market' },
      { id: 'e2', title: 'Prasad', amountPaise: 40000, date: '2026-10-23' }
    ]
  };
  const m = buildHisaabModel(colWithExp, { organizerName: 'Rahul Sharma', tr: tr('en') });
  assert.equal(m.spentPaise, 70000);
  assert.equal(m.balancePaise, 90100);
  assert.equal(m.spentStr, '₹700');
  assert.equal(m.balanceStr, '₹901');
  assert.equal(m.expenseRows.length, 2);
  assert.equal(m.expenseRows[0].title, 'Flowers');

  const frag = renderHisaabPrintFragment(m);
  assert.ok(frag.includes('Flowers'));
  assert.ok(frag.includes('₹700'));
  assert.ok(frag.includes('₹901'));

  const texts = [];
  const ctx = new Proxy({ fillText: (s) => texts.push(String(s)), measureText: (s) => ({ width: String(s).length * 20 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  drawHisaabPngToCanvas({ getContext: () => ctx }, m);
  assert.ok(texts.some((s) => s.includes('Flowers')));
  assert.ok(texts.some((s) => s.includes('₹700')));
  assert.ok(texts.some((s) => s.includes('₹901')));
});

test('hisaab-report R2.2: USD collection formats all totals, rows, expenses, and shareText in $ with zero ₹', () => {
  const usdCol = {
    id: 'col_usd',
    title: 'NYC Farewell',
    currency: 'USD',
    amountMode: 'perPerson',
    amountPerPersonPaise: 5000,
    people: [
      { id: 'p1', name: 'Alice', status: 'paid', method: 'online', paidAt: '2026-12-01T10:00:00Z' },
      { id: 'p2', name: 'Bob', status: 'pending' }
    ],
    expenses: [{ id: 'e1', title: 'Card', amountPaise: 1500 }]
  };
  const m = buildHisaabModel(usdCol, { organizerName: 'Sam', tr: tr('en') });
  assert.equal(m.currency, 'USD');
  assert.equal(m.collectedStr, '$50');
  assert.equal(m.spentStr, '$15');
  assert.equal(m.balanceStr, '$35');
  assert.ok(!m.shareText.includes('₹'));
  const frag = renderHisaabPrintFragment(m);
  assert.ok(frag.includes('$50') && frag.includes('$15') && frag.includes('$35'));
  assert.ok(!frag.includes('₹'));
});

test('hisaab-report R2.3: non-INR Hisaab print shows paymentDetails and never shows UPI', () => {
  const usdCol = {
    id: 'col_usd2',
    title: 'NYC Farewell',
    currency: 'USD',
    paymentDetails: 'Zelle: sam@example.com',
    amountMode: 'perPerson',
    amountPerPersonPaise: 5000,
    people: [{ id: 'p1', name: 'Alice', status: 'paid', method: 'online', paidAt: '2026-12-01T10:00:00Z' }]
  };
  const m = buildHisaabModel(usdCol, { organizerName: 'Sam', vpa: 'rahul@okaxis', tr: tr('en') });
  const frag = renderHisaabPrintFragment(m);
  assert.ok(frag.includes('Zelle: sam@example.com'));
  assert.ok(!frag.includes('UPI:'));
  assert.ok(!frag.includes('rahul@okaxis'));
});
