// Pure ES module for localStorage persistence ('chanda.v1'), schema migration,
// 3-collection free tier limit, undo history, and JSON backup/restore (no DOM).

import { avatarColor, DEFAULT_CURRENCY, normalizeCurrency } from './format.js';
import { DEFAULT_LANG, normalizeLang } from './i18n.js';
import { DEFAULT_COUNTRY_CODE, normalizeCountryCode } from './phone.js';
import { getPersonSharePaise, getPersonDisplayPaise, getPersonPaidPaise } from './tally.js';
import { normalizeExpense, normalizeExpensesList } from './kharcha.js';

export const STORAGE_KEY = 'chanda.v1';
export const CURRENT_SCHEMA_VERSION = 3;
export const FREE_COLLECTION_LIMIT = 2;
export const FREE_COUNTS_ARCHIVED = true; // Soul's decision 2026-12-06: archived collections use a free slot
export const MAX_NOTE_LENGTH = 60;
export const MAX_PAYMENT_DETAILS_LENGTH = 140;

export function normalizeNote(note) {
  return String(note ?? '').trim().slice(0, MAX_NOTE_LENGTH);
}

export function normalizePaymentDetails(raw) {
  return String(raw ?? '').trim().slice(0, MAX_PAYMENT_DETAILS_LENGTH);
}

let lastUndoSnapshot = null;

export function createInitialState() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    collections: [],
    people: [],
    payments: [],
    settings: {
      lang: DEFAULT_LANG,
      hasPickedLang: false,
      vpa: '',
      payeeName: '',
      paymentDetails: '',
      isPro: false,
      customNudgeTemplate: '',
      theme: 'system',
      defaultCountryCode: DEFAULT_COUNTRY_CODE,
      countryCodeConfirmed: false
    }
  };
}

export const THEMES = ['light', 'dark', 'system'];
export function normalizeTheme(t) {
  return THEMES.includes(t) ? t : 'system';
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Migrate any older or partial state structure to schemaVersion: 1.
 * Identity on valid v1 objects, fills missing arrays/settings safely.
 */
export function migrate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid state data: must be an object');
  }
  const base = createInitialState();
  const settingsIn = data.settings && typeof data.settings === 'object' ? data.settings : {};

  const collections = Array.isArray(data.collections)
    ? data.collections.map((c) => normalizeCollection(c))
    : [];

  // Reconstruct normalized people & payments mirrors if not present or out of sync
  const { people, payments } = syncMirrorsFromCollections(
    collections,
    Array.isArray(data.people) ? data.people : [],
    Array.isArray(data.payments) ? data.payments : []
  );

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    collections,
    people,
    payments,
    settings: {
      ...base.settings,
      ...settingsIn,
      lang: normalizeLang(settingsIn.lang || base.settings.lang),
      hasPickedLang: Boolean(settingsIn.hasPickedLang),
      vpa: typeof settingsIn.vpa === 'string' ? settingsIn.vpa.trim() : '',
      payeeName: typeof settingsIn.payeeName === 'string' ? settingsIn.payeeName.trim() : '',
      paymentDetails: normalizePaymentDetails(settingsIn.paymentDetails),
      isPro: Boolean(settingsIn.isPro),
      customNudgeTemplate:
        typeof settingsIn.customNudgeTemplate === 'string' ? settingsIn.customNudgeTemplate : '',
      theme: normalizeTheme(settingsIn.theme),
      defaultCountryCode: normalizeCountryCode(settingsIn.defaultCountryCode),
      countryCodeConfirmed: Boolean(settingsIn.countryCodeConfirmed)
    }
  };
}

