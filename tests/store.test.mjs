import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  createInitialState,
  migrate,
  loadState,
  saveState,
  updateSettings,
  addCollection,
  setPersonPaymentStatus,
  undoLastAction,
  exportBackupJson,
  importBackupJson,
  canCreateCollection,
  addPeopleToCollection,
  duplicateGroupForNewCollection,
  setPersonCustomAmount,
  setCollectionStatus,
  exportCollectionsCsv,
  editPerson,
  removePerson,
  editCollection,
  collectionHasPayments,
  MAX_NOTE_LENGTH,
  FREE_COLLECTION_LIMIT
} from '../lib/store.js';
import { computeTally, getPersonSharePaise } from '../lib/tally.js';

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

test('store.migrate: normalizes legacy/partial objects into schemaVersion 1', () => {
  const raw = {
    collections: [
      {
        id: 'c1',
        type: 'festival',
        title: 'Diwali Pooja',
        amountPerPerson: 50100,
        people: [
          { id: 'p1', name: 'Priya Sharma', status: 'paid', method: 'cash', paidAt: '2026-10-22T10:00:00.000Z' },
          { id: 'p2', name: 'Sunita Rao', status: 'pending' }
        ]
      }
    ],
    settings: { lang: 'hi' }
  };

  const migrated = migrate(raw);
  assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(migrated.settings.lang, 'hi');
  assert.equal(migrated.settings.isPro, false);
  assert.equal(migrated.collections.length, 1);
  assert.equal(migrated.collections[0].amountPerPersonPaise, 50100);
  assert.equal(migrated.people.length, 2);
  assert.equal(migrated.payments.length, 1);
  assert.equal(migrated.payments[0].personId, 'p1');
  assert.equal(migrated.payments[0].paidAt, '2026-10-22T10:00:00.000Z');
});

test('store: undoLastAction restores exact previous state including timestamps', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_1',
      type: 'gift',
      title: 'Office Farewell',
      amountPerPersonPaise: 100000,
      createdAt: '2026-10-20T08:00:00.000Z',
      people: [
        {
          id: 'p_1',
          name: 'Priya Sharma',
          phone: '919876543210',
          status: 'paid',
          method: 'cash',
          paidAt: '2026-10-21T09:15:30.123Z'
        },
        {
          id: 'p_2',
          name: 'Sunita Rao',
          phone: '919876543211',
          status: 'pending'
        }
      ]
    },
    storage
  );

  const snapshotBefore = JSON.parse(storage.getItem(STORAGE_KEY));

  // Mark Sunita paid
  const afterMark = setPersonPaymentStatus(
    state,
    {
      collectionId: 'col_1',
      personId: 'p_2',
      status: 'paid',
      method: 'online',
      paidAt: '2026-10-22T14:22:11.999Z'
    },
    storage
  );
  assert.equal(afterMark.collections[0].people[1].status, 'paid');
  assert.equal(afterMark.collections[0].people[1].paidAt, '2026-10-22T14:22:11.999Z');
  assert.equal(afterMark.payments.length, 2);

  // Undo and verify exact match including Priya's original timestamp and Sunita's pending state
  const restored = undoLastAction(storage);
  assert.deepEqual(restored, snapshotBefore);
  assert.deepEqual(loadState(storage), snapshotBefore);
});

