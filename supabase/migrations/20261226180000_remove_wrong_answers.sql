-- Lets our server remove an answer that turns out to be wrong. Without this,
-- the player could never send a better one, because each challenge has one row.
grant delete on public.solved_challenges to service_role;
