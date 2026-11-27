import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_VERSION, FEEDBACK_EMAIL, feedbackHref, whatsNewAction } from '../lib/whatsnew.js';

test('feedback link: existing contact email, version in the subject', () => {
  assert.equal(FEEDBACK_EMAIL, 'sakredfamily@gmail.com');
  const href = feedbackHref('1.2', 'hi');
  assert.ok(href.startsWith('mailto:sakredfamily@gmail.com?subject='));
  assert.ok(decodeURIComponent(href).includes('Chanda Collector feedback v1.2'));
  assert.ok(decodeURIComponent(href).includes('v1.2 · hi'));
});

test('what is new: never on a first run, once per version for returning users', () => {
  assert.equal(whatsNewAction({ settings: {}, collections: [] }), 'stamp');
  assert.equal(whatsNewAction({ settings: { hasPickedLang: true }, collections: [] }), 'show');
  assert.equal(whatsNewAction({ settings: {}, collections: [{ id: 'c' }] }), 'show');
  assert.equal(whatsNewAction({ settings: { hasPickedLang: true, whatsNewSeen: APP_VERSION } }), 'none');
  assert.equal(whatsNewAction({ settings: { hasPickedLang: true, whatsNewSeen: '1.1' } }), 'show');
});