test('store: enforces 2 active collection limit on free tier and allows unlimited when isPro = true', () => {
  assert.equal(FREE_COLLECTION_LIMIT, 2);
  const storage = createMockStorage();
  let state = createInitialState();

  state = addCollection(state, { id: 'c1', title: 'One', amountPerPersonPaise: 10000, people: [] }, storage);
  state = addCollection(state, { id: 'c2', title: 'Two', amountPerPersonPaise: 10000, people: [] }, storage);

  assert.equal(canCreateCollection(state), false);
  assert.throws(
    () => addCollection(state, { id: 'c3', title: 'Three', amountPerPersonPaise: 10000, people: [] }, storage),
    (err) => err.code === 'PRO_LIMIT_REACHED'
  );

  // Archiving does NOT free a slot (archived collections count since 2026-12-06); it can still be brought back
  state = setCollectionStatus(state, 'c1', 'archived', storage);
  assert.equal(canCreateCollection(state), false);
  assert.throws(
    () => addCollection(state, { id: 'c3', title: 'Three', amountPerPersonPaise: 10000, people: [] }, storage),
    (err) => err.code === 'PRO_LIMIT_REACHED'
  );
  state = setCollectionStatus(state, 'c1', 'active', storage);
  assert.equal(state.collections.find((c) => c.id === 'c1').status, 'active');
  assert.equal(canCreateCollection(state), false);

  // Enabling isPro allows unlimited collections
  state = updateSettings(state, { isPro: true }, storage);
  assert.equal(canCreateCollection(state), true);
  state = addCollection(state, { id: 'c3', title: 'Three', amountPerPersonPaise: 10000, people: [] }, storage);
  assert.equal(state.collections.length, 3);
});

test('store: exportBackupJson -> wipe -> importBackupJson restores everything identically', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = updateSettings(state, { lang: 'hi', vpa: 'rahul@okaxis', hasPickedLang: true }, storage);
  state = addCollection(
    state,
    {
      id: 'c_diwali',
      type: 'festival',
      title: 'Diwali Pooja',
      amountPerPersonPaise: 50100,
      people: [{ id: 'p1', name: 'Amit Kumar', status: 'paid', method: 'online', paidAt: '2026-10-22T12:00:00.000Z' }]
    },
    storage
  );

  const json = exportBackupJson(state);
  storage.clear();
  assert.equal(loadState(storage).collections.length, 0);

  const restored = importBackupJson(json, storage);
  assert.deepEqual(restored, state);
});

test('store: sample collections never use up a free slot', async () => {
  const { getActiveCollectionsCount, canCreateCollection, isSampleCollection } = await import('../lib/store.js');
  const state = { settings: { isPro: false }, collections: [
    { id: 'col_sample_farewell', status: 'active' }, { id: 'col_sample_diwali', status: 'active' }, { id: 'col_sample_goa', status: 'active' },
    { id: 'col_real_1', status: 'active' }
  ] };
  assert.equal(isSampleCollection(state.collections[0]), true);
  assert.equal(getActiveCollectionsCount(state), 1);
  assert.equal(canCreateCollection(state), true);
  state.collections.push({ id: 'col_real_2', status: 'active' });
  assert.equal(canCreateCollection(state), false);
});

test('store: total-mode marking paid locks amountPaise so adding people later never mutates paid amount', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_total',
      type: 'trip',
      title: 'Cab Split',
      amountMode: 'total',
      totalTargetPaise: 10000, // ₹100 across 2 people = ₹50 each
      people: [
        { id: 'p1', name: 'Priya', status: 'pending' },
        { id: 'p2', name: 'Amit', status: 'pending' }
      ]
    },
    storage
  );

  // Mark Priya paid -> locks her share at ₹50 (5000 paise)
  state = setPersonPaymentStatus(state, { collectionId: 'col_total', personId: 'p1', status: 'paid', method: 'cash' }, storage);
  assert.equal(state.collections[0].people[0].amountPaise, 5000);

  // Add a 3rd person later
  state = addPeopleToCollection(state, 'col_total', [{ name: 'Sunita', phone: '919876543212' }], storage);
  const col = state.collections[0];
  assert.equal(col.people.length, 3);
  // Priya's paid amount stays ₹50 (5000), remaining ₹50 split equally between Amit & Sunita (₹25 each)
  assert.equal(getPersonSharePaise(col, col.people[0], 0), 5000);
  assert.equal(getPersonSharePaise(col, col.people[1], 1), 2500);
  assert.equal(getPersonSharePaise(col, col.people[2], 2), 2500);
  const tally = computeTally(col);
  assert.equal(tally.collectedPaise, 5000);
  assert.equal(tally.totalPaise, 10000);
  assert.equal(tally.pendingPaise, 5000);
});

