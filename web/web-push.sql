-- Replace __TOKEN_HASH__ with SHA-256 hex of the server-only PUSH_TOKEN.
create table kidsdeal.push_config(hash text primary key check(length(hash)=64));
insert into kidsdeal.push_config values ('__TOKEN_HASH__');
create table kidsdeal.push_devices(
 endpoint text primary key, auth text not null, p256dh text not null,
 preferences jsonb not null, created timestamptz not null default now(),
 tested timestamptz, sent timestamptz
);
create table kidsdeal.first_publication(id uuid primary key, published timestamptz not null default now());
revoke all on kidsdeal.push_devices,kidsdeal.push_config,kidsdeal.first_publication from public,anon,authenticated;
create function kidsdeal.record_publication() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into kidsdeal.first_publication(id) values(new.id) on conflict do nothing;
 return new;
end $$;
revoke all on function kidsdeal.record_publication() from public,anon,authenticated;
create trigger publication after insert on public.calendar_events for each row execute function kidsdeal.record_publication();
insert into kidsdeal.first_publication select id,'-infinity'::timestamptz from public.calendar_events on conflict do nothing;

create function public.web_push(token text, op text, args jsonb)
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
 if op in ('preview','claim') then
   with candidates as (
    select d.endpoint,d.auth,d.p256dh,items.first_id,items.n
    from kidsdeal.push_devices d
    cross join lateral (
      select (array_agg(c.id order by f.published desc,c.id))[1] first_id,count(*) n
      from public.calendar_events c join kidsdeal.first_publication f using(id)
      where f.published > greatest(d.created,d.sent,now()-interval '24 hours')
      and (c."end" is null or c."end" >= localtime_kst::date)
      and (d.preferences->>'scope'='all' or (d.preferences->'brands') ? c.brand)
    ) items
    where items.n>0 and (d.preferences->>'hour')::int=extract(hour from localtime_kst)
    and (d.sent is null or (d.sent at time zone 'Asia/Seoul')::date < localtime_kst::date)
    order by d.endpoint limit 50 for update of d skip locked
   ), reserved as (
    update kidsdeal.push_devices d set sent=now() from candidates x
    where op='claim' and d.endpoint=x.endpoint returning d.endpoint
   )
   select coalesce(jsonb_agg(case when op='preview' then jsonb_build_object('n',x.n) else
    jsonb_build_object('endpoint',x.endpoint,'auth',x.auth,'p256dh',x.p256dh,'id',c.id,'brand',c.brand,'title',c.title,'n',x.n) end),'[]'::jsonb)
   into result from candidates x join public.calendar_events c on c.id=x.first_id
   where op='preview' or x.endpoint in (select endpoint from reserved);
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
