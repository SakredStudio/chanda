// Pure ES module for INR currency formatting, paise conversion, avatars, and type icons (no DOM)

export const AVATAR_PALETTE = [
  '#E8A33D',
  '#5B7FD6',
  '#C0567E',
  '#3DA39A',
  '#7A6FD0',
  '#1FA85B',
  '#D98441'
];

export const TYPE_EMOJIS = {
  gift: '🎁',
  festival: '🪔',
  trip: '✈️',
  condolence: '🕯️',
  party: '🎉',
  other: '➕'
};

export const DEFAULT_CURRENCY = 'INR';
export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'CAD', 'GBP', 'AED', 'AUD', 'SGD', 'PKR', 'BDT', 'NPR'];

const CURRENCY_META = {
  INR: { locale: 'en-IN', symbol: '₹', label: 'INR (₹)' },
  USD: { locale: 'en-US', symbol: '$', label: 'USD ($)' },
  CAD: { locale: 'en-CA', symbol: 'CA$', label: 'CAD (CA$)' },
  GBP: { locale: 'en-GB', symbol: '£', label: 'GBP (£)' },
  AED: { locale: 'en-AE', symbol: 'AED', label: 'AED' },
  AUD: { locale: 'en-AU', symbol: 'A$', label: 'AUD (A$)' },
  SGD: { locale: 'en-SG', symbol: 'S$', label: 'SGD (S$)' },
  PKR: { locale: 'en-PK', symbol: 'Rs', label: 'PKR (Rs)' },
  BDT: { locale: 'en-BD', symbol: '৳', label: 'BDT (৳)' },
  NPR: { locale: 'en-NP', symbol: 'रू', label: 'NPR (रू)' }
};

const EXPLICIT_PREFIX = {
  SGD: 'S$',
  PKR: 'Rs ',
  BDT: '৳',
  NPR: 'रू '
};

export function normalizeCurrency(raw) {
  const code = String(raw ?? '').trim().toUpperCase();
  return SUPPORTED_CURRENCIES.includes(code) ? code : DEFAULT_CURRENCY;
}

export function currencySymbol(currency = DEFAULT_CURRENCY) {
  const code = normalizeCurrency(currency);
  return CURRENCY_META[code].symbol;
}

export function currencyOptionLabel(currency = DEFAULT_CURRENCY) {
  const code = normalizeCurrency(currency);
  return CURRENCY_META[code].label;
}

const formatterCache = new Map();

