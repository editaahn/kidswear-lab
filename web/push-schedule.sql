-- Apply after web-push.sql. Keep previous successful delivery timestamps.
alter table kidsdeal.push_devices
  add column slot_day date,
  add column cutoff_at timestamptz,
  add column attempts int not null default 0,
  add column lease uuid,
  add column retry_at timestamptz,
  add column outcome text;
create unique index push_active_lease on kidsdeal.push_devices(lease) where lease is not null;

-- KST day, fixed publication cutoff, two-hour grace, no spill into quiet hours.
create function kidsdeal.push_slot(t timestamp, h int) returns timestamptz
language sql immutable strict set search_path='' as $$
 select (t::date + make_time(h,0,0)) at time zone 'Asia/Seoul'
 where extract(hour from t) between h and h + 2
   and (extract(hour from t) = h or (h >= 8 and extract(hour from t) < 21))
$$;
revoke all on function kidsdeal.push_slot(timestamp,int) from public,anon,authenticated;

create or replace function public.web_push(token text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 e text := args->>'endpoint';
 a text := args->>'auth';
 k text := args->>'p256dh';
 p jsonb := args->'preferences';
 localtime_kst timestamp := now() at time zone 'Asia/Seoul';
 result jsonb;
begin
 if not exists(select 1 from kidsdeal.push_config where hash=encode(sha256(convert_to(token,'UTF8')),'hex')) then
   raise insufficient_privilege;
 end if;
 if op='finish' then
   update kidsdeal.push_devices d set
     sent=case when r.outcome='sent' then d.cutoff_at else d.sent end,
     outcome=r.outcome, lease=null,
     retry_at=case when r.outcome='retry' and d.attempts<3 then
       now()+case when d.attempts=1 then interval '1 minute' else interval '5 minutes' end end
   from jsonb_to_recordset(args->'results') as r(lease uuid,outcome text)
   where d.lease=r.lease and r.outcome in ('sent','retry','unknown');
   return '{}'::jsonb;
 elsif op in ('preview','claim') then
   with candidates as (
    select d.endpoint,d.auth,d.p256dh,slot.cutoff,items.first_id,items.n
    from kidsdeal.push_devices d
    cross join lateral (select kidsdeal.push_slot(localtime_kst,(d.preferences->>'hour')::int) cutoff) slot
    cross join lateral (
      select (array_agg(c.id order by f.published desc,c.id))[1] first_id,count(*) n
      from public.calendar_events c join kidsdeal.first_publication f using(id)
      where f.published > greatest(d.created,d.sent,slot.cutoff-interval '24 hours')
      and f.published <= slot.cutoff
      and (c."end" is null or c."end" >= localtime_kst::date)
      and (d.preferences->>'scope'='all' or (d.preferences->'brands') ?| string_to_array(c.brand,', '))
    ) items
    where items.n>0 and slot.cutoff is not null
    and (d.slot_day is distinct from localtime_kst::date or
         (d.retry_at <= now() and d.attempts < 3))
    and (d.sent is null or (d.sent at time zone 'Asia/Seoul')::date < localtime_kst::date)
    order by slot.cutoff desc,d.endpoint
    limit (case when op='claim' and args->>'batch'='10' then 10 else 50 end) for update of d skip locked
   ), reserved as (
    update kidsdeal.push_devices d set
      slot_day=localtime_kst::date, cutoff_at=x.cutoff,
      attempts=case when d.slot_day=localtime_kst::date then d.attempts+1 else 1 end,
      lease=gen_random_uuid(), outcome='reserved', retry_at=null
    from candidates x
    where op='claim' and d.endpoint=x.endpoint returning d.endpoint,d.lease
   )
   select coalesce(jsonb_agg(case when op='preview' then jsonb_build_object('n',x.n) else
    jsonb_build_object('lease',r.lease,'endpoint',x.endpoint,'auth',x.auth,'p256dh',x.p256dh,'id',c.id,'brand',c.brand,'title',c.title,'n',x.n) end),'[]'::jsonb)
   into result from candidates x join public.calendar_events c on c.id=x.first_id
   left join reserved r on r.endpoint=x.endpoint
   where op='preview' or r.lease is not null;
   return result;
 elsif op='add' then
   insert into kidsdeal.push_devices(endpoint,auth,p256dh,preferences) values(e,a,k,p)
    on conflict(endpoint) do update set preferences=excluded.preferences
    where push_devices.auth=a and push_devices.p256dh=k;
 elsif op='update' then
   update kidsdeal.push_devices set preferences=p where endpoint=e and auth=a and p256dh=k;
 elsif op='remove' then
   delete from kidsdeal.push_devices where endpoint=e and auth=a and p256dh=k;
 elsif op='test' then
   update kidsdeal.push_devices set tested=now() where endpoint=e and auth=a and p256dh=k
     and (tested is null or tested<now()-interval '1 minute');
   if not found then return jsonb_build_object('active',false); end if;
 elsif op<>'status' then raise exception 'invalid operation';
 end if;
 select preferences into result from kidsdeal.push_devices where endpoint=e and auth=a and p256dh=k;
 return jsonb_build_object('active',result is not null,'preferences',result);
end $$;
revoke all on function public.web_push(text,text,jsonb) from public,authenticated;
grant execute on function public.web_push(text,text,jsonb) to anon;
