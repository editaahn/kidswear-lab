-- Run after feedback.sql. Retain the submission and clear only its reply address.
select cron.schedule('kkomafit-expire-feedback-contact', '7 * * * *', $job$
  update kidsdeal.feedback set contact = null
  where contact is not null and submitted <= now() - interval '2160 hours'
$job$);
