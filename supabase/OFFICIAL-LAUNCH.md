# 공식 이벤트 전환

- 시작: 2026년 12월 3일 오전 6시 30분, 한국시간
- 마감: 2026년 12월 18일 밤 11시 59분까지, 한국시간
- DB 종료 경계: 12월 19일 0시 미만
- 공식 EVENT_SLUG: mugung-mujin-2026-official

## 적용 순서

1. 기존 Supabase 프로젝트 SQL Editor에서 go-live.sql 전체를 실행합니다. 새 공식 이벤트를 설정하고, 종료된 mugung-mujin-test의 점수·도전·닉네임 기록을 삭제합니다. 이 삭제는 공식 이벤트와 닉네임 키워드 풀에는 적용되지 않습니다. 이미 실행한 경우에도 같은 이벤트를 중복 생성하지 않습니다. 공식 도전 기록이 있는 이벤트의 일정은 변경하지 않습니다.
2. Vercel blackhole 프로젝트의 Production 환경변수 EVENT_SLUG를 mugung-mujin-2026-official로 변경합니다. SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RATE_LIMIT_SECRET은 유지합니다.
3. Production을 재배포하고 Ready 상태를 확인합니다.
4. 게임의 /api/game?action=config를 확인합니다. title은 무궁무진 블랙홀 오픈 이벤트, startsAt은 2026-12-02T21:30:00Z, endsAt은 2026-12-18T15:00:00Z와 같은 시각이어야 합니다. UTC 표기이므로 한국시간과 9시간 차이가 납니다.
5. 오픈 전에는 configured:true, accepting:false가 정상입니다. 시작 시각 이후에는 accepting:true가 되어야 합니다. 종료 경계부터는 accepting:false로 접수가 차단됩니다.

공식 순위는 별도 이벤트 ID로 집계되므로 테스트 점수가 섞이지 않습니다. clear-test-records.sql은 테스트 기록 삭제만 별도로 실행할 때 사용합니다. 삭제 전 테스트 기록을 보관하려면 해당 테이블을 먼저 내보내세요. 참가자의 공식 최고점과 닉네임도 새 이벤트 기준으로 저장됩니다. 테스트에서 확정한 닉네임은 공식 이벤트에서 새로 선택합니다. 서버의 닉네임 생성 함수와 추가한 키워드 풀은 변경하지 않습니다.

## 시상 명단

마감 후 export-official-top100.sql을 실행해 CSV로 내보냅니다. 사번 원문은 관리자용으로만 조회하며 공개 스코어보드에는 마스킹 사번이 표시됩니다. 동점 정렬은 점수, 싱크로율 합계, 달성 시각, 코인 ID 순으로 기존 규칙을 유지합니다.

SQL 파일 준비와 GitHub 업로드만으로 운영 DB나 Vercel 환경변수는 변경되지 않습니다. 위 두 설정을 실제 계정에 적용해야 전환이 완료됩니다.
