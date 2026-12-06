// Chanda version + feedback link + one "what's new" line per version (product polish Job 6, 2026-11-26).
// Feedback = a plain mailto to the existing store contact (same address as privacy.html), with the version in
// the subject, like Bonrapi (kilat/app/app.js FEEDBACK_EMAIL). Nothing is sent by the app itself.
// "What's new" shows once per version, never on a first run, and hides when dismissed.

export const APP_VERSION = '1.4';
export const FEEDBACK_EMAIL = 'sakredfamily@gmail.com';

/** mailto: link with the app version (and language) so replies can be matched to a build. */
export function feedbackHref(version = APP_VERSION, lang = 'en') {
  const subject = `Chanda Collector feedback v${version}`;
  const body = `\n\n---\nChanda Collector v${version} · ${lang}`;
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Someone who used the app before this version (picked a language or made a collection). */
export function hasUsedBefore(state) {
  const s = state?.settings || {};
  return Boolean(s.hasPickedLang) || (Array.isArray(state?.collections) && state.collections.length > 0);
}

/**
 * What to do at start-up:
 *  'show'  = returning user who has not seen this version's line yet,
 *  'stamp' = first run (or nothing to show): silently record the version so the line never shows,
 *  'none'  = already seen.
 */
export function whatsNewAction(state, version = APP_VERSION) {
  const seen = state?.settings?.whatsNewSeen;
  if (seen === version) return 'none';
  if (!seen && !hasUsedBefore(state)) return 'stamp';
  return 'show';
}
