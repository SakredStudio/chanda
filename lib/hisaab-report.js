// Official Hisaab Sheet (Chanda Pro / Treasurer Pack):
// Pure model + Print/PDF HTML generator + 1080x1520 WhatsApp-ready PNG generator.

import { computeTally, getPersonPaidPaise, getPersonRemainingPaise, getPersonSharePaise } from './tally.js';
import { computeKharchaSummary } from './kharcha.js';
import { money, normalizeCurrency } from './format.js';
import { APP_LINK } from './wa.js';
import { drawRoundedRect, wrapText, canvasToPngBlob, shareOrDownloadBlobs, drawPreviewWatermark } from './canvas-share.js';

export const HISAAB_WIDTH = 1080;
export const HISAAB_HEIGHT = 1520;
export const HISAAB_MAX_ROWS_PER_PAGE = 60;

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
  { organizerName = '', vpa = '', paymentDetails = '', tr = (_k) => _k, generatedAt = new Date().toISOString() } = {}
) {
  const tally = computeTally(collection);
  const currency = normalizeCurrency(collection?.currency);
  const isInr = currency === 'INR';
  const fmt = (v) => money(v, currency);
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
    const duePaise = getPersonSharePaise(collection, p, idx);
    const paidPaise = getPersonPaidPaise(collection, p, idx);
    const remainingPaise = getPersonRemainingPaise(collection, p, idx);
    if (p.status === 'paid' || p.status === 'partial') {
      const method = p.method === 'online' ? 'online' : 'cash';
      if (method === 'online') {
        onlinePaise += paidPaise;
        onlineCount += 1;
      } else {
        cashPaise += paidPaise;
        cashCount += 1;
      }
      if (p.status === 'paid') {
        paidRows.push({
          name: String(p.name || '').trim(),
          note: String(p.note || '').trim(),
          amountPaise: paidPaise,
          amountStr: fmt(paidPaise),
          method,
          methodLabel: method === 'online' ? tr('online') : tr('cash'),
          dateStr: formatDateShort(p.paidAt)
        });
      }
    }
    if (p.status !== 'paid') {
      const isPartial = p.status === 'partial';
      const paidStr = fmt(paidPaise);
      const dueStr = fmt(duePaise);
      const remainingStr = fmt(remainingPaise);
      pendingRows.push({
        name: String(p.name || '').trim(),
        note: String(p.note || '').trim(),
        isPartial,
        amountPaise: remainingPaise,
        paidPaise,
        duePaise,
        paidStr,
        dueStr,
        remainingStr,
        amountStr: isPartial ? `${paidStr}/${dueStr} (${remainingStr})` : remainingStr
      });
    }
  });

  const kharcha = computeKharchaSummary(collection);
  const expenseRows = kharcha.expenses.map((exp) => ({
    id: exp.id,
    title: exp.title,
    note: exp.note || '',
    dateStr: exp.date || '',
    amountPaise: exp.amountPaise,
    amountStr: fmt(exp.amountPaise)
  }));

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'hisaab';

  return {
    width: HISAAB_WIDTH,
    height: HISAAB_HEIGHT,
    currency,
    title,
    organizerName: String(organizerName || '').trim(),
    vpa: isInr ? String(vpa || '').trim() : '',
    paymentDetails: !isInr ? String(paymentDetails || collection?.paymentDetails || '').trim() : '',
    deadline,
    generatedDate: formatDateShort(generatedAt),
    collectedPaise: tally.collectedPaise,
    totalPaise: tally.totalPaise,
    pendingPaise: tally.pendingPaise,
    spentPaise: kharcha.spentPaise,
    balancePaise: kharcha.balancePaise,
    collectedStr: fmt(tally.collectedPaise),
    totalStr: fmt(tally.totalPaise),
    pendingStr: fmt(tally.pendingPaise),
    spentStr: fmt(kharcha.spentPaise),
    balanceStr: fmt(kharcha.balancePaise),
    percent: tally.percent,
    paidCount: tally.paidCount,
    pendingCount: tally.pendingCount,
    totalCount: tally.totalCount,
    expenseCount: expenseRows.length,
    cashPaise,
    cashCount,
    cashStr: fmt(cashPaise),
    onlinePaise,
    onlineCount,
    onlineStr: fmt(onlinePaise),
    paidRows,
    pendingRows,
    expenseRows,
    labels: {
      sheetHeading: tr('hisaabSheetTitle'),
      colName: tr('hisaabColName'),
      colAmount: tr('hisaabColAmount'),
      colMethod: tr('hisaabColMethod'),
      colDate: tr('hisaabColDate'),
      colStatus: tr('hisaabColStatus'),
      colNote: tr('hisaabColNote'),
      deadline: tr('hisaabDeadline'),
      morePaid: (count) => tr('hisaabMorePaid', { count }),
      morePending: (count) => tr('hisaabMorePending', { count }),
      collected: tr('collected'),
      target: tr('hisaabTarget'),
      spent: tr('spent'),
      balance: tr('balance'),
      expensesHeading: tr('hisaabExpensesHeading'),
      cash: tr('cash'),
      online: tr('online'),
      paid: tr('paid'),
      pending: tr('pending'),
      organizer: tr('hisaabOrganizer'),
      footer: tr('shareCardFooter', { link: 'chanda.sakredstudio.ca' })
    },
    filename: `chanda-hisaab-${slug}.png`,
    shareText: `${title} — ${tr('hisaabSheetTitle')}: ${fmt(tally.collectedPaise)} / ${fmt(tally.totalPaise)} (${tally.paidCount}/${tally.totalCount} ✓)\n${APP_LINK}`
  };
}

