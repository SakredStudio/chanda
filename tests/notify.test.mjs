import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDigestSnapshot,
  buildDigestText,
  canNotify,
  reminderSwitchVisible,
  nextReminderAt,
  isQuietHour,
  scheduleInAppReminder
} from '../lib/notify.js';

const people = (paid, pending) => [
  ...Array.from({ length: paid }, (_, i) => ({ id: `a${i}`, name: `Paid ${i}`, status: 'paid' })),
  ...Array.from({ length: pending }, (_, i) => ({ id: `b${i}`, name: `Pending ${i}`, status: 'pending' }))
];

test('digest: one collection reads "5 people still pending for Diwali chanda"', () => {
  const state = { collections: [{ id: 'c1', title: 'Diwali chanda', people: people(3, 5) }, { id: 'c2', title: 'Done', people: people(4, 0) }] };
  const snap = buildDigestSnapshot(state, 'en');
  assert.equal(snap.totalPending, 5);
  assert.equal(snap.collectionCount, 1);
  assert.deepEqual(buildDigestText(snap), { title: '5 people still pending for Diwali chanda', body: '' });
  assert.ok(!JSON.stringify(snap).includes('Pending 0'), 'no member names in the snapshot');
});

test('digest: several collections, samples and archived skipped, Hinglish text', () => {
  const state = {
    collections: [
      { id: 'c1', title: 'Diwali chanda', people: people(0, 5) },
      { id: 'c2', title: 'Office gift', people: people(1, 3) },
      { id: 'col_sample_diwali', title: 'Sample', people: people(0, 9) },
      { id: 'c3', title: 'Old', status: 'archived', people: people(0, 2) }
    ]
  };
  const text = buildDigestText(buildDigestSnapshot(state, 'en'));
  assert.equal(text.title, '8 people still pending in 2 collections');
  assert.equal(text.body, 'Diwali chanda: 5 · Office gift: 3');
  assert.equal(buildDigestText(buildDigestSnapshot(state, 'hinglish')).title, '2 chandon mein 8 log abhi baaki hain');
  assert.equal(buildDigestText(buildDigestSnapshot({ collections: [] }, 'en')), null);
});

test('capability: no Notification API hides the switch; denied = blocked; granted + periodic + Play app = periodic', async () => {
  const none = await canNotify({ Notification: null, window: null, navigator: null, registration: null });
  assert.equal(reminderSwitchVisible(none), false);
  const N = (permission) => ({ permission, requestPermission: async () => permission });
  const blocked = await canNotify({ Notification: N('denied'), window: null, navigator: null, registration: null });
  assert.equal(blocked.mode, 'blocked');
  assert.equal(reminderSwitchVisible(blocked), false);
  const open = await canNotify({ Notification: N('default'), window: null, navigator: null, registration: null });
  assert.equal(open.mode, 'open');
  assert.equal(reminderSwitchVisible(open), true);
  const periodic = await canNotify({ Notification: N('granted'), window: null, navigator: null, registration: { periodicSync: {} }, inPlayApp: true });
  assert.equal(periodic.mode, 'periodic');
});

test('schedule: next 7 pm, quiet hours respected, in-app timer fires', () => {
  const now = new Date(2026, 10, 26, 10, 0, 0).getTime();
  assert.equal(new Date(nextReminderAt(now)).getHours(), 19);
  assert.equal(new Date(nextReminderAt(new Date(2026, 10, 26, 20, 0, 0).getTime())).getDate(), 27);
  assert.equal(isQuietHour(22), true);
  assert.equal(isQuietHour(19), false);
  assert.equal(new Date(nextReminderAt(now, 23)).getHours(), 9);
  let delay = null;
  let fired = false;
  const timers = { setTimeout: (fn, d) => { delay = d; fn(); return 1; }, clearTimeout: () => {} };
  scheduleInAppReminder({ now, onFire: () => { fired = true; }, timers });
  assert.equal(delay, 9 * 3600 * 1000);
  assert.equal(fired, true);
});

test('sw.js digest text and names match lib/notify.js (kept in sync by hand)', () => {
  const sw = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sw.js'), 'utf8');
  const needles = [
    'people still pending for ${title}',
    'ke liye ${n} log abhi baaki hain',
    'के लिए ${n} लोग अभी बाकी हैं',
    "'chanda-pending-digest'",
    "'chanda-digest'"
  ];
  for (const s of needles) assert.ok(sw.includes(s), `sw.js is missing: ${s}`);
});
