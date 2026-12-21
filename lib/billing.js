// Google Play Billing for the Pro unlock, via the Digital Goods API + Payment Request.
// Only works inside the Play-installed TWA (androidbrowserhelper billing bridge); everywhere else
// every function reports "unavailable" and the app sells nothing (Play policy: no external paywall).
// A one-time, non-consumable product; entitlement is restored from listPurchases().
//
// Acknowledgement: PaymentResponse.complete('success') only closes the payment sheet. It does NOT acknowledge
// the purchase with Google, and Google refunds a purchase that is not acknowledged within 3 days. So the
// purchase token (nothing else) goes to our small server route, which acknowledges it with Google. A failed
// call never blocks the buyer: Pro is granted and the call is repeated on later starts until it succeeds.

export const PLAY_BILLING_METHOD = 'https://play.google.com/billing';
export const PRO_SKU = 'chanda_pro';
export const PLAY_PACKAGE = 'com.sakredstudio.chanda';
export const ACK_URL = 'https://shubhdate-api.mihir86-mp.workers.dev/v1/play/ack';
const ACK_DONE_KEY = 'chanda.ackDone';

export class PurchaseError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

function getWindow(w) {
  return w !== undefined ? w : typeof window !== 'undefined' ? window : null;
}

const serviceCache = new WeakMap();

async function service(w) {
  const win = getWindow(w);
  if (!win || typeof win.getDigitalGoodsService !== 'function') return null;
  if (serviceCache.has(win)) return serviceCache.get(win);
  let svc = null;
  try {
    svc = await win.getDigitalGoodsService(PLAY_BILLING_METHOD);
  } catch {
    svc = null;
  }
  if (svc) serviceCache.set(win, svc); // a miss is asked again next time
  return svc || null;
}

const canSell = new WeakSet();

/** True only when this build can really sell: Payment Request exists, the Play billing bridge answers, AND
 *  Play returns our product. A service object alone is not proof (an old build without the bridge gets one too).
 *  A yes is remembered for the session; a no is asked again. */
export function shouldAutoRetryBilling({ isPro = false, billingAvailable = false, retrying = false } = {}) {
  return !isPro && !billingAvailable && !retrying;
}

export async function isPlayBillingAvailable(w) {
  const win = getWindow(w);
  if (!win || typeof win.PaymentRequest !== 'function') return false;
  if (canSell.has(win)) return true;
  const svc = await service(w);
  if (!svc) return false;
  try {
    const details = await svc.getDetails([PRO_SKU]);
    const ok = Array.isArray(details) && details.some((x) => x && x.itemId === PRO_SKU);
    if (ok) canSell.add(win);
    return ok;
  } catch {
    return false;
  }
}

/** Is the Play billing bridge there at all (even when the product lookup failed)? Tells "you are in the
 *  Play app but Google Play did not answer" apart from "this is the website". */
export async function hasPlayBridge(w) {
  return (await service(w)) !== null;
}

/** An Android WebView (the Play app falls back to one on a phone without a usable Chrome): its user agent
 *  carries "; wv)". There the Digital Goods billing bridge never exists, so Pro cannot be bought or restored. */
export function isAndroidWebView(userAgent) {
  const ua = String(userAgent || '');
  // The browser inside Facebook, Instagram, LINE and the like is a WebView too, but there the visitor is on the
  // website, not in the Play app: they get the website's note and its Play link.
  return /Android/.test(ua) && /;\s*wv\)/.test(ua) && !/FBAN|FBAV|FB_IAB|Instagram|\bLine\//.test(ua);
}

/** What Play answered on the last price lookup (kept for debugging and tests; not shown raw to users). */
export let lastPriceLookup = null;

/** Localised Play price for the Pro SKU, or null when Play returned none. Never a made-up price:
 *  a hard-coded fallback used to make a broken billing setup look like it worked. */
export async function getProPrice(w) {
  const svc = await service(w);
  if (!svc) {
    lastPriceLookup = 'billing not available';
    return null;
  }
  try {
    const details = await svc.getDetails([PRO_SKU]);
    const d = Array.isArray(details) ? details.find((x) => x.itemId === PRO_SKU) : null;
    if (!d || !d.price) {
      lastPriceLookup = `${PRO_SKU}: not returned`;
      return null;
    }
    lastPriceLookup = `${PRO_SKU}: ${d.price.currency} ${d.price.value}`;
    return formatPrice(d.price);
  } catch (e) {
    lastPriceLookup = `${PRO_SKU}: ${(e && e.name) || 'Error'} ${(e && e.message) || ''}`.trim();
    return null;
  }
}

export function formatPrice(price) {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: price.currency, maximumFractionDigits: 2 })
      .format(Number(price.value))
      .replace(/\.00$/, '');
  } catch {
    return `${price.currency} ${price.value}`;
  }
}

/** Google Play sometimes never answers. Resolves with `fallback` after `ms`; a refusal still throws. */
function within(promise, ms, fallback) {
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([Promise.resolve(promise), late]).finally(() => clearTimeout(timer));
}
const LIST_WAIT_MS = 10000;
const CLOSE_WAIT_MS = 3000;

async function ownedProPurchases(w, waitMs = LIST_WAIT_MS) {
  const svc = await service(w);
  if (!svc) return [];
  try {
    const list = await within(svc.listPurchases(), waitMs, null);
    return Array.isArray(list) ? list.filter((p) => p && p.itemId === PRO_SKU) : [];
  } catch {
    return [];
  }
}

