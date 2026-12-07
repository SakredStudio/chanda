import test from 'node:test';
import assert from 'node:assert/strict';
import { proOwnership, proRevokeStep, PRO_MISSING_DAYS, PRO_SKU } from '../lib/billing.js';
import { importBackupJson, exportBackupJson, loadState, saveState, updateSettings } from '../lib/store.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const win = (listPurchases) => ({ getDigitalGoodsService: async () => ({ getDetails: async () => [], listPurchases }) });

test('proOwnership: owned / none / unknown', async () => {
  assert.equal(await proOwnership(win(async () => [{ itemId: PRO_SKU }])), 'owned');
  assert.equal(await proOwnership(win(async () => [])), 'none');
  assert.equal(await proOwnership(win(async () => [{ itemId: 'other' }])), 'none');
  assert.equal(await proOwnership(win(async () => { throw new Error('offline'); })), 'unknown');
  assert.equal(await proOwnership(win(async () => undefined)), 'unknown');
  assert.equal(await proOwnership({}), 'unknown');
});

test('proRevokeStep: only after "none" on PRO_MISSING_DAYS different days', () => {
  let rec = null;
  for (let d = 1; d < PRO_MISSING_DAYS; d++) {
    const s = proRevokeStep(rec, 'none', `2026-12-0${d}`);
    assert.equal(s.revoke, false);
    rec = s.record;
  }
  // same day again does not count
  assert.equal(proRevokeStep(rec, 'none', `2026-12-0${PRO_MISSING_DAYS - 1}`).revoke, false);
  // unknown leaves the count alone
  assert.deepEqual(proRevokeStep(rec, 'unknown', '2026-12-09').record, rec);
  assert.equal(proRevokeStep(rec, 'none', '2026-12-09').revoke, true);
  // a purchase clears it
  assert.equal(proRevokeStep(rec, 'owned', '2026-12-09').record, null);
});

test('backup restore never brings Pro with it', () => {
  const st = memStorage();
  let state = loadState(st);
  state = updateSettings(state, { isPro: true }, st);
  const file = JSON.parse(exportBackupJson(state));
  file.settings.isPro = true;
  const text = JSON.stringify(file);
  const free = memStorage();
  saveState(loadState(free), free);
  assert.equal(importBackupJson(text, free, { isPro: false }).settings.isPro, false);
  const pro = memStorage();
  assert.equal(importBackupJson(text, pro, { isPro: true }).settings.isPro, true);
  assert.equal(importBackupJson(text, memStorage()).settings.isPro, false);
});
