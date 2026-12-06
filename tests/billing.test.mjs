import test from 'node:test';
import assert from 'node:assert/strict';
import { isPlayBillingAvailable, getProPrice, hasProPurchase, buyPro, PRO_SKU } from '../lib/billing.js';
import * as billing from '../lib/billing.js';

function fakeWindow({ purchases = [], showResult = 'ok' } = {}) {
  const completed = [];
  const svc = {
    getDetails: async (ids) => ids.map((itemId) => ({ itemId, price: { currency: 'INR', value: '149.00' } })),
    listPurchases: async () => purchases
  };
  class PaymentRequest {
    constructor(methods) { this.sku = methods[0].data.sku; }
    async show() {
      if (showResult === 'abort') { const e = new Error('user closed'); e.name = 'AbortError'; throw e; }
      return { details: { purchaseToken: 'tok_' + this.sku }, complete: async (r) => { completed.push(r); } };
    }
  }
  return { win: { getDigitalGoodsService: async () => svc, PaymentRequest }, completed };
}

test('billing: unavailable outside the Play TWA (no window / no bridge)', async () => {
  assert.equal(await isPlayBillingAvailable(null), false);
  assert.equal(await isPlayBillingAvailable({}), false);
  assert.equal(await getProPrice({}), null);
  assert.equal(await hasProPurchase({}), false);
  await assert.rejects(buyPro({}), (e) => e.code === 'unavailable');
});

test('billing: price from Play, restore from listPurchases, buy closes the sheet with complete(success)', async () => {
  const { win, completed } = fakeWindow({ purchases: [{ itemId: PRO_SKU, purchaseToken: 'x' }] });
  assert.equal(await isPlayBillingAvailable(win), true);
  assert.equal(await getProPrice(win), '₹149');
  assert.equal(await hasProPurchase(win), true);
  assert.equal(await buyPro(win, { fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) }), storage: { getItem: () => null, setItem: () => {} } }), true);
  assert.deepEqual(completed, ['success']);
});

test('billing: user cancel surfaces as code "cancelled"', async () => {
  const { win } = fakeWindow({ showResult: 'abort' });
  await assert.rejects(buyPro(win), (e) => e.code === 'cancelled');
});

test('billing: no made-up price when Play returns nothing or fails', async () => {
  const empty = { getDigitalGoodsService: async () => ({ getDetails: async () => [], listPurchases: async () => [] }), PaymentRequest: class {} };
  assert.equal(await getProPrice(empty), null);
  assert.equal(billing.lastPriceLookup, PRO_SKU + ': not returned');
  const failing = { getDigitalGoodsService: async () => ({ getDetails: async () => { const e = new Error('clientAppUnavailable'); e.name = 'OperationError'; throw e; }, listPurchases: async () => [] }), PaymentRequest: class {} };
  assert.equal(await getProPrice(failing), null);
  assert.equal(billing.lastPriceLookup, PRO_SKU + ': OperationError clientAppUnavailable');
});

// ---- 2026-11-29: real availability check + acknowledgement with Google ----

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}
function fakeFetch(mode, calls = []) {
  return async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (mode === 'throw') throw new Error('offline');
    if (mode === 'hang') return new Promise(() => {});
    if (mode === '500') return { ok: false, json: async () => ({ ok: false }) };
    return { ok: true, json: async () => ({ ok: true }) };
  };
}

test('billing: a service object alone is not proof; getDetails must return the product', async () => {
  const base = { PaymentRequest: class {} };
  const empty = { ...base, getDigitalGoodsService: async () => ({ getDetails: async () => [], listPurchases: async () => [] }) };
  const rejecting = { ...base, getDigitalGoodsService: async () => ({ getDetails: async () => { throw new Error('nope'); }, listPurchases: async () => [] }) };
  const other = { ...base, getDigitalGoodsService: async () => ({ getDetails: async () => [{ itemId: 'something_else' }], listPurchases: async () => [] }) };
  for (const win of [empty, rejecting, other]) {
    assert.equal(await isPlayBillingAvailable(win), false);
    assert.equal(await billing.hasPlayBridge(win), true); // still "inside the Play app"
    await assert.rejects(buyPro(win), (e) => e.code === 'unavailable');
  }
});

test('billing: a no is asked again, a yes is remembered', async () => {
  let ready = false;
  let lookups = 0;
  const win = {
    PaymentRequest: class {},
    getDigitalGoodsService: async () => ({
      getDetails: async () => { lookups += 1; return ready ? [{ itemId: PRO_SKU, price: { currency: 'INR', value: '149' } }] : []; },
      listPurchases: async () => []
    })
  };
  assert.equal(await isPlayBillingAvailable(win), false);
  ready = true;
  assert.equal(await isPlayBillingAvailable(win), true);
  const before = lookups;
  assert.equal(await isPlayBillingAvailable(win), true);
  assert.equal(lookups, before);
});

