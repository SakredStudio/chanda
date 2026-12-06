import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_LINK, SHARE_LINE, link, buildNudgeMessage, buildSummaryText } from '../lib/wa.js';

test('wa.link: encodes Hindi Devanagari text, emojis, ampersands, and appends APP_LINK share line', () => {
  const msg = '🪔 दिवाली पूजा & प्रसाद — ₹501 बाकी हैं!';
  const url = link('+91 98765 43210', msg);

  assert.ok(url.startsWith('https://wa.me/919876543210?text='));
  const encodedPart = url.split('?text=')[1];
  // Ampersand and Devanagari must be percent-encoded in URL query
  assert.ok(encodedPart.includes('%26'), 'Expected & to be encoded as %26');
  assert.ok(!encodedPart.includes(' '), 'Expected spaces to be encoded');

  const decoded = decodeURIComponent(encodedPart);
  assert.ok(decoded.includes('🪔 दिवाली पूजा & प्रसाद — ₹501 बाकी हैं!'));
  assert.ok(decoded.endsWith(`— sent with Chanda · ${APP_LINK}`));
});

test('wa.buildNudgeMessage: builds localized Hindi, English, and Hinglish messages with growth loop footer', () => {
  const collection = {
    id: 'c1',
    type: 'festival',
    title: 'दिवाली पूजा',
    amountMode: 'perPerson',
    amountPerPersonPaise: 50100,
    people: [
      { id: 'p1', name: 'प्रिया शर्मा', status: 'paid' },
      { id: 'p2', name: 'सुनीता राव', status: 'pending' }
    ]
  };

  const hiMsg = buildNudgeMessage({
    collection,
    person: collection.people[1],
    lang: 'hi',
    vpa: 'rahul@okaxis'
  });

  assert.ok(hiMsg.includes('🪔 *दिवाली पूजा*'));
  assert.ok(hiMsg.includes('सुनीता राव'));
  assert.ok(hiMsg.includes('₹501'));
  assert.ok(hiMsg.includes('बाकी'));
  assert.ok(hiMsg.includes('rahul@okaxis'));
  assert.ok(hiMsg.endsWith(SHARE_LINE));

  const summary = buildSummaryText({ collection, lang: 'hinglish', vpa: 'rahul@okaxis' });
  assert.ok(summary.includes('✓ *Mil gaye (1):*'));
  assert.ok(summary.includes('○ *Baaki (1):*'));
  assert.ok(summary.endsWith(SHARE_LINE));
});

test('wa: no UPI ID configured -> message has no UPI line and app.js has no fallback VPA', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const collection = {
    id: 'c2',
    type: 'gift',
    title: 'Office Farewell',
    amountMode: 'perPerson',
    amountPerPersonPaise: 20000,
    people: [{ id: 'p1', name: 'Amit Kumar', status: 'pending' }]
  };
  const msg = buildNudgeMessage({ collection, person: collection.people[0], lang: 'en', vpa: '' });
  assert.ok(!msg.includes('UPI:'), 'nudge must not invent a UPI line when none is configured');
  assert.ok(!msg.includes('@'), 'nudge must not contain any VPA when none is configured');

  const appJs = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app.js'),
    'utf8'
  );
  const fallbackVpa = appJs.match(/\|\|\s*'[^']*@[^']*'/g);
  assert.equal(fallbackVpa, null, `app.js must never fall back to a hard-coded UPI ID: ${fallbackVpa}`);
});

test('wa: APP_LINK points directly to Google Play Store listing', () => {
  assert.equal(APP_LINK, 'https://play.google.com/store/apps/details?id=com.sakredstudio.chanda');
  assert.ok(SHARE_LINE.includes('play.google.com/store/apps/details?id=com.sakredstudio.chanda'));
});

test('wa R2.2: non-INR collection formats reminder and summary text in collection currency with zero ₹', () => {
  const usdCol = {
    id: 'c_usd',
    type: 'trip',
    title: 'Tahoe Cabin',
    currency: 'USD',
    amountMode: 'perPerson',
    amountPerPersonPaise: 5000, // $50
    people: [
      { id: 'p1', name: 'Sam', status: 'paid' },
      { id: 'p2', name: 'Mia', status: 'partial', paidPaise: 2000 }
    ]
  };
  const msg = buildNudgeMessage({ collection: usdCol, person: usdCol.people[1], personIndex: 1, lang: 'en', vpa: '' });
  assert.ok(msg.includes('$30'), `Expected $30 remaining in nudge, got: ${msg}`);
  assert.ok(msg.includes('$70'), `Expected $70 collected in nudge, got: ${msg}`);
  assert.ok(!msg.includes('₹'), 'USD nudge must not contain ₹');

  const summary = buildSummaryText({ collection: usdCol, lang: 'en', vpa: '' });
  assert.ok(summary.includes('$70 / $100'));
  assert.ok(summary.includes('$20 / $50'));
  assert.ok(!summary.includes('₹'), 'USD summary must not contain ₹');
});

test('wa R2.3: non-INR collection uses paymentDetails and never emits UPI or VPA even if vpa is passed', () => {
  const cadCol = {
    id: 'c_cad',
    type: 'trip',
    title: 'Niagara Trip',
    currency: 'CAD',
    paymentDetails: 'Interac e-Transfer: rahul@example.com',
    amountMode: 'perPerson',
    amountPerPersonPaise: 4000,
    people: [{ id: 'p1', name: 'Sam', status: 'pending' }]
  };
  const nudge = buildNudgeMessage({
    collection: cadCol,
    person: cadCol.people[0],
    lang: 'en',
    vpa: 'rahul@okaxis'
  });
  assert.ok(nudge.includes('Interac e-Transfer: rahul@example.com'));
  assert.ok(!nudge.includes('UPI:'), 'non-INR nudge must never include UPI:');
  assert.ok(!nudge.includes('rahul@okaxis'), 'non-INR nudge must never include INR VPA');

  const summary = buildSummaryText({ collection: cadCol, lang: 'en', vpa: 'rahul@okaxis' });
  assert.ok(summary.includes('Interac e-Transfer: rahul@example.com'));
  assert.ok(!summary.includes('UPI:'));
  assert.ok(!summary.includes('rahul@okaxis'));
});
