// Pure ES module for parsing pasted WhatsApp / chat lists into people entries (no DOM).

import { parsePhone } from './phone.js';
import { avatarColor } from './format.js';

const WA_EXPORT_PREFIX_RE = /^\s*(?:\[\s*\d{1,4}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*\]|\d{1,4}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?\s*-\s*)\s*([^:\n]{1,60}):\s*/iu;
const LEADING_PREFIX_RE = /^\s*(?:\(\s*[\d०-९]{1,3}\s*\)|[\d०-९]{1,3}[.):\-]+|[-•*▪◦●]+)\s*/u;
const EMOJI_TICK_RE = /[\p{Extended_Pictographic}\uFE0F\u200D✓✔☑✅❌○⭕●▪◦]/gu;
const PHONE_CANDIDATE_RE = /(?:\(\s*(?:\+|00)?\d(?:[\d .]|(?<!\s)-(?!\s)){6,16}\d\s*\)|(?:\+|00)?(?:\(\s*\+?\d{1,4}\s*\)\s*)?\d(?:[\d .]|(?<!\s)-(?!\s)){6,16}\d)/g;
const AMOUNT_NUM_PATTERN = '(?:\\d{1,3}(?:,\\d{2,3})+|\\d{1,7})(?:\\.\\d{1,2})?';
const BRACKET_AMOUNT_RE = new RegExp(`\\(\\s*(?:₹|Rs\\.?|INR)?\\s*(${AMOUNT_NUM_PATTERN})\\s*(?:\\/-)?\\s*\\)`, 'i');
const CURRENCY_AMOUNT_RE = new RegExp(`(?:₹|Rs\\.?|INR)\\s*(${AMOUNT_NUM_PATTERN})(?:\\s*\\/-)?`, 'i');
const TRAILING_SEP_AMOUNT_RE = new RegExp(`\\s[-–—:=]\\s*(?:₹|Rs\\.?|INR)?\\s*(${AMOUNT_NUM_PATTERN})(?:\\s*\\/-)?\\s*$`, 'i');
const TRAILING_COMMA_AMOUNT_RE = new RegExp(`(?:,\\s+|(?<!\\d),)\\s*(?:₹|Rs\\.?|INR)?\\s*(${AMOUNT_NUM_PATTERN})(?:\\s*\\/-)?\\s*$`, 'i');
const SLASH_DASH_AMOUNT_RE = new RegExp(`(?:^|\\s)(?:₹|Rs\\.?|INR)?\\s*(${AMOUNT_NUM_PATTERN})\\s*\\/-(?=\\s|$)`, 'i');
const BARE_AMOUNT_RE = new RegExp(`^\\s*(?:₹|Rs\\.?|INR)?\\s*(${AMOUNT_NUM_PATTERN})(?:\\s*\\/-)?\\s*$`, 'i');

