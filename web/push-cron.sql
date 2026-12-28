-- Run as postgres after push-schedule.sql and the signed digest endpoint are deployed.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists pgcrypto with schema extensions;

create or replace function kidsdeal.run_digest() returns bigint
language plpgsql security invoker set search_path='' as $$
declare
  ts text := floor(extract(epoch from now()))::bigint::text;
  kst timestamp := now() at time zone 'Asia/Seoul';
  signature text;
begin
  -- Skip HTTP entirely when no subscriptions are due. Probe every minute for
  -- the first five minutes, then every five minutes for delayed batches.
  if not exists (
    select 1 from kidsdeal.push_devices d
    where kidsdeal.push_slot(kst,(d.preferences->>'hour')::int) is not null
      and ((d.slot_day is distinct from kst::date and
        (extract(minute from kst)<5 or mod(extract(minute from kst),5)=0))
        or d.retry_at <= now())
  ) then return null; end if;
  select encode(extensions.hmac('kkomafit:POST:/api/digest:'||ts,hash,'sha256'),'hex')
    into strict signature from kidsdeal.push_config;
  return net.http_post(
    url := 'https://kkomafit.vercel.app/api/digest',
    headers := jsonb_build_object('Authorization','Digest '||ts||'.'||signature),
    body := '{}'::jsonb, timeout_milliseconds := 65000);
end $$;
revoke all on function kidsdeal.run_digest() from public,anon,authenticated;
select cron.schedule('kkomafit-digest','* * * * *','select kidsdeal.run_digest()');