function getCurrencyFormatter(code, showDecimals) {
  const key = `${code}:${showDecimals ? 2 : 0}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    const meta = CURRENCY_META[code] || CURRENCY_META[DEFAULT_CURRENCY];
    const locale = code === 'INR' ? 'en-IN' : code === 'CAD' || code === 'AUD' || code === 'SGD' || code === 'USD' ? 'en-US' : meta.locale;
    if (EXPLICIT_PREFIX[code]) {
      fmt = new Intl.NumberFormat(locale, {
        style: 'decimal',
        minimumFractionDigits: showDecimals ? 2 : 0,
        maximumFractionDigits: showDecimals ? 2 : 0
      });
    } else {
      fmt = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        currencyDisplay: code === 'AED' ? 'code' : 'symbol',
        minimumFractionDigits: showDecimals ? 2 : 0,
        maximumFractionDigits: showDecimals ? 2 : 0
      });
    }
    formatterCache.set(key, fmt);
  }
  return fmt;
}

/**
 * Format integer minor units in the given currency (INR default, e.g. 10000000 -> ₹1,00,000; 2550 USD -> $25.50).
 * @param {number} minorUnits
 * @param {string} [currency='INR']
 * @param {{ decimals?: boolean }} [options]
 * @returns {string}
 */
export function money(minorUnits, currency = DEFAULT_CURRENCY, options = {}) {
  if (typeof minorUnits !== 'number' || !Number.isFinite(minorUnits)) {
    throw new TypeError('Amount in minor units must be a finite number');
  }
  const code = normalizeCurrency(currency);
  const intMinor = Math.round(minorUnits);
  const isNeg = intMinor < 0;
  const absMinor = Math.abs(intMinor);
  const major = absMinor / 100;
  const hasFractional = absMinor % 100 !== 0;
  const showDecimals = options.decimals === true || (options.decimals !== false && hasFractional);
  const rawNumber = getCurrencyFormatter(code, showDecimals).format(major);
  const formatted = EXPLICIT_PREFIX[code] ? `${EXPLICIT_PREFIX[code]}${rawNumber}` : rawNumber;
  return isNeg && intMinor !== 0 ? `-${formatted}` : formatted;
}

/**
 * Apply one key press from the Create Step 2 keypad to the current amount string (supports up to 2 decimals).
 * @param {string} currentStr
 * @param {string} key
 * @returns {string}
 */
export function applyNumpadKey(currentStr, key) {
  let cur = String(currentStr ?? '0');
  if (!cur) cur = '0';
  if (key === '⌫') {
    cur = cur.slice(0, -1);
    return cur || '0';
  }
  if (key === '.') {
    if (!cur.includes('.')) {
      return `${cur}.`;
    }
    return cur;
  }
  if (key === '00') {
    if (cur.includes('.')) {
      const dec = cur.split('.')[1] || '';
      if (dec.length === 0) return `${cur}00`;
      if (dec.length === 1) return `${cur}0`;
      return cur;
    }
    if (cur && cur !== '0' && cur.length <= 5) {
      return `${cur}00`;
    }
    return cur;
  }
  if (/^\d$/.test(key)) {
    if (cur.includes('.')) {
      const dec = cur.split('.')[1] || '';
      if (dec.length < 2) {
        return `${cur}${key}`;
      }
      return cur;
    }
    if (cur === '0') {
      return key;
    }
    if (cur.length < 7) {
      return `${cur}${key}`;
    }
  }
  return cur || '0';
}

/**
 * Render the Create Step 2 keypad amount with intermediate decimal fidelity (e.g. "25." -> "CA$25.").
 * @param {string} amountStr
 * @param {string} [currency='INR']
 * @returns {string}
 */
export function formatNumpadDisplay(amountStr, currency = DEFAULT_CURRENCY) {
  const raw = String(amountStr ?? '0').trim() || '0';
  const code = normalizeCurrency(currency);
  if (!raw.includes('.')) {
    const num = Number(raw);
    return money(Math.round((Number.isFinite(num) ? num : 0) * 100), code);
  }
  const [intRaw, decRaw = ''] = raw.split('.');
  const intNum = Number(intRaw || '0');
  const intFormatted = money(Math.round((Number.isFinite(intNum) ? intNum : 0) * 100), code, { decimals: false });
  return `${intFormatted}.${decRaw.slice(0, 2)}`;
}

/**
 * Format an integer amount in paise as Indian Rupees (₹1,00,000 or ₹1,00,000.00).
 * Thin wrapper around `money(paise, 'INR', options)` kept for backward compatibility.
 */
export function inr(paise, options = {}) {
  return money(paise, DEFAULT_CURRENCY, options);
}

/**
 * Convert rupees (number or numeric string) to integer paise.
 * @param {number|string} rupees
 * @returns {number}
 */
export function rupeesToPaise(rupees) {
  const num = typeof rupees === 'string' ? Number(rupees.replace(/,/g, '').trim()) : Number(rupees);
  if (!Number.isFinite(num) || num < 0) {
    throw new RangeError('Rupees must be a non-negative finite number');
  }
  return Math.round(num * 100);
}

/**
 * Parse a user-entered payment amount in rupees; requires a strictly positive finite number (> 0).
 * @param {string|number} rawStr
 * @returns {{ ok: boolean, paise: number }}
 */
export function parseMarkPaidRupees(rawStr) {
  const s = String(rawStr ?? '').replace(/,/g, '').trim();
  if (!s) return { ok: false, paise: 0 };
  const num = Number(s);
  if (!Number.isFinite(num) || num <= 0) return { ok: false, paise: 0 };
  const paise = Math.round(num * 100);
  return paise > 0 ? { ok: true, paise } : { ok: false, paise: 0 };
}

/**
 * Convert integer paise to rupees.
 * @param {number} paise
 * @returns {number}
 */
export function paiseToRupees(paise) {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) {
    throw new TypeError('Paise must be a finite number');
  }
  return Math.round(paise) / 100;
}

/**
 * Deterministically pick an avatar background color from the README palette by hashing the name.
 * @param {string} name
 * @returns {string}
 */
export function avatarColor(name) {
  const str = String(name || '').trim();
  if (!str) return AVATAR_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/**
 * Extract single uppercase initial for avatar circle.
 * @param {string} name
 * @returns {string}
 */
export function avatarInitial(name) {
  const str = String(name || '').trim();
  if (!str) return '?';
  const chars = Array.from(str);
  return chars[0].toUpperCase();
}

/**
 * Return emoji for collection type.
 * @param {string} type
 * @returns {string}
 */
export function typeEmoji(type) {
  return TYPE_EMOJIS[type] || TYPE_EMOJIS.other;
}
