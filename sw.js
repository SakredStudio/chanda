// Chanda Collector — Service Worker (cache-first app shell, versioned cache name)

// Cache-first shell: installed phones only pick up a new release when this name changes.
// BUMP THIS ON EVERY DEPLOY (v4 = 2026-10-24 delete/add people/wipe/dark theme).
const CACHE_NAME = 'chanda-shell-v24'; // v24 = 2026-12-21 a version is saved offline only when every file matches its fingerprint (SHA256 below); v23 = 2026-12-21 D17: a paid purchase never shows as failed, Restore tells no purchase from no answer, Delete all data clears reminders and keeps Pro, the Chrome note in a WebView, samples become real when renamed or extended; v21 = 2026-12-09 iPhone Add to Home Screen hint (ios-hint.js); v18 = 2026-12-06 archived collections count in the free limit, 1 person, Home title wraps, New Collection stays in view
// (v10 = 2026-11-26 progress picture, feedback + what's new, organiser reminder)
// (v9 = 2026-11-25 rating card (lib/nudges.js), share tags)

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './app.js',
  './manifest.webmanifest',
  './i18n/en.json',
  './i18n/hi.json',
  './i18n/hinglish.json',
  './lib/format.js',
  './lib/i18n.js',
  './lib/phone.js',
  './lib/store.js',
  './lib/tally.js',
  './lib/kharcha.js',
  './lib/people-view.js',
  './lib/paste-list.js',
  './lib/icons.js',
  './lib/upi.js',
  './lib/wa.js',
  './lib/billing.js',
  './lib/nudges.js',
  './lib/whatsnew.js',
  './lib/canvas-share.js',
  './lib/share-card.js',
  './lib/hisaab-report.js',
  './lib/receipt-card.js',
  './lib/notify.js',
  './lib/pulse-track.js',
  './pulse.js',
  './ios-hint.js',
  './vendor/qrcode.js',
  './vendor/LICENSE',
  './fonts/mukta.css',
  './fonts/OFL.txt',
  './fonts/Mukta-400-devanagari.woff2',
  './fonts/Mukta-400-latin-ext.woff2',
  './fonts/Mukta-400-latin.woff2',
  './fonts/Mukta-500-devanagari.woff2',
  './fonts/Mukta-500-latin-ext.woff2',
  './fonts/Mukta-500-latin.woff2',
  './fonts/Mukta-600-devanagari.woff2',
  './fonts/Mukta-600-latin-ext.woff2',
  './fonts/Mukta-600-latin.woff2',
  './fonts/Mukta-700-devanagari.woff2',
  './fonts/Mukta-700-latin-ext.woff2',
  './fonts/Mukta-700-latin.woff2',
  './fonts/Mukta-800-devanagari.woff2',
  './fonts/Mukta-800-latin-ext.woff2',
  './fonts/Mukta-800-latin.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

