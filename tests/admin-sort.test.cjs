const test = require('node:test');
const assert = require('node:assert/strict');
const { sortRecords } = require('../admin/sort.js');
const ids = rows => rows.map(r => r.employee);
test('admin sorts numbers, grades and staff IDs both ways with stable ties and missing values always last', () => {
  const rows = [{ employee: 'A10', score: 10, rank: 2, level: 4 }, { employee: 'A2', score: 100, rank: 1, level: 0 }, { employee: 'B1', score: 10, rank: null, level: 2 }, { employee: 'C1', score: null, rank: null, level: 1 }];
  const grade = r => ({ level: r.level });
  assert.deepEqual(ids(sortRecords(rows, { key: 'score', direction: 'desc' }, grade)), ['A2', 'A10', 'B1', 'C1']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'score', direction: 'asc' }, grade)), ['A10', 'B1', 'A2', 'C1']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'risk', direction: 'desc' }, grade)), ['A10', 'B1', 'C1', 'A2']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'risk', direction: 'asc' }, grade)), ['A2', 'C1', 'B1', 'A10']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'rank', direction: 'desc' }, grade)), ['A10', 'A2', 'B1', 'C1']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'employee', direction: 'asc' }, grade)), ['A2', 'A10', 'B1', 'C1']);
  assert.deepEqual(ids(sortRecords(rows, { key: 'default' }, grade)), ['A10', 'A2', 'B1', 'C1']);
  assert.deepEqual(ids(rows), ['A10', 'A2', 'B1', 'C1']);
});
