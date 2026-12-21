// Chanda Collector — P5: PWA Service Worker, Install Prompt, Settings (Language, UPI ID, Backup/Restore, About, Privacy Note)
import {
  SUPPORTED_LANGS,
  registerTranslations,
  t,
  normalizeLang
} from './lib/i18n.js';
import {
  loadState,
  updateSettings,
  addCollection,
  deleteCollection,
  setCollectionStatus,
  addPeopleToCollection,
  duplicateGroupForNewCollection,
  wipeAllData,
  removeChandaKeys,
  needsSampleClaim,
  claimSample,
  keepChangedSamples,
  canCreateCollection,
  getCountedCollectionsCount,
  FREE_COLLECTION_LIMIT,
  setPersonPaymentStatus,
  undoLastAction,
  clearUndo,
  exportBackupJson,
  importBackupJson,
  exportCollectionsCsv,
  editPerson,
  removePerson,
  editCollection,
  collectionHasPayments,
  collectionHasActivity,
  addExpense,
  editExpense,
  removeExpense,
  MAX_NOTE_LENGTH,
  MAX_PAYMENT_DETAILS_LENGTH,
  normalizePaymentDetails
} from './lib/store.js';
import {
  money,
  currencySymbol,
  currencyOptionLabel,
  normalizeCurrency,
  SUPPORTED_CURRENCIES,
  DEFAULT_CURRENCY,
  applyNumpadKey,
  formatNumpadDisplay,
  rupeesToPaise,
  parseMarkPaidRupees,
  avatarColor,
  avatarInitial,
  typeEmoji
} from './lib/format.js';
import { computeTally, getPersonSharePaise, getPersonPaidPaise, getPersonRemainingPaise } from './lib/tally.js';
import { computeKharchaSummary, MAX_EXPENSE_TITLE_LENGTH, MAX_EXPENSE_NOTE_LENGTH } from './lib/kharcha.js';
import {
  defaultPeopleTab,
  countPeopleTabs,
  filterAndSortPeople,
  shouldShowSearch
} from './lib/people-view.js';
import {
  parsePhone,
  guessCountryCodeFromLocale,
  normalizeCountryCode,
  COMMON_COUNTRY_CODES
} from './lib/phone.js';
import { parsePeopleList } from './lib/paste-list.js';
import { icon } from './lib/icons.js';
import {
  link as waLink,
  buildNudgeMessage,
  buildSummaryText,
  APP_LINK
} from './lib/wa.js';
import { isValidVpa, build as buildUpiUri, renderQrSvg, drawQrPosterToCanvas, drawPaymentPosterToCanvas } from './lib/upi.js';
import {
  isPlayBillingAvailable,
  getProPrice,
  proOwnership,
  proRevokeStep,
  PRO_MISSING_KEY,
  buyPro,
  hasPlayBridge,
  isAndroidWebView,
  acknowledgeOwned,
  shouldAutoRetryBilling
} from './lib/billing.js';
import { rateNudgeDue } from './lib/nudges.js';
import { APP_VERSION, feedbackHref, FEEDBACK_EMAIL, whatsNewAction } from './lib/whatsnew.js';
import { buildShareCardModel, drawShareCardToCanvas, shareOrDownloadCard } from './lib/share-card.js';
import { buildHisaabModel, renderHisaabPrintFragment, drawHisaabPngToCanvas, shareOrDownloadHisaabPng } from './lib/hisaab-report.js';
import { buildReceiptModel, drawReceiptCardToCanvas, shareOrDownloadReceipt } from './lib/receipt-card.js';
import { loadBrandMark, canvasToPngBlob, shareOrDownloadBlob } from './lib/canvas-share.js';
import { trackPaymentMarked, trackPulseEvent, PULSE_EVENTS } from './lib/pulse-track.js';
import {
  canNotify,
  reminderSwitchVisible,
  buildDigestSnapshot,
  buildDigestText,
  writeDigestSnapshot,
  registerPeriodicDigest,
  unregisterPeriodicDigest,
  scheduleInAppReminder,
  showReminderNotification
} from './lib/notify.js';

const PLAY_LISTING_URL = 'https://play.google.com/store/apps/details?id=com.sakredstudio.chanda';

const WHATSAPP_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.149-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.148-.669-1.611-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.71.306 1.263.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.247-.694.247-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.885 3.488"/></svg>`;

export function createDefaultDraft() {
  return {
    step: 0,
    type: 'gift',
    title: '',
    titleCustomized: false,
    currency: DEFAULT_CURRENCY,
    amountMode: 'perPerson',
    amountStr: '500',
    people: [],
    deadline: '',
    manualMode: true,
    draftName: '',
    draftPhone: '',
    draftAmount: '',
    draftNote: '',
    contactMessage: ''
  };
}

export const appContext = {
  state: loadState(),
  route: { name: 'home', params: {} },
  proSheetOpen: false,
  proSheetReason: '', // 'limit' when the sheet opened because the free limit was reached
  billingReason: '',
  wizard: createDefaultDraft(),
  activeSheetPersonId: null,
  markPaidAmountStr: null,
  markPaidError: '',
  justPaidPersonId: null,
  undoToast: null,
  detailTabByCol: {},
  detailSearch: '',
  shareQueueIndex: 0,
  shareQueueDone: false,
  nudgedPersonIds: new Set(),
  qrIncludeAmount: true,
  qrPosterOpen: false,
  qrPosterNotice: '',
  hisaabSheet: null, // { collectionId, notice }
  receiptSheet: null, // { collectionId, personId, notice }
  playBannerDismissed: false,
  showArchived: false,
  copiedTarget: '',
  settingsNotice: '',
  deferredInstallPrompt: null,
  billingAvailable: false,
  proPrice: null,
  billingBusy: false,
  billingRetrying: false,
  billingNotice: '',
  addPeopleOpen: false,
  addDraft: { name: '', phone: '', amount: '', note: '', people: [], message: '' },
  pasteSheet: null, // { target: 'wizard' | 'add', text: '', rows: null, checked: [], notice: '' }
  editPersonSheet: null,
  editCollectionSheet: null,
  expensesSheet: null,
  moreSheetOpen: false,
  confirm: null,
  inPlayApp: false, // running inside the Play-installed app (TWA), not a browser tab
  whatsNewVisible: false, // one "what's new" line, once per version (lib/whatsnew.js)
  shareCard: null, // { collectionId, includeNames, notice } while the progress-picture sheet is open
  notifyCap: null, // canNotify() result; the reminder switch shows only when it can work
  reminderPeriodicOk: false, // Periodic Background Sync registration succeeded
  ready: false
};

/**
 * Inside the Play-installed app (TWA) the first page load has an android-app:// referrer. Kept in
 * sessionStorage so a reload in the same session still knows; Play Billing being available also proves it.
 * Copied from Bonrapi (kilat/app/app.js detectPlayApp), product polish 2026-11-25.
 */
function detectPlayApp() {
  try {
    const ref = typeof document !== 'undefined' ? String(document.referrer || '') : '';
    if (ref.startsWith('android-app://com.sakredstudio.chanda')) {
      sessionStorage.setItem('chanda.inPlayApp', '1');
      return true;
    }
    return sessionStorage.getItem('chanda.inPlayApp') === '1';
  } catch {
    return false;
  }
}

/** Canvas text uses the bundled Mukta font; wait for it so Hindi is never drawn in a fallback face. */
async function fontsReady() {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch { /* fallback fonts */ }
}

