// Anonymous Pulse count for Chanda (Soul approved, 26 Nov 2026). pulse.js (copied unchanged from Hearth & Camp)
// sends only { app: 'chanda', event }. This file decides when the one key event fires:
// `payment_marked`, only for a real collection (sample ids start with col_sample_) and only when a pending person
// becomes paid (changing cash/online on an already-paid person does not count). Never throws.

export const PULSE_EVENT_PAYMENT = 'payment_marked';

export function isRealPaymentMark(collectionId, wasPaid) {
  return Boolean(collectionId) && !String(collectionId).startsWith('col_sample_') && !wasPaid;
}

/** Returns true when a count was handed to window.sakredPulse. */
export function trackPaymentMarked(collectionId, wasPaid, win = typeof window !== 'undefined' ? window : null) {
  if (!isRealPaymentMark(collectionId, wasPaid)) return false;
  try {
    const p = win && win.sakredPulse;
    if (!p || typeof p.track !== 'function') return false;
    p.track(PULSE_EVENT_PAYMENT);
    return true;
  } catch {
    return false;
  }
}
