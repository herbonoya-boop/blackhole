'use strict';
const $ = id => document.getElementById(id);
const statusNames = { unreviewed: '미검토', followup: '추가 확인', normal: '정상 확인', automation_confirmed: '조작 확인 메모', withdrawal_confirmed: '철회 확인 메모' };
const messages = {
  ADMIN_LOGIN_REQUIRED: '로그인이 만료됐습니다. 다시 로그인해 주세요.',
  ADMIN_LOGIN_FAILED: '이메일 또는 비밀번호를 확인해 주세요.',
  ADMIN_LOGIN_RATE_LIMITED: '로그인 요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  ADMIN_FORBIDDEN: '허용된 운영자 계정이 아닙니다. 운영자 권한 설정을 확인해 주세요.',
  ADMIN_SETUP_REQUIRED: '운영자 DB 설치가 필요합니다. Supabase에서 admin-console.sql을 먼저 실행해 주세요.',
  ADMIN_NOT_CONFIGURED: '서버 연결 설정이 없습니다. Vercel의 Supabase 환경 변수를 확인해 주세요.',
  ADMIN_CONNECTION_FAILED: '서버 연결이 원활하지 않습니다. 잠시 후 다시 조회해 주세요.',
  ADMIN_DATABASE_ERROR: '기록을 조회하지 못했습니다. SQL 설치 상태와 서버 로그를 확인해 주세요.',
  ADMIN_NOTE_CONFLICT: '다른 운영자가 먼저 메모를 변경했습니다. 상세창을 닫고 다시 열어 최신 내용을 확인해 주세요.',
  ADMIN_NOTE_REQUIRED: '판단 근거를 5자 이상 남겨주세요.',
  INVALID_REQUEST: '입력 내용을 확인해 주세요.', INVALID_EMPLOYEE: '등록 기록이 있는 정확한 사번을 선택해 주세요.'
};
let operator = null, records = [], snapshotRun = 0, detailRun = 0, selected = null, detail = null, history = [], noteSaving = false;
const gradeEvidence = new Map();
let sortState = { key: 'default', direction: 'asc' };
let exportController = null;
function sortDirectionLabel(key, direction) {
  const definition = BlackholeSort.definitions[key];
  return definition?.[direction] || (direction === 'asc' ? '낮은순' : '높은순');
}
function setSort(key, toggle) {
  const definition = BlackholeSort.definitions[key];
  if (!definition) return;
  sortState = { key, direction: toggle && sortState.key === key ? (sortState.direction === 'asc' ? 'desc' : 'asc') : definition.direction };
  renderRows();
}
function updateSortControls() {
  const definition = BlackholeSort.definitions[sortState.key];
  $('sort-key').value = sortState.key;
  $('sort-direction').disabled = sortState.key === 'default';
  $('sort-direction').textContent = sortState.key === 'default' ? '기본순' : sortDirectionLabel(sortState.key, sortState.direction);
  $('sort-direction').setAttribute('aria-label', sortState.key === 'default' ? '정렬 기준을 먼저 선택하세요.' : definition.label + ' 정렬 방향 전환');
  $('sort-summary').textContent = (sortState.key === 'default' ? '조회 기본순' : definition.label + ' · ' + sortDirectionLabel(sortState.key, sortState.direction)) + ' · 현재 불러온 목록 내 정렬';
  for (const header of document.querySelectorAll('th[data-sort-columns]')) {
    const keys = header.dataset.sortColumns.split(' '), active = keys.includes(sortState.key), button = header.querySelector('.column-sort');
    header.setAttribute('aria-sort', active ? (sortState.direction === 'asc' ? 'ascending' : 'descending') : 'none');
    button.classList.toggle('is-sorted', active);
    button.querySelector('.sort-indicator').textContent = active ? sortDirectionLabel(sortState.key, sortState.direction) : '정렬';
    const key = button.dataset.sortKey, next = sortState.key === key ? (sortState.direction === 'asc' ? 'desc' : 'asc') : BlackholeSort.definitions[key].direction;
    button.setAttribute('aria-label', BlackholeSort.definitions[key].label + ' 기준 ' + sortDirectionLabel(key, next) + ' 정렬');
  }
}
function recordGrade(record) {
  const cached = gradeEvidence.get(record.employee);
  return BlackholeRisk.gradeRecord(record, cached && cached.coinId === record.coinId ? { ...cached, verifyGame: checkGame } : {});
}
function gradeBadge(grade) {
  const badge = el('span', grade.label, 'risk-badge risk-' + grade.className);
  badge.title = grade.reason + ' · ' + grade.scope + ' · 검토 우선순위이며 확정 판정이 아닙니다.';
  return badge;
}
const number = value => value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('ko-KR');
const decimal = (value, places = 2) => value == null || !Number.isFinite(Number(value)) ? '—' : Number(value).toFixed(places);
const kst = value => {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(value));
};
function el(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
function clearSensitive() {
  exportController?.abort(); $('export-status').textContent = ''; $('export-setup').hidden = true;
  operator = null; records = []; selected = null; detail = null; history = []; snapshotRun++; detailRun++;
  gradeEvidence.clear(); $('detail-risk').replaceChildren();
  for (const id of ['quantitative-scope', 'quantitative-metrics', 'quantitative-context', 'quantitative-stages']) $(id).replaceChildren();
  sortState = { key: 'default', direction: 'asc' }; updateSortControls();
  $('records-body').replaceChildren(); $('game-history').replaceChildren(); $('note-history').replaceChildren(); $('detail-metrics').replaceChildren();
  $('accuracy-chart').replaceChildren(); $('score-chart').replaceChildren(); $('note-text').value = ''; $('note-message').textContent = '';
  $('detail-title').textContent = '참가자 상세'; $('detail-message').textContent = ''; $('detail-content').hidden = true;
  if ($('detail-dialog').open) $('detail-dialog').close();
  $('app-view').hidden = true; $('login-view').hidden = false; $('login-password').value = '';
}
async function api(action, body, params = {}, signal) {
  const url = '/api/admin?' + new URLSearchParams({ action, ...params });
  let response;
  try { response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) }); }
  catch { throw new Error(signal?.aborted ? '다운로드를 취소했습니다.' : '서버 연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(messages[data.error] || '요청을 처리하지 못했습니다.'); error.code = data.error;
    if (data.error === 'ADMIN_LOGIN_REQUIRED' || (data.error === 'ADMIN_FORBIDDEN' && operator)) { clearSensitive(); $('login-message').textContent = error.message; }
    throw error;
  }
  return data;
}
function showApp(name) {
  operator = name; $('login-view').hidden = true; $('app-view').hidden = false;
  $('operator-line').textContent = name + ' · 운영자 전용 · 기록 조회·검수·엑셀 다운로드'; $('login-message').textContent = '';
}
$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); $('login-button').disabled = true; $('login-message').textContent = '운영자 권한을 확인하고 있습니다…';
  try { const data = await api('login', { email: $('login-email').value.trim(), password: $('login-password').value }); $('login-password').value = ''; showApp(data.operator); await loadSnapshot(); }
  catch (error) { $('login-password').value = ''; $('login-message').textContent = error.message; }
  finally { $('login-button').disabled = false; }
});
$('logout').addEventListener('click', async () => {
  $('logout').disabled = true;
  try { await api('logout', {}); clearSensitive(); $('login-message').textContent = '로그아웃했습니다.'; }
  catch (error) { $('page-message').textContent = error.message; }
  finally { $('logout').disabled = false; }
});
async function loadSnapshot() {
  const run = ++snapshotRun; $('refresh').disabled = true; $('page-message').textContent = '최신 기록을 조회하고 있습니다…';
  try {
    const data = await api('snapshot', undefined, { mode: $('mode').value, search: $('search').value.trim() });
    if (run !== snapshotRun || !operator) return;
    records = Array.isArray(data.records) ? data.records : [];
    for (const record of records) {
      const cached = gradeEvidence.get(record.employee);
      if (cached && (cached.coinId !== record.coinId || Number(cached.total) !== Number(record.relatedStarts) || Number(cached.ownSubmissions) !== Number(record.ownSubmissions))) gradeEvidence.delete(record.employee);
    }
    $('metric-people').textContent = number(data.participants);
    $('metric-games').textContent = number(data.startedGames) + ' / ' + number(data.completedGames);
    $('metric-submitted').textContent = number(data.submittedGames);
    $('metric-signals').textContent = number(records.filter(r => r.precisionSignal && r.reviewStatus !== 'normal').length);
    $('snapshot-time').textContent = kst(data.checkedAt) + ' KST 기준 · 최대 ' + number(data.limit) + '명';
    $('page-message').textContent = data.event ? '' : '설정된 이벤트를 찾지 못했습니다. EVENT_SLUG를 확인해 주세요.';
    renderRows();
  } catch (error) { if (run === snapshotRun) $('page-message').textContent = error.message; }
  finally { if (run === snapshotRun) $('refresh').disabled = false; }
}
$('refresh').addEventListener('click', loadSnapshot);
$('filters').addEventListener('submit', event => { event.preventDefault(); loadSnapshot(); });
$('mode').addEventListener('change', loadSnapshot);
$('status-filter').addEventListener('change', renderRows);
$('hide-normal').addEventListener('change', renderRows);
$('sort-key').addEventListener('change', () => setSort($('sort-key').value, false));
$('sort-direction').addEventListener('click', () => { if (sortState.key !== 'default') setSort(sortState.key, true); });
for (const button of document.querySelectorAll('.column-sort')) button.addEventListener('click', () => setSort(button.dataset.sortKey, true));
function renderRows() {
  $('metric-signals').textContent = number(records.filter(r => r.precisionSignal && r.reviewStatus !== 'normal').length);
  const status = $('status-filter').value;
  const rows = BlackholeSort.sortRecords(records.filter(r => (status === 'all' || r.reviewStatus === status) && (!$('hide-normal').checked || status === 'normal' || r.reviewStatus !== 'normal')), sortState, recordGrade);
  updateSortControls();
  $('records-body').replaceChildren(); $('row-count').textContent = rows.length + ' / ' + records.length + '명'; $('empty').hidden = rows.length > 0;
  for (const record of rows) {
    const row = el('tr');
    const who = el('td'); who.append(el('span', record.rank ? record.rank + '위' : '순위 없음', 'rank-label'), el('strong', record.employee), el('small', kst(record.submittedAt)));
    const score = el('td'); score.append(el('strong', number(record.score) + '점'), el('small', decimal(record.accuracy) + '% · ' + record.combo + '콤보 · 퍼펙트 ' + record.perfects));
    const attempts = el('td'); attempts.append(el('strong', number(record.relatedStarts) + '회 시작 / ' + number(record.relatedCompleted) + '회 완료'), el('small', '브라우저 그룹 ' + record.deviceGroups + '개 · 본인 사번 제출 ' + record.ownSubmissions + '회' + (record.sharedBrowser ? ' · 공용 가능' : '')));
    attempts.append(el('small', record.otherSubmissions == null ? '다른 사번 등록: 상세 조회로 확인' : '다른 사번 등록 ' + number(record.otherSubmissions) + '회 · ' + number(record.otherSubmittedIds) + '개 사번', record.otherSubmissions > 0 ? 'other-registration-count' : ''));
    const precision = el('td'); precision.append(el('strong', '평균 ' + decimal(record.meanErrorMs, 3) + 'ms'), el('small', '최대 ' + decimal(record.maxErrorMs, 3) + 'ms · 0.5ms 이내 ' + record.subHalfMsStages + '/' + record.measuredStages));
    if (record.precisionSignal) precision.append(el('span', '정밀 입력 검토 신호', 'signal'));
    const representative = gradeEvidence.get(record.employee)?.quantitative?.perGame.find(g => g.coinId === record.coinId);
    precision.append(el('small', representative ? '중앙값 ' + decimal(representative.absolute.median, 3) + 'ms · 편차 ' + decimal(representative.signed.std, 3) + 'ms' : '상세 조회 후 중앙값·편차 표시'));
    const grade = recordGrade(record), risk = el('td', undefined, 'risk-cell');
    risk.append(gradeBadge(grade), el('small', grade.reason), el('small', grade.scope, 'risk-scope'));
    const review = el('td'); review.append(el('span', statusNames[record.reviewStatus] || '미검토', 'status-badge status-' + (statusNames[record.reviewStatus] ? record.reviewStatus : 'unreviewed')));
    if (record.noteAuthor) review.append(el('small', record.noteAuthor));
    const action = el('td'), button = el('button', '상세 검토', 'row-action'); button.type = 'button'; button.addEventListener('click', () => openDetail(record)); action.append(button);
    row.append(who, score, attempts, precision, risk, review, action); $('records-body').append(row);
  }
}
async function openDetail(record) {
  selected = record; detail = null; history = []; noteSaving = false; const run = ++detailRun;
  $('detail-title').textContent = record.employee + ' · 플레이 기록'; $('detail-message').textContent = '사번과 연결 브라우저의 기록을 조회하고 있습니다…';
  $('detail-content').hidden = true; $('note-message').textContent = ''; $('save-note').disabled = true;
  if (!$('detail-dialog').open) $('detail-dialog').showModal();
  try {
    const data = await api('detail', undefined, { employee: record.employee });
    if (run !== detailRun || !operator) return;
    detail = data; history = Array.isArray(data.history) ? data.history : [];
    $('detail-message').textContent = ''; $('detail-content').hidden = false; $('save-note').disabled = false;
    $('note-status').value = data.review.status; $('note-text').value = data.review.note;
    renderDetail();
  } catch (error) { if (run === detailRun) $('detail-message').textContent = error.message; }
}
$('detail-close').addEventListener('click', () => $('detail-dialog').close());
$('detail-dialog').addEventListener('close', () => { detailRun++; selected = null; detail = null; history = []; $('note-text').value = ''; });
$('load-more').addEventListener('click', async () => {
  if (!detail || !selected) return;
  const run = detailRun; $('load-more').disabled = true; $('detail-message').textContent = '이전 조회에 이어 기록을 불러오고 있습니다…';
  try {
    const data = await api('detail', undefined, { employee: selected.employee, offset: history.length, asOf: detail.asOf });
    if (run !== detailRun) return;
    const seen = new Set(history.map(r => r.coinId)); history.push(...data.history.filter(r => !seen.has(r.coinId)));
    $('detail-message').textContent = ''; renderDetail();
  } catch (error) { if (run === detailRun) $('detail-message').textContent = error.message; }
  finally { $('load-more').disabled = false; }
});
function renderDetail() {
  const others = otherRegistrationSummary();
  if (others.complete) for (const row of records) if (row.employee === selected.employee) { row.otherSubmissions = others.count; row.otherSubmittedIds = others.ids; }
  const current = records.find(r => r.employee === selected.employee && r.coinId === selected.coinId) || selected;
  const quantitative = BlackholeRisk.summarizeHistory(current, history);
  gradeEvidence.set(current.employee, { coinId: current.coinId, history: history.slice(), quantitative, total: detail.relatedStarts, ownSubmissions: detail.ownSubmissions, complete: history.length >= detail.relatedStarts });
  const grade = recordGrade(current);
  $('detail-risk').replaceChildren(gradeBadge(grade), el('strong', grade.reason), el('small', grade.scope + ' · 검토 우선순위이며 조작 확정·확률이 아닙니다.'));
  renderQuantitative(quantitative, others);
  renderRows();
  $('detail-metrics').replaceChildren();
  for (const [label, value] of [['연결 브라우저 시작', detail.relatedStarts], ['연결 브라우저 완료', detail.relatedCompleted], ['해당 사번 제출', detail.ownSubmissions], ['브라우저 그룹', detail.browserGroups], ['다른 사번 등록 횟수', others.complete ? others.count : String(others.count) + '+'], ['서로 다른 등록 사번 수', detail.otherSubmittedIds ?? others.ids]]) {
    const card = el('article'); card.append(el('span', label), el('strong', number(value))); $('detail-metrics').append(card);
  }
  $('other-registrations-summary').textContent = (others.complete ? '전체 연결 기록 기준 ' : '현재 불러온 기록 기준 최소 ') + number(others.count) + '회 · 서로 다른 ' + number(detail.otherSubmittedIds ?? others.ids) + '개 사번. 공용 브라우저일 수 있어 같은 사람이 등록했다고 단정할 수 없습니다. 입력만 하고 제출하지 않은 횟수는 수집되지 않았습니다.' + (others.complete ? '' : ' 전체 집계는 SQL 업데이트 또는 나머지 기록 조회가 필요합니다.');
  $('other-registrations-body').replaceChildren();
  $('other-registrations-panel').querySelector('.table-wrap').hidden = !others.rows.length;
  for (const other of others.rows) {
    const line = el('tr');
    for (const text of [other.employee, number(other.registrations) + '회', number(other.bestSubmittedScore) + '점', kst(other.lastSubmittedAt) + ' KST']) line.append(el('td', text));
    $('other-registrations-body').append(line);
  }
  $('history-count').textContent = history.length + ' / ' + detail.relatedStarts + '판 조회';
  $('load-more').hidden = history.length >= detail.relatedStarts;
  const finishedRows = history.filter(r => r.completedAt);
  const complete = finishedRows.filter(r => (r.stages || []).filter(s => s.completedAt && s.accuracy != null).length === 8);
  const checks = complete.map(checkGame);
  $('detail-checks').textContent = '현재 불러온 완료 기록 ' + finishedRows.length + '판 중 ' + complete.length + '판 재검산: 단계 부족 ' + (finishedRows.length - complete.length) + '판 · 점수·단계 판정 불일치 ' + checks.filter(c => c.scoreMismatch).length + '판 · 서버 시간 모순 ' + checks.filter(c => c.clockMismatch).length + '판. 일치하더라도 수동 플레이를 증명하지는 않습니다.';
  const chartRows = history.filter(r => r.completedAt && (r.submittedByTarget || !r.employee));
  $('chart-caption').textContent = '완료한 관측 기록 ' + chartRows.length + '판 · 시작 순서에 따라 표시 · 다른 사번 제출 기록은 그래프에서 제외' + (history.length < detail.relatedStarts ? ' · 일부 기록 조회 중' : '');
  drawChart('accuracy-chart', chartRows, 'accuracy', '평균 싱크로율 (%)', 100);
  drawChart('score-chart', chartRows, 'score', '최종 스코어', 24800);
  $('game-history').replaceChildren();
  for (const game of history) {
    const card = el('details', undefined, 'history-card'); if (game.coinId === selected.coinId) card.open = true;
    const summary = el('summary'), left = el('span'), right = el('span', undefined, 'history-total');
    const source = game.submittedByTarget ? '해당 사번 제출' : game.employee ? '다른 사번 제출 · ' + game.employee : '연결 브라우저 · 미제출';
    left.append(el('strong', kst(game.createdAt) + ' KST'), el('small', source, game.submittedByTarget ? 'source-own' : game.employee ? 'source-other' : ''), el('small', '브라우저 그룹 ' + String(game.browserGroup).slice(0, 8)));
    right.append(el('strong', game.completedAt ? number(game.score) + '점' : '진행 중 또는 중단'), el('small', game.completedAt ? decimal(game.accuracy) + '% · ' + game.combo + '콤보 · 퍼펙트 ' + game.perfects : (game.stages || []).filter(s => s.completedAt).length + '단계 완료'));
    summary.append(left, right); card.append(summary);
    const wrap = el('div', undefined, 'table-wrap'), table = el('table', undefined, 'stage-table'), head = el('thead'), tr = el('tr');
    for (const label of ['단계', '싱크로율', '중앙 대비 입력', '오차 절댓값', '클라이언트 시간', '서버 경과 시간']) tr.append(el('th', label));
    head.append(tr); const body = el('tbody');
    for (const stage of game.stages || []) {
      const line = el('tr'), error = stage.signedErrorMs;
      for (const text of [stage.stage, stage.accuracy == null ? '미완료' : decimal(stage.accuracy) + '%', error == null ? '—' : error >= 0 ? '중앙 이후' : '중앙 이전']) line.append(el('td', text));
      line.append(el('td', error == null ? '—' : decimal(Math.abs(error), 5) + 'ms', error != null && Math.abs(error) <= .5 ? 'stage-error-precise' : ''), el('td', decimal(stage.elapsedMs, 2) + (stage.elapsedMs == null ? '' : 'ms')), el('td', decimal(stage.serverMs, 2) + (stage.serverMs == null ? '' : 'ms'))); body.append(line);
    }
    if (!(game.stages || []).length) { const line = el('tr'), cell = el('td', '시작된 단계 기록이 없습니다.'); cell.colSpan = 6; line.append(cell); body.append(line); }
    table.append(head, body); wrap.append(table); card.append(wrap); $('game-history').append(card);
  }
  $('note-history').replaceChildren();
  if (!(detail.noteHistory || []).length) $('note-history').append(el('p', '저장된 검토 이력이 없습니다.', 'muted'));
  for (const item of detail.noteHistory || []) { const entry = el('div', undefined, 'note-entry'); entry.append(el('strong', statusNames[item.status] || item.status), el('small', kst(item.createdAt) + ' KST · ' + item.author + ' · 버전 ' + item.version), el('div', item.note)); $('note-history').append(entry); }
}
function renderQuantitative(summary, others) {
  $('quantitative-scope').textContent = '현재 불러온 기록 중 해당 사번으로 제출한 8단계 완료 ' + summary.games + '판 · ' + summary.absolute.count + '개 단계 기준' + (history.length < detail.relatedStarts ? ' · 일부 기록 조회 중' : '');
  $('quantitative-metrics').replaceChildren();
  const range = (low, high, unit) => low == null || high == null ? '—' : decimal(low, 3) + '~' + decimal(high, 3) + unit;
  for (const [label, value] of [
    ['평균 싱크로율', decimal(summary.accuracy.mean) + (summary.accuracy.mean == null ? '' : '%')],
    ['싱크로율 표준편차', decimal(summary.accuracy.std) + (summary.accuracy.std == null ? '' : '%p')],
    ['평균 시간 오차', decimal(summary.absolute.mean, 3) + (summary.absolute.mean == null ? '' : 'ms')],
    ['중앙값 시간 오차', decimal(summary.absolute.median, 3) + (summary.absolute.median == null ? '' : 'ms')],
    ['전후 오차 표준편차', decimal(summary.signed.std, 3) + (summary.signed.std == null ? '' : 'ms')],
    ['오차 중앙 80% 범위', range(summary.absolute.p10, summary.absolute.p90, 'ms')],
    ['작은 중앙값 반복', number(summary.medianPatternGames) + '판'],
    ['낮은 편차 반복', number(summary.uniformPatternGames) + '판']
  ]) { const box = el('article'); box.append(el('span', label), el('strong', value)); $('quantitative-metrics').append(box); }
  const targetIndex = history.findIndex(g => g.coinId === selected.coinId);
  $('quantitative-context').textContent = '대표 기록 ' + number(selected.score) + '점 · 평균 ' + decimal(selected.accuracy) + '%. ' + (targetIndex < 0 ? '해당 판은 아직 조회되지 않아 달성 시도 순번을 계산하지 않았습니다.' : '조회된 연결 브라우저 기록의 ' + (targetIndex + 1) + '번째 시작입니다. 본인만의 실제 도전 횟수와 다를 수 있습니다.') + ' 다른 사번 등록 ' + (others.complete ? '' : '최소 ') + number(others.count) + '회 · ' + number(detail.otherSubmittedIds ?? others.ids) + '개 사번은 참고용입니다.';
  $('quantitative-stages').replaceChildren();
  for (const row of summary.byStage) {
    const line = el('tr');
    for (const value of [row.stage + '단계 / ' + row.absolute.count + '개', decimal(row.accuracy.mean) + (row.accuracy.mean == null ? '' : '%'), decimal(row.accuracy.std) + (row.accuracy.std == null ? '' : '%p'), decimal(row.absolute.mean, 3), decimal(row.absolute.median, 3), decimal(row.signed.std, 3), range(row.absolute.min, row.absolute.max, 'ms'), range(row.periods.min, row.periods.max, 'ms')]) line.append(el('td', value));
    $('quantitative-stages').append(line);
  }
}
function otherRegistrationSummary() {
  if (detail.otherSubmissions != null && Array.isArray(detail.otherRegistrations)) return { count: detail.otherSubmissions, ids: detail.otherSubmittedIds, rows: detail.otherRegistrations, complete: true };
  const grouped = new Map();
  for (const game of history) {
    if (!game.submittedAt || !game.employee || game.employee === selected.employee) continue;
    const row = grouped.get(game.employee) || { employee: game.employee, registrations: 0, bestSubmittedScore: null, lastSubmittedAt: null };
    row.registrations++; if (game.score != null && (row.bestSubmittedScore == null || game.score > row.bestSubmittedScore)) row.bestSubmittedScore = game.score;
    if (!row.lastSubmittedAt || Date.parse(game.submittedAt) > Date.parse(row.lastSubmittedAt)) row.lastSubmittedAt = game.submittedAt;
    grouped.set(game.employee, row);
  }
  const rows = Array.from(grouped.values()).sort((a, b) => b.registrations - a.registrations || a.employee.localeCompare(b.employee));
  return { count: rows.reduce((sum, row) => sum + row.registrations, 0), ids: rows.length, rows, complete: history.length >= detail.relatedStarts };
}
function drawChart(id, rows, field, title, maximum) {
  const container = $(id); container.replaceChildren();
  if (!rows.length) { container.append(el('p', '표시할 완료 기록이 없습니다.', 'muted')); return; }
  const ns = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attributes = {}, text) => { const node = document.createElementNS(ns, tag); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); if (text !== undefined) node.textContent = text; return node; };
  const width = Math.max(280, container.clientWidth || 800), right = width - 16, plotWidth = right - 58;
  const svg = svgEl('svg', { viewBox: '0 0 ' + width + ' 190', role: 'img', 'aria-label': title + ', 관측된 완료 기록의 변화' });
  svg.append(svgEl('text', { x: 54, y: 20, class: 'chart-title' }, title));
  for (const fraction of [0, .5, 1]) { const y = 152 - fraction * 112; svg.append(svgEl('line', { x1: 58, y1: y, x2: right, y2: y, class: 'grid' }), svgEl('text', { x: 50, y: y + 4, 'text-anchor': 'end', class: 'axis-label' }, number(maximum * fraction))); }
  const points = rows.map((r, i) => ({ record: r, x: 58 + (rows.length > 1 ? i / (rows.length - 1) : .5) * plotWidth, y: 152 - Math.max(0, Math.min(1, Number(r[field]) / maximum)) * 112 })).filter(p => p.record[field] != null && Number.isFinite(Number(p.record[field])) && Number.isFinite(p.y));
  if (points.length > 1) svg.append(svgEl('path', { d: points.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' '), class: 'line' }));
  for (const point of points) { const circle = svgEl('circle', { cx: point.x, cy: point.y, r: rows.length > 80 ? 2 : 3.5, class: point.record.submittedByTarget ? 'point-own' : 'point-unsaved' }); circle.append(svgEl('title', {}, kst(point.record.createdAt) + ' · ' + decimal(point.record[field]) + (point.record.submittedByTarget ? ' · 해당 사번 제출' : ' · 미제출'))); svg.append(circle); }
  svg.append(svgEl('text', { x: 58, y: 178, class: 'axis-label' }, '이전'), svgEl('text', { x: right, y: 178, 'text-anchor': 'end', class: 'axis-label' }, '이후'));
  container.append(svg);
}
function checkGame(game) {
  let sumHundredths = 0, streak = 0, combo = 0, perfects = 0, stageMismatch = false, clockMismatch = false;
  for (const s of game.stages || []) {
    sumHundredths += Math.round(Number(s.accuracy) * 100);
    streak = s.accuracy >= 90 ? streak + 1 : 0; combo = Math.max(combo, streak); if (s.accuracy === 100) perfects++;
    if (s.signedErrorMs == null || !(s.periodMs > 0)) { stageMismatch = true; continue; }
    const a = s.signedErrorMs * 2 * Math.PI / s.periodMs, distance = Math.hypot(392 * Math.sin(a), 132 * Math.sin(2 * a));
    const expected = distance <= 7 ? 100 : distance <= 26 ? Math.min(99.99, Math.round((100 - (distance - 7) * 10 / 19) * 100) / 100) : Math.max(0, Math.min(89.99, Math.round(90 * (392 - distance) / 366 * 100) / 100));
    if (Math.abs(expected - s.accuracy) > .011) stageMismatch = true;
    if (s.elapsedMs < 0 || (s.serverMs != null && s.elapsedMs > s.serverMs + 251)) clockMismatch = true;
  }
  const score = Math.floor((sumHundredths + 5) / 10) + (combo ? 100 * 2 ** (combo - 1) : 0) + 500 * perfects;
  return { scoreMismatch: stageMismatch || game.score == null || score !== Number(game.score), clockMismatch };
}
$('note-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!selected || !detail || noteSaving) return;
  const run = detailRun, employee = selected.employee;
  noteSaving = true; $('save-note').disabled = true; $('note-message').textContent = '검토 메모를 저장하고 있습니다…';
  try {
    const saved = await api('note', { employee, status: $('note-status').value, note: $('note-text').value, version: detail.review.version });
    if (run !== detailRun) return;
    detail.review = saved; detail.noteHistory = [{ ...saved, createdAt: saved.updatedAt, author: operator }, ...(detail.noteHistory || [])].slice(0, 20);
    for (const row of records) if (row.employee === employee) { row.reviewStatus = saved.status; row.note = saved.note; row.noteVersion = saved.version; row.noteAuthor = operator; }
    $('note-message').textContent = '저장했습니다. 점수와 순위는 변경하지 않았습니다.'; renderDetail(); renderRows();
  } catch (error) { if (run === detailRun) $('note-message').textContent = error.message; }
  finally { noteSaving = false; $('save-note').disabled = false; }
});
(async () => { try { const data = await api('session'); showApp(data.operator); await loadSnapshot(); } catch (error) { if (error.code !== 'ADMIN_LOGIN_REQUIRED') $('login-message').textContent = error.message; } })();
$('export-cancel').addEventListener('click', () => exportController?.abort());
$('export-xlsx').addEventListener('click', async () => {
  if (exportController || !operator) return;
  const controller = new AbortController(); exportController = controller;
  const active = () => !controller.signal.aborted && !!operator;
  const status = text => { if (active()) $('export-status').textContent = text; };
  $('export-xlsx').disabled = true; $('export-cancel').hidden = false; $('export-setup').hidden = true;
  let games = [], people = [];
  try {
    status('전체 기록 집계를 확인하고 있습니다…');
    const meta = await api('export', undefined, { kind: 'meta' }, controller.signal);
    if (!active()) return;
    if (!meta.asOf || !meta.event?.slug || !Number.isInteger(Number(meta.startedGames))) throw Error('전체 집계 응답을 확인하지 못했습니다.');
    async function load(kind, target, total) {
      let after = null; const seen = new Set();
      do {
        if (!active()) throw Error('다운로드를 취소했습니다.');
        const params = { kind, asOf: meta.asOf }; if (after !== null) params.after = after;
        const page = await api('export', undefined, params, controller.signal);
        if (Date.parse(page.asOf) !== Date.parse(meta.asOf) || !Array.isArray(page.rows)) throw Error('추출 기준시각 또는 페이지 응답이 다릅니다. 다시 내려받아 주세요.');
        target.push(...page.rows);
        if (target.length > Number(total)) throw Error('전체 집계와 기록 수가 다릅니다. 다시 내려받아 주세요.');
        status((kind === 'people' ? '참가자' : '게임·단계') + ' 기록 조회 중 · ' + number(target.length) + ' / ' + number(total));
        if (!page.hasMore) break;
        if (!page.rows.length || !page.cursor || seen.has(page.cursor)) throw Error('페이지 조회가 중복되었습니다. 다시 내려받아 주세요.');
        seen.add(page.cursor); after = page.cursor;
      } while (true);
    }
    await load('people', people, meta.participants);
    await load('games', games, meta.startedGames);
    if (!active()) return;
    status('전체 이력으로 검수 등급을 계산하고 엑셀을 만들고 있습니다…');
    await new Promise(resolve => setTimeout(resolve, 20));
    const sheets = BlackholeExport.build(meta, people, games, checkGame);
    const file = await BlackholeXlsx.create(sheets, (name, rows) => status(name + ' 시트 작성 중 · ' + number(rows) + '행'), () => !active());
    if (!active()) return;
    const link = document.createElement('a'), url = URL.createObjectURL(file);
    link.href = url; link.download = '무궁무진_전체기록_' + meta.event.slug + '_' + new Date(meta.asOf).toISOString().replace(/[:.]/g, '-') + '.xlsx';
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    status('엑셀 다운로드를 시작했습니다. 참가자 ' + number(people.length) + '명 · 게임 ' + number(games.length) + '판 · 단계 ' + number(meta.stages) + '개 · 6개 시트');
  } catch (error) {
    if (operator) {
      $('export-status').textContent = controller.signal.aborted ? '다운로드를 취소했습니다. 파일은 생성하지 않았습니다.' : error.code === 'ADMIN_EXPORT_SETUP_REQUIRED' ? '엑셀 내보내기 SQL 설치가 필요합니다. 아래 안내대로 한 번만 실행해 주세요.' : error.message;
      $('export-setup').hidden = error.code !== 'ADMIN_EXPORT_SETUP_REQUIRED';
    }
  } finally {
    games = []; people = []; if (exportController === controller) exportController = null;
    $('export-xlsx').disabled = false; $('export-cancel').hidden = true;
  }
});