// Written by tests/stamp-sw.mjs. Run `node tests/stamp-sw.mjs` after any change to the app's files.
const SHA256 = {
  './': '191f3c188b6002821fc1acff7990dc897ff748b0ae9b1ec8ce48e27ad537baf0',
  './index.html': '191f3c188b6002821fc1acff7990dc897ff748b0ae9b1ec8ce48e27ad537baf0',
  './privacy.html': 'd432bf3212b89464f65e512625258ae9500f501f6374b3314d178cd91b9375f2',
  './app.js': '544f865ee585a44e07bda40b8438a26656d07ff5a8eccbeb27c85fc5f05616b2',
  './manifest.webmanifest': 'f393cbe1326c969e3de5d349dc5d60cceb590c00f266eb8100043f8f71b2a66e',
  './i18n/en.json': '60159d102612c0ce6f680aed0d26eeb5d504b613a7888705b7693d15b8b79c2d',
  './i18n/hi.json': '1bf98e30bb991bac82bacdada8ab45427497e208868f6b3d6e166f236f9ef7a4',
  './i18n/hinglish.json': '0ae7b55ae8490bd532ef6700ba83772182ea3f750867e70400ab7ca6197d57aa',
  './lib/format.js': '395f58a4a61041cc0d3f6364da6ab53778a05fd8d926c87490df074cb14cc726',
  './lib/i18n.js': 'ed65e8a036cd2fe508a3a5913b49e541cbc6481b18c2e489d0b023fc674e42f6',
  './lib/phone.js': '28d20030de02c12b95d3e494ff952ef6f29036cccbcf5734321450303ede9127',
  './lib/store.js': '8d80e5992e6fcf8f2d685eb210dc3f6e1d179bec8f69066c2a343ff7178f8605',
  './lib/tally.js': '03a3a06fa0e88dafd0cb46dcc618cd506fe2ba756635f9e334b8c2114c3fe39f',
  './lib/kharcha.js': '09c65220a194abd0f3fbd65557baad101158bffd719d1f07274ad96d22a8c35f',
  './lib/people-view.js': 'eda331c64f932740b91f5bf4f8a041f7dc27b43ac9573eb7bc23fc842b55b1c4',
  './lib/paste-list.js': '65c0f8ef569e84428dbc660b3fcc37525f0457d85c5476dacd0cfd67dce63b87',
  './lib/icons.js': '6823b49eee3dbcf2ed7364c72230f8b9eb76fe8b698d2c58464a9078091c39a5',
  './lib/upi.js': '6288b6c7c77396d14505a037d053615037c9be77709c5852ed2cff0ba2906501',
  './lib/wa.js': 'fe61ae7334211bc9287b7f006cf5b4b933bcda6a77a93902bab098a6fe4a54cd',
  './lib/billing.js': '6eaafc2003a12d97c6b32f8f350f539d477cd10aec9b8936cf3fdc0689548efe',
  './lib/nudges.js': '41ae0045aa9daa95dd783dee84dfa0793014e12b18a9d1e84ab49a7e443f858d',
  './lib/whatsnew.js': '89662553b6b50ea9c84c34b6f07bbdd71ff41550e5b27f3ac99d9741f4b5adf3',
  './lib/canvas-share.js': '3296b76b3f36f2b913228e9dfb82074f6e1adfb6ff70d862d1fc59ca702fb64b',
  './lib/share-card.js': '682a62fda5aae880866037f221f559dec7924945f7e5743d1415ede25befb9c0',
  './lib/hisaab-report.js': 'f3c122d3d56aa0c56ed739ff89c9819a3eb4a259db214d894d8e725d7996c1ec',
  './lib/receipt-card.js': '2dd03127c0e0be6cf98162ba8865f8530583d99ed2aa531ea287fec4f62672cb',
  './lib/notify.js': '37fbc8817eb091c0caae591025d58121e4a41dc2ff090523650984effdb94318',
  './lib/pulse-track.js': 'cc02a7a5360dca879756ccdbbdaa7ab4565e70e0a814c1267eec85496e1d26b6',
  './pulse.js': '375c0ddab0c8baf30042822cf7f0205bf67bc4a0055ed51dcc0f3ecf933a98db',
  './ios-hint.js': '592498f323dc43b593927504cf613b802f9eee28e294443c725db93607188127',
  './vendor/qrcode.js': '19fad9e55e71db33b06e4d02a2f37602c50dd68fbc0463b7437022049d4c2e7b',
  './vendor/LICENSE': 'd2f469f93f9156a7a070f003c73178ccd8e3322a1e5ad7a52bfab51d1fa666f0',
  './fonts/mukta.css': '314771649b698148c01cd4f162da2a2bf77ab208ee8616b7ff94d26cc8bbfa0f',
  './fonts/OFL.txt': '9b232c0420438d57ff6872dc0e2252aacf6b423858adff1a7eedb693198b9e17',
  './fonts/Mukta-400-devanagari.woff2': 'afc56ae914fef150c28299cd40e295a61f41598615e8aa9a833cd7478167f5d5',
  './fonts/Mukta-400-latin-ext.woff2': '7e12e48e1547755eefdba66c7a701d69a143b848309399891f8db292af5a2442',
  './fonts/Mukta-400-latin.woff2': '510168c767781af2e91c8c62b29baef5673b3b00445e9ab97fc2d0cdc99fd8c3',
  './fonts/Mukta-500-devanagari.woff2': '80e35c0c4c318eca4b5a54d933f5eb7aab8e41068e46bcfbf59ac35de49053f1',
  './fonts/Mukta-500-latin-ext.woff2': 'ff4ef061714ff5cc2ac47987acf98b5f2aab7bfc70f4ea6177de75d91f11e28c',
  './fonts/Mukta-500-latin.woff2': '42fe1664fe5ce5a1cec789deeadaa8ee034449959c96cbf05b691ddf26bb631d',
  './fonts/Mukta-600-devanagari.woff2': '872b98024fdb31249450d57cefeb65970602711c329f58afdc57e0a2f73cd320',
  './fonts/Mukta-600-latin-ext.woff2': '56aefc606af17c74d59b147023b69f1c9d2b7025d8488494f40ecfaa86dd5eb2',
  './fonts/Mukta-600-latin.woff2': '1e86a6af02aed7cee7e326ba92128aa3f738f1e92f17cd3726757819a420b2fe',
  './fonts/Mukta-700-devanagari.woff2': 'c043d23a6d8c45eff1b01268a60e3a130468fcfb7abcafcf4363d966c8a1f0b9',
  './fonts/Mukta-700-latin-ext.woff2': 'e1a528190579ff5334b5fe0eaf12264816c211ef5d9eb2a825722d632abf394e',
  './fonts/Mukta-700-latin.woff2': '1907b5bc922c15f4eb0543ea00704cb366745b913656dd3264d5e6db03e1e276',
  './fonts/Mukta-800-devanagari.woff2': '22fd4cac7c32135862aeea9e6c6a41dc0ec01bd2b1eba256fa4ff4371ac6c562',
  './fonts/Mukta-800-latin-ext.woff2': '0809947d9b17b54ece881159c06a5e8c15efc5714309254e6cd8d4376577e7b0',
  './fonts/Mukta-800-latin.woff2': 'd315a9ca0f56131fd37488ed6b68f91f98248467fe3983811117310e0c855448',
  './icons/icon-192.png': 'd92a5c07c1c5e9fd7d4d3738b085aedf3ed3cc51f2f427131402968d3fc834d4',
  './icons/icon-512.png': '385590a56aa066d8002b5e0672d9a5005a908e69e77e1b12057d410b8171fa29',
  './icons/icon-maskable-512.png': '4af7fccb6c80efc6de495b4b804ccfc62f7ab14c4bb6188b7fadbf849e029c3f'
};

