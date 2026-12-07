import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SUPPORTED_LANGS,
  registerTranslations,
  t
} from '../lib/i18n.js';
import {
  createInitialState,
  loadState,
  addCollection,
  setPersonPaymentStatus,
  undoLastAction,
  exportBackupJson,
  importBackupJson
} from '../lib/store.js';
import { computeTally } from '../lib/tally.js';
import { inr, rupeesToPaise } from '../lib/format.js';
import { parsePhone } from '../lib/phone.js';
import { link as waLink, buildNudgeMessage, APP_LINK } from '../lib/wa.js';
import { build as buildUpi, renderQrSvg } from '../lib/upi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(__dirname, '..');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

test('acceptance: every t(lang, key) referenced in app.js exists in all 3 language files', () => {
  const tables = {};
  for (const lang of SUPPORTED_LANGS) {
    tables[lang] = JSON.parse(
      fs.readFileSync(path.join(appDir, 'i18n', `${lang}.json`), 'utf8')
    );
    registerTranslations(lang, tables[lang]);
  }

  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const literalKeyMatches = [...appJs.matchAll(/\bt\(\s*\w+\s*,\s*'([a-zA-Z0-9_]+)'/g)];
  assert.ok(literalKeyMatches.length >= 25, 'Expected to find static t() calls in app.js');

  for (const m of literalKeyMatches) {
    const key = m[1];
    for (const lang of SUPPORTED_LANGS) {
      assert.doesNotThrow(
        () => t(lang, key),
        `Key "${key}" used in app.js is missing in ${lang}.json`
      );
    }
  }

  // Also check dynamic type_* and preset_* keys
  for (const tp of ['gift', 'festival', 'trip', 'condolence', 'party', 'other']) {
    for (const lang of SUPPORTED_LANGS) {
      assert.ok(t(lang, `type_${tp}`).length > 0);
      assert.ok(t(lang, `type_${tp}_sub`).length > 0);
      assert.ok(t(lang, `preset_${tp}`).length > 0);
    }
  }
});

test('acceptance: create ₹501 × 12-person Diwali collection, mark 3 paid, undo one, reload -> state is exact', () => {
  const storage = createMockStorage();
  let state = createInitialState();

  const people = Array.from({ length: 12 }, (_, idx) => {
    const { phone, rawPhone } = parsePhone(`+91 98765 432${String(10 + idx).padStart(2, '0')}`);
    return {
      id: `p_${idx + 1}`,
      name: `Member ${idx + 1}`,
      phone,
      rawPhone,
      status: 'pending'
    };
  });

  state = addCollection(
    state,
    {
      id: 'col_diwali_501',
      type: 'festival',
      title: 'Diwali Pooja',
      amountMode: 'perPerson',
      amountPerPersonPaise: rupeesToPaise(501), // 50100 paise
      people
    },
    storage
  );

  // Mark 3 paid with explicit timestamps
  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_diwali_501',
      personId: 'p_1',
      status: 'paid',
      method: 'cash',
      paidAt: '2026-10-22T18:01:00.000Z'
    },
    storage
  );
  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_diwali_501',
      personId: 'p_2',
      status: 'paid',
      method: 'online',
      paidAt: '2026-10-22T18:02:00.000Z'
    },
    storage
  );
  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_diwali_501',
      personId: 'p_3',
      status: 'paid',
      method: 'cash',
      paidAt: '2026-10-22T18:03:00.000Z'
    },
    storage
  );

  // Undo the 3rd mark-paid
  const undoneState = undoLastAction(storage);
  assert.ok(undoneState);

  // Simulate page reload from localStorage
  const reloadedState = loadState(storage);
  assert.deepEqual(reloadedState, undoneState);

  const col = reloadedState.collections[0];
  const tally = computeTally(col);
  assert.equal(tally.totalCount, 12);
  assert.equal(tally.paidCount, 2);
  assert.equal(tally.pendingCount, 10);
  assert.equal(tally.collectedPaise, 100200); // ₹1,002
  assert.equal(tally.totalPaise, 601200); // ₹6,012
  assert.equal(inr(tally.collectedPaise), '₹1,002');
  assert.equal(inr(tally.totalPaise), '₹6,012');
  assert.equal(col.people[0].paidAt, '2026-10-22T18:01:00.000Z');
  assert.equal(col.people[1].paidAt, '2026-10-22T18:02:00.000Z');
  assert.equal(col.people[2].status, 'pending');
  assert.equal(col.people[2].paidAt, undefined);

  // Verify Hindi nudge message & wa.me link for pending person 3
  const hiMsg = buildNudgeMessage({
    collection: col,
    person: col.people[2],
    personIndex: 2,
    lang: 'hi',
    vpa: 'rahul@okaxis'
  });
  const waHref = waLink(col.people[2].phone, hiMsg);
  assert.ok(waHref.startsWith('https://wa.me/919876543212?text='));
  const decoded = decodeURIComponent(waHref.split('?text=')[1]);
  assert.ok(decoded.includes('₹501'));
  assert.ok(decoded.includes('बाकी'));
  assert.ok(decoded.endsWith(`— sent with Chanda · ${APP_LINK}`));

  // Verify UPI QR URI & SVG
  const upiUri = buildUpi({
    vpa: 'rahul@okaxis',
    payeeName: 'Rahul Sharma',
    amountPaise: 50100,
    collectionName: col.title
  });
  assert.equal(
    upiUri,
    'upi://pay?pa=rahul@okaxis&pn=Rahul%20Sharma&am=501&cu=INR&tn=Diwali%20Pooja'
  );
  const qrSvg = renderQrSvg(upiUri);
  assert.ok(qrSvg.startsWith('<svg'));

  // Backup export -> wipe -> import restores everything
  const backup = exportBackupJson(reloadedState);
  storage.clear();
  assert.equal(loadState(storage).collections.length, 0);
  const imported = importBackupJson(backup, storage);
  assert.deepEqual(imported, reloadedState);
});

