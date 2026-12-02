import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRealPaymentMark, trackPaymentMarked, trackPulseEvent, PULSE_EVENT_PAYMENT, PULSE_EVENTS } from '../lib/pulse-track.js';

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('pulse: payment_marked only for real collections and pending -> paid', () => {
  assert.equal(isRealPaymentMark('col_123', false), true);
  assert.equal(isRealPaymentMark('col_sample_diwali', false), false);
  assert.equal(isRealPaymentMark('col_123', true), false);
  assert.equal(isRealPaymentMark('', false), false);
});

test('pulse: tracks the event name only, and never throws', () => {
  const calls = [];
  const win = { sakredPulse: { track: (...a) => calls.push(a) } };
  assert.equal(trackPaymentMarked('col_1', false, win), true);
  assert.deepEqual(calls, [[PULSE_EVENT_PAYMENT]]);
  assert.equal(PULSE_EVENT_PAYMENT, 'payment_marked');
  assert.equal(trackPaymentMarked('col_sample_goa', false, win), false);
  assert.equal(calls.length, 1);
  assert.equal(trackPaymentMarked('col_1', false, {}), false);
  assert.equal(trackPaymentMarked('col_1', false, { sakredPulse: { track: () => { throw new Error('x'); } } }), false);
});

test('pulse: script tag with data-app="chanda", file precached, privacy page has no "no analytics" promise', () => {
  const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  assert.match(html, /<script src="\.\/pulse\.js\?v=\d+" data-app="chanda" defer><\/script>/);
  const sw = fs.readFileSync(path.join(appDir, 'sw.js'), 'utf8');
  assert.ok(sw.includes("'./pulse.js'"));
  const privacy = fs.readFileSync(path.join(appDir, 'privacy.html'), 'utf8');
  assert.ok(!/no analytics|no tracking/i.test(privacy));
  assert.ok(privacy.includes('Anonymous counts'));
});

test('pulse: trackPulseEvent fires funnel events safely', () => {
  const calls = [];
  const win = { sakredPulse: { track: (e) => calls.push(e) } };
  for (const ev of [
    PULSE_EVENTS.PAYWALL_VIEW,
    PULSE_EVENTS.BUY_TAP,
    PULSE_EVENTS.PURCHASE_OK,
    PULSE_EVENTS.WA_SENT,
    PULSE_EVENTS.HISAAB_EXPORT,
    PULSE_EVENTS.RECEIPT_SENT
  ]) {
    assert.equal(trackPulseEvent(ev, win), true);
  }
  assert.deepEqual(calls, ['paywall_view', 'buy_tap', 'purchase_ok', 'wa_sent', 'hisaab_export', 'receipt_sent']);
  assert.equal(trackPulseEvent('', win), false);
});