test('store: setCollectionStatus archives and unarchives collections cleanly', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(state, { id: 'c1', title: 'Diwali', amountPerPersonPaise: 50000, people: [] }, storage);
  state = setCollectionStatus(state, 'c1', 'archived', storage);
  assert.equal(state.collections[0].status, 'archived');
  state = setCollectionStatus(state, 'c1', 'active', storage);
  assert.equal(state.collections[0].status, 'active');
});

test('store: exportCollectionsCsv includes UTF-8 BOM, DueINR & PaidINR columns, and Hindi names', () => {
  const col = {
    id: 'c1',
    title: 'दिवाली पूजा',
    amountMode: 'perPerson',
    amountPerPersonPaise: 50100,
    people: [
      { id: 'p1', name: 'प्रिया शर्मा', phone: '919876543210', status: 'paid', method: 'online', paidAt: '2026-10-22T10:00:00Z', note: 'Flat 402' },
      { id: 'p2', name: 'Amit', phone: '', status: 'pending' },
      { id: 'p3', name: 'Ramesh', phone: '', status: 'partial', method: 'cash', paidPaise: 20100 }
    ]
  };
  const csv = exportCollectionsCsv([col]);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM for Excel Hindi support');
  const lines = csv.slice(1).split('\n');
  assert.equal(lines[0], 'Collection,Person,Phone,Currency,Due,Paid,Status,Method,PaidAt,Note');
  assert.ok(lines[1].includes('"दिवाली पूजा","प्रिया शर्मा","919876543210","INR","501","501","paid","online"'));
  assert.ok(lines[1].endsWith('"Flat 402"'));
  assert.ok(lines[2].includes('"Amit","","INR","501","0","pending"'));
  assert.ok(lines[3].includes('"Ramesh","","INR","501","201","partial","cash"'));
});

test('store: duplicateGroupForNewCollection copies members as fresh pending entries', () => {
  const source = {
    id: 'c_oct',
    title: 'October Maintenance',
    people: [
      { id: 'p1', name: 'Priya Sharma', phone: '919876543210', rawPhone: '9876543210', status: 'paid', method: 'online', paidAt: '2026-10-05T10:00:00Z' },
      { id: 'p2', name: 'Amit Kumar', phone: '919876543211', rawPhone: '9876543211', status: 'pending' }
    ]
  };
  const copied = duplicateGroupForNewCollection(source);
  assert.equal(copied.length, 2);
  assert.equal(copied[0].name, 'Priya Sharma');
  assert.equal(copied[0].phone, '919876543210');
  assert.equal(copied[0].status, 'pending');
  assert.equal(copied[0].paidAt, undefined);
  assert.equal(copied[0].method, undefined);
  assert.notEqual(copied[0].id, 'p1');
});

test('store: variable custom amounts per person integrate cleanly with tally', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_temple',
      type: 'festival',
      title: 'Temple Chanda',
      amountMode: 'perPerson',
      amountPerPersonPaise: 10100, // default ₹101
      people: [
        { id: 'p1', name: 'Priya', status: 'pending' },
        { id: 'p2', name: 'Amit', status: 'pending', amountPaise: 50100, customAmount: true }
      ]
    },
    storage
  );
  state = addPeopleToCollection(state, 'col_temple', [{ name: 'Sunita', amountPaise: 110000 }], storage);
  state = setPersonPaymentStatus(state, { collectionId: 'col_temple', personId: 'p1', status: 'paid', method: 'cash', amountPaise: 25100 }, storage);
  state = setPersonCustomAmount(state, 'col_temple', 'p2', 50100, storage);

  const col = state.collections[0];
  const tally = computeTally(col);
  assert.equal(tally.collectedPaise, 25100); // ₹251 received from Priya
  // What Priya gave does not rewrite what she was asked for, so the target stays the sum of what was asked.
  assert.equal(col.people[0].paidPaise, 25100);
  assert.equal(col.people[0].amountPaise, undefined);
  assert.equal(tally.totalPaise, 10100 + 50100 + 110000);
  assert.equal(tally.pendingPaise, 50100 + 110000);

  // Marking her unpaid again forgets the amount received; her due is the default again.
  state = setPersonPaymentStatus(state, { collectionId: 'col_temple', personId: 'p1', status: 'pending' }, storage);
  assert.equal(state.collections[0].people[0].paidPaise, undefined);
  assert.equal(getPersonSharePaise(state.collections[0], state.collections[0].people[0], 0), 10100);
});