function loadNudgedIds(collectionId) {
  try {
    const raw = sessionStorage.getItem(`chanda.nudged.${collectionId}`);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveNudgedIds(collectionId, set) {
  try {
    sessionStorage.setItem(`chanda.nudged.${collectionId}`, JSON.stringify([...set]));
  } catch {
    /* sessionStorage unavailable */
  }
}

function renderPlayBanner(lang) {
  if (appContext.inPlayApp || appContext.playBannerDismissed) return '';
  return `
    <div class="play-banner" role="region" aria-label="Google Play">
      ${icon('smartphone', { size: 20 })}
      <a class="play-banner__link" href="${PLAY_LISTING_URL}" target="_blank" rel="noopener">${t(lang, 'playBannerText')}</a>
      <button type="button" class="play-banner__dismiss" data-action="dismiss-play-banner" aria-label="${t(lang, 'closeSheet')}">${icon('close', { size: 18 })}</button>
    </div>`;
}

/** One plain rating card on the home list (Play app only, after real use). See lib/nudges.js. */
function renderRateCard(lang) {
  if (!rateNudgeDue(appContext.state, new Date(), { inPlayApp: appContext.inPlayApp })) return '';
  return `
    <div class="rate-card" role="note">
      <div class="rate-card__title" style="display:flex; align-items:center; gap:6px;">${icon('star', { size: 18 })}<span>${t(lang, 'rateCardTitle')}</span></div>
      <div class="rate-card__body">${t(lang, 'rateCardBody')}</div>
      <div class="rate-card__actions">
        <a class="rate-card__cta" data-action="rate-now" href="${PLAY_LISTING_URL}" target="_blank" rel="noopener">${t(lang, 'rateCardCta')}</a>
        <button type="button" class="rate-card__later" data-action="rate-later">${t(lang, 'rateCardLater')}</button>
      </div>
    </div>`;
}

/** One dismissible "what's new" line, shown once per version to returning users (lib/whatsnew.js). */
function renderWhatsNew(lang) {
  if (!appContext.whatsNewVisible) return '';
  const line = reminderSwitchVisible(appContext.notifyCap) ? 'whatsNewLine' : 'whatsNewLineNoReminder';
  return `
    <div class="rate-card" role="note" data-whats-new>
      <div class="rate-card__title">${t(lang, 'whatsNewTitle', { version: APP_VERSION })}</div>
      <div class="rate-card__body">${t(lang, line)}</div>
      <div class="rate-card__actions">
        <button type="button" class="rate-card__later" data-action="whats-new-dismiss">${t(lang, 'whatsNewDismiss')}</button>
      </div>
    </div>`;
}

function maybeRetryBilling() {
  if (!shouldAutoRetryBilling({
    isPro: Boolean(appContext.state?.settings?.isPro),
    billingAvailable: Boolean(appContext.billingAvailable),
    retrying: Boolean(appContext.billingRetrying)
  })) {
    return;
  }
  appContext.billingRetrying = true;
  initBilling()
    .finally(() => {
      appContext.billingRetrying = false;
      renderApp();
    });
}

function openProModal(reason = '') {
  appContext.proSheetOpen = true;
  appContext.proSheetReason = reason;
  appContext.billingNotice = '';
  appContext.billingReason = '';
  trackPulseEvent(PULSE_EVENTS.PAYWALL_VIEW);
  maybeRetryBilling();
  renderApp();
}

/** Turn a sample into a real collection (D17, review B1). Returns its new id, or null after opening the Pro
 *  sheet when no free place is left (then nothing has changed). */
function claimSampleOrAskPro(collectionId) {
  try {
    const { state, id } = claimSample(appContext.state, collectionId);
    appContext.state = state;
    if (id !== collectionId) {
      // Undo would bring back the ledger from before the claim, and what is added next would be lost with it.
      clearUndo();
      if (appContext.undoToast && appContext.undoToast.timerId) clearTimeout(appContext.undoToast.timerId);
      appContext.undoToast = null;
    }
    return id;
  } catch (e) {
    if (e && e.code === 'PRO_LIMIT_REACHED') {
      openProModal('sample');
      return null;
    }
    throw e;
  }
}

/** Pro was just turned on: save it, and forget earlier "no purchase" answers from before the purchase (they would
 *  count towards switching Pro off). A phone that cannot save just now (storage full or blocked) has Pro for this
 *  visit, and the next start gets it back from Google Play's purchase list. */
function turnProOn() {
  try {
    appContext.state = updateSettings(appContext.state, { isPro: true });
  } catch {
    appContext.state = { ...appContext.state, settings: { ...appContext.state.settings, isPro: true } };
  }
  try { localStorage.removeItem(PRO_MISSING_KEY); } catch { /* storage blocked */ }
}

/** After a sample became real its id changed: keep the detail screen on it. */
function followClaimedCollection(id) {
  if (appContext.route.name === 'detail' && appContext.route.params.id !== id) navigate(`#detail/${id}`);
  else renderApp();
}

/** Shared Play Billing CTA block used by Pro modal and live Hisaab/Receipt previews. */
function renderBillingActionBlock(lang, { ctaKey = 'unlockCta', ctaPlainKey = 'unlockCtaPlain', showOneTimeLine = true } = {}) {
  const noticeHtml = appContext.billingNotice
    ? `<div style="font-size:15px; font-weight:700; color:var(--pending-text); margin:0 0 10px;">${escapeHtml(appContext.billingNotice)}</div>`
    : '';
  const reasonHtml = appContext.billingReason
    ? `<div style="font-size:12px; font-weight:600; color:var(--ink-muted); margin:-6px 0 10px;">${escapeHtml(appContext.billingReason)}</div>`
    : '';
  const subNote = showOneTimeLine
    ? `<div style="font-size:13px; color:var(--ink-muted); font-weight:700; text-align:center; margin-top:8px;">${t(lang, 'oneTimeNoSub')}</div>`
    : '';

  if (appContext.state.settings.isPro) {
    return `${noticeHtml}<div style="font-size:17px; font-weight:800; color:var(--green-deep); margin:0 0 12px;">${t(lang, 'proActive')}</div>`;
  }
  if (appContext.billingAvailable) {
    return `
      ${noticeHtml}${reasonHtml}
      <button type="button" class="btn-primary" data-action="buy-pro" ${appContext.billingBusy ? 'disabled' : ''}>
        ⭐ ${appContext.proPrice ? t(lang, ctaKey, { price: escapeHtml(appContext.proPrice) }) : t(lang, ctaPlainKey)}
      </button>
      ${subNote}
      <button type="button" class="btn-secondary" data-action="restore-pro" style="margin-top:10px;" ${appContext.billingBusy ? 'disabled' : ''}>
        ${t(lang, 'restorePro')}
      </button>`;
  }
  // The Play app on a phone without a usable Chrome runs in a plain WebView, which has no billing bridge:
  // say what is needed, never "open the Play app" (the user is already in it).
  if (typeof navigator !== 'undefined' && isAndroidWebView(navigator.userAgent)) {
    return `
      ${noticeHtml}${reasonHtml}
      <p style="font-size:14px; color:var(--ink-muted); margin:0 0 10px; font-weight:600;">${t(lang, 'proNeedsChrome')}</p>
      ${subNote}`;
  }
  if (appContext.inPlayApp) {
    return `
      ${noticeHtml}${reasonHtml}
      <p style="font-size:14px; color:var(--ink-muted); margin:0 0 10px; font-weight:600;">${t(lang, 'playNoAnswer')}</p>
      <button type="button" class="btn-primary" data-action="retry-billing" ${appContext.billingBusy ? 'disabled' : ''}>
        ${t(lang, 'tryAgain')}
      </button>
      ${subNote}`;
  }
  return `
    ${noticeHtml}${reasonHtml}
    <p style="font-size:14px; color:var(--ink-muted); margin:0 0 10px; font-weight:600;">${t(lang, 'proWebNote')}</p>
    <a class="btn-primary" data-action="open-play-listing" href="${PLAY_LISTING_URL}" target="_blank" rel="noopener" style="text-decoration:none;">
      ${t(lang, 'openInPlay')}
    </a>
    ${subNote}`;
}

/** Official Hisaab Sheet modal (Pro = full export; Free = live watermarked preview + Unlock CTA). */
function renderHisaabSheet(col, lang) {
  const hs = appContext.hisaabSheet;
  if (!hs || hs.collectionId !== col.id) return '';
  const isPro = Boolean(appContext.state.settings.isPro);
  return `
    <div class="scrim" data-action="close-hisaab-sheet">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${icon('chart', { size: 22 })}<span>${t(lang, 'hisaabSheetTitle')}</span></div>
        <canvas id="hisaab-canvas" width="1080" height="1520" class="sheet-canvas-preview" aria-label="${t(lang, 'hisaabSheetTitle')}"></canvas>
        ${hs.notice ? `<div class="sheet-notice">${escapeHtml(hs.notice)}</div>` : ''}
        ${
          isPro
            ? `
          <button type="button" class="btn-wa mt-8" data-action="hisaab-share-png" data-id="${escapeHtml(col.id)}">
            ${WHATSAPP_SVG}<span>${t(lang, 'hisaabSharePng')}</span>
          </button>
          ${
            typeof window !== 'undefined' && typeof window.print === 'function'
              ? `<button type="button" class="btn-secondary mt-10" data-action="hisaab-print-pdf" data-id="${escapeHtml(col.id)}">
            ${icon('printer', { size: 20 })}<span>${t(lang, 'hisaabPrintPdf')}</span>
          </button>`
              : ''
          }`
            : renderBillingActionBlock(lang, { ctaKey: 'unlockCta', ctaPlainKey: 'unlockCtaPlain', showOneTimeLine: true })
        }
        <button type="button" class="btn-secondary mt-10" data-action="close-hisaab-sheet">${t(lang, 'closeSheet')}</button>
      </div>
    </div>`;
}

function resolvedPaymentDetails(col) {
  if (normalizeCurrency(col?.currency) === 'INR') return '';
  return normalizePaymentDetails(col?.paymentDetails || appContext.state?.settings?.paymentDetails || '');
}

function hisaabModelFor(col) {
  const lang = getLang();
  const isInr = normalizeCurrency(col?.currency) === 'INR';
  return buildHisaabModel(col, {
    organizerName: appContext.state.settings.payeeName || '',
    vpa: isInr ? appContext.state.settings.vpa || '' : '',
    paymentDetails: isInr ? '' : resolvedPaymentDetails(col),
    tr: (key, vars) => t(lang, key, vars)
  });
}

function paintHisaabPreview() {
  const hs = appContext.hisaabSheet;
  const canvas = typeof document !== 'undefined' ? document.getElementById('hisaab-canvas') : null;
  if (!hs || !canvas) return;
  const col = (appContext.state.collections || []).find((c) => c.id === hs.collectionId);
  if (!col) return;
  drawHisaabPngToCanvas(canvas, hisaabModelFor(col), { preview: !appContext.state.settings.isPro });
}

/** 1-Tap WhatsApp Payment Receipt Card modal (Pro = shareable; Free = live watermarked preview + Unlock CTA). */
function renderReceiptSheet(col, lang) {
  const rs = appContext.receiptSheet;
  if (!rs || rs.collectionId !== col.id) return '';
  const isPro = Boolean(appContext.state.settings.isPro);
  return `
    <div class="scrim" data-action="close-receipt-sheet">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${icon('receipt', { size: 22 })}<span>${t(lang, 'receiptSheetTitle')}</span></div>
        <canvas id="receipt-canvas" width="1080" height="1080" class="sheet-canvas-preview square" aria-label="${t(lang, 'receiptSheetTitle')}"></canvas>
        ${rs.notice ? `<div class="sheet-notice">${escapeHtml(rs.notice)}</div>` : ''}
        ${
          isPro
            ? `
          <button type="button" class="btn-wa mt-8" data-action="receipt-share-wa" data-id="${escapeHtml(col.id)}" data-person-id="${escapeHtml(rs.personId)}">
            ${WHATSAPP_SVG}<span>${t(lang, 'receiptShareWa')}</span>
          </button>`
            : renderBillingActionBlock(lang, { ctaKey: 'unlockCta', ctaPlainKey: 'unlockCtaPlain', showOneTimeLine: true })
        }
        <button type="button" class="btn-secondary mt-10" data-action="close-receipt-sheet">${t(lang, 'closeSheet')}</button>
      </div>
    </div>`;
}

function receiptModelFor(col, personId) {
  const lang = getLang();
  const idx = col.people.findIndex((p) => p.id === personId);
  if (idx === -1) return null;
  return buildReceiptModel(col, col.people[idx], idx, {
    organizerName: appContext.state.settings.payeeName || '',
    tr: (key, vars) => t(lang, key, vars)
  });
}

function paintReceiptPreview() {
  const rs = appContext.receiptSheet;
  const canvas = typeof document !== 'undefined' ? document.getElementById('receipt-canvas') : null;
  if (!rs || !canvas) return;
  const col = (appContext.state.collections || []).find((c) => c.id === rs.collectionId);
  if (!col) return;
  const model = receiptModelFor(col, rs.personId);
  if (model) drawReceiptCardToCanvas(canvas, model, { preview: !appContext.state.settings.isPro });
}

/** Progress-picture sheet: preview + "Include names" (off by default) + Share. See lib/share-card.js. */
function renderShareCardSheet(col, lang) {
  const sc = appContext.shareCard;
  if (!sc || sc.collectionId !== col.id) return '';
  return `
    <div class="scrim" data-action="close-share-card">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${t(lang, 'shareCardSheetTitle')}</div>
        <canvas id="share-card-canvas" width="1080" height="1080" class="sheet-canvas-preview square" aria-label="${t(lang, 'shareCardSheetTitle')}"></canvas>
        <p class="settings-muted" style="margin-bottom:10px;">${t(lang, 'shareCardPrivacy')}</p>
        <label style="display:flex; align-items:center; gap:10px; min-height:44px; font-size:16px; font-weight:700;">
          <input type="checkbox" data-action="share-card-names" ${sc.includeNames ? 'checked' : ''} style="width:22px; height:22px;" />
          <span>${t(lang, 'shareCardIncludeNames')}</span>
        </label>
        ${sc.notice ? `<div class="sheet-notice">${escapeHtml(sc.notice)}</div>` : ''}
        <button type="button" class="btn-wa mt-8" data-action="share-card-send" data-id="${escapeHtml(col.id)}">
          ${WHATSAPP_SVG}<span>${t(lang, 'shareCardShare')}</span>
        </button>
        <button type="button" class="btn-secondary mt-10" data-action="close-share-card">${t(lang, 'cancel')}</button>
      </div>
    </div>`;
}

function shareCardModelFor(col) {
  const lang = getLang();
  return buildShareCardModel(col, {
    tr: (key, vars) => t(lang, key, vars),
    includeNames: Boolean(appContext.shareCard && appContext.shareCard.includeNames)
  });
}

/** Draw the preview into the open sheet (after fonts and the icon load). */
async function paintShareCardPreview() {
  const sc = appContext.shareCard;
  const canvas = typeof document !== 'undefined' ? document.getElementById('share-card-canvas') : null;
  if (!sc || !canvas) return;
  const col = (appContext.state.collections || []).find((c) => c.id === sc.collectionId);
  if (!col) return;
  const model = shareCardModelFor(col);
  drawShareCardToCanvas(canvas, model, { mark: null });
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch { /* fallback fonts */ }
  const mark = await loadBrandMark();
  if (document.getElementById('share-card-canvas') === canvas) drawShareCardToCanvas(canvas, model, { mark });
}

function reminderModeText(lang) {
  const cap = appContext.notifyCap;
  if (!cap) return '';
  if (cap.mode === 'blocked') return t(lang, 'reminderBlocked');
  return t(lang, appContext.reminderPeriodicOk ? 'reminderModePeriodic' : 'reminderModeOpen');
}

/** Settings block for the organiser reminder. Hidden entirely where notifications cannot work. */
function renderReminderSection(lang) {
  const cap = appContext.notifyCap;
  if (!cap || !cap.supported) return '';
  const on = Boolean(appContext.state.settings.reminderEnabled);
  if (cap.mode === 'blocked') {
    return `
      <section style="background:var(--card-white); border:1px solid var(--card-border); border-radius:20px; padding:16px; display:flex; flex-direction:column; gap:8px;">
        <div style="font-size:16px; font-weight:800; color:var(--ink); display:flex; align-items:center; gap:8px;">${icon('bell', { size: 18 })}<span>${t(lang, 'reminderTitle')}</span></div>
        <p style="margin:0; font-size:14px; color:var(--ink-soft); font-weight:600; line-height:1.45;">${t(lang, 'reminderBlocked')}</p>
      </section>`;
  }
  if (!reminderSwitchVisible(cap)) return '';
  return `
    <section style="background:var(--card-white); border:1px solid var(--card-border); border-radius:20px; padding:16px; display:flex; flex-direction:column; gap:10px;">
      <div style="font-size:16px; font-weight:800; color:var(--ink); display:flex; align-items:center; gap:8px;">${icon('bell', { size: 18 })}<span>${t(lang, 'reminderTitle')}</span></div>
      <p style="margin:0; font-size:14px; color:var(--ink-soft); font-weight:600; line-height:1.45;">${t(lang, 'reminderDesc')}</p>
      <div class="lang-toggle" role="group" aria-label="${t(lang, 'reminderTitle')}" style="width:100%; justify-content:stretch;">
        <button type="button" class="lang-seg ${on ? '' : 'active'}" data-action="set-reminder" data-on="0" aria-pressed="${on ? 'false' : 'true'}" style="flex:1; min-height:44px; font-size:15px;">${t(lang, 'reminderOff')}</button>
        <button type="button" class="lang-seg ${on ? 'active' : ''}" data-action="set-reminder" data-on="1" aria-pressed="${on ? 'true' : 'false'}" style="flex:1; min-height:44px; font-size:15px;">${t(lang, 'reminderOn')}</button>
      </div>
      ${on ? `<div style="font-size:13px; color:var(--ink-muted); font-weight:600;">${reminderModeText(lang)}</div>` : ''}
    </section>`;
}

let cancelInAppReminder = null;
let reminderSyncTimer = null;

async function swRegistration() {
  try {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
    return (await navigator.serviceWorker.getRegistration()) || null;
  } catch {
    return null;
  }
}

/** Keep the digest snapshot, periodic sync and the in-app timer in line with the switch. */
async function syncReminders() {
  const on = Boolean(appContext.state.settings.reminderEnabled) && reminderSwitchVisible(appContext.notifyCap);
  const reg = await swRegistration();
  if (cancelInAppReminder) {
    cancelInAppReminder();
    cancelInAppReminder = null;
  }
  if (!on) {
    await writeDigestSnapshot(null);
    await unregisterPeriodicDigest(reg);
    appContext.reminderPeriodicOk = false;
    return;
  }
  await writeDigestSnapshot(buildDigestSnapshot(appContext.state, getLang()));
  appContext.reminderPeriodicOk = appContext.notifyCap?.periodic ? await registerPeriodicDigest(reg) : false;
  const arm = () => {
    cancelInAppReminder = scheduleInAppReminder({
      onFire: async () => {
        const text = buildDigestText(buildDigestSnapshot(appContext.state, getLang()));
        if (text) await showReminderNotification(text, await swRegistration());
        arm();
      }
    });
  };
  arm();
}

function scheduleReminderSync() {
  if (!appContext.state?.settings?.reminderEnabled) return;
  clearTimeout(reminderSyncTimer);
  reminderSyncTimer = setTimeout(() => syncReminders().catch(() => {}), 800);
}

export function resolveTheme(pref) {
  if (pref === 'dark' || pref === 'light') return pref;
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  return 'light';
}

export function applyTheme() {
  if (typeof document === 'undefined') return;
  const resolved = resolveTheme(appContext.state?.settings?.theme);
  document.documentElement.setAttribute('data-theme', resolved);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#15120F' : '#1FA85B');
}

function renderConfirmSheet(lang) {
  const c = appContext.confirm;
  if (!c) return '';
  let title = t(lang, 'deleteConfirmTitle');
  let msg = t(lang, 'deleteConfirmMsg', { title: escapeHtml(c.title || ''), count: c.count || 0 });
  let okLabel = t(lang, 'delete');
  let okClass = 'btn-danger';

  if (c.kind === 'wipe') {
    title = t(lang, 'wipeConfirmTitle');
    msg = t(lang, 'wipeConfirmMsg');
  } else if (c.kind === 'remove-person') {
    title = t(lang, 'removePersonTitle', { name: escapeHtml(c.name || '') });
    msg = t(lang, 'removePersonMsg', { name: escapeHtml(c.name || '') });
  } else if (c.kind === 'remove-person-step1') {
    title = t(lang, 'removePersonTitle', { name: escapeHtml(c.name || '') });
    msg = t(lang, 'removeConfirmStep1', { name: escapeHtml(c.name || ''), amount: escapeHtml(c.amountStr || '') });
    okLabel = t(lang, 'continueBtn');
    okClass = 'btn-primary';
  } else if (c.kind === 'remove-person-paid-final') {
    title = t(lang, 'removePaidConfirmTitle');
    msg = t(lang, 'removePaidConfirmMsg', { name: escapeHtml(c.name || ''), amount: escapeHtml(c.amountStr || '') });
  }

  return `
    <div class="scrim" data-action="confirm-cancel">
      <div class="bottom-sheet" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
          <div style="width:50px; height:50px; border-radius:15px; background:var(--saffron-tint); color:var(--danger); display:grid; place-items:center;">${icon('trash', { size: 24 })}</div>
          <div style="font-size:21px; font-weight:800;">${title}</div>
        </div>
        <p style="font-size:16px; color:var(--ink-soft); margin:0 0 18px; line-height:1.45;">${msg}</p>
        <button type="button" class="${okClass}" data-action="confirm-ok">${okLabel}</button>
        <button type="button" class="btn-secondary" data-action="confirm-cancel" style="margin-top:10px;">${t(lang, 'cancel')}</button>
      </div>
    </div>
  `;
}

function renderEditPersonSheet(col, lang) {
  const ep = appContext.editPersonSheet;
  if (!ep || ep.collectionId !== col.id) return '';
  return `
    <div class="scrim" data-action="close-edit-person">
      <div class="bottom-sheet" onclick="event.stopPropagation()" style="max-height:90dvh; overflow-y:auto;">
        <div class="sheet-handle"></div>
        <div style="font-size:20px; font-weight:800; margin-bottom:12px; display:flex; align-items:center; gap:8px;">${icon('edit', { size: 20 })}<span>${t(lang, 'editPersonBtn')}</span></div>
        <form id="edit-person-form" style="display:flex; flex-direction:column; gap:10px;">
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'personNamePlaceholder')}</span>
            <input id="edit-person-name" type="text" class="text-input" style="min-height:48px;" value="${escapeHtml(ep.name)}" required />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'personPhonePlaceholder')}</span>
            <input id="edit-person-phone" type="tel" class="text-input" style="min-height:48px;" value="${escapeHtml(ep.phone)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'personDueWithSym', { sym: currencySymbol(col.currency) })}</span>
            <input id="edit-person-amount" type="number" inputmode="decimal" min="0" class="text-input" style="min-height:48px;" value="${escapeHtml(ep.amountStr)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'noteLabel')}</span>
            <input id="edit-person-note" type="text" maxlength="${MAX_NOTE_LENGTH}" class="text-input" style="min-height:48px;" placeholder="${escapeHtml(t(lang, 'notePlaceholder'))}" value="${escapeHtml(ep.note)}" />
          </label>
          <button type="submit" class="btn-primary" style="min-height:54px; margin-top:4px;">✓ ${t(lang, 'save')}</button>
          <button type="button" class="btn-secondary" data-action="close-edit-person">${t(lang, 'cancel')}</button>
        </form>
      </div>
    </div>`;
}

function renderExpensesSheet(col, lang) {
  const es = appContext.expensesSheet;
  if (!es || es.collectionId !== col.id) return '';
  const summary = computeKharchaSummary(col);
  const curr = normalizeCurrency(col.currency);
  const sym = currencySymbol(curr);
  const isEditing = Boolean(es.editingId);
  return `
    <div class="scrim" data-action="close-expenses-sheet">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${icon('wallet', { size: 22 })}<span>${t(lang, 'expensesTitle')} (${summary.expenseCount})</span></div>
        <div class="kharcha-grid" style="margin-bottom:12px;">
          <div class="kharcha-stat collected"><div class="k">${t(lang, 'collected')}</div><div class="v">${escapeHtml(money(summary.collectedPaise, curr))}</div></div>
          <div class="kharcha-stat spent"><div class="k">${t(lang, 'spent')}</div><div class="v">${escapeHtml(money(summary.spentPaise, curr))}</div></div>
          <div class="kharcha-stat balance ${summary.balancePaise < 0 ? 'negative' : ''}"><div class="k">${t(lang, 'balance')}</div><div class="v">${escapeHtml(money(summary.balancePaise, curr))}</div></div>
        </div>

        <form id="expense-form" class="form-card" style="margin-bottom:12px;">
          <div style="font-size:14px; font-weight:800; color:var(--ink-soft);">${t(lang, isEditing ? 'editExpenseBtn' : 'addExpenseBtn')}</div>
          <input id="expense-title-input" type="text" maxlength="${MAX_EXPENSE_TITLE_LENGTH}" class="text-input" style="min-height:44px;" placeholder="${escapeHtml(t(lang, 'expenseWhatPlaceholder'))}" aria-label="${escapeHtml(t(lang, 'expenseWhatLabel'))}" value="${escapeHtml(es.title)}" required />
          <div class="expense-split-row">
            <input id="expense-amount-input" type="number" inputmode="decimal" min="1" step="0.01" class="text-input" placeholder="${escapeHtml(t(lang, 'expenseAmountLabel'))} (${escapeHtml(sym)})" aria-label="${escapeHtml(t(lang, 'expenseAmountLabel'))}" value="${escapeHtml(es.amountStr)}" required />
            <input id="expense-date-input" type="text" maxlength="24" class="text-input" placeholder="${escapeHtml(t(lang, 'expenseDateLabel'))}" aria-label="${escapeHtml(t(lang, 'expenseDateLabel'))}" value="${escapeHtml(es.date)}" />
          </div>
          <input id="expense-note-input" type="text" maxlength="${MAX_EXPENSE_NOTE_LENGTH}" class="text-input" style="min-height:44px;" placeholder="${escapeHtml(t(lang, 'expenseNotePlaceholder'))}" value="${escapeHtml(es.note)}" />
          ${es.error ? `<div data-testid="expense-error" class="inline-error-text">${escapeHtml(es.error)}</div>` : ''}
          <div class="flex-row-gap8" style="margin-top:2px;">
            <button type="submit" class="btn-primary" style="min-height:48px; flex:1; font-size:16px;">✓ ${t(lang, isEditing ? 'save' : 'addExpenseBtn')}</button>
            ${isEditing ? `<button type="button" class="btn-secondary" data-action="cancel-edit-expense" style="min-height:48px; width:auto; padding:0 16px; font-size:14px;">${t(lang, 'cancel')}</button>` : ''}
          </div>
        </form>

        ${
          summary.expenses.length === 0
            ? `<div style="font-size:14px; color:var(--ink-muted); font-weight:600; text-align:center; padding:10px 4px;">${t(lang, 'noExpensesYet')}</div>`
            : `<div class="expense-list">
              ${summary.expenses
                .map(
                  (exp) => `
                <div class="expense-row">
                  <div class="flex-1-min">
                    <div class="expense-row-title">${escapeHtml(exp.title)}</div>
                    ${exp.date || exp.note ? `<div class="expense-row-sub">${[escapeHtml(exp.date || ''), escapeHtml(exp.note || '')].filter(Boolean).join(' · ')}</div>` : ''}
                  </div>
                  <div class="expense-row-amt">${escapeHtml(money(exp.amountPaise, curr))}</div>
                  <button type="button" class="icon-btn" data-action="open-edit-expense" data-id="${escapeHtml(col.id)}" data-expense-id="${escapeHtml(exp.id)}" aria-label="${t(lang, 'editExpenseBtn')}">${icon('edit', { size: 18 })}</button>
                  <button type="button" class="icon-btn icon-btn-danger" data-action="delete-expense" data-id="${escapeHtml(col.id)}" data-expense-id="${escapeHtml(exp.id)}" aria-label="${t(lang, 'deleteExpenseBtn')}">${icon('trash', { size: 18 })}</button>
                </div>`
                )
                .join('')}
            </div>`
        }

        <button type="button" class="btn-secondary mt-12" data-action="close-expenses-sheet">${t(lang, 'closeSheet')}</button>
      </div>
    </div>`;
}

function renderEditCollectionSheet(col, lang) {
  const ec = appContext.editCollectionSheet;
  if (!ec || ec.collectionId !== col.id) return '';
  const locked = collectionHasPayments(col);
  const currencyLocked = collectionHasActivity(col);
  const editCurr = normalizeCurrency(ec.currency || col.currency);
  const types = ['gift', 'festival', 'trip', 'condolence', 'party', 'other'];
  return `
    <div class="scrim" data-action="close-edit-collection">
      <div class="bottom-sheet" onclick="event.stopPropagation()" style="max-height:92dvh; overflow-y:auto;">
        <div class="sheet-handle"></div>
        <div style="font-size:20px; font-weight:800; margin-bottom:12px; display:flex; align-items:center; gap:8px;">${icon('edit', { size: 20 })}<span>${t(lang, 'editCollectionTitle')}</span></div>
        <form id="edit-collection-form" style="display:flex; flex-direction:column; gap:10px;">
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'collectionTitleLabel')}</span>
            <input id="edit-col-title" type="text" class="text-input" style="min-height:48px;" value="${escapeHtml(ec.title)}" required />
          </label>
          <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:6px;">
            ${types
              .map(
                (tp) => `
              <button type="button" class="type-tile ${ec.type === tp ? 'selected' : ''}" style="min-height:66px; padding:8px 4px; border-radius:14px;" data-action="edit-col-type" data-type="${tp}">
                <span style="font-size:22px;">${typeEmoji(tp)}</span>
                <span style="font-size:12px; font-weight:800;">${t(lang, `type_${tp}`)}</span>
              </button>`
              )
              .join('')}
          </div>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'deadlineOptional')}</span>
            <input id="edit-col-deadline" type="text" class="text-input" style="min-height:48px;" placeholder="e.g. 25 October" value="${escapeHtml(ec.deadline)}" />
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
            <span>${t(lang, 'currencyLabel')}</span>
            <select id="edit-col-currency" class="text-input" style="min-height:48px;" ${currencyLocked ? 'disabled' : ''}>
              ${SUPPORTED_CURRENCIES.map((code) => `<option value="${code}" ${editCurr === code ? 'selected' : ''}>${escapeHtml(currencyOptionLabel(code))}</option>`).join('')}
            </select>
          </label>
          ${currencyLocked ? `<div style="font-size:12px; color:var(--ink-muted); font-weight:600; margin-top:-4px;">${t(lang, 'currencyLockedReason')}</div>` : ''}
          ${
            editCurr !== 'INR'
              ? `<label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
              <span>${t(lang, 'paymentDetailsTitle')}</span>
              <input id="edit-col-payment-details" type="text" maxlength="${MAX_PAYMENT_DETAILS_LENGTH}" class="text-input" style="min-height:48px;" placeholder="${escapeHtml(t(lang, 'paymentDetailsPlaceholder'))}" value="${escapeHtml(ec.paymentDetails ?? col.paymentDetails ?? '')}" />
            </label>`
              : ''
          }
          ${
            locked
              ? `<div style="font-size:13px; color:var(--pending-text); background:var(--saffron-tint); padding:10px 12px; border-radius:12px; font-weight:700; line-height:1.4;">${t(lang, 'amountLockedReason')}</div>`
              : `
            <div class="mode-pill-group" role="group" aria-label="Amount mode" style="align-self:flex-start;">
              <button type="button" class="mode-pill ${ec.amountMode === 'perPerson' ? 'active' : ''}" data-action="edit-col-mode" data-mode="perPerson">${t(lang, 'perPerson')}</button>
              <button type="button" class="mode-pill ${ec.amountMode === 'total' ? 'active' : ''}" data-action="edit-col-mode" data-mode="total">${t(lang, 'totalAmount')}</button>
            </div>
            <label style="display:flex; flex-direction:column; gap:4px; font-size:13px; font-weight:700; color:var(--ink-soft);">
              <span>${ec.amountMode === 'total' ? t(lang, 'totalAmount') : t(lang, 'perPerson')} (${escapeHtml(currencySymbol(editCurr))})</span>
              <input id="edit-col-amount" type="number" inputmode="decimal" min="1" class="text-input" style="min-height:48px;" value="${escapeHtml(ec.amountStr)}" />
            </label>`
          }
          <button type="submit" class="btn-primary" style="min-height:54px; margin-top:4px;">✓ ${t(lang, 'save')}</button>
          <button type="button" class="btn-secondary" data-action="close-edit-collection">${t(lang, 'cancel')}</button>
        </form>
      </div>
    </div>`;
}

function renderAddPeopleSheet(col, lang) {
  if (!appContext.addPeopleOpen) return '';
  const d = appContext.addDraft;
  return `
    <div class="scrim" data-action="close-add-people">
      <div class="bottom-sheet sheet-with-footer" onclick="event.stopPropagation()">
        <div class="sheet-scroll-body">
          <div class="sheet-handle"></div>
          <div style="font-size:21px; font-weight:800; margin-bottom:10px; display:flex; align-items:center; gap:8px;">${icon('plus', { size: 22 })}<span>${t(lang, 'addPeople')}</span></div>
          <div style="display:flex; gap:8px; margin-bottom:10px;">
            <button type="button" class="btn-secondary" data-action="add-people-contacts" style="flex:1; min-height:50px; font-size:15px;">
              ${icon('contacts', { size: 18 })}<span>${t(lang, 'fromContacts')}</span>
            </button>
            <button type="button" class="btn-secondary" data-action="open-paste-list" data-target="add" style="flex:1; min-height:50px; font-size:15px;">
              ${icon('clipboard', { size: 18 })}<span>${t(lang, 'pasteListBtn')}</span>
            </button>
          </div>
          ${d.message ? `<div style="font-size:13px; color:var(--pending-text); background:var(--saffron-tint); padding:8px 12px; border-radius:12px; font-weight:600; margin-bottom:8px;">${escapeHtml(d.message)}</div>` : ''}
          <form id="add-people-form" style="display:flex; flex-direction:column; gap:8px;">
            <input id="add-name-input" type="text" class="text-input" style="min-height:48px;" placeholder="${escapeHtml(t(lang, 'personNamePlaceholder'))}" value="${escapeHtml(d.name)}" />
            <div class="add-person-split-row">
              <input id="add-phone-input" type="tel" class="text-input" placeholder="${escapeHtml(t(lang, 'personPhonePlaceholder'))}" value="${escapeHtml(d.phone)}" />
              <input id="add-amount-input" type="number" inputmode="decimal" min="0" class="text-input" placeholder="${escapeHtml(t(lang, 'customAmountWithSym', { sym: currencySymbol(col.currency) }))}" value="${escapeHtml(d.amount || '')}" />
            </div>
            <input id="add-note-input" type="text" maxlength="${MAX_NOTE_LENGTH}" class="text-input" style="min-height:46px; font-size:15px;" placeholder="${escapeHtml(t(lang, 'notePlaceholder'))}" value="${escapeHtml(d.note || '')}" />
            <button type="submit" class="btn-primary" style="min-height:48px; font-size:17px;">${t(lang, 'addPersonBtn')}</button>
          </form>
          ${d.people.length ? `
          <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
            ${d.people.map((p, idx) => `
              <div class="draft-person-row">
                <div class="avatar-circle" style="background:${p.avatarColor}; width:44px; height:44px; min-width:44px;">${escapeHtml(avatarInitial(p.name))}</div>
                <div style="flex:1; min-width:0;">
                  <div style="font-size:17px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.name)}</div>
                  <div style="font-size:13px; color:var(--ink-muted);">
                    ${[escapeHtml(p.rawPhone), typeof p.amountPaise === 'number' ? money(p.amountPaise, col.currency) : '', escapeHtml(p.note || '')].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <button type="button" class="remove-circle-btn" data-action="remove-add-person" data-index="${idx}" aria-label="Remove ${escapeHtml(p.name)}">${icon('close', { size: 16 })}</button>
              </div>`).join('')}
          </div>` : ''}
        </div>
        <div class="sheet-sticky-footer">
          <button type="button" class="btn-primary" data-action="save-add-people" data-id="${escapeHtml(col.id)}" ${d.people.length ? '' : 'disabled'}>
            ✓ ${t(lang, 'save')} (${d.people.length})
          </button>
          <button type="button" class="btn-secondary" data-action="close-add-people">${t(lang, 'cancel')}</button>
        </div>
      </div>
    </div>
  `;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function initI18n() {
  await Promise.all(
    SUPPORTED_LANGS.map(async (lang) => {
      const res = await fetch(`./i18n/${lang}.json`);
      if (!res.ok) throw new Error(`Failed to load ./i18n/${lang}.json`);
      const dict = await res.json();
      registerTranslations(lang, dict);
    })
  );
}

export function getLang() {
  return normalizeLang(appContext.state?.settings?.lang);
}

export function setLang(lang, markPicked = true) {
  const norm = normalizeLang(lang);
  appContext.state = updateSettings(appContext.state, {
    lang: norm,
    hasPickedLang: markPicked ? true : appContext.state.settings.hasPickedLang
  });
  if (!appContext.wizard.titleCustomized) {
    appContext.wizard.title = t(norm, `preset_${appContext.wizard.type}`);
  }
  document.documentElement.lang = norm === 'hi' ? 'hi' : 'en';
  renderApp();
}

export function parseHash(hash = window.location.hash) {
  const clean = (hash || '').replace(/^#\/?/, '').trim();
  if (!clean) {
    return {
      name: appContext.state?.settings?.hasPickedLang ? 'home' : 'lang',
      params: {}
    };
  }
  const [name, id] = clean.split('/');
  return { name: name || 'home', params: { id: id || '' } };
}

export function navigate(hash) {
  if (window.location.hash === hash) {
    appContext.route = parseHash(hash);
    renderApp();
  } else {
    window.location.hash = hash;
  }
}

export function renderLanguageToggle() {
  const current = getLang();
  const segments = [
    { code: 'en', label: 'A', title: 'English' },
    { code: 'hi', label: 'अ', title: 'हिंदी' },
    { code: 'hinglish', label: 'Aa', title: 'Hinglish' }
  ];
  return `
    <div class="lang-toggle" role="group" aria-label="Language">
      ${segments
        .map(
          (s) => `
        <button
          type="button"
          class="lang-seg ${current === s.code ? 'active' : ''}"
          data-action="set-lang"
          data-lang="${s.code}"
          title="${s.title}"
          aria-pressed="${current === s.code ? 'true' : 'false'}"
        >${s.label}</button>
      `
        )
        .join('')}
    </div>
  `;
}

export function seedSampleCollections() {
  const lang = getLang();
  const samples = [
    {
      id: 'col_sample_farewell',
      type: 'gift',
      title: t(lang, 'preset_gift'),
      amountMode: 'perPerson',
      amountPerPersonPaise: 100000,
      deadline: '25 October',
      people: [
        { id: 'p1', name: 'Priya Sharma', phone: '919876543210', status: 'paid', method: 'cash' },
        { id: 'p2', name: 'Amit Kumar', phone: '919876543211', status: 'paid', method: 'online' },
        { id: 'p3', name: 'Sunita Rao', phone: '919876543212', status: 'pending' },
        { id: 'p4', name: 'Vikram Singh', phone: '919876543213', status: 'paid', method: 'cash' },
        { id: 'p5', name: 'Neha Gupta', phone: '919876543214', status: 'pending' },
        ...Array.from({ length: 11 }, (_, i) => ({
          id: `p_paid_${i + 6}`,
          name: `Member ${i + 6}`,
          phone: `9198765432${String(15 + i).padStart(2, '0')}`,
          status: 'paid',
          method: i % 2 === 0 ? 'online' : 'cash'
        })),
        ...Array.from({ length: 4 }, (_, i) => ({
          id: `p_pend_${i + 17}`,
          name: `Member ${i + 17}`,
          phone: `9198765432${String(26 + i).padStart(2, '0')}`,
          status: 'pending'
        }))
      ]
    },
    {
      id: 'col_sample_diwali',
      type: 'festival',
      title: t(lang, 'preset_festival'),
      amountMode: 'perPerson',
      amountPerPersonPaise: 50000,
      people: Array.from({ length: 24 }, (_, i) => ({
        id: `d_${i + 1}`,
        name: `Resident ${i + 1}`,
        phone: `9198111122${String(10 + i).padStart(2, '0')}`,
        status: i < 17 ? 'paid' : 'pending',
        method: 'online'
      }))
    },
    {
      id: 'col_sample_goa',
      type: 'trip',
      title: t(lang, 'preset_trip'),
      amountMode: 'perPerson',
      amountPerPersonPaise: 200000,
      people: Array.from({ length: 15 }, (_, i) => ({
        id: `g_${i + 1}`,
        name: `Friend ${i + 1}`,
        phone: `9198222233${String(10 + i).padStart(2, '0')}`,
        status: i < 11 ? 'paid' : 'pending',
        method: 'online'
      }))
    }
  ];

  for (const s of samples) {
    if (canCreateCollection(appContext.state)) {
      appContext.state = addCollection(appContext.state, s);
    }
  }
  renderApp();
}

function renderLangPickScreen() {
  const current = getLang();
  const options = [
    { code: 'en', tile: 'A', name: 'English', sub: 'Angrezi' },
    { code: 'hi', tile: 'अ', name: 'हिंदी', sub: 'Hindi' },
    { code: 'hinglish', tile: 'Aa', name: 'Hinglish', sub: 'Roman Hindi · easiest' }
  ];

  return `
    <main class="screen" data-screen="lang">
      <div class="lang-hero">
        <div class="logo-tile"><img src="./icons/icon-192.png" alt="" width="72" height="72"></div>
        <div style="font-size:25px; font-weight:800; line-height:1.25;">Choose language</div>
        <div style="font-size:21px; font-weight:700; color:var(--ink-soft);">भाषा चुनें</div>
        <div style="font-size:18px; font-weight:600; color:var(--ink-muted);">Bhasha chunein</div>
      </div>

      <div class="lang-card-list" role="radiogroup" aria-label="Choose language">
        ${options
          .map((opt) => {
            const selected = current === opt.code;
            return `
            <button
              type="button"
              class="lang-pick-card ${selected ? 'selected' : ''}"
              data-action="pick-lang-card"
              data-lang="${opt.code}"
              role="radio"
              aria-checked="${selected ? 'true' : 'false'}"
            >
              <div class="lang-pick-tile">${opt.tile}</div>
              <div style="flex:1; min-width:0;">
                <div style="font-size:25px; font-weight:800; line-height:1.15;">${opt.name}</div>
                <div style="font-size:15px; color:var(--ink-muted); font-weight:500;">${opt.sub}</div>
              </div>
              <div class="lang-pick-radio">${selected ? '✓' : ''}</div>
            </button>
          `;
          })
          .join('')}
      </div>

      <div class="bottom-bar">
        <button type="button" class="btn-primary" data-action="lang-continue">
          <span>Next · आगे · Aage</span>
          <span style="font-size:24px;">→</span>
        </button>
      </div>
    </main>
  `;
}

function renderCollectionCard(col, lang) {
  const tally = computeTally(col);
  const emoji = typeEmoji(col.type);
  const collectedStr = money(tally.collectedPaise, col.currency);
  const totalStr = money(tally.totalPaise, col.currency);

  return `
    <button
      type="button"
      class="collection-card"
      data-action="open-collection"
      data-id="${escapeHtml(col.id)}"
    >
      <div class="collection-card-top">
        <div class="collection-type-icon">${emoji}</div>
        <div class="flex-1-min">
          <div class="card-title-row">${escapeHtml(col.title)}</div>
          <div class="card-meta-row">
            ${tally.totalCount === 1 ? t(lang, 'peopleCountOne') : t(lang, 'peopleCount', { count: tally.totalCount })}${col.deadline ? ` · <span class="card-deadline-inline">${icon('calendar', { size: 13 })}${escapeHtml(col.deadline)}</span>` : ''}
          </div>
        </div>
        <div class="collection-pct-chip">${tally.percent}%</div>
      </div>

      <div class="progress-track">
        <div class="progress-fill" style="width:${tally.percent}%;"></div>
      </div>

      <div class="collection-card-bottom">
        <div class="card-amount-row">
          ${collectedStr} <span class="card-total-sub">/ ${totalStr}</span>
        </div>
        <div class="card-ratio-pill">
          ${tally.paidCount}/${tally.totalCount} ✓
        </div>
      </div>
    </button>
  `;
}

function paintProModalThumbs() {
  if (!appContext.proSheetOpen || typeof document === 'undefined') return;
  const hisaabCanvas = document.getElementById('pro-thumb-hisaab');
  const receiptCanvas = document.getElementById('pro-thumb-receipt');
  if (!hisaabCanvas && !receiptCanvas) return;

  const lang = getLang();
  const cols = appContext.state?.collections || [];
  const routeId = appContext.route?.params?.id;
  const activeCol = (routeId && cols.find((c) => c.id === routeId)) || cols.find((c) => (c.people || []).length > 0);
  const sampleCol = activeCol && activeCol.people.length > 0
    ? activeCol
    : {
        id: 'pro_sample',
        title: t(lang, 'preset_festival'),
        type: 'festival',
        currency: DEFAULT_CURRENCY,
        amountMode: 'perPerson',
        amountPerPersonPaise: 50000,
        expenses: [],
        people: [
          { id: 'sp1', name: 'Priya Sharma', status: 'paid', method: 'cash' },
          { id: 'sp2', name: 'Amit Verma', status: 'paid', method: 'online' },
          { id: 'sp3', name: 'Rohan Mehta', status: 'pending' }
        ]
      };

  if (hisaabCanvas) {
    drawHisaabPngToCanvas(hisaabCanvas, hisaabModelFor(sampleCol), { preview: true });
  }
  if (receiptCanvas) {
    let paidIdx = sampleCol.people.findIndex((p) => p.status === 'paid' || p.status === 'partial');
    let receiptCol = sampleCol;
    if (paidIdx === -1) {
      paidIdx = 0;
      receiptCol = {
        ...sampleCol,
        people: sampleCol.people.map((p, idx) => (idx === 0 ? { ...p, status: 'paid', method: 'cash' } : p))
      };
    }
    const rModel = receiptModelFor(receiptCol, receiptCol.people[paidIdx].id);
    if (rModel) drawReceiptCardToCanvas(receiptCanvas, rModel, { preview: true });
  }
}

function renderProModal(lang) {
  if (!appContext.proSheetOpen) return '';
  const displayPrice = appContext.proPrice || t(lang, 'pricePlay'); // never a typed-in figure: Play sets the price
  const benefits = [
    t(lang, 'proBenefit1'),
    t(lang, 'proBenefit2'),
    t(lang, 'proBenefit3'),
    t(lang, 'proBenefit4'),
    t(lang, 'proBenefit5')
  ];
  return `
    <div class="scrim" data-action="close-pro-sheet">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="pro-sheet-head">
          <div class="pro-sheet-badge">${icon('star', { size: 24 })}</div>
          <div class="pro-sheet-title">${t(lang, 'proTitle')}</div>
        </div>
        <p class="pro-sheet-desc">
          ${t(lang, 'proDesc', { price: escapeHtml(displayPrice) })}
        </p>
        <div class="pro-preview-strip">
          <div class="pro-thumb-card">
            <canvas id="pro-thumb-hisaab" class="pro-thumb-canvas" width="1080" height="1520" aria-label="${t(lang, 'hisaabSheetTitle')}"></canvas>
            <div class="pro-thumb-caption">${t(lang, 'hisaabSheetTitle')}</div>
          </div>
          <div class="pro-thumb-card">
            <canvas id="pro-thumb-receipt" class="pro-thumb-canvas" width="1080" height="1080" aria-label="${t(lang, 'receiptSheetTitle')}"></canvas>
            <div class="pro-thumb-caption">${t(lang, 'receiptSheetTitle')}</div>
          </div>
        </div>
        <ul class="pro-benefit-list">
          ${benefits.map((b) => `<li class="pro-benefit-item"><span class="pro-benefit-check">${icon('check', { size: 16 })}</span><span>${escapeHtml(b)}</span></li>`).join('')}
        </ul>
        ${
          (appContext.proSheetReason === 'limit' || appContext.proSheetReason === 'sample') && !appContext.state.settings.isPro
            ? `${appContext.proSheetReason === 'sample' ? `<p data-sample-claim-note class="pro-limit-note">${t(lang, 'sampleClaimNote')}</p>` : ''}<p data-pro-limit-note class="pro-limit-note">${t(lang, 'proLimitNote', { limit: FREE_COLLECTION_LIMIT })}</p>`
            : ''
        }
        ${renderBillingActionBlock(lang, { ctaKey: 'buyPro', ctaPlainKey: 'buyProPlain', showOneTimeLine: true })}
        <button type="button" class="btn-secondary mt-10" data-action="close-pro-sheet">
          ${t(lang, 'closeSheet')}
        </button>
      </div>
    </div>
  `;
}

/** Free users see where they stand before they reach the limit (samples never count). */
function renderFreeCount(lang) {
  if (appContext.state.settings.isPro) return '';
  const used = getCountedCollectionsCount(appContext.state);
  if (used < FREE_COLLECTION_LIMIT - 1) return '';
  return `<p data-free-count style="margin:14px 4px 0; font-size:13px; font-weight:700; color:var(--ink-muted); text-align:center;">${t(lang, 'freeCount', { used: Math.min(used, FREE_COLLECTION_LIMIT), limit: FREE_COLLECTION_LIMIT })}</p>`;
}

function renderHomeScreen() {
  const lang = getLang();
  const collections = (appContext.state.collections || []).filter((c) => c.status !== 'archived');
  const archived = (appContext.state.collections || []).filter((c) => c.status === 'archived');

  return `
    <main class="screen" data-screen="home">
      <header class="header-row">
        <div class="header-left">
          <h1 class="screen-title home-title">${t(lang, 'homeTitle')}</h1>
        </div>
        <div class="header-right">
          ${renderLanguageToggle()}
          <button type="button" class="icon-btn" data-action="open-settings" title="${t(lang, 'settings')}" aria-label="${t(lang, 'settings')}">${icon('settings', { size: 20 })}</button>
        </div>
      </header>

      ${renderPlayBanner(lang)}
      ${renderWhatsNew(lang)}

      ${
        collections.length === 0
          ? `
        <div class="empty-card">
          <div class="empty-badge">${icon('wallet', { size: 32 })}</div>
          <div class="empty-title">${t(lang, 'emptyTitle')}</div>
          <div class="empty-sub">${t(lang, 'emptySub')}</div>
          <button type="button" class="btn-secondary mt-8" data-action="seed-samples">
            ${icon('clipboard', { size: 18 })}
            <span>${t(lang, 'loadSampleData')}</span>
          </button>
        </div>
      `
          : `
        ${renderRateCard(lang)}
        <div class="collection-list">
          ${collections.map((col) => renderCollectionCard(col, lang)).join('')}
        </div>
        ${renderFreeCount(lang)}
      `
      }

      ${
        archived.length > 0
          ? `
        <div style="margin-top:6px;">
          <button type="button" class="btn-secondary" data-action="toggle-show-archived" style="min-height:46px; font-size:15px;">
            ${icon('archive', { size: 18 })}
            <span>${t(lang, 'archivedSection', { count: archived.length })}</span>
            <span>${appContext.showArchived ? '▴' : '▾'}</span>
          </button>
          ${
            appContext.showArchived
              ? `<div class="collection-list col-list-archived">${archived.map((col) => renderCollectionCard(col, lang)).join('')}</div>`
              : ''
          }
        </div>
      `
          : ''
      }

      <div class="bottom-bar sticky-bottom-bar">
        <button type="button" class="btn-primary" data-action="start-new-collection">
          ${icon('plus', { size: 22 })}
          <span>${t(lang, 'newCollection')}</span>
        </button>
      </div>
      ${renderProModal(lang)}
    </main>
  `;
}

function renderWizardDots(step) {
  return `
    <div class="wizard-dots" aria-label="Step ${step + 1} of 3">
      <div class="wizard-dot ${step === 0 ? 'active' : ''}"></div>
      <div class="wizard-dot ${step === 1 ? 'active' : ''}"></div>
      <div class="wizard-dot ${step === 2 ? 'active' : ''}"></div>
    </div>
  `;
}

function renderPasteListSheet(lang) {
  const ps = appContext.pasteSheet;
  if (!ps) return '';
  const rows = Array.isArray(ps.rows) ? ps.rows : null;
  const selectedCount = rows ? ps.checked.filter(Boolean).length : 0;
  const activeCol = ps.target === 'add' ? (appContext.state.collections || []).find((c) => c.id === appContext.route.params.id) : null;
  const pasteCurr = activeCol ? normalizeCurrency(activeCol.currency) : normalizeCurrency(appContext.wizard.currency);
  return `
    <div class="scrim" data-action="close-paste-list">
      <div class="bottom-sheet" onclick="event.stopPropagation()" style="max-height:92dvh; overflow-y:auto;">
        <div class="sheet-handle"></div>
        <div style="font-size:20px; font-weight:800; margin-bottom:6px; display:flex; align-items:center; gap:8px;">${icon('clipboard', { size: 20 })}<span>${t(lang, 'pasteListBtn')}</span></div>
        <p style="margin:0 0 10px; font-size:13px; color:var(--ink-soft); font-weight:600; line-height:1.4;">${t(lang, 'pasteListHint')}</p>
        <textarea id="paste-list-textarea" rows="5" class="text-input" style="min-height:112px; font-size:14px; font-weight:600; resize:vertical;" placeholder="${escapeHtml(t(lang, 'pasteListPlaceholder'))}">${escapeHtml(ps.text)}</textarea>
        <button type="button" class="btn-secondary" data-action="preview-paste-list" style="margin-top:8px; min-height:48px; font-size:16px;">
          ${t(lang, 'previewListBtn')}
        </button>
        ${ps.notice ? `<div style="font-size:13px; color:var(--pending-text); background:var(--saffron-tint); padding:8px 12px; border-radius:12px; font-weight:700; margin-top:8px;">${escapeHtml(ps.notice)}</div>` : ''}
        ${
          rows && rows.length > 0
            ? `
          <div style="font-size:14px; font-weight:800; color:var(--green-deep); margin:12px 0 6px;">${t(lang, 'previewCountLine', { count: rows.length })}</div>
          <div style="display:flex; flex-direction:column; gap:6px; max-height:220px; overflow-y:auto;">
            ${rows
              .map(
                (r, idx) => `
              <label class="draft-person-row" style="cursor:pointer;">
                <input type="checkbox" data-action="toggle-paste-row" data-index="${idx}" ${ps.checked[idx] ? 'checked' : ''} style="width:22px; height:22px; flex-shrink:0;" />
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-size:15px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.name)}</span>
                    ${r.duplicate ? `<span style="font-size:11px; font-weight:800; color:var(--pending-text); background:var(--saffron-tint); padding:2px 7px; border-radius:999px; flex-shrink:0;">${t(lang, 'duplicateTag')}</span>` : ''}
                  </div>
                  <div style="font-size:12px; color:var(--ink-muted);">
                    ${[escapeHtml(r.rawPhone), typeof r.amountPaise === 'number' ? money(r.amountPaise, pasteCurr) : ''].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </label>`
              )
              .join('')}
          </div>
          <button type="button" class="btn-primary" data-action="confirm-paste-list" style="margin-top:12px; min-height:52px;" ${selectedCount === 0 ? 'disabled' : ''}>
            ✓ ${t(lang, 'addSelectedBtn', { count: selectedCount })}
          </button>`
            : ''
        }
        <button type="button" class="btn-secondary" data-action="close-paste-list" style="margin-top:10px;">${t(lang, 'cancel')}</button>
      </div>
    </div>`;
}

function renderCreateScreen() {
  const lang = getLang();
  const w = appContext.wizard;
  if (!w.title) {
    w.title = t(lang, `preset_${w.type}`);
  }

  const stepTitles = [t(lang, 'whatFor'), t(lang, 'amountEach'), t(lang, 'addPeople')];
  const stepTitle = stepTitles[w.step] || t(lang, 'newCollection');

  let bodyHtml = '';

  if (w.step === 0) {
    const types = ['gift', 'festival', 'trip', 'condolence', 'party', 'other'];
    bodyHtml = `
      <div class="type-grid" role="radiogroup" aria-label="${t(lang, 'whatFor')}">
        ${types
          .map((tp) => {
            const selected = w.type === tp;
            return `
            <button
              type="button"
              class="type-tile ${selected ? 'selected' : ''}"
              data-action="select-type"
              data-type="${tp}"
              role="radio"
              aria-checked="${selected ? 'true' : 'false'}"
            >
              <div style="font-size:44px; line-height:1;">${typeEmoji(tp)}</div>
              <div style="font-size:19px; font-weight:800;">${t(lang, `type_${tp}`)}</div>
              <div style="font-size:13px; color:var(--ink-muted); font-weight:600;">${t(lang, `type_${tp}_sub`)}</div>
            </button>
          `;
          })
          .join('')}
      </div>

      <div style="display:flex; flex-direction:column; gap:6px; margin-top:2px;">
        <label for="collection-title-input" style="font-size:14px; font-weight:800; color:var(--ink-soft);">
          ${t(lang, 'collectionTitleLabel')}
        </label>
        <input
          id="collection-title-input"
          type="text"
          class="text-input"
          value="${escapeHtml(w.title)}"
          placeholder="${escapeHtml(t(lang, `preset_${w.type}`))}"
        />
      </div>

      <div class="bottom-bar">
        <button type="button" class="btn-primary" data-action="wizard-next-step1">
          <span>${t(lang, 'next')}</span>
          <span style="font-size:24px;">→</span>
        </button>
      </div>
    `;
  } else if (w.step === 1) {
    const numericRupees = Number(w.amountStr || '0');
    const wCurr = normalizeCurrency(w.currency);
    const formattedAmount = formatNumpadDisplay(w.amountStr, wCurr);
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const bottomKeys = ['00', '0', '.', '⌫'];

    bodyHtml = `
      <div class="amount-display-card">
        <label style="display:flex; align-items:center; justify-content:center; gap:8px; width:100%; font-size:13px; font-weight:700; color:var(--ink-soft);">
          <span>${t(lang, 'currencyLabel')}</span>
          <select id="wizard-currency-select" class="text-input" style="min-height:44px; width:auto; padding:6px 10px; font-size:15px; font-weight:800;">
            ${SUPPORTED_CURRENCIES.map((code) => `<option value="${code}" ${wCurr === code ? 'selected' : ''}>${escapeHtml(currencyOptionLabel(code))}</option>`).join('')}
          </select>
        </label>
        <div class="mode-pill-group" role="group" aria-label="Amount mode">
          <button
            type="button"
            class="mode-pill ${w.amountMode === 'perPerson' ? 'active' : ''}"
            data-action="set-amount-mode"
            data-mode="perPerson"
          >${t(lang, 'perPerson')}</button>
          <button
            type="button"
            class="mode-pill ${w.amountMode === 'total' ? 'active' : ''}"
            data-action="set-amount-mode"
            data-mode="total"
          >${t(lang, 'totalAmount')}</button>
        </div>

        <div style="font-size:15px; color:var(--ink-muted); font-weight:600;">
          ${w.amountMode === 'perPerson' ? t(lang, 'perPerson') : t(lang, 'totalAmount')}
        </div>

        <div class="amount-big" data-testid="amount-display">
          <span>${formattedAmount}</span>
          <span class="amount-caret"></span>
        </div>
      </div>

      <div class="numpad-grid" role="group" aria-label="Number pad">
        ${keys
          .map(
            (k) => `
          <button
            type="button"
            class="numpad-key"
            data-action="numpad-press"
            data-key="${k}"
          >${k}</button>
        `
          )
          .join('')}
      </div>
      <div class="numpad-bottom-row" role="group" aria-label="Decimal and controls">
        ${bottomKeys
          .map(
            (k) => `
          <button
            type="button"
            class="numpad-key ${k === '⌫' ? 'backspace' : ''}"
            data-action="numpad-press"
            data-key="${k}"
          >${k}</button>
        `
          )
          .join('')}
      </div>

      <div class="bottom-bar">
        <button
          type="button"
          class="btn-primary"
          data-action="wizard-next-step2"
          ${numericRupees <= 0 ? 'disabled' : ''}
        >
          <span>${t(lang, 'next')}</span>
          <span style="font-size:24px;">→</span>
        </button>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="people-source-row">
        <button type="button" class="source-btn active" data-action="pick-contacts">
          ${icon('contacts', { size: 24 })}
          <div style="font-size:14px; font-weight:800;">${t(lang, 'fromContacts')}</div>
        </button>
        <button type="button" class="source-btn" data-action="open-paste-list" data-target="wizard">
          ${icon('clipboard', { size: 24 })}
          <div style="font-size:14px; font-weight:800;">${t(lang, 'pasteListBtn')}</div>
        </button>
        <button type="button" class="source-btn" data-action="focus-manual-person">
          ${icon('keyboard', { size: 24 })}
          <div style="font-size:14px; font-weight:800;">${t(lang, 'typeName')}</div>
        </button>
      </div>

      ${
        w.contactMessage
          ? `<div style="font-size:13px; color:var(--pending-text); background:var(--saffron-tint); padding:8px 12px; border-radius:12px; font-weight:600;">${escapeHtml(w.contactMessage)}</div>`
          : ''
      }

      <form id="manual-person-form" style="background:var(--card-white); border:1px solid var(--card-border); border-radius:16px; padding:12px; display:flex; flex-direction:column; gap:8px;">
        <div style="display:flex; gap:8px;">
          <input
            id="person-name-input"
            type="text"
            class="text-input"
            style="min-height:48px; flex:1;"
            placeholder="${escapeHtml(t(lang, 'personNamePlaceholder'))}"
            value="${escapeHtml(w.draftName)}"
          />
        </div>
        <div class="add-person-split-row">
          <input
            id="person-phone-input"
            type="tel"
            class="text-input"
            placeholder="${escapeHtml(t(lang, 'personPhonePlaceholder'))}"
            value="${escapeHtml(w.draftPhone)}"
          />
          <input
            id="person-amount-input"
            type="number"
            inputmode="decimal"
            min="0"
            class="text-input"
            placeholder="${escapeHtml(t(lang, 'customAmountWithSym', { sym: currencySymbol(w.currency) }))}"
            value="${escapeHtml(w.draftAmount || '')}"
          />
        </div>
        <input
          id="person-note-input"
          type="text"
          maxlength="${MAX_NOTE_LENGTH}"
          class="text-input"
          style="min-height:46px; font-size:15px;"
          placeholder="${escapeHtml(t(lang, 'notePlaceholder'))}"
          value="${escapeHtml(w.draftNote || '')}"
        />
        <button
          type="submit"
          class="btn-primary"
          style="min-height:48px; font-size:17px;"
        >${t(lang, 'addPersonBtn')}</button>
      </form>

      <div style="display:flex; align-items:center; justify-content:space-between;">
        <div style="font-size:16px; font-weight:800; color:var(--ink-soft);">${t(lang, 'addedPeople')}</div>
        <div style="font-size:15px; font-weight:800; color:var(--green); background:var(--green-tint); padding:4px 12px; border-radius:999px;">
          ${w.people.length}
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:8px;">
        ${w.people
          .map(
            (p, idx) => `
          <div class="draft-person-row">
            <div class="avatar-circle" style="background:${p.avatarColor}; width:44px; height:44px; min-width:44px;">
              ${escapeHtml(avatarInitial(p.name))}
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-size:17px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.name)}</div>
              <div style="font-size:13px; color:var(--ink-muted);">
                ${[escapeHtml(p.rawPhone), typeof p.amountPaise === 'number' ? money(p.amountPaise, w.currency) : '', escapeHtml(p.note || '')].filter(Boolean).join(' · ')}
              </div>
            </div>
            <button
              type="button"
              class="remove-circle-btn"
              data-action="remove-draft-person"
              data-index="${idx}"
              aria-label="Remove ${escapeHtml(p.name)}"
            >${icon('close', { size: 16 })}</button>
          </div>
        `
          )
          .join('')}
      </div>

      <label class="deadline-card" for="deadline-input">
        <span style="color:var(--pending-text); display:inline-flex;">${icon('calendar', { size: 22 })}</span>
        <div style="flex:1; min-width:0;">
          <div style="font-size:13px; color:var(--pending-text); font-weight:600;">${t(lang, 'deadlineOptional')}</div>
          <input
            id="deadline-input"
            type="text"
            value="${escapeHtml(w.deadline)}"
            placeholder="e.g. 25 October / Diwali"
            style="border:none; background:transparent; font-size:17px; font-weight:800; color:var(--pending-text); width:100%; outline:none; padding:0;"
          />
        </div>
      </label>

      <div class="sticky-bottom-bar">
        <button
          type="button"
          class="btn-primary"
          data-action="wizard-finish"
          ${w.people.length === 0 ? 'disabled' : ''}
        >
          <span style="font-size:24px;">✓</span>
          <span>${t(lang, 'create')}</span>
        </button>
      </div>
    `;
  }

  return `
    <main class="screen" data-screen="create">
      <header class="header-row">
        <div class="header-left">
          <button type="button" class="back-btn" data-action="wizard-back" aria-label="Back">${icon('back', { size: 20 })}</button>
          <h1 class="screen-title">${stepTitle}</h1>
        </div>
      </header>

      ${renderWizardDots(w.step)}
      ${bodyHtml}
      ${renderPasteListSheet(lang)}
    </main>
  `;
}

function renderMarkPaidSheet(col, lang) {
  if (!appContext.activeSheetPersonId) return '';
  const idx = col.people.findIndex((p) => p.id === appContext.activeSheetPersonId);
  if (idx === -1) return '';
  const person = col.people[idx];
  const sharePaise = getPersonSharePaise(col, person, idx);
  const isPartial = person.status === 'partial';
  const paidSoFarPaise = isPartial ? getPersonPaidPaise(col, person, idx) : 0;
  const remainingPaise = getPersonRemainingPaise(col, person, idx);
  const hasRecorded = person.status === 'paid' || isPartial;
  const curr = normalizeCurrency(col.currency);
  const amountStr = money(sharePaise, curr);
  const inputPaise = isPartial ? remainingPaise : sharePaise;
  const defaultRupees = Number.isInteger(inputPaise / 100) ? String(inputPaise / 100) : (inputPaise / 100).toFixed(2);
  const headerSub = isPartial
    ? t(lang, 'partialProgress', { paid: money(paidSoFarPaise, curr), due: amountStr, left: money(remainingPaise, curr) })
    : t(lang, 'paidQuestion', { amount: amountStr });

  return `
    <div class="scrim" data-action="close-mark-sheet">
      <div class="bottom-sheet" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div style="display:flex; align-items:center; gap:12px; margin-bottom:14px;">
          <div class="avatar-circle" style="background:${person.avatarColor}; width:50px; height:50px; min-width:50px; font-size:19px;">
            ${escapeHtml(avatarInitial(person.name))}
          </div>
          <div style="flex:1; min-width:0;">
            <div style="font-size:20px; font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(person.name)}</div>
            <div style="font-size:15px; color:${isPartial ? 'var(--pending-text)' : 'var(--ink-muted)'}; font-weight:600;">${escapeHtml(headerSub)}</div>
          </div>
        </div>

        <div style="display:flex; align-items:center; gap:10px; margin-bottom:14px;">
          <label for="mark-paid-amount-input" style="font-size:14px; font-weight:800; color:var(--ink-soft); white-space:nowrap;">${t(lang, isPartial ? 'addPaymentWithSym' : 'amountPaidWithSym', { sym: currencySymbol(curr) })}</label>
          <input
            id="mark-paid-amount-input"
            type="number"
            inputmode="decimal"
            min="1"
            class="text-input"
            style="min-height:46px; font-size:18px; font-weight:800;"
            value="${escapeHtml(appContext.markPaidAmountStr !== null ? appContext.markPaidAmountStr : defaultRupees)}"
          />
        </div>
        ${appContext.markPaidError ? `<div data-testid="mark-paid-error" style="font-size:13px; color:var(--danger); font-weight:700; margin:-8px 0 12px;">${escapeHtml(appContext.markPaidError)}</div>` : ''}

        <div class="method-choice-row">
          <button
            type="button"
            class="method-tile cash-highlight"
            data-action="confirm-mark-paid"
            data-person-id="${escapeHtml(person.id)}"
            data-method="cash"
          >
            ${icon('cash', { size: 30 })}
            <div>${t(lang, 'cash')}</div>
          </button>
          <button
            type="button"
            class="method-tile"
            data-action="confirm-mark-paid"
            data-person-id="${escapeHtml(person.id)}"
            data-method="online"
          >
            ${icon('smartphone', { size: 30 })}
            <div>${t(lang, 'online')}</div>
          </button>
        </div>

        ${
          hasRecorded
            ? `
          <button
            type="button"
            class="btn-wa"
            style="margin-top:12px; min-height:52px; font-size:16px;"
            data-action="open-receipt-sheet"
            data-id="${escapeHtml(col.id)}"
            data-person-id="${escapeHtml(person.id)}"
          >
            ${icon('receipt', { size: 18 })}
            <span>${t(lang, 'sendReceiptBtn')}</span>
            ${icon('star', { size: 16 })}
          </button>
          <button
            type="button"
            class="btn-secondary"
            style="margin-top:10px;"
            data-action="confirm-mark-unpaid"
            data-person-id="${escapeHtml(person.id)}"
          >
            <span>○</span>
            <span>${t(lang, 'markUnpaid')}</span>
          </button>
        `
            : ''
        }
        <div style="display:flex; gap:10px; margin-top:12px;">
          <button type="button" class="btn-secondary" data-action="open-edit-person" data-id="${escapeHtml(col.id)}" data-person-id="${escapeHtml(person.id)}" style="flex:1; min-height:48px; font-size:15px;">
            ${icon('edit', { size: 16 })}<span>${t(lang, 'editPersonBtn')}</span>
          </button>
          <button type="button" class="btn-secondary" data-action="ask-remove-person" data-id="${escapeHtml(col.id)}" data-person-id="${escapeHtml(person.id)}" style="flex:1; min-height:48px; font-size:15px; color:var(--danger);">
            ${icon('trash', { size: 16 })}<span>${t(lang, 'removePersonBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderUndoToast(lang) {
  if (!appContext.undoToast) return '';
  const { personName, status, collectionId, personId, paidPaise, duePaise, currency } = appContext.undoToast;
  const curr = normalizeCurrency(currency);
  const shortName = String(personName || '').split(' ')[0] || personName;
  const label =
    status === 'paid'
      ? t(lang, 'undoPaidToast', { name: shortName })
      : status === 'partial'
        ? t(lang, 'undoPartialToast', { name: shortName, paid: money(paidPaise || 0, curr), due: money(duePaise || 0, curr) })
        : t(lang, 'undoUnpaidToast', { name: shortName });
  const showReceipt = (status === 'paid' || status === 'partial') && collectionId && personId;

  return `
    <div class="undo-toast${showReceipt ? ' undo-toast-stacked' : ''}" role="status" aria-live="polite">
      <span class="undo-toast-msg">${escapeHtml(label)}</span>
      <div class="undo-toast-actions">
        ${
          showReceipt
            ? `<button type="button" class="undo-btn undo-btn-receipt" data-action="open-receipt-sheet" data-id="${escapeHtml(collectionId)}" data-person-id="${escapeHtml(personId)}">${icon('receipt', { size: 16 })}<span>${t(lang, 'receiptShortBtn')}</span></button>`
            : ''
        }
        <button type="button" class="undo-btn" data-action="undo-last-payment">
          ${t(lang, 'undo')}
        </button>
      </div>
    </div>
  `;
}

function getDetailTab(col) {
  const saved = appContext.detailTabByCol && appContext.detailTabByCol[col.id];
  if (saved === 'pending' || saved === 'paid' || saved === 'all') return saved;
  return defaultPeopleTab(col.people);
}

function renderDetailPersonListHtml(col, lang, activeTab, query) {
  const vpa = appContext.state.settings.vpa || '';
  const customTemplate = appContext.state.settings.isPro
    ? appContext.state.settings.customNudgeTemplate
    : '';
  const visible = filterAndSortPeople(col.people, { tab: activeTab, query });

  if (visible.length === 0) {
    const emptyMsg = String(query || '').trim()
      ? t(lang, 'noMatchingPeople')
      : activeTab === 'pending'
        ? t(lang, 'allPaidFilterEmpty')
        : activeTab === 'paid'
          ? t(lang, 'noPaidYet')
          : t(lang, 'emptyTitle');
    return `<div class="person-empty-box">${escapeHtml(emptyMsg)}</div>`;
  }

  return visible
    .map(({ person: p, index: idx }) => {
      const isPaid = p.status === 'paid';
      const isPartial = p.status === 'partial';
      const isJustPaid = (isPaid || isPartial) && appContext.justPaidPersonId === p.id;
      const sharePaise = getPersonSharePaise(col, p, idx);
      const paidPaise = (isPaid || isPartial) ? getPersonPaidPaise(col, p, idx) : 0;
      const remainingPaise = getPersonRemainingPaise(col, p, idx);
      const paidDiffers = isPaid && paidPaise !== sharePaise;
      const methodKey = p.method === 'online' ? 'online' : 'cash';
      const methodLabel = t(lang, methodKey);
      const curr = normalizeCurrency(col.currency);
      const amountDisplay = paidDiffers
        ? `${money(paidPaise, curr)} / ${money(sharePaise, curr)}`
        : money(sharePaise, curr);
      const statusText = isPaid
        ? [isJustPaid ? t(lang, 'justNow') : '', p.note || ''].filter(Boolean).join(' · ')
        : isPartial
          ? [t(lang, 'partialProgress', { paid: money(paidPaise, curr), due: money(sharePaise, curr), left: money(remainingPaise, curr) }), p.note || ''].filter(Boolean).join(' · ')
          : [t(lang, 'pending'), p.note || ''].filter(Boolean).join(' · ');
      const showMethodTag = isPaid || (isPartial && (p.method === 'cash' || p.method === 'online'));

      const nudgeMsg = buildNudgeMessage({
        collection: col,
        person: p,
        personIndex: idx,
        lang,
        vpa: normalizeCurrency(col.currency) === 'INR' ? vpa : '',
        paymentDetails: resolvedPaymentDetails(col),
        customTemplate
      });
      const personWaHref = waLink(p.phone || '', nudgeMsg);

      return `
        <div class="person-row ${isPaid ? (isJustPaid ? 'just-paid' : '') : 'pending'}">
          <button
            type="button"
            class="person-row-main"
            data-action="open-mark-sheet"
            data-person-id="${escapeHtml(p.id)}"
          >
            <div class="avatar-circle" style="background:${p.avatarColor};">
              ${escapeHtml(avatarInitial(p.name))}
            </div>
            <div class="person-row-content">
              <div class="person-row-line1">
                <span class="person-row-name">${escapeHtml(p.name)}</span>
                <span class="person-row-amt">${escapeHtml(amountDisplay)}</span>
              </div>
              <div class="person-row-line2">
                ${showMethodTag ? `<span class="method-tag ${methodKey}">${escapeHtml(methodLabel)}</span>` : ''}
                ${statusText ? `<span class="person-row-sub ${isPaid ? (isJustPaid ? 'just-paid' : '') : 'pending'}">${escapeHtml(statusText)}</span>` : ''}
              </div>
            </div>
            ${
              isPaid
                ? `<div class="status-paid ${isJustPaid ? 'pop' : ''}" aria-label="${t(lang, 'paid')}">✓</div>`
                : isPartial
                  ? `<div class="status-partial ${isJustPaid ? 'pop' : ''}" aria-label="${t(lang, 'pending')}"></div>`
                  : `<div class="status-pending" aria-label="${t(lang, 'pending')}"></div>`
            }
          </button>

          ${
            !isPaid
              ? `
            <a
              href="${escapeHtml(personWaHref)}"
              target="_blank"
              rel="noopener noreferrer"
              class="wa-circle"
              title="${t(lang, 'remindOnWhatsApp')}"
              aria-label="${t(lang, 'remindOnWhatsApp')} ${escapeHtml(p.name)}"
            >${WHATSAPP_SVG}</a>
          `
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function renderMoreSheet(col, lang) {
  if (!appContext.moreSheetOpen) return '';
  const isInr = normalizeCurrency(col.currency) === 'INR';
  return `
    <div class="scrim" data-action="close-more-sheet">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${t(lang, 'moreActions')}</div>
        <div class="more-menu-list">
          <button type="button" class="more-menu-item" data-action="more-qr-poster" data-id="${escapeHtml(col.id)}">
            ${icon(isInr ? 'qr' : 'creditCard', { size: 20 })}<span>${t(lang, isInr ? 'qrPosterTitle' : 'paymentPosterTitle')}</span>
          </button>
          <button type="button" class="more-menu-item" data-action="open-share-card" data-id="${escapeHtml(col.id)}">
            ${icon('image', { size: 20 })}<span>${t(lang, 'shareCardBtn')}</span>
          </button>
          <button type="button" class="more-menu-item" data-action="reuse-group" data-id="${escapeHtml(col.id)}">
            ${icon('repeat', { size: 20 })}<span style="flex:1;">${t(lang, 'reuseGroupBtn')}</span><span style="color:var(--pending-text); display:inline-flex;">${icon('star', { size: 16 })}</span>
          </button>
          <button type="button" class="more-menu-item" data-action="export-collection-csv" data-id="${escapeHtml(col.id)}">
            ${icon('download', { size: 20 })}<span style="flex:1;">${t(lang, 'exportCollectionCsv')}</span><span style="color:var(--pending-text); display:inline-flex;">${icon('star', { size: 16 })}</span>
          </button>
          <button type="button" class="more-menu-item" data-action="open-edit-collection" data-id="${escapeHtml(col.id)}">
            ${icon('edit', { size: 20 })}<span>${t(lang, 'editCollectionBtn')}</span>
          </button>
          <button type="button" class="more-menu-item" data-action="toggle-archive-collection" data-id="${escapeHtml(col.id)}">
            ${icon(col.status === 'archived' ? 'unarchive' : 'archive', { size: 20 })}<span>${t(lang, col.status === 'archived' ? 'unarchiveCollection' : 'archiveCollection')}</span>
          </button>
          <button type="button" class="more-menu-item danger" data-action="ask-delete-collection" data-id="${escapeHtml(col.id)}">
            ${icon('trash', { size: 20 })}<span>${t(lang, 'deleteCollection')}</span>
          </button>
        </div>
        <button type="button" class="btn-secondary" data-action="close-more-sheet" style="margin-top:12px;">${t(lang, 'closeSheet')}</button>
      </div>
    </div>`;
}

function renderDetailScreen(collectionId) {
  const lang = getLang();
  const col = (appContext.state.collections || []).find((c) => c.id === collectionId);
  if (!col) {
    return renderHomeScreen();
  }

  const tally = computeTally(col);
  const curr = normalizeCurrency(col.currency);
  const emoji = typeEmoji(col.type);
  const collectedStr = money(tally.collectedPaise, curr);
  const totalStr = money(tally.totalPaise, curr);
  const activeTab = getDetailTab(col);
  const tabCounts = countPeopleTabs(col.people);
  const showSearch = shouldShowSearch(col.people);
  const query = appContext.detailSearch || '';

  return `
    <main class="screen" data-screen="detail" data-collection-id="${escapeHtml(col.id)}">
      <header class="header-row">
        <div class="header-left">
          <button type="button" class="back-btn" data-action="go-home" aria-label="Back">${icon('back', { size: 20 })}</button>
          <h1 class="screen-title">${emoji} ${escapeHtml(col.title)}</h1>
        </div>
        <div class="header-right">
          <button type="button" class="icon-btn" data-action="open-more-sheet" title="${t(lang, 'moreActions')}" aria-label="${t(lang, 'moreActions')}">${icon('more', { size: 20 })}</button>
        </div>
      </header>

      <div class="detail-layout-grid">
        <div class="detail-left-col">
          ${(() => {
            const kharcha = computeKharchaSummary(col);
            return `
          <section class="detail-summary-card">
            <div class="summary-top-row">
              <div class="summary-amount-block">
                <div class="summary-kicker">${t(lang, 'collected')}</div>
                <div class="summary-collected">${escapeHtml(collectedStr)}</div>
                <div class="summary-of">${escapeHtml(t(lang, 'ofAmount', { amount: totalStr }))}</div>
              </div>
              <div class="summary-pct-pill">${tally.percent}%</div>
            </div>

            <div class="summary-progress-track" aria-hidden="true">
              <div class="summary-progress-fill" style="width:${Math.max(0, Math.min(100, tally.percent))}%;"></div>
            </div>

            <div class="summary-chips-row">
              <div class="summary-chip">${t(lang, 'paidChip', { count: tally.paidCount })}</div>
              <div class="summary-chip">${t(lang, 'pendingChip', { count: tally.pendingCount })}</div>
              ${col.deadline ? `<div class="summary-chip">${icon('calendar', { size: 14 })}<span>${escapeHtml(col.deadline)}</span></div>` : ''}
            </div>

            <div class="kharcha-strip" data-testid="kharcha-strip">
              <div class="kharcha-mini-grid">
                <div class="kharcha-mini-stat collected"><div class="k">${t(lang, 'collected')}</div><div class="v">${escapeHtml(money(kharcha.collectedPaise, curr))}</div></div>
                <div class="kharcha-mini-stat spent"><div class="k">${t(lang, 'spent')}</div><div class="v">${escapeHtml(money(kharcha.spentPaise, curr))}</div></div>
                <div class="kharcha-mini-stat balance ${kharcha.balancePaise < 0 ? 'negative' : ''}"><div class="k">${t(lang, 'balance')}</div><div class="v">${escapeHtml(money(kharcha.balancePaise, curr))}</div></div>
              </div>
              <button type="button" class="kharcha-strip-btn" data-action="open-expenses-sheet" data-id="${escapeHtml(col.id)}">
                ${icon('wallet', { size: 18 })}<span>${t(lang, 'expensesTitle')} (${kharcha.expenseCount}) · + ${t(lang, 'addExpenseBtn')}</span>
              </button>
            </div>
          </section>`;
          })()}

          <div class="detail-actions-bar" role="group" aria-label="Actions">
            <button type="button" class="detail-action-btn wa" data-action="open-share-screen" data-id="${escapeHtml(col.id)}">
              ${icon('message', { size: 18 })}<span>${t(lang, 'remindTitle')}</span>
            </button>
            <button type="button" class="detail-action-btn" data-action="open-hisaab-sheet" data-id="${escapeHtml(col.id)}">
              ${icon('chart', { size: 18 })}<span>${t(lang, 'actionHisaab')}</span>
            </button>
            <button type="button" class="detail-action-btn" data-action="open-add-people">
              ${icon('plus', { size: 18 })}<span>${t(lang, 'addPeople')}</span>
            </button>
          </div>
        </div>

        <div class="detail-right-col">
          <div class="filter-tabs" role="tablist" aria-label="Filter people">
            <button type="button" class="filter-tab ${activeTab === 'pending' ? 'active' : ''}" role="tab" aria-selected="${activeTab === 'pending' ? 'true' : 'false'}" data-action="set-detail-tab" data-id="${escapeHtml(col.id)}" data-tab="pending">${t(lang, 'tabPendingCount', { count: tabCounts.pending })}</button>
            <button type="button" class="filter-tab ${activeTab === 'paid' ? 'active' : ''}" role="tab" aria-selected="${activeTab === 'paid' ? 'true' : 'false'}" data-action="set-detail-tab" data-id="${escapeHtml(col.id)}" data-tab="paid">${t(lang, 'tabPaidCount', { count: tabCounts.paid })}</button>
            <button type="button" class="filter-tab ${activeTab === 'all' ? 'active' : ''}" role="tab" aria-selected="${activeTab === 'all' ? 'true' : 'false'}" data-action="set-detail-tab" data-id="${escapeHtml(col.id)}" data-tab="all">${t(lang, 'tabAllCount', { count: tabCounts.all })}</button>
          </div>

          ${
            showSearch
              ? `
            <div class="search-box">
              <input id="detail-search-input" type="search" class="search-input" placeholder="${escapeHtml(t(lang, 'searchPeoplePlaceholder'))}" value="${escapeHtml(query)}" autocomplete="off" />
              <button type="button" class="search-clear-btn" data-action="clear-detail-search" aria-label="${t(lang, 'closeSheet')}" style="display:${query ? 'grid' : 'none'};">${icon('close', { size: 16 })}</button>
            </div>`
              : ''
          }

          <section id="detail-person-list" class="person-list" aria-label="People">
            ${renderDetailPersonListHtml(col, lang, activeTab, query)}
          </section>
        </div>
      </div>

      ${renderMoreSheet(col, lang)}
      ${renderExpensesSheet(col, lang)}
      ${renderEditCollectionSheet(col, lang)}
      ${renderEditPersonSheet(col, lang)}
      ${renderAddPeopleSheet(col, lang)}
      ${renderPasteListSheet(lang)}
      ${renderConfirmSheet(lang)}
      ${renderShareCardSheet(col, lang)}
      ${renderHisaabSheet(col, lang)}
      ${renderReceiptSheet(col, lang)}
      ${renderQrPosterSheet(col, lang)}
      ${renderProModal(lang)}
      ${renderMarkPaidSheet(col, lang)}
      ${renderUndoToast(lang)}
    </main>
  `;
}

function renderQrPosterSheet(col, lang) {
  if (!appContext.qrPosterOpen) return '';
  const isInr = normalizeCurrency(col.currency) === 'INR';
  return `
    <div class="scrim" data-action="close-qr-poster">
      <div class="bottom-sheet sheet-scroll-plain" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-title">${t(lang, isInr ? 'qrPosterTitle' : 'paymentPosterTitle')}</div>
        <canvas id="qr-poster-canvas" width="1080" height="1350" class="sheet-canvas-preview poster" aria-label="${t(lang, isInr ? 'qrPosterTitle' : 'paymentPosterTitle')}"></canvas>
        ${appContext.qrPosterNotice ? `<div class="sheet-notice">${escapeHtml(appContext.qrPosterNotice)}</div>` : ''}
        <button type="button" class="btn-wa mt-8" data-action="share-qr-poster" data-id="${escapeHtml(col.id)}">
          ${WHATSAPP_SVG}<span>${t(lang, isInr ? 'qrPosterShare' : 'paymentPosterShare')}</span>
        </button>
        <button type="button" class="btn-secondary mt-10" data-action="close-qr-poster">${t(lang, 'closeSheet')}</button>
      </div>
    </div>`;
}

function qrPosterDataFor(col) {
  const lang = getLang();
  const isInr = normalizeCurrency(col.currency) === 'INR';
  // The poster is shared to the whole group, so it may carry an amount only when every person still pending
  // owes the same. With different amounts it is an open-amount QR (each payer types their own).
  const pendingShares = col.people
    .map((p, idx) => (p.status === 'paid' ? null : getPersonRemainingPaise(col, p, idx)))
    .filter((v) => v !== null);
  const sameForAll = pendingShares.length > 0 && pendingShares.every((v) => v === pendingShares[0]);
  const sharePaise = sameForAll ? pendingShares[0] : 0;
  const vpa = isInr ? appContext.state.settings.vpa || '' : '';
  const paymentDetails = isInr ? '' : resolvedPaymentDetails(col);
  const payeeName = appContext.state.settings.payeeName || '';
  const includeAmount = (isInr ? appContext.qrIncludeAmount : true) && sameForAll && sharePaise > 0;
  const upiUri =
    isInr && isValidVpa(vpa)
      ? buildUpiUri({ vpa, payeeName, amountPaise: sharePaise, includeAmount, collectionName: col.title })
      : '';
  return {
    isInr,
    title: col.title,
    payeeName,
    vpa,
    paymentDetails,
    amountStr: includeAmount && sharePaise > 0 ? money(sharePaise, col.currency) : isInr ? t(lang, 'qrPosterOpenAmount') : '',
    deadline: col.deadline || '',
    upiUri,
    scanLabel: t(lang, 'qrPosterScanNote'),
    headingLabel: t(lang, 'paymentPosterHeading'),
    noteLabel: t(lang, 'paymentPosterNote'),
    footerText: t(lang, 'shareCardFooter', { link: 'chanda.sakredstudio.ca' })
  };
}

function paintQrPosterPreview() {
  if (!appContext.qrPosterOpen) return;
  const canvas = typeof document !== 'undefined' ? document.getElementById('qr-poster-canvas') : null;
  if (!canvas) return;
  const col = (appContext.state.collections || []).find((c) => c.id === appContext.route.params.id);
  if (!col) return;
  const data = qrPosterDataFor(col);
  if (data.isInr) {
    drawQrPosterToCanvas(canvas, data);
  } else {
    drawPaymentPosterToCanvas(canvas, data);
  }
}

function renderShareScreen(collectionId) {
  const lang = getLang();
  const col = (appContext.state.collections || []).find((c) => c.id === collectionId);
  if (!col) {
    return renderHomeScreen();
  }

  const tally = computeTally(col);
  const pendingList = tally.pendingPeople;
  if (appContext.shareQueueIndex >= pendingList.length) {
    appContext.shareQueueIndex = 0;
  }
  const allPendingNudged =
    pendingList.length > 0 && pendingList.every((p) => appContext.nudgedPersonIds.has(p.id));
  const currentPerson = pendingList[appContext.shareQueueIndex] || null;
  const currentPersonIdxInCol = currentPerson
    ? col.people.findIndex((p) => p.id === currentPerson.id)
    : 0;
  const sharePaise = currentPerson
    ? getPersonRemainingPaise(col, currentPerson, currentPersonIdxInCol)
    : tally.perPersonDisplayPaise;

  const isInr = normalizeCurrency(col.currency) === 'INR';
  const vpa = isInr ? appContext.state.settings.vpa || '' : '';
  const payDetails = isInr ? '' : resolvedPaymentDetails(col);
  const payeeName = appContext.state.settings.payeeName || '';
  const customTemplate = appContext.state.settings.isPro
    ? appContext.state.settings.customNudgeTemplate
    : '';

  const previewMsg = buildNudgeMessage({
    collection: col,
    person: currentPerson,
    personIndex: currentPersonIdxInCol,
    lang,
    vpa,
    paymentDetails: payDetails,
    customTemplate
  });

  const hasValidVpa = isInr && isValidVpa(vpa);
  let qrContentHtml = '';
  if (isInr) {
    if (hasValidVpa) {
      const upiUri = buildUpiUri({
        vpa,
        payeeName,
        amountPaise: sharePaise,
        includeAmount: appContext.qrIncludeAmount,
        collectionName: col.title
      });
      qrContentHtml = renderQrSvg(upiUri, 3);
    } else {
      // No fallback VPA ever: the organizer must set their own UPI ID in Settings.
      qrContentHtml = `<button type="button" data-action="open-settings" style="font-size:12px; color:var(--pending-text); text-align:center; padding:8px; min-height:44px; font-weight:700; line-height:1.35;">${t(lang, vpa ? 'vpaInvalid' : 'vpaMissing')}</button>`;
    }
  }

  return `
    <main class="screen" data-screen="share" data-collection-id="${escapeHtml(col.id)}">
      <header class="header-row">
        <div class="header-left">
          <button
            type="button"
            class="back-btn"
            data-action="back-to-detail"
            data-id="${escapeHtml(col.id)}"
            aria-label="Back"
          >${icon('back', { size: 20 })}</button>
          <h1 class="screen-title">${t(lang, 'remindTitle')}</h1>
        </div>
      </header>

      <div class="share-layout-grid">
        <div class="share-left-col">
          ${
            pendingList.length > 0
              ? `
            <div class="pending-queue-strip" role="list" aria-label="Pending people queue">
              ${pendingList
                .map((p, i) => {
                  const isCurrent = !appContext.shareQueueDone && i === appContext.shareQueueIndex;
                  const isNudged = appContext.nudgedPersonIds.has(p.id);
                  return `
                  <button
                    type="button"
                    class="queue-person-chip ${isCurrent ? 'current' : ''} ${isNudged ? 'nudged' : ''}"
                    data-action="select-share-person"
                    data-index="${i}"
                  >
                    <span>${isNudged ? '✓' : `${i + 1}.`}</span>
                    <span>${escapeHtml(p.name.split(' ')[0])}</span>
                  </button>
                `;
                })
                .join('')}
            </div>
          `
              : ''
          }

          <div class="share-preview-label">
            ${t(lang, 'messagePreview')}
          </div>
          <div class="wa-bubble-preview" data-testid="wa-message-preview">${escapeHtml(previewMsg)}</div>

          <div class="bottom-bar">
            ${
              currentPerson && !(allPendingNudged && appContext.shareQueueDone)
                ? `
              <button
                type="button"
                class="btn-wa"
                data-action="send-next-pending"
                data-id="${escapeHtml(col.id)}"
              >
                ${WHATSAPP_SVG}
                <span>${t(lang, 'nextPendingPerson', {
                  name: currentPerson.name.split(' ')[0],
                  index: appContext.shareQueueIndex + 1,
                  total: pendingList.length
                })}</span>
              </button>
            `
                : `
              ${
                allPendingNudged
                  ? `<div class="share-all-done">${t(lang, 'allPendingNudged')}</div>`
                  : ''
              }
              <button
                type="button"
                class="btn-wa"
                data-action="share-summary-wa"
                data-id="${escapeHtml(col.id)}"
              >
                ${WHATSAPP_SVG}
                <span>${t(lang, 'shareSummaryWa')}</span>
              </button>
            `
            }
            <div class="caption-muted">
              ${t(lang, 'pendingBatchCaption', { count: pendingList.length })}
            </div>
          </div>
        </div>

        <div class="share-right-col">
          ${
            isInr
              ? `
          <div class="upi-qr-row">
            <div class="upi-card">
              <label for="share-vpa-input" class="field-stack">
                ${t(lang, 'upiId')}
              </label>
              <input
                id="share-vpa-input"
                type="text"
                class="share-inline-input"
                value="${escapeHtml(vpa)}"
                placeholder="name@okaxis"
              />
              <button
                type="button"
                class="share-copy-btn"
                data-action="copy-vpa"
                ${vpa.trim() ? '' : 'disabled'}
              >
                ${appContext.copiedTarget === 'vpa' ? t(lang, 'copied') : t(lang, 'tapToCopy')}
              </button>
            </div>

            <div class="qr-card">
              ${
                hasValidVpa
                  ? `<button type="button" class="qr-box" data-action="open-qr-poster" data-testid="upi-qr-box" aria-label="${t(lang, 'qrTapEnlarge')}">${qrContentHtml}</button>`
                  : `<div class="qr-box" data-testid="upi-qr-box">${qrContentHtml}</div>`
              }
              <div style="font-size:12px; color:var(--ink-muted); font-weight:700; text-align:center;">
                ${hasValidVpa ? t(lang, 'qrTapEnlarge') : t(lang, 'scanToPay')}
              </div>
            </div>
          </div>

          ${
            hasValidVpa
              ? `
            <label class="qr-amount-toggle">
              <input type="checkbox" data-action="toggle-qr-amount" ${appContext.qrIncludeAmount ? '' : 'checked'} style="width:20px; height:20px; flex-shrink:0;" />
              <span>${t(lang, 'qrNoFixedAmount')}</span>
            </label>
          `
              : ''
          }`
              : `
          <div class="upi-card" data-testid="payment-details-card">
            <label for="share-payment-details-input" class="field-stack">
              ${t(lang, 'paymentDetailsTitle')}
            </label>
            <input
              id="share-payment-details-input"
              type="text"
              class="share-inline-input"
              maxlength="${MAX_PAYMENT_DETAILS_LENGTH}"
              data-id="${escapeHtml(col.id)}"
              value="${escapeHtml(payDetails)}"
              placeholder="${escapeHtml(t(lang, 'paymentDetailsPlaceholder'))}"
            />
            <div class="flex-row-gap8" style="justify-content:space-between; flex-wrap:wrap;">
              <button
                type="button"
                class="share-copy-btn"
                data-action="copy-payment-details"
                data-id="${escapeHtml(col.id)}"
                ${payDetails ? '' : 'disabled'}
              >
                ${appContext.copiedTarget === 'paymentDetails' ? t(lang, 'copied') : t(lang, 'tapToCopy')}
              </button>
              ${
                payDetails
                  ? `<button type="button" class="copy-pill-btn" data-action="open-qr-poster" style="gap:6px;">${icon('image', { size: 16 })}<span>${t(lang, 'paymentPosterTitle')}</span></button>`
                  : `<span data-testid="payment-details-missing" style="font-size:12px; color:var(--pending-text); font-weight:700;">${t(lang, 'paymentDetailsMissing')}</span>`
              }
            </div>
          </div>`
          }

          <div class="summary-link-card">
            <span style="color:var(--link-text); display:inline-flex;">${icon('clipboard', { size: 20 })}</span>
            <div class="flex-1-min">
              <div style="font-size:13px; color:var(--link-text-soft); font-weight:700;">${t(lang, 'liveTally')}</div>
              <div style="font-size:15px; font-weight:800; color:var(--link-text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-variant-numeric:tabular-nums;">
                ${money(tally.collectedPaise, col.currency)} / ${money(tally.totalPaise, col.currency)} (${tally.paidCount}/${tally.totalCount} ✓)
              </div>
            </div>
            <button type="button" class="copy-pill-btn" data-action="copy-summary">
              ${appContext.copiedTarget === 'summary' ? t(lang, 'copied') : t(lang, 'copy')}
            </button>
          </div>
        </div>
      </div>

      ${renderQrPosterSheet(col, lang)}
    </main>
  `;
}

function renderSettingsScreen() {
  const lang = getLang();
  const s = appContext.state.settings;

  return `
    <main class="screen" data-screen="settings">
      <header class="header-row">
        <div class="header-left">
          <button type="button" class="back-btn" data-action="go-home" aria-label="Back">${icon('back', { size: 20 })}</button>
          <h1 class="screen-title">${t(lang, 'settings')}</h1>
        </div>
        <div class="header-right">
          ${renderLanguageToggle()}
        </div>
      </header>

      ${
        appContext.deferredInstallPrompt
          ? `
        <button type="button" class="btn-primary" data-action="trigger-install-pwa">
          ${icon('smartphone', { size: 20 })}
          <span>${t(lang, 'installApp')}</span>
        </button>
      `
          : ''
      }

      ${
        appContext.settingsNotice
          ? `
        <div style="background:var(--green-tint); border:1.5px solid var(--green); color:var(--green-deep); padding:10px 14px; border-radius:14px; font-weight:700; font-size:15px;">
          ${escapeHtml(appContext.settingsNotice)}
        </div>
      `
          : ''
      }

      <section class="settings-card">
        <div class="settings-card-title">${icon('creditCard', { size: 18 })}<span>${t(lang, 'upiId')}</span></div>

        <div class="field-stack">
          <label for="settings-payee-input">${t(lang, 'payeeNameLabel')}</label>
          <input
            id="settings-payee-input"
            type="text"
            class="text-input"
            value="${escapeHtml(s.payeeName || '')}"
            placeholder="e.g. Rahul Sharma"
          />
        </div>

        <div class="field-stack">
          <label for="settings-vpa-input">${t(lang, 'vpaLabel')}</label>
          <input
            id="settings-vpa-input"
            type="text"
            class="text-input"
            value="${escapeHtml(s.vpa || '')}"
            placeholder="rahul@okaxis"
          />
        </div>

        <div class="field-stack">
          <label for="settings-payment-details-input">${t(lang, 'paymentDetailsLabel')}</label>
          <input
            id="settings-payment-details-input"
            type="text"
            maxlength="${MAX_PAYMENT_DETAILS_LENGTH}"
            class="text-input"
            value="${escapeHtml(s.paymentDetails || '')}"
            placeholder="${escapeHtml(t(lang, 'paymentDetailsPlaceholder'))}"
          />
        </div>

        <button type="button" class="btn-primary" style="min-height:54px; font-size:18px;" data-action="save-upi-settings">
          <span>✓</span>
          <span>${t(lang, 'save')}</span>
        </button>
      </section>

      <section class="settings-card">
        <div class="settings-card-title">${icon('globe', { size: 18 })}<span>${t(lang, 'countryCodeTitle')}</span></div>
        <p class="settings-muted">${t(lang, 'countryCodeHint')}</p>
        <select id="settings-cc-select" class="text-input" style="min-height:48px;">
          ${COMMON_COUNTRY_CODES.map((c) => `<option value="${c.code}" ${normalizeCountryCode(s.defaultCountryCode) === c.code ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
        </select>
        <div class="flex-row-gap8">
          <span style="font-size:18px; font-weight:800; color:var(--ink-soft);">+</span>
          <input id="settings-cc-input" type="tel" inputmode="numeric" maxlength="4" class="text-input" style="min-height:48px; flex:1;" placeholder="${escapeHtml(t(lang, 'countryCodeCustomLabel'))}" value="${escapeHtml(normalizeCountryCode(s.defaultCountryCode))}" />
          <button type="button" class="btn-primary" style="width:auto; min-width:100px; min-height:48px; font-size:16px; padding:8px 16px;" data-action="save-cc-settings">${t(lang, 'save')}</button>
        </div>
      </section>

      <section class="settings-card">
        <button type="button" class="btn-secondary" data-action="export-backup">
          ${icon('download', { size: 18 })}
          <span>${t(lang, 'exportBackup')}</span>
        </button>

        <button type="button" class="btn-secondary" data-action="trigger-import-backup">
          ${icon('unarchive', { size: 18 })}
          <span>${t(lang, 'importBackup')}</span>
        </button>
        <input
          id="backup-file-input"
          type="file"
          accept=".json,application/json"
          style="display:none;"
        />

        <button type="button" class="btn-secondary" data-action="export-csv">
          ${icon('chart', { size: 18 })}
          <span>${t(lang, 'exportCsv')}</span>
          <span style="color:var(--pending-text); display:inline-flex;">${icon('star', { size: 16 })}</span>
        </button>
      </section>

      <section class="settings-card">
        <div class="settings-card-title">${icon('star', { size: 18 })}<span>${t(lang, 'proTitle')}</span></div>
        ${
          s.isPro
            ? `
          <div style="font-size:16px; font-weight:800; color:var(--green-deep);">${t(lang, 'proActive')}</div>
          <label for="custom-template-input" class="field-stack">${t(lang, 'customTemplateLabel')}</label>
          <textarea id="custom-template-input" rows="4" style="font: inherit; font-size:15px; border:1.5px solid var(--btn-border); border-radius:12px; padding:10px; background:var(--cream); resize:vertical;">${escapeHtml(s.customNudgeTemplate || '')}</textarea>
          <div style="font-size:12px; color:var(--ink-muted); font-weight:600;">${t(lang, 'customTemplateHint')}</div>`
            : `
          <p class="settings-muted">${t(lang, 'proDesc', { price: escapeHtml(appContext.proPrice || t(lang, 'pricePlay')) })}</p>
          <button type="button" class="btn-secondary" data-action="open-pro-sheet">
            ${icon('star', { size: 18 })}
            <span>${appContext.billingAvailable ? (appContext.proPrice ? t(lang, 'buyPro', { price: escapeHtml(appContext.proPrice) }) : t(lang, 'buyProPlain')) : t(lang, 'proTitle')}</span>
          </button>`
        }
      </section>

      ${renderReminderSection(lang)}

      <section class="settings-card">
        <div class="settings-card-title">${icon('palette', { size: 18 })}<span>${t(lang, 'theme')}</span></div>
        <div class="lang-toggle full-width-toggle" role="group" aria-label="${t(lang, 'theme')}">
          ${['light', 'dark', 'system'].map((th) => `
            <button type="button" class="lang-seg full-width-seg ${(s.theme || 'system') === th ? 'active' : ''}" data-action="set-theme" data-theme="${th}">
              ${th === 'light' ? `${icon('sun', { size: 16 })}<span>${t(lang, 'themeLight')}</span>` : th === 'dark' ? `${icon('moon', { size: 16 })}<span>${t(lang, 'themeDark')}</span>` : `<span>${t(lang, 'themeSystem')}</span>`}
            </button>`).join('')}
        </div>
      </section>

      <section class="settings-card">
        <div class="settings-card-title">${icon('trash', { size: 18 })}<span>${t(lang, 'dangerZone')}</span></div>
        <p class="settings-muted">${t(lang, 'wipeHint')}</p>
        <button type="button" class="btn-secondary" data-action="ask-wipe-all" style="color:var(--danger);">
          ${icon('trash', { size: 18 })}<span>${t(lang, 'wipeAll')}</span>
        </button>
      </section>

      <section class="settings-card">
        <div class="settings-card-title">${icon('lock', { size: 18 })}<span>${t(lang, 'aboutTitle')} · v${APP_VERSION}</span></div>
        <p class="settings-muted">
          ${t(lang, 'privacyNote')}
        </p>
        <a href="./privacy.html" target="_blank" rel="noopener" style="font-size:14px; font-weight:700; color:var(--green-deep); min-height:44px; display:inline-flex; align-items:center;">${t(lang, 'privacyPolicy')} →</a>
        <a id="btn-feedback" class="btn-secondary" href="${escapeHtml(feedbackHref(APP_VERSION, lang))}" style="text-decoration:none;">
          ${icon('mail', { size: 18 })}<span>${t(lang, 'feedbackBtn')}</span>
        </a>
        <div style="font-size:12px; color:var(--ink-muted); font-weight:600;">${t(lang, 'feedbackNote', { email: FEEDBACK_EMAIL })}</div>
      </section>

      ${renderProModal(lang)}
      ${renderConfirmSheet(lang)}
    </main>
  `;
}

export function renderApp() {
  const root = document.getElementById('app');
  if (!root) return;
  const route = appContext.route;

  if (route.name === 'lang') {
    root.innerHTML = renderLangPickScreen();
  } else if (route.name === 'create') {
    root.innerHTML = renderCreateScreen();
  } else if (route.name === 'detail') {
    root.innerHTML = renderDetailScreen(route.params.id);
  } else if (route.name === 'share') {
    root.innerHTML = renderShareScreen(route.params.id);
  } else if (route.name === 'settings') {
    root.innerHTML = renderSettingsScreen();
  } else {
    root.innerHTML = renderHomeScreen();
  }

  bindEvents(root);
  if (appContext.shareCard) paintShareCardPreview().catch(() => {});
  if (appContext.qrPosterOpen) paintQrPosterPreview();
  if (appContext.hisaabSheet) paintHisaabPreview();
  if (appContext.receiptSheet) paintReceiptPreview();
  if (appContext.proSheetOpen) paintProModalThumbs();
  scheduleReminderSync();
}

function handleNumpadInput(key) {
  appContext.wizard.amountStr = applyNumpadKey(appContext.wizard.amountStr || '0', key);
  renderApp();
}

function defaultCc() {
  return appContext.state?.settings?.defaultCountryCode || '91';
}

function addDraftPerson(name, phoneStr, amountStr = '', noteStr = '') {
  const cleanName = String(name || '').trim();
  if (!cleanName) return;
  const { phone, rawPhone } = parsePhone(phoneStr || '', defaultCc());
  const entry = {
    id: `dp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    phone,
    rawPhone,
    avatarColor: avatarColor(cleanName),
    status: 'pending'
  };
  const customNum = Number(String(amountStr || '').trim());
  if (Number.isFinite(customNum) && customNum > 0) {
    entry.amountPaise = rupeesToPaise(customNum);
    entry.customAmount = true;
  }
  const cleanNote = String(noteStr || '').trim().slice(0, MAX_NOTE_LENGTH);
  if (cleanNote) entry.note = cleanNote;
  appContext.wizard.people.push(entry);
}

function triggerUndoToast(personName, status, collectionId = '', personId = '', extra = {}) {
  if (appContext.undoToast && appContext.undoToast.timerId) {
    clearTimeout(appContext.undoToast.timerId);
  }
  const timerId = setTimeout(() => {
    appContext.undoToast = null;
    appContext.justPaidPersonId = null;
    clearUndo();
    renderApp();
  }, 5000);

  appContext.undoToast = { personName, status, collectionId, personId, ...extra, timerId };
}

async function copyText(text, targetKey) {
  if (!text) return false;
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    } else if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = Boolean(document.execCommand('copy'));
      ta.remove();
    }
  } catch {
    ok = false;
  }
  if (!ok) return false;
  appContext.copiedTarget = targetKey;
  renderApp();
  setTimeout(() => {
    if (appContext.copiedTarget === targetKey) {
      appContext.copiedTarget = '';
      renderApp();
    }
  }, 2000);
  return true;
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function bindMarkSheetButtons(container) {
  container.querySelectorAll('[data-action="open-mark-sheet"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.activeSheetPersonId = btn.getAttribute('data-person-id');
      appContext.markPaidAmountStr = null;
      appContext.markPaidError = '';
      renderApp();
    });
  });
}

