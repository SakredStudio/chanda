// Found in the review of D17 (2026-12-21). Google Play here is made up; nothing reaches Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises'; // the page helper's own setTimeout does not keep Node 22 running
import { buyPro, proOwnership, isAndroidWebView, PRO_MISSING_KEY } from '../lib/billing.js';
import { STORAGE_KEY, createInitialState, addCollection, keepChangedSamples, needsSampleClaim } from '../lib/store.js';
import { DIGEST_CACHE, DIGEST_URL } from '../lib/notify.js';
import { openPage, memoryStorage, fakePlay } from './helpers/page.mjs';

const read = (lang) => JSON.parse(fs.readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'));
const en = read('en');
const PRESETS = ['en', 'hi', 'hinglish'].flatMap((l) => ['preset_gift', 'preset_festival', 'preset_trip'].map((k) => read(l)[k]));
const started = (extra = {}, settings = {}) =>
  memoryStorage({ [STORAGE_KEY]: JSON.stringify({ schemaVersion: 3, collections: [], settings: { lang: 'en', hasPickedLang: true, ...settings } }), ...extra });
const never = () => new Promise(() => {});
const okFetch = async () => ({ ok: true, json: async () => ({ ok: true }) });

test('a payment sheet that never closes does not keep Pro from the buyer', async () => {
  const play = fakePlay();
  const Real = play.window.PaymentRequest;
  play.window.PaymentRequest = class extends Real {
    async show() { return { ...(await super.show()), complete: never }; }
  };
  assert.equal(await buyPro(play.window, { fetchImpl: okFetch, storage: memoryStorage(), closeMs: 20 }), true);
});

test('a purchase list that never comes is "unknown", never "none"', async () => {
  const w = { getDigitalGoodsService: async () => ({ listPurchases: never, getDetails: async () => [] }) };
  assert.equal(await proOwnership(w, { waitMs: 20 }), 'unknown');
});

test('"no purchase" answers from before the purchase do not count against the new buyer', async () => {
  const storage = started({ [PRO_MISSING_KEY]: JSON.stringify({ n: 5, day: '2026-12-01' }) });
  const play = fakePlay();
  const page = await openPage({ storage, play, hash: '#/settings' });
  await page.click('[data-action="open-pro-sheet"]');
  await page.click('[data-action="buy-pro"]');
  assert.equal(storage.getItem(PRO_MISSING_KEY), null);
  play.purchases = []; // one empty answer from Play on a later start
  const again = await openPage({ storage, play, hash: '#/settings' });
  assert.equal(again.state().settings.isPro, true);
});

test('Restore turns Pro on and frees the buttons even when the phone cannot save', async () => {
  const storage = started();
  const play = fakePlay();
  const page = await openPage({ storage, play, hash: '#/settings' });
  await page.click('[data-action="open-pro-sheet"]');
  play.purchases = [{ itemId: 'chanda_pro', purchaseToken: 'made-up-token-9' }];
  storage.setItem = () => { throw new Error('The quota has been exceeded.'); };
  await page.click('[data-action="restore-pro"]');
  assert.ok(page.text().includes(en.proActive), page.text());
  assert.equal(page.state().settings.isPro, true);
});

test('a sample whose demo people were changed into real ones is kept as it is; an untouched one is not', () => {
  const people = [{ id: 'd_1', name: 'Resident 1', phone: '919811112210', status: 'paid' }, { id: 'd_2', name: 'Resident 2', phone: '919811112211', status: 'pending' }];
  const withPeople = (list) => {
    const st = memoryStorage();
    const state = addCollection(createInitialState(), { id: 'col_sample_diwali', type: 'festival', title: en.preset_festival, amountPerPersonPaise: 50000, people: list }, st);
    return needsSampleClaim(keepChangedSamples(state, PRESETS, st).collections[0]);
  };
  assert.equal(withPeople(people), true, 'the untouched demo');
  assert.equal(withPeople([{ ...people[0], name: 'Made Up Neighbour' }, people[1]]), false, 'a real name');
  assert.equal(withPeople([{ ...people[0], phone: '919000000001' }, people[1]]), false, 'a real number');
});

test('the seeded demo people in app.js are the ones store.js knows', async () => {
  const page = await openPage({ storage: started(), hash: '#/home' });
  await page.click('[data-action="seed-samples"]');
  const samples = page.state().collections;
  assert.ok(samples.length >= 2);
  const kept = keepChangedSamples(page.state(), PRESETS, memoryStorage());
  assert.ok(kept.collections.every((c) => c.sampleKept !== true));
});

test('a saved reminder left behind by an older version is cleared at the next start', async () => {
  const removed = [];
  const store = new Map([[DIGEST_URL, new Response('{}')]]);
  const cache = { put: async (k, v) => void store.set(k, v), match: async (k) => store.get(k), delete: async (k) => (removed.push(k), store.delete(k)) };
  const caches = { open: async (n) => (assert.equal(n, DIGEST_CACHE), cache), has: async () => true, delete: async (n) => (removed.push(n), store.clear(), true) };
  await openPage({ storage: started(), caches, registration: { periodicSync: { getTags: async () => [], unregister: async () => {}, register: async () => {} } }, notification: 'granted', hash: '#/settings' });
  await pause(50);
  assert.equal(store.size, 0, 'the saved reminder is gone');
});

test('the browser inside Facebook or Instagram is the website, not the Play app', () => {
  const wv = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36';
  assert.equal(isAndroidWebView(wv), true);
  assert.equal(isAndroidWebView(`${wv} [FB_IAB/FB4A;FBAV/480.0;]`), false);
  assert.equal(isAndroidWebView(`${wv} Instagram 300.0`), false);
});
