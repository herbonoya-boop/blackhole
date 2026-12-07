(function (root) {
  'use strict';
  const definitions = {
    default: { label: '조회 기본순', direction: 'asc' },
    risk: { label: '조작가능성 등급', direction: 'desc', asc: '양호부터', desc: '심각부터' },
    rank: { label: '순위', direction: 'asc', asc: '1위부터', desc: '끝순위부터' },
    score: { label: '점수', direction: 'desc' }, accuracy: { label: '평균 싱크로율', direction: 'desc' },
    relatedStarts: { label: '관측 시작 횟수', direction: 'desc' }, relatedCompleted: { label: '관측 완료 횟수', direction: 'desc' },
    otherSubmissions: { label: '다른 사번 등록 횟수', direction: 'desc' }, otherSubmittedIds: { label: '다른 사번 수', direction: 'desc' },
    meanErrorMs: { label: '평균 중앙 오차', direction: 'asc', asc: '작은순', desc: '큰순' },
    maxErrorMs: { label: '최대 중앙 오차', direction: 'asc', asc: '작은순', desc: '큰순' },
    employee: { label: '사번', direction: 'asc', asc: '가나다순', desc: '역순' },
    combo: { label: '최대 콤보', direction: 'desc' }, perfects: { label: '퍼펙트 횟수', direction: 'desc' },
    submittedAt: { label: '제출 시각', direction: 'desc', asc: '오래된순', desc: '최신순' },
    reviewStatus: { label: '검토 상태', direction: 'asc', asc: '상태순', desc: '상태 역순' }
  };
  const statuses = ['unreviewed', 'followup', 'normal', 'automation_confirmed', 'withdrawal_confirmed'];
  function sortRecords(rows, state, grade) {
    const key = state?.key, direction = state?.direction === 'asc' ? 1 : -1;
    if (!definitions[key] || key === 'default') return rows.slice();
    const items = rows.map((row, index) => {
      let value = key === 'risk' ? grade(row).level : key === 'submittedAt' ? Date.parse(row.submittedAt || '') : key === 'reviewStatus' ? statuses.indexOf(row.reviewStatus) : row[key];
      if (key === 'reviewStatus' && value < 0) value = null;
      if (key === 'employee') value = typeof value === 'string' && value ? value : null;
      else value = value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
      return { row, index, value };
    });
    items.sort((a, b) => {
      if (a.value === null && b.value === null) return a.index - b.index;
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      const difference = key === 'employee' ? a.value.localeCompare(b.value, 'ko', { numeric: true, sensitivity: 'base' }) : a.value - b.value;
      return difference ? difference * direction : a.index - b.index;
    });
    return items.map(item => item.row);
  }
  const api = { sortRecords, definitions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlackholeSort = api;
})(globalThis);
