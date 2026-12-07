-- One-time atomic installation and operator allowlist. No game/ranking changes.
begin;
-- Install once in Supabase SQL Editor. Safe to rerun.
-- Does not change gameplay, rankings, nickname functions, or existing review decisions.

create table if not exists blackhole.admin_users (
 user_id uuid primary key,
 display_name text not null check(length(display_name) between 1 and 80),
 enabled boolean not null default true,
 created_at timestamptz not null default clock_timestamp()
);
create table if not exists blackhole.admin_notes (
 event_id uuid not null references blackhole.events(id),
 employee_id text not null,
 status text not null check(status in ('unreviewed','followup','normal','automation_confirmed','withdrawal_confirmed')),
 note text not null default '' check(length(note)<=4000),
 version integer not null default 1,
 actor_id uuid not null references blackhole.admin_users(user_id),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(event_id,employee_id)
);
create table if not exists blackhole.admin_note_history (
 id bigint generated always as identity primary key,
 event_id uuid not null references blackhole.events(id),
 employee_id text not null,
 status text not null,
 note text not null,
 version integer not null,
 actor_id uuid not null references blackhole.admin_users(user_id),
 created_at timestamptz not null default clock_timestamp()
);
alter table blackhole.admin_users enable row level security;
alter table blackhole.admin_notes enable row level security;
alter table blackhole.admin_note_history enable row level security;
revoke all on blackhole.admin_users,blackhole.admin_notes,blackhole.admin_note_history from public,anon,authenticated,service_role;

