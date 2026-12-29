-- The weekly numbers. Paste one query at a time into:
--   ~/aws-cli/aws amplifygen3 db query --env production "..."     (`local db query "..."` for the local database)
-- A visit is one opening of the site. Without an account two visits by one person count as two.

-- 1. Visits, and how many people signed up, by day
with days as (select started_at::date as day, count(*) as visits, count(user_id) as signed_in from visits group by 1)
select day, visits, signed_in, (select count(*) from auth."user" u where u."createdAt"::date = day) as new_accounts
from days where day > now() - interval '28 days' order by 1 desc;

-- 2. The ten most used lessons
select data ->> 'lesson' as lesson, count(distinct visit_id) as visits,
       count(distinct visit_id) filter (where name = 'Lesson finished') as finished
from events where name in ('Step shown', 'Lesson finished') and at > now() - interval '7 days' group by 1 order by 2 desc limit 10;

-- 3. The step where most people stop, for lessons with ten or more visits
with last as (
  select visit_id, data ->> 'lesson' as lesson, max((data ->> 'step')::int) as step
  from events where name = 'Step shown' and at > now() - interval '28 days' group by 1, 2
), counted as (select lesson, step, count(*) as stopped, sum(count(*)) over (partition by lesson) as visits from last group by 1, 2)
select distinct on (lesson) lesson, step, stopped, visits from counted where visits >= 10 order by lesson, stopped desc;

-- 4. Previews that led to an account: asked to sign in, then signed up in the same visit
select e.data ->> 'lesson' as lesson, count(distinct e.visit_id) as asked,
       count(distinct s.visit_id) as signed_up
from events e left join events s on s.visit_id = e.visit_id and s.name = 'Signed up' and s.at >= e.at
where e.name = 'Asked to sign in' and e.at > now() - interval '28 days' group by 1 order by 2 desc limit 20;

-- 5. Questions most people get wrong the first time
select data ->> 'question' as question, count(*) as answers, round(100.0 * avg((not (data ->> 'right')::boolean)::int)) as wrong_percent
from events where name = 'Question answered' and (data ->> 'first')::boolean group by 1 having count(*) >= 10 order by 3 desc limit 20;

-- 6. Where people come from
select coalesce(campaign ->> 'utm_source', substring(referrer from '//([^/]+)'), 'typed or unknown') as source, count(*) as visits, count(user_id) as signed_in
from visits where started_at > now() - interval '28 days' group by 1 order by 2 desc limit 20;

-- 7. Searches that found nothing: ideas for lessons
select lower(data ->> 'query') as query, count(*) from events where name = 'Searched' and (data ->> 'results')::int = 0 group by 1 order by 2 desc limit 20;

-- 8. Who the learners are
select occupation, experience, count(*) from profiles group by 1, 2 order by 3 desc;

-- 9. Reported mistakes and errors
select at, path, step, message from feedback order by at desc limit 50;
select path, data ->> 'message' as message, count(*) from events where name = 'Error' and at > now() - interval '7 days' group by 1, 2 order by 3 desc limit 20;

-- 10. How full the database is. Recording stops at 500 MB.
select pg_size_pretty(pg_total_relation_size('events') + pg_total_relation_size('visits')) as usage_data, pg_size_pretty(pg_database_size(current_database())) as everything;
