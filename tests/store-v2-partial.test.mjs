import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENT_SCHEMA_VERSION,
  createInitialState,
  migrate,
  addCollection,
  setPersonPaymentStatus,
  exportBackupJson,
  importBackupJson,
  exportCollectionsCsv
} from '../lib/store.js';
import { computeTally, getPersonPaidPaise, getPersonRemainingPaise } from '../lib/tally.js';
import { buildNudgeMessage, buildSummaryText } from '../lib/wa.js';
import { buildHisaabModel } from '../lib/hisaab-report.js';
import { buildReceiptModel } from '../lib/receipt-card.js';
import { buildShareCardModel } from '../lib/share-card.js';
import { buildDigestSnapshot } from '../lib/notify.js';
import { paymentStats } from '../lib/nudges.js';
import { registerTranslations, t } from '../lib/i18n.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'i18n');
for (const lang of ['en', 'hi', 'hinglish']) {
  registerTranslations(lang, JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf8')));
}
const tr = (lang) => (key, vars) => t(lang, key, vars);

function mem() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

test('store v2 migration: preserves legacy v1 status="paid" with paidPaise < amountPaise without rewriting history', () => {
  const legacyV1 = {
    schemaVersion: 1,
    settings: { lang: 'en', hasPickedLang: true },
    collections: [
      {
        id: 'col_v1',
        type: 'gift',
        title: 'Legacy Gift',
        amountMode: 'perPerson',
        amountPerPersonPaise: 50000,
        people: [
          {
            id: 'p1',
            name: 'Priya',
            status: 'paid',
            method: 'cash',
            paidAt: '2026-11-25T10:00:00.000Z',
            paidPaise: 20000
          },
          { id: 'p2', name: 'Amit', status: 'pending' }
        ]
      }
    ]
  };

  const migrated = migrate(legacyV1);
  assert.ok(CURRENT_SCHEMA_VERSION >= 2);
  assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
  // Must stay 'paid' — never rewrite legacy history
  assert.equal(migrated.collections[0].people[0].status, 'paid');
  assert.equal(migrated.collections[0].people[0].paidPaise, 20000);
  assert.equal(migrated.collections[0].people[1].status, 'pending');
});

test('part payments: receiving less than due marks status="partial", paying rest marks "paid"', () => {
  const st = mem();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_part',
      type: 'festival',
      title: 'Diwali Chanda',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000, // ₹500
      people: [
        { id: 'p1', name: 'Priya Sharma', phone: '919876543210', status: 'pending' },
        { id: 'p2', name: 'Amit Kumar', phone: '919876543211', status: 'pending' }
      ]
    },
    st
  );

  // Pay ₹200 of ₹500 -> partial
  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_part',
      personId: 'p1',
      status: 'paid',
      method: 'cash',
      amountPaise: 20000,
      paidAt: '2026-12-06T08:00:00.000Z'
    },
    st
  );

  let col = state.collections[0];
  let priya = col.people[0];
  assert.equal(priya.status, 'partial');
  assert.equal(priya.paidPaise, 20000);
  assert.equal(getPersonPaidPaise(col, priya, 0), 20000);
  assert.equal(getPersonRemainingPaise(col, priya, 0), 30000);

  let tally = computeTally(col);
  assert.equal(tally.collectedPaise, 20000);
  assert.equal(tally.pendingPaise, 80000); // ₹300 left from Priya + ₹500 from Amit
  assert.equal(tally.paidCount, 0);
  assert.equal(tally.pendingCount, 2);
  assert.equal(tally.partialCount, 1);
  assert.deepEqual(tally.pendingPeople.map((p) => p.id), ['p1', 'p2']);

  // Check backup round-trip preserves partial
  const backup = exportBackupJson(state);
  const restored = importBackupJson(backup, st);
  assert.equal(restored.collections[0].people[0].status, 'partial');
  assert.equal(restored.collections[0].people[0].paidPaise, 20000);

  // Check WA nudge asks for ₹300 (amount LEFT), not ₹500
  const msg = buildNudgeMessage({ collection: col, person: priya, personIndex: 0, lang: 'en', vpa: 'rahul@okaxis' });
  assert.ok(msg.includes('₹300'), `Expected ₹300 left in WA nudge, got: ${msg}`);
  assert.ok(!msg.includes('₹500'), `Should not ask for full ₹500 when ₹300 left: ${msg}`);

  // Check WA summary, Hisaab model, Receipt, Share Card, Digest, CSV, Nudges
  const sum = buildSummaryText({ collection: col, lang: 'en' });
  assert.ok(sum.includes('Priya Sharma'));
  const hisaab = buildHisaabModel(col, { organizerName: 'Rahul', tr: tr('en') });
  assert.equal(hisaab.cashPaise, 20000);
  assert.equal(hisaab.collectedPaise, 20000);
  assert.equal(hisaab.pendingPaise, 80000);
  assert.equal(hisaab.pendingRows.length, 2);
  assert.equal(hisaab.pendingRows[0].isPartial, true);
  assert.equal(hisaab.pendingRows[0].remainingStr, '₹300');

  const receipt = buildReceiptModel(col, priya, 0, { organizerName: 'Rahul', tr: tr('en') });
  assert.equal(receipt.amountStr, '₹200');

  const shareCard = buildShareCardModel(col, { tr: tr('en'), includeNames: true });
  assert.equal(shareCard.paidCount, 0);
  assert.equal(shareCard.pendingCount, 2);
  assert.deepEqual(shareCard.pendingNames, ['Priya Sharma', 'Amit Kumar']);

  const digest = buildDigestSnapshot(state, 'en');
  assert.equal(digest.totalPending, 2);

  const stats = paymentStats(state);
  assert.equal(stats.payments, 1);

  const csv = exportCollectionsCsv([col]);
  assert.ok(csv.includes('"Priya Sharma","919876543210","INR","500","200","partial","cash"'));

  // Pay remaining ₹300 (total ₹500) -> becomes 'paid'
  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_part',
      personId: 'p1',
      status: 'paid',
      method: 'online',
      amountPaise: 50000,
      paidAt: '2026-12-06T09:00:00.000Z'
    },
    st
  );
  col = state.collections[0];
  priya = col.people[0];
  assert.equal(priya.status, 'paid');
  assert.equal(getPersonPaidPaise(col, priya, 0), 50000);
  assert.equal(getPersonRemainingPaise(col, priya, 0), 0);
  tally = computeTally(col);
  assert.equal(tally.paidCount, 1);
  assert.equal(tally.pendingCount, 1);
  assert.equal(tally.collectedPaise, 50000);
});