create or replace function blackhole.assert_admin(p_admin_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare name text;
begin
 select display_name into name from blackhole.admin_users where user_id=p_admin_id and enabled;
 if name is null then raise exception 'ADMIN_FORBIDDEN'; end if;
 return name;
end;
$$;
create or replace function public.bh_admin_identity(p_admin_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('name',blackhole.assert_admin(p_admin_id));
$$;

create or replace function public.bh_admin_snapshot(p_admin_id uuid,p_slug text,p_mode text default 'top',p_search text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform blackhole.assert_admin(p_admin_id);
 if p_mode is null or p_mode not in ('top','recent','notes') or p_search is null or length(p_search)>40 then raise exception 'INVALID_REQUEST'; end if;
 with e as (select * from blackhole.events where slug=p_slug),
 scope as materialized (select c.* from blackhole.coins c join e on e.id=c.event_id),
 submitted as materialized (select * from scope where submitted_at is not null),
 ranked as materialized (
  select b.*,row_number() over(order by b.score desc,b.sum_accuracy desc,b.achieved_at,b.coin_id) as rank
  from blackhole.best_scores b join e on e.id=b.event_id
 ), latest as (
  select distinct on(employee_id) * from submitted order by employee_id,submitted_at desc,id desc
 ), chosen as materialized (
  select c.* from submitted c
  where (p_search='' or position(lower(p_search) in lower(c.employee_id))>0 or lower(left(c.employee_id,1)||right(c.employee_id,3))=lower(p_search))
   and ((p_mode='top' and exists(select 1 from ranked r where r.coin_id=c.id))
    or (p_mode='recent' and exists(select 1 from latest l where l.id=c.id))
    or (p_mode='notes' and exists(select 1 from latest l join blackhole.admin_notes n on n.event_id=l.event_id and n.employee_id=l.employee_id where l.id=c.id)))
  order by case when p_mode='top' then c.score end desc,c.submitted_at desc,c.id limit 100
 ), device_stats as materialized (
  select token_hash,count(*) as starts,count(*) filter(where completed_at is not null) as completed,
   count(distinct employee_id) filter(where submitted_at is not null) as submitted_ids from scope group by token_hash
 ), person_devices as (select distinct employee_id,token_hash from submitted),
 context as (
  select p.employee_id,sum(d.starts) as related_starts,sum(d.completed) as related_completed,
   count(*) as device_groups,bool_or(d.submitted_ids>1) as shared_browser
  from person_devices p join device_stats d on d.token_hash=p.token_hash group by p.employee_id
 ), other_ids as (
  select p.employee_id,count(distinct s.employee_id) filter(where s.employee_id<>p.employee_id) as other_ids,
   count(*) filter(where s.employee_id<>p.employee_id) as other_submissions
  from person_devices p join submitted s on s.token_hash=p.token_hash group by p.employee_id
 ), own as (select employee_id,count(*) as submissions from submitted group by employee_id),
 records as (
  select c.id as "coinId",c.employee_id as employee,c.score,round(c.sum_accuracy/8,2) as accuracy,
   c.max_combo as combo,c.perfect_count as perfects,r.rank,c.submitted_at as "submittedAt",
   co.related_starts as "relatedStarts",co.related_completed as "relatedCompleted",
   co.device_groups as "deviceGroups",co.shared_browser as "sharedBrowser",o.submissions as "ownSubmissions",
   oi.other_ids as "otherSubmittedIds",oi.other_submissions as "otherSubmissions",
   coalesce(n.status,'unreviewed') as "reviewStatus",coalesce(n.note,'') as note,coalesce(n.version,0) as "noteVersion",
   n.updated_at as "noteUpdatedAt",a.display_name as "noteAuthor",
   st.finished as "measuredStages",st.precise as "subHalfMsStages",st.exact as "sub011MsStages",
   st.mean_error as "meanErrorMs",st.max_error as "maxErrorMs",
   (st.finished=8 and (st.exact=8 or st.precise>=6)) as "precisionSignal"
  from chosen c left join ranked r on r.coin_id=c.id
  join context co on co.employee_id=c.employee_id join own o on o.employee_id=c.employee_id
  join other_ids oi on oi.employee_id=c.employee_id
  left join blackhole.admin_notes n on n.event_id=c.event_id and n.employee_id=c.employee_id
  left join blackhole.admin_users a on a.user_id=n.actor_id
  cross join lateral (
   select count(*) as finished,count(*) filter(where error_ms<=0.5) as precise,count(*) filter(where error_ms<=0.11) as exact,
    round(avg(error_ms)::numeric,5) as mean_error,round(max(error_ms)::numeric,5) as max_error
   from (select abs((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi()
    -round(((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi())::numeric)::double precision)*s.period_ms/2 as error_ms
    from blackhole.stages s where s.coin_id=c.id and s.completed_at is not null and s.elapsed_ms is not null and s.period_ms>0) measured
  ) st
 )
 select jsonb_build_object('checkedAt',statement_timestamp(),'event',(select jsonb_build_object('title',title,'slug',slug) from e),
  'participants',(select count(distinct employee_id) from submitted),
  'startedGames',(select count(*) from scope),'completedGames',(select count(*) from scope where completed_at is not null),
  'submittedGames',(select count(*) from submitted),'mode',p_mode,'limit',100,
  'records',coalesce((select jsonb_agg(to_jsonb(records) order by case when p_mode='top' then score end desc,"submittedAt" desc) from records),'[]'::jsonb)) into result;
 return result;
end;
$$;

create or replace function public.bh_admin_detail(p_admin_id uuid,p_slug text,p_employee text,p_offset integer default 0,p_as_of timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; at_time timestamptz:=coalesce(p_as_of,statement_timestamp()); v_event_id uuid;
begin
 perform blackhole.assert_admin(p_admin_id);
 if p_employee is null or p_employee !~ '^[A-Za-z0-9_-]{1,30}$' or p_offset is null or p_offset<0 or p_offset>100000
  or at_time>statement_timestamp()+interval '1 minute' then raise exception 'INVALID_REQUEST'; end if;
 select id into v_event_id from blackhole.events where slug=p_slug;
 with devices as (
  select distinct c.token_hash from blackhole.coins c where c.event_id=v_event_id and c.employee_id=p_employee and c.submitted_at<=at_time
 ), related as materialized (
  select c.* from blackhole.coins c where c.event_id=v_event_id and c.created_at<=at_time
   and (c.employee_id=p_employee or c.token_hash in(select token_hash from devices))
 ), page as (select * from related order by created_at,id offset p_offset limit 200),
 history as (
  select c.id as "coinId",c.employee_id as employee,c.employee_id=p_employee as "submittedByTarget",
   left(md5(c.token_hash),16) as "browserGroup",c.score,round(c.sum_accuracy/8,2) as accuracy,c.max_combo as combo,c.perfect_count as perfects,
   c.created_at as "createdAt",c.completed_at as "completedAt",c.submitted_at as "submittedAt",
   coalesce((select jsonb_agg(jsonb_build_object('stage',s.stage,'accuracy',s.accuracy,'elapsedMs',s.elapsed_ms,
    'startedAt',s.started_at,'completedAt',s.completed_at,'periodMs',s.period_ms,
    'serverMs',extract(epoch from(s.completed_at-s.started_at))*1000,
    'signedErrorMs',case when s.elapsed_ms is not null and s.period_ms>0 then
     ((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi()
      -round(((s.phase_offset+s.elapsed_ms*2*pi()/s.period_ms)/pi())::numeric)::double precision)*s.period_ms/2 end)
    order by s.stage) from blackhole.stages s where s.coin_id=c.id),'[]'::jsonb) as stages
  from page c
 )
 select jsonb_build_object('employee',p_employee,'asOf',at_time,'offset',p_offset,'pageSize',200,
  'relatedStarts',(select count(*) from related),'relatedCompleted',(select count(*) from related where completed_at is not null),
  'ownSubmissions',(select count(*) from related where employee_id=p_employee and submitted_at is not null),
  'browserGroups',(select count(distinct token_hash) from related),
  'otherSubmittedIds',(select count(distinct employee_id) from related where employee_id<>p_employee and submitted_at is not null),
  'otherSubmissions',(select count(*) from related where employee_id<>p_employee and submitted_at is not null),
  'otherRegistrations',coalesce((select jsonb_agg(to_jsonb(others) order by others.registrations desc,others.employee) from (
   select employee_id as employee,count(*) as registrations,max(score) as "bestSubmittedScore",max(submitted_at) as "lastSubmittedAt"
   from related where employee_id<>p_employee and submitted_at is not null group by employee_id
  ) others),'[]'::jsonb),
  'history',coalesce((select jsonb_agg(to_jsonb(history) order by "createdAt","coinId") from history),'[]'::jsonb),
  'review',coalesce((select jsonb_build_object('status',n.status,'note',n.note,'version',n.version,'updatedAt',n.updated_at,'author',a.display_name)
   from blackhole.admin_notes n join blackhole.admin_users a on a.user_id=n.actor_id where n.event_id=v_event_id and n.employee_id=p_employee),
   jsonb_build_object('status','unreviewed','note','','version',0)),
  'noteHistory',coalesce((select jsonb_agg(to_jsonb(h) order by h."createdAt" desc) from (
   select n.status,n.note,n.version,n.created_at as "createdAt",a.display_name as author
   from blackhole.admin_note_history n join blackhole.admin_users a on a.user_id=n.actor_id
   where n.event_id=v_event_id and n.employee_id=p_employee order by n.created_at desc,n.id desc limit 20) h),'[]'::jsonb)) into result;
 return result;
end;
$$;

create or replace function public.bh_admin_save_note(p_admin_id uuid,p_slug text,p_employee text,p_status text,p_note text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e_id uuid; current_version integer; saved blackhole.admin_notes;
begin
 perform blackhole.assert_admin(p_admin_id);
 if p_employee is null or p_employee !~ '^[A-Za-z0-9_-]{1,30}$' or p_status is null
  or p_status not in ('unreviewed','followup','normal','automation_confirmed','withdrawal_confirmed')
  or p_note is null or length(p_note)>4000 or p_expected_version is null or p_expected_version<0 then raise exception 'INVALID_REQUEST'; end if;
 if p_status<>'unreviewed' and length(btrim(p_note))<5 then raise exception 'ADMIN_NOTE_REQUIRED'; end if;
 select id into e_id from blackhole.events where slug=p_slug;
 if e_id is null or not exists(select 1 from blackhole.coins where event_id=e_id and employee_id=p_employee and submitted_at is not null) then raise exception 'INVALID_EMPLOYEE'; end if;
 perform pg_advisory_xact_lock(hashtextextended(e_id::text||p_employee,7212026));
 select version into current_version from blackhole.admin_notes where event_id=e_id and employee_id=p_employee;
 if coalesce(current_version,0)<>p_expected_version then raise exception 'ADMIN_NOTE_CONFLICT'; end if;
 insert into blackhole.admin_notes(event_id,employee_id,status,note,version,actor_id)
 values(e_id,p_employee,p_status,btrim(p_note),coalesce(current_version,0)+1,p_admin_id)
 on conflict(event_id,employee_id) do update set status=excluded.status,note=excluded.note,version=excluded.version,actor_id=excluded.actor_id,updated_at=clock_timestamp()
 returning * into saved;
 insert into blackhole.admin_note_history(event_id,employee_id,status,note,version,actor_id)
 values(saved.event_id,saved.employee_id,saved.status,saved.note,saved.version,saved.actor_id);
 return jsonb_build_object('status',saved.status,'note',saved.note,'version',saved.version,'updatedAt',saved.updated_at,'rankingsChanged',false);
end;
$$;
revoke all on function blackhole.assert_admin(uuid) from public,anon,authenticated,service_role;
revoke all on function public.bh_admin_identity(uuid),public.bh_admin_snapshot(uuid,text,text,text),public.bh_admin_detail(uuid,text,text,integer,timestamptz),public.bh_admin_save_note(uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.bh_admin_identity(uuid),public.bh_admin_snapshot(uuid,text,text,text),public.bh_admin_detail(uuid,text,text,integer,timestamptz),public.bh_admin_save_note(uuid,text,text,text,text,integer) to service_role;
notify pgrst,'reload schema';


-- Explicitly authorized operator email. Supabase dashboard login is not an Auth app user.
do $admin_setup$
declare operator_id uuid; matches integer;
begin
 select count(*) into matches from auth.users where lower(email)='herbonoya@gmail.com';
 if matches<>1 then raise exception '먼저 Supabase Authentication Users에서 herbonoya@gmail.com 계정을 생성하세요. 계정은 정확히 하나여야 합니다.'; end if;
 select id into operator_id from auth.users where lower(email)='herbonoya@gmail.com';
 insert into blackhole.admin_users(user_id,display_name,enabled) values(operator_id,'운영자',true)
 on conflict(user_id) do update set enabled=true;
end;
$admin_setup$;

commit;
select display_name,enabled from blackhole.admin_users where user_id in (select id from auth.users where lower(email)='herbonoya@gmail.com');
