-- Official launch: 2026-12-03 06:30 through 2026-12-18 23:59, Asia/Seoul.
-- ends_at is exclusive, so 2026-12-19 00:00 includes the entire final minute.
-- No test records, nicknames or keyword functions are deleted or changed.
begin;
do $launch$
declare
 e blackhole.events;
 v_start timestamptz:='2026-12-03 06:30:00+09';
 v_end timestamptz:='2026-12-19 00:00:00+09';
begin
 select * into e from blackhole.events where slug='mugung-mujin-2026-official' for update;
 if not found then
  insert into blackhole.events(slug,title,status,starts_at,ends_at,require_employee_roster,rules_version)
  values('mugung-mujin-2026-official','무궁무진 블랙홀 오픈 이벤트','active',v_start,v_end,false,1);
 elsif exists(select 1 from blackhole.coins where event_id=e.id) then
  if e.starts_at is distinct from v_start or e.ends_at is distinct from v_end then
   raise exception 'Official event already has records. Schedule was not changed.';
  end if;
  -- Keep an event with records intact, including any manual closure.
 else
  update blackhole.events set title='무궁무진 블랙홀 오픈 이벤트',status='active',
   starts_at=v_start,ends_at=v_end where id=e.id;
 end if;
end;
$launch$;
select slug,title,status,
 starts_at at time zone 'Asia/Seoul' as opens_kst,
 ends_at at time zone 'Asia/Seoul' as closes_exclusive_kst,
 (select count(*) from blackhole.best_scores b where b.event_id=e.id) as official_participants
from blackhole.events e where slug='mugung-mujin-2026-official';
commit;
