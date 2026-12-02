// Official Hisaab Sheet (Chanda Pro / Treasurer Pack):
// Pure model + Print/PDF HTML generator + 1080x1520 WhatsApp-ready PNG generator.

import { computeTally, getPersonDisplayPaise } from './tally.js';
import { inr } from './format.js';
import { APP_LINK } from './wa.js';
import { drawRoundedRect, wrapText, canvasToPngBlob, shareOrDownloadBlob } from './canvas-share.js';

export const HISAAB_WIDTH = 1080;
export const HISAAB_HEIGHT = 1520;

const FONT = '"Mukta", "Noto Sans Devanagari", system-ui, sans-serif';
const COLORS = {
  bg: '#FAF8F4',
  card: '#FFFFFF',
  ink: '#211B14',
  muted: '#6B5E50',
  green: '#1FA85B',
  greenDeep: '#178A4A',
  greenTint: '#E6F5EC',
  pending: '#B07A22',
  pendingTint: '#FBF0DC',
  rule: '#E5DCCD'
};

function formatDateShort(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return String(iso).slice(0, 10);
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build a pure data model for the Official Hisaab Sheet.
 */
export function buildHisaabModel(
  collection,
  { organizerName = '', vpa = '', tr = (_k) => _k, generatedAt = new Date().toISOString() } = {}
) {
  const tally = computeTally(collection);
  const title = String(collection?.title || 'Chanda').trim() || 'Chanda';
  const deadline = String(collection?.deadline || '').trim();
  const people = Array.isArray(collection?.people) ? collection.people : [];

  let cashPaise = 0;
  let cashCount = 0;
  let onlinePaise = 0;
  let onlineCount = 0;
  const paidRows = [];
  const pendingRows = [];

  people.forEach((p, idx) => {
    const sharePaise = getPersonDisplayPaise(collection, p, idx);
    const amountStr = inr(sharePaise);
    if (p.status === 'paid') {
      const method = p.method === 'online' ? 'online' : 'cash';
      if (method === 'online') {
        onlinePaise += sharePaise;
        onlineCount += 1;
      } else {
        cashPaise += sharePaise;
        cashCount += 1;
      }
      paidRows.push({
        name: String(p.name || '').trim(),
        amountPaise: sharePaise,
        amountStr,
        method,
        methodLabel: method === 'online' ? tr('online') : tr('cash'),
        dateStr: formatDateShort(p.paidAt)
      });
    } else {
      pendingRows.push({
        name: String(p.name || '').trim(),
        amountPaise: sharePaise,
        amountStr
      });
    }
  });

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'hisaab';

  return {
    width: HISAAB_WIDTH,
    height: HISAAB_HEIGHT,
    title,
    organizerName: String(organizerName || '').trim(),
    vpa: String(vpa || '').trim(),
    deadline,
    generatedDate: formatDateShort(generatedAt),
    collectedPaise: tally.collectedPaise,
    totalPaise: tally.totalPaise,
    pendingPaise: tally.pendingPaise,
    collectedStr: inr(tally.collectedPaise),
    totalStr: inr(tally.totalPaise),
    pendingStr: inr(tally.pendingPaise),
    percent: tally.percent,
    paidCount: tally.paidCount,
    pendingCount: tally.pendingCount,
    totalCount: tally.totalCount,
    cashPaise,
    cashCount,
    cashStr: inr(cashPaise),
    onlinePaise,
    onlineCount,
    onlineStr: inr(onlinePaise),
    paidRows,
    pendingRows,
    labels: {
      sheetHeading: tr('hisaabSheetTitle'),
      colName: tr('hisaabColName'),
      colAmount: tr('hisaabColAmount'),
      colMethod: tr('hisaabColMethod'),
      colDate: tr('hisaabColDate'),
      colStatus: tr('hisaabColStatus'),
      deadline: tr('hisaabDeadline'),
      morePaid: (count) => tr('hisaabMorePaid', { count }),
      morePending: (count) => tr('hisaabMorePending', { count }),
      collected: tr('collected'),
      target: tr('hisaabTarget'),
      cash: tr('cash'),
      online: tr('online'),
      paid: tr('paid'),
      pending: tr('pending'),
      organizer: tr('hisaabOrganizer'),
      footer: tr('shareCardFooter', { link: 'chanda.sakredstudio.ca' })
    },
    filename: `chanda-hisaab-${slug}.png`,
    shareText: `${title} — ${tr('hisaabSheetTitle')}: ${inr(tally.collectedPaise)} / ${inr(tally.totalPaise)} (${tally.paidCount}/${tally.totalCount} ✓)\n${APP_LINK}`
  };
}

/**
 * Generate a clean, standalone, print/PDF-ready HTML document for the Hisaab Sheet.
 */
export function renderHisaabPrintHtml(model) {
  const paidTableRows = model.paidRows
    .map(
      (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}</td>
        <td class="num">${escapeHtml(r.amountStr)}</td>
        <td>${escapeHtml(r.methodLabel)}</td>
        <td>${escapeHtml(r.dateStr || '—')}</td>
      </tr>`
    )
    .join('');

  const pendingTableRows = model.pendingRows
    .map(
      (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}</td>
        <td class="num">${escapeHtml(r.amountStr)}</td>
        <td class="pend">${escapeHtml(model.labels.pending)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(model.title)} — ${escapeHtml(model.labels.sheetHeading)}</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Noto Sans Devanagari', sans-serif; color: #211B14; margin: 28px; background: #fff; }
    .top { border-bottom: 3px solid #1FA85B; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    h1 { margin: 0 0 4px; font-size: 24px; }
    .sub { color: #6B5E50; font-size: 13px; font-weight: 600; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
    .stat { border: 1px solid #E5DCCD; border-radius: 10px; padding: 10px 12px; background: #FAF8F4; }
    .stat .k { font-size: 12px; color: #6B5E50; font-weight: 700; }
    .stat .v { font-size: 20px; font-weight: 800; color: #178A4A; margin-top: 2px; }
    .stat.pend .v { color: #B07A22; }
    h2 { font-size: 16px; margin: 18px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 14px; }
    th, td { border-bottom: 1px solid #EFE6D8; padding: 8px 6px; text-align: left; }
    th { background: #FAF8F4; font-weight: 700; color: #6B5E50; font-size: 12px; text-transform: uppercase; }
    .num { text-align: right; font-weight: 700; }
    .pend { color: #B07A22; font-weight: 700; }
    .foot { margin-top: 24px; padding-top: 10px; border-top: 1px solid #E5DCCD; font-size: 12px; color: #857A6E; display: flex; justify-content: space-between; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <div class="sub">${escapeHtml(model.labels.sheetHeading.toUpperCase())}</div>
      <h1>${escapeHtml(model.title)}</h1>
      <div class="sub">
        ${model.organizerName ? `${escapeHtml(model.labels.organizer)}: ${escapeHtml(model.organizerName)}` : ''}
        ${model.organizerName && model.deadline ? ' · ' : ''}
        ${model.deadline ? `${escapeHtml(model.labels.deadline)}: ${escapeHtml(model.deadline)}` : ''}
        ${model.vpa ? ` · UPI: ${escapeHtml(model.vpa)}` : ''}
      </div>
    </div>
    <div class="sub">${escapeHtml(model.generatedDate)}</div>
  </div>

  <div class="grid">
    <div class="stat"><div class="k">${escapeHtml(model.labels.collected)}</div><div class="v">${escapeHtml(model.collectedStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.target)}</div><div class="v">${escapeHtml(model.totalStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.cash)} (${model.cashCount})</div><div class="v">${escapeHtml(model.cashStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.online)} (${model.onlineCount})</div><div class="v">${escapeHtml(model.onlineStr)}</div></div>
  </div>

  <h2>✓ ${escapeHtml(model.labels.paid)} (${model.paidCount})</h2>
  ${
    model.paidRows.length
      ? `<table><thead><tr><th>#</th><th>${escapeHtml(model.labels.colName)}</th><th class="num">${escapeHtml(model.labels.colAmount)}</th><th>${escapeHtml(model.labels.colMethod)}</th><th>${escapeHtml(model.labels.colDate)}</th></tr></thead><tbody>${paidTableRows}</tbody></table>`
      : `<p class="sub">—</p>`
  }

  ${
    model.pendingRows.length
      ? `<h2>○ ${escapeHtml(model.labels.pending)} (${model.pendingCount} · ${escapeHtml(model.pendingStr)})</h2>
         <table><thead><tr><th>#</th><th>${escapeHtml(model.labels.colName)}</th><th class="num">${escapeHtml(model.labels.colAmount)}</th><th>${escapeHtml(model.labels.colStatus)}</th></tr></thead><tbody>${pendingTableRows}</tbody></table>`
      : ''
  }

  <div class="foot">
    <span>${escapeHtml(model.labels.footer)}</span>
    <span>${model.paidCount}/${model.totalCount} (${model.percent}%)</span>
  </div>
</body>
</html>`;
}

/**
 * Draw the 1080x1520 Official Hisaab Sheet PNG onto a canvas for WhatsApp sharing.
 */
export function drawHisaabPngToCanvas(canvas, model) {
  canvas.width = HISAAB_WIDTH;
  canvas.height = HISAAB_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const W = HISAAB_WIDTH;
  const H = HISAAB_HEIGHT;
  const pad = 64;
  const inner = W - pad * 2;
  const measure = (s) => (ctx.measureText ? ctx.measureText(s).width : String(s).length * 20);

  // Background + top accent
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(0, 0, W, 20);

  // Header
  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(model.labels.sheetHeading.toUpperCase(), pad, 76, inner);

  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(model.generatedDate, W - pad, 76);
  ctx.textAlign = 'left';

  // Title
  ctx.fillStyle = COLORS.ink;
  ctx.font = `800 58px ${FONT}`;
  let y = 144;
  for (const line of wrapText(model.title, inner, measure, 2)) {
    ctx.fillText(line, pad, y, inner);
    y += 66;
  }

  // Organizer + Deadline meta
  const metaParts = [];
  if (model.organizerName) metaParts.push(`${model.labels.organizer}: ${model.organizerName}`);
  if (model.deadline) metaParts.push(`📅 ${model.deadline}`);
  if (metaParts.length) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(metaParts.join('  ·  '), pad, y - 10, inner);
    y += 30;
  }

  // Summary card
  const boxY = y + 8;
  const boxH = 190;
  ctx.fillStyle = COLORS.card;
  drawRoundedRect(ctx, pad, boxY, inner, boxH, 24);
  ctx.fill();
  ctx.strokeStyle = COLORS.rule;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Collected / Target
  ctx.fillStyle = COLORS.muted;
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText(`${model.labels.collected} (${model.paidCount}/${model.totalCount})`, pad + 28, boxY + 42);
  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `800 54px ${FONT}`;
  ctx.fillText(`${model.collectedStr}`, pad + 28, boxY + 104, inner / 2);
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(`/ ${model.totalStr} (${model.percent}%)`, pad + 28, boxY + 148, inner / 2);

  // Cash vs Online split on right half of summary card
  const midX = pad + Math.round(inner * 0.56);
  ctx.fillStyle = COLORS.ink;
  ctx.font = `700 28px ${FONT}`;
  ctx.fillText(`💵 ${model.labels.cash}: ${model.cashStr} (${model.cashCount})`, midX, boxY + 66, inner * 0.42);
  ctx.fillText(`📱 ${model.labels.online}: ${model.onlineStr} (${model.onlineCount})`, midX, boxY + 114, inner * 0.42);
  if (model.pendingCount > 0) {
    ctx.fillStyle = COLORS.pending;
    ctx.fillText(`○ ${model.labels.pending}: ${model.pendingStr} (${model.pendingCount})`, midX, boxY + 162, inner * 0.42);
  }

  // Itemized Paid section
  y = boxY + boxH + 54;
  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText(`✓ ${model.labels.paid} (${model.paidCount})`, pad, y);
  y += 18;

  const maxBottom = H - 110;
  const rowH = 44;
  let paidShown = 0;
  for (const r of model.paidRows) {
    if (y + rowH > maxBottom - (model.pendingRows.length > 0 ? 180 : 40)) break;
    y += rowH;
    paidShown += 1;
    ctx.fillStyle = COLORS.ink;
    ctx.font = `600 27px ${FONT}`;
    ctx.fillText(`${paidShown}. ${r.name}`, pad + 8, y, inner * 0.56);

    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText(`${r.methodLabel}${r.dateStr ? ` · ${r.dateStr}` : ''}`, pad + Math.round(inner * 0.58), y, inner * 0.24);

    ctx.fillStyle = COLORS.greenDeep;
    ctx.font = `800 27px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(r.amountStr, W - pad - 8, y);
    ctx.textAlign = 'left';
  }
  if (paidShown < model.paidRows.length) {
    y += 38;
    ctx.fillStyle = COLORS.muted;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(model.labels.morePaid(model.paidRows.length - paidShown), pad + 8, y);
  }

  // Pending section
  if (model.pendingRows.length > 0 && y + 90 < maxBottom) {
    y += 52;
    ctx.fillStyle = COLORS.pending;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(`○ ${model.labels.pending} (${model.pendingCount})`, pad, y);
    y += 16;

    let pendShown = 0;
    for (const r of model.pendingRows) {
      if (y + rowH > maxBottom - 20) break;
      y += rowH;
      pendShown += 1;
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 27px ${FONT}`;
      ctx.fillText(`${pendShown}. ${r.name}`, pad + 8, y, inner * 0.72);

      ctx.fillStyle = COLORS.pending;
      ctx.font = `800 27px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(r.amountStr, W - pad - 8, y);
      ctx.textAlign = 'left';
    }
    if (pendShown < model.pendingRows.length) {
      y += 38;
      ctx.fillStyle = COLORS.muted;
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText(model.labels.morePending(model.pendingRows.length - pendShown), pad + 8, y);
    }
  }

  // Footer
  ctx.strokeStyle = COLORS.rule;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, H - 76);
  ctx.lineTo(W - pad, H - 76);
  ctx.stroke();

  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(model.labels.footer, pad, H - 34, inner);

  return canvas;
}

export async function shareOrDownloadHisaabPng(canvas, model, options = {}) {
  drawHisaabPngToCanvas(canvas, model);
  const blob = await canvasToPngBlob(canvas);
  return shareOrDownloadBlob({
    blob,
    filename: model.filename,
    title: `${model.title} — ${model.labels.sheetHeading}`,
    text: model.shareText,
    forceDownload: Boolean(options.forceDownload)
  });
}
