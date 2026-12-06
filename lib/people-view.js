// Pure ES module for collection detail filtering, pending-first sorting, and search (no DOM).

export const SEARCH_THRESHOLD = 8;

/** True when the collection is large enough to show a search box. */
export function shouldShowSearch(people) {
  return Array.isArray(people) && people.length >= SEARCH_THRESHOLD;
}

/** Default detail tab: 'pending' if anyone still owes money, else 'all'. */
export function defaultPeopleTab(people) {
  if (!Array.isArray(people) || people.length === 0) return 'all';
  return people.some((p) => p && p.status !== 'paid') ? 'pending' : 'all';
}

/** Counts for Pending (pending + partial), Paid, and All tabs. */
export function countPeopleTabs(people) {
  const list = Array.isArray(people) ? people : [];
  let pending = 0;
  let paid = 0;
  for (const p of list) {
    if (!p) continue;
    if (p.status === 'paid') paid += 1;
    else pending += 1;
  }
  return { pending, paid, all: pending + paid };
}

/**
 * Filter and sort people for the detail screen, returning `{ person, index }` pairs
 * where `index` is the person's original index in `collection.people`.
 * Pending & partial rows appear before paid rows in `'all'` mode.
 */
export function filterAndSortPeople(people, { tab = 'all', query = '' } = {}) {
  const list = Array.isArray(people) ? people : [];
  const rawQuery = String(query || '').trim().toLowerCase();
  const digitQuery = rawQuery.replace(/\D/g, '');

  const entries = [];
  list.forEach((person, index) => {
    if (!person) return;
    const isPaid = person.status === 'paid';
    if (tab === 'pending' && isPaid) return;
    if (tab === 'paid' && !isPaid) return;

    if (rawQuery) {
      const nameMatch = String(person.name || '').toLowerCase().includes(rawQuery);
      const noteMatch = String(person.note || '').toLowerCase().includes(rawQuery);
      const phoneStr = `${person.phone || ''} ${person.rawPhone || ''}`;
      const phoneTextMatch = phoneStr.toLowerCase().includes(rawQuery);
      const phoneDigitMatch = digitQuery.length >= 2 && phoneStr.replace(/\D/g, '').includes(digitQuery);
      if (!nameMatch && !noteMatch && !phoneTextMatch && !phoneDigitMatch) return;
    }

    entries.push({ person, index });
  });

  if (tab === 'all') {
    entries.sort((a, b) => {
      const aPaid = a.person.status === 'paid' ? 1 : 0;
      const bPaid = b.person.status === 'paid' ? 1 : 0;
      if (aPaid !== bPaid) return aPaid - bPaid;
      return a.index - b.index;
    });
  }

  return entries;
}
