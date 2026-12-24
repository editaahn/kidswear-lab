alter table public.calendar_events
 add column kind text,
 alter column start drop not null, alter column "end" drop not null,
 add constraint calendar_period check (
   ("end" is not null and start is not null and coalesce(kind,'기간 한정')='기간 한정')
   or ("end" is null and kind is not null and kind in ('종료일 미정','상설 할인')));
create unique index calendar_without_start on public.calendar_events(brand,url) where start is null;
alter policy live on public.calendar_events to anon,authenticated
 using ("end" is null or "end" >= (now() at time zone 'Asia/Seoul')::date);
create or replace function public.current_deals() returns setof jsonb
language sql stable security invoker set search_path='' as $$
 select (jsonb_strip_nulls(to_jsonb(e)) || jsonb_build_object('start',coalesce(e.start::text,''),'end',coalesce(e."end"::text,''))) from public.calendar_events e
 where e."end" is null or e."end" >= (now() at time zone 'Asia/Seoul')::date
$$;
revoke all on function public.current_deals() from public;
grant execute on function public.current_deals() to anon,authenticated;

create or replace function kidsdeal.review(op text, expected bigint, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 rev bigint;
 today date := (now() at time zone 'Asia/Seoul')::date;
begin
 if not exists(select 1 from auth.users u join kidsdeal.operators o on o.email=lower(u.email)
   where u.id=actor_id and u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until < now()) and not u.is_anonymous)
 then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(904402);
 select coalesce(max(revision),0) into rev from kidsdeal.history;
 if op='load' then
   return jsonb_build_object('revision',rev,'catalog',case when rev>0 then jsonb_build_object(
    'brands',(select coalesce(jsonb_agg(data order by position),'[]') from kidsdeal.brands),
    'events',(select coalesce(jsonb_agg(data order by position),'[]') from kidsdeal.events)) end);
 end if;
 if expected is distinct from rev then raise exception 'stale' using errcode='PT409'; end if;
 if op='save' then
   if jsonb_typeof(payload->'brands') is distinct from 'array' or jsonb_typeof(payload->'events') is distinct from 'array'
     or jsonb_array_length(payload->'brands')=0 then raise exception 'invalid catalog'; end if;
   delete from kidsdeal.brands where position > jsonb_array_length(payload->'brands');
   insert into kidsdeal.brands select n,b from jsonb_array_elements(payload->'brands') with ordinality t(b,n)
     on conflict (position) do update set data=excluded.data
     where kidsdeal.brands.data is distinct from excluded.data;
   delete from kidsdeal.events where position > jsonb_array_length(payload->'events');
   insert into kidsdeal.events select n,e from jsonb_array_elements(payload->'events') with ordinality t(e,n)
     on conflict (position) do update set data=excluded.data
     where kidsdeal.events.data is distinct from excluded.data;
   -- A withdrawn or edited listing must never survive its review change.
   delete from public.calendar_events c where not exists (
     select 1 from kidsdeal.events e where e.data->>'state'='승인' and e.data->>'publicId'=c.id::text
     and e.data @> ((jsonb_strip_nulls(to_jsonb(c)) || jsonb_build_object('start',coalesce(c.start::text,''),'end',coalesce(c."end"::text,'')))-'id'));
 elsif op='publish' then
   if jsonb_typeof(payload) is distinct from 'array' or
    jsonb_array_length(payload) <> (select count(*) from kidsdeal.events where data->>'state'='승인' and (data->>'end'>=today::text or (data->>'end'='' and data->>'kind' in ('종료일 미정','상설 할인'))))
    or exists(select 1 from jsonb_array_elements(payload) p where not exists(
      select 1 from kidsdeal.events e where e.data->>'state'='승인' and e.data->>'publicId'=p->>'id'
      and e.data @> (p-'id'))) then raise exception 'review mismatch'; end if;
   delete from public.calendar_events c where not exists (
     select 1 from jsonb_array_elements(payload) p where p->>'id'=c.id::text);
   insert into public.calendar_events select (jsonb_populate_record(null::public.calendar_events,
     p || jsonb_build_object('start',nullif(p->>'start',''),'end',nullif(p->>'end','')))).*
     from jsonb_array_elements(payload) p
     on conflict (id) do update set brand=excluded.brand,title=excluded.title,
       terms=excluded.terms,url=excluded.url,start=excluded.start,"end"=excluded."end",verified=excluded.verified,kind=excluded.kind;
   if exists(select 1 from public.calendar_events where "end"<today or verified>today or length(terms)>1500)
     then raise exception 'invalid publication'; end if;
 else raise exception 'unknown operation'; end if;
 insert into kidsdeal.history(actor,operation,snapshot) values(actor_id,op,payload) returning revision into rev;
 return jsonb_build_object('revision',rev);
end $$;

-- A separate credential can only list open reviews and close an unchanged one.
create table kidsdeal.monitor_key (singleton boolean primary key check(singleton), digest bytea not null);
alter table kidsdeal.monitor_key enable row level security;
revoke all on kidsdeal.monitor_key from public,anon,authenticated;
alter table kidsdeal.history drop constraint history_actor_check,
 add constraint history_check check(actor is not null or operation in ('bootstrap','auto_close'));

create function public.check_open_deals(secret text, target text default null, version text default null, reason text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; today text := (now() at time zone 'Asia/Seoul')::date::text;
begin
 if not exists(select 1 from kidsdeal.monitor_key where digest=sha256(convert_to(secret,'UTF8'))) then raise insufficient_privilege; end if;
 if target is null then
   select jsonb_agg(jsonb_build_object('id',data->>'publicId','url',data->>'url','version',md5(data::text)))
    into result from kidsdeal.events where data->>'state'='승인' and data->>'end'=''
     and data->>'kind' in ('종료일 미정','상설 할인') and data->>'start'<=today;
   return coalesce(result,'[]'::jsonb);
 end if;
 if reason is null or reason not in ('HTTP 404','HTTP 410','종료 안내 확인') then raise exception 'invalid reason'; end if;
 perform pg_advisory_xact_lock(904402);
 update kidsdeal.events set data=data||jsonb_build_object('state','종료','checked',today,'closeReason',reason)
 where data->>'state'='승인' and data->>'end'='' and data->>'start'<=today
 and data->>'kind' in ('종료일 미정','상설 할인') and data->>'publicId'=target and md5(data::text)=version
 returning data into result;
 if not found then return 'false'::jsonb; end if;
 delete from public.calendar_events where id=target::uuid and "end" is null;
 insert into kidsdeal.history(operation,snapshot) values('auto_close',result);
 return 'true'::jsonb;
end $$;
revoke all on function public.check_open_deals(text,text,text,text) from public,authenticated;
grant execute on function public.check_open_deals(text,text,text,text) to anon;
