// Chanda organiser reminder: an opt-in (off by default) daily digest for the ORGANISER only,
// e.g. "5 people still pending for Diwali chanda". Nothing is ever sent to members.
// Style copied from Kal Pakka (followup-buddy/app/lib/notify.js), product polish Job 9, 2026-11-26.
// - digest snapshot + text (counts and collection titles only, no member names, no amounts)
// - schedule math for the next evening reminder (quiet hours respected)
// - capability detection (`canNotify`) so Settings shows the switch only where it can work
// - snapshot written to the Cache API so sw.js (no localStorage there) can show it from Periodic Background Sync.
// Hindi / Hinglish strings below are DRAFTS for native review.

export const DIGEST_CACHE = 'chanda-digest';
export const DIGEST_URL = '/__chanda_digest.json';
export const PERIODIC_TAG = 'chanda-pending-digest';
export const PERIODIC_MIN_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const DEFAULT_REMINDER_HOUR = 19;
export const DEFAULT_QUIET_HOURS = { start: 21, end: 9 };
const DAY_MS = 24 * 3600 * 1000;

// Kept in sync with the copy inside sw.js (the service worker cannot import this module).
export const DIGEST_TEXT = {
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

function toMs(v) {
  return v instanceof Date ? v.getTime() : Number(v);
}

/** True when `hour` (0-23) falls inside quiet hours. Wraps midnight when start > end. */
export function isQuietHour(hour, quiet = DEFAULT_QUIET_HOURS) {
  const h = ((Number(hour) % 24) + 24) % 24;
  const s = Number(quiet?.start ?? DEFAULT_QUIET_HOURS.start);
  const e = Number(quiet?.end ?? DEFAULT_QUIET_HOURS.end);
  if (s === e) return false;
  if (s < e) return h >= s && h < e;
  return h >= s || h < e;
}

/** Next reminder instant (local time) at `reminderHour`:00, strictly after `now`; slides out of quiet hours. */
export function nextReminderAt(now = Date.now(), reminderHour = DEFAULT_REMINDER_HOUR, quiet = DEFAULT_QUIET_HOURS) {
  const nowMs = toMs(now);
  let hour = Number.isFinite(Number(reminderHour)) ? Number(reminderHour) : DEFAULT_REMINDER_HOUR;
  if (isQuietHour(hour, quiet)) hour = Number(quiet.end);
  const d = new Date(nowMs);
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() <= nowMs) d.setTime(d.getTime() + DAY_MS);
  d.setHours(hour, 0, 0, 0); // DST safety
  return d.getTime();
}

/**
 * Serialisable snapshot of what is still pending: active, non-sample collections with at least
 * one pending person. Titles and counts only.
 */
export function buildDigestSnapshot(state, lang = 'en', now = Date.now()) {
  const cols = [];
  for (const c of Array.isArray(state?.collections) ? state.collections : []) {
    if (!c || c.status === 'archived' || String(c.id || '').startsWith('col_sample_')) continue;
    const people = Array.isArray(c.people) ? c.people : [];
    const pending = people.filter((p) => p && p.status !== 'paid').length;
    if (pending > 0) cols.push({ title: String(c.title || 'Chanda').trim() || 'Chanda', pending });
  }
  cols.sort((a, b) => b.pending - a.pending);
  return {
    collections: cols.slice(0, 5),
    collectionCount: cols.length,
    totalPending: cols.reduce((s, c) => s + c.pending, 0),
    lang: DIGEST_TEXT[lang] ? lang : 'en',
    quiet: DEFAULT_QUIET_HOURS,
    writtenAt: toMs(now)
  };
}

/** Notification { title, body } from a snapshot, or null when nobody is pending. */
export function buildDigestText(snapshot) {
  const s = snapshot || {};
  const total = Number(s.totalPending || 0);
  const cols = Array.isArray(s.collections) ? s.collections : [];
  if (total <= 0 || cols.length === 0) return null;
  const L = DIGEST_TEXT[s.lang] || DIGEST_TEXT.en;
  const count = Number(s.collectionCount || cols.length);
  if (count === 1) return { title: L.one(total, cols[0].title), body: '' };
  return { title: L.many(total, count), body: cols.map((c) => `${c.title}: ${c.pending}`).join(' · ') };
}

