// Pure ES module for UPI payment URI building, VPA validation, and SVG QR code generation (no DOM)

import { qrcode } from '../vendor/qrcode.js';
import { drawRoundedRect, wrapText } from './canvas-share.js';

const VPA_REGEX = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/;

/**
 * Loosely validate a UPI Virtual Payment Address (`something@handle`).
 * @param {string} vpa
 * @returns {boolean}
 */
export function isValidVpa(vpa) {
  if (typeof vpa !== 'string') return false;
  const trimmed = vpa.trim();
  if (!trimmed || trimmed.length < 3) return false;
  return VPA_REGEX.test(trimmed);
}

/**
 * Build a standard NPCI UPI deep-link URI:
 * `upi://pay?pa=<vpa>&pn=<payee name>&am=<amount>&cu=INR&tn=<collection name>`
 * All parameters are URL-encoded; throws if VPA is missing or invalid.
 * - `pn` is required by the UPI link spec, so a blank payee name is sent as "Organizer".
 * - Omits `am` when the amount is zero (an `am=0` link is rejected; the payer types the amount).
 * - Omits `am` when `includeAmount === false` (allows GPay/PhonePe personal VPA payments).
 * @param {{
 *   vpa?: string,
 *   pa?: string,
 *   payeeName?: string,
 *   pn?: string,
 *   amountPaise?: number,
 *   am?: number|string,
 *   includeAmount?: boolean,
 *   collectionName?: string,
 *   tn?: string
 * }} params
 * @returns {string}
 */
export function build(params = {}) {
  const rawVpa = String(params.vpa ?? params.pa ?? '').trim();
  if (!isValidVpa(rawVpa)) {
    throw new Error('Missing or invalid UPI VPA (expected format: name@handle)');
  }

  const rawPayee = String(params.payeeName ?? params.pn ?? '').trim();
  const rawNote = String(params.collectionName ?? params.tn ?? '').trim();
  const includeAmount = params.includeAmount !== false;

  const paEnc = encodeURIComponent(rawVpa).replace(/%40/g, '@');
  const parts = [`pa=${paEnc}`];

  parts.push(`pn=${encodeURIComponent(rawPayee || 'Organizer')}`);

  if (includeAmount) {
    let amountRupeesStr = '';
    if (typeof params.amountPaise === 'number' && Number.isFinite(params.amountPaise)) {
      const rupees = Math.max(0, Math.round(params.amountPaise)) / 100;
      amountRupeesStr = Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
    } else if (params.am !== undefined && params.am !== null && String(params.am).trim() !== '') {
      const num = Number(params.am);
      if (!Number.isFinite(num) || num < 0) {
        throw new Error('Invalid UPI amount');
      }
      amountRupeesStr = String(params.am).trim();
    } else {
      amountRupeesStr = '0';
    }
    if (Number(amountRupeesStr) > 0) parts.push(`am=${encodeURIComponent(amountRupeesStr)}`);
  }

  parts.push('cu=INR');

  if (rawNote) {
    parts.push(`tn=${encodeURIComponent(rawNote)}`);
  }

  return `upi://pay?${parts.join('&')}`;
}

/**
 * Generate an inline SVG string for a UPI URI using the vendored MIT qrcode-generator.
 * @param {string} upiUri
 * @param {number} [cellSize=3]
 * @returns {string}
 */
export function renderQrSvg(upiUri, cellSize = 3) {
  if (!upiUri || typeof upiUri !== 'string') {
    throw new Error('UPI URI string is required to generate QR SVG');
  }
  const qr = qrcode(0, 'M');
  qr.addData(upiUri);
  qr.make();
  return qr.createSvgTag({ cellSize, margin: 1, scalable: true });
}

/**
 * Draw a crisp, shareable 1080x1350 UPI Payment QR Poster onto a canvas.
 * Works offline without SVG-to-Image conversion by drawing QR modules directly.
 */