function normalizeCollection(c) {
  if (!c || typeof c !== 'object') {
    throw new Error('Invalid collection entry');
  }
  const people = Array.isArray(c.people)
    ? c.people.map((p) => {
        const status = p.status === 'paid' ? 'paid' : p.status === 'partial' ? 'partial' : 'pending';
        const personObj = {
          id: String(p.id || ''),
          name: String(p.name || '').trim(),
          phone: String(p.phone || ''),
          rawPhone: String(p.rawPhone ?? p.phone ?? ''),
          avatarColor: p.avatarColor || avatarColor(p.name || ''),
          status
        };
        if (status === 'paid' || status === 'partial') {
          personObj.method = p.method || 'cash';
          personObj.paidAt = p.paidAt || null;
        }
        if (typeof p.amountPaise === 'number' && Number.isFinite(p.amountPaise)) {
          personObj.amountPaise = Math.round(p.amountPaise);
        }
        if (p.customAmount) {
          personObj.customAmount = true;
        }
        if ((status === 'paid' || status === 'partial') && typeof p.paidPaise === 'number' && Number.isFinite(p.paidPaise) && p.paidPaise >= 0) {
          personObj.paidPaise = Math.round(p.paidPaise);
        }
        const note = normalizeNote(p.note);
        if (note) {
          personObj.note = note;
        }
        return personObj;
      })
    : [];

  const amountMode = c.amountMode === 'total' ? 'total' : 'perPerson';
  const amountPerPersonPaise =
    typeof c.amountPerPersonPaise === 'number'
      ? Math.round(c.amountPerPersonPaise)
      : typeof c.amountPerPerson === 'number'
        ? Math.round(c.amountPerPerson)
        : 0;
  const totalTargetPaise =
    typeof c.totalTargetPaise === 'number'
      ? Math.round(c.totalTargetPaise)
      : amountPerPersonPaise * people.length;

  // Collections saved before the paid lock existed: in total mode, people already marked paid have no stored
  // amount, so adding a person later would re-split the target and shrink what they "paid". Lock each of them
  // at the share they had when they paid. All shares are worked out first, from the list as it was saved.
  if (amountMode === 'total' && totalTargetPaise > 0) {
    const asSaved = { amountMode, totalTargetPaise, people: people.map((p) => ({ ...p })) };
    const shares = asSaved.people.map((p, idx) => getPersonSharePaise(asSaved, p, idx));
    people.forEach((p, idx) => {
      if ((p.status === 'paid' || p.status === 'partial') && typeof p.amountPaise !== 'number') p.amountPaise = shares[idx];
    });
  }

  return {
    id: String(c.id || ''),
    type: String(c.type || 'gift'),
    title: String(c.title || '').trim(),
    currency: normalizeCurrency(c.currency),
    paymentDetails: normalizePaymentDetails(c.paymentDetails),
    amountMode,
    amountPerPersonPaise,
    totalTargetPaise,
    deadline: c.deadline ? String(c.deadline) : '',
    status: c.status === 'archived' ? 'archived' : 'active',
    createdAt: c.createdAt || new Date().toISOString(),
    people,
    expenses: normalizeExpensesList(c.expenses),
    // A sample the organiser had renamed or extended before D17 (see keepChangedSamples): kept as it is.
    ...(c.sampleKept === true && String(c.id || '').startsWith('col_sample_') ? { sampleKept: true } : {})
  };
}

function syncMirrorsFromCollections(collections, existingPeople = [], existingPayments = []) {
  const people = [];
  const paymentsByPersonId = new Map();
  for (const pay of existingPayments) {
    if (pay && pay.personId) {
      paymentsByPersonId.set(`${pay.collectionId}:${pay.personId}`, pay);
    }
  }
  const payments = [];

  for (const col of collections) {
    col.people.forEach((p, idx) => {
      const hasRecorded = p.status === 'paid' || p.status === 'partial';
      const mirrorPerson = {
        id: p.id,
        collectionId: col.id,
        name: p.name,
        phone: p.phone,
        rawPhone: p.rawPhone,
        avatarColor: p.avatarColor,
        status: p.status,
        amountPaise: p.amountPaise ?? col.amountPerPersonPaise
      };
      if (hasRecorded) {
        mirrorPerson.method = p.method || 'cash';
        mirrorPerson.paidAt = p.paidAt || null;
      }
      people.push(mirrorPerson);
      if (hasRecorded) {
        const key = `${col.id}:${p.id}`;
        const prev = paymentsByPersonId.get(key);
        payments.push({
          id: prev?.id || `pay_${col.id}_${p.id}`,
          collectionId: col.id,
          personId: p.id,
          amountPaise: getPersonPaidPaise(col, p, idx),
          method: p.method || 'cash',
          paidAt: p.paidAt || prev?.paidAt || null
        });
      }
    });
  }
  return { people, payments };
}

