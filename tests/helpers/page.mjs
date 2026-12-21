// Runs the real app.js on a stand-in page (D17), so a test can press the buttons the organiser presses.
// The stand-in keeps what app.js uses: it reads the HTML a screen writes into #app, finds elements by
// #id, [data-x="v"] and tag[name="v"], and passes clicks, typing and form submits to the listeners.
// A disabled button does not click, as in a browser. The stand-in draws no pictures (it has no canvas).
// Storage is a plain map; opening a page again on the same storage is a reload.
// The network is off: fetch serves the app's own i18n files from disk, answers the purchase
// confirmation address the way the test says (it is never really called), and throws on every other address.
// Google Play is a made-up Digital Goods service and a made-up PaymentRequest on the stand-in window.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ACK_URL, PRO_SKU } from '../../lib/billing.js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const realSetTimeout = globalThis.setTimeout;
let pageCounter = 0;

function unescapeHtml(text) {
  return String(text)
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function matches(el, selector) {
  const sel = selector.trim();
  let m;
  if ((m = sel.match(/^#([\w-]+)$/))) return el.id === m[1];
  if ((m = sel.match(/^([a-z]+)?\[([\w-]+)(?:="([^"]*)")?\]$/i))) {
    if (m[1] && el.tagName !== m[1].toLowerCase()) return false;
    if (!(m[2] in el.attrs)) return false;
    return m[3] === undefined || el.attrs[m[2]] === m[3];
  }
  throw new Error(`The stand-in page does not know the selector ${selector}`);
}

function makeElement(tagName, attrs) {
  const listeners = new Map();
  const el = {
    tagName,
    attrs,
    id: attrs.id || '',
    value: attrs.value !== undefined ? attrs.value : '',
    checked: 'checked' in attrs,
    disabled: 'disabled' in attrs,
    files: null,
    style: {},
    classList: {
      contains: (name) => String(el.attrs.class || '').split(/\s+/).includes(name),
      add() {},
      remove() {},
      toggle() {}
    },
    getAttribute: (name) => (name in el.attrs ? el.attrs[name] : null),
    setAttribute(name, value) {
      el.attrs[name] = String(value);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    /** Runs the listeners and waits for the async ones, so a test can look at the result. */
    async dispatch(type, extra = {}) {
      const event = { type, target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...extra };
      await Promise.all((listeners.get(type) || []).map((fn) => fn(event)));
    },
    closest: (selector) => (matches(el, selector) ? el : null),
    focus() {},
    blur() {},
    select() {},
    remove() {},
    scrollIntoView() {},
    click() {
      return el.disabled ? Promise.resolve() : el.dispatch('click');
    }
  };
  return el;
}

function parseElements(html) {
  const elements = [];
  const selects = [];
  let textarea = null;
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]*)?)>/g;
  const attrRe = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*"([^"]*)")?/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const tag = m[2].toLowerCase();
    if (m[1]) {
      if (tag === 'select') selects.pop();
      if (tag === 'textarea' && textarea) {
        textarea.el.value = unescapeHtml(html.slice(textarea.from, m.index));
        textarea = null;
      }
      continue;
    }
    const attrs = {};
    let a;
    attrRe.lastIndex = 0;
    while ((a = attrRe.exec(m[3]))) attrs[a[1]] = a[2] === undefined ? '' : unescapeHtml(a[2]);
    if (tag === 'option') {
      const select = selects[selects.length - 1];
      if (select) {
        if (!select.hasOption) {
          select.hasOption = true;
          select.value = attrs.value ?? '';
        }
        if ('selected' in attrs) select.value = attrs.value ?? '';
      }
      continue;
    }
    const el = makeElement(tag, attrs);
    if (tag === 'select') selects.push(el);
    if (tag === 'textarea') textarea = { el, from: tagRe.lastIndex };
    elements.push(el);
  }
  return elements;
}

function makeContainer(id) {
  const el = makeElement('div', { id });
  let html = '';
  let children = [];
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set(value) {
      html = String(value);
      children = parseElements(html);
    }
  });
  el.querySelector = (selector) => children.find((c) => matches(c, selector)) || null;
  el.querySelectorAll = (selector) => children.filter((c) => matches(c, selector));
  return el;
}