/**
 * Split paid, pending, & expense rows into PNG pages capped at `maxRowsPerPage` rows per image.
 * Always returns at least 1 page so even an empty collection renders cleanly.
 */
export function paginateHisaabRows(model, maxRowsPerPage = HISAAB_MAX_ROWS_PER_PAGE) {
  const paidRows = Array.isArray(model?.paidRows) ? model.paidRows : [];
  const pendingRows = Array.isArray(model?.pendingRows) ? model.pendingRows : [];
  const expenseRows = Array.isArray(model?.expenseRows) ? model.expenseRows : [];
  const limit = Math.max(1, Number(maxRowsPerPage) || HISAAB_MAX_ROWS_PER_PAGE);

  if (paidRows.length === 0 && pendingRows.length === 0 && expenseRows.length === 0) {
    return [{
      pageIndex: 0,
      totalPages: 1,
      paidRows: [],
      pendingRows: [],
      expenseRows: [],
      paidStartNum: 1,
      pendingStartNum: 1,
      expenseStartNum: 1,
      hasSummary: true
    }];
  }

  const pages = [];
  let paidIdx = 0;
  let pendIdx = 0;
  let expIdx = 0;
  while (paidIdx < paidRows.length || pendIdx < pendingRows.length || expIdx < expenseRows.length) {
    let remaining = limit;
    const paidStartNum = paidIdx + 1;
    const paidSlice = paidRows.slice(paidIdx, paidIdx + remaining);
    paidIdx += paidSlice.length;
    remaining -= paidSlice.length;

    const pendingStartNum = pendIdx + 1;
    const pendSlice = remaining > 0 ? pendingRows.slice(pendIdx, pendIdx + remaining) : [];
    pendIdx += pendSlice.length;
    remaining -= pendSlice.length;

    const expenseStartNum = expIdx + 1;
    const expSlice = remaining > 0 ? expenseRows.slice(expIdx, expIdx + remaining) : [];
    expIdx += expSlice.length;

    pages.push({
      pageIndex: pages.length,
      totalPages: 0,
      paidRows: paidSlice,
      pendingRows: pendSlice,
      expenseRows: expSlice,
      paidStartNum,
      pendingStartNum,
      expenseStartNum,
      hasSummary: pages.length === 0
    });
  }

  for (const p of pages) p.totalPages = pages.length;
  return pages;
}

/**
 * Generate the printable HTML body fragment for same-page `window.print()` via `#hisaab-print-root`.
 */
