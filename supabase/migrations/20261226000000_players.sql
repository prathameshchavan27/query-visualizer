-- Who the players are, and which challenges each one has solved.
-- Everything runs as one step: if any part fails, nothing is changed.
begin;

-- One row per person. Supabase keeps logins in its own table, auth.users;
-- deleting a login also deletes its player and everything they solved.
create table public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null
    check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  joined_at timestamptz not null default now()
);

-- One row per person per challenge.
create table public.solved_challenges (
  player_id uuid not null references public.players (id) on delete cascade,
  -- The ids in src/engine/challenges.ts. A new challenge must be added here too.
  -- Without this list, one person could fill the table with made-up names.
  challenge text not null
    check (challenge in ('login', 'which-column', 'two-conditions', 'extra-join', 'repeated-condition')),
  -- What the server needs to run the answer again:
  -- {"sql": "SELECT ...", "indexes": [{"table": "users", "columns": ["email"]}]}
  answer jsonb not null
    check (
      jsonb_typeof(answer) is not distinct from 'object'
      and jsonb_typeof(answer -> 'sql') is not distinct from 'string'
      and jsonb_typeof(answer -> 'indexes') is not distinct from 'array'
      and char_length(answer::text) <= 4000
    ),
  -- True once our server has run the answer and agrees that it is solved.
  checked boolean not null default false,
  solved_at timestamptz not null default now(),
  primary key (player_id, challenge)
);

-- Adds a player when someone logs in for the first time. The name comes from
-- GitHub's user name, tidied so that an odd one can never block a login.
create function public.add_player() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tidy text := btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'user_name', ''), '[[:cntrl:]]', '', 'g'));
begin
  insert into public.players (id, name)
  values (new.id, coalesce(nullif(btrim(left(tidy, 40)), ''), 'Player'));
  return new;
end;
$$;

create trigger add_player
  after insert on auth.users
  for each row execute function public.add_player();

-- Row-level security: with this on, a row is hidden unless a policy below allows it.
alter table public.players enable row level security;
alter table public.solved_challenges enable row level security;

-- Supabase may give its roles full access to new tables, so start from nothing.
--   anon          = a visitor who is not logged in
--   authenticated = a logged-in player
--   service_role  = our server, which policies do not limit
revoke all on public.players, public.solved_challenges
  from public, anon, authenticated, service_role;
revoke all on function public.add_player() from public, anon, authenticated, service_role;

-- Grants say which columns a role may use. Policies say which rows.
-- Nothing is granted to anon.
grant select, update (name) on public.players to authenticated;
grant select, insert (player_id, challenge, answer) on public.solved_challenges to authenticated;
grant select on public.players to service_role;
grant select, update (checked) on public.solved_challenges to service_role;

create policy "Players read their own row" on public.players
  for select to authenticated
  using (id = (select auth.uid()));

create policy "Players change their own name" on public.players
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Players read what they solved" on public.solved_challenges
  for select to authenticated
  using (player_id = (select auth.uid()));

create policy "Players add what they solved" on public.solved_challenges
  for insert to authenticated
  with check (player_id = (select auth.uid()));

commit;