test('store: a part payment in total mode never moves the shortfall onto the others', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_t',
      title: 'Gift',
      amountMode: 'total',
      totalTargetPaise: 100000, // ₹1,000 across 4 = ₹250 each
      people: ['A', 'B', 'C', 'D'].map((n) => ({ id: n, name: n, status: 'pending' }))
    },
    storage
  );
  state = setPersonPaymentStatus(state, { collectionId: 'col_t', personId: 'A', status: 'paid', amountPaise: 10000 }, storage);
  let col = state.collections[0];
  assert.deepEqual(col.people.map((p, i) => getPersonSharePaise(col, p, i)), [25000, 25000, 25000, 25000]);
  let tally = computeTally(col);
  assert.equal(tally.collectedPaise, 10000);
  assert.equal(tally.pendingPaise, 90000); // the ₹150 A did not pay is still missing from the target

  state = setPersonPaymentStatus(state, { collectionId: 'col_t', personId: 'A', status: 'pending' }, storage);
  col = state.collections[0];
  assert.equal(getPersonSharePaise(col, col.people[0], 0), 25000);
  assert.equal(computeTally(col).collectedPaise, 0);
});

test('store: people marked paid before the paid lock existed keep their amount when someone is added', () => {
  const storage = createMockStorage();
  // As saved by the previous version: total mode, two paid, nobody has a stored amount.
  const old = {
    schemaVersion: 1,
    settings: {},
    collections: [
      {
        id: 'col_old',
        title: 'Society fund',
        amountMode: 'total',
        totalTargetPaise: 100000,
        people: [
          { id: 'a', name: 'A', status: 'paid', method: 'cash', paidAt: '2026-11-20T10:00:00.000Z' },
          { id: 'b', name: 'B', status: 'paid', method: 'online', paidAt: '2026-11-21T10:00:00.000Z' },
          { id: 'c', name: 'C', status: 'pending' },
          { id: 'd', name: 'D', status: 'pending' }
        ]
      }
    ]
  };
  let state = migrate(old);
  assert.equal(state.collections[0].people[0].amountPaise, 25000);
  assert.equal(state.collections[0].people[1].amountPaise, 25000);
  assert.equal(state.collections[0].people[2].amountPaise, undefined);
  assert.equal(computeTally(state.collections[0]).collectedPaise, 50000);

  state = addPeopleToCollection(state, 'col_old', [{ name: 'E' }], storage);
  const col = state.collections[0];
  assert.equal(computeTally(col).collectedPaise, 50000); // unchanged: nobody's paid amount shrank
  assert.equal(getPersonSharePaise(col, col.people[0], 0), 25000);
  // the ₹500 still missing is split across the three people still pending
  assert.equal(col.people.slice(2).reduce((sum, p, i) => sum + getPersonSharePaise(col, p, i + 2), 0), 50000);
  assert.deepEqual(migrate(state), state); // running the upgrade again changes nothing
});

test('store: with archived collections NOT counted (old mode), bringing one back uses a free slot', () => {
  const old = { countArchived: false };
  const storage = createMockStorage();
  let state = createInitialState();
  for (let i = 1; i <= FREE_COLLECTION_LIMIT; i += 1) {
    state = addCollection(state, { id: `c${i}`, title: `C${i}`, amountPerPersonPaise: 10000, people: [] }, storage);
  }
  state = setCollectionStatus(state, 'c1', 'archived', storage);
  state = addCollection(state, { id: 'cx', title: 'CX', amountPerPersonPaise: 10000, people: [] }, storage, old);
  assert.throws(() => setCollectionStatus(state, 'c1', 'active', storage, old), (err) => err.code === 'PRO_LIMIT_REACHED');
  assert.equal(state.collections.find((c) => c.id === 'c1').status, 'archived'); // still there, still readable

  const pro = updateSettings(state, { isPro: true }, storage);
  assert.equal(setCollectionStatus(pro, 'c1', 'active', storage, old).collections.find((c) => c.id === 'c1').status, 'active');
});

