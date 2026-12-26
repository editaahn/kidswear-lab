create table kidsdeal.brand_requests (
  normalized text primary key,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
alter table kidsdeal.brand_requests enable row level security;
revoke all on kidsdeal.brand_requests from public, anon, authenticated;
create index brand_requests_created on kidsdeal.brand_requests(created_at desc);

create function public.request_brand(brand_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  cleaned text := trim(regexp_replace(normalize(brand_name,NFKC),'[[:space:]]+',' ','g'));
  k text := lower(replace(cleaned,' ',''));
begin
  if cleaned is null or char_length(cleaned) not between 1 and 80
    or cleaned !~ '[[:alnum:]]' or cleaned ~ '[[:cntrl:]<>]' then return 'invalid'; end if;
  if exists(select from kidsdeal.brands where
    lower(regexp_replace(normalize(data->>'brand',NFKC),'[[:space:]]+','','g'))=k)
    then return 'registered'; end if;
  perform pg_advisory_xact_lock(hashtext('kidsdeal.brand_requests'));
  if (select count(*) from kidsdeal.brand_requests where created_at > now()-interval '1 minute') >= 60
    then return 'busy'; end if;
  insert into kidsdeal.brand_requests(normalized,name) values(k,cleaned) on conflict do nothing;
  return 'ok';
end $$;
revoke all on function public.request_brand(text) from public, anon, authenticated;
grant execute on function public.request_brand(text) to anon;

create function public.list_brand_requests() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from auth.users u join kidsdeal.operators o on o.email=lower(u.email)
    where u.id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until < now()) and not u.is_anonymous)
  then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('name',name,'created_at',created_at)
    order by created_at desc),'[]') from kidsdeal.brand_requests);
end $$;
revoke all on function public.list_brand_requests() from public, anon, authenticated;
grant execute on function public.list_brand_requests() to authenticated;
