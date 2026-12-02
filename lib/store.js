// Pure ES module for localStorage persistence ('chanda.v1'), schema migration,
// 3-collection free tier limit, undo history, and JSON backup/restore (no DOM).

import { avatarColor } from './format.js';
import { DEFAULT_LANG, normalizeLang } from './i18n.js';
import { getPersonSharePaise, getPersonDisplayPaise } from './tally.js';

export const STORAGE_KEY = 'chanda.v1';
export const CURRENT_SCHEMA_VERSION = 1;
export const FREE_COLLECTION_LIMIT = 2;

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
      isPro: false,
      customNudgeTemplate: '',
      theme: 'system'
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
      isPro: Boolean(settingsIn.isPro),
      customNudgeTemplate:
        typeof settingsIn.customNudgeTemplate === 'string' ? settingsIn.customNudgeTemplate : '',
      theme: normalizeTheme(settingsIn.theme)
    }
  };
}

function normalizeCollection(c) {
  if (!c || typeof c !== 'object') {
    throw new Error('Invalid collection entry');
  }
  const people = Array.isArray(c.people)
    ? c.people.map((p) => {
        const personObj = {
          id: String(p.id || ''),
          name: String(p.name || '').trim(),
          phone: String(p.phone || ''),
          rawPhone: String(p.rawPhone ?? p.phone ?? ''),
          avatarColor: p.avatarColor || avatarColor(p.name || ''),
          status: p.status === 'paid' ? 'paid' : 'pending'
        };
        if (personObj.status === 'paid') {
          personObj.method = p.method || 'cash';
          personObj.paidAt = p.paidAt || null;
        }
        if (typeof p.amountPaise === 'number' && Number.isFinite(p.amountPaise)) {
          personObj.amountPaise = Math.round(p.amountPaise);
        }
        if (p.customAmount) {
          personObj.customAmount = true;
        }
        if (personObj.status === 'paid' && typeof p.paidPaise === 'number' && Number.isFinite(p.paidPaise) && p.paidPaise >= 0) {
          personObj.paidPaise = Math.round(p.paidPaise);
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
      if (p.status === 'paid' && typeof p.amountPaise !== 'number') p.amountPaise = shares[idx];
    });
  }

  return {
    id: String(c.id || ''),
    type: String(c.type || 'gift'),
    title: String(c.title || '').trim(),
    amountMode,
    amountPerPersonPaise,
    totalTargetPaise,
    deadline: c.deadline ? String(c.deadline) : '',
    status: c.status === 'archived' ? 'archived' : 'active',
    createdAt: c.createdAt || new Date().toISOString(),
    people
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
    for (const p of col.people) {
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
      if (p.status === 'paid') {
        mirrorPerson.method = p.method || 'cash';
        mirrorPerson.paidAt = p.paidAt || null;
      }
      people.push(mirrorPerson);
      if (p.status === 'paid') {
        const key = `${col.id}:${p.id}`;
        const prev = paymentsByPersonId.get(key);
        payments.push({
          id: prev?.id || `pay_${col.id}_${p.id}`,
          collectionId: col.id,
          personId: p.id,
          amountPaise: p.amountPaise ?? col.amountPerPersonPaise,
          method: p.method || 'cash',
          paidAt: p.paidAt || prev?.paidAt || null
        });
      }
    }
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

export function getActiveCollectionsCount(state) {
  return (state.collections || []).filter((c) => c.status !== 'archived' && !isSampleCollection(c)).length;
}

export function canCreateCollection(state) {
  if (state?.settings?.isPro) return true;
  return getActiveCollectionsCount(state) < FREE_COLLECTION_LIMIT;
}

export function addCollection(state, collectionInput, storage = globalThis.localStorage) {
  if (!canCreateCollection(state)) {
    const err = new Error(`Free tier limit of ${FREE_COLLECTION_LIMIT} active collections reached`);
    err.code = 'PRO_LIMIT_REACHED';
    throw err;
  }
  const id = collectionInput.id || `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = collectionInput.createdAt || new Date().toISOString();
  const people = (collectionInput.people || []).map((p, idx) => ({
    id: p.id || `p_${id}_${idx + 1}`,
    name: String(p.name || '').trim(),
    phone: String(p.phone || ''),
    rawPhone: String(p.rawPhone ?? p.phone ?? ''),
    avatarColor: p.avatarColor || avatarColor(p.name || ''),
    status: p.status === 'paid' ? 'paid' : 'pending',
    method: p.status === 'paid' ? p.method || 'cash' : undefined,
    paidAt: p.status === 'paid' ? p.paidAt || createdAt : undefined,
    amountPaise: typeof p.amountPaise === 'number' ? Math.round(p.amountPaise) : undefined,
    customAmount: p.customAmount ? true : undefined
  }));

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
    .map((p, idx) => ({
      id: `dp_${base}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
      name: String(p.name).trim(),
      phone: String(p.phone || ''),
      rawPhone: String(p.rawPhone ?? p.phone ?? ''),
      avatarColor: p.avatarColor || avatarColor(p.name),
      status: 'pending'
    }));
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