test('store: CSV export neutralises cells a spreadsheet would run as a formula', () => {
  const csv = exportCollectionsCsv([
    {
      title: '=HYPERLINK("http://x")',
      amountPerPersonPaise: 10000,
      people: [{ id: 'p', name: '+SUM(A1)', phone: '-1', status: 'pending' }, { id: 'q', name: '@cmd', status: 'pending' }]
    }
  ]);
  const lines = csv.split('\n');
  assert.ok(lines[1].startsWith('"\'=HYPERLINK(""http://x"")","\'+SUM(A1)","\'-1","INR","100","0"'));
  assert.ok(lines[2].includes('"\'@cmd"'));
});

test('store: editPerson updates name, phone, due amount, and 60-char note; removePerson removes person & mirror', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'c_edit',
      type: 'festival',
      title: 'Diwali',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000,
      people: [
        { id: 'p1', name: 'Priya', phone: '919811111111', rawPhone: '9811111111', status: 'pending', note: 'Flat 101' },
        { id: 'p2', name: 'Amit', phone: '919822222222', status: 'partial', method: 'cash', paidPaise: 30000, paidAt: '2026-12-01T10:00:00Z' }
      ]
    },
    storage
  );

  const longNote = 'A'.repeat(80);
  assert.equal(MAX_NOTE_LENGTH, 60);
  state = editPerson(
    state,
    {
      collectionId: 'c_edit',
      personId: 'p1',
      name: 'Priya Sharma',
      phone: '919899999999',
      rawPhone: '9899999999',
      amountPaise: 75000,
      note: `  ${longNote}  `
    },
    storage
  );

  const p1 = state.collections[0].people[0];
  assert.equal(p1.name, 'Priya Sharma');
  assert.equal(p1.phone, '919899999999');
  assert.equal(p1.amountPaise, 75000);
  assert.equal(p1.customAmount, true);
  assert.equal(p1.note.length, 60);

  // Lowering due amount below/equal paidPaise on a partial payer upgrades them to paid
  state = editPerson(state, { collectionId: 'c_edit', personId: 'p2', name: 'Amit', amountPaise: 30000 }, storage);
  assert.equal(state.collections[0].people[1].status, 'paid');

  state = removePerson(state, 'c_edit', 'p1', storage);
  assert.equal(state.collections[0].people.length, 1);
  assert.equal(state.people.length, 1);
  assert.equal(state.collections[0].people[0].id, 'p2');
});

test('store: editCollection updates title/type/deadline and blocks amount edits after payments exist', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'c_col',
      type: 'gift',
      title: 'Old Title',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000,
      deadline: '20 Oct',
      people: [{ id: 'p1', name: 'Priya', status: 'pending' }]
    },
    storage
  );

  assert.equal(collectionHasPayments(state.collections[0]), false);
  state = editCollection(
    state,
    {
      collectionId: 'c_col',
      title: 'New Title',
      type: 'festival',
      deadline: '25 Oct',
      amountMode: 'total',
      totalTargetPaise: 100000
    },
    storage
  );
  assert.equal(state.collections[0].title, 'New Title');
  assert.equal(state.collections[0].type, 'festival');
  assert.equal(state.collections[0].deadline, '25 Oct');
  assert.equal(state.collections[0].amountMode, 'total');
  assert.equal(state.collections[0].totalTargetPaise, 100000);

  state = setPersonPaymentStatus(state, { collectionId: 'c_col', personId: 'p1', status: 'paid', method: 'cash' }, storage);
  assert.equal(collectionHasPayments(state.collections[0]), true);

  // Title/type/deadline still editable; changing amount throws HAS_PAYMENTS
  state = editCollection(state, { collectionId: 'c_col', title: 'Updated Again', deadline: '30 Oct' }, storage);
  assert.equal(state.collections[0].title, 'Updated Again');
  assert.throws(
    () => editCollection(state, { collectionId: 'c_col', amountMode: 'perPerson', amountPerPersonPaise: 20000 }, storage),
    (err) => err.code === 'HAS_PAYMENTS'
  );
});

