import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeExpense,
  computeKharchaSummary,
  MAX_EXPENSE_TITLE_LENGTH,
  MAX_EXPENSE_NOTE_LENGTH
} from '../lib/kharcha.js';

test('kharcha: normalizeExpense enforces integer minor units, trimmed title, and bounds', () => {
  const exp = normalizeExpense({
    id: 'exp_1',
    title: `  ${'A'.repeat(120)}  `,
    amountPaise: 35050.6,
    date: '2026-12-06',
    note: `  ${'B'.repeat(120)}  `
  });
  assert.equal(exp.id, 'exp_1');
  assert.equal(exp.title.length, MAX_EXPENSE_TITLE_LENGTH);
  assert.equal(exp.amountPaise, 35051);
  assert.equal(exp.date, '2026-12-06');
  assert.equal(exp.note.length, MAX_EXPENSE_NOTE_LENGTH);

  assert.throws(() => normalizeExpense({ title: '  ', amountPaise: 1000 }));
  assert.throws(() => normalizeExpense({ title: 'Flowers', amountPaise: 0 }));
  assert.throws(() => normalizeExpense({ title: 'Flowers', amountPaise: -500 }));
});

test('kharcha: computeKharchaSummary computes Collected, Spent, Balance without altering member dues or payments', () => {
  const col = {
    id: 'col_kh',
    title: 'Diwali Pooja',
    amountMode: 'perPerson',
    amountPerPersonPaise: 50000,
    people: [
      { id: 'p1', name: 'Priya', status: 'paid', method: 'cash', paidAt: '2026-12-01T10:00:00Z' },
      { id: 'p2', name: 'Amit', status: 'partial', method: 'online', paidPaise: 20000, paidAt: '2026-12-01T11:00:00Z' },
      { id: 'p3', name: 'Sunita', status: 'pending' }
    ],
    expenses: [
      { id: 'e1', title: 'Flowers & garlands', amountPaise: 25000, date: '2026-12-02', note: 'Main gate' },
      { id: 'e2', title: 'Sweets box', amountPaise: 55000, date: '2026-12-03' }
    ]
  };

  // Collected = 50000 + 20000 = 70000; Spent = 25000 + 55000 = 80000 -> Balance = -10000 (-₹100)
  const summary = computeKharchaSummary(col);
  assert.equal(summary.collectedPaise, 70000);
  assert.equal(summary.spentPaise, 80000);
  assert.equal(summary.balancePaise, -10000);
  assert.equal(summary.expenseCount, 2);
  assert.equal(summary.expenses.length, 2);
  // Original member records untouched
  assert.equal(col.people[0].paidPaise, undefined);
  assert.equal(col.people[1].paidPaise, 20000);
  assert.equal(col.people[2].status, 'pending');
});

test('kharcha: empty expenses returns spentPaise 0 and balancePaise equal to collectedPaise', () => {
  const col = {
    id: 'col_empty',
    title: 'Society',
    amountMode: 'perPerson',
    amountPerPersonPaise: 10000,
    people: [{ id: 'p1', name: 'A', status: 'paid' }]
  };
  const summary = computeKharchaSummary(col);
  assert.equal(summary.collectedPaise, 10000);
  assert.equal(summary.spentPaise, 0);
  assert.equal(summary.balancePaise, 10000);
  assert.equal(summary.expenseCount, 0);
});
