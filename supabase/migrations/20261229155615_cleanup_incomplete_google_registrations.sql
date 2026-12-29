-- Track only Google-authenticated users who have not completed the required
-- Passogram profile setup. The first timestamp is preserved and expires at 60m.
create extension if not exists pg_cron with schema pg_catalog;

create schema if not exists private;

create table if not exists public.incomplete_google_registrations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null
);

alter table public.incomplete_google_registrations enable row level security;
revoke all on table public.incomplete_google_registrations from public, anon, authenticated;
grant select, delete on table public.incomplete_google_registrations to service_role;

create or replace function private.track_incomplete_google_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.raw_app_meta_data ->> 'provider' = 'google'
     and coalesce(new.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google' then
    insert into public.incomplete_google_registrations (user_id, started_at)
    values (new.id, new.created_at)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function private.track_incomplete_google_registration() from public, anon, authenticated, service_role;

drop trigger if exists passogram_track_incomplete_google_registration on auth.users;
create trigger passogram_track_incomplete_google_registration
after insert on auth.users
for each row execute function private.track_incomplete_google_registration();

create or replace function private.clear_completed_google_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(new.username), '') is not null
     and nullif(btrim(new.full_name), '') is not null
     and nullif(btrim(new.avatar_url), '') is not null then
    delete from public.incomplete_google_registrations
    where user_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_completed_google_registration() from public, anon, authenticated, service_role;

drop trigger if exists passogram_clear_completed_google_registration on public.profiles;
create trigger passogram_clear_completed_google_registration
after insert or update of username, full_name, avatar_url on public.profiles
for each row execute function private.clear_completed_google_registration();

create or replace function public.mark_incomplete_google_registration()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_app_metadata jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select raw_app_meta_data
    into v_app_metadata
  from auth.users
  where id = v_user_id;

  if coalesce(v_app_metadata ->> 'provider', '') <> 'google'
     or not (coalesce(v_app_metadata -> 'providers', '[]'::jsonb) ? 'google') then
    return;
  end if;

  insert into public.incomplete_google_registrations (user_id, started_at)
  values (v_user_id, now())
  on conflict (user_id) do nothing;
end;
$$;

revoke all on function public.mark_incomplete_google_registration() from public, anon;
grant execute on function public.mark_incomplete_google_registration() to authenticated;

-- Safely include only recent pre-deployment Google sign-ins that are still
-- missing a complete profile. Older incomplete accounts get a fresh hour on
-- their next Google sign-in through the RPC above.
insert into public.incomplete_google_registrations (user_id, started_at)
select u.id, u.created_at
from auth.users u
where u.created_at >= now() - interval '1 hour'
  and u.raw_app_meta_data ->> 'provider' = 'google'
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

-- The scheduled Edge Function performs the final profile check, removes any
-- abandoned onboarding avatar through the Storage API, then deletes Auth user.
do $$
declare
  v_project_url text;
  v_anon_key text;
  v_job_id bigint;
begin
  select decrypted_secret into v_project_url
  from vault.decrypted_secrets
  where name = 'passogram_project_url';

  select decrypted_secret into v_anon_key
  from vault.decrypted_secrets
  where name = 'passogram_cleanup_anon_key';

  if v_project_url is null or v_anon_key is null then
    raise exception 'Passogram cleanup Vault credentials must be configured before applying this migration.';
  end if;

  select jobid into v_job_id
  from cron.job
  where jobname = 'passogram-incomplete-google-cleanup';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'passogram-incomplete-google-cleanup',
    '* * * * *',
    format(
      $job$
      select net.http_post(
        url := %L || '/functions/v1/cleanup-incomplete-google-registrations',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', %L,
          'Authorization', %L
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 10000
      );
      $job$,
      v_project_url,
      v_anon_key,
      'Bearer ' || v_anon_key
    )
  );
end;
$$;
