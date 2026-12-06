import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_SCHEMA_VERSION,
  createInitialState,
  migrate,
  FREE_COLLECTION_LIMIT,
  FREE_COUNTS_ARCHIVED,
  getCountedCollectionsCount,
  canCreateCollection,
  setCollectionStatus,
  deleteCollection,
  addCollection,
  editCollection,
  setPersonPaymentStatus,
  addExpense,
  editExpense,
  removeExpense,
  exportBackupJson,
  importBackupJson,
  exportCollectionsCsv
} from '../lib/store.js';
import { computeKharchaSummary } from '../lib/kharcha.js';

function mem() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

test('store v3 migration: loads schema v2 saved data unchanged as INR with empty expenses', () => {
  const v2 = {
    schemaVersion: 2,
    settings: { lang: 'hi', hasPickedLang: true, isPro: true },
    collections: [
      {
        id: 'col_legacy',
        type: 'festival',
        title: 'Holi Party',
        amountMode: 'perPerson',
        amountPerPersonPaise: 50000,
        people: [
          { id: 'p1', name: 'Priya', status: 'paid', method: 'cash', paidAt: '2026-12-01T10:00:00Z' },
          { id: 'p2', name: 'Amit', status: 'partial', method: 'online', paidPaise: 20000, paidAt: '2026-12-01T11:00:00Z' }
        ]
      }
    ]
  };

  const migrated = migrate(v2);
  assert.ok(CURRENT_SCHEMA_VERSION >= 3);
  assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
  const col = migrated.collections[0];
  assert.equal(col.currency, 'INR');
  assert.deepEqual(col.expenses, []);
  assert.equal(col.people[0].status, 'paid');
  assert.equal(col.people[1].paidPaise, 20000);
});

test('store R2.1: addExpense, editExpense, removeExpense manage expenses cleanly and round-trip in backup', () => {
  const st = mem();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_e',
      type: 'festival',
      title: 'Ganesh Pooja',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000,
      people: [
        { id: 'p1', name: 'Priya', status: 'paid', method: 'cash', paidAt: '2026-12-01T10:00:00Z' },
        { id: 'p2', name: 'Amit', status: 'pending' }
      ]
    },
    st
  );

  state = addExpense(
    state,
    {
      collectionId: 'col_e',
      title: 'Prasad',
      amountPaise: 15000,
      date: '2026-12-05',
      note: 'Receipt #11'
    },
    st
  );
  state = addExpense(
    state,
    {
      collectionId: 'col_e',
      title: 'Flowers',
      amountPaise: 10000,
      date: '2026-12-05'
    },
    st
  );

  let col = state.collections[0];
  assert.equal(col.expenses.length, 2);
  assert.equal(col.expenses[0].title, 'Prasad');
  assert.equal(col.expenses[0].amountPaise, 15000);
  // Expenses never alter person dues or payments
  assert.equal(col.people[0].status, 'paid');
  assert.equal(col.people[1].status, 'pending');

  let kh = computeKharchaSummary(col);
  assert.equal(kh.collectedPaise, 50000);
  assert.equal(kh.spentPaise, 25000);
  assert.equal(kh.balancePaise, 25000);

  // Edit expense
  const expId = col.expenses[0].id;
  state = editExpense(
    state,
    { collectionId: 'col_e', expenseId: expId, title: 'Mithai & Prasad', amountPaise: 20000, note: 'Sweet shop' },
    st
  );
  col = state.collections[0];
  assert.equal(col.expenses[0].title, 'Mithai & Prasad');
  assert.equal(col.expenses[0].amountPaise, 20000);
  assert.equal(col.expenses[0].note, 'Sweet shop');
  assert.equal(computeKharchaSummary(col).spentPaise, 30000);

  // Backup round-trip preserves expenses
  const backup = exportBackupJson(state);
  st.removeItem('chanda.v1');
  const restored = importBackupJson(backup, st);
  assert.deepEqual(restored.collections[0].expenses, col.expenses);

  // Remove expense
  state = removeExpense(state, 'col_e', expId, st);
  col = state.collections[0];
  assert.equal(col.expenses.length, 1);
  assert.equal(col.expenses[0].title, 'Flowers');
});

