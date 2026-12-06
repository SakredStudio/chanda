// 1-Tap WhatsApp Payment Receipt Card (Chanda Pro / Treasurer Pack):
// Pure model + crisp 1080x1080 PNG receipt ready to share on WhatsApp.

import { getPersonDisplayPaise, getPersonRemainingPaise } from './tally.js';
import { money, normalizeCurrency } from './format.js';
import { APP_LINK } from './wa.js';
import { drawRoundedRect, wrapText, canvasToPngBlob, shareOrDownloadBlob, drawPreviewWatermark } from './canvas-share.js';

export const RECEIPT_SIZE = 1080;
const FONT = '"Mukta", "Noto Sans Devanagari", system-ui, sans-serif';

const COLORS = {
  bg: '#FAF8F4',
  card: '#FFFFFF',
  ink: '#211B14',
  muted: '#6B5E50',
  green: '#1FA85B',
  greenDeep: '#178A4A',
  greenTint: '#E6F5EC',
  rule: '#E5DCCD'
};

function formatReceiptDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return String(iso).slice(0, 10);
  }
}

/**
 * Build a pure data model for a 1-tap Payment Receipt Card.
 */
export function buildReceiptModel(
  collection,
  person,
  personIndex = 0,
  { organizerName = '', tr = (_k) => _k } = {}
) {
  const currency = normalizeCurrency(collection?.currency);
  const title = String(collection?.title || 'Chanda').trim() || 'Chanda';
  const personName = String(person?.name || '').trim() || 'Member';
  const sharePaise = getPersonDisplayPaise(collection, person, personIndex);
  const amountStr = money(sharePaise, currency);
  const method = person?.method === 'online' ? 'online' : 'cash';
  const methodLabel = method === 'online' ? tr('online') : tr('cash');
  const receiptNumber = personIndex + 1;
  const dateStr = formatReceiptDate(person?.paidAt || new Date().toISOString());
  const headline = tr('receiptReceived');
  const receiptLabel = tr('receiptNumber', { num: receiptNumber });
  const fromLine = tr('receiptFrom', { name: personName });
  const isPartial = person?.status === 'partial';
  const remainingPaise = isPartial ? getPersonRemainingPaise(collection, person, personIndex) : 0;
  const partialNote = isPartial && remainingPaise > 0 ? tr('receiptPartPaymentLine', { left: money(remainingPaise, currency) }) : '';
  const slug = `${title}-${personName}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'receipt';

  return {
    width: RECEIPT_SIZE,
    height: RECEIPT_SIZE,
    currency,
    receiptNumber,
    receiptLabel,
    headline,
    amountPaise: sharePaise,
    amountStr,
    isPartial,
    remainingPaise,
    partialNote,
    personName,
    fromLine,
    title,
    method,
    methodLabel,
    dateStr,
    organizerName: String(organizerName || '').trim(),
    organizerLabel: tr('hisaabOrganizer'),
    footer: tr('shareCardFooter', { link: 'chanda.sakredstudio.ca' }),
    filename: `chanda-receipt-${slug}.png`,
    shareText: `${headline} · ${amountStr} ${fromLine}${partialNote ? ` (${partialNote})` : ''} · ${title} · ${methodLabel} · ${receiptLabel}\n${APP_LINK}`
  };
}

/**
 * Draw the 1080x1080 Payment Receipt Card onto a canvas.
 * When `preview` is true, draws a diagonal PREVIEW watermark across the card.
 */
export function drawReceiptCardToCanvas(canvas, model, { preview = false } = {}) {
  canvas.width = RECEIPT_SIZE;
  canvas.height = RECEIPT_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const W = RECEIPT_SIZE;
  const pad = 76;
  const inner = W - pad * 2;
  const measure = (s) => (ctx.measureText ? ctx.measureText(s).width : String(s).length * 24);

  // Background + top accent
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, W);
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(0, 0, W, 22);

  // Inner white receipt card
  const cardX = pad;
  const cardY = 74;
  const cardW = inner;
  const cardH = W - 180;
  ctx.fillStyle = COLORS.card;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fill();
  ctx.strokeStyle = COLORS.rule;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Green checkmark circle
  const cx = W / 2;
  ctx.fillStyle = COLORS.greenTint;
  ctx.beginPath();
  ctx.arc(cx, cardY + 112, 56, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = COLORS.green;
  ctx.beginPath();
  ctx.arc(cx, cardY + 112, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 50px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('✓', cx, cardY + 129);

  // "PAYMENT RECEIVED"
  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `800 36px ${FONT}`;
  ctx.fillText(model.headline.toUpperCase(), cx, cardY + 216, cardW - 60);

  // Huge Amount
  ctx.fillStyle = COLORS.ink;
  ctx.font = `800 112px ${FONT}`;
  ctx.fillText(model.amountStr, cx, cardY + 340, cardW - 60);

  // From person
  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText(model.fromLine, cx, cardY + 416, cardW - 80);

  if (model.partialNote) {
    ctx.fillStyle = '#B07A22';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(model.partialNote, cx, cardY + 462, cardW - 80);
  }

  // Divider
  const dividerY = model.partialNote ? cardY + 494 : cardY + 464;
  ctx.strokeStyle = COLORS.rule;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 60, dividerY);
  ctx.lineTo(cardX + cardW - 60, dividerY);
  ctx.stroke();

  // Collection title
  ctx.fillStyle = COLORS.ink;
  ctx.font = `800 44px ${FONT}`;
  let y = model.partialNote ? cardY + 558 : cardY + 536;
  for (const line of wrapText(model.title, cardW - 80, measure, 2)) {
    ctx.fillText(line, cx, y, cardW - 80);
    y += 54;
  }

  // Pill: Method · Receipt # · Date
  const metaText = [model.methodLabel, model.receiptLabel, model.dateStr].filter(Boolean).join('  ·  ');
  ctx.fillStyle = COLORS.greenTint;
  drawRoundedRect(ctx, cardX + 70, y + 12, cardW - 140, 64, 32);
  ctx.fill();

  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText(metaText, cx, y + 54, cardW - 170);

  // Organizer line
  if (model.organizerName) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(`${model.organizerLabel}: ${model.organizerName}`, cx, cardY + cardH - 46, cardW - 80);
  }

  // Footer outside card
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText(model.footer, cx, W - 44, inner);
  ctx.textAlign = 'left';

  if (preview) {
    drawPreviewWatermark(ctx, W, W, 'PREVIEW');
  }

  return canvas;
}

export async function shareOrDownloadReceipt(canvas, model, options = {}) {
  drawReceiptCardToCanvas(canvas, model);
  const blob = await canvasToPngBlob(canvas);
  return shareOrDownloadBlob({
    blob,
    filename: model.filename,
    title: `${model.headline} · ${model.personName}`,
    text: model.shareText,
    forceDownload: Boolean(options.forceDownload)
  });
}
