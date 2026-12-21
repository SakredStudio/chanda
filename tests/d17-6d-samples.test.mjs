// D17 6d, review finding B1 (only the samples): renaming a sample collection or adding a person to it turns it
// into a real, counted collection. With no free place left those two actions show the Pro sheet and change
// nothing. Everything else in a sample still works. Samples already renamed or extended before this version
// stay as they are and stay usable. No real collection is limited or locked, and the free limit is unchanged.
// The app tests press the real buttons of app.js on a stand-in page (tests/helpers/page.mjs). No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createInitialState,
  addCollection,
  isSampleCollection,
  getCountedCollectionsCount,
  claimSample,
  keepChangedSamples,
  needsSampleClaim,
  setPersonPaymentStatus,
  importBackupJson,
  exportBackupJson,
  FREE_COLLECTION_LIMIT,
  STORAGE_KEY
} from '../lib/store.js';
import { openPage, memoryStorage } from './helpers/page.mjs';

const read = (lang) => JSON.parse(fs.readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'));
const en = read('en');
const PRESETS = ['en', 'hi', 'hinglish'].flatMap((l) => ['preset_gift', 'preset_festival', 'preset_trip'].map((k) => read(l)[k]));

const sample = (over = {}) => ({
  id: 'col_sample_diwali',
  type: 'festival',
  title: en.preset_festival,
  amountMode: 'perPerson',
  amountPerPersonPaise: 50000,
  people: [
    { id: 'd_1', name: 'Resident 1', phone: '919811112210', status: 'paid', method: 'online' },
    { id: 'd_2', name: 'Resident 2', phone: '919811112211', status: 'pending' }
  ],
  ...over
});
const real = (n) => ({
  id: `col_real_${n}`,
  type: 'gift',
  title: `Made Up Office ${n}`,
  amountMode: 'perPerson',
  amountPerPersonPaise: 10000,
  people: [{ id: `r${n}`, name: `Made Up Person ${n}`, phone: '919800000009' }]
});

/** Saved data in today's format (as the app writes it), with `realCount` real collections and the given samples. */
function savedData({ realCount = 0, samples = [sample()], settings = {} } = {}) {
  const scratch = memoryStorage();
  let state = createInitialState();
  state.settings.isPro = true; // only to build the made-up data; the saved data says isPro false unless asked
  for (const s of samples) state = addCollection(state, s, scratch);
  for (let i = 1; i <= realCount; i += 1) state = addCollection(state, real(i), scratch);
  state.settings = { ...state.settings, lang: 'en', hasPickedLang: true, isPro: false, ...settings };
  return JSON.stringify(state);
}

const byId = (state, id) => state.collections.find((c) => c.id === id);

// ---------- lib/store.js ----------

test('6d B1: claimSample turns a sample into a real, counted collection with everything in it kept', () => {
  const st = memoryStorage();
  let state = JSON.parse(savedData({ realCount: 1 }));
  assert.equal(getCountedCollectionsCount(state), 1);
  const { state: next, id } = claimSample(state, 'col_sample_diwali', st);
  assert.notEqual(id, 'col_sample_diwali');
  const col = byId(next, id);
  assert.equal(isSampleCollection(col), false);
  assert.equal(getCountedCollectionsCount(next), 2);
  assert.equal(col.title, en.preset_festival);
  assert.deepEqual(col.people.map((p) => [p.id, p.name, p.status]), [['d_1', 'Resident 1', 'paid'], ['d_2', 'Resident 2', 'pending']]);
  assert.equal(byId(next, 'col_sample_diwali'), undefined);
  assert.equal(JSON.parse(st.getItem(STORAGE_KEY)).collections.some((c) => c.id === id), true, 'saved');
});

test('6d B1: claimSample refuses with no free place and changes nothing; Pro always has a place', () => {
  const st = memoryStorage();
  const state = JSON.parse(savedData({ realCount: FREE_COLLECTION_LIMIT }));
  assert.throws(() => claimSample(state, 'col_sample_diwali', st), (e) => e.code === 'PRO_LIMIT_REACHED');
  assert.equal(st.getItem(STORAGE_KEY), null, 'nothing saved');
  const pro = JSON.parse(savedData({ realCount: FREE_COLLECTION_LIMIT, settings: { isPro: true } }));
  const claimed = claimSample(pro, 'col_sample_diwali', st);
  assert.equal(isSampleCollection(byId(claimed.state, claimed.id)), false);
});

test('6d B1: samples renamed or extended before this version are kept: still samples, never counted, never asked', () => {
  const st = memoryStorage();
  const state = JSON.parse(
    savedData({
      realCount: FREE_COLLECTION_LIMIT,
      samples: [
        sample({ id: 'col_sample_diwali', title: 'Made Up Society Diwali' }), // renamed
        sample({ id: 'col_sample_goa', type: 'trip', title: read('hi').preset_trip }), // untouched, seeded in Hindi
        sample({
          id: 'col_sample_farewell',
          type: 'gift',
          title: en.preset_gift,
          people: [{ id: 'p1', name: 'Priya Sharma' }, { id: 'p_col_sample_farewell_1765000000000_1', name: 'Made Up Added' }]
        }) // extended with the app's own add-people (its ids carry the collection id)
      ]
    })
  );
  const next = keepChangedSamples(state, PRESETS, st);
  assert.equal(needsSampleClaim(byId(next, 'col_sample_diwali')), false);
  assert.equal(needsSampleClaim(byId(next, 'col_sample_farewell')), false);
  assert.equal(needsSampleClaim(byId(next, 'col_sample_goa')), true, 'an untouched sample is still a demo');
  assert.equal(getCountedCollectionsCount(next), FREE_COLLECTION_LIMIT, 'kept samples do not count');
  // Every value of today's data is unchanged.
  assert.equal(byId(next, 'col_sample_diwali').title, 'Made Up Society Diwali');
  assert.equal(byId(next, 'col_sample_farewell').people.length, 2);
  // The mark is saved, survives a backup export and import, and old data without it still loads.
  const saved = JSON.parse(st.getItem(STORAGE_KEY));
  assert.equal(byId(saved, 'col_sample_diwali').sampleKept, true);
  const restored = importBackupJson(exportBackupJson(saved), memoryStorage());
  assert.equal(byId(restored, 'col_sample_diwali').sampleKept, true);
  assert.equal(needsSampleClaim(byId(restored, 'col_sample_goa')), true);
  // A real collection never carries the mark.
  assert.equal('sampleKept' in byId(next, 'col_real_1'), false);
  // No translations, no guessing: nothing is marked.
  assert.equal(keepChangedSamples(state, [], memoryStorage()), state);
});

test('6d B1: everything else in a sample still works with no free place (marking a payment)', () => {
  const state = JSON.parse(savedData({ realCount: FREE_COLLECTION_LIMIT }));
  const next = setPersonPaymentStatus(state, { collectionId: 'col_sample_diwali', personId: 'd_2', status: 'paid' }, memoryStorage());
  assert.equal(byId(next, 'col_sample_diwali').people[1].status, 'paid');
  assert.equal(isSampleCollection(byId(next, 'col_sample_diwali')), true);
});

// ---------- the app ----------

async function openSample({ realCount, settings, samples } = {}) {
  const storage = memoryStorage({ [STORAGE_KEY]: savedData({ realCount, settings, samples }) });
  const page = await openPage({ storage, hash: '#detail/col_sample_diwali' });
  return { page, storage };
}

async function renameTo(page, title) {
  await page.click('[data-action="open-more-sheet"]');
  await page.click('[data-action="open-edit-collection"]');
  await page.type('#edit-col-title', title);
  await page.submit('#edit-collection-form');
}

async function addPerson(page, name) {
  await page.click('[data-action="open-add-people"]');
  await page.type('#add-name-input', name);
  await page.submit('#add-people-form');
  await page.click('[data-action="save-add-people"]');
}

test('6d B1 app: renaming a sample with a free place makes it a real, counted collection', async () => {
  const { page, storage } = await openSample({ realCount: 1 });
  await renameTo(page, 'Made Up Society Diwali');
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  const col = saved.collections.find((c) => c.title === 'Made Up Society Diwali');
  assert.ok(col, 'renamed');
  assert.equal(isSampleCollection(col), false);
  assert.equal(getCountedCollectionsCount(saved), 2);
  assert.equal(page.app.appContext.route.name, 'detail');
  assert.equal(page.app.appContext.route.params.id, col.id, 'the screen follows the collection');
  assert.equal(page.app.appContext.proSheetOpen, false);
});

test('6d B1 app: adding a person to a sample with a free place makes it a real, counted collection', async () => {
  const { page, storage } = await openSample({ realCount: 0 });
  await addPerson(page, 'Made Up Neighbour');
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  const col = saved.collections.find((c) => c.people.some((p) => p.name === 'Made Up Neighbour'));
  assert.ok(col, 'added');
  assert.equal(isSampleCollection(col), false);
  assert.equal(col.people.length, 3);
  assert.equal(getCountedCollectionsCount(saved), 1);
});

test('6d B1 app: with no free place, renaming or adding to a sample shows the Pro sheet and changes nothing', async () => {
  for (const act of [(p) => renameTo(p, 'Made Up Society Diwali'), (p) => addPerson(p, 'Made Up Neighbour')]) {
    const { page, storage } = await openSample({ realCount: FREE_COLLECTION_LIMIT });
    const before = storage.getItem(STORAGE_KEY);
    await act(page);
    assert.equal(page.app.appContext.proSheetOpen, true, 'the Pro sheet is open');
    assert.ok(page.find('[data-pro-limit-note]'), 'it says the free collections are in use');
    assert.ok(page.text().includes(en.sampleClaimNote), page.text());
    assert.equal(storage.getItem(STORAGE_KEY), before, 'nothing saved');
    const col = byId(page.state(), 'col_sample_diwali');
    assert.equal(col.title, en.preset_festival);
    assert.equal(col.people.length, 2);
  }
});

test('6d B1 app: with no free place, the rest of a sample still works (edit the deadline)', async () => {
  const { page, storage } = await openSample({ realCount: FREE_COLLECTION_LIMIT });
  await page.click('[data-action="open-more-sheet"]');
  await page.click('[data-action="open-edit-collection"]');
  await page.type('#edit-col-deadline', '30 October');
  await page.submit('#edit-collection-form');
  const col = byId(JSON.parse(storage.getItem(STORAGE_KEY)), 'col_sample_diwali');
  assert.equal(col.deadline, '30 October');
  assert.equal(page.app.appContext.proSheetOpen, false);
});

test('6d B1 app: a sample renamed before this version can still be renamed and extended, and never counts', async () => {
  const { page, storage } = await openSample({
    realCount: FREE_COLLECTION_LIMIT,
    samples: [sample({ title: 'Made Up Society Diwali' })]
  });
  await renameTo(page, 'Made Up Society Diwali 2026');
  await addPerson(page, 'Made Up Neighbour');
  assert.equal(page.app.appContext.proSheetOpen, false);
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  const col = byId(saved, 'col_sample_diwali');
  assert.equal(col.title, 'Made Up Society Diwali 2026');
  assert.equal(col.people.length, 3);
  assert.equal(getCountedCollectionsCount(saved), FREE_COLLECTION_LIMIT);
});

test('6d B1 app: real collections over the free limit stay fully editable (nothing is locked)', async () => {
  // Someone who had Pro and lost it (a refund) keeps every collection usable, as before.
  const storage = memoryStorage({ [STORAGE_KEY]: savedData({ realCount: 3, samples: [] }) });
  const page = await openPage({ storage, hash: '#detail/col_real_3' });
  await renameTo(page, 'Made Up Office Renamed');
  await addPerson(page, 'Made Up Colleague');
  const col = byId(JSON.parse(storage.getItem(STORAGE_KEY)), 'col_real_3');
  assert.equal(col.title, 'Made Up Office Renamed');
  assert.equal(col.people.length, 2);
  assert.equal(page.app.appContext.proSheetOpen, false);
});

test('6d B1: the new sentence is in every language', () => {
  for (const lang of ['en', 'hi', 'hinglish']) assert.equal(typeof read(lang).sampleClaimNote, 'string', lang);
});
