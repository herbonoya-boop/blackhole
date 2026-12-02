-- Run as administrator after event closure. Contains full employee IDs for prizes.
select row_number() over(order by b.score desc,b.sum_accuracy desc,b.achieved_at,b.coin_id) as rank,
 b.employee_id,n.nickname,b.score,round(b.sum_accuracy/8,2) as average_accuracy,
 b.max_combo,b.perfect_count,b.achieved_at at time zone 'Asia/Seoul' as achieved_kst,b.coin_id
from blackhole.best_scores b
join blackhole.events e on e.id=b.event_id
left join blackhole.nicknames n on n.event_id=b.event_id and n.employee_id=b.employee_id and n.confirmed
where e.slug='mugung-mujin-2026-official' and b.achieved_at>=e.starts_at and b.achieved_at<e.ends_at
order by b.score desc,b.sum_accuracy desc,b.achieved_at,b.coin_id
limit 100;
