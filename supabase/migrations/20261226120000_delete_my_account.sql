-- Lets a logged-in player delete their own account.
begin;

-- Players have no rights on auth.users, so this runs with its owner's rights.
-- It takes no input: the only account it can delete is the caller's own.
-- Their player row and answers go with it, through "on delete cascade".
create function public.delete_my_account() returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke all on function public.delete_my_account() from public, anon, authenticated, service_role;
grant execute on function public.delete_my_account() to authenticated;

commit;
