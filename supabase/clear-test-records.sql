-- Clears only the expired test event. Official events and keyword functions are untouched.
begin;
do $clear_test$
declare v_event uuid;
begin
 select id into v_event from blackhole.events
 where slug='mugung-mujin-test' and title like '%테스트%' and ends_at<=clock_timestamp()
 for update;
 if v_event is null then raise exception 'Expired test event was not found. Nothing was deleted.'; end if;
 update blackhole.events set status='closed' where id=v_event;
 delete from blackhole.best_scores where event_id=v_event;
 delete from blackhole.nicknames where event_id=v_event;
 delete from blackhole.stages s using blackhole.coins c where s.coin_id=c.id and c.event_id=v_event;
 delete from blackhole.coins where event_id=v_event;
end;
$clear_test$;
select e.slug,e.status,
 (select count(*) from blackhole.best_scores b where b.event_id=e.id) as scoreboard_rows,
 (select count(*) from blackhole.coins c where c.event_id=e.id) as attempts,
 (select count(*) from blackhole.nicknames n where n.event_id=e.id) as nicknames
from blackhole.events e where e.slug='mugung-mujin-test';
commit;
