import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerTranslations, t } from '../lib/i18n.js';
import { buildShareCardModel, drawShareCardToCanvas, LINK_SHORT } from '../lib/share-card.js';
import { wrapText, shareOrDownloadBlob, shareOrDownloadBlobs } from '../lib/canvas-share.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'i18n');
for (const lang of ['en', 'hi', 'hinglish']) registerTranslations(lang, JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf8')));
const tr = (lang) => (key, vars) => t(lang, key, vars);

const people = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, phone: '', status: i < 12 ? 'paid' : 'pending' }));
const col = { id: 'col_1', title: 'Diwali chanda', type: 'festival', amountMode: 'perPerson', amountPerPersonPaise: 50100, people };

test('share card: counts only by default (no names, no amounts)', () => {
  const m = buildShareCardModel(col, { tr: tr('en') });
  assert.equal(m.headline, '12 of 20 paid');
  assert.equal(m.pendingLine, '8 still pending');
  assert.equal(m.includeNames, false);
  assert.deepEqual(m.paidNames, []);
  assert.deepEqual(m.pendingNames, []);
  assert.equal(m.footer, `Made with Chanda Collector · ${LINK_SHORT}`);
  assert.equal(LINK_SHORT, 'chanda.sakredstudio.ca');
  const all = JSON.stringify(m);
  assert.ok(!all.includes('Person'), 'no member names in the default model');
  assert.ok(!/₹|501/.test(all), 'no amounts in the model');
  assert.equal(m.shareText, 'Diwali chanda: 12 of 20 paid\nhttps://play.google.com/store/apps/details?id=com.sakredstudio.chanda');
  assert.equal(m.filename, 'chanda-diwali-chanda.png');
  assert.ok(Math.abs(m.progress - 0.6) < 1e-9);
});

test('share card: includes deadline when set and scales down wide Hindi/Hinglish headline', () => {
  const withDeadline = { ...col, deadline: '25 October' };
  const m = buildShareCardModel(withDeadline, { tr: tr('hi') });
  assert.equal(m.deadline, '25 October');
  const calls = [];
  const fonts = [];
  let curFont = '';
  const base = {
    fillText: (s, x, y, maxW) => calls.push({ s, maxW, font: curFont }),
    measureText: (s) => ({ width: String(s).length * 70 }) // wide enough to force scaling down
  };
  const ctx = new Proxy(base, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { if (k === 'font') { curFont = v; fonts.push(v); } return true; }
  });
  const canvas = { getContext: () => ctx };
  drawShareCardToCanvas(canvas, m);
  assert.ok(calls.some((c) => c.s === '📅 25 October'));
  const headlineCall = calls.find((c) => c.s === m.headline);
  assert.ok(headlineCall, 'headline drawn');
  assert.equal(headlineCall.maxW, 920);
  const pxMatch = headlineCall.font.match(/(\d+)px/);
  assert.ok(pxMatch && Number(pxMatch[1]) < 104, `expected headline font scaled below 104px, got ${headlineCall.font}`);
});

test('share card: names only when the organiser opts in', () => {
  const m = buildShareCardModel(col, { tr: tr('en'), includeNames: true });
  assert.equal(m.paidNames.length, 12);
  assert.equal(m.pendingNames.length, 8);
  assert.equal(m.pendingNames[0], 'Person 12');
  assert.equal(m.paidLabel, 'Paid:');
});

test('share card: Hindi / Hinglish headlines and all-paid line', () => {
  assert.equal(buildShareCardModel(col, { tr: tr('hi') }).headline, '20 में से 12 ने दिया');
  assert.equal(buildShareCardModel(col, { tr: tr('hinglish') }).headline, '20 mein se 12 ne diya');
  const done = { ...col, people: people.map((p) => ({ ...p, status: 'paid' })) };
  assert.equal(buildShareCardModel(done, { tr: tr('en') }).pendingLine, 'Everyone has paid');
  assert.equal(buildShareCardModel({ ...col, title: 'दिवाली' }, { tr: tr('hi') }).filename, 'chanda-progress.png');
});

test('share card: draws on a stub canvas, footer drawn', () => {
  const texts = [];
  const base = { fillText: (s) => texts.push(s), measureText: (s) => ({ width: String(s).length * 20 }) };
  const ctx = new Proxy(base, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: () => true
  });
  const canvas = { getContext: () => ctx };
  drawShareCardToCanvas(canvas, buildShareCardModel(col, { tr: tr('en'), includeNames: true }));
  assert.equal(canvas.width, 1080);
  assert.ok(texts.includes('12 of 20 paid'));
  assert.ok(texts.some((s) => s.startsWith('Made with Chanda Collector')));
  assert.ok(texts.some((s) => s.startsWith('Paid: Person 0')));
});

test('wrapText: wraps by width and ends with an ellipsis when cut', () => {
  const measure = (s) => s.length;
  assert.deepEqual(wrapText('aa bb cc', 5, measure, 3), ['aa bb', 'cc']);
  const cut = wrapText('one two three four five six', 7, measure, 2);
  assert.equal(cut.length, 2);
  assert.ok(cut[1].endsWith('…'));
});

test('shareOrDownloadBlob: Web Share with a file first, download fallback, cancel respected', async () => {
  const blob = { size: 10 };
  class FakeFile {
    constructor(parts, name, o) {
      this.name = name;
      this.type = o.type;
    }
  }
  let shared = null;
  const opts = { blob, filename: 'a.png', title: 't', text: 'x', FileCtor: FakeFile, download: () => true };
  const r1 = await shareOrDownloadBlob({ ...opts, nav: { share: async (d) => { shared = d; }, canShare: () => true } });
  assert.equal(r1.method, 'web-share');
  assert.equal(shared.files[0].name, 'a.png');
  const r2 = await shareOrDownloadBlob({ ...opts, nav: { share: async () => {}, canShare: () => false } });
  assert.equal(r2.method, 'download');
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  const r3 = await shareOrDownloadBlob({ ...opts, nav: { share: async () => { throw abort; } } });
  assert.equal(r3.method, 'cancelled');
  const r4 = await shareOrDownloadBlob({ ...opts, nav: null, FileCtor: null });
  assert.equal(r4.method, 'download');
});

test('shareOrDownloadBlobs: shares multiple page PNGs together via Web Share and falls back to downloading each', async () => {
  class FakeFile {
    constructor(parts, name, o) {
      this.name = name;
      this.type = o.type;
    }
  }
  const items = [
    { blob: { size: 10 }, filename: 'hisaab-p1.png' },
    { blob: { size: 20 }, filename: 'hisaab-p2.png' }
  ];
  let shared = null;
  const r1 = await shareOrDownloadBlobs({
    items,
    title: 'Hisaab',
    text: 'Summary',
    FileCtor: FakeFile,
    nav: { share: async (d) => { shared = d; }, canShare: () => true },
    download: () => true
  });
  assert.equal(r1.method, 'web-share');
  assert.deepEqual(shared.files.map((f) => f.name), ['hisaab-p1.png', 'hisaab-p2.png']);

  const downloaded = [];
  const r2 = await shareOrDownloadBlobs({
    items,
    title: 'Hisaab',
    text: 'Summary',
    FileCtor: null,
    nav: null,
    download: (_b, name) => { downloaded.push(name); return true; }
  });
  assert.equal(r2.method, 'download');
  assert.deepEqual(downloaded, ['hisaab-p1.png', 'hisaab-p2.png']);
});
