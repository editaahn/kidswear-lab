-- Only the approved projection is stored here. No collector or review records.
create table public.calendar_snapshot (
 id integer primary key check (id = 1),
 events jsonb not null check (jsonb_typeof(events) = 'array'),
 updated_at timestamptz not null default now()
);
alter table public.calendar_snapshot enable row level security;
revoke all on public.calendar_snapshot from public, anon, authenticated;
grant select,insert,update on public.calendar_snapshot to service_role;
create function public.current_deals() returns setof jsonb
language sql stable security definer set search_path='' as $$
 select item from public.calendar_snapshot s, lateral jsonb_array_elements(s.events) as a(item)
 where (item->>'end')::date >= (now() at time zone 'Asia/Seoul')::date;
$$;
revoke all on function public.current_deals() from public;
grant execute on function public.current_deals() to anon, authenticated;