/** A stand-in for localStorage or sessionStorage. `seed` is { key: text }. */
export function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    /** For tests: every key that is stored now. */
    keys: () => [...map.keys()]
  };
}

/** A stand-in for the browser's Cache API (only what lib/notify.js uses). */
export function fakeCaches() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        put: async (url, response) => void store.set(String(url), await response.text()),
        delete: async (url) => store.delete(String(url)),
        match: async (url) => (store.has(String(url)) ? new Response(store.get(String(url))) : undefined)
      };
    }
  };
}

/** A stand-in for the service worker registration with Periodic Background Sync. */
export function fakeRegistration() {
  const tags = new Set();
  return {
    tags,
    periodicSync: {
      getTags: async () => [...tags],
      register: async (tag) => void tags.add(tag),
      unregister: async (tag) => void tags.delete(tag)
    },
    showNotification: async () => {}
  };
}

/**
 * A made-up Google Play for the stand-in window.
 * - purchases: what listPurchases() answers (a list), or 'error' when Google Play does not answer.
 * - sells: false when Play does not return the product (the buy button must stay hidden).
 * - show: 'ok' (Play returns a purchase token), 'abort' (the buyer closed the sheet), 'error' (Play refused),
 *   'no_token' (the sheet closed without a purchase, as for a payment that is not completed).
 * - complete: 'ok' or 'reject' (closing the payment sheet fails after the payment).
 */