// While a deploy spreads, the host can still answer with old files (seen on another app, 2026-12-21), and an old
// file next to a new one can stop the app from starting. So every file is checked before any is saved, and
// nothing else is ever saved: this store holds one complete, matching version, or does not exist.
const RETRY_AFTER_MS = [2000, 5000, 10000, 20000, 30000];

async function isThisBuild(res, sha256) {
  if (!res || !res.ok || res.redirected) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('') === sha256;
}

async function saveThisBuild() {
  const checked = new Map();
  let left = APP_SHELL_ASSETS;
  for (let round = 0; ; round += 1) {
    await Promise.all(left.map(async (url) => {
      try {
        // cache: 'reload' = straight from the host, never from the browser's own short-term cache.
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (await isThisBuild(res, SHA256[url])) checked.set(url, res);
      } catch { /* asked again in the next round */ }
    }));
    left = left.filter((url) => !checked.has(url));
    if (left.length === 0) break;
    // Not installed: the version in use stays, and the browser tries again on a later visit.
    if (round >= RETRY_AFTER_MS.length) throw new Error(`not this build yet: ${left.join(', ')}`);
    await new Promise((r) => { setTimeout(r, RETRY_AFTER_MS[round]); });
  }
  const cache = await caches.open(CACHE_NAME);
  await Promise.all([...checked].map(([url, res]) => cache.put(url, res)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveThisBuild().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== DIGEST_CACHE) // keep the reminder snapshot
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

// Organiser reminder (opt-in, Settings). app.js writes a snapshot (titles + pending counts only) to this cache;
// the SW cannot read localStorage. Text kept in sync with lib/notify.js DIGEST_TEXT (hi/hinglish = drafts).
const DIGEST_CACHE = 'chanda-digest';
const DIGEST_URL = '/__chanda_digest.json';
const DIGEST_TAG = 'chanda-pending-digest';
const DIGEST_TEXT = {
  en: {
    one: (n, title) => (n === 1 ? `1 person still pending for ${title}` : `${n} people still pending for ${title}`),
    many: (n, c) => `${n} people still pending in ${c} collections`
  },
  hi: {
    one: (n, title) => `${title} के लिए ${n} लोग अभी बाकी हैं`,
    many: (n, c) => `${c} चंदों में ${n} लोग अभी बाकी हैं`
  },
  hinglish: {
    one: (n, title) => `${title} ke liye ${n} log abhi baaki hain`,
    many: (n, c) => `${c} chandon mein ${n} log abhi baaki hain`
  }
};

self.addEventListener('periodicsync', (event) => {
  if (event.tag !== DIGEST_TAG) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(DIGEST_CACHE);
      const res = await cache.match(DIGEST_URL);
      if (!res) return; // switch is off
      const snap = await res.json();
      const hour = new Date().getHours();
      const q = snap.quiet || { start: 21, end: 9 };
      const quiet = q.start < q.end ? hour >= q.start && hour < q.end : hour >= q.start || hour < q.end;
      if (quiet) return;
      const total = Number(snap.totalPending || 0);
      const cols = Array.isArray(snap.collections) ? snap.collections : [];
      if (total <= 0 || cols.length === 0) return;
      const L = DIGEST_TEXT[snap.lang] || DIGEST_TEXT.en;
      const count = Number(snap.collectionCount || cols.length);
      const title = count === 1 ? L.one(total, cols[0].title) : L.many(total, count);
      const body = count === 1 ? '' : cols.map((c) => `${c.title}: ${c.pending}`).join(' · ');
      await self.registration.showNotification(title, {
        body,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        tag: DIGEST_TAG,
        renotify: true,
        data: { url: './' }
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) return c.focus();
      }
      return self.clients.openWindow('./');
    })
  );
});

// ignoreSearch: index.html asks for ./pulse.js?v=... and ./ios-hint.js?v=..., saved here under their plain names.
const saved = (request) => caches.match(request, { cacheName: CACHE_NAME, ignoreSearch: true });

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(saved(request).then((hit) => hit || fetch(request).catch(async (err) => {
    // Offline and not saved: a page address opens the app, anything else fails as it would without this worker.
    const page = request.mode === 'navigate' ? await saved('./index.html') : null;
    if (page) return page;
    throw err;
  })));
});