test('acceptance: PWA manifest and sw.js cache list reference existing relative files (sub-path ready)', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(appDir, 'manifest.webmanifest'), 'utf8')
  );
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('./'), `Icon src must be relative: ${icon.src}`);
    const iconDiskPath = path.join(appDir, icon.src.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(iconDiskPath), `Missing icon file on disk: ${icon.src}`);
  }

  const swCode = fs.readFileSync(path.join(appDir, 'sw.js'), 'utf8');
  const assetMatches = [...swCode.matchAll(/'(\.\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(assetMatches.length >= 25, 'Expected sw.js to pre-cache all shell assets');

  for (const relPath of assetMatches) {
    if (relPath === './') continue;
    const diskPath = path.join(appDir, relPath.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `sw.js asset missing on disk: ${relPath}`);
  }
});

test('acceptance: language toggle is only on Home and Settings; Detail has More sheet and 3 top actions', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const sliceBetween = (start, end) => {
    const i = appJs.indexOf(start);
    const j = appJs.indexOf(end, i + start.length);
    assert.ok(i !== -1 && j !== -1, `Missing section ${start} .. ${end}`);
    return appJs.slice(i, j);
  };

  const homeSrc = sliceBetween('function renderHomeScreen()', 'function renderWizardDots(');
  const createSrc = sliceBetween('function renderCreateScreen()', 'function renderMarkPaidSheet(');
  const detailSrc = sliceBetween('function renderDetailScreen(', 'function renderQrPosterSheet(');
  const shareSrc = sliceBetween('function renderShareScreen(', 'function renderSettingsScreen(');
  const settingsSrc = sliceBetween('function renderSettingsScreen()', 'export function renderApp(');

  assert.ok(homeSrc.includes('renderLanguageToggle()'), 'Home must keep language toggle');
  assert.ok(settingsSrc.includes('renderLanguageToggle()'), 'Settings must keep language toggle');
  assert.ok(!createSrc.includes('renderLanguageToggle()'), 'Create must not have language toggle');
  assert.ok(!detailSrc.includes('renderLanguageToggle()'), 'Detail must not have language toggle');
  assert.ok(!shareSrc.includes('renderLanguageToggle()'), 'Share must not have language toggle');

  assert.ok(detailSrc.includes('open-more-sheet'), 'Detail must have More button');
  assert.ok(detailSrc.includes('detail-actions-bar'), 'Detail must have 3-action strip above list');
  const afterList = detailSrc.slice(detailSrc.indexOf('id="detail-person-list"'));
  assert.ok(!afterList.includes('reuse-group'), 'Detail must not stack reuse-group below list');
  assert.ok(!afterList.includes('export-collection-csv'), 'Detail must not stack CSV below list');
});

test('acceptance: Hisaab print uses same-page window.print with no .html download fallback', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  assert.ok(!appJs.includes('text/html'), 'app.js must not fall back to downloading an .html file');
  assert.ok(!appJs.includes("window.open('', '_blank')"), 'app.js must not open a new blank window for print');
  assert.ok(appJs.includes('hisaab-print-root'), 'app.js must render into same-page print container');
});

