-- Apply after brand-requests.sql and daily-collection.sql.
create function kidsdeal.queue_brand_requests() returns void
language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(904402);
 insert into kidsdeal.brands(position,data)
 select (select coalesce(max(position),0) from kidsdeal.brands)+row_number() over(order by created_at,normalized),
   jsonb_build_object('brand',name,'requestKey',normalized,'type','추가 요청','state','미확인',
    'grade','C','url','','memo','공식몰 수집 테스트 대기')
 from kidsdeal.brand_requests r
 where not exists(select from kidsdeal.brands b where
    lower(regexp_replace(normalize(b.data->>'brand',NFKC),'[[:space:]]+','','g'))=r.normalized)
 order by created_at,normalized limit 20;
 if found then
   insert into kidsdeal.history(operation,snapshot) values('collection',jsonb_build_object(
    'brands',(select jsonb_agg(data order by position) from kidsdeal.brands),
    'events',(select jsonb_agg(data order by position) from kidsdeal.events)));
 end if;
end $$;
revoke all on function kidsdeal.queue_brand_requests() from public,anon,authenticated;
select kidsdeal.queue_brand_requests();

create function public.reviewed_brand_names() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(data->>'brand'),'[]') from kidsdeal.brands
 where data ? 'requestKey' and data->>'state'='확인 완료' and data->>'grade'='B'
