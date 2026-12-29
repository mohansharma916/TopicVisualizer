-- Saved 2D simulator topologies and scenario scores per signed-in user.
create table if not exists public.simulator_designs (
  id text primary key,
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  scenario_slug text,
  nodes_json jsonb not null,
  edges_json jsonb not null,
  chaos_json jsonb not null,
  last_score int check (last_score is null or last_score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists simulator_designs_user_idx on public.simulator_designs (user_id, updated_at desc);
alter table public.simulator_designs enable row level security;
drop policy if exists "own_select" on public.simulator_designs;
create policy "own_select" on public.simulator_designs for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own_insert" on public.simulator_designs;
create policy "own_insert" on public.simulator_designs for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "own_update" on public.simulator_designs;
create policy "own_update" on public.simulator_designs for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own_delete" on public.simulator_designs;
create policy "own_delete" on public.simulator_designs for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.simulator_designs to authenticated;

create table if not exists public.simulator_progress (
  user_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  scenario_slug text not null check (char_length(scenario_slug) between 1 and 120),
  score int not null check (score between 0 and 100),
  best_p99_ms int not null check (best_p99_ms >= 0),
  best_cost_usd int not null check (best_cost_usd >= 0),
  solved_at timestamptz not null default now(),
  primary key (user_id, scenario_slug)
);
alter table public.simulator_progress enable row level security;
drop policy if exists "own_select" on public.simulator_progress;
create policy "own_select" on public.simulator_progress for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own_insert" on public.simulator_progress;
create policy "own_insert" on public.simulator_progress for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "own_update" on public.simulator_progress;
create policy "own_update" on public.simulator_progress for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.simulator_progress to authenticated;