export function loadState(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return createInitialState();
  }
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) {
    return createInitialState();
  }
  try {
    const parsed = JSON.parse(raw);
    return migrate(parsed);
  } catch {
    return createInitialState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  const migrated = migrate(state);
  if (storage && typeof storage.setItem === 'function') {
    storage.setItem(STORAGE_KEY, JSON.stringify(migrated));
  }
  return migrated;
}

export function updateSettings(state, partialSettings, storage = globalThis.localStorage) {
  const next = migrate({
    ...state,
    settings: {
      ...state.settings,
      ...partialSettings
    }
  });
  return saveState(next, storage);
}

/** Sample collections (ids starting col_sample_) are a demo: they never use up a free slot. */
export function isSampleCollection(c) {
  return String((c && c.id) || '').startsWith('col_sample_');
}

/** Renaming this sample or adding a person to it first turns it into a real collection (D17, review B1).
 *  Samples that were already renamed or extended before that rule (sampleKept) stay as they are. */
export function needsSampleClaim(c) {
  return isSampleCollection(c) && c.sampleKept !== true;
}

const SEEDED_NAMES = new Set(['Priya Sharma', 'Amit Kumar', 'Sunita Rao', 'Vikram Singh', 'Neha Gupta']);
function isSeededPerson(p) {
  const name = String(p.name || '').trim();
  const phone = String(p.phone || '').replace(/\D/g, '').slice(-10);
  return (SEEDED_NAMES.has(name) || /^(Member|Resident|Friend) \d{1,2}$/.test(name)) && (!phone || /^(98765432\d\d|98111122\d\d|98222233\d\d)$/.test(phone));
}

/** Was this sample renamed (title is none of the seeded titles, in any language) or given extra or other people (the
 *  add-people screen gives ids that start p_<collection id>_)? */
export function sampleWasChanged(c, presetTitles = []) {
  if (!isSampleCollection(c)) return false;
  const people = Array.isArray(c.people) ? c.people : [];
  if (people.some((p) => String((p && p.id) || '').startsWith(`p_${c.id}_`))) return true;
  // The demo people were changed into real ones (the seeded names and phone numbers are fixed, see app.js).
  if (people.some((p) => p && !isSeededPerson(p))) return true;
  return !presetTitles.includes(String(c.title || '').trim());
}

/** Mark the samples that were renamed or extended before this rule as kept, so they stay usable as they are.
 *  Without the seeded titles (translations missing) nothing is marked. Saves only when something changed. */
export function keepChangedSamples(state, presetTitles = [], storage = globalThis.localStorage) {
  const titles = (Array.isArray(presetTitles) ? presetTitles : []).map((x) => String(x || '').trim()).filter(Boolean);
  if (!titles.length || !Array.isArray(state?.collections)) return state;
  let changed = false;
  const collections = state.collections.map((c) => {
    if (needsSampleClaim(c) && sampleWasChanged(c, titles)) {
      changed = true;
      return { ...c, sampleKept: true };
    }
    return c;
  });
  return changed ? saveState({ ...state, collections }, storage) : state;
}

/** Turn a sample into a real collection that counts against the free limit: it gets a real id, everything in it
 *  stays. Throws PRO_LIMIT_REACHED (and changes nothing) when there is no free place. Returns { state, id }. */
