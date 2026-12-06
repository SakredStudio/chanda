// Pure ES module for WhatsApp deep links (wa.me), localized nudge messages, and group summary text (no DOM)

import { normalize } from './phone.js';
import { money, normalizeCurrency, typeEmoji } from './format.js';
import { computeTally, getPersonRemainingPaise, getPersonPaidPaise, getPersonSharePaise } from './tally.js';

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.sakredstudio.chanda';
export const APP_LINK = PLAY_STORE_URL;
export const SHARE_LINE = `— sent with Chanda · ${APP_LINK}`;

/**
 * Ensure any outbound WhatsApp message ends with the mandatory Chanda share line.
 * @param {string} msg
 * @returns {string}
 */
export function ensureShareLine(msg) {
  const body = String(msg ?? '').trim();
  if (body.endsWith(SHARE_LINE)) {
    return body;
  }
  return body ? `${body}\n${SHARE_LINE}` : SHARE_LINE;
}

/**
 * Build a `https://wa.me/<digits>?text=<encoded>` link.
 * Properly URL-encodes Hindi Devanagari, emojis, ampersands, and newlines,
 * and appends the growth-loop share line (`— sent with Chanda · ${APP_LINK}`).
 * @param {string} phoneInput
 * @param {string} messageText
 * @returns {string}
 */
export function link(phoneInput, messageText) {
  const digits = normalize(phoneInput);
  const fullText = ensureShareLine(messageText);
  const encoded = encodeURIComponent(fullText);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Compose a localized WhatsApp nudge message for a pending person or collection.
 */
export function buildNudgeMessage({
  collection,
  person = null,
  personIndex = 0,
  lang = 'hinglish',
  vpa = '',
  paymentDetails = '',
  customTemplate = ''
}) {
  const tally = computeTally(collection);
  const currency = normalizeCurrency(collection?.currency);
  const isInr = currency === 'INR';
  const payInfo = isInr
    ? String(vpa || '').trim()
    : String(paymentDetails || collection?.paymentDetails || '').trim();
  const emoji = typeEmoji(collection?.type);
  const title = collection?.title || 'Chanda';
  const sharePaise = person
    ? getPersonRemainingPaise(collection, person, personIndex)
    : tally.perPersonDisplayPaise;
  const amountStr = money(sharePaise, currency);
  const collectedStr = money(tally.collectedPaise, currency);
  const totalStr = money(tally.totalPaise, currency);
  const personName = person?.name ? String(person.name).trim() : '';

  if (customTemplate && customTemplate.trim()) {
    const filled = customTemplate
      .replace(/\{name\}/g, personName)
      .replace(/\{title\}/g, title)
      .replace(/\{amount\}/g, amountStr)
      .replace(/\{collected\}/g, collectedStr)
      .replace(/\{total\}/g, totalStr)
      .replace(/\{vpa\}/g, payInfo);
    return ensureShareLine(filled);
  }

  const lines = [];
  if (lang === 'hi') {
    lines.push(`${emoji} *${title}*`);
    lines.push(
      personName
        ? `नमस्ते ${personName}, आपके ${amountStr} *बाकी* हैं।`
        : `आपके ${amountStr} *बाकी* हैं।`
    );
    lines.push(`अब तक: *${collectedStr} / ${totalStr}* (${tally.paidCount}/${tally.totalCount} ✓)`);
  } else if (lang === 'en') {
    lines.push(`${emoji} *${title}*`);
    lines.push(
      personName
        ? `Hi ${personName}, your ${amountStr} contribution is *pending*.`
        : `Your ${amountStr} contribution is *pending*.`
    );
    lines.push(
      `Collected so far: *${collectedStr} / ${totalStr}* (${tally.paidCount}/${tally.totalCount} ✓)`
    );
  } else {
    // hinglish default
    lines.push(`${emoji} *${title}*`);
    lines.push(
      personName
        ? `Namaste ${personName}, aapke ${amountStr} *baaki* hain.`
        : `Aapke ${amountStr} *baaki* hain.`
    );
    lines.push(`Abhi tak: *${collectedStr} / ${totalStr}* (${tally.paidCount}/${tally.totalCount} ✓)`);
  }

  if (payInfo) {
    lines.push(isInr ? `UPI: *${payInfo}*` : `*${payInfo}*`);
  }

  return ensureShareLine(lines.join('\n'));
}

/**
 * Compose a shareable group summary showing total collected, who paid (✓) and who is pending (○).
 */
export function buildSummaryText({ collection, lang = 'hinglish', vpa = '', paymentDetails = '' }) {
  const tally = computeTally(collection);
  const currency = normalizeCurrency(collection?.currency);
  const isInr = currency === 'INR';
  const payInfo = isInr
    ? String(vpa || '').trim()
    : String(paymentDetails || collection?.paymentDetails || '').trim();
  const emoji = typeEmoji(collection?.type);
  const title = collection?.title || 'Chanda';
  const collectedStr = money(tally.collectedPaise, currency);
  const totalStr = money(tally.totalPaise, currency);

  const lines = [`${emoji} *${title}*`, `${collectedStr} / ${totalStr} (${tally.paidCount}/${tally.totalCount} ✓)`];

  if (tally.paidPeople.length > 0) {
    const label = lang === 'hi' ? 'मिल गए' : lang === 'en' ? 'Paid' : 'Mil gaye';
    lines.push(`\n✓ *${label} (${tally.paidPeople.length}):*`);
    for (const p of tally.paidPeople) {
      lines.push(`• ${p.name}`);
    }
  }

  if (tally.pendingPeople.length > 0) {
    const label = lang === 'hi' ? 'बाकी' : lang === 'en' ? 'Pending' : 'Baaki';
    lines.push(`\n○ *${label} (${tally.pendingPeople.length}):*`);
    const allPeople = Array.isArray(collection?.people) ? collection.people : [];
    for (const p of tally.pendingPeople) {
      if (p.status === 'partial') {
        const idx = allPeople.findIndex((x) => x && x.id === p.id);
        const paid = getPersonPaidPaise(collection, p, idx >= 0 ? idx : 0);
        const due = getPersonSharePaise(collection, p, idx >= 0 ? idx : 0);
        lines.push(`• ${p.name} (${money(paid, currency)} / ${money(due, currency)})`);
      } else {
        lines.push(`• ${p.name}`);
      }
    }
  }

  if (payInfo) {
    lines.push(isInr ? `\nUPI: *${payInfo}*` : `\n${payInfo}`);
  }

  return ensureShareLine(lines.join('\n'));
}