export function drawQrPosterToCanvas(canvas, {
  title = 'Chanda',
  payeeName = '',
  vpa = '',
  amountStr = '',
  deadline = '',
  upiUri = '',
  scanLabel = 'Scan with any UPI app to pay',
  footerText = 'Chanda Collector'
} = {}) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const FONT = '"Mukta", "Noto Sans Devanagari", system-ui, sans-serif';
  const pad = 72;

  // Background
  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, 0, W, H);

  // Top green accent bar
  ctx.fillStyle = '#1FA85B';
  ctx.fillRect(0, 0, W, 22);

  // Header brand
  ctx.fillStyle = '#6B5E50';
  ctx.font = `700 30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('CHANDA COLLECTOR', W / 2, 86);

  // Collection title
  ctx.fillStyle = '#211B14';
  ctx.font = `800 62px ${FONT}`;
  ctx.fillText(String(title || 'Chanda').trim(), W / 2, 166, W - pad * 2);

  // Amount or open-amount subtitle
  let y = 230;
  if (amountStr) {
    ctx.fillStyle = '#178A4A';
    ctx.font = `800 54px ${FONT}`;
    ctx.fillText(amountStr, W / 2, y, W - pad * 2);
    y += 52;
  }
  if (deadline) {
    ctx.fillStyle = '#B07A22';
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(`📅 ${deadline}`, W / 2, y, W - pad * 2);
    y += 44;
  }

  // White card behind QR
  const cardSize = 640;
  const cardX = Math.round((W - cardSize) / 2);
  const cardY = Math.max(y + 16, 280);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(cardX, cardY, cardSize, cardSize);
  ctx.strokeStyle = '#EFE6D8';
  ctx.lineWidth = 4;
  ctx.strokeRect(cardX, cardY, cardSize, cardSize);

  // Draw QR modules directly
  if (upiUri) {
    const qr = qrcode(0, 'M');
    qr.addData(upiUri);
    qr.make();
    const count = qr.getModuleCount();
    const qrPad = 48;
    const drawArea = cardSize - qrPad * 2;
    const cell = Math.floor(drawArea / count);
    const actualSize = cell * count;
    const offsetX = cardX + Math.floor((cardSize - actualSize) / 2);
    const offsetY = cardY + Math.floor((cardSize - actualSize) / 2);

    ctx.fillStyle = '#111111';
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(offsetX + c * cell, offsetY + r * cell, cell, cell);
        }
      }
    }
  }

  // Payee name & VPA below QR
  let belowY = cardY + cardSize + 64;
  if (payeeName) {
    ctx.fillStyle = '#211B14';
    ctx.font = `800 42px ${FONT}`;
    ctx.fillText(payeeName, W / 2, belowY, W - pad * 2);
    belowY += 54;
  }
  if (vpa) {
    ctx.fillStyle = '#178A4A';
    ctx.font = `800 38px ${FONT}`;
    ctx.fillText(vpa, W / 2, belowY, W - pad * 2);
    belowY += 52;
  }

  ctx.fillStyle = '#6B5E50';
  ctx.font = `600 30px ${FONT}`;
  ctx.fillText(scanLabel, W / 2, Math.min(belowY + 12, H - 96), W - pad * 2);

  // Footer rule + text
  ctx.strokeStyle = '#E5DCCD';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, H - 72);
  ctx.lineTo(W - pad, H - 72);
  ctx.stroke();

  ctx.fillStyle = '#857A6E';
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(footerText, W / 2, H - 30, W - pad * 2);
  ctx.textAlign = 'left';

  return canvas;
}

/**
 * Draw a clean 1080x1350 text-only payment poster for non-INR collections (zero QR, zero UPI).
 */
export function drawPaymentPosterToCanvas(canvas, {
  title = 'Chanda',
  payeeName = '',
  paymentDetails = '',
  amountStr = '',
  deadline = '',
  headingLabel = 'How to pay',
  noteLabel = 'Send payment using the details above',
  footerText = 'Chanda Collector'
} = {}) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const FONT = '"Mukta", "Noto Sans Devanagari", system-ui, sans-serif';
  const pad = 72;
  const inner = W - pad * 2;
  const measure = (s) => (ctx.measureText ? ctx.measureText(s).width : String(s).length * 24);

  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1FA85B';
  ctx.fillRect(0, 0, W, 22);

  ctx.fillStyle = '#6B5E50';
  ctx.font = `700 30px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('CHANDA COLLECTOR', W / 2, 86);

  ctx.fillStyle = '#211B14';
  ctx.font = `800 62px ${FONT}`;
  ctx.fillText(String(title || 'Chanda').trim(), W / 2, 166, inner);

  let y = 234;
  if (amountStr) {
    ctx.fillStyle = '#178A4A';
    ctx.font = `800 56px ${FONT}`;
    ctx.fillText(amountStr, W / 2, y, inner);
    y += 56;
  }
  if (deadline) {
    ctx.fillStyle = '#B07A22';
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(`📅 ${deadline}`, W / 2, y, inner);
    y += 48;
  }

  const cardY = Math.max(y + 28, 340);
  const cardH = 560;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, pad, cardY, inner, cardH, 32);
  ctx.fill();
  ctx.strokeStyle = '#E5DCCD';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#178A4A';
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText(String(headingLabel || 'How to pay').toUpperCase(), W / 2, cardY + 86, inner - 80);

  let cy = cardY + 170;
  if (payeeName) {
    ctx.fillStyle = '#211B14';
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText(payeeName, W / 2, cy, inner - 80);
    cy += 70;
  }

  ctx.fillStyle = '#211B14';
  ctx.font = `700 40px ${FONT}`;
  const detailLines = wrapText(String(paymentDetails || '').trim(), inner - 110, measure, 5);
  for (const line of detailLines) {
    ctx.fillText(line, W / 2, cy, inner - 96);
    cy += 58;
  }

  ctx.fillStyle = '#6B5E50';
  ctx.font = `600 30px ${FONT}`;
  ctx.fillText(noteLabel, W / 2, cardY + cardH + 74, inner);

  ctx.strokeStyle = '#E5DCCD';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, H - 72);
  ctx.lineTo(W - pad, H - 72);
  ctx.stroke();

  ctx.fillStyle = '#857A6E';
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(footerText, W / 2, H - 30, inner);
  ctx.textAlign = 'left';

  return canvas;
}
