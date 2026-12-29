-- Prevent temporary anonymous auth sessions from creating or reading ASNO companion worlds.
-- Supabase anonymous users share the authenticated database role, so this restrictive policy
-- is required in addition to the ownership policies on the table.
drop policy if exists "Only permanent users can access ASNO world state" on public.asno_world_state;
create policy "Only permanent users can access ASNO world state"
  on public.asno_world_state
  as restrictive
  for all
  to authenticated
  using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false)
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false);