test('store: defaultCountryCode migrates safely and never modifies already-saved phone numbers', () => {
  const raw = {
    schemaVersion: 1,
    settings: { defaultCountryCode: '+1', countryCodeConfirmed: true },
    collections: [
      {
        id: 'c1',
        title: 'Saved',
        amountPerPersonPaise: 50000,
        people: [{ id: 'p1', name: 'Priya', phone: '919876543210', rawPhone: '9876543210', status: 'pending' }]
      }
    ]
  };
  const migrated = migrate(raw);
  assert.equal(migrated.settings.defaultCountryCode, '1');
  assert.equal(migrated.settings.countryCodeConfirmed, true);
  assert.equal(migrated.collections[0].people[0].phone, '919876543210');
  assert.equal(migrated.collections[0].people[0].rawPhone, '9876543210');
});

test('store: S3 setPersonPaymentStatus with amountPaise 0 leaves person pending', () => {
  const st = mem();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_zero',
      type: 'gift',
      title: 'Zero Test',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000,
      people: [{ id: 'p1', name: 'Ramesh', status: 'pending' }]
    },
    st
  );

  state = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_zero',
      personId: 'p1',
      status: 'paid',
      method: 'cash',
      amountPaise: 0
    },
    st
  );

  const p1 = state.collections[0].people[0];
  assert.equal(p1.status, 'pending');
  assert.equal(p1.paidPaise, undefined);
  assert.equal(p1.method, undefined);
  assert.equal(p1.paidAt, undefined);
  assert.equal(computeTally(state.collections[0]).collectedPaise, 0);
});
