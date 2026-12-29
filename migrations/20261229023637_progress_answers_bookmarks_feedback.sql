-- How far somebody is in each lesson. `lesson` is the last part of its address, which stays the same when a lesson moves to another subject.
create table public.progress (
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  lesson text not null check (char_length(lesson) <= 100),
  step int not null check (step >= 0),
  furthest int not null check (furthest >= step),
  total int not null check (total between 1 and 100),
  done boolean not null,
  at timestamptz not null,
  primary key (user_id, lesson)
);

-- The first answer to every question, and when to ask it again. Null: it is known.
create table public.answers (
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  question text not null check (char_length(question) <= 120),
  was_right boolean not null,
  right_in_a_row int not null,
  answered_at timestamptz not null default now(),
  due_at timestamptz,
  primary key (user_id, question)
);

create table public.bookmarks (
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  lesson text not null check (char_length(lesson) <= 100),
  created_at timestamptz not null default now(),
  primary key (user_id, lesson)
);

-- The days on which somebody learned something, in their own time zone.
create table public.study_days (
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  day date not null check (day between current_date - 1 and current_date + 1),
  primary key (user_id, day)
);

alter table public.progress enable row level security;
alter table public.answers enable row level security;
alter table public.bookmarks enable row level security;
alter table public.study_days enable row level security;

create policy "own_select" on public.progress for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.progress for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own_update" on public.progress for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own_select" on public.answers for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.answers for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own_update" on public.answers for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own_select" on public.bookmarks for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.bookmarks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own_delete" on public.bookmarks for delete to authenticated using ((select auth.uid()) = user_id);
create policy "own_select" on public.study_days for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.study_days for insert to authenticated with check ((select auth.uid()) = user_id);

grant select, insert, update on public.progress, public.answers to authenticated;
grant select, insert, delete on public.bookmarks to authenticated;
grant select, insert on public.study_days to authenticated;

-- Two devices can disagree. A finished lesson stays finished, the furthest step wins, and the newest visit says where to continue.
-- The same rule is in `mergeProgress` in lib/progress.ts.
create function public.save_progress(lessons jsonb, day date) returns void
language sql security invoker set search_path = '' as $$
  insert into public.progress as mine (lesson, step, furthest, total, done, at)
  select l.lesson, l.step, l.furthest, l.total, l.done, least(l.at, now())
  from jsonb_to_recordset(lessons) as l (lesson text, step int, furthest int, total int, done boolean, at timestamptz)
  on conflict (user_id, lesson) do update set
    step = case when excluded.at > mine.at then excluded.step else mine.step end,
    total = case when excluded.at > mine.at then excluded.total else mine.total end,
    furthest = greatest(mine.furthest, excluded.furthest),
    done = mine.done or excluded.done,
    at = greatest(mine.at, excluded.at);
  insert into public.study_days (day) values (save_progress.day) on conflict do nothing;
$$;

-- A question answered wrong comes back after 1 day, and then after 3 and 7 days as long as the answers are right.
create function public.save_answer(question text, was_right boolean, day date) returns void
language sql security invoker set search_path = '' as $$
  insert into public.answers as mine (question, was_right, right_in_a_row, due_at)
  values (save_answer.question, save_answer.was_right, save_answer.was_right::int, case when save_answer.was_right then null else now() + interval '1 day' end)
  on conflict (user_id, question) do update set
    was_right = excluded.was_right,
    answered_at = now(),
    right_in_a_row = case when excluded.was_right then mine.right_in_a_row + 1 else 0 end,
    due_at = case
      when not excluded.was_right then now() + interval '1 day'
      -- Right again before it was due: the date stays.
      when mine.due_at is null or mine.due_at > now() then mine.due_at
      when mine.right_in_a_row = 0 then now() + interval '3 days'
      when mine.right_in_a_row = 1 then now() + interval '7 days'
    end;
  insert into public.study_days (day) values (save_answer.day) on conflict do nothing;
$$;

-- Mistakes people report. Nobody can read them through the site.
create table public.feedback (
  id bigint generated always as identity primary key,
  visit_id uuid not null,
  at timestamptz not null default now(),
  path text not null check (char_length(path) <= 200),
  step int,
  message text not null check (char_length(message) between 3 and 1000)
);
create index feedback_at_idx on public.feedback (at);
alter table public.feedback enable row level security;

-- Gives back whether it was kept: no more than 10 for each visit and 500 a day for everybody together.
create function public.report_mistake(visit uuid, path text, step int, message text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.feedback f where f.visit_id = visit) >= 10
     or (select count(*) from public.feedback f where f.at > now() - interval '1 day') >= 500 then
    return false;
  end if;
  insert into public.feedback (visit_id, path, step, message) values (visit, report_mistake.path, report_mistake.step, trim(report_mistake.message));
  return true;
end $$;

revoke execute on function public.save_progress(jsonb, date), public.save_answer(text, boolean, date), public.report_mistake(uuid, text, int, text) from public;
grant execute on function public.save_progress(jsonb, date), public.save_answer(text, boolean, date) to authenticated;
grant execute on function public.report_mistake(uuid, text, int, text) to anon, authenticated;
