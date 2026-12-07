(function (root) {
  'use strict';
  const levels = [
    { label: '양호', className: 'good' }, { label: '보통', className: 'ordinary' },
    { label: '의심', className: 'suspect' }, { label: '위험', className: 'high' }, { label: '심각', className: 'critical' }
  ];
  const numeric = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  function gradeRecord(record, context = {}) {
    const finish = (level, reason) => ({ ...levels[level], level, reason, scope: context.history ? '상세 조회 이력 포함' + (context.complete ? '' : ' · 일부 조회') : '현재 대표 기록 기준' });
    if (record.reviewStatus === 'normal') return finish(0, '운영자가 정상 플레이로 확인한 기록');
    if (record.reviewStatus === 'automation_confirmed') return finish(4, '운영자의 조작 확인 메모가 등록됨');
    const own = (context.history || []).filter(g => g.submittedByTarget === true && g.employee === record.employee && g.completedAt);
    const completeOwn = own.filter(g => Array.isArray(g.stages) && g.stages.length === 8 && g.stages.every(s => s.completedAt && numeric(s.accuracy) !== null && numeric(s.signedErrorMs) !== null));
    const extreme = completeOwn.filter(g => g.stages.every(s => Math.abs(s.signedErrorMs) <= .11)).length;
    const strong = completeOwn.filter(g => g.stages.filter(s => Math.abs(s.signedErrorMs) <= .5).length >= 6).length;
    const contradictions = typeof context.verifyGame === 'function' ? completeOwn.filter(g => { const c = context.verifyGame(g); return c.scoreMismatch || c.clockMismatch; }).length : 0;
    if (extreme >= 2) return finish(4, '해당 사번 제출 ' + extreme + '판에서 8단계 모두 0.11ms 이하 오차 반복');
    if (contradictions >= 2) return finish(4, '해당 사번 제출 ' + contradictions + '판에서 점수·시간 모순 · 서버 문제 가능성도 확인 필요');
    const measured = numeric(record.measuredStages), exact = numeric(record.sub011MsStages), half = numeric(record.subHalfMsStages);
    const score = numeric(record.score), accuracy = numeric(record.accuracy), combo = numeric(record.combo), perfects = numeric(record.perfects);
    const scoreInputs = [score, accuracy, combo, perfects].every(v => v !== null);
    const displayedScoreMismatch = scoreInputs && (score < 0 || score > 24800 || accuracy < 0 || accuracy > 100 || !Number.isInteger(combo) || combo < 0 || combo > 8 || !Number.isInteger(perfects) || perfects < 0 || perfects > 8 || Math.abs(score - (accuracy * 80 + (combo ? 100 * 2 ** (combo - 1) : 0) + perfects * 500)) > 1);
    if (contradictions || displayedScoreMismatch) return finish(3, '점수 재계산 또는 서버 시간에 모순 · 조작 외 데이터 오류도 확인 필요');
    if (extreme || (measured === 8 && exact === 8)) return finish(3, '8단계 모두 중앙 오차 0.11ms 이하 · 극단적 정밀 입력');
    if (strong >= 2) return finish(3, '해당 사번 제출 ' + strong + '판에서 6단계 이상 0.5ms 이하 오차 반복');
    if (strong || (measured === 8 && half !== null && half >= 6)) return finish(2, '6단계 이상 중앙 오차 0.5ms 이하 · 추가 확인 필요');
    // Score, short play history, shared cookies and one-sided inputs alone never raise suspicion.
    if (measured !== 8 || numeric(record.meanErrorMs) === null || !scoreInputs) return finish(1, '판정에 필요한 대표 기록 자료가 부족함');
    if (numeric(record.ownSubmissions) < 2 || numeric(record.relatedCompleted) < 3) return finish(1, '강한 이상 신호는 없으나 관측 자료가 제한적');
    return finish(0, '현재 확인 범위에서 강한 이상 신호가 발견되지 않음');
  }
  const api = { gradeRecord, levels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlackholeRisk = api;
})(globalThis);
