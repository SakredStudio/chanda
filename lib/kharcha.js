// Pure ES module for Kharcha (per-collection expenses) and Collected / Spent / Balance summary (no DOM).

import { computeTally } from './tally.js';

export const MAX_EXPENSE_TITLE_LENGTH = 80;
export const MAX_EXPENSE_NOTE_LENGTH = 80;

/**
 * Normalize and validate one expense item. Amounts are always integer minor units (> 0).
 */
export function normalizeExpense(input, idx = 0) {
  if (!input || typeof input !== 'object') {
    throw new Error('Expense must be an object');
  }
  const title = String(input.title ?? '').trim().slice(0, MAX_EXPENSE_TITLE_LENGTH);
  if (!title) {
    throw new Error('Expense description is required');
  }
  const rawAmt = Number(input.amountPaise);
  if (!Number.isFinite(rawAmt) || Math.round(rawAmt) <= 0) {
    throw new Error('Expense amount must be greater than 0');
  }
  const amountPaise = Math.round(rawAmt);
  const date = String(input.date ?? '').trim().slice(0, 24);
  const note = String(input.note ?? '').trim().slice(0, MAX_EXPENSE_NOTE_LENGTH);
  const id = String(input.id || `exp_${Date.now()}_${idx + 1}`).trim();
  const createdAt = input.createdAt ? String(input.createdAt) : undefined;

  const entry = { id, title, amountPaise };
  if (date) entry.date = date;
  if (note) entry.note = note;
  if (createdAt) entry.createdAt = createdAt;
  return entry;
}

/**
 * Normalize an array of persisted expense entries cleanly during state migration.
 */
export function normalizeExpensesList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((item, idx) => {
    try {
      out.push(normalizeExpense(item, idx));
    } catch {
      /* skip corrupt/zero expense records cleanly */
    }
  });
  return out;
}

/**
 * Compute Collected, Spent, and Balance (in integer minor units) for a collection.
 * Expenses never alter member shares, due amounts, or recorded payments.
 */
export function computeKharchaSummary(collection) {
  const tally = computeTally(collection);
  const expenses = normalizeExpensesList(collection?.expenses);
  const spentPaise = expenses.reduce((sum, exp) => sum + exp.amountPaise, 0);
  const balancePaise = tally.collectedPaise - spentPaise;

  return {
    collectedPaise: tally.collectedPaise,
    spentPaise,
    balancePaise,
    expenseCount: expenses.length,
    expenses
  };
}