/**
 * What Google Play says about Pro on this account: 'owned', 'none' (Play answered and there is no purchase)
 * or 'unknown' (not in the Play app, or Play did not answer). Only a clear 'none' may ever count against a user.
 */
export async function proOwnership(w, { waitMs = LIST_WAIT_MS } = {}) {
  const svc = await service(w);
  if (!svc) return 'unknown';
  try {
    const list = await within(svc.listPurchases(), waitMs, null);
    if (!Array.isArray(list)) return 'unknown';
    return list.some((p) => p && p.itemId === PRO_SKU) ? 'owned' : 'none';
  } catch {
    return 'unknown';
  }
}

/** Pro is switched off only after Play has said "no purchase" on this many different days in a row
 *  (a refund, or Pro that was never bought). One bad answer or an offline day never locks out a buyer. */
export const PRO_MISSING_DAYS = 3;
export const PRO_MISSING_KEY = 'chanda.proMissing';

/** One step of the count. `record` is what was stored ({ n, day } or null); returns the new record and
 *  whether Pro should be switched off now. 'owned' clears the count; 'unknown' leaves it as it is. */
export function proRevokeStep(record, answer, day) {
  if (answer === 'owned') return { record: null, revoke: false };
  const r = record && typeof record === 'object' && Number.isFinite(record.n) ? record : { n: 0, day: '' };
  if (answer !== 'none') return { record: r.n ? r : null, revoke: false };
  if (r.day === day) return { record: r, revoke: false };
  const n = r.n + 1;
  return { record: { n, day }, revoke: n >= PRO_MISSING_DAYS };
}

/** Does this Google account already own Pro (reinstall / new phone)? */
export async function hasProPurchase(w) {
  return (await ownedProPurchases(w)).length > 0;
}

/** A short one-way mark of a token, so the phone can remember "this one is confirmed" without keeping the token. */
export function tokenMark(token) {
  let h = 5381;
  const t = String(token);
  for (let i = 0; i < t.length; i += 1) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}.${t.length}`;
}

function defaultStorage(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readAckDone(store) {
  try {
    const v = JSON.parse(store.getItem(ACK_DONE_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function rememberAck(store, marks) {
  if (!store || !marks.length) return;
  try {
    const all = [...new Set([...readAckDone(store), ...marks])].slice(-20);
    store.setItem(ACK_DONE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the call simply repeats on the next start */
  }
}

/** Ask our server to acknowledge the purchase with Google. True on a confirmed yes. Never throws. */
export async function acknowledgeWithServer(token, { fetchImpl, timeoutMs = 8000 } = {}) {
  const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!f || !token) return false;
  let timer = null;
  try {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const call = f(ACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pkg: PLAY_PACKAGE, sku: PRO_SKU, token: String(token) }),
      signal: ctl ? ctl.signal : undefined
    });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        if (ctl) ctl.abort();
        resolve(null);
      }, timeoutMs);
    });
    const res = await Promise.race([call, timeout]);
    if (!res || !res.ok) return false;
    const body = await res.json().catch(() => null);
    return Boolean(body && body.ok === true);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Acknowledge every Pro purchase this account owns that is not yet confirmed (runs at start and after a
 *  restore). Returns how many were confirmed now. Never throws. */
export async function acknowledgeOwned(w, { fetchImpl, storage, timeoutMs } = {}) {
  const store = defaultStorage(storage);
  const done = store ? readAckDone(store) : [];
  const fresh = [];
  for (const p of await ownedProPurchases(w)) {
    const token = p.purchaseToken;
    if (!token) continue;
    const mark = tokenMark(token);
    if (done.includes(mark) || fresh.includes(mark)) continue;
    if (await acknowledgeWithServer(token, { fetchImpl, timeoutMs })) fresh.push(mark);
  }
  rememberAck(store, fresh);
  return fresh.length;
}

/** Buy Pro inside the Play app. Resolves true once Play reports success. */
export async function buyPro(w, { fetchImpl, storage, timeoutMs, closeMs = CLOSE_WAIT_MS } = {}) {
  const win = getWindow(w);
  if (!(await isPlayBillingAvailable(w))) throw new PurchaseError('unavailable');
  const request = new win.PaymentRequest(
    [{ supportedMethods: PLAY_BILLING_METHOD, data: { sku: PRO_SKU } }],
    // Play ignores this total and uses the Console price.
    { total: { label: PRO_SKU, amount: { currency: 'INR', value: '0' } } }
  );
  let response;
  try {
    response = await request.show();
  } catch (e) {
    const err = new PurchaseError(e && e.name === 'AbortError' ? 'cancelled' : 'show_failed', e && e.message);
    err.reason = (e && e.name) || 'Error'; // shown to the buyer, so a failure is never a blank "try again"
    throw err;
  }
  const details = response.details || {};
  const token = details.purchaseToken || details.token;
  if (!token) {
    await response.complete('fail').catch(() => null);
    const err = new PurchaseError('no_token');
    err.reason = 'no purchase token';
    throw err;
  }
  // Acknowledge with Google through our server first (see the top of this file), then close the sheet.
  // The buyer has paid, so Pro is granted either way; an unconfirmed token is retried by acknowledgeOwned().
  // Google Play has returned the purchase: from here on nothing may turn into a failure for the buyer
  // (acknowledgeWithServer and rememberAck never throw).
  if (await acknowledgeWithServer(token, { fetchImpl, timeoutMs })) {
    rememberAck(defaultStorage(storage), [tokenMark(token)]);
  }
  try {
    await within(response.complete('success'), closeMs);
  } catch {
    /* the payment sheet was already closed or would not close: the purchase stands */
  }
  return true;
}
