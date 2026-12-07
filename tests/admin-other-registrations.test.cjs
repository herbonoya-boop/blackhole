const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
test('other registration fallback counts submitted games and distinct IDs separately and marks partial history', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/admin.js'), 'utf8');
  const helper = source.slice(source.indexOf('function otherRegistrationSummary()'), source.indexOf('function drawChart('));
  const history = [
    { employee: 'A123', submittedAt: '2026-12-07T01:00:00Z', score: 100 },
    { employee: 'OTHER', submittedAt: '2026-12-07T01:00:00Z', score: 100 },
    { employee: 'OTHER', submittedAt: '2026-12-07T02:00:00Z', score: 200 },
    { employee: 'THIRD', submittedAt: '2026-12-07T01:00:00Z', score: 150 },
    { employee: 'FOURTH', submittedAt: null, score: 999 }
  ];
  const context = vm.createContext({ detail: { relatedStarts: 6 }, selected: { employee: 'A123' }, history });
  vm.runInContext(helper, context);
  const partial = context.otherRegistrationSummary();
  assert.equal(partial.count, 3); assert.equal(partial.ids, 2); assert.equal(partial.complete, false);
  assert.equal(partial.rows[0].registrations, 2); assert.equal(partial.rows[0].bestSubmittedScore, 200);
  context.detail.relatedStarts = 5;
  assert.equal(context.otherRegistrationSummary().complete, true);
  context.detail.otherSubmissions = 9; context.detail.otherSubmittedIds = 3; context.detail.otherRegistrations = [];
  assert.equal(context.otherRegistrationSummary().count, 9);
});
