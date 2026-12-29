-- Keep the onboarding marker RPC invoker-scoped. The RLS insert policy
-- authorizes only the signed-in user's own Google identity.
drop policy if exists "Google members can track their own incomplete registration"
  on public.incomplete_google_registrations;

grant insert on table public.incomplete_google_registrations to authenticated;

create policy "Google members can track their own incomplete registration"
on public.incomplete_google_registrations
for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and (select auth.jwt() -> 'app_metadata' ->> 'provider') = 'google'
  and coalesce((select auth.jwt() -> 'app_metadata' -> 'providers'), '[]'::jsonb) ? 'google'
);

create or replace function public.mark_incomplete_google_registration()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  insert into public.incomplete_google_registrations (user_id, started_at)
  values (v_user_id, now())
  on conflict (user_id) do nothing;
end;
$$;

revoke all on function public.mark_incomplete_google_registration() from public, anon;
grant execute on function public.mark_incomplete_google_registration() to authenticated;
