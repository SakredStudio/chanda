// D17 6a, review finding B2: after Google Play returned a purchase, nothing may tell the buyer that it failed.
// The tests press the real buy button of app.js on a stand-in page (tests/helpers/page.mjs) with a made-up
// Google Play. Nothing here reaches Google or the purchase confirmation server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buyPro, PRO_SKU } from '../lib/billing.js';
import { STORAGE_KEY } from '../lib/store.js';
import { openPage, memoryStorage, fakePlay } from './helpers/page.mjs';

const en = JSON.parse(fs.readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8'));

function startedStorage(extra = {}) {
  return memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ schemaVersion: 3, collections: [], settings: { lang: 'en', hasPickedLang: true } }),
    ...extra
  });
}

async function openProSheet(options) {
  const page = await openPage({ hash: '#/settings', ...options });
  await page.click('[data-action="open-pro-sheet"]');
  return page;
}

const savedIsPro = (storage) => JSON.parse(storage.getItem(STORAGE_KEY)).settings.isPro;

test('6a B2: buyPro answers "bought" when closing the payment sheet fails after Google Play returned a token', async () => {
  const play = fakePlay({ complete: 'reject' });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ ok: true }) };
  };
  assert.equal(await buyPro(play.window, { fetchImpl, storage: memoryStorage() }), true);
  assert.deepEqual(play.completed, ['success']);
  assert.equal(calls.length, 1); // the token still went to the confirmation server, once
});

test('6a B2: the buyer who paid sees "Pro is active", never "did not go through", when closing the sheet fails', async () => {
  const storage = startedStorage();
  const play = fakePlay({ complete: 'reject' });
  const page = await openProSheet({ storage, play });
  assert.ok(page.find('[data-action="buy-pro"]'), 'the buy button shows, because Play returned the product');

  await page.click('[data-action="buy-pro"]');

  assert.equal(play.shown, 1);
  assert.ok(page.text().includes(en.proActive), page.text());
  assert.ok(!page.text().includes(en.purchaseFailed));
  assert.ok(!page.text().includes('Google Play said'));
  assert.equal(page.find('[data-action="buy-pro"]'), null, 'no second buy button for someone who has paid');
  assert.equal(page.state().settings.isPro, true);
  assert.equal(savedIsPro(storage), true);

  // After a reload Pro is still on.
  const again = await openPage({ storage, play, hash: '#/settings' });
  assert.equal(again.state().settings.isPro, true);
  assert.equal(again.find('[data-action="open-pro-sheet"]'), null);
});

test('6a B2: the buyer who paid is not told it failed when the confirmation server cannot be reached', async () => {
  for (const ack of ['500', 'throw']) {
    const storage = startedStorage();
    const play = fakePlay({ complete: 'reject' });
    const page = await openProSheet({ storage, play, ack });
    await page.click('[data-action="buy-pro"]');
    assert.ok(page.text().includes(en.proActive), `${ack}: ${page.text()}`);
    assert.ok(!page.text().includes(en.purchaseFailed));
    assert.equal(savedIsPro(storage), true);
    assert.equal(storage.getItem('chanda.ackDone'), null, 'not confirmed yet, so the next start asks the server again');
  }
});

test('6a B2: the buyer who paid is not told it failed when the phone cannot save just then', async () => {
  const storage = startedStorage();
  const play = fakePlay();
  const page = await openProSheet({ storage, play });
  // The phone's storage is full from now on.
  const realSet = storage.setItem;
  storage.setItem = () => {
    const e = new Error('The quota has been exceeded.');
    e.name = 'QuotaExceededError';
    throw e;
  };

  await page.click('[data-action="buy-pro"]');

  assert.ok(page.text().includes(en.proActive), page.text());
  assert.ok(!page.text().includes(en.purchaseFailed));
  assert.equal(page.state().settings.isPro, true, 'Pro is on for this visit');

  // Storage works again: the next start gets Pro back from Google Play's purchase list, as before.
  storage.setItem = realSet;
  const again = await openPage({ storage, play, hash: '#/settings' });
  assert.equal(again.state().settings.isPro, true);
  assert.equal(savedIsPro(storage), true);
});

