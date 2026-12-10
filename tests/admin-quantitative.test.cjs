const test = require('node:test');
const assert = require('node:assert/strict');
const { statistics, summarizeHistory, gradeRecord } = require('../admin/risk.js');
const record = { employee: 'A', score: 24800, accuracy: 100, combo: 8, perfects: 8, measuredStages: 8, sub011MsStages: 0, subHalfMsStages: 0, meanErrorMs: 3, ownSubmissions: 3, relatedCompleted: 3 };
function game(id, errors) { return { coinId: id, employee: 'A', submittedByTarget: true, completedAt: 'done', stages: errors.map((error, i) => ({ stage: i + 1, signedErrorMs: error, accuracy: 100, completedAt: 'done', periodMs: 2400 / (1 + i * .035) })) }; }
test('statistics ignore missing values and distinguish signed variation from absolute timing error', () => {
  assert.equal(statistics([null, undefined, '', NaN]).mean, null);
  const s = statistics([0, 10, 20, 30]);
  assert.equal(s.median, 15); assert.ok(Math.abs(s.p10 - 3) < 1e-10); assert.ok(Math.abs(s.p90 - 27) < 1e-10);
  const g = game('1', [-2, 2, -2, 2, -2, 2, -2, 2]);
  const summary = summarizeHistory(record, [g, g, { ...g, coinId: '2', employee: 'B' }, { ...g, coinId: '3', submittedByTarget: false }]);
  assert.equal(summary.games, 1); assert.equal(summary.absolute.median, 2); assert.equal(summary.signed.mean, 0); assert.equal(summary.signed.std, 2);
  assert.equal(summary.byStage[0].absolute.count, 1);
});
test('median and variance signals require three complete own games across changing speeds', () => {
  for (const errors of [[.8,.8,.8,.8,.8,2.8,2.8,2.8], [2.05,2.1,2.12,2.08,2.15,2.04,2.1,2.11]]) {
    const games = [1,2,3].map(id => game(String(id), errors));
    assert.equal(gradeRecord(record, { history: games }).level, 2);
    assert.equal(gradeRecord(record, { history: games.slice(0,2) }).level, 0);
    assert.equal(gradeRecord({ ...record, reviewStatus: 'normal' }, { history: games }).level, 0);
    const sameSpeed = games.map(g => ({ ...g, stages: g.stages.map(s => ({ ...s, periodMs: 2400 })) }));
    assert.equal(gradeRecord(record, { history: sameSpeed }).level, 0);
  }
});