function bindEvents(root) {
  root.querySelectorAll('[data-action="set-lang"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.getAttribute('data-lang'), true);
    });
  });

  root.querySelectorAll('[data-action="pick-lang-card"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.getAttribute('data-lang'), false);
    });
  });

  root.querySelectorAll('[data-action="lang-continue"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.state = updateSettings(appContext.state, {
        lang: getLang(),
        hasPickedLang: true,
        countryCodeConfirmed: true
      });
      navigate('#home');
    });
  });

  root.querySelectorAll('[data-action="go-home"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.settingsNotice = '';
      navigate('#home');
    });
  });

  root.querySelectorAll('[data-action="rate-now"]').forEach((link) => {
    link.addEventListener('click', () => {
      const nudges = { ...(appContext.state.settings.nudges || {}), rate: 'done' };
      appContext.state = updateSettings(appContext.state, { nudges });
      setTimeout(renderApp, 0);
    });
  });

  root.querySelectorAll('[data-action="rate-later"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nudges = { ...(appContext.state.settings.nudges || {}), rateSnoozedAt: new Date().toISOString() };
      appContext.state = updateSettings(appContext.state, { nudges });
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="whats-new-dismiss"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.whatsNewVisible = false;
      renderApp();
    });
  });

  // Official Hisaab Sheet (live watermarked preview for free users, full export for Pro)
  root.querySelectorAll('[data-action="open-hisaab-sheet"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.billingNotice = '';
      appContext.billingReason = '';
      if (!appContext.state.settings.isPro) {
        trackPulseEvent(PULSE_EVENTS.PAYWALL_VIEW);
        maybeRetryBilling();
      }
      appContext.hisaabSheet = { collectionId: btn.getAttribute('data-id'), notice: '' };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-hisaab-sheet"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el) return;
      appContext.hisaabSheet = null;
      appContext.billingNotice = '';
      appContext.billingReason = '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="hisaab-share-png"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!appContext.state.settings.isPro) return;
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col || !appContext.hisaabSheet) return;
      const canvas = document.createElement('canvas');
      try {
        await fontsReady();
        const res = await shareOrDownloadHisaabPng(canvas, hisaabModelFor(col));
        if (res.method !== 'cancelled' && res.method !== 'none') trackPulseEvent(PULSE_EVENTS.HISAAB_EXPORT);
        if (res.method === 'download' && appContext.hisaabSheet) {
          appContext.hisaabSheet = { ...appContext.hisaabSheet, notice: t(getLang(), 'shareCardSaved') };
          renderApp();
        }
      } catch {
        /* ignore */
      }
    });
  });

  root.querySelectorAll('[data-action="hisaab-print-pdf"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.state.settings.isPro) return;
      if (typeof window === 'undefined' || typeof window.print !== 'function') return;
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col) return;
      const printRoot = document.getElementById('hisaab-print-root');
      if (printRoot) {
        printRoot.innerHTML = renderHisaabPrintFragment(hisaabModelFor(col));
        window.addEventListener('afterprint', () => {
          printRoot.innerHTML = '';
        }, { once: true });
      }
      window.print();
      trackPulseEvent(PULSE_EVENTS.HISAAB_EXPORT);
    });
  });

  // 1-Tap WhatsApp Payment Receipt Card (live watermarked preview for free users, shareable for Pro)
  root.querySelectorAll('[data-action="open-receipt-sheet"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.activeSheetPersonId = null;
      appContext.billingNotice = '';
      appContext.billingReason = '';
      if (!appContext.state.settings.isPro) {
        trackPulseEvent(PULSE_EVENTS.PAYWALL_VIEW);
        maybeRetryBilling();
      }
      appContext.receiptSheet = {
        collectionId: btn.getAttribute('data-id'),
        personId: btn.getAttribute('data-person-id'),
        notice: ''
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-receipt-sheet"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el) return;
      appContext.receiptSheet = null;
      appContext.billingNotice = '';
      appContext.billingReason = '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="receipt-share-wa"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!appContext.state.settings.isPro) return;
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      const personId = btn.getAttribute('data-person-id');
      if (!col || !personId || !appContext.receiptSheet) return;
      const model = receiptModelFor(col, personId);
      if (!model) return;
      const canvas = document.createElement('canvas');
      try {
        await fontsReady();
        const res = await shareOrDownloadReceipt(canvas, model);
        if (res.method !== 'cancelled' && res.method !== 'none') trackPulseEvent(PULSE_EVENTS.RECEIPT_SENT);
        if (res.method === 'download' && appContext.receiptSheet) {
          appContext.receiptSheet = { ...appContext.receiptSheet, notice: t(getLang(), 'shareCardSaved') };
          renderApp();
        }
      } catch {
        /* ignore */
      }
    });
  });

  root.querySelectorAll('[data-action="open-more-sheet"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = true;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-more-sheet"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el && !el.classList.contains('btn-secondary')) return;
      appContext.moreSheetOpen = false;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="more-qr-poster"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      const id = btn.getAttribute('data-id');
      const col = (appContext.state.collections || []).find((c) => c.id === id);
      const isInr = !col || normalizeCurrency(col.currency) === 'INR';
      if (isInr) {
        const vpa = appContext.state.settings.vpa || '';
        if (isValidVpa(vpa)) {
          appContext.qrPosterOpen = true;
          appContext.qrPosterNotice = '';
          renderApp();
        } else {
          navigate(`#share/${id}`);
        }
      } else if (resolvedPaymentDetails(col)) {
        appContext.qrPosterOpen = true;
        appContext.qrPosterNotice = '';
        renderApp();
      } else {
        navigate(`#share/${id}`);
      }
    });
  });

  // Reuse Group / Start next collection with same group (Pro)
  root.querySelectorAll('[data-action="reuse-group"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      if (!appContext.state.settings.isPro) {
        openProModal('');
        return;
      }
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col) return;
      const nextDraft = createDefaultDraft();
      nextDraft.type = col.type || 'gift';
      nextDraft.title = col.title || '';
      nextDraft.titleCustomized = true;
      nextDraft.currency = normalizeCurrency(col.currency);
      nextDraft.amountMode = col.amountMode === 'total' ? 'total' : 'perPerson';
      const basePaise = nextDraft.amountMode === 'total' ? col.totalTargetPaise : col.amountPerPersonPaise;
      nextDraft.amountStr = String(Math.max(1, Math.round((basePaise || 50000) / 100)));
      nextDraft.people = duplicateGroupForNewCollection(col);
      appContext.wizard = nextDraft;
      navigate('#create');
    });
  });

  root.querySelectorAll('[data-action="open-share-card"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      appContext.shareCard = { collectionId: btn.getAttribute('data-id'), includeNames: false, notice: '' };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-share-card"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el) return;
      appContext.shareCard = null;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="share-card-names"]').forEach((box) => {
    box.addEventListener('change', () => {
      if (!appContext.shareCard) return;
      appContext.shareCard = { ...appContext.shareCard, includeNames: box.checked, notice: '' };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="share-card-send"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col || !appContext.shareCard) return;
      const canvas = document.createElement('canvas');
      try {
        const res = await shareOrDownloadCard(canvas, shareCardModelFor(col));
        if (res.method === 'download' && appContext.shareCard) {
          appContext.shareCard = { ...appContext.shareCard, notice: t(getLang(), 'shareCardSaved') };
          renderApp();
        }
      } catch {
        /* nothing to share */
      }
    });
  });

  root.querySelectorAll('[data-action="set-reminder"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wantOn = btn.getAttribute('data-on') === '1';
      if (wantOn && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
        let perm = 'default';
        try {
          perm = await Notification.requestPermission();
        } catch {
          perm = Notification.permission;
        }
        if (perm !== 'granted') {
          appContext.notifyCap = await canNotify({ registration: await swRegistration(), inPlayApp: appContext.inPlayApp });
          appContext.state = updateSettings(appContext.state, { reminderEnabled: false });
          renderApp();
          return;
        }
      }
      appContext.state = updateSettings(appContext.state, { reminderEnabled: wantOn });
      await syncReminders().catch(() => {});
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="seed-samples"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      seedSampleCollections();
    });
  });

  root.querySelectorAll('[data-action="open-collection"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      appContext.detailSearch = '';
      navigate(`#detail/${id}`);
    });
  });

  root.querySelectorAll('[data-action="set-detail-tab"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const tab = btn.getAttribute('data-tab') || 'pending';
      appContext.detailTabByCol = { ...(appContext.detailTabByCol || {}), [id]: tab };
      renderApp();
    });
  });

  const detailSearchInput = root.querySelector('#detail-search-input');
  const clearSearchBtn = root.querySelector('[data-action="clear-detail-search"]');
  if (detailSearchInput) {
    detailSearchInput.addEventListener('input', (e) => {
      appContext.detailSearch = e.target.value;
      if (clearSearchBtn) clearSearchBtn.style.display = appContext.detailSearch ? 'grid' : 'none';
      const colId = appContext.route.params.id;
      const col = (appContext.state.collections || []).find((c) => c.id === colId);
      const listEl = root.querySelector('#detail-person-list');
      if (col && listEl) {
        listEl.innerHTML = renderDetailPersonListHtml(col, getLang(), getDetailTab(col), appContext.detailSearch);
        bindMarkSheetButtons(listEl);
      }
    });
  }
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => {
      appContext.detailSearch = '';
      renderApp();
      const el = document.getElementById('detail-search-input');
      if (el) el.focus();
    });
  }

  root.querySelectorAll('[data-action="dismiss-play-banner"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.playBannerDismissed = true;
      try { sessionStorage.setItem('chanda.playBannerDismissed', '1'); } catch { /* ignore */ }
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="toggle-show-archived"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.showArchived = !appContext.showArchived;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="toggle-archive-collection"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      const id = btn.getAttribute('data-id');
      const col = (appContext.state.collections || []).find((c) => c.id === id);
      if (!col) return;
      const nextStatus = col.status === 'archived' ? 'active' : 'archived';
      try {
        appContext.state = setCollectionStatus(appContext.state, id, nextStatus);
      } catch (err) {
        if (err && err.code === 'PRO_LIMIT_REACHED') {
          openProModal('limit');
          return;
        }
        throw err;
      }
      if (nextStatus === 'archived') {
        navigate('#home');
      } else {
        renderApp();
      }
    });
  });

  root.querySelectorAll('[data-action="export-collection-csv"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      if (!appContext.state.settings.isPro) {
        openProModal('');
        return;
      }
      const id = btn.getAttribute('data-id');
      const col = (appContext.state.collections || []).find((c) => c.id === id);
      if (!col) return;
      const csv = exportCollectionsCsv([col]);
      const slug = (col.title || 'chanda').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'collection';
      downloadBlob(csv, `chanda-${slug}.csv`, 'text/csv;charset=utf-8');
      trackPulseEvent(PULSE_EVENTS.HISAAB_EXPORT);
    });
  });

  root.querySelectorAll('[data-action="start-new-collection"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!canCreateCollection(appContext.state)) {
        openProModal('limit');
        return;
      }
      const lang = getLang();
      appContext.wizard = createDefaultDraft();
      appContext.wizard.title = t(lang, `preset_${appContext.wizard.type}`);
      navigate('#create');
    });
  });

  root.querySelectorAll('[data-action="close-pro-sheet"]').forEach((el) => {
    el.addEventListener('click', () => {
      appContext.proSheetOpen = false;
      appContext.proSheetReason = '';
      appContext.billingNotice = '';
      appContext.billingReason = '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="open-pro-sheet"]').forEach((el) => {
    el.addEventListener('click', () => {
      openProModal('');
    });
  });

  root.querySelectorAll('[data-action="retry-billing"]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (appContext.billingBusy) return;
      appContext.billingBusy = true;
      renderApp();
      await initBilling();
      appContext.billingBusy = false;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="buy-pro"]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (appContext.billingBusy) return;
      const lang = getLang();
      trackPulseEvent(PULSE_EVENTS.BUY_TAP);
      appContext.billingBusy = true;
      appContext.billingNotice = '';
      renderApp();
      let bought = false;
      try {
        appContext.billingReason = '';
        await buyPro();
        bought = true;
      } catch (e) {
        const cancelled = e && e.code === 'cancelled';
        appContext.billingNotice = t(lang, cancelled ? 'purchaseCancelled' : 'purchaseFailed');
        // Say what Google Play answered, so a failure is never a blank "try again".
        appContext.billingReason = cancelled ? '' : t(lang, 'purchaseReason', { reason: String((e && e.reason) || (e && e.code) || 'Error') });
      }
      if (bought) {
        // Google Play returned the purchase. Nothing from here on may show the buyer a failure.
        turnProOn();
        appContext.billingNotice = t(lang, 'proActive');
        trackPulseEvent(PULSE_EVENTS.PURCHASE_OK);
      }
      appContext.billingBusy = false;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="restore-pro"]').forEach((el) => {
    el.addEventListener('click', async () => {
      if (appContext.billingBusy) return;
      const lang = getLang();
      appContext.billingBusy = true;
      renderApp();
      // 'owned', 'none' (Play answered: no purchase) or 'unknown' (Play did not answer): never call a
      // missing answer "no purchase", or a buyer on a weak connection thinks the purchase is lost.
      const ownership = await proOwnership();
      if (ownership === 'owned') {
        acknowledgeOwned().catch(() => {});
        turnProOn();
        appContext.billingNotice = t(lang, 'proActive');
      } else {
        appContext.billingNotice = t(lang, ownership === 'none' ? 'noPurchaseFound' : 'playNoAnswer');
      }
      appContext.billingBusy = false;
      renderApp();
    });
  });

  const customTemplateInput = root.querySelector('#custom-template-input');
  if (customTemplateInput) {
    customTemplateInput.addEventListener('change', (e) => {
      appContext.state = updateSettings(appContext.state, { customNudgeTemplate: e.target.value });
    });
  }

  // Theme
  root.querySelectorAll('[data-action="set-theme"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.state = updateSettings(appContext.state, { theme: btn.getAttribute('data-theme') });
      applyTheme();
      renderApp();
    });
  });

  // Delete collection / wipe all (confirm sheet)
  root.querySelectorAll('[data-action="ask-delete-collection"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col) return;
      appContext.confirm = { kind: 'collection', id: col.id, title: col.title, count: col.people.length };
      renderApp();
    });
  });
  root.querySelectorAll('[data-action="ask-wipe-all"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.confirm = { kind: 'wipe' };
      renderApp();
    });
  });
  root.querySelectorAll('[data-action="confirm-cancel"]').forEach((el) => {
    el.addEventListener('click', () => {
      appContext.confirm = null;
      renderApp();
    });
  });
  root.querySelectorAll('[data-action="open-expenses-sheet"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.getAttribute('data-id');
      appContext.expensesSheet = {
        collectionId: colId,
        editingId: null,
        title: '',
        amountStr: '',
        date: '',
        note: '',
        error: ''
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-expenses-sheet"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el && !el.classList.contains('btn-secondary')) return;
      appContext.expensesSheet = null;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="open-edit-expense"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.getAttribute('data-id');
      const expId = btn.getAttribute('data-expense-id');
      const col = (appContext.state.collections || []).find((c) => c.id === colId);
      const exp = col?.expenses?.find((e) => e.id === expId);
      if (!col || !exp) return;
      const amtRupees = Number.isInteger(exp.amountPaise / 100) ? String(exp.amountPaise / 100) : (exp.amountPaise / 100).toFixed(2);
      appContext.expensesSheet = {
        collectionId: colId,
        editingId: exp.id,
        title: exp.title || '',
        amountStr: amtRupees,
        date: exp.date || '',
        note: exp.note || '',
        error: ''
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="cancel-edit-expense"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.expensesSheet) return;
      appContext.expensesSheet = {
        ...appContext.expensesSheet,
        editingId: null,
        title: '',
        amountStr: '',
        date: '',
        note: '',
        error: ''
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="delete-expense"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.getAttribute('data-id');
      const expId = btn.getAttribute('data-expense-id');
      appContext.state = removeExpense(appContext.state, colId, expId);
      if (appContext.expensesSheet && appContext.expensesSheet.editingId === expId) {
        appContext.expensesSheet = { ...appContext.expensesSheet, editingId: null, title: '', amountStr: '', date: '', note: '', error: '' };
      }
      renderApp();
    });
  });

  const expForm = root.querySelector('#expense-form');
  if (expForm) {
    const tEl = root.querySelector('#expense-title-input');
    const aEl = root.querySelector('#expense-amount-input');
    const dEl = root.querySelector('#expense-date-input');
    const nEl = root.querySelector('#expense-note-input');
    if (tEl) tEl.addEventListener('input', (e) => { if (appContext.expensesSheet) appContext.expensesSheet.title = e.target.value; });
    if (aEl) aEl.addEventListener('input', (e) => { if (appContext.expensesSheet) { appContext.expensesSheet.amountStr = e.target.value; appContext.expensesSheet.error = ''; } });
    if (dEl) dEl.addEventListener('input', (e) => { if (appContext.expensesSheet) appContext.expensesSheet.date = e.target.value; });
    if (nEl) nEl.addEventListener('input', (e) => { if (appContext.expensesSheet) appContext.expensesSheet.note = e.target.value; });
    expForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const es = appContext.expensesSheet;
      if (!es || !es.title.trim()) return;
      const parsed = parseMarkPaidRupees(es.amountStr);
      if (!parsed.ok) {
        appContext.expensesSheet = { ...es, error: t(getLang(), 'expenseAmountError') };
        renderApp();
        return;
      }
      if (es.editingId) {
        appContext.state = editExpense(appContext.state, {
          collectionId: es.collectionId,
          expenseId: es.editingId,
          title: es.title.trim(),
          amountPaise: parsed.paise,
          date: es.date.trim(),
          note: es.note.trim()
        });
      } else {
        appContext.state = addExpense(appContext.state, {
          collectionId: es.collectionId,
          title: es.title.trim(),
          amountPaise: parsed.paise,
          date: es.date.trim(),
          note: es.note.trim()
        });
      }
      appContext.expensesSheet = {
        collectionId: es.collectionId,
        editingId: null,
        title: '',
        amountStr: '',
        date: '',
        note: '',
        error: ''
      };
      renderApp();
    });
  }

  root.querySelectorAll('[data-action="open-edit-collection"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.moreSheetOpen = false;
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col) return;
      const basePaise = col.amountMode === 'total' ? col.totalTargetPaise : col.amountPerPersonPaise;
      appContext.editCollectionSheet = {
        collectionId: col.id,
        title: col.title || '',
        type: col.type || 'gift',
        deadline: col.deadline || '',
        currency: normalizeCurrency(col.currency),
        paymentDetails: col.paymentDetails || '',
        amountMode: col.amountMode === 'total' ? 'total' : 'perPerson',
        amountStr: String(Math.max(1, Math.round((basePaise || 100) / 100)))
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-edit-collection"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el && !el.classList.contains('btn-secondary')) return;
      appContext.editCollectionSheet = null;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="edit-col-type"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.editCollectionSheet) return;
      appContext.editCollectionSheet.type = btn.getAttribute('data-type') || 'gift';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="edit-col-mode"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.editCollectionSheet) return;
      appContext.editCollectionSheet.amountMode = btn.getAttribute('data-mode') === 'total' ? 'total' : 'perPerson';
      renderApp();
    });
  });

  const editColForm = root.querySelector('#edit-collection-form');
  if (editColForm) {
    const titleEl = root.querySelector('#edit-col-title');
    const deadlineEl = root.querySelector('#edit-col-deadline');
    const currEl = root.querySelector('#edit-col-currency');
    const payEl = root.querySelector('#edit-col-payment-details');
    const amtEl = root.querySelector('#edit-col-amount');
    if (titleEl) titleEl.addEventListener('input', (e) => { if (appContext.editCollectionSheet) appContext.editCollectionSheet.title = e.target.value; });
    if (deadlineEl) deadlineEl.addEventListener('input', (e) => { if (appContext.editCollectionSheet) appContext.editCollectionSheet.deadline = e.target.value; });
    if (currEl) currEl.addEventListener('change', (e) => { if (appContext.editCollectionSheet) { appContext.editCollectionSheet.currency = normalizeCurrency(e.target.value); renderApp(); } });
    if (payEl) payEl.addEventListener('input', (e) => { if (appContext.editCollectionSheet) appContext.editCollectionSheet.paymentDetails = e.target.value; });
    if (amtEl) amtEl.addEventListener('input', (e) => { if (appContext.editCollectionSheet) appContext.editCollectionSheet.amountStr = e.target.value; });
    editColForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const ec = appContext.editCollectionSheet;
      if (!ec) return;
      let col = (appContext.state.collections || []).find((c) => c.id === ec.collectionId);
      if (!col) return;
      // A new name turns a sample into a real collection first (D17, review B1); with no free place, nothing changes.
      const newTitle = String(ec.title || '').trim();
      if (newTitle && newTitle !== col.title && needsSampleClaim(col)) {
        const claimed = claimSampleOrAskPro(col.id);
        if (!claimed) return;
        ec.collectionId = claimed;
        col = (appContext.state.collections || []).find((c) => c.id === claimed);
      }
      const payload = {
        collectionId: ec.collectionId,
        title: ec.title,
        type: ec.type,
        deadline: ec.deadline
      };
      if (!collectionHasActivity(col) && ec.currency) {
        payload.currency = ec.currency;
      }
      if ((ec.currency || normalizeCurrency(col.currency)) !== 'INR' && ec.paymentDetails !== undefined) {
        payload.paymentDetails = ec.paymentDetails;
      }
      if (!collectionHasPayments(col)) {
        const num = Number(String(ec.amountStr || '').trim());
        if (Number.isFinite(num) && num > 0) {
          payload.amountMode = ec.amountMode;
          if (ec.amountMode === 'total') payload.totalTargetPaise = rupeesToPaise(num);
          else payload.amountPerPersonPaise = rupeesToPaise(num);
        }
      }
      appContext.state = editCollection(appContext.state, payload);
      appContext.editCollectionSheet = null;
      followClaimedCollection(col.id);
    });
  }

  root.querySelectorAll('[data-action="open-edit-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.getAttribute('data-id');
      const personId = btn.getAttribute('data-person-id');
      const col = (appContext.state.collections || []).find((c) => c.id === colId);
      const person = col?.people.find((p) => p.id === personId);
      if (!col || !person) return;
      appContext.activeSheetPersonId = null;
      const customAmt = person.customAmount && typeof person.amountPaise === 'number'
        ? (Number.isInteger(person.amountPaise / 100) ? String(person.amountPaise / 100) : (person.amountPaise / 100).toFixed(2))
        : '';
      appContext.editPersonSheet = {
        collectionId: colId,
        personId,
        name: person.name || '',
        phone: person.rawPhone || person.phone || '',
        amountStr: customAmt,
        note: person.note || ''
      };
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-edit-person"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el && !el.classList.contains('btn-secondary')) return;
      appContext.editPersonSheet = null;
      renderApp();
    });
  });

  const editPersonForm = root.querySelector('#edit-person-form');
  if (editPersonForm) {
    const nEl = root.querySelector('#edit-person-name');
    const pEl = root.querySelector('#edit-person-phone');
    const aEl = root.querySelector('#edit-person-amount');
    const noteEl = root.querySelector('#edit-person-note');
    if (nEl) nEl.addEventListener('input', (e) => { if (appContext.editPersonSheet) appContext.editPersonSheet.name = e.target.value; });
    if (pEl) pEl.addEventListener('input', (e) => { if (appContext.editPersonSheet) appContext.editPersonSheet.phone = e.target.value; });
    if (aEl) aEl.addEventListener('input', (e) => { if (appContext.editPersonSheet) appContext.editPersonSheet.amountStr = e.target.value; });
    if (noteEl) noteEl.addEventListener('input', (e) => { if (appContext.editPersonSheet) appContext.editPersonSheet.note = e.target.value; });
    editPersonForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const ep = appContext.editPersonSheet;
      if (!ep || !ep.name.trim()) return;
      const col = (appContext.state.collections || []).find((c) => c.id === ep.collectionId);
      const oldPerson = col?.people.find((p) => p.id === ep.personId);
      const phoneChanged = oldPerson && ep.phone.trim() !== String(oldPerson.rawPhone || oldPerson.phone || '').trim();
      const parsed = phoneChanged ? parsePhone(ep.phone, defaultCc()) : null;
      const amtNum = Number(String(ep.amountStr || '').trim());
      const amountPaise = ep.amountStr.trim() !== '' && Number.isFinite(amtNum) && amtNum > 0 ? rupeesToPaise(amtNum) : 0;

      appContext.state = editPerson(appContext.state, {
        collectionId: ep.collectionId,
        personId: ep.personId,
        name: ep.name.trim(),
        ...(parsed ? { phone: parsed.phone, rawPhone: parsed.rawPhone } : {}),
        amountPaise,
        note: ep.note
      });
      appContext.editPersonSheet = null;
      renderApp();
    });
  }

  root.querySelectorAll('[data-action="ask-remove-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colId = btn.getAttribute('data-id');
      const personId = btn.getAttribute('data-person-id');
      const col = (appContext.state.collections || []).find((c) => c.id === colId);
      const idx = col ? col.people.findIndex((p) => p.id === personId) : -1;
      const person = idx >= 0 ? col.people[idx] : null;
      if (!col || !person) return;
      appContext.activeSheetPersonId = null;
      const hasRecorded = person.status === 'paid' || person.status === 'partial';
      if (hasRecorded) {
        const paidPaise = getPersonPaidPaise(col, person, idx);
        appContext.confirm = {
          kind: 'remove-person-step1',
          collectionId: colId,
          personId,
          name: person.name,
          amountStr: money(paidPaise, col.currency)
        };
      } else {
        appContext.confirm = {
          kind: 'remove-person',
          collectionId: colId,
          personId,
          name: person.name
        };
      }
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="confirm-ok"]').forEach((el) => {
    el.addEventListener('click', () => {
      const c = appContext.confirm;
      appContext.confirm = null;
      if (!c) return;
      const lang = getLang();
      if (c.kind === 'collection') {
        appContext.state = deleteCollection(appContext.state, c.id);
        clearUndo();
        navigate('#home');
      } else if (c.kind === 'wipe') {
        appContext.state = wipeAllData(appContext.state);
        // This visit's chanda.* notes too (who was nudged), but not where the app runs (inside the Play app).
        try { removeChandaKeys(sessionStorage, ['chanda.inPlayApp']); } catch { /* no sessionStorage */ }
        clearUndo();
        // The reminder is off now: clear the snapshot the service worker reads, the periodic notification
        // and the in-app timer, so no notification is ever built from the deleted collections.
        syncReminders().catch(() => {});
        appContext.settingsNotice = t(lang, 'wipeDone');
        applyTheme();
        navigate('#settings');
      } else if (c.kind === 'remove-person-step1') {
        appContext.confirm = {
          kind: 'remove-person-paid-final',
          collectionId: c.collectionId,
          personId: c.personId,
          name: c.name,
          amountStr: c.amountStr
        };
      } else if (c.kind === 'remove-person' || c.kind === 'remove-person-paid-final') {
        appContext.state = removePerson(appContext.state, c.collectionId, c.personId);
        clearUndo();
      }
      renderApp();
    });
  });

  // Add people to an existing collection
  root.querySelectorAll('[data-action="open-add-people"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.addDraft = { name: '', phone: '', amount: '', note: '', people: [], message: '' };
      appContext.addPeopleOpen = true;
      renderApp();
      const el = document.getElementById('add-name-input');
      if (el) el.focus();
    });
  });
  root.querySelectorAll('[data-action="close-add-people"]').forEach((el) => {
    el.addEventListener('click', () => {
      appContext.addPeopleOpen = false;
      renderApp();
    });
  });
  root.querySelectorAll('[data-action="remove-add-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-index'));
      appContext.addDraft.people.splice(idx, 1);
      renderApp();
    });
  });
  const addForm = root.querySelector('#add-people-form');
  if (addForm) {
    const n = root.querySelector('#add-name-input');
    const p = root.querySelector('#add-phone-input');
    const a = root.querySelector('#add-amount-input');
    const nt = root.querySelector('#add-note-input');
    if (n) n.addEventListener('input', (e) => { appContext.addDraft.name = e.target.value; });
    if (p) p.addEventListener('input', (e) => { appContext.addDraft.phone = e.target.value; });
    if (a) a.addEventListener('input', (e) => { appContext.addDraft.amount = e.target.value; });
    if (nt) nt.addEventListener('input', (e) => { appContext.addDraft.note = e.target.value; });
    addForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = appContext.addDraft.name.trim();
      if (!name) return;
      const { phone, rawPhone } = parsePhone(appContext.addDraft.phone, defaultCc());
      const entry = { name, phone, rawPhone, avatarColor: avatarColor(name) };
      const customNum = Number(String(appContext.addDraft.amount || '').trim());
      if (Number.isFinite(customNum) && customNum > 0) {
        entry.amountPaise = rupeesToPaise(customNum);
        entry.customAmount = true;
      }
      const note = String(appContext.addDraft.note || '').trim().slice(0, MAX_NOTE_LENGTH);
      if (note) entry.note = note;
      appContext.addDraft.people.push(entry);
      appContext.addDraft.name = '';
      appContext.addDraft.phone = '';
      appContext.addDraft.amount = '';
      appContext.addDraft.note = '';
      renderApp();
      const el = document.getElementById('add-name-input');
      if (el) el.focus();
    });
  }
  root.querySelectorAll('[data-action="add-people-contacts"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const lang = getLang();
      if (typeof navigator !== 'undefined' && navigator.contacts && typeof navigator.contacts.select === 'function') {
        try {
          const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
          if (Array.isArray(picked)) {
            for (const c of picked) {
              const name = (Array.isArray(c.name) ? c.name[0] : c.name) || '';
              const tel = (Array.isArray(c.tel) ? c.tel[0] : c.tel) || '';
              if (name) {
                const { phone, rawPhone } = parsePhone(tel, defaultCc());
                appContext.addDraft.people.push({ name: String(name).trim(), phone, rawPhone, avatarColor: avatarColor(name) });
              }
            }
            appContext.addDraft.message = '';
            renderApp();
          }
        } catch {
          /* cancelled */
        }
      } else {
        appContext.addDraft.message = t(lang, 'contactsUnavailable');
        renderApp();
        const el = document.getElementById('add-name-input');
        if (el) el.focus();
      }
    });
  });
  root.querySelectorAll('[data-action="save-add-people"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      let id = btn.getAttribute('data-id');
      const people = appContext.addDraft.people;
      if (!people.length) return;
      // A new person turns a sample into a real collection first (D17, review B1); with no free place, nothing changes.
      const col = (appContext.state.collections || []).find((c) => c.id === id);
      if (col && needsSampleClaim(col)) {
        const claimed = claimSampleOrAskPro(id);
        if (!claimed) return;
        id = claimed;
      }
      appContext.state = addPeopleToCollection(appContext.state, id, people);
      appContext.addPeopleOpen = false;
      appContext.addDraft = { name: '', phone: '', people: [], message: '' };
      followClaimedCollection(id);
    });
  });

  root.querySelectorAll('[data-action="open-paste-list"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.pasteSheet = {
        target: btn.getAttribute('data-target') === 'add' ? 'add' : 'wizard',
        text: '',
        rows: null,
        checked: [],
        notice: ''
      };
      renderApp();
      const ta = document.getElementById('paste-list-textarea');
      if (ta) ta.focus();
    });
  });

  root.querySelectorAll('[data-action="close-paste-list"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el && !el.classList.contains('btn-secondary')) return;
      appContext.pasteSheet = null;
      renderApp();
    });
  });

  const pasteTextarea = root.querySelector('#paste-list-textarea');
  if (pasteTextarea) {
    pasteTextarea.addEventListener('input', (e) => {
      if (appContext.pasteSheet) appContext.pasteSheet.text = e.target.value;
    });
  }

  root.querySelectorAll('[data-action="preview-paste-list"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.pasteSheet) return;
      const lang = getLang();
      const rows = parsePeopleList(appContext.pasteSheet.text, defaultCc());
      appContext.pasteSheet.rows = rows;
      appContext.pasteSheet.checked = rows.map((r) => !r.duplicate);
      appContext.pasteSheet.notice = rows.length === 0 ? t(lang, 'noLinesParsed') : '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="toggle-paste-row"]').forEach((box) => {
    box.addEventListener('change', () => {
      if (!appContext.pasteSheet) return;
      const idx = Number(box.getAttribute('data-index'));
      appContext.pasteSheet.checked[idx] = box.checked;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="confirm-paste-list"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ps = appContext.pasteSheet;
      if (!ps || !Array.isArray(ps.rows)) return;
      const chosen = ps.rows.filter((_, idx) => ps.checked[idx]);
      if (!chosen.length) return;
      const base = Date.now();
      const mapped = chosen.map((r, idx) => {
        const entry = {
          id: `dp_${base}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
          name: r.name,
          phone: r.phone,
          rawPhone: r.rawPhone,
          avatarColor: r.avatarColor,
          status: 'pending'
        };
        if (typeof r.amountPaise === 'number' && r.amountPaise > 0) {
          entry.amountPaise = r.amountPaise;
          entry.customAmount = true;
        }
        return entry;
      });
      if (ps.target === 'add') {
        appContext.addDraft.people.push(...mapped);
      } else {
        appContext.wizard.people.push(...mapped);
      }
      appContext.pasteSheet = null;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="open-settings"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.settingsNotice = '';
      navigate('#settings');
    });
  });

  // Create wizard handlers
  root.querySelectorAll('[data-action="wizard-back"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appContext.wizard.step > 0) {
        appContext.wizard.step -= 1;
        renderApp();
      } else {
        navigate('#home');
      }
    });
  });

  root.querySelectorAll('[data-action="select-type"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tp = btn.getAttribute('data-type');
      const lang = getLang();
      appContext.wizard.type = tp;
      if (!appContext.wizard.titleCustomized) {
        appContext.wizard.title = t(lang, `preset_${tp}`);
      }
      renderApp();
    });
  });

  const titleInput = root.querySelector('#collection-title-input');
  if (titleInput) {
    titleInput.addEventListener('input', (e) => {
      appContext.wizard.title = e.target.value;
      appContext.wizard.titleCustomized = true;
    });
  }

  root.querySelectorAll('[data-action="wizard-next-step1"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = getLang();
      if (!appContext.wizard.title.trim()) {
        appContext.wizard.title = t(lang, `preset_${appContext.wizard.type}`);
      }
      appContext.wizard.step = 1;
      renderApp();
    });
  });

  const wizardCurrSelect = root.querySelector('#wizard-currency-select');
  if (wizardCurrSelect) {
    wizardCurrSelect.addEventListener('change', (e) => {
      appContext.wizard.currency = normalizeCurrency(e.target.value);
      renderApp();
    });
  }

  root.querySelectorAll('[data-action="set-amount-mode"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.wizard.amountMode = btn.getAttribute('data-mode');
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="numpad-press"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleNumpadInput(btn.getAttribute('data-key'));
    });
  });

  root.querySelectorAll('[data-action="wizard-next-step2"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (Number(appContext.wizard.amountStr || '0') > 0) {
        appContext.wizard.step = 2;
        renderApp();
      }
    });
  });

  root.querySelectorAll('[data-action="pick-contacts"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const lang = getLang();
      if (
        typeof navigator !== 'undefined' &&
        navigator.contacts &&
        typeof navigator.contacts.select === 'function'
      ) {
        try {
          const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
          if (Array.isArray(picked)) {
            for (const c of picked) {
              const name = (Array.isArray(c.name) ? c.name[0] : c.name) || '';
              const tel = (Array.isArray(c.tel) ? c.tel[0] : c.tel) || '';
              if (name) addDraftPerson(name, tel);
            }
            appContext.wizard.contactMessage = '';
            renderApp();
          }
        } catch {
          // User cancelled picker
        }
      } else {
        appContext.wizard.contactMessage = t(lang, 'contactsUnavailable');
        renderApp();
        const nameEl = document.getElementById('person-name-input');
        if (nameEl) nameEl.focus();
      }
    });
  });

  root.querySelectorAll('[data-action="focus-manual-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nameEl = root.querySelector('#person-name-input');
      if (nameEl) nameEl.focus();
    });
  });

  const manualForm = root.querySelector('#manual-person-form');
  if (manualForm) {
    const nameInput = root.querySelector('#person-name-input');
    const phoneInput = root.querySelector('#person-phone-input');
    const amountInput = root.querySelector('#person-amount-input');
    const noteInput = root.querySelector('#person-note-input');
    if (nameInput) {
      nameInput.addEventListener('input', (e) => {
        appContext.wizard.draftName = e.target.value;
      });
    }
    if (phoneInput) {
      phoneInput.addEventListener('input', (e) => {
        appContext.wizard.draftPhone = e.target.value;
      });
    }
    if (amountInput) {
      amountInput.addEventListener('input', (e) => {
        appContext.wizard.draftAmount = e.target.value;
      });
    }
    if (noteInput) {
      noteInput.addEventListener('input', (e) => {
        appContext.wizard.draftNote = e.target.value;
      });
    }
    manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!appContext.wizard.draftName.trim()) return;
      addDraftPerson(appContext.wizard.draftName, appContext.wizard.draftPhone, appContext.wizard.draftAmount, appContext.wizard.draftNote);
      appContext.wizard.draftName = '';
      appContext.wizard.draftPhone = '';
      appContext.wizard.draftAmount = '';
      appContext.wizard.draftNote = '';
      renderApp();
      const nextName = document.getElementById('person-name-input');
      if (nextName) nextName.focus();
    });
  }

  root.querySelectorAll('[data-action="remove-draft-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-index'));
      appContext.wizard.people.splice(idx, 1);
      renderApp();
    });
  });

  const deadlineInput = root.querySelector('#deadline-input');
  if (deadlineInput) {
    deadlineInput.addEventListener('input', (e) => {
      appContext.wizard.deadline = e.target.value;
    });
  }

  root.querySelectorAll('[data-action="wizard-finish"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = appContext.wizard;
      if (w.people.length === 0) return;
      const enteredPaise = rupeesToPaise(w.amountStr || '0');
      const isTotal = w.amountMode === 'total';
      const amountPerPersonPaise = isTotal
        ? Math.floor(enteredPaise / w.people.length)
        : enteredPaise;
      const totalTargetPaise = isTotal
        ? enteredPaise
        : enteredPaise * w.people.length;

      const newId = `col_${Date.now()}`;
      appContext.state = addCollection(appContext.state, {
        id: newId,
        type: w.type,
        title: w.title.trim() || t(getLang(), `preset_${w.type}`),
        currency: normalizeCurrency(w.currency),
        amountMode: w.amountMode,
        amountPerPersonPaise,
        totalTargetPaise,
        deadline: w.deadline.trim(),
        people: w.people
      });
      appContext.wizard = createDefaultDraft();
      navigate(`#detail/${newId}`);
    });
  });

  // Detail & Mark-Paid sheet handlers
  bindMarkSheetButtons(root);

  root.querySelectorAll('[data-action="close-mark-sheet"]').forEach((el) => {
    el.addEventListener('click', () => {
      appContext.activeSheetPersonId = null;
      appContext.markPaidAmountStr = null;
      appContext.markPaidError = '';
      renderApp();
    });
  });

  const markAmountInput = root.querySelector('#mark-paid-amount-input');
  if (markAmountInput) {
    markAmountInput.addEventListener('input', (e) => {
      appContext.markPaidAmountStr = e.target.value;
      appContext.markPaidError = '';
    });
  }

  root.querySelectorAll('[data-action="confirm-mark-paid"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const collectionId = appContext.route.params.id;
      const personId = btn.getAttribute('data-person-id');
      const method = btn.getAttribute('data-method') || 'cash';
      const col = (appContext.state.collections || []).find((c) => c.id === collectionId);
      const personIdx = col ? col.people.findIndex((p) => p.id === personId) : -1;
      const person = personIdx >= 0 ? col.people[personIdx] : null;
      if (!col || !person) return;
      const hadPayment = person.status === 'paid' || person.status === 'partial';
      const isPartial = person.status === 'partial';
      const defaultSharePaise = getPersonSharePaise(col, person, personIdx);
      const prevPaidPaise = isPartial ? getPersonPaidPaise(col, person, personIdx) : 0;
      const remainingPaise = getPersonRemainingPaise(col, person, personIdx);
      const inputPaise = isPartial ? remainingPaise : defaultSharePaise;
      const defaultRupees = Number.isInteger(inputPaise / 100) ? String(inputPaise / 100) : (inputPaise / 100).toFixed(2);
      const rawStr = appContext.markPaidAmountStr !== null ? appContext.markPaidAmountStr : defaultRupees;
      const parsed = parseMarkPaidRupees(rawStr);
      if (!parsed.ok) {
        appContext.markPaidError = t(getLang(), 'markPaidAmountError');
        renderApp();
        return;
      }
      const addedPaise = parsed.paise;
      const totalPaidPaise = isPartial ? prevPaidPaise + addedPaise : addedPaise;

      appContext.state = setPersonPaymentStatus(appContext.state, {
        collectionId,
        personId,
        status: 'paid',
        method,
        amountPaise: totalPaidPaise === defaultSharePaise && !isPartial ? undefined : totalPaidPaise
      });
      const updatedCol = (appContext.state.collections || []).find((c) => c.id === collectionId);
      const updatedPerson = updatedCol?.people.find((p) => p.id === personId);
      const resultStatus = updatedPerson?.status || 'paid';
      trackPaymentMarked(collectionId, hadPayment); // anonymous count, real collections only (lib/pulse-track.js)
      appContext.activeSheetPersonId = null;
      appContext.markPaidAmountStr = null;
      appContext.markPaidError = '';
      appContext.justPaidPersonId = personId;
      triggerUndoToast(person.name, resultStatus, collectionId, personId, {
        paidPaise: totalPaidPaise,
        duePaise: defaultSharePaise,
        currency: normalizeCurrency(col.currency)
      });
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="confirm-mark-unpaid"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const collectionId = appContext.route.params.id;
      const personId = btn.getAttribute('data-person-id');
      const col = (appContext.state.collections || []).find((c) => c.id === collectionId);
      const person = col?.people.find((p) => p.id === personId);
      if (!col || !person) return;

      appContext.state = setPersonPaymentStatus(appContext.state, {
        collectionId,
        personId,
        status: 'pending'
      });
      appContext.activeSheetPersonId = null;
      appContext.justPaidPersonId = null;
      triggerUndoToast(person.name, 'pending');
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="undo-last-payment"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appContext.undoToast && appContext.undoToast.timerId) {
        clearTimeout(appContext.undoToast.timerId);
      }
      const restored = undoLastAction();
      if (restored) {
        appContext.state = restored;
      }
      appContext.undoToast = null;
      appContext.justPaidPersonId = null;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="open-share-screen"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      appContext.nudgedPersonIds = loadNudgedIds(id);
      const col = (appContext.state.collections || []).find((c) => c.id === id);
      const pendingList = col ? computeTally(col).pendingPeople : [];
      const firstUnnudged = pendingList.findIndex((p) => !appContext.nudgedPersonIds.has(p.id));
      appContext.shareQueueIndex = firstUnnudged >= 0 ? firstUnnudged : 0;
      appContext.shareQueueDone = pendingList.length > 0 && firstUnnudged === -1;
      appContext.qrPosterOpen = false;
      appContext.qrPosterNotice = '';
      navigate(`#share/${id}`);
    });
  });

  // Share / Nudge screen handlers
  root.querySelectorAll('[data-action="back-to-detail"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      appContext.qrPosterOpen = false;
      navigate(`#detail/${id}`);
    });
  });

  root.querySelectorAll('[data-action="select-share-person"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.shareQueueIndex = Number(btn.getAttribute('data-index')) || 0;
      appContext.shareQueueDone = false;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="toggle-qr-amount"]').forEach((box) => {
    box.addEventListener('change', () => {
      appContext.qrIncludeAmount = !box.checked;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="open-qr-poster"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appContext.qrPosterOpen = true;
      appContext.qrPosterNotice = '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="close-qr-poster"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target !== el) return;
      appContext.qrPosterOpen = false;
      appContext.qrPosterNotice = '';
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="share-qr-poster"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      if (!col) return;
      const canvas = document.createElement('canvas');
      const data = qrPosterDataFor(col);
      await fontsReady();
      if (data.isInr) {
        drawQrPosterToCanvas(canvas, data);
      } else {
        drawPaymentPosterToCanvas(canvas, data);
      }
      try {
        const blob = await canvasToPngBlob(canvas);
        const slug = (col.title || 'chanda').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'payment';
        const res = await shareOrDownloadBlob({
          blob,
          filename: data.isInr ? `chanda-qr-${slug}.png` : `chanda-pay-${slug}.png`,
          title: col.title,
          text: data.isInr ? `${col.title} — UPI: ${data.vpa}\n${APP_LINK}` : `${col.title} — ${data.paymentDetails}\n${APP_LINK}`
        });
        trackPulseEvent(PULSE_EVENTS.WA_SENT);
        if (res.method === 'download') {
          appContext.qrPosterNotice = t(getLang(), 'shareCardSaved');
          renderApp();
        }
      } catch {
        /* nothing to share */
      }
    });
  });

  const shareVpaInput = root.querySelector('#share-vpa-input');
  if (shareVpaInput) {
    shareVpaInput.addEventListener('change', (e) => {
      appContext.state = updateSettings(appContext.state, { vpa: e.target.value.trim() });
      renderApp();
    });
  }

  const sharePayDetailsInput = root.querySelector('#share-payment-details-input');
  if (sharePayDetailsInput) {
    sharePayDetailsInput.addEventListener('change', (e) => {
      const colId = sharePayDetailsInput.getAttribute('data-id');
      if (!colId) return;
      appContext.state = editCollection(appContext.state, {
        collectionId: colId,
        paymentDetails: e.target.value
      });
      renderApp();
    });
  }

  root.querySelectorAll('[data-action="copy-vpa"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vpa = (appContext.state.settings.vpa || '').trim();
      if (!vpa) return;
      copyText(vpa, 'vpa');
    });
  });

  root.querySelectorAll('[data-action="copy-payment-details"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = (appContext.state.collections || []).find((c) => c.id === btn.getAttribute('data-id'));
      const text = resolvedPaymentDetails(col);
      if (!text) return;
      copyText(text, 'paymentDetails');
    });
  });

  root.querySelectorAll('[data-action="copy-summary"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = (appContext.state.collections || []).find(
        (c) => c.id === appContext.route.params.id
      );
      if (!col) return;
      const summary = buildSummaryText({
        collection: col,
        lang: getLang(),
        vpa: normalizeCurrency(col.currency) === 'INR' ? appContext.state.settings.vpa || '' : '',
        paymentDetails: resolvedPaymentDetails(col)
      });
      copyText(summary, 'summary');
    });
  });

  root.querySelectorAll('[data-action="send-next-pending"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = (appContext.state.collections || []).find(
        (c) => c.id === btn.getAttribute('data-id')
      );
      if (!col) return;
      const tally = computeTally(col);
      const pendingList = tally.pendingPeople;
      const person = pendingList[appContext.shareQueueIndex];
      if (!person) return;

      const idxInCol = col.people.findIndex((p) => p.id === person.id);
      const msg = buildNudgeMessage({
        collection: col,
        person,
        personIndex: idxInCol,
        lang: getLang(),
        vpa: normalizeCurrency(col.currency) === 'INR' ? appContext.state.settings.vpa || '' : '',
        paymentDetails: resolvedPaymentDetails(col),
        customTemplate: appContext.state.settings.isPro
          ? appContext.state.settings.customNudgeTemplate
          : ''
      });
      const href = waLink(person.phone || '', msg);
      window.open(href, '_blank', 'noopener,noreferrer');
      trackPulseEvent(PULSE_EVENTS.WA_SENT);

      appContext.nudgedPersonIds.add(person.id);
      saveNudgedIds(col.id, appContext.nudgedPersonIds);

      // Advance to next un-nudged pending person without looping infinitely
      let nextIdx = -1;
      for (let step = 1; step <= pendingList.length; step += 1) {
        const cand = (appContext.shareQueueIndex + step) % pendingList.length;
        if (!appContext.nudgedPersonIds.has(pendingList[cand].id)) {
          nextIdx = cand;
          break;
        }
      }
      if (nextIdx >= 0) {
        appContext.shareQueueIndex = nextIdx;
        appContext.shareQueueDone = false;
      } else {
        appContext.shareQueueDone = true;
      }
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="share-summary-wa"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = (appContext.state.collections || []).find(
        (c) => c.id === btn.getAttribute('data-id')
      );
      if (!col) return;
      const summary = buildSummaryText({
        collection: col,
        lang: getLang(),
        vpa: normalizeCurrency(col.currency) === 'INR' ? appContext.state.settings.vpa || '' : '',
        paymentDetails: resolvedPaymentDetails(col)
      });
      window.open(waLink('', summary), '_blank', 'noopener,noreferrer');
      trackPulseEvent(PULSE_EVENTS.WA_SENT);
    });
  });

  const ccSelect = root.querySelector('#settings-cc-select');
  const ccInput = root.querySelector('#settings-cc-input');
  if (ccSelect && ccInput) {
    ccSelect.addEventListener('change', (e) => {
      ccInput.value = e.target.value;
    });
  }
  root.querySelectorAll('[data-action="save-cc-settings"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = getLang();
      const raw = ccInput ? ccInput.value : '';
      const cc = normalizeCountryCode(raw);
      appContext.state = updateSettings(appContext.state, {
        defaultCountryCode: cc,
        countryCodeConfirmed: true
      });
      appContext.settingsNotice = `${t(lang, 'countryCodeSaved')} (+${cc})`;
      renderApp();
    });
  });

  // Settings screen handlers
  root.querySelectorAll('[data-action="save-upi-settings"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = getLang();
      const payeeEl = root.querySelector('#settings-payee-input');
      const vpaEl = root.querySelector('#settings-vpa-input');
      const payDetailsEl = root.querySelector('#settings-payment-details-input');
      const payeeName = payeeEl ? payeeEl.value.trim() : '';
      const vpa = vpaEl ? vpaEl.value.trim() : '';
      const paymentDetails = payDetailsEl ? normalizePaymentDetails(payDetailsEl.value) : appContext.state.settings.paymentDetails || '';

      if (vpa && !isValidVpa(vpa)) {
        appContext.settingsNotice = t(lang, 'vpaInvalid');
        renderApp();
        return;
      }
      appContext.state = updateSettings(appContext.state, { payeeName, vpa, paymentDetails });
      appContext.settingsNotice = `${t(lang, 'save')} ✓`;
      renderApp();
    });
  });

  root.querySelectorAll('[data-action="export-backup"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const json = exportBackupJson(appContext.state);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBlob(json, `chanda-backup-${dateStr}.json`, 'application/json');
    });
  });

  root.querySelectorAll('[data-action="trigger-import-backup"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fileInput = root.querySelector('#backup-file-input');
      if (fileInput) fileInput.click();
    });
  });

  const backupFileInput = root.querySelector('#backup-file-input');
  if (backupFileInput) {
    backupFileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const lang = getLang();
      try {
        const text = await file.text();
        if (window.confirm(t(lang, 'importConfirm'))) {
          appContext.state = importBackupJson(text, undefined, { isPro: appContext.state.settings.isPro });
          keepSamplesChangedBefore();
          appContext.settingsNotice = t(lang, 'importSuccess');
          renderApp();
        }
      } catch {
        appContext.settingsNotice = t(lang, 'importError');
        renderApp();
      }
    });
  }

  root.querySelectorAll('[data-action="export-csv"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!appContext.state.settings.isPro) {
        openProModal('');
        return;
      }
      const csv = exportCollectionsCsv(appContext.state.collections);
      downloadBlob(csv, 'chanda-export.csv', 'text/csv;charset=utf-8');
      trackPulseEvent(PULSE_EVENTS.HISAAB_EXPORT);
    });
  });

  root.querySelectorAll('[data-action="trigger-install-pwa"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!appContext.deferredInstallPrompt) return;
      appContext.deferredInstallPrompt.prompt();
      await appContext.deferredInstallPrompt.userChoice;
      appContext.deferredInstallPrompt = null;
      renderApp();
    });
  });
}

