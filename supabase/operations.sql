-- Official schedule and setup: run open-official-event.sql first.
-- Award export with nicknames: export-official-top100.sql.

-- Optionally import the eligible employee roster before enabling this switch.
-- insert into blackhole.employees(event_id,employee_id)
-- select id,'000001' from blackhole.events where slug='mugung-mujin-2026-official';
-- update blackhole.events set require_employee_roster=true where slug='mugung-mujin-2026-official';

-- Close the event manually. Automatic cut-off also uses ends_at on the server.
-- update blackhole.events set status='closed' where slug='mugung-mujin-2026-official';

-- Full employee IDs are available only here, never in the public leaderboard.
-- Run after event closure and export the result as CSV for the prize recipients.
select row_number() over(order by b.score desc,b.sum_accuracy desc,b.achieved_at,b.coin_id) as rank,
  b.employee_id,b.score,round(b.sum_accuracy/8,2) as average_accuracy,
  b.max_combo,b.perfect_count,b.achieved_at,b.coin_id
from blackhole.best_scores b join blackhole.events e on e.id=b.event_id
where e.slug='mugung-mujin-2026-official'
order by b.score desc,b.sum_accuracy desc,b.achieved_at,b.coin_id
limit 100;

-- Audit the eight timings for a suspicious coin before awarding prizes.
-- select * from blackhole.stages where coin_id='COIN_UUID' order by stage;
