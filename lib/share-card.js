// Chanda progress picture: a 1080x1080 PNG the organiser can share on WhatsApp
// ("Diwali chanda: 12 of 20 paid", progress bar, small "Made with Chanda Collector" footer).
// Pattern copied from Bonrapi (kilat/app/lib/share-card.js), product polish Job 7, 2026-11-26.
// Privacy: by default the picture shows COUNTS ONLY (no names, no amounts of any kind).
// Names appear only when the organiser ticks "Include names" (still no amounts per person).

import { computeTally } from './tally.js';
import { APP_LINK } from './wa.js';
import { drawRoundedRect, wrapText, canvasToPngBlob, shareOrDownloadBlob, loadBrandMark } from './canvas-share.js';

export const CARD_SIZE = 1080;
export const LINK_SHORT = 'chanda.sakredstudio.ca';

const COLORS = {
  bg: '#FAF8F4',
  ink: '#211B14',
  muted: '#6B5E50',
  green: '#1FA85B',
  greenDeep: '#178A4A',
  track: '#EFE6D8',
  pending: '#B45309',
  rule: '#E5DCCD'
};
const FONT = '"Mukta", "Noto Sans Devanagari", system-ui, sans-serif';

function cleanName(p) {
  return String(p?.name || '').trim();
}

/**
 * Pure model for the picture.
 * @param {object} collection
 * @param {{ tr: (key:string, vars?:object)=>string, includeNames?: boolean }} opts
 *   `tr` is t() bound to the current language.
 */
export function buildShareCardModel(collection, { tr, includeNames = false } = {}) {
  const tally = computeTally(collection);
  const title = String(collection?.title || 'Chanda').trim() || 'Chanda';
  const total = tally.totalCount;
  const paid = tally.paidCount;
  const pending = tally.pendingCount;
  const headline = tr('shareCardHeadline', { paid, total });
  const deadline = String(collection?.deadline || '').trim();
  const model = {
    width: CARD_SIZE,
    height: CARD_SIZE,
    title,
    deadline,
    paidCount: paid,
    pendingCount: pending,
    totalCount: total,
    progress: total > 0 ? paid / total : 0,
    headline,
    pendingLine: pending > 0 ? tr('shareCardPending', { count: pending }) : tr('shareCardAllPaid'),
    includeNames: Boolean(includeNames),
    paidNames: [],
    pendingNames: [],
    paidLabel: '',
    pendingLabel: '',
    footer: tr('shareCardFooter', { link: LINK_SHORT }),
    shareText: `${title}: ${headline}\n${APP_LINK}`,
    filename: `chanda-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'progress'}.png`
  };
  if (model.includeNames) {
    model.paidNames = tally.paidPeople.map(cleanName).filter(Boolean);
    model.pendingNames = tally.pendingPeople.map(cleanName).filter(Boolean);
    model.paidLabel = tr('shareCardPaidNames');
    model.pendingLabel = tr('shareCardPendingNames');
  }
  return model;
}

/** Draw the picture onto a canvas. `options.mark` = app icon image (optional). */
export function drawShareCardToCanvas(canvas, model, options = {}) {
  canvas.width = CARD_SIZE;
  canvas.height = CARD_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const W = CARD_SIZE;
  const pad = 80;
  const inner = W - pad * 2;
  const measure = (s) => (ctx.measureText ? ctx.measureText(s).width : String(s).length * 30);

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, W);
  // Green top band
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(0, 0, W, 18);

  // App mark + name, small
  let y = 110;
  const mark = options.mark;
  if (mark && mark.width && typeof ctx.drawImage === 'function') {
    ctx.save();
    drawRoundedRect(ctx, pad, y - 52, 64, 64, 16);
    ctx.clip();
    ctx.drawImage(mark, pad, y - 52, 64, 64);
    ctx.restore();
  }
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 30px ${FONT}`;
  ctx.fillText('Chanda Collector', pad + (mark && mark.width ? 84 : 0), y - 8);

  // Collection title (up to 2 lines)
  y = 225;
  ctx.fillStyle = COLORS.ink;
  ctx.font = `800 74px ${FONT}`;
  for (const line of wrapText(model.title, inner, measure, 2)) {
    ctx.fillText(line, pad, y, inner);
    y += 84;
  }

  // Optional deadline pill text
  if (model.deadline) {
    ctx.fillStyle = COLORS.pending;
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(`📅 ${model.deadline}`, pad, y - 16, inner);
    y += 28;
  }

  // Headline: "12 of 20 paid" — dynamically scale down if Hindi/Hinglish text exceeds card inner width
  y += 34;
  ctx.fillStyle = COLORS.greenDeep;
  let headlineSize = 104;
  ctx.font = `800 ${headlineSize}px ${FONT}`;
  while (headlineSize > 52 && measure(model.headline) > inner) {
    headlineSize -= 6;
    ctx.font = `800 ${headlineSize}px ${FONT}`;
  }
  ctx.fillText(model.headline, pad, y, inner);

  // Progress bar
  y += 50;
  const barH = 44;
  ctx.fillStyle = COLORS.track;
  drawRoundedRect(ctx, pad, y, inner, barH, barH / 2);
  ctx.fill();
  const fillW = Math.round(inner * Math.max(0, Math.min(1, model.progress)));
  if (fillW > 0) {
    ctx.fillStyle = COLORS.green;
    drawRoundedRect(ctx, pad, y, Math.max(fillW, barH), barH, barH / 2);
    ctx.fill();
  }

  // Pending line
  y += barH + 70;
  ctx.fillStyle = model.pendingCount > 0 ? COLORS.pending : COLORS.greenDeep;
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText(model.pendingLine, pad, y);

  // Optional names (organiser opted in)
  if (model.includeNames) {
    ctx.font = `500 32px ${FONT}`;
    const rows = [
      [model.paidLabel, model.paidNames],
      [model.pendingLabel, model.pendingNames]
    ];
    y += 30;
    for (const [label, names] of rows) {
      if (!names.length) continue;
      y += 52;
      const lines = wrapText(`${label} ${names.join(', ')}`, inner, measure, 3);
      ctx.fillStyle = COLORS.ink;
      for (const line of lines) {
        if (y > W - 150) break;
        ctx.fillText(line, pad, y);
        y += 42;
      }
    }
  }

  // Footer with the link back
  ctx.strokeStyle = COLORS.rule;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, W - 110);
  ctx.lineTo(W - pad, W - 110);
  ctx.stroke();
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 30px ${FONT}`;
  ctx.fillText(model.footer, pad, W - 58);

  return canvas;
}

/** Draw, then share the PNG through the Web Share API, or download it when sharing files is not possible. */
export async function shareOrDownloadCard(canvas, model, options = {}) {
  try {
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch {
    /* draw with fallback fonts */
  }
  drawShareCardToCanvas(canvas, model, { mark: await loadBrandMark() });
  const blob = await canvasToPngBlob(canvas);
  return shareOrDownloadBlob({
    blob,
    filename: model.filename,
    title: model.title,
    text: model.shareText,
    forceDownload: Boolean(options.forceDownload)
  });
}
