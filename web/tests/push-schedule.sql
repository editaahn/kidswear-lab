-- Disposable test DB only. Install web-push.sql with sha256('test') then push-schedule.sql.
begin;
do $$
declare
  h int := extract(hour from now() at time zone 'Asia/Seoul');
  slot timestamptz := date_trunc('hour',now());
  batch jsonb;
  old_lease uuid;
begin
  assert kidsdeal.push_slot('2026-12-28 09:59',10) is null;
  assert kidsdeal.push_slot('2026-12-28 10:00',10)='2026-12-28 01:00Z'::timestamptz;
  assert kidsdeal.push_slot('2026-12-28 12:59',10)='2026-12-28 01:00Z'::timestamptz;
  assert kidsdeal.push_slot('2026-12-28 13:00',10) is null;
  assert kidsdeal.push_slot('2026-12-28 21:00',20) is null;
  assert kidsdeal.push_slot('2026-12-29 00:00',23) is null;
  insert into kidsdeal.push_devices(endpoint,auth,p256dh,preferences,created)
  select i::text,'a','k',jsonb_build_object('hour',h,'scope','favorites','brands',jsonb_build_array('A','C')),slot-interval '2 days'
    from generate_series(1,51) i;
  insert into public.calendar_events(id,title,brand,"end")
  values(gen_random_uuid(),'valid','C, A',null),(gen_random_uuid(),'other','B',null),
    (gen_random_uuid(),'late','A',null),(gen_random_uuid(),'expired','A','2000-01-01');
  update kidsdeal.first_publication f set published=case when c.title='late' then slot+interval '1 second'
    else slot-interval '23 hours 59 minutes' end from public.calendar_events c where c.id=f.id;
  assert jsonb_array_length(public.web_push('test','preview','{}'))=50;
  batch:=public.web_push('test','claim','{"batch":10}');
  assert jsonb_array_length(batch)=10 and batch->0->>'n'='1' and batch->0->>'title'='valid';
  assert jsonb_array_length(public.web_push('test','claim','{}'))=41;
  assert public.web_push('test','claim','{}')='[]'::jsonb;
  old_lease:=(batch->0->>'lease')::uuid;
  perform public.web_push('test','finish',jsonb_build_object('results',jsonb_build_array(
    jsonb_build_object('lease',old_lease,'outcome','retry'),
    jsonb_build_object('lease',batch->1->>'lease','outcome','sent'))));
  assert (select count(*) from kidsdeal.push_devices where sent=slot)=1;
  assert public.web_push('test','claim','{}')='[]'::jsonb;
  update kidsdeal.push_devices set retry_at=now() where outcome='retry';
  batch:=public.web_push('test','claim','{}');
  assert jsonb_array_length(batch)=1 and (batch->0->>'lease')::uuid<>old_lease;
  perform public.web_push('test','finish',jsonb_build_object('results',jsonb_build_array(jsonb_build_object('lease',old_lease,'outcome','sent'))));
  assert (select count(*) from kidsdeal.push_devices where sent is not null)=1;
end $$;
rollback;
