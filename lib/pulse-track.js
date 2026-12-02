// Anonymous Pulse count for Chanda (Soul approved, 26 Nov 2026). pulse.js (copied unchanged from Hearth & Camp)
// sends only { app: 'chanda', event }. This file decides when the one key event fires:
// `payment_marked`, only for a real collection (sample ids start with col_sample_) and only when a pending person
// becomes paid (changing cash/online on an already-paid person does not count). Never throws.

export const PULSE_EVENT_PAYMENT = 'payment_marked';
export const PULSE_EVENTS = {
  PAYMENT_MARKED: 'payment_marked',
  PAYWALL_VIEW: 'paywall_view',
  BUY_TAP: 'buy_tap',
  PURCHASE_OK: 'purchase_ok',
  WA_SENT: 'wa_sent',
  HISAAB_EXPORT: 'hisaab_export',
  RECEIPT_SENT: 'receipt_sent'
};

export function isRealPaymentMark(collectionId, wasPaid) {
  return Boolean(collectionId) && !String(collectionId).startsWith('col_sample_') && !wasPaid;
}

/** Track any anonymous Pulse event name. Never throws. */
export function trackPulseEvent(eventName, win = typeof window !== 'undefined' ? window : null) {
  if (!eventName || typeof eventName !== 'string') return false;
  try {
    const p = win && win.sakredPulse;
    if (!p || typeof p.track !== 'function') return false;
    p.track(eventName);
    return true;
  } catch {
    return false;
  }
}

/** Returns true when a count was handed to window.sakredPulse. */
export function trackPaymentMarked(collectionId, wasPaid, win = typeof window !== 'undefined' ? window : null) {
  if (!isRealPaymentMark(collectionId, wasPaid)) return false;
  return trackPulseEvent(PULSE_EVENT_PAYMENT, win);
}