/** The titles samples are seeded with, in every language (to know a sample renamed before D17). */
function samplePresetTitles() {
  return SUPPORTED_LANGS.flatMap((l) => ['preset_gift', 'preset_festival', 'preset_trip'].map((k) => t(l, k)));
}

/** Samples renamed or extended before D17 stay as they are and stay usable (marked kept). Never blocks a start. */
function keepSamplesChangedBefore() {
  try {
    appContext.state = keepChangedSamples(appContext.state, samplePresetTitles());
  } catch {
    /* storage blocked: asked again on the next start */
  }
}

async function boot() {
  await initI18n();
  appContext.state = loadState();
  keepSamplesChangedBefore();
  // First-run guess only: never silently override after the user has picked language or confirmed country code
  if (
    !appContext.state.settings.hasPickedLang &&
    !appContext.state.settings.countryCodeConfirmed &&
    appContext.state.collections.length === 0 &&
    typeof navigator !== 'undefined' &&
    navigator.language
  ) {
    const guessed = guessCountryCodeFromLocale(navigator.language);
    if (guessed && guessed !== appContext.state.settings.defaultCountryCode) {
      appContext.state = updateSettings(appContext.state, { defaultCountryCode: guessed });
    }
  }
  applyTheme();
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
  }
  appContext.route = parseHash(window.location.hash);
  appContext.inPlayApp = detectPlayApp();
  try {
    appContext.playBannerDismissed = sessionStorage.getItem('chanda.playBannerDismissed') === '1';
  } catch {
    appContext.playBannerDismissed = false;
  }
  if (appContext.route.name === 'share' && appContext.route.params.id) {
    appContext.nudgedPersonIds = loadNudgedIds(appContext.route.params.id);
    const shareCol = (appContext.state.collections || []).find((c) => c.id === appContext.route.params.id);
    const sharePending = shareCol ? computeTally(shareCol).pendingPeople : [];
    const firstUnnudged = sharePending.findIndex((p) => !appContext.nudgedPersonIds.has(p.id));
    appContext.shareQueueIndex = firstUnnudged >= 0 ? firstUnnudged : 0;
    appContext.shareQueueDone = sharePending.length > 0 && firstUnnudged === -1;
  }
  const wn = whatsNewAction(appContext.state);
  if (wn !== 'none') {
    // Stamp right away: the line shows in this session only, once per version, never on a first run.
    appContext.whatsNewVisible = wn === 'show';
    appContext.state = updateSettings(appContext.state, { whatsNewSeen: APP_VERSION });
  }
  appContext.ready = true;

  window.addEventListener('hashchange', () => {
    appContext.route = parseHash(window.location.hash);
    appContext.activeSheetPersonId = null;
    appContext.moreSheetOpen = false;
    appContext.pasteSheet = null;
    appContext.editPersonSheet = null;
    appContext.editCollectionSheet = null;
    renderApp();
  });

  window.addEventListener('keydown', (e) => {
    if (appContext.route.name === 'create' && appContext.wizard.step === 1) {
      if (/^\d$/.test(e.key) || e.key === '.') {
        handleNumpadInput(e.key);
      } else if (e.key === 'Backspace') {
        handleNumpadInput('⌫');
      }
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    appContext.deferredInstallPrompt = e;
    renderApp();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  renderApp();
  initBilling();
  initReminders();
}

// Organiser reminder: find out what this device can really do before showing the switch.
async function initReminders() {
  try {
    const reg = 'serviceWorker' in navigator ? await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 3000))]) : null;
    appContext.notifyCap = await canNotify({ registration: reg, inPlayApp: appContext.inPlayApp });
    // Also when the reminder is off: a phone wiped by an older version may still hold a saved reminder. This clears it.
    await syncReminders();
    renderApp();
  } catch {
    appContext.notifyCap = null;
  }
}

