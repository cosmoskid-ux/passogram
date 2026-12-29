-- Bring all already-existing incomplete Google registrations under the same
-- one-hour rule. Completed profiles are excluded; the Edge Function also
-- rechecks the completion metadata before any Auth deletion.
insert into public.incomplete_google_registrations (user_id, started_at)
select u.id, u.created_at
from auth.users u
where u.raw_app_meta_data ->> 'provider' = 'google'
  and coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google'
  and not exists (
    select 1
    from public.profiles p
    where p.id = u.id
      and nullif(btrim(p.username), '') is not null
      and nullif(btrim(p.full_name), '') is not null
      and nullif(btrim(p.avatar_url), '') is not null
  )
on conflict (user_id) do nothing;
