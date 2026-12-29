create table kidsdeal.feedback (
  id bigint generated always as identity primary key,
  submitted timestamptz not null default now(),
  category text not null check (category in ('제휴 문의','버그 리포트','기능 개선','기타')),
  message text not null check (length(message) between 1 and 3000 and message ~ '[^[:space:]]'),
  contact text check (length(contact) <= 254 and
    (contact ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or
     (contact ~ '^[+]?[0-9 ()-]+$' and length(regexp_replace(contact,'[^0-9]','','g')) between 8 and 15)))
);
alter table kidsdeal.feedback enable row level security;
revoke all on kidsdeal.feedback from public, anon, authenticated;
create index feedback_time on kidsdeal.feedback(submitted);

create function public.submit_feedback(kind text, note text, reply_to text, consent boolean)
returns text language plpgsql security definer set search_path='' as $$
begin
  if nullif(trim(reply_to),'') is not null and consent is not true then return 'invalid'; end if;
  perform pg_advisory_xact_lock(904418);
  if (select count(*) from kidsdeal.feedback where submitted > now()-interval '1 minute') >= 30
    then return 'busy'; end if;
  insert into kidsdeal.feedback(category,message,contact)
    values(kind,trim(note),nullif(trim(reply_to),''));
  return 'ok';
exception when check_violation or not_null_violation then return 'invalid';
end $$;
revoke all on function public.submit_feedback(text,text,text,boolean) from public;
grant execute on function public.submit_feedback(text,text,text,boolean) to anon,authenticated;

create function public.list_feedback(before_id bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from auth.users u join kidsdeal.operators o on o.email=lower(u.email)
    where u.id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until < now()) and not u.is_anonymous)
  then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(t order by id desc),'[]'::jsonb)
    from (select id,submitted,category,message,contact from kidsdeal.feedback
          where before_id is null or id < before_id order by id desc limit 25) t);
end $$;
revoke all on function public.list_feedback(bigint) from public,anon;
grant execute on function public.list_feedback(bigint) to authenticated;