test('acceptance: S3 mark-paid sheet rejects 0/empty amounts using parseMarkPaidRupees and markPaidError', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  assert.ok(appJs.includes('parseMarkPaidRupees('), 'confirm-mark-paid must validate via parseMarkPaidRupees');
  assert.ok(appJs.includes('markPaidError'), 'Mark-paid sheet must surface an inline validation error');
});

test('acceptance: S8 undo toast stacks full-width name above compact actions at 360px', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  assert.ok(appJs.includes('undo-toast-stacked'), 'renderUndoToast must stack name above actions when receipt action is shown');
  assert.ok(appJs.includes('undo-toast-msg'), 'renderUndoToast must wrap message in .undo-toast-msg');
  assert.ok(appJs.includes('receiptShortBtn'), 'renderUndoToast must use short receipt button label');
  assert.ok(html.includes('.undo-toast-stacked'), 'index.html must style .undo-toast-stacked');
});

test('acceptance: R2.3 gates UPI QR and UPI ID strictly to INR collections', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  assert.ok(appJs.includes('drawPaymentPosterToCanvas'), 'app.js must support text-only payment poster for non-INR collections');
  assert.ok(appJs.includes("normalizeCurrency(col.currency) === 'INR'"), 'app.js must explicitly gate UPI/QR to INR collections');
});

test('acceptance: R3 Detail uses compact emerald card and two-line tabular person rows with Cash/Online tags', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  const detailStart = appJs.indexOf('function renderDetailScreen(');
  const detailEnd = appJs.indexOf('function renderQrPosterSheet(', detailStart);
  const detailSrc = appJs.slice(detailStart, detailEnd);
  const listStart = appJs.indexOf('function renderDetailPersonListHtml(');
  const listEnd = appJs.indexOf('function renderMoreSheet(', listStart);
  const listSrc = appJs.slice(listStart, listEnd);

  assert.ok(detailSrc.includes('detail-summary-card'), 'Detail screen must use .detail-summary-card');
  assert.ok(!detailSrc.includes('progress-ring'), 'Detail screen must replace the 200px progress-ring');
  assert.ok(detailSrc.includes('data-testid="kharcha-strip"'), 'Detail screen must keep kharcha-strip');
  assert.ok(listSrc.includes('person-row-line1') && listSrc.includes('person-row-line2'), 'Person rows must use two-line layout classes');
  assert.ok(listSrc.includes('method-tag'), 'Person rows must render Cash/Online .method-tag');
  assert.ok(html.includes('.detail-summary-card') && html.includes('tabular-nums'), 'index.html must style .detail-summary-card and tabular-nums');
});

test('acceptance: R3 Pro sheet displays live watermarked Hisaab and Receipt thumbnails above benefits', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const proStart = appJs.indexOf('function renderProModal(');
  const proEnd = appJs.indexOf('function renderFreeCount(', proStart);
  const proSrc = appJs.slice(proStart, proEnd);

  const stripIdx = proSrc.indexOf('pro-preview-strip');
  const hisaabIdx = proSrc.indexOf('pro-thumb-hisaab');
  const receiptIdx = proSrc.indexOf('pro-thumb-receipt');
  const ulIdx = proSrc.indexOf('<ul');

  assert.ok(stripIdx !== -1 && hisaabIdx !== -1 && receiptIdx !== -1, 'Pro sheet must render thumbnail strip and both canvases');
  assert.ok(stripIdx < ulIdx, 'Thumbnails must appear above the benefits list');
  assert.ok(appJs.includes('paintProModalThumbs'), 'app.js must paint live thumbnails into Pro sheet canvases');
});

test('acceptance: R3 desktop layout fills wide screens (>= 840px) with multi-column Home/Detail/Share', () => {
  const appJs = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');

  assert.ok(html.includes('@media (min-width: 840px)'), 'index.html must include desktop responsive breakpoint');
  assert.ok(html.includes('.detail-layout-grid') && html.includes('.share-layout-grid'), 'index.html must define desktop layout grid classes');
  assert.ok(appJs.includes('detail-layout-grid') && appJs.includes('detail-left-col') && appJs.includes('detail-right-col'), 'renderDetailScreen must split into left summary and right list columns on desktop');
  assert.ok(appJs.includes('share-layout-grid') && appJs.includes('share-left-col') && appJs.includes('share-right-col'), 'renderShareScreen must split into left preview/queue and right payment card columns on desktop');
});
