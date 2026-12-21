(function(root) {
  'use strict';
  const Risk=typeof module!=='undefined'&&module.exports?require('./risk.js'):root.BlackholeRisk;
  const statuses={unreviewed:'미검토',followup:'추가 확인',normal:'정상 확인',automation_confirmed:'조작 확인 메모',withdrawal_confirmed:'철회 확인 메모'};
  function kst(value){return value && Number.isFinite(Date.parse(value))?new Date(Date.parse(value)+9*3600000).toISOString().replace('T',' ').replace('Z','')+' KST':null;}
  function build(meta, people, games, verifyGame) {
    const ids=new Set(),employees=new Set(),byPerson=new Map(),byBrowser=new Map();let stages=0,completed=0,submitted=0;
    for(const g of games){
      if(ids.has(g.coinId))throw Error('게임 기록이 중복되었습니다. 다시 내려받아 주세요.'); ids.add(g.coinId);
      stages+=(g.stages||[]).length;if(g.completedAt)completed++;
      if(g.submittedAt){submitted++;if(!g.employee)throw Error('사번이 없는 제출 기록을 발견했습니다.');if(!byPerson.has(g.employee))byPerson.set(g.employee,[]);byPerson.get(g.employee).push({...g,submittedByTarget:true});}
      if(!byBrowser.has(g.browserGroup))byBrowser.set(g.browserGroup,[]);byBrowser.get(g.browserGroup).push(g);
    }
    for(const p of people){if(employees.has(p.employee))throw Error('참가자 기록이 중복되었습니다.');employees.add(p.employee);}
    if(games.length!==Number(meta.startedGames)||people.length!==Number(meta.participants)||stages!==Number(meta.stages)||submitted!==Number(meta.submittedGames)||completed!==Number(meta.completedGames)||byBrowser.size!==Number(meta.browserGroups)||byPerson.size!==people.length||Number(meta.rankedPeople)!==people.filter(p=>p.rank!=null).length||[...byPerson.keys()].some(e=>!employees.has(e)))throw Error('전체 집계와 내려받은 기록 수가 다릅니다. 기록이 변경되었을 수 있으니 다시 내려받아 주세요.');
    const analyzed=people.map(p=>{
      const own=(byPerson.get(p.employee)||[]).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.coinId.localeCompare(b.coinId));
      const browsers=new Set(own.map(g=>g.browserGroup)),related=[...browsers].flatMap(b=>byBrowser.get(b)),others=related.filter(g=>g.submittedAt&&g.employee!==p.employee);
      const representative=own.find(g=>g.coinId===p.coinId),measured=(representative?.stages||[]).filter(s=>s.completedAt&&s.signedErrorMs!=null);
      const abs=measured.map(s=>Math.abs(s.signedErrorMs));
      const record={...p,ownSubmissions:own.length,relatedStarts:related.length,relatedCompleted:related.filter(g=>g.completedAt).length,measuredStages:measured.length,meanErrorMs:Risk.statistics(abs).mean,sub011MsStages:abs.filter(v=>v<=.11).length,subHalfMsStages:abs.filter(v=>v<=.5).length};
      const grade=Risk.gradeRecord(record,{history:own,complete:true,verifyGame}),quant=Risk.summarizeHistory(record,own);
      return {record,grade,quant,own,browsers,others,representative};
    }).sort((a,b)=>(a.record.rank??Infinity)-(b.record.rank??Infinity)||a.record.employee.localeCompare(b.record.employee));
    const headers=['순위','사번(전체)','닉네임','최고 점수','최고 기록 평균 싱크로율(%)','최대 콤보','퍼펙트 수','조작가능성 등급','등급 근거','검토 상태','검토 메모','검토자','메모 수정시각(KST)','사번 제출 횟수','연결 브라우저 시작 횟수','연결 브라우저 완료 횟수','연결 브라우저 수','다른 사번 등록 횟수','다른 등록 사번 수','분석 대상 완료 판 수','전체 제출 단계 평균 싱크로율(%)','싱크로율 표준편차(%p)','평균 절대 오차(ms)','중앙값 절대 오차(ms)','부호 포함 오차 표준편차(ms)','절대 오차 P10(ms)','절대 오차 P90(ms)','작은 중앙값 반복 판 수','낮은 편차 반복 판 수','최고 기록 게임 ID','최고 기록 달성시각(KST)','최고점 달성 제출 순번','첫 제출 게임 시작시각(KST)','마지막 제출시각(KST)'];
    const row=a=>{const {record:p,grade:g,quant:q,own,browsers,others}=a;return [p.rank,p.employee,p.nickname,p.score,p.accuracy,p.combo,p.perfects,g.label,g.reason,statuses[p.reviewStatus]||p.reviewStatus,p.note,p.noteAuthor,kst(p.noteUpdatedAt),own.length,p.relatedStarts,p.relatedCompleted,browsers.size,others.length,new Set(others.map(g=>g.employee)).size,q.games,q.accuracy.mean,q.accuracy.std,q.absolute.mean,q.absolute.median,q.signed.std,q.absolute.p10,q.absolute.p90,q.medianPatternGames,q.uniformPatternGames,p.coinId,kst(p.achievedAt),a.representative?own.indexOf(a.representative)+1:null,kst(own[0]?.createdAt),kst(own.map(g=>g.submittedAt).sort().at(-1))];};
    const index=new Map(analyzed.map(a=>[a.record.employee,a]));
    const chronological=[...games].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||a.coinId.localeCompare(b.coinId));
    const summary=[['이벤트',meta.event.title],['이벤트 식별자',meta.event.slug],['이벤트 상태',meta.event.status],['이벤트 시작(KST)',kst(meta.event.startsAt)],['이벤트 종료·미포함(KST)',kst(meta.event.endsAt)],['추출 기준시각(KST)',kst(meta.asOf)],['총 참여횟수(시작 게임)',games.length],['완료 게임 수',completed],['제출 게임 수',submitted],['총 참여인원(제출한 서로 다른 사번)',people.length],['순위 등록 인원',Number(meta.rankedPeople)],['관측 브라우저 그룹 수',byBrowser.size],['전체 단계 기록 수',stages],['TOP 100 인원',analyzed.filter(a=>a.record.rank>=1&&a.record.rank<=100).length],['참여인원 해석','사번 미등록 이용자의 실제 인원과 실제 동시 접속 인원은 알 수 없습니다.'],['순위 기준','best_scores의 점수 내림차순 → 합산 싱크로율 내림차순 → 달성시각 → 게임 ID. 동점도 고유 순번.'],['검수 해석','조작가능성 등급은 전체 제출 이력 기반 검토 우선순위입니다. 확정 판정·실격 여부는 별도 검토가 필요합니다.'],['시점 해석','기준시각까지 생성한 해당 이벤트 기록 전체를 조회합니다. 이벤트 기간 외 기록도 원본에 포함합니다. 추출 중 수정·삭제가 없을 때 완전한 집계입니다.']];
    const definitions=[
      ['사번 제출 횟수','해당 사번으로 제출 완료된 게임 수. 다른 기기 연습·미제출 플레이를 포함한 실제 개인 시도 횟수는 알 수 없음.'],
      ['연결 브라우저 시작·완료','해당 사번의 제출 게임이 있는 브라우저 그룹의 모든 게임. 공용 PC의 다른 사람 플레이도 포함될 수 있음.'],
      ['다른 사번 등록 횟수','연결 브라우저에서 다른 사번으로 제출한 완료 게임 수. 단순 입력·취소·실패·반복 클릭은 아님. 단독으로 등급을 올리지 않음.'],
      ['최고점 달성 제출 순번','해당 사번의 제출 게임을 시작시각 순으로 나열한 순번. 실제 연습 횟수가 아님.'],
      ['오차·싱크로율 통계','해당 사번으로 제출한 8단계 완료 게임만 사용. 평균·중앙값·P10·P90은 절대 시간 오차, 시간 표준편차는 부호 포함 오차.'],
      ['시간 원본','phaseOffset(rad), periodMs(ms), elapsedMs(ms)는 저장 값. signedErrorMs는 저장 값으로 계산한 가장 가까운 중앙 통과시각 대비 전(-)·후(+) 오차. 서버 시간과 클라이언트 경과시간은 동일한 측정원이 아님.'],
      ['양호','운영자 정상 확인 또는 현재 확인 범위에 강한 이상 신호 없음. 모든 자동화가 없음을 보증하지 않음.'],
      ['보통','강한 이상 신호는 없으나 자료 제한. 적은 플레이·고득점만으로 의심 처리하지 않음.'],
      ['의심','6단계 이상 0.5ms 이하 오차인 판, 또는 여러 속도에서 정밀한 입력이 최소 3판 반복.'],
      ['위험','8단계 모두 0.11ms 이하, 6단계 이상 0.5ms 이하인 판이 2판 이상, 여러 속도에서 1ms·0.2도 이내 입력이 최소 3판 반복, 점수·시간 모순 등.'],
      ['심각','운영자 조작 확인 메모 또는 극단적 정밀도·점수·시간 모순이 여러 판 반복. 데이터·서버 오류 가능성도 검토.'],
      ['여러 속도 반복','판마다 6단계 이상 ≤2ms 및 ≤0.4도, 판 전체 최대 오차 ≤5ms, 3판 이상이면 의심. ≤1ms·≤0.2도, 전체 ≤3ms가 3판이면 위험. 해당 단계가 3개 이상 속도 구간·주기비 1.10 이상.'],
      ['중앙값 반복','3판 이상 각각 싱크로율 평균 ≥99%, 절대 오차 평균 ≤2ms·중앙값 ≤1ms·P90 ≤3ms·위상 P90 ≤0.55도. 3속도 구간·주기비 ≥1.10.'],
      ['낮은 편차 반복','3판 이상 각각 싱크로율 평균 ≥99%, 부호 포함 오차 표준편차 ≤0.25ms·평균 및 중앙값 ≤3ms·P90 ≤3.5ms·위상 P90 ≤0.65도. 3속도 구간·주기비 ≥1.10.'],
      ['관측 분포','P10~P90은 관측값 중앙 80% 범위이며 통계적 신뢰구간이 아님.'],
      ['브라우저 그룹','이벤트별 가명화 그룹 ID. 실제 기기·사람 고유 ID가 아님. 원본 인증 토큰·네트워크 해시는 내보내지 않음.'],
      ['내보내기 버전','2026-12-21 / risk.js 기준. 메모는 저장 상태, 등급은 추출 시점 계산 결과. 삭제된 과거 기록은 복구·포함할 수 없음.']
    ];
    return [
      {name:'전체 현황',headers:['항목','값'],widths:[44,110],*rows(){yield*summary;}},
      {name:'TOP 100',headers,*rows(){for(const a of analyzed)if(a.record.rank>=1&&a.record.rank<=100)yield row(a);}},
      {name:'전체 참가자',headers,*rows(){for(const a of analyzed)yield row(a);}},
      {name:'게임 원본',headers:['게임 ID','사번(미제출은 비어있음)','현재 순위','브라우저 그룹(가명)','상태','점수','합산 싱크로율','평균 싱크로율(%)','최대 콤보','퍼펙트 수','생성시각(KST)','완료시각(KST)','제출시각(KST)','만료시각(KST)','단계 기록 수','최고기록 여부','등급(사번 전체 이력)'],*rows(){for(const g of chronological){const p=index.get(g.employee);yield [g.coinId,g.employee,p?.record.rank,g.browserGroup,g.submittedAt?'제출':g.completedAt?'완료·미제출':'미완료',g.score,g.sumAccuracy,g.accuracy,g.combo,g.perfects,kst(g.createdAt),kst(g.completedAt),kst(g.submittedAt),kst(g.expiresAt),g.stages.length,p?.record.coinId===g.coinId,p?.grade.label];}}},
      {name:'단계 원본',headers:['게임 ID','사번','브라우저 그룹(가명)','단계','싱크로율(%)','퍼펙트','시작 위상(rad)','주기(ms)','입력 경과시간(ms)','서버 경과시간(ms)','부호 포함 중앙 오차(ms)','절대 중앙 오차(ms)','시작시각(KST)','완료시각(KST)'],*rows(){for(const g of chronological)for(const s of g.stages)yield [g.coinId,g.employee,g.browserGroup,s.stage,s.accuracy,s.isPerfect,s.phaseOffset,s.periodMs,s.elapsedMs,s.serverMs,s.signedErrorMs,s.signedErrorMs==null?null:Math.abs(s.signedErrorMs),kst(s.startedAt),kst(s.completedAt)];}},
      {name:'지표 및 등급 설명',headers:['지표','정의 및 해석'],widths:[32,120],*rows(){yield*definitions;}}
    ];
  }
  const api={build,kst};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BlackholeExport=api;
})(globalThis);
