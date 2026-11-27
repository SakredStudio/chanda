import test from 'node:test';
import assert from 'node:assert/strict';
import { rateNudgeDue, paymentStats, RATE_SNOOZE_DAYS } from '../lib/nudges.js';

const now = new Date('2026-11-25T12:00:00Z');
const pay = (collectionId, paidAt) => ({ collectionId, personId: 'p', paidAt });
const state = (payments, nudges) => ({ payments, settings: { nudges } });
const real = [pay('col_1', '2026-11-10T10:00:00Z'), pay('col_1', '2026-11-12T10:00:00Z'), pay('col_2', '2026-11-20T10:00:00Z')];

test('rating card: never outside the Play app', () => {
  assert.equal(rateNudgeDue(state(real), now, { inPlayApp: false }), false);
  assert.equal(rateNudgeDue(state(real), now), false);
});

test('rating card: after 3 real payments over 7+ days, inside the Play app', () => {
  assert.equal(rateNudgeDue(state(real), now, { inPlayApp: true }), true);
});

test('rating card: not before 3 payments or before 7 days', () => {
  assert.equal(rateNudgeDue(state(real.slice(0, 2)), now, { inPlayApp: true }), false);
  const fresh = [pay('col_1', '2026-11-22T10:00:00Z'), pay('col_1', '2026-11-23T10:00:00Z'), pay('col_1', '2026-11-24T10:00:00Z')];
  assert.equal(rateNudgeDue(state(fresh), now, { inPlayApp: true }), false);
});

test('rating card: sample collections never count', () => {
  const samples = [pay('col_sample_farewell', '2026-10-01T10:00:00Z'), pay('col_sample_farewell', '2026-10-01T10:00:00Z'), pay('col_sample_x', '2026-10-01T10:00:00Z')];
  assert.deepEqual(paymentStats(state(samples)), { payments: 0, firstPaidAt: null });
  assert.equal(rateNudgeDue(state(samples), now, { inPlayApp: true }), false);
});

test('rating card: "Later" snoozes 30 days, "Rate" ends it', () => {
  const snoozedAt = new Date(now.getTime() - (RATE_SNOOZE_DAYS - 1) * 86400000).toISOString();
  assert.equal(rateNudgeDue(state(real, { rateSnoozedAt: snoozedAt }), now, { inPlayApp: true }), false);
  const longAgo = new Date(now.getTime() - (RATE_SNOOZE_DAYS + 1) * 86400000).toISOString();
  assert.equal(rateNudgeDue(state(real, { rateSnoozedAt: longAgo }), now, { inPlayApp: true }), true);
  assert.equal(rateNudgeDue(state(real, { rate: 'done' }), now, { inPlayApp: true }), false);
});