$$;
revoke all on function public.reviewed_brand_names() from public;
grant execute on function public.reviewed_brand_names() to anon, authenticated;
create or replace function public.daily_collection(job_id text, batch jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Asia/Seoul')::date;
 row_data jsonb;
 targets jsonb;
 last_pos integer;
 added integer := 0;
 closed integer := 0;
 skipped integer := 0;
 result jsonb;
 tested int := 0;
begin
 if job_id is null or job_id !~ '^[0-9]+-[0-9]+$' then raise exception 'invalid job'; end if;
 perform pg_advisory_xact_lock(904402);
 if batch is null then
   insert into kidsdeal.collection_runs(day_kst,job) values(today,job_id)
   on conflict(day_kst) do update set job=excluded.job,started_at=now()
   where collection_runs.finished_at is null and
    (collection_runs.job=job_id or collection_runs.started_at<now()-interval '25 minutes');
   if not found then return jsonb_build_object('skip',true); end if;
   select coalesce(jsonb_agg(jsonb_build_object('id',data->>'publicId','url',data->>'url','version',md5(data::text))),'[]')
   into targets from kidsdeal.events where data->>'state'='승인' and data->>'end'=''
    and data->>'kind' in ('종료일 미정','상설 할인') and data->>'start'<=today::text;
   perform kidsdeal.queue_brand_requests();
   return jsonb_build_object('targets',targets,'probes',(
     select coalesce(jsonb_agg(jsonb_build_object('key',data->>'requestKey','brand',data->>'brand',
       'url',coalesce(data->>'officialUrl',''),'version',md5(data::text))),'[]')
     from (select data from kidsdeal.brands where data ? 'requestKey' and data->>'state'='미확인'
       order by data->>'tested' nulls first, position limit 10) pending),
     'reviewed',(select coalesce(jsonb_agg(jsonb_build_object('brand',data->>'brand','url',data->>'officialUrl')),'[]')
       from kidsdeal.brands where data ? 'requestKey' and data->>'state'='확인 완료' and data->>'grade'='B'));

 end if;
 if not exists(select 1 from kidsdeal.collection_runs where day_kst=today and job=job_id and finished_at is null)
   then raise exception 'job not active'; end if;
 if jsonb_typeof(batch->'items') is distinct from 'array' or jsonb_typeof(batch->'closures') is distinct from 'array'
   or jsonb_typeof(batch->'reports') is distinct from 'array' or jsonb_array_length(batch->'reports')=0
   or jsonb_array_length(batch->'items')>2000 then raise exception 'invalid batch'; end if;
 for row_data in select value from jsonb_array_elements(batch->'closures') loop
   if row_data->>'reason' in ('HTTP 404','HTTP 410','종료 안내 확인') then
     update kidsdeal.events set data=data||jsonb_build_object('state','종료','checked',today::text,'closeReason',row_data->>'reason')
     where data->>'state'='승인' and data->>'end'='' and data->>'start'<=today::text
       and data->>'kind' in ('종료일 미정','상설 할인') and data->>'publicId'=row_data->>'id'
       and md5(data::text)=row_data->>'version';
     if found then
       delete from public.calendar_events where id=(row_data->>'id')::uuid and "end" is null;
       closed:=closed+1;
     end if;
   end if;
 end loop;
 select coalesce(max(position),0) into last_pos from kidsdeal.events;
 for row_data in select value from jsonb_array_elements(batch->'items') loop
   -- Validate every participant; a shared campaign still creates only one row.
   if coalesce(row_data->>'brand','')='' or exists(
      select 1 from unnest(string_to_array(row_data->>'brand',', ')) as member(name)
      where not exists(select 1 from kidsdeal.brands b where b.data->>'brand'=member.name
      and b.data->>'grade' in ('A','B')
      and (b.data->>'grade'=row_data->>'grade' or
           (row_data->>'url' ~ '^https://www[.](elandmall[.]co[.]kr/p/planshop[?]exhibitionNo=[0-9]+|ssfshop[.]com/special/[0-9]+/view)$'
            and member.name<>split_part(row_data->>'brand',', ',1)))
      and exists(select 1 from unnest(array[coalesce(b.data->>'officialUrl',b.data->>'url')] ||
         string_to_array(coalesce(b.data->>'sellers',''),E'\n')) shop
         where split_part(shop,'/',3)=split_part(row_data->>'url','/',3))))
      or coalesce(row_data->>'url','') !~ '^https://[a-zA-Z0-9.-]+/' or length(row_data->>'url')>1500
      or coalesce(row_data->>'title','')='' or coalesce(row_data->>'id','')=''
      or (row_data->>'end'<>'' and row_data->>'end'<today::text) then
     skipped:=skipped+1; continue;
   end if;
   if exists(select 1 from kidsdeal.events where data->>'id'=row_data->>'id' or
     (string_to_array(data->>'brand',', ') && string_to_array(row_data->>'brand',', ') and data->>'url'=row_data->>'url' and
      (coalesce(data->>'start','')='' or row_data->>'start'='' or data->>'start'=row_data->>'start'))) then continue; end if;
   added:=added+1;
   insert into kidsdeal.events(position,data) values(last_pos+added,jsonb_build_object(
      'brand',row_data->>'brand','grade',row_data->>'grade','title',left(row_data->>'title',150),
      'url',row_data->>'url','start',coalesce(row_data->>'start',''),'end',coalesce(row_data->>'end',''),
      'memo',left(coalesce(row_data->>'memo',''),500),'id',row_data->>'id','found',today::text,
      'checked','','state','검수 대기'));
 end loop;
 for row_data in select value from jsonb_array_elements(batch->'probes') loop
   update kidsdeal.brands set data=data||jsonb_build_object(
      'tested',today::text,'memo',left(row_data->>'memo',250),'candidate',coalesce(row_data->>'candidate',''))
    where data->>'requestKey'=row_data->>'key' and data->>'state'='미확인'
      and md5(data::text)=row_data->>'version';
   if found then tested:=tested+1; end if;
 end loop;
 result:=jsonb_build_object('added',added,'closed',closed,'skipped',skipped,'job',job_id);
 if added+closed+tested>0 then
   insert into kidsdeal.history(operation,snapshot) values('collection',result||jsonb_build_object(
     'brands',(select jsonb_agg(data order by position) from kidsdeal.brands),
     'events',(select jsonb_agg(data order by position) from kidsdeal.events)));
 end if;
 update kidsdeal.collection_runs set finished_at=now(),summary=result||jsonb_build_object(
   'reports',batch->'reports','monitor',batch->'monitor') where day_kst=today;
 return result;
end $$;
revoke all on function public.daily_collection(text,jsonb) from public,anon,authenticated;
grant execute on function public.daily_collection(text,jsonb) to service_role;