export function claimSample(state, collectionId, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  if (!needsSampleClaim(col)) return { state: current, id: collectionId };
  if (!canCreateCollection(current)) {
    const err = new Error(`Free tier limit of ${FREE_COLLECTION_LIMIT} active collections reached`);
    err.code = 'PRO_LIMIT_REACHED';
    throw err;
  }
  const id = `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const next = migrate({
    ...current,
    collections: current.collections.map((c) => (c.id === collectionId ? { ...c, id } : c))
  });
  return { state: saveState(next, storage), id };
}

export function getCountedCollectionsCount(state, countArchived = FREE_COUNTS_ARCHIVED) {
  return (state.collections || []).filter((c) => {
    if (isSampleCollection(c)) return false;
    return countArchived ? true : c.status !== 'archived';
  }).length;
}

export function getActiveCollectionsCount(state) {
  return (state.collections || []).filter((c) => c.status !== 'archived' && !isSampleCollection(c)).length;
}

export function canCreateCollection(state, countArchived = FREE_COUNTS_ARCHIVED) {
  if (state?.settings?.isPro) return true;
  return getCountedCollectionsCount(state, countArchived) < FREE_COLLECTION_LIMIT;
}

export function addCollection(state, collectionInput, storage = globalThis.localStorage, options = {}) {
  const countArchived = options?.countArchived ?? FREE_COUNTS_ARCHIVED;
  if (!isSampleCollection(collectionInput) && !canCreateCollection(state, countArchived)) {
    const err = new Error(`Free tier limit of ${FREE_COLLECTION_LIMIT} active collections reached`);
    err.code = 'PRO_LIMIT_REACHED';
    throw err;
  }
  const id = collectionInput.id || `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = collectionInput.createdAt || new Date().toISOString();
  const people = (collectionInput.people || []).map((p, idx) => {
    const status = p.status === 'paid' ? 'paid' : p.status === 'partial' ? 'partial' : 'pending';
    const hasRecorded = status === 'paid' || status === 'partial';
    const note = normalizeNote(p.note);
    return {
      id: p.id || `p_${id}_${idx + 1}`,
      name: String(p.name || '').trim(),
      phone: String(p.phone || ''),
      rawPhone: String(p.rawPhone ?? p.phone ?? ''),
      avatarColor: p.avatarColor || avatarColor(p.name || ''),
      status,
      method: hasRecorded ? p.method || 'cash' : undefined,
      paidAt: hasRecorded ? p.paidAt || createdAt : undefined,
      paidPaise: hasRecorded && typeof p.paidPaise === 'number' ? Math.round(p.paidPaise) : undefined,
      amountPaise: typeof p.amountPaise === 'number' ? Math.round(p.amountPaise) : undefined,
      customAmount: p.customAmount ? true : undefined,
      note: note || undefined
    };
  });

  const newCol = normalizeCollection({
    ...collectionInput,
    id,
    createdAt,
    people
  });

  const next = migrate({
    ...state,
    collections: [newCol, ...(state.collections || [])]
  });
  return saveState(next, storage);
}

/**
 * Append people to an existing collection (name/phone/rawPhone). Ids are generated; status pending.
 */
export function addPeopleToCollection(state, collectionId, peopleInput, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new Error(`Collection not found: ${collectionId}`);
  }
  const base = Date.now();
  const added = (peopleInput || [])
    .filter((p) => p && String(p.name || '').trim())
    .map((p, idx) => {
      const entry = {
        id: p.id || `p_${collectionId}_${base}_${idx + 1}`,
        name: String(p.name).trim(),
        phone: String(p.phone || ''),
        rawPhone: String(p.rawPhone ?? p.phone ?? ''),
        avatarColor: p.avatarColor || avatarColor(p.name),
        status: 'pending'
      };
      if (typeof p.amountPaise === 'number' && Number.isFinite(p.amountPaise) && p.amountPaise > 0) {
        entry.amountPaise = Math.round(p.amountPaise);
        entry.customAmount = true;
      }
      const note = normalizeNote(p.note);
      if (note) {
        entry.note = note;
      }
      return entry;
    });
  if (!added.length) return current;
  const next = migrate({
    ...current,
    collections: current.collections.map((c) => (c.id === collectionId ? { ...c, people: [...c.people, ...added] } : c))
  });
  return saveState(next, storage);
}

/**
 * Copy all member names & phones from an existing collection into fresh pending entries
 * for starting the next recurring collection (Pro: Reuse Group).
 */