export function renderHisaabPrintFragment(model) {
  const paidTableRows = model.paidRows
    .map(
      (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}${r.note ? `<div class="note-sub">${escapeHtml(r.note)}</div>` : ''}</td>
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
        <td>${escapeHtml(r.name)}${r.note ? `<div class="note-sub">${escapeHtml(r.note)}</div>` : ''}</td>
        <td class="num">${escapeHtml(r.amountStr)}</td>
        <td class="pend">${escapeHtml(model.labels.pending)}</td>
      </tr>`
    )
    .join('');

  const expenseTableRows = (model.expenseRows || [])
    .map(
      (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.title)}${r.note ? `<div class="note-sub">${escapeHtml(r.note)}</div>` : ''}</td>
        <td class="num">${escapeHtml(r.amountStr)}</td>
        <td>${escapeHtml(r.dateStr || '—')}</td>
      </tr>`
    )
    .join('');

  return `<div class="hisaab-print-doc">
  <div class="top">
    <div>
      <div class="sub">${escapeHtml(model.labels.sheetHeading.toUpperCase())}</div>
      <h1>${escapeHtml(model.title)}</h1>
      <div class="sub">
        ${model.organizerName ? `${escapeHtml(model.labels.organizer)}: ${escapeHtml(model.organizerName)}` : ''}
        ${model.organizerName && model.deadline ? ' · ' : ''}
        ${model.deadline ? `${escapeHtml(model.labels.deadline)}: ${escapeHtml(model.deadline)}` : ''}
        ${model.currency === 'INR' && model.vpa ? ` · UPI: ${escapeHtml(model.vpa)}` : ''}
        ${model.currency !== 'INR' && model.paymentDetails ? ` · ${escapeHtml(model.paymentDetails)}` : ''}
      </div>
    </div>
    <div class="sub">${escapeHtml(model.generatedDate)}</div>
  </div>

  <div class="grid">
    <div class="stat"><div class="k">${escapeHtml(model.labels.collected)}</div><div class="v">${escapeHtml(model.collectedStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.target)}</div><div class="v">${escapeHtml(model.totalStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.cash)} (${model.cashCount})</div><div class="v">${escapeHtml(model.cashStr)}</div></div>
    <div class="stat"><div class="k">${escapeHtml(model.labels.online)} (${model.onlineCount})</div><div class="v">${escapeHtml(model.onlineStr)}</div></div>
    ${
      model.expenseCount > 0
        ? `<div class="stat pend"><div class="k">${escapeHtml(model.labels.spent)} (${model.expenseCount})</div><div class="v">${escapeHtml(model.spentStr)}</div></div>
           <div class="stat"><div class="k">${escapeHtml(model.labels.balance)}</div><div class="v">${escapeHtml(model.balanceStr)}</div></div>`
        : ''
    }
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

  ${
    model.expenseCount > 0
      ? `<h2>💸 ${escapeHtml(model.labels.expensesHeading)} (${model.expenseCount} · ${escapeHtml(model.spentStr)})</h2>
         <table><thead><tr><th>#</th><th>${escapeHtml(model.labels.colName)}</th><th class="num">${escapeHtml(model.labels.colAmount)}</th><th>${escapeHtml(model.labels.colDate)}</th></tr></thead><tbody>${expenseTableRows}</tbody></table>
         <p class="sub"><strong>${escapeHtml(model.labels.balance)}:</strong> ${escapeHtml(model.balanceStr)} (${escapeHtml(model.labels.collected)} ${escapeHtml(model.collectedStr)} − ${escapeHtml(model.labels.spent)} ${escapeHtml(model.spentStr)})</p>`
      : ''
  }

  <div class="foot">
    <span>${escapeHtml(model.labels.footer)}</span>
    <span>${model.paidCount}/${model.totalCount} (${model.percent}%)</span>
  </div>
</div>`;
}

/**
 * Generate a clean, standalone, print/PDF-ready HTML document for the Hisaab Sheet.
 */
