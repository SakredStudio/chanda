// D17 6b, review finding B4: "Delete all data" clears the reminder snapshot, the periodic notification and
// every chanda.* key except language, theme and the purchase state, and keeps Pro for a buyer.
// The tests press the real buttons of app.js on a stand-in page (tests/helpers/page.mjs). No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, addCollection, wipeAllData, STORAGE_KEY } from '../lib/store.js';
import { PRO_MISSING_KEY } from '../lib/billing.js';
import { DIGEST_CACHE, DIGEST_URL, PERIODIC_TAG } from '../lib/notify.js';
import { openPage, memoryStorage, fakeCaches, fakeRegistration, fakePlay } from './helpers/page.mjs';

const ACK_DONE_KEY = 'chanda.ackDone'; // lib/billing.js keeps the confirmed purchase marks here

/** Saved data in today's format: one collection with two people still to pay, reminder on. */
function savedState({ isPro }) {
  const scratch = memoryStorage();
  let state = createInitialState();
  state = addCollection(
    state,
    {
      id: 'col_made_up_1',
      type: 'festival',
      title: 'Made Up Temple Diwali',
      amountMode: 'perPerson',
      amountPerPersonPaise: 50100,
      people: [
        { id: 'p1', name: 'Asha Example', phone: '919800000001' },
        { id: 'p2', name: 'Ravi Example', phone: '919800000002' }
      ]
    },
    scratch
  );
  state.settings = { ...state.settings, lang: 'hi', hasPickedLang: true, theme: 'dark', isPro, reminderEnabled: true, vpa: 'madeup@upi' };
  return JSON.stringify(state);
}

async function openWithReminder({ isPro, play }) {
  const storage = memoryStorage({
    [STORAGE_KEY]: savedState({ isPro }),
    [ACK_DONE_KEY]: JSON.stringify(['abc.15']),
    [PRO_MISSING_KEY]: JSON.stringify({ n: 1, day: '2026-12-20' }),
    'chanda.someOldKey': 'left behind by an older version',
    sakred_ios_hint_closed: '1'
  });
  const session = memoryStorage({ 'chanda.nudged.col_made_up_1': JSON.stringify(['p1']), 'chanda.playBannerDismissed': '1' });
  const caches = fakeCaches();
  const registration = fakeRegistration();
  const page = await openPage({
    storage,
    session,
    caches,
    registration,
    notification: 'granted',
    referrer: 'android-app://com.sakredstudio.chanda',
    play,
    hash: '#/settings'
  });
  return { page, storage, session, caches, registration };
}

async function digestInCache(caches) {
  const store = caches.stores.get(DIGEST_CACHE);
  return Boolean(store && store.has(DIGEST_URL));
}

async function wipe(page) {
  await page.click('[data-action="ask-wipe-all"]');
  await page.click('[data-action="confirm-ok"]');
}

test('6b B4: Delete all data clears the reminder snapshot and the periodic notification', async () => {
  const { page, caches, registration } = await openWithReminder({ isPro: false });
  // The reminder really is on before the wipe.
  assert.equal(await digestInCache(caches), true, 'the reminder snapshot is written');
  assert.ok(registration.tags.has(PERIODIC_TAG), 'the periodic notification is registered');

  await wipe(page);

  assert.equal(page.state().collections.length, 0);
  assert.equal(await digestInCache(caches), false, 'no snapshot left for the service worker to show');
  assert.equal(registration.tags.has(PERIODIC_TAG), false, 'no periodic notification left');
});

test('6b B4: Delete all data removes every chanda.* key but language, theme and the purchase state', async () => {
  const { page, storage, session } = await openWithReminder({ isPro: false });
  await wipe(page);

  assert.deepEqual(storage.keys().filter((k) => k.startsWith('chanda.')).sort(), [ACK_DONE_KEY, PRO_MISSING_KEY, STORAGE_KEY].sort());
  assert.equal(storage.getItem(ACK_DONE_KEY), JSON.stringify(['abc.15']));
  assert.equal(storage.getItem(PRO_MISSING_KEY), JSON.stringify({ n: 1, day: '2026-12-20' }));
  assert.equal(storage.getItem('sakred_ios_hint_closed'), '1', 'not a chanda.* key: left as it is');
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.equal(saved.collections.length, 0);
  assert.equal(saved.settings.lang, 'hi');
  assert.equal(saved.settings.theme, 'dark');
  assert.equal(saved.settings.vpa, '');
  assert.notEqual(saved.settings.reminderEnabled, true);
  assert.equal(saved.settings.isPro, false, 'someone who never bought does not get Pro');
  assert.deepEqual(session.keys().filter((k) => k.startsWith('chanda.')).sort(), ['chanda.inPlayApp']);
});

test('6b B4: a Pro buyer keeps Pro after Delete all data, also after a reload', async () => {
  const play = fakePlay({ purchases: [{ itemId: 'chanda_pro', purchaseToken: 'made-up-token-3' }] });
  const { page, storage } = await openWithReminder({ isPro: true, play });
  await wipe(page);

  assert.equal(page.state().settings.isPro, true);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).settings.isPro, true);
  assert.equal(page.find('[data-action="open-pro-sheet"]'), null, 'no Unlock button for a buyer');

  const again = await openPage({ storage, play, hash: '#/settings' });
  assert.equal(again.state().settings.isPro, true);
});

test('6b B4: wipeAllData keeps Pro and the purchase keys on storage without a key list', () => {
  const map = new Map();
  const st = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  st.setItem(STORAGE_KEY, savedState({ isPro: true }));
  st.setItem(ACK_DONE_KEY, '["x.1"]');
  const state = wipeAllData(JSON.parse(st.getItem(STORAGE_KEY)), st);
  assert.equal(state.settings.isPro, true);
  assert.equal(state.collections.length, 0);
  assert.equal(st.getItem(ACK_DONE_KEY), '["x.1"]');
});
