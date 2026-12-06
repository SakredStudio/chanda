import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPeopleTab,
  countPeopleTabs,
  filterAndSortPeople,
  shouldShowSearch
} from '../lib/people-view.js';

const samplePeople = [
  { id: 'p1', name: 'Amit Kumar', phone: '919811111111', rawPhone: '98111-11111', status: 'paid', note: 'Flat 101' },
  { id: 'p2', name: 'Priya Sharma', phone: '919822222222', rawPhone: '+91 98222 22222', status: 'pending', note: 'B-402' },
  { id: 'p3', name: 'Sunita Rao', phone: '919833333333', rawPhone: '9833333333', status: 'paid', note: '' },
  { id: 'p4', name: 'Vikram Singh', phone: '919844444444', rawPhone: '98444 44444', status: 'partial', note: 'gave half cash' },
  { id: 'p5', name: 'राजेश वर्मा', phone: '919855555555', rawPhone: '9855555555', status: 'pending', note: 'मंदिर पास' }
];

test('people-view: defaultPeopleTab returns pending when any non-paid person exists, else all', () => {
  assert.equal(defaultPeopleTab(samplePeople), 'pending');
  assert.equal(
    defaultPeopleTab([
      { id: 'a', status: 'paid' },
      { id: 'b', status: 'paid' }
    ]),
    'all'
  );
  assert.equal(defaultPeopleTab([]), 'all');
});

test('people-view: countPeopleTabs counts pending (including partial), paid, and all', () => {
  assert.deepEqual(countPeopleTabs(samplePeople), { pending: 3, paid: 2, all: 5 });
});

test('people-view: filterAndSortPeople filters by tab and sorts pending first in All while preserving original index', () => {
  const pend = filterAndSortPeople(samplePeople, { tab: 'pending' });
  assert.deepEqual(
    pend.map((x) => [x.person.id, x.index]),
    [['p2', 1], ['p4', 3], ['p5', 4]]
  );

  const paid = filterAndSortPeople(samplePeople, { tab: 'paid' });
  assert.deepEqual(
    paid.map((x) => [x.person.id, x.index]),
    [['p1', 0], ['p3', 2]]
  );

  const all = filterAndSortPeople(samplePeople, { tab: 'all' });
  assert.deepEqual(
    all.map((x) => [x.person.id, x.index]),
    [['p2', 1], ['p4', 3], ['p5', 4], ['p1', 0], ['p3', 2]]
  );
});

test('people-view: search matches name, phone digits (ignoring spaces/dashes), and note', () => {
  assert.deepEqual(
    filterAndSortPeople(samplePeople, { tab: 'all', query: 'priya' }).map((x) => x.person.id),
    ['p2']
  );
  assert.deepEqual(
    filterAndSortPeople(samplePeople, { tab: 'all', query: '98111-111' }).map((x) => x.person.id),
    ['p1']
  );
  assert.deepEqual(
    filterAndSortPeople(samplePeople, { tab: 'all', query: 'b-402' }).map((x) => x.person.id),
    ['p2']
  );
  assert.deepEqual(
    filterAndSortPeople(samplePeople, { tab: 'all', query: 'राजेश' }).map((x) => x.person.id),
    ['p5']
  );
  assert.deepEqual(
    filterAndSortPeople(samplePeople, { tab: 'all', query: 'मंदिर' }).map((x) => x.person.id),
    ['p5']
  );
});

test('people-view: shouldShowSearch is true only at 8 or more people', () => {
  assert.equal(shouldShowSearch(Array.from({ length: 7 }, (_, i) => ({ id: i }))), false);
  assert.equal(shouldShowSearch(Array.from({ length: 8 }, (_, i) => ({ id: i }))), true);
});