function parseAmountPaise(rawNum) {
  const cleaned = String(rawNum || '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

function extractPhoneToken(line) {
  let match;
  PHONE_CANDIDATE_RE.lastIndex = 0;
  while ((match = PHONE_CANDIDATE_RE.exec(line)) !== null) {
    const token = match[0];
    const before = line.slice(Math.max(0, match.index - 4), match.index);
    if (/(?:₹|Rs\.?|INR)\s*$/i.test(before)) continue;
    const digits = token.replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) {
      return { token, start: match.index, end: match.index + token.length };
    }
  }
  return null;
}

function extractAmountToken(line) {
  for (const re of [BRACKET_AMOUNT_RE, CURRENCY_AMOUNT_RE, TRAILING_SEP_AMOUNT_RE, TRAILING_COMMA_AMOUNT_RE, SLASH_DASH_AMOUNT_RE]) {
    const m = line.match(re);
    if (m) {
      const amountPaise = parseAmountPaise(m[1]);
      if (amountPaise !== null) {
        return { rawMatch: m[0], amountPaise };
      }
    }
  }
  return null;
}

/**
 * Parse a multi-line pasted WhatsApp/chat list into candidate people rows.
 * Handles leading numbering/bullets, phones anywhere in a line, amounts in () or after -,
 * comma-separated fields, WhatsApp export prefixes, emoji/tick stripping, blank lines, and duplicate detection.
 */
export function parsePeopleList(text, defaultCc = '91') {
  const lines = String(text || '').split(/\r?\n/);
  const results = [];
  const seenNames = new Set();
  const seenPhones = new Set();

  for (const rawLine of lines) {
    let line = String(rawLine || '').replace(EMOJI_TICK_RE, ' ').trim();
    if (!line) continue;

    // Capture WhatsApp sender name before dropping prefix so number-only messages like "[06/12, 9:14 pm] Amit: 500" keep Amit
    let waSender = '';
    const waMatch = line.match(WA_EXPORT_PREFIX_RE);
    if (waMatch) {
      waSender = String(waMatch[1] || '').trim();
      line = line.slice(waMatch[0].length).trim();
    }
    if (!line) continue;

    // Skip list-numbering strip when a line starts with 5+ digits so phone numbers like "98111-22334" stay intact
    if (!/^\s*(?:\+|00)?\d{5,}/.test(line)) {
      line = line.replace(LEADING_PREFIX_RE, '').trim();
    }
    if (!line) continue;

    // Extract clear trailing/bracketed amount first so "98123 45678 - 1001" never merges into phone
    let amountPaise;
    const preBracketAmt = line.match(BRACKET_AMOUNT_RE);
    if (
      preBracketAmt &&
      !/[+\s\-]/.test(
        preBracketAmt[0]
          .replace(/^\(|\)$/g, '')
          .replace(/(?:₹|Rs\.?|INR|\/-|,)/gi, '')
          .trim()
      )
    ) {
      const parsedPaise = parseAmountPaise(preBracketAmt[1]);
      if (parsedPaise !== null) {
        amountPaise = parsedPaise;
        line = line.replace(preBracketAmt[0], ' ').trim();
      }
    }
    if (amountPaise === undefined) {
      const preTrailAmt = line.match(TRAILING_SEP_AMOUNT_RE);
      if (preTrailAmt) {
        const parsedPaise = parseAmountPaise(preTrailAmt[1]);
        if (parsedPaise !== null) {
          amountPaise = parsedPaise;
          line = line.slice(0, preTrailAmt.index).trim();
        }
      }
    }

    // Extract phone before remaining inline currency amount so "(+1 416-555-0199)" stays intact
    let phone = '';
    let rawPhone = '';
    const phoneHit = extractPhoneToken(line);
    if (phoneHit) {
      const cleanedPhoneRaw = phoneHit.token.replace(/^\(|\)$/g, '').trim();
      const parsed = parsePhone(cleanedPhoneRaw, defaultCc);
      phone = parsed.phone;
      rawPhone = parsed.rawPhone;
      line = `${line.slice(0, phoneHit.start)} ${line.slice(phoneHit.end)}`.replace(/(?:,\s*)+$/, '').trim();
    }

    // Extract any remaining optional custom amount
    if (amountPaise === undefined) {
      if (waSender && BARE_AMOUNT_RE.test(line)) {
        const bareHit = line.match(BARE_AMOUNT_RE);
        const parsedPaise = bareHit ? parseAmountPaise(bareHit[1]) : null;
        if (parsedPaise !== null) {
          amountPaise = parsedPaise;
          line = '';
        }
      }
      if (amountPaise === undefined) {
        const amtHit = extractAmountToken(line);
        if (amtHit) {
          amountPaise = amtHit.amountPaise;
          line = line.replace(amtHit.rawMatch, ' ').trim();
        }
      }
    }

    // Clean leftover separators and collapse spaces to get name
    let name = line
      .replace(/\(\s*\)/g, ' ')
      .replace(/(?:\s*,\s*)+/g, ' ')
      .replace(/^[\s\-–—:,|]+|[\s\-–—:,|]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!name && waSender && (amountPaise !== undefined || phone)) {
      name = waSender;
    }
    if (!name) continue;

    const nameKey = name.toLowerCase();
    const duplicate = seenNames.has(nameKey) || (Boolean(phone) && seenPhones.has(phone));
    seenNames.add(nameKey);
    if (phone) seenPhones.add(phone);

    const row = {
      name,
      phone,
      rawPhone,
      avatarColor: avatarColor(name),
      duplicate
    };
    if (typeof amountPaise === 'number' && amountPaise > 0) {
      row.amountPaise = amountPaise;
      row.customAmount = true;
    }
    results.push(row);
  }

  return results;
}