// Inside the Play TWA: learn the real price and restore a Pro purchase (reinstall / new phone).
async function initBilling() {
  try {
    // The billing bridge only exists inside the Play-installed app, even when Play does not return the product.
    if (await hasPlayBridge()) appContext.inPlayApp = true;
    appContext.billingAvailable = await isPlayBillingAvailable();
    if (!appContext.inPlayApp) return;
    const [price, ownership] = await Promise.all([appContext.billingAvailable ? getProPrice() : null, proOwnership()]);
    const owned = ownership === 'owned';
    appContext.proPrice = price;
    if (owned && !appContext.state.settings.isPro) {
      appContext.state = updateSettings(appContext.state, { isPro: true });
    }
    // Refunded or never bought: switch Pro off, but only after Play has clearly said "no purchase" on
    // several different days, and only while Play is answering properly (the product lookup worked).
    if (owned || appContext.billingAvailable) {
      try {
        let rec = null;
        try { rec = JSON.parse(localStorage.getItem(PRO_MISSING_KEY) || 'null'); } catch { rec = null; }
        const step = proRevokeStep(rec, ownership, new Date().toISOString().slice(0, 10));
        if (step.record) localStorage.setItem(PRO_MISSING_KEY, JSON.stringify(step.record));
        else localStorage.removeItem(PRO_MISSING_KEY);
        if (step.revoke && appContext.state.settings.isPro) {
          appContext.state = updateSettings(appContext.state, { isPro: false });
          localStorage.removeItem(PRO_MISSING_KEY);
        }
      } catch {
        /* storage blocked: leave Pro as it is */
      }
    }
    // Confirm any purchase Google has not heard back about (it refunds those after 3 days). Fire and forget.
    if (owned) acknowledgeOwned().catch(() => {});
    renderApp();
  } catch {
    /* billing is optional; the app works without it */
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  boot();
}
