// Pure ES module for collection tally calculations, per-person vs total splits with remainder paise (no DOM)

/**
 * Split a total integer paise amount across `count` people so the sum of integer paise shares equals `totalPaise`.
 * Remainder paise (totalPaise % count) are distributed 1 paise each to the first `remainderPaise` people.
 * @param {number} totalPaise
 * @param {number} count
 * @returns {{ baseAmountPaise: number, remainderPaise: number, shares: number[] }}
 */
export function splitTotalAmount(totalPaise, count) {
  const total = Math.max(0, Math.round(Number(totalPaise) || 0));
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) {
    return { baseAmountPaise: 0, remainderPaise: 0, shares: [] };
  }
  const baseAmountPaise = Math.floor(total / n);
  const remainderPaise = total % n;
  const shares = Array.from({ length: n }, (_, idx) =>
    idx < remainderPaise ? baseAmountPaise + 1 : baseAmountPaise
  );
  return { baseAmountPaise, remainderPaise, shares };
}

/**
 * Return the amount in paise due for a specific person in a collection.
 * If `person.amountPaise` is set (locked paid share in total mode, or custom per-person amount),
 * that exact value is returned. In total mode, remaining target is split among unlocked people.
 * @param {object} collection
 * @param {object} person
 * @param {number} [index=0]
 * @returns {number}
 */
export function getPersonSharePaise(collection, person, index = 0) {
  if (person && typeof person.amountPaise === 'number' && Number.isFinite(person.amountPaise)) {
    return Math.round(person.amountPaise);
  }
  const people = Array.isArray(collection?.people) ? collection.people : [];
  const peopleCount = people.length;
  if (collection?.amountMode === 'total' && collection?.totalTargetPaise > 0 && peopleCount > 0) {
    let lockedSum = 0;
    const unlockedIndices = [];
    for (let i = 0; i < peopleCount; i += 1) {
      const p = people[i];
      if (p && typeof p.amountPaise === 'number' && Number.isFinite(p.amountPaise)) {
        lockedSum += Math.round(p.amountPaise);
      } else {
        unlockedIndices.push(i);
      }
    }
    const unlockedCount = unlockedIndices.length;
    if (unlockedCount === 0) return 0;
    const remainingTarget = Math.max(0, Math.round(collection.totalTargetPaise) - lockedSum);
    const { shares } = splitTotalAmount(remainingTarget, unlockedCount);
    const pos = unlockedIndices.indexOf(index);
    return shares[pos >= 0 ? pos : 0] ?? shares[shares.length - 1] ?? 0;
  }
  const perPerson =
    typeof collection?.amountPerPersonPaise === 'number'
      ? collection.amountPerPersonPaise
      : typeof collection?.amountPerPerson === 'number'
        ? collection.amountPerPerson
        : 0;
  return Math.round(perPerson);
}

/**
 * What a person actually paid, in paise. A paid person normally paid their share; when the organizer typed a
 * different amount received, that is kept in `paidPaise` and never changes anyone's due amount.
 * Partial payers have `paidPaise` (or 0). Pending people have paid 0.
 */
export function getPersonPaidPaise(collection, person, index = 0) {
  if (!person) return 0;
  if (person.status === 'partial') {
    return typeof person.paidPaise === 'number' && Number.isFinite(person.paidPaise) && person.paidPaise >= 0
      ? Math.round(person.paidPaise)
      : 0;
  }
  if (person.status !== 'paid') return 0;
  if (typeof person.paidPaise === 'number' && Number.isFinite(person.paidPaise) && person.paidPaise >= 0) {
    return Math.round(person.paidPaise);
  }
  return getPersonSharePaise(collection, person, index);
}

/** Remaining amount in paise still due from a person (0 when fully paid). */
export function getPersonRemainingPaise(collection, person, index = 0) {
  if (!person || person.status === 'paid') return 0;
  const share = getPersonSharePaise(collection, person, index);
  const paid = getPersonPaidPaise(collection, person, index);
  return Math.max(0, share - paid);
}

/** The amount to show beside a person: what they paid if paid or partial, else what is due. */
export function getPersonDisplayPaise(collection, person, index = 0) {
  return person && (person.status === 'paid' || person.status === 'partial')
    ? getPersonPaidPaise(collection, person, index)
    : getPersonSharePaise(collection, person, index);
}

/**
 * Compute full tally for a collection (paid/pending counts, collected/total/pending paise, percentage).
 * @param {object} collection
 */
export function computeTally(collection) {
  const people = Array.isArray(collection?.people) ? collection.people : [];
  const totalCount = people.length;

  let collectedPaise = 0;
  let sumAllSharesPaise = 0;
  let paidCount = 0;
  let partialCount = 0;
  let pendingSharesPaise = 0;
  const paidPeople = [];
  const pendingPeople = [];

  people.forEach((person, idx) => {
    const share = getPersonSharePaise(collection, person, idx);
    sumAllSharesPaise += share;
    if (person.status === 'paid') {
      paidCount += 1;
      collectedPaise += getPersonPaidPaise(collection, person, idx);
      paidPeople.push(person);
    } else {
      const paid = getPersonPaidPaise(collection, person, idx);
      if (person.status === 'partial') partialCount += 1;
      collectedPaise += paid;
      pendingSharesPaise += Math.max(0, share - paid);
      pendingPeople.push(person);
    }
  });

  const pendingCount = totalCount - paidCount;
  const totalPaise =
    collection?.amountMode === 'total' && typeof collection?.totalTargetPaise === 'number' && collection.totalTargetPaise > 0
      ? Math.round(collection.totalTargetPaise)
      : sumAllSharesPaise;

  const pendingPaise =
    collection?.amountMode === 'total' ? Math.max(0, totalPaise - collectedPaise) : pendingSharesPaise;
  const percent =
    totalPaise > 0 ? Math.min(100, Math.round((collectedPaise / totalPaise) * 100)) : 0;

  const perPersonDisplayPaise =
    collection?.amountMode === 'total' && totalCount > 0
      ? Math.round(totalPaise / totalCount)
      : Math.round(
          collection?.amountPerPersonPaise ?? collection?.amountPerPerson ?? 0
        );

  return {
    totalCount,
    paidCount,
    partialCount,
    pendingCount,
    collectedPaise,
    totalPaise,
    pendingPaise,
    percent,
    perPersonDisplayPaise,
    paidPeople,
    pendingPeople
  };
}