test('billing: a missing bridge is not cached for the session', async () => {
  let up = false;
  const svc = { getDetails: async (ids) => ids.map((itemId) => ({ itemId, price: { currency: 'INR', value: '149' } })), listPurchases: async () => [] };
  const win = { PaymentRequest: class {}, getDigitalGoodsService: async () => { if (!up) throw new Error('not yet'); return svc; } };
  assert.equal(await isPlayBillingAvailable(win), false);
  up = true;
  assert.equal(await isPlayBillingAvailable(win), true);
});

test('billing: buy sends the token to the server before closing the sheet, and remembers the yes', async () => {
  const { win, completed } = fakeWindow();
  const calls = [];
  const storage = memStorage();
  assert.equal(await buyPro(win, { fetchImpl: fakeFetch('ok', calls), storage }), true);
  assert.deepEqual(completed, ['success']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, billing.ACK_URL);
  assert.deepEqual(calls[0].body, { pkg: 'com.sakredstudio.chanda', sku: PRO_SKU, token: 'tok_' + PRO_SKU });
  const saved = storage.getItem('chanda.ackDone');
  assert.ok(saved.includes(billing.tokenMark('tok_' + PRO_SKU)));
  assert.ok(!saved.includes('tok_')); // only a mark of the token is kept, never the token
});

test('billing: the buyer still gets Pro when the server cannot be reached (500, offline, timeout)', async () => {
  for (const mode of ['500', 'throw', 'hang']) {
    const { win, completed } = fakeWindow();
    const storage = memStorage();
    assert.equal(await buyPro(win, { fetchImpl: fakeFetch(mode), storage, timeoutMs: 20 }), true);
    assert.deepEqual(completed, ['success']);
    assert.equal(storage.getItem('chanda.ackDone'), null); // not confirmed, so it is retried at the next start
  }
});

test('billing: acknowledgeOwned retries until confirmed, then stops calling', async () => {
  const { win } = fakeWindow({ purchases: [{ itemId: PRO_SKU, purchaseToken: 'tok_owned' }, { itemId: 'other', purchaseToken: 'x' }] });
  const storage = memStorage();
  assert.equal(await billing.acknowledgeOwned(win, { fetchImpl: fakeFetch('throw'), storage }), 0);
  const calls = [];
  assert.equal(await billing.acknowledgeOwned(win, { fetchImpl: fakeFetch('ok', calls), storage }), 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.token, 'tok_owned');
  assert.equal(await billing.acknowledgeOwned(win, { fetchImpl: fakeFetch('ok', calls), storage }), 0);
  assert.equal(calls.length, 1);
});

test('billing: a failed purchase carries the reason Google Play gave', async () => {
  const svc = { getDetails: async (ids) => ids.map((itemId) => ({ itemId, price: { currency: 'INR', value: '149' } })), listPurchases: async () => [] };
  class PaymentRequest { async show() { const e = new Error('bridge missing'); e.name = 'NotSupportedError'; throw e; } }
  await assert.rejects(buyPro({ getDigitalGoodsService: async () => svc, PaymentRequest }), (e) => e.code === 'show_failed' && e.reason === 'NotSupportedError');
});

test('billing: no typed-in price anywhere; the only price shown is the one Google Play returns', async () => {
  assert.equal(billing.FALLBACK_DISPLAY_PRICE, undefined);
  const { readFile } = await import('node:fs/promises');
  const files = ['app.js', 'lib/billing.js', 'index.html', 'i18n/en.json', 'i18n/hi.json', 'i18n/hinglish.json'];
  for (const f of files) {
    const src = await readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/₹\s?(99|149)\b/.test(src), `${f} must not contain a hard-coded Pro price`);
  }
});

test('billing: shouldAutoRetryBilling triggers once when not Pro, not available, and not already retrying', () => {
  assert.equal(billing.shouldAutoRetryBilling({ isPro: false, billingAvailable: false, retrying: false }), true);
  assert.equal(billing.shouldAutoRetryBilling({ isPro: true, billingAvailable: false, retrying: false }), false);
  assert.equal(billing.shouldAutoRetryBilling({ isPro: false, billingAvailable: true, retrying: false }), false);
  assert.equal(billing.shouldAutoRetryBilling({ isPro: false, billingAvailable: false, retrying: true }), false);
});
