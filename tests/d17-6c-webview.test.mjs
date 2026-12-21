// D17 6c, review finding B3 (website code only): when the Play app falls back to a plain Android WebView, the
// billing bridge is missing. There the Pro sheet must say that Pro needs Google Chrome on the phone, not
// "Pro is sold inside the Google Play app" with a button back to the app the user is already in.
// The tests open the real app.js on a stand-in page (tests/helpers/page.mjs). No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isAndroidWebView } from '../lib/billing.js';
import { STORAGE_KEY } from '../lib/store.js';
import { openPage, memoryStorage, fakePlay } from './helpers/page.mjs';

const read = (lang) => JSON.parse(fs.readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'));
const en = read('en');

// Made-up user agents in the shape the phones send.
const WEBVIEW_UA = 'Mozilla/5.0 (Linux; Android 13; SM-A135F Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
const CHROME_UA = 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function storage() {
  return memoryStorage({ [STORAGE_KEY]: JSON.stringify({ schemaVersion: 3, collections: [], settings: { lang: 'en', hasPickedLang: true } }) });
}

async function openProSheet(options) {
  const page = await openPage({ storage: storage(), hash: '#/settings', ...options });
  await page.click('[data-action="open-pro-sheet"]');
  return page;
}

test('6c B3: isAndroidWebView knows an Android WebView from Chrome and from a computer', () => {
  assert.equal(isAndroidWebView(WEBVIEW_UA), true);
  assert.equal(isAndroidWebView(CHROME_UA), false);
  assert.equal(isAndroidWebView(DESKTOP_UA), false);
  assert.equal(isAndroidWebView(''), false);
  assert.equal(isAndroidWebView(undefined), false);
});

test('6c B3: in a WebView without the billing bridge, Pro says it needs Google Chrome, with no Play button', async () => {
  const page = await openProSheet({ userAgent: WEBVIEW_UA });
  assert.ok(page.text().includes(en.proNeedsChrome), page.text());
  assert.ok(!page.text().includes(en.proWebNote));
  assert.equal(page.find('[data-action="open-play-listing"]'), null, 'no button back to the app the user is in');
  assert.equal(page.find('[data-action="buy-pro"]'), null, 'nothing to buy where Play cannot sell');
});

test('6c B3: the website in Chrome or on a computer still says Pro is sold in the Play app', async () => {
  for (const userAgent of [CHROME_UA, DESKTOP_UA]) {
    const page = await openProSheet({ userAgent });
    assert.ok(page.text().includes(en.proWebNote), userAgent);
    assert.ok(!page.text().includes(en.proNeedsChrome), userAgent);
    assert.ok(page.find('[data-action="open-play-listing"]'), userAgent);
  }
});

test('6c B3: where Play can sell, the buy button shows whatever the user agent says', async () => {
  const page = await openProSheet({ userAgent: WEBVIEW_UA, play: fakePlay() });
  assert.ok(page.find('[data-action="buy-pro"]'));
  assert.ok(!page.text().includes(en.proNeedsChrome));
});

test('6c B3: the new sentence is in every language', () => {
  for (const lang of ['en', 'hi', 'hinglish']) {
    const text = read(lang).proNeedsChrome;
    assert.equal(typeof text, 'string', lang);
    assert.ok(text.includes('Chrome'), lang);
  }
});
