-- Keep approved brands and their events independent of incoming request records.
select cron.schedule('kkomafit-expire-requests','12 * * * *',$job$
  delete from kidsdeal.feedback where submitted <= now() - interval '1 year';
  delete from kidsdeal.brand_requests where created_at <= now() - interval '1 year';
  delete from kidsdeal.visits where started < (now() at time zone 'Asia/Seoul')::date - 89;
$job$);
