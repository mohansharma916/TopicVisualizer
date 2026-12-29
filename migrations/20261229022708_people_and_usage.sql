-- What people tell us about themselves. Their name and email address are kept by the sign-in service, in auth."user".
create table public.profiles (
  user_id text primary key default auth.uid() references auth."user"(id) on delete cascade,
  occupation text check (occupation in ('student', 'developer', 'changing-career', 'teacher', 'other')),
  experience text check (experience in ('new', 'some', 'experienced')),
  goal text check (char_length(goal) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "own_select" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own_update" on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.profiles to authenticated;

-- One row for each time the site is opened, with or without an account.
create table public.visits (
  id uuid primary key,
  user_id text references auth."user"(id) on delete cascade,
  started_at timestamptz not null default now(),
  landing_path text,
  referrer text,
  campaign jsonb,
  user_agent text,
  language text,
  timezone text,
  screen text,
  viewport text
);
create index visits_user_id_idx on public.visits (user_id);
create index visits_started_at_idx on public.visits (started_at);
alter table public.visits enable row level security;
create policy "own_select" on public.visits for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.visits to authenticated;

-- What happened during a visit.
create table public.events (
  id bigint generated always as identity primary key,
  visit_id uuid not null references public.visits (id) on delete cascade,
  at timestamptz not null,
  name text not null,
  path text not null,
  data jsonb
);
create index events_visit_id_idx on public.events (visit_id);
create index events_name_at_idx on public.events (name, at);
alter table public.events enable row level security;
create policy "own_select" on public.events for select to authenticated
  using (visit_id in (select id from public.visits where user_id = (select auth.uid())));
grant select on public.events to authenticated;

-- The only way in for usage data. Browsers cannot write to the tables, so the limits below always hold.
create function public.record_events(visit jsonb, events jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  this_visit uuid := (visit ->> 'id')::uuid;
begin
  if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) > 50 or length(events::text) > 40000 or length(visit::text) > 4000 then
    raise exception 'too much at once' using errcode = '22023';
  end if;
  -- shortcut: stops counting at 500 MB, so that nobody can fill the database and pause the whole backend. Empty old events, or raise it, on a bigger plan.
  if pg_catalog.pg_total_relation_size('public.events') + pg_catalog.pg_total_relation_size('public.visits') > 500 * 1024 * 1024 then
    return;
  end if;
  insert into public.visits (id, landing_path, referrer, campaign, user_agent, language, timezone, screen, viewport)
  values (this_visit, visit ->> 'landing_path', visit ->> 'referrer', visit -> 'campaign', visit ->> 'user_agent',
          visit ->> 'language', visit ->> 'timezone', visit ->> 'screen', visit ->> 'viewport')
  on conflict (id) do nothing;
  if (select count(*) from public.events e where e.visit_id = this_visit) > 5000 then
    return;
  end if;
  -- The clock of the browser can be wrong: its times only count when they are close to ours.
  insert into public.events (visit_id, at, name, path, data)
  select this_visit,
         least(now(), greatest(now() - interval '1 day', (e ->> 'at')::timestamptz)),
         left(e ->> 'name', 60), left(e ->> 'path', 200), e -> 'data'
  from jsonb_array_elements(record_events.events) e;
end $$;

-- Joins a visit to the person who signed in during it. A visit that already belongs to somebody stays theirs.
create function public.claim_visit(visit uuid) returns void
language sql security definer set search_path = '' as $$
  update public.visits set user_id = auth.uid() where id = visit and user_id is null and auth.uid() is not null;
$$;

revoke execute on function public.record_events(jsonb, jsonb), public.claim_visit(uuid) from public;
grant execute on function public.record_events(jsonb, jsonb) to anon, authenticated;
grant execute on function public.claim_visit(uuid) to authenticated;
