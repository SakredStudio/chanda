// Pure ES module for normalizing Indian and international phone numbers for WhatsApp (no DOM)

export const DEFAULT_COUNTRY_CODE = '91';

export const COMMON_COUNTRY_CODES = [
  { code: '91', label: 'India (+91)' },
  { code: '1', label: 'US / Canada (+1)' },
  { code: '44', label: 'UK (+44)' },
  { code: '971', label: 'UAE (+971)' },
  { code: '61', label: 'Australia (+61)' },
  { code: '65', label: 'Singapore (+65)' },
  { code: '92', label: 'Pakistan (+92)' },
  { code: '880', label: 'Bangladesh (+880)' },
  { code: '977', label: 'Nepal (+977)' }
];

const REGION_TO_CC = {
  IN: '91',
  CA: '1',
  US: '1',
  GB: '44',
  UK: '44',
  AU: '61',
  SG: '65',
  AE: '971',
  PK: '92',
  BD: '880',
  NP: '977'
};

export function normalizeCountryCode(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, 4);
  return digits || DEFAULT_COUNTRY_CODE;
}

/** First-run guess from navigator.language (e.g. 'en-CA' -> '1'); falls back to '91'. */
export function guessCountryCodeFromLocale(locale = '') {
  const parts = String(locale || '').trim().replace(/_/g, '-').split('-');
  for (let i = parts.length - 1; i >= 1; i -= 1) {
    const region = parts[i].toUpperCase();
    if (REGION_TO_CC[region]) return REGION_TO_CC[region];
  }
  return DEFAULT_COUNTRY_CODE;
}

/**
 * Normalize a phone number string:
 * - Explicit international prefix (+ or 00) -> international digits as typed (with Indian 910 fix)
 * - When defaultCc === '91': Indian rules (10 digits, leading 0, 91, 910) -> '91XXXXXXXXXX'
 * - When defaultCc !== '91': strip leading trunk '0' and prepend defaultCc unless already prefixed
 * @param {string} rawInput
 * @param {string} [defaultCc='91']
 * @returns {string}
 */
export function normalize(rawInput, defaultCc = DEFAULT_COUNTRY_CODE) {
  const str = String(rawInput ?? '').trim();
  if (!str) return '';

  // Remove common visual separators while preserving leading '+'
  const compact = str.replace(/[\s\-().\u00A0]/g, '');

  // Explicit international prefix (+ or 00)
  if (compact.startsWith('+') || compact.startsWith('00')) {
    const withoutPlus = compact.startsWith('+') ? compact.slice(1) : compact.slice(2);
    const digitsOnly = withoutPlus.replace(/\D/g, '');

    if (digitsOnly.startsWith('91')) {
      let rest = digitsOnly.slice(2);
      if (rest.length === 11 && rest.startsWith('0')) {
        rest = rest.slice(1);
      }
      if (rest.length === 10) {
        return `91${rest}`;
      }
    }
    return digitsOnly;
  }

  const digits = compact.replace(/\D/g, '');
  if (!digits) return '';

  const cc = normalizeCountryCode(defaultCc);

  if (cc === '91') {
    // 10-digit Indian number
    if (digits.length === 10) {
      return `91${digits}`;
    }
    // 11-digit Indian number with leading trunk '0'
    if (digits.length === 11 && digits.startsWith('0')) {
      return `91${digits.slice(1)}`;
    }
    // 12-digit Indian number already prefixed with '91'
    if (digits.length === 12 && digits.startsWith('91')) {
      return digits;
    }
    // 13-digit '910XXXXXXXXXX'
    if (digits.length === 13 && digits.startsWith('910')) {
      return `91${digits.slice(3)}`;
    }
    return digits;
  }

  // Non-India default country code: strip single leading trunk '0'; keep 11+ digit numbers as typed, else prepend cc unless already prefixed
  const withoutTrunk = digits.startsWith('0') && digits.length >= 7 ? digits.slice(1) : digits;
  if (withoutTrunk.length >= 11) {
    return withoutTrunk;
  }
  if (withoutTrunk.startsWith(cc) && withoutTrunk.length >= cc.length + 7) {
    return withoutTrunk;
  }
  return `${cc}${withoutTrunk}`;
}

/**
 * Normalize a phone number and keep the original raw string alongside it.
 * @param {string} rawInput
 * @param {string} [defaultCc='91']
 * @returns {{ phone: string, rawPhone: string }}
 */
export function parsePhone(rawInput, defaultCc = DEFAULT_COUNTRY_CODE) {
  const rawPhone = String(rawInput ?? '').trim();
  return {
    phone: normalize(rawPhone, defaultCc),
    rawPhone
  };
}
