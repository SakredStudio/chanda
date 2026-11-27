// Chanda Collector: the one rating card, copied from Bonrapi (kilat/app/lib/nudges.js), product polish 2026-11-25.
//   Inside the Play-installed app only, after the organiser has marked real payments over a week,
//   show one plain card with a "Rate on Google Play" link. Never a "do you like it?" question first,
//   never a reward for rating (Play policy). "Later" hides it for 30 days; rating hides it for good.
// Sample collections (ids starting col_sample_) never count. Pure functions; `now` is injectable for tests.

export const RATE_MIN_PAYMENTS = 3;
export const RATE_MIN_DAYS = 7;
export const RATE_SNOOZE_DAYS = 30;

const DAY_MS = 24 * 3600 * 1000;

/** Whole days from an ISO date/datetime to `now` (null when unparseable). */
export function daysSince(iso, now = new Date()) {
  const t = Date.parse(String(iso || ''));
  if (Number.isNaN(t)) return null;
  return Math.floor((now.getTime() - t) / DAY_MS);
}

/** Real (non-sample) payments marked, and the date of the first one. */
export function paymentStats(state) {
  let payments = 0;
  let firstPaidAt = null;
  for (const p of Array.isArray(state?.payments) ? state.payments : []) {
    if (!p || String(p.collectionId || '').startsWith('col_sample_')) continue;
    payments += 1;
    const d = String(p.paidAt || '');
    if (!Number.isNaN(Date.parse(d)) && (!firstPaidAt || d < firstPaidAt)) firstPaidAt = d;
  }
  return { payments, firstPaidAt };
}

export function rateNudgeDue(state, now = new Date(), { inPlayApp = false } = {}) {
  if (!inPlayApp) return false;
  const n = state?.settings?.nudges || {};
  if (n.rate === 'done') return false;
  const snoozed = daysSince(n.rateSnoozedAt, now);
  if (snoozed !== null && snoozed < RATE_SNOOZE_DAYS) return false;
  const { payments, firstPaidAt } = paymentStats(state);
  if (payments < RATE_MIN_PAYMENTS) return false;
  const used = daysSince(firstPaidAt, now);
  return used !== null && used >= RATE_MIN_DAYS;
}
