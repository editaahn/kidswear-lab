-- Fresh project. Keep review data outside the exposed Data API schema.
create schema kidsdeal;
revoke all on schema kidsdeal from public, anon, authenticated;
grant usage on schema kidsdeal to authenticated;
create table kidsdeal.operators(email text primary key check(email=lower(email)));
create table kidsdeal.brands(position integer primary key, data jsonb not null);
create table kidsdeal.events(position integer primary key, data jsonb not null);
create table kidsdeal.history(
 revision bigint generated always as identity primary key,
 actor uuid constraint history_actor_check check(actor is not null or operation='bootstrap'), saved_at timestamptz not null default now(),
 operation text not null, snapshot jsonb not null
);
create table public.calendar_events(
 id uuid primary key, brand text not null, title text not null, terms text not null,
 url text not null check(url ~ '^https://[^/@[:space:]]+(/|$)'),
 start date not null, "end" date not null, verified date not null,
 check(start <= "end"), unique(brand,url,start)
);
alter table kidsdeal.operators enable row level security;
alter table kidsdeal.brands enable row level security;
alter table kidsdeal.events enable row level security;
alter table kidsdeal.history enable row level security;
alter table public.calendar_events enable row level security;
revoke all on all tables in schema kidsdeal from public,anon,authenticated;
revoke all on public.calendar_events from public,anon,authenticated;
grant select on public.calendar_events to anon,authenticated;
create policy live on public.calendar_events for select to anon,authenticated
 using ("end" >= (now() at time zone 'Asia/Seoul')::date);
create function public.current_deals() returns setof jsonb
language sql stable security invoker set search_path='' as $$
 select to_jsonb(e) from public.calendar_events e
 where e."end" >= (now() at time zone 'Asia/Seoul')::date
$$;
revoke all on function public.current_deals() from public;
grant execute on function public.current_deals() to anon,authenticated;

create function kidsdeal.review(op text, expected bigint, payload jsonb) returns jsonb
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
     and e.data @> (to_jsonb(c)-'id'));
 elsif op='publish' then
   if jsonb_typeof(payload) is distinct from 'array' or
    jsonb_array_length(payload) <> (select count(*) from kidsdeal.events where data->>'state'='승인' and data->>'end'>=today::text)
    or exists(select 1 from jsonb_array_elements(payload) p where not exists(
      select 1 from kidsdeal.events e where e.data->>'state'='승인' and e.data->>'publicId'=p->>'id'
      and e.data @> (p-'id'))) then raise exception 'review mismatch'; end if;
   delete from public.calendar_events c where not exists (
     select 1 from jsonb_array_elements(payload) p where p->>'id'=c.id::text);
   insert into public.calendar_events select * from jsonb_populate_recordset(null::public.calendar_events,payload)
     on conflict (id) do update set brand=excluded.brand,title=excluded.title,
       terms=excluded.terms,url=excluded.url,start=excluded.start,"end"=excluded."end",verified=excluded.verified;
   if exists(select 1 from public.calendar_events where "end"<today or verified>today or length(terms)>1500)
     then raise exception 'invalid publication'; end if;
 else raise exception 'unknown operation'; end if;
 insert into kidsdeal.history(actor,operation,snapshot) values(actor_id,op,payload) returning revision into rev;
 return jsonb_build_object('revision',rev);
end $$;
create function public.review_calendar(op text, expected bigint, payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select kidsdeal.review(op,expected,payload)$$;
revoke all on function kidsdeal.review(text,bigint,jsonb), public.review_calendar(text,bigint,jsonb) from public,anon;
grant execute on function kidsdeal.review(text,bigint,jsonb), public.review_calendar(text,bigint,jsonb) to authenticated;
