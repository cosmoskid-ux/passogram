-- Avoid granting SELECT on the private registration queue merely to support
-- ON CONFLICT. A duplicate marker is harmless and is handled explicitly.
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

  begin
    insert into public.incomplete_google_registrations (user_id, started_at)
    values (v_user_id, now());
  exception
    when unique_violation then
      null;
  end;
end;
$$;

revoke all on function public.mark_incomplete_google_registration() from public, anon;
grant execute on function public.mark_incomplete_google_registration() to authenticated;