export function fakePlay({ purchases = [], sells = true, show = 'ok', complete = 'ok' } = {}) {
  const play = { purchases, sells, show, complete, completed: [], shown: 0, listCalls: 0 };
  const svc = {
    getDetails: async (ids) => (play.sells ? ids.map((itemId) => ({ itemId, price: { currency: 'INR', value: '10.00' } })) : []),
    listPurchases: async () => {
      play.listCalls += 1;
      if (play.purchases === 'error') throw new Error('Google Play did not answer');
      return play.purchases;
    }
  };
  class PaymentRequest {
    async show() {
      play.shown += 1;
      if (play.show === 'abort') {
        const e = new Error('user closed');
        e.name = 'AbortError';
        throw e;
      }
      if (play.show === 'error') {
        const e = new Error('refused');
        e.name = 'OperationError';
        throw e;
      }
      const token = play.show === 'no_token' ? '' : 'made-up-token-1';
      if (token) play.purchases = [{ itemId: PRO_SKU, purchaseToken: token }];
      return {
        details: token ? { purchaseToken: token } : {},
        complete: async (result) => {
          play.completed.push(result);
          if (play.complete === 'reject') {
            const e = new Error('the payment sheet is already closed');
            e.name = 'InvalidStateError';
            throw e;
          }
        }
      };
    }
  }
  play.window = { getDigitalGoodsService: async () => svc, PaymentRequest };
  return play;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Open Chanda on a stand-in page.
 * @param {object} options
 *   storage, session: memoryStorage() (give the same one again for a reload)
 *   play: fakePlay() (leave out for the plain website)
 *   ack: how the purchase confirmation address answers: 'ok', '500' or 'throw'
 *   referrer, hash, userAgent
 *   caches, registration, notification ('granted' | 'default' | 'denied'): for the organiser reminder
 */
export async function openPage(options = {}) {
  const storage = options.storage || memoryStorage();
  const session = options.session || memoryStorage();
  const page = { storage, session, fetched: [], ackCalls: [], opened: [] };
  const ackMode = options.ack || 'ok';

  const root = makeContainer('app');
  const windowListeners = new Map();
  const documentStub = {
    referrer: options.referrer || '',
    documentElement: makeElement('html', {}),
    body: { appendChild() {}, removeChild() {} },
    getElementById(id) {
      if (id === 'app') return root;
      const el = root.querySelector(`#${id}`);
      return el && el.tagName !== 'canvas' ? el : null;
    },
    querySelector: () => null,
    createElement: (tag) => makeElement(tag, {})
  };
  let hash = options.hash || '';
  const fireHashChange = async () => {
    for (const fn of windowListeners.get('hashchange') || []) await fn({ type: 'hashchange' });
  };
  const windowStub = {
    location: {
      get hash() {
        return hash;
      },
      // As in a browser: a new hash tells the listeners a moment later.
      set hash(value) {
        const next = String(value);
        if (next === hash) return;
        hash = next;
        queueMicrotask(fireHashChange);
      }
    },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    open(url) {
      page.opened.push(String(url));
    },
    confirm: () => true,
    print() {},
    ...(options.play ? options.play.window : {})
  };
  const navigatorStub = { language: 'en-IN', userAgent: options.userAgent || 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile' };
  if (options.registration) {
    navigatorStub.serviceWorker = {
      register: async () => options.registration,
      ready: Promise.resolve(options.registration),
      getRegistration: async () => options.registration
    };
  }

  async function fakeFetch(address, init) {
    const url = String(address);
    page.fetched.push(url);
    const m = url.match(/^\.\/(i18n\/[\w.-]+\.json)$/);
    if (m) {
      const text = fs.readFileSync(path.join(appRoot, m[1]), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
    }
    if (url === ACK_URL) {
      page.ackCalls.push(JSON.parse(init.body));
      if (ackMode === 'throw') throw new Error('offline');
      if (ackMode === '500') return { ok: false, status: 500, json: async () => ({ ok: false }) };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    throw new Error(`The test page has no network: ${url}`);
  }

  const define = (name, value) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define('document', documentStub);
  define('window', windowStub);
  define('navigator', navigatorStub);
  define('localStorage', storage);
  define('sessionStorage', session);
  define('fetch', fakeFetch);
  define('caches', options.caches || undefined);
  if (options.notification) {
    const state = { permission: options.notification };
    class FakeNotification {
      static get permission() {
        return state.permission;
      }
      static async requestPermission() {
        return state.permission;
      }
    }
    define('Notification', FakeNotification);
  } else {
    define('Notification', undefined);
  }
  // The app's own timers (undo toast, reminder sync) must not keep a finished test file waiting.
  define('setTimeout', (fn, ms, ...rest) => {
    const id = realSetTimeout(fn, ms, ...rest);
    if (id && typeof id.unref === 'function') id.unref();
    return id;
  });

  pageCounter += 1;
  const app = await import(`${pathToFileURL(path.join(appRoot, 'app.js')).href}?page=${pageCounter}`);
  page.app = app;

  /** Wait until the things the app started without waiting (billing, reminders) have finished. */
  page.settle = async () => {
    for (let i = 0; i < 25; i += 1) await tick();
  };
  for (let i = 0; i < 200 && !app.appContext.ready; i += 1) await tick();
  if (!app.appContext.ready) throw new Error('The app did not start on the stand-in page');
  await page.settle();

  page.root = root;
  page.state = () => app.appContext.state;
  page.html = () => root.innerHTML;
  /** The words on the screen, without the tags. */
  page.text = () => unescapeHtml(root.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
  page.find = (selector) => root.querySelector(selector);
  page.findAll = (selector) => root.querySelectorAll(selector);
  const must = (selector) => {
    const el = root.querySelector(selector);
    if (!el) throw new Error(`Nothing on the screen matches ${selector}`);
    return el;
  };
  page.click = async (selector) => {
    await must(selector).click();
    await page.settle();
  };
  /** Type into a field: sets the value and tells the listeners, as typing does. */
  page.type = async (selector, value) => {
    const el = must(selector);
    el.value = String(value);
    await el.dispatch('input');
    await el.dispatch('change');
  };
  page.submit = async (selector) => {
    await must(selector).dispatch('submit');
    await page.settle();
  };
  /** Go to another screen the way a link or the back button does. */
  page.go = async (to) => {
    windowStub.location.hash = to;
    await page.settle();
  };
  return page;
}