test('store: B1 editPerson preserves paid money across raise, lower, partial->paid, and total-mode clear', () => {
  const storage = createMockStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'c_b1',
      type: 'festival',
      title: 'Society Fund',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000, // ₹500 default
      people: [
        { id: 'sharma', name: 'Sharma ji', status: 'paid', method: 'cash', paidAt: '2026-12-01T10:00:00Z' },
        { id: 'verma', name: 'Verma ji', status: 'paid', method: 'online', paidAt: '2026-12-01T10:05:00Z' },
        { id: 'patel', name: 'Patel ji', status: 'paid', method: 'cash', paidPaise: 80000, amountPaise: 80000, customAmount: true, paidAt: '2026-12-01T10:10:00Z' },
        { id: 'mehta', name: 'Mehta ji', status: 'partial', method: 'cash', paidPaise: 20000, paidAt: '2026-12-01T10:15:00Z' }
      ]
    },
    storage
  );
  // Collected before any edit: 500 + 500 + 800 + 200 = 2000 (200000 paise)
  assert.equal(computeTally(state.collections[0]).collectedPaise, 200000);

  // 1. Paid ₹500, due raised to ₹1,000 -> becomes partial with paidPaise 50000, collected still ₹2,000
  state = editPerson(state, { collectionId: 'c_b1', personId: 'sharma', name: 'Sharma ji', amountPaise: 100000 }, storage);
  let col = state.collections[0];
  let sharma = col.people.find((p) => p.id === 'sharma');
  assert.equal(sharma.status, 'partial');
  assert.equal(sharma.paidPaise, 50000);
  assert.equal(sharma.amountPaise, 100000);
  assert.equal(computeTally(col).collectedPaise, 200000);

  // 2. Paid ₹500, due lowered to ₹300 -> stays paid with paidPaise 50000, collected still ₹2,000
  state = editPerson(state, { collectionId: 'c_b1', personId: 'verma', name: 'Verma ji', amountPaise: 30000 }, storage);
  col = state.collections[0];
  const verma = col.people.find((p) => p.id === 'verma');
  assert.equal(verma.status, 'paid');
  assert.equal(verma.paidPaise, 50000);
  assert.equal(verma.amountPaise, 30000);
  assert.equal(computeTally(col).collectedPaise, 200000);

  // 3. Partial ₹200 of ₹500, due lowered to ₹200 -> becomes paid, paidPaise dropped because paid === due
  state = editPerson(state, { collectionId: 'c_b1', personId: 'mehta', name: 'Mehta ji', amountPaise: 20000 }, storage);
  col = state.collections[0];
  const mehta = col.people.find((p) => p.id === 'mehta');
  assert.equal(mehta.status, 'paid');
  assert.equal(mehta.paidPaise, undefined);
  assert.equal(computeTally(col).collectedPaise, 200000);

  // 4. Total mode: paid ₹400 custom due, clearing amount field -> collected unchanged
  state = addCollection(
    state,
    {
      id: 'c_b1_tot',
      type: 'gift',
      title: 'Team Gift',
      amountMode: 'total',
      totalTargetPaise: 100000,
      people: [
        { id: 'a', name: 'A', status: 'paid', method: 'cash', amountPaise: 40000, customAmount: true, paidAt: '2026-12-01T10:00:00Z' },
        { id: 'b', name: 'B', status: 'pending' },
        { id: 'c', name: 'C', status: 'pending' },
        { id: 'd', name: 'D', status: 'pending' }
      ]
    },
    storage
  );
  assert.equal(computeTally(state.collections[0]).collectedPaise, 40000);
  state = editPerson(state, { collectionId: 'c_b1_tot', personId: 'a', name: 'A', amountPaise: 0 }, storage);
  assert.equal(computeTally(state.collections[0]).collectedPaise, 40000);
});
