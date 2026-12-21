// Chanda Collector — Service Worker (cache-first app shell, versioned cache name)

// Cache-first shell: installed phones only pick up a new release when this name changes.
// BUMP THIS ON EVERY DEPLOY (v4 = 2026-10-24 delete/add people/wipe/dark theme).
const CACHE_NAME = 'chanda-shell-v23'; // v23 = 2026-12-21 D17: a paid purchase never shows as failed, Restore tells no purchase from no answer, Delete all data clears reminders and keeps Pro, the Chrome note in a WebView, samples become real when renamed or extended; v21 = 2026-12-09 iPhone Add to Home Screen hint (ios-hint.js); v18 = 2026-12-06 archived collections count in the free limit, 1 person, Home title wraps, New Collection stays in view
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
  );
  self.skipWaiting();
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

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(event.request)
        .then((response) => {
          if (
            response &&
            response.status === 200 &&
            response.type === 'basic'
          ) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return undefined;
        });
    })
  );
});