test('6a B2: a normal purchase still turns Pro on and confirms the token once', async () => {
  const storage = startedStorage();
  const play = fakePlay();
  const page = await openProSheet({ storage, play });
  await page.click('[data-action="buy-pro"]');
  assert.ok(page.text().includes(en.proActive));
  assert.equal(savedIsPro(storage), true);
  assert.deepEqual(play.completed, ['success']);
  assert.deepEqual(page.ackCalls, [{ pkg: 'com.sakredstudio.chanda', sku: PRO_SKU, token: 'made-up-token-1' }]);
  assert.ok(storage.getItem('chanda.ackDone'));
});

// The limits of the hand-off: Pro turns on only when Google Play returned a purchase. These held before the
// fix and must keep holding.
test('6a B2: no purchase from Google Play means no Pro: sheet closed, Play refused, payment not completed', async () => {
  for (const [show, words] of [
    ['abort', en.purchaseCancelled],
    ['error', en.purchaseFailed],
    ['no_token', en.purchaseFailed]
  ]) {
    const storage = startedStorage();
    const play = fakePlay({ show });
    play.purchases = []; // Google Play lists no purchase
    const page = await openProSheet({ storage, play });
    await page.click('[data-action="buy-pro"]');
    assert.ok(page.text().includes(words), `${show}: ${page.text()}`);
    assert.ok(!page.text().includes(en.proActive), show);
    assert.equal(page.state().settings.isPro, false, show);
    assert.equal(savedIsPro(storage), false, show);
    assert.deepEqual(page.ackCalls, [], `${show}: nothing goes to the confirmation server`);
    assert.ok(page.find('[data-action="buy-pro"]'), `${show}: the buy button is still there`);
    // And a reload does not turn it on either.
    const again = await openPage({ storage, play, hash: '#/settings' });
    assert.equal(again.state().settings.isPro, false, show);
  }
});

// D17 6a, review finding B5: Restore tells "Google Play found no purchase" apart from "Google Play did not answer".
test('6a B5: Restore says "Google Play did not answer", not "no purchase found", when Play does not answer', async () => {
  const storage = startedStorage();
  const play = fakePlay();
  const page = await openProSheet({ storage, play });
  play.purchases = 'error'; // from now on Google Play does not answer the purchase list
  await page.click('[data-action="restore-pro"]');
  assert.ok(page.text().includes(en.playNoAnswer), page.text());
  assert.ok(!page.text().includes(en.noPurchaseFound));
  assert.equal(page.state().settings.isPro, false);
  assert.equal(savedIsPro(storage), false);
});

test('6a B5: Restore still says "no purchase found" when Play answers with no purchase, and turns Pro on for a buyer', async () => {
  const storage = startedStorage();
  const play = fakePlay();
  const page = await openProSheet({ storage, play });
  await page.click('[data-action="restore-pro"]');
  assert.ok(page.text().includes(en.noPurchaseFound), page.text());
  assert.ok(!page.text().includes(en.playNoAnswer));
  assert.equal(savedIsPro(storage), false);

  play.purchases = [{ itemId: PRO_SKU, purchaseToken: 'made-up-token-2' }];
  await page.click('[data-action="restore-pro"]');
  assert.ok(page.text().includes(en.proActive), page.text());
  assert.equal(savedIsPro(storage), true);
  assert.deepEqual(page.ackCalls, [{ pkg: 'com.sakredstudio.chanda', sku: PRO_SKU, token: 'made-up-token-2' }]);
});

test('6a B5: a Pro user is not switched off by a start where Play does not answer', async () => {
  const storage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ schemaVersion: 3, collections: [], settings: { lang: 'en', hasPickedLang: true, isPro: true } })
  });
  const play = fakePlay({ purchases: 'error' });
  const page = await openPage({ storage, play, hash: '#/settings' });
  assert.equal(page.state().settings.isPro, true);
  assert.equal(savedIsPro(storage), true);
});
