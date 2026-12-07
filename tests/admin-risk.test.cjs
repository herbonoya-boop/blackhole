const test = require('node:test');
const assert = require('node:assert/strict');
const { gradeRecord } = require('../admin/risk.js');
const record = overrides => ({ employee: 'A123', score: 24800, accuracy: 100, combo: 8, perfects: 8, measuredStages: 8, sub011MsStages: 0, subHalfMsStages: 1, meanErrorMs: 3, ownSubmissions: 3, relatedCompleted: 10, reviewStatus: 'unreviewed', ...overrides });
const game = (own = true, error = .08) => ({ employee: own ? 'A123' : 'OTHER', submittedByTarget: own, completedAt: '2026-12-07T01:00:00Z', stages: Array.from({ length: 8 }, () => ({ completedAt: '2026-12-07T01:00:00Z', accuracy: 100, signedErrorMs: error })) });

test('risk grades use distinct evidence levels and do not accuse high-scoring novices or shared browsers', () => {
  assert.equal(gradeRecord(record()).label, '양호');
  assert.equal(gradeRecord(record({ ownSubmissions: 1, relatedCompleted: 1, sharedBrowser: true })).label, '보통');
  assert.equal(gradeRecord(record({ measuredStages: 0, meanErrorMs: null })).label, '보통');
  assert.equal(gradeRecord(record({ subHalfMsStages: 6 })).label, '의심');
  assert.equal(gradeRecord(record({ sub011MsStages: 8, subHalfMsStages: 8 })).label, '위험');
  assert.equal(gradeRecord(record({ reviewStatus: 'automation_confirmed' })).label, '심각');
  assert.equal(gradeRecord(record({ reviewStatus: 'normal', sub011MsStages: 8, subHalfMsStages: 8 })).label, '양호');
  assert.equal(gradeRecord(record(), { history: [game(false), game(false)], complete: true }).label, '양호');
  assert.equal(gradeRecord(record(), { history: [{ ...game(true), employee: 'OTHER' }] }).label, '양호');
  assert.equal(gradeRecord(record(), { history: [game(true)], complete: true }).label, '위험');
  assert.equal(gradeRecord(record(), { history: [game(true), game(true)], complete: true }).label, '심각');
  assert.equal(gradeRecord(record(), { history: [game(true, .3), game(true, .3)] }).label, '위험');
});

test('risk grade explains calculation inconsistencies without claiming statistical probability', () => {
  const bad = gradeRecord(record({ score: 20000 }));
  assert.equal(bad.label, '위험'); assert.match(bad.reason, /데이터 오류/);
  const repeated = gradeRecord(record(), { history: [game(true, 2), game(true, 2)], verifyGame: () => ({ clockMismatch: true }), complete: false });
  assert.equal(repeated.label, '심각'); assert.match(repeated.reason, /서버 문제/); assert.match(repeated.scope, /일부 조회/);
});
