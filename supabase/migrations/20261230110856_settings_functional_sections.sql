-- Account-scoped preferences and support workflows for the Settings experience.
create table if not exists public.passogram_member_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  message_request_policy text not null default 'everyone'
    check (message_request_policy in ('everyone', 'following', 'nobody')),
  read_receipts boolean not null default true,
  allow_voice_calls boolean not null default true,
  text_scale text not null default 'normal'
    check (text_scale in ('normal', 'large', 'largest')),
  reduced_motion boolean not null default false,
  high_contrast boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.passogram_member_settings enable row level security;
revoke all on table public.passogram_member_settings from public, anon, authenticated;
grant select, insert, update on public.passogram_member_settings to authenticated;
drop policy if exists "Members manage their own Passogram settings" on public.passogram_member_settings;
create policy "Members manage their own Passogram settings"
  on public.passogram_member_settings for all to authenticated
  using ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true')
  with check ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true');

create or replace function private.guard_first_direct_message_by_recipient_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $func$
declare
  v_policy text := 'everyone';
  v_existing_conversation boolean := false;
begin
  if auth.uid() is null or new.sender_id is distinct from auth.uid() then
    raise exception 'A registered sender session is required.' using errcode = '42501';
  end if;

  if new.sender_id = new.recipient_id then
    raise exception 'You cannot send a message to yourself.' using errcode = '23514';
  end if;

  -- Existing conversations remain usable. The request preference controls
  -- only the first message from a member who has not previously chatted here.
  select exists (
    select 1 from public.direct_messages dm
    where (dm.sender_id = new.sender_id and dm.recipient_id = new.recipient_id)
       or (dm.sender_id = new.recipient_id and dm.recipient_id = new.sender_id)
  ) into v_existing_conversation;

  if v_existing_conversation then return new; end if;

  select coalesce((
    select s.message_request_policy
    from public.passogram_member_settings s
    where s.user_id = new.recipient_id
  ), 'everyone') into v_policy;

  if v_policy = 'nobody' then
    raise exception 'This member is not accepting new message requests.' using errcode = '42501';
  elsif v_policy = 'following' and not exists (
    select 1 from public.follows f
    where f.follower_id = new.recipient_id and f.following_id = new.sender_id
  ) then
    raise exception 'This member only accepts first messages from people they follow.' using errcode = '42501';
  end if;

  return new;
end;
$func$;

revoke all on function private.guard_first_direct_message_by_recipient_preferences() from public, anon, authenticated;
drop trigger if exists guard_first_direct_message_by_recipient_preferences on public.direct_messages;
create trigger guard_first_direct_message_by_recipient_preferences
before insert on public.direct_messages
for each row execute function private.guard_first_direct_message_by_recipient_preferences();

create table if not exists public.support_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 1 and 80),
  details text not null check (char_length(btrim(details)) between 10 and 3000),
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved')),
  created_at timestamptz not null default now()
);
alter table public.support_reports enable row level security;
revoke all on table public.support_reports from public, anon, authenticated;
grant insert, select on public.support_reports to authenticated;
drop policy if exists "Members submit their own support reports" on public.support_reports;
create policy "Members submit their own support reports"
  on public.support_reports for insert to authenticated
  with check ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true');
drop policy if exists "Members read their own support reports" on public.support_reports;
create policy "Members read their own support reports"
  on public.support_reports for select to authenticated
  using ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true');

create table if not exists public.account_deactivation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create unique index if not exists account_deactivation_one_pending_per_user
  on public.account_deactivation_requests(user_id) where status = 'pending';
alter table public.account_deactivation_requests enable row level security;
revoke all on table public.account_deactivation_requests from public, anon, authenticated;
grant insert, select on public.account_deactivation_requests to authenticated;
drop policy if exists "Members request their own account deactivation" on public.account_deactivation_requests;
create policy "Members request their own account deactivation"
  on public.account_deactivation_requests for insert to authenticated
  with check ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true');
drop policy if exists "Members read their own account deactivation requests" on public.account_deactivation_requests;
create policy "Members read their own account deactivation requests"
  on public.account_deactivation_requests for select to authenticated
  using ((select auth.uid()) = user_id and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true');
