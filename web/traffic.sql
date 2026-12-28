-- One anonymous row per tab visit. Do not persist request headers or push credentials.
create table kidsdeal.visits(
  id uuid primary key,
  started date not null default ((now() at time zone 'Asia/Seoul')::date),
  source text not null check(source in ('kakao','naver','google','instagram','facebook','threads','youtube','push','pwa','direct','campaign','referral')),
  actions text[] not null default '{}'
);
create index visits_day on kidsdeal.visits(started);
alter table kidsdeal.visits enable row level security;
revoke all on kidsdeal.visits from public,anon,authenticated;

create function public.record_visit(token text, visit_id uuid, channel text, event_name text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from kidsdeal.push_config where hash=encode(sha256(convert_to(token,'UTF8')),'hex')) then
   raise insufficient_privilege;
 end if;
 if event_name is null or event_name not in ('visit','deal','favorite','brand','liked','share','calendar','exclude','request','alerts','apply','subscribed') then
   raise invalid_parameter_value;
 end if;
 insert into kidsdeal.visits as v(id,source,actions)
 values(visit_id,channel,case when event_name='subscribed' then array['visit','alerts','apply','subscribed']
  when event_name='visit' then array['visit'] when event_name='apply' then array['visit','alerts','apply']
  else array['visit',event_name] end)
 on conflict(id) do update set actions=array(select distinct unnest(v.actions||excluded.actions))
 where not (v.actions @> excluded.actions);
 if event_name='visit' then
   delete from kidsdeal.visits where started < (now() at time zone 'Asia/Seoul')::date - 89;
 end if;
end $$;
revoke all on function public.record_visit(text,uuid,text,text) from public,authenticated;
grant execute on function public.record_visit(text,uuid,text,text) to anon;

-- Count a new device only on insert, never a settings update or failed registration.
create function public.register_with_visit(token text, args jsonb, visit_id uuid, channel text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result := public.web_push(token,'add',args);
 if result->>'active'='true' and exists(select 1 from kidsdeal.push_devices
   where endpoint=args->>'endpoint' and created=now()) then
   begin
     perform public.record_visit(token,visit_id,channel,'subscribed');
   exception when others then
     raise warning 'Visit recording failed: %', SQLSTATE;
   end;
 end if;
 return result;
end $$;
revoke all on function public.register_with_visit(text,jsonb,uuid,text) from public,authenticated;
grant execute on function public.register_with_visit(text,jsonb,uuid,text) to anon;

create function public.traffic_report(days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date := (now() at time zone 'Asia/Seoul')::date;
begin
 if not exists(select 1 from auth.users u join kidsdeal.operators o on o.email=lower(u.email)
   where u.id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until < now()) and not u.is_anonymous)
 then raise insufficient_privilege; end if;
 if days is null or days not in (1,7,30) then raise invalid_parameter_value; end if;
 return (
   with selected as materialized (
     select started,source,actions from kidsdeal.visits where started between today-days+1 and today
   ), channels as (
     select source,count(*) visits,count(*) filter(where 'subscribed'=any(actions)) subscriptions
     from selected group by source
   ), daily as (
     select today-i as date,count(started) visits,count(*) filter(where 'subscribed'=any(actions)) subscriptions
     from generate_series(0,days-1) i left join selected on started=today-i group by i
   ), features as (
     select action,count(*) as n from selected cross join lateral unnest(actions) action
     where action <> 'visit' group by action
   )
   select jsonb_build_object(
     'visits',(select count(*) from selected),
     'daily',(select jsonb_agg(daily order by date) from daily),
     'sources',coalesce((select jsonb_agg(channels order by visits desc,source) from channels),'[]'::jsonb),
     'actions',coalesce((select jsonb_object_agg(action,n) from features),'{}'::jsonb)
   )
 );
end $$;
revoke all on function public.traffic_report(integer) from public,anon;
grant execute on function public.traffic_report(integer) to authenticated;