/**
 * What kind of reminder this environment can deliver.
 * mode: 'periodic' (installed + Periodic Background Sync, can fire while closed),
 *       'open' (Notification API, fires while the app is open), 'none' (hide the switch).
 */
export async function canNotify(env = {}) {
  const win = env.window !== undefined ? env.window : typeof window !== 'undefined' ? window : null;
  const nav = env.navigator !== undefined ? env.navigator : typeof navigator !== 'undefined' ? navigator : null;
  const NotificationCtor = env.Notification !== undefined ? env.Notification : typeof Notification !== 'undefined' ? Notification : null;
  const out = { supported: false, permission: 'unsupported', installed: false, periodic: false, mode: 'none' };
  if (!NotificationCtor || typeof NotificationCtor.requestPermission !== 'function') return out;
  out.supported = true;
  out.permission = NotificationCtor.permission || 'default';
  try {
    out.installed = Boolean(
      Boolean(env.inPlayApp) ||
        (win && win.matchMedia && win.matchMedia('(display-mode: standalone)').matches) ||
        (nav && nav.standalone)
    );
  } catch {
    out.installed = Boolean(env.inPlayApp);
  }
  try {
    const reg = env.registration !== undefined ? env.registration : null;
    out.periodic = Boolean(reg && 'periodicSync' in reg);
  } catch {
    out.periodic = false;
  }
  out.mode = out.permission === 'denied' ? 'blocked' : out.periodic && out.installed ? 'periodic' : 'open';
  return out;
}

/** True when Settings should show the reminder switch at all (never a switch that does nothing). */
export function reminderSwitchVisible(cap) {
  return Boolean(cap && cap.supported && (cap.mode === 'open' || cap.mode === 'periodic'));
}

export async function registerPeriodicDigest(registration) {
  if (!registration || !('periodicSync' in registration)) return false;
  try {
    const tags = await registration.periodicSync.getTags();
    if (tags.includes(PERIODIC_TAG)) return true;
    await registration.periodicSync.register(PERIODIC_TAG, { minInterval: PERIODIC_MIN_INTERVAL_MS });
    return true;
  } catch {
    return false;
  }
}

export async function unregisterPeriodicDigest(registration) {
  if (!registration || !('periodicSync' in registration)) return;
  try {
    await registration.periodicSync.unregister(PERIODIC_TAG);
  } catch {
    /* ignore */
  }
}

/** Write (or clear, with null) the snapshot where sw.js can read it. */
export async function writeDigestSnapshot(snapshot, cacheStorage = typeof caches !== 'undefined' ? caches : null) {
  if (!cacheStorage) return false;
  try {
    const cache = await cacheStorage.open(DIGEST_CACHE);
    if (!snapshot) {
      await cache.delete(DIGEST_URL);
      return true;
    }
    await cache.put(DIGEST_URL, new Response(JSON.stringify(snapshot), { headers: { 'Content-Type': 'application/json' } }));
    return true;
  } catch {
    return false;
  }
}

/** Fire `onFire()` at the next reminder time while the page is open. Returns a cancel function. */
export function scheduleInAppReminder({ now = Date.now(), reminderHour = DEFAULT_REMINDER_HOUR, quiet = DEFAULT_QUIET_HOURS, onFire, timers = globalThis } = {}) {
  const at = nextReminderAt(now, reminderHour, quiet);
  const delay = Math.max(0, at - toMs(now));
  const id = timers.setTimeout(() => {
    if (typeof onFire === 'function') onFire(at);
  }, delay);
  return () => timers.clearTimeout(id);
}

/** Show the digest via the SW registration when possible, else the page API. */
export async function showReminderNotification(text, registration) {
  if (!text) return false;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const opts = { body: text.body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: PERIODIC_TAG, renotify: true, data: { url: './' } };
  try {
    if (registration && registration.showNotification) {
      await registration.showNotification(text.title, opts);
    } else {
      new Notification(text.title, opts);
    }
    return true;
  } catch {
    return false;
  }
}