export function renderHisaabPrintHtml(model) {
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
    .note-sub { font-size: 12px; color: #6B5E50; font-weight: 500; margin-top: 2px; }
    .foot { margin-top: 24px; padding-top: 10px; border-top: 1px solid #E5DCCD; font-size: 12px; color: #857A6E; display: flex; justify-content: space-between; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  ${renderHisaabPrintFragment(model)}
</body>
</html>`;
}

/**
 * Draw the Official Hisaab Sheet PNG onto a canvas for WhatsApp sharing.
 * When `preview` is true, keeps 1080x1520 fixed height, masks rows 4+, and draws PREVIEW watermark.
 * Otherwise grows vertically to fit all rows on the active page (up to 60 rows/page) with zero "+N more" truncation.
 */
export function drawHisaabPngToCanvas(canvas, model, { preview = false, page = null } = {}) {
  const ctx0 = canvas.getContext('2d');
  if (!ctx0) {
    canvas.width = HISAAB_WIDTH;
    canvas.height = HISAAB_HEIGHT;
    return canvas;
  }

  const W = HISAAB_WIDTH;
  const pad = 64;
  const inner = W - pad * 2;
  const measure0 = (s) => (ctx0.measureText ? ctx0.measureText(s).width : String(s).length * 20);
  ctx0.font = `800 58px ${FONT}`;
  const titleLines = wrapText(model.title, inner, measure0, 2);

  const metaParts = [];
  if (model.organizerName) metaParts.push(`${model.labels.organizer}: ${model.organizerName}`);
  if (model.deadline) metaParts.push(`📅 ${model.deadline}`);

  const activePage = preview
    ? {
        pageIndex: 0,
        totalPages: 1,
        paidRows: model.paidRows,
        pendingRows: model.pendingRows,
        expenseRows: model.expenseRows || [],
        paidStartNum: 1,
        pendingStartNum: 1,
        expenseStartNum: 1,
        hasSummary: true
      }
    : page || paginateHisaabRows(model)[0];

  const hasExpSummary = (model.expenseCount || 0) > 0;
  const summaryBoxH = hasExpSummary ? 228 : 190;
  const rowH = 44;
  let H = HISAAB_HEIGHT;
  if (!preview) {
    let estY = 144 + titleLines.length * 66 + (metaParts.length ? 30 : 0);
    if (activePage.hasSummary) {
      estY += 8 + summaryBoxH + 54;
    } else {
      estY += 28;
    }
    const showPaidHeader = activePage.paidRows.length > 0 || (activePage.hasSummary && model.paidRows.length === 0);
    if (showPaidHeader) {
      estY += 18 + activePage.paidRows.length * rowH;
    }
    if (activePage.pendingRows.length > 0) {
      estY += (showPaidHeader ? 52 : 0) + 16 + activePage.pendingRows.length * rowH;
    }
    if ((activePage.expenseRows || []).length > 0) {
      const hadAbove = showPaidHeader || activePage.pendingRows.length > 0;
      estY += (hadAbove ? 52 : 0) + 16 + activePage.expenseRows.length * rowH;
    }
    H = Math.max(HISAAB_HEIGHT, estY + 110);
  }

  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Background + top accent
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(0, 0, W, 20);

  // Header
  ctx.fillStyle = COLORS.greenDeep;
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(model.labels.sheetHeading.toUpperCase(), pad, 76, inner);

  const dateOrPage =
    activePage.totalPages > 1
      ? `${model.generatedDate}  ·  ${activePage.pageIndex + 1} / ${activePage.totalPages}`
      : model.generatedDate;
  ctx.fillStyle = COLORS.muted;
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(dateOrPage, W - pad, 76);
  ctx.textAlign = 'left';

  // Title
  ctx.fillStyle = COLORS.ink;
  ctx.font = `800 58px ${FONT}`;
  let y = 144;
  for (const line of titleLines) {
    ctx.fillText(line, pad, y, inner);
    y += 66;
  }

  // Organizer + Deadline meta
  if (metaParts.length) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 28px ${FONT}`;
    ctx.fillText(metaParts.join('  ·  '), pad, y - 10, inner);
    y += 30;
  }

  if (activePage.hasSummary) {
    const boxY = y + 8;
    const boxH = summaryBoxH;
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
    if (hasExpSummary) {
      ctx.fillStyle = COLORS.pending;
      ctx.font = `700 26px ${FONT}`;
      ctx.fillText(`💸 ${model.labels.spent}: ${model.spentStr}   ·   ${model.labels.balance}: ${model.balanceStr}`, pad + 28, boxY + 202, inner - 56);
    }
    y = boxY + boxH + 54;
  } else {
    y += 28;
  }

  const drawMaskedRow = (rowY) => {
    ctx.fillStyle = '#DED5C6';
    ctx.fillRect(pad + 8, rowY - 22, Math.round(inner * 0.48), 22);
    ctx.fillRect(pad + Math.round(inner * 0.58), rowY - 20, Math.round(inner * 0.2), 18);
    ctx.fillRect(W - pad - 110, rowY - 22, 102, 22);
  };

  let rowSeq = 0;
  const maxBottom = H - 110;
  const showPaidHeader = activePage.paidRows.length > 0 || (activePage.hasSummary && model.paidRows.length === 0);

  if (showPaidHeader) {
    ctx.fillStyle = COLORS.greenDeep;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(`✓ ${model.labels.paid} (${model.paidCount})`, pad, y);
    y += 18;

    let paidShown = 0;
    for (const r of activePage.paidRows) {
      if (preview && y + rowH > maxBottom - (activePage.pendingRows.length > 0 ? 180 : 40)) break;
      y += rowH;
      paidShown += 1;
      rowSeq += 1;
      if (preview && rowSeq > 3) {
        drawMaskedRow(y);
        continue;
      }
      const num = activePage.paidStartNum + paidShown - 1;
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 27px ${FONT}`;
      ctx.fillText(`${num}. ${r.name}${r.note ? ` (${r.note})` : ''}`, pad + 8, y, inner * 0.56);

      ctx.fillStyle = COLORS.muted;
      ctx.font = `600 24px ${FONT}`;
      ctx.fillText(`${r.methodLabel}${r.dateStr ? ` · ${r.dateStr}` : ''}`, pad + Math.round(inner * 0.58), y, inner * 0.24);

      ctx.fillStyle = COLORS.greenDeep;
      ctx.font = `800 27px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(r.amountStr, W - pad - 8, y);
      ctx.textAlign = 'left';
    }
    if (preview && paidShown < activePage.paidRows.length) {
      y += 38;
      ctx.fillStyle = COLORS.muted;
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText(model.labels.morePaid(activePage.paidRows.length - paidShown), pad + 8, y);
    }
  }

  // Pending section
  if (activePage.pendingRows.length > 0 && (!preview || y + 90 < maxBottom)) {
    if (showPaidHeader) y += 52;
    ctx.fillStyle = COLORS.pending;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(`○ ${model.labels.pending} (${model.pendingCount})`, pad, y);
    y += 16;

    let pendShown = 0;
    for (const r of activePage.pendingRows) {
      if (preview && y + rowH > maxBottom - 20) break;
      y += rowH;
      pendShown += 1;
      rowSeq += 1;
      if (preview && rowSeq > 3) {
        drawMaskedRow(y);
        continue;
      }
      const num = activePage.pendingStartNum + pendShown - 1;
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 27px ${FONT}`;
      ctx.fillText(`${num}. ${r.name}${r.note ? ` (${r.note})` : ''}`, pad + 8, y, inner * 0.72);

      ctx.fillStyle = COLORS.pending;
      ctx.font = `800 27px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(r.amountStr, W - pad - 8, y);
      ctx.textAlign = 'left';
    }
    if (preview && pendShown < activePage.pendingRows.length) {
      y += 38;
      ctx.fillStyle = COLORS.muted;
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText(model.labels.morePending(activePage.pendingRows.length - pendShown), pad + 8, y);
    }
  }

  // Expenses section (R2.1 Kharcha)
  const expRows = Array.isArray(activePage.expenseRows) ? activePage.expenseRows : [];
  if (expRows.length > 0 && (!preview || y + 90 < maxBottom)) {
    if (showPaidHeader || activePage.pendingRows.length > 0) y += 52;
    ctx.fillStyle = COLORS.pending;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(`💸 ${model.labels.expensesHeading} (${model.expenseCount} · ${model.spentStr})`, pad, y);
    y += 16;

    let expShown = 0;
    for (const r of expRows) {
      if (preview && y + rowH > maxBottom - 20) break;
      y += rowH;
      expShown += 1;
      rowSeq += 1;
      if (preview && rowSeq > 3) {
        drawMaskedRow(y);
        continue;
      }
      const num = (activePage.expenseStartNum || 1) + expShown - 1;
      ctx.fillStyle = COLORS.ink;
      ctx.font = `600 27px ${FONT}`;
      ctx.fillText(`${num}. ${r.title}${r.note ? ` (${r.note})` : ''}`, pad + 8, y, inner * 0.62);

      if (r.dateStr) {
        ctx.fillStyle = COLORS.muted;
        ctx.font = `600 24px ${FONT}`;
        ctx.fillText(r.dateStr, pad + Math.round(inner * 0.64), y, inner * 0.16);
      }

      ctx.fillStyle = COLORS.pending;
      ctx.font = `800 27px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(r.amountStr, W - pad - 8, y);
      ctx.textAlign = 'left';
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

  if (preview) {
    drawPreviewWatermark(ctx, W, H, 'PREVIEW');
  }

  return canvas;
}

export async function shareOrDownloadHisaabPng(canvas, model, options = {}) {
  const pages = paginateHisaabRows(model);
  const baseSlug = model.filename.replace(/\.png$/i, '');
  const items = [];
  for (const p of pages) {
    drawHisaabPngToCanvas(canvas, model, { page: p });
    const blob = await canvasToPngBlob(canvas);
    const filename = pages.length === 1 ? model.filename : `${baseSlug}-p${p.pageIndex + 1}.png`;
    items.push({ blob, filename });
  }
  return shareOrDownloadBlobs({
    items,
    title: `${model.title} — ${model.labels.sheetHeading}`,
    text: model.shareText,
    forceDownload: Boolean(options.forceDownload)
  });
}
