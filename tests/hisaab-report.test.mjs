import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerTranslations, t } from '../lib/i18n.js';
import {
  buildHisaabModel,
  renderHisaabPrintHtml,
  drawHisaabPngToCanvas,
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
    { id: 'p1', name: 'Priya Sharma', status: 'paid', method: 'cash', paidAt: '2026-10-20T10:00:00Z' },
    { id: 'p2', name: 'Amit Kumar', status: 'paid', method: 'online', paidAt: '2026-10-21T12:00:00Z', amountPaise: 110000, customAmount: true },
    { id: 'p3', name: 'Sunita Rao', status: 'pending' }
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
  assert.ok(html.includes('Amit Kumar'));
  assert.ok(html.includes('Sunita Rao'));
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
});
