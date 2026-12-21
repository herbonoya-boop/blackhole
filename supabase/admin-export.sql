-- Run once in Supabase SQL Editor after admin-console.sql. Read-only export RPC.
-- Does not delete records or change scores, ranking, nicknames or review decisions.
begin;
create or replace function public.bh_admin_export(
 p_admin_id uuid,p_slug text,p_kind text default 'meta',p_after text default null,p_as_of timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e blackhole.events; at_time timestamptz:=coalesce(p_as_of,statement_timestamp()); result jsonb;
begin
 perform blackhole.assert_admin(p_admin_id);
 if p_kind is null or p_kind not in ('meta','people','games') or at_time>statement_timestamp()+interval '1 minute'
  or (p_after is not null and (p_as_of is null or length(p_after)>40)) then raise exception 'INVALID_REQUEST'; end if;
 select * into e from blackhole.events where slug=p_slug;
 if e.id is null then raise exception 'INVALID_REQUEST'; end if;
 if p_kind='meta' then
  if p_after is not null then raise exception 'INVALID_REQUEST'; end if;
  select jsonb_build_object('asOf',at_time,'event',jsonb_build_object('slug',e.slug,'title',e.title,'status',e.status,'startsAt',e.starts_at,'endsAt',e.ends_at),
   'startedGames',count(*),'completedGames',count(*) filter(where completed_at<=at_time),
   'submittedGames',count(*) filter(where submitted_at<=at_time),
   'participants',count(distinct employee_id) filter(where submitted_at<=at_time),
   'browserGroups',count(distinct token_hash),
   'stages',(select count(*) from blackhole.stages s join blackhole.coins c on c.id=s.coin_id where c.event_id=e.id and c.created_at<=at_time and s.started_at<=at_time),
   'rankedPeople',(select count(*) from blackhole.best_scores b where b.event_id=e.id and b.achieved_at<=at_time)) into result
  from blackhole.coins where event_id=e.id and created_at<=at_time;
 elsif p_kind='people' then
  if p_after is not null and p_after !~ '^[A-Za-z0-9_-]{1,30}$' then raise exception 'INVALID_REQUEST'; end if;
  with ranked as materialized (
   select b.*,row_number() over(order by score desc,sum_accuracy desc,achieved_at,coin_id) rank
   from blackhole.best_scores b where event_id=e.id and achieved_at<=at_time
  ), ids as (
   select distinct employee_id from blackhole.coins where event_id=e.id and submitted_at<=at_time
  ), page as (select employee_id from ids where p_after is null or employee_id collate "C">p_after collate "C" order by employee_id collate "C" limit 201),
  chosen as (select employee_id from page order by employee_id collate "C" limit 200), rows as (
   select i.employee_id as employee,b.coin_id as "coinId",b.rank,b.score,round(b.sum_accuracy/8,2) accuracy,
    b.max_combo combo,b.perfect_count perfects,b.achieved_at as "achievedAt",blackhole.public_nickname(e.id,i.employee_id) nickname,
    coalesce(n.status,'unreviewed') as "reviewStatus",coalesce(n.note,'') note,n.version as "noteVersion",n.updated_at as "noteUpdatedAt",u.display_name as "noteAuthor"
   from chosen i left join ranked b on b.employee_id=i.employee_id
   left join blackhole.admin_notes n on n.event_id=e.id and n.employee_id=i.employee_id
   left join blackhole.admin_users u on u.user_id=n.actor_id
  ) select jsonb_build_object('asOf',at_time,'rows',coalesce((select jsonb_agg(to_jsonb(rows) order by employee collate "C") from rows),'[]'::jsonb),
   'hasMore',(select count(*)>200 from page),'cursor',(select employee_id from chosen order by employee_id collate "C" desc limit 1)) into result;
 else
  if p_after is not null and p_after !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'INVALID_REQUEST'; end if;
  with page as (select c.* from blackhole.coins c where event_id=e.id and created_at<=at_time and (p_after is null or id>p_after::uuid) order by id limit 201),
  chosen as (select * from page order by id limit 200), rows as (
   select c.id as "coinId",c.employee_id employee,md5(c.event_id::text||':'||c.token_hash) as "browserGroup",
    c.created_at as "createdAt",c.expires_at as "expiresAt",c.completed_at as "completedAt",c.submitted_at as "submittedAt",
    c.score,c.sum_accuracy as "sumAccuracy",round(c.sum_accuracy/8,2) accuracy,c.max_combo combo,c.perfect_count perfects,
    coalesce((select jsonb_agg(jsonb_build_object('stage',s.stage,'accuracy',s.accuracy,'phaseOffset',s.phase_offset,
     'periodMs',s.period_ms,'elapsedMs',s.elapsed_ms,'startedAt',s.started_at,'completedAt',s.completed_at,'isPerfect',s.is_perfect,
     'serverMs',extract(epoch from(s.completed_at-s.started_at))*1000,
     'signedErrorMs',case when s.elapsed_ms is not null and s.period_ms>0 then
      ((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi()-round(((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi())::numeric)::double precision)*s.period_ms/2 end)
     order by s.stage) from blackhole.stages s where s.coin_id=c.id and s.started_at<=at_time),'[]'::jsonb) stages
   from chosen c
  ) select jsonb_build_object('asOf',at_time,'rows',coalesce((select jsonb_agg(to_jsonb(rows) order by "coinId") from rows),'[]'::jsonb),
   'hasMore',(select count(*)>200 from page),'cursor',(select id::text from chosen order by id desc limit 1)) into result;
 end if;
 return result;
end;
$$;
revoke all on function public.bh_admin_export(uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.bh_admin_export(uuid,text,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