export function duplicateGroupForNewCollection(sourceCollection) {
  const people = Array.isArray(sourceCollection?.people) ? sourceCollection.people : [];
  const base = Date.now();
  return people
    .filter((p) => p && String(p.name || '').trim())
    .map((p, idx) => {
      const entry = {
        id: `dp_${base}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
        name: String(p.name).trim(),
        phone: String(p.phone || ''),
        rawPhone: String(p.rawPhone ?? p.phone ?? ''),
        avatarColor: p.avatarColor || avatarColor(p.name),
        status: 'pending'
      };
      const note = normalizeNote(p.note);
      if (note) entry.note = note;
      return entry;
    });
}

/**
 * Set or clear a custom amount in paise for a specific person in a collection.
 */
export function setPersonCustomAmount(state, collectionId, personId, amountPaise, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  const next = migrate({
    ...current,
    collections: current.collections.map((c) => {
      if (c.id !== collectionId) return c;
      return {
        ...c,
        people: c.people.map((p) => {
          if (p.id !== personId) return p;
          if (typeof amountPaise === 'number' && Number.isFinite(amountPaise) && amountPaise > 0) {
            return { ...p, amountPaise: Math.round(amountPaise), customAmount: true };
          }
          const copy = { ...p };
          delete copy.amountPaise;
          delete copy.customAmount;
          return copy;
        })
      };
    })
  });
  return saveState(next, storage);
}

/** The Pro purchase state kept by lib/billing.js (confirmed purchase marks, the "no purchase" day count).
 *  It is a purchase, not the organiser's data, so "Delete all data" keeps it. */
export const PURCHASE_STATE_KEYS = ['chanda.ackDone', 'chanda.proMissing'];

/** Remove every chanda.* key from a storage, except the ones in `keep`. Never throws. */
export function removeChandaKeys(storage, keep = []) {
  if (!storage || typeof storage.removeItem !== 'function') return;
  const found = [];
  try {
    for (let i = 0; i < Number(storage.length || 0); i += 1) {
      const k = storage.key(i);
      if (typeof k === 'string' && k.startsWith('chanda.')) found.push(k);
    }
  } catch {
    /* a storage without a key list: only the known keys below */
  }
  for (const k of new Set([...found, STORAGE_KEY])) {
    if (keep.includes(k)) continue;
    try {
      storage.removeItem(k);
    } catch {
      /* blocked: nothing more to do */
    }
  }
}

/**
 * Erase everything on this phone. Keeps only language + theme so the app does not restart in the wrong language,
 * and the Pro purchase (isPro and PURCHASE_STATE_KEYS), which is a purchase, not data.
 */
export function wipeAllData(state, storage = globalThis.localStorage) {
  const fresh = createInitialState();
  fresh.settings.lang = normalizeLang(state?.settings?.lang || fresh.settings.lang);
  fresh.settings.hasPickedLang = Boolean(state?.settings?.hasPickedLang);
  fresh.settings.theme = normalizeTheme(state?.settings?.theme);
  fresh.settings.isPro = state?.settings?.isPro === true;
  lastUndoSnapshot = null;
  removeChandaKeys(storage, PURCHASE_STATE_KEYS);
  return saveState(fresh, storage);
}

export function collectionHasPayments(col) {
  return Boolean(col && Array.isArray(col.people) && col.people.some((p) => p && (p.status === 'paid' || p.status === 'partial')));
}

export function collectionHasExpenses(col) {
  return Boolean(col && Array.isArray(col.expenses) && col.expenses.length > 0);
}

export function collectionHasActivity(col) {
  return collectionHasPayments(col) || collectionHasExpenses(col);
}

export function addExpense(state, { collectionId, id, title, amountPaise, date, note }, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  const exp = normalizeExpense(
    {
      id: id || `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      amountPaise,
      date,
      note,
      createdAt: new Date().toISOString()
    },
    col.expenses.length
  );
  const nextCollections = current.collections.map((c) =>
    c.id === collectionId ? { ...c, expenses: [...(c.expenses || []), exp] } : c
  );
  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function editExpense(state, { collectionId, expenseId, title, amountPaise, date, note }, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  const existing = (col.expenses || []).find((e) => e.id === expenseId);
  if (!existing) throw new Error(`Expense not found: ${expenseId}`);
  const updated = normalizeExpense({
    ...existing,
    id: existing.id,
    title: title !== undefined ? title : existing.title,
    amountPaise: amountPaise !== undefined ? amountPaise : existing.amountPaise,
    date: date !== undefined ? date : existing.date,
    note: note !== undefined ? note : existing.note
  });
  const nextCollections = current.collections.map((c) =>
    c.id === collectionId ? { ...c, expenses: (c.expenses || []).map((e) => (e.id === expenseId ? updated : e)) } : c
  );
  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function removeExpense(state, collectionId, expenseId, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  if (!(col.expenses || []).some((e) => e.id === expenseId)) {
    throw new Error(`Expense not found: ${expenseId}`);
  }
  const nextCollections = current.collections.map((c) =>
    c.id === collectionId ? { ...c, expenses: (c.expenses || []).filter((e) => e.id !== expenseId) } : c
  );
  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function editPerson(
  state,
  { collectionId, personId, name, phone, rawPhone, amountPaise, note },
  storage = globalThis.localStorage
) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  const cleanName = String(name ?? '').trim();
  if (!cleanName) throw new Error('Person name is required');
  let found = false;

  const nextCollections = current.collections.map((c) => {
    if (c.id !== collectionId) return c;
    return {
      ...c,
      people: c.people.map((p, idx) => {
        if (p.id !== personId) return p;
        found = true;
        const oldHasPayment = p.status === 'paid' || p.status === 'partial';
        const oldPaidPaise = oldHasPayment ? getPersonPaidPaise(c, p, idx) : 0;
        const updated = {
          ...p,
          name: cleanName,
          avatarColor: avatarColor(cleanName)
        };
        if (phone !== undefined) updated.phone = String(phone);
        if (rawPhone !== undefined) updated.rawPhone = String(rawPhone);
        if (note !== undefined) {
          const cleanNote = normalizeNote(note);
          if (cleanNote) updated.note = cleanNote;
          else delete updated.note;
        }
        if (amountPaise !== undefined) {
          if (typeof amountPaise === 'number' && Number.isFinite(amountPaise) && amountPaise > 0) {
            updated.amountPaise = Math.round(amountPaise);
            updated.customAmount = true;
          } else {
            delete updated.amountPaise;
            delete updated.customAmount;
          }
          // Preserve money received before changing due, then recompute status from paid vs new due.
          if (oldHasPayment) {
            const colWithUpdated = {
              ...c,
              people: c.people.map((item, i) => (i === idx ? updated : item))
            };
            const newDue = getPersonSharePaise(colWithUpdated, updated, idx);
            if (oldPaidPaise < newDue) {
              updated.status = 'partial';
              updated.paidPaise = oldPaidPaise;
            } else {
              updated.status = 'paid';
              if (oldPaidPaise === newDue) {
                delete updated.paidPaise;
              } else {
                updated.paidPaise = oldPaidPaise;
              }
            }
          }
        }
        return updated;
      })
    };
  });

  if (!found) throw new Error(`Person not found: ${personId}`);
  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function removePerson(state, collectionId, personId, storage = globalThis.localStorage) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);
  const exists = col.people.some((p) => p.id === personId);
  if (!exists) throw new Error(`Person not found: ${personId}`);
  const nextCollections = current.collections.map((c) =>
    c.id === collectionId ? { ...c, people: c.people.filter((p) => p.id !== personId) } : c
  );
  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function editCollection(
  state,
  { collectionId, title, type, deadline, currency, paymentDetails, amountMode, amountPerPersonPaise, totalTargetPaise },
  storage = globalThis.localStorage
) {
  const current = migrate(state);
  const col = current.collections.find((c) => c.id === collectionId);
  if (!col) throw new Error(`Collection not found: ${collectionId}`);

  const hasPay = collectionHasPayments(col);
  const hasActivity = collectionHasActivity(col);
  const wantsCurrencyChange =
    currency !== undefined && normalizeCurrency(currency) !== normalizeCurrency(col.currency);
  if (hasActivity && wantsCurrencyChange) {
    const err = new Error('Cannot change currency after payments or expenses are recorded');
    err.code = 'CURRENCY_LOCKED';
    throw err;
  }

  const wantsModeChange = amountMode !== undefined && amountMode !== col.amountMode;
  const wantsPerChange =
    typeof amountPerPersonPaise === 'number' && Math.round(amountPerPersonPaise) !== col.amountPerPersonPaise;
  const wantsTotalChange =
    typeof totalTargetPaise === 'number' && Math.round(totalTargetPaise) !== col.totalTargetPaise;

  if (hasPay && (wantsModeChange || wantsPerChange || wantsTotalChange)) {
    const err = new Error('Cannot change collection amounts after payments are recorded');
    err.code = 'HAS_PAYMENTS';
    throw err;
  }

  const nextCollections = current.collections.map((c) => {
    if (c.id !== collectionId) return c;
    const nextMode = amountMode !== undefined ? (amountMode === 'total' ? 'total' : 'perPerson') : c.amountMode;
    const nextCurrency = currency !== undefined && !hasActivity ? normalizeCurrency(currency) : normalizeCurrency(c.currency);
    const count = c.people.length;
    let nextPer = c.amountPerPersonPaise;
    let nextTotal = c.totalTargetPaise;
    if (!hasPay && (amountMode !== undefined || amountPerPersonPaise !== undefined || totalTargetPaise !== undefined)) {
      if (nextMode === 'total') {
        nextTotal =
          typeof totalTargetPaise === 'number' && totalTargetPaise > 0
            ? Math.round(totalTargetPaise)
            : c.totalTargetPaise || c.amountPerPersonPaise * Math.max(1, count);
        nextPer = count > 0 ? Math.floor(nextTotal / count) : nextTotal;
      } else {
        nextPer =
          typeof amountPerPersonPaise === 'number' && amountPerPersonPaise > 0
            ? Math.round(amountPerPersonPaise)
            : c.amountPerPersonPaise;
        nextTotal = nextPer * count;
      }
    }
    return {
      ...c,
      title: title !== undefined ? String(title).trim() || c.title : c.title,
      type: type !== undefined ? String(type) || c.type : c.type,
      deadline: deadline !== undefined ? String(deadline).trim() : c.deadline,
      currency: nextCurrency,
      paymentDetails:
        paymentDetails !== undefined
          ? normalizePaymentDetails(paymentDetails)
          : normalizePaymentDetails(c.paymentDetails),
      amountMode: nextMode,
      amountPerPersonPaise: nextPer,
      totalTargetPaise: nextTotal
    };
  });

  return saveState(migrate({ ...current, collections: nextCollections }), storage);
}

export function deleteCollection(state, collectionId, storage = globalThis.localStorage) {
  const next = migrate({
    ...state,
    collections: (state.collections || []).filter((c) => c.id !== collectionId)
  });
  return saveState(next, storage);
}

/**
 * Archive or unarchive a collection (`status: 'archived' | 'active'`).
 */
export function setCollectionStatus(state, collectionId, status, storage = globalThis.localStorage, options = {}) {
  const countArchived = options?.countArchived ?? FREE_COUNTS_ARCHIVED;
  const normStatus = status === 'archived' ? 'archived' : 'active';
  const current = migrate(state);
  const exists = current.collections.some((c) => c.id === collectionId);
  if (!exists) {
    throw new Error(`Collection not found: ${collectionId}`);
  }
  const target = current.collections.find((c) => c.id === collectionId);
  // Bringing a collection back uses a free slot when archived collections are excluded from the count.
  // When countArchived is true, the archived collection is already counted in the free quota.
  if (!countArchived && normStatus === 'active' && target.status === 'archived' && !isSampleCollection(target) && !canCreateCollection(current, false)) {
    const err = new Error(`Free tier limit of ${FREE_COLLECTION_LIMIT} active collections reached`);
    err.code = 'PRO_LIMIT_REACHED';
    throw err;
  }
  const next = migrate({
    ...current,
    collections: current.collections.map((c) => (c.id === collectionId ? { ...c, status: normStatus } : c))
  });
  return saveState(next, storage);
}

/** One quoted CSV cell. Text a spreadsheet would run as a formula (= + - @, tab or CR first) gets a leading '. */
function csvCell(v) {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function formatCsvAmount(paise) {
  const major = Math.round(Number(paise) || 0) / 100;
  return Number.isInteger(major) ? String(major) : major.toFixed(2);
}

/**
 * Build a UTF-8 BOM CSV string for one or more collections, including Currency, Due and Paid.
 * Prepends `\uFEFF` so Hindi/Devanagari names open cleanly in Excel.
 */
export function exportCollectionsCsv(collections = []) {
  const rows = ['Collection,Person,Phone,Currency,Due,Paid,Status,Method,PaidAt,Note'];
  for (const col of collections) {
    const currency = normalizeCurrency(col?.currency || DEFAULT_CURRENCY);
    const people = Array.isArray(col?.people) ? col.people : [];
    people.forEach((p, idx) => {
      const dueStr = formatCsvAmount(getPersonSharePaise(col, p, idx));
      const paidStr = formatCsvAmount(getPersonPaidPaise(col, p, idx));
      rows.push(
        [col.title || '', p.name || '', p.phone || '', currency, dueStr, paidStr, p.status || 'pending', p.method || '', p.paidAt || '', p.note || '']
          .map(csvCell)
          .join(',')
      );
    });
  }
  return `\uFEFF${rows.join('\n')}`;
}

/**
 * Mark a person as paid or pending, recording an exact snapshot for undo.
 * In `total` mode, marking paid locks the person's `amountPaise` so adding more people
 * later never silently changes already-paid amounts.
 */
export function setPersonPaymentStatus(
  state,
  { collectionId, personId, status, method = 'cash', paidAt = new Date().toISOString(), amountPaise },
  storage = globalThis.localStorage
) {
  const currentMigrated = migrate(state);
  const col = currentMigrated.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new Error(`Collection not found: ${collectionId}`);
  }
  const personIndex = col.people.findIndex((p) => p.id === personId);
  if (personIndex === -1) {
    throw new Error(`Person not found: ${personId}`);
  }
  const person = col.people[personIndex];

  // Record exact deep snapshot before mutation so undo restores exact previous state & timestamps
  lastUndoSnapshot = {
    previousState: deepClone(currentMigrated),
    meta: {
      collectionId,
      personId,
      personName: person.name,
      newStatus: status,
      method: status === 'paid' ? method : undefined,
      paidAt: status === 'paid' ? paidAt : undefined
    }
  };

  const nextCollections = currentMigrated.collections.map((c) => {
    if (c.id !== collectionId) return c;
    return {
      ...c,
      people: c.people.map((p, idx) => {
        if (p.id !== personId) return p;
        const hasAmount = typeof amountPaise === 'number' && Number.isFinite(amountPaise);
        const roundedInputPaise = hasAmount ? Math.round(amountPaise) : null;
        if ((status === 'paid' || status === 'partial') && !(hasAmount && roundedInputPaise <= 0)) {
          const sharePaise = getPersonSharePaise(c, p, idx);
          const roundedPaid = hasAmount ? roundedInputPaise : sharePaise;
          const isPartial = hasAmount && roundedPaid > 0 && roundedPaid < sharePaise;
          const updated = {
            ...p,
            status: isPartial ? 'partial' : 'paid',
            method: method || 'cash',
            paidAt
          };
          // Lock the due share first (total mode), so later changes to the list never move it.
          if (c.amountMode === 'total' && typeof p.amountPaise !== 'number') {
            updated.amountPaise = sharePaise;
          }
          // A different amount received is recorded as what was paid. It never changes what this person, or
          // anyone else, was due.
          delete updated.paidPaise;
          if (isPartial || (hasAmount && roundedPaid !== sharePaise)) {
            updated.paidPaise = roundedPaid;
          }
          return updated;
        } else {
          const copy = { ...p, status: 'pending' };
          delete copy.method;
          delete copy.paidAt;
          delete copy.paidPaise;
          if (!copy.customAmount && c.amountMode === 'total') {
            delete copy.amountPaise;
          }
          return copy;
        }
      })
    };
  });

  const next = migrate({
    ...currentMigrated,
    collections: nextCollections
  });
  return saveState(next, storage);
}

export function getUndoMeta() {
  return lastUndoSnapshot ? deepClone(lastUndoSnapshot.meta) : null;
}

export function clearUndo() {
  lastUndoSnapshot = null;
}

/**
 * Restore the exact previous state (including original timestamps and payment records) from before the last payment toggle.
 */
export function undoLastAction(storage = globalThis.localStorage) {
  if (!lastUndoSnapshot || !lastUndoSnapshot.previousState) {
    return null;
  }
  const restored = deepClone(lastUndoSnapshot.previousState);
  lastUndoSnapshot = null;
  if (storage && typeof storage.setItem === 'function') {
    storage.setItem(STORAGE_KEY, JSON.stringify(restored));
  }
  return restored;
}

export function exportBackupJson(state) {
  const clean = migrate(state);
  return JSON.stringify(clean, null, 2);
}

/**
 * Restore a backup file. The backup's own "isPro" is never trusted (a backup is a plain text file anyone can
 * edit or pass around): Pro stays whatever this phone already had (`options.isPro`), and inside the Play app
 * the purchase is restored from Google on the next start.
 */
export function importBackupJson(jsonString, storage = globalThis.localStorage, options = {}) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) {
    throw new Error('Backup content must be a non-empty JSON string');
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Invalid JSON in backup file');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup root must be a JSON object');
  }
  if (typeof parsed.schemaVersion !== 'number' || !Array.isArray(parsed.collections)) {
    throw new Error('Backup missing required Chanda fields (schemaVersion, collections)');
  }
  const migrated = migrate(parsed);
  migrated.settings = { ...migrated.settings, isPro: Boolean(options?.isPro) };
  return saveState(migrated, storage);
}