/**
 * Erase everything on this phone. Keeps only language + theme so the app does not restart in the wrong language.
 */
export function wipeAllData(state, storage = globalThis.localStorage) {
  const fresh = createInitialState();
  fresh.settings.lang = normalizeLang(state?.settings?.lang || fresh.settings.lang);
  fresh.settings.hasPickedLang = Boolean(state?.settings?.hasPickedLang);
  fresh.settings.theme = normalizeTheme(state?.settings?.theme);
  lastUndoSnapshot = null;
  if (storage && typeof storage.removeItem === 'function') storage.removeItem(STORAGE_KEY);
  return saveState(fresh, storage);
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
export function setCollectionStatus(state, collectionId, status, storage = globalThis.localStorage) {
  const normStatus = status === 'archived' ? 'archived' : 'active';
  const current = migrate(state);
  const exists = current.collections.some((c) => c.id === collectionId);
  if (!exists) {
    throw new Error(`Collection not found: ${collectionId}`);
  }
  const target = current.collections.find((c) => c.id === collectionId);
  // Bringing a collection back uses a free slot, exactly like making a new one. Without this, archive, create,
  // unarchive would give unlimited active collections.
  if (normStatus === 'active' && target.status === 'archived' && !isSampleCollection(target) && !canCreateCollection(current)) {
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

/**
 * Build a UTF-8 BOM CSV string for one or more collections, including AmountINR.
 * Prepends `\uFEFF` so Hindi/Devanagari names open cleanly in Excel.
 */
export function exportCollectionsCsv(collections = []) {
  const rows = ['Collection,Person,Phone,AmountINR,Status,Method,PaidAt'];
  for (const col of collections) {
    const people = Array.isArray(col?.people) ? col.people : [];
    people.forEach((p, idx) => {
      const sharePaise = getPersonDisplayPaise(col, p, idx);
      const rupees = sharePaise / 100;
      const amountInr = Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
      rows.push(
        [col.title || '', p.name || '', p.phone || '', amountInr, p.status || 'pending', p.method || '', p.paidAt || '']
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
        if (status === 'paid') {
          const updated = {
            ...p,
            status: 'paid',
            method: method || 'cash',
            paidAt
          };
          // Lock the due share first (total mode), so later changes to the list never move it.
          if (c.amountMode === 'total' && typeof p.amountPaise !== 'number') {
            updated.amountPaise = getPersonSharePaise(c, p, idx);
          }
          // A different amount received is recorded as what was paid. It never changes what this person, or
          // anyone else, was due.
          delete updated.paidPaise;
          if (typeof amountPaise === 'number' && Number.isFinite(amountPaise) && amountPaise >= 0) {
            updated.paidPaise = Math.round(amountPaise);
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

export function importBackupJson(jsonString, storage = globalThis.localStorage) {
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
  return saveState(migrated, storage);
}
