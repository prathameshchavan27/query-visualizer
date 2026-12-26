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

commit;