test('store R2.2: currency saved per collection, locks after first payment OR expense, and round-trips in backup & CSV', () => {
  const st = mem();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_cad',
      type: 'trip',
      title: 'Banff Cabin',
      currency: 'CAD',
      amountMode: 'perPerson',
      amountPerPersonPaise: 5000, // CA$50
      people: [
        { id: 'p1', name: 'Sam', status: 'pending' },
        { id: 'p2', name: 'Ava', status: 'pending' }
      ]
    },
    st
  );
  assert.equal(state.collections[0].currency, 'CAD');

  // Before payments or expenses: currency CAN change
  state = editCollection(state, { collectionId: 'col_cad', currency: 'USD' }, st);
  assert.equal(state.collections[0].currency, 'USD');

  // After first expense: currency LOCKED
  state = addExpense(state, { collectionId: 'col_cad', title: 'Groceries', amountPaise: 1200 }, st);
  assert.throws(
    () => editCollection(state, { collectionId: 'col_cad', currency: 'GBP' }, st),
    (err) => err.code === 'CURRENCY_LOCKED'
  );
  assert.equal(state.collections[0].currency, 'USD');

  // Also test locking after first payment on a clean collection
  state = addCollection(
    state,
    {
      id: 'col_gbp',
      type: 'gift',
      title: 'London Gift',
      currency: 'GBP',
      amountMode: 'perPerson',
      amountPerPersonPaise: 2500,
      people: [{ id: 'p1', name: 'Liam', status: 'pending' }]
    },
    st
  );
  state = setPersonPaymentStatus(state, { collectionId: 'col_gbp', personId: 'p1', status: 'paid', amountPaise: 1500 }, st);
  assert.throws(
    () => editCollection(state, { collectionId: 'col_gbp', currency: 'USD' }, st),
    (err) => err.code === 'CURRENCY_LOCKED'
  );

  const csv = exportCollectionsCsv([state.collections.find((c) => c.id === 'col_gbp')]);
  assert.ok(csv.includes('Collection,Person,Phone,Currency,Due,Paid,Status,Method,PaidAt,Note'));
  assert.ok(csv.includes('"Liam","","GBP","25","15","partial"'));

  const backup = exportBackupJson(state);
  st.removeItem('chanda.v1');
  const restored = importBackupJson(backup, st);
  assert.equal(restored.collections.find((c) => c.id === 'col_cad').currency, 'USD');
  assert.equal(restored.collections.find((c) => c.id === 'col_gbp').currency, 'GBP');
});

test('store R2.3: paymentDetails persists on collection and settings, stays editable after payments, and round-trips in backup', () => {
  const st = mem();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_cad_pay',
      type: 'trip',
      title: 'Toronto Dinner',
      currency: 'CAD',
      paymentDetails: 'Interac e-Transfer: rahul@example.com',
      amountMode: 'perPerson',
      amountPerPersonPaise: 3000,
      people: [{ id: 'p1', name: 'Neha', status: 'paid', method: 'online', paidAt: '2026-12-01T10:00:00Z' }]
    },
    st
  );
  assert.equal(state.collections[0].paymentDetails, 'Interac e-Transfer: rahul@example.com');

  // Even after payments exist, paymentDetails remains editable
  state = editCollection(
    state,
    { collectionId: 'col_cad_pay', paymentDetails: 'Zelle: rahul.usa@bank.com' },
    st
  );
  assert.equal(state.collections[0].paymentDetails, 'Zelle: rahul.usa@bank.com');

  const backup = exportBackupJson(state);
  st.removeItem('chanda.v1');
  const restored = importBackupJson(backup, st);
  assert.equal(restored.collections[0].paymentDetails, 'Zelle: rahul.usa@bank.com');
  assert.equal(restored.settings.paymentDetails, '');
});

test('store R2.4: FREE_COUNTS_ARCHIVED defaults to false and both false/true modes obey free limit rules', () => {
  assert.equal(FREE_COUNTS_ARCHIVED, false);
  assert.equal(FREE_COLLECTION_LIMIT, 2);

  const st = mem();
  let state = createInitialState();
  state = addCollection(state, { id: 'c1', title: 'One', amountPerPersonPaise: 10000, people: [] }, st);
  state = addCollection(state, { id: 'c2', title: 'Two', amountPerPersonPaise: 10000, people: [] }, st);

  // Sample collections still never count in either mode
  state = addCollection(state, { id: 'col_sample_demo', title: 'Sample', amountPerPersonPaise: 10000, people: [] }, st);

  // Archive c1
  state = setCollectionStatus(state, 'c1', 'archived', st);

  // 1. With countArchived = false: only 1 active -> creating a 3rd succeeds
  assert.equal(getCountedCollectionsCount(state, false), 1);
  assert.equal(canCreateCollection(state, false), true);
  const withThree = addCollection(state, { id: 'c3', title: 'Three', amountPerPersonPaise: 10000, people: [] }, st, { countArchived: false });
  assert.equal(withThree.collections.length, 4);
  // Unarchiving c1 when c2 & c3 are active would make 3 active -> blocked
  assert.throws(
    () => setCollectionStatus(withThree, 'c1', 'active', st, { countArchived: false }),
    (err) => err.code === 'PRO_LIMIT_REACHED'
  );

  // 2. With countArchived = true: c1 (archived) + c2 (active) = 2 -> creating is blocked
  assert.equal(getCountedCollectionsCount(state, true), 2);
  assert.equal(canCreateCollection(state, true), false);
  assert.throws(
    () => addCollection(state, { id: 'c3', title: 'Three', amountPerPersonPaise: 10000, people: [] }, st, { countArchived: true }),
    (err) => err.code === 'PRO_LIMIT_REACHED'
  );
  // Existing archived collection can still be unarchived when countArchived = true (never locks/removes existing data)
  const unarchived = setCollectionStatus(state, 'c1', 'active', st, { countArchived: true });
  assert.equal(unarchived.collections.find((c) => c.id === 'c1').status, 'active');

  // Deleting one frees a slot even when countArchived = true
  const afterDelete = deleteCollection(state, 'c1', st);
  assert.equal(getCountedCollectionsCount(afterDelete, true), 1);
  assert.equal(canCreateCollection(afterDelete, true), true);
  const createdAfterDelete = addCollection(afterDelete, { id: 'c4', title: 'Four', amountPerPersonPaise: 10000, people: [] }, st, { countArchived: true });
  assert.equal(createdAfterDelete.collections.length, 3);
});
